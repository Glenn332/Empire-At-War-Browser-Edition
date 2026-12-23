// One craft's decision, start to finish.
//
// By the Starfighter rules every AI craft decides for itself, each step. The first of these that applies is what it flies:
//   1. a missile about to hit: break for it;
//   2. its own defence: someone on its tail or shooting it (defence.js startDefence, reviewDefence);
//   3. the turn away after it passes its target (extend), or falling back, hurt and outnumbered;
//   4. the pilot's orders, in a squadron a person leads (attack my target, cover me);
//   5. its friends: a pursuer dragged past it, or whoever is attacking its wingman (targets.js pairAttacker);
//   6. getting back inside its squadron's leash (Squad.leash);
//   7. its own fight: the target it or its pair chose (targets.js sfTarget);
//   8. its squadron's job: the target, ship or place its commander sent it to (travel.js sfDestination);
//   9. nothing at all to do: looking for a fight (travel.js seekTarget).
// Orders and leashes choose where 6 to 9 go. They never touch 1 to 5, so a new order cannot pull a craft out of its
// own defence or its wingman's. Staying off hulls and other craft, inside the map and between the altitude limits
// bends whichever of them is flown (steering.js, and the host's flight). Craft flown by a person are steered by none of it.
//
// A squadron travels together and fights in pairs. A craft whose wingman is gone pairs up with another left alone, and
// an odd one out joins a pair. Nothing a craft does in a fight is copied by the rest of its squadron: those with
// nothing to fight fly on behind the first craft that is also travelling, never behind one that is fighting.
import { SHIP_ROLE } from './roles.js';
import { between, detUnitRand } from './geometry.js';
import { pilotOf } from './situation.js';
import { chasedBy } from './awareness.js';
import { avoidScenery, clearArrivals, governSpeed } from './steering.js';
import {
  breakFromSix,
  considerRetreat,
  defendSelf,
  dodgeMissiles,
  feelDamage,
  flyEvade,
  flyRetreat,
  shakeMissiles,
  watchSix
} from './defence.js';
import { leashOf, pairUp, rtsTarget, sfTarget, shipOfSquad, shipOrder } from './targets.js';
import { burstAllowsFire, flyAttackRun, flyDash, flyExtend, flyPursuit } from './attack.js';
import { flyFormation, flyPatrol, travel } from './travel.js';

// By the Starfighter rules a squadron all of whose craft are far from every pilot decides every second step, and one
// further still every third: too far off for the pilot to see a difference. The pilots are the people flying, on whichever
// page, each where their craft is (or was, until they fly again). The craft of a squadron decide on the same step, as they
// go by each other. With nobody flying yet, every craft decides every step, and one sent at a ship always does.
const THINK_FAR = 3500,
  THINK_FURTHER = 6000,
  THINK_MOST = 0.15; // (seconds: a longer gap is a craft that was not being decided, and starts afresh)

// Craft u's decision over step `dt`, from its task `T`: its order (steer), or null when it is to be flown some other way.
// (The host fills T.squad, lead, mode, tgt, top, low, gzBase, protectUnit and exactTarget; host.look the rest.)
export function flyPilot(B, u, dt, T) {
  const fg = pilotOf(B, u);
  if (!B.starfighter || !T.squad) return decide(B, u, fg, dt, T);
  // (between decisions it flies and fires by its last one, every step)
  const since = fg.thinkDt + dt,
    held = fg.held;
  if (held && since < THINK_MOST && !thinksNow(B, T.squad, T.tgt)) {
    fg.thinkDt = since;
    if (held.fireAt?.dead) held.fireAt = null;
    return held;
  }
  fg.thinkDt = 0;
  return (fg.held = decide(B, u, fg, since < THINK_MOST ? since : dt, T));
}

function thinksNow(B, squad, tgt) {
  if (squad.thinkAt === B.time) return squad.thinks;
  squad.thinkAt = B.time;
  // (by its nearest craft: its wingman pairs may be far apart)
  let near = Infinity;
  for (const p of B.pilots) for (const f of squad.fighters) if (!f.dead) near = Math.min(near, (p.x - f.x) ** 2 + (p.y - f.y) ** 2);
  const at = squad.order === 'attack' && squad.orderTarget ? squad.orderTarget : tgt,
    strikes = !!at && !at.isSquad && !at.isFighter;
  const every = strikes || near === Infinity || !(near > THINK_FAR ** 2) ? 1 : near > THINK_FURTHER ** 2 ? 3 : 2;
  return (squad.thinks = every === 1 || (Math.round(B.time * 30) + squad.id) % every === 0);
}

function decide(B, u, fg, dt, T) {
  B.host.look(u, T);
  const o = choose(B, u, fg, dt, T);
  if (o && B.starfighter) {
    const low = B.host.takeCover ? hugGround(B, u, fg, o) : false;
    clearArrivals(B, u, o, T.top);
    avoidScenery(B, u, fg, o);
    // (above a planet or moon below the battle, where it is going and where it is)
    if (Number.isFinite(o.gz) && !(low && B.host.clearLow(u, o))) o.gz = Math.max(o.gz, B.host.floorAt(o.gx, o.gy), B.host.floorAt(u.x, u.y), B.host.floorAhead?.(u, o.gx, o.gy) ?? -Infinity);
  }
  const foe = foeOf(fg);
  return governSpeed(B, u, fg, skillFor(B, u, foe), o, T.top, dt, foe);
}

// Over a land map, whether craft u is to fly lower than craft keep to by themselves: after a target that does, or to get
// away from a pursuer among what stands and rises there. Every difficulty does both. A better pilot thinks of cover more
// often (`cover`) and flies closer to what is round it (`lowClear`).
const HIDE_TIME = 9, // how long it keeps low, while the pursuer is still there...
  HIDE_REST = 5, // ...and how long after that, or after it did not think of it, before it thinks of it again
  HIDE_FROM = 1300, // from a pursuer no further off than this...
  HIDE_NEAR = 400; // ...and round a corner only from one further off than this: a nearer one sees round it
function hugGround(B, u, fg, o) {
  const by = fg.evadeTimer > 0 && fg.evadeThreat ? fg.evadeThreat : fg.chaser || fg.sixThreat,
    now = B.time,
    busy = fg.evadeTimer > 0 && (fg.evadeMode === 'missile' || fg.evadeMode === 'brake_trap');
  const off = by && !by.dead ? between(u, by) : Infinity;
  if (off < HIDE_FROM && !busy && (u.role.role !== SHIP_ROLE.BOMBER || fg.evadeTimer > 0)) {
    // (only from down there: over the roofs and hilltops it is hit before it gets behind one)
    if (!(fg.coverAt > now) && B.host.isLow(u)) {
      fg.covers = detUnitRand(u, now, 91) < (u.skill.cover || 0);
      fg.coverAt = now + (fg.covers ? HIDE_TIME + HIDE_REST : HIDE_REST);
      fg.coverTo = null;
    }
    // (its breaks and turns are as ever, but down among it all; round a corner, where one hides it)
    if (fg.covers && fg.coverAt - now > HIDE_REST && B.host.isLow(u)) return (off > HIDE_NEAR && B.host.takeCover(u, by, fg, o)) || true;
  }
  return !!fg.foe && !fg.foe.dead && !(fg.evadeTimer > 0) && !(fg.extendTimer > 0) && B.host.isLow(fg.foe);
}

// The difficulty craft u flies at: against a person's craft its row for that, which gives runs and breaks that are easy to
// follow.
const skillFor = (B, u, foe) => (foe && !foe.dead && B.starfighter && foe.flown ? u.skillVsHuman : u.skill);

// The craft a craft is dealing with right now: the pilot chasing it (Easy and Medium), whoever it is evading, the one it
// just passed, or its target.
const foeOf = fg => (fg.chaser ? fg.chaser : fg.evadeTimer > 0 ? fg.evadeThreat : fg.extendTimer > 0 ? fg.extendFrom : fg.foe);

// A craft's decision, in stages: what it has taken and what is coming at it (feelDamage, dodgeMissiles, shakeMissiles,
// watchSix, defendSelf), then the first of these that applies: an evasion or a break under way, falling back, its target,
// the ship it was sent at, and travelling.
function choose(B, u, fg, dt, T) {
  readTask(B, u, fg, dt, T);
  const { sf, squad, lead, mode } = T;
  feelDamage(B, u, fg, T, dt);
  dodgeMissiles(B, u, fg, T);
  shakeMissiles(B, u, fg, T);
  if (T.doScan) watchSix(B, u, fg, T);
  if (sf) defendSelf(B, u, fg, T, dt);
  else breakFromSix(B, u, fg, T);
  if (fg.evadeTimer > 0) return flyEvade(B, u, fg, T, dt);
  if (fg.extendTimer > 0) return flyExtend(B, u, fg, T, dt);
  fg.retreatCd = Math.max(0, (fg.retreatCd || 0) - dt);
  if (fg.retreatTimer > 0) return flyRetreat(B, u, fg, T, dt);
  if (T.doScan) considerRetreat(B, u, fg, T);

  const target = sf ? sfTarget(B, u, fg, T, T.profile, T.skill, T.doScan, T.leash) : rtsTarget(B, u, fg, T);
  fg.foe = target;
  const at = sf && !target && squad && !squad.direct && !T.bomber ? shipOfSquad(u, fg, T) : T.tgt;
  if (!target && at && !at.isSquad) return flyAttackRun(B, u, fg, T, at, dt);
  if (target && !target.dead) return flyPursuit(B, u, fg, T, target, dt);
  if (T.dashTo) return flyDash(B, u, fg, T, dt);
  if (sf && squad && !squad.direct) return travel(B, u, fg, T, T.leash);
  if (squad && mode === 'idle' && !T.tgt) return flyPatrol(B, u, fg, T);
  if (squad && u !== lead && mode === 'move') return flyFormation(B, u, fg, T);
  return null;
}

// Works out what every stage of the decision asks for.
function readTask(B, u, fg, dt, T) {
  const sf = (T.sf = B.starfighter),
    squad = T.squad,
    P = u.sector;
  // (bombers on their way to a ship fly their run as they always do)
  fg.chaser = u.role.role === SHIP_ROLE.BOMBER && squad && !squad.direct && shipOrder(squad) ? null : chasedBy(B, u, fg);
  // (a wingman pair with its own sector goes after its own enemy, not its squadron's)
  if (P) T.tgt = P.foe && !P.foe.dead ? P.foe : null;
  T.leash = sf ? leashOf(u, fg, squad) : null;
  const profile = (T.profile = u.role);
  T.bomber = profile.role === SHIP_ROLE.BOMBER;
  T.skill = skillFor(B, u, foeOf(fg));
  T.idx = squad ? Math.max(0, squad.fighters.indexOf(u)) : 0;
  // A bomber squadron still on its way to the ship it was sent at (an attack order, not yet in range of it).
  T.dashTo = T.bomber && squad && T.mode === 'move' ? shipOrder(squad) : null;

  // Always advance burst cadence so cooldown recovers naturally while turning.
  T.canBurst = burstAllowsFire(fg, profile, dt);
  // Throttle expensive threat scans to ~4 Hz per fighter (immediate on first tick, then staggered by unit id).
  fg.scanTimer = (fg.scanTimer === undefined ? 0 : fg.scanTimer) - dt;
  T.doScan = fg.scanTimer <= 0;
  if (T.doScan) {
    fg.scanTimer = 0.21 + (u.id % 5) * 0.015;
    if (sf && squad) pairUp(B, squad);
  }
}
