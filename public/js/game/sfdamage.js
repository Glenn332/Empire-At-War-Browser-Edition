// The wear of a Fleet Battle's ships: every ship of the fleets takes on battle damage the longer it is in the battle, most
// of them some, about one in ten until it burns all over. The battle only gives a ship its wear when it comes in
// (rollWear, sent to joined pages with its other marks); the rest is worked out from that and the battle's clock, and
// is drawing only, so every page shows the same ship burning in the same places.
//
// The fires sit on the ship's own hull: places on the triangles shots are tested against (collmesh.js), larger triangles
// more often, the same ones for a ship every time. They are drawn with the glow batch render.js already has.

import { solidOf } from './collmesh.js';

const BURNING = 0.1; // the share of ships that end up burning all over
const WORN = [0.2, 0.6]; // how worn the others end up (the least and most)
const OVER = [240, 600]; // how long (s) a ship takes to get there
const FRESH = 0.35; // the opening ships come in with up to this much of their wear, from the fighting before
const CRIPPLED = 0.85; // the least wear of a ship that has lost a scene
const FIRES = [8, 60]; // a ship's places for fires, by its size
const FIRE_PER = 25; // one for each so many units of its half length
const PX = 0.00075; // a pixel, about this many units per unit of distance (42 degree view, ~1000 px high)
const LEAST_PX = 0.7; // a fire smaller than this on screen is not drawn
const SPARKS = 3500; // how near (units) a fire throws sparks
const BLAST_EVERY = 16; // a ship worn right through blows out a patch of hull about this often (s)
const BLAST_REACH = 14000; // how far off that is drawn

// A ship's wear: where it starts, where it ends and how long it takes. `roll` gives numbers from 0 to 1 (the battle's own).
export function rollWear(roll, opening = false) {
  const most = roll() < BURNING ? 1 : WORN[0] + (WORN[1] - WORN[0]) * roll(),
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

// `n` places on a mesh, always the same for the same id: x, y, z of each, in the model's own space.
export function hullPlaces(mesh, id, n) {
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
    base = Math.max(12, Math.min(140, A * 0.055)),
    least = far * PX * LEAST_PX;
  if (base * 2 < least) return;
  const k = 1 / (u.scale || 1);
  for (let s = 0; s + 4 < S.length; s += 5) {
    const key = S.slice(s, s + 5).join(',');
    let F = u.sfScarFires?.[key];
    if (!F) {
      const all = hullPlaces(mesh, S[s + 4] * 31 + s, 400);
      if (!all) continue;
      const near = [];
      for (let i = 0; i < 400; i++) near.push([Math.hypot(all[i * 3] - S[s], all[i * 3 + 1] - S[s + 1], all[i * 3 + 2] - S[s + 2]), all[i * 3], all[i * 3 + 1], all[i * 3 + 2]]);
      near.sort((a, b) => a[0] - b[0]);
      F = (u.sfScarFires ||= {})[key] = near.slice(0, SCAR_FIRES);
    }
    const reach = Math.min(SCAR_MOST, SCAR_FROM + SCAR_SPREAD * Math.max(0, time - S[s + 3])) * A * k;
    for (let i = 0; i < F.length; i++) {
      const [d, x0, y0, z0] = F[i];
      if (i > 2 && d > reach) break;
      const x = e[0] * x0 + e[4] * y0 + e[8] * z0 + e[12],
        y = e[1] * x0 + e[5] * y0 + e[9] * z0 + e[13],
        z = e[2] * x0 + e[6] * y0 + e[10] * z0 + e[14],
        p = share(S[s + 4], 2000 + i),
        size = base * (1.4 - 0.7 * (i / F.length)) * (0.7 + 0.6 * p),
        flick = 0.72 + 0.18 * Math.sin(now * (7 + 5 * p) + p * 40) + 0.1 * Math.sin(now * (17 + 9 * p) + p * 90);
      if (size < least) continue;
      sp.add(x, y, z, size * 2.6 * flick, 1, 0.3, 0.05, 0.14 * flick);
      sp.add(x, y, z, size * 1.6 * flick, 1, 0.36, 0.08, 0.6 * flick);
      sp.add(x, y, z, size * 0.65 * flick, 1, 0.8, 0.45, 0.8 * flick);
      // (blasts where the fire is spreading)
      if (dt > 0 && far < BLAST_REACH && d > reach * 0.6 && Math.random() < dt * 0.35) R.explosion(x, y, z, size * (0.8 + Math.random()));
    }
  }
}

// Draws ship u's fires. `time` is the battle's clock (the host's, on a joined page), `now` the page's own, which the
// flames flicker by. `sp` is the glow batch, `eye` the camera's place, R the renderer (its sparks and blasts).
export function drawWear(u, time, now, dt, sp, eye, R) {
  if (!u.coll || u.hyper) return;
  if (u.sfScar) drawScars(u, time, now, dt, sp, eye, R);
  const wear = wearOf(u, time);
  if (wear <= 0) return;
  let F = u.sfFires;
  if (F === undefined) {
    const n = Math.max(FIRES[0], Math.min(FIRES[1], Math.round((u.hitA || 100) / FIRE_PER)));
    F = u.sfFires = hullPlaces(u.coll, u.id, n);
  }
  if (!F) return;
  const e = u.obj.matrix.elements,
    n = F.length / 3,
    lit = wear * n,
    far = Math.hypot(u.x - eye.x, u.y - eye.y, u.z - eye.z),
    base = Math.max(10, Math.min(150, (u.hitA || 100) * 0.065)),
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
    // (a wide, faint glow round the fire, the flames, and their white-hot heart)
    sp.add(x, y, z, size * 3.2 * flick, 1, 0.3, 0.05, 0.18 * flick);
    sp.add(x, y, z, size * 1.5 * flick, 1, 0.36, 0.08, 0.55 * flick);
    sp.add(x, y, z, size * 0.6 * flick, 1, 0.78, 0.4, 0.75 * flick);
    if (dt > 0 && far < SPARKS && Math.random() < dt * 3)
      R.spawnParticle(x, y, z, (Math.random() - 0.5) * size, (Math.random() - 0.5) * size, (Math.random() - 0.2) * size, size * 0.12, 0, 0.5 + Math.random() * 0.7, 1, 0.55, 0.2, 0.8);
  }
  // Now and then a patch of a worn hull blows out, more often the more worn it is.
  if (dt > 0 && far < BLAST_REACH && !u.sfDoom && Math.random() < (dt / BLAST_EVERY) * wear * wear) {
    const i = Math.floor(Math.random() * Math.max(1, Math.min(n, lit))) * 3;
    R.explosion(e[0] * F[i] + e[4] * F[i + 1] + e[8] * F[i + 2] + e[12], e[1] * F[i] + e[5] * F[i + 1] + e[9] * F[i + 2] + e[13], e[2] * F[i] + e[6] * F[i + 1] + e[10] * F[i + 2] + e[14], base * (0.8 + Math.random()));
  }
}
