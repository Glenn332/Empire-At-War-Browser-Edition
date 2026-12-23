// The land past the edges of a land map a raid is fought on (sfland.js). It is made of regions, each some kilometres
// across and none like its neighbours, of the kinds the map itself has the makings of: other parts of the map, turned, and
// plains, ridges, tablelands, canyons, dunes, rock fields, woods, lakes and rivers, in the map's own colours, with far
// mountains in some directions and an open horizon in others. The same on every page and in every raid on that map, and as
// solid as it looks. Nothing of three.js here.
import { SRC_CELL, noise } from './sfland.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v),
  ss = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
// (as many layers as the land game's ground can have: terrain.js)
const SLOTS = 64;
const MADE = /concrete|urban|metal|street|panel|_floor/i,
  ROCKY = /rock|cliff|tower|rck/i,
  GREEN = /grass|moss|forest|grnd|flowr/i,
  SANDY = /sand|dirt|smth|salt/i,
  // (what a shore is made of: the pebbles and mud the maps lay by their rivers, or else sand)
  SHORE = [/riverbed|rivrock|mud/i, /sand|shore|beach/i];

export const BEYOND = {
  // how far apart the regions' middles are, how far they are shifted about, and how wide the joins are (units)
  size: 5600,
  shift: 0.36,
  join: 330,
  // how far past the map's edge its own mirror image gives way to them
  blend: 900,
  // a great lake lies past the battle's edge on two sides, where the map's water is open water: how far off its near shore
  // is, how long and how wide it is from its middle, and how high the hills behind it are (units)
  lake: { off: 520, long: 2900, wide: 1700, hills: [600, 1450] },
  // water is laid no further past the battle's edge than this
  wet: 6500
};

// `M`: { n, K, KZ, base, halfX, halfY, water } as sfland.js has them; `sample(gx, gy)` its height at a cell.
export function landBeyond(map, M, sample, salt) {
  const t = map.terrain,
    { n, K, KZ, base } = M,
    H = t.heights,
    many = n * n;
  // what the map is made of: its layers by how steep and how low they lie
  const layers = new Map();
  let steep = 0,
    under = 0;
  for (let j = 1; j < n - 1; j++)
    for (let i = 1; i < n - 1; i++) {
      const k = j * n + i,
        s = Math.hypot(H[k + 1] - H[k - 1], H[k + n] - H[k - n]) / (2 * SRC_CELL);
      if (s > 0.8) steep++;
      if (t.water?.mode && H[k] < t.water.level) under++;
      let L = layers.get(t.layerIndex[k]);
      if (!L) layers.set(t.layerIndex[k], (L = { id: t.layerIndex[k], n: 0, s: 0, h: 0, cell: k, best: 9 }));
      L.n++;
      L.s += s;
      L.h += H[k];
      // (a cell to stand for it: a level one in full light)
      const bad = s + (254 - t.shade[k]) / 60;
      if (bad < L.best) {
        L.best = bad;
        L.cell = k;
      }
    }
  const all = [...layers.values()]
    .map(L => ({ ...L, s: L.s / L.n, h: L.h / L.n, share: L.n / many, name: t.layers[L.id]?.texture || '' }))
    .filter(L => L.name && t.layers[L.id].kind !== 0)
    .sort((a, b) => b.n - a.n || a.id - b.id);
  const wild = all.filter(L => !MADE.test(L.name)),
    usable = wild.length ? wild : all,
    flats = usable.filter(L => L.s < 0.36 && L.share > 0.012).slice(0, 7);
  if (!flats.length) flats.push(usable[0] || { cell: 0, name: '' });
  const rock = usable.filter(L => L.share > 0.006 && (L.s > 0.5 || ROCKY.test(L.name))).sort((a, b) => b.s * Math.sqrt(b.share) * (ROCKY.test(b.name) ? 2 : 1) - a.s * Math.sqrt(a.share) * (ROCKY.test(a.name) ? 2 : 1))[0] || flats[0],
    // (the lowest that covers some of the map, if any does: a dab of another, somewhere, would not go with the ground beside it)
    shore = [0.01, 0].flatMap(least => SHORE.map(kind => usable.filter(L => kind.test(L.name) && L.share > least).sort((a, b) => a.h - b.h)[0])).find(Boolean) || flats[0];
  // (Laid over kilometres, one picture shows as a grid. So each ground lies in patches turned and sized differently, and
  // rock on the way its face looks, or it would be drawn out down it: more layers, as places of no other use.)
  const more = [],
    lay = (L, over) => {
      const from = t.layers[L.id];
      if (!from || used.size + more.length >= SLOTS - 1 || t.layers.length + more.length > 254) return L.cell;
      more.push({ ...from, ...over(from) });
      return many + more.length - 1;
    },
    used = new Set(t.layerIndex),
    TURN = Math.PI / 2;
  rock.faces = [0, 1, 2, 3].map(k => [1.45, 0.95].map((size, i) => lay(rock, l => ({ turn: k * TURN + 0.16 * i, tilt: 0.95 - 0.12 * i, tile: (l.tile || 215) * size }))));
  for (const L of flats)
    L.cells = L.cells || [
      L.cell,
      lay(L, l => ({ turn: (l.turn || 0) + 2.1, tile: (l.tile || 215) * 1.5, diffuse: l.diffuse.map(c => c * 0.94) })),
      lay(L, l => ({ turn: (l.turn || 0) + 4, tile: (l.tile || 215) * 0.8 })),
      lay(L, l => ({ turn: (l.turn || 0) + 5.3, tile: (l.tile || 215) * 2.1, diffuse: l.diffuse.map(c => c * 0.97) }))
    ];
  // (the hills behind a lake are seen whole, from far off: rock three times as large, or it would show as wallpaper)
  const vast = M.water !== null && t.water.on && under > many * 0.01 ? [0, 1, 2, 3].map(k => lay(rock, l => ({ turn: k * TURN + 0.3, tilt: 0.9, tile: (l.tile || 215) * 4.3 }))) : null;
  const terrain = {
    ...t,
    layers: [...t.layers, ...more],
    layerIndex: Uint8Array.from([...t.layerIndex, ...more.map((l, k) => t.layers.length + k)]),
    shade: Uint8Array.from([...t.shade, ...more.map(() => 254)])
  };
  const sorted = Float32Array.from(H).sort(),
    R = clamp((sorted[Math.floor(0.95 * (many - 1))] - sorted[Math.floor(0.05 * (many - 1))]) * KZ, 180, 640),
    W = M.water,
    trees = map.objects.filter(o => /(?<!s)tree|palm|maple|(?<!s)pine|canopy/i.test(o.type.name)).length,
    rocks = map.objects.filter(o => /rock|crystal|boulder/i.test(o.type.name)).length;
  // the kinds of country it can have
  const pool = ['map', 'plain', 'ridge'];
  if (W !== null && under > many * 0.01) pool.push('lake', 'river');
  else pool.push('canyon');
  // (tablelands are of dry country: among round green hills they are boxes)
  if (steep > many * 0.03 && /desert|volcan/i.test(map.terrainType || '')) pool.push('mesa');
  if (trees > 60) pool.push('wood');
  if (/desert|volcan/i.test(map.terrainType || '') || flats.filter(L => SANDY.test(L.name)).length > 2) pool.push('dunes');
  if (rocks > 60) pool.push('rocks');
  pool.push('map');
  const roll = (a, b, k) => (noise(a * 3.17 + k * 7.31 + salt, b * 2.71 - k * 5.13 - salt) + 1) / 2;
  const own = new Float32Array(many); // (1 where the map is built on)
  for (let k = 0; k < many; k++) own[k] = MADE.test(t.layers[t.layerIndex[k]]?.texture || '') ? 1 : 0;

  const cache = new Map();
  const regionOf = (ix, iy) => {
    const key = ix * 4096 + iy;
    let r = cache.get(key);
    if (r) return r;
    const h = k => (roll(ix, iy, k) * 7919.37) % 1;
    r = { ix, iy, x: (ix + 0.5 + (h(1) - 0.5) * 2 * BEYOND.shift) * BEYOND.size, y: (iy + 0.5 + (h(2) - 0.5) * 2 * BEYOND.shift) * BEYOND.size, ang: h(3) * Math.PI * 2, id: h(4) };
    const len = pool.length;
    r.kind = pool[(((2 * ix + 3 * iy + Math.floor(salt)) % len) + len) % len];
    if ((r.kind === 'lake' || r.kind === 'river') && Math.max(Math.abs(r.x) - M.halfX, Math.abs(r.y) - M.halfY) > BEYOND.wet - BEYOND.size * 0.6) r.kind = trees > 60 ? 'wood' : 'plain';
    // the part of the map it is, if it is one: the least built on of some
    if (r.kind === 'map') {
      let least = Infinity;
      for (let k = 0; k < 10; k++) {
        const gx = n * (0.28 + 0.44 * h(10 + k)),
          gy = n * (0.28 + 0.44 * h(30 + k));
        let b = 0;
        for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) b += own[clamp(Math.round(gy + j * 12), 0, n - 1) * n + clamp(Math.round(gx + i * 12), 0, n - 1)];
        if (b < least) {
          least = b;
          r.gx = gx;
          r.gy = gy;
        }
      }
    }
    // the grounds it has
    const like = { wood: GREEN, dunes: SANDY, rocks: ROCKY, lake: GREEN, river: GREEN }[r.kind],
      liked = like ? flats.filter(L => like.test(L.name)) : [],
      soft = flats.filter(L => !ROCKY.test(L.name)),
      list = liked.length ? liked : soft.length > 1 && !/ridge|mesa|canyon/.test(r.kind) ? soft : flats;
    r.main = list[Math.floor(h(5) * list.length)];
    r.alt = flats[Math.floor(h(6) * flats.length)];
    r.third = flats[Math.floor(h(7) * flats.length)];
    r.c = Math.cos(r.ang);
    r.s = Math.sin(r.ang);
    cache.set(key, r);
    return r;
  };

  // The great lakes: on the side a pilot over the battle sees most of one from, and on another. In a lake's own terms `v`
  // is away from the battle and `u` along its shore.
  const G = BEYOND.lake,
    lakes = [];
  if (W !== null && t.water.on && under > many * 0.01) {
    const sides = [];
    for (let k = 0; k < 24; k++) {
      const c = Math.cos((k * Math.PI) / 12),
        s = Math.sin((k * Math.PI) / 12),
        edge = Math.min(Math.abs(c) > 0.01 ? M.halfX / Math.abs(c) : Infinity, Math.abs(s) > 0.01 ? M.halfY / Math.abs(s) : Infinity),
        side = { c, s, id: 0.37 * k, kind: 'lake', x: c * (edge + G.off + G.wide), y: s * (edge + G.off + G.wide), open: 0 };
      // (how much of it is seen over the ground between, from a few places over the battle)
      for (const from of [0, 0.35, 0.7])
        for (const aside of [-0.3, 0, 0.3]) {
          const at = edge * from,
            x = at * c - aside * edge * s,
            y = at * s + aside * edge * c,
            eye = Math.max(M.height(x, y), W) + 260;
          let up = -9;
          for (let q = 1; q <= 14; q++) {
            const g = ((edge - at) * q) / 14;
            up = Math.max(up, (Math.max(M.height(x + g * c, y + g * s), W) - eye) / g);
          }
          side.open += clamp(((W - eye) / (edge - at + G.off + G.wide) - up) * 8, -1, 0.3);
        }
      sides.push(side);
    }
    sides.sort((a, b) => b.open - a.open || a.id - b.id);
    lakes.push(sides[0]);
    const other = sides.find(q => q.c * sides[0].c + q.s * sides[0].s < -0.3);
    if (other) lakes.push(other);
    for (const L of lakes) {
      const liked = flats.filter(l => GREEN.test(l.name)),
        soft = flats.filter(l => !ROCKY.test(l.name));
      L.main = liked[0] || soft[0] || flats[0];
      L.alt = soft[1] || flats[0];
      L.third = flats[flats.length - 1];
      L.ang = Math.atan2(L.s, L.c);
    }
  }
  // How far (x, y) is from the middle of lake `L`, its shore being 1.
  const lakeAt = (L, x, y) => {
    const dx = x - L.x,
      dy = y - L.y,
      v = dx * L.c + dy * L.s,
      u = dy * L.c - dx * L.s;
    L.v = v / G.wide;
    return Math.hypot(u / G.long, v / G.wide) + 0.2 * noise(x / 1150 + L.id, y / 1150) + 0.08 * noise(x / 380, y / 380 + L.id);
  };
  const lakeOf = (x, y) => (Math.max(Math.abs(x) - M.halfX, Math.abs(y) - M.halfY) > 200 ? lakes.find(L => lakeAt(L, x, y) < 2.1) : undefined);
  // Lays them over the height `z` at (x, y): a deep bed, low banks towards the battle, and hills rising behind.
  const withLakes = (x, y, z) => {
    for (const L of lakes) {
      const q = lakeAt(L, x, y);
      if (q > 2.9) continue;
      // (none of it over the battle's own ground)
      const out = Math.max(Math.abs(x) - M.halfX, Math.abs(y) - M.halfY),
        back = ss(-0.35, 0.45, L.v),
        // (no two alike: their tops are laid out askew, broad and narrow by turns, some sharp and most of them round)
        wx = x + 900 * noise(x / 2600 + 3, y / 2600 - L.id),
        wy = y + 900 * noise(x / 2600 - L.id, y / 2600 + 8),
        broad = ss(-0.3, 0.3, noise(x / 3100 + 17, y / 3100 + L.id)),
        n = noise(wx / 1250 + L.id, wy / 1250) * (1 - broad) + noise(wx / 2300, wy / 2300 + L.id) * broad + 0.25 * noise(x / 520, y / 520),
        round = 0.05 + 0.3 * ss(-0.35, 0.25, noise(x / 1900 - 7, y / 1900 + L.id)),
        f = 1 - Math.sqrt(n * n + round * round) + round * 0.7,
        hills = (G.hills[0] + (G.hills[1] - G.hills[0]) * ss(-0.6, 0.6, noise(wx / 1700 + 5, wy / 1700 + L.id))) * (0.4 + 0.6 * f * f) + 110 * noise(x / 430, y / 430) + 45 * noise(x / 190, y / 190),
        bank = W + 16 + 26 * ss(1, 1.5, q) + 0.05 * R * (1 + noise(x / 700, y / 700)) * ss(1.05, 1.5, q),
        land = bank + back * hills * ss(1, 1.92, q),
        lake = W - 70 + (land - W + 70) * ss(0.93, 1.04, q);
      z += (lake - z) * (1 - ss(1.9, 2.8, q)) * ss(-40, 460, out);
    }
    return z;
  };

  // The height of region `r`'s country at (x, y).
  const low = W === null ? -Infinity : W + 34;
  const plain = (x, y) => 0.05 * R * noise(x / 900, y / 900) + 0.13 * R * noise(x / 2700 + 5, y / 2700) + 0.012 * R * noise(x / 170, y / 170);
  const countryAt = (r, x, y) => {
    const u = x * r.c + y * r.s,
      v = y * r.c - x * r.s;
    switch (r.kind) {
      case 'map': {
        const dx = (x - r.x) / K / SRC_CELL,
          dy = (y - r.y) / K / SRC_CELL;
        return (sample(r.gx + dx * r.c - dy * r.s, r.gy + dx * r.s + dy * r.c) - base) * KZ;
      }
      case 'ridge': {
        const f = 1 - Math.abs(noise(u / 1050 + 0.25 * noise(v / 800, u / 800), v / 3600));
        return Math.max(low, plain(x, y)) + R * 1.05 * ss(0.5, 1, f) * (0.7 + 0.45 * noise(x / 620, y / 620));
      }
      case 'mesa': {
        const f = 0.72 * noise(x / 1500, y / 1500) + 0.28 * noise(x / 480 + 9, y / 480);
        return Math.max(low, plain(x, y) * 0.7) + R * (0.55 * ss(0.04, 0.17, f) + 0.42 * ss(0.33, 0.45, f)) + 0.03 * R * noise(x / 260, y / 260);
      }
      case 'canyon': {
        const c = Math.abs(noise(u / 1900, v / 1900) + 0.28 * noise(x / 560, y / 560));
        return plain(x, y) + R * (0.42 * ss(0.05, 0.13, c) + 0.2 * ss(0.17, 0.22, c)) - 0.16 * R;
      }
      case 'river': {
        const c = Math.abs(noise(u / 3800, v / 1500) + 0.16 * noise(x / 640, y / 640)),
          dry = Math.max(low, plain(x, y) + 0.05 * R),
          valley = low + (dry - low) * ss(0.07, 0.34, c);
        return W - 42 + (valley - W + 42) * ss(0.05, 0.11, c);
      }
      case 'lake': {
        const b = 0.7 * noise(x / 1900 + r.id * 50, y / 1900) + 0.3 * noise(x / 620, y / 620);
        return Math.max(W - 70, W + 14 + R * 0.42 * (b - 0.1));
      }
      case 'wood':
        return Math.max(low, 0.17 * R * noise(x / 1500, y / 1500 + 3) + 0.07 * R * noise(x / 520, y / 520) + 0.04 * R);
      case 'dunes': {
        const d = 1 - Math.abs(noise(u / 380 + 0.5 * noise(v / 700, u / 700), v / 1500));
        return Math.max(low, plain(x, y) * 0.8) + R * 0.2 * d * d * (0.7 + 0.5 * noise(x / 1300, y / 1300));
      }
      case 'rocks':
        return Math.max(low, plain(x, y)) + R * 0.34 * ss(0.34, 0.62, noise(x / 430, y / 430)) + R * 0.03 * noise(x / 120, y / 120);
      default:
        return Math.max(low, plain(x, y));
    }
  };

  // The regions about (x, y), the likeliest first in `near`, each with its share in `part`.
  const near = [],
    part = [];
  const about = (x, y) => {
    const wx = x + 700 * noise(x / 2100 + 7.7, y / 2100) + 160 * noise(x / 420, y / 420 + 3),
      wy = y + 700 * noise(x / 2100 - 3.1, y / 2100 + 11) + 160 * noise(x / 420 + 8, y / 420),
      ix = Math.floor(wx / BEYOND.size),
      iy = Math.floor(wy / BEYOND.size);
    near.length = part.length = 0;
    let least = Infinity;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const r = regionOf(ix + i, iy + j),
          d = Math.hypot(r.x - wx, r.y - wy);
        r.d = d;
        near.push(r);
        if (d < least) least = d;
      }
    near.sort((a, b) => a.d - b.d);
    let sum = 0,
      k = 0;
    for (; k < near.length && k < 4; k++) {
      const w = Math.exp(-(near[k].d - least) / BEYOND.join);
      if (w < 0.02) break;
      part.push(w);
      sum += w;
    }
    near.length = k;
    for (let i = 0; i < k; i++) part[i] /= sum;
  };
  const heightAt = (x, y) => {
    about(x, y);
    let z = 0;
    for (let i = 0; i < near.length; i++) z += part[i] * countryAt(near[i], x, y);
    return z;
  };
  const regionAt = (x, y) => {
    const L = lakeOf(x, y);
    if (L) return L;
    about(x, y);
    return near[0];
  };
  // Which way the ground's picture lies at (x, y), and the map's cell `c` as it lies there.
  const plainer = flats.filter(L => !ROCKY.test(L.name)),
    bare = plainer.length ? plainer : flats;
  const lie = new Map(flats.map(L => [L.id, L.cells]));
  const turnAt = (x, y) => {
    // (patches hardly wider than the picture itself, so it is seldom seen twice alike side by side)
    const rag = 0.3 * noise(x / 85, y / 85 + 17);
    return (noise(x / 290 + 21, y / 290) + rag > 0 ? 1 : 0) + (noise(x / 330 - 40, y / 330 + 9) - rag > 0 ? 2 : 0);
  };
  const vary = (c, x, y) => {
    const k = turnAt(x, y);
    return (k && lie.get(t.layerIndex[c])?.[k]) || c;
  };
  // The map's cell whose texture the ground at (x, y) has, where it is this steep and this high.
  // `wetBy(d)`: whether there is water within about `d` of it.
  const cellAt = (x, y, sx, sy, z, wetBy) => {
    // (where the hills behind a lake are of the ground at their foot, it lies one way all over them: turned another way it is
    // darker, and that far off each patch of it a square)
    const behind = W !== null && z > W + 30 ? lakeOf(x, y) : null,
      least = behind && behind.main.id === rock.id && behind.v > -0.2 ? 0.1 : 0.6;
    if (Math.hypot(sx, sy) > least + 0.12 * noise(x / 110, y / 110)) {
      const way = Math.abs(sx) > Math.abs(sy) ? (sx < 0 ? 1 : 3) : sy < 0 ? 0 : 2;
      if (behind && behind.v > -0.2) return vast[way];
      return rock.faces[way][noise(x / 260 + 5, y / 260) + 0.4 * noise(x / 90, y / 90) > 0 ? 1 : 0];
    }
    if (W !== null && z < W + 70 && (z < W || wetBy(95 + 60 * noise(x / 130, y / 130)))) return shore.cell;
    about(x, y);
    // (the joins wander)
    let r = near[0];
    if (near.length > 1 && part[1] + 0.3 * noise(x / 190 + 4, y / 190) > part[0]) r = near[1];
    r = lakeOf(x, y) || r;
    if (r.kind === 'map') {
      const dx = (x - r.x) / K / SRC_CELL,
        dy = (y - r.y) / K / SRC_CELL,
        c = M.cell(r.gx + dx * r.c - dy * r.s, r.gy + dx * r.s + dy * r.c);
      if (!own[c]) return vary(c, x, y);
    }
    // (ragged patches, some kilometre across)
    const rag = 0.34 * noise(x / 310 + 9, y / 310) + 0.16 * noise(x / 120, y / 120 + 5),
      a = 0.6 * noise(x / 1500 + r.id * 40, y / 1500) + rag,
      b = 0.6 * noise(x / 1100, y / 1100 - r.id * 30) - rag;
    // (rock laid flat is seen as rows of its own cracks: other ground shows through it)
    const L = a > 0.27 ? r.alt : b > 0.33 ? r.third : r.main,
      soil = ROCKY.test(L.name) && noise(x / 210 - 11, y / 210) + 0.5 * noise(x / 75, y / 75) > 0.15;
    return (soil ? bare[Math.floor(r.id * 97) % bare.length] : L).cells[turnAt(x, y)];
  };
  // How high the far mountains rise in the direction of (x, y): none in some.
  const range = (x, y) => {
    const l = Math.hypot(x, y) || 1;
    return ss(-0.2, 0.35, noise((x / l) * 1.9 + salt, (y / l) * 1.9 - salt));
  };
  // The places past the edges where a thing at cell (ox, oy) of the map stands again, in the regions that are parts of it.
  const again = (ox, oy, reach, each) => {
    const far = Math.max(M.halfX, M.halfY) + reach,
      most = Math.ceil(far / BEYOND.size) + 1;
    for (let ix = -most; ix <= most; ix++)
      for (let iy = -most; iy <= most; iy++) {
        const r = regionOf(ix, iy);
        if (r.kind !== 'map') continue;
        const gx = ox - r.gx,
          gy = oy - r.gy,
          x = r.x + (gx * r.c + gy * r.s) * SRC_CELL * K,
          y = r.y + (gy * r.c - gx * r.s) * SRC_CELL * K;
        if (Math.abs(x - r.x) + Math.abs(y - r.y) < BEYOND.size * 1.6 && regionAt(x, y) === r) each(x, y);
      }
  };
  return { terrain, beach: shore.cell, heightAt, cellAt, vary, made: c => own[c] > 0, regionAt, range, again, regionOf, lakes, withLakes, kinds: pool };
}

// What stands past the edges besides the map's own things again: `put(type, x, y, turn, size)` for each. By the kind of
// country: woods with clearings, rocks where it is rocky, and here and there a few of the map's buildings together.
export function sowBeyond(land, classes, reach, treesTo, put) {
  const { beyond, halfX, halfY } = land,
    STEP = 150,
    pick = (list, u) => list[Math.floor(u * list.length) % list.length];
  // how much of each a place of each kind has: trees, rocks, low plants
  const HAS = {
    plain: [0.03, 0.03, 0.2],
    ridge: [0.12, 0.1, 0.1],
    mesa: [0.05, 0.12, 0.1],
    canyon: [0.04, 0.14, 0.08],
    river: [0.14, 0.06, 0.22],
    lake: [0.16, 0.06, 0.2],
    wood: [0.95, 0.02, 0.14],
    dunes: [0, 0.03, 0.03],
    rocks: [0.02, 0.4, 0.1]
  };
  const u = (x, y, k) => (((noise(x * 0.0131 + k * 3.7, y * 0.0137 - k * 1.9) + 1) / 2) * 7919.7) % 1;
  for (let i = -Math.ceil((halfX + treesTo) / STEP); i * STEP < halfX + treesTo; i++)
    for (let j = -Math.ceil((halfY + treesTo) / STEP); j * STEP < halfY + treesTo; j++) {
      const x = (i + u(i * 91, j * 57, 1) - 0.5) * STEP,
        y = (j + u(i * 53, j * 97, 2) - 0.5) * STEP;
      if (!land.isBeyond(x, y)) continue;
      const past = Math.max(Math.abs(x) - halfX, Math.abs(y) - halfY),
        r = beyond.regionAt(x, y),
        has = HAS[r.kind];
      if (!has) continue;
      const a = u(i * 31, j * 71, 3),
        turn = 360 * u(i * 17, j * 29, 4),
        size = 0.85 + 0.35 * u(i * 13, j * 19, 5),
        // (woods have clearings, and thin out)
        thick = r.kind === 'wood' ? (noise(x / 640, y / 640 + 20) > -0.22 ? 1 : 0.05) : noise(x / 520 + 60, y / 520) > 0.05 ? 1.7 : 0.35;
      if (classes.tree.length && a < has[0] * thick) put(pick(classes.tree, u(i * 7, j * 11, 6)), x, y, turn, size);
      else if (past < reach && classes.rock.length && a > 1 - has[1] * thick) put(pick(classes.rock, u(i * 7, j * 11, 6)), x, y, turn, size);
      else if (past < reach && classes.soft.length && a > 0.45 && a < 0.45 + has[2] * thick) put(pick(classes.soft, u(i * 7, j * 11, 6)), x, y, turn, size);
    }
  // (one lot of buildings, as they stand together on the map, in a few of the plains)
  if (!classes.lots.length) return;
  const most = Math.ceil((Math.max(halfX, halfY) + reach) / BEYOND.size) + 1;
  let n = 0;
  for (let ix = -most; ix <= most; ix++)
    for (let iy = -most; iy <= most; iy++) {
      const r = beyond.regionOf(ix, iy);
      if (!/plain|rocks|dunes|wood/.test(r.kind) || r.id > 0.55 || n >= 4) continue;
      if (Math.max(Math.abs(r.x) - halfX, Math.abs(r.y) - halfY) > reach - 500 || !land.isBeyond(r.x, r.y)) continue;
      const lot = classes.lots[n++ % classes.lots.length];
      for (const o of lot) put(o, r.x + (o.dx * r.c - o.dy * r.s), r.y + (o.dx * r.s + o.dy * r.c), o.turn + (r.ang * 180) / Math.PI, 1, true);
    }
}
