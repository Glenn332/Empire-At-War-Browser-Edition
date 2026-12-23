import { poleFlipped } from './unitposes.js';
import * as THREE from 'three';
import { lockMouse } from '../rawmouse.js';
import { keysOf, keyName } from './keybinds.js';
import { sbfLog } from './sflog.js';
import { CockpitView } from './sfcockpitview.js';
import { isFlightView } from './sfcinecams.js';
import { chaseMethods } from './sfchase.js';
import { mixin } from './sfmixin.js';

const BLEND = 0.9;
const LOOK = 0.0025;
const PITCH_LO = -0.6,
  PITCH_HI = 1.2;
const LIFT = 0.2;
// How strongly speed, cruise, boost and acceleration show in flight: the widening view, the camera's pull back, the dust
// and the slipstream streaks.
const FEEL = 1.3;
// The chase view in the Starfighter modes: how fast it comes round after the craft (a second), also on boost, how far
// behind it can be left (radians), and how far it leans into a turn. The lean is on a spring, so it swings a little
// past and settles.
const WEIGHTY = { follow: 8.2, boost: 6, yaw: 0.14, pitch: 0.09, lean: 0.14, stiff: 60, damp: 9.5 };
// Where the craft sits in the chase view of the Starfighter modes. The view looks at the place its guns meet, `meet` ahead
// of the nose, from `lift` of the camera's distance above it, so the craft is low in the frame and the middle is clear. In
// a turn the camera slides to the inside of it (`slide` of its distance at full stick, at `pace` a second), so the craft
// drifts to the outside and the view opens up where it is going. In a climb or dive the view already comes round late, and
// `dive` takes some of that back, so the craft stays between the reticle and the bottom of the screen.
const FRAME = { meet: 600, lift: 0.2, slide: 0.15, dive: -0.04, pace: 7 };
// How far speed, a boost and speeding up widen the Starfighter chase view (degrees) and pull it back (units). A boost is a
// kick that eases: the craft keeps most of its size.
const SURGE = { fov: { speed: 4, boost: 5, accel: 3 }, pull: { speed: 3, boost: 5, accel: 4 } };
// In the Starfighter modes the chase view has a harder time keeping up the faster the craft goes: none at SLOW_AT, up to
// `most` more (40%: it takes that much longer to come round, can fall that much further behind, and is pulled that
// much further back as the craft speeds up) at FAST_AT and over. A sharp turn at a crawl is followed closely; one at
// dogfight speed leaves the view fighting to catch up.
const SPEED_LAG = { slowAt: 60, fastAt: 280, most: 0.4 };

const _box = new THREE.Box3(),
  _dir = new THREE.Vector3(),
  _fwd = new THREE.Vector3(),
  _up = new THREE.Vector3(),
  _upTo = new THREE.Vector3(),
  _right = new THREE.Vector3(),
  _back = new THREE.Vector3(),
  _eye = new THREE.Vector3(),
  _cpEye = new THREE.Vector3(),
  _at = new THREE.Vector3(),
  _from = new THREE.Vector3(),
  _mat = new THREE.Matrix4(),
  _drawn = new THREE.Matrix4(),
  _shipQ = new THREE.Quaternion(),
  _cpQ = new THREE.Quaternion(),
  _chaseQ = new THREE.Quaternion(),
  _freeQ = new THREE.Quaternion(),
  _freeEuler = new THREE.Euler(0, 0, 0, 'YXZ'),
  _hullEye = new THREE.Vector3(),
  _hullQ = new THREE.Quaternion(),
  // (the hull camera looks a little down at the craft's back)
  _hullTip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.2);
const ease = t => t * t * (3 - 2 * t);

const _xAxis = new THREE.Vector3(1, 0, 0),
  _cineUp = new THREE.Quaternion(),
  _h1 = new THREE.Vector3(),
  _h2 = new THREE.Vector3(),
  _cEye = new THREE.Vector3(),
  _cUp = new THREE.Vector3(),
  _cQ = new THREE.Quaternion();

export class ChaseView {
  constructor(dom) {
    this.dom = dom;
    this.on = false;
    this.k = 0;
    this.yaw = 0;
    this.pitch = 0.18;
    this.roll = 0;
    this.mode = 'orbit'; // 'orbit' | 'chase' | 'cockpit' | 'hull'
    this.flightPose = null;
    this.lookBehind = false;
    this.behindBlend = 0;
    this.freeLookActive = false;
    this.freeYaw = 0;
    this.freePitch = 0;
    this.baseFov = 0;
    this.baseNear = 0;
    this.lastEye = new THREE.Vector3();
    this.lastAt = new THREE.Vector3();
    this.lastQuat = new THREE.Quaternion();
    this.hasLastFlight = false;
    this.transferFromPos = new THREE.Vector3();
    this.transferFromQuat = new THREE.Quaternion();
    this.transferT = 1;
    this.speedNorm = 0;
    this.boosting = false;
    this.cockpit = null;
    this.cockpitBlend = 0; // smooth 0 (chase) <-> 1 (cockpit) transition
    this.hullBlend = 0; // smooth 0 <-> 1 (the hull camera, on the craft's back)
    this.prevSpeed = null;
    this.accelNorm = 0; // smoothed -1 (braking) .. +1 (hard accel)
    this.mfdState = null;
    this.speedLines = null;
    this.dustPhase = 0;
    this.speedPhase = 0;
    this.smoothEye = new THREE.Vector3();
    this.hasSmoothEye = false;
    this.dist = 100;
    this.size = 20;
    this.height = 10;
    this.min = 20;
    this.max = 2000;
    this.pivot = { x: 0, y: 0, z: 0 };
    this.locked = false;
    this.last = 0;
    this.onLost = null;
    this.reticle = null;
    this.lockChange = () => {
      const held = document.pointerLockElement === this.dom;
      if (this.locked && !held && this.on && this.onLost) this.onLost();
      this.locked = held;
    };
    document.addEventListener('pointerlockchange', this.lockChange);
  }

  get active() {
    return this.on || this.k > 0;
  }

  enter(x, y, z, size, heading, start = 0, obj = null, scale = 0) {
    // (the game's own chase view of a unit under direct control is framed as upstream frames it)
    const orbit = this.mode === 'orbit';
    if (orbit) {
      this.size = Math.max(4, size || 20);
      this.height = this.size * 0.5;
      this.centerZOffset = 0;
      if (obj) {
        _box.setFromObject(obj);
        if (!_box.isEmpty()) this.height = Math.min(this.size * 4, Math.max(this.size * 0.2, _box.max.z - z));
      }
    } else this.fit(size, obj, scale);
    this.min = this.size * (orbit ? 1.6 : 1.8);
    this.max = Math.max(this.size * 40, start * 8);
    if (!this.on && this.k <= 0) {
      this.dist = Math.min(this.max, Math.max(this.min, this.size * (orbit ? 4.5 : 4.4), start));
      this.yaw = heading || 0;
      this.pitch = 0.18;
    }
    this.setPivot(x, y, z);
    this.cockpitBlend = this.mode === 'cockpit' ? 1 : 0;
    this.last = performance.now();
    this.transferT = 1;
    this.on = true;
    sbfLog('ChaseView', 'entered', { mode: this.mode, x: Math.round(x), y: Math.round(y), z: Math.round(z) });
    lockMouse(this.dom);
    this.showReticle(true);
  }

  exit() {
    if (!this.on) return;
    this.on = false;
    this.freeLookActive = false;
    this.freeYaw = 0;
    this.freePitch = 0;
    this.lookBehind = false;
    this.behindBlend = 0;
    this.boosting = 0;
    this.prevSpeed = null;
    this.accelNorm = 0;
    this.camClipFrac = 0;
    this.chaseHead = undefined;
    this.chasePitch = undefined;
    if (this.cockpit) this.cockpit.root.visible = false;
    if (this.speedLines) this.speedLines.visible = false;
    sbfLog('ChaseView', 'exited');
    if (document.pointerLockElement === this.dom) {
      this.locked = false;
      document.exitPointerLock?.();
    }
    this.showReticle(false);
  }

  setPivot(x, y, z) {
    const p = this.pivot;
    p.x = x;
    p.y = y;
    p.z = z;
  }

  look(dx, dy) {
    if (!this.on) return;
    this.yaw -= dx * LOOK;
    this.pitch = Math.min(PITCH_HI, Math.max(PITCH_LO, this.pitch + dy * LOOK));
  }

  wheel(notches) {
    this.dist = Math.min(this.max, Math.max(this.min, this.dist * Math.exp(notches * 0.15)));
  }

  frame(cam, lx, ly, lz, floor = null, scene = null, world = null) {
    // The time of the frame being drawn (main.js frameAt, the time the craft's drawn pose is for), else the clock now.
    const now = this.frameAt ?? performance.now();
    this.frameAt = undefined;
    const real = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    this.k = Math.min(1, Math.max(0, this.k + (this.on ? real : -real) / BLEND));
    if (!this.baseFov && cam.fov) this.baseFov = cam.fov;
    if (!this.baseNear && cam.near) this.baseNear = cam.near;
    (this.rtsPos ||= new THREE.Vector3()).copy(cam.position);
    const dtReal = real || 1 / 60;
    // Smooth 0.28s 1st-person <-> 3rd-person camera blend
    const wantCockpit = this.on && this.mode === 'cockpit' && !this.lookBehind ? 1 : 0;
    const stepCp = dtReal / 0.28;
    if (this.cockpitBlend < wantCockpit) this.cockpitBlend = Math.min(1, this.cockpitBlend + stepCp);
    else if (this.cockpitBlend > wantCockpit) this.cockpitBlend = Math.max(0, this.cockpitBlend - stepCp);
    const wantHull = this.on && this.mode === 'hull' && !this.lookBehind ? 1 : 0;
    if (this.hullBlend < wantHull) this.hullBlend = Math.min(1, this.hullBlend + stepCp);
    else if (this.hullBlend > wantHull) this.hullBlend = Math.max(0, this.hullBlend - stepCp);

    // Track smoothly-sampled longitudinal acceleration (change-gated so 30Hz sim ticks never cause 60/144Hz camera stutter.)
    if (this.flightPose && !this.paused) {
      const spNow = this.flightPose.speed || 0;
      this.accelElapsed = (this.accelElapsed || 0) + dtReal;
      if (this.prevSpeed === null) {
        this.prevSpeed = spNow;
        this.targetAccel = 0;
        this.accelElapsed = 0;
      } else if (Math.abs(spNow - this.prevSpeed) > 0.05) {
        const dtSample = Math.max(1 / 35, this.accelElapsed);
        this.targetAccel = Math.max(-1, Math.min(1, (spNow - this.prevSpeed) / (dtSample * 240)));
        this.prevSpeed = spNow;
        this.accelElapsed = 0;
      } else if (this.accelElapsed > 0.12) {
        this.targetAccel = 0;
      }
      this.accelNorm += ((this.targetAccel || 0) - this.accelNorm) * Math.min(1, 1 - Math.exp(-5.5 * dtReal));
    } else if (!this.flightPose) {
      this.prevSpeed = null;
      this.targetAccel = 0;
      this.accelElapsed = 0;
      this.accelNorm = 0;
    }

    if (this.baseFov && cam.updateProjectionMatrix) {
      const isFlight = this.on && isFlightView(this.mode),
        cine = isFlight && this.mode.startsWith('cine');
      const widen = world?.starfighterMode ? SURGE.fov : { speed: 10, boost: 16, accel: 8 };
      const targetFov = isFlight && !cine
        ? this.baseFov - 4 + (this.speedNorm * widen.speed + this.boosting * widen.boost + this.accelNorm * widen.accel + (this.skim || 0) * 4) * FEEL
        : this.baseFov;
      const targetNear = isFlight ? (this.cockpitBlend > 0.5 ? 0.12 : this.hullBlend > 0.05 ? 0.25 : cine ? 0.5 : 1.5) : this.baseNear;
      const projLerp = this.paused ? 0 : Math.min(1, 1 - Math.exp(-11 * dtReal));
      if (this.curFov === undefined) this.curFov = cam.fov || this.baseFov;
      if (!this.paused && Math.abs(this.curFov - targetFov) > 0.04) {
        this.curFov += (targetFov - this.curFov) * projLerp;
      }
      let projDirty = false;
      if (Math.abs((cam.fov || this.baseFov) - this.curFov) > 0.02) {
        cam.fov = this.curFov;
        projDirty = true;
      }
      if (targetNear && Math.abs((cam.near || this.baseNear) - targetNear) > 0.01) {
        cam.near = targetNear;
        projDirty = true;
      }
      if (projDirty) cam.updateProjectionMatrix();
    }
    if (this.k <= 0 && !this.on) {
      this.mode = 'orbit';
      this.flightPose = null;
      this.hasLastFlight = false;
      this.last = 0;
      return;
    }
    const p = this.pivot,
      fp = this.flightPose;
    if (fp && isFlightView(this.mode)) {
      const ch = Math.cos(fp.heading),
        sh = Math.sin(fp.heading),
        cp = Math.cos(fp.pitch),
        sp = Math.sin(fp.pitch);
      _fwd.set(ch * cp, sh * cp, sp);
      // Local up vector with roll applied around forward axis (A = roll left / CCW, D = roll right / CW).
      const sr = Math.sin(fp.roll),
        cr = Math.cos(fp.roll);
      const ux = -ch * sp * cr - sh * sr;
      const uy = -sh * sp * cr + ch * sr;
      const uz = cp * cr;
      if (!this.freeLookActive && (Math.abs(this.freeYaw) > 1e-4 || Math.abs(this.freePitch) > 1e-4)) {
        const settle = Math.exp(-10 * dtReal);
        this.freeYaw *= settle;
        this.freePitch *= settle;
      }

      // Compute cockpit pose (eye + ship basis quaternion + free-look head quaternion).
      _cpEye.set(p.x, p.y, p.z).addScaledVector(_fwd, this.size * 0.28);
      _cpEye.x += ux * (this.size * 0.12);
      _cpEye.y += uy * (this.size * 0.12);
      _cpEye.z += uz * (this.size * 0.12);
      _up.set(ux, uy, uz).normalize();
      _back.copy(_fwd).negate();
      _right.crossVectors(_fwd, _up).normalize();
      _up.crossVectors(_back, _right).normalize();
      _mat.makeBasis(_right, _up, _back);
      _shipQ.setFromRotationMatrix(_mat);
      // (the hyperspace tunnel runs along the craft, whichever way the camera looks)
      (this.tunnelQ ||= new THREE.Quaternion()).copy(_shipQ);
      this.tunnelQAt = this.last;
      const fy = Math.max(-1.75, Math.min(1.75, this.freeYaw));
      const fpitch = Math.max(-0.65, Math.min(1.15, this.freePitch));
      _freeEuler.set(fpitch, fy, 0, 'YXZ');
      _freeQ.setFromEuler(_freeEuler);
      _cpQ.copy(_shipQ).multiply(_freeQ);
      // The hull camera: fixed low on the craft's back, well behind the cockpit and a little left of its middle (an
      // X-wing's astromech is just ahead and to the right), looking ahead along the hull and tipped down a little, so the
      // hull fills the bottom of the frame. It turns and rolls with the craft, with no lag.
      _hullEye.set(p.x, p.y, p.z).addScaledVector(_fwd, -this.size * 0.7).addScaledVector(_up, this.size * 0.3).addScaledVector(_right, -this.size * 0.12);
      _hullQ.copy(_shipQ).multiply(_hullTip).multiply(_freeQ);

      // Compute 3rd-person chase pose with silky wrap-safe angle spring directly chasing ship heading/pitch
      // (zero 30Hz input step jitter: smooth at 60/120/144Hz.).
      const weighty = !!world?.starfighterMode;
      const targetBehind = this.lookBehind ? 1 : 0;
      this.behindBlend += (targetBehind - this.behindBlend) * Math.min(1, 1 - Math.exp(-14 * dtReal));
      // In the Starfighter modes the view turns over with the craft, a little behind it: up on the screen is the craft's
      // up, so pulling up climbs up the screen however the craft is turned (the cockpit is the same). Elsewhere it keeps
      // the battle's up.
      const cu = (this.chaseUp ||= new THREE.Vector3(0, 0, 1));
      if (!weighty) cu.set(0, 0, 1);
      if (this.chaseHead === undefined || !this.hasLastFlight) {
        this.chaseHead = fp.heading;
        this.chasePitch = fp.pitch;
        if (weighty) cu.set(ux, uy, uz).normalize();
      } else {
        // (over the top of a loop the craft's heading and pitch are written the other way round from one step to the
        // next (unitposes.js poleFlipped): the view's lagging heading and pitch are put the same way round, or it would
        // swing across the loop to catch up)
        if (poleFlipped(this.fpHead ?? fp.heading, this.fpPitch ?? fp.pitch, fp.heading, fp.pitch)) {
          this.chaseHead += Math.PI;
          this.chasePitch = (this.fpPitch >= 0 ? Math.PI : -Math.PI) - this.chasePitch;
        }
        let dH = fp.heading - this.chaseHead;
        while (dH > Math.PI) dH -= Math.PI * 2;
        while (dH < -Math.PI) dH += Math.PI * 2;
        // (how much harder the view finds it to keep up at this speed: 1 at a crawl, 1 + SPEED_LAG.most flat out)
        const lagK = weighty ? 1 + SPEED_LAG.most * Math.min(1, Math.max(0, ((fp.speed || 0) - SPEED_LAG.slowAt) / (SPEED_LAG.fastAt - SPEED_LAG.slowAt))) : 1;
        this.lagK = lagK;
        const maxYaw = weighty ? WEIGHTY.yaw * lagK : 0.21;
        if (dH > maxYaw) {
          this.chaseHead = fp.heading - maxYaw;
          dH = maxYaw;
        } else if (dH < -maxYaw) {
          this.chaseHead = fp.heading + maxYaw;
          dH = -maxYaw;
        }
        let dP = fp.pitch - this.chasePitch;
        const maxPitch = weighty ? WEIGHTY.pitch * lagK : 0.13;
        if (dP > maxPitch) {
          this.chasePitch = fp.pitch - maxPitch;
          dP = maxPitch;
        } else if (dP < -maxPitch) {
          this.chasePitch = fp.pitch + maxPitch;
          dP = -maxPitch;
        }
        const pace = (this.boosting > 0.1 ? (weighty ? WEIGHTY.boost : 8.0) : weighty ? WEIGHTY.follow : 11.5) / lagK;
        const follow = 1 - Math.exp(-pace * dtReal);
        this.chaseHead += dH * follow;
        this.chasePitch += dP * follow;
        if (weighty) cu.lerp(_upTo.set(ux, uy, uz), follow).normalize();
      }
      this.fpHead = fp.heading;
      this.fpPitch = fp.pitch;
      let lagH = this.chaseHead - fp.heading;
      while (lagH > Math.PI) lagH -= Math.PI * 2;
      while (lagH < -Math.PI) lagH += Math.PI * 2;
      const lagP = this.chasePitch - fp.pitch;
      const lagScale = 1 - this.behindBlend;
      const cpSmooth = ease(this.cockpitBlend);
      const yawOff = this.behindBlend * Math.PI + (1 - cpSmooth) * this.freeYaw;
      const eyeYaw = fp.heading + yawOff + lagH * lagScale;
      const orbPitch = fp.pitch + (1 - cpSmooth) * this.freePitch + lagP * lagScale;
      const cy = Math.cos(eyeYaw),
        sy = Math.sin(eyeYaw),
        cop = Math.cos(orbPitch),
        sop = Math.sin(orbPitch);
      const back = weighty ? SURGE.pull : { speed: 8, boost: 20, accel: 14 };
      const accelPull = (this.accelNorm * back.accel * (this.lagK || 1) + this.boosting * back.boost + (this.speedNorm - 0.5) * back.speed) * FEEL;
      const orbDist = Math.max(this.dist * (0.82 + 0.32 * this.behindBlend) + accelPull, this.size * 3.1);
      const isPaused = !!this.paused;
      const shake = isPaused ? 0 : this.boosting > 0.15 ? (this.boosting - 0.15) * 0.14 : 0;
      const shX = shake ? Math.sin(now * 0.045) * shake : 0;
      const shZ = shake ? Math.cos(now * 0.058) * shake : 0;
      const lift = (this.centerZOffset || 0) + (weighty ? Math.max(this.height * 0.92, orbDist * FRAME.lift) : this.height * 0.92);
      _eye.set(p.x - cy * cop * orbDist + shX + cu.x * lift, p.y - sy * cop * orbDist + cu.y * lift, p.z - sop * orbDist + shZ + cu.z * lift);
      if (weighty) this.slideInto(isPaused ? null : fp, dtReal, orbDist * (1 - this.behindBlend), _eye);
      // The chase camera stays outside capital ships, space stations, turrets and rocks (the map's decorations too): it
      // comes in along its line to the craft at once when something is in the way, and goes back out smoothly.
      if (world && typeof world.meshStepNormal === 'function' && world.units) {
        const dx = _eye.x - p.x,
          dy = _eye.y - p.y,
          dz = _eye.z - p.z;
        const rayLen = Math.hypot(dx, dy, dz);
        let bestFrac = 1.0;
        if (rayLen > 1) {
          const scenery = world.starfighterMode && world.sfScenery;
          for (let i = 0, n = world.units.length + (scenery ? scenery.length : 0); i < n; i++) {
            const obs = i < world.units.length ? world.units[i] : scenery[i - world.units.length];
            if (!obs || obs.dead || obs.isFighter) continue;
            if (obs.type && (obs.type.bool('Is_Nebula') || obs.type.bool('Is_Ion_Storm'))) continue;
            const reach = Math.max(obs.hitRadius || 0, obs.collR || 0, obs.visualRadius || 0, obs.hitA || 0, obs.hitB || 0) + rayLen + 20;
            const odx = p.x - obs.x,
              ody = p.y - obs.y,
              odz = p.z - (obs.z || 0);
            if (odx * odx + ody * ody + odz * odz > reach * reach) continue;
            const t = world.meshStepNormal(obs, p.x, p.y, p.z, _eye.x, _eye.y, _eye.z, null);
            if (t >= 0) {
              const pad = Math.min(0.45, 5.5 / rayLen);
              bestFrac = Math.min(bestFrac, Math.max(Math.min(0.95, (this.size * 1.15) / rayLen), t - pad));
            }
          }
          // (over a land map, out of its buildings and hills too, with a little room to either side)
          if (world.sfLand)
            for (const o of [0, -7, 7]) {
              const t = world.sfLand.hit(p.x, p.y, p.z, _eye.x - sy * o, _eye.y + cy * o, _eye.z);
              if (t >= 0) bestFrac = Math.min(bestFrac, Math.max(Math.min(0.95, (this.size * 1.15) / rayLen), t - Math.min(0.45, 5.5 / rayLen)));
            }
        }
        const curFrac = this.camClipFrac ?? 1.0;
        this.camClipFrac = bestFrac < curFrac ? bestFrac : curFrac + (bestFrac - curFrac) * Math.min(1, 1 - Math.exp(-7 * dtReal));
        if (this.camClipFrac < 0.999) {
          _eye.set(p.x + dx * this.camClipFrac, p.y + dy * this.camClipFrac, p.z + dz * this.camClipFrac);
        }
      }
      if (floor) _eye.z = Math.max(_eye.z, floor(_eye.x, _eye.y));
      if (weighty) {
        const lookH = fp.heading + yawOff,
          lookP = fp.pitch + (1 - cpSmooth) * this.freePitch;
        _at.set(p.x + Math.cos(lookH) * Math.cos(lookP) * FRAME.meet, p.y + Math.sin(lookH) * Math.cos(lookP) * FRAME.meet, p.z + Math.sin(lookP) * FRAME.meet);
        this.bankDrawn(world, isPaused ? null : fp, dtReal);
      } else _at.set(p.x + cy * cop * orbDist * 2.2, p.y + sy * cop * orbDist * 2.2, p.z + sop * orbDist * 2.2);

      // Exiting Battlefront mode: roll-continuous slerp back to RTS Battle View (zero roll snap.).
      if (!this.on && this.hasLastFlight) {
        if (this.cockpit) this.cockpit.root.visible = false;
        const s = ease(this.k);
        _from.copy(cam.position);
        cam.up.set(0, 0, 1);
        cam.lookAt(lx, ly, lz);
        _chaseQ.copy(cam.quaternion);
        cam.position.lerpVectors(_from, this.lastEye, s);
        cam.quaternion.copy(_chaseQ).slerp(this.lastQuat, s);
        return;
      }

      const cpT = ease(this.cockpitBlend);
      const enterS = ease(this.k);
      // Compute target chase quaternion cleanly
      cam.position.copy(_eye);
      cam.up.copy(cu);
      cam.lookAt(_at);
      if (weighty) cam.rotateZ(this.leanInto(isPaused ? null : fp.yawRate || 0, dtReal) * (1 - 2 * this.behindBlend));
      _chaseQ.copy(cam.quaternion);

      // Desired flight pose (interpolated smoothly between 3rd-person chase and 1st-person cockpit)
      const hT = ease(this.hullBlend);
      const desiredEye = _from.lerpVectors(_eye, _cpEye, cpT).lerp(_hullEye, hT);
      const desiredQ = _chaseQ.clone().slerp(_cpQ, cpT).slerp(_hullQ, hT);
      if (this.mode.startsWith('cine')) {
        this.cineT = (this.cineT || 0) + (isPaused ? 0 : dtReal);
        this.cinePose(cam, +this.mode.slice(4), p, fp, cu);
        desiredEye.copy(_cEye);
        desiredQ.copy(_cQ);
      }

      // Smoothly blend RTS entry swoop AND/or wingman/squadron transfer glide
      if (enterS < 0.999) {
        // Re-read RTS camera pose from before our temp lookAt (cam still holds _eye; use lastEye or rig pose via lx,ly,lz)
        cam.position.copy(this.hasLastFlight ? this.lastEye : _eye);
      }
      if (this.transferT < 1) {
        this.transferT = Math.min(1, this.transferT + dtReal / 0.42);
        const tt = ease(this.transferT);
        cam.position.lerpVectors(this.transferFromPos, desiredEye, tt);
        cam.quaternion.copy(this.transferFromQuat).slerp(desiredQ, tt);
      } else if (enterS < 0.999) {
        // Smooth RTS -> flight swoop using quaternion slerp (no roll snap.)
        const rtsPos = _at.copy(this.rtsPos || desiredEye);
        cam.position.copy(rtsPos);
        cam.up.set(0, 0, 1);
        cam.lookAt(lx, ly, lz);
        const rtsQ = _chaseQ.copy(cam.quaternion);
        cam.position.lerpVectors(rtsPos, desiredEye, enterS);
        cam.quaternion.copy(rtsQ).slerp(desiredQ, enterS);
      } else {
        cam.position.copy(desiredEye);
        cam.quaternion.copy(desiredQ);
      }
      this.lastEye.copy(cam.position);
      this.lastQuat.copy(cam.quaternion);
      this.lastAt.copy(cam.position).addScaledVector(_fwd, 500);
      this.hasLastFlight = true;

      const showCp = this.inCockpit;
      if (showCp) {
        (this.cockpit ||= new CockpitView()).update(
          cam,
          true,
          isPaused ? 0 : fp.yawRate || 0,
          isPaused ? 0 : fp.pitchRate || 0,
          dtReal,
          scene,
          _shipQ,
          isPaused ? 0 : fp.rollRate || 0,
          fp.shipType || '',
          isPaused ? 0 : this.accelNorm,
          isPaused ? 0 : this.boosting,
          this.mfdState
        );
      } else if (this.cockpit) {
        this.cockpit.root.visible = false;
      }
      this.updateSpeedStreaks(cam, scene, isPaused ? 0 : dtReal);
      return;
    }
    const cp = Math.cos(this.pitch);
    _fwd.set(Math.cos(this.yaw) * cp, Math.sin(this.yaw) * cp, -Math.sin(this.pitch));
    _eye.set(p.x, p.y, p.z + this.height).addScaledVector(_fwd, -this.dist);
    _eye.z += this.dist * LIFT;
    if (floor) _eye.z = Math.max(_eye.z, floor(_eye.x, _eye.y));
    _at.copy(_eye).addScaledVector(_fwd, this.dist * 2);
    const s = ease(this.k);
    _from.copy(cam.position);
    cam.position.lerpVectors(_from, _eye, s);
    _at.set(lx + (_at.x - lx) * s, ly + (_at.y - ly) * s, lz + (_at.z - lz) * s);
    cam.up.set(0, 0, 1);
    cam.lookAt(_at);
  }

  aimPoint(cam, z, far, out) {
    cam.getWorldDirection(_dir);
    const o = cam.position;
    let t = _dir.z < -1e-4 ? (z - o.z) / _dir.z : far;
    if (!(t > 0) || t > far) t = far;
    out.x = o.x + _dir.x * t;
    out.y = o.y + _dir.y * t;
    out.z = o.z + _dir.z * t;
    return out;
  }

  aim(state) {
    if (this.reticle) this.reticle.dataset.state = state || 'out';
  }

  showReticle(on) {
    if (!this.reticle) {
      const st = (this.styleEl = document.createElement('style'));
      st.textContent = `body.chase-view canvas { cursor: none !important; --cursor-hidden: 1; }
.chase-reticle { position: fixed; left: 50%; top: 50%; width: 34px; height: 34px; margin: -17px 0 0 -17px; z-index: 50; pointer-events: none; color: #d8e6f4; }
.chase-reticle[data-state="in"] { color: #ff7a3a; }
.chase-reticle svg { width: 100%; height: 100%; filter: drop-shadow(0 0 1px #000) drop-shadow(0 0 2px #000); }
.chase-note { position: fixed; left: 50%; top: 104px; transform: translateX(-50%); z-index: 50; pointer-events: none; font: 12px "Segoe UI", sans-serif; color: #ffd76a; text-shadow: 0 0 3px #000, 0 0 3px #000; }`;
      document.head.appendChild(st);
      const r = (this.reticle = document.createElement('div'));
      r.className = 'chase-reticle';
      r.innerHTML =
        '<svg viewBox="0 0 34 34" fill="none" stroke="currentColor" stroke-width="2"><circle cx="17" cy="17" r="9"/><path d="M17 1v9M17 24v9M1 17h9M24 17h9"/><circle cx="17" cy="17" r="1.2" fill="currentColor"/></svg>';
      const n = (this.note = document.createElement('div'));
      n.className = 'chase-note';
      document.body.append(r, n);
    }
    const key = keyName(keysOf('DIRECT_VIEW')[0] || null);
    this.note.textContent = `Mouse to look, wheel to zoom, left button fires at the reticle, ${key} for the battle view`;
    this.note.style.display = on && this.mode === 'orbit' ? 'block' : 'none';
    this.reticle.style.display = on ? 'block' : 'none';
    document.body.classList.toggle('chase-view', on);
  }

  destroy() {
    this.exit();
    document.removeEventListener('pointerlockchange', this.lockChange);
    this.cockpit?.destroy?.();
    this.cockpit = null;
    if (this.hyperTunnel) {
      this.hyperTunnel.traverse?.(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      this.hyperTunnel.parent?.remove(this.hyperTunnel);
      this.hyperTunnel = null;
    }
    if (this.speedLines) {
      this.speedLines.traverse?.(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          o.material.map?.dispose?.();
          o.material.dispose();
        }
      });
      this.speedLines.parent?.remove(this.speedLines);
      this.speedLines = null;
    }
    this.styleEl?.remove();
    this.styleEl = null;
    this.reticle?.remove();
    this.note?.remove();
  }
}

mixin(ChaseView, chaseMethods({ LOOK, FEEL, WEIGHTY, FRAME, _box, _fwd, _up, _right, _drawn, _shipQ, _xAxis, _cineUp, _h1, _h2, _cEye, _cUp, _cQ }));
