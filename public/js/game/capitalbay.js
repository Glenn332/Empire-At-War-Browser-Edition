import * as THREE from 'three';
import { shipFinish, panelUV } from './shipfinish.js';
import { db, spawnList } from '../gamedata.js';
import { loadModel, STEALTH } from '../model.js';
import { portalMaterial, containmentMaterial } from './bayportal.js';

// Stay in model coordinates even if the ship is already banking or in hyperspace.
function relativeMatrix(node, root) {
  const matrix = new THREE.Matrix4();
  for (let parent = node; parent && parent !== root; parent = parent.parent) {
    if (parent.matrixAutoUpdate) parent.updateMatrix();
    matrix.premultiply(parent.matrix);
  }
  return matrix;
}

function hullParts(model, restPose = false) {
  const parts = [];
  for (const group of new Set(model.meshByName.values())) {
    if (!group.visible || group.userData.hiddenByDefault || /BLAST|GIRDER|SHADOW|COLLISION|^SHIELD$/i.test(group.name) || STEALTH.test(group.name)) continue;
    for (const mesh of group.children) {
      if (!mesh.isMesh || !mesh.visible || !mesh.geometry.index || (!restPose && mesh.material.defines?.SKINNED)) continue;
      const matrix = relativeMatrix(mesh, model.flat || model.root);
      parts.push({ mesh, matrix, indices: mesh.geometry.index.array, solid: !mesh.material.transparent });
    }
  }
  return parts;
}

function markers(model, type) {
  const bays = [];
  const obstacles = [];
  const position = node => new THREE.Vector3().setFromMatrixPosition(relativeMatrix(node, model.root));
  for (const name of type?.list('HardPoints') || []) {
    const part = db.hardpoint(name);
    if (!part) continue;
    const bone = model.bone(part.str('Attachment_Bone')) || model.bone(part.str('Collision_Mesh')) || model.bone(part.str('Fire_Bone_A'));
    if (!bone) continue;
    if (part.str('Type').toUpperCase() === 'HARD_POINT_FIGHTER_BAY') bays.push(position(bone));
    else obstacles.push(position(bone));
  }
  const bayName = /hang[ae]r|fighter.?bay|launch.?bay|dock.?bay/i;
  if (!bays.length) for (const bone of model.bones) if (bayName.test(bone.name)) bays.push(position(bone));
  return { bays, obstacles };
}

const pending = new Map();
const cache = new WeakMap();
let worker,
  sequence = 0;

function submit(request) {
  if (typeof Worker === 'undefined') return import('./bayplacement.js').then(module => module.prepareBay(request));
  if (!worker) {
    worker = new Worker(new URL('./bayworker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const job = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) job.reject(new Error(data.error));
      else job.resolve(data.result);
      if (!pending.size) {
        worker.terminate();
        worker = null;
      }
    };
    worker.onerror = event => {
      for (const job of pending.values()) job.reject(new Error(event.message));
      pending.clear();
      worker.terminate();
      worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    worker.postMessage(
      { id, request },
      request.parts.map(part => part.positions.buffer)
    );
  });
}

function rebuild(source, cut) {
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const { array, itemSize, normalized } = attribute;
    const values = new array.constructor(array.length + (itemSize * cut.added.length) / 6);
    values.set(array);
    for (let i = 0, index = array.length; i < cut.added.length; i += 6) {
      for (let component = 0; component < itemSize; component++) {
        let value = 0;
        for (let j = 0; j < 3; j++) value += array[cut.added[i + j] * itemSize + component] * cut.added[i + j + 3];
        values[index++] = value;
      }
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(values, itemSize, normalized));
  }
  geometry.setIndex(new THREE.BufferAttribute(cut.indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

// Attachment pivots can sit far from the plates they support. Reserve the
// actual projected triangles so an intact plate cannot cover either exit.
async function attachmentParts(model, type) {
  const blockers = [];
  for (const name of type?.list('HardPoints') || []) {
    const part = db.hardpoint(name);
    const file = part?.str('Model_To_Attach');
    if (!file) continue;
    const bone = model.bone(part.str('Attachment_Bone')) || model.bone(part.str('Collision_Mesh'));
    if (!bone) continue;
    const attachment = await loadModel(file).catch(() => null);
    if (!attachment) continue;
    const anchor = relativeMatrix(bone, model.root);
    for (const item of hullParts(attachment, true)) {
      if (!item.solid) continue;
      item.matrix.premultiply(anchor);
      blockers.push(item);
    }
  }
  return blockers;
}

async function design(model, type, parts) {
  const { bays, obstacles } = markers(model, type);
  const result = await submit({
    bounds: [model.box.min.toArray(), model.box.max.toArray()],
    bays: bays.map(point => point.toArray()),
    obstacles: obstacles.map(point => point.toArray()),
    hullCount: parts.length,
    parts: parts.concat(await attachmentParts(model, type)).map(({ mesh, matrix, indices, solid }) => ({
      positions: mesh.geometry.attributes.position.clone().applyMatrix4(matrix).array,
      indices,
      solid
    }))
  });
  if (!result) return null;
  const geometry = result.cuts.map((cut, index) => cut && rebuild(parts[index].mesh.geometry, cut));
  let front = 0,
    rear = -(result.depth || 0);
  if (result.depth) {
    for (let index = 2; index < result.seams.length; index += 3) {
      front = Math.max(front, result.seams[index]);
      rear = Math.min(rear, result.seams[index]);
    }
  }
  return {
    front,
    rear,
    geometry,
    pose: new THREE.Matrix4().fromArray(result.pose),
    verticalScale: result.verticalScale,
    depth: result.depth,
    span: result.span,
    anchored: result.anchored,
    membranes: containmentGeometry(result.depth),
    lining: bayLining(result.seams, result.depth)
  };
}

// Keep parking near both entrances even on very wide ships.
function parkingCenters(length) {
  return length > 6 ? [-1.6, -length + 1.6] : [-length / 2];
}

const parkedOffsets = [
  [-0.6, 0.64],
  [0.6, 0.64],
  [-0.6, 0],
  [0.6, -0.64]
];

function deckPads(length, stocked) {
  const pads = [];
  for (const center of parkingCenters(length)) {
    for (const offset of [0.64, 0, -0.64]) {
      for (const side of [-0.6, 0.6]) {
        const occupied = stocked && parkedOffsets.some(([across, along]) => across === side && along === offset);
        pads.push({ across: side, along: center + offset, occupied });
      }
    }
  }
  return pads;
}

export async function fitCapitalBay(model, type) {
  const parts = hullParts(model);
  if (!parts.length) return null;
  let variants = cache.get(model.model);
  if (!variants) cache.set(model.model, (variants = new Map()));
  const key = parts.map(part => part.mesh.geometry.id).join(',') + ':' + (type?.list('HardPoints') || []).join(',');
  if (!variants.has(key)) variants.set(key, design(model, type, parts));
  const bay = await variants.get(key);
  if (!bay) return null;
  const entrance = new THREE.Group();
  entrance.name = 'Recessed hangar';
  entrance.applyMatrix4(bay.pose);
  entrance.scale.setScalar(bay.span);
  entrance.scale.y *= bay.verticalScale || 1;
  entrance.add(new THREE.Mesh(bay.lining, deckMaterial(!!bay.depth)));
  const field = new THREE.Mesh(bay.membranes, containmentMaterial);
  field.name = 'Atmospheric containment';
  field.raycast = () => {};
  entrance.add(field);
  const fighter = carriedFighter(type);
  const parked = fighter ? await parkedFighters(fighter, bay.verticalScale) : [];
  if (parked.length) {
    for (const center of bay.depth ? parkingCenters(bay.depth) : [0]) {
      for (const mesh of parked) {
        const craft = mesh.clone();
        craft.position.z = center;
        if (bay.depth) {
          craft.scale.y = 1 / bay.verticalScale;
          craft.position.y = 0.383 * (craft.scale.y - 1);
        }
        entrance.add(craft);
      }
    }
  }
  const replacements = [];
  parts.forEach(({ mesh }, index) => {
    const geometry = bay.geometry[index];
    if (!geometry) return;
    const source = mesh.geometry;
    mesh.traverse(child => {
      if (child.geometry !== source) return;
      replacements.push({ child, source });
      child.geometry = geometry;
    });
  });
  (model.flat || model.root).add(entrance);
  entrance.updateWorldMatrix(true, true);
  return {
    entrance,
    field,
    pads: bay.depth ? deckPads(bay.depth, parked.length > 0) : [],
    front: bay.front,
    rear: bay.rear,
    depth: bay.depth,
    span: bay.span,
    anchored: bay.anchored,
    remove() {
      entrance.removeFromParent();
      for (const { child, source } of replacements) child.geometry = source;
    }
  };
}

export class CapitalBays {
  constructor(game) {
    this.game = game;
    this.fitted = new Map();
    this.next = 0;
  }

  // The ships have bays where players can land in them (Ship_Hangar); a mode without it keeps the hulls as they are.
  update(areOpen = true) {
    if (!areOpen) {
      if (this.fitted.size) this.dispose();
      return;
    }
    const world = this.game.world;
    containmentMaterial.uniforms.time.value = world.time;
    if (world.time < this.next) return;
    this.next = world.time + 0.4;
    for (const [unit, entry] of this.fitted) {
      if (unit.dead || unit.model !== entry.model) this.fitted.delete(unit);
    }
    for (const unit of world.units) {
      if (
        !unit.model ||
        unit.dead ||
        unit.isFighter ||
        unit.isStation ||
        !unit.isMobile ||
        this.fitted.has(unit) ||
        (unit.sizeClass !== 'CAPITAL' && unit.sizeClass !== 'SUPER' && !/^(capital|super)/i.test(unit.type.str('Ship_Class')))
      )
        continue;
      const entry = { model: unit.model, bay: null };
      this.fitted.set(unit, entry);
      fitCapitalBay(unit.model, unit.type)
        .then(bay => {
          if (!bay) return;
          if (unit.dead || this.fitted.get(unit) !== entry) return bay.remove();
          entry.bay = bay;
          if (unit.instList) this.game.renderer.instances?.release(unit);
        })
        .catch(error => console.warn('Unable to fit hangar', unit.type.name, error));
    }
  }

  dispose() {
    for (const [unit, entry] of this.fitted) {
      if (!entry.bay) continue;
      entry.bay.remove();
      if (unit.instList) this.game.renderer.instances?.release(unit);
    }
    this.fitted.clear();
  }
}

// One shared draw for the jambs, recessed deck, bulkheads and lights.
// Coordinates use the opening half-width. The hull skin is at z = 0.
const outline = [
  [-0.88, -0.46],
  [0.88, -0.46],
  [1, -0.34],
  [1, 0.34],
  [0.88, 0.46],
  [-0.88, 0.46],
  [-1, 0.34],
  [-1, -0.34]
];
// Fit both fields inside the trim in one draw. Keep the local position
// centered on each opening so the shimmer follows a banking ship.
function containmentGeometry(depth) {
  const vertices = [];
  const indices = [];
  for (const z of depth ? [-0.085, -depth + 0.085] : [-0.085]) {
    const start = vertices.length / 3;
    for (const [x, y] of outline) vertices.push(x * 0.948, y * 0.948, z);
    for (let i = 2; i < outline.length; i++) indices.push(start, start + i - 1, start + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  return geometry;
}

const decks = new Map();
function deckMaterial(through) {
  if (decks.has(through)) return decks.get(through);
  const deck = portalMaterial(shipFinish(), through);
  decks.set(through, deck);
  return deck;
}

function bayLining(seams, passage) {
  const vertices = [],
    colors = [],
    coordinates = [];
  function panel(first, second, third, fourth, color, intensity = 1, tile = 'plain') {
    const tint = new THREE.Color(color).multiplyScalar(intensity);
    for (const point of [first, second, third, first, third, fourth]) {
      vertices.push(...point);
      colors.push(tint.r, tint.g, tint.b);
    }
    for (const [u, v] of [
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 1],
      [1, 0],
      [0, 0]
    ])
      panelUV(coordinates, tile, u, v);
  }
  function face(x, y, z, width, height, color, intensity) {
    panel(
      [x - width / 2, y - height / 2, z],
      [x + width / 2, y - height / 2, z],
      [x + width / 2, y + height / 2, z],
      [x - width / 2, y + height / 2, z],
      color,
      intensity
    );
  }
  function deckStrip(x, y, front, rear, width, color, intensity, tile) {
    panel([x - width / 2, y, front], [x + width / 2, y, front], [x + width / 2, y, rear], [x - width / 2, y, rear], color, intensity, tile);
  }
  function ring(front, outer, rear, inner, color, tile) {
    for (let i = 0; i < outline.length; i++) {
      const first = outline[i],
        second = outline[(i + 1) % outline.length];
      const at = (point, scale, z) => [point[0] * scale, point[1] * scale, z];
      panel(
        at(first, outer, front),
        at(second, outer, front),
        at(second, inner, rear),
        at(first, inner, rear),
        color,
        i === 0 ? 1.2 : i === 4 ? 0.72 : 0.9,
        tile
      );
    }
  }
  // Each cut hull edge joins its own length of reveal, including sloping armour.
  for (let i = 0; i < seams.length; i += 6) {
    const [x, y, z, otherX, otherY, otherZ] = seams.slice(i, i + 6);
    const lip = passage && z < -passage / 2 ? -passage + 0.17 : -0.17;
    panel([x, y, z], [otherX, otherY, otherZ], [otherX, otherY, lip], [x, y, lip], 0x495663);
  }
  function frame(origin, direction) {
    const at = distance => origin + direction * distance;
    ring(at(0.035), 1.001, at(0.058), 0.948, 0x89949e);
    ring(at(0.058), 0.948, at(0.105), 0.948, 0x344354);
    ring(at(0.095), 0.948, at(0.103), 0.92, 0x91dcff);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) face(side * 0.97, -0.24 + i * 0.12, at(0.023), 0.018, 0.06, 0xc3ebff, 2);
    }
    for (let i = -6; i <= 6; i++) face(i * 0.115, -0.428, at(0.022), 0.07, 0.014, 0xffb450, 1.8);
  }
  const length = passage || 3.6;
  const liningLength = length - (passage ? 0.21 : 0.105);
  frame(0, -1);
  if (passage) frame(-length, 1);
  // The wall detail stays outside the walkable deck. The chamfers and
  // overhead service tracks stop short of the through-flight clearance.
  function wall(x, bottom, top, front, rear, color, tile) {
    if (x > 0) [front, rear] = [rear, front];
    panel([x, bottom, front], [x, bottom, rear], [x, top, rear], [x, top, front], color, 1, tile);
  }
  const intervals = Math.max(2, Math.min(48, Math.round(liningLength / 0.62)));
  const step = liningLength / intervals;
  for (let index = 0; index < intervals; index++) {
    const front = -0.105 - index * step;
    const rear = front - step;
    ring(front, 0.92, rear, 0.92, 0xbcc0c3, 'armour');
    ring(front, 0.923, front, 0.875, 0x93989e, 'trim');
    ring(front, 0.875, front - 0.028, 0.875, 0x484c52);
    ring(front - 0.028, 0.875, front - 0.028, 0.923, 0x82858a, 'trim');
    deckStrip(0, 0.394, front, rear, 0.76, 0xa0a5ac, 1, 'rib');
    for (const side of [-1, 1]) {
      const x = side * 0.914;
      const service = index % 4 === 0;
      wall(x, -0.3, 0.287, front - 0.028, rear, service ? 0xe2e1d8 : 0xb6b8bf, service ? 'hatch' : 'wall');
      wall(side * 0.908, -0.39, -0.27, front - 0.028, rear, 0x9ca5ae, 'machinery');
      wall(side * 0.909, 0.21, 0.311, front - 0.028, rear, 0x858a8d, 'trim');
      wall(side * 0.906, 0.121, 0.199, front - 0.028, rear, 0x9f4333, 'armour');
      if (index === 1 || index === intervals - 2) {
        wall(side * 0.903, -0.015, 0.204, front - step * 0.32, rear + step * 0.32, 0xffffff, 'stencil');
      } else if (!service) {
        wall(side * 0.904, -0.016, 0.098, front - step * 0.28, rear + step * 0.28, 0x777e87, 'rack');
      }
      // Sloping equipment lockers and illuminated maintenance rails.
      const offset = side * 0.78;
      panel([x, 0.31, front - 0.028], [x, 0.31, rear], [offset, 0.396, rear], [offset, 0.396, front - 0.028], 0xc6c7cb, 1, 'machinery');
      deckStrip(side * 0.601, 0.39, front, rear, 0.424, 0xb9c1cd, 1, 'armour');
      deckStrip(side * 0.54, 0.386, front, rear, 0.149, 0x252730);
      for (let i = 0; i < 4; i++) {
        const z = front - step * (0.095 + i * 0.216);
        deckStrip(side * 0.54, 0.38, z, z - step * 0.184, 0.086, 0xffefd6, 1.37);
      }
      deckStrip(side * 0.27, 0.388, front, rear, 0.048, 0x30333a);
      deckStrip(side * 0.27, 0.381, front - 0.04, rear + 0.04, 0.018, 0xc3d3ec, 1.3);
      for (const depth of [front + 0.002, front - 0.03]) {
        face(side * 0.848, 0.294, depth, 0.07, 0.032, 0xfab158, 1.32);
        for (let i = 0; i < 4; i++) face(side * 0.897, 0.186 - i * 0.099, depth, 0.014, 0.073, 0xe3edff, 1.4);
      }
    }
  }
  if (!passage) {
    face(0, 0, -3.6, 1.84, 0.85, 0x303d50);
    face(0, -0.089, -3.59, 0.95, 0.63, 0x131b29);
    for (const side of [-1, 1]) {
      face(side * 0.22, -0.102, -3.585, 0.424, 0.57, 0x526074);
      face(side * 0.46, -0.1, -3.58, 0.012, 0.56, 0xffbd66, 1.8);
      for (let i = 0; i < 6; i++) face(side * 0.221, -0.31 + i * 0.086, -3.578, 0.42, 0.013, 0x293447);
      for (let i = 0; i < 4; i++) {
        face(side * 0.638, 0.12 - i * 0.105, -3.575, 0.25, 0.085, 0x161e2a);
        face(side * 0.638, 0.15 - i * 0.105, -3.57, 0.18, 0.009, 0x769ccb);
      }
    }
    for (let i = -7; i <= 7; i++) {
      face(i * 0.095, 0.283, -3.57, 0.09, 0.077, 0x0d1523);
      face(i * 0.095, 0.286, -3.56, 0.072, 0.04, i % 4 === 0 ? 0x917143 : 0xcbe7fb, 1.4);
    }
    face(0, 0.205, -3.56, 0.84, 0.018, 0xe3f6ff, 2);
  }
  const panels = Math.ceil(liningLength / 0.4);
  const panelLength = liningLength / panels;
  for (let i = 0; i < panels; i++) {
    const front = -0.105 - i * panelLength,
      rear = front - panelLength;
    for (const side of [-1, 1]) {
      deckStrip(side * 0.605, -0.396, front, rear, 0.39, 0xc5c7c9, 1, 'armour');
      deckStrip(side * 0.175, -0.395, front, rear, 0.35, 0xabb0b8, 1, 'floor');
      deckStrip(side * 0.383, -0.395, front, rear, 0.065, 0xa5abb2, 1, 'grate');
      deckStrip(side * 0.341, -0.393, front, rear, 0.013, 0xffbc53, 1, 'armour');
      deckStrip(side * 0.319, -0.392, front - 0.052, front - 0.136, 0.007, 0xf9eed2, 1.15);
    }
    deckStrip(0, -0.392, front - 0.08, front - 0.249, 0.012, 0xf8e8c4, 1, 'armour');
  }
  const pads = passage ? parkingCenters(length).flatMap(center => [center + 0.64, center, center - 0.64]) : [-0.85, -1.83, -2.81];
  for (const side of [-1, 1])
    for (const depth of pads) {
      deckStrip(side * 0.606, -0.392, depth + 0.22, depth - 0.22, 0.36, 0x828992, 1, 'armour');
      for (const edge of [-1, 1]) {
        const line = depth + edge * 0.21;
        deckStrip(side * 0.606, -0.391, line + 0.016, line - 0.016, 0.35, 0xffd88a, 1.3, 'hazard');
        deckStrip(side * 0.606 + edge * 0.17, -0.391, depth + 0.19, depth - 0.19, 0.008, 0xe5cc90);
      }
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(coordinates, 2));
  geometry.computeVertexNormals();
  return geometry;
}

const recessedCraft = new WeakMap();
const passageCraft = new WeakMap();
const factionFighters = new Map();

function carriedFighter(type) {
  if (!type) return null;
  const member = squadron => db.type(squadron.list('Squadron_Units')[0]);
  const suitable = craft => craft?.str('Space_Model_Name') && /^fighter/i.test(craft.str('Ship_Class'));
  for (const wing of spawnList(type, 0)) {
    const craft = member(wing.type) || wing.type;
    if (suitable(craft)) return craft;
  }
  const faction = type.list('Affiliation')[0]?.toUpperCase();
  if (!faction) return null;
  if (!factionFighters.has(faction)) {
    const candidates = [];
    for (const squadron of db.types.values()) {
      if (!squadron.has('Squadron_Units') || !squadron.list('Affiliation').some(name => name.toUpperCase() === faction)) continue;
      const craft = member(squadron);
      if (suitable(craft) && !craft.bool('Is_Named_Hero')) candidates.push(craft);
    }
    factionFighters.set(faction, candidates[0]);
  }
  return factionFighters.get(faction);
}

function parkedFighters(type, verticalScale) {
  const parked = verticalScale ? passageCraft : recessedCraft;
  if (!parked.has(type)) parked.set(type, new Map());
  const variants = parked.get(type);
  const size = verticalScale && verticalScale < 0.48 ? 0.23 : 0.32;
  if (!variants.has(size))
    variants.set(
      size,
      buildFighters(type, !!verticalScale, size).catch(() => [])
    );
  return variants.get(size);
}

// Bake the parked craft into deck coordinates so they use the same portal
// projection as the walls. Reuse the model's actual paint and UVs.
async function buildFighters(type, through, width) {
  const model = await loadModel(type.str('Space_Model_Name'));
  if (!model) return [];
  const center = model.box.getCenter(new THREE.Vector3());
  const size = model.box.getSize(new THREE.Vector3());
  const scale = width / Math.max(size.x, size.y, size.z);
  const meshes = [];
  const light = new THREE.Vector3(0.35, -0.5, 0.8).normalize();
  for (const { mesh, matrix, indices, solid } of hullParts(model, true)) {
    const map = mesh.material.uniforms?.map?.value;
    const { uv, normal } = mesh.geometry.attributes;
    if (!solid || !map || !uv || !normal) continue;
    const positions = mesh.geometry.attributes.position.clone().applyMatrix4(matrix);
    const normals = normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(relativeMatrix(mesh, model.root)));
    const vertices = [],
      coordinates = [],
      colors = [],
      triangles = [];
    const direction = new THREE.Vector3();
    for (const [x, z] of through
      ? parkedOffsets
      : [
          [-0.6, -0.85],
          [0.6, -0.85],
          [-0.6, -1.83],
          [0.6, -2.81]
        ]) {
      const start = vertices.length / 3;
      for (let i = 0; i < positions.count; i++) {
        vertices.push(
          x + (positions.getX(i) - center.x) * scale,
          -0.383 + (positions.getZ(i) - model.box.min.z) * scale,
          z - (positions.getY(i) - center.y) * scale
        );
        coordinates.push(uv.getX(i), uv.getY(i));
        const shade = 0.34 + 0.75 * Math.max(0, direction.fromBufferAttribute(normals, i).dot(light));
        colors.push(shade, shade, shade * 1.08);
      }
      for (const index of indices) triangles.push(start + index);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(coordinates, 2));
    geometry.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(triangles);
    meshes.push(new THREE.Mesh(geometry, portalMaterial(map, through)));
  }
  return meshes;
}
