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

const solidCache = new WeakMap();

// Every solid surface a pilot can see and should bump into: the visible hull (EaW often flags the render mesh itself
// as the collision mesh) plus any separate collision shells, without shadows, light cards, shields or blast decals.
export function solidOf(model) {
  return meshSet(
    model,
    solidCache,
    mesh => !mesh.hidden && !/(^|[\s_-])(SHADOW|LIGHT|LIGHTS|BLAST|SHIELD|STEALTH)($|[\s_-\d])|_ALT[1-9]/i.test(mesh.name || '')
  );
}

const landCaches = [];

// The same for a land map's buildings, trees and rocks (sflandthings.js): the undamaged model as it stands. (A building
// called a shield generator is no shield.) `alt` is one of its damaged models instead (0 for the undamaged).
export function landSolidOf(model, alt = 0) {
  return meshSet(model, (landCaches[alt] ||= new WeakMap()), mesh => {
    const name = mesh.name || '',
      of = /_ALT(\d)/i.exec(name);
    return !mesh.hidden && !/shadow|_shd_|girder|(^|[\s_-])(lights?|blast|stealth|flash)($|[\s_-\d])/i.test(name) && (!of || +of[1] === alt);
  });
}

// Makes the solid and collision shapes of `models` now (each is made once, on its first use otherwise).
export function warmSolids(models) {
  for (const m of models)
    if (m && m.meshes) {
      solidOf(m);
      collisionOf(m);
    }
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
  const out = tri.length ? build(tri) : null;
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
    out = build(tri);
    out.ranges = [{ end: tri.length, bone: mesh.bone }];
  }
  boxCache.set(model, out);
  return out;
}

// A float32 as a uint32 that sorts as the float does (with -0 as +0, which compare equal).
const keyF = new Float32Array(1),
  keyU = new Uint32Array(keyF.buffer);
function sortKey(v) {
  keyF[0] = v + 0;
  const u = keyU[0];
  return (u & 0x80000000 ? ~u : u | 0x80000000) >>> 0;
}

// Sorts order[lo, hi) by key[order[i]], keeping the order of equal keys: the order a stable sort by the float gives.
function stableSortBy(order, lo, hi, key, tmp, counts) {
  const n = hi - lo;
  if (n < 64) {
    for (let i = lo + 1; i < hi; i++) {
      const v = order[i],
        k = key[v];
      let j = i - 1;
      while (j >= lo && key[order[j]] > k) {
        order[j + 1] = order[j];
        j--;
      }
      order[j + 1] = v;
    }
    return;
  }
  let src = order,
    dst = tmp,
    so = lo,
    dO = 0;
  for (let shift = 0; shift < 32; shift += 8) {
    counts.fill(0);
    for (let i = 0; i < n; i++) counts[(key[src[so + i]] >>> shift) & 255]++;
    // (a byte every key shares sorts nothing)
    if (counts[(key[src[so]] >>> shift) & 255] === n) continue;
    let sum = 0;
    for (let b = 0; b < 256; b++) {
      const c = counts[b];
      counts[b] = sum;
      sum += c;
    }
    for (let i = 0; i < n; i++) {
      const v = src[so + i];
      dst[dO + counts[(key[v] >>> shift) & 255]++] = v;
    }
    const s = src,
      o = so;
    src = dst;
    so = dO;
    dst = s;
    dO = o;
  }
  if (src !== order) order.set(src.subarray(so, so + n), lo);
}

function build(list) {
  const n = list.length,
    T = new Float32Array(n * 9),
    order = new Int32Array(n),
    cen = new Float32Array(n * 3);
  list.forEach((t, i) => {
    T.set(t, i * 9);
    order[i] = i;
    for (let k = 0; k < 3; k++) cen[i * 3 + k] = (t[k] + t[3 + k] + t[6 + k]) / 3;
  });
  const keys = [0, 1, 2].map(ax => {
      const K = new Uint32Array(n);
      for (let i = 0; i < n; i++) K[i] = sortKey(cen[i * 3 + ax]);
      return K;
    }),
    tmp = new Int32Array(n),
    counts = new Int32Array(256);
  // each triangle's own box (lowest x, y, z, then highest)
  const TB = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const o = i * 9,
      b = i * 6;
    let x0 = Infinity,
      y0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity,
      z1 = -Infinity;
    for (let v = 0; v < 9; v += 3) {
      const x = T[o + v],
        y = T[o + v + 1],
        z = T[o + v + 2];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    TB[b] = x0;
    TB[b + 1] = y0;
    TB[b + 2] = z0;
    TB[b + 3] = x1;
    TB[b + 4] = y1;
    TB[b + 5] = z1;
  }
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
      const b = order[i] * 6;
      if (TB[b] < x0) x0 = TB[b];
      if (TB[b + 1] < y0) y0 = TB[b + 1];
      if (TB[b + 2] < z0) z0 = TB[b + 2];
      if (TB[b + 3] > x1) x1 = TB[b + 3];
      if (TB[b + 4] > y1) y1 = TB[b + 4];
      if (TB[b + 5] > z1) z1 = TB[b + 5];
    }
    box.push(x0, y0, z0, x1, y1, z1);
    left.push(-1);
    right.push(-1);
    first.push(lo);
    count.push(hi - lo);
    if (hi - lo > 4) {
      const ax = x1 - x0 >= y1 - y0 && x1 - x0 >= z1 - z0 ? 0 : y1 - y0 >= z1 - z0 ? 1 : 2;
      stableSortBy(order, lo, hi, keys[ax], tmp, counts);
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

export function meshHitNormal(C, ox, oy, oz, dx, dy, dz, outNormal) {
  const { T, order, box, left, right, first, count } = C,
    stack = _stack;
  let best = 2,
    bestTri = -1,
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
        bestTri = o;
      }
    }
  }
  if (best > 1 || bestTri < 0) return -1;
  if (outNormal) {
    const ax = T[bestTri],
      ay = T[bestTri + 1],
      az = T[bestTri + 2];
    const e1x = T[bestTri + 3] - ax,
      e1y = T[bestTri + 4] - ay,
      e1z = T[bestTri + 5] - az;
    const e2x = T[bestTri + 6] - ax,
      e2y = T[bestTri + 7] - ay,
      e2z = T[bestTri + 8] - az;
    let nx = e1y * e2z - e1z * e2y,
      ny = e1z * e2x - e1x * e2z,
      nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz);
    if (nl > 1e-9) {
      nx /= nl;
      ny /= nl;
      nz /= nl;
      // Ensure the surface normal always faces back against the incoming ray.
      if (nx * dx + ny * dy + nz * dz > 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      outNormal.x = nx;
      outNormal.y = ny;
      outNormal.z = nz;
    } else {
      const rl = Math.hypot(dx, dy, dz) || 1;
      outNormal.x = -dx / rl;
      outNormal.y = -dy / rl;
      outNormal.z = -dz / rl;
    }
  }
  return best;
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
