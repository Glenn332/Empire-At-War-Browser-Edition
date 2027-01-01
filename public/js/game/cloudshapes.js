// The shapes of the clouds over a battle on land (groundclouds.js), made from numbers alone: every page and every test makes
// the same ones. All of them repeat without a seam. Nothing of three.js or the page in here, so a worker can make them.
import { around, blur, coarse, COARSE, dice, drawnOut, RoundNoise, toNearest } from './cloudnoise.js';
import { clamp, easedBetween } from './groundshape.js';
import { highPicture } from './highclouds.js';

// What clouds are made of: a block of 64 dots each way, cut in slices that lie side by side in one picture, each with a rim
// of one dot of its other side. Red has the large heaps and green the finer ones; blue and alpha the same of the next slice.
export const BLOCK = { side: 64, across: 8, wide: 528 };
// Where they are: a map of the sky so many units wide. Red has how much of a cloud there is, most in its middle; green how
// high its foot is and blue how tall it is, each as a share of what a row allows; alpha, for clouds that stand alone, how
// far off the nearest is, or else fields of no one shape, for a ceiling and for banks.
export const MAP_WIDE = 21000;
export const FAR_OFF = 2000; // the most that alpha tells, in units

const EVERY_WAY = Math.PI * 2;

// ---- the block ----

// How near each dot of the block is to the middle of the nearest of so many balls each way: 1 at it.
function ballsIn(count, seed) {
  const { side } = BLOCK,
    chance = index => {
      const value = Math.sin((index + seed) * 127.1 + 311.7) * 43758.5453;
      return value - Math.floor(value);
    },
    middles = Float32Array.from({ length: count ** 3 * 3 }, (_, index) => chance(index)),
    near = new Float32Array(side ** 3),
    cells = Array.from({ length: side }, (_, dot) => (dot / side) * count);
  for (let z = 0, dot = 0; z < side; z++)
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++, dot++) near[dot] = nearBall(middles, count, cells[x], cells[y], cells[z]);
  return near;
}

function nearBall(middles, count, x, y, z) {
  const [column, row, layer] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  let nearest = 1;
  for (let c = layer - 1; c <= layer + 1; c++)
    for (let b = row - 1; b <= row + 1; b++)
      for (let a = column - 1; a <= column + 1; a++) {
        const at = ((around(c, count) * count + around(b, count)) * count + around(a, count)) * 3,
          dx = a + middles[at] - x,
          dy = b + middles[at + 1] - y,
          dz = c + middles[at + 2] - z;
        nearest = Math.min(nearest, dx * dx + dy * dy + dz * dz);
      }
  return 1 - Math.sqrt(nearest);
}

// As bytes, from all but the least to all but the most of them.
function asBytes(values) {
  const sorted = values.slice().sort(),
    least = sorted[Math.floor(sorted.length * 0.02)],
    most = sorted[Math.floor(sorted.length * 0.98)];
  return Uint8Array.from(values, value => 255 * clamp((value - least) / (most - least), 0, 1));
}

export function blockPicture() {
  const { side, across, wide } = BLOCK,
    cell = wide / across,
    [large, middling, small] = [ballsIn(4, 1), ballsIn(8, 977), ballsIn(16, 5003)],
    heaps = asBytes(large.map((value, dot) => value * 0.6 + middling[dot] * 0.28 + small[dot] * 0.12)),
    fine = asBytes(middling.map((value, dot) => value * 0.6 + small[dot] * 0.4)),
    data = new Uint8Array(wide * wide * 4);
  for (let slice = 0; slice < side; slice++)
    for (let y = 0; y < cell; y++)
      for (let x = 0; x < cell; x++) {
        const dot = around(y - 1, side) * side + around(x - 1, side),
          own = slice * side * side + dot,
          next = ((slice + 1) % side) * side * side + dot;
        data.set(
          [heaps[own], fine[own], heaps[next], fine[next]],
          ((Math.floor(slice / across) * cell + y) * wide + (slice % across) * cell + x) * 4
        );
      }
  return data;
}

// ---- where the clouds are ----

// Clouds that stand alone: heaps, towers, wide flat banks and torn scraps, in groups with long gaps between them. No two are
// of one size or have one outline.
class CloudMap {
  constructor(side, noise) {
    this.side = side;
    this.unit = MAP_WIDE / side;
    this.much = new Float32Array(side * side);
    this.small = side / COARSE;
    // (their heights are smooth: how much counts for each place, and what it counts)
    [this.weight, this.foot, this.tall] = [0, 1, 2].map(() => new Float32Array(this.small ** 2));
    this.chance = dice(20261);
    this.bendX = coarse(this.small, (x, y) => 420 * noise.layers(x, y, 24, 2, 0.5));
    this.bendY = coarse(this.small, (x, y) => 420 * noise.layers(x + 0.37, y + 0.61, 24, 2, 0.5));
    this.rise = coarse(this.small, (x, y) => noise.layers(x + 0.2, y + 0.8, 5, 3));
  }

  // One round lump: half its length and width in units, the way it lies, how strong it is, its foot and how tall it is.
  lump(x, y, long, wide, way, strong, foot, tall) {
    const { side, unit, small, much } = this,
      bend = Math.min(1.25, Math.min(long, wide) / 300),
      reach = Math.ceil((Math.max(long, wide) + 330 * bend) / unit),
      [column, row] = [Math.round(x / unit), Math.round(y / unit)],
      [cos, sin] = [Math.cos(way), Math.sin(way)];
    for (let dy = -reach; dy <= reach; dy++)
      for (let dx = -reach; dx <= reach; dx++) {
        const px = (column + dx) & (side - 1),
          py = (row + dy) & (side - 1),
          across = dx * unit + bend * this.bendX(px, py),
          along = dy * unit + bend * this.bendY(px, py),
          out = ((across * cos + along * sin) / long) ** 2 + ((along * cos - across * sin) / wide) ** 2;
        if (out >= 1) continue;
        const at = py * side + px,
          near = Math.floor(py / COARSE) * small + Math.floor(px / COARSE),
          own = strong * (1 - out) ** 0.8,
          counts = own ** 12; // the strongest lump has its way, so a cloud has a flat foot
        much[at] = Math.max(much[at], (much[at] ** 6 + own ** 6) ** (1 / 6));
        this.weight[near] += counts;
        this.foot[near] += counts * foot;
        this.tall[near] += counts * tall;
      }
  }

  scrap(x, y, size, foot) {
    const { roll, between } = this.chance;
    this.lump(x, y, size, size * between(0.35, 0.8), roll() * EVERY_WAY, between(0.45, 0.7), foot, between(0, 0.05));
  }

  bank(x, y, size, foot) {
    const { between } = this.chance,
      way = between(-0.2, 1.2),
      tall = between(0.03, 0.1);
    for (let count = 0; count < 6; count++) {
      const along = between(-0.7, 0.7) * size;
      this.lump(
        x + Math.cos(way) * along + between(-0.2, 0.2) * size,
        y + Math.sin(way) * along + between(-0.2, 0.2) * size,
        size * between(0.4, 0.75),
        size * between(0.2, 0.42),
        way + between(-0.4, 0.4),
        between(0.6, 0.85),
        foot,
        tall * between(0.7, 1.4)
      );
    }
  }

  // A heap or a tower, with lower heaps that lean on one side of it. The large ones keep low: high up float small and flat ones.
  heap(x, y, size, foot, isTower = false) {
    const { roll, between } = this.chance,
      own = foot * (isTower ? 0.42 : 0.62),
      tall = isTower ? between(0.6, 1) : between(0.1, 0.34);
    this.lump(x, y, size, size * between(0.7, 0.95), roll() * EVERY_WAY, between(0.85, 1), own, tall);
    const side = roll() * EVERY_WAY;
    for (let count = Math.round(between(2, 6)); count > 0; count--) {
      const way = side + between(-1.5, 1.5),
        off = size * between(0.6, 1.25),
        wide = size * between(0.3, 0.7);
      this.lump(
        x + Math.cos(way) * off,
        y + Math.sin(way) * off,
        wide,
        wide * between(0.6, 1),
        roll() * EVERY_WAY,
        between(0.6, 0.9),
        own,
        tall * between(0.2, 0.75)
      );
    }
  }

  // Middles of groups that keep their distance.
  groups(count) {
    const { roll } = this.chance,
      found = [],
      apart = (0.68 * MAP_WIDE) / Math.sqrt(count),
      off = (one, other) => Math.abs(around(one - other + MAP_WIDE / 2, MAP_WIDE) - MAP_WIDE / 2);
    for (let tries = 0; found.length < count && tries < 900; tries++) {
      const [x, y] = [roll() * MAP_WIDE, roll() * MAP_WIDE];
      if (found.every(other => Math.hypot(off(other[0], x), off(other[1], y)) > apart)) found.push([x, y]);
    }
    return found;
  }

  fill(cover) {
    if (!cover) return;
    const { roll, between } = this.chance;
    this.groups(Math.round(6 + 62 * cover)).forEach(([x, y], order) => {
      const wide = between(700, 2300),
        // (each group has a height of its own)
        foot = clamp(0.5 + 0.75 * this.rise(Math.floor(x / this.unit), Math.floor(y / this.unit)) + between(-0.42, 0.42), 0, 1);
      const kind = order % 7;
      if (!kind) this.heap(x, y, between(480, 820), foot, true);
      else if (kind === 1 || kind === 4) this.bank(x, y, between(900, 2000), foot);
      else if (kind !== 5) this.heap(x, y, between(380, 860), foot);
      for (let count = Math.round(between(5, 15)); count > 0; count--) {
        const way = roll() * EVERY_WAY,
          off = wide * between(0.35, 1.1),
          size = 90 + 460 * roll() ** 2,
          own = clamp(foot + between(-0.3, 0.3), 0, 1);
        this[size < 210 ? 'scrap' : 'heap'](x + Math.cos(way) * off * 1.5, y + Math.sin(way) * off, size, own);
      }
    });
    // (and some on their own at any height)
    for (let count = 0; count < 45; count++) this.scrap(roll() * MAP_WIDE, roll() * MAP_WIDE, between(80, 260), roll());
    for (let count = 0; count < 16; count++) this.bank(roll() * MAP_WIDE, roll() * MAP_WIDE, between(350, 800), between(0.65, 1));
  }

  // Between the clouds the heights are those of the nearest, so that none has a rim of another height.
  settleHeights() {
    const { small, weight, foot, tall } = this,
      LEAST = 1e-4;
    for (const field of [weight, foot, tall]) blur(field, small, 2);
    const [counts, feet, tops] = [weight, foot, tall].map(field => field.slice());
    for (let round = 0, reach = 4; round < 5; round++, reach *= 2) {
      for (const field of [counts, feet, tops]) blur(field, small, reach);
      for (let at = 0; at < weight.length; at++) {
        if (weight[at] >= LEAST || counts[at] <= 1e-7) continue;
        foot[at] = (feet[at] / counts[at]) * LEAST;
        tall[at] = (tops[at] / counts[at]) * LEAST;
        weight[at] = LEAST;
      }
    }
    for (let at = 0; at < weight.length; at++) {
      foot[at] = clamp(foot[at] / (weight[at] || 1), 0, 1);
      tall[at] = clamp(tall[at] / (weight[at] || 1), 0, 1);
    }
  }

  // Where a low cloud meets a high one its foot would hang down like a curtain: there is a gap instead.
  gaps() {
    const { small, foot } = this,
      at = (x, y) => foot[around(y, small) * small + around(x, small)];
    return foot.map((_, i) => {
      const x = i % small,
        y = Math.floor(i / small);
      return 1 - easedBetween(0.18, 0.45, (500 * small * Math.hypot(at(x + 1, y) - at(x - 1, y), at(x, y + 1) - at(x, y - 1))) / MAP_WIDE);
    });
  }

  // The heaps of a cloud are pushed out over the open sky beside it and take the heights there, so these go evenly from one
  // cloud to the next: at a step in them the heaps end at a straight upright cut.
  evenHeights(gaps) {
    const { side, small, much, foot, tall } = this,
      isOpen = at => {
        const x = (at % small) * COARSE,
          y = Math.floor(at / small) * COARSE;
        for (let i = 0; i < COARSE * COARSE; i++)
          if (much[(y + Math.floor(i / COARSE)) * side + x + (i % COARSE)] * gaps[at] >= 0.03) return false;
        return true;
      },
      open = [...foot.keys()].filter(isOpen),
      column = x => around(x, small);
    for (const field of [foot, tall])
      for (let turn = 0; turn < small * 0.6; turn++)
        for (const at of open) {
          const x = at % small,
            row = at - x,
            beside = field[row + column(x + 1)] + field[row + column(x - 1)],
            along = field[around(at + small, field.length)] + field[around(at - small, field.length)];
          field[at] += 1.6 * ((beside + along) / 4 - field[at]); // (more than all the way: it settles much sooner)
        }
  }

  // How far off the nearest cloud is from every dot, from dot to dot there and back.
  distances() {
    const { side, unit, much } = this,
      far = Float32Array.from(much, value => (value > 0 ? 0 : FAR_OFF)),
      last = side - 1,
      slant = unit * Math.SQRT2;
    for (let turn = 0; turn < 4; turn++) {
      const step = turn & 1 ? 1 : -1;
      for (let i = 0; i < far.length; i++) {
        const at = turn & 1 ? far.length - 1 - i : i,
          x = at & last,
          own = at - x,
          row = ((own / side + step) & last) * side;
        far[at] = Math.min(
          far[at],
          far[own + ((x + step) & last)] + unit,
          far[row + x] + unit,
          far[row + ((x + 1) & last)] + slant,
          far[row + ((x - 1) & last)] + slant
        );
      }
    }
    return far;
  }
}

const STONES = [
  [14, 0.5],
  [30, 0.3],
  [62, 0.16]
];
// Fields of no one shape for a ceiling and for banks: broad ones with rounded lumps in them.
function openFields(side, noise) {
  const stones = STONES.map(([count, share]) => ({ count, share, points: noise.points(count) })),
    field = coarse(side / COARSE, (x, y) => {
      const bentX = x + 0.0125 * noise.layers(x + 0.4, y, 10, 2),
        bentY = y + 0.0125 * noise.layers(x, y + 0.7, 10, 2);
      return stones.reduce(
        (sum, { count, share, points }) => sum + share * Math.max(0, 1 - toNearest(points, count, bentX, bentY)),
        0.55 * noise.layers(x, y, 12, 4)
      );
    }),
    values = Float32Array.from({ length: side * side }, (_, i) => field(i % side, Math.floor(i / side)));
  return values;
}

// The map of the clouds, `side` dots each way. cover: how much of the sky they cover, from 0 to 1; isAlone: they stand alone,
// so alpha tells how far off they are.
export function cloudMap({ side = 1024, cover = 0.4, isAlone = true } = {}) {
  const noise = new RoundNoise(83),
    map = new CloudMap(side, noise);
  map.fill(cover);
  map.settleHeights();
  const gaps = map.gaps();
  map.evenHeights(gaps);
  const gap = drawnOut(gaps, map.small),
    foot = drawnOut(map.foot, map.small),
    tall = drawnOut(map.tall, map.small),
    last = isAlone ? map.distances() : openFields(side, noise),
    [least, most] = isAlone
      ? [0, FAR_OFF]
      : last.reduce(([low, high], value) => [Math.min(low, value), Math.max(high, value)], [Infinity, -Infinity]),
    data = new Uint8Array(side * side * 4);
  for (let y = 0, at = 0; y < side; y++)
    for (let x = 0; x < side; x++, at++) {
      data[at * 4] = 255 * clamp(map.much[at] * gap(x, y), 0, 1);
      data[at * 4 + 1] = 255 * foot(x, y);
      data[at * 4 + 2] = 255 * tall(x, y);
      data[at * 4 + 3] = (255 * (last[at] - least)) / (most - least);
    }
  return data;
}

export const CLOUD_PICTURES = { block: blockPicture, map: cloudMap, high: highPicture };
