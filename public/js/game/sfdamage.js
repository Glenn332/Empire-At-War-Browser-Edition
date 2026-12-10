// The wear of a Fleet Battle's ships: every ship of the fleets takes on battle damage the longer it is in the battle, most
// of them some, about one in ten until it burns all over. The battle only gives a ship its wear when it comes in
// (rollWear, sent to joined pages with its other marks); the rest is worked out from that and the battle's clock, and
// is drawing only, so every page shows the same ship burning in the same places.
//
// The fires sit on the ship's own hull: places on the triangles shots are tested against (collmesh.js), larger triangles
// more often, the same ones for a ship every time. Each is a few tongues of flame licking out from the hull at their own
// pace about a small white-hot heart, with dark smoke rolling off it (flame): drawn with the glow batch render.js
// already has, and its smoke batch (wearSmoke), which darkens what is behind it.

import { solidOf } from './collmesh.js';

const BURNING = 0.05; // the share of ships that end up burning all over
const UNHURT = 0.25; // the share that end up all but untouched,
const SCRATCHED = 0.08; // worn this much at most
const WORN = [0.1, 0.5]; // how worn the others end up (the least and most)
const OVER = [500, 1500]; // how long (s) a ship takes to get there: over the whole battle (20 minutes), some never do
const FRESH = 0.2; // the opening ships come in with up to this much of their wear, from the fighting before
const CRIPPLED = 0.85; // the least wear of a ship that has lost a scene
const FIRES = [8, 60]; // a ship's places for fires, by its size
const FIRE_PER = 25; // one for each so many units of its half length
const PX = 0.00075; // a pixel, about this many units per unit of distance (42 degree view, ~1000 px high)
const LEAST_PX = 0.7; // a fire smaller than this on screen is not drawn
const SPARKS = 3500; // how near (units) a fire throws sparks
const BLAST_EVERY = 16; // a ship worn right through blows out a patch of hull about this often (s)
const BLAST_REACH = 14000; // how far off that is drawn
const FULL_PX = 7; // a fire bigger than this on screen (px) is drawn in full; a smaller one as its heart, one tongue and one puff
const SMOKE_PX = 2.5; // and one smaller than this without smoke

// One fire at (x, y, z) on ship u, `size` across, flickering by `flick`; `p` (0 to 1) is its own, `px` its size on screen.
// Its tongues lick out from the hull (away from the ship's middle), their tips redder; its smoke rolls off that way and
// drifts astern, growing and thinning; only a large fire (by p) has a wide, faint glow about it.
function flame(u, x, y, z, size, flick, p, now, px, sp, smoke, e, m0, m1, m2) {
  // (the way the hull faces there, turned outwards: away from the ship's middle)
  let nx = e[0] * m0 + e[4] * m1 + e[8] * m2,
    ny = e[1] * m0 + e[5] * m1 + e[9] * m2,
    nz = e[2] * m0 + e[6] * m1 + e[10] * m2;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl;
  ny /= nl;
  nz /= nl;
  if (nx * (x - u.x) + ny * (y - u.y) + nz * (z - (u.z || 0)) < 0) ((nx = -nx), (ny = -ny), (nz = -nz));
  // (it burns just off the hull, on the model's own surface, so the hull does not hide it)
  x += nx * size * 0.12;
  y += ny * size * 0.12;
  z += nz * size * 0.12;
  // (two ways across that, for the tongues' sway)
  let ax = -ny,
    ay = nx,
    az = 0;
  const al = Math.hypot(ax, ay);
  if (al < 1e-3) ((ax = 1), (ay = 0));
  else ((ax /= al), (ay /= al));
  const bx = ny * az - nz * ay,
    by = nz * ax - nx * az,
    bz = nx * ay - ny * ax;
  sp.add(x + nx * size * 0.08, y + ny * size * 0.08, z + nz * size * 0.08, size * 0.4 * flick, 1, 0.86, 0.58, 0.85 * flick);
  const tongues = px >= FULL_PX ? 4 : 1;
  for (let j = 0; j < tongues; j++) {
    const q = (p * 7.31 + j * 0.377) % 1,
      lick = 0.5 + 0.5 * Math.sin(now * (6 + 5 * q) + q * 50),
      sway = (q - 0.5) * 0.9 + 0.3 * Math.sin(now * (2.6 + 2 * q) + j * 1.7),
      lean = 0.35 * Math.sin(now * (3.4 + q) + q * 20),
      out = size * (0.18 + 0.6 * lick * (0.55 + 0.15 * j)),
      tip = j / Math.max(1, tongues - 1),
      ts = size * (0.6 - 0.09 * j) * (0.7 + 0.4 * lick) * flick,
      // (a tongue is a run of blobs out from the hull, thinner and redder to its tip, so it reads as a flame, not a lamp)
      links = px >= FULL_PX ? 4 : 1;
    for (let k = 0; k < links; k++) {
      const f = links > 1 ? k / (links - 1) : 0,
        go = out * (0.3 + 0.75 * f),
        side = size * 0.5 * (1 + 0.6 * f);
      sp.add(
        x + nx * go + (ax * sway + bx * lean) * side,
        y + ny * go + (ay * sway + by * lean) * side,
        z + nz * go + (az * sway + bz * lean) * side,
        ts * (1 - 0.45 * f),
        1,
        0.62 - 0.3 * Math.max(tip, f),
        0.22 - 0.17 * Math.max(tip, f),
        (0.62 - 0.2 * tip) * (1 - 0.35 * f) * flick
      );
    }
  }
  if (p > 0.72 && px >= FULL_PX) sp.add(x, y, z, size * 2.3 * flick, 1, 0.3, 0.05, 0.07 * flick);
  if (!smoke || px < SMOKE_PX) return;
  // (the smoke: astern of the ship as much as out from the hull)
  const h = u.heading || 0;
  let dx = nx - 0.7 * Math.cos(h),
    dy = ny - 0.7 * Math.sin(h),
    dz = nz + 0.15;
  const dl = Math.hypot(dx, dy, dz) || 1;
  dx /= dl;
  dy /= dl;
  dz /= dl;
  // (a scorched patch under the fire)
  smoke.add(x, y, z, size * 1.3, 0.9, 0.9, 0.9, 0.6);
  const puffs = px >= FULL_PX ? 3 : 1;
  for (let m = 0; m < puffs; m++) {
    const a = (now * 0.28 * (0.8 + 0.4 * p) + m / puffs + p) % 1,
      far = size * (0.5 + 5 * a);
    const sx = x + dx * far,
      sy = y + dy * far,
      sz = z + dz * far,
      ss = size * (0.7 + 2.8 * a),
      sa = (1 - a) * Math.min(1, a * 6);
    smoke.add(sx, sy, sz, ss, 0.9, 0.93, 0.96, 0.85 * sa);
    // (and the light it catches, so it shows as grey smoke against space as well as dark over the hull)
    sp.add(sx, sy, sz, ss, 0.5, 0.47, 0.44, 0.16 * sa);
  }
}

// A ship's wear: where it starts, where it ends and how long it takes. `roll` gives numbers from 0 to 1 (the battle's own).
export function rollWear(roll, opening = false) {
  const r = roll(),
    most = r < BURNING ? 1 : r < BURNING + UNHURT ? SCRATCHED * roll() : WORN[0] + (WORN[1] - WORN[0]) * roll(),
    over = OVER[0] + (OVER[1] - OVER[0]) * roll(),
    from = opening ? most * FRESH * roll() : 0;
  return [+from.toFixed(3), +most.toFixed(3), Math.round(over)];
}

// How worn a ship is now, from 0 (none) to 1 (burning all over).
export function wearOf(u, time) {
  const w = u.sfWear;
  if (!w) return 0;
  const k = Math.min(1, Math.max(0, (time - (u.sfSince || 0)) / w[2])),
    now = w[0] + (w[1] - w[0]) * k;
  if (u.sfDoom) return Math.max(now, Math.min(1, 1 - ((u.sfDoom.at - time) / u.sfDoom.burn) * (1 - CRIPPLED)));
  return u.sfCrippled ? Math.max(now, CRIPPLED) : now;
}

// A number from 0 to 1 that is always the same for a and b.
export function share(a, b) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// How much of a mesh's surface lies up to the end of each of its triangles.
const areas = new WeakMap();
function areaOf(mesh) {
  let A = areas.get(mesh);
  if (A) return A;
  const T = mesh.T,
    n = T.length / 9;
  A = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 9,
      ax = T[o + 3] - T[o],
      ay = T[o + 4] - T[o + 1],
      az = T[o + 5] - T[o + 2],
      bx = T[o + 6] - T[o],
      by = T[o + 7] - T[o + 1],
      bz = T[o + 8] - T[o + 2];
    sum += Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
    A[i] = sum;
  }
  areas.set(mesh, A);
  return A;
}

// `n` places on a mesh, always the same for the same id: x, y, z of each, in the model's own space. With `normals` (n * 3
// numbers) the way each one's triangle faces goes there too (either way out: flame turns it outwards).
export function hullPlaces(mesh, id, n, normals = null) {
  const A = areaOf(mesh),
    T = mesh.T,
    out = new Float32Array(n * 3),
    all = A[A.length - 1];
  if (!(all > 0)) return null;
  for (let i = 0; i < n; i++) {
    const want = share(id, i * 3) * all;
    let lo = 0,
      hi = A.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (A[mid] < want) lo = mid + 1;
      else hi = mid;
    }
    let a = share(id, i * 3 + 1),
      b = share(id, i * 3 + 2);
    if (a + b > 1) {
      a = 1 - a;
      b = 1 - b;
    }
    const o = lo * 9;
    for (let k = 0; k < 3; k++) out[i * 3 + k] = T[o + k] + (T[o + 3 + k] - T[o + k]) * a + (T[o + 6 + k] - T[o + k]) * b;
    if (normals) {
      const ax = T[o + 3] - T[o], ay = T[o + 4] - T[o + 1], az = T[o + 5] - T[o + 2],
        bx = T[o + 6] - T[o], by = T[o + 7] - T[o + 1], bz = T[o + 8] - T[o + 2],
        cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx,
        l = Math.hypot(cx, cy, cz) || 1;
      normals[i * 3] = cx / l;
      normals[i * 3 + 1] = cy / l;
      normals[i * 3 + 2] = cz / l;
    }
  }
  return out;
}

// Where a ship was struck in a scene (sfScar: x, y, z in the model's space, when, and a number to lay its fires out by):
// fires on the hull round that point, the nearest first, spreading over the hull from there as time goes on, and now
// and then a blast at their edge. The places are on the ship's own solid mesh, so it is the same for any model.
const SCAR_FIRES = 24, // the most fires round one place
  SCAR_FROM = 0.1, // how far they reach at first (a share of the ship's half length)
  SCAR_SPREAD = 0.025, // how much further each second
  SCAR_MOST = 0.8; // and at most
function drawScars(u, time, now, dt, sp, eye, R) {
  const S = u.sfScar,
    mesh = (u.rawModel && solidOf(u.rawModel)) || u.coll,
    e = u.obj?.matrix?.elements,
    A = u.hitA || 100;
  if (!e || !mesh) return;
  const far = Math.hypot(u.x - eye.x, u.y - eye.y, u.z - eye.z),
    base = Math.max(7, Math.min(84, A * 0.033)),
    least = far * PX * LEAST_PX;
  if (base * 2 < least) return;
  const k = 1 / (u.scale || 1);
  for (let s = 0; s + 4 < S.length; s += 5) {
    const key = S.slice(s, s + 5).join(',');
    let F = u.sfScarFires?.[key];
    if (!F) {
      const N = new Float32Array(1200),
        all = hullPlaces(mesh, S[s + 4] * 31 + s, 400, N);
      if (!all) continue;
      const near = [];
      for (let i = 0; i < 400; i++) near.push([Math.hypot(all[i * 3] - S[s], all[i * 3 + 1] - S[s + 1], all[i * 3 + 2] - S[s + 2]), all[i * 3], all[i * 3 + 1], all[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]);
      near.sort((a, b) => a[0] - b[0]);
      F = (u.sfScarFires ||= {})[key] = near.slice(0, SCAR_FIRES);
    }
    const reach = Math.min(SCAR_MOST, SCAR_FROM + SCAR_SPREAD * Math.max(0, time - S[s + 3])) * A * k;
    for (let i = 0; i < F.length; i++) {
      const [d, x0, y0, z0, m0, m1, m2] = F[i];
      if (i > 2 && d > reach) break;
      const x = e[0] * x0 + e[4] * y0 + e[8] * z0 + e[12],
        y = e[1] * x0 + e[5] * y0 + e[9] * z0 + e[13],
        z = e[2] * x0 + e[6] * y0 + e[10] * z0 + e[14],
        p = share(S[s + 4], 2000 + i),
        size = base * (1.4 - 0.7 * (i / F.length)) * (0.7 + 0.6 * p),
        flick = 0.72 + 0.18 * Math.sin(now * (7 + 5 * p) + p * 40) + 0.1 * Math.sin(now * (17 + 9 * p) + p * 90);
      if (size < least) continue;
      flame(u, x, y, z, size * 1.3, flick, p, now, size / Math.max(1e-6, far * PX), sp, R.wearSmoke, e, m0, m1, m2);
      // (blasts where the fire is spreading)
      if (dt > 0 && far < BLAST_REACH && d > reach * 0.6 && Math.random() < dt * 0.35) R.explosion(x, y, z, size * (0.8 + Math.random()));
    }
  }
}

// Draws ship u's fires. `time` is the battle's clock (the host's, on a joined page), `now` the page's own, which the
// flames flicker by. `sp` is the glow batch, `eye` the camera's place, R the renderer (its sparks and blasts).
export function drawWear(u, time, now, dt, sp, eye, R) {
  const solid = (u.rawModel && solidOf(u.rawModel)) || u.coll;
  if (!solid || u.hyper) return;
  if (u.sfScar) drawScars(u, time, now, dt, sp, eye, R);
  const wear = wearOf(u, time);
  if (wear <= 0) return;
  let F = u.sfFires;
  if (F === undefined) {
    const n = Math.max(FIRES[0], Math.min(FIRES[1], Math.round((u.hitA || 100) / FIRE_PER)));
    u.sfFireWays = new Float32Array(n * 3);
    // (on the model's own surface, not the collision shape, which can stand off the hull across its gaps)
    F = u.sfFires = hullPlaces(solid, u.id, n, u.sfFireWays);
  }
  if (!F) return;
  const W = u.sfFireWays;
  const e = u.obj.matrix.elements,
    n = F.length / 3,
    lit = wear * n,
    far = Math.hypot(u.x - eye.x, u.y - eye.y, u.z - eye.z),
    base = Math.max(6, Math.min(90, (u.hitA || 100) * 0.039)),
    least = far * PX * LEAST_PX;
  if (base * 1.6 < least) return;
  for (let i = 0; i < n && i < lit; i++) {
    const x0 = F[i * 3],
      y0 = F[i * 3 + 1],
      z0 = F[i * 3 + 2],
      x = e[0] * x0 + e[4] * y0 + e[8] * z0 + e[12],
      y = e[1] * x0 + e[5] * y0 + e[9] * z0 + e[13],
      z = e[2] * x0 + e[6] * y0 + e[10] * z0 + e[14],
      p = share(u.id, 1000 + i),
      // (a fire starts small, and flickers out of step with the others)
      size = base * (0.5 + 0.9 * p) * Math.min(1, lit - i + 0.25),
      flick = 0.72 + 0.18 * Math.sin(now * (7 + 5 * p) + p * 40) + 0.1 * Math.sin(now * (17 + 9 * p) + p * 90);
    if (size < least) continue;
    flame(u, x, y, z, size * 1.25, flick, p, now, size / Math.max(1e-6, far * PX), sp, R.wearSmoke, e, W[i * 3], W[i * 3 + 1], W[i * 3 + 2]);
    if (dt > 0 && far < SPARKS && Math.random() < dt * 3)
      R.spawnParticle(x, y, z, (Math.random() - 0.5) * size, (Math.random() - 0.5) * size, (Math.random() - 0.2) * size, size * 0.12, 0, 0.5 + Math.random() * 0.7, 1, 0.55, 0.2, 0.8);
  }
  // Now and then a patch of a worn hull blows out, more often the more worn it is.
  if (dt > 0 && far < BLAST_REACH && !u.sfDoom && Math.random() < (dt / BLAST_EVERY) * wear * wear) {
    const i = Math.floor(Math.random() * Math.max(1, Math.min(n, lit))) * 3;
    R.explosion(e[0] * F[i] + e[4] * F[i + 1] + e[8] * F[i + 2] + e[12], e[1] * F[i] + e[5] * F[i + 1] + e[9] * F[i + 2] + e[13], e[2] * F[i] + e[6] * F[i + 1] + e[10] * F[i + 2] + e[14], base * (0.8 + Math.random()));
  }
}
