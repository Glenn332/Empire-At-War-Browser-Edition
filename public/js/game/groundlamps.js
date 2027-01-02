// The lamps of a land, the <Lamp> rows of a <Ground_Look>: they light the ground about them, the grass and low plants on it,
// and the air. How bright they are at a time of day is that of their group in the <Light> (battletimes.js).
//
//   <Lamp Types="My_Mushroom My_Lantern" Group="Plants" Color="0.3 0.8 0.6" Reach="60" Height="8" Bright="1" Air="0.5" />
//   <Lamp Color="1 0.62 0.3" Reach="200"><Place>-2702, 1883, 64</Place><Place>-2690, 1850</Place></Lamp>
//
// What they throw on the ground is painted into one picture of the land from above, which its shader takes as light
// (groundfinish.js), so many lamps cost no more than one. Plants take theirs from it as they are put down (groundplants.js).
import * as THREE from 'three';
import { lighting } from '../model.js';
import { colorOf, numberIn, words, wordsOf } from './effectrows.js';
import { AirSheets } from './groundair.js';
import { glowMaterial } from './groundmaterials.js';
import { clamp, easedBetween } from './groundshape.js';

const SIZES = [1024, 2048]; // dots to a side of the picture: the larger one where small lamps are far apart
const DOTS_IN_REACH = 6; // at least, or a small pool of light would not be round
const FINEST = 2; // units a dot, or wider
export const MOST_LIGHT = 4; // times white, in the picture
const CROWDED = 1.8; // times as bright as the nearest lamp alone, at the most, where many lie over each other
const GATHERED = 1000; // milliseconds from one change of the picture to the next
const MOST_GLOWS = 900; // at once
const GLOW = 0.45; // of its reach, how far the glow in the air goes
const FADES = [1500, 3200]; // where a glow in the air fades out
const NEAR = [0.5, 1.5]; // and it does so as the eye comes nearer than so many times its size
const MOST_ON_PLANTS = 6; // times the light of the day

const isSame = (one, other) => one.toUpperCase() === other.toUpperCase();

// The rows: { types, places ([x, y, z or null]), group, color, reach, height, bright, air }, or null without one.
export function readGroundLamps(node, warn = text => console.warn(text)) {
  const lamps = [];
  for (const row of node?.all('Lamp') || []) {
    const { attrs } = row,
      types = words(attrs.Types),
      places = row
        .all('Place')
        .map(place => wordsOf(place.text).map(Number))
        .filter(place => place.length > 1 && place.length < 4 && place.every(Number.isFinite))
        .map(([x, y, z = null]) => [x, y, z]),
      color = colorOf(attrs.Color),
      reach = numberIn(attrs.Reach, 0, 0, 3000);
    if (!types.length && !places.length) warn('Lamp: it needs Types, or a <Place> of two or three numbers');
    else if (!color || !reach) warn('Lamp: it needs a Color of three numbers from 0 to 1 and a Reach above 0');
    else
      lamps.push({
        types,
        places,
        color,
        reach,
        group: (attrs.Group || '').trim(),
        height: numberIn(attrs.Height, 0, -1000, 1000),
        bright: numberIn(attrs.Bright, 1, 0, 10),
        air: numberIn(attrs.Air, 0.5, 0, 10)
      });
  }
  return lamps.length ? lamps : null;
}

// How bright a group is at the time of day of an environment (battletimes.js): as it was made without a word about it.
const shareOf = (group, { lamps, lampNames } = {}) => lamps?.[lampNames?.findIndex(name => isSame(name, group)) ?? -1] ?? 1;

const typeOf = ({ type }) => (type?.name || (typeof type === 'string' ? type : '')).trim().toUpperCase();

// How much of its light a lamp throws so far off, as a share of its reach: soft at the edge, and brighter close by.
function falloff(share) {
  if (share >= 1) return 0;
  const left = 1 - share,
    soft = left * left;
  return 0.72 * soft * (1 + 2 * share) + 0.28 * soft ** 4;
}

// Lamps of one row close to each other share a glow in the air, or a field of them would be a wall of light.
function glowsOf(lamps, rows, ground) {
  const found = new Map();
  for (const { x, y, z, row, share } of lamps) {
    const size = row.reach * GLOW,
      key = [rows.indexOf(row), ...[x, y, z].map(value => Math.floor(value / size))].join();
    if (!found.has(key)) found.set(key, { x: 0, y: 0, z: 0, size, color: row.color, thick: row.air * share, count: 0 });
    const glow = found.get(key);
    glow.x += x;
    glow.y += y;
    glow.z += z;
    glow.count++;
  }
  return [...found.values()]
    .filter(({ thick }) => thick > 0)
    .map(({ x, y, z, count, size, color, thick }) => ({
      x: x / count,
      y: y / count,
      z: z / count,
      size,
      thick: thick * Math.min(1.6, Math.sqrt(count)),
      tint: [...color, 0]
    }))
    .map(glow => ({ ...glow, over: overGround(glow, ground) }));
}

// The way the ground under a glow faces, as long as its middle is high over it (glowMaterial), and that it is drawn out along none.
function overGround({ x, y, z, size }, ground) {
  const [east, west, north, south] = [
      [size, 0],
      [-size, 0],
      [0, size],
      [0, -size]
    ].map(([byX, byY]) => ground.surfaceAt(x + byX, y + byY)),
    facing = new THREE.Vector3((west - east) / (2 * size), (south - north) / (2 * size), 1).normalize(),
    lies = Math.max(ground.surfaceAt(x, y), (east + west + north + south) / 4);
  return [...facing.multiplyScalar(Math.max((z - lies) * facing.z, size * 0.01)), 1];
}

// What comes together on a dot: the light in three colours, its strongest lamp and all of them, and how high the ground is.
const SUMS = 6;
const facing = { x: 0, y: 0, z: 1 };

export class GroundLamps extends AirSheets {
  // rows: of readGroundLamps; environment: the light of the battle, for how bright each group is
  constructor(ground, rows, environment) {
    super(MOST_GLOWS, glowMaterial());
    this.ground = ground;
    this.rows = rows;
    this.shares = new Map(rows.map(row => [row, shareOf(row.group, environment || {})]));
    this.version = ground.version;
    this.changed = -Infinity;
    this.lamps = this.standing();
    this.glows = glowsOf(this.lamps, rows, ground);
    this.measure();
    this.paint(this.lamps);
    this.texture.needsUpdate = true;
  }

  // Makes the picture, as wide as the lamps need it. It stays so.
  measure() {
    const { ground } = this,
      lit = this.lamps.filter(({ row }) => row.bright > 0),
      [acrossX, acrossY] = [ground.halfX, ground.halfY].map((half, axis) => {
        let [from, to] = [Infinity, -Infinity];
        for (const { x, y, row } of lit) {
          const at = axis ? y : x;
          if (Math.abs(at) > half + row.reach) continue;
          from = Math.min(from, at - row.reach);
          to = Math.max(to, at + row.reach);
        }
        return from < to ? [from, to] : [-1, 1];
      }),
      wide = Math.max(acrossX[1] - acrossX[0], acrossY[1] - acrossY[0]),
      fine = Math.min(...lit.map(({ row }) => row.reach)) / DOTS_IN_REACH;
    // (with some dots to spare, so that its edge stays dark)
    this.size = SIZES.find(size => wide / (size - 8) <= fine) || SIZES.at(-1);
    this.dot = Math.max(FINEST, wide / (this.size - 8));
    this.from = [acrossX, acrossY].map(([from, to]) => (from + to - this.size * this.dot) / 2);
    this.dots = new Uint8Array(this.size * this.size * 4);
    this.texture = new THREE.DataTexture(this.dots, this.size, this.size);
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = true;
  }

  // For the shader of the ground: where the picture's corner lies, one over how wide it is, and 1.
  get place() {
    return [...this.from, 1 / (this.size * this.dot), 1];
  }

  // The lamps there are now: { x, y, z, row, share, thing }.
  standing() {
    const lamps = [],
      // (the first row that names a type counts)
      byType = new Map(this.rows.flatMap(row => row.types.map(type => [type, row])).reverse()),
      put = (row, x, y, z, thing = null) => lamps.push({ x, y, z, row, share: this.shares.get(row), thing });
    for (const row of this.rows) for (const [x, y, z] of row.places) put(row, x, y, z ?? this.ground.surfaceAt(x, y) + row.height);
    for (const thing of this.ground.things) {
      // (a wreck gives no light)
      const row = thing.state ? null : byType.get(typeOf(thing));
      if (row) put(row, thing.x, thing.y, thing.z + row.height * (thing.scale || 1), thing);
    }
    return lamps;
  }

  // The dots a lamp can reach: [first column, first row, last column, last row].
  areaOf({ x, y, row: { reach } }) {
    const at = (value, axis) => clamp(Math.floor((value - this.from[axis]) / this.dot), 0, this.size - 1);
    return [at(x - reach, 0), at(y - reach, 1), at(x + reach, 0), at(y + reach, 1)];
  }

  // Paints what the lamps in `changed` can reach anew, with the light of all there are.
  paint(changed) {
    const { dots, size } = this,
      lit = this.lamps.filter(({ row, share }) => row.bright * share > 0),
      slots = new Int32Array(size * size), // by dot: 1 where it is painted anew, and its place in `sums` once a lamp reaches it
      most = lit.reduce((sum, lamp) => {
        const [left, top, right, bottom] = this.areaOf(lamp);
        return sum + (right - left + 1) * (bottom - top + 1);
      }, 0),
      sums = new Float32Array((Math.min(most, size * size) + 2) * SUMS);
    for (const lamp of changed) {
      const [left, top, right, bottom] = this.areaOf(lamp);
      for (let row = top; row <= bottom; row++) {
        slots.fill(1, row * size + left, row * size + right + 1);
        dots.fill(0, (row * size + left) * 4, (row * size + right + 1) * 4);
      }
    }
    const found = { slots, sums, next: 2 };
    for (const lamp of lit) this.shine(lamp, found);
    for (let at = 0; at < slots.length; at++) {
      if (slots[at] < 2) continue;
      const sum = slots[at] * SUMS,
        strongest = sums[sum + 3],
        all = sums[sum + 4];
      if (!all) continue;
      const share = (strongest * (1 + (CROWDED - 1) * (1 - Math.exp((strongest - all) / (strongest * (CROWDED - 1)))))) / all;
      // (as its root, or the faint light at its edge would go in steps)
      for (let part = 0; part < 3; part++)
        dots[at * 4 + part] = Math.round(255 * Math.sqrt(Math.min(1, (sums[sum + part] * share) / MOST_LIGHT)));
      dots[at * 4 + 3] = 255;
    }
  }

  // Adds the light of one lamp on the dots that are painted anew.
  shine(lamp, found) {
    const { ground, size, dot, from } = this,
      { slots, sums } = found,
      { x, y, z, share } = lamp,
      { reach, color, bright } = lamp.row,
      [left, top, right, bottom] = this.areaOf(lamp);
    for (let row = top; row <= bottom; row++)
      for (let column = left; column <= right; column++) {
        const at = row * size + column,
          atX = from[0] + (column + 0.5) * dot,
          atY = from[1] + (row + 0.5) * dot,
          flat = (atX - x) * (atX - x) + (atY - y) * (atY - y);
        if (!slots[at] || flat >= reach * reach) continue;
        if (slots[at] === 1) {
          slots[at] = found.next++;
          sums[slots[at] * SUMS + 5] = ground.surfaceAt(atX, atY);
        }
        const sum = slots[at] * SUMS,
          under = z - sums[sum + 5],
          away = Math.sqrt(flat + under * under);
        let thrown = bright * share * falloff(away / reach);
        if (!thrown) continue;
        // (ground over the lamp is lit where it faces it, as a slope does and the top of a cliff does not)
        if (under < 0) {
          ground.normalAt(atX, atY, facing);
          thrown *= easedBetween(-0.4, 0, (facing.x * (x - atX) + facing.y * (y - atY) + facing.z * under) / away);
        }
        for (let part = 0; part < 3; part++) sums[sum + part] += color[part] * thrown;
        sums[sum + 3] = Math.max(sums[sum + 3], thrown);
        sums[sum + 4] += thrown;
      }
  }

  // The light they throw on the ground at a place: red, green and blue.
  lightAt(x, y) {
    const column = Math.floor((x - this.from[0]) / this.dot),
      row = Math.floor((y - this.from[1]) / this.dot);
    if (Math.min(column, row) < 0 || Math.max(column, row) >= this.size) return [0, 0, 0];
    return [0, 1, 2].map(part => (this.dots[(row * this.size + column) * 4 + part] / 255) ** 2 * MOST_LIGHT);
  }

  // How many times as light a plant at a place is as without them, in red, green and blue.
  onPlant(x, y) {
    const { ambient, fillColor, fillDir, fillColor2, fillDir2, sunColor, sunDir } = lighting,
      light = this.lightAt(x, y),
      high = [fillDir, fillDir2, sunDir].map(way => Math.max(0, way.value.z));
    return ['r', 'g', 'b'].map((part, i) => {
      const day = [fillColor, fillColor2, sunColor].reduce((sum, color, one) => sum + color.value[part] * high[one], ambient.value[part]);
      return Math.min(MOST_ON_PLANTS, 1 + light[i] / Math.max(0.05, day));
    });
  }

  // After things were put on the ground or taken off it. now: milliseconds
  follow(now = performance.now()) {
    if (this.version === this.ground.version || now - this.changed < GATHERED) return;
    this.version = this.ground.version;
    const before = this.lamps,
      standing = this.standing(),
      hasNot = (lamps, { thing }) => thing && !lamps.has(thing),
      [had, has] = [before, standing].map(lamps => new Set(lamps.map(({ thing }) => thing))),
      others = [...before.filter(lamp => hasNot(has, lamp)), ...standing.filter(lamp => hasNot(had, lamp))];
    if (!others.length) return;
    this.changed = now;
    this.lamps = standing;
    this.glows = glowsOf(standing, this.rows, this.ground);
    this.paint(others);
    this.texture.needsUpdate = true;
  }

  step(eye) {
    this.count = 0;
    for (const { x, y, z, size, tint, thick, over } of this.glows) {
      const away = Math.sqrt((x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2);
      if (away >= FADES[1] || this.count === MOST_GLOWS) continue;
      tint[3] = thick * (1 - easedBetween(...FADES, away)) * easedBetween(size * NEAR[0], size * NEAR[1], away);
      if (tint[3] >= 0.004) this.add([x, y, z, size], tint, over);
    }
    this.show();
  }

  dispose() {
    super.dispose();
    this.texture.dispose();
  }
}
