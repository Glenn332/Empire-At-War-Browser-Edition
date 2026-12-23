// Space Battlefront 6DoF player flight physics, exact 3D mesh collision response,
// S-Foil / ability sync, and wingman tactical escort & formation logic.
// Extracted from sim.js so vanilla RTS simulation code stays clean and upstream-friendly.

import { crash } from './sfcrash.js';
import { floorAt } from './sffloor.js';
import { contact, landContact, landCrash } from './sflandhit.js';
import { peelOff, roomBeside } from './sflandraid.js';
import { cruiseSpeed, stepCruise } from './sfcruise.js';
import * as THREE from '../../vendor/three/build/three.module.js';
import { useAbility } from './abilities.js';
import { skillOf } from './sfdifficulty.js';
import { wrapAngle as wrapAngleShared } from './fighterflight.js';
import {
  craftFlown,
  evaluateFotGFlightAI,
  findLocalDogfightTarget,
  findThreatFor,
  formationOffset,
  shipRoleProfile,
  SHIP_ROLE
} from './sfdogfightai.js';
import { sfCraftFlight, sfTurnAtSpeed, starfighterCapabilities, SF_ACCEL } from './sfdefs.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// The piloted craft's own soft altitude leash, widened with the AI's for a Fleet Battle (setPlayerZLeash).
let Z_LEASH_MIN = -340;
let Z_LEASH_MAX = 360;
export function setPlayerZLeash(wide = 0) {
  Z_LEASH_MIN = wide ? -wide : -340;
  Z_LEASH_MAX = wide ? wide : 360;
}
// Where the piloted craft's ceiling and floor are (the HUD warns as it reaches one: ui.js zEdge).
export function playerZLeash() {
  return [Z_LEASH_MIN, Z_LEASH_MAX];
}

const _bfEuler = new THREE.Euler(0, 0, 0, 'ZXY');
const _bfDq = new THREE.Quaternion();
const _bfTgtQ = new THREE.Quaternion();
const _bfFwd = new THREE.Vector3();
const _bfTan = new THREE.Vector3();
const _bfGo = new THREE.Vector3();
const _room = { x: 0, y: 0, z: 0 };

// The weight of a pilot's craft in the Starfighter modes, for a craft of middling mass (an X-wing). A heavier one takes
// longer over all of it, a lighter one less (craftMass).
//   turnIn, turnOut  how much longer than its class's own time a turn takes to build up and to stop. It stops sooner
//                    than it builds, so the nose goes where it is put.
//   slide            how long the craft's course takes to come round to its nose (seconds), and how far off it can be
//   drag             the share of its speed a full slide costs
export const FLIGHT_WEIGHT = { turnIn: 1.8, turnOut: 1.15, slide: 0.16, boostSlide: 1.35, most: 0.38, drag: 0.1 };
export const craftMass = phys => clamp((phys.damp || 0.25) / 0.25, 0.7, 1.5);

// Brings `v` towards `target`, in `grow` seconds when that is a harder turn the same way, else in `fade`.
const weigh = (v, target, dt, grow, fade) => v + (target - v) * (1 - Math.exp(-dt / (target * v >= 0 && Math.abs(target) > Math.abs(v) ? grow : fade)));

// Where the craft is going, as a direction (in _bfGo): its course comes round to its nose (_bfFwd) over a moment, so it
// slides out of a turn. Kept in `st`. A craft just taken over, or out of a jump, starts along its nose.
function slideCourse(world, st, phys, dt) {
  const W = FLIGHT_WEIGHT,
    g = st.course;
  if (!g || !(world.time - st.courseAt < dt * 3 + 0.05)) {
    st.course = { x: _bfFwd.x, y: _bfFwd.y, z: _bfFwd.z };
    _bfGo.copy(_bfFwd);
  } else {
    const tau = W.slide * craftMass(phys) * (1 + (W.boostSlide - 1) * (st.boostBlend || 0));
    _bfGo.set(g.x, g.y, g.z).lerp(_bfFwd, 1 - Math.exp(-dt / tau));
    if (_bfGo.lengthSq() < 1e-6) _bfGo.copy(_bfFwd);
    _bfGo.normalize();
    const off = Math.acos(clamp(_bfGo.dot(_bfFwd), -1, 1));
    if (off > W.most) _bfGo.lerp(_bfFwd, 1 - W.most / off).normalize();
    g.x = _bfGo.x;
    g.y = _bfGo.y;
    g.z = _bfGo.z;
  }
  st.courseAt = world.time;
  return Math.acos(clamp(_bfGo.dot(_bfFwd), -1, 1));
}

// How much faster a craft flies with its S-foils closed, in every game. Its top speed already holds the game's own
// S-foil speed (the ability's SPEED_MULTIPLIER, while it is on); closedFoilScale takes that back out so the two do not
// add up.
const CLOSED_FOIL_SPEED = 1.25;
const closedFoilScale = u => CLOSED_FOIL_SPEED / (u.abilities?.find(a => a.active && a.def.kind === 'SPOILER_LOCK')?.def.mods?.get('SPEED_MULTIPLIER') || 1);

export function stepBattlefrontFlight(world, u, dt, ctx) {
  const { D, s, lead, st, top, low, gzBase } = ctx;
  let { k, gx, gy, gz, want, fireAt, loopAllowed, modeTag } = ctx;
  const isPlayer = !s || u === lead;

  if (isPlayer) {
    if (world.setPossessed) world.setPossessed(u.player, u.id);
    else world.possessedEntityId = u.id;
    const caps = starfighterCapabilities(u);
    const phys = caps.profile;
    const tNorm = (clamp(D.throttle, -1, 1) + 1) * 0.5;
    const effectiveSFoilsClosed = caps.hasSFoils && D.sFoils === false;

    // Class-dependent minimum combat speed (no 0-speed space hovering, even under Ion/Tractor Beam speed debuffs.):
    // Interceptors ~28%, standard fighters ~24%, heavy bombers/gunships ~20%.
    const minFrac = phys.minSpeedFrac ?? (phys.damp <= 0.21 ? 0.28 : phys.damp <= 0.29 ? 0.24 : 0.2);
    const effTop = Math.max((u.maxSpeed || 120) * 0.45, top || 0);
    const maxPace = effTop * phys.speedScale;
    const minPace = maxPace * minFrac;
    let pace = minPace + (maxPace - minPace) * tNorm;
    const closedK = effectiveSFoilsClosed ? closedFoilScale(u) : 1;
    if (effectiveSFoilsClosed) {
      pace *= closedK;
      k = Math.max(k, CLOSED_FOIL_SPEED);
    }

    // Smooth afterburner ramp-up and coast-down (prevents instant forward/back jump). In the Starfighter modes a boost
    // takes the craft quickly up to its full-throttle speed and no further, or in a cruise up to its cruising speed
    // (sfcruise.js).
    const boostTarget = D.boost ? 1 : 0;
    const boostRate = D.boost ? 1.1 : 0.75;
    st.boostBlend = (st.boostBlend || 0) + (boostTarget - (st.boostBlend || 0)) * Math.min(1, dt * boostRate);
    const fullPace = maxPace * closedK;
    if (st.boostBlend > 0.005) {
      if (world.starfighterMode) pace += (fullPace - pace) * (D.boost ? 1 : st.boostBlend);
      else {
        const bScale = 1 + 0.45 * st.boostBlend;
        pace *= bScale;
        k = Math.max(k, bScale);
      }
    }

    if (st.prevSFoils === undefined) st.prevSFoils = !effectiveSFoilsClosed;
    else if (caps.hasSFoils && st.prevSFoils !== !effectiveSFoilsClosed) {
      const wantLock = effectiveSFoilsClosed;
      const group = s ? s.fighters : [u];
      for (const f of group) {
        if (f.dead) continue;
        if (f.fstate) f.fstate.prevSFoils = !wantLock;
        const hasSpoiler = f.abilities?.some(a => a.def.kind === 'SPOILER_LOCK');
        if (hasSpoiler) {
          const isLocked = f.abilities.some(a => a.active && a.def.kind === 'SPOILER_LOCK');
          if (isLocked !== wantLock) useAbility(world, f, 'SPOILER_LOCK', wantLock);
        }
      }
    }

    // Quaternion 6DoF player flight physics with Squadrons-style throttle sweet spot & per-ship damping. (In the
    // Starfighter modes the sweet spot is the craft's speed, not its throttle: sfTurnAtSpeed.)
    const sweet = 1.2 - 0.3 * Math.min(1, Math.abs(tNorm - 0.58) / 0.42);
    const boostTurnScale = (st.boostBlend || 0) > 0.05 ? 1 - 0.18 * st.boostBlend : 1;
    const agil = world.starfighterMode ? sfTurnAtSpeed((u.speed || 0) / Math.max(1, maxPace), minFrac) * (u.mods?.turn ?? 1) : sweet * boostTurnScale;
    const dampK = Math.min(1, dt / phys.rotDamp);
    const rollDampK = Math.min(1, dt / phys.rollDamp);
    const targetYawVel = -clamp(D.turn, -1, 1) * phys.yawRate * agil;
    const targetPitchVel = clamp(D.pitch || 0, -1, 1) * phys.pitchRate * agil;
    const weighty = !!world.starfighterMode;
    if (weighty) {
      const grow = phys.rotDamp * FLIGHT_WEIGHT.turnIn,
        fade = phys.rotDamp * FLIGHT_WEIGHT.turnOut;
      st.rotVelYaw = weigh(st.rotVelYaw || 0, targetYawVel, dt, grow, fade);
      st.rotVelPitch = weigh(st.rotVelPitch || 0, targetPitchVel, dt, grow, fade);
    } else {
      st.rotVelYaw = (st.rotVelYaw || 0) + (targetYawVel - (st.rotVelYaw || 0)) * dampK;
      st.rotVelPitch = (st.rotVelPitch || 0) + (targetPitchVel - (st.rotVelPitch || 0)) * dampK;
    }

    const q = (st.quat ||= new THREE.Quaternion().setFromEuler(
      _bfEuler.set(-(u.pitch || 0), u.roll || 0, u.heading + Math.PI / 2, 'ZXY')
    ));
    if (D.level) {
      _bfEuler.setFromQuaternion(q, 'ZXY');
      _bfTgtQ.setFromEuler(_bfEuler.set(0, 0, _bfEuler.z, 'ZXY'));
      const dot = clamp(Math.abs(q.dot(_bfTgtQ)), 0, 1);
      const ang = 2 * Math.acos(dot);
      if (ang > 0.004) {
        const maxRate = Math.min(phys.rollRate * 0.72, phys.pitchRate * 0.95);
        const ease = Math.min(1, ang * 1.6 + 0.22);
        const step = Math.min(ang, maxRate * ease * dt);
        q.slerp(_bfTgtQ, step / ang);
      } else {
        q.copy(_bfTgtQ);
      }
      st.rotVelYaw *= 0.88;
      st.rotVelPitch *= 0.88;
      st.rotVelRoll *= 0.85;
    } else {
      if (Math.abs(D.roll || 0) > 0.05) {
        const targetRollVel = clamp(D.roll, -1, 1) * phys.rollRate;
        st.rotVelRoll = (st.rotVelRoll || 0) + (targetRollVel - (st.rotVelRoll || 0)) * rollDampK;
      } else {
        st.rotVelRoll = (st.rotVelRoll || 0) * (1 - rollDampK);
      }
      _bfDq.setFromEuler(_bfEuler.set(-st.rotVelPitch * dt, st.rotVelRoll * dt, st.rotVelYaw * dt, 'ZXY'));
      q.multiply(_bfDq).normalize();
    }

    _bfEuler.setFromQuaternion(q, 'ZXY');
    const h = wrapAngleShared(_bfEuler.z - Math.PI / 2);
    const p = -_bfEuler.x;
    const poleFlip = Math.abs(wrapAngleShared(h - u.heading)) > Math.PI * 0.65;
    const targetBank = Math.abs(D.roll || 0) > 0.05 ? 0 : clamp(st.rotVelYaw * 0.28, -0.35, 0.35);
    st.turnBank = (st.turnBank || 0) + (targetBank - (st.turnBank || 0)) * Math.min(1, dt * 6);
    const r = wrapAngleShared(_bfEuler.y + st.turnBank);
    st.battlefrontRoll = r;

    _bfFwd.set(0, -1, 0).applyQuaternion(q);
    // (elsewhere a craft goes just where its nose points)
    const slide = weighty ? slideCourse(world, st, phys, dt) : 0;
    if (!weighty) _bfGo.copy(_bfFwd);
    // Natural turn-speed bleed: tighter pitch/yaw maneuvers smoothly bleed speed (never below class min cruise).
    const turnLoad = Math.min(1, Math.hypot((st.rotVelYaw || 0) / Math.max(0.1, phys.yawRate), (st.rotVelPitch || 0) / Math.max(0.1, phys.pitchRate)));
    const turnBleed = (st.boostBlend > 0.1 ? 0.12 : 0.24) * turnLoad * turnLoad;
    if (weighty) {
      // Cruising (sfcruise.js). Closed S-foils add nothing to it past the craft's fastest.
      const cruising = stepCruise(world, u, dt, {
        top: maxPace,
        from: fullPace,
        ready: D.boost || tNorm > 0.95,
        load: turnLoad,
        boosting: !!D.boost,
        firing: (D.firing && !effectiveSFoilsClosed) || !!D.fireTorp
      });
      // (a boost in a cruise goes past the cruising speed: sfcruise.js boostOver)
      pace = Math.min(Math.max(cruiseSpeed(u, maxPace), fullPace, cruising), Math.max(pace, cruising));
    }
    pace = Math.max(minPace, pace * (1 - turnBleed) * (1 - FLIGHT_WEIGHT.drag * Math.min(1, slide / FLIGHT_WEIGHT.most)));
    st.collCalmTimer = Math.max(0, (st.collCalmTimer || 0) - dt);
    // Per-ship engine spool & momentum inertia: interceptors react briskly, heavy bombers carry real mass,
    // and reversing between acceleration and deceleration has a natural turbine spool transition.
    const baseDamp = phys.damp || 0.25;
    const boostAccel = st.boostBlend > 0.05 ? 1.75 : 1.0;
    const accelTau = (baseDamp * 3.1) / boostAccel / (world.starfighterMode ? SF_ACCEL : 1);
    const decelTau = baseDamp * 4.2;
    if (st.thrustSpool === undefined) st.thrustSpool = Math.max(minPace, u.speed || minPace);
    const spoolTau = (pace >= st.thrustSpool ? accelTau : decelTau) * 0.45;
    st.thrustSpool += (pace - st.thrustSpool) * Math.min(1, 1 - Math.exp(-dt / Math.max(0.08, spoolTau)));
    let speedTau = st.thrustSpool >= u.speed ? accelTau : decelTau;
    if (st.collCalmTimer > 0 && st.thrustSpool > u.speed) speedTau *= 2.8;
    let spd = Math.max(minPace * 0.85, u.speed + (st.thrustSpool - u.speed) * Math.min(1, 1 - Math.exp(-dt / Math.max(0.1, speedTau))));
    if (weighty && st.cruise.drop > 0) {
      // (a cruise ended: the craft sheds its cruising speed steadily over CRUISE.drop s, quickly but never at once)
      if (u.speed > pace) spd = Math.max(pace, u.speed - st.cruise.drop * dt);
      st.thrustSpool = Math.min(st.thrustSpool, spd);
      if (spd <= pace) st.cruise.drop = 0;
    }
    // Soft outer flight margin (1400u beyond map edge) + 8s Out-of-Bounds countdown instead of a hard invisible wall.
    const OOB_MARGIN = 1400;
    const OOB_ARRIVAL = 12;
    // Seconds a craft may stay outside the battlefield before it is lost.
    const OOB_TIME = 15;
    // (over a land map there is no wall at all: the ground goes on further than the countdown lasts)
    const margin = world.sfLand ? Infinity : OOB_MARGIN;
    const nx = clamp(u.x + _bfGo.x * spd * dt, world.min.x - margin, world.max.x + margin);
    const ny = clamp(u.y + _bfGo.y * spd * dt, world.min.y - margin, world.max.y + margin);
    // A craft arriving (in hyperspace, then until it first reaches the battlefield, for at most OOB_ARRIVAL s after it
    // drops out) is not counted as leaving it.
    if (u.hyper) {
      st.oobArmed = false;
      st.oobArriveUntil = world.time + OOB_ARRIVAL;
    } else if (st.oobArmed === undefined) {
      // (just spawned, on the arrival line outside: its jump begins a moment later. Without this its pilot was
      // warned of leaving the battlefield as they came in)
      st.oobArmed = false;
      st.oobArriveUntil = world.time + 1;
    }
    const outside = nx < world.min.x || nx > world.max.x || ny < world.min.y || ny > world.max.y;
    if (!outside) st.oobArmed = true;
    const outOfBounds = outside && !u.hyper && (st.oobArmed !== false || world.time > (st.oobArriveUntil || 0));
    if (outOfBounds) {
      st.oobRemaining = st.oobRemaining > 0 ? Math.max(0, st.oobRemaining - dt) : OOB_TIME;
      u.oobTimer = st.oobRemaining;
      if (st.oobRemaining <= 0) {
        st.oobRemaining = 0;
        u.oobTimer = 0;
        world.damage(u, Math.max(u.maxHealth * 10, 9999), { damageType: 'Damage_Default', shields: false, quiet: false });
      }
    } else {
      st.oobRemaining = 0;
      u.oobTimer = 0;
    }
    let nx2 = nx,
      ny2 = ny,
      nz = u.z + _bfGo.z * spd * dt,
      spd2 = spd;
    if (nz > Z_LEASH_MAX) nz -= (nz - Z_LEASH_MAX) * Math.min(1, dt * 2.5);
    else if (nz < Z_LEASH_MIN) nz -= (nz - Z_LEASH_MIN) * Math.min(1, dt * 2.5);
    // (a planet or moon below the battle pushes it up the same way: sffloor.js)
    const floor = floorAt(world, nx, ny);
    if (nz < floor) nz -= (nz - floor) * Math.min(1, dt * 2.5);

    // Precision 3D collision against stations, capital ships, frigates, turrets, freighters, and asteroid rocks.
    // Tight inner-hull footprint (0.52x box) so weaving between spires has zero phantom slowdown.
    const mBox = u.model?.box;
    const sc = u.scale || 1;
    const wingSpan = mBox ? clamp((mBox.max.x - mBox.min.x) * 0.5 * sc * 0.52, 2.6, 6.2) : 4.0;
    const noseFwd = mBox ? clamp((mBox.max.y - mBox.min.y) * 0.5 * sc * 0.54, 3.2, 7.2) : 5.0;
    const halfH = mBox ? clamp((mBox.max.z - mBox.min.z) * 0.5 * sc * 0.52, 1.3, 2.8) : 2.0;
    const myR = Math.max(2.6, Math.min(wingSpan, noseFwd) * 0.78);
    const fRightX = 1 - 2 * (q.y * q.y + q.z * q.z),
      fRightY = 2 * (q.x * q.y + q.z * q.w),
      fRightZ = 2 * (q.x * q.z - q.y * q.w);
    const fUpX = 2 * (q.x * q.z + q.y * q.w),
      fUpY = 2 * (q.y * q.z - q.x * q.w),
      fUpZ = 1 - 2 * (q.x * q.x + q.y * q.y);

    let collided = false;
    let maxImpactDot = 0,
      into = 0; // how squarely it flew into a surface, not away from one (0 to 1)
    let collNx = 0,
      collNy = 0,
      collNz = 0;
    const hitN = { x: 0, y: 0, z: 1 };
    const recordNormal = (nnx, nny, nnz, dot) => {
      into = Math.max(into, -(_bfGo.x * nnx + _bfGo.y * nny + _bfGo.z * nnz));
      if (dot >= maxImpactDot) {
        maxImpactDot = dot;
        collNx = nnx;
        collNy = nny;
        collNz = nnz;
      }
    };
    const collideSphere = (ox, oy, oz, orad) => {
      const safe = orad + myR;
      const cdx = nx2 - ox,
        cdy = ny2 - oy,
        cdz = nz - oz;
      const d2 = cdx * cdx + cdy * cdy + cdz * cdz;
      if (d2 >= safe * safe || d2 < 1e-4) return;
      const d = Math.sqrt(d2);
      const push = safe - d;
      const inv = 1 / d;
      const nnx = cdx * inv,
        nny = cdy * inv,
        nnz = cdz * inv;
      nx2 += nnx * push;
      ny2 += nny * push;
      nz += nnz * push;
      const imp = Math.abs(_bfFwd.x * nnx + _bfFwd.y * nny + _bfFwd.z * nnz);
      recordNormal(nnx, nny, nnz, imp);
      collided = true;
    };
    const collideBox = (obs, hx, hy, hz) => {
      const oh = obs.heading || 0;
      const oc = Math.cos(-oh),
        os = Math.sin(-oh);
      const rdx = nx2 - obs.x,
        rdy = ny2 - obs.y,
        rdz = nz - (obs.z || 0);
      const lx = rdx * oc - rdy * os;
      const ly = rdx * os + rdy * oc;
      const lz = rdz;
      const bx = hx + myR,
        by = hy + myR,
        bz = hz + myR;
      if (Math.abs(lx) >= bx || Math.abs(ly) >= by || Math.abs(lz) >= bz) return;
      const px = bx - Math.abs(lx);
      const py = by - Math.abs(ly);
      const pz = bz - Math.abs(lz);
      let nlx = lx,
        nly = ly,
        nlz = lz,
        lnx = 0,
        lny = 0,
        lnz = 0;
      if (px <= py && px <= pz) {
        nlx = lx >= 0 ? bx : -bx;
        lnx = lx >= 0 ? 1 : -1;
      } else if (py <= px && py <= pz) {
        nly = ly >= 0 ? by : -by;
        lny = ly >= 0 ? 1 : -1;
      } else {
        nlz = lz >= 0 ? bz : -bz;
        lnz = lz >= 0 ? 1 : -1;
      }
      const ic = Math.cos(oh),
        is = Math.sin(oh);
      nx2 = obs.x + nlx * ic - nly * is;
      ny2 = obs.y + nlx * is + nly * ic;
      nz = (obs.z || 0) + nlz;
      const nnx = lnx * ic - lny * is,
        nny = lnx * is + lny * ic,
        nnz = lnz;
      const imp = Math.max(0.2, -(_bfFwd.x * nnx + _bfFwd.y * nny + _bfFwd.z * nnz));
      recordNormal(nnx, nny, nnz, imp);
      collided = true;
    };
    const testMeshObstacle = obs => {
      const u0x = u.x,
        u0y = u.y,
        u0z = u.z || 0;
      let bestT = 2;
      let bestProbe = -1;
      let bnx = 0,
        bny = 0,
        bnz = 1;
      const probes = [
        [0, 0, 0, noseFwd],
        [fRightX * wingSpan, fRightY * wingSpan, fRightZ * wingSpan, noseFwd * 0.45],
        [-fRightX * wingSpan, -fRightY * wingSpan, -fRightZ * wingSpan, noseFwd * 0.45],
        [fUpX * halfH, fUpY * halfH, fUpZ * halfH, noseFwd * 0.45],
        [-fUpX * halfH, -fUpY * halfH, -fUpZ * halfH, noseFwd * 0.45]
      ];
      for (let pi = 0; pi < probes.length; pi++) {
        const [ox, oy, oz, fwdExt] = probes[pi];
        const t = world.meshStepNormal(
          obs,
          u0x + ox,
          u0y + oy,
          u0z + oz,
          nx2 + ox + _bfFwd.x * fwdExt,
          ny2 + oy + _bfFwd.y * fwdExt,
          nz + oz + _bfFwd.z * fwdExt,
          hitN
        );
        if (t >= 0 && t < bestT) {
          bestT = t;
          bestProbe = pi;
          bnx = hitN.x;
          bny = hitN.y;
          bnz = hitN.z;
        }
      }
      if (bestProbe >= 0) {
        const [, , , fwdExt] = probes[bestProbe];
        const segX = nx2 - u0x + _bfFwd.x * fwdExt;
        const segY = ny2 - u0y + _bfFwd.y * fwdExt;
        const segZ = nz - u0z + _bfFwd.z * fwdExt;
        const hitX = u0x + segX * bestT - _bfFwd.x * fwdExt;
        const hitY = u0y + segY * bestT - _bfFwd.y * fwdExt;
        const hitZ = u0z + segZ * bestT - _bfFwd.z * fwdExt;
        const remX = nx2 - hitX,
          remY = ny2 - hitY,
          remZ = nz - hitZ;
        const remDot = remX * bnx + remY * bny + remZ * bnz;
        const slideX = remX - Math.min(0, remDot) * bnx;
        const slideY = remY - Math.min(0, remDot) * bny;
        const slideZ = remZ - Math.min(0, remDot) * bnz;
        const clear = bestProbe === 0 ? 1.6 : 1.2;
        let candX = hitX + slideX * 0.45 + bnx * clear;
        let candY = hitY + slideY * 0.45 + bny * clear;
        let candZ = hitZ + slideZ * 0.45 + bnz * clear;
        // Anti-tunneling corner-seam guard: verify the slid destination doesn't cross a second triangle.
        const verifyHit = world.meshStepNormal(obs, u0x, u0y, u0z, candX, candY, candZ, hitN);
        if (verifyHit >= 0) {
          candX = u0x + (candX - u0x) * Math.max(0, verifyHit - 0.15) + hitN.x * 2.2;
          candY = u0y + (candY - u0y) * Math.max(0, verifyHit - 0.15) + hitN.y * 2.2;
          candZ = u0z + (candZ - u0z) * Math.max(0, verifyHit - 0.15) + hitN.z * 2.2;
          // Final fallback: if wedged in an acute corner, stay outside at safe pre-step point nudged along outward normal.
          if (world.meshStepNormal(obs, u0x, u0y, u0z, candX, candY, candZ, null) >= 0) {
            candX = u0x + bnx * 2.0;
            candY = u0y + bny * 2.0;
            candZ = u0z + bnz * 2.0;
          }
        }
        nx2 = candX;
        ny2 = candY;
        nz = candZ;
        const impactDot = Math.abs(_bfFwd.x * bnx + _bfFwd.y * bny + _bfFwd.z * bnz);
        recordNormal(bnx, bny, bnz, impactDot);
        collided = true;
      }
      const sideProbes = [
        [fRightX * wingSpan, fRightY * wingSpan, fRightZ * wingSpan],
        [-fRightX * wingSpan, -fRightY * wingSpan, -fRightZ * wingSpan],
        [fUpX * halfH, fUpY * halfH, fUpZ * halfH],
        [-fUpX * halfH, -fUpY * halfH, -fUpZ * halfH]
      ];
      for (let si = 0; si < sideProbes.length; si++) {
        const [sx, sy, sz] = sideProbes[si];
        const stHit = world.meshStepNormal(obs, nx2, ny2, nz, nx2 + sx, ny2 + sy, nz + sz, hitN);
        if (stHit >= 0) {
          const pen = (1 - stHit) * Math.hypot(sx, sy, sz) + 0.4;
          nx2 += hitN.x * pen;
          ny2 += hitN.y * pen;
          nz += hitN.z * pen;
          // Only trigger speed-braking if a wing deeply hits the surface (not a near-miss graze while weaving.).
          if (stHit < 0.62) {
            recordNormal(hitN.x, hitN.y, hitN.z, 0.28);
            collided = true;
          }
        }
      }
    };

    // (and in the Starfighter modes, the map's decorations: main.js placeScenery)
    const scenery = world.starfighterMode && world.sfScenery;
    // (joined once a step for every craft)
    if (scenery && world._bfObsAt !== world.time) {
      world._bfObsAt = world.time;
      world._bfObs = world.units.concat(scenery);
    }
    for (const obs of scenery ? world._bfObs : world.units) {
      if (obs.dead || obs === u || obs.isFighter || obs.sfGround) continue;
      if (obs.type && (obs.type.bool('Is_Nebula') || obs.type.bool('Is_Ion_Storm'))) continue;
      const isAstField = obs.type && obs.type.bool('Is_Asteroid_Field');
      const reach = Math.max(obs.hitRadius || 0, obs.collR || 0, obs.visualRadius || 0, obs.hitA || 0, obs.hitB || 0) + noseFwd + 40;
      const odx = nx2 - obs.x,
        ody = ny2 - obs.y,
        odz = nz - (obs.z || 0);
      if (odx * odx + ody * ody + odz * odz > reach * reach) continue;
      const hasExactMesh = !!(obs.rawModel || obs.coll || obs.hpShapeColl || obs.hpColl);
      if (hasExactMesh) {
        testMeshObstacle(obs);
      } else if (!isAstField) {
        if (obs.hitA > 10 && obs.hitB > 10 && obs.hitC > 6) {
          collideBox(obs, obs.hitA * 0.72, obs.hitB * 0.72, obs.hitC * 0.72);
        } else if (obs.hitRadius >= 18) {
          collideSphere(obs.x, obs.y, obs.z || 0, obs.hitRadius * 0.58);
        }
      }
    }

    // (a land map's ground, and all that stands on it: sflandhit.js)
    const onLand = !!world.sfLand && landContact(world, u, u.x, u.y, u.z || 0, nx2, ny2, nz, h, p, r);
    if (onLand) {
      nx2 = contact.x;
      ny2 = contact.y;
      nz = contact.z;
      into = Math.max(into, contact.into);
      if (contact.into >= maxImpactDot) {
        maxImpactDot = contact.into;
        collNx = contact.nx;
        collNy = contact.ny;
        collNz = contact.nz;
      }
      collided = true;
    }

    let hOut = h,
      pOut = p,
      rOut = r;
    if (collided) {
      if (maxImpactDot < 0.35) {
        // Light glancing brush: keep almost all speed so weaving through spires stays fast and fluid.
        const targetSpd = u.speed * (0.98 - maxImpactDot * 0.14);
        spd2 = u.speed + (targetSpd - u.speed) * Math.min(1, dt * 6);
      } else {
        const targetSpd = Math.max(24, top * (0.45 - maxImpactDot * 0.24));
        spd2 = u.speed + (targetSpd - u.speed) * Math.min(1, dt * 9);
        st.collCalmTimer = 0.3;
      }
      const nl = Math.hypot(collNx, collNy, collNz);
      // a craft sliding into a surface goes on along it, not into it
      if (weighty && nl > 0.5) {
        const g = st.course,
          inward = Math.min(0, g.x * collNx + g.y * collNy + g.z * collNz);
        _bfGo.set(g.x - collNx * inward, g.y - collNy * inward, g.z - collNz * inward);
        if (_bfGo.lengthSq() > 1e-4) {
          _bfGo.normalize();
          g.x = _bfGo.x;
          g.y = _bfGo.y;
          g.z = _bfGo.z;
        }
      }
      if (nl > 0.5) {
        const fn = _bfFwd.x * collNx + _bfFwd.y * collNy + _bfFwd.z * collNz;
        if (fn < 0) {
          const awayBias = maxImpactDot < 0.42 ? 0.08 : 0.25;
          let tx = _bfFwd.x - fn * collNx + collNx * awayBias,
            ty = _bfFwd.y - fn * collNy + collNy * awayBias,
            tz = _bfFwd.z - fn * collNz + collNz * awayBias;
          const tl = Math.hypot(tx, ty, tz);
          if (tl > 1e-4) {
            tx /= tl;
            ty /= tl;
            tz /= tl;
            const turnAmt = maxImpactDot < 0.42 ? Math.min(0.035, dt * 0.8) : Math.min(0.12, dt * (1.4 + maxImpactDot * 1.2));
            _bfTgtQ.setFromUnitVectors(_bfFwd, _bfTan.set(tx, ty, tz));
            _bfDq.identity().slerp(_bfTgtQ, turnAmt);
            q.premultiply(_bfDq).normalize();
            _bfEuler.setFromQuaternion(q, 'ZXY');
            hOut = wrapAngleShared(_bfEuler.z - Math.PI / 2);
            pOut = -_bfEuler.x;
            rOut = wrapAngleShared(_bfEuler.y + (st.turnBank || 0));
            st.battlefrontRoll = rOut;
            _bfFwd.set(0, -1, 0).applyQuaternion(q);
          }
        }
      }
      // (a pilot on another page says when they crash: the host's copy of their craft only follows)
      if (world.starfighterMode && !world.flownElsewhere?.(u)) (onLand ? landCrash : crash)(world, u, spd * into);
      if (world.time - (st.lastScrapeAt || -10) > 0.55 && spd > 65 && maxImpactDot >= 0.28) {
        st.lastScrapeAt = world.time;
        if (!world.starfighterMode) {
          const impactDmg = Math.min(16, spd * (0.012 + maxImpactDot * 0.03));
          world.damage(u, impactDmg, { damageType: 'Damage_Default', shields: true, quiet: true });
        }
        const scrapeSfx = u.type?.str('SFXEvent_Damaged_By_Asteroid') || 'SFX_Asteroid_Detonation';
        if (u.id === world.possessedEntityId) world.audio.play?.(scrapeSfx, nx2, ny2, undefined, nz);
      }
    }

    st.battlefrontPose = { x: nx2, y: ny2, z: nz, heading: hOut, pitch: pOut, roll: rOut, speed: spd2, flip: poleFlip };
    if (s) {
      s.x = nx2;
      s.y = ny2;
      if (s.about) {
        s.about.x = nx2;
        s.about.y = ny2;
        s.about.cell = false;
      }
    }
    gx = nx2 + _bfFwd.x * 400;
    gy = ny2 + _bfFwd.y * 400;
    gz = nz + _bfFwd.z * 400;
    want = spd2;
    modeTag = 'attack';
    fireAt = !effectiveSFoilsClosed && D.firing ? (D.target && !D.target.dead ? D.target : D.spot) : null;
    // (the craft that decide after it this step see what it did)
    craftFlown(world, u);
  } else {
    const idx = s ? s.fighters.indexOf(u) : 1;
    // Engaging at will (order 0) in the starfighter modes, squadmates after the first fly free across the battle;
    // any other order (attack my target, cover me, form up) is followed by every squadmate.
    const isSfFreePilot = !!(world.starfighterMode && idx >= 2 && !D.wingmanMode);
    let wingTgt = null;
    let protectLead = null;
    const findNearbyEnemyStructureOrShip = maxRange => {
      const myTeam = u.player?.team;
      let best = null,
        bd2 = maxRange * maxRange;
      for (const e of world.units) {
        if (e.dead || e.isFighter || e.sfInvincible || !e.player || e.player.id < 0 || e.player.team === myTeam) continue;
        if (e.isPad && !(e.maxHealth > 0)) continue;
        if (e.type && (e.type.bool('Is_Nebula') || e.type.bool('Is_Ion_Storm') || e.type.bool('Is_Asteroid_Field'))) continue;
        if (world.canSee && !world.canSee(u.player, e)) continue;
        const d2 = (e.x - u.x) ** 2 + (e.y - u.y) ** 2 + ((e.z || 0) - (u.z || 0)) ** 2;
        if (d2 < bd2) {
          bd2 = d2;
          best = e;
        }
      }
      return best;
    };
    if (isSfFreePilot) {
      // Free squadmates hunt fighters across the battle. Only bombers go looking for capital ships far off; a fighter
      // takes on a ship only when one is close, instead of diving alone into a frigate's flak from 3000 units away.
      const shipRange = shipRoleProfile(u).role === SHIP_ROLE.BOMBER ? 3200 : 1100;
      wingTgt = findLocalDogfightTarget(world, u, null, 3200, idx) || findNearbyEnemyStructureOrShip(shipRange);
    } else if (D.wingmanMode === 2) {
      protectLead = lead;
      wingTgt = findThreatFor(world, u, lead, 1200) || findLocalDogfightTarget(world, u, null, 950, idx);
    } else if (D.wingmanMode === 1) {
      wingTgt =
        D.target && !D.target.dead && D.target !== D.spot
          ? D.target
          : findLocalDogfightTarget(world, u, null, 2000, idx) || findNearbyEnemyStructureOrShip(1600);
    } else if (D.wingmanMode === 0 || world.starfighterMode) {
      protectLead = lead;
      wingTgt =
        findThreatFor(world, u, lead, 950) ||
        findLocalDogfightTarget(world, u, null, 1100, idx) ||
        findNearbyEnemyStructureOrShip(1100);
    }
    const wingCanSFoils = starfighterCapabilities(u).hasSFoils;
    const wingSFoilsClosed = !isSfFreePilot && wingCanSFoils && D.sFoils === false;
    // In a Starfighter mode they are as fast, and turn as hard, as any AI craft of their class (updateFighter in sim.js).
    const wingFlight = world.starfighterMode ? sfCraftFlight(u.type) : null,
      ownTop = wingFlight ? top * wingFlight.pace : top,
      ownLow = wingFlight ? ownTop * wingFlight.floor : low;
    const wingTop = wingSFoilsClosed ? ownTop * closedFoilScale(u) : ownTop;
    // (just flown in beside its pilot, over land)
    const peel = world.sfLand ? peelOff(world, u) : null;
    if ((isSfFreePilot || D.wingmanMode !== 3) && wingTgt && !wingSFoilsClosed && !peel?.keep) {
      const wfg = evaluateFotGFlightAI(world, u, dt, {
        squad: s,
        lead,
        mode: 'combat',
        tgt: wingTgt.squad || wingTgt,
        top: wingTop,
        low: ownLow,
        gzBase,
        protectUnit: protectLead,
        exactTarget: !isSfFreePilot && D.wingmanMode === 1 && wingTgt.isFighter ? wingTgt : null
      });
      if (wfg) {
        gx = wfg.gx;
        gy = wfg.gy;
        gz = wfg.gz;
        want = wfg.want;
        if (wfg.turnFactor !== undefined)
          k = wingFlight
            ? Math.min(skillOf(world, u).turnSkill ?? 1, wfg.turnFactor / clamp(shipRoleProfile(u).turnMaxRad / Math.max(0.1, u.turnRate || 1.5), 0.1, 0.74))
            : wfg.turnFactor;
        fireAt = wfg.fireAt;
        loopAllowed = wfg.loopAllowed;
        modeTag = wfg.modeTag;
        if (peel) {
          k *= peel.ease;
          loopAllowed = false;
        }
      }
    } else {
      const spacingScales = [0.45, 1.6, 3.2];
      const formIdx = (D.wingmanFormation ?? 1) % 3;
      const sc = spacingScales[D.wingmanSpacing ?? 1] ?? 1.6;
      const sqCount = s ? s.fighters.length : 2;
      const targetOff = peel?.keep ? peel.place : formationOffset(Math.max(1, idx), sqCount, formIdx, sc);
      const off = (st.formOff ||= { x: targetOff.x, y: targetOff.y, z: targetOff.z });
      const morph = Math.min(1, dt * (peel ? 0.6 : 2.5));
      off.x += (targetOff.x - off.x) * morph;
      off.y += (targetOff.y - off.y) * morph;
      off.z += (targetOff.z - off.z) * morph;
      const ch = Math.cos(lead.heading),
        sh = Math.sin(lead.heading);
      const lp = lead.pitch || 0,
        cp = Math.cos(lp),
        sp = Math.sin(lp);
      // True 3D formation projection using leader heading, pitch & damped roll so wingmen climb, dive & bank in formation.
      const lr = clamp((lead.roll || 0) * 0.45, -0.55, 0.55);
      const cr = Math.cos(lr),
        sr = Math.sin(lr);
      const weaveAmp = peel || formIdx === 0 || formIdx === 2 ? 0 : sc > 1.0 ? 28 * sc : 6;
      const weaveLat = Math.sin(world.time * 0.75 + u.id * 1.9) * weaveAmp;
      const weaveZ = Math.cos(world.time * 0.6 + u.id * 2.3) * (weaveAmp * 0.5);
      const ry = (off.y + weaveLat) * cr - (off.z + weaveZ) * sr;
      const rz = (off.y + weaveLat) * sr + (off.z + weaveZ) * cr;
      const fx = ch * cp,
        fy = sh * cp,
        fz = sp;
      const px = lead.x + fx * off.x - sh * ry - ch * sp * rz;
      const py = lead.y + fy * off.x + ch * ry - sh * sp * rz;
      const pz = (lead.z || 0) + fz * off.x + cp * rz;
      const along = (px - u.x) * fx + (py - u.y) * fy + (pz - (u.z || 0)) * fz;
      const distToSlot = Math.hypot(px - u.x, py - u.y, pz - (u.z || 0));
      gx = px + fx * 260;
      gy = py + fy * 260;
      gz = clamp(pz + fz * 260, Z_LEASH_MIN, Z_LEASH_MAX);
      const wBoostTgt = D.boost ? 1 : 0;
      st.boostBlend = (st.boostBlend || 0) + (wBoostTgt - (st.boostBlend || 0)) * Math.min(1, dt * (D.boost ? 1.1 : 0.75));
      // (in the Starfighter modes a boost goes no faster than full throttle, as the leader's)
      const wBoostScale = st.boostBlend > 0.005 && !world.starfighterMode ? 1 + 0.45 * st.boostBlend : 1;
      const catchup = clamp((distToSlot - 25) / 100, 0, 1);
      // They cruise with their leader, each by the same rules, so one that is hit falls back to its ordinary speed.
      let cruiseTop = 0;
      if (world.starfighterMode) {
        const cruising = stepCruise(world, u, dt, { top: ownTop, ready: lead.fstate?.cruise?.speed > 0 });
        if (cruising) cruiseTop = Math.min(cruiseSpeed(u, ownTop), Math.max(cruising, lead.speed) * (1 + 0.1 * catchup));
      }
      const boostTop = Math.max(wingTop * wBoostScale * (1 + 0.35 * catchup), cruiseTop);
      k = Math.max(wingSFoilsClosed ? CLOSED_FOIL_SPEED : 1, wBoostScale, 1 + 0.35 * catchup);
      want = clamp(lead.speed + along * 1.3, 0, along > 10 || st.boostBlend > 0.05 ? boostTop : Math.max(wingTop, cruiseTop));
      loopAllowed = false;
      fireAt = null;
      modeTag = 'form';
    }
    if (world.sfLand) {
      _room.x = gx;
      _room.y = gy;
      _room.z = gz;
      roomBeside(u, lead, _room);
      gx = _room.x;
      gy = _room.y;
      gz = _room.z;
    }
  }

  return { k, gx, gy, gz, want, fireAt, loopAllowed, modeTag };
}
