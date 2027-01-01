// The clouds of a battle over land: the <Clouds> of its file in Data/XML/Grounds, and how thick they are at a place. A row
// in <Grounds> counts for every map, one in a <Ground> for that map and one in a <Weather> for as long as that weather is
// chosen. groundclouds.js draws them. Nothing here draws, so a battle without a screen knows the same clouds, by the same
// numbers, and a mode can make it harder to lock on to what is in them.
//
//   <Clouds Kind="Heaps" Cover="0.4" Foot="260, 1260" Top="2500" Color="1, 1, 1" Dark="0.72" Softness="1" Shadow="0.42"
//           Speed="18" High="0.8" Lock_Time="2.5" Missile_Cone="0.4" Missile_Looks="0.5" />
import { cloudMap, MAP_WIDE } from './cloudshapes.js';
import { colorOf, numberIn } from './effectrows.js';
import { clamp, easedBetween } from './groundshape.js';

const NO_RULE = { lockTime: 1, missileCone: 1, missileLooks: 0 };
// What each kind is without anything written. foot: where the lowest and the highest begin and top: where the tallest end,
// units over the highest ground (banks: over the lowest); color and dark: their light and their shaded side beside the light
// there is; shadow: how much of the sun it takes; speed: units a second; high: how much there is of the thin ones far above,
// highAt: and where. For the picture: how much of the view a unit of cloud takes (thick), how wide their heaps and the
// finer ones on them are, how much of the haze lies before them, and how closed the thin ones are.
const CLOUD_KINDS = {
  Heaps: {
    cover: null,
    foot: [260, 1260],
    top: 2500,
    color: [1, 1, 1],
    dark: 0.72,
    shadow: 0.42,
    speed: 18,
    high: 0.8,
    highAt: 5200,
    thick: 0.013,
    heaps: [900, 210],
    haze: 1,
    deck: 0
  },
  Ceiling: {
    cover: 0.7,
    foot: [240, 720],
    top: 1500,
    color: [1, 1, 1],
    dark: 0.41,
    shadow: 0,
    speed: 36,
    high: 0.92,
    highAt: 3300,
    thick: 0.01,
    heaps: [1300, 300],
    haze: 0.45,
    deck: 1
  },
  Banks: {
    cover: 0.4,
    foot: [-60, -60],
    top: 2100,
    color: [1.08, 1.08, 1.08],
    dark: 0.41,
    shadow: 0,
    speed: 130,
    high: 0,
    highAt: 5200,
    thick: 0.018,
    heaps: [1500, 560],
    haze: 0.3,
    deck: 0
  }
};
const FLATTEST = 130; // how tall the flattest heap is
const [LOWEST, HIGHEST] = [-1000, 20000]; // what a row can ask for, over the ground
const LARGE_KEEP_LOW = 0.42; // the foot of the tallest is at most so far up, as a share (cloudshapes.js)
// How much of the sky heaps cover over each kind of land, when the row does not say: from three tenths less to three more.
const COVERS = { DESERT: 0.2, VOLCANIC: 0.4, URBAN: 0.4, ARCTIC: 0.48, SWAMP: 0.56, FOREST: 0.52, TEMPERATE: 0.48 };
const ANY_COVER = 0.46;
const SCRAPS = 0.3;
const GOLDEN = 0.618034;

const share = value => value - Math.floor(value);
const listOf = text =>
  (text || '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);

// A <Clouds> row, or null without one.
export function readClouds(node, warn = text => console.warn(text)) {
  if (!node) return null;
  const { attrs } = node,
    asked = (attrs.Kind || '').trim().toLowerCase(),
    known = Object.keys(CLOUD_KINDS).find(name => name.toLowerCase() === asked),
    kind = known || 'Heaps',
    own = CLOUD_KINDS[kind],
    number = (name, least, most, plain) => numberIn(attrs[name], plain, least, most),
    heights = listOf(attrs.Foot)
      .filter(Number.isFinite)
      .map(height => clamp(height, LOWEST, HIGHEST - FLATTEST)),
    foot = heights.length ? [Math.min(...heights), Math.max(...heights)] : own.foot,
    color = colorOf(attrs.Color, 4),
    cover = number('Cover', 0, 1, own.cover);
  if (asked && !known) warn(`Clouds: there is no kind ${attrs.Kind}`);
  return {
    kind,
    cover,
    foot,
    top: Math.max(number('Top', LOWEST, HIGHEST, own.top + foot[1] - own.foot[1]), foot[1] + FLATTEST),
    color: color || own.color,
    dark: number('Dark', 0, 2, own.dark),
    softness: number('Softness', 0.1, 10, 1),
    shadow: number('Shadow', 0, 1, own.shadow),
    speed: number('Speed', 0, 2000, own.speed),
    high: number('High', 0, 1, cover === 0 ? 0 : own.high),
    lockTime: number('Lock_Time', 1, 20, NO_RULE.lockTime),
    missileCone: number('Missile_Cone', 0.05, 1, NO_RULE.missileCone),
    missileLooks: number('Missile_Looks', 0, 10, NO_RULE.missileLooks)
  };
}

// The row that counts for a battle: the weather's own, none where a weather closes the sky, or else the map's. A row that
// asks for none at all is no row, but takes the place of the map's.
export function cloudsUnder(weather, clouds) {
  const row = weather?.clouds || (weather?.sky ? null : clouds) || null;
  return row?.cover === 0 && !row.high ? null : row;
}

// The way the air goes in a battle with this seed, as an angle.
export const chanceWay = seed => share(seed * GOLDEN) * Math.PI * 2;

// The clouds over a ground. seed: that of the battle, from which come how much there is and what part of their map is over it;
// land: the kind of land; way: the way they go.
export function cloudsOver(row, { highest, lowest, halfX, halfY }, { seed = 0, land = '', way = chanceWay(seed) } = {}) {
  if (!row) return null;
  const isBanks = row.kind === 'Banks',
    floor = isBanks ? lowest : highest,
    [low, high] = row.foot;
  return {
    ...CLOUD_KINDS[row.kind],
    ...row,
    cover: row.cover ?? (COVERS[String(land).toUpperCase()] ?? ANY_COVER) * (0.7 + 0.6 * share(seed * GOLDEN)),
    thick: CLOUD_KINDS[row.kind].thick / row.softness,
    seed,
    floor,
    ground: (highest + lowest) / 2,
    from: floor + low,
    to: floor + row.top,
    feet: high - low, // how much higher the highest foot is
    tallest: Math.max(0, row.top - low - LARGE_KEEP_LOW * (high - low) - FLATTEST), // and how much taller the tallest
    flattest: FLATTEST,
    halfX,
    halfY,
    wind: [Math.cos(way), Math.sin(way)],
    start: [share(seed * 0.5698403) * MAP_WIDE, share(seed * 0.3819661) * MAP_WIDE]
  };
}

// What their map is made with (cloudshapes.js), so many dots each way. Below a ceiling hang a few scraps, whatever it covers.
export const mapOptions = ({ kind, cover }, side) => ({ side, cover: kind === 'Heaps' ? cover : SCRAPS, isAlone: kind === 'Heaps' });

// How far their map has moved so many seconds into the battle.
export function driftAt({ start, wind, speed }, time, pace = 1) {
  return [start[0] - wind[0] * speed * pace * time, start[1] - wind[1] * speed * pace * time];
}

// From which value of the map's alpha on there is a ceiling or a bank, and how fast it is full.
export function fieldRange(map, cover) {
  const sorted = Uint8Array.from({ length: map.length / 4 }, (_, dot) => map[dot * 4 + 3]).sort(),
    from = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * (1 - cover)))] / 255,
    most = sorted[Math.floor(sorted.length * 0.995)] / 255;
  return { from, over: 1 / Math.max(0.05, most - from) };
}

// ---- in the battle ----

const COARSE_MAP = 256; // dots each way: enough for what counts in the battle
const LOOKS = 16; // places looked at along a line
const HEAPS = -0.07; // what the heaps on a cloud take from its thickness on average: the battle leaves them out

const hasRule = clouds => !!clouds && (clouds.lockTime > 1 || clouds.missileCone < 1 || clouds.missileLooks > 0);

function mapOf(clouds) {
  if (!clouds.map) {
    clouds.map = cloudMap(mapOptions(clouds, COARSE_MAP));
    if (clouds.kind !== 'Heaps') clouds.range = fieldRange(clouds.map, clouds.cover);
  }
  return clouds.map;
}

// How thick the clouds are at a place so many seconds into the battle: 0 is clear air and 1 the inside of one. The same sums
// as the shaders (cloudmaterials.js), but for the small heaps.
export function thicknessAt(clouds, time, x, y, z) {
  if (!clouds || z <= clouds.from || z >= clouds.to) return 0;
  const map = mapOf(clouds),
    [goneX, goneY] = driftAt(clouds, time),
    dot = value => Math.floor(share(value / MAP_WIDE) * COARSE_MAP),
    valuesAt = (px, py) => (dot(py) * COARSE_MAP + dot(px)) * 4,
    at = valuesAt(x + goneX, y + goneY),
    much = clamp((map[at] / 255 - 0.03) * 1.12, 0, 1);
  if (clouds.kind === 'Heaps') {
    if (much <= 0) return 0;
    const above = z - clouds.from - (map[at + 1] / 255) * clouds.feet,
      tall = clouds.flattest + (map[at + 2] / 255) * clouds.tallest,
      depth = Math.min(
        1.25 * much ** 0.65 -
          above / tall -
          0.1 -
          0.3 * (1 - easedBetween(0, 0.25, much)) -
          0.16 * (1 - easedBetween(0, 0.3, above / tall)),
        above / 85
      );
    return easedBetween(0, 0.24, depth + HEAPS);
  }
  const full = clamp((map[at + 3] / 255 - clouds.range.from) * clouds.range.over, 0, 1);
  if (clouds.kind === 'Banks') {
    const up = (z - clouds.from) / (clouds.to - clouds.from),
      wall = easedBetween(0.8, 1.12, Math.max(Math.abs(x) / clouds.halfX, Math.abs(y) / clouds.halfY));
    return easedBetween(0, 0.35, full * 0.17 + wall * (0.5 + 0.45 * full) - up - 0.03 + HEAPS);
  }
  const wide = map[valuesAt((y + goneY) / 2.7 + 0.31 * MAP_WIDE, (x + goneX) / 2.7 + 0.31 * MAP_WIDE) + 3] / 255,
    up = (z - clouds.from - clouds.feet * wide) / (clouds.to - clouds.from - clouds.feet),
    gap = (wide + 0.25 * (map[at + 3] / 255 - 0.5) - 0.37) * 5;
  return easedBetween(0, 0.35, Math.min((up - 0.55 * (1 - full)) * 2.2 - 0.1, gap) + HEAPS);
}

// How much of what is at one place the clouds hide from the other, from 0 to 1. Always 0 without a rule in the row.
export function hiddenShare(world, one, other) {
  const clouds = world?.ground?.clouds;
  if (!hasRule(clouds)) return 0;
  const z = one.z || 0,
    [dx, dy, dz] = [other.x - one.x, other.y - one.y, (other.z || 0) - z],
    // (only the part of the way that lies between their lowest foot and their highest top)
    [low, high] = [clouds.from, clouds.to].map(level => (Math.abs(dz) < 1 ? (level < z ? -Infinity : Infinity) : (level - z) / dz)),
    from = clamp(Math.min(low, high), 0, 1),
    to = clamp(Math.max(low, high), 0, 1);
  if (to <= from) return 0;
  let sum = 0;
  for (let look = 0; look < LOOKS; look++) {
    const along = from + ((to - from) * (look + 0.5)) / LOOKS;
    sum += thicknessAt(clouds, world.time, one.x + dx * along, one.y + dy * along, z + dz * along);
  }
  return 1 - Math.exp((-sum / LOOKS) * (to - from) * Math.hypot(dx, dy, dz) * clouds.thick);
}

// How many times as long a lock takes from one craft to the other.
export const lockTimes = (world, one, other) => 1 + ((world?.ground?.clouds?.lockTime ?? 1) - 1) * hiddenShare(world, one, other);

// What a missile sees through so much cloud: the cosine of its cone, and the seconds between two looks at its target.
export function missileSight(world, least, hidden) {
  const clouds = world?.ground?.clouds;
  if (!(hidden > 0) || !clouds) return { least, every: 0 };
  return {
    least: clouds.missileCone < 1 ? Math.cos(Math.acos(least) * (1 - (1 - clouds.missileCone) * hidden)) : least,
    every: clouds.missileLooks * hidden
  };
}
