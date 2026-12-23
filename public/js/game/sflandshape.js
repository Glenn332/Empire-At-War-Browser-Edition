// The last hand on the ground under a Starfighter battle over a land map (sfland.js), once its heights are laid: a land
// map is made to be seen from high above, and flown low over at twice its size it has thin spikes and fins, sheer drops,
// and beds that lie within a hair of the water. Here no ground is steeper than `steep`, nothing stands alone on a few
// yards of it, and every shore is a beach: the ground is clearly over the water or clearly under it but for a smooth strip
// between the two. Numbers only, the same on every page.

export const SHAPE = {
  steep: 1.45, // the most the ground rises over as far
  thin: 14, // what stands on less than three lines of the grid is no higher than this over what is round it
  // islands and ponds smaller than this are none (square units)
  island: 170000,
  pond: 120000,
  // a beach: how much it rises over as far, how wide it is, and how much the hills behind it may rise
  beach: 0.13,
  wide: [70, 140],
  behind: 1.1,
  // land is at least so far over the water, and its bed so far under it (units), once that far from the shore
  over: [0.1, 12],
  under: [0.17, 30],
  // where the water is open water (not ice or lava): the shores are cut back so far, where nothing stands on them and they
  // are no higher than this over the water, and the bed falls off quickly at its edge, then as it does elsewhere
  back: 60,
  low: [50, 130],
  drop: [0.75, 60]
};

const EPS = 1e-4;

// Shapes heights `h` over the grid lines `X` and `Y`; `wet`: the water's height, or -Infinity; `rough(x, y)`: noise from -1
// to 1; `free(x, y)`, for open water: how free the ground is to be cut back there, from 0 to 1. Gives how far each of the grid's corners is from the shore (under 0 in the water), or null with no water.
export function shapeGround(h, X, Y, wet, rough, free = null) {
  const nx = X.length,
    ny = Y.length;
  thinOut(h, X, Y);
  notSteep(h, X, Y, SHAPE.steep);
  soften(h, nx, ny);
  if (!(wet > -Infinity)) return null;
  // the shore, without its islands and ponds, and smoothed: then again, as that may cut some off
  let s = shoreOf(h, X, Y, wet, (k, w) => h[k] - w);
  for (let turn = 0; turn < 2; turn++) {
    const was = s;
    drown(was, X, Y);
    s = shoreOf(was, X, Y, 0, k => was[k]);
    for (let n = 0; n < 2; n++) soften(s, nx, ny);
  }
  drown(s, X, Y);
  if (free) {
    const at = shoreOf(s, X, Y, 0, k => s[k]);
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i,
          high = Math.max(0, Math.min(1, (SHAPE.low[1] - (h[k] - wet)) / (SHAPE.low[1] - SHAPE.low[0])));
        if (at[k] > 0 && at[k] < 2 * SHAPE.back) at[k] -= SHAPE.back * high * free(X[i], Y[j]) * (1 + 0.35 * rough(X[i] * 1.7, Y[j] * 1.7));
        s[k] = at[k] || -EPS;
      }
    drown(s, X, Y);
  }
  // (from what shore is left: where a spit was, there is deep water)
  const left = s;
  s = shoreOf(left, X, Y, 0, k => left[k]);
  soften(s, nx, ny);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i,
        d = s[k];
      if (d > 0) {
        const wide = SHAPE.wide[0] + (SHAPE.wide[1] - SHAPE.wide[0]) * (0.5 + 0.5 * rough(X[i], Y[j])),
          lo = Math.min(SHAPE.over[1], d * SHAPE.over[0]),
          hi = d * SHAPE.beach + (SHAPE.behind * d * d) / (d + 2 * wide);
        h[k] = wet + Math.max(lo, Math.min(hi, h[k] - wet));
      } else {
        // (what the map has in its water stands on the bed as it was)
        const plain = Math.min(SHAPE.under[1], -d * SHAPE.under[0]),
          deep = plain + (free ? (Math.min(-d, SHAPE.drop[1]) * SHAPE.drop[0] + Math.max(0, Math.min(-d - SHAPE.drop[1], 200)) * 0.1 - plain) * free(X[i], Y[j]) : 0);
        h[k] = Math.max(wet + d * SHAPE.behind, Math.min(h[k], wet - deep)) - EPS;
      }
    }
  notSteep(h, X, Y, SHAPE.steep);
  soften(h, nx, ny);
  return s;
}

// Takes down what stands on less than three lines of the grid: the lowest about each corner, then the highest of those.
function thinOut(h, X, Y) {
  const nx = X.length,
    ny = Y.length,
    pass = (src, pick) => {
      const o = new Float32Array(src.length),
        q = new Float32Array(src.length);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; o[k] = pick(src[k], i ? src[k - 1] : src[k], i < nx - 1 ? src[k + 1] : src[k]); }
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; q[k] = pick(o[k], j ? o[k - nx] : o[k], j < ny - 1 ? o[k + nx] : o[k]); }
      return q;
    };
  const open = pass(pass(h, Math.min), Math.max);
  for (let j = 1; j < ny - 1; j++)
    for (let i = 1; i < nx - 1; i++) {
      // (far off, the lines are further apart than a mountain is wide)
      if (X[i + 1] - X[i - 1] > 130 || Y[j + 1] - Y[j - 1] > 130) continue;
      const k = j * nx + i,
        up = h[k] - open[k];
      if (up > SHAPE.thin) h[k] = open[k] + SHAPE.thin;
    }
}

// Lowers whatever stands higher over any other place than `steep` allows for how far off that is.
function notSteep(h, X, Y, steep, turns = 2) {
  const nx = X.length,
    ny = Y.length;
  for (let turn = 0; turn < turns; turn++)
    for (const way of [1, -1])
      for (let b = 0; b < ny; b++) {
        const j = way > 0 ? b : ny - 1 - b,
          dy = Math.abs(Y[j] - (Y[j - way] ?? Y[j])) * steep;
        for (const side of [1, -1])
          for (let a = 0; a < nx; a++) {
            const i = side > 0 ? a : nx - 1 - a,
              k = j * nx + i,
              dx = Math.abs(X[i] - (X[i - side] ?? X[i])) * steep;
            let v = h[k];
            if (a) v = Math.min(v, h[k - side] + dx);
            if (b) {
              v = Math.min(v, h[k - way * nx] + dy);
              if (a) v = Math.min(v, h[k - way * nx - side] + Math.hypot(dx, dy));
            }
            h[k] = v;
          }
      }
}

// How far each corner is from where `over(k, wet)` changes sign: under 0 where that is.
function shoreOf(h, X, Y, wet, over) {
  const nx = X.length,
    ny = Y.length,
    d = new Float32Array(h.length).fill(1e9),
    v = new Float32Array(h.length);
  for (let k = 0; k < h.length; k++) v[k] = over(k, wet) || EPS;
  const meet = (k, q, gap) => {
    if (v[k] > 0 === v[q] > 0) return;
    const at = (gap * v[k]) / (v[k] - v[q]);
    d[k] = Math.min(d[k], at);
    d[q] = Math.min(d[q], gap - at);
  };
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (i < nx - 1) meet(k, k + 1, X[i + 1] - X[i]);
      if (j < ny - 1) meet(k, k + nx, Y[j + 1] - Y[j]);
    }
  notSteep(d, X, Y, 1, 1);
  for (let k = 0; k < d.length; k++) if (v[k] < 0) d[k] = -d[k];
  return d;
}

function soften(s, nx, ny) {
  const o = new Float32Array(s.length);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; o[k] = (s[i ? k - 1 : k] + 2 * s[k] + s[i < nx - 1 ? k + 1 : k]) / 4; }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; s[k] = (o[j ? k - nx : k] + 2 * o[k] + o[j < ny - 1 ? k + nx : k]) / 4; }
}

// The islands and ponds of `s` (over 0 is land): `each(corners, area, land)` for every one.
export function patchesOf(s, X, Y, each) {
  const nx = X.length,
    ny = Y.length,
    seen = new Uint8Array(s.length),
    wide = A => i => ((A[i + 1] ?? A[i]) - (A[i - 1] ?? A[i])) / 2,
    wx = wide(X),
    wy = wide(Y);
  for (let from = 0; from < s.length; from++) {
    if (seen[from]) continue;
    const land = s[from] > 0,
      list = [from];
    let area = 0;
    seen[from] = 1;
    for (let q = 0; q < list.length; q++) {
      const k = list[q],
        i = k % nx,
        j = (k / nx) | 0;
      area += wx(i) * wy(j);
      for (const n of [i ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, j ? k - nx : -1, j < ny - 1 ? k + nx : -1])
        if (n >= 0 && !seen[n] && s[n] > 0 === land) {
          seen[n] = 1;
          list.push(n);
        }
    }
    each(list, area, land);
  }
}
function drown(s, X, Y) {
  patchesOf(s, X, Y, (list, area, land) => {
    if (area < (land ? SHAPE.island : SHAPE.pond)) for (const k of list) s[k] = land ? -40 : 40;
  });
}
