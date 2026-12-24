// The nearest ships of a distant battle as models in place of their pictures (Near_Ships of HUD.Show_Distant_Battle).
import * as THREE from 'three';
import { instanceable } from '../model.js';
import { shipAt } from './distantplan.js';
import { mergeGeometries, mergeKey, mergeableGeometry } from './landinstances.js';

const LEAST_SIZE = 0.075; // a ship whose length is this share of its distance is large enough for a model
const KEEP = 1.25; // one that has a model keeps it a little longer
const LOOK_EVERY = 0.5; // seconds
const OVERLAP = 0.6; // seconds the picture stays while the graphics card gets the model
const MOST_TRIANGLES = 300000;
const place = { x: 0, y: 0, z: 0 };
const size = new THREE.Vector3();
const world = new THREE.Matrix4();

const trianglesOf = meshes => meshes.reduce((sum, { geometry }) => sum + (geometry.index?.count ?? geometry.attributes.position.count) / 3, 0);

// The meshes that show, each with its place on the ship. Those that look the same are one mesh.
function flatParts(root) {
  const holder = new THREE.Group(),
    meshes = [];
  holder.add(root);
  holder.updateMatrixWorld(true);
  holder.traverseVisible(node => {
    if (node.isMesh) meshes.push(node);
  });
  const groups = new Map(),
    parts = [];
  for (const mesh of meshes) {
    if (!isSolid(mesh)) parts.push(partOf(mesh, mesh.geometry, mesh.matrixWorld));
    else {
      const key = `${mesh.material.id}:${mesh.renderOrder}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(mesh);
    }
  }
  for (const group of groups.values()) parts.push(...merged(group));
  return parts;
}

const isSolid = mesh => !Array.isArray(mesh.material) && instanceable.has(mesh.material) && !mesh.isSkinnedMesh && mesh.onBeforeRender === THREE.Object3D.prototype.onBeforeRender;

function merged(group) {
  const names = Object.keys(group[0].geometry.attributes),
    same = group.filter(mesh => mergeableGeometry(mesh.geometry, names)),
    parts = group.filter(mesh => !same.includes(mesh)).map(mesh => partOf(mesh, mesh.geometry, mesh.matrixWorld));
  if (same.length === 1) parts.push(partOf(same[0], same[0].geometry, same[0].matrixWorld));
  else if (same.length) parts.push(partOf(same[0], mergeGeometries(same, same.map(mesh => mesh.matrixWorld)), new THREE.Matrix4(), true));
  return parts;
}

function partOf(mesh, geometry, matrix, isOwn = false) {
  const part = mesh.isSkinnedMesh || mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ? mesh : new THREE.Mesh(geometry, mesh.material);
  if (part === mesh) {
    mesh.clear();
    mesh.removeFromParent();
  }
  part.renderOrder = mesh.renderOrder;
  part.frustumCulled = false;
  part.matrixAutoUpdate = part.matrixWorldAutoUpdate = false;
  part.userData.isOwn = isOwn;
  part.userData.onShip = matrix.clone();
  return part;
}

export class DistantModels {
  // most ships at once, and how many of those however many triangles they have
  constructor(scene, plan, { most, always }) {
    this.scene = scene;
    this.plan = plan;
    this.most = most;
    this.always = always;
    this.spare = new Map(); // models nobody needs now, by what they are of
    this.triangles = new Map();
    this.shown = new Map(); // by the picture they stand in for
    this.lookedAt = -Infinity;
  }

  // pictures are those of distantships.js; build makes a whole ship of its kind.
  draw(time, view, pictures, build, turnOf) {
    if (Math.abs(time - this.lookedAt) >= LOOK_EVERY) {
      this.lookedAt = time;
      this.choose(time, view, pictures, build);
    }
    for (const [picture, model] of this.shown) this.move(time, view, picture, model, turnOf);
  }

  choose(time, view, pictures, build) {
    const large = [];
    for (const picture of pictures) {
      const ship = this.plan.ships[picture.number],
        away = Math.hypot(ship.x - view.x, ship.y - view.y, ship.z - view.z),
        seen = (ship.length / away) * (this.shown.has(picture) ? KEEP : 1);
      if (seen > LEAST_SIZE) large.push({ seen, picture });
    }
    const wanted = this.pick(large.sort((one, other) => other.seen - one.seen));
    for (const [picture, model] of this.shown) if (!wanted.has(picture)) this.putAway(picture, model);
    // one at a time: a model takes a while to build
    for (const picture of wanted)
      if (!this.shown.has(picture)) {
        this.show(picture, time, build);
        break;
      }
  }

  pick(large) {
    const wanted = new Set();
    let triangles = 0;
    for (const { picture } of large) {
      if (wanted.size >= this.most) break;
      const more = this.triangles.get(picture.kind) || 0;
      if (triangles + more > MOST_TRIANGLES && wanted.size >= this.always) continue;
      triangles += more;
      wanted.add(picture);
    }
    return wanted;
  }

  show(picture, time, build) {
    const { kind } = picture,
      model = this.spare.get(kind)?.pop() || this.make(kind, build);
    model.since = time;
    this.shown.set(picture, model);
    this.scene.add(...model.parts);
  }

  make(kind, build) {
    const parts = flatParts(build(kind));
    this.triangles.set(kind, trianglesOf(parts));
    return { parts, since: 0 };
  }

  putAway(picture, model) {
    this.scene.remove(...model.parts);
    this.shown.delete(picture);
    if (!this.spare.has(picture.kind)) this.spare.set(picture.kind, []);
    this.spare.get(picture.kind).push(model);
  }

  // Whether the model has taken over from the picture.
  replaces(picture, time) {
    const model = this.shown.get(picture);
    return !!model && Math.abs(time - model.since) > OVERLAP;
  }

  // Farther than the camera draws it comes nearer and gets smaller, as the rest of the battle does.
  move(time, view, { number, kind }, { parts }, turnOf) {
    const ship = this.plan.ships[number],
      { x, y, z } = shipAt(ship, time, place),
      isSeen = view.sees(x, y, z, ship.length),
      share = view.shareOf(x, y, z);
    if (isSeen)
      turnOf(ship, world)
        .scale(size.setScalar(kind.scale * share))
        .setPosition(view.x + (x - view.x) * share, view.y + (y - view.y) * share, view.z + (z - view.z) * share);
    for (const part of parts) {
      part.visible = isSeen;
      if (isSeen) part.matrixWorld.multiplyMatrices(world, part.userData.onShip);
    }
  }

  hide() {
    for (const { parts } of this.shown.values()) for (const part of parts) part.visible = false;
  }

  dispose() {
    const models = [...this.shown.values(), ...[...this.spare.values()].flat()];
    for (const { parts } of models)
      for (const part of parts) {
        this.scene.remove(part);
        if (part.userData.isOwn) part.geometry.dispose();
      }
    this.shown.clear();
    this.spare.clear();
  }
}
