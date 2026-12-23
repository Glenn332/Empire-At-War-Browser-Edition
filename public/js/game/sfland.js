// The ground of a Starfighter battle fought over a land map (Deep Strike's Ground Base target): the
// map's heightfield, scaled up and carried on past its edges, as numbers. What is drawn
// (sflandview.js) and what craft and shots hit are the same grid, so nothing is ever flown into that is not seen. No
// three.js and no page here, so a battle thread or a headless run can make the same ground from the same map.
//
// Land maps are small beside space ones, and three things in them have three sizes of their own (measured 2026-12-22):
// soldiers are drawn at about 8 units a metre, walkers and tanks at about 4.6, and the modes' craft at 1.68. So
//   the ground is spread LAND.ground times across, which brings a map up to a Deep Strike's battle;
//   its heights grow LAND.height times, the same, so hills keep their shape;
//   what stands on it (sflandthings.js) keeps its own size, at its spread-out place.

import { cityOf, cityPlan } from './sflandcity.js';
import { BEYOND, landBeyond } from './sflandbeyond.js';
import { shapeGround } from './sflandshape.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const ease = t => t * t * (3 - 2 * t);
export const SRC_CELL = 20; // (a land map's own grid: terrain.js CELL)

// The model `type` has on land map `map`: a mod's own for its kind of terrain, or its usual one. (As land.js
// landModelName, which a battle thread cannot load; test-sf-ground-raid.mjs holds the two together.)
export function landModelOf(type, map) {
  const usual = type.str('Land_Model_Name');
  if (!usual || !map?.terrainType || !type.raw?.('Land_Terrain_Model_Mapping')) return usual;
  const L = type.list('Land_Terrain_Model_Mapping');
  for (let i = 0; i + 1 < L.length; i += 2) if (L[i].toUpperCase() === map.terrainType.toUpperCase()) return L[i + 1];
  return usual;
}

export const LAND = {
  ground: 2,
  // (less for a map this makes larger than so many units across: a mod may have some of twice the usual size)
  widest: 11200,
  height: 2,
  cell: 40, // the ground's grid, over the battle and `margin` past it on every side (units)
  margin: 3400,
  // past that, lines each `grow` times further apart than the last, out to `reach`
  grow: 1.07,
  reach: 60000,
  // past the map's own edge (sflandbeyond.js), from here to there, far mountains rise in some directions, this high
  hillsFrom: 2500,
  hillsTo: 16000,
  hills: 1500,
  // an AI craft keeps this far above the highest ground within `look` of it
  clear: 70,
  look: 240,
  // the battle's ceiling, over the highest ground of the battle
  ceiling: 1100,
  // how fast into the ground, or anything standing on it, destroys a craft: this share of its top speed (sflandhit.js)
  deadly: 0.6
};

// The land maps a ground raid is fought on: big enough at LAND.ground times their size, with ground worth flying low
// over and room for a base (the full list, with reasons, is in the private notes).
export const LAND_MAPS = [
  '_MP_LAND_GEONOSIS.TED',
  '_MP_LAND_DANTOOINE.TED',
  '_MP_LAND_ENDOR.TED',
  '_MP_LAND_KESSEL.TED',
  '_MP_LAND_MANDALORE.TED',
  '_MP_LAND_CORELLIA.TED',
  // Thrawn's Revenge and Fall of the Republic
  '_MP_LAND_HOTH_ECHO_BASE.TED',
  '_MP_LAND_UKIO.TED',
  '_MP_LAND_ALDHANI.TED',
  '_MP_LAND_TR_MOORJA.TED',
  '_MP_LAND_WISTRIL.TED',
  // Empire at War Remake, whose own versions of the first six are empty
  'L FRONTLINE AUTUMN FIELDS.TED',
  'L FRONTLINE MOS ALAMOS.TED',
  'L FRONTLINE WINTERSCAPE.TED'
];
// The names of those whose own files have none: they are campaign maps. (Muunilinst, a city, is not on the list yet; it
// is flown by its whole file name, ?dsmap=_LAND_PLANET_MUUNILINST_01.TED.)
export const LAND_NAMES = { '_LAND_PLANET_MUUNILINST_01.TED': 'Muunilinst' };

// Whether `setup` is a ground raid.
export const wantsLand = setup => setup?.starfighterMode === 'deep_strike' && setup.sfOptions?.variant === 'ground';

// The land map of the place battle map `map` is at, if there is one a raid is fought on.
export function landMapNear(map) {
  const place = String(map?.planet || '').toUpperCase();
  return (place && LAND_MAPS.find(m => m === '_MP_LAND_' + place + '.TED')) || null;
}

// The land map `setup`'s raid is fought over: the one its set-up has, or its own map when that is one, or the one the
// address names (?dsmap=, any part of its name; a whole file name is taken as it is, for trying a map outside the
// list), or the one of the place its map is at, or else any of them, by the battle's seed. `maps`: those this game has.
export function landMapFor(setup, map = null, maps = LAND_MAPS) {
  const o = setup.sfOptions || {};
  if (o.landMap?.toUpperCase().endsWith('.TED')) return o.landMap;
  const want = (o.landMap || (typeof location === 'undefined' ? '' : new URLSearchParams(location.search).get('dsmap')) || '').toUpperCase();
  if (want.endsWith('.TED')) return want;
  const named = want && maps.find(m => m.includes(want));
  if (named) return named;
  const own = String(setup.mapFile || '').toUpperCase();
  if (LAND_MAPS.includes(own)) return own;
  const seed = Number.isFinite(setup.seed) ? setup.seed : Math.random() * 4294967296;
  const near = landMapNear(map);
  return maps.includes(near) ? near : maps[(Math.imul(seed, 2654435761) >>> 0) % maps.length];
}

// Smooth noise from -1 to 1, the same everywhere for the same place.
function hash(ix, iy) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function noise(x, y) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    fx = ease(x - ix),
    fy = ease(y - iy);
  const a = hash(ix, iy),
    b = hash(ix + 1, iy),
    c = hash(ix, iy + 1),
    d = hash(ix + 1, iy + 1);
  return ((a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy) * 2 - 1;
}

// How free the ground of `map` is to be cut back by its water: 0 by anything it has standing there but plants and rocks, 1
// a way off. `to(x, y)`: a place on the map in the battle's units.
function freeOf(map, to) {
  const CELL = 400,
    near = [130, 330],
    grid = new Map();
  for (const o of map.objects) {
    if (!o.type || !/^(W_)?Prop|Structure|Building/i.test(o.type.tag) || /tree|bush|fern|palm|maple|pine|cattail|weed|grass|grnd|groundcover|canopy|plant|vine|rock|boulder/i.test(o.type.name)) continue;
    const at = to(o.pos[0], o.pos[1]),
      key = Math.floor(at[0] / CELL) + '|' + Math.floor(at[1] / CELL);
    grid.set(key, [...(grid.get(key) || []), at]);
  }
  return (x, y) => {
    let d = near[1];
    const i = Math.floor(x / CELL),
      j = Math.floor(y / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const p of grid.get(i + a + '|' + (j + b)) || []) d = Math.min(d, Math.hypot(p[0] - x, p[1] - y));
    return clamp((d - near[0]) / (near[1] - near[0]), 0, 1);
  };
}

// The ground made from a land map (ted.js loadMap), its middle at (0, 0).
export function makeLand(map, opts = {}) {
  const O = { ...LAND, ...opts },
    t = map.terrain,
    n = t.size,
    less = O.city ? 1 : Math.min(1, O.widest / (O.ground * Math.max(map.playMax[0] - map.playMin[0], map.playMax[1] - map.playMin[1])));
  O.ground *= less;
  O.height *= less;
  const K = O.ground,
    KZ = O.height,
    H = t.heights;
  // the battle: the map's play area, spread out
  const w = map.playMax[0] - map.playMin[0],
    d = map.playMax[1] - map.playMin[1],
    cx = (map.playMin[0] + map.playMax[0]) / 2,
    cy = (map.playMin[1] + map.playMax[1]) / 2,
    // (a small city's battle goes on into the city past its edge)
    halfX = Math.max(O.half || 0, (w * K) / 2),
    halfY = Math.max(O.half || 0, (d * K) / 2);
  // heights are kept from the map's middling ground, so the battle lies about height 0 as one in space does
  const sorted = Float32Array.from(H).sort(),
    base = sorted[sorted.length >> 1];
  const city = O.city ? cityPlan(map, O, cx, cy) : null;
  const last = n - 1.001,
    period = 2 * (n - 1);
  // (a place past an edge is the one as far inside it)
  const mir = v => {
    v = ((v % period) + period) % period;
    return clamp(v > n - 1 ? period - v : v, 0, last);
  };
  const sample = (gx, gy, H = t.heights) => {
    gx = mir(gx);
    gy = mir(gy);
    const ix = gx | 0,
      iy = gy | 0,
      fx = gx - ix,
      fy = gy - iy,
      i = iy * n + ix;
    return (H[i] * (1 - fx) + H[i + 1] * fx) * (1 - fy) + (H[i + n] * (1 - fx) + H[i + n + 1] * fx) * fy;
  };
  // the map's own edges in the battle's units, and how far past them (x, y) is
  const x0 = -cx * K,
    x1 = ((n - 1) * SRC_CELL - cx) * K,
    y0 = -cy * K,
    y1 = ((n - 1) * SRC_CELL - cy) * K;
  const past = (x, y) => Math.hypot(Math.max(0, x0 - x, x - x1), Math.max(0, y0 - y, y - y1));
  // the land past them (sflandbeyond.js), and how much of the ground at (x, y) is that: the map's own mirror image, which
  // meets it without a step, soon gives way to it
  const wetAt = t.water?.mode ? (t.water.level - base) * KZ : null,
    salt = [...String(map.file || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7) / 10,
    beyond = city ? null : landBeyond(map, { n, K, KZ, base, halfX, halfY, water: wetAt, height: (x, y) => (sample((x / K + cx) / SRC_CELL, (y / K + cy) / SRC_CELL) - base) * KZ, cell: (gx, gy) => Math.round(mir(gy)) * n + Math.round(mir(gx)) }, sample, salt),
    mixOf = (x, y, far) => ease(clamp((far + 330 * noise(x / 700, y / 700) * clamp(far / 330, 0, 1)) / BEYOND.blend, 0, 1));
  const raw = (x, y) => {
    if (city) return (city.heightAt(x, y, (heights, gx, gy) => sample(gx, gy, heights)) - base) * KZ;
    let z = (sample((x / K + cx) / SRC_CELL, (y / K + cy) / SRC_CELL) - base) * KZ;
    const far = past(x, y);
    if (far > 0) {
      const m = mixOf(x, y, far);
      if (m > 0) z += (beyond.heightAt(x, y) - z) * m;
    }
    z = beyond.withLakes(x, y, z);
    if (far > O.hillsFrom) {
      const up = ease(clamp((far - O.hillsFrom) / (O.hillsTo - O.hillsFrom), 0, 1)) * beyond.range(x, y),
        // (ridges: noise folded about its middle, at three sizes)
        r = (1 - Math.abs(noise(x / 7000, y / 7000))) * 0.6 + (1 - Math.abs(noise(x / 2600 + 31, y / 2600))) * 0.28 + (1 - Math.abs(noise(x / 1100, y / 1100 + 57))) * 0.12;
      z += up * O.hills * Math.max(0, r - 0.42) * 1.7;
    }
    return z;
  };
  // whether the ground at (x, y) is the land past the map
  const isBeyond = (x, y) => {
    const far = past(x, y);
    return far > 0 && mixOf(x, y, far) > 0.5;
  };
  // the texture layer and baked shade of the ground at (x, y): the map's own at the nearest of its corners
  const wetBy = (x, y, r) => [0, 1, 2, 3, 4, 5].some(k => heightAt(x + r * Math.cos(k * 1.047), y + r * Math.sin(k * 1.047)) < wetAt);
  const painted = (x, y) => beyond.cellAt(x, y, (heightAt(x + 30, y) - heightAt(x - 30, y)) / 60, (heightAt(x, y + 30) - heightAt(x, y - 30)) / 60, heightAt(x, y), r => wetBy(x, y, r));
  const cellAt = (x, y) => {
    if (city) return city.cellAt(x, y);
    if (isBeyond(x, y)) return painted(x, y);
    // (a map's file goes on past its play area with one ground, or a straight strip of another, that nobody was to see: it
    // is painted like the land past it, but for what is built there)
    const c = Math.round(mir((y / K + cy) / SRC_CELL)) * n + Math.round(mir((x / K + cx) / SRC_CELL)),
      sea = shore ? shore[gapOf(Y, inY, y + C / 2) * nx + gapOf(X, inX, x + C / 2)] : Infinity,
      out = Math.max(Math.abs(x) - (w * K) / 2, Math.abs(y) - (d * K) / 2);
    if (out + 260 * noise(x / 520 + 3, y / 520) + 90 * noise(x / 140, y / 140) > 130 && !beyond.made(c)) return painted(x, y);
    // (its beaches are sand, or the nearest it has to it)
    if (sea < 85 + 45 * noise(x / 150, y / 150 + 6) && !beyond.made(c)) return beyond.beach;
    return beyond.vary(c, x, y);
  };
  // Where past the map's edges a thing at (px, py) on the map stands again: `each(x, y)` for every place within `reach` of
  // the battle whose ground is that part of the map, or its mirror image by the edge.
  const again = (px, py, reach, each) => {
    const side = (n - 1) * SRC_CELL;
    for (const qx of [px, -px, 2 * side - px])
      for (const qy of [py, -py, 2 * side - py]) {
        const x = (qx - cx) * K,
          y = (qy - cy) * K;
        if (past(x, y) > 0 && !isBeyond(x, y)) each(x, y);
      }
    beyond.again(px / SRC_CELL, py / SRC_CELL, reach, (x, y) => {
      if (isBeyond(x, y) && Math.max(Math.abs(x) - halfX, Math.abs(y) - halfY) < reach) each(x, y);
    });
  };

  // The grid's lines on each axis: even over the battle and its margin, then further and further apart.
  const lines = half => {
    const m = Math.ceil((half + O.margin) / O.cell),
      side = [];
    let s = O.cell,
      at = m * O.cell;
    while (at < O.reach) {
      s *= O.grow;
      at += s;
      side.push(at);
    }
    return { axis: Float64Array.from([...side.slice().reverse().map(v => -v), ...Array.from({ length: 2 * m + 1 }, (_, i) => (i - m) * O.cell), ...side]), first: side.length, m };
  };
  const X = lines(halfX),
    Y = lines(halfY),
    nx = X.axis.length,
    ny = Y.axis.length,
    h = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = raw(X.axis[i], Y.axis[j]);
  // (its spikes, drops and shores: how far each corner is from the water)
  const shore = city ? null : shapeGround(h, X.axis, Y.axis, wetAt ?? -Infinity, (x, y) => noise(x / 330 + 9, y / 330), t.water?.on ? freeOf(map, (x, y) => [(x - cx) * K, (y - cy) * K]) : null);

  const inX = X.m * O.cell,
    inY = Y.m * O.cell,
    C = O.cell;
  // Which of an axis's gaps between lines `v` lies in.
  const gapOf = (A, half, v) => {
    if (v >= -half && v < half) return (((v + half) / C) | 0) + A.first;
    let lo = 0,
      hi = A.axis.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (A.axis[mid] <= v) lo = mid;
      else hi = mid;
    }
    return lo;
  };
  // The height of the ground at (x, y): of the very triangle drawn there.
  const heightAt = (x, y) => {
    const ix = gapOf(X, inX, x),
      iy = gapOf(Y, inY, y),
      fx = (x - X.axis[ix]) / (X.axis[ix + 1] - X.axis[ix]),
      fy = (y - Y.axis[iy]) / (Y.axis[iy + 1] - Y.axis[iy]),
      i = iy * nx + ix,
      a = h[i],
      e = h[i + nx + 1];
    if (fx >= fy) {
      const b = h[i + 1];
      return a + (b - a) * fx + (e - b) * fy;
    }
    const c = h[i + nx];
    return a + (c - a) * fy + (e - c) * fx;
  };
  // The surface craft and shots meet: the ground, or the water over it.
  const wet = t.water?.mode ? (t.water.level - base) * KZ : -Infinity,
    surfaceAt = (x, y) => Math.max(heightAt(x, y), wet);
  // Which way the surface faces at (x, y).
  const normalAt = (x, y, o) => {
    const s = C * 0.5,
      gx = (surfaceAt(x + s, y) - surfaceAt(x - s, y)) / (2 * s),
      gy = (surfaceAt(x, y + s) - surfaceAt(x, y - s)) / (2 * s),
      l = Math.hypot(gx, gy, 1);
    o.x = -gx / l;
    o.y = -gy / l;
    o.z = 1 / l;
    return o;
  };

  // How low an AI craft may fly: the highest ground within `look` of it (from a coarser grid, which has the highest of the
  // ground's corners round each of its own) and `clear` above that.
  const FC = 80,
    outX = halfX + 9000,
    outY = halfY + 9000,
    fnx = Math.ceil((2 * outX) / FC) + 1,
    fny = Math.ceil((2 * outY) / FC) + 1;
  const spread = Math.round(O.look / FC);
  const pool = (src, step, len, count, stride) => {
    const o = new Float32Array(src.length);
    for (let q = 0; q < count; q++)
      for (let i = 0; i < len; i++) {
        let v = -Infinity;
        for (let k = Math.max(0, i - spread); k <= Math.min(len - 1, i + spread); k++) v = Math.max(v, src[q * stride + k * step]);
        o[q * stride + i * step] = v;
      }
    return o;
  };
  const land = {};
  let top = null,
    ground = null;
  let covered = null;
  const levelled = () => {
    top = new Float32Array(fnx * fny);
    for (let j = 0; j < fny; j++) for (let i = 0; i < fnx; i++) top[j * fnx + i] = surfaceAt(-outX + i * FC, -outY + j * FC);
    const raise = (x, y, z) => {
      const gx = (x + outX) / FC,
        gy = (y + outY) / FC;
      if (!(gx >= 0 && gy >= 0 && gx < fnx - 1 && gy < fny - 1)) return;
      const i = (gy | 0) * fnx + (gx | 0);
      for (const k of [i, i + 1, i + fnx, i + fnx + 1]) if (z > top[k]) top[k] = z;
    };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) raise(X.axis[i], Y.axis[j], h[j * nx + i]);
    ground = pool(pool(top, 1, fnx, fny, fnx), fnx, fny, fnx, 1);
    // (and the trees and low buildings, which it flies over: the tall ones it steers round)
    for (const o of land.things?.low || []) for (let dx = -o.wide; dx <= o.wide; dx += FC / 2) for (let dy = -o.wide; dy <= o.wide; dy += FC / 2) raise(o.x + dx, o.y + dy, o.top);
    const D = land.dome;
    if (D) {
      // (while a base's shield is up they keep over it, and round it)
      const under = Float32Array.from(top);
      for (let dx = -D.r - FC; dx <= D.r + FC; dx += FC / 2) for (let dy = -D.r - FC; dy <= D.r + FC; dy += FC / 2) if (Math.hypot(dx, dy) <= D.r + FC) raise(D.x + dx, D.y + dy, D.z + D.r);
      covered = pool(pool(top, 1, fnx, fny, fnx), fnx, fny, fnx, 1);
      top = under;
    }
    top = pool(pool(top, 1, fnx, fny, fnx), fnx, fny, fnx, 1);
  };
  // Levels the ground within `r` of (x, y) for a building, easing back to what it was over as far again; what was made
  // level before stays so. After the last of them, `levelled` works out again how low craft may fly. `kept`: and nothing
  // else is to stand there. `to`: to this height.
  const pads = [],
    flats = [];
  const level = (x, y, r, kept = true, to = null) => {
    // (as much cut away as filled in, or a building on a slope would stand on a mound)
    let z = heightAt(x, y),
      n = 1;
    for (let a = 0; a < 12; a++)
      for (const d of [0.4, 0.8]) {
        z += heightAt(x + Math.cos((a * Math.PI) / 6) * r * d, y + Math.sin((a * Math.PI) / 6) * r * d);
        n++;
      }
    z = to ?? Math.max(z / n, wet + 8);
    const by = flats.filter(p => Math.hypot(p.x - x, p.y - y) < p.r * 1.35 + r * 2);
    for (const p of by) if (to === null && Math.hypot(p.x - x, p.y - y) < p.r * 1.35 + r) z = p.z;
    // (another at the same height is no border)
    const apart = by.filter(p => Math.abs(p.z - z) > 0.5);
    for (let j = 0; j < ny; j++) {
      const dy = Y.axis[j] - y;
      if (Math.abs(dy) > r * 2) continue;
      for (let i = 0; i < nx; i++) {
        const d = Math.hypot(X.axis[i] - x, dy);
        if (d >= r * 2) continue;
        let k = ease(clamp(2 - d / r, 0, 1));
        for (const p of apart) k *= ease(clamp((Math.hypot(X.axis[i] - p.x, Y.axis[j] - p.y) / p.r - 1) / 0.35, 0, 1));
        const q = j * nx + i;
        h[q] += (z - h[q]) * k;
      }
    }
    flats.push({ x, y, r, z });
    if (kept) pads.push({ x, y, r });
  };
  const pooled = (T, x, y) => {
    const gx = clamp((x + outX) / FC, 0, fnx - 1.001),
      gy = clamp((y + outY) / FC, 0, fny - 1.001),
      ix = gx | 0,
      iy = gy | 0,
      fx = gx - ix,
      fy = gy - iy,
      i = iy * fnx + ix;
    return (T[i] * (1 - fx) + T[i + 1] * fx) * (1 - fy) + (T[i + fnx] * (1 - fx) + T[i + fnx + 1] * fx) * fy;
  };
  const known = (x, y) => Math.abs(x) < outX - 200 && Math.abs(y) < outY - 200;
  const floorAt = (x, y) => (known(x, y) ? pooled(land.dome?.up ? covered : top, x, y) : surfaceAt(x, y) + O.look) + O.clear;
  // Whether the ground may be within `room` of (x, y, z).
  const PIECE = 150;
  const nearGround = (x, y, z, room) => room > PIECE || !known(x, y) || z - room < pooled(ground, x, y);

  // How far along the step from (ax, ay, az) to (bx, by, bz) the surface is met (0 to 1), or -1; the way it faces in `o`.
  // Exact: the step is followed from one of the drawn triangles to the next.
  const hitPiece = (ax, ay, az, bx, by, bz, o) => {
    const dx = bx - ax,
      dy = by - ay,
      dz = bz - az;
    let ix = gapOf(X, inX, ax),
      iy = gapOf(Y, inY, ay),
      t = 0,
      found = -1;
    const sx = dx > 0 ? 1 : 0,
      sy = dy > 0 ? 1 : 0;
    walk: for (let n = 0; n < 4000; n++) {
      const x0 = X.axis[ix],
        y0 = Y.axis[iy],
        w = X.axis[ix + 1] - x0,
        d = Y.axis[iy + 1] - y0,
        tx = dx ? (X.axis[ix + sx] - ax) / dx : Infinity,
        ty = dy ? (Y.axis[iy + sy] - ay) / dy : Infinity,
        te = Math.max(t, Math.min(1, tx, ty)),
        i = iy * nx + ix,
        a = h[i],
        b = h[i + 1],
        c = h[i + nx],
        e = h[i + nx + 1];
      if (Math.min(az + dz * t, az + dz * te) < Math.max(a, b, c, e)) {
        // (where it crosses from one of the gap's two triangles to the other)
        const s0 = (ax + dx * t - x0) / w - (ay + dy * t - y0) / d,
          s1 = (ax + dx * te - x0) / w - (ay + dy * te - y0) / d,
          tm = s0 * s1 < 0 ? t + ((te - t) * s0) / (s0 - s1) : te;
        for (let half = 0; half < (tm < te ? 2 : 1); half++) {
          const p = half ? tm : t,
            q = half ? te : tm,
            m = (p + q) / 2,
            first = (ax + dx * m - x0) / w >= (ay + dy * m - y0) / d,
            gx = first ? (b - a) / w : (e - c) / w,
            gy = first ? (e - b) / d : (c - a) / d,
            d0 = az + dz * p - a - gx * (ax + dx * p - x0) - gy * (ay + dy * p - y0),
            d1 = az + dz * q - a - gx * (ax + dx * q - x0) - gy * (ay + dy * q - y0);
          if (d0 < -1e-3 || d1 < 0) {
            found = d0 <= 0 ? p : p + ((q - p) * d0) / (d0 - d1);
            if (o) {
              const l = Math.hypot(gx, gy, 1);
              o.x = -gx / l;
              o.y = -gy / l;
              o.z = 1 / l;
            }
            break walk;
          }
        }
      }
      if (te >= 1) break;
      t = te;
      if (tx <= ty) ix += sx ? 1 : -1;
      else iy += sy ? 1 : -1;
      if (ix < 0 || iy < 0 || ix > nx - 2 || iy > ny - 2) break;
    }
    // (the water lies flat over it)
    if (Math.min(az, bz) < wet) {
      const tw = az <= wet ? 0 : (az - wet) / (az - bz);
      if (found < 0 || tw < found) {
        found = tw;
        if (o) {
          o.x = o.y = 0;
          o.z = 1;
        }
      }
    }
    return found;
  };
  const hitGround = (ax, ay, az, bx, by, bz, o = null) => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / PIECE));
    for (let k = 0; k < n; k++) {
      const p = k / n,
        q = (k + 1) / n,
        x = ax + (bx - ax) * q,
        y = ay + (by - ay) * q,
        z = az + (bz - az) * q,
        z0 = az + (bz - az) * p;
      // (well above everything near: most shots and craft)
      if (known(x, y) && Math.min(z, z0) > pooled(ground, x, y)) continue;
      const t = hitPiece(ax + (bx - ax) * p, ay + (by - ay) * p, z0, x, y, z, o);
      if (t >= 0) return p + (q - p) * t;
    }
    return -1;
  };
  // The same for the ground and all that stands on it (sflandthings.js).
  const _t = { x: 0, y: 0, z: 1 };
  const hit = (ax, ay, az, bx, by, bz, o = null) => {
    const g = hitGround(ax, ay, az, bx, by, bz, o),
      t = land.things ? land.things.hit(ax, ay, az, bx, by, bz, o ? _t : null) : -1;
    if (t < 0 || (g >= 0 && g <= t)) return g;
    if (o) {
      o.x = _t.x;
      o.y = _t.y;
      o.z = _t.z;
    }
    return t;
  };

  // The same for a base's shield (sflandraid.js domeOf) while it is up: its ball, met from either side.
  const domeHit = (ax, ay, az, bx, by, bz, o = null) => {
    const D = land.dome;
    if (!D?.up) return -1;
    const x = ax - D.x,
      y = ay - D.y,
      z = az - D.z,
      dx = bx - ax,
      dy = by - ay,
      dz = bz - az,
      a = dx * dx + dy * dy + dz * dz,
      b = x * dx + y * dy + z * dz,
      c = x * x + y * y + z * z - D.r * D.r,
      d = b * b - a * c;
    if (d < 0 || a < 1e-12) return -1;
    const t = (-b - (c > 0 ? 1 : -1) * Math.sqrt(d)) / a;
    if (t < 0 || t > 1) return -1;
    if (o) {
      const k = (c > 0 ? 1 : -1) / D.r;
      o.x = (x + dx * t) * k;
      o.y = (y + dy * t) * k;
      o.z = (z + dz * t) * k;
    }
    return t;
  };
  const nearDome = (x, y, z, room) => !!land.dome?.up && Math.abs(Math.hypot(x - land.dome.x, y - land.dome.y, z - land.dome.z) - land.dome.r) < room;

  levelled();
  let lo = Infinity,
    hi = -Infinity;
  for (let y = -halfY; y <= halfY; y += 80) for (let x = -halfX; x <= halfX; x += 80) {
    const v = heightAt(x, y);
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  Object.assign(land, {
    map: map.file || '',
    opts: O,
    source: { ...map, terrain: (city || beyond).terrain },
    city,
    halfX,
    halfY,
    lo,
    hi,
    ceiling: hi + O.ceiling,
    // (the battle's middle on the map, and the way from the map's places to the battle's)
    place: (px, py) => ({ x: (px - cx) * K, y: (py - cy) * K }),
    water: t.water?.mode ? wet : null,
    heightAt,
    normalAt,
    floorAt,
    hit,
    hitGround,
    domeHit,
    level,
    levelled,
    pads,
    // whether the ground, or anything on it, may be within `room` of (x, y, z)
    near: (x, y, z, room) => nearGround(x, y, z, room) || !!land.things?.near(x, y, z, room) || nearDome(x, y, z, room),
    surfaceAt,
    again,
    beyond,
    isBeyond,
    objects: map.objects,
    grid: { axisX: X.axis, axisY: Y.axis, nx, ny, h, shore, cellAt }
  });
  return land;
}

// A haze darker than this is black.
const BLACK = 0.14;

// Lays the ground of land map `file` under the battle whose map is `map` (which may be that land map itself), and which
// keeps nothing of its own: the battle is fought over the ground, in the land map's light and at its place.
export async function layLand(map, file, load, startEnvironment, ready = null) {
  const src = map.terrain && map.file === file ? { ...map } : await load(file);
  startEnvironment(src);
  const name = LAND_NAMES[file.toUpperCase()];
  if (name) {
    src.planet = name;
    src.textId = 'SF_LAND_' + name.toUpperCase();
  }
  // (its time of day is any of its own, as in the land game; `?dssky=noon` asks for one by name)
  const sky = globalThis.location && new URLSearchParams(location.search).get('dssky'),
    k = sky ? (src.environments || []).findIndex(e => e.name?.toUpperCase().includes(sky.toUpperCase())) : -1;
  if (k >= 0) {
    src.environment = src.environments[k];
    src.activeEnvironment = k;
  } else {
    // (a black haze stands as a dark band along the sky and hides the far ground: the next of the map's that has none)
    const all = src.environments || [],
      dark = e => !!e?.fog?.color && Math.max(...e.fog.color) < BLACK,
      i = all.indexOf(src.environment);
    if (i >= 0 && dark(all[i]))
      for (let j = 1; j < all.length; j++) {
        const m = (i + j) % all.length;
        if (dark(all[m])) continue;
        src.environment = all[m];
        src.activeEnvironment = m;
        break;
      }
  }
  const land = (map.sfLand = makeLand(src, cityOf(file) || {}));
  map.objects = [];
  map.terrain = null;
  map.planet = src.planet;
  map.textId = src.textId;
  map.playMin = [-land.halfX, -land.halfY];
  map.playMax = [land.halfX, land.halfY];
  map.environments = src.environments;
  map.environment = src.environment;
  map.activeEnvironment = src.activeEnvironment;
  await ready?.(land);
  return land;
}

// How low an AI craft on its way from (x, y, z) to (gx, gy) may aim there, so it climbs in time for what lies between:
// the steepest climb any ground within `ahead` of it asks for, carried on to where it is going.
export function floorAhead(land, x, y, z, gx, gy, ahead) {
  const d = Math.hypot(gx - x, gy - y) || 1,
    ux = (gx - x) / d,
    uy = (gy - y) / d,
    end = Math.min(d, ahead);
  let up = -Infinity;
  for (let s = 80; s < end; s += 80) up = Math.max(up, (land.floorAt(x + ux * s, y + uy * s) - z) / s);
  return Math.max(up > 0 ? z + up * d : -Infinity, land.floorAt(gx, gy));
}
