// The things on the ground and their shadows for WebGL. There each draw costs the page the same whether it holds one thing or
// a thousand, and a thing in every tile of a large map would be a draw for every tile. So what is alike, of the same corners
// and the same material, is drawn at once for all tiles in view. WebGPU keeps the draws of a tile on the card instead
// (gpu/renderer.js blockReady), and has no use for this.
import * as THREE from 'three';

const FIRST_ROOM = 16;
// a tile is drawn already when it is so far out of view, and the share of its distance besides, so that not every turn of the
// eye brings another
const SPARE = 300,
  SPARE_SHARE = 0.15;

const viewed = new THREE.Matrix4(),
  frustum = new THREE.Frustum(),
  at = new THREE.Vector3();

export class Joined {
  constructor() {
    this.root = new THREE.Group();
    this.root.matrixAutoUpdate = false;
    this.root.updateMatrixWorld = () => {};
    this.byCorners = new Map(); // by the geometry they were made from, then by material: { mesh, room, count, members, had }
    this.gone = [];
  }

  // The draw that a tile's mesh belongs to.
  drawOf(mesh) {
    const corners = mesh.geometry.userData.from || mesh.geometry;
    let byMaterial = this.byCorners.get(corners);
    if (!byMaterial) this.byCorners.set(corners, (byMaterial = new Map()));
    let draw = byMaterial.get(mesh.material);
    if (!draw) {
      byMaterial.set(mesh.material, (draw = { mesh: null, room: 0, count: 0, members: [], had: [] }));
      this.makeRoom(draw, mesh, FIRST_ROOM);
    }
    return draw;
  }

  makeRoom(draw, like, room) {
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(like.geometry.attributes))
      geometry.setAttribute(
        name,
        attribute.isInstancedBufferAttribute
          ? new THREE.InstancedBufferAttribute(new Float32Array(room * attribute.itemSize), attribute.itemSize).setUsage(
              THREE.DynamicDrawUsage
            )
          : attribute
      );
    geometry.setIndex(like.geometry.index);
    const mesh = new THREE.InstancedMesh(geometry, like.material, room);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.matrixAutoUpdate = mesh.frustumCulled = mesh.visible = false;
    mesh.count = 0;
    if (draw.mesh) {
      // (freed at the end: others draw from the same corners)
      draw.mesh.removeFromParent();
      this.gone.push(draw.mesh);
    }
    this.root.add(mesh);
    draw.mesh = mesh;
    draw.room = room;
    draw.had = [];
  }

  // Draws these meshes of tiles, and no others.
  gather(meshes) {
    const draws = [];
    for (const byMaterial of this.byCorners.values()) for (const draw of byMaterial.values()) draws.push(draw);
    for (const draw of draws) {
      [draw.had, draw.members] = [draw.members, draw.had];
      draw.members.length = draw.count = 0;
    }
    for (const mesh of meshes) {
      const draw = this.drawOf(mesh);
      if (!draw.count) draws.push(draw);
      draw.members.push(mesh);
      draw.count += mesh.count;
    }
    for (const draw of new Set(draws)) {
      const { members, count } = draw;
      if (count > draw.room) this.makeRoom(draw, members[0], Math.ceil(count * 1.5));
      draw.mesh.visible = count > 0;
      if (!count || (members.length === draw.had.length && members.every((mesh, i) => mesh === draw.had[i]))) continue;
      this.fill(draw);
    }
  }

  fill({ mesh, members, count }) {
    const lists = [[mesh.instanceMatrix, member => member.instanceMatrix]];
    for (const [name, attribute] of Object.entries(mesh.geometry.attributes))
      if (attribute.isInstancedBufferAttribute) lists.push([attribute, member => member.geometry.attributes[name]]);
    for (const [to, of] of lists) {
      let from = 0;
      for (const member of members) {
        const { array } = of(member);
        to.array.set(array, from);
        from += array.length;
      }
      to.clearUpdateRanges();
      to.addUpdateRange(0, count * to.itemSize);
      to.needsUpdate = true;
    }
    mesh.count = count;
  }

  dispose() {
    for (const byMaterial of this.byCorners.values()) for (const { mesh } of byMaterial.values()) this.gone.push(mesh);
    for (const mesh of this.gone) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.gone.length = 0;
    this.byCorners.clear();
    this.root.removeFromParent();
  }
}

// Picks the cells whose things are drawn, so that there are always all of those in view, and seldom others.
export class CellsInView {
  constructor() {
    this.taken = new Set();
  }

  // Whether other cells are to be drawn than before. cells: of { ball }; water: its height where it mirrors them, or null
  changes(cells, camera, water = null) {
    frustum.setFromProjectionMatrix(viewed.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const eye = camera.matrixWorld.elements,
      wide = new Set();
    let isOther = false;
    for (const cell of cells) {
      const { center, radius } = cell.ball;
      if (radius < 0) continue;
      let outside = this.outside(center.x, center.y, center.z) - radius;
      // (what is mirrored is where it would be under the water)
      if (water !== null) outside = Math.min(outside, this.outside(center.x, center.y, 2 * water - center.z) - radius);
      if (outside > SPARE + SPARE_SHARE * Math.hypot(center.x - eye[12], center.y - eye[13])) continue;
      wide.add(cell);
      if (outside < 0 && !this.taken.has(cell)) isOther = true;
    }
    // (those left behind go when they have become many, or are no more)
    if (!isOther && this.taken.size <= wide.size * 1.5 + 2) return false;
    this.taken = wide;
    return true;
  }

  outside(x, y, z) {
    at.set(x, y, z);
    return -Math.min(...frustum.planes.map(plane => plane.distanceToPoint(at)));
  }
}
