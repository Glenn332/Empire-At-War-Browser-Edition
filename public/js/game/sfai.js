// AI squadrons of a Starfighter battle: fighter and bomber waves (and the Heroes AI pilots buy with Battle Points),
// the timed Bomber Strike events, and the orders that spread AI squadrons across the battle.
// Methods of StarfighterMode (mixed in by sfmode.js); `this` is the mode.

import { RAID } from './sflandraid.js';
import { db } from '../gamedata.js';
import { simRandom } from './simrandom.js';
import { skillOf } from './sfdifficulty.js';
import { localOdds, pairBusy } from './sfdogfightai.js';
import { DS_STRIKE_HITS } from './sfdeepstrike.js';
import { sfSquadsPerSide } from './sfmodes.js';
import { spreadSquad } from './sfsquadlayout.js';
import { ELITE_BP_COST, normalizeSquadStats, strikeWeight } from './sfstats.js';

// How long a commander keeps a squadron on a reinforce or hunt order before it may send it elsewhere.
const ROLE_HOLD = 8;
// How far from a strike's bombers the squadrons sent after them or guarding them may fight.
const STRIKE_LEASH = 2000;
// A squadron that holds an area keeps a target until it is this many times the area's reach away.
const KEEP_OUT = 1.15;
// Each squadron already on an enemy makes it look this much further away to the next one choosing.
const SHARE_OUT = 1500;
// Fleet Battle: how much further an enemy counts as being, per unit of its distance from the squadron's sector centre,
// and how far from that centre the squadron's leash lets it fight.
const SECTOR_PULL = 2;
const SECTOR_LEASH = 1300;
// Fleet Battle: each wingman pair of an AI squadron holds a sector of its own. A pair in a fight takes the sector it
// has been carried toward once it is PAIR_FOLLOW of its leash from its own and that one is nearer by PAIR_NEARER; a pair
// sent to fill a short sector, or that moved, is not sent again for PAIR_SETTLE seconds.
const PAIR_SETTLE = 20;
const PAIR_FOLLOW = 0.6;
const PAIR_NEARER = 0.8;
// How far from its sector's middle the enemy a pair is given may be, in leashes (a pair keeps one it is fighting).
const PAIR_REACH = 2.5;
// How far from its sector's middle a pair may fight: more room than a squadron's, as two craft chase further.
const PAIR_LEASH = 2200;
// Elite bombers and heavy strikers go out with the bomber waves, Elite interceptors with the fighter waves.
const isBomberEntry = r => (r.kind ? r.kind === 'bomber' : /BOMBER|HEAVY/i.test(r.role || ''));
const leadOf = sq => (sq?.isSquad ? sq.fighters.find(f => !f.dead) : sq) || null;
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
// Where a craft is, or where it comes out of hyperspace while it is still on its way in.
const arrival = o => {
  const u = leadOf(o);
  return u?.hyper && !u.hyper.out && u.hyper.tx !== undefined ? { x: u.hyper.tx, y: u.hyper.ty, z: u.z } : u;
};
// Whether a squadron is there to be fought or guarded (not lost, and not on its way out).
const canFight = sq => {
  const l = sq && !sq.dead ? leadOf(sq) : null;
  return !!l && !l.hyper?.out;
};
// The Deep Strike area a squadron holds, or null for one that roams (sfdeepstrike.js deepStrikeAreas).
const areaOf = (sq, areas) => (sq.sfDuty === 'hold' && areas.find(a => a.ships.includes(sq.sfPost))) || null;
// What a squadron is there to do. An automatic attack (answering an enemy on its way) only interrupts that: it keeps
// the order it goes back to, except an attack, which `sfGoal` (the last order given here) remembers.
const goalOf = sq => (sq.order?.auto && (sq.order.resume || sq.sfGoal)) || sq.order || {};
// Gives a squadron an order, unless that is already what it is doing.
const order = (sq, kind, target) => {
  const goal = goalOf(sq);
  if (goal.kind === kind && goal.target === target) return;
  sq.sfGoal = { kind, target };
  sq.setOrder({ kind, target });
};

export const aiMethods = {
  // `near`: a Fleet Battle wave jumps in a few thousand units from this ship, facing it, instead of anywhere.
  // Bombers come only as a strike, an event: they fly for the side's commander, so they take no AI pilot's seat, and
  // what they do earns no pilot Battle Points or score.
  // `hold`: seconds the wave waits in hyperspace first.
  spawnAiWave(st, bomber = false, count = 1, near = null, hold = 0) {
    const pool = bomber ? st.fleet.aiBombers : st.fleet.aiFighters;
    const valid = pool.map(n => db.type(n)).filter(Boolean);
    if (!valid.length || !st.owner) return [];
    const spawned = [];
    const pilots = st.aiPilots?.length ? st.aiPilots : [st.owner];
    const humansOnTeam = [...this.playerState.values()].filter(x => x.player.human && x.player.team === st.team).length;
    const maxHeroes = humansOnTeam >= 4 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const pilot = bomber ? st.owner : pilots[st.aiWaveSeq++ % pilots.length] || st.owner;
      const ps = bomber ? null : this.playerState.get(pilot.id);
      let t = valid[Math.floor(simRandom() * valid.length)];
      let heroEntry = null;
      // Allow AI pilots to spend earned Battle Points to jump in as faction Hero Ships, when the commander judges it the
      // moment (see heroMoment).
      // A side with pilots on it keeps a Hero slot free for them: the AI flies a Hero only when one more still leaves one.
      if (ps && st.heroCooldown <= 0 && !(st.aiHeroCooldown > 0) && this.heroMoment(st)) {
        st.heroActives = st.heroActives.filter(h => h && !h.dead && (!h.isSquad || h.fighters.some(f => !f.dead)));
        if (st.heroActives.length + (humansOnTeam ? 1 : 0) < maxHeroes) {
          const heroPool = st.fleet.roster.filter(r => r.hero && ps.bp >= r.bp && db.type(r.key));
          if (heroPool.length) {
            heroEntry = heroPool[Math.floor(simRandom() * heroPool.length)];
            t = db.type(heroEntry.key);
            ps.bp = Math.max(0, ps.bp - heroEntry.bp);
          }
        }
      }
      // A pilot with Battle Points to spare (more than an Elite craft, and not near a Hero) sometimes flies an Elite.
      let eliteEntry = null;
      if (!heroEntry && ps && ps.bp >= ELITE_BP_COST && simRandom() < 0.25) {
        const nextHero = Math.min(...st.fleet.roster.filter(r => r.hero).map(r => r.bp));
        const saving = ps.bp >= nextHero * 0.6;
        const elites = st.fleet.roster.filter(r => r.elite && db.type(r.key) && !isBomberEntry(r));
        if (!saving && elites.length) {
          eliteEntry = elites[Math.floor(simRandom() * elites.length)];
          t = db.type(eliteEntry.key);
          ps.bp = Math.max(0, ps.bp - eliteEntry.bp);
        }
      }
      // (a Fleet Battle squadron has its sector before it comes, and comes in at that height)
      const sector = this.kind === 'bf2_fleet_battle' && !bomber ? this.freeSector(st, this.fleetSectors().length) : undefined;
      const strikeAt = bomber && this.rules.strikePoint?.(this, st);
      const at = strikeAt || this.rules.wavePoint(this, st, near, sector === undefined ? null : this.sectorPoints[sector].z);
      const sq = this.world.spawn(t, pilot, at.x, at.y, at.heading);
      if (!sq) continue;
      normalizeSquadStats(sq, !!heroEntry);
      spreadSquad(sq);
      for (const f of sq.isSquad ? sq.fighters : [sq]) f.z = at.z + (simRandom() - 0.5) * 40;
      // all squadrons jump in via EaW's native hyperspace jump-in.
      this.jumpIn(sq, { hold });
      if (heroEntry) {
        st.heroActives.push(sq);
        this.world.onEvent('sfPhaseBanner', {
          kind: 'hero_arrival',
          heroKey: heroEntry.key,
          attackerTeamId: st.team.id,
          atkTitle: 'FRIENDLY HERO ARRIVED',
          atkSubtitle: heroEntry.name.toUpperCase(),
          defTitle: 'ENEMY HERO ARRIVED',
          defSubtitle: heroEntry.name.toUpperCase()
        });
      }
      if (sector !== undefined) sq.sfSector = sector;
      sq.sfAiBomber = bomber;
      sq.sfAiTeam = st.team.id;
      if (bomber) st.aiBombers.push(sq);
      else st.aiFighters.push(sq);
      spawned.push(sq);
    }
    return spawned;
  },

  triggerBomberStrikeEvent(atkSt) {
    if (!atkSt) return;
    const waves = this.spawnAiWave(atkSt, true, 2);
    const units = [];
    for (const sq of waves) {
      const weight = strikeWeight(sq);
      for (const f of sq.isSquad ? sq.fighters : [sq]) {
        f.sfEventBomber = true; // (its hits on ships as its mode's rules say: sfmode.js damageScale)
        f.sfStrikeWeight = weight;
        units.push(f);
      }
    }
    if (!units.length) return;
    // Deep Strike: each bomber's share of the strike's work, and how much of it one torpedo does (sfdeepstrike.js).
    if (this.kind === 'deep_strike')
      for (const f of units) {
        f.sfLoad = 1 / units.length;
        f.sfLoadHit = f.sfLoad / DS_STRIKE_HITS;
      }
    this.activeEvent = {
      kind: 'bomber_raid',
      attackerTeamId: atkSt.team.id,
      units,
      expiresAt: this.time + (this.world.sfLand ? RAID.strikeTime : this.rules.strikeTime)
    };
    // Both commanders answer it at once (see directAiWaves).
    for (const st of this.teamState.values()) st.cmdNext = 0;
    this.world.onEvent('sfPhaseBanner', {
      kind: 'bomber_raid',
      attackerTeamId: atkSt.team.id,
      atkTitle: 'FRIENDLY BOMBER STRIKE',
      atkSubtitle: 'PROTECT THE BOMBERS',
      defTitle: 'ENEMY BOMBER STRIKE',
      defSubtitle: 'INTERCEPT THE BOMBERS'
    });
  },

  // The commander's difficulty for one side: that of its AI owner (the hardest AI opponent's for a human-owned side).
  commandSkill(st) {
    return skillOf(this.world, st.owner);
  },

  // Whether now is the moment for this side's AI pilots to spend Battle Points on a Hero.
  // Eager (Easy) buys as soon as it can. Measured (Medium) holds off through the opening minute and a half.
  // Tactical (Hard) buys to win a phase: in Flash Action when either side is on offense (to drive the push home, or to
  // break the enemy's) or when the morale bar is running against it; in Fleet Battle when level or behind on tickets,
  // or once the battle is four minutes old.
  heroMoment(st) {
    const timing = this.commandSkill(st).heroTiming;
    if (timing === 'eager') return true;
    if (timing === 'measured') return this.phase !== 'dogfight' || this.time > 90;
    return this.rules.heroMoment(this, st);
  },
  // (the Tactical answer in each mode: MODE_RULES heroMoment)
  flashHeroMoment(st) {
    if (this.attackerTeamIdx >= 0 && this.phase !== 'dogfight') return true;
    const against = st.index === 0 ? -this.morale : this.morale;
    return against > 40;
  },
  deepStrikeHeroMoment(st) {
    // Attackers buy for the final assault (the last phase); defenders once the raiders reach the target itself.
    const t = this.deepStrikeSides().def?.target;
    const hurt = t && t.maxHealth > 0 && this.variant !== 'convoy' ? t.health / t.maxHealth : 1;
    return st.attacking ? this.dsPhase >= 3 : this.dsPhase >= 2 || hurt < 0.6;
  },
  bf2HeroMoment(st) {
    const enemy = this.otherTeam(st);
    // Fleet Battle: when level or behind on tickets, or once the battle is four minutes old.
    return !enemy || st.tickets <= enemy.tickets || this.time > 240;
  },

  // What a side's bombers go for: anti-fighter escorts, then the raider, frigates, line capital ships, the Flagship.
  bomberTargetOf(enemy) {
    // A Fleet Battle bomber strike goes for its own target (sffleetbattle.js).
    const strike = this.story?.kind === 'strike' ? this.story.victim : null;
    if (strike && !strike.dead && strike.player?.team === enemy.team) return strike;
    // A convoy: whichever ships the phase is about.
    if ((this.variant === 'convoy' || this.variant === 'ground') && !enemy.attacking) return this.deepStrikeShips()[0] || null;
    return (
      enemy.escorts.find(e => e && !e.dead) ||
      (enemy.raider && !enemy.raider.dead ? enemy.raider : null) ||
      enemy.frigates.find(f => f && !f.dead) ||
      enemy.capitals.find(c => c && !c.dead) ||
      (enemy.flagship && !enemy.flagship.dead ? enemy.flagship : null) ||
      (enemy.target && !enemy.target.dead ? enemy.target : null)
    );
  },

  // Whether a bomber strike by `atkSt` has an opening: few defending fighters (AI or human) within 1800 of the
  // bombers' first target, or the anti-fighter escorts gone and only a handful of fighters left to stop it.
  strikeWindow(atkSt) {
    const defSt = this.otherTeam(atkSt);
    const target = defSt && this.bomberTargetOf(defSt);
    if (!target) return true;
    let defenders = 0;
    for (const sq of this.world.squads) {
      if (sq.dead || sq.player?.team !== defSt.team) continue;
      for (const f of sq.fighters) if (!f.dead && !f.hyper && dist2(f, target) < 1800 * 1800) defenders++;
    }
    const escorts = defSt.escorts.filter(e => e && !e.dead).length;
    return defenders <= 2 || (escorts === 0 && defenders <= 4);
  },

  // Called when the bomber strike timer runs out (and then every 3 seconds while held): true to hold the strike. A
  // commander holds it while there is no opening, for at most its difficulty's strikeHold seconds per strike (and in
  // Deep Strike DS_STRIKE_HOLD).
  holdBomberStrike(atkSt) {
    const max = Math.min(this.commandSkill(atkSt).strikeHold, this.rules.strikeHold);
    atkSt.strikeHeld = atkSt.strikeHeld || 0;
    if (max <= 0 || atkSt.strikeHeld >= max || this.strikeWindow(atkSt)) {
      atkSt.strikeHeld = 0;
      return false;
    }
    atkSt.strikeHeld += 3;
    return true;
  },

  // Each side's commander (every 2 seconds, or less often at lower difficulties, and at once when a stage changes or a
  // strike jumps in). It decides which squadrons do what: it gives them goals and never says how to fly. A squadron
  // keeps its goal until it is done, and an order is never given twice (that would start its flying afresh). A
  // squadron a person flies gets no orders and no leash.
  directAiWaves() {
    for (const sq of this.world.squads) if (sq.sfLeash && this.flownByPilot(sq)) sq.sfLeash = sq.sfStrike = null;
    for (const st of this.teamState.values()) {
      const enemy = this.otherTeam(st);
      if (!enemy) continue;
      const cmd = this.commandSkill(st);
      const stage = `${this.phase} ${this.attackerTeamIdx} ${this.dsPhase || 0}`;
      if (st.cmdStage !== stage) {
        st.cmdStage = stage;
        st.cmdNext = 0;
        for (const sq of st.aiFighters) {
          sq.cmdUntil = 0;
          sq.sfLeash = sq.sfPost = null;
        }
      }
      const areas = this.kind === 'deep_strike' ? this.deepStrikeAreas() : [];
      if (areas.length) this.shareDuties(st, areas);
      if (this.time >= (st.cmdNext || 0)) {
        st.cmdNext = this.time + cmd.commandEvery - 0.01;
        this.commandSide(st, enemy, cmd, areas);
      }
      this.moveLeashes(st, areas);
    }
  },

  // Whether a person is flying this squadron.
  flownByPilot(sq) {
    return !!sq.direct || (sq.sfPlayerOwner !== undefined && !!sq.player?.human) || (sq.fighters || []).some(f => f.direct || this.world.isPossessed(f));
  },

  // Deep Strike: about two thirds of a side's squadrons hold the area round the objective and the rest roam. A
  // squadron's duty lasts as long as it does, except that a roaming one starts to hold when too few are left that do.
  // Each squadron that holds is posted to one of the objective's ships, as many to each area as to the others.
  shareDuties(st, areas) {
    const squads = st.aiFighters.filter(sq => !sq.dead && leadOf(sq) && !this.flownByPilot(sq));
    const want = squads.length <= 2 ? squads.length : Math.round((squads.length * 2) / 3);
    let holding = squads.filter(sq => sq.sfDuty === 'hold').length;
    for (const duty of [undefined, 'roam'])
      for (const sq of squads)
        if (sq.sfDuty === duty && holding < want) {
          sq.sfDuty = 'hold';
          holding++;
        }
    const posted = new Map(areas.map(a => [a, 0]));
    const unposted = [];
    for (const sq of squads) {
      if (!sq.sfDuty) sq.sfDuty = 'roam';
      if (sq.sfDuty !== 'hold') continue;
      const a = areaOf(sq, areas);
      if (a) posted.set(a, posted.get(a) + 1);
      else unposted.push(sq);
    }
    for (const sq of unposted) {
      const l = arrival(leadOf(sq));
      const a = areas.reduce((b, q) => (posted.get(q) < posted.get(b) || (posted.get(q) === posted.get(b) && dist3(q, l) < dist3(b, l)) ? q : b));
      sq.sfPost = a.ships[posted.get(a) % a.ships.length];
      posted.set(a, posted.get(a) + 1);
    }
  },

  // The Fleet Battle's sector points, one set for both sides, sized for a full side's squadrons, or the most either has had
  // at once if that is more (so a squadron's sector stays where it is as others come and are lost).
  fleetSectors() {
    let n = sfSquadsPerSide(this.kind, this.options);
    for (const t of this.teamState.values()) n = Math.max(n, t.aiFighters.filter(q => q && !q.dead).length);
    if (!(n <= (this.sectorCount || 0))) this.sectorCount = n;
    if (this.sectorPoints?.length !== Math.max(4, this.sectorCount)) this.sectorPoints = this.bf2Sectors(this.sectorCount);
    return this.sectorPoints;
  },

  // A sector no living squadron of the side holds, or the next in turn when all are held.
  freeSector(st, count) {
    const held = new Set(st.aiFighters.filter(q => q && !q.dead && q.sfSector !== undefined).map(q => q.sfSector % count));
    for (let i = 0; i < count; i++) if (!held.has(i)) return i;
    return ++st.sectorSeq % count;
  },

  // Keeps the leashes on what they are for, as it moves (`sq.sfLeash`: { x, y, z, r }, or null to roam; the fighter AI
  // only reads it). In a Fleet Battle a squadron is held to its sector. In Deep Strike a squadron sent after bombers or
  // guarding them is held to the bombers themselves, so coming back takes it to them, and one that holds is held to its
  // area.
  moveLeashes(st, areas) {
    for (const sq of st.aiFighters) {
      if (sq.dead) continue;
      if (!canFight(sq.sfStrike)) sq.sfStrike = null;
      let c = null,
        r = 0;
      if (this.kind === 'deep_strike' && !this.flownByPilot(sq)) {
        if (sq.sfStrike) {
          c = arrival(leadOf(sq.sfStrike));
          r = STRIKE_LEASH;
        } else {
          c = areaOf(sq, areas);
          r = c ? c.r : 0;
        }
      }
      if (this.kind === 'bf2_fleet_battle' && !this.flownByPilot(sq) && sq.sfSector !== undefined && !sq.sfStrike) {
        const at = this.fleetSectors();
        c = at[sq.sfSector % at.length];
        r = SECTOR_LEASH;
      }
      if (!c) sq.sfLeash = null;
      else sq.sfLeash = Object.assign(sq.sfLeash || {}, { x: c.x, y: c.y, z: c.z || 0, r });
    }
    if (this.kind === 'bf2_fleet_battle') this.pairSectors(st);
  },

  // Fleet Battle: gives each wingman pair of the side's AI squadrons that the commander left free to split (pairFoes) a
  // sector of its own (`sq.sfPairAt`, by the pair's first craft: { s, moved, x, y, z, r, head, foe }; the fighter AI
  // reads it as the pair's leash, and `foe` as the pair's target). A new pair takes the sector the fewest of the side's
  // pairs hold (a squadron's first pair its squadron's own while that is so), nearest first.
  // A pair in a fight (chasing or chased: pairBusy) that has been carried out toward another sector takes that sector
  // as its own, so it is never called back from a chase. Then each sector left with fewer than its share gets a pair
  // that is not in a fight from the nearest sector with more than its share, so the side's pairs stay spread over the
  // battle's width and height.
  pairSectors(st) {
    const at = this.fleetSectors(),
      count = new Array(at.length).fill(0),
      all = [],
      fresh = [];
    for (const sq of st.aiFighters) {
      if (sq.dead || !sq.sfLeash || !sq.sfPairs?.length || !sq.sfPairAt) {
        sq.sfPairAt = null;
        continue;
      }
      const was = sq.sfPairAt,
        now = {};
      sq.sfPairs.forEach((p, n) => {
        const head = p[0];
        if (!head || head.dead) return;
        const k = was[head.id];
        if (k && k.s < at.length) {
          k.head = head;
          k.pair = p;
          now[head.id] = k;
          count[k.s]++;
          all.push(k);
        } else fresh.push({ sq, now, head, p, first: n === 0 });
      });
      sq.sfPairAt = now;
    }
    // (no sector holds more than its share, `high`: a pair goes to the nearest with room, never across the battle)
    const high = Math.max(1, Math.ceil((all.length + fresh.length) / at.length)),
      nearestRoom = (from, s) => {
        for (let i = 0; i < at.length; i++) if ((count[i] < high || i === s) && (s < 0 || dist3(at[i], from) < dist3(at[s], from))) s = i;
        return s;
      };
    for (const { sq, now, head, p, first } of fresh) {
      const own = sq.sfSector % at.length;
      const s = nearestRoom(head, first && count[own] < high ? own : -1);
      const k = { s, moved: this.time, x: 0, y: 0, z: 0, r: PAIR_LEASH, head, pair: p, foe: null };
      now[head.id] = k;
      count[s]++;
      all.push(k);
    }
    // (a pair in a fight moves its sector with the fight; one out of a fight and far from its sector takes the nearest
    // sector with room for it)
    for (const k of all) {
      k.busy = pairBusy(this.world, k.pair);
      if (dist3(k.head, at[k.s]) < PAIR_LEASH * (k.busy ? PAIR_FOLLOW : 1)) continue;
      let s = k.s;
      if (k.busy) { for (let i = 0; i < at.length; i++) if (dist3(at[i], k.head) < dist3(at[s], k.head)) s = i; }
      else s = nearestRoom(k.head, k.s);
      if (s === k.s || dist3(at[s], k.head) > dist3(at[k.s], k.head) * PAIR_NEARER) continue;
      count[k.s]--;
      count[s]++;
      k.s = s;
      k.moved = this.time;
    }
    // (a sector short of pairs gets the nearest pair out of a fight from a sector with two more than it, and more than
    // its share)
    const low = Math.floor(all.length / at.length);
    for (let s = 0; s < at.length; s++) {
      if (count[s] >= low && count[s] > 0) continue;
      let give = null;
      for (const k of all) {
        if (k.busy || count[k.s] < count[s] + 2 || count[k.s] <= low || this.time - k.moved < PAIR_SETTLE) continue;
        if (!give || dist3(k.head, at[s]) < dist3(give.head, at[s])) give = k;
      }
      if (!give) continue;
      count[give.s]--;
      count[s]++;
      give.s = s;
      give.moved = this.time;
      give.foe = null;
    }
    for (const k of all) Object.assign(k, { x: at[k.s].x, y: at[k.s].y, z: at[k.s].z || 0 });
  },

  // Fleet Battle: the enemy craft each wingman pair of `squads` goes after (sfPairAt's `foe`): one in reach of the pair's
  // own sector (the enemy's squadrons are split into pairs too, so a squadron is no target), the nearest to the pair,
  // with every pair already on one putting it further away. A pair keeps its enemy while that is still in reach, or
  // while the pair is in a fight.
  pairFoes(squads, foes, points) {
    const pairs = squads.flatMap(sq => Object.values(sq.sfPairAt).filter(k => k.head && !k.head.dead));
    if (!pairs.length) return;
    const reach = PAIR_LEASH * PAIR_REACH,
      home = k => points[k.s % points.length],
      near = new Map();
    // (the enemy craft by the sector they are in reach of, so each pair looks only at its own)
    for (const q of foes)
      for (const e of q.isSquad ? q.fighters : [q]) {
        if (e.dead || e.hyper) continue;
        for (let i = 0; i < points.length; i++)
          if (dist3(e, points[i]) < reach) {
            if (!near.has(i)) near.set(i, []);
            near.get(i).push(e);
          }
      }
    const on = new Map();
    const fresh = [];
    for (const k of pairs) {
      const e = k.foe;
      if (e && !e.dead && !e.hyper && (k.busy || dist3(e, home(k)) < reach)) on.set(e, (on.get(e) || 0) + 1);
      else fresh.push(k);
    }
    for (const k of fresh) {
      let best = null,
        bs = Infinity;
      for (const e of near.get(k.s % points.length) || []) {
        const s = dist3(k.head, e) + (on.get(e) || 0) * SHARE_OUT;
        if (s < bs) {
          bs = s;
          best = e;
        }
      }
      k.foe = best;
      if (best) on.set(best, (on.get(best) || 0) + 1);
    }
  },

  // One side's orders, the most important first: strikes are answered and escorted at every difficulty, then come
  // help for outnumbered pilots and the hunt for strays (as the difficulty allows), then each mode's own work.
  // `areas` are Deep Strike's (none in the other modes).
  commandSide(st, enemy, cmd, areas) {
    const bomberTarget = this.bomberTargetOf(enemy);
    for (const sq of st.aiBombers) if (!sq.dead && bomberTarget && !this.flownByPilot(sq)) order(sq, 'attack', bomberTarget);

    const squads = st.aiFighters.filter(sq => sq && !sq.dead && leadOf(sq) && !this.flownByPilot(sq));
    const pool = new Set(squads);
    // How many of the side's squadrons are on each target.
    const taken = new Map();
    const take = (sq, target) => {
      pool.delete(sq);
      taken.set(target, (taken.get(target) || 0) + 1);
    };
    const give = (sq, kind, target, hold = 0) => {
      take(sq, target);
      if (hold) sq.cmdUntil = this.time + hold;
      order(sq, kind, target);
    };
    const gap = (o, at) => dist3(arrival(leadOf(o)), at);
    const nearest = (at, from) => {
      let best = null;
      for (const o of from) if (!best || gap(o, at) < gap(best, at)) best = o;
      return best;
    };
    // Whether `at` is in the area this squadron holds (any point is, for one that roams).
    const inArea = (sq, at, reach = 1) => {
      const a = areaOf(sq, areas);
      return !a || dist3(at, a) <= a.r * reach;
    };

    // 1. Strikes: squadrons go after the enemy's bombers and others guard ours, at least one each while there are any
    // to send. One already on it stays. A new one is the nearest, those in flight with nothing better to do first.
    const strike = (kind, bombers) => {
      const marks = bombers.filter(canFight);
      const on = new Map(marks.map(b => [b, 0]));
      let left = marks.length ? cmd.interceptors : 0;
      for (const sq of [...pool])
        if (left > 0 && on.has(sq.sfStrike)) {
          on.set(sq.sfStrike, on.get(sq.sfStrike) + 1);
          give(sq, kind, sq.sfStrike);
          left--;
        }
      for (; left > 0 && pool.size; left--) {
        const mark = marks.reduce((b, q) => (on.get(q) < on.get(b) ? q : b));
        const here = [...pool].filter(sq => !leadOf(sq).hyper),
          free = here.filter(sq => !(sq.cmdUntil > this.time));
        const sq = nearest(arrival(leadOf(mark)), free.length ? free : here.length ? here : pool);
        sq.cmdUntil = 0;
        sq.sfStrike = mark;
        on.set(mark, on.get(mark) + 1);
        give(sq, kind, mark);
      }
    };
    for (const sq of squads) if (!canFight(sq.sfStrike)) sq.sfStrike = null;
    strike('attack', enemy.aiBombers);
    strike('guard', st.aiBombers);
    for (const sq of pool) sq.sfStrike = null;

    // Squadrons keep a reinforce or hunt order for ROLE_HOLD seconds while its target lives, and one that holds an area
    // only while the target is there.
    for (const sq of [...pool]) {
      const t = goalOf(sq).target;
      if (sq.cmdUntil > this.time && canFight(t) && inArea(sq, arrival(leadOf(t)), KEEP_OUT)) take(sq, t);
    }
    // Sends a squadron at `foe` to help at `at`: one that roams, or else one whose area `foe` is in.
    const send = (foe, at) => {
      const there = arrival(leadOf(foe));
      const roam = [...pool].filter(sq => !areaOf(sq, areas));
      const from = roam.length ? roam : [...pool].filter(sq => inArea(sq, there));
      const sq = from.find(q => goalOf(q).target === foe) || nearest(at, from);
      if (sq) give(sq, 'attack', foe, ROLE_HOLD);
      return !!sq;
    };
    const foes = this.world.squads.filter(q => q.player?.team === enemy.team && canFight(q));
    const enemyFighters = foes.filter(q => !enemy.aiBombers.includes(q));
    // Outside Fleet Battle only the hunt below goes looking for human pilots (Easy has none). A squadron that holds an
    // area still fights the ones who come into it.
    const enemyAi = enemyFighters.filter(q => enemy.aiFighters.includes(q));

    // 2. Reinforce: the friendly pilot (AI or human) most outnumbered where it is fighting, by at least two, gets help:
    // up to the commander's `reinforce` squadrons, sent at the enemy squadron closest to that pilot.
    if (cmd.reinforce > 0 && pool.size) {
      let worst = null,
        worstBy = 1;
      for (const sq of this.world.squads) {
        if (sq.dead || sq.player?.team !== st.team) continue;
        const l = leadOf(sq);
        if (!l || l.hyper) continue;
        const o = localOdds(this.world, l);
        const by = o.foes - (o.friends + 1);
        if (by > worstBy) {
          worstBy = by;
          worst = l;
        }
      }
      const foe = worst && nearest(worst, foes);
      for (let k = 0; k < cmd.reinforce && foe; k++) if (!send(foe, worst)) break;
    }

    // 3. Hunt strays: an enemy human pilot with no other friendly squadron within 1500 and away from their own ships
    // draws one squadron. At Medium only once they have strayed deep, past the middle of the battle.
    if (cmd.huntStrays > 0 && pool.size) {
      const mid = (this.world.min.x + this.world.max.x) * 0.5;
      for (const ps of this.playerState.values()) {
        if (!ps.player.human || ps.player.team !== enemy.team || !ps.squad || ps.squad.dead) continue;
        const l = leadOf(ps.squad);
        if (!l || l.hyper) continue;
        const o = localOdds(this.world, l);
        if (o.others > 0 || o.nearShip) continue;
        const deep = enemy.index === 0 ? l.x > mid : l.x < mid;
        if (cmd.huntStrays < 1 && !deep) continue;
        if (!taken.get(ps.squad) && send(ps.squad, l)) break;
      }
    }

    // 4. The mode's own work, with the squadrons that are left.
    if (this.kind === 'bf2_fleet_battle') {
      // Fleet Battle: every squadron looks for enemy squadrons. Each has its own part of the battle (its sector) and
      // leans toward the enemies in it, so the fights are spread all over. Of the ships only the focus-fire corvettes
      // are worth attacking, when there are no enemy squadrons.
      const points = this.fleetSectors();
      for (const sq of squads) if (sq.sfSector === undefined) sq.sfSector = this.freeSector(st, points.length);
      // (the squadrons with nothing more pressing to do split into their wingman pairs, each with its own sector and
      // its own enemy: pairSectors, pairFoes)
      const free = new Set(pool);
      this.pairOff([...pool], enemyFighters, taken, give, (sq, at) => SECTOR_PULL * dist3(at, points[sq.sfSector % points.length]));
      const corvettes = enemy.escorts.filter(u => u && !u.dead && !u.hyper && u.sfFocus);
      if (corvettes.length)
        for (const sq of [...pool]) {
          give(sq, 'attack', nearest(arrival(leadOf(sq)), corvettes));
          free.delete(sq);
        }
      for (const sq of squads) sq.sfPairAt = free.has(sq) ? sq.sfPairAt || {} : null;
      this.pairFoes(squads.filter(sq => sq.sfPairAt), enemyFighters, points);
      return;
    }
    if (this.kind === 'deep_strike') {
      // Deep Strike: the squadrons that hold an area fight what comes into it. While nothing does, the attackers attack
      // the objective and the defenders guard it. One of two or more attacking squadrons always attacks it.
      const work = st.attacking ? 'attack' : 'guard';
      const hold = [...pool].filter(sq => areaOf(sq, areas));
      if (st.attacking && hold.length > 1) {
        const sq = hold.find(q => goalOf(q).target === q.sfPost) || hold.reduce((b, q) => (gap(q, q.sfPost) < gap(b, b.sfPost) ? q : b));
        give(sq, work, sq.sfPost);
      }
      for (const sq of hold) {
        if (!pool.has(sq)) continue;
        this.pairOff(
          [sq],
          enemyFighters.filter(q => inArea(sq, arrival(leadOf(q)), goalOf(sq).target === q ? KEEP_OUT : 1)),
          taken,
          give
        );
        if (pool.has(sq)) give(sq, work, sq.sfPost);
      }
      this.pairOff([...pool], enemyAi, taken, give);
      const ship = this.deepStrikeShips()[0];
      if (ship) for (const sq of [...pool]) give(sq, work, ship);
      return;
    }
    // Flash Action: one squadron guards the fleet's first frigate (or the Flagship) and two attack the enemy's
    // objective while on offense (one otherwise), each while another squadron stays free for dogfights.
    const attackCount = this.phase !== 'dogfight' && this.attackerTeamIdx === st.index ? 2 : 1;
    const guardShip = [...st.frigates, st.flagship].find(u => u && !u.dead);
    if (guardShip && pool.size > 1)
      give([...pool].find(q => goalOf(q).kind === 'guard' && goalOf(q).target === guardShip) || nearest(guardShip, pool), 'guard', guardShip);
    for (let k = 0; k < attackCount && bomberTarget && pool.size > 1; k++)
      give([...pool].find(q => goalOf(q).kind === 'attack' && goalOf(q).target === bomberTarget) || nearest(bomberTarget, pool), 'attack', bomberTarget);
    this.pairOff([...pool], enemyAi, taken, give);
    if (bomberTarget) for (const sq of [...pool]) give(sq, 'attack', bomberTarget);
  },

  // Sends each of `squads` against one of `foes`, sharing them out: the nearest, with every squadron already on one
  // putting it SHARE_OUT further away (and `lean`, if given, adding what else counts). One that has its full share
  // (two, or more when there are more squadrons than that to go round) takes no more while others have room. A squadron
  // keeps its target unless it has too many on it or another would be much better.
  pairOff(squads, foes, taken, give, lean = null) {
    if (!foes.length) return;
    const score = (sq, foe) => {
      const at = arrival(leadOf(foe));
      return dist3(arrival(leadOf(sq)), at) + (taken.get(foe) || 0) * SHARE_OUT + (lean ? lean(sq, at) : 0);
    };
    const full = Math.max(2, Math.ceil(squads.length / foes.length));
    const pick = sq => (foes.some(q => (taken.get(q) || 0) < full) ? foes.filter(q => (taken.get(q) || 0) < full) : foes).reduce((b, q) => (score(sq, q) < score(sq, b) ? q : b));
    const fresh = [];
    for (const sq of squads) {
      const t = goalOf(sq).target;
      if (foes.includes(t) && ((taken.get(t) || 0) < full || pick(sq) === t) && score(sq, t) <= score(sq, pick(sq)) * 2 + SHARE_OUT) give(sq, 'attack', t);
      else fresh.push(sq);
    }
    for (const sq of fresh) give(sq, 'attack', pick(sq));
  }
};
