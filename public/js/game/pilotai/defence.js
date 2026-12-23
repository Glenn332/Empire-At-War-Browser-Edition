// How a pilot looks after itself: the damage it feels, missiles, whoever is on its tail, the defences it flies against them,
// and falling back.
import { aheadOf, between, clamp, detUnitRand, inCone, wrapAngle } from './geometry.js';
import { SHIP_ROLE } from './roles.js';
import { STATE, callDrag, steer } from './situation.js';
import { TAIL_RANGE, dragPartner, fightable, findThreatFor, localOdds, retreatPoint, shooterOf, tailOf } from './awareness.js';
import { FLAT_OUT, settle } from './steering.js';
import { KEEP_RANGE, shipOrder, takeTarget } from './targets.js';

const GET_AWAY_CHANCE = 0.8,
  EVADE_COOLDOWN = 4.8;

// Who shot a craft matters to it this far out.
const SHOT_RANGE = 1700;

// Running from a pursuer (runsFrom): a pilot considers it only with its craft clearly faster than the pursuer's, at
// least RUN_FROM times as fast (a boost ready does not count: the pursuer has one too), runs for RUN_TIME seconds or
// a little more, stops once RUN_CLEAR away, and does not run again for FLEE_COOLDOWN seconds.
const RUN_FROM = 1.1,
  RUN_TIME = 2.4,
  RUN_CLEAR = 1300,
  FLEE_COOLDOWN = 12;

// A homing shot can be shaken off (see the shaking code) once it is this close: SHAKE_LEAD seconds of its flight,
// and at least SHAKE_MIN.
const SHAKE_LEAD = 0.45,
  SHAKE_MIN = 150;

// Bombers see torpedoes BOMBER_MISSILE_REACH times further out than other craft, and dodge BOMBER_MISSILE_CHANCE more
// often.
const BOMBER_MISSILE_REACH = 1.35,
  BOMBER_MISSILE_CHANCE = 0.25;

// Seconds a craft turns to fight between two getaways in slow turns.
const SLOW_TURNS_REST = 3;

const PLANS = ['jink', 'turn', 'brake_trap', 'spiral', 'drag', 'run', 'slow_turns'];

// Tracks damage spikes & combat commitment so squadrons don't randomly disengage mid-dogfight.
export function feelDamage(B, u, fg, T, dt) {
  const { profile, skill, bomber, sf, tgt, protectUnit, gzBase } = T;
  fg.evadeCooldown = Math.max(0, fg.evadeCooldown - dt);
  fg.engageTimer = Math.max(0, (fg.engageTimer || 0) - dt);
  const curHealth = u.health;
  if (curHealth < fg.lastHealth) {
    fg.damageAccum += fg.lastHealth - curHealth;
    // Taking fire commits the fighter to defending/dogfighting rather than flying away on an RTS move order.
    if (!u.withdrawing) fg.engageTimer = Math.max(fg.engageTimer, 6.0);
  }
  fg.lastHealth = curHealth;
  fg.checkTimer += dt;
  if (fg.checkTimer >= 0.22) {
    const maxTotal = u.fullHealth;
    const spikeThreshold = Math.max(8, maxTotal * profile.evadeThreshold * (skill.evadeTriggerScale ?? 1.0));
    if (sf) fg.spiked = fg.damageAccum >= spikeThreshold;
    else if (
      fg.damageAccum >= spikeThreshold &&
      fg.evadeTimer <= 0 &&
      fg.evadeCooldown <= 0 &&
      (tgt || protectUnit || fg.engageTimer > 0)
    ) {
      const sixThreat = !bomber ? findThreatFor(B, u, u, 360) : null;
      const canBrakeTrap = !!(sixThreat && skill.brakeFactor < 0.75);
      fg.evadeTimer = (canBrakeTrap ? 2.1 : 1.9) + detUnitRand(u, B.time, 1) * 1.05;
      fg.evadeCooldown = skill.evadeCooldown ?? EVADE_COOLDOWN;
      fg.extendTimer = 0;
      fg.isGetAway = detUnitRand(u, B.time, 9) < GET_AWAY_CHANCE;
      fg.evadeDir = detUnitRand(u, B.time, 2) >= 0.5 ? 1 : -1;
      fg.evadePitch = u.z > gzBase + 340 ? -1 : u.z < gzBase - 340 ? 1 : detUnitRand(u, B.time, 3) >= 0.5 ? 1 : -1;
      fg.evadeMode = canBrakeTrap ? 'brake_trap' : 'jink';
      fg.evadePhase = 0;
      fg.evadeThreat = sixThreat;
      fg.evadePhaseTimer = canBrakeTrap ? 0.8 + detUnitRand(u, B.time, 13) * 0.3 : skill.jinkInterval || 0;
      // Higher-skill pilots break harder and snap altitude faster so they aren't sitting ducks when hit.
      const turnAmt = (canBrakeTrap ? 1.48 : fg.isGetAway ? 0.92 : 1.35) * fg.evadeDir * clamp(skill.turnSkill || 1, 0.75, 1.25);
      fg.evadeHeading = wrapAngle(u.heading + turnAmt);
      fg.evadeZ = clamp(u.z + fg.evadePitch * (210 * clamp(skill.turnSkill || 1, 0.8, 1.3)), B.zMin, B.zMax);
    }
    fg.damageAccum = 0;
    fg.checkTimer = 0;
  }
}

// How surely a pilot dodges a missile it notices.
const missileChance = (skill, bomber) => Math.min(1, (skill.missileEvadeChance ?? 0.62) + (bomber ? BOMBER_MISSILE_CHANCE : 0));

// Detects incoming enemy missiles / proton torpedoes within difficulty-scaled reaction range & probability.
// Easy pilots rarely notice/dodge in time; Medium pilots break moderately; Hard aces snap sharp perpendicular evasive maneuvers.
// Bombers know torpedoes are what kills them: they notice them further out, more surely, and break for one even
// straight after another evasive move.
export function dodgeMissiles(B, u, fg, T) {
  const { profile, skill, bomber } = T;
  const mReact = skill.missileReactDist * (bomber ? BOMBER_MISSILE_REACH : 1);
  const mReact2 = mReact * mReact;
  const mChance = missileChance(skill, bomber);
  const mTurn = skill.missileEvadeTurn ?? 1.15;
  if (fg.evadeTimer <= 0 && (fg.evadeCooldown <= 0 || bomber)) {
    for (let i = 0; i < T.shotCount; i++) {
      const p = T.shots[i];
      const d2 = (p.x - u.x) ** 2 + (p.y - u.y) ** 2 + (p.z - u.z) ** 2;
      if (d2 < mReact2) {
        const pid = p.id;
        if (fg.ignoredMissileId === pid) continue;
        // Roll once per incoming projectile so lower-difficulty AI doesn't re-roll every tick until it dodges.
        const roll = detUnitRand(u, pid * 13 + 7, 19);
        if (roll >= mChance) {
          fg.ignoredMissileId = pid;
          continue;
        }
        fg.ignoredMissileId = null;
        fg.evadeTimer = 1.45 + 0.55 * clamp(skill.turnSkill || 1, 0.6, 1.15);
        fg.evadeCooldown = Math.min(skill.evadeCooldown ?? 3.4, 2.2 + (1 - mChance) * 3.0);
        fg.evadeDir = detUnitRand(u, B.time, 6) >= 0.5 ? 1 : -1;
        fg.evadeMode = 'missile';
        fg.evadePhase = 0;
        fg.evadePhaseTimer = skill.jinkInterval || 0;
        fg.evadeThreat = null;
        const incomingAngle = Math.atan2(u.y - p.y, u.x - p.x);
        fg.evadeHeading = wrapAngle(incomingAngle + fg.evadeDir * mTurn);
        fg.evadeZ = clamp(
          u.z + (detUnitRand(u, B.time, 7) >= 0.5 ? 1 : -1) * profile.altSpan * (0.45 + 0.35 * clamp(skill.turnSkill || 1, 0.6, 1.15)),
          B.zMin,
          B.zMax
        );
        break;
      }
    }
  }
}

// Shaking a homing shot: with it about to hit, a hard break can lose its lock (it flies on straight). A bomber has
// its difficulty's chance of dodging a missile at it; any other craft half that. Rolled once per shot, the same on
// every machine of a multiplayer battle.
export function shakeMissiles(B, u, fg, T) {
  const { profile, skill, bomber } = T;
  const mChance = missileChance(skill, bomber);
  for (let i = 0; i < T.shotCount; i++) {
    const p = T.shots[i];
    // (one tracking it too: the break takes it out of the shot's small cone)
    if (!p.homing && !p.tracking) continue;
    const pd = Math.hypot(p.x - u.x, p.y - u.y, p.z - u.z);
    if (pd > Math.max(SHAKE_MIN, (p.speed || 600) * SHAKE_LEAD)) continue;
    const pid = p.id;
    if (fg.shookId === pid) continue;
    fg.shookId = pid;
    if (detUnitRand(u, pid * 17 + 3, 23) >= (bomber ? mChance : mChance * 0.5)) continue;
    // (one that does not lose its target has to be out-turned)
    if (p.loses) p.shaken = true;
    // The break itself: hard across the shot's path, on a boost if one is ready.
    fg.evadeTimer = Math.max(fg.evadeTimer, 1.2);
    fg.evadeMode = 'missile';
    fg.evadeDir = detUnitRand(u, pid, 24) >= 0.5 ? 1 : -1;
    fg.evadeHeading = wrapAngle(Math.atan2(p.vy, p.vx || 1) + fg.evadeDir * 1.45);
    fg.evadeZ = clamp(u.z + (detUnitRand(u, pid, 25) >= 0.5 ? 1 : -1) * profile.altSpan * 0.6, B.zMin, B.zMax);
  }
}

// Someone on our six: the craft notices only after the pursuer has stayed there for its reaction time (Hard about
// a third of a second, Easy a second and a half), so a skilled pilot can hold a firing solution for a moment. Then
// it commits to one defensive move: lead the pursuer across a nearby friend's guns, bait an overshoot with a
// brake turn when the pursuer is close, or break and jink. A bomber pressing an attack run holds its course.
export function watchSix(B, u, fg, T) {
  const { bomber, sf, dashTo } = T;
  const since = B.time - (fg.lastScanAt ?? B.time);
  fg.lastScanAt = B.time;
  const pressingRun = (fg.state === STATE.ATTACK_RUN && fg.runPhase === 'approach' && bomber) || !!dashTo;
  if (sf) {
    let th = pressingRun ? null : tailOf(B, u, TAIL_RANGE);
    if (!th && !pressingRun) {
      // Whoever is shooting it from further back.
      const by = shooterOf(B, u, 1.2);
      if (by && aheadOf(u, by) < 0.2 && between(u, by) < SHOT_RANGE) th = by;
    }
    fg.runThreat = pressingRun ? findThreatFor(B, u, u, 650) : null;
    // (a pursuer out of sight for a moment, in a turn, has not gone)
    if (th) {
      fg.sixTime = th === fg.sixThreat ? (fg.sixTime || 0) + since : 0;
      fg.sixThreat = th;
      fg.sixSeen = B.time;
    } else if (!fightable(u, fg.sixThreat) || pressingRun || B.time - fg.sixSeen > 0.6) {
      fg.sixTime = 0;
      fg.sixThreat = null;
    }
  } else {
    const th = pressingRun ? null : findThreatFor(B, u, u, 420);
    fg.runThreat = pressingRun ? findThreatFor(B, u, u, 650) : null;
    fg.sixTime = th && th === fg.sixThreat ? (fg.sixTime || 0) + since : 0;
    fg.sixThreat = th;
  }
}

// Starts a defence, or sees to the one under way. A hard hit is noticed at once, a pursuer after the craft's reaction time. An
// attacker in front is fought, not run from, unless the craft is nearly lost.
export function defendSelf(B, u, fg, T, dt) {
  const { squad, profile, skill, bomber, gzBase } = T;
  const six = fg.sixThreat,
    job = bomber && squad && !squad.direct && shipOrder(squad);
  if (fg.evadeTimer > 0) reviewDefence(B, u, fg, profile, skill, dt, gzBase, !job);
  else if (fg.evadeCooldown <= 0) {
    if (fightable(u, six) && (fg.sixTime >= skill.reaction || fg.spiked)) startDefence(B, u, fg, six, profile, skill, gzBase);
    else if (fg.spiked) {
      const by = job ? null : shooterOf(B, u, 1);
      if (!by || aheadOf(u, by) < 0.2 || u.health < 0.3 * u.fullHealth) startDefence(B, u, fg, by, profile, skill, gzBase);
    }
  }
  fg.spiked = false;
}

// The same in an RTS battle with flight on: one move against whoever has been behind the craft for its reaction time.
export function breakFromSix(B, u, fg, T) {
  const { skill, bomber, gzBase } = T;
  const six = fg.sixThreat;
  if (!(six && !six.dead && fg.sixTime >= skill.reaction && fg.evadeTimer <= 0 && fg.evadeCooldown <= 0)) return;
  // Running straight out of an extension is the worst place to be with someone behind: that ends it too.
  fg.sixTime = 0;
  fg.extendTimer = 0;
  const sixDist = Math.hypot(six.x - u.x, six.y - u.y, six.z - u.z);
  const mate = skill.dragChance > 0 && detUnitRand(u, Math.floor(B.time / 3), 32) < skill.dragChance ? dragPartner(B, u, six) : null;
  fg.evadeCooldown = skill.evadeCooldown ?? EVADE_COOLDOWN;
  fg.isGetAway = detUnitRand(u, B.time, 9) < GET_AWAY_CHANCE;
  fg.evadeDir = detUnitRand(u, B.time, 6) >= 0.5 ? 1 : -1;
  fg.evadePitch = -Math.sign(u.z - gzBase) || 1;
  fg.evadePhase = 0;
  fg.evadeThreat = six;
  if (mate) {
    // Drag: fly past the friend's nose with the pursuer in tow and ask the friend to take the shot.
    fg.evadeMode = 'drag';
    fg.dragMate = mate;
    fg.evadeTimer = 3.2;
    fg.evadePhaseTimer = 0;
    callDrag(B, u, mate, { threat: six, until: B.time + 4 });
  } else {
    const canBrakeTrap = skill.brakeFactor < 0.75 && sixDist < 320 && !bomber;
    fg.evadeTimer = 2.0 + detUnitRand(u, B.time, 5) * 0.95;
    fg.evadeMode = canBrakeTrap ? 'brake_trap' : 'jink';
    fg.evadePhaseTimer = canBrakeTrap ? 0.8 + detUnitRand(u, B.time, 14) * 0.3 : skill.jinkInterval || 0;
    fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * (canBrakeTrap ? 1.45 : 0.9));
    fg.evadeZ = clamp(u.z + fg.evadePitch * (canBrakeTrap ? 135 : 100), B.zMin, B.zMax);
  }
}

// Whether chased craft `u` runs from `six` instead of turning with it: a choice each pilot makes for itself, only in a
// craft clearly faster than the pursuer's, the more often the faster it is, and the more it is the kind of pilot who
// runs. Only in a Starfighter mode, where every craft flies as a player's does.
export function runsFrom(B, u, fg, six, profile) {
  if (!B.starfighter || !six.isFighter || profile.role === SHIP_ROLE.BOMBER) return false;
  const mine = u.maxSpeed * u.pace,
    theirs = six.maxSpeed * six.pace;
  const edge = mine / Math.max(1, theirs);
  // (a lasting trait of this pilot: fixed by who it is, not by the moment)
  const temper = detUnitRand(u, 0, 41);
  const chance = clamp((edge - RUN_FROM) * 0.9, 0, 0.35) * (0.35 + temper);
  return detUnitRand(u, B.time, 42) < chance;
}

// How well each defence suits this craft against this pursuer, from how they compare. `judgement` sets how far that
// counts: without it a pilot nearly always does the same thing.
function choosePlan(B, u, fg, six, profile, skill, dist, mate) {
  const speed = (u.maxSpeed * u.pace) / Math.max(1, six.maxSpeed * six.pace) || 1,
    turn = u.yaw / six.yaw || 1,
    hurt = u.health / Math.max(1, u.fullHealth) < 0.45,
    bomber = profile.role === SHIP_ROLE.BOMBER,
    j = skill.judgement;
  let best = -1,
    bs = -Infinity;
  for (let i = 0; i < PLANS.length; i++) {
    if (fg.planTried & (1 << i)) continue;
    let s;
    switch (PLANS[i]) {
      case 'jink':
        s = 1;
        break;
      case 'turn': // into the pursuer, to fight it: for a craft that turns as well, and can take some fire
        s = 0.65 + j * (clamp((turn - 1) * 1.2, -0.15, 0.4) + (hurt ? -0.3 : 0.1)) - (dist < 200 ? 0.2 : 0) + (profile.turnFight || 0);
        break;
      case 'brake_trap': // slow and turn so a pursuer closing too fast flies past: best for the slower or heavier craft
        if (skill.brakeFactor >= 0.75 || dist > (bomber ? 520 : 340) || (j >= 0.5 && six.speed < u.speed * 1.12)) continue;
        s = 0.9 + j * (speed < 0.95 || turn < 0.95 ? 0.6 : 0.2);
        break;
      case 'spiral': // a tight climbing or diving spiral: a craft that turns badly does best never easing its turn
        if (!(skill.jinkInterval > 0)) continue;
        s = 0.75 + j * (turn < 0.8 ? 0.4 : 0.1);
        break;
      case 'drag': // across a friend's guns
        if (!mate) continue;
        s = 0.95 + j * (speed < 1 ? 0.5 : 0.15) + (bomber ? 0.3 : 0);
        break;
      case 'slow_turns': // away from a pilot in long shallow turns they can follow
        if (!six.flown || !(skill.chaseTurn > 0)) continue;
        s = skill.chaseTurns;
        break;
      default: // run: only with a craft that is clearly faster (from a pilot, in slow turns where its difficulty has them)
        if (six.flown && skill.chaseTurn > 0) continue;
        if (!(fg.fleeCd <= B.time) || !runsFrom(B, u, fg, six, profile)) continue;
        s = 1.8;
    }
    s += detUnitRand(u, B.time, 50 + i) * (0.25 + 0.3 * j);
    if (s > bs) {
      bs = s;
      best = i;
    }
  }
  if (best >= 0) return best;
  // Everything that can be flown has been tried: start over, but not with the last one.
  fg.planTried = fg.plan >= 0 ? 1 << fg.plan : 0;
  return fg.plan === 0 ? 1 : 0;
}

// Starts a defence against `six` (null when a craft is hit by something it cannot turn on: it just breaks and jinks).
// Against the same pursuer a pilot tends to repeat its last defence, the more so the less its judgement, until that has
// failed for its difficulty's adaptTime.
function startDefence(B, u, fg, six, profile, skill, gzBase) {
  const now = B.time,
    rand = salt => detUnitRand(u, now, salt);
  if (now - (fg.defendedAt ?? -99) > 6 || fg.evadeThreat !== six) {
    fg.planTried = 0;
    fg.planFail = 0;
    fg.plan = -1;
  }
  const dist = six ? between(u, six) : 0,
    bomber = profile.role === SHIP_ROLE.BOMBER;
  const mate = six && skill.dragChance > 0 && detUnitRand(u, Math.floor(now / 3), 32) < skill.dragChance ? dragPartner(B, u, six) : null;
  let plan = 0;
  if (six) {
    plan = fg.plan;
    const again = (plan === 0 || plan === 1 || plan === 3) && rand(70) >= 0.7 * skill.judgement;
    if (plan >= 0 && fg.planFail >= skill.adaptTime) fg.planTried |= 1 << plan;
    if (!again || fg.planFail >= skill.adaptTime) {
      plan = choosePlan(B, u, fg, six, profile, skill, dist, mate);
      fg.planFail = 0;
    }
  }
  fg.plan = plan;
  fg.planAt = fg.defendedAt = now;
  fg.planGap = dist;
  fg.planClear = 0;
  fg.planSeq = (fg.planSeq || 0) + 1;
  fg.sixTime = 0;
  fg.extendTimer = 0;
  fg.evadeThreat = six;
  fg.evadeMode = PLANS[plan];
  fg.evadeCooldown = skill.evadeCooldown;
  fg.evadeDir = rand(6) >= 0.5 ? 1 : -1;
  fg.evadePitch = u.z > gzBase + 340 ? -1 : u.z < gzBase - 340 ? 1 : rand(3) >= 0.5 ? 1 : -1;
  fg.evadePhase = 0;
  fg.evadePhaseTimer = skill.jinkInterval || 0;
  fg.evadeTimer = 2 + rand(5);
  fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * 1.15);
  fg.evadeZ = clamp(u.z + fg.evadePitch * 160, B.zMin, B.zMax);
  switch (fg.evadeMode) {
    case 'turn': {
      // round the side the pursuer is already on
      const side = wrapAngle(Math.atan2(six.y - u.y, six.x - u.x) - u.heading);
      if (Math.abs(side) < 2.9) fg.evadeDir = side < 0 ? -1 : 1;
      fg.evadeTimer = 3.4;
      break;
    }
    case 'brake_trap':
      fg.evadePhaseTimer = 0.9 + rand(13) * 0.4 + (bomber ? 0.5 : 0);
      fg.evadeTimer = 2.4 + (bomber ? 0.6 : 0);
      fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * 1.45);
      break;
    case 'spiral':
      fg.evadeTimer = 3;
      break;
    case 'drag':
      fg.evadeTimer = 3.2;
      fg.evadePhaseTimer = 0;
      fg.dragMate = mate;
      callDrag(B, u, mate, { threat: six, until: now + 4 });
      break;
    case 'run':
      fg.evadeTimer = RUN_TIME + rand(43);
      fg.fleeCd = now + FLEE_COOLDOWN;
      fg.weaveAt = 0;
      break;
    case 'slow_turns':
      fg.evadeTimer = skill.chaseTime * (0.75 + 0.5 * rand(80));
      fg.curveAt = 0;
      break;
  }
  // A bomber calls a friend nearby onto its pursuer whatever it does itself.
  if (bomber && six && fg.evadeMode !== 'drag' && detUnitRand(u, Math.floor(now / 3), 36) < skill.teamwork) {
    const help = dragPartner(B, u, six);
    if (help) callDrag(B, u, help, { threat: six, until: now + 4 });
  }
}

// Watches a defence under way. Once the pursuer is out in front, or has lost it, the craft turns to fight; one that has
// gone on failing for the difficulty's adaptTime is dropped for another that has not been tried. (Easy pilots see a
// move through before they turn back.)
function reviewDefence(B, u, fg, profile, skill, dt, gzBase, fightsBack) {
  const th = fg.evadeThreat,
    now = B.time;
  if (!th || fg.evadeMode === 'missile') return;
  fg.defendedAt = now;
  if (!fightable(u, th)) {
    fg.evadeTimer = 0;
    return;
  }
  const d = between(u, th),
    ahead = aheadOf(u, th),
    flown = now - fg.planAt,
    hit = now - u.hitAt < 0.7 && u.hitBy === th,
    tailed = ahead < 0 && inCone(th, u.x, u.y, u.z, 0.4, 0.4, 1000 * 1000),
    slow = fg.evadeMode === 'slow_turns',
    // (chased in slow turns, it is where it means to be until it is hit)
    failing = hit || (!slow && (fg.evadeMode === 'run' ? tailed && flown > 0.8 && d < fg.planGap + 30 * (flown - 0.8) : tailed));
  fg.planFail = failing ? fg.planFail + dt * (hit ? 1.6 : 1) : Math.max(0, fg.planFail - dt * 0.5);
  fg.planClear = tailed || hit ? 0 : fg.planClear + dt;
  if (skill.judgement >= 0.5 && flown > 0.6 && fg.evadeMode !== 'run' && ((ahead > 0.5 && d < 1200) || fg.planClear > 1.1)) {
    fg.evadeTimer = 0;
    fg.evadeCooldown = Math.min(fg.evadeCooldown, 0.6);
    if (fightsBack && d < KEEP_RANGE) takeTarget(B, u, fg, th);
    return;
  }
  // (its turns have lost the pilot)
  if (slow && fg.planClear > 2.5) fg.evadeTimer = 0;
  if (fg.planFail >= skill.adaptTime && flown >= Math.min(1, skill.adaptTime)) startDefence(B, u, fg, th, profile, skill, gzBase);
  else if (fg.evadeTimer <= dt) {
    // (it does not turn across the path of a pilot rushing up on it at cruising speed; from any other it turns to fight for
    // a while before it runs again)
    if (slow && tailed && th.cruising) {
      fg.evadeTimer = 2;
      return;
    }
    if (slow) fg.evadeCooldown = SLOW_TURNS_REST;
    else if (tailed) fg.evadeCooldown = Math.min(fg.evadeCooldown, skill.adaptTime * 0.5);
    if (fightsBack && d < KEEP_RANGE) takeTarget(B, u, fg, th);
  }
}

// A new course every so often for a craft flying away from `from` toward `base`, at no fixed time or side, so its path
// cannot be led. How wide it swings and how often are its difficulty's.
function weaveCourse(B, u, fg, base, skill, dt) {
  fg.weaveAt = (fg.weaveAt || 0) - dt;
  if (fg.weaveAt <= 0) {
    const now = B.time;
    if (detUnitRand(u, now, 60) < 0.7) fg.weaveDir = -(fg.weaveDir || fg.evadeDir);
    fg.weaveOff = (fg.weaveDir || 1) * (0.45 + 0.75 * detUnitRand(u, now, 61)) * skill.runWeave;
    fg.weaveAt = skill.runTurnEvery * (0.6 + 0.8 * detUnitRand(u, now, 62));
    const up = u.z > B.zMax - 120 ? -1 : u.z < B.zMin + 120 ? 1 : detUnitRand(u, now, 63) >= 0.5 ? 1 : -1;
    fg.evadeZ = clamp(u.z + up * (90 + 260 * detUnitRand(u, now, 64)) * skill.runWeave, B.zMin, B.zMax);
  }
  return wrapAngle(base + fg.weaveOff);
}

// Away from a pilot on its tail in long, steady, shallow turns, climbing or diving through some of them: a chase that is
// never a straight line, with a shot that stays easy. Every chaseTurnEvery seconds or so it rolls smoothly into another,
// mostly the other way, some of them nearly straight. Near the end of its leash or of the map it turns back in.
const CURVE_EASE = 1.1, // how quickly it goes from one turn to the next (a share of the way, a second)
  CURVE_AIM = 0.5, // how far off its nose it steers in its hardest slow turn (its bank follows from it)
  CURVE_CLIMB = 0.32, // how steeply it climbs or dives at most (radians)
  CURVE_LOOK = 4, // how many seconds ahead of the end of its leash or of the map it turns back...
  CURVE_HOME = 1.7; // ...and how much harder it turns then

function slowTurns(B, u, fg, T, skill, dt) {
  const now = B.time,
    leash = T.leash;
  fg.curveAt -= dt;
  if (fg.curveAt <= 0) {
    const from = fg.curveTo || fg.evadeDir,
      side = detUnitRand(u, now, 81) < 0.8 ? -Math.sign(from) : Math.sign(from);
    fg.curveTo = side * (0.35 + 0.65 * detUnitRand(u, now, 82));
    fg.curveUpTo = 2 * detUnitRand(u, now, 83) - 1;
    fg.curveAt = skill.chaseTurnEvery * (0.7 + 0.6 * detUnitRand(u, now, 84));
  }
  const cx = leash ? leash.x : (B.minX + B.maxX) / 2,
    cy = leash ? leash.y : (B.minY + B.maxY) / 2,
    // (where it will be before a slow turn has brought it round)
    x = u.x + Math.cos(u.heading) * u.speed * CURVE_LOOK,
    y = u.y + Math.sin(u.heading) * u.speed * CURVE_LOOK,
    out = leash
      ? Math.hypot(x - cx, y - cy) > leash.r * 0.8
      : x < B.minX || x > B.maxX || y < B.minY || y > B.maxY;
  const home = out ? wrapAngle(Math.atan2(cy - u.y, cx - u.x) - u.heading) : 0;
  if (Math.abs(home) > 0.6) fg.curveTo = Math.sign(Math.abs(home) > 2.6 && fg.curveTo ? fg.curveTo : home) * CURVE_HOME;
  else fg.curveTo = clamp(fg.curveTo, -1, 1);
  if (u.z > B.zMax - 140) fg.curveUpTo = -Math.abs(fg.curveUpTo);
  else if (u.z < B.zMin + 140) fg.curveUpTo = Math.abs(fg.curveUpTo);
  const k = Math.min(1, dt * CURVE_EASE);
  fg.curve += (fg.curveTo - fg.curve) * k;
  fg.curveUp += (fg.curveUpTo - fg.curveUp) * k;
}

// EVADE: Difficulty-scaled multi-phase defensive combat maneuvers:
// Hard-Brake Overshoot Trap -> Boost Surge Reversal & Corkscrew S-Turn Jinks on Medium/Hard;
// clean smooth break turn on Easy.
export function flyEvade(B, u, fg, T, dt) {
  const { profile, skill, bomber, sf, top, low, gzBase, canBurst } = T;
  fg.evadeTimer = Math.max(0, fg.evadeTimer - dt);
  fg.state = STATE.EVADE;
  // (in a Starfighter mode the craft goes back to its fight afterwards)
  if (!sf) u.partner = null;

  let want = top * (profile.speedScale * 0.96);
  const maxEvadeTurn = skill.evadeTurnCap ?? 0.72;
  let turnCap = clamp((profile.turnMaxRad * (skill.turnSkill || 1)) / Math.max(0.1, u.turnRate || 1.5), 0.1, maxEvadeTurn);

  if (fg.evadeMode === 'drag') {
    const m = fg.dragMate;
    if (!m || m.dead) fg.evadeMode = 'jink';
    else {
      // Pass 140 units to one side of the friend, heading where it is pointed, so the pursuer crosses its nose.
      const side = fg.evadeDir * 140;
      const mh = m.heading;
      const px = m.x + Math.cos(mh) * 180 - Math.sin(mh) * side,
        py = m.y + Math.sin(mh) * 180 + Math.cos(mh) * side;
      fg.evadeHeading = Math.atan2(py - u.y, px - u.x);
      fg.evadeZ = clamp(m.z, B.zMin, B.zMax);
      want = top * clamp(profile.speedScale * (skill.surgeFactor || 1.12), 0.95, 1.24);
      // Past the friend: break away hard and leave the pursuer to it.
      if (Math.hypot(px - u.x, py - u.y) < 160) {
        fg.evadeMode = 'surge';
        fg.evadeDir = -fg.evadeDir;
        fg.evadePhaseTimer = skill.jinkInterval || 0.9;
        fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * 1.2);
        fg.evadeTimer = Math.min(fg.evadeTimer, 1.4);
      }
    }
  }
  if (fg.evadeMode === 'brake_trap') {
    fg.evadePhaseTimer -= dt;
    // Smooth throttle cut + committed banked break turn (realistic ship momentum, never stopping on a dime)
    // (a heavy craft slows more: it needs the pursuer to fly past)
    want = Math.max(low * 0.82, top * (skill.brakeFactor - (sf && bomber ? 0.2 : 0)));
    turnCap = clamp((profile.turnMaxRad * (skill.turnSkill || 1)) / Math.max(0.1, u.turnRate || 1.5), 0.14, maxEvadeTurn);
    let overshotUs = false;
    const th = fg.evadeThreat;
    if (th && !th.dead) {
      const tdx = th.x - u.x;
      const tdy = th.y - u.y;
      const td = Math.hypot(tdx, tdy, th.z - u.z);
      const inFrontDot = td > 1 ? (tdx * Math.cos(u.heading) + tdy * Math.sin(u.heading)) / Math.max(1, Math.hypot(tdx, tdy)) : 0;
      if (inFrontDot > 0.25 || td > 420) overshotUs = true;
    }
    if (overshotUs || fg.evadePhaseTimer <= 0) {
      // (a trap that did not work is a defence that has failed)
      if (sf && !overshotUs && skill.judgement >= 0.5) fg.planFail = Math.max(fg.planFail, skill.adaptTime);
      fg.evadeMode = 'surge';
      fg.evadePhase++;
      fg.evadeDir = -fg.evadeDir;
      fg.evadePitch = -fg.evadePitch;
      fg.evadePhaseTimer = skill.jinkInterval || 0.9;
      want = top * clamp(profile.speedScale * (skill.surgeFactor || 1.12), 0.95, 1.24);
      if (th && !th.dead && overshotUs) {
        // Chaser overshot. Snap counter-turn back toward their six while surging to boost speed.
        fg.evadeHeading = wrapAngle(Math.atan2(th.y - u.y, th.x - u.x) + fg.evadeDir * 0.35);
        fg.evadeZ = clamp(th.z + fg.evadePitch * 45, B.zMin, B.zMax);
      } else {
        fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * (1.1 + detUnitRand(u, B.time, 15) * 0.45));
        fg.evadeZ = clamp(u.z + fg.evadePitch * 120, B.zMin, B.zMax);
      }
    }
  } else if (fg.evadeMode === 'surge' || fg.evadeMode === 'missile') {
    // Boost surge away or into a counter-turn, with periodic corkscrew S-turn reversals on Medium/Hard. Away from a
    // missile it is a real boost, when one is ready.
    want = fg.evadeMode === 'missile' ? top * 1.25 : top * clamp(profile.speedScale * (skill.surgeFactor || 1.12), 0.95, 1.24);
    if (skill.jinkInterval > 0) {
      fg.evadePhaseTimer -= dt;
      if (fg.evadePhaseTimer <= 0) {
        fg.evadePhase++;
        fg.evadeDir = -fg.evadeDir;
        fg.evadePitch = u.z > gzBase + 340 ? -1 : u.z < gzBase - 340 ? 1 : -fg.evadePitch;
        fg.evadePhaseTimer = skill.jinkInterval * (0.85 + detUnitRand(u, B.time, 16) * 0.3);
        fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * (0.95 + detUnitRand(u, B.time, 17) * 0.45));
        fg.evadeZ = clamp(u.z + fg.evadePitch * (190 + detUnitRand(u, B.time, 18) * 90), B.zMin, B.zMax);
      }
    }
  } else if (fg.evadeMode === 'run') {
    // Flat out (on a boost when one is ready), changing course as it goes, away from the edge of the battle; done
    // once it is well clear.
    want = top * FLAT_OUT;
    const th = fg.evadeThreat;
    if (!th || th.dead || Math.hypot(th.x - u.x, th.y - u.y, th.z - u.z) > RUN_CLEAR) fg.evadeTimer = 0;
    else {
      fg.evadeHeading = weaveCourse(B, u, fg, Math.atan2(u.y - th.y, u.x - th.x), skill, dt);
      const ax = u.x + Math.cos(fg.evadeHeading) * 1500,
        ay = u.y + Math.sin(fg.evadeHeading) * 1500;
      if (ax < B.minX || ax > B.maxX || ay < B.minY || ay > B.maxY) fg.evadeHeading = wrapAngle(fg.evadeHeading + fg.evadeDir * 1.1);
    }
  } else if (fg.evadeMode === 'slow_turns' && fg.evadeThreat) {
    slowTurns(B, u, fg, T, skill, dt);
    fg.evadeHeading = wrapAngle(u.heading + clamp(fg.curve, -1, 1) * CURVE_AIM);
    // (chaseTurn is a share of what the pilot's own craft can turn; the host counts turnFactor against the role's hardest
    // turn, and has already scaled this craft's turning by turnScale)
    turnCap =
      clamp((Math.abs(fg.curve) * skill.chaseTurn * fg.evadeThreat.yaw) / Math.max(0.1, u.yaw * (fg.turnScale || 1)), 0.1, 1) *
      clamp(profile.turnMaxRad / Math.max(0.1, u.turnRate || 1.5), 0.1, 0.74);
    fg.evadeZ = clamp(u.z + Math.sin(fg.curveUp * CURVE_CLIMB) * Math.max(460, u.speed * 2.1), B.zMin, B.zMax);
    want = top;
  } else if (fg.evadeMode === 'turn' && fg.evadeThreat) {
    // Round to face the pursuer, always the same way, climbing or diving out of its plane.
    const th = fg.evadeThreat,
      side = wrapAngle(Math.atan2(th.y - u.y, th.x - u.x) - u.heading);
    fg.evadeHeading = wrapAngle(u.heading + (Math.abs(side) > 2.3 || side * fg.evadeDir < -0.4 ? fg.evadeDir * 1.6 : side));
    fg.evadeZ = clamp(th.z + fg.evadePitch * 110, B.zMin, B.zMax);
    want = top * 0.86;
  } else if (fg.evadeMode === 'spiral') {
    // One hard turn held all the way round, climbing or diving steeply and easing the throttle in and out.
    fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * 1.5);
    fg.evadeZ = clamp(u.z + fg.evadePitch * 320, B.zMin, B.zMax);
    if (Math.abs(fg.evadeZ - u.z) < 60) fg.evadePitch = -fg.evadePitch;
    want = top * (0.84 + 0.12 * Math.sin(B.time * 2.3 + u.id));
  } else if (fg.evadeMode !== 'drag' && skill.jinkInterval > 0) {
    // Multi-phase Corkscrew / Jink S-Turns: alternate sharp throttle-chop snap turns with boost-surge reversals.
    fg.evadePhaseTimer -= dt;
    if (fg.evadePhaseTimer <= 0) {
      fg.evadePhase++;
      // (in a Starfighter mode neither the side nor the moment can be counted on)
      if (!sf || detUnitRand(u, B.time, 22) < 0.75) fg.evadeDir = -fg.evadeDir;
      fg.evadePitch = u.z > gzBase + 340 ? -1 : u.z < gzBase - 340 ? 1 : -fg.evadePitch;
      fg.evadePhaseTimer = skill.jinkInterval * (sf ? 0.4 + detUnitRand(u, B.time, 19) * 0.65 : 0.85 + detUnitRand(u, B.time, 19) * 0.3);
      fg.evadeHeading = wrapAngle(u.heading + fg.evadeDir * (1.0 + detUnitRand(u, B.time, 20) * 0.5));
      fg.evadeZ = clamp(u.z + fg.evadePitch * (190 + detUnitRand(u, B.time, 21) * 90), B.zMin, B.zMax);
    }
    const isChopPhase = (fg.evadePhase & 1) === 0;
    want = isChopPhase
      ? Math.max(low * 0.78, top * Math.min(0.92, skill.brakeFactor + 0.12))
      : top * clamp(profile.speedScale * (skill.surgeFactor || 1.12), 0.96, 1.22);
  }

  const dist = Math.max(460, u.speed * 2.1);
  // Subtle helical corkscrew offset during defensive breaks & missile dodges for Star Wars evasive banking
  const weave = skill.breakHelix ?? 75,
    helix = (fg.evadeMode === 'missile' || fg.evadeMode === 'jink') && weave > 0 ? Math.sin(B.time * 3.4 + u.id * 1.3) * weave : 0;
  const gx = u.x + Math.cos(fg.evadeHeading) * dist - Math.sin(fg.evadeHeading) * helix;
  const gy = u.y + Math.sin(fg.evadeHeading) * dist + Math.cos(fg.evadeHeading) * helix;
  const gzHelix = clamp(fg.evadeZ + Math.cos(B.time * 3.4 + u.id * 1.3) * (helix ? (55 * weave) / 75 : 0), B.zMin, B.zMax);
  // A craft whose own guns turn all the way round (the Millennium Falcon's) goes on firing them at its pursuer.
  const back =
    sf &&
    skill.judgement >= 0.5 &&
    canBurst &&
    fg.evadeThreat &&
    fg.evadeMode !== 'missile' &&
    B.host.gunsAllRound(u) &&
    fightable(u, fg.evadeThreat)
      ? fg.evadeThreat
      : null;
  const o = settle(
    B,
    u,
    fg,
    steer(fg, gx, gy, gzHelix, want, turnCap, back, false, back ? 'attack' : 'break'),
    dt,
    skill.jinkInterval > 0 ? 7.0 : 4.2,
    true
  );
  // (steered round a ship, it turns as hard as it needs)
  if (fg.evadeMode === 'slow_turns' && Math.abs(wrapAngle(Math.atan2(o.gy - u.y, o.gx - u.x) - u.heading)) > CURVE_AIM + 0.25)
    o.turnFactor = Math.max(o.turnFactor, 0.9);
  return o;
}

// Whether this craft should fall back: badly hurt and outnumbered, with no friendly ship near, and no other pair of its
// squadron already falling back, so a squadron never leaves a fight together.
function fallsBack(B, u, fg, squad, skill) {
  if (squad?.direct || u.health > 0.5 * u.fullHealth) return false;
  const o = localOdds(B, u);
  if (o.foes < 2 || o.nearShip || o.foes < (o.friends + 1) * skill.retreatRatio) return false;
  if (squad) for (const f of squad.fighters) if (f !== u && !f.dead && f.fg?.retreatTimer > 0 && !fg.pair?.includes(f)) return false;
  return true;
}

// RETREAT. A craft clearly losing the local fight (enemies near it outnumber friends by its difficulty's
// retreatRatio, with no friendly capital ship close) breaks for the nearest friendly ship or squadron, boosting if
// it can, then turns back in. Chasing it there means flying into its friends' guns. Escorts of a human pilot and
// craft ordered onto one exact target stay put. (In a Starfighter mode it must be badly hurt as well: fallsBack.)
export function considerRetreat(B, u, fg, T) {
  const { squad, skill, sf, protectUnit, exactTarget } = T;
  if (
    !(fg.retreatCd <= 0 && !protectUnit && !exactTarget && !u.withdrawing && !(fg.state === STATE.ATTACK_RUN && fg.runPhase === 'approach'))
  )
    return;
  const o = localOdds(B, u);
  if (sf ? fallsBack(B, u, fg, squad, skill) : o.foes >= 2 && !o.nearShip && o.foes >= (o.friends + 1) * skill.retreatRatio) {
    fg.retreatTimer = 3.5 + detUnitRand(u, B.time, 34) * 1.5;
    fg.retreatTo = retreatPoint(B, u, u.partner || fg.sixThreat);
    B.host.note('retreat', u, o.foes, o.friends);
  }
}

export function flyRetreat(B, u, fg, T, dt) {
  const { profile, skill, sf, top } = T;
  fg.retreatTimer = Math.max(0, fg.retreatTimer - dt);
  const o = localOdds(B, u);
  if (o.nearShip && fg.retreatTo?.ship) fg.retreatTimer = Math.min(fg.retreatTimer, 0.6);
  if (fg.retreatTimer <= 0) fg.retreatCd = 6;
  fg.state = STATE.RETREAT;
  u.partner = null;
  const rt = fg.retreatTo;
  if (rt?.ship && !rt.ship.dead) {
    rt.x = rt.ship.x;
    rt.y = rt.ship.y;
  }
  let toX = rt.x,
    toY = rt.y,
    toZ = rt.z;
  if (sf && Math.hypot(rt.x - u.x, rt.y - u.y) > 900) {
    const c = weaveCourse(B, u, fg, Math.atan2(rt.y - u.y, rt.x - u.x), skill, dt);
    toX = u.x + Math.cos(c) * 600;
    toY = u.y + Math.sin(c) * 600;
    toZ = fg.evadeZ;
  }
  return settle(
    B,
    u,
    fg,
    steer(
      fg,
      toX,
      toY,
      clamp(toZ, B.zMin, B.zMax),
      top * 1.25,
      clamp((profile.turnMaxRad * (skill.turnSkill || 1)) / Math.max(0.1, u.turnRate || 1.5), 0.1, skill.evadeTurnCap ?? 0.6),
      null,
      false,
      'break'
    ),
    dt,
    4.2,
    true
  );
}
