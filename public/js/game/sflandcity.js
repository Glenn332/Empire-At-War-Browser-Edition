// A ground raid over a city (sfland.js, sflandthings.js). A city's ground is spread out less than open country, and is
// no higher than on its own map, so its towers stand well over its streets. The map's own streets, squares and canals are
// kept; a grid of streets carries on from them, through what its map left as sunken lots or open country and on past its
// edges as far as can be seen. Between the streets are blocks, all of one level with them, their towers in rows along the
// streets and facing them. The same on every page: nothing here is random.
import { db } from '../gamedata.js';
import { SRC_CELL, noise } from './sfland.js';

// The cities: how far each is spread out and up, how near an AI craft keeps to the roofs beside a street, how far its
// battle reaches at least (units); and on its own map, the height of its streets, between which heights its sunken lots
// lie, the country to build over (`open`, south of it), the avenue the grid of streets starts from (`avenue`, x), and the
// canal with a quay on both sides that goes on past the map (`quays`, y).
const USUAL = { city: true, ground: 1.5, height: 1, look: 150, half: 4600, margin: 4800 };
export const CITIES = {
  '_LAND_PLANET_MUUNILINST_01.TED': { level: 110, lots: [30, 80], open: 1320, avenue: [3260, 3580], canal: [1320, 1720], quays: [1160, 2120] }
};
export const cityOf = file => {
  const own = CITIES[String(file || '').toUpperCase()];
  return own ? { ...USUAL, ...own } : null;
};

const TOWER = /Civ_Structure|Skyscraper|Tower_Block/i;
// Walls and fronts that make one long line on the map: they are drawn out as far as the ground is.
const LINE = /wall|facade|railing|girder/i;
const WALL = 'Prop_Urban_HalfWall_B',
  WALL_LONG = 131.4,
  WALL_TOP = 28;
// How far past the battle its towers are solid, and how far out there are any.
const SOLID = 3200,
  SEEN = 15000;
// The streets of the grid: a side street, and every third an avenue; the blocks between them (units, all of whole ground
// cells, so a street's edge is a straight line).
const C = 40,
  SIDE = 160,
  AVENUE = 360,
  BLOCK = [10, 17];
const FINE = 20;

export const isTower = T => TOWER.test(T.name);
export const isLine = T => LINE.test(T.name);
// (what grows wild, and rocks, have no place in a street)
export const isWild = T => /rock|bush|cover|pine|tree|grass|_mnt_/i.test(T.name);

const unit = (a, b) => (noise(a * 1.37 + 5.13, b * 1.91 - 3.71) + 1) / 2;

// The streets across one axis, from the one at `first` outwards: [from, to, whether an avenue], in order.
function streetsOf(first, reach, salt) {
  const out = [[first[0], first[1], true]];
  for (const way of [1, -1]) {
    let at = way > 0 ? first[1] : first[0];
    for (let k = 1; Math.abs(at) < reach; k++) {
      const wide = k % 3 ? SIDE : AVENUE,
        a = at + way * C * Math.round(BLOCK[0] + (BLOCK[1] - BLOCK[0]) * unit(k * way + 0.5, salt)),
        b = a + way * wide;
      out.push([Math.min(a, b), Math.max(a, b), wide === AVENUE]);
      at = b;
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}

// The lie of a city, for makeLand: `O` its options, (cx, cy) the map's place at the battle's middle.
export function cityPlan(map, O, cx, cy) {
  const t = map.terrain,
    n = t.size,
    K = O.ground,
    side = (n - 1) * SRC_CELL,
    snap = v => Math.round(v / C) * C,
    X = v => (v - cx) * K,
    Y = v => (v - cy) * K,
    reach = side * K + SEEN,
    across = streetsOf(O.avenue.map(v => snap(X(v))), reach, 1.7),
    along = streetsOf(O.quays.map(v => snap(Y(v))), reach, 8.3),
    canal = O.canal.map(v => snap(Y(v))),
    ends = side * K * 0.5 + 6000; // (as far as its water is laid)
  const inside = (L, v) => {
    let lo = 0,
      hi = L.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (L[mid][0] <= v) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  // Which street of the grid (x, y) is in, or null; a block now and then is a square.
  const isSquare = (i, j) => unit(i * 3.1, j * 2.3 + 40) < 0.16;
  const joined = (i, j, salt) => unit(i * 2.7 + salt, j * 3.3) < 0.34 && !isSquare(i, j) && !isSquare(salt === 11 ? i - 1 : i, salt === 11 ? j : j - 1);
  const onGrid = (x, y) => {
    const i = inside(across, x),
      j = inside(along, y);
    // (a side street built over makes two blocks one)
    const a = x < across[i][1],
      b = y < along[j][1];
    if (a && !b && !across[i][2] && joined(i, j, 11)) return 0;
    if (b && !a && !along[j][2] && joined(i, j, 57)) return 0;
    return a || b ? 1 : isSquare(i, j) ? 2 : 0;
  };
  // The map itself: 1 a street or square, 0 a sunken lot, 2 open country (built over), 3 water; -1 past its edges.
  const own = new Uint8Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const h = t.heights[j * n + i];
      own[j * n + i] = j * SRC_CELL < O.open ? 2 : h < O.lots[0] ? 3 : h < O.lots[1] ? 0 : 1;
    }
  const ownAt = (x, y) => {
    const i = Math.round((x / K + cx) / SRC_CELL),
      j = Math.round((y / K + cy) / SRC_CELL);
    return i < 0 || j < 0 || i >= n || j >= n ? -1 : own[j * n + i];
  };
  const wet = (x, y) => y > canal[0] && y < canal[1] && Math.abs(x) < ends && !(across[inside(across, x)][2] && x < across[inside(across, x)][1]);
  // What the ground at (x, y) is: 'street', 'block' or 'water'.
  let kept = null;
  const kindAt = (x, y) => {
    const o = ownAt(x, y);
    if (o === 1) return 'street';
    if (o === 3) return 'water';
    if (o < 0 && wet(x, y)) return 'water';
    if (onGrid(x, y)) return 'street';
    if (kept && Math.abs(x) < R && Math.abs(y) < R && !kept[Math.round((y + R) / FINE) * N + Math.round((x + R) / FINE)]) return 'street';
    return 'block';
  };
  // The map's own heights with its lots and open country at the level of its streets, and the edges of its streets with them.
  const heights = Float32Array.from(t.heights);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      if (own[k] === 0 || own[k] === 2) heights[k] = O.level;
      else if (own[k] === 1 && heights[k] < O.level)
        for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (own[Math.max(0, Math.min(n - 1, j + a)) * n + Math.max(0, Math.min(n - 1, i + b))] === 0) heights[k] = O.level;
    }
  // Its height at (x, y), on the map's scale.
  const heightAt = (x, y, sample) => {
    if (ownAt(x, y) < 0) return wet(x, y) ? 0 : O.level;
    return sample(heights, (x / K + cx) / SRC_CELL, (y / K + cy) / SRC_CELL);
  };

  // How far each place is from the nearest street, in a block, or from the nearest block, in a street.
  const R = Math.max(X(side), -X(0), O.half + SOLID) + 200,
    N = Math.ceil((2 * R) / FINE) + 1,
    block = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) block[j * N + i] = kindAt(i * FINE - R, j * FINE - R) === 'block' ? 1 : 0;
  const spread = of => {
    const d = new Float32Array(N * N),
      a = FINE,
      b = FINE * Math.SQRT2;
    for (let k = 0; k < N * N; k++) d[k] = block[k] === of ? 1e6 : 0;
    const step = (j, i, w) => {
      const k = j * N + i;
      if (!d[k]) return;
      let v = d[k];
      if (i) v = Math.min(v, d[k - 1] + a);
      if (i < N - 1) v = Math.min(v, d[k + 1] + a);
      const q = k + w * N;
      if (q >= 0 && q < N * N) {
        v = Math.min(v, d[q] + a);
        if (i) v = Math.min(v, d[q - 1] + b);
        if (i < N - 1) v = Math.min(v, d[q + 1] + b);
      }
      d[k] = v;
    };
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) step(j, i, -1);
      for (let i = N - 1; i >= 0; i--) step(j, i, -1);
    }
    for (let j = N - 1; j >= 0; j--) {
      for (let i = 0; i < N; i++) step(j, i, 1);
      for (let i = N - 1; i >= 0; i--) step(j, i, 1);
    }
    return d;
  };
  // (a strip or a corner with no room for a tower is street too)
  const deep = spread(1),
    was = block.slice();
  for (let k = 0; k < N * N; k++) block[k] = deep[k] >= 50 ? 0 : 1;
  const off = spread(1);
  for (let k = 0; k < N * N; k++) block[k] = was[k] && off[k] <= 62 ? 1 : 0;
  kept = block;
  const inBlock = spread(1),
    inStreet = spread(0);
  const read = (d, x, y) => {
    const gx = Math.max(0, Math.min(N - 1.001, (x + R) / FINE)),
      gy = Math.max(0, Math.min(N - 1.001, (y + R) / FINE)),
      i = gx | 0,
      j = gy | 0,
      fx = gx - i,
      fy = gy - j,
      k = j * N + i;
    return (d[k] * (1 - fx) + d[k + 1] * fx) * (1 - fy) + (d[k + N] * (1 - fx) + d[k + N + 1] * fx) * fy;
  };

  // (its ground's look: past the map's own streets, the paving of its streets and a darker one of its blocks, which are
  // added to the map's layers as places of no other use)
  const paved = t.layers.map((L, k) => k).filter(k => t.layers[k].texture && own.some((o, c) => o === 1 && t.layerIndex[c] === k)),
    count = k => t.layerIndex.reduce((s, v, c) => s + (v === k && own[c] === 1), 0),
    [first, second = first] = paved.map(k => [k, count(k)]).sort((a, b) => b[1] - a[1]).map(e => e[0]),
    dark = t.layers.length;
  const terrain = {
    ...t,
    layers: [...t.layers, { ...t.layers[first], diffuse: [0.74, 0.74, 0.76] }],
    layerIndex: Uint8Array.from([...t.layerIndex, first, second, dark]),
    shade: Uint8Array.from([...t.shade, 254, 254, 254])
  };
  const cellAt = (x, y) => {
    const o = ownAt(x, y);
    if (o === 1 || o === 3) {
      const c = Math.round((y / K + cy) / SRC_CELL) * n + Math.round((x / K + cx) / SRC_CELL);
      // (but for the dark ground of its lots, where that comes up to a street)
      if (o === 3) return n * n + 2;
      if (Math.min(...t.layers[t.layerIndex[c]].diffuse) > 0.6) return c;
    }
    if (kindAt(x, y) === 'block') return n * n + 2;
    return n * n + (read(inStreet, x, y) > 60 && noise(x / 130, y / 130) > 0.1 ? 1 : 0);
  };
  return {
    terrain,
    heightAt,
    cellAt,
    kindAt,
    across,
    along,
    canal,
    wet,
    isSquare,
    solid: R - 200,
    // how far (x, y) is into a block, and how far from any
    into: (x, y) => read(inBlock, x, y),
    room: (x, y) => read(inStreet, x, y),
    // whether the map had something there that a street or a block has taken the place of
    taken: (x, y) => {
      const o = ownAt(x, y);
      return o === 0 || o === 2;
    },
    fine: { N, R, inBlock }
  };
}

const spin = (x, y) => {
  // (which way is out of a block at a place whose way in is (x, y): square to the grid or its diagonals when nearly so)
  const a = (Math.atan2(y, x) * 180) / Math.PI,
    s = Math.round(a / 45) * 45;
  return Math.abs(a - s) < 14 ? s : a;
};

// The towers of `land`'s city and the walls along its streets: `{ type, x, y, z, rot, scale, long, far }`, `far` for those
// only seen. `free(x, y, r)`: whether nothing else has the ground there. `wideOf(type)`: how wide a type is at its own size.
export function towersOf(land, free, wideOf) {
  const P = land.city,
    out = [],
    kinds = [...new Set(land.objects.filter(o => isTower(o.type) && o.type.has('Land_Model_Name')).map(o => o.type))].sort((a, b) => (a.name < b.name ? -1 : 1)),
    size = kinds.map(T => wideOf(T) * T.num('Scale_Factor', 1));
  if (!kinds.length) return out;
  const near = new Map(),
    key = (x, y) => Math.floor(x / 160) * 65536 + Math.floor(y / 160);
  const fits = (x, y, r) => {
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const o of near.get(key(x + i * 160, y + j * 160)) || []) if (Math.hypot(o.x - x, o.y - y) < r + o.r + 8) return false;
    return true;
  };
  // (some quarters of a city are taller than others)
  const tall = (x, y) => Math.max(0, Math.min(1, 0.5 + 0.9 * noise(x / 2100 + 3.3, y / 2100 - 8.1)));
  const choose = (x, y, ring) => {
    const a = unit(x / 31, y / 37),
      q = Math.floor(unit(y / 23, x / 29) * 9973) % kinds.length;
    return { q, k: 0.76 + 0.2 * a + 0.06 * ring + (Math.max(Math.abs(x) - land.halfX, Math.abs(y) - land.halfY) > 0 ? 1 : 0.5) * tall(x, y) ** 2 };
  };
  const put = (x, y, at, c, far = false) => {
    const type = kinds[c.q];
    out.push({ type, x, y, z: land.heightAt(x, y) - 2, rot: [0, 0, at], scale: type.num('Scale_Factor', 1) * c.k, far });
  };

  // Rows of towers, each a step further into the block than the last, along lines as far from its streets.
  const { N, R, inBlock } = P.fine,
    lean = (x, y) => {
      const gx = P.into(x + 50, y) - P.into(x - 50, y),
        gy = P.into(x, y + 50) - P.into(x, y - 50),
        l = Math.hypot(gx, gy);
      return l < 8 ? null : [gx / l, gy / l];
    };
  for (let ring = 0; ring < 5; ring++) {
    const deep = 58 + ring * 112;
    for (let j = 1; j < N - 1; j++)
      for (let i = 1; i < N - 1; i++) {
        if (Math.abs(inBlock[j * N + i] - deep) > 11) continue;
        let x = i * FINE - R,
          y = j * FINE - R,
          miss = 0;
        for (let step = 0; step < 400 && miss < 2; step++) {
          const g = lean(x, y),
            c = choose(x, y, ring),
            r = (size[c.q] * c.k) / 2;
          if (g) {
            // (to its own line: a wide one further back from the street)
            const d = Math.max(deep, r + 14) - P.into(x, y);
            if (Math.abs(d) > 60) break;
            x += g[0] * d;
            y += g[1] * d;
          }
          if (P.into(x, y) > r + 6 && fits(x, y, r) && Math.max(Math.abs(x), Math.abs(y)) < P.solid) {
            miss = 0;
            // (a yard in place of one now and then, behind the first row)
            const k = key(x, y);
            if (!near.has(k)) near.set(k, []);
            near.get(k).push({ x, y, r });
            if ((!ring || unit(x / 19, y / 17) > 0.3) && free(x, y, r)) put(x, y, g ? spin(-g[0], -g[1]) - 90 : 0, c);
          } else miss++;
          if (!g) break;
          x += -g[1] * (2 * r + 12);
          y += g[0] * (2 * r + 12);
        }
      }
  }
  // the grid's blocks: a low wall along each side that is a street of the grid, a tower alone in a square, and further out
  // than anyone flies, towers along their sides that are only seen
  const wall = db.type(WALL),
    line = (ax, ay, bx, by, inX, inY) => {
      const l = Math.hypot(bx - ax, by - ay),
        m = Math.max(1, Math.round(l / (WALL_LONG * 1.5)));
      for (let k = 0; k < m; k++) {
        const f = (k + 0.5) / m,
          x = ax + (bx - ax) * f,
          y = ay + (by - ay) * f,
          hx = ((bx - ax) / m) * 0.4,
          hy = ((by - ay) / m) * 0.4;
        if (inX || inY) if (![-1, 0, 1].every(e => P.kindAt(x + hx * e + inX * 24, y + hy * e + inY * 24) === 'block' && P.kindAt(x + hx * e - inX * 24, y + hy * e - inY * 24) === 'street')) continue;
        if (land.pads.some(p => Math.hypot(x - p.x, y - p.y) < p.r + 80)) continue;
        out.push({ type: wall, x, y, z: land.heightAt(x, y), rot: [0, 0, ax === bx ? 0 : 90], scale: 1, long: l / m / WALL_LONG });
      }
    };
  const edge = P.solid,
    most = SEEN + land.halfX;
  for (let i = 0; i + 1 < P.across.length; i++) {
    const x0 = P.across[i][1],
      x1 = P.across[i + 1][0],
      mx = (x0 + x1) / 2;
    if (Math.abs(mx) > most) continue;
    if (wall && Math.abs(mx) < edge && Math.abs(mx) > -land.place(0, 0).x) for (const y of P.canal) line(x0, y, x1, y, 0, 0);
    for (let j = 0; j + 1 < P.along.length; j++) {
      const y0 = P.along[j][1],
        y1 = P.along[j + 1][0],
        my = (y0 + y1) / 2,
        past = Math.max(Math.abs(mx) - land.halfX, Math.abs(my) - land.halfY);
      if (Math.abs(my) > most) continue;
      if (P.isSquare(i, j)) {
        const c = { q: kinds.length - 1 - ((i * 5 + j * 3 + 400) % Math.min(3, kinds.length)), k: 1.45 };
        if (P.kindAt(mx, my) === 'street' && P.room(mx, my) > 120 && past < SOLID - 400 && free(mx, my, 90)) put(mx, my, 0, c);
        continue;
      }
      if (wall && past < SOLID - 200) {
        line(x0 + 6, y0, x0 + 6, y1, 1, 0);
        line(x1 - 6, y0, x1 - 6, y1, -1, 0);
        line(x0, y0 + 6, x1, y0 + 6, 0, 1);
        line(x0, y1 - 6, x1, y1 - 6, 0, -1);
      }
      if (past < SOLID - 500) continue;
      // (further out there are fewer, and wider)
      const thin = Math.max(0, Math.min(1, (past - SOLID) / (SEEN - SOLID))),
        apart = 100 + 90 * thin;
      for (const [ax, ay, bx, by, at] of [
        [x0, y0 + 60, x1, y0 + 60, 180],
        [x0, y1 - 60, x1, y1 - 60, 0],
        [x0 + 60, y0 + 110, x0 + 60, y1 - 110, 90],
        [x1 - 60, y0 + 110, x1 - 60, y1 - 110, 270]
      ]) {
        const l = Math.hypot(bx - ax, by - ay),
          m = Math.floor(l / apart);
        for (let k = 0; k < m; k++) {
          const x = ax + ((bx - ax) * (k + 0.5)) / m,
            y = ay + ((by - ay) * (k + 0.5)) / m;
          if (Math.max(Math.abs(x) , Math.abs(y)) < P.solid) continue;
          const c = choose(x, y, 1);
          if (unit(x / 19, y / 17) < 0.12 + 0.3 * thin) continue;
          c.k *= 1 + 0.35 * thin;
          put(x, y, at, c, true);
        }
      }
    }
  }
  return out;
}

// What stands on the low walls along a city's streets, of all that stands there (`things`): masts, and a statue now and
// then. On the walls, so no street is any narrower for it.
export function onWalls(things) {
  const kinds = ['Prop_Urban_Antenna', 'Prop_Urban_Statue_A', 'Prop_Urban_Statue_B'].map(k => db.type(k)).filter(t => t?.has('Land_Model_Name')),
    out = [];
  if (!kinds.length) return out;
  things.forEach((w, k) => {
    if (w.type.name !== WALL || k % 3) return;
    const type = kinds[k % 12 ? 0 : 1 + (k % (kinds.length - 1 || 1))] || kinds[0];
    out.push({ type, name: type.name, x: w.x, y: w.y, z: w.z + WALL_TOP * w.scale, rot: [0, 0, w.rot[2]], scale: type.num('Scale_Factor', 1) });
  });
  return out;
}
