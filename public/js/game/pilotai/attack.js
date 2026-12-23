// The attack: runs on ships, a bomber's way there, and pursuing another craft.
import { DEG, between, clamp, detUnitRand, inCone, leadPoint, noseOf, wrapAngle } from './geometry.js';
import { fingerFourOffset } from './formation.js';
import { SHIP_ROLE } from './roles.js';
import { STATE, claimPart, steer } from './situation.js';
import { fightable } from './awareness.js';
import { settle } from './steering.js';

const FIRE_CONE = 9.0 * DEG,
  STALEMATE_TIME = 4.5,
  STALEMATE_DIST = 550;

// Bombers on an attack run: beyond BOMBER_DASH from their aim point they boost; chased, they weave up to BOMBER_WEAVE
// either side of their line at BOMBER_WEAVE_RATE (radians a second).
const BOMBER_DASH = 1500,
  BOMBER_WEAVE = 150,
  BOMBER_WEAVE_RATE = 1.7,
  // How much wider than its usual formation a bomber squadron spreads on its way in.
  BOMBER_SPREAD = 2.2;

// Whether a craft may fire now: it fires in bursts, by its kind's cadence, which runs on whether it fires or not.
export function burstAllowsFire(fg, profile, dt) {
  const cycle = profile.burstOn + profile.burstOff;
  fg.burstTimer = (fg.burstTimer + dt) % cycle;
  return fg.burstTimer <= profile.burstOn;
}

// The part of a ship a craft goes for, by its worth (Part.worth): one that has to go (an objective) first. While there is
// none, each squadron on the same ship takes its own part (the best one no other squadron has), keeps it until it is
// destroyed, and joins another squadron's once none is free; the craft of a squadron all go for its one. Of two that took
// the same part in the same step, the one that got it (endStep) keeps it and the other chooses again.
function strikePoint(B, ship, squad, sf) {
  const parts = B.host.parts(ship),
    claims = sf && squad && !squad.direct;
  let best = null,
    worth = -1,
    free = null,
    freeWorth = -1,
    objective = false;
  if (!parts.length) return null;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p.alive) continue;
    if (p.objective) objective = true;
    if (p.worth > worth) {
      worth = p.worth;
      best = p;
    }
    if (p.worth > freeWorth && !(claims && takenByOther(p, squad, ship))) {
      freeWorth = p.worth;
      free = p;
    }
  }
  if (claims && !objective) {
    const had = squad.strikeShip === ship && squad.strikePart?.alive ? squad.strikePart : null;
    if (had?.claimedBy === squad) squad.strikeNew = false;
    if (had && !(free && squad.strikeNew && takenByOther(had, squad, ship))) best = had;
    else {
      squad.strikeNew = !!free;
      if (free) best = free;
    }
    squad.strikeShip = ship;
    squad.strikePart = best;
    claimPart(B, best, squad);
  }
  return best;
}

function takenByOther(part, squad, ship) {
  const s = part.claimedBy;
  return !!s && s !== squad && !s.dead && s.strikePartWas === part && s.strikeShipWas === ship;
}

const _at = { x: 0, y: 0, z: 0 };

// ATTACK_RUN: a ship or station. Smooth dive curves and grazing fly-past climb-outs.
export function flyAttackRun(B, u, fg, T, tgt, dt) {
  const { squad, profile, bomber, idx, top, gzBase, canBurst } = T;
  fg.state = STATE.ATTACK_RUN;
  u.partner = null;
  const part = (u.aimPart = strikePoint(B, tgt, squad, T.sf));
  const aim = part && B.host.partPlace(part, _at) ? _at : squad && !squad.direct && squad.aim ? squad.aim : tgt;
  const slotOff = idx > 0 ? fingerFourOffset(idx, 1.15) : { x: 0, y: 0, z: 0 };
  // Rotate formation slot into the approach heading frame so squadrons fan cleanly across the attack axis
  const approachYaw = Math.atan2(aim.y - u.y, aim.x - u.x);
  const ca = Math.cos(approachYaw),
    sa = Math.sin(approachYaw);
  const perchSign = idx % 3 === 0 ? 1 : idx % 3 === 1 ? -1 : 0.35;
  const perchZ = perchSign * (profile.altSpan * 0.55);
  const flankYaw = approachYaw + Math.PI + ((idx % 4) - 1.5) * 0.34;
  const flankDist = Math.max(0, (tgt.hitRadius || 80) * 0.3);
  const ax = aim.x + (ca * slotOff.x - sa * slotOff.y) * 0.35 + Math.cos(flankYaw) * flankDist;
  const ay = aim.y + (sa * slotOff.x + ca * slotOff.y) * 0.35 + Math.sin(flankYaw) * flankDist;
  const az = clamp(aim.z + slotOff.z * 1.2, B.zMin, B.zMax);

  const dx = ax - u.x;
  const dy = ay - u.y;
  const dz = az - u.z;
  const dist = Math.hypot(dx, dy, dz);
  const minSafe = Math.max((tgt.hitRadius || 80) + 125, (u.strafe || 260) * 0.48);
  const reentryDist = minSafe + Math.max(420, u.speed * 2.4);

  if (fg.runPhase === 'approach') {
    if (dist <= minSafe) {
      fg.runPhase = 'break';
      fg.runTimer = 2.9 + (idx % 3) * 0.4;
      // Fly-through break heading: continue past the hull at ±28° tangent and climb/dive steeply over/under before banking back.
      fg.breakYaw = wrapAngle(u.heading + (idx & 1 ? 0.48 : -0.48));
      B.host.note('break', u, dist, 0);
    }
  } else {
    fg.runTimer -= dt;
    if ((fg.runTimer <= 0 && dist >= reentryDist) || fg.runTimer <= -3.5) {
      fg.runPhase = 'approach';
      B.host.note('attack', u, dist, 0);
    }
  }

  if (fg.runPhase === 'break') {
    const flyYaw = fg.breakYaw ?? wrapAngle(u.heading + (idx & 1 ? 0.48 : -0.48));
    const gx = u.x + Math.cos(flyYaw) * 520;
    const gy = u.y + Math.sin(flyYaw) * 520;
    const gz = clamp((tgt.z || gzBase) + perchZ * 1.75, B.zMin, B.zMax);
    return settle(
      B,
      u,
      fg,
      steer(
        fg,
        gx,
        gy,
        gz,
        top * profile.speedScale,
        clamp(profile.turnMaxRad / Math.max(0.1, u.turnRate || 1.5), 0.2, 0.55),
        null,
        true,
        'break'
      ),
      dt,
      4.2,
      false
    );
  }

  const inFireCone = inCone(u, ax, ay, az, FIRE_CONE * 1.5, FIRE_CONE * 1.5, Infinity);
  const fires = inFireCone && canBurst;
  // Smoothstep dive curve from 900u -> 260u so bombers dive gracefully onto shield generators/hardpoints (no nose-bob step.)
  const diveT = clamp((dist - 260) / 640, 0, 1);
  const smoothDive = diveT * diveT * (3 - 2 * diveT);
  const approachZ = clamp(az + perchZ * smoothDive, B.zMin, B.zMax);
  // A bomber uses its speed getting there: full throttle on the long approach, boosting while it is still far out,
  // and with a pursuer behind it weaves (boosting whenever it can) so a chaser cannot simply sit on its tail.
  let runWant = top * (bomber ? profile.speedScale : profile.speedScale * 0.95),
    gx = ax,
    gy = ay,
    gz = approachZ;
  if (bomber) {
    const chased = fg.runThreat && !fg.runThreat.dead;
    if (dist > BOMBER_DASH || chased) runWant = top * (dist > minSafe * 2 ? 1.25 : 1);
    else if (dist > minSafe * 2) runWant = top;
    if (chased && dist > minSafe * 2.5) {
      const ph = B.time * BOMBER_WEAVE_RATE + u.id * 1.7,
        side = Math.sin(ph) * Math.min(BOMBER_WEAVE, dist * 0.12);
      gx += -Math.sin(approachYaw) * side;
      gy += Math.cos(approachYaw) * side;
      gz = clamp(gz + Math.cos(ph * 0.8) * BOMBER_WEAVE * 0.5, B.zMin, B.zMax);
    }
  }
  const holdTorpRun = B.starfighter && bomber && u.torpsReady ? tgt : null;
  return settle(
    B,
    u,
    fg,
    steer(
      fg,
      gx,
      gy,
      gz,
      runWant,
      clamp(profile.turnMaxRad / Math.max(0.1, u.turnRate || 1.5), 0.2, 0.55),
      fires ? tgt : null,
      true,
      'attack'
    ),
    dt,
    5.0,
    false,
    holdTorpRun
  );
}

// DASH. Bombers on their way to their target fly flat out in a loose spread, boosting while far from it, and
// weave (boosting whenever they can) once someone is on their tail. The attack run takes over in range of it.
export function flyDash(B, u, fg, T, dt) {
  const { profile, dashTo, idx, top } = T;
  fg.state = STATE.DASH;
  const yaw = Math.atan2(dashTo.y - u.y, dashTo.x - u.x),
    dist = Math.hypot(dashTo.x - u.x, dashTo.y - u.y, dashTo.z - u.z),
    slot = fingerFourOffset(idx, 1.15),
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  let gx = dashTo.x - s * slot.y * BOMBER_SPREAD,
    gy = dashTo.y + c * slot.y * BOMBER_SPREAD,
    gz = clamp(dashTo.z + slot.z * BOMBER_SPREAD, B.zMin, B.zMax);
  const chased = fg.runThreat && !fg.runThreat.dead;
  if (chased) {
    const ph = B.time * BOMBER_WEAVE_RATE + u.id * 1.7,
      side = Math.sin(ph) * Math.min(BOMBER_WEAVE * 6, dist * 0.45);
    gx += -s * side;
    gy += c * side;
    gz = clamp(gz + Math.cos(ph * 0.8) * Math.min(BOMBER_WEAVE * 3, dist * 0.25), B.zMin, B.zMax);
  }
  return settle(
    B,
    u,
    fg,
    steer(
      fg,
      gx,
      gy,
      gz,
      top * (dist > BOMBER_DASH || chased ? 1.25 : 1),
      clamp(profile.turnMaxRad / Math.max(0.1, u.turnRate || 1.5), 0.2, 0.55),
      null,
      false,
      'form'
    ),
    dt,
    3.2,
    true,
    u.pressHome ? dashTo : null
  );
}

const _lead = { x: 0, y: 0, z: 0 },
  _nose = { x: 0, y: 0, z: 0 },
  LEAD_MOST = 1.8; // (seconds ahead a craft looks at most)

// INTERCEPT, or pursuit: 3D dogfighting, with an extension after each overshoot, and in bursts.
export function flyPursuit(B, u, fg, T, dogfightTarget, dt) {
  const { squad, profile, skill, sf, idx, top, low, gzBase, canBurst } = T;
  fg.state = STATE.INTERCEPT;
  fg.aimTimer -= dt;
  if (fg.aimTimer <= 0) {
    fg.aimTimer = skill.aimDelay;
    leadPoint(
      u,
      dogfightTarget,
      dogfightTarget.course || noseOf(dogfightTarget, _nose),
      B.host.shotSpeed(u),
      _lead,
      LEAD_MOST,
      B.zMin,
      B.zMax
    );
    fg.cachedLeadX = _lead.x;
    fg.cachedLeadY = _lead.y;
    fg.cachedLeadZ = _lead.z;
  } else {
    const tv = dogfightTarget.speed;
    const tp = dogfightTarget.pitch;
    const tc = Math.cos(tp);
    fg.cachedLeadX += Math.cos(dogfightTarget.heading) * tc * tv * dt;
    fg.cachedLeadY += Math.sin(dogfightTarget.heading) * tc * tv * dt;
    fg.cachedLeadZ = clamp(fg.cachedLeadZ + Math.sin(tp) * tv * dt, B.zMin, B.zMax);
  }

  // Add gentle lateral flank offset for wingmen attacking the same target so they don't stack in one line.
  let aimX = fg.cachedLeadX;
  let aimY = fg.cachedLeadY;
  let aimZ = fg.cachedLeadZ;
  const dx = aimX - u.x;
  const dy = aimY - u.y;
  const dz = aimZ - u.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > 320) {
    // Pincer: when a squadmate is already on the same target, the second craft swings wide and high to come at it
    // from the flank (difficulty's teamwork chance, rolled every 3 seconds).
    let pincer = false;
    if (sf)
      pincer =
        !!fg.pair &&
        fg.pair[0] !== u &&
        dist > 380 &&
        fg.pair[0].partner === dogfightTarget &&
        detUnitRand(u, Math.floor(B.time / 3), 35) < skill.teamwork;
    else if (idx > 0 && squad && dist > 380 && detUnitRand(u, Math.floor(B.time / 3), 35) < skill.teamwork) {
      for (const m of squad.fighters)
        if (m !== u && !m.dead && m.partner === dogfightTarget && squad.fighters.indexOf(m) < idx) pincer = true;
    }
    if (pincer) {
      const side = idx & 1 ? 1 : -1;
      const flank = side * Math.min(dist * 0.5, 420);
      const th = Math.atan2(dy, dx);
      aimX += -Math.sin(th) * flank;
      aimY += Math.cos(th) * flank;
      aimZ = clamp(aimZ + side * Math.min(dist * 0.2, 160), B.zMin, B.zMax);
    } else if (idx > 0) {
      const flank = (idx & 1 ? 1 : -1) * skill.flankSpread;
      const th = Math.atan2(dy, dx);
      aimX += -Math.sin(th) * flank;
      aimY += Math.cos(th) * flank;
    }
    // Smooth distance-interpolated High-Yo-Yo climb-and-dive arc (no step-function nose-bob.)
    const vertSign = u.id & 1 ? 1 : -1;
    const yoFrac = clamp((dist - 280) / 340, 0, 1);
    const vertOff = (profile.role === SHIP_ROLE.INTERCEPTOR ? 210 : 145) * (yoFrac * yoFrac * (3 - 2 * yoFrac));
    aimZ = clamp(aimZ + vertSign * vertOff, B.zMin, B.zMax);
  }

  const canShoot = inCone(
    u,
    fg.cachedLeadX,
    fg.cachedLeadY,
    fg.cachedLeadZ,
    FIRE_CONE * skill.coneScale,
    FIRE_CONE * skill.coneScale,
    Infinity
  );
  // Lining up: the target must stay in the cone for the difficulty's telegraph time before the first shot.
  fg.solution = canShoot && fg.solutionOn === dogfightTarget ? (fg.solution || 0) + dt : 0;
  fg.solutionOn = canShoot ? dogfightTarget : null;

  // Overshoot / Too-Close Tail-Crowd -> EXTEND transition (prevents AI from parking right on your tail.).
  const toTgtDot = dist > 1 ? (dx * Math.cos(u.heading) + dy * Math.sin(u.heading)) / Math.max(1, Math.hypot(dx, dy)) : 1;
  const realDist = Math.hypot(dogfightTarget.x - u.x, dogfightTarget.y - u.y, dogfightTarget.z - u.z);
  // Overshot: we passed the target (or are about to ram it) and should extend and come back around. Not when the
  // target is behind us pointing at us: that is someone on our six, which the defensive moves above handle, and
  // flying straight away from it would only hand it the shot.
  // A craft that was in front of us within the last 1.5 s and is now behind is one we passed, even though it points
  // at us right after the pass.
  if (toTgtDot > 0.3) fg.aheadAt = B.time;
  const justPassed = B.time - (fg.aheadAt ?? -99) < 1.5;
  const chasingUs = !justPassed && inCone(dogfightTarget, u.x, u.y, u.z, 0.72, 0.72, Infinity);
  const overshot = !chasingUs && ((dist < profile.slashDist && toTgtDot < 0.15) || realDist < 145 || (realDist < 185 && !canBurst));
  if (overshot) {
    const extScale = skill.extendScale ?? 0.85;
    fg.extendTimer = (profile.extendMin + detUnitRand(u, B.time, 11) * profile.extendSpan) * extScale;
    const peelSign = detUnitRand(u, B.time, 12) >= 0.5 ? 1 : -1;
    fg.extendHeading = wrapAngle(u.heading + peelSign * (realDist < 185 ? 0.65 : 0.32));
    fg.extendFrom = dogfightTarget;
    fg.extendTurn = peelSign * skill.extendCurve;
    const climbSign = u.z > gzBase + 120 ? -1 : u.z < gzBase - 120 ? 1 : idx & 1 ? 1 : -1;
    fg.extendZ = clamp(u.z + climbSign * profile.altSpan * 0.8, B.zMin, B.zMax);
    fg.stalemateTimer = 0;
    fg.state = STATE.EXTEND;
    return settle(
      B,
      u,
      fg,
      steer(
        fg,
        u.x + Math.cos(fg.extendHeading) * 520,
        u.y + Math.sin(fg.extendHeading) * 520,
        fg.extendZ,
        top * clamp(profile.speedScale * (skill.surgeFactor || 1.08), 0.96, 1.2),
        clamp((profile.turnMaxRad * 0.65 * (skill.turnSkill || 1)) / Math.max(0.1, u.turnRate || 1.5), 0.08, 0.55),
        null,
        false,
        'break'
      ),
      dt,
      3.8,
      true
    );
  }

  // Stalemate detection: break turning circles after 4.5s into a clean climbing extension.
  if (dist <= STALEMATE_DIST && !canShoot) {
    fg.stalemateTimer += dt;
    if (fg.stalemateTimer >= (profile.stalemateTime ?? STALEMATE_TIME)) {
      fg.stalemateTimer = 0;
      fg.extendTimer = (profile.extendMin + detUnitRand(u, B.time, 7) * profile.extendSpan) * (skill.extendScale ?? 0.85);
      fg.extendHeading = wrapAngle(u.heading + (detUnitRand(u, B.time, 8) >= 0.5 ? 0.5 : -0.5));
      fg.extendFrom = dogfightTarget;
      fg.extendTurn = Math.sign(wrapAngle(fg.extendHeading - u.heading)) * skill.extendCurve;
      fg.extendZ = clamp(u.z + (u.z > gzBase ? -1 : 1) * profile.altSpan * 0.85, B.zMin, B.zMax);
      B.host.note('stalemate', u, dist, 0);
    }
  } else {
    fg.stalemateTimer = Math.max(0, fg.stalemateTimer - dt * 0.6);
  }

  // Realistic pursuit standoff & difficulty-scaled energy management (matches player speed band & surges to close).
  const spdCap = top * clamp(profile.speedScale, 0.72, 1.22);
  const standoff = Math.max(240, (u.follow || 90) * 2.5);
  const turnCap = clamp((profile.turnMaxRad * skill.turnSkill) / Math.max(0.1, u.turnRate || 1.5), 0.1, skill.interceptTurnCap ?? 0.74);
  const tgtSpd = dogfightTarget.speed || top * 0.86;
  const minDogfightSpd = Math.max(low * 0.9, spdCap * 0.56);
  let want;
  if (realDist < standoff * 0.85) {
    // Match or brake behind a slower target to stay in the guns envelope instead of overshooting
    want = clamp(tgtSpd * 0.84, minDogfightSpd, spdCap);
  } else if (realDist < standoff * 1.45) {
    // Guns engagement envelope: pace the target with clean closing energy
    const closeFrac = (realDist - standoff * 0.85) / (standoff * 0.6);
    want = clamp(tgtSpd * (0.94 + closeFrac * 0.26), minDogfightSpd, spdCap);
  } else {
    want = spdCap;
  }
  // Subtle organic pursuit weave inside the engagement envelope so chasers don't look glued on rails
  if (realDist > 180 && realDist < 520) {
    const weave = Math.sin(B.time * 1.15 + u.id * 2.3) * 28;
    const th = Math.atan2(dy, dx);
    aimX += -Math.sin(th) * weave;
    aimY += Math.cos(th) * weave;
    aimZ = clamp(aimZ + Math.cos(B.time * 0.9 + u.id * 1.7) * 18, B.zMin, B.zMax);
  }
  const fireNow = canShoot && canBurst && fg.solution >= skill.telegraph;
  return settle(B, u, fg, steer(fg, aimX, aimY, aimZ, want, turnCap, fireNow ? dogfightTarget : null, false, 'attack'), dt, 4.5, true);
}

// EXTEND: a clean 2.4-3.8s banked straightaway climb or dive: it makes for fun, readable kill windows.
export function flyExtend(B, u, fg, T, dt) {
  const { profile, skill, bomber, sf, top, gzBase } = T;
  fg.extendTimer = Math.max(0, fg.extendTimer - dt);
  fg.state = STATE.EXTEND;
  if (sf) {
    // A curving break, not a straight line, and over once there is room to turn back in on the target.
    fg.extendHeading = wrapAngle(fg.extendHeading + fg.extendTurn * dt);
    if (!fightable(u, fg.extendFrom) || (skill.judgement >= 0.5 && between(u, fg.extendFrom) > 520)) fg.extendTimer = 0;
  } else u.partner = null;
  const dist = Math.max(500, u.speed * 2.2);
  const gx = u.x + Math.cos(fg.extendHeading) * dist;
  const gy = u.y + Math.sin(fg.extendHeading) * dist;
  const turnCap = clamp((profile.turnMaxRad * (sf ? 0.8 : 0.6)) / Math.max(0.1, u.turnRate || 1.5), 0.05, sf ? 0.5 : 0.32);
  const allowSplitS = Math.abs(u.z - gzBase) > 130 && !bomber;
  return settle(
    B,
    u,
    fg,
    steer(fg, gx, gy, fg.extendZ, top * Math.min(0.94, profile.speedScale), turnCap, null, allowSplitS, 'break'),
    dt,
    3.8,
    true
  );
}
