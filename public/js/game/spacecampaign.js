// The rules of a campaign space battle that act on the battle itself: retreat, auto resolve, the victory check and
// the result handed back to the galaxy. They run wherever the battle is stepped (the page, or the battle thread),
// against `game`, which supplies world, setup, campaignBook, tacticalVictory, tacticalStory, tacticalCampaign and
// human. Anything seen or heard goes through game methods (retreatCameraStart, retreatCameraFrame,
// retreatCameraEnd, retreatLine, audio), which the battle thread passes on to the page.
import { db } from '../gamedata.js';
import { RetreatCoordinator, hasRetreatPrevention } from './retreat.js';
import { isTacticalSuperweapon } from './tacticalsuperweapon.js';
import { sideBeaten, battleResult, spaceVictoryRelevant } from './campaignbattle.js';
import { isHeld, leftBehind } from './shipcontrol.js';
import { stepLateFleets } from './latefleets.js';
import { battleCheatResult, spaceOwners } from './cheats.js';
import { plainGlobalValues } from './globalvalues.js';
import { resolveTactical, spaceRosters } from './tacticalautoresolve.js';

export function spaceRetreat(game, cb) {
  const w = game.world,
    sides = [cb.attacker.team, cb.defender.team];
  const going = p =>
    [...w.units, ...w.squads].filter(
      e =>
        e.player === p &&
        !e.dead &&
        !e.isStructure &&
        !e.isPad &&
        !e.isStation &&
        !e.underConstruction &&
        !e.hyper &&
        !isHeld(e) &&
        // a squadron's own type usually has no Hyperspace tag, its fighters do: it leaves with them
        (e.type?.bool('Hyperspace') ||
          !!e.squad?.type?.bool('Hyperspace') ||
          !!e.fighters?.some(f => !f.dead && f.type?.bool('Hyperspace'))) &&
        !(
          e.hardpoints &&
          e.hardpoints.some(h => h.kind === 'HARD_POINT_ENGINE') &&
          e.hardpoints.filter(h => h.kind === 'HARD_POINT_ENGINE').every(h => !h.alive)
        )
    );
  w.defenderTeam = cb.defender.team;
  return (w.retreat = new RetreatCoordinator({
    prefix: 'Space',
    campaign: !!cb,
    skirmishRules: () => !!cb?.skirmishRules || !!game.skirmishRules,
    principals: cb?.sides || null,
    time: () => w.time,
    generic: name => game.tacticalStory?.generic(name),
    players: () => w.players.filter(p => p.id >= 0),
    factionOf: p => p.factionName,
    teamOf: p => p.team,
    isLocal: p => (game.setup.net ? !!p.human : p === game.human),
    isSide: p => p.id >= 0 && sides.includes(w.teams.indexOf(p.team)),
    units: going,
    everything: p => [...w.units, ...w.squads].filter(e => e.player === p && !e.dead),
    blocker: p =>
      w.interdictors.some(i => i.team !== p.team)
        ? 3
        : w.units.some(u => !u.dead && u.player === p && hasRetreatPrevention(u.type))
          ? 4
          : w.units.some(u => !u.dead && u.player === p && isTacticalSuperweapon(u.type))
            ? 6
            : 0,
    begin: state => {
      w.retreatState = state;
      for (const e of state.list)
        for (const u of e.fighters || [e]) {
          u.holdFire = true;
          u.setOrder?.({ kind: 'idle' });
        }
    },
    cancelled: state => {
      for (const e of state.list)
        for (const u of e.fighters || [e]) {
          u.holdFire = undefined;
        }
      w.retreatState = null;
    },
    flightStart: (state, list) => {
      const d = w.retreatDir || { x: -1, y: 0 };
      for (const e of list)
        for (const u of e.fighters || [e]) {
          // Retreating units stay targets and take damage through the countdown, as in the original game; only the
          // flight out takes them off the enemy's target list.
          u.retreatFlight = true;
          u.targetableUnit = false;
          u.heading = Math.atan2(d.y, d.x);
          u.isPlaced = true;
        }
    },
    move: (e, distance) => {
      if (e.isSquad || e.fighters) return;
      const d = w.retreatDir || { x: -1, y: 0 };
      e.x += d.x * distance;
      e.y += d.y * distance;
      e.syncObj?.();
    },
    // The wait before the jump depends only on what is leaving; the camera itself is the page's.
    cameraStart: (state, list) => {
      const station = state.player.station && !state.player.station.dead ? state.player.station : null,
        flyers = list.length > 0;
      if (!station && !flyers) return 0;
      game.retreatCameraStart?.(station, flyers, w.retreatDir || null, w.retreatMarker || null);
      return flyers ? (station ? 450 : 150) : 300;
    },
    cameraFrame: frame => game.retreatCameraFrame?.(frame),
    cameraEnd: () => game.retreatCameraEnd?.(),
    released: e => {
      const u = e.fighters?.[0] || e,
        sfx = e.type?.str('SFXEvent_Retreat_Engines_Jump').trim() || e.player?.faction?.str('SFXEvent_Exit_Into_Hyperspace').trim();
      if (sfx) game.audio.play(sfx, u.x, u.y, undefined, w.sounds?.jumpOf(u));
    },
    explode: p => {
      const st = p.station;
      if (!st || st.dead) return;
      const blast = db.type(st.type.str('Retreat_Self_Destruct_Explosion').trim());
      if (blast) w.detonate(blast, p, st.x, st.y, (st.z || 0) + st.type.num('Ranged_Target_Z_Adjust', 0), 1, true);
      w.kill(st, null);
    },
    flightEnd: () => {
      w.retreatState = null;
    },
    remove: (entity, lost) => finishRetreatFlight(w, entity, lost),
    // A finished retreat clears a story's hold on victory (ENABLE_VICTORY 0) before the other side wins, as the original
    // does: AotR's Endor (Empire) holds victory all battle and ends with the Empire retreating.
    end: enemy => {
      const holder = game.world.tacticalSuperweapons || game.tacticalStory;
      if (holder) holder.disableDepth = 0;
      game.tacticalVictory.request(enemy.team, 12, 210);
    },
    play: (sfx, p) => {
      if (p === game.human && sfx) game.audio.play(sfx);
    },
    show: (...a) => game.retreatLine?.(...a)
  }));
}

// Both scripted jumps and player retreats remove the ship from combat. Only a
// loss should remove its campaign record when the battle ends.
// A ship a script holds has not flown along, and gets away now unless the script says otherwise.
function finishRetreatFlight(world, entity, lost) {
  if (isHeld(entity)) {
    if (leftBehind(world, entity)) return;
    lost = false;
  }
  if (!lost) entity.retreated = true;
  if (entity.isSquad || entity.fighters) entity.dead = true;
  else world.removeUnit(entity);
}

export function startCinematicRetreat(game, id, seconds) {
  const w = game.world,
    p = w.players.find(q => q.id === id);
  if (!p || !(seconds >= 0)) return;
  const wait = db.faction(p.factionName)?.num('Space_Retreat_Unit_Increment_Wait_Frames', 1) ?? 1;
  const list = [...w.units, ...w.squads].filter(e => e.player === p && !e.dead && !e.isStructure && !e.isPad && !e.isStation && !e.underConstruction);
  (game.cinematicJumps ||= []).push(...list.map((e, i) => ({ e, at: w.time + (seconds * 30 + i * wait) / 30, left: 90 })));
}

export function stepCinematicJumps(game, dt) {
  const jumps = game.cinematicJumps,
    w = game.world;
  if (!jumps?.length) return;
  for (const j of jumps) {
    if (j.done) continue;
    const e = j.e;
    if (e.dead) {
      j.done = true;
      continue;
    }
    const jumping = w.time >= j.at,
      fast = e.player?.faction?.num('Space_Retreat_Flight_Move_Increment', 500) ?? 500;
    if (jumping && !j.started) {
      j.started = true;
      for (const u of e.fighters || [e]) u.retreatFlight = true;
      const sfx = e.type?.str('SFXEvent_Retreat_Engines_Jump').trim() || e.player?.faction?.str('SFXEvent_Exit_Into_Hyperspace').trim(),
        u0 = e.fighters?.[0] || e;
      if (sfx) game.audio.play(sfx, u0.x, u0.y, undefined, w.sounds?.jumpOf(u0));
    }
    if (!e.isSquad && !e.fighters) {
      const h = e.heading || 0,
        step = jumping ? fast : 8.125;
      e.x += Math.cos(h) * step * dt * 30;
      e.y += Math.sin(h) * step * dt * 30;
      e.syncObj?.();
    }
    if (!jumping) continue;
    j.left -= dt * 30;
    if (j.left <= 0) {
      j.done = true;
      finishRetreatFlight(w, e, false);
    }
  }
  game.cinematicJumps = jumps.filter(j => !j.done);
}

// Settles the battle by auto resolve for `player` (the one who asked). Returns false when it was refused.
export function autoResolveBattle(game, player) {
  const w = game.world,
    cb = game.setup.campaign;
  const code = game.retreat.canRetreat(player);
  if (code) {
    const sfx = game.retreat.refusal(player, code);
    if (sfx && player === game.human) game.audio.play(sfx);
    return false;
  }
  const rosters = spaceRosters(w, cb),
    { winner, doomed } = resolveTactical(rosters, cb, { space: true });
  const lose = e => {
    if (e.reserve) {
      if (e.dead) return;
      e.dead = true;
      const at = e.reserve.reinforcements.indexOf(e.type);
      if (at >= 0) e.reserve.reinforcements.splice(at, 1);
    } else if (!e.dead) w.kill(e, null);
  };
  for (const e of doomed) lose(e);
  const [won, lost] = winner === 0 ? [cb.attacker.team, cb.defender.team] : [cb.defender.team, cb.attacker.team];
  const loser = w.players.find(p => p.id >= 0 && p.team === w.teams[lost]);
  if (loser && game.retreat.canRetreat(loser) !== 0) {
    for (const c of rosters[1 - winner]) lose(c.entity);
    for (const ship of w.shipsTaken || []) if (ship.player.team === w.teams[lost]) lose(ship);
    return true;
  }
  if (!sideBeaten(w, w.teams[lost])) game.tacticalVictory.request(w.teams[won], 12, 210);
  return true;
}

// A story can bring in a third fleet, make a truce and then break it. Only
// the original sides can win. Check their current enemies when a ship leaves
// play, so boarding the last enemy ship does not itself end the mission.
function checkFleetLosses(game, campaign) {
  const world = game.world;
  const losses = world.fleetLosses;
  if (!losses.size) return;
  for (const side of [campaign.attacker, campaign.defender]) {
    const principal = world.teams[side.team];
    const player = world.players.find(candidate => candidate.factionName === principal.factionName);
    const allies = player?.team || principal;
    if (losses.size === 1 && losses.has(allies)) continue;
    const hostile = unit =>
      !unit.dead && unit.player.id >= 0 && unit.player.team !== allies && spaceVictoryRelevant(unit.type);
    if (world.units.some(hostile) || world.squads.some(hostile)) continue;
    game.tacticalVictory.request(principal, 11, 210);
    break;
  }
  losses.clear();
}

export function campaignCheck(game) {
  const w = game.world,
    cb = game.setup.campaign;
  if (!cb || game.over || game.tacticalVictory.winner) return;
  if (cb.orbitSecured && sideBeaten(w, w.teams[cb.defender.team])) {
    game.tacticalVictory.request(w.teams[cb.attacker.team], 11, 0);
    return;
  }
  const station = game.campaignBook?.station;
  if (db.constants.bool('Space_Station_Destruction_Forces_Retreat') && station && station.dead) {
    game.tacticalVictory.request(w.teams[cb.attacker.team], 15, 210);
    return;
  }
  if (cb.linked && w.players?.length > 2 && w.fleetLosses) return checkFleetLosses(game, cb);
  // A story battle's script brings sides in itself (Thrawn's Revenge's Katana Fleet spawns the whole enemy fleet as the
  // battle opens), so there a side is only beaten once it has had a ship on the field.
  const fielded = cb.linked ? (game.campaignBook.fielded ||= new Set()) : null;
  for (const s of [cb.attacker, cb.defender]) {
    const team = w.teams[s.team];
    if (!sideBeaten(w, team)) {
      fielded?.add(s.team);
      continue;
    }
    if (fielded && !fielded.has(s.team)) continue;
    // The last flight can fall between replacement waves.
    if (w.conquestFleet) {
      w.conquestFleet.fill(team, game.campaignBook.anchors[s.team]);
      if (!sideBeaten(w, team)) continue;
    }
    const other = w.teams[s === cb.attacker ? cb.defender.team : cb.attacker.team];
    game.tacticalVictory.request(other, 11, 210);
    return;
  }
}

// One battle step of the campaign victory check. Returns the outcome once the battle is decided.
export function campaignVictoryStep(game) {
  if (!game.campaignBook || game.over) return null;
  stepLateFleets(game);
  const result = game.tacticalVictory.update(game.world.tacticalSuperweapons.disableDepth, () => campaignCheck(game));
  if (!result) return null;
  game.world.winner = result.team;
  return campaignOutcome(game, result.team, result.type);
}

// The battle's outcome as it stands, `team` the winner, `type` how it won.
export function campaignOutcome(game, team, type) {
  return {
    ...battleResult(game.world, game.campaignBook, game.setup.campaign, team.id, { fieldLost: type === 16 }),
    ...game.tacticalCampaign?.result(game.campaignBook),
    sides: game.setup.teamFactions.slice(),
    victoryType: type,
    globalValues: plainGlobalValues(game.scripts?.values),
    cheats: battleCheatResult(game.world, spaceOwners(game.world)),
    ...(game.world.powerOverrides ? { powers: game.world.powerOverrides } : {}),
    ...(game.tacticalStory?.galaxyRewards?.length ? { galaxyRewards: game.tacticalStory.galaxyRewards.slice() } : {})
  };
}

// What each campaign treasury gets back after the battle.
export function tacticalCredits(world) {
  const out = {};
  for (const p of world.players) {
    const s = p.id >= 0 && world.tacticalSessions?.[p.id];
    if (!s) continue;
    const id = String(p.factionName).toUpperCase(),
      left = p.credits || 0;
    if (!s.ai) {
      out[id] = { credits: Math.max(0, left), ai: false };
      continue;
    }
    const delta = left - s.released;
    out[id] = { credits: Math.max(0, s.reserve + (delta > 0 ? delta * s.adjust : delta)), ai: true, delta, parts: s.parts };
  }
  return out;
}

// The world fields the page's campaign set-up leaves that a save does not carry, to hand to the battle thread.
export function campaignWorldState(game) {
  const w = game.world;
  return {
    retreatDir: w.retreatDir || null,
    retreatMarker: w.retreatMarker || null,
    overrunSides: (w.overrunSides || []).map(t => w.teams.indexOf(t)),
    market: w.market || null,
    powers: w.powerOverrides || null,
    tacticalSessions: w.tacticalSessions || null,
    reinforcementsOff: w.reinforcementsOff ? [...w.reinforcementsOff] : null
  };
}
