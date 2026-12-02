import * as THREE from 'three';
import { settlePose } from './posecache.js';
import { NAMES, findBone } from './soldierrig.js';

// Physics ragdolls for soldiers that die in Battlefront mode.
// Each body is a set of joints (pelvis, chest, neck, hips, knees, ankles, shoulders, elbows, wrists) joined by
// fixed-length links, integrated with Verlet steps and settled against the ground. The torso and head are
// braced into one rigid block, knees only bend forwards and limbs cannot fold flat. Every frame the joint
// positions drive the model's own bones: each bone keeps the offset it had to its limb at the moment of death,
// so any skeleton with the standard soldier bones works, whatever its proportions.
// Speeds are in metres per second and scaled by the body's height (a soldier is taken as 1.75 m tall).
export const RAG = {
  range: 900,
  // how long a bolt or blast still counts as the killer when the death is learnt later (multiplayer clients)
  recent: 0.6,
  maxAwake: 24,
  step: 1 / 90,
  iters: 10,
  maxSteps: 6,
  bolt: 2.4,
  heavy: 5,
  blast: 10,
  blastUp: 6.5,
  fall: 1.1,
  friction: 0.35,
  bounce: 0.18,
  drag: 0.006,
  sleepSpeed: 0.04,
  sleepTime: 0.7,
  life: 120
};

const JOINTS = ['P', 'C', 'N', 'hL', 'hR', 'kL', 'kR', 'aL', 'aR', 'sL', 'sR', 'eL', 'eR', 'wL', 'wR'];
const BONE_OF = {
  P: 'pelvis',
  C: 'chest',
  N: 'head',
  hL: 'thighL',
  hR: 'thighR',
  kL: 'calfL',
  kR: 'calfR',
  aL: 'footL',
  aR: 'footR',
  sL: 'upL',
  sR: 'upR',
  eL: 'loL',
  eR: 'loR',
  wL: 'handL',
  wR: 'handR'
};
// Collision radius of each joint, as a share of body height.
const RADIUS = { P: 0.08, C: 0.09, N: 0.07, hL: 0.06, hR: 0.06, kL: 0.045, kR: 0.045, aL: 0.035, aR: 0.035, sL: 0.05, sR: 0.05, eL: 0.04, eR: 0.04, wL: 0.035, wR: 0.035 };
const TORSO = ['P', 'C', 'N', 'hL', 'hR', 'sL', 'sR'];
const LIMBS = [
  ['hL', 'kL'],
  ['kL', 'aL'],
  ['hR', 'kR'],
  ['kR', 'aR'],
  ['sL', 'eL'],
  ['eL', 'wL'],
  ['sR', 'eR'],
  ['eR', 'wR']
];
// A limb may not fold closer than this share of its straight length (stops knees and elbows folding flat).
const FOLD = [
  ['hL', 'aL', 0.55],
  ['hR', 'aR', 0.55],
  ['sL', 'wL', 0.3],
  ['sR', 'wR', 0.3]
];
// Bones driven from the joints: [bone, from, to, side from, side to]. The bone's direction is from -> to and its
// roll comes from the side vector; head, hands and feet ride on their parents.
const DRIVE = [
  ['pelvis', 'hL', 'hR', 'P', 'N'],
  ['chest', 'sL', 'sR', 'P', 'N'],
  ['thighL', 'hL', 'kL', 'hL', 'hR'],
  ['thighR', 'hR', 'kR', 'hL', 'hR'],
  ['calfL', 'kL', 'aL', 'hL', 'hR'],
  ['calfR', 'kR', 'aR', 'hL', 'hR'],
  ['upL', 'sL', 'eL', 'P', 'N'],
  ['upR', 'sR', 'eR', 'P', 'N'],
  ['loL', 'eL', 'wL', 'P', 'N'],
  ['loR', 'eR', 'wR', 'P', 'N']
];

const _a = new THREE.Vector3(),
  _b = new THREE.Vector3(),
  _x = new THREE.Vector3(),
  _y = new THREE.Vector3(),
  _z = new THREE.Vector3(),
  _m = new THREE.Matrix4(),
  _q = new THREE.Quaternion(),
  _pq = new THREE.Quaternion();

function frame(p, s, out) {
  _x.copy(p);
  if (_x.lengthSq() < 1e-8) return false;
  _x.normalize();
  _z.crossVectors(_x, s);
  if (_z.lengthSq() < 1e-8) return false;
  _z.normalize();
  _y.crossVectors(_z, _x);
  _m.makeBasis(_x, _y, _z);
  out.setFromRotationMatrix(_m);
  return true;
}

class Body {
  constructor(u, bones, height) {
    this.u = u;
    this.b = bones;
    this.H = height;
    this.m = height / 1.75;
    const n = JOINTS.length;
    this.x = new Float64Array(n * 3);
    this.p = new Float64Array(n * 3);
    this.r = new Float64Array(n);
    this.i = {};
    JOINTS.forEach((k, j) => {
      this.i[k] = j;
      bones[BONE_OF[k]].getWorldPosition(_a);
      this.x.set([_a.x, _a.y, _a.z], j * 3);
      this.r[j] = RADIUS[k] * height;
    });
    this.p.set(this.x);
    this.links = [];
    const link = (a, b, min = 0) => {
      const ia = this.i[a],
        ib = this.i[b];
      this.links.push([ia, ib, this.dist(ia, ib) * (min || 1), min > 0]);
    };
    for (let i = 0; i < TORSO.length; i++) for (let j = i + 1; j < TORSO.length; j++) link(TORSO[i], TORSO[j]);
    for (const [a, b] of LIMBS) link(a, b);
    for (const [a, b, k] of FOLD) link(a, b, k);
    // Forward is the chest's facing at death; knees keep to its side of the leg.
    this.side = 1;
    const f = this.forward(_b);
    this.side = f.x * Math.cos(u.heading) + f.y * Math.sin(u.heading) >= 0 ? 1 : -1;
    this.rel = new Map();
    for (const [bone, a, b, c, d] of DRIVE) {
      const B = bones[bone];
      if (!this.frameOf(a, b, c, d, _pq)) continue;
      B.getWorldQuaternion(_q);
      this.rel.set(bone, _pq.clone().invert().multiply(_q));
    }
    this.wake = 0;
    this.still = 0;
    this.asleep = false;
    this.acc = 0;
    this.age = 0;
  }

  dist(a, b) {
    const x = this.x;
    return Math.hypot(x[b * 3] - x[a * 3], x[b * 3 + 1] - x[a * 3 + 1], x[b * 3 + 2] - x[a * 3 + 2]);
  }

  vec(a, b, out) {
    const x = this.x,
      ia = this.i[a] * 3,
      ib = this.i[b] * 3;
    return out.set(x[ib] - x[ia], x[ib + 1] - x[ia + 1], x[ib + 2] - x[ia + 2]);
  }

  frameOf(a, b, c, d, out) {
    return frame(this.vec(a, b, _a), this.vec(c, d, _b), out);
  }

  forward(out) {
    this.vec('hL', 'hR', _a);
    this.vec('P', 'N', _b);
    return out.crossVectors(_b, _a).normalize().multiplyScalar(this.side);
  }

  // Adds a velocity to one joint (metres per second, scaled to the body).
  push(j, vx, vy, vz, dt) {
    const k = this.m * dt,
      o = j * 3;
    this.p[o] -= vx * k;
    this.p[o + 1] -= vy * k;
    this.p[o + 2] -= vz * k;
  }

  // The first kick: carried running speed, then the killing bolt or blast, or a slump backwards.
  kick(strike, dt) {
    const u = this.u,
      n = JOINTS.length,
      run = (u.v || 0) / this.m,
      cx = Math.cos(u.heading) * run,
      cy = Math.sin(u.heading) * run;
    for (let j = 0; j < n; j++) this.push(j, cx, cy, 0, dt);
    const B = strike && strike.blast,
      S = strike && strike.bolt;
    if (B) {
      for (let j = 0; j < n; j++) {
        const o = j * 3,
          dx = this.x[o] - B.x,
          dy = this.x[o + 1] - B.y,
          d = Math.hypot(dx, dy) || 1,
          f = Math.max(0.3, Math.min(1, 1 - d / (B.r * 1.3))) * (0.85 + Math.random() * 0.3);
        this.push(j, (dx / d) * RAG.blast * f, (dy / d) * RAG.blast * f, RAG.blastUp * f, dt);
      }
      return;
    }
    if (S) {
      let dx = S.vx,
        dy = S.vy,
        dz = S.vz;
      let len = Math.hypot(dx, dy, dz);
      if (!(len > 0) && S.from) {
        dx = u.x - S.from.x;
        dy = u.y - S.from.y;
        dz = 0;
        len = Math.hypot(dx, dy);
      }
      if (len > 0) {
        const speed = S.heavy ? RAG.heavy : RAG.bolt,
          R2 = (this.H * 0.35) ** 2;
        dx /= len;
        dy /= len;
        dz /= len;
        for (let j = 0; j < n; j++) {
          const o = j * 3,
            d2 = (this.x[o] - S.x) ** 2 + (this.x[o + 1] - S.y) ** 2 + (this.x[o + 2] - S.z) ** 2,
            w = (0.35 + 0.65 * Math.exp(-d2 / R2)) * speed;
          this.push(j, dx * w, dy * w, dz * w + (S.heavy ? 1.5 : 0), dt);
        }
        return;
      }
    }
    const a = u.heading + Math.PI + (Math.random() - 0.5) * 2.2,
      f = RAG.fall * (0.7 + Math.random() * 0.6);
    for (const k of ['C', 'N', 'sL', 'sR']) this.push(this.i[k], Math.cos(a) * f, Math.sin(a) * f, 0, dt);
  }

  step(dt, ground) {
    const x = this.x,
      p = this.p,
      n = JOINTS.length,
      g = 9.81 * this.m * dt * dt,
      keep = 1 - RAG.drag;
    for (let j = 0; j < n; j++) {
      const o = j * 3;
      for (let k = 0; k < 3; k++) {
        const v = (x[o + k] - p[o + k]) * keep;
        p[o + k] = x[o + k];
        x[o + k] += v;
      }
      x[o + 2] -= g;
    }
    const L = this.links,
      kn = [
        [this.i.hL, this.i.kL, this.i.aL],
        [this.i.hR, this.i.kR, this.i.aR]
      ];
    for (let it = 0; it < RAG.iters; it++) {
      for (const [a, b, len, min] of L) {
        const oa = a * 3,
          ob = b * 3,
          dx = x[ob] - x[oa],
          dy = x[ob + 1] - x[oa + 1],
          dz = x[ob + 2] - x[oa + 2],
          d = Math.hypot(dx, dy, dz) || 1e-6;
        if (min && d >= len) continue;
        const k = ((d - len) / d) * 0.5;
        x[oa] += dx * k;
        x[oa + 1] += dy * k;
        x[oa + 2] += dz * k;
        x[ob] -= dx * k;
        x[ob + 1] -= dy * k;
        x[ob + 2] -= dz * k;
      }
      const f = this.forward(_b);
      for (const [h, kj, an] of kn) {
        const oh = h * 3,
          ok = kj * 3,
          oa = an * 3,
          mx = x[ok] - (x[oh] + x[oa]) / 2,
          my = x[ok + 1] - (x[oh + 1] + x[oa + 1]) / 2,
          mz = x[ok + 2] - (x[oh + 2] + x[oa + 2]) / 2,
          s = mx * f.x + my * f.y + mz * f.z;
        if (s < 0) {
          x[ok] -= f.x * s;
          x[ok + 1] -= f.y * s;
          x[ok + 2] -= f.z * s;
        }
      }
      for (let j = 0; j < n; j++) {
        const o = j * 3,
          floor = ground(x[o], x[o + 1], x[o + 2]) + this.r[j];
        if (x[o + 2] < floor) {
          const vz = x[o + 2] - p[o + 2];
          x[o + 2] = floor;
          if (vz < 0) p[o + 2] = floor + vz * RAG.bounce;
          p[o] += (x[o] - p[o]) * RAG.friction;
          p[o + 1] += (x[o + 1] - p[o + 1]) * RAG.friction;
        }
      }
    }
    let fast = 0;
    for (let j = 0; j < n * 3; j++) fast = Math.max(fast, Math.abs(x[j] - p[j]));
    return fast / dt / this.m;
  }

  // Writes the joints onto the skeleton.
  pose() {
    const b = this.b,
      P = b.pelvis,
      o = this.i.P * 3;
    _a.set(this.x[o], this.x[o + 1], this.x[o + 2]);
    P.parent.updateWorldMatrix(true, false);
    P.position.copy(P.parent.worldToLocal(_a));
    for (const [bone, a, c, s0, s1] of DRIVE) {
      const R = this.rel.get(bone);
      if (!R || !this.frameOf(a, c, s0, s1, _q)) continue;
      const B = b[bone];
      _q.multiply(R);
      B.parent.getWorldQuaternion(_pq);
      B.quaternion.copy(_pq.invert().multiply(_q));
      B.updateMatrixWorld(true);
    }
    this.u.inst.syncFromBones();
  }
}

export class Ragdolls {
  constructor(ground) {
    this.ground = ground;
    this.list = [];
  }

  // Starts a ragdoll for a soldier that just died. strike: { bolt: {x,y,z,vx,vy,vz,from,heavy} } or
  // { blast: {x,y,r} } or null. Returns false when the model lacks the bones (it then keeps its death clip).
  start(u, strike) {
    const inst = u.inst;
    if (!inst || !inst.bone || u.ragdoll) return false;
    const bones = {};
    for (const k of Object.values(BONE_OF)) {
      const B = findBone(inst, NAMES[k]);
      if (!B || !B.parent) return false;
      bones[k] = B;
    }
    settlePose(inst);
    u.holder?.updateMatrixWorld(true);
    inst.root.updateMatrixWorld(true);
    let lo = Infinity,
      hi = -Infinity;
    for (const k of ['head', 'footL', 'footR']) {
      bones[k].getWorldPosition(_a);
      lo = Math.min(lo, _a.z);
      hi = Math.max(hi, _a.z);
    }
    const H = Math.max(4, (hi - lo) * 1.12);
    const body = new Body(u, bones, H);
    body.kick(strike, RAG.step);
    u.ragdoll = body;
    u.anim = null;
    this.list.push(body);
    const awake = this.list.filter(r => !r.asleep);
    if (awake.length > RAG.maxAwake) awake[0].asleep = true;
    return true;
  }

  step(dt) {
    if (!(dt > 0)) return;
    let any = false;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const r = this.list[i],
        u = r.u;
      r.age += dt;
      if (u.gone || !u.dead || r.age > RAG.life) {
        this.list.splice(i, 1);
        continue;
      }
      if (r.asleep) continue;
      r.acc = Math.min(r.acc + dt, RAG.step * RAG.maxSteps);
      let speed = 0;
      while (r.acc >= RAG.step) {
        r.acc -= RAG.step;
        speed = r.step(RAG.step, this.ground);
      }
      r.still = speed < RAG.sleepSpeed ? r.still + dt : 0;
      if (r.still > RAG.sleepTime) r.asleep = true;
      r.pose();
      any = true;
    }
    return any;
  }

  clear() {
    this.list.length = 0;
  }
}
