import * as THREE from 'three';
import { heightAt } from './terrain.js';

// Battlefront vehicle wrecks. The last hit throws the vehicle as a rigid box (its model's bounds) that lands on
// its corners, tips, slides and settles; then it is crumpled and lies as a solid wreck for WRECK.life seconds.
// Light vehicles fly and roll, heavy ones lurch, tall walkers topple. A vehicle with its own death animation is
// only shoved, so the animation keeps the pose.
export const WRECK = {
  life: 300,
  // seconds of fire, then of smoke, on a wreck (after that it only lies there)
  fire: 25,
  smoke: 120,
  fade: 2.5,
  // world units per second squared; a step of 1/120 s
  gravity: 520,
  step: 1 / 120,
  maxSteps: 8,
  // throw speed for a hit on a vehicle of radius `ref` (smaller is thrown more, bigger less)
  ref: 18,
  bolt: 55,
  blast: 120,
  up: 0.75,
  spin: 3.2,
  // tall and narrow (height over width): falls over from the hit
  tall: 1.4,
  topple: 1.1,
  bounce: 0.15,
  friction: 0.6,
  sleepSpeed: 3,
  sleepTime: 0.4,
  maxTime: 7,
  range: 1600
};

const _q = new THREE.Quaternion(),
  _v = new THREE.Vector3(),
  _r = new THREE.Vector3(),
  _n = new THREE.Vector3(0, 0, 1),
  _t = new THREE.Vector3(),
  _a = new THREE.Vector3(),
  _box = new THREE.Box3();

const rand = (a, b) => a + Math.random() * (b - a);

// rnd: the random source (a seeded one where every screen must crumple a hull the same way)
export function crumple(inst, k = 1, rnd = Math.random) {
  const root = inst.root;
  if (!root || inst.crumpled) return;
  inst.crumpled = true;
  const rand = (a, b) => a + rnd() * (b - a);
  // EaW models run along -Y
  root.scale.set(root.scale.x * (1 + rand(0.04, 0.12) * k), root.scale.y * (1 - rand(0.22, 0.38) * k), root.scale.z * (1 - rand(0.08, 0.2) * k));
  for (const b of inst.bones || []) {
    if (b === root || rnd() < 0.4) continue;
    b.rotation.x += rand(-0.4, 0.4) * k;
    b.rotation.y += rand(-0.4, 0.4) * k;
    b.rotation.z += rand(-0.25, 0.25) * k;
  }
  root.updateMatrixWorld(true);
  inst.syncFromBones?.();
}

// opts.v / opts.w: the throw (velocity, spin) to start with instead of one from the strike
export class Body {
  constructor(u, strike, ground, opts = {}) {
    this.u = u;
    const h = u.holder;
    // the model's bounds in the holder's own frame
    const p0 = h.position.clone(),
      q0 = h.quaternion.clone();
    h.position.set(0, 0, 0);
    h.quaternion.identity();
    h.updateMatrixWorld(true);
    _box.setFromObject(h);
    h.position.copy(p0);
    h.quaternion.copy(q0);
    h.updateMatrixWorld(true);
    if (_box.isEmpty()) _box.set(new THREE.Vector3(-8, -8, 0), new THREE.Vector3(8, 8, 8));
    const s = _box.getSize(new THREE.Vector3()).max(new THREE.Vector3(2, 2, 2));
    this.half = s.clone().multiplyScalar(0.5);
    this.off = _box.getCenter(new THREE.Vector3());
    this.q = q0;
    this.c = this.off.clone().applyQuaternion(q0).add(p0);
    // a solid box of unit mass
    this.inv = new THREE.Vector3(12 / (s.y * s.y + s.z * s.z), 12 / (s.x * s.x + s.z * s.z), 12 / (s.x * s.x + s.y * s.y));
    this.v = new THREE.Vector3();
    this.w = new THREE.Vector3();
    this.ground = ground;
    this.t = 0;
    this.still = 0;
    // contact points: the corners, edge middles and face middles of the box, so a long hull lies along a hill
    // instead of resting on two corners above it
    // (opts.points: the shape's own outermost points in the holder's frame, for a hull piece that is no box)
    this.corners = [];
    if (opts.points && opts.points.length >= 4) for (const P of opts.points) this.corners.push(P.clone().sub(this.off));
    else
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (let k = -1; k <= 1; k++) if (i || j || k) this.corners.push(new THREE.Vector3(i * this.half.x, j * this.half.y, k * this.half.z));
    if (opts.v) {
      this.v.copy(opts.v);
      this.w.copy(opts.w || this.w);
      this.anim = false;
    } else this.throwBy(strike, s);
  }

  throwBy(S, s) {
    const u = this.u,
      W = WRECK,
      size = Math.max(4, u.hitRadius || Math.max(s.x, s.y) / 2),
      k = Math.min(1.6, W.ref / size),
      tall = s.z / Math.max(1, Math.min(s.x, s.y));
    let dx = 0,
      dy = 0,
      f = W.bolt;
    if (S?.blast) {
      dx = u.x - S.blast.x;
      dy = u.y - S.blast.y;
      f = W.blast * Math.max(0.35, 1 - Math.hypot(dx, dy) / Math.max(1, S.blast.r * 1.5));
    } else if (S?.bolt) {
      dx = S.bolt.vx;
      dy = S.bolt.vy;
      if (S.bolt.heavy) f *= 1.5;
    }
    const d = Math.hypot(dx, dy);
    if (d > 1e-6) {
      dx /= d;
      dy /= d;
    } else {
      const a = Math.random() * Math.PI * 2;
      dx = Math.cos(a);
      dy = Math.sin(a);
      f *= 0.5;
    }
    const sp = f * k * rand(0.8, 1.15);
    this.anim = !!(u.anim && u.animKind === '~die');
    if (this.anim) {
      // its own death animation poses it: a shove, no roll
      this.v.set(dx * sp * 0.25, dy * sp * 0.25, sp * 0.15);
      return;
    }
    // the spin axis: horizontal, across the push, so the far side lifts (and a tall walker falls away)
    _a.set(-dy, dx, 0);
    if (tall > W.tall) {
      this.v.set(dx * sp * 0.15, dy * sp * 0.15, 0);
      this.w.copy(_a).multiplyScalar(W.topple * rand(0.8, 1.2));
      return;
    }
    this.v.set(dx * sp, dy * sp, sp * W.up);
    this.w.copy(_a).multiplyScalar(-W.spin * k * rand(0.6, 1.2));
    this.w.z += rand(-1, 1) * k;
  }

  // world inverse inertia times x
  invI(x, out) {
    _q.copy(this.q).invert();
    out.copy(x).applyQuaternion(_q);
    out.set(out.x * this.inv.x, out.y * this.inv.y, out.z * this.inv.z);
    return out.applyQuaternion(this.q);
  }

  step(dt) {
    const W = WRECK;
    this.t += dt;
    this.v.z -= W.gravity * dt;
    this.c.addScaledVector(this.v, dt);
    if (!this.anim) {
      const a = this.w.length();
      if (a > 1e-6) {
        _q.setFromAxisAngle(_v.copy(this.w).divideScalar(a), a * dt);
        this.q.premultiply(_q).normalize();
      }
    } else this.w.set(0, 0, 0);
    // a death clip that arrived late takes over the pose
    if (!this.anim && this.t < 0.5 && this.u.anim && this.u.animKind === '~die') this.anim = true;
    let deep = 0,
      hits = 0;
    for (const L of this.corners) {
      _r.copy(L).applyQuaternion(this.q);
      const px = this.c.x + _r.x,
        py = this.c.y + _r.y,
        pz = this.c.z + _r.z,
        pen = this.ground(px, py) - pz;
      if (pen <= 0) continue;
      hits++;
      if (pen > deep) deep = pen;
      // the corner's velocity
      _v.copy(this.w).cross(_r).add(this.v);
      const vn = _v.z;
      if (vn < 0) {
        // with the pose held by a death clip it slides as a point, no turning
        const lock = this.anim,
          rn = _t.copy(_r).cross(_n);
        const kn = lock ? 1 : 1 + this.invI(rn, _a).cross(_r).dot(_n);
        const j = (-(1 + W.bounce) * vn) / kn;
        this.v.z += j;
        if (!lock) this.w.add(this.invI(rn.multiplyScalar(j), _a));
        // friction against the slide, at most friction times the push
        _v.copy(this.w).cross(_r).add(this.v);
        const tx = _v.x,
          ty = _v.y,
          tl = Math.hypot(tx, ty);
        if (tl > 1e-4) {
          _t.set(-tx / tl, -ty / tl, 0);
          const rt = _r.clone().cross(_t);
          const kt = lock ? 1 : 1 + this.invI(rt, _a).cross(_r).dot(_t);
          const jt = Math.min(tl / kt, W.friction * j);
          this.v.addScaledVector(_t, jt);
          if (!lock) this.w.add(this.invI(rt.multiplyScalar(jt), _a));
        }
      }
    }
    if (hits) {
      this.c.z += deep;
      this.v.multiplyScalar(0.995);
      this.w.multiplyScalar(0.985);
    }
    const slow = this.v.length() < W.sleepSpeed && this.w.length() < W.sleepSpeed * 0.06 && hits > 0;
    this.still = slow ? this.still + dt : 0;
    return this.still > W.sleepTime || this.t > W.maxTime;
  }

  place() {
    const u = this.u,
      h = u.holder;
    h.quaternion.copy(this.q);
    h.position.copy(this.off).applyQuaternion(this.q).negate().add(this.c);
    u.x = this.c.x;
    u.y = this.c.y;
    u.z = h.position.z;
  }
}

// The wrecks on the field: thrown bodies until they settle, then solid holders the shooter adds to its rock grid.
export class Wrecks {
  constructor(sh) {
    this.sh = sh;
    this.flying = [];
    this.solid = new Map();
    this.acc = 0;
    const T = () => sh.world.terrain;
    this.ground = (x, y) => heightAt(T(), x, y);
    this.onSettle = u => sh.wreckSettled?.(u);
  }

  // a vehicle killed: throw it if near enough to be seen, else lay it down where it is
  // rnd: the crumple's random source (seeded by the unit in multiplayer, so every screen bends it alike)
  start(u, strike, rnd = Math.random) {
    if (!u.holder || u.gone || this.solid.has(u) || this.flying.some(b => b.u === u)) return null;
    if (u.inst && !(u.anim && u.animKind === '~die')) crumple(u.inst, 1, rnd);
    const cam = this.sh.game.camera?.position;
    if (cam && Math.hypot(u.x - cam.x, u.y - cam.y) > WRECK.range && !this.sh.game.shooterNet) {
      this.settled(u);
      return null;
    }
    const body = new Body(u, strike, this.ground);
    this.flying.push(body);
    return body;
  }

  bodyOf(u) {
    return this.flying.find(b => b.u === u) || null;
  }

  // The host's resting pose for a wreck ([x, y, z, qx, qy, qz, qw] of its holder): every screen ends with the
  // same wreck, wherever its own throw took it.
  pose(u, P) {
    const h = u.holder;
    if (!h || u.gone || !Array.isArray(P) || P.length < 7 || P.some(v => !Number.isFinite(v))) return;
    const i = this.flying.findIndex(b => b.u === u);
    if (i >= 0) this.flying.splice(i, 1);
    h.position.set(P[0], P[1], P[2]);
    h.quaternion.set(P[3], P[4], P[5], P[6]).normalize();
    h.updateMatrixWorld(true);
    u.x = P[0];
    u.y = P[1];
    u.z = P[2];
    if (!this.solid.has(u)) this.settled(u, true);
    else {
      this.sh.rocksDirty = true;
      this.dirty = true;
    }
  }

  // told: the pose came from the host (nothing to send on)
  settled(u, told = false) {
    // a death model loaded late, or a death clip that ended: crumple what shows now
    if (u.inst && !u.inst.crumpled && !u.anim) crumple(u.inst, 0.6);
    if (u.x !== undefined)
      for (const r of this.sh.wrecks)
        if (r.u === u) {
          r.x = u.x;
          r.y = u.y;
        }
    this.solid.set(u, u.holder);
    this.sh.rocksDirty = true;
    this.dirty = true;
    if (!told) this.onSettle?.(u);
  }

  step(dt) {
    if (this.flying.length && dt > 0) {
      this.acc = Math.min(this.acc + dt, WRECK.step * WRECK.maxSteps);
      while (this.acc >= WRECK.step) {
        this.acc -= WRECK.step;
        for (let i = this.flying.length - 1; i >= 0; i--) {
          const b = this.flying[i];
          if (b.u.gone) {
            this.flying.splice(i, 1);
            continue;
          }
          if (b.step(WRECK.step)) {
            b.place();
            this.flying.splice(i, 1);
            this.settled(b.u);
          }
        }
      }
      for (const b of this.flying) b.place();
    }
    for (const [u] of this.solid)
      if (u.gone) {
        this.solid.delete(u);
        this.sh.rocksDirty = true;
        this.dirty = true;
      }
  }

  holders() {
    return [...this.solid.values()].filter(h => h.parent);
  }

  clear() {
    this.flying.length = 0;
    this.solid.clear();
  }
}
