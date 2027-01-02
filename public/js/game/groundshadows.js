// The shadows of a battle over land. The map's own sun throws them all, at its true angle, into the shadow map the
// renderer has (render.js updateShadows): the ground, what stands on it and every craft, about where the pilot looks.
// Where shadows are off, a pilot still has to see how high a craft is: GroundBlots lays its soft outline on the ground.
import * as THREE from 'three';
import { depthMaterial, lighting } from '../model.js';
import { blotMaterial } from './groundmaterials.js';
import { awayFrom } from './groundprops.js';
import { Joined } from './groundjoined.js';

// how far to each side the shadow map reaches, by its size in dots; its middle lies this share of that ahead of the eye
const REACH = { 512: 700, 1024: 1100, 2048: 1600, 4096: 2200 },
  AHEAD = 0.6;
const PAST_EDGE = 700; // ground further past the edge of the battle throws none: the map would cut them off in the open
const CELL = 1600;
const ROOM = 20;
// What stands so far outside the map counts as in it, so that a cell at its edge is not gone through again for every step.
const SPARE = 160;

const middle = new THREE.Vector3(),
  toSun = new THREE.Vector3(),
  look = new THREE.Vector3();

export class GroundShadows {
  constructor(ground, land, props) {
    this.ground = ground;
    this.props = props;
    this.root = new THREE.Group();
    this.staticRoot = new THREE.Group();
    this.staticRoot.matrixAutoUpdate = false;
    this.staticRoot.updateMatrixWorld = () => {};
    this.staticRoot.gpuShown = [];
    this.joined = props.joined ? new Joined() : null; // for WebGL, as the things themselves
    if (this.joined) this.staticRoot.add(this.joined.root);
    this.root.add(this.staticRoot);
    this.terrain = []; // [mesh, twin] for the ground itself
    this.casters = new Map(); // what throws one: its twin in the shadow map
    this.cells = new Map(); // by cell column and row: { key, block, loose, entries, ball, and what is shown of it, with how far the map and the eye may move before it is another }
    this.casterCell = new Map();
    this.movers = new Map(); // and what moves: { twins: [[mesh, twin]] }, by its group
    this.plain = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.half = REACH[2048];
    this.across = new THREE.Vector3(1, 0, 0);
    this.up = new THREE.Vector3(0, 1, 0);
    this.shownAs = { across: new THREE.Vector3(), up: new THREE.Vector3(), half: 0, changes: -1 };
    this.changes = -1; // of the props
    for (const { mesh } of land.pieces) if (this.isNearBattle(mesh.geometry.boundingSphere)) this.addTerrain(mesh);
  }

  isNearBattle({ center, radius }) {
    return this.ground.pastBattle(center.x, center.y) - Math.min(radius, 900) * 0.7 <= PAST_EDGE;
  }

  addTerrain(mesh) {
    const twin = new THREE.Mesh(mesh.geometry, this.plain);
    twin.matrixAutoUpdate = twin.frustumCulled = twin.visible = false;
    this.casters.set(mesh, twin);
    this.terrain.push([mesh, twin]);
    this.root.add(twin);
  }

  cellOf(column, row) {
    const key = `${column}|${row}`;
    let cell = this.cells.get(key);
    if (!cell) {
      const block = new THREE.Group();
      block.gpuBlock = { version: 0, layout: 0, ball: new THREE.Sphere().makeEmpty() };
      block.visible = false;
      block.matrixAutoUpdate = false;
      block.updateMatrixWorld = () => {};
      if (!this.joined) this.staticRoot.add(block);
      this.cells.set(
        key,
        (cell = {
          key,
          block,
          loose: new Set(),
          entries: new Map(),
          ball: block.gpuBlock.ball,
          shown: [],
          at: new THREE.Vector3(),
          eye: new THREE.Vector3(),
          room: 0,
          eyeRoom: 0,
          seen: [],
          share: 0.5 + (this.cells.size % 8) / 16
        })
      );
    }
    return cell;
  }

  refreshCell(cell) {
    if (!cell.entries.size) {
      cell.block.removeFromParent();
      this.cells.delete(cell.key);
      return;
    }
    cell.room = cell.eyeRoom = 0;
    cell.ball.makeEmpty();
    for (const mesh of cell.entries.keys()) {
      const ball = mesh.boundingSphere || mesh.geometry.boundingSphere;
      if (ball) cell.ball.union(ball);
    }
    cell.block.gpuBlock.layout++;
    cell.block.gpuBlock.version++;
  }

  // The things on the ground change as buildings go up.
  followProps() {
    if (this.changes === this.props.changes) return;
    this.changes = this.props.changes;
    const now = new Set(this.props.casters()),
      dirty = new Set();
    for (const [mesh, twin] of this.casters)
      if (mesh.isInstancedMesh && !now.has(mesh)) {
        this.casters.delete(mesh);
        twin.removeFromParent();
        const cell = this.casterCell.get(mesh);
        if (cell) {
          this.casterCell.delete(mesh);
          cell.entries.delete(mesh);
          cell.loose.delete(twin);
          dirty.add(cell);
        }
      }
    for (const mesh of now) {
      const { material } = mesh;
      if (this.casters.has(mesh) || (material.transparent && material.depthWrite === false)) continue;
      const mat = depthMaterial(material) || this.plain,
        twin = new THREE.InstancedMesh(mesh.geometry, mat, mesh.count);
      twin.instanceMatrix = mesh.instanceMatrix;
      twin.matrixAutoUpdate = twin.frustumCulled = twin.visible = false;
      const { center } = mesh.boundingSphere || mesh.geometry.boundingSphere,
        cell = this.cellOf(Math.floor(center.x / CELL), Math.floor(center.y / CELL));
      if (
        this.joined ||
        (this.props.hasBlocks && mat !== this.plain && twin.instanceMatrix.gpuStays && mesh.geometry.attributes.instanceTint?.gpuStays)
      )
        cell.block.add(twin);
      else {
        cell.loose.add(twin);
        this.staticRoot.add(twin);
      }
      this.casters.set(mesh, twin);
      cell.entries.set(mesh, twin);
      this.casterCell.set(mesh, cell);
      dirty.add(cell);
    }
    for (const cell of dirty) this.refreshCell(cell);
  }

  // Things that move: [{ obj, x, y, z, visualRadius }]
  followMovers(all) {
    const now = new Set(all.map(({ obj }) => obj));
    for (const [obj, { twins }] of this.movers)
      if (!now.has(obj)) {
        for (const [, twin] of twins) this.root.remove(twin);
        this.movers.delete(obj);
      }
    for (const mover of all) {
      if (!this.movers.has(mover.obj)) this.movers.set(mover.obj, { twins: this.twinsOf(mover.obj) });
      const { twins } = this.movers.get(mover.obj),
        isIn = mover.obj.visible && this.reachesUnit(mover);
      for (const [mesh, twin] of twins) {
        twin.visible = isIn;
        if (isIn) twin.matrixWorld.copy(mesh.matrixWorld);
      }
    }
  }

  twinsOf(obj) {
    const twins = [];
    obj.updateMatrixWorld(true);
    obj.traverseVisible(mesh => {
      if (!mesh.isMesh || mesh.isSkinnedMesh || Array.isArray(mesh.material) || mesh.material.transparent) return;
      const twin = new THREE.Mesh(mesh.geometry, this.plain);
      twin.matrixAutoUpdate = twin.matrixWorldAutoUpdate = twin.frustumCulled = twin.visible = false;
      this.root.add(twin);
      twins.push([mesh, twin]);
    });
    return twins;
  }

  // Sets the camera of the shadow map for this frame. shadows: the renderer's; view: the camera of the picture
  aim(shadows, view) {
    if (this.root.parent !== shadows.scene) shadows.scene.add(this.root);
    this.followProps();
    const { camera, size } = shadows,
      half = (this.half = REACH[size] || 1600),
      dot = (2 * half) / size;
    toSun.copy(lighting.sunDir.value).normalize();
    view.updateMatrixWorld();
    look.set(0, 0, -1).transformDirection(view.matrixWorld);
    middle.set(view.position.x + look.x * half * AHEAD, view.position.y + look.y * half * AHEAD, 0);
    middle.z = this.ground.heightAt(middle.x, middle.y);
    // (deep enough along the light for the ground on either side and all that flies over it)
    const deep = half * 1.42 * Math.hypot(toSun.x, toSun.y) + 900,
      high = deep + 700;
    camera.left = camera.bottom = -half;
    camera.right = camera.top = half;
    camera.near = 1;
    camera.far = high + deep;
    camera.up.set(0, 0, 1);
    this.place(camera, high);
    this.moveByWholeDots(camera, dot);
    this.place(camera, high);
    camera.updateProjectionMatrix();
    this.across.setFromMatrixColumn(camera.matrixWorld, 0);
    this.up.setFromMatrixColumn(camera.matrixWorld, 1);
    for (const [mesh, twin] of this.terrain) {
      const { center, radius } = mesh.boundingSphere || mesh.geometry.boundingSphere;
      twin.visible = this.reaches(center.x, center.y, center.z, radius);
    }
    this.showCells(view.position);
  }

  // Shows what throws a shadow into the map. A cell is gone through only when the map or the eye has moved so far that something
  // of it can have changed.
  showCells(eye) {
    const as = this.shownAs,
      // (the sun moved, or the map is another)
      isNew = as.half !== this.half || as.across.distanceToSquared(this.across) > 1e-12 || as.up.distanceToSquared(this.up) > 1e-12;
    let isOther = isNew || as.changes !== this.changes;
    if (isNew) {
      as.half = this.half;
      as.across.copy(this.across);
      as.up.copy(this.up);
    }
    as.changes = this.changes;
    for (const cell of this.cells.values()) {
      const isSame = Math.hypot(cell.eye.x - eye.x, cell.eye.y - eye.y) < cell.eyeRoom;
      if (isSame && !isNew && cell.at.distanceToSquared(middle) < cell.room ** 2) continue;
      if (!isSame) this.findSeen(cell, eye);
      this.showCell(cell);
      isOther = true;
    }
    if (!isOther) return;
    const shown = [];
    for (const cell of this.cells.values()) for (const one of cell.shown) shown.push(one);
    this.staticRoot.gpuShown = shown;
    this.joined?.gather([...this.cells.values()].flatMap(({ seen }) => seen.filter(({ twin }) => twin.visible).map(({ twin }) => twin)));
  }

  // Those of a cell that throw one with the eye there: of a prop with lighter models the one that is seen.
  findSeen(cell, eye) {
    cell.eye.copy(eye);
    cell.eyeRoom = Infinity;
    cell.seen = [];
    for (const [mesh, twin] of cell.entries) {
      const { throws } = mesh.userData;
      let isSeen = true;
      for (const place of throws ? [throws, throws.quarter] : []) {
        if (!place) continue;
        const away = awayFrom(place, eye);
        cell.eyeRoom = Math.min(cell.eyeRoom, Math.abs(away - place.near), Math.abs(away - place.reach));
        isSeen &&= away >= place.near && away < place.reach;
      }
      if (!isSeen) {
        if (twin.visible && twin.parent === cell.block) cell.block.gpuBlock.version++;
        twin.visible = false;
        continue;
      }
      cell.seen.push({ twin, ball: mesh.boundingSphere || mesh.geometry.boundingSphere, isInBlock: twin.parent === cell.block });
    }
  }

  showCell(cell) {
    const shown = (cell.shown = []),
      { center, radius } = cell.ball,
      outside = this.outside(center.x, center.y, center.z),
      isNear = outside < radius + SPARE,
      isAll = outside < -radius, // (the whole cell is in the map)
      // (of one at the edge those that are out are out by the spare room; not all such cells are asked in one frame)
      room = SPARE * cell.share;
    cell.room = Math.max(room, isAll ? -radius - outside : isNear ? 0 : outside - radius);
    cell.at.copy(middle);
    let anyBlock = false,
      changed = false;
    for (const { twin, ball, isInBlock } of cell.seen) {
      const on = isNear && (isAll || this.outside(ball.center.x, ball.center.y, ball.center.z) < ball.radius + SPARE);
      if (twin.visible !== on) {
        twin.visible = on;
        if (isInBlock) changed = true;
      }
      if (!on) continue;
      if (isInBlock) anyBlock = true;
      else shown.push(twin);
    }
    cell.block.visible = anyBlock;
    if (anyBlock) shown.push(cell.block);
    if (changed) cell.block.gpuBlock.version++;
  }

  place(camera, high) {
    camera.position.copy(middle).addScaledVector(toSun, high);
    camera.lookAt(middle);
    camera.updateMatrixWorld();
  }

  // (so that no edge of a shadow crawls as the view turns)
  moveByWholeDots(camera, dot) {
    for (const [axis, step] of [
      [0, dot],
      [1, dot],
      [2, 64]
    ]) {
      look.setFromMatrixColumn(camera.matrixWorld, axis);
      const at = middle.dot(look);
      middle.addScaledVector(look, Math.round(at / step) * step - at);
    }
  }

  // Whether something so wide at a place can throw a shadow into the map.
  reaches(x, y, z, radius) {
    return this.outside(x, y, z) < radius;
  }

  // How far a place is outside the map, below 0 if it is in it.
  outside(x, y, z) {
    look.set(x, y, z).sub(middle);
    return Math.max(Math.abs(look.dot(this.across)), Math.abs(look.dot(this.up))) - this.half;
  }

  reachesUnit(unit) {
    return this.reaches(unit.x, unit.y, unit.z || 0, (unit.visualRadius || 30) + ROOM);
  }

  dispose() {
    this.root.removeFromParent();
    this.joined?.dispose();
    this.plain.dispose();
    this.terrain.length = 0;
    this.casters.clear();
    this.cells.clear();
    this.casterCell.clear();
    this.staticRoot.gpuShown = [];
    this.movers.clear();
  }
}

// ---- where shadows are off ----

const GONE_AT = 420, // how high over the ground a craft's is gone
  BLOTS_TO = 2600,
  DARKEST = 0.62,
  SQUARES = 5, // each is laid over the ground in so many squares each way
  CORNERS = (SQUARES + 1) ** 2,
  MOST = 64, // of one kind of craft
  DOTS = 128, // the size of its picture
  MARGIN = 1.3, // with room for its soft edge
  OVER = 1.4;

// The triangles of a craft from above, in its own space, and how far they reach.
function trianglesFromAbove(craft) {
  const toOwn = new THREE.Matrix4().copy(craft.matrixWorld).invert(),
    matrix = new THREE.Matrix4(),
    corner = new THREE.Vector3(),
    triangles = [];
  let reach = 1;
  craft.traverse(part => {
    const position = part.isMesh && part.geometry?.attributes.position;
    if (!position || Array.isArray(part.material) || part.material.transparent || part.visible === false) return;
    matrix.multiplyMatrices(toOwn, part.matrixWorld);
    const flat = Array.from({ length: position.count }, (_, i) => {
      corner.fromBufferAttribute(position, i).applyMatrix4(matrix);
      return [corner.x, corner.y];
    });
    const { index } = part.geometry,
      count = index ? index.count : position.count;
    for (let at = 0; at + 2 < count; at += 3) {
      const triangle = [0, 1, 2].map(i => flat[index ? index.getX(at + i) : at + i]);
      triangles.push(triangle);
      for (const [x, y] of triangle) reach = Math.max(reach, Math.abs(x), Math.abs(y));
    }
  });
  return { triangles, reach };
}

function outlineOf(craft) {
  const { triangles, reach } = trianglesFromAbove(craft);
  if (!triangles.length) return null;
  const wide = reach * MARGIN,
    canvas = document.createElement('canvas'),
    toDots = value => (value / wide / 2 + 0.5) * DOTS;
  canvas.width = canvas.height = DOTS;
  const context = canvas.getContext('2d');
  context.filter = 'blur(2px)';
  context.beginPath();
  for (const [a, b, c] of triangles) {
    // (all the same way round, or two over each other would leave a hole)
    const isRight = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0,
      [first, second, third] = isRight ? [a, b, c] : [a, c, b];
    context.moveTo(toDots(first[0]), toDots(first[1]));
    context.lineTo(toDots(second[0]), toDots(second[1]));
    context.lineTo(toDots(third[0]), toDots(third[1]));
  }
  context.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.flipY = false;
  return { texture, wide };
}

const spot = new THREE.Vector3();

export class GroundBlots {
  constructor(ground) {
    this.ground = ground;
    this.kinds = new Map();
    this.root = new THREE.Group();
    this.root.name = 'BattleBlots';
  }

  kindOf(unit) {
    const name = unit.type.name;
    if (!this.kinds.has(name)) this.kinds.set(name, this.makeKind(outlineOf(unit.obj)));
    return this.kinds.get(name);
  }

  makeKind(outline) {
    if (!outline) return null;
    const geometry = new THREE.BufferGeometry(),
      index = [],
      picture = new Float32Array(MOST * CORNERS * 2);
    for (let blot = 0; blot < MOST; blot++)
      for (let row = 0, corner = 0; row <= SQUARES; row++)
        for (let column = 0; column <= SQUARES; column++, corner++) {
          const at = blot * CORNERS + corner;
          picture.set([column / SQUARES, row / SQUARES], at * 2);
          if (row < SQUARES && column < SQUARES) index.push(at, at + 1, at + SQUARES + 2, at, at + SQUARES + 2, at + SQUARES + 1);
        }
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOST * CORNERS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('dark', new THREE.BufferAttribute(new Float32Array(MOST * CORNERS), 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('uv', new THREE.BufferAttribute(picture, 2));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, blotMaterial(outline.texture));
    mesh.frustumCulled = mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 0.8;
    this.root.add(mesh);
    return { mesh, wide: outline.wide, count: 0 };
  }

  show(units, eye) {
    for (const kind of this.kinds.values()) if (kind) kind.count = 0;
    for (const unit of units) if (unit.isFighter && !unit.dead && unit.obj?.visible && !(unit.hyper && !unit.hyper.shown)) this.addUnit(unit, eye);
    for (const kind of this.kinds.values()) {
      if (!kind) continue;
      const { mesh, count } = kind;
      mesh.visible = count > 0;
      if (!count) continue;
      mesh.geometry.setDrawRange(0, count * SQUARES * SQUARES * 6);
      mesh.geometry.attributes.position.needsUpdate = mesh.geometry.attributes.dark.needsUpdate = true;
    }
  }

  addUnit(unit, eye) {
    // (where it is drawn, which is between two steps of the battle)
    const [x, y, z] = unit.obj.matrixWorld.elements.slice(12, 15),
      over = z - this.ground.surfaceAt(x, y),
      away = Math.hypot(x - eye.x, y - eye.y);
    if (over > GONE_AT || over < -20 || away > BLOTS_TO) return;
    const kind = this.kindOf(unit);
    if (!kind || kind.count >= MOST) return;
    const near = 1 - Math.max(0, over) / GONE_AT;
    // (its edge spreads as the craft climbs)
    this.lay(kind, kind.count++, unit.obj.matrixWorld, kind.wide * (1 + 0.5 * (1 - near)), DARKEST * near ** 1.5 * (1 - (away / BLOTS_TO) ** 2));
  }

  // Lays one on the ground, each corner down the sun's way.
  lay({ mesh }, blot, matrix, wide, dark) {
    const { position, dark: darkness } = mesh.geometry.attributes,
      sun = lighting.sunDir.value,
      alongX = -sun.x / Math.max(0.1, sun.z),
      alongY = -sun.y / Math.max(0.1, sun.z);
    for (let corner = 0; corner < CORNERS; corner++) {
      const column = corner % (SQUARES + 1),
        row = (corner / (SQUARES + 1)) | 0;
      spot.set((column / SQUARES - 0.5) * 2 * wide, (row / SQUARES - 0.5) * 2 * wide, 0).applyMatrix4(matrix);
      let { x, y } = spot;
      // (twice, as the ground there is not as high as the ground here)
      for (let pass = 0; pass < 2; pass++) {
        const fall = Math.max(0, spot.z - this.ground.surfaceAt(x, y));
        x = spot.x + alongX * fall;
        y = spot.y + alongY * fall;
      }
      position.setXYZ(blot * CORNERS + corner, x, y, this.ground.surfaceAt(x, y) + OVER);
      darkness.setX(blot * CORNERS + corner, dark);
    }
  }

  dispose() {
    for (const kind of this.kinds.values()) {
      if (!kind) continue;
      kind.mesh.geometry.dispose();
      kind.mesh.material.uniforms.map.value.dispose();
      kind.mesh.material.dispose();
    }
  }
}
