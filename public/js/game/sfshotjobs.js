// The shots of a big Starfighter battle, looked at on several threads. Thousands of bolts are in the air and a few dozen
// meet anything in a step. Which of them surely meet nothing is found from numbers alone (ShotSieve.near, then the hulls'
// own triangles), by this thread and its helpers (sfshotworker.js) together. The battle's own loop then flies every shot
// in its order and tests the rest itself (World.shotStrike), so a battle comes out the same with helpers or without.
import { meshHit } from './collmesh.js';
import { HULL_FRAME, ShotSieve } from './sfshotsieve.js';

export const CTL = { GEN: 0, NEXT: 1, DONE: 2, COUNT: 3, ACTIVE: 4, READY: 5 };
// The most shots, things to hit, grid cells and hull parts the threads share. What does not fit is left to the battle.
const SHOTS = 1 << 15,
  THINGS = 1 << 12,
  CELLS = 1 << 17,
  ITEMS = 1 << 19,
  PARTS = 1 << 14,
  MESHES = 1 << 11,
  FLOATS = 1 << 23,
  INTS = 1 << 21;
// A shot: where its step starts and ends (6), how long it is and its team. A hull: its place, turn and size (10), its
// mesh, its parts (first and how many) and the box round them (6). A part: its way in (16), its box (6) and its mesh.
const SHOT = 8,
  HULL = 19,
  PART = 23,
  MESH = 8;
const CHUNK = 128;
// Fewer shots than this are not worth waking a thread for.
const WORTH = 600;
// How long (ms) the battle waits on its helpers before it takes them to have stopped (giveUp).
const GIVE_UP_MS = 1000;

const sharedOf = (Kind, n) => new Kind(new SharedArrayBuffer(n * Kind.BYTES_PER_ELEMENT));

function makeShared() {
  return {
    ctl: sharedOf(Int32Array, 16),
    shots: sharedOf(Float64Array, SHOTS * SHOT),
    met: sharedOf(Uint8Array, SHOTS),
    hulls: sharedOf(Float64Array, THINGS * HULL),
    parts: sharedOf(Float64Array, PARTS * PART),
    meshes: sharedOf(Int32Array, MESHES * MESH),
    floats: sharedOf(Float32Array, FLOATS),
    ints: sharedOf(Int32Array, INTS),
    grid: sharedOf(Int32Array, 4),
    sieve: {
      boxes: sharedOf(Float64Array, THINGS * 6),
      craftOf: sharedOf(Int32Array, THINGS),
      framed: sharedOf(Uint8Array, THINGS),
      starts: sharedOf(Int32Array, CELLS + 1),
      items: sharedOf(Int32Array, ITEMS),
      x: sharedOf(Float64Array, THINGS),
      y: sharedOf(Float64Array, THINGS),
      z: sharedOf(Float64Array, THINGS),
      frame: sharedOf(Float64Array, THINGS * HULL_FRAME)
    }
  };
}

// One thread's view of the shared numbers.
export class ShotScene {
  constructor(sh) {
    this.sh = sh;
    this.meshes = [];
    const s = sh.sieve;
    this.sieve = new ShotSieve();
    Object.assign(this.sieve, { boxes: s.boxes, craftOf: s.craftOf, framed: s.framed, starts: s.starts, items: s.items });
    this.sieve.H = { x: s.x, y: s.y, z: s.z, frame: s.frame };
    // (a shot inside a hull's box is tried against the hull itself)
    this.sieve.hull = (i, x0, y0, z0, x1, y1, z1) => this.meets(i, x0, y0, z0, x1, y1, z1);
  }

  mesh(ref) {
    let m = this.meshes[ref];
    if (m) return m;
    const { meshes: r, floats, ints } = this.sh,
      at = ref * MESH,
      tris = r[at],
      nodes = r[at + 1],
      f = r[at + 2],
      n = r[at + 3],
      list = k => ints.subarray(n + tris + nodes * k, n + tris + nodes * (k + 1));
    m = { T: floats.subarray(f, f + tris * 9), box: floats.subarray(f + tris * 9, f + tris * 9 + nodes * 6), order: ints.subarray(n, n + tris), left: list(0), right: list(1), first: list(2), count: list(3) };
    return (this.meshes[ref] = m);
  }

  // Whether a step meets hull i or any of its parts, shot away or not (the sums are World.meshStep's). Mesh -2: not known
  // here, so it may.
  meets(i, x0, y0, z0, x1, y1, z1) {
    const { hulls: H, parts: P } = this.sh,
      h = i * HULL,
      own = H[h + 10],
      from = H[h + 11],
      n = H[h + 12];
    if (own === -2) return true;
    const a = _a,
      b = _b;
    into(H, h, x0, y0, z0, a);
    into(H, h, x1, y1, z1, b);
    if (own >= 0 && meshHit(this.mesh(own), a[0], a[1], a[2], b[0] - a[0], b[1] - a[1], b[2] - a[2]) >= 0) return true;
    if (!n || beside(H, h + 13, a, b)) return false;
    for (let k = 0, p = from * PART; k < n; k++, p += PART) {
      if (beside(P, p + 16, a, b)) continue;
      const ax = P[p] * a[0] + P[p + 4] * a[1] + P[p + 8] * a[2] + P[p + 12],
        ay = P[p + 1] * a[0] + P[p + 5] * a[1] + P[p + 9] * a[2] + P[p + 13],
        az = P[p + 2] * a[0] + P[p + 6] * a[1] + P[p + 10] * a[2] + P[p + 14],
        bx = P[p] * b[0] + P[p + 4] * b[1] + P[p + 8] * b[2] + P[p + 12],
        by = P[p + 1] * b[0] + P[p + 5] * b[1] + P[p + 9] * b[2] + P[p + 13],
        bz = P[p + 2] * b[0] + P[p + 6] * b[1] + P[p + 10] * b[2] + P[p + 14];
      if (meshHit(this.mesh(P[p + 22]), ax, ay, az, bx - ax, by - ay, bz - az) >= 0) return true;
    }
    return false;
  }

  // Looks at shots, a few at a time, until none of the step's are left.
  work() {
    const { ctl, shots: S, met, grid } = this.sh,
      count = Atomics.load(ctl, CTL.COUNT),
      sieve = this.sieve;
    sieve.minX = grid[0];
    sieve.minY = grid[1];
    sieve.width = grid[2];
    sieve.height = grid[3];
    for (;;) {
      const from = Atomics.add(ctl, CTL.NEXT, CHUNK);
      if (from >= count) return;
      const to = Math.min(count, from + CHUNK);
      for (let i = from, s = from * SHOT; i < to; i++, s += SHOT)
        met[i] = S[s + 6] < 0 || sieve.near(S[s + 7], S[s + 6], S[s], S[s + 1], S[s + 2], S[s + 3], S[s + 4], S[s + 5]) ? 1 : 0;
      if (Atomics.add(ctl, CTL.DONE, to - from) + (to - from) >= count) Atomics.notify(ctl, CTL.DONE);
    }
  }
}
const _a = new Float64Array(3),
  _b = new Float64Array(3);

// A place in the hull's mesh's own space.
function into(H, h, x, y, z, out) {
  x -= H[h];
  y -= H[h + 1];
  z -= H[h + 2];
  const c = H[h + 4],
    s = H[h + 5];
  let X = x * c - y * s,
    Y = x * s + y * c,
    Z = z;
  const cp = H[h + 6],
    sp = H[h + 7],
    cr = H[h + 8],
    sr = H[h + 9];
  if (sp || cp !== 1) {
    const y2 = Y * cp - Z * sp,
      z2 = Y * sp + Z * cp;
    Y = y2;
    Z = z2;
  }
  if (sr || cr !== 1) {
    const x2 = X * cr + Z * sr,
      z2 = -X * sr + Z * cr;
    X = x2;
    Z = z2;
  }
  out[0] = X * H[h + 3];
  out[1] = Y * H[h + 3];
  out[2] = Z * H[h + 3];
}

const beside = (B, o, a, b) =>
  (a[0] < B[o] && b[0] < B[o]) ||
  (a[0] > B[o + 3] && b[0] > B[o + 3]) ||
  (a[1] < B[o + 1] && b[1] < B[o + 1]) ||
  (a[1] > B[o + 4] && b[1] > B[o + 4]) ||
  (a[2] < B[o + 2] && b[2] < B[o + 2]) ||
  (a[2] > B[o + 5] && b[2] > B[o + 5]);

export class ShotJobs {
  // spawn(shared, n) starts n helper threads (sfshotworker.js). Null where threads cannot share memory.
  static create(spawn) {
    const cores = globalThis.navigator?.hardwareConcurrency || 4,
      n = Math.max(0, Math.min(3, cores - 5));
    if (!n || typeof SharedArrayBuffer !== 'function' || !globalThis.crossOriginIsolated) return null;
    return new ShotJobs(spawn, n);
  }

  constructor(spawn, n) {
    this.sh = makeShared();
    this.scene = new ShotScene(this.sh);
    this.refs = new Map();
    this.meshN = this.floatN = this.intN = this.partN = 0;
    this.partsOf = new WeakMap();
    this.round = 0;
    this.full = false;
    this.broken = false; // a helper stopped answering (giveUp)
    spawn(this.sh, n);
  }

  // A mesh's place in the shared pool, or -2 when there is no room for it.
  ref(mesh) {
    let ref = this.refs.get(mesh);
    if (ref !== undefined) return ref;
    const tris = mesh.order.length,
      nodes = mesh.left.length,
      f = this.floatN,
      n = this.intN;
    if (this.meshN === MESHES || f + tris * 9 + nodes * 6 > FLOATS || n + tris + nodes * 4 > INTS) ref = -2;
    else {
      const { meshes, floats, ints } = this.sh;
      ref = this.meshN++;
      meshes.set([tris, nodes, f, n], ref * MESH);
      floats.set(mesh.T, f);
      floats.set(mesh.box, f + tris * 9);
      ints.set(mesh.order, n);
      [mesh.left, mesh.right, mesh.first, mesh.count].forEach((list, k) => ints.set(list, n + tris + nodes * k));
      this.floatN += tris * 9 + nodes * 6;
      this.intN += tris + nodes * 4;
    }
    this.refs.set(mesh, ref);
    return ref;
  }

  // Where a ship's parts are in the shared pool (its first one), or -1 when they are not all there.
  parts(o) {
    const list = o.hpColl,
      had = this.partsOf.get(o);
    if (had && had.n === list.length && had.round === this.round) return had.from;
    if (this.partN + list.length > PARTS) {
      // (most of them are of ships long gone: begin again)
      this.partN = 0;
      this.round++;
      this.full = true;
      return -1;
    }
    let from = this.partN;
    const P = this.sh.parts;
    for (let k = 0; k < list.length; k++) {
      const part = list[k],
        ref = this.ref(part.coll),
        at = (this.partN + k) * PART;
      if (ref < 0) {
        from = -1;
        break;
      }
      P.set(part.inv, at);
      P.set([part.x0, part.y0, part.z0, part.x1, part.y1, part.z1, ref], at + 16);
    }
    if (from >= 0) this.partN += list.length;
    this.partsOf.set(o, { n: list.length, round: this.round, from });
    return from;
  }

  putHull(o, i) {
    const H = this.sh.hulls,
      h = i * HULL,
      a = -((o.heading || 0) + Math.PI / 2),
      P = o.pitch || 0,
      R = o.roll || 0;
    H[h] = o.x;
    H[h + 1] = o.y;
    H[h + 2] = o.z;
    H[h + 3] = 1 / (o.scale || 1);
    H[h + 4] = Math.cos(a);
    H[h + 5] = Math.sin(a);
    H[h + 6] = Math.cos(P);
    H[h + 7] = Math.sin(P);
    H[h + 8] = Math.cos(-R);
    H[h + 9] = Math.sin(-R);
    let own = o.coll ? this.ref(o.coll) : -1,
      from = 0,
      n = 0;
    if (o.hpColl) {
      from = this.parts(o);
      if (from < 0) own = -2;
      else {
        n = o.hpColl.length;
        H.set(o.hpCollBox, h + 13);
      }
    }
    H[h + 10] = own;
    H[h + 11] = from;
    H[h + 12] = n;
  }

  // Looks at the step's shots. Says whether `met` now holds, for each place in the list, whether the shot there may meet
  // something (1) or surely does not (0): not when there are too few or too many for it. `sieve` is the step's own.
  look(world, dt) {
    const ps = world.projectiles,
      count = ps.length,
      sh = this.sh,
      ctl = sh.ctl,
      sieve = world.shotSieve,
      hitters = world._hitters,
      things = hitters.length,
      cells = sieve.width * sieve.height;
    if (this.broken || count < WORTH || count > SHOTS || things > THINGS || cells > CELLS || sieve.starts[cells] > ITEMS || !Atomics.load(ctl, CTL.READY)) return false;
    // (a helper still at the last step's shots is let finish before anything it reads is changed; one that never does
    // has stopped, and the battle tests every shot itself from then on: the same answers, only without the help)
    Atomics.add(ctl, CTL.GEN, 1);
    const since = performance.now();
    for (let a; (a = Atomics.load(ctl, CTL.ACTIVE)) !== 0; ) {
      if (performance.now() - since > GIVE_UP_MS) return this.giveUp();
      Atomics.wait(ctl, CTL.ACTIVE, a, 5);
    }
    const to = sh.sieve,
      H = world.hitNumbers;
    to.boxes.set(sieve.boxes.subarray(0, things * 6));
    to.craftOf.set(sieve.craftOf.subarray(0, things));
    to.framed.set(sieve.framed.subarray(0, things));
    to.starts.set(sieve.starts.subarray(0, cells + 1));
    to.items.set(sieve.items.subarray(0, sieve.starts[cells]));
    to.x.set(H.x.subarray(0, things));
    to.y.set(H.y.subarray(0, things));
    to.z.set(H.z.subarray(0, things));
    to.frame.set(H.frame.subarray(0, things * HULL_FRAME));
    sh.grid.set([sieve.minX, sieve.minY, sieve.width, sieve.height]);
    this.full = false;
    for (let i = 0; i < things; i++) if (sieve.framed[i]) this.putHull(hitters[i], i);
    // (the pool of parts began again half way: the next step's are all there)
    if (this.full) {
      Atomics.add(ctl, CTL.GEN, 1);
      return false;
    }
    const S = sh.shots,
      store = world.shots,
      rows = world.shotRows,
      { x, y, z, vx, vy, vz, speed, kind, sought, team: teams } = store;
    let team = null,
      own = -1;
    for (let i = 0, s = 0; i < count; i++, s += SHOT) {
      const r = rows[i];
      // (a step of -1: one the battle tests whatever is near)
      if (kind[r] !== 1 || sought[r]) {
        S[s + 6] = -1;
        continue;
      }
      if (teams[r] !== team) own = world.hitTeams.get((team = teams[r])) ?? -1;
      const x0 = (S[s] = x[r]),
        y0 = (S[s + 1] = y[r]),
        z0 = (S[s + 2] = z[r]);
      S[s + 3] = x0 + vx[r] * dt;
      S[s + 4] = y0 + vy[r] * dt;
      S[s + 5] = z0 + vz[r] * dt;
      S[s + 6] = speed[r] * dt;
      S[s + 7] = own;
    }
    Atomics.store(ctl, CTL.COUNT, count);
    Atomics.store(ctl, CTL.NEXT, 0);
    Atomics.store(ctl, CTL.DONE, 0);
    Atomics.add(ctl, CTL.GEN, 1);
    Atomics.notify(ctl, CTL.GEN);
    this.scene.work();
    const begun = performance.now();
    for (let d; (d = Atomics.load(ctl, CTL.DONE)) < count; ) {
      if (performance.now() - begun > GIVE_UP_MS) return this.giveUp();
      Atomics.wait(ctl, CTL.DONE, d, 5);
    }
    return true;
  }

  // A helper has stopped part way (it failed, or its thread is gone): no more help, and this step's shots are tested
  // by the battle itself.
  giveUp() {
    this.broken = true;
    console.warn('Starfighter shot helpers stopped answering: the battle tests every shot itself');
    return false;
  }

  get met() {
    return this.sh.met;
  }
}
