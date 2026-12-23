// How what stands on the ground of a land map (sflandthings.js, sflandraid.js) meets it. A land map's things were put on
// its own ground; this one is twice the size and shaped anew, so each is measured against it: by the points it stands on,
// a low one lies along the slope, a tall one is let down until none of them hangs in the air, and ground is made level
// for a building. Numbers only, no three.js.

const N = 11;
const kept = new WeakMap();
// The points model shape `shape` (collmesh.js) stands on, in its own units: the lowest of it over each part of its foot,
// as x, y, z, x, ...; `wide`: how far they reach from its middle; `deep`: how far
// under its own floor (a mast's foot).
export function footOf(shape) {
  let f = kept.get(shape);
  if (f) return f;
  const { T, box: b } = shape,
    low = new Map(),
    sx = N / (b[3] - b[0] + 1e-6),
    sy = N / (b[4] - b[1] + 1e-6),
    most = Math.max(0, b[2]) + Math.max(0.6, (b[5] - b[2]) * 0.02);
  for (let i = 0; i < T.length; i += 9) {
    if (Math.min(T[i + 2], T[i + 5], T[i + 8]) > most) continue;
    for (let p = 0; p <= 3; p++)
      for (let q = 0; q <= 3 - p; q++) {
        const u = p / 3,
          v = q / 3,
          w = 1 - u - v,
          x = T[i] * w + T[i + 3] * u + T[i + 6] * v,
          y = T[i + 1] * w + T[i + 4] * u + T[i + 7] * v,
          z = T[i + 2] * w + T[i + 5] * u + T[i + 8] * v,
          k = Math.min(N - 1, ((x - b[0]) * sx) | 0) * N + Math.min(N - 1, ((y - b[1]) * sy) | 0),
          o = low.get(k);
        if (!o || z < o[2]) low.set(k, [x, y, z]);
      }
  }
  const at = [...low.values()].filter(p => p[2] <= most);
  f = { at: Float32Array.from(at.flat()), wide: at.reduce((m, p) => Math.max(m, Math.hypot(p[0], p[1])), 0), tall: b[5], deep: at.reduce((m, p) => Math.max(m, -p[2]), 0) };
  kept.set(shape, f);
  return f;
}

const reach = new WeakMap();
// How far shape `shape` reaches from its middle, up and across, but for a stray piece or two of it: all but the farthest
// 1 part in 200 of its surface.
export function wholeOf(shape) {
  let r = reach.get(shape);
  if (r !== undefined) return r;
  const { T } = shape,
    all = [];
  let whole = 0;
  for (let i = 0; i < T.length; i += 9) {
    const ax = T[i + 3] - T[i],
      ay = T[i + 4] - T[i + 1],
      az = T[i + 5] - T[i + 2],
      bx = T[i + 6] - T[i],
      by = T[i + 7] - T[i + 1],
      bz = T[i + 8] - T[i + 2],
      area = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
    let far = 0;
    for (let k = i; k < i + 9; k += 3) far = Math.max(far, Math.hypot(T[k], T[k + 1], Math.max(0, T[k + 2])));
    all.push([far, area]);
    whole += area;
  }
  all.sort((a, b) => b[0] - a[0]);
  let left = whole / 200,
    n = 0;
  while (n < all.length - 1 && (left -= all[n][1]) > 0) n++;
  reach.set(shape, (r = all.length ? all[n][0] : 0));
  return r;
}

// How `shape`, placed by matrix `m` (column by column), meets `land`: the most any of its foot is over the ground
// (`gap`), and the most the ground is over any of it (`sunk`).
export function fitOf(land, shape, m) {
  const { at } = footOf(shape);
  let gap = -Infinity,
    sunk = -Infinity;
  for (let i = 0; i < at.length; i += 3) {
    const x = at[i],
      y = at[i + 1],
      z = at[i + 2],
      d = m[2] * x + m[6] * y + m[10] * z + m[14] - land.heightAt(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13]);
    if (d > gap) gap = d;
    if (-d > sunk) sunk = -d;
  }
  return { gap, sunk };
}

// The way the ground lies under `shape` placed by `m`: how much it rises along x and along y.
export function lieOf(land, shape, m) {
  const { at } = footOf(shape);
  let n = 0,
    X = 0,
    Y = 0,
    Z = 0,
    xx = 0,
    xy = 0,
    yy = 0,
    xz = 0,
    yz = 0;
  for (let i = 0; i < at.length; i += 3) {
    const x = m[0] * at[i] + m[4] * at[i + 1] + m[8] * at[i + 2],
      y = m[1] * at[i] + m[5] * at[i + 1] + m[9] * at[i + 2],
      z = land.heightAt(x + m[12], y + m[13]);
    n++;
    X += x;
    Y += y;
    Z += z;
    xx += x * x;
    xy += x * y;
    yy += y * y;
    xz += x * z;
    yz += y * z;
  }
  if (n < 3) return [0, 0];
  xx -= (X * X) / n;
  xy -= (X * Y) / n;
  yy -= (Y * Y) / n;
  xz -= (X * Z) / n;
  yz -= (Y * Z) / n;
  const d = xx * yy - xy * xy;
  // (all its points in one line say nothing of the way across it)
  if (d < 1e-3 * xx * yy + 1e-6) return xx > yy ? [xz / Math.max(1, xx), 0] : [0, yz / Math.max(1, yy)];
  return [(xz * yy - yz * xy) / d, (yz * xx - xz * xy) / d];
}

// Turns the columns `A` of a model's own axes to stand on ground that rises `p` along x and `q` along y.
export function lean(A, p, q) {
  const l = Math.hypot(p, q, 1),
    vx = q / l,
    vy = -p / l,
    c = 1 / l,
    k = 1 / (1 + c),
    // (the turn that takes straight up to the way the ground faces)
    R = [1 - k * vy * vy, k * vx * vy, vy, k * vx * vy, 1 - k * vx * vx, -vx, -vy, vx, c];
  return A.map(a => [R[0] * a[0] + R[1] * a[1] + R[2] * a[2], R[3] * a[0] + R[4] * a[1] + R[5] * a[2], R[6] * a[0] + R[7] * a[1] + R[8] * a[2]]);
}
