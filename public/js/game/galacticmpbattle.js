import { db } from '../gamedata.js';
import { checkedKept } from './shiprecords.js';
import { checkedCaptured } from './capturedships.js';
import { startStrategicMusic } from './galacticmusic.js';
import { isTacticalSuperweapon } from './tacticalsuperweapon.js';
import { linkedTacticalSetup, linkedMapLoaded, finishLinkedTactical } from './linktactical.js';
import { resolveNetLinked } from './linkednet.js';
import { snapshotGalaxy } from './galaxy.js';
import { plainGlobalValues } from './globalvalues.js';
import { plainGalaxyRewards, plainPowers } from './battlepowers.js';
import { rosterUnitIds } from './battleunits.js';
import { checkedBattleCheats } from './cheats.js';
import { ownText } from '../ownlabels.js';

const key = x => String(x || '').toUpperCase();
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// the tactical battle runs on the very same setup object and swaps unit type names for the types themselves
const typeOf = t => (typeof t === 'string' ? db.type(t) : t && typeof t.list === 'function' ? t : null);
// Lockstep ticks a PvP battle waits for every side's report before taking the tactical host's.
export const REPORT_TIMEOUT = 1800;

// Fleet positions and even the assigned unit ids can differ between galaxies after a desync.
// Match each side's ships by type and occurrence in battle order, keeping cargo and orbitals distinct.
function spaceRoster(campaign) {
  const roster = new Map();
  const name = type => (typeof type === 'string' ? type : type?.name);
  function add(group, entries) {
    const counts = new Map();
    for (const entry of entries || []) {
      const identity = JSON.stringify([group, name(entry.type), name(entry.company)]);
      const occurrence = counts.get(identity) || 0;
      counts.set(identity, occurrence + 1);
      roster.set(identity + ':' + occurrence, entry.gid);
    }
  }
  add('attacker', campaign.attacker.units);
  add('defender', campaign.defender.units);
  add('orbital', campaign.defender.orbital);
  return roster;
}

function localSpaceResult(campaign, report) {
  const remote = new Map(report.spaceRoster);
  const survivors = new Set(report.alive);
  const localIds = new Map();
  const alive = [];
  for (const [identity, local] of spaceRoster(campaign)) {
    const source = remote.get(identity);
    // A unit absent from the reporting side's battle has no reported death.
    if (source === undefined || survivors.has(source)) alive.push(local);
    if (source !== undefined) localIds.set(source, local);
  }
  const superweapons = (report.superweapons || []).map(weapon => ({ ...weapon, gid: localIds.get(weapon.gid) }));
  return { ...report, alive, superweapons };
}

// The parts of a reported tactical result that the battle could have produced; null when it is not about this battle.
// (`part`: one battle of an Orbital Battlefront's two, { mode, cb } its mode and campaign set-up)
export function checkedResult(galaxy, b, r, part = null) {
  if (!part && b?.setup?.campaign?.orbital) return checkedOrbital(galaxy, b, r);
  const cb = part ? part.cb : b?.setup?.campaign,
    mode = part ? part.mode : b?.mode,
    sides = [b?.attacker, b?.defender],
    land = mode === 'land';
  if (!cb || !r || typeof r !== 'object' || Array.isArray(r)) return null;
  if (r.planet !== undefined && r.planet !== b.p) return null;
  if (r.mode !== undefined && r.mode !== mode) return null;
  if (r.sides !== undefined && (!Array.isArray(r.sides) || r.sides.length !== 2 || r.sides.some((f, i) => key(f) !== key(sides[i]))))
    return null;
  if (r.winner !== 'attacker' && r.winner !== 'defender') return null;
  if (!land && !b.linkedSession && Array.isArray(r.spaceRoster)) r = localSpaceResult(cb, r);
  const roster = new Map();
  for (const [list, side] of [
    [cb.attacker?.units, 0],
    [cb.defender?.units, 1],
    ...(cb.defender?.allies || []).map(ally => [ally.units, 1]),
    [land ? cb.defender?.structures : cb.defender?.orbital, 1]
  ])
    for (const u of list || []) roster.set(String(u.gid), { side, type: typeOf(u.type) });
  const sideOf = owner => sides.find(f => key(f) === key(owner)),
    list = v => (Array.isArray(v) ? v : []);
  const out = {
    mode,
    planet: b.p,
    sides,
    winner: r.winner,
    alive: [...new Set(list(r.alive).filter(id => typeof id === 'string' && roster.has(id)))].sort(),
    // which galactic unit each roster entry is comes from the setup, never from the report
    unitIds: rosterUnitIds(cb),
    ...(r.kept ? { kept: checkedKept(r.kept, roster) } : {}),
    ...(r.captured && !land ? { captured: checkedCaptured(r.captured, roster, sides) } : {})
  };
  if (Number.isInteger(r.victoryType)) out.victoryType = r.victoryType;
  const pl = galaxy.planets[b.p];
  if (land) {
    out.participants = list(cb.attacker?.units).map(u => String(u.gid));
    if (cb.orbital) {
      const reserves = new Set(list(r.reserves));
      out.reserves = out.participants.filter(id => reserves.has(id) && out.alive.includes(id));
    }
    if (Array.isArray(r.tacticalStructures))
      out.tacticalStructures = r.tacticalStructures
        .flatMap(u => {
          const owner = sideOf(u?.owner),
            pos = Array.isArray(u?.position) ? u.position.slice(0, 3) : [];
          return owner && typeof u.type === 'string' && db.type(u.type) && pos.length >= 2 && pos.every(Number.isFinite)
            ? [{ type: u.type, owner, position: pos }]
            : [];
        })
        .slice(0, 256);
  } else {
    const fought = !!cb.defender?.station;
    out.station = fought ? !!r.station : !!pl?.station;
    // which starbase and orbital structures were in the battle comes from the setup, never from the report
    out.stationFought = cb.defender?.station || null;
    out.orbitalFought = list(cb.defender?.orbital).map(o => String(o.gid));
    if (fought && r.station && Number.isInteger(r.stationLevel) && r.stationLevel >= 0) out.stationLevel = r.stationLevel;
    out.superweapons = list(r.superweapons).flatMap(w => {
      const at = typeof w?.gid === 'string' && roster.get(w.gid);
      return at && key(w.owner) === key(sides[at.side]) && at.type?.list('CategoryMask').some(m => /^super$/i.test(m))
        ? [{ gid: w.gid, owner: sides[at.side] }]
        : [];
    });
    const by = sideOf(r.planetDestroyedBy);
    if (
      r.planetDestroyed === true &&
      by &&
      pl &&
      !pl.destroyed &&
      pl.type.bool('Planet_Is_Destroyable_By_TSW', true) &&
      [...roster.values()].some(u => sides[u.side] === by && u.type && isTacticalSuperweapon(u.type))
    ) {
      out.planetDestroyed = true;
      out.planetDestroyedBy = by;
    }
  }
  if (r.credits && typeof r.credits === 'object') {
    out.credits = {};
    for (const side of [...sides, ...(cb.defender?.allies || []).map(ally => ally.faction)]) {
      const id = key(side),
        t = cb.treasury?.[id],
        v = r.credits[id];
      if (!t || !v || typeof v !== 'object' || !Number.isFinite(v.credits)) continue;
      const before = Math.max(0, t.credits || 0),
        cap = !cb.skirmishRules && Number.isFinite(t.cap) ? Math.max(before, t.cap * (t.ai ? Math.max(1, t.adjust ?? 1) : 1)) : before,
        credits = clamp(v.credits, 0, cap);
      out.credits[id] = t.ai
        ? { credits, ai: true, delta: clamp(Number.isFinite(v.delta) ? v.delta : 0, -before, cap), parts: t.parts || [] }
        : { credits, ai: false };
    }
  }
  // a story battle (LINK_TACTICAL) also hands back the story flags its plots set and the GlobalValue entries
  if (b.linkedSession) {
    if (Array.isArray(r.storyFlags)) {
      // StoryFlags stores unsigned numeric keys and signed integer values.
      // An absent or unusable snapshot must not clear the campaign counters.
      const flags = [];
      for (const entry of r.storyFlags) {
        if (!Array.isArray(entry)) continue;
        const [identifier, value] = entry;
        if (!Number.isInteger(identifier) || identifier < 0 || identifier > 4_294_967_295) continue;
        if (!Number.isInteger(value) || value < -2_147_483_648 || value > 2_147_483_647) continue;
        flags.push([identifier, value]);
        if (flags.length === 1024) break;
      }
      if (flags.length) out.storyFlags = flags;
    }
    if (r.globalValues && typeof r.globalValues === 'object') out.globalValues = plainGlobalValues(Object.entries(r.globalValues));
    if (Array.isArray(r.markedDead)) out.markedDead = r.markedDead.filter(id => typeof id === 'string' && roster.has(id)).slice(0, 1024);
  }
  // story powers and the galaxy's share of battle story rewards, from any battle
  if (r.powers && typeof r.powers === 'object') out.powers = plainPowers(r.powers);
  if (Array.isArray(r.galaxyRewards)) out.galaxyRewards = plainGalaxyRewards(r.galaxyRewards);
  // story events the battle held back (a lost mission); nothing else is ever replayed from these
  if (Array.isArray(r.storyDelayed))
    out.storyDelayed = r.storyDelayed
      .flatMap(d => (d?.type === 'STORY_MISSION_LOST' && typeof d.name === 'string' ? [{ type: d.type, name: d.name.slice(0, 128) }] : []))
      .slice(0, 16);
  if (b.setup.cheats === true) out.cheats = checkedBattleCheats(r.cheats, [...sides, ...list(cb.defender?.allies).map(ally => ally.faction)]);
  if (Array.isArray(r.upgradesBuilt))
    out.upgradesBuilt = r.upgradesBuilt
      .flatMap(u => {
        const owner = sideOf(u?.owner);
        return owner && typeof u.type === 'string' && db.type(u.type) ? [{ type: u.type, owner }] : [];
      })
      .slice(0, 64);
  return out;
}

// An Orbital Battlefront's result (see fronts.js): its surface battle's part, checked as a land battle's, and its
// space battle's when that was decided, checked as a space battle's.
function checkedOrbital(galaxy, b, r) {
  if (!r || typeof r !== 'object' || r.mode !== 'orbital') return null;
  const cb = b.setup.campaign,
    // (the story events the battle held back come with the whole, as from any land battle)
    land = r.land && checkedResult(galaxy, b, { ...r.land, ...(r.storyDelayed ? { storyDelayed: r.storyDelayed } : {}) }, { mode: 'land', cb });
  if (!land) return null;
  const space = r.space ? checkedResult(galaxy, b, r.space, { mode: 'space', cb: cb.orbital.space?.campaign }) : null;
  if (r.space && !space) return null;
  return { mode: 'orbital', planet: b.p, sides: land.sides, winner: land.winner, land, ...(space ? { space } : {}) };
}

export function channel(session, tag) {
  // What still listens. A handler that stops listening leaves this list at once: the galaxy's channel lasts the whole
  // campaign and each battle listens through it, so a handler left here would keep that battle in memory.
  const subscriptions = new Set();
  const sub = off => {
    const unsubscribe = () => {
      subscriptions.delete(unsubscribe);
      off();
    };
    subscriptions.add(unsubscribe);
    return unsubscribe;
  };
  return {
    get id() {
      return session.id;
    },
    // whether this machine hosts the session (the battle loading screen relays progress through the host)
    get host() {
      return session.host;
    },
    // the lobby connection itself (hot join listens and lists there)
    get raw() {
      return session.raw || session;
    },
    on(ev, fn) {
      if (ev === 'message')
        return sub(
          session.on('message', (from, message, wireLength) => {
            if (message && message.k === tag) fn(from, message.m, wireLength);
          })
        );
      return sub(session.on(ev, fn));
    },
    send(to, m) {
      session.send(to, { k: tag, m });
    },
    // unordered and unreliable where the link allows it (Battlefront poses), else as send
    sendFast(to, m) {
      if (session.sendFast) session.sendFast(to, { k: tag, m });
      else session.send(to, { k: tag, m });
    },
    broadcast(m, except) {
      session.broadcast({ k: tag, m }, except);
    },
    linkMode: peer => session.linkMode?.(peer),
    close() {
      for (const unsubscribe of [...subscriptions]) unsubscribe();
    }
  };
}

export class MpBattles {
  constructor(game) {
    this.game = game;
    this.count = 0;
    this.current = null;
    // the page's memory around each battle this machine fought, for bug reports: a figure that grows from battle to
    // battle means finished battles are being kept
    this.memory = [];
  }

  noteMemory({ id, mode }, key) {
    const m = typeof performance !== 'undefined' && performance.memory;
    if (!m) return;
    let entry = this.memory.find(e => e.battle === id);
    if (!entry) {
      entry = { battle: id, mode, at: Math.round(this.game.galaxy?.time || 0) };
      this.memory.push(entry);
      if (this.memory.length > 100) this.memory.shift();
    }
    entry[key] = Math.round(m.usedJSHeapSize / 1048576);
  }

  get unseatedHost() {
    return this.game.net?.lock.hostPlayer === -1;
  }

  humansOf(b) {
    return [b.attacker, b.defender, ...(b.allies || [])].filter(f => this.game.isHuman(f));
  }

  begin(b) {
    const game = this.game;
    b.id = ++this.count;
    const humans = this.humansOf(b),
      net = game.setup.net;
    b.humans = humans;
    if (b.linked) this.linkedSetup(b);
    else b.setup = b.mode === 'land' && !b.orbital ? game.landBattleSetup() : game.battleSetup();
    if (game.shipRules) b.setup.hostRules = game.shipRules;
    // (an Orbital Battlefront: the land battle's setup, carrying its space battle's, see galactic.js)
    const space = b.setup.campaign?.orbital?.space || null;
    if (game.setup.cheats === true) for (const s of [b.setup, space]) if (s) s.cheats = true;
    const spaceSetup = space || (b.mode !== 'land' ? b.setup : null);
    if (game.setup.battlefront) for (const setup of [b.setup, space]) if (setup) setup.battlefront = game.setup.battlefront;
    if (spaceSetup?.spaceShooter && game.setup.craftScale) spaceSetup.craftScale = game.setup.craftScale;
    b.local = humans.some(f => key(f) === key(game.me));
    if (game.playable(humans)) {
      // (a player a hot joiner shares is played from each of their pages)
      const peersOf = p => (p.peers?.length ? p.peers : [p.peer]),
        peers = f => game.setup.players.filter(p => p.human && !p.left && key(p.faction) === key(f)).flatMap(peersOf);
      for (const p of [...b.setup.players, ...(space?.players || [])])
        if (p.human) {
          const all = peers(p.faction);
          Object.assign(p, { peer: all[0], peers: all, name: game.playerName(p.faction) });
        }
      b.setup.seed = (Math.imul((game.setup.seed >>> 0) ^ 0x9e3779b9, 31) + b.id * 0x85ebca6b) >>> 0;
      if (space) space.seed = (b.setup.seed ^ 0x5bd1e995) >>> 0;
      b.tag = 'b' + b.id;
      const fighting = new Set(b.setup.players.flatMap(p => p.peers || []));
      // The tactical host decides mission loss. Use that same perspective on both sides
      // before comparing results, including when the campaign host is watching.
      const hostPeer = this.hostPeer(b);
      const missionPlayer = b.setup.players.find(player => player.peers?.includes(hostPeer))?.faction;
      if (missionPlayer) {
        b.setup.campaign.missionPlayer = missionPlayer;
        if (space) space.campaign.missionPlayer = missionPlayer;
      }
      const watching = game.setup.players.filter(p => p.human && !p.left).flatMap(p => peersOf(p).filter(x => !fighting.has(x)).map(x => ({ peer: x, name: p.name })));
      // a dedicated server plays no side, and still runs the battle
      if (this.unseatedHost) watching.unshift({ peer: 0, name: 'Server' });
      b.setup.spectators = watching.map(p => p.peer);
      b.setup.spectatorNames = watching.map(p => p.name);
      if (space) {
        space.spectators = b.setup.spectators.slice();
        space.spectatorNames = b.setup.spectatorNames.slice();
      }
      this.attachNetwork(b);
    }
    this.current = b;
  }

  attachNetwork(b) {
    const game = this.game;
    const net = game.setup.net;
    const space = b.setup.campaign?.orbital?.space;
    b.spectator = b.setup.spectators.includes(net.me);
    b.local = b.local || b.spectator;
    const shooterNet = tag => ({
      role: net.me === 0 ? 'host' : 'client',
      session: channel(net.session, tag),
      me: net.me,
      name: game.playerName?.(game.me) || 'Host',
      spectator: b.spectator
    });
    if (b.local && (b.setup.shooter || b.setup.spaceShooter)) {
      b.setup.shooterNet = shooterNet(b.tag);
      // (its space battle on a channel of its own, handed to the space game as it starts in its frame, see
      // orbitlink.js: the space setup itself is copied over to it)
      if (space) b.setup.orbitalNet = shooterNet(b.tag + 's');
    } else if (b.local) {
      // A co-op side has a combined display name. Keep the individual host name for pause notices.
      const hostName = game.setup.players.find(player => player.human && player.peer === 0)?.name;
      b.setup.net = { authoritative: true, session: channel(net.session, b.tag), me: net.me, spectators: b.setup.spectators, hostName };
    }
  }

  receiveBattle(battle) {
    if (this.current?.id === battle?.id) return;
    const previous = this.current;
    if (previous) {
      this.closeFrame(previous);
      for (const network of [previous.setup.net, previous.setup.shooterNet, previous.setup.orbitalNet]) network?.session?.close?.();
      this.current = this.game.battle = null;
    }
    if (!battle) return;
    const next = structuredClone(battle);
    this.count = next.id;
    next.local = true;
    next.gone = true;
    this.attachNetwork(next);
    this.current = this.game.battle = next;
    this.launch(next);
  }

  // The host chooses the map and plots for a story battle (LINK_TACTICAL).
  linkedSetup(b) {
    const game = this.game,
      request = b.linked,
      session = linkedTacticalSetup(game, request);
    linkedMapLoaded(game.story, request);
    session.setup.campaign.storyPlots = game.story?.startTactical(game.galaxy.planets[request.planet], request.mode === 'space') || [];
    session.setup.campaign.galaxy = snapshotGalaxy(game.galaxy);
    b.linkedSession = session;
    b.setup = session.setup;
  }

  left(faction, pid, gone = true) {
    const game = this.game,
      b = this.current;
    game.pendingBattle?.left?.(pid, faction, gone);
    if (!b || b.done || !gone) return;
    b.humans = b.humans.filter(f => key(f) !== key(faction));
    if (b.humans.length) return this.settle(b);
    this.autoresolve(b);
  }

  // nobody is left to fight it, or no usable report came in: resolve it the same way on every machine
  autoresolve(b) {
    const game = this.game;
    b.done = true;
    this.closeFrame(b);
    b.setup.net?.session?.close?.();
    b.setup.shooterNet?.session?.close?.();
    b.setup.orbitalNet?.session?.close?.();
    this.current = null;
    game.battle = null;
    if (game.fadeEl) game.fadeEl.style.opacity = '0';
    if (b.linkedSession) {
      // a story battle nobody can finish resolves as multiplayer always did: won by the side whose story asked for it
      game.pendingLinkedTactical = b.linked;
      resolveNetLinked(game);
      game.syncFleetViews();
      return;
    }
    game.battles.resolveFor({
      p: b.p,
      attacker: b.attacker,
      defender: b.defender,
      mode: b.mode,
      options: { records: b.records || (b.invasionIds ? game.battles.landRecords(b.invasionIds) : []) }
    });
    game.syncFleetViews();
  }

  launch(b) {
    const game = this.game;
    if (!b.local) {
      game.message(this.waitText(b));
      return;
    }
    game.planetInfo?.close();
    game.galacticLog?.close();
    game.storyDialog?.close?.();
    game.baseLayout?.close?.();
    game.menus?.closeAll?.();
    game.keys?.clear();
    if (game.mouse) game.mouse.in = false;
    game.setUIPause('mp-battle', true);
    game.audio?.hold?.();
    this.noteMemory(b, 'beforeMB');
    const frame = (b.frame = document.createElement('iframe'));
    frame.title = ownText('Tactical battle');
    frame.allow = 'autoplay';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483646;background:#000';
    this.covered = Array.from(document.body.children || []).map(el => [el, el.inert]);
    for (const [el] of this.covered) el.inert = true;
    game.tutorialFx?.leaveMode();
    game.modeSuspended = true;
    const url = new URL('../../play.html', import.meta.url);
    url.searchParams.set('mp-battle', String(b.id));
    frame.src = url.href;
    document.body.appendChild(frame);
    frame.focus();
  }

  waitText(b) {
    const g = this.game.galaxy,
      planet = g.planets[b.p],
      name = db.t(planet?.type.str('Text_ID')) || planet?.name || '';
    const names = b.humans.map(f => this.game.playerName(f)).join(', ');
    return ownText('Battle at {name}: {names}. The galaxy waits until the battle is over.', { name, names });
  }

  returned(result) {
    const b = this.current;
    if (!b || b.sent) return;
    b.sent = true;
    const battleNet = b.setup.net;
    if (b.setup.shooterNet?.role === 'client' || (battleNet?.authoritative && battleNet.me !== 0))
      return this.waitForOutcome(b);
    if (b.spectator && battleNet && !battleNet.authoritative) {
      // The battle clock waits for acknowledgments from spectators too. Release just this
      // battle seat before unloading its page. Only the fighting sides send outcomes.
      if (battleNet.me !== 0) battleNet.session.send(0, { k: 'spectatorDone' });
      return this.waitForOutcome(b);
    }
    const { galaxy, unitIds, ...report } = result || {};
    const orbital = b.setup.campaign?.orbital;
    if (!orbital && b.mode === 'space' && !b.linkedSession) report.spaceRoster = [...spaceRoster(b.setup.campaign)];
    // (an Orbital Battlefront's two parts, without the galaxy either may carry)
    for (const part of ['land', 'space'])
      if (report[part] && typeof report[part] === 'object') {
        const { galaxy: _, ...rest } = report[part];
        if (part === 'space' && orbital?.space?.campaign) rest.spaceRoster = [...spaceRoster(orbital.space.campaign)];
        report[part] = rest;
      }
    this.waitForOutcome(b);
    if (this.unseatedHost && this.game.setup.net.me === 0) return this.result(null, b.id, report);
    this.game.order({ c: 'result', id: b.id, r: report });
  }

  waitForOutcome(battle) {
    this.closeFrame(battle);
    this.game.message(ownText('Waiting for the battle to be taken into the galaxy...'));
  }

  hostPeer(b) {
    const fighting = (b.setup?.players || []).flatMap(p => p.peers || []);
    return fighting.includes(0) ? 0 : fighting.length ? Math.min(...fighting) : undefined;
  }

  // (no pid: this machine's own result, from a host without a seat)
  result(faction, id, r, pid) {
    const game = this.game,
      b = this.current;
    if (!b || b.id !== id || b.done) return;
    const peer = pid === undefined ? 0 : game.setup.players?.[pid]?.peer;
    // A spectator can host the simulation. Only the authority can commit casualties.
    const hostRun = !!(b.setup?.net?.authoritative || b.setup?.shooter || b.setup?.spaceShooter);
    if (hostRun ? peer !== 0 : !b.humans.some(f => key(f) === key(faction))) return;
    let v = null;
    try {
      v = checkedResult(game.galaxy, b, r);
    } catch (error) {
      console.error(error);
    }
    if (!v) {
      console.warn(`Battle ${id}: ignored a result from ${game.playerName?.(faction) || faction} that does not match the battle`);
      // still start the clock, so a battle whose every report is refused can't hold the galaxy forever
      b.reports ||= new Map();
      b.refused = (b.refused || 0) + 1;
      return this.settle(b);
    }
    if (hostRun) return this.finish(b, v);
    const reports = (b.reports ||= new Map()),
      report = { faction: key(faction), peer, r: v, digest: JSON.stringify(v) };
    if (!reports.has(report.faction)) reports.set(report.faction, report);
    b.first ||= report;
    if (peer === this.hostPeer(b)) b.hostReport = report;
    this.settle(b);
  }

  // Every human side has to report the same result; otherwise the tactical host's report stands.
  settle(b) {
    if (!b || b.done || !b.reports) return;
    const got = b.humans.map(f => b.reports.get(key(f))).filter(Boolean),
      split = new Set(got.map(x => x.digest)).size > 1;
    if (!split && got.length && got.length === b.humans.length) return this.finish(b, got[0].r);
    if (!split && (b.waited || 0) < REPORT_TIMEOUT) return;
    const host = this.hostPeer(b),
      hostFaction = key(this.game.setup.players?.find(p => p.human && p.peer === host)?.faction),
      fallback = b.hostReport || b.reports.get(hostFaction);
    if (fallback) {
      console.warn(
        `Battle ${b.id}: ${split ? 'the sides reported different results' : 'not every side reported a result'}; using the tactical host's report`
      );
      return this.finish(b, fallback.r);
    }
    // the host's report never came: after the wait take the first usable one, or resolve the battle if there is none
    if ((b.waited || 0) < REPORT_TIMEOUT) return;
    if (b.first) {
      console.warn(`Battle ${b.id}: the tactical host sent no result; using the first report that came in`);
      return this.finish(b, b.first.r);
    }
    console.warn(`Battle ${b.id}: no usable battle result came in; resolving the battle automatically`);
    this.autoresolve(b);
  }

  tick() {
    const b = this.current;
    if (!b || b.done || !b.reports) return;
    if ((b.waited = (b.waited || 0) + 1) >= REPORT_TIMEOUT) this.settle(b);
  }

  finish(b, r) {
    const game = this.game;
    b.done = true;
    this.closeFrame(b);

    b.setup.net?.session?.close?.();
    b.setup.shooterNet?.session?.close?.();
    b.setup.orbitalNet?.session?.close?.();
    this.current = null;
    game.battle = null;
    if (game.fadeEl) game.fadeEl.style.opacity = '0';
    if (b.linkedSession) this.finishLinked(b, r);
    else game.applyResult(r);
    game.battleEndClosed?.();
    game.galacticBattleChanged();
    game.ai?.invalidate();
    game.syncFleetViews();
    game.ui?.refresh();
    game.overview?.refresh();
    game.radar?.refresh();
  }

  finishLinked(b, r) {
    const game = this.game,
      request = b.linked,
      winning = r.winner === 'attacker' ? request.attacker : request.defender,
      plot = b.setup.tacticalStoryPlot || request.plot;
    // the side whose story asked for the battle lost it: its plots hear STORY_MISSION_LOST, as when playing alone
    if (plot && key(winning) !== key(request.player)) game.story?.queueDelayed({ type: 'STORY_MISSION_LOST', name: plot });
    finishLinkedTactical(game, b.linkedSession, r);
    game.mergeFleets?.();
  }

  closeFrame(b) {
    if (!b.frame) return;
    const child = b.frame.contentWindow?.game,
      game = this.game;
    if (child) {
      child.paused = true;
      child.over = true;
      child.missTicker?.stop?.();
      child.tacticalMovies?.dispose?.();
      child.audio?.stopMusic?.();
      child.audio?.ctx?.close?.();
      const renderer = child.renderer?.renderer || child.renderer;
      renderer?.dispose?.();
      renderer?.forceContextLoss?.();
    }
    discardFrame(b.frame);
    b.frame = null;
    // read again once the battle had time to be let go; the timer keeps only the battle's number (its setup holds what the
    // battle frame made, and would keep that frame alive until then)
    const done = { id: b.id, mode: b.mode };
    setTimeout(() => {
      if (!game.over) this.noteMemory(done, 'afterMB');
    }, 30000);
    for (const [el, inert] of this.covered || []) el.inert = inert;
    game.setUIPause('mp-battle', false);
    game.audio?.release?.();
    game.modeSuspended = false;
    startStrategicMusic(game);
    game.last = performance.now();
    game.fit();
    requestAnimationFrame(game.frame);
  }
}

// Takes a game frame away: it unloads its page first (about:blank) and only then leaves the document, so the old page
// is torn down as a page leaving, and nothing of it can outlive the frame for long (a battle frame holds its own copy
// of the game data, about 1 GB on big mods).
export function discardFrame(frame) {
  if (!frame) return;
  frame.style.display = 'none';
  frame.removeAttribute('allow');
  let gone = false;
  const remove = () => {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    frame.remove();
  };
  const timer = setTimeout(remove, 2000);
  try {
    frame.addEventListener('load', remove, { once: true });
    frame.src = 'about:blank';
  } catch {
    remove();
  }
}

export function mpBattleParent() {
  if (typeof window === 'undefined' || window.parent === window) return null;
  try {
    const parent = window.parent.game,
      b = parent?.mpBattles?.current;
    return b?.frame?.contentWindow === window ? parent : null;
  } catch {
    return null;
  }
}
