// Where a starfighter's engines are, read from its model: the points the Starfighter modes draw a craft's engine
// plumes and afterburner flares at (render.js, through engineNozzlesForUnit in sfdefs.js). Points are in the
// craft's own frame before its scale: x forward, y to its left, z up (as Unit.localOf).
//
// A model's engines are the first of these it has, leaving out effects the game's files do not have:
// 1. Engine particle proxies (named for an engine, or "pe_"), placed as the original game places their particles.
//    An effect hung on a bone whose parent carries a small mesh (the base game's hidden "engines" card) is emitted
//    from that mesh's corners, so each corner is an engine. Any other is one engine at its bone. A proxy on a bone
//    hidden at rest belongs to the S-foils-closed pose (the X-wing's second engine card).
// 2. A hidden mesh named for the engines: its corners.
// 3. Glow meshes (additive, shown). Both mods light their engines this way and have no engine proxies. Each
//    separate piece of glow is an engine, and pieces that touch are one. In a mesh not named for the engines
//    ("Lights", "LM", "hull"), glow facing forward or to the side is a running light, and a piece larger than a third
//    of the craft is a lit panel or sail, so neither counts (mergePieces).
// A model with none of these gives no points; the caller then uses its craft class's pattern, set on the back of the
// hull (rearOf).

const MAX_EMITTER_VERTS = 64;
const ENGINE_NAME = /engine|thrust|exhaust/i;
// Engine effects whose names do not say so in full: IG-2000's, the only effect its model has, and "P_Eng_XG1" and the like.
const OTHER_ENGINE_EFFECTS = /^p_ig2000(\.alo)?$|(^|_)eng(_|\d|$)/i;
// Engine effects that fill a bar along the x of their bone, not one place (Slave I's): [half its length, y, z].
const BAR_EFFECTS = { p_slaveenginebar: [4.25, 0.25, 0.25] };
const BAR_POINTS = 5;
const NOT_GLOW = /muzzle|flash|shield|blast|collision|damage/i;

// Rest-pose bone matrices of ALO model data, 3x4 row-major.
function boneMatrices(data) {
  const out = [];
  const world = i => {
    if (out[i]) return out[i];
    const b = data.bones[i],
      m = b.matrix || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    if (b.parent < 0 || b.parent === i) return (out[i] = m);
    const p = world(b.parent),
      r = new Array(12);
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) r[row * 4 + col] = p[row * 4] * m[col] + p[row * 4 + 1] * m[4 + col] + p[row * 4 + 2] * m[8 + col];
      r[row * 4 + 3] = p[row * 4] * m[3] + p[row * 4 + 1] * m[7] + p[row * 4 + 2] * m[11] + p[row * 4 + 3];
    }
    return (out[i] = r);
  };
  for (let i = 0; i < data.bones.length; i++) world(i);
  return out;
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

// A model point in the craft's frame: forward is the model's -y, left its +x.
const toCraft = (m, x, y, z) => ({
  x: -(m[4] * x + m[5] * y + m[6] * z + m[7]),
  y: m[0] * x + m[1] * y + m[2] * z + m[3],
  z: m[8] * x + m[9] * y + m[10] * z + m[11]
});

// Every vertex of `mesh` in the craft's frame, with its normal, and its triangles. A skinned vertex follows its bone.
function meshVerts(mesh, W) {
  const out = [];
  for (const sub of mesh.subs) {
    const g = sub.geometry;
    if (!g?.vertices?.pos || !g.nVerts) continue;
    const P = g.vertices.pos,
      N = g.vertices.nrm,
      S = g.vertices.skinIndex && g.boneMap ? g.vertices.skinIndex : null,
      base = out.length;
    for (let i = 0; i < g.nVerts; i++) {
      const bone = S ? g.boneMap[S[i * 4]] : mesh.bone,
        m = W[bone] || IDENTITY;
      const p = toCraft(m, P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
      p.bone = W[bone] ? bone : -1;
      if (N) {
        const nx = N[i * 3],
          ny = N[i * 3 + 1],
          nz = N[i * 3 + 2];
        p.nx = -(m[4] * nx + m[5] * ny + m[6] * nz);
        p.ny = m[0] * nx + m[1] * ny + m[2] * nz;
        p.nz = m[8] * nx + m[9] * ny + m[10] * nz;
      }
      out.push(p);
    }
    const I = g.indices;
    if (I) for (let t = 0; t + 2 < I.length; t += 3) (out.tris ||= []).push(base + I[t], base + I[t + 1], base + I[t + 2]);
  }
  return out;
}

// The distinct points of a list, closer than `tol` taken as one.
function distinct(points, tol) {
  const out = [];
  for (const p of points) if (!out.some(q => Math.abs(q.x - p.x) <= tol && Math.abs(q.y - p.y) <= tol && Math.abs(q.z - p.z) <= tol)) out.push({ ...p });
  return out;
}

// The connected pieces of a mesh's triangles, each with its centre, extent and mean normal.
function pieces(verts) {
  const n = verts.length,
    parent = new Int32Array(n).map((_, i) => i);
  const find = i => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const T = verts.tris || [];
  for (let t = 0; t < T.length; t += 3) {
    const a = find(T[t]);
    parent[find(T[t + 1])] = a;
    parent[find(T[t + 2])] = a;
  }
  const by = new Map();
  for (let i = 0; i < n; i++) {
    const v = verts[i],
      k = find(i);
    let p = by.get(k);
    if (!p) by.set(k, (p = { n: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, verts: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }));
    p.n++;
    p.verts.push(v);
    p.x += v.x;
    p.y += v.y;
    p.z += v.z;
    p.nx += v.nx || 0;
    p.ny += v.ny || 0;
    p.nz += v.nz || 0;
    [v.x, v.y, v.z].forEach((c, j) => {
      p.min[j] = Math.min(p.min[j], c);
      p.max[j] = Math.max(p.max[j], c);
    });
  }
  return [...by.values()].map(p => ({
    n: p.n,
    bone: p.verts[0].bone,
    verts: p.verts,
    x: p.x / p.n,
    y: p.y / p.n,
    z: p.z / p.n,
    nx: p.nx / p.n,
    ny: p.ny / p.n,
    nz: p.nz / p.n,
    min: p.min,
    max: p.max,
    size: Math.max(p.max[0] - p.min[0], p.max[1] - p.min[1], p.max[2] - p.min[2])
  }));
}

// Pieces of glow that touch (their boxes meet, give or take 0.4% of the craft) are one engine: a nozzle's rim and
// disc, or the two sides of one card. Engine meshes on different bones are different engines, as they move apart (the
// Remake X-wing's four, one on the end of each S-foil, overlap at rest); each of those is at the middle of its glow. The engine is at the middle of them across the craft, at their back face.
// Unless it is in a mesh named for the engines, glow that faces anywhere but back is a light, not an engine. A closed
// shape of glow faces every way, so it counts.
function mergePieces(list, craft, hull) {
  const gap = craft * 0.004,
    parent = list.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const apart = new Set();
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      if (![0, 1, 2].every(k => list[i].min[k] <= list[j].max[k] + gap && list[j].min[k] <= list[i].max[k] + gap)) continue;
      if (list[i].named && list[j].named && list[i].bone !== list[j].bone) apart.add(list[i]).add(list[j]);
      else parent[find(j)] = find(i);
    }
  const groups = new Map();
  list.forEach((p, i) => {
    const k = find(i);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  });
  const out = [];
  for (const g of groups.values()) {
    const n = g.reduce((t, p) => t + p.n, 0),
      mean = key => g.reduce((t, p) => t + p[key] * p.n, 0) / n,
      nx = mean('nx'),
      side = Math.hypot(mean('ny'), mean('nz'));
    if (!g.some(p => p.named) && Math.hypot(nx, side) >= 0.3 && !(nx <= -0.3 && -nx >= side)) continue;
    const bone = g.reduce((a, p) => (p.n > a.n ? p : a)).bone;
    const lo = k => Math.min(...g.map(p => p.min[k])),
      hi = k => Math.max(...g.map(p => p.max[k])),
      wide = hi(1) - lo(1),
      tall = hi(2) - lo(2),
      long = Math.max(wide, tall),
      ratio = long / Math.max(Math.min(wide, tall), long * 0.02);
    if (!(ratio >= (long >= craft * 0.25 ? 4.5 : 6))) {
      // (glow that sticks out behind the hull, as a card kept apart from another on its own bone does, is the engine's
      // flame: the engine is at its middle)
      const y = mean('y'),
        z = mean('z'),
        out_ = g.some(p => apart.has(p)) || (hull && lo(0) < rearOf(hull, y, z) - craft * 0.06);
      out.push({ x: out_ ? (lo(0) + hi(0)) / 2 : lo(0), y, z, bone });
      continue;
    }
    // A bar of glow, six or more times as long as it is deep (the Millennium Falcon's), or four and a half when it is
    // a quarter as long as the craft (Slave I's in Thrawn's Revenge), is a row of engines along it, each at the back of the bar there (the bar may curve).
    const along = wide >= tall ? 'y' : 'z',
      from = along === 'y' ? lo(1) : lo(2),
      verts = g.flatMap(p => p.verts).sort((a, b) => a[along] - b[along]),
      count = Math.min(BAR_POINTS, Math.round(ratio));
    for (let i = 0; i < count; i++) {
      const at = from + ((i + 0.5) / count) * long,
        point = { x: backAlong(verts, along, at), y: (lo(1) + hi(1)) / 2, z: (lo(2) + hi(2)) / 2, bone };
      point[along] = at;
      out.push(point);
    }
  }
  return out;
}

// The back of a bar at `at` along it, between its rearmost vertices either side. `verts` are in order along it.
function backAlong(verts, along, at) {
  const tol = 1e-3 * (verts[verts.length - 1][along] - verts[0][along]);
  const back = v => verts.reduce((x, q) => (Math.abs(q[along] - v[along]) <= tol ? Math.min(x, q.x) : x), v.x);
  let i = verts.findIndex(v => v[along] >= at);
  if (i < 0) i = verts.length - 1;
  const b = verts[i],
    a = verts[Math.max(0, i - 1)],
    span = b[along] - a[along];
  return span > 0 ? back(a) + ((back(b) - back(a)) * (at - a[along])) / span : back(b);
}

const additive = mesh => mesh.subs.some(s => /additive/i.test(s.material?.shader || ''));

// The craft's extent and the points of its hull (its shown, solid meshes; at most a few thousand of them), for
// finding the back of the hull (rearOf).
const HULL_POINTS = 4000;
function hullOf(data, W) {
  let pts = [];
  for (const mesh of data.meshes) {
    if (mesh.hidden || mesh.collision || additive(mesh) || NOT_GLOW.test(mesh.name)) continue;
    for (const v of meshVerts(mesh, W)) pts.push(v);
  }
  if (!pts.length) return null;
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (const p of pts)
    [p.x, p.y, p.z].forEach((c, j) => {
      min[j] = Math.min(min[j], c);
      max[j] = Math.max(max[j], c);
    });
  const step = Math.ceil(pts.length / HULL_POINTS);
  if (step > 1) pts = pts.filter((_, i) => i % step === 0);
  return { min, max, pts, size: Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]), memo: new Map() };
}

// Each point's place in its bone's rest frame (`local`, model axes), so it can follow the bone as the model animates
// (livePoints). A point on no bone, or on a bone that flattens it, keeps only its rest place.
function boneLocal(points, W) {
  for (const p of points) {
    const m = p.bone >= 0 ? W[p.bone] : null;
    if (!m) continue;
    const [a, b, c, , d, e, f, , g, h, i] = m,
      A = e * i - f * h,
      B = f * g - d * i,
      C = d * h - e * g,
      det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-9) continue;
    // (the model point: forward is the model's -y, left its +x; see toCraft)
    const x = p.y - m[3],
      y = -p.x - m[7],
      z = p.z - m[11];
    p.local = [
      (A * x + (c * h - b * i) * y + (b * f - c * e) * z) / det,
      (B * x + (a * i - c * g) * y + (c * d - a * f) * z) / det,
      (C * x + (b * g - a * h) * y + (a * e - b * d) * z) / det
    ];
  }
  return points;
}

// `points` (a set's `open`) where model instance `inst` has them now, in the craft's frame: each point with a bone
// follows that bone's current pose up to the model's root (the S-foils as they open and close); the others stay put.
export function livePoints(points, inst) {
  const bones = inst?.bones;
  if (!bones?.length) return points;
  return points.map(p => {
    let o = p.local && bones[p.bone];
    if (!o) return p;
    let [x, y, z] = p.local;
    for (; o && o !== inst.root; o = o.parent) {
      const s = o.scale,
        q = o.quaternion,
        t = o.position;
      x *= s.x;
      y *= s.y;
      z *= s.z;
      // (rotate by q: v + 2w(u x v) + 2u x (u x v))
      const cx = q.y * z - q.z * y,
        cy = q.z * x - q.x * z,
        cz = q.x * y - q.y * x;
      const rx = x + 2 * (q.w * cx + q.y * cz - q.z * cy),
        ry = y + 2 * (q.w * cy + q.z * cx - q.x * cz),
        rz = z + 2 * (q.w * cz + q.x * cy - q.y * cx);
      x = rx + t.x;
      y = ry + t.y;
      z = rz + t.z;
    }
    return { x: -y, y: x, z };
  });
}

function enginesOf(data) {
  const W = boneMatrices(data),
    hull = hullOf(data, W),
    size = hull ? hull.size : 1,
    tol = size * 0.02;
  const shownBone = i => {
    for (let b = i; b >= 0; b = data.bones[b].parent === b ? -1 : data.bones[b].parent) if (data.bones[b].visible === false) return false;
    return true;
  };
  const sets = [];
  const add = (open, closed, source) => {
    if (open.length) sets.push({ open, closed: closed?.length ? pairUp(open, closed) : null, source });
  };
  // 1. Engine particle proxies.
  const open = [],
    closed = [];
  for (const px of data.proxies) {
    if (px.hidden || !(ENGINE_NAME.test(px.name) || /^pe_/i.test(px.name) || OTHER_ENGINE_EFFECTS.test(px.name)) || !data.bones[px.bone]) continue;
    const bone = data.bones[px.bone],
      emitter = data.meshes.find(
        m =>
          (m.bone === px.bone || (m.bone === bone.parent && data.bones[bone.parent]?.parent >= 0)) &&
          !m.collision &&
          !NOT_GLOW.test(m.name) &&
          (m.hidden || ENGINE_NAME.test(m.name)) &&
          m.subs.reduce((n, s) => n + (s.geometry?.nVerts || 0), 0) <= MAX_EMITTER_VERTS
      );
    const bar = BAR_EFFECTS[px.name.toLowerCase().replace('.alo', '')];
    const pts = emitter
      ? distinct(meshVerts(emitter, W), tol)
      : bar
        ? Array.from({ length: BAR_POINTS }, (_, i) => toCraft(W[px.bone], bar[0] * ((2 * i + 1) / BAR_POINTS - 1), bar[1], bar[2]))
        : [toCraft(W[px.bone], 0, 0, 0)];
    for (const p of pts) p.effect = px.name;
    (shownBone(px.bone) ? open : closed).push(...pts);
  }
  add(distinct(open, tol), distinct(closed, tol), 'proxy');
  // 2. A hidden engine mesh.
  const card = data.meshes.find(m => m.hidden && ENGINE_NAME.test(m.name) && !/01$/.test(m.name));
  if (card) {
    const pts = distinct(meshVerts(card, W), tol),
      shut = data.meshes.find(m => m.hidden && m !== card && ENGINE_NAME.test(m.name) && /01$/.test(m.name));
    add(pts, shut && distinct(meshVerts(shut, W), tol), 'card');
  }
  // 3. Glow meshes.
  const glow = [];
  for (const mesh of data.meshes) {
    if (mesh.hidden || !additive(mesh) || NOT_GLOW.test(mesh.name)) continue;
    const named = ENGINE_NAME.test(mesh.name);
    for (const p of pieces(meshVerts(mesh, W))) {
      if (!named && (p.size > size / 3 || (Math.abs(p.nx) < 0.25 && Math.hypot(p.ny, p.nz) > 0.6))) continue;
      p.named = named;
      glow.push(p);
    }
  }
  add(boneLocal(mergePieces(glow, size, hull), W), null, 'glow');
  return { sets, hull };
}

const cache = new WeakMap();

// What ALO model `data` says of its engines (cached): { sets, hull }, `sets` one { open, closed, source } for each
// source above that it has, in order. `open` are the engine points with the S-foils open (or the only points),
// `closed` the same engines with them closed, in the same order, or null. A point from a particle proxy names its
// effect (`effect`): a game's files may not have it, so the original draws nothing there (the base game's B-wing
// names "pe_bwing_yellow"). A set with no effects left gives way to the next (Thrawn's Revenge's BTL-S1 Y-wing).
export function craftEngines(data) {
  if (!data?.meshes) return null;
  let e = cache.get(data);
  if (!e) {
    e = enginesOf(data);
    cache.set(data, e);
  }
  return e;
}

// Orders `closed` to match `open` engine by engine (nearest first); null when the counts differ.
function pairUp(open, closed) {
  if (closed.length !== open.length) return null;
  const left = closed.slice();
  return open.map(o => {
    let best = 0;
    for (let i = 1; i < left.length; i++) if (Math.hypot(left[i].y - o.y, left[i].z - o.z) < Math.hypot(left[best].y - o.y, left[best].z - o.z)) best = i;
    return left.splice(best, 1)[0];
  });
}

// The back of the hull at (y, z) across the craft, in the same frame: the rearmost hull point near that line, looking
// further out where the hull has none close; the back of the whole craft where it has none at all.
export function rearOf(hull, y, z) {
  if (!hull) return 0;
  const key = Math.round((y / hull.size) * 200) + ',' + Math.round((z / hull.size) * 200);
  let v = hull.memo.get(key);
  if (v === undefined) {
    v = hull.min[0];
    for (let r = hull.size * 0.06, k = 0; k < 4; k++, r *= 2) {
      let best = Infinity;
      for (const p of hull.pts) if (p.x < best && Math.hypot(p.y - y, p.z - z) <= r) best = p.x;
      if (Number.isFinite(best)) {
        v = best;
        break;
      }
    }
    hull.memo.set(key, v);
  }
  return v;
}
