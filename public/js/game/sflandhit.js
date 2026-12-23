// Craft against the ground of a land map and all that stands on it (sfland.js, sflandthings.js, the raid's own
// buildings): solid as they are drawn, with no cushion of air over them. A craft is tried by the points of its own hull
// that reach furthest (nose, tail, wingtips, top and belly), each along the whole way it came this step, so a wingtip
// catches on a spire and nothing is passed through however fast. What a crash does is sfcrash.js's, but at the speed it
// counts as deadly here (LAND.deadly).
import { getModelData } from '../model.js';
import { solidOf } from './collmesh.js';
import { crash, deadlySpeed } from './sfcrash.js';
import { sfCraftFlight } from './sfdefs.js';

const shapes = new WeakMap();
// The way each point is looked for, in a model's own space (nose down -y, wings along x).
const WAYS = [
  [0, -1, 0],
  [0, 1, 0],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
  [1, 0, 0.8],
  [-1, 0, 0.8],
  [1, 0, -0.8],
  [-1, 0, -0.8]
];
// The points of craft `u`'s hull, in its model's space, and how far the furthest is.
export function hullPoints(u) {
  const data = getModelData(u.type.str('Space_Model_Name')),
    known = data && shapes.get(data);
  if (known) return known;
  const mesh = data && solidOf(data),
    out = [];
  if (mesh) {
    const T = mesh.T;
    for (const [x, y, z] of WAYS) {
      let best = -Infinity,
        at = 0;
      for (let i = 0; i < T.length; i += 3) {
        const d = T[i] * x + T[i + 1] * y + T[i + 2] * z;
        if (d > best) {
          best = d;
          at = i;
        }
      }
      const p = [T[at], T[at + 1], T[at + 2]];
      if (!out.some(q => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 0.05 * Math.hypot(...p))) out.push(p);
    }
    // (and half way out along each wing, for what is thinner than the wing is long)
    for (const p of out.slice()) if (Math.abs(p[0]) > Math.abs(p[1])) out.push(p.map(v => v / 2));
  } else out.push([0, -6, 0], [0, 6, 0], [6, 0, 0], [-6, 0, 0]);
  const shape = { points: out, reach: Math.max(...out.map(p => Math.hypot(...p))) };
  if (data) shapes.set(data, shape);
  return shape;
}

const P = new Float64Array(3 * 32),
  _n = { x: 0, y: 0, z: 1 },
  _m = { x: 0, y: 0, z: 1 };
// The points' places round the craft's middle, turned as it is flying (as sfworld.js meshStepNormal turns a hull).
function turned(shape, k, heading, pitch, roll) {
  const cr = Math.cos(roll),
    sr = Math.sin(roll),
    cp = Math.cos(pitch),
    sp = Math.sin(pitch),
    a = heading + Math.PI / 2,
    c = Math.cos(a),
    s = Math.sin(a);
  shape.points.forEach(([x, y, z], i) => {
    const x2 = (x * cr + z * sr) * k,
      z2 = -x * sr + z * cr,
      y3 = (y * cp + z2 * sp) * k,
      z3 = (-y * sp + z2 * cp) * k;
    P[i * 3] = x2 * c - y3 * s;
    P[i * 3 + 1] = x2 * s + y3 * c;
    P[i * 3 + 2] = z3;
  });
}

// The first thing met from a to b: the ground, what stands on it, or one of the raid's buildings.
function solidHit(world, near, ax, ay, az, bx, by, bz, o) {
  let best = world.sfLand.hit(ax, ay, az, bx, by, bz, o);
  _dome = false;
  const s = world.sfLand.domeHit(ax, ay, az, bx, by, bz, _m);
  if (s >= 0 && (best < 0 || s < best)) {
    best = s;
    _dome = true;
    Object.assign(o, _m);
  }
  for (const u of near) {
    const t = world.meshStepNormal(u, ax, ay, az, bx, by, bz, _m);
    if (t >= 0 && (best < 0 || t < best)) {
      best = t;
      _dome = false;
      Object.assign(o, _m);
    }
  }
  return best;
}

const NONE = [];
let _dome = false; // whether solidHit's was the base's shield
export const contact = { dome: false, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 1, into: 0 };
// Craft `u` moves from (x0, y0, z0) to (x1, y1, z1) this step and is then turned as given. Whether it meets anything
// solid on the way: `contact` then has where it is left, just off the surface and carried on along it, the way that
// faces, how squarely it flew into it (0 to 1), and whether it was a base's shield (`dome`).
export function landContact(world, u, x0, y0, z0, x1, y1, z1, heading, pitch, roll) {
  const land = world.sfLand,
    shape = hullPoints(u),
    k = u.scale || 1,
    n = shape.points.length,
    step = Math.hypot(x1 - x0, y1 - y0, z1 - z0),
    room = shape.reach * k + step + 2,
    raid = land.raid || NONE;
  let near = NONE;
  for (const b of raid) if (!b.dead && Math.hypot(b.x - x1, b.y - y1, (b.z || 0) - z1) < room + Math.max(b.hitRadius || 0, b.visualRadius || 0, b.hitA || 0, b.hitB || 0) + 60) near = near === NONE ? [b] : [...near, b];
  if (near === NONE && !land.near(x1, y1, z1, room)) return false;
  turned(shape, k, heading, pitch, roll);
  const gx = (x1 - x0) / (step || 1),
    gy = (y1 - y0) / (step || 1),
    gz = (z1 - z0) / (step || 1);
  let met = false;
  contact.into = 0;
  contact.dome = false;
  const meet = () => {
    const into = Math.max(0, -(gx * _n.x + gy * _n.y + gz * _n.z));
    if (!met || into > contact.into) {
      contact.nx = _n.x;
      contact.ny = _n.y;
      contact.nz = _n.z;
      contact.into = Math.min(1, into);
    }
    met = true;
  };
  for (let round = 0; round < 3; round++) {
    let onDome = false,
      first = 2,
      fx = 0,
      fy = 0,
      fz = 1;
    for (let i = 0; i < n; i++) {
      const px = P[i * 3],
        py = P[i * 3 + 1],
        pz = P[i * 3 + 2],
        t = solidHit(world, near, x0 + px, y0 + py, z0 + pz, x1 + px, y1 + py, z1 + pz, _n);
      if (t >= 0 && t < first) {
        first = t;
        fx = _n.x;
        fy = _n.y;
        fz = _n.z;
        onDome = _dome;
      }
    }
    if (first > 1) break;
    if (onDome) contact.dome = true;
    _n.x = fx;
    _n.y = fy;
    _n.z = fz;
    meet();
    // on from where it met it, along the surface
    const rx = (x1 - x0) * (1 - first),
      ry = (y1 - y0) * (1 - first),
      rz = (z1 - z0) * (1 - first),
      inward = Math.min(0, rx * fx + ry * fy + rz * fz);
    x1 = x0 + (x1 - x0) * first + (rx - fx * inward) * 0.9 + fx * 0.15;
    y1 = y0 + (y1 - y0) * first + (ry - fy * inward) * 0.9 + fy * 0.15;
    z1 = z0 + (z1 - z0) * first + (rz - fz * inward) * 0.9 + fz * 0.15;
  }
  // (anything it has turned into: from its middle out to each point)
  let up = 0;
  for (let i = 0; i < n; i++) {
    const px = P[i * 3],
      py = P[i * 3 + 1],
      pz = P[i * 3 + 2];
    up = Math.max(up, land.surfaceAt(x1 + px, y1 + py) - z1 - pz);
    let t = land.things ? land.things.hit(x1, y1, z1, x1 + px, y1 + py, z1 + pz, _n) : -1;
    for (const b of near) {
      const q = world.meshStepNormal(b, x1, y1, z1, x1 + px, y1 + py, z1 + pz, _m);
      if (q >= 0 && (t < 0 || q < t)) {
        t = q;
        Object.assign(_n, _m);
      }
    }
    const s = land.domeHit(x1, y1, z1, x1 + px, y1 + py, z1 + pz, _m);
    if (s >= 0 && (t < 0 || s < t)) {
      t = s;
      contact.dome = true;
      Object.assign(_n, _m);
    }
    if (t < 0) continue;
    const deep = (1 - t) * Math.max(0, -(px * _n.x + py * _n.y + pz * _n.z)) + 0.1;
    meet();
    x1 += _n.x * deep;
    y1 += _n.y * deep;
    z1 += _n.z * deep;
  }
  if (up > 0) {
    if (!met) {
      land.normalAt(x1, y1, _n);
      meet();
    }
    z1 += up + 0.05;
  }
  contact.x = x1;
  contact.y = y1;
  contact.z = z1;
  return met;
}

// Craft `u` has flown into the land at `speed` (into the surface, not along it).
export function landCrash(world, u, speed) {
  // (a base's shield destroys whatever flies into it, however it meets it)
  if (contact.dome) {
    if (u.fstate) u.fstate.crashSafeUntil = 0;
    return crash(world, u, deadlySpeed(u) * 2);
  }
  const top = (u.maxSpeed || 0) * sfCraftFlight(u.type).pace,
    deadly = Math.max(1, top * world.sfLand.opts.deadly);
  return crash(world, u, (speed * deadlySpeed(u)) / deadly);
}

// An AI craft's step against the land: as a pilot's (sfflight.js), left off the surface and turned along it. Whether it
// met anything.
export function landStep(world, u) {
  if (!landContact(world, u, u.l1x, u.l1y, u.l1z || 0, u.x, u.y, u.z || 0, u.heading, u.pitch || 0, u.roll || 0)) return false;
  const { nx, ny, nz, into } = contact,
    speed = u.speed || 0,
    cp = Math.cos(u.pitch || 0),
    fx = Math.cos(u.heading) * cp,
    fy = Math.sin(u.heading) * cp,
    fz = Math.sin(u.pitch || 0),
    inward = Math.min(0, fx * nx + fy * ny + fz * nz),
    gx = fx - nx * inward + nx * 0.2,
    gy = fy - ny * inward + ny * 0.2,
    gz = fz - nz * inward + nz * 0.2,
    l = Math.hypot(gx, gy, gz);
  u.x = contact.x;
  u.y = contact.y;
  u.z = contact.z;
  if (l > 1e-4) {
    u.heading = Math.atan2(gy, gx);
    u.pitch = Math.asin(Math.max(-1, Math.min(1, gz / l)));
  }
  u.speed = into < 0.35 ? speed * (0.98 - into * 0.14) : Math.max(24, Math.min(speed, (u.maxSpeed || speed) * (0.45 - into * 0.24)));
  if (landCrash(world, u, speed * into)) world.aiCrashes = (world.aiCrashes || 0) + 1;
  return true;
}
