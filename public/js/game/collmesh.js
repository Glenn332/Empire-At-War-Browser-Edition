const cache = new WeakMap();

function restBones(model) {
  const out = [];
  const world = i => {
    if (out[i]) return out[i];
    const b = model.bones[i],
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
  for (let i = 0; i < model.bones.length; i++) world(i);
  return out;
}

export function collisionOf(model) {
  return meshSet(model, cache, mesh => mesh.collision && !/shield/i.test(mesh.name));
}

// Meshes that are drawn as light or shade, or only for a moment.
const UNSOLID = /shadow|_shd_|girder|(^|[\s_-])(lights?|blast|stealth|flash)($|[\s_\-\d])/i;
const drawnCaches = {};
// A model that stands on the ground, solid as it is drawn. state: which of its damaged states, 0 for the whole one. without:
// words in capitals; the parts of the model with one of them in their name are not solid.
export function drawnSolidOf(model, state = 0, without = []) {
  return meshSet(model, (drawnCaches[[state, ...without].join(' ')] ||= new WeakMap()), mesh => {
    const name = mesh.name || '',
      ofState = /_ALT(\d+)/i.exec(name);
    return (
      !mesh.hidden && !UNSOLID.test(name) && !without.some(word => name.toUpperCase().includes(word)) && (!ofState || +ofState[1] === state)
    );
  });
}

// The way the triangle of a hit (contact.triangle) faces, towards where the step came from.
export function facingOf({ T }, triangle, dx, dy, dz, out) {
  const at = triangle * 9,
    ax = T[at + 3] - T[at],
    ay = T[at + 4] - T[at + 1],
    az = T[at + 5] - T[at + 2],
    bx = T[at + 6] - T[at],
    by = T[at + 7] - T[at + 1],
    bz = T[at + 8] - T[at + 2];
  out.x = ay * bz - az * by;
  out.y = az * bx - ax * bz;
  out.z = ax * by - ay * bx;
  const side = (out.x * dx + out.y * dy + out.z * dz > 0 ? -1 : 1) / (Math.hypot(out.x, out.y, out.z) || 1);
  out.x *= side;
  out.y *= side;
  out.z *= side;
  return out;
}

function meshSet(model, store, keep) {
  if (!model) return null;
  if (store.has(model)) return store.get(model);
  const bones = restBones(model),
    tri = [],
    ranges = [];
  for (const mesh of model.meshes) {
    if (!keep(mesh)) continue;
    const first = tri.length;
    const bm = bones[mesh.bone] || null;
    for (const sub of mesh.subs) {
      const g = sub.geometry;
      if (!g || !g.indices || !g.vertices || !g.nVerts) continue;
      const skinned = /RSkin|B4I4/.test(g.format || ''),
        m = skinned ? null : bm;
      const src = g.vertices.pos,
        pos = new Float32Array(g.nVerts * 3);
      for (let i = 0; i < g.nVerts; i++) {
        const x = src[i * 3],
          y = src[i * 3 + 1],
          z = src[i * 3 + 2];
        if (m) {
          pos[i * 3] = m[0] * x + m[1] * y + m[2] * z + m[3];
          pos[i * 3 + 1] = m[4] * x + m[5] * y + m[6] * z + m[7];
          pos[i * 3 + 2] = m[8] * x + m[9] * y + m[10] * z + m[11];
        } else {
          pos[i * 3] = x;
          pos[i * 3 + 1] = y;
          pos[i * 3 + 2] = z;
        }
      }
      const I = g.indices;
      for (let i = 0; i + 2 < I.length; i += 3) {
        const a = I[i] * 3,
          b = I[i + 1] * 3,
          c = I[i + 2] * 3;
        if (a >= pos.length || b >= pos.length || c >= pos.length) continue;
        const t = [pos[a], pos[a + 1], pos[a + 2], pos[b], pos[b + 1], pos[b + 2], pos[c], pos[c + 1], pos[c + 2]];
        if (t.every(Number.isFinite)) tri.push(t);
      }
    }
    if (tri.length > first) ranges.push({ end: tri.length, bone: mesh.bone });
  }
  const out = tri.length ? solidOfTriangles(tri) : null;
  if (out) out.ranges = ranges;
  store.set(model, out);
  return out;
}

const boxCache = new WeakMap(),
  extCache = new WeakMap(),
  visibleExtCache = new WeakMap();

export function extentBoxOf(model) {
  return cachedHalfExtents(model, extCache, mesh => mesh.collision);
}

export function visibleExtentsOf(model) {
  return cachedHalfExtents(model, visibleExtCache, mesh => !mesh.collision && !mesh.hidden && !/^shadow/i.test(mesh.name || ''));
}

function cachedHalfExtents(model, cache, counts) {
  if (!model || !model.meshes) return null;
  if (cache.has(model)) return cache.get(model);
  const bones = restBones(model);
  let x0 = Infinity,
    y0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity,
    z1 = -Infinity;
  for (const mesh of model.meshes) {
    const b = mesh.bbox;
    if (!b || !counts(mesh)) continue;
    const m = bones[mesh.bone] || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
      cx = (b[0] + b[3]) * 0.5,
      cy = (b[1] + b[4]) * 0.5,
      cz = (b[2] + b[5]) * 0.5,
      hx = Math.abs(b[3] - b[0]) * 0.5,
      hy = Math.abs(b[4] - b[1]) * 0.5,
      hz = Math.abs(b[5] - b[2]) * 0.5;
    const c = [0, 1, 2].map(r => m[r * 4] * cx + m[r * 4 + 1] * cy + m[r * 4 + 2] * cz + m[r * 4 + 3]),
      h = [0, 1, 2].map(r => Math.abs(m[r * 4]) * hx + Math.abs(m[r * 4 + 1]) * hy + Math.abs(m[r * 4 + 2]) * hz);
    x0 = Math.min(x0, c[0] - h[0]);
    y0 = Math.min(y0, c[1] - h[1]);
    z0 = Math.min(z0, c[2] - h[2]);
    x1 = Math.max(x1, c[0] + h[0]);
    y1 = Math.max(y1, c[1] + h[1]);
    z1 = Math.max(z1, c[2] + h[2]);
  }
  const out = x1 >= x0 ? [(x1 - x0) * 0.5, (y1 - y0) * 0.5, (z1 - z0) * 0.5] : [1, 1, 1];
  cache.set(model, out);
  return out;
}

export function collisionBoxOf(model) {
  if (!model) return null;
  if (boxCache.has(model)) return boxCache.get(model);
  const mesh = model.meshes.find(m => m.bbox && /^COLLISIONBOX$/i.test(m.name));
  let out = null;
  if (mesh) {
    const m = restBones(model)[mesh.bone] || null,
      b = mesh.bbox,
      P = [];
    for (let k = 0; k < 8; k++) {
      const x = k & 1 ? b[3] : b[0],
        y = k & 2 ? b[4] : b[1],
        z = k & 4 ? b[5] : b[2];
      P.push(
        m
          ? [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]]
          : [x, y, z]
      );
    }
    const faces = [
      [0, 1, 3, 2],
      [4, 6, 7, 5],
      [0, 4, 5, 1],
      [2, 3, 7, 6],
      [0, 2, 6, 4],
      [1, 5, 7, 3]
    ];
    const tri = [];
    for (const [a, b2, c, d] of faces) tri.push([...P[a], ...P[b2], ...P[c]], [...P[a], ...P[c], ...P[d]]);
    out = solidOfTriangles(tri);
    out.ranges = [{ end: tri.length, bone: mesh.bone }];
  }
  boxCache.set(model, out);
  return out;
}

// A float as a whole number that sorts as the float does.
const asFloat = new Float32Array(1),
  asBits = new Uint32Array(asFloat.buffer);
function rankOf(value) {
  asFloat[0] = value + 0; // (-0 counts as 0)
  const bits = asBits[0];
  return (bits & 0x80000000 ? ~bits : bits | 0x80000000) >>> 0;
}

// Sorts order[lo, hi) by rank, equal ones left in their order. Rank and place go into one number, which sorts without a
// compare function. A number holds 53 bits: 32 for the rank and the rest for the place.
const PLACES = 2 ** 21,
  FEW = 32; // so few are put in order one by one
function sortByRank(order, lo, hi, rank, keys) {
  const n = hi - lo;
  if (n <= FEW) {
    for (let i = lo + 1; i < hi; i++) {
      const moved = order[i],
        own = rank[moved];
      let at = i;
      for (; at > lo && rank[order[at - 1]] > own; at--) order[at] = order[at - 1];
      order[at] = moved;
    }
    return;
  }
  const part = order.slice(lo, hi),
    sorted = keys.subarray(0, n);
  for (let i = 0; i < n; i++) sorted[i] = rank[part[i]] * PLACES + i;
  sorted.sort();
  for (let i = 0; i < n; i++) order[lo + i] = part[sorted[i] % PLACES];
}

export function solidOfTriangles(list) {
  const n = list.length,
    T = new Float32Array(n * 9),
    order = new Int32Array(n),
    ranks = [new Uint32Array(n), new Uint32Array(n), new Uint32Array(n)], // of each middle, along x, y and z
    boxes = new Float32Array(n * 6), // of each triangle: lowest x, y, z, then highest
    keys = new Float64Array(n);
  list.forEach((t, i) => {
    T.set(t, i * 9);
    order[i] = i;
    for (let k = 0; k < 3; k++) {
      const a = T[i * 9 + k],
        b = T[i * 9 + 3 + k],
        c = T[i * 9 + 6 + k];
      ranks[k][i] = rankOf((t[k] + t[3 + k] + t[6 + k]) / 3);
      boxes[i * 6 + k] = Math.min(a, b, c);
      boxes[i * 6 + 3 + k] = Math.max(a, b, c);
    }
  });
  const box = [],
    left = [],
    right = [],
    first = [],
    count = [];
  const make = (lo, hi) => {
    const id = box.length / 6;
    let x0 = Infinity,
      y0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity,
      z1 = -Infinity;
    for (let i = lo; i < hi; i++) {
      const o = order[i] * 6;
      if (boxes[o] < x0) x0 = boxes[o];
      if (boxes[o + 1] < y0) y0 = boxes[o + 1];
      if (boxes[o + 2] < z0) z0 = boxes[o + 2];
      if (boxes[o + 3] > x1) x1 = boxes[o + 3];
      if (boxes[o + 4] > y1) y1 = boxes[o + 4];
      if (boxes[o + 5] > z1) z1 = boxes[o + 5];
    }
    box.push(x0, y0, z0, x1, y1, z1);
    left.push(-1);
    right.push(-1);
    first.push(lo);
    count.push(hi - lo);
    if (hi - lo > 4) {
      const ax = x1 - x0 >= y1 - y0 && x1 - x0 >= z1 - z0 ? 0 : y1 - y0 >= z1 - z0 ? 1 : 2;
      sortByRank(order, lo, hi, ranks[ax], keys);
      const mid = (lo + hi) >> 1;
      count[id] = 0;
      left[id] = make(lo, mid);
      right[id] = make(mid, hi);
    }
    return id;
  };
  make(0, n);
  return {
    T,
    order,
    box: Float32Array.from(box),
    left: Int32Array.from(left),
    right: Int32Array.from(right),
    first: Int32Array.from(first),
    count: Int32Array.from(count)
  };
}

export function meshHit(C, ox, oy, oz, dx, dy, dz, contact = null) {
  const { T, order, box, left, right, first, count } = C,
    stack = _stack;
  let best = 2,
    bestTriangle = -1,
    sp = 0;
  stack[sp++] = 0;
  const ix = 1 / (dx || 1e-12),
    iy = 1 / (dy || 1e-12),
    iz = 1 / (dz || 1e-12);
  while (sp) {
    const id = stack[--sp],
      b = id * 6;
    let t0 = 0,
      t1 = best,
      a = (box[b] - ox) * ix,
      c = (box[b + 3] - ox) * ix;
    if (a > c) {
      const s = a;
      a = c;
      c = s;
    }
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    a = (box[b + 1] - oy) * iy;
    c = (box[b + 4] - oy) * iy;
    if (a > c) {
      const s = a;
      a = c;
      c = s;
    }
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    a = (box[b + 2] - oz) * iz;
    c = (box[b + 5] - oz) * iz;
    if (a > c) {
      const s = a;
      a = c;
      c = s;
    }
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    if (!(t0 <= t1) || t0 > 1) continue;
    if (left[id] >= 0) {
      stack[sp++] = left[id];
      stack[sp++] = right[id];
      continue;
    }
    for (let i = first[id], e = first[id] + count[id]; i < e; i++) {
      const o = order[i] * 9;
      const t = triangle(T, o, ox, oy, oz, dx, dy, dz);
      if (t >= 0 && t < best) {
        best = t;
        bestTriangle = order[i];
      }
    }
  }
  if (contact && best <= 1) contact.triangle = bestTriangle;
  if (contact && best <= 1 && C.ranges) {
    for (const range of C.ranges) {
      if (bestTriangle < range.end) {
        contact.bone = range.bone;
        break;
      }
    }
  }
  return best <= 1 ? best : -1;
}
const _stack = new Int32Array(256);
function triangle(T, o, ox, oy, oz, dx, dy, dz) {
  const ax = T[o],
    ay = T[o + 1],
    az = T[o + 2];
  const e1x = T[o + 3] - ax,
    e1y = T[o + 4] - ay,
    e1z = T[o + 5] - az,
    e2x = T[o + 6] - ax,
    e2y = T[o + 7] - ay,
    e2z = T[o + 8] - az;
  const px = dy * e2z - dz * e2y,
    py = dz * e2x - dx * e2z,
    pz = dx * e2y - dy * e2x,
    det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det,
    sx = ox - ax,
    sy = oy - ay,
    sz = oz - az,
    u = (sx * px + sy * py + sz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = sy * e1z - sz * e1y,
    qy = sz * e1x - sx * e1z,
    qz = sx * e1y - sy * e1x,
    v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t >= 0 && t <= 1 ? t : -1;
}

// The nearest place on the triangles to a point: { x, y, z, triangle, away }, or null when none is within `reach`.
export function nearestOn({ T, order, box, left, right, first, count }, x, y, z, reach) {
  const waiting = [0],
    outside = (id, axis, value) => Math.max(box[id * 6 + axis] - value, 0, value - box[id * 6 + 3 + axis]);
  let best = reach * reach,
    found = null;
  while (waiting.length) {
    const id = waiting.pop();
    if (outside(id, 0, x) ** 2 + outside(id, 1, y) ** 2 + outside(id, 2, z) ** 2 > best) continue;
    if (left[id] >= 0) {
      waiting.push(left[id], right[id]);
      continue;
    }
    for (let i = first[id]; i < first[id] + count[id]; i++) {
      const near = nearestOnTriangle(T, order[i] * 9, x, y, z),
        away = (near.x - x) ** 2 + (near.y - y) ** 2 + (near.z - z) ** 2;
      if (away > best) continue;
      best = away;
      found = { ...near, triangle: order[i] };
    }
  }
  return found && { ...found, away: Math.sqrt(best) };
}

function nearestOnTriangle(T, at, x, y, z) {
  const corner = [T[at], T[at + 1], T[at + 2]],
    one = [T[at + 3] - corner[0], T[at + 4] - corner[1], T[at + 5] - corner[2]],
    two = [T[at + 6] - corner[0], T[at + 7] - corner[1], T[at + 8] - corner[2]],
    to = [x - corner[0], y - corner[1], z - corner[2]],
    dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    share = value => Math.max(0, Math.min(1, value)),
    a = dot(one, one),
    b = dot(one, two),
    c = dot(two, two),
    d = dot(one, to),
    e = dot(two, to),
    area = a * c - b * b,
    v = area > 1e-12 ? (c * d - b * e) / area : -1,
    w = area > 1e-12 ? (a * e - b * d) / area : -1;
  let ways = [[v, w]];
  // (past an edge, the nearest is on one of the three edges)
  if (v < 0 || w < 0 || v + w > 1) {
    const along = share((a - b - d + e) / (a - 2 * b + c || 1));
    ways = [
      [share(d / (a || 1)), 0],
      [0, share(e / (c || 1))],
      [1 - along, along]
    ];
  }
  let nearest = null,
    least = Infinity;
  for (const [first, second] of ways) {
    const point = corner.map((value, axis) => value + one[axis] * first + two[axis] * second),
      away = (point[0] - x) ** 2 + (point[1] - y) ** 2 + (point[2] - z) ** 2;
    if (away < least) [nearest, least] = [point, away];
  }
  return { x: nearest[0], y: nearest[1], z: nearest[2] };
}
