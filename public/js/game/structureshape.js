// The solid shape of a building or turret in land Battlefront: the model as it is drawn right now, with the turret
// turned to its target, in the damage state it shows, and with the models attached to its hardpoints.
import * as THREE from 'three';
import { skinOfMesh } from '../model.js';
import { meshHit, solidOfTriangles } from './collmesh.js';

const REFRESH_EVERY = 0.1, // seconds the places of the parts are kept
  BARREL_ROOM = 10, // a turning barrel reaches past where the model reached before
  // drawn as light or shade, or only for a moment
  NOT_SOLID = /shadow|_shd_|girder|(^|[\s_-])(blast|stealth|flash|muzzle)($|[\s_\-\d])/i;

const solids = new WeakMap(), // geometry -> its solid parts
  start = new THREE.Vector3(),
  end = new THREE.Vector3(),
  partBox = new THREE.Box3();

// The triangles of a drawn geometry, as [{ bone, solid }]. A skinned one is split by the bone that moves each triangle;
// bone is then a place in the bone list of the mesh, and -1 for a geometry that moves as one.
function solidsOf(geometry) {
  let parts = solids.get(geometry);
  if (parts) return parts;
  const { position, skinIndex, skinWeight } = geometry.attributes,
    index = geometry.index,
    count = index ? index.count : position.count,
    byBone = new Map();
  for (let i = 0; i + 2 < count; i += 3) {
    const triangle = [];
    for (let k = 0; k < 3; k++) {
      const vertex = index ? index.getX(i + k) : i + k;
      triangle.push(position.getX(vertex), position.getY(vertex), position.getZ(vertex));
    }
    if (!triangle.every(Number.isFinite)) continue;
    const bone = skinIndex ? strongestBone(skinIndex, skinWeight, index ? index.getX(i) : i) : -1,
      list = byBone.get(bone);
    if (list) list.push(triangle);
    else byBone.set(bone, [triangle]);
  }
  parts = [...byBone].map(([bone, triangles]) => ({ bone, solid: solidOfTriangles(triangles) }));
  solids.set(geometry, parts);
  return parts;
}

function strongestBone(skinIndex, skinWeight, vertex) {
  let strongest = 0;
  for (let k = 1; k < 4; k++) if (skinWeight.getComponent(vertex, k) > skinWeight.getComponent(vertex, strongest)) strongest = k;
  return skinIndex.getComponent(vertex, strongest);
}

const seeThrough = mesh => [mesh.material].flat().some(material => !material || material.transparent);

export class StructureShape {
  constructor(unit) {
    this.unit = unit;
    this.parts = []; // { solid, inverse, box, bone }, the first `count` of them in use
    this.count = 0;
    this.box = new THREE.Box3();
    this.radius = 0; // the farthest it has reached from the place of the unit, seen from above
    this.freshUntil = -Infinity;
  }

  refresh(time) {
    if (time < this.freshUntil && time >= this.freshUntil - REFRESH_EVERY) return;
    this.freshUntil = time + REFRESH_EVERY;
    const { unit } = this;
    unit.holder.updateMatrixWorld(true);
    this.count = 0;
    this.box.makeEmpty();
    this.addVisible(unit.holder, new Set(unit.dome?.meshes || []));
    const { min, max } = this.box;
    if (!this.count) return;
    const reach = Math.hypot(Math.max(unit.x - min.x, max.x - unit.x), Math.max(unit.y - min.y, max.y - unit.y));
    this.radius = Math.max(this.radius, reach + BARREL_ROOM);
  }

  addVisible(node, shields) {
    if (!node.visible || shields.has(node) || NOT_SOLID.test(node.name || '')) return;
    if (node.isMesh) {
      // (what hangs below a mesh is the same geometry drawn once more)
      if (node.geometry?.attributes.position && !seeThrough(node)) this.addMesh(node);
      return;
    }
    for (const child of node.children) this.addVisible(child, shields);
  }

  addMesh(mesh) {
    const skin = skinOfMesh.get(mesh);
    for (const { bone, solid } of solidsOf(mesh.geometry)) {
      const mover = bone >= 0 ? skin?.bones[skin.boneMap[bone]] : null;
      if (mover?.userData.animHid) continue;
      const part = (this.parts[this.count++] ||= { solid: null, inverse: new THREE.Matrix4(), box: new THREE.Box3(), bone: null }),
        matrix = part.inverse;
      if (mover) matrix.multiplyMatrices(mover.matrixWorld, mover.userData.restInv);
      else matrix.copy(mesh.matrixWorld);
      partBox.min.fromArray(solid.box, 0);
      partBox.max.fromArray(solid.box, 3);
      part.box.copy(partBox).applyMatrix4(matrix);
      this.box.union(part.box);
      part.solid = solid;
      part.bone = mover || mesh.parent;
      matrix.invert();
    }
  }

  // Where the way from one place to another first meets the model, 0 to 1, or -1. contact.bone becomes the number of
  // the bone that carries what was hit.
  strike(time, x0, y0, z0, x1, y1, z1, contact = null) {
    this.refresh(time);
    if (!this.count || !crosses(this.box, x0, y0, z0, x1, y1, z1)) return -1;
    let first = 2,
      struck = null;
    for (let i = 0; i < this.count; i++) {
      const part = this.parts[i];
      if (!crosses(part.box, x0, y0, z0, x1, y1, z1)) continue;
      start.set(x0, y0, z0).applyMatrix4(part.inverse);
      end.set(x1, y1, z1).applyMatrix4(part.inverse);
      const at = meshHit(part.solid, start.x, start.y, start.z, end.x - start.x, end.y - start.y, end.z - start.z);
      if (at < 0 || at >= first) continue;
      first = at;
      struck = part;
    }
    if (!struck) return -1;
    if (contact) contact.bone = this.boneNumber(struck.bone);
    return first;
  }

  boneNumber(node) {
    const bones = this.unit.inst?.bones || [];
    for (let at = node; at; at = at.parent) {
      const number = bones.indexOf(at);
      if (number >= 0) return number;
    }
    return -1;
  }
}

// Whether the way from one place to another goes through a box.
function crosses({ min, max }, x0, y0, z0, x1, y1, z1) {
  let enter = 0,
    leave = 1;
  for (const [from, way, low, high] of [
    [x0, x1 - x0, min.x, max.x],
    [y0, y1 - y0, min.y, max.y],
    [z0, z1 - z0, min.z, max.z]
  ]) {
    if (Math.abs(way) < 1e-9) {
      if (from < low || from > high) return false;
      continue;
    }
    const a = (low - from) / way,
      b = (high - from) / way;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  return enter <= leave;
}
