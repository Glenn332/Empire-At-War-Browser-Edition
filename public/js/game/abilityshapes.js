// What the looks Model, Hull, Band and Beam of <Pilot_Abilities> are drawn with (abilitylooks.js): a model of the mod, the hull
// of a craft once more, and ribbons of light. Each can have a compiled shader of the mod, which reads how far the ability is
// from the values below. Everything asked for in a frame stays, and what is no longer asked for goes.
import * as THREE from 'three';
import { loadALO } from '../alo.js';
import { loadEffectsOf, lighting, surfaceMaterials } from '../model.js';

const ORDER = 5; // after the lights of the battle
export const MOST_POINTS = 64; // of a ribbon
const HULL_FORMAT = 'alD3dVertNU2';
const RIBBON_FORMAT = 'alD3dVertNU2C';

// A surface with a shader of the mod, which reads its texture as Look_Texture.
const drawnBy = ({ shader, texture }) => ({ shader, params: texture ? { Look_Texture: texture } : {} });

// A material nothing else is drawn with, so that it can fade by itself. It keeps the light of the battle.
function ownMaterials(surface, format) {
  const { materials, values } = surfaceMaterials(surface, format);
  if (values) return { materials, values };
  return {
    values,
    materials: materials.map(material => {
      const own = material.clone();
      for (const [name, uniform] of Object.entries(lighting)) if (own.uniforms[name]) own.uniforms[name] = uniform;
      return own;
    })
  };
}

const _hull = new THREE.Matrix4(),
  _x = new THREE.Vector3(),
  _y = new THREE.Vector3(),
  _z = new THREE.Vector3();

class Shape {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    this.surfaces = [];
    this.own = []; // geometries made for it
    scene.add(this.group);
  }

  add(geometry, surface, format, extra = null) {
    const { materials, values } = ownMaterials(surface, format);
    if (values && extra) Object.assign(values, extra);
    for (const [pass, material] of materials.entries()) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = ORDER + pass;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.surfaces.push({ mesh, material, values });
    }
  }

  // What its shaders read, or how strong a shader of the game draws it.
  set(look) {
    for (const { material, values } of this.surfaces) {
      if (values) Object.assign(values, look);
      else {
        const { opacity, glow } = material.uniforms;
        if (opacity) opacity.value = Math.min(1, look.Look_Color[3]);
        if (glow) glow.value = Math.max(1, look.Look_Color[3]);
      }
    }
  }

  dispose() {
    this.scene.remove(this.group);
    for (const { material } of this.surfaces) material.dispose();
    for (const geometry of this.own) geometry.dispose();
  }
}

// A mesh that bends with its bones, as one that stands still in the pose it has now: a mod's shader needs no bones of its own.
class BentHull {
  constructor(geometry, skin) {
    const { position, normal } = geometry.attributes;
    this.from = geometry.attributes;
    this.skin = skin;
    this.pose = null;
    this.geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes))
      if (!/^skin/.test(name)) this.geometry.setAttribute(name, attribute);
    this.geometry.setIndex(geometry.index);
    this.geometry.setAttribute('position', (this.position = new THREE.BufferAttribute(Float32Array.from(position.array), 3)));
    this.geometry.setAttribute('normal', (this.normal = new THREE.BufferAttribute(Float32Array.from(normal.array), 3)));
    this.follow();
  }

  follow() {
    const { mats } = this.skin;
    if (!mats || (this.pose && mats.every((value, index) => Math.abs(value - this.pose[index]) < 1e-5))) return;
    this.pose = mats.slice();
    const { position, normal, skinIndex, skinWeight } = this.from;
    for (let point = 0; point < position.count; point++) {
      bend(position.array, point * 3, 1, skinIndex.array, skinWeight.array, point * 4, mats, this.position.array);
      bend(normal.array, point * 3, 0, skinIndex.array, skinWeight.array, point * 4, mats, this.normal.array);
    }
    this.position.needsUpdate = this.normal.needsUpdate = true;
  }
}

function bend(values, at, isPlace, bones, weights, bonesAt, mats, into) {
  const [x, y, z] = [values[at], values[at + 1], values[at + 2]];
  for (let axis = 0; axis < 3; axis++) {
    let sum = 0;
    for (let bone = 0; bone < 4; bone++) {
      const weight = weights[bonesAt + bone],
        row = bones[bonesAt + bone] * 16 + axis;
      if (weight) sum += weight * (mats[row] * x + mats[row + 4] * y + mats[row + 8] * z + mats[row + 12] * isPlace);
    }
    into[at + axis] = sum;
  }
}

export class AbilityShapes {
  constructor(renderer) {
    this.renderer = renderer;
    this.shapes = new Map();
    this.asked = new Set();
    this.files = new Map(); // models and shaders asked for, once each in a battle
  }

  loaded(key, load) {
    if (!this.files.has(key)) {
      const entry = { value: null };
      this.files.set(key, entry);
      load()
        .then(value => (entry.value = value))
        .catch(error => console.warn(`Look: ${error.message}`));
    }
    return this.files.get(key).value;
  }

  modelNamed(name) {
    return this.loaded(name.toUpperCase(), async () => {
      const model = await loadALO(name);
      if (!model) throw new Error(`${name} was not found`);
      await loadEffectsOf(model);
      return model;
    });
  }

  isReady(shader) {
    return this.loaded(shader.toUpperCase(), () => loadEffectsOf({ meshes: [{ subs: [{ material: { shader } }] }] }).then(() => true));
  }

  begin() {
    this.asked.clear();
  }

  end() {
    for (const [key, shape] of this.shapes)
      if (!this.asked.has(key)) {
        shape.dispose();
        this.shapes.delete(key);
      }
  }

  dispose() {
    this.begin();
    this.end();
    this.files.clear();
  }

  // The shape under this name, made the first time.
  shape(key, make) {
    this.asked.add(key);
    let shape = this.shapes.get(key);
    if (!shape) {
      this.shapes.set(key, (shape = new Shape(this.renderer.scene)));
      make(shape);
    }
    return shape;
  }

  // A model at a place. axes: where its x, y and z go, each as long as it is stretched that way.
  model(key, name, place, axes, look) {
    const model = this.modelNamed(name);
    if (!model) return;
    const shape = this.shape(key, made => {
      for (const mesh of model.meshes)
        if (!mesh.hidden)
          for (const { geometry, material } of mesh.subs)
            if (geometry.vertices && geometry.indices) made.add(geometryOf(model, geometry), material, geometry.format);
    });
    const [ahead, left, up] = axes;
    shape.group.matrix.set(ahead.x, left.x, up.x, place.x, ahead.y, left.y, up.y, place.y, ahead.z, left.z, up.z, place.z, 0, 0, 0, 1);
    shape.group.matrixWorldNeedsUpdate = true;
    shape.set(look);
  }

  // The hull of a craft, drawn again by the shader of a look. The shader gets each point in the craft's own frame from Look_Part.
  hull(key, unit, body, row, look) {
    if (!unit.obj || !unit.model || !this.isReady(row.shader)) return;
    const shape = this.shape(key, made => {
      made.parts = [];
      made.bent = [];
      unit.obj.updateMatrixWorld(true);
      const middle = frameOf(body).invert(),
        skins = new Map((unit.model.skins || []).map(skin => [skin.mesh, skin]));
      unit.obj.traverseVisible(part => {
        // (a mesh in a mesh is a further pass of its shader)
        if (!part.isMesh || part.isInstancedMesh || part.parent.isMesh || part.material.transparent) return;
        let { geometry } = part;
        if (geometry.attributes.skinIndex) {
          if (!skins.has(part)) return;
          const bent = new BentHull(geometry, skins.get(part));
          made.bent.push(bent);
          made.own.push((geometry = bent.geometry));
        }
        const from = made.surfaces.length,
          [a, b, c, , d, e, f, , g, h, i, , x, y, z] = _hull.multiplyMatrices(middle, part.matrixWorld).elements;
        made.add(geometry, drawnBy(row), HULL_FORMAT, { Look_Part: [a, d, g, x, b, e, h, y, c, f, i, z] });
        for (const { mesh } of made.surfaces.slice(from)) made.parts.push([mesh, part]);
      });
    });
    // (the parts of a ship that stands in its plain pose are placed in their batches, not in their own matrices)
    unit.obj.updateMatrixWorld(true);
    for (const bent of shape.bent) bent.follow();
    for (const [mesh, part] of shape.parts) {
      mesh.matrix.copy(part.matrixWorld);
      mesh.matrixWorldNeedsUpdate = true;
    }
    shape.set(look);
  }

  // A ribbon through points, its flat side to the eye. Each point: { x, y, z, age (0 to 1), wide, along }. along is how far
  // along the ribbon it is, for one that loses points at its old end; without it that is counted from the first point.
  ribbon(key, points, row, look, eye) {
    if (points.length < 2 || !this.isReady(row.shader)) return;
    const shape = this.shape(key, made => {
      const geometry = ribbonGeometry();
      made.own.push(geometry);
      made.add(geometry, drawnBy(row), RIBBON_FORMAT);
    });
    fillRibbon(shape.own[0], points.slice(-MOST_POINTS), eye);
    shape.set(look);
  }
}

// The middle of a craft, the ways it faces and its size, as a frame.
function frameOf({ x, y, z, size, at }) {
  const axis = (into, ...point) => {
    const end = at(...point);
    return into.set(end.x - x, end.y - y, end.z - z);
  };
  return new THREE.Matrix4().makeBasis(axis(_x, size, 0, 0), axis(_y, 0, size, 0), axis(_z, 0, 0, size)).setPosition(x, y, z);
}

const geometries = new WeakMap();
function geometryOf(model, part) {
  if (!geometries.has(part)) {
    const { pos, nrm, uv, tan, bin, col } = part.vertices,
      geometry = new THREE.BufferGeometry();
    for (const [name, values, size] of [
      ['position', pos, 3],
      ['normal', nrm, 3],
      ['uv', uv, 2],
      ['tangent', tan, 3],
      ['binormal', bin, 3],
      ['color', col, 4]
    ])
      if (values) geometry.setAttribute(name, new THREE.BufferAttribute(values, size));
    geometry.setIndex(new THREE.BufferAttribute(part.indices, 1));
    geometries.set(part, geometry);
  }
  return geometries.get(part);
}

function ribbonGeometry() {
  const geometry = new THREE.BufferGeometry(),
    indices = [];
  for (const [name, size] of [
    ['position', 3],
    ['normal', 3],
    ['uv', 2],
    ['tangent', 3],
    ['binormal', 3],
    ['color', 4]
  ])
    geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(MOST_POINTS * 2 * size), size).setUsage(THREE.DynamicDrawUsage));
  for (let point = 0; point < MOST_POINTS - 1; point++)
    indices.push(point * 2, point * 2 + 1, point * 2 + 2, point * 2 + 2, point * 2 + 1, point * 2 + 3);
  geometry.setIndex(indices);
  return geometry;
}

// Its u goes across from 0 to 1 and its v along it in units. The colour holds the age, how far along it is, and how much of it
// is there: none where it is seen from its end and would lie folded over itself.
export function fillRibbon(geometry, points, eye) {
  const { position, normal, uv, color } = geometry.attributes;
  let long = 0;
  for (const [index, point] of points.entries()) {
    const before = points[Math.max(0, index - 1)],
      after = points[Math.min(points.length - 1, index + 1)];
    if (index) long += Math.hypot(point.x - before.x, point.y - before.y, point.z - before.z);
    _x.set(after.x - before.x, after.y - before.y, after.z - before.z).normalize();
    _z.set(eye.x - point.x, eye.y - point.y, eye.z - point.z).normalize();
    const there = Math.min(1, _y.crossVectors(_z, _x).length() * 5);
    _y.normalize();
    for (const side of [0, 1]) {
      const at = index * 2 + side,
        off = (side - 0.5) * 2 * point.wide;
      position.setXYZ(at, point.x + _y.x * off, point.y + _y.y * off, point.z + _y.z * off);
      normal.setXYZ(at, _z.x, _z.y, _z.z);
      uv.setXY(at, side, point.along ?? long);
      color.setXYZW(at, point.age, index / (points.length - 1), 0, there);
    }
  }
  for (const attribute of Object.values(geometry.attributes)) attribute.needsUpdate = true;
  geometry.setDrawRange(0, (points.length - 1) * 6);
}
