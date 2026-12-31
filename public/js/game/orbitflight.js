import * as THREE from 'three';
import { heightAt } from './terrain.js';
import { AIR } from './shooter.js';
import { controlRulesOf } from './controlrules.js';

// Orbital Battlefront: a fighter flown down from the space battle (see orbitcraft.js) flies over the battlefield the
// way it flew up there, the player's hands on the same controls: the mouse a stick that turns the nose (and eases
// back to the middle), A D roll, Q E yaw, W S set the throttle (it stays where it is put), Shift boosts on a meter
// that refills; the craft goes where its nose points, at its own turn, climb and roll rates from the space battle,
// the camera behind it turning with it. The battlefield adds a floor (the nose pulled up short of the ground) and the
// fliers' ceiling (where holding the nose up takes it back up to the space battle).
// STICK: the mouse to stick (per pixel), its ease back to the middle (per second) and dead middle; BOOST: how
// much less it turns while boosting (the script has the boost's speed, drain and refill, controlrules.js); SPEED: how quickly the
// craft gathers speed (times its full speed per second) and loses it; CAM: the camera's distance behind (times the
// craft's size), its height over it, how far ahead it looks, how quickly it follows the craft's turns, its field of
// view (degrees, wider boosting and with speed) and how quickly a shake settles; FLOOR: how many
// seconds of flight short of the ground the nose is pulled up, and how hard (times the craft's climb rate)
export const STICK = { gain: 0.0024, back: 1.1, dead: 0.035 };
const BOOST = { turn: 0.72 };
const SPEED = { gain: 0.5, lose: 0.8, grip: 5, entrySeconds: 2.5 };
const CAM = { back: 4.3, up: 1.15, ahead: 18, look: 0.62, follow: 9, size: 14, pull: 0.28, fov: 68, boostFov: 12, speedFov: 3, settle: 2.2, focus: 5 };
const FLOOR = { ahead: 0.9, pull: 0.9 };
const DEG = Math.PI / 180;
const SETTINGS = 'swr-space-shooter-settings';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const X = new THREE.Vector3(1, 0, 0),
  Y = new THREE.Vector3(0, 1, 0),
  Z = new THREE.Vector3(0, 0, 1),
  // (a land craft's model is turned a quarter round from the flight's own axes: forward x, left y, up z)
  MODEL = new THREE.Quaternion().setFromAxisAngle(Z, Math.PI / 2);
const _f = new THREE.Vector3(),
  _u = new THREE.Vector3(),
  _v = new THREE.Vector3(),
  _l = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  _w = new THREE.Quaternion(),
  _m = new THREE.Matrix4();

// the player's own Space Battlefront settings (mouse speed, inverted, mouse rolls instead of turning, how quickly the
// stick comes back to the middle)
function settings() {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS) || '{}');
    return { sens: s.sens ?? 1, invert: !!s.invert, mouseRoll: !!s.mouseRoll, ret: s.ret ?? 1 };
  } catch {
    return { sens: 1, invert: false, mouseRoll: false, ret: 1 };
  }
}

export class SpaceFlight {
  // from: the craft as it was flown in space, turned to the battlefield (q: its pose as [x, y, z, w]; turn, lift,
  // roll: its rates, radians a second; lo: its slowest as a share of its fastest; throttle; velocity in space units per
  // second; theta: how far the battlefield is turned from the space battle; size: the craft's size
  // the space camera framed it by, in land units; camDist: the space camera's distance setting)
  constructor(from) {
    this.q = new THREE.Quaternion().fromArray(from.q || [0, 0, 0, 1]);
    // (turned from the space battle's bearings to the battlefield's)
    if (from.theta) this.q.premultiply(new THREE.Quaternion().setFromAxisAngle(Z, from.theta));
    this.turn = from.turn || 1.5;
    this.lift = from.lift || 0;
    this.roll = from.roll || 90 * DEG;
    this.lo = clamp(from.lo ?? 0.12, 0, 0.9);
    this.throttle = clamp(from.throttle ?? 0.6, 0, 1);
    // Keep motion in craft lengths per second as the model changes scale. The surface
    // throttle takes over gradually while the craft is still in the cloud.
    this.vel = new THREE.Vector3().fromArray(from.velocity).multiplyScalar(from.scale).applyAxisAngle(Z, from.theta || 0);
    this.v = this.vel.length();
    this.entrySpeed = this.v;
    this.unitScale = from.scale || 1;
    this.entryTime = 0;
    this.av = from.angular;
    this.stick = from.stick || { x: 0, y: 0 };
    this.ctl = { pitch: 0, yaw: 0, roll: 0, boost: false };
    this.meter = from.meter;
    this.boosting = false;
    this.pull = from.pull;
    this.camQ = from.camera ? new THREE.Quaternion().fromArray(from.camera) : null;
    if (this.camQ && from.theta) this.camQ.premultiply(_q.setFromAxisAngle(Z, from.theta));
    this.at = null;
    this.cfg = settings();
    this.size = from.size || 0;
    this.camDist = from.camDist || 1;
    this.fov = from.fov;
    this.near = 1;
    this.shake = from.shake || 0;
    this.shaking = from.shaking ?? 1; // how much of it the player wants to see
    this.focusK = 0;
    this.power = 1;
    // the ceiling it flies up to over the ground (where holding the nose up climbs out), and whether boosting is held off
    this.ceil = from.ceil || AIR.ceil;
    this.noBoost = false;
    this.descentSpeedFactor = 1;
    // the Space Battlefront cockpit flown with it (see orbitcockpit.js), when there is one
    this.pit = null;
  }

  get orbitalLight() {
    return 1 - this.entryTime * this.entryTime * (3 - 2 * this.entryTime);
  }

  // ---- the player's hands (each frame, real seconds) ----

  mouse(dx, dy) {
    const C = this.cfg,
      // (slower as the reticle closes on the target's lead, as in space: see orbitcockpit.js)
      k = this.pit ? this.pit.slowFor(dx, dy) : 1;
    this.stick.x = clamp(this.stick.x + dx * STICK.gain * C.sens * k, -1, 1);
    this.stick.y = clamp(this.stick.y + dy * STICK.gain * C.sens * k * (C.invert ? -1 : 1), -1, 1);
  }

  // keys: roll (A D, -1 to 1), yaw (Q E, -1 to 1), faster / slower (W S held), boost (held); pad: its sticks
  input(keys, real, pad) {
    const C = this.cfg,
      back = Math.exp(-real * STICK.back * C.ret);
    this.stick.x *= back;
    this.stick.y *= back;
    if (pad && (pad.rx || pad.ry)) {
      this.stick.x = clamp(pad.rx * C.sens, -1, 1);
      this.stick.y = clamp(pad.ry * C.sens * (C.invert ? -1 : 1), -1, 1);
    }
    const dz = v => (Math.abs(v) < STICK.dead ? 0 : (v - Math.sign(v) * STICK.dead) / (1 - STICK.dead)),
      shape = v => Math.sign(v) * Math.pow(Math.abs(v), 1.25),
      sx = shape(dz(this.stick.x)),
      c = this.ctl;
    c.pitch = -shape(dz(this.stick.y));
    if (C.mouseRoll) {
      c.roll = clamp(sx, -1, 1);
      c.yaw = clamp(keys.roll * 0.7 + keys.yaw * 0.5, -1, 1);
    } else {
      c.yaw = clamp(sx + keys.yaw * 0.5, -1, 1);
      c.roll = clamp(keys.roll, -1, 1);
    }
    if (keys.faster) this.throttle = Math.min(1, this.throttle + real * 0.7);
    if (keys.slower) this.throttle = Math.max(0, this.throttle - real * 0.7);
    // (held off in the cloud between the battles, see orbitcraft.js)
    c.boost = !!keys.boost && !this.noBoost;
  }

  // ---- the craft (each step of the land battle) ----

  // Taken again after a while out of it (parked and flown off again): level, the way it faces, from its slowest.
  fresh(u) {
    this.q.setFromAxisAngle(Z, u.heading || 0);
    this.entryTime = 1;
    this.v = 0;
    this.vel.set(0, 0, 0);
    this.av.p = this.av.y = this.av.r = 0;
    this.stick.x = this.stick.y = 0;
    this.throttle = 0.5;
    this.camQ = null;
    this.cfg = settings();
    this.pit?.attach(u, this);
  }

  step(u, dt, shooter) {
    const w = shooter.world,
      A = shooter.A,
      T = w.terrain,
      side = (w.n - 1) * 20,
      c = this.ctl,
      rules = controlRulesOf(w).values;
    if (this.at !== null && w.time - this.at > 0.5) this.fresh(u);
    this.at = w.time;
    // its rates, as in space: easier to turn at middling throttle, less so boosting
    const sweet = 1.12 - 0.5 * Math.abs(this.throttle - 0.45),
      m = sweet * (this.boosting ? BOOST.turn : 1),
      yawR = this.turn * m,
      pitchR = (this.lift > 0 ? Math.max(this.lift * 0.72, this.turn) : this.turn * 1.25) * m,
      rollR = clamp(this.roll * 0.5, 70 * DEG, 105 * DEG),
      agil = clamp(this.turn * 3.2, 2.5, 9),
      ka = Math.min(1, dt * agil),
      kr = Math.min(1, dt * agil * 0.9);
    this.av.p += (c.pitch * pitchR - this.av.p) * ka;
    this.av.y += (c.yaw * yawR - this.av.y) * ka;
    this.av.r += (c.roll * rollR - this.av.r) * kr;
    _v.set(this.av.r * dt, -this.av.p * dt, -this.av.y * dt);
    const ang = _v.length();
    if (ang > 1e-7) {
      _q.setFromAxisAngle(_v.divideScalar(ang), ang);
      this.q.multiply(_q).normalize();
    }
    _f.copy(X).applyQuaternion(this.q);
    // speed: from its slowest to its fastest by the throttle, more on the boost while the meter lasts
    const top = Math.max(1, u.speed || 1) * this.power;
    if (c.boost && this.meter > 0.15) this.boosting = true;
    if (!c.boost || this.meter <= 0.02) this.boosting = false;
    let want = top * (this.lo + (1 - this.lo) * this.throttle);
    if (this.boosting) {
      want = top * rules.Boost_Speed;
      this.meter = Math.max(0, this.meter - rules.Boost_Drain * dt);
    } else this.meter = Math.min(1, this.meter + rules.Boost_Refill * dt);
    want *= this.descentSpeedFactor;
    if (this.entryTime < 1) {
      this.entryTime = Math.min(1, this.entryTime + dt / SPEED.entrySeconds);
      const progress = this.entryTime * this.entryTime * (3 - 2 * this.entryTime);
      want = this.entrySpeed + (want - this.entrySpeed) * progress;
    }
    const gap = want - this.v;
    this.v += clamp(gap, -top * SPEED.lose * dt, top * SPEED.gain * dt * (this.boosting ? 2 : 1));
    // the ground: short of it the nose is pulled up, never into it
    const ground = Math.max(heightAt(T, u.x, u.y), heightAt(T, clamp(u.x + _f.x * AIR.look, 0, side), clamp(u.y + _f.y * AIR.look, 0, side))),
      floor = ground + AIR.floor,
      ceil = ground + this.ceil;
    if (_f.z < 0 && u.z + _f.z * this.v * FLOOR.ahead < floor) {
      _u.copy(Y).applyQuaternion(this.q);
      this.q.premultiply(_q.setFromAxisAngle(_u, -pitchR * FLOOR.pull * dt)).normalize();
      _f.copy(X).applyQuaternion(this.q);
    }
    this.vel.lerp(_v.copy(_f).multiplyScalar(this.v), Math.min(1, dt * SPEED.grip));
    const x = clamp(u.x + this.vel.x * dt, 20, side - 20),
      y = clamp(u.y + this.vel.y * dt, 20, side - 20);
    let z = u.z + this.vel.z * dt;
    const under = heightAt(T, x, y) + AIR.floor;
    if (z < under) {
      z = under;
      if (this.vel.z < 0) this.vel.z = 0;
    }
    // (at the ceiling the nose may stay up: held there, it climbs out to the space battle, see orbitcraft.js)
    if (z > ceil) {
      z = ceil;
      if (this.vel.z > 0) this.vel.z = 0;
    }
    u.x = x;
    u.y = y;
    u.z = z;
    u.grounded = false;
    u.heading = Math.atan2(_f.y, _f.x);
    u.v = this.v;
    u.path.length = 0;
    u.target = null;
    // the land battle's own view of the flight (its aim, its climb-out check, the boost's view)
    const pitch = Math.asin(clamp(_f.z, -1, 1));
    A.v = this.v;
    A.yaw = shooter.yaw = u.heading;
    A.pitch = shooter.pitch = pitch;
    A.boost = this.boosting;
    A.roll = A.tilt = 0;
    const D = u.squad.direct;
    // (the cockpit fires the craft's guns the space battle's way)
    if (this.pit) this.pit.step(u, dt, D);
    else if (D) {
      if (u.guns && u.guns.length) w.fireGuns(u, dt);
      const wp = u.weapon;
      if (wp) {
        wp.cooldown -= dt;
        if (D.firing && D.target) w.burst(u, D.target, wp, dt);
      }
    }
    w.setAnim(u, 'move');
    w.show(u, dt);
    this.pose(u);
  }

  // Also pose immediately on arrival, before the next simulation tick.
  pose(u) {
    u.holder.position.set(u.x, u.y, u.z);
    u.holder.quaternion.copy(this.q).multiply(MODEL);
  }

  // The camera behind the craft, turning with it (a moment behind), framed as in space: the same distance, height,
  // look-ahead and field of view for the craft's size, the distance setting (B), the focus on the target (held F)
  // and the shake of its guns and of hits; d: where it looks.
  view(cam, d, real, u, terrain) {
    const T = this.pit?.target && !this.pit.target.dead ? this.pit.target : null,
      focus = !!T && !!this.pit.shooter.keys?.has('KeyF');
    this.focusK += ((focus ? 1 : 0) - this.focusK) * Math.min(1, real * CAM.focus);
    _w.copy(this.q);
    if (T && this.focusK > 0.01) {
      // (from behind the craft toward the target, the craft kept in frame)
      _v.set(T.x - u.x, T.y - u.y, T.z - u.z).normalize();
      _u.copy(Z).applyQuaternion(this.q);
      _l.crossVectors(_u, _v);
      if (_l.lengthSq() < 1e-6) _l.set(0, 1, 0);
      _l.normalize();
      _u.crossVectors(_v, _l).normalize();
      _w.slerp(_q.setFromRotationMatrix(_m.makeBasis(_v, _l, _u)), this.focusK);
    }
    if (!this.camQ) this.camQ = _w.clone();
    else this.camQ.slerp(_w, 1 - Math.exp(-real * CAM.follow));
    this.pull += ((this.boosting ? 1 : 0) - this.pull) * Math.min(1, real * 3);
    const S = this.size || Math.max(CAM.size, u.hitRadius || 0),
      k = this.camDist,
      back = S * CAM.back * k * (1 + CAM.pull * this.pull),
      up = S * CAM.up * Math.sqrt(k);
    _f.copy(X).applyQuaternion(this.camQ);
    _u.copy(Z).applyQuaternion(this.camQ);
    cam.position.set(u.x, u.y, u.z).addScaledVector(_f, -back).addScaledVector(_u, up);
    if (this.shake * this.shaking > 0.01) {
      const m = this.shake * this.shaking * S * 0.12;
      cam.position.x += (Math.random() - 0.5) * m;
      cam.position.y += (Math.random() - 0.5) * m;
      cam.position.z += (Math.random() - 0.5) * m;
    }
    this.shake = Math.max(0, this.shake - real * CAM.settle);
    const floor = heightAt(terrain, cam.position.x, cam.position.y) + 2;
    if (cam.position.z < floor) cam.position.z = floor;
    cam.up.copy(_u);
    _v.set(u.x, u.y, u.z).addScaledVector(_f, S * CAM.ahead).addScaledVector(_u, up * CAM.look);
    cam.lookAt(_v);
    d.copy(_v).sub(cam.position).normalize();
    const top = Math.max(1, u.speed || 1),
      want = CAM.fov + this.pull * CAM.boostFov + clamp((this.v || 0) / top, 0, 1.8) * CAM.speedFov;
    this.fov = this.fov ? this.fov + (want - this.fov) * Math.min(1, real * 4) : want;
    this.near = clamp(S * 0.08, 0.5, 4);
  }
}
