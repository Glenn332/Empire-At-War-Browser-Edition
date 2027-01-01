// The grass and low bushes of a land map, for eyes that fly past them. The game's own all face one way, for a camera that
// looks down from the south: flown past, they were slivers seen edge-on and gone from behind. Here every blade turns to
// the eye where it stands, in the light and colours of the ground under it (groundmaterials.js), and the leaves of bushes
// face all ways, drawn from both sides.
import * as THREE from 'three';
import { loadTextureCanvas } from '../dds.js';
import { grassMaterial } from './groundmaterials.js';

const FACES_ONE_WAY = 0.5, // from this share of its leaves facing the same way a bush is turned about
  IS_GRASS = 0.9; // and from this one its upright leaves are blades
const GOLDEN_TURN = 2.399963; // no two near each other look the same way
const BARE_GROUND = [0.4, 0.38, 0.32];

const trianglesOf = index => Array.from({ length: Math.floor(index.length / 3) }, (_, i) => [index[i * 3], index[i * 3 + 1], index[i * 3 + 2]]);

// How much the triangles face one way, seen from above: 0 all ways, 1 all the same.
export function facingShare(geometry) {
  const index = geometry.index?.array;
  if (!index) return 0;
  const place = geometry.attributes.position.array,
    side = (from, to, axis) => place[to * 3 + axis] - place[from * 3 + axis];
  let x = 0,
    y = 0,
    all = 0;
  for (const [a, b, c] of trianglesOf(index)) {
    const acrossX = side(a, b, 1) * side(a, c, 2) - side(a, b, 2) * side(a, c, 1),
      acrossY = side(a, b, 2) * side(a, c, 0) - side(a, b, 0) * side(a, c, 2);
    x += acrossX;
    y += acrossY;
    all += Math.hypot(acrossX, acrossY);
  }
  return all ? Math.hypot(x, y) / all : 0;
}

// The leaves of a plant: the corners of all triangles that hang together.
export function leavesOf(geometry) {
  const { count } = geometry.attributes.position,
    parent = Int32Array.from({ length: count }, (_, corner) => corner);
  const rootOf = corner => {
    while (parent[corner] !== corner) corner = parent[corner] = parent[parent[corner]];
    return corner;
  };
  for (const [a, b, c] of trianglesOf(geometry.index.array)) {
    parent[rootOf(b)] = rootOf(a);
    parent[rootOf(c)] = rootOf(a);
  }
  const leaves = new Map();
  for (let corner = 0; corner < count; corner++) {
    const root = rootOf(corner);
    if (!leaves.has(root)) leaves.set(root, []);
    leaves.get(root).push(corner);
  }
  return [...leaves.values()];
}

// A bush with each leaf turned about its foot, in a geometry that shares the rest, or null where they face all ways.
export function turnedLeaves(geometry) {
  if (facingShare(geometry) < FACES_ONE_WAY) return null;
  const place = geometry.attributes.position.array,
    index = geometry.index.array,
    position = new Float32Array(place),
    normal = new Float32Array(place.length);
  leavesOf(geometry).forEach((leaf, order) => {
    const heights = leaf.map(corner => place[corner * 3 + 2]),
      low = Math.min(...heights),
      high = Math.max(...heights),
      foot = leaf.filter(corner => place[corner * 3 + 2] <= low + (high - low) * 0.3),
      middle = axis => foot.reduce((sum, corner) => sum + place[corner * 3 + axis], 0) / foot.length,
      middleX = middle(0),
      middleY = middle(1),
      cos = Math.cos(order * GOLDEN_TURN),
      sin = Math.sin(order * GOLDEN_TURN);
    for (const corner of leaf) {
      const x = place[corner * 3] - middleX,
        y = place[corner * 3 + 1] - middleY;
      position[corner * 3] = middleX + x * cos - y * sin;
      position[corner * 3 + 1] = middleY + x * sin + y * cos;
      normal[corner * 3 + 2] = 1;
    }
  });
  // (the back of each is triangles of its own: drawn from both sides, a leaf is lit from below behind)
  const both = new index.constructor(index.length * 2);
  both.set(index);
  trianglesOf(index).forEach(([a, b, c], i) => both.set([a, c, b], index.length + i * 3));
  const turned = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) turned.setAttribute(name, attribute);
  // (they stay turned about, and do not follow the camera)
  turned.deleteAttribute('bladeRoot');
  turned.setAttribute('position', new THREE.BufferAttribute(position, 3));
  turned.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  turned.setIndex(new THREE.BufferAttribute(both, 1));
  turned.computeBoundingBox();
  return turned;
}

// Plain upright blades, as the grass material takes them, or null where they are none.
export function bladesOf(geometry) {
  const picture = geometry.attributes.uv?.array;
  if (!picture || !geometry.index || facingShare(geometry) < IS_GRASS) return null;
  const leaves = leavesOf(geometry);
  if (leaves.some(leaf => leaf.length !== 4)) return null;
  const parts = { position: [], leaf: [], uv: [], index: [] };
  leaves.forEach((leaf, order) => addBlade(parts, geometry.attributes.position.array, picture, leaf, order));
  const blades = new THREE.BufferGeometry();
  blades.setAttribute('position', new THREE.Float32BufferAttribute(parts.position, 3));
  blades.setAttribute('leaf', new THREE.Float32BufferAttribute(parts.leaf, 3));
  blades.setAttribute('uv', new THREE.Float32BufferAttribute(parts.uv, 2));
  blades.setIndex(parts.index);
  // (as far as it reaches, whichever way it is turned)
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  blades.boundingBox = geometry.boundingBox.clone().expandByScalar(20);
  return blades;
}

function addBlade(parts, place, picture, leaf, order) {
  const byHeight = leaf.slice().sort((one, other) => place[one * 3 + 2] - place[other * 3 + 2]),
    [one, other] = byHeight,
    middle = [0, 1, 2].map(axis => (place[one * 3 + axis] + place[other * 3 + axis]) / 2),
    // (along its foot, from the left of its picture to the right)
    way = picture[one * 2] < picture[other * 2] ? 1 : -1,
    footX = (place[other * 3] - place[one * 3]) * way,
    footY = (place[other * 3 + 1] - place[one * 3 + 1]) * way,
    long = Math.hypot(footX, footY) || 1,
    turn = Math.sin((order + 1) * GOLDEN_TURN) * 0.7,
    beside = [];
  byHeight.forEach((corner, i) => {
    const [x, y, z] = middle.map((value, axis) => place[corner * 3 + axis] - value),
      along = (x * footX + y * footY) / long,
      over = i < 2 ? 0 : Math.hypot(z, x - (along * footX) / long, y - (along * footY) / long);
    beside.push(along);
    parts.position.push(...middle);
    parts.leaf.push(along, over, turn);
    parts.uv.push(picture[corner * 2], picture[corner * 2 + 1]);
  });
  // its corners in turn: along the foot, and over each end of it the corner on that side
  const first = order * 4,
    [near, far] = Math.abs(beside[2] - beside[1]) < Math.abs(beside[3] - beside[1]) ? [2, 3] : [3, 2];
  parts.index.push(first, first + 1, first + near, first, first + near, first + far);
}

// ---- pictures and colours ----

// The pixels of a texture, made this small, or null.
export async function pixelsOf(name, across) {
  try {
    const picture = await loadTextureCanvas(name);
    if (!picture) return null;
    const small = document.createElement('canvas');
    small.width = small.height = across;
    const context = small.getContext('2d', { willReadFrequently: true });
    context.imageSmoothingQuality = 'high';
    context.drawImage(picture, 0, 0, across, across);
    return context.getImageData(0, 0, across, across).data;
  } catch {
    return null;
  }
}

// The mean colour of pixels where they can be seen, 0 to 1 each, or null.
export function meanColor(pixels) {
  if (!pixels) return null;
  const sum = [0, 0, 0];
  let all = 0;
  for (let at = 0; at < pixels.length; at += 4) {
    all += pixels[at + 3];
    for (let i = 0; i < 3; i++) sum[i] += (pixels[at + i] / 255) * pixels[at + 3];
  }
  return all ? sum.map(value => value / all) : null;
}

export const colorOf = async name => meanColor(await pixelsOf(name, 16));

// Whether pixels are of a plant in flower: petals over a green foot, or bright red all over. Twigs, reeds and dry grass
// are of one colour from the foot up, or have little green.
export function isInFlower(pixels, across) {
  const seen = [];
  for (let i = 0; i < across * across; i++) if (pixels[i * 4 + 3] > 90) seen.push(i);
  if (!seen.length) return false;
  const top = Math.floor(seen[0] / across),
    tall = Math.floor(seen[seen.length - 1] / across) + 1 - top,
    head = { all: 0, petals: 0 },
    foot = { all: 0, petals: 0, green: 0 };
  let red = 0;
  for (const i of seen) {
    const [r, g, b] = [pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]],
      most = Math.max(r, g, b),
      isVivid = most > 90 && most - Math.min(r, g, b) > 0.3 * most,
      isPetal = isVivid && (r > 1.25 * g || b > 1.12 * g || (r > 1.05 * g && r > 130 && b < 0.45 * r)),
      down = (Math.floor(i / across) - top) / tall;
    if (isVivid && r > 2 * g) red++;
    if (down < 0.4) {
      head.all++;
      if (isPetal) head.petals++;
    } else if (down >= 0.6) {
      foot.all++;
      if (isPetal) foot.petals++;
      if (g >= r && g > b) foot.green++;
    }
  }
  return red > 0.2 * seen.length || (head.petals > 0.15 * head.all && foot.petals < 0.1 * foot.all && foot.green > 0.6 * foot.all);
}

export async function isFlowerPicture(name) {
  const pixels = name ? await pixelsOf(name, 64) : null;
  return !!pixels && isInFlower(pixels, 64);
}

// isSwaying: whether it moves in the wind (groundsway.js)
export async function grassMaterialOf(name, map, isSwaying = false) {
  const [r, g, b] = (await colorOf(name)) || [0.4, 0.4, 0.3];
  return grassMaterial(map, 1 / Math.max(0.05, r * 0.299 + g * 0.587 + b * 0.114), isSwaying);
}

// ---- the ground a plant stands on ----

const SNOW = /snow|frost|(^|_)ice/i;

// What the textures of the ground look like, and which one lies where.
export class GroundColors {
  constructor(ground) {
    this.ground = ground;
    this.layers = ground.map.terrain.layers;
    this.isSnow = this.layers.map(layer => SNOW.test(layer?.texture || ''));
    this.hasSnow = this.isSnow.some(Boolean);
    this.colors = [];
    this.lamps = null; // GroundLamps, which light what stands here (groundview.js)
  }

  async load() {
    const used = new Set(this.ground.far.layers);
    this.colors = await Promise.all(
      this.layers.map(async (layer, i) => {
        const color = (layer?.texture && used.has(i) && (await colorOf(layer.texture))) || BARE_GROUND;
        return color.map((value, part) => value * (layer?.diffuse?.[part] ?? 1));
      })
    );
    return this;
  }

  cornerAt(x, y) {
    const { ground } = this,
      { xs, ys, columns } = ground.far,
      column = ground.columnAt(x),
      row = ground.rowAt(y);
    return (y - ys[row] > ys[row + 1] - y ? row + 1 : row) * columns + (x - xs[column] > xs[column + 1] - x ? column + 1 : column);
  }

  layerAt(x, y) {
    return this.ground.far.layers[this.cornerAt(x, y)];
  }

  // The colour of the ground and how light it lies there, 0 to 1 each.
  lookAt(x, y) {
    const { layers, shades } = this.ground.far,
      corner = this.cornerAt(x, y);
    return [...(this.colors[layers[corner]] || BARE_GROUND), Math.min(1, shades[corner] / 254)];
  }

  // How many times as light it is there for the lamps, in red, green and blue.
  lampsAt(x, y) {
    return this.lamps?.onPlant(x, y) || [1, 1, 1];
  }

  // The look of the ground a blade of grass takes its light from: in that of the lamps too.
  lookOfGrass(x, y) {
    const look = this.lookAt(x, y);
    if (!this.lamps) return look;
    const times = this.lampsAt(x, y),
      mean = (times[0] + times[1] + times[2]) / 3;
    return [...times.map((value, i) => (look[i] * value) / mean), look[3] * mean];
  }

  // Whether a place lies in snow, or is a bare patch with that all round it.
  isInSnow(x, y) {
    if (!this.hasSnow) return false;
    if (this.isSnow[this.layerAt(x, y)]) return true;
    let around = 0;
    for (let turn = 0; turn < 8; turn++) if (this.isSnow[this.layerAt(x + Math.cos((turn * Math.PI) / 4) * 120, y + Math.sin((turn * Math.PI) / 4) * 120)]) around++;
    return around > 4;
  }
}
