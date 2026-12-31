// What stands on the ground of a battle over land: trees, rocks, grass and buildings. All of one kind in one tile of the
// map is drawn as one, as far as it is tall enough to be seen, and tall things far off in a simpler shape.
import * as THREE from 'three';
import { AnimState } from '../ala.js';
import { loadModel } from '../model.js';
import { bladesOf, colorOf, grassMaterialOf, isFlowerPicture, pixelsOf, turnedLeaves } from './groundplants.js';
import { brighterFor, fullerPlant, leafMaterial, ownLook, THINS } from './groundleaves.js';
import { poseShare, tintNumbers } from './groundposes.js';
import { grows, isTree as isTreeName } from './groundthings.js';

const TILE = 1600;
// how far off a kind is seen, by the height of its tallest: below the first number, as far as the second
const SEEN = [
  [12, 2200],
  [40, 5200],
  [Infinity, 12000]
];
const SKYLINE_SEEN = 17000; // how far off the towers of a city past the battle are seen
const CITY_SIMPLER_FROM = 1600; // a city has thousands of tall things
const SIMPLER_FROM = 3400, // tall things with many triangles are drawn simpler from here
  SIMPLER_ABOVE = 60, // when they are at least this tall
  MANY_CORNERS = 900, // and have this many corners
  SIMPLER_STEPS = [4, 4, 9], // how many steps are left of them across, along and up
  MOST_LEAVES = 800; // and the most triangles of a tree there
// The leaves of trees are cut out of their picture where it is half clear. Far off, what is left of that is a mean of leaf
// and gap, and few dots would pass: trees came apart into flickering dashes. There less is cut.
const THIN_FROM = 2500,
  THIN_CUT = 0.08;
const PICTURE = 128; // dots to a side at which a plant's picture is looked at for gaps
const HIDDEN = /COLLISION|SHADOW|STEALTH/i,
  TREE = /(?<!s)tree|palm|maple|(?<!s)pine|canopy/i;

export const seenFrom = tall => SEEN.find(([below]) => tall < below)[1];

// The triangles left when all corners in one step of the box round a shape are one corner.
export function simplerIndex(geometry, steps = SIMPLER_STEPS) {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { position } = geometry.attributes,
    { min, max } = geometry.boundingBox,
    low = min.toArray(),
    wide = max.toArray().map((value, axis) => value - low[axis] || 1),
    firstIn = new Map(),
    known = new Set(),
    left = [];
  const cornerFor = corner => {
    const step = [position.getX(corner), position.getY(corner), position.getZ(corner)].reduce((sum, value, axis) => sum * 32 + Math.round(((value - low[axis]) / wide[axis]) * steps[axis]), 0);
    if (!firstIn.has(step)) firstIn.set(step, corner);
    return firstIn.get(step);
  };
  const { index } = geometry,
    count = index ? index.count : position.count;
  for (let at = 0; at + 2 < count; at += 3) {
    const triangle = [0, 1, 2].map(i => cornerFor(index ? index.getX(at + i) : at + i)),
      key = [...triangle].sort((one, other) => one - other).join();
    if (new Set(triangle).size < 3 || known.has(key)) continue;
    known.add(key);
    left.push(...triangle);
  }
  return left;
}

// The triangles of a tree's largest pieces, no more than so many: its small twigs and leaves are left out.
export function largestPieces(geometry, most = MOST_LEAVES) {
  const { position } = geometry.attributes,
    { index } = geometry,
    count = index ? index.count : position.count,
    corner = at => (index ? index.getX(at) : at),
    leader = Array.from({ length: position.count }, (_, i) => i),
    from = new THREE.Vector3(),
    one = new THREE.Vector3(),
    other = new THREE.Vector3();
  const leaderOf = start => {
    let at = start;
    while (leader[at] !== at) at = leader[at] = leader[leader[at]];
    return at;
  };
  for (let at = 0; at + 2 < count; at += 3) for (const next of [1, 2]) leader[leaderOf(corner(at + next))] = leaderOf(corner(at));
  const pieces = new Map();
  for (let at = 0; at + 2 < count; at += 3) {
    const triangle = [0, 1, 2].map(i => corner(at + i)),
      key = leaderOf(triangle[0]);
    let piece = pieces.get(key);
    if (!piece) pieces.set(key, (piece = { area: 0, triangles: [] }));
    from.fromBufferAttribute(position, triangle[0]);
    one.fromBufferAttribute(position, triangle[1]).sub(from);
    other.fromBufferAttribute(position, triangle[2]).sub(from);
    piece.area += one.cross(other).length();
    piece.triangles.push(...triangle);
  }
  const left = [];
  for (const { triangles } of [...pieces.values()].sort((first, second) => second.area - first.area)) if (left.length + triangles.length <= most * 3) left.push(...triangles);
  return left;
}

function farLeaves(material) {
  const cut = material.uniforms?.alphaRef;
  if (!(cut?.value > THIN_CUT)) return null;
  const far = material.clone();
  // (its light and pictures are the same ones, not copies)
  far.uniforms = { ...material.uniforms, alphaRef: { value: THIN_CUT } };
  far.userData = material.userData;
  return far;
}

// look: how a thing stands and its tint (groundposes.js), or null
export const kindKey = (model, state, look = null) => `${model}|${state || 0}${look ? '|' + look.type : ''}`;

// Puts a model that was just made into the pose of a look.
export function takePose(model, look) {
  if (look?.clip) new AnimState(model, look.clip).seek(poseShare(look));
}

const isShown = part => {
  for (let node = part; node; node = node.parent) if (node.visible === false || HIDDEN.test(node.name || '')) return false;
  return true;
};

export class GroundProps {
  // moves(model): whether things of that model are drawn one by one elsewhere (groundlife.js)
  // plants: a <Plants> (groundleaves.js), or null for plants as they are in the game
  constructor(ground, colors, moves = () => false, plants = null) {
    this.ground = ground;
    this.colors = colors;
    this.plants = plants;
    this.moves = moves;
    this.root = new THREE.Group();
    this.root.name = 'BattleProps';
    this.kinds = new Map(); // by model file and damaged state: its parts, or null
    this.tiles = new Map();
    this.gone = []; // what tiles made anew had, freed at the end: other tiles draw from the same corners
    this.version = -1;
    this.changes = 0; // how often the tiles were looked over
  }

  async load() {
    await Promise.all(this.ground.things.map(({ model, state, look }) => this.loadKind(model, state, look)));
    this.follow();
    return this;
  }

  // The parts a model is drawn with here: { geometry, material, matrix, ... }.
  async partsOf(name) {
    await this.loadKind(name);
    return this.kinds.get(kindKey(name))?.parts || [];
  }

  async loadKind(name, state = 0, look = null) {
    const key = kindKey(name, state, look);
    if (this.kinds.has(key)) return;
    this.kinds.set(key, null);
    const model = await loadModel(name, state ? { alt: state } : undefined).catch(() => null);
    if (!model) return;
    takePose(model, look);
    const pictures = model.model.meshes.flatMap(mesh => mesh.subs).map(sub => sub.material),
      kind = { parts: [], leaves: [], isTree: TREE.test(name), isFlower: false };
    model.root.updateMatrixWorld(true);
    const meshes = [];
    model.root.traverse(part => {
      if (part.isMesh && !Array.isArray(part.material) && isShown(part)) meshes.push(part);
    });
    for (const mesh of meshes) kind.parts.push(await this.partOf(mesh, pictures));
    if (this.plants && grows(name)) kind.leaves = await this.leavesFor(name, meshes, kind.parts);
    for (const part of kind.parts) part.tint = tintNumbers(look);
    if (look?.tint) {
      shade.setRGB(...look.tint);
      for (const { material } of kind.leaves) {
        material.uniforms.diffuse.value.multiply(shade);
        material.uniforms.emissive.value.multiply(shade);
      }
    }
    if (pictures.length && pictures.every(picture => /grass/i.test(picture?.shader || ''))) kind.isFlower = (await Promise.all(pictures.map(picture => isFlowerPicture(picture.params?.BaseTexture)))).some(Boolean);
    this.kinds.set(key, kind);
    // (one put there during the battle shows as soon as it is loaded)
    this.version = -1;
  }

  // One mesh of a model as it is drawn here: grass as blades, bushes with their leaves turned about, all else as it is.
  async partOf(mesh, pictures) {
    const { geometry, material } = mesh;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const part = { base: geometry, geometry, material, matrix: mesh.matrixWorld.clone(), tall: geometry.boundingBox.max.z - geometry.boundingBox.min.z, isGrass: false, isPlant: false, far: null, simple: undefined };
    if (!material.transparent || material.userData.additive) return part;
    const name = pictures.map(picture => picture?.params?.BaseTexture).find(Boolean),
      map = material.uniforms?.map?.value,
      blades = name && map ? bladesOf(geometry) : null;
    if (blades)
      return { ...part, geometry: blades, material: await grassMaterialOf(name, map, !!this.plants), isGrass: true, isPlant: true };
    const leaves = turnedLeaves(geometry);
    return leaves ? { ...part, geometry: leaves, isPlant: true } : part;
  }

  // The parts of a plant drawn in place of its own, which only throw its shadow then: none for grass, and for plants with a
  // shader of a mod.
  async leavesFor(name, meshes, parts) {
    const isTree = isTreeName(name),
      drawn = meshes.filter(
        ({ material, geometry }) => material.uniforms?.map?.value?.isTexture && !material.userData.additive && geometry.index
      );
    if (
      !drawn.length ||
      drawn.length < meshes.length ||
      parts.some(part => part.isGrass) ||
      !drawn.some(({ material }) => material.transparent)
    )
      return [];
    const nameOf = ({ material }) => material.uniforms.map.value.name,
      pictureOf = async mesh => {
        const pixels = await pixelsOf(nameOf(mesh), PICTURE);
        return pixels && { pixels, across: PICTURE };
      },
      plant = await fullerPlant(drawn, { isTree, fuller: this.plants.fuller, pictureOf });
    return Promise.all(
      plant.map(async ({ mesh, cut, own, geometry }) => {
        const color = cut ? await colorOf(nameOf(mesh)) : null,
          bright = brighterFor(color);
        return {
          geometry,
          far: ownLeaves(geometry, own),
          material: leafMaterial(mesh.material, { cut, bright, isTree }),
          color: color?.map(value => value * bright) || null,
          isTree
        };
      })
    );
  }

  // After things were put on the ground or taken off it, or moved with it: the tiles that differ are made anew.
  follow() {
    if (this.version === this.ground.version) return;
    this.version = this.ground.version;
    this.changes++;
    const wanted = new Map();
    for (const thing of this.ground.things) {
      if (!thing.state && !thing.look && this.moves(thing.model)) continue;
      const name = kindKey(thing.model, thing.state, thing.look),
        kind = this.kinds.get(name);
      if (kind === undefined)
        this.loadKind(thing.model, thing.state, thing.look).catch(error => console.warn('thing on the ground', error));
      if (!kind || (kind.isFlower && this.colors.isInSnow(thing.x, thing.y))) continue;
      const column = Math.floor(thing.x / TILE),
        row = Math.floor(thing.y / TILE),
        key = `${name}|${column}|${row}`;
      let tile = wanted.get(key);
      if (!tile) wanted.set(key, (tile = { kind, column, row, things: [] }));
      tile.things.push(thing);
    }
    for (const [key, tile] of this.tiles) if (!wanted.has(key)) this.dropTile(key, tile);
    for (const [key, tile] of wanted) {
      const stamp = tile.things.map(thing => `${thing.x.toFixed(1)},${thing.y.toFixed(1)},${thing.z.toFixed(1)}`).join('|'),
        before = this.tiles.get(key);
      if (before?.stamp === stamp) continue;
      if (before) this.dropTile(key, before);
      this.tiles.set(key, this.makeTile({ ...tile, stamp }));
    }
  }

  dropTile(key, tile) {
    this.tiles.delete(key);
    for (const { mesh } of tile.drawn) {
      this.root.remove(mesh);
      this.gone.push(mesh);
    }
  }

  makeTile({ kind, column, row, things, stamp }) {
    const { city } = this.ground,
      simplerFrom = city ? CITY_SIMPLER_FROM : SIMPLER_FROM,
      scale = Math.max(...things.map(thing => thing.scale || 1)),
      tall = Math.max(0, ...kind.parts.map(part => part.tall * scale)),
      tile = { stamp, x: (column + 0.5) * TILE, y: (row + 0.5) * TILE, tall, reach: city && things.some(thing => thing.isFar) ? SKYLINE_SEEN : seenFrom(tall), drawn: [] };
    for (const part of kind.leaves) this.addLeaves(tile, part, things);
    for (const part of kind.parts) {
      if (kind.leaves.length) {
        tile.drawn.push({
          mesh: this.meshOf(part, part.geometry, things),
          near: -Infinity,
          reach: -Infinity,
          material: part.material,
          far: null
        });
        continue;
      }
      const isSimpler = tall >= SIMPLER_ABOVE && !part.isPlant && part.geometry.attributes.position.count >= MANY_CORNERS * (kind.isTree ? 2 : 1),
        full = this.meshOf(part, part.geometry, things);
      if (kind.isTree && part.far === null) part.far = farLeaves(part.material) || false;
      tile.drawn.push({ mesh: full, near: -Infinity, reach: isSimpler ? simplerFrom : tile.reach, material: part.material, far: kind.isTree ? part.far || null : null });
      if (!isSimpler) continue;
      part.simple ??= this.simpler(part.geometry, kind.isTree ? largestPieces : simplerIndex);
      if (part.simple) tile.drawn.push({ mesh: this.meshOf(part, part.simple, things), near: simplerFrom, reach: tile.reach, material: part.material, far: kind.isTree ? part.far || null : null });
      else tile.drawn.at(-1).reach = tile.reach;
    }
    return tile;
  }

  // The leaves or the wood of a fuller plant: with those added to it near by, with its own further off, and a tree of many far
  // off with its largest alone.
  addLeaves(tile, part, things) {
    const own = new THREE.InstancedBufferAttribute(
        Float32Array.from(things.flatMap(thing => ownLook(thing, this.colors.lookAt(thing.x, thing.y), part.color, part.isTree))),
        4
      ),
      isLarge = part.isTree && part.far.index.count > MOST_LEAVES * 3,
      steps = [
        [part.geometry, -Infinity, THINS[1]],
        [part.far, THINS[1], isLarge ? SIMPLER_FROM : tile.reach]
      ];
    if (isLarge) steps.push([(part.simple ??= this.simpler(part.far, largestPieces)), SIMPLER_FROM, tile.reach]);
    for (const [geometry, near, reach] of steps) {
      if (near >= tile.reach) continue;
      const mesh = this.meshOf({ ...part, matrix: ONE_PLACE, own }, geometry, things);
      mesh.userData.isPlant = true; // (its model's own parts throw the shadow)
      tile.drawn.push({ mesh, near, reach: Math.min(reach, tile.reach), material: part.material, far: null });
    }
  }

  simpler(geometry, indexOf) {
    const index = indexOf(geometry);
    if (!index.length) return false;
    const simple = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) simple.setAttribute(name, attribute);
    simple.setIndex(index);
    simple.boundingBox = geometry.boundingBox;
    return simple;
  }

  meshOf(part, source, things) {
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(source.index);
    geometry.boundingBox = source.boundingBox;
    if (part.isGrass) geometry.setAttribute('ground', new THREE.InstancedBufferAttribute(Float32Array.from(things.flatMap(thing => this.colors.lookAt(thing.x, thing.y))), 4));
    else if (part.own) geometry.setAttribute('own', part.own);
    // (the materials of models take a tint for each)
    else
      geometry.setAttribute(
        'instanceTint',
        new THREE.InstancedBufferAttribute(Float32Array.from(things.flatMap(() => part.tint || [0, 0, 0, 0])), 4)
      );
    const mesh = new THREE.InstancedMesh(geometry, part.material, things.length);
    things.forEach((thing, i) => mesh.setMatrixAt(i, place.fromArray(thing.matrix).multiply(part.matrix)));
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    mesh.userData.isPlant = part.isPlant;
    this.root.add(mesh);
    return mesh;
  }

  // Shows what is near enough to the eye.
  show(eye) {
    for (const tile of this.tiles.values()) {
      const away = Math.hypot(tile.x - eye.x, tile.y - eye.y) - TILE * 0.7;
      for (const { mesh, near, reach, material, far } of tile.drawn) {
        mesh.visible = away >= near && away < reach;
        if (far) mesh.material = away > THIN_FROM ? far : material;
      }
    }
  }

  // What throws a shadow: everything but grass and low bushes.
  *casters() {
    for (const tile of this.tiles.values()) if (tile.tall > 12) for (const { mesh, near } of tile.drawn) if (near < 0 && !mesh.userData.isPlant) yield mesh;
  }

  dispose() {
    for (const { drawn } of this.tiles.values()) for (const { mesh } of drawn) this.gone.push(mesh);
    for (const mesh of this.gone) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const kind of this.kinds.values()) {
      for (const { geometry, far, simple, material } of kind?.leaves || [])
        for (const made of [geometry, far, simple, material]) made?.dispose();
      for (const part of kind?.parts || []) {
        part.base.dispose();
        part.geometry.dispose();
        if (part.simple) part.simple.dispose();
        if (part.far) part.far.dispose();
        if (part.isGrass) part.material.dispose();
      }
    }
  }
}

// A plant with the first corners of its index only, which are its own.
function ownLeaves(geometry, own) {
  const far = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) far.setAttribute(name, attribute);
  far.setIndex(new THREE.BufferAttribute(geometry.index.array.slice(0, own), 1));
  far.boundingBox = geometry.boundingBox;
  return far;
}

const shade = new THREE.Color(),
  place = new THREE.Matrix4(),
  ONE_PLACE = new THREE.Matrix4();
