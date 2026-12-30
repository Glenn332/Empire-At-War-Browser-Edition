// The dark at the foot of all that stands on the land of a battle, where it keeps the light of the sky off the ground
// (<Foot_Shade> in the <Ground_Look> of a mod). A picture of the whole battle from above holds it, made from the things and
// how wide they are; the shader of the ground takes it from there (groundfinish.js).
import * as THREE from 'three';
import { number } from './effectrows.js';
import { clamp } from './groundshape.js';
import { grows, isTree } from './groundthings.js';

const FINE = 2048; // dots to a side
const PAST_EDGE = 1600; // how far past the battle it goes on
const EDGE = 48; // dots at its border over which it fades: what lies there goes on as far as the land does
const LOW = /grass|grnd|groundcover|weed|fern|cattail|tulip|bush|vine|flower/i,
  GRASS = /grass|grnd|groundcover|tulip|flower/i;
const WIDEST = 700; // what is wider is a piece of land
const WIDE = 2.4; // how many times `soft` a shade goes out
const GATHERED = 1000; // milliseconds from one change of the picture to the next: a battle puts many things down one by one
const FINE_FADE = 200, // how finely the fade of a shade is counted
  FADE = Float32Array.from({ length: WIDE * FINE_FADE + 1 }, (_, i) => Math.exp(-((i / FINE_FADE) ** 2)));
const LEAST = 90, // where it is this dark already, of 255, no more is added
  LEAST_GRASS = 240; // and none by grass: a whole field of it is hardly darker than the ground about it

// { strength } of a <Foot_Shade>, or null.
export const readFootShade = node => (node ? { strength: Math.min(2, number(node, 'Strength', 1)) } : null);

// How a thing darkens the ground: { x, y, halfX, halfY, turnX, turnY, soft, dark, least, isBox }: over `soft` round an oval, or
// a box with its corners, of these half sides, and nowhere to less than `least` of 255.
export function footShadesOf(thing) {
  const { x, y, type, model, scale = 1, shape, matrix } = thing,
    name = `${type.name} ${model}`,
    box = shape?.box,
    low = GRASS.test(name) ? { dark: 0.06, least: LEAST_GRASS } : { dark: 0.3 };
  if (!box) return LOW.test(name) ? [{ x, y, halfX: 0, halfY: 0, turnX: 1, turnY: 0, soft: 10 * scale, ...low }] : [];
  const wide = Math.max(box[3] - box[0], box[4] - box[1]) * scale,
    tall = (box[5] - box[2]) * scale;
  if (wide > WIDEST) return [];
  const spot = (soft, dark, size = 0) => ({ x, y, halfX: size, halfY: size, turnX: 1, turnY: 0, soft, dark });
  // (the foot of its trunk, and all that is under its leaves)
  if (isTree(name)) return [spot(Math.min(10, 6 + tall * 0.05), 0.55, 1), spot(clamp(wide * 0.55, 8, 70), 0.2)];
  if (LOW.test(name)) return [{ ...spot(clamp(wide * 0.6, 6, 26)), ...low }];
  if (tall < 2) return [];
  const longX = Math.hypot(matrix[0], matrix[1]) || 1,
    longY = Math.hypot(matrix[4], matrix[5]) || 1,
    middleX = (box[0] + box[3]) / 2,
    middleY = (box[1] + box[4]) / 2,
    isBox = !grows(name);
  return [
    {
      x: matrix[12] + matrix[0] * middleX + matrix[4] * middleY,
      y: matrix[13] + matrix[1] * middleX + matrix[5] * middleY,
      halfX: ((box[3] - box[0]) / 2) * longX * (isBox ? 0.95 : 0.85),
      halfY: ((box[4] - box[1]) / 2) * longY * (isBox ? 0.95 : 0.85),
      turnX: matrix[0] / longX,
      turnY: matrix[1] / longX,
      soft: clamp(3 + tall * 0.3, 4, 30),
      dark: 0.42 * Math.min(1, 0.35 + tall / 30),
      isBox
    }
  ];
}

// How far a place is outside a box or an oval round 0, in units.
function outOfBox(along, across) {
  const [x, y] = [Math.max(0, along), Math.max(0, across)];
  return Math.sqrt(x * x + y * y);
}

function outOfOval(along, across, halfX, halfY) {
  const away = Math.sqrt(along * along + across * across);
  if (!halfX || !away) return away;
  const [x, y] = [along / halfX, across / halfY];
  return Math.max(0, away - away / Math.sqrt(x * x + y * y));
}

export class FootShade {
  constructor(ground, { strength }) {
    this.ground = ground;
    this.strength = strength;
    this.reach = Math.max(ground.halfX, ground.halfY) + PAST_EDGE;
    this.dots = new Uint8Array(FINE * FINE).fill(255);
    this.known = new Map(); // the things it has, and the shades of each
    this.version = -1;
    this.changed = -Infinity;
    this.texture = new THREE.DataTexture(this.dots, FINE, FINE, THREE.RedFormat);
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.unpackAlignment = 1;
    // (WebGPU makes smaller sizes only for pictures of four channels)
    this.texture.generateMipmaps = false;
    this.texture.mipmaps = [{ data: this.dots, width: FINE, height: FINE }];
    for (let size = FINE >> 1; size; size >>= 1)
      this.texture.mipmaps.push({ data: new Uint8Array(size * size).fill(255), width: size, height: size });
    this.follow();
  }

  // Adds what was put on the ground since, and gives back the light where something was taken off it. now: milliseconds
  follow(now = performance.now()) {
    const { ground, known, reach } = this;
    if (this.version === ground.version || now - this.changed < GATHERED) return;
    this.version = ground.version;
    const there = new Set(ground.things),
      gone = [...known.keys()].filter(thing => !there.has(thing)),
      fresh = ground.things.filter(thing => !known.has(thing)),
      areas = gone.flatMap(thing => known.get(thing).map(shade => shade.area));
    for (const thing of gone) known.delete(thing);
    for (const area of areas) this.lighten(area);
    for (const thing of fresh) {
      const isNear = Math.max(Math.abs(thing.x), Math.abs(thing.y)) < reach,
        shades = isNear ? footShadesOf(thing).map(shade => ({ ...shade, area: this.areaOf(shade) })) : [];
      known.set(thing, shades);
      for (const shade of shades) {
        this.darken(shade);
        areas.push(shade.area);
      }
    }
    if (!areas.length) return;
    this.changed = now;
    this.makeSmaller(areas);
    this.texture.needsUpdate = true;
  }

  // The dots a shade can reach: [first column, first row, last column, last row].
  areaOf({ x, y, halfX, halfY, soft }) {
    const dot = (2 * this.reach) / FINE,
      far = Math.sqrt(halfX * halfX + halfY * halfY) + soft * WIDE,
      placeOf = value => clamp(Math.floor((value + this.reach) / dot), 0, FINE - 1);
    return [placeOf(x - far), placeOf(y - far), placeOf(x + far), placeOf(y + far)];
  }

  // Draws an area anew with what is still there.
  lighten(area) {
    const [left, top, right, bottom] = area;
    for (let row = top; row <= bottom; row++) this.dots.fill(255, row * FINE + left, row * FINE + right + 1);
    for (const shades of this.known.values()) for (const shade of shades) this.darken(shade, area);
  }

  // within: only the dots of this area
  darken({ x, y, halfX, halfY, turnX, turnY, soft, dark, least = LEAST, isBox, area }, within = area) {
    const { reach, dots } = this,
      dot = (2 * reach) / FINE,
      most = Math.min(0.9, dark * this.strength),
      [left, top, right, bottom] = area.map((value, side) => (side < 2 ? Math.max(value, within[side]) : Math.min(value, within[side])));
    for (let row = top; row <= bottom; row++)
      for (let column = left; column <= right; column++) {
        const at = row * FINE + column,
          light = dots[at];
        if (light <= least) continue;
        const fromX = (column + 0.5) * dot - reach - x,
          fromY = (row + 0.5) * dot - reach - y,
          along = Math.abs(fromX * turnX + fromY * turnY),
          across = Math.abs(fromY * turnX - fromX * turnY),
          share = (isBox ? outOfBox(along - halfX, across - halfY) : outOfOval(along, across, halfX, halfY)) / soft;
        if (share > WIDE) continue;
        const border = clamp((Math.min(row, column, FINE - 1 - row, FINE - 1 - column) - 8) / (EDGE - 8), 0, 1);
        // (less where others are already: a bed of ferns was a black patch)
        dots[at] = light * (1 - most * FADE[Math.floor(share * FINE_FADE)] * border * clamp((light - least) / (0.6 * (255 - least)), 0, 1));
      }
  }

  // The smaller sizes of the picture, where it changed.
  makeSmaller(areas) {
    const { mipmaps } = this.texture;
    for (let level = 1; level < mipmaps.length; level++) {
      const { data: from, width } = mipmaps[level - 1],
        { data: to, width: size } = mipmaps[level],
        done = new Uint8Array(size); // rows that were made whole
      for (const area of areas) {
        const [left, top, right, bottom] = area.map(value => value >> level);
        for (let row = top; row <= bottom; row++) {
          if (done[row]) continue;
          const isWhole = areas.length > size;
          if (isWhole) done[row] = 1;
          for (let column = isWhole ? 0 : left; column <= (isWhole ? size - 1 : right); column++) {
            const at = 2 * (row * width + column);
            to[row * size + column] = (from[at] + from[at + 1] + from[at + width] + from[at + width + 1] + 2) >> 2;
          }
        }
      }
    }
  }

  dispose() {
    this.texture.dispose();
  }
}
