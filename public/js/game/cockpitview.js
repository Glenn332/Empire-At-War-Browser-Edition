// The view from a craft's own cockpit, for a mode with <Cockpits> (cockpitfiles.js): a model around the pilot's eye with
// live screens (cockpitscreens.js), which players switch to and from while they fly. It is only drawing, on the page of
// the player in the craft. The model's origin is the eye, with x ahead, y to the left and z up, as every craft's.
import * as THREE from 'three';
import { loadALO } from '../alo.js';
import { loadTexture } from '../dds.js';
import { loadEffectsOf, surfaceMaterials } from '../model.js';
import { cockpitFor, loadCockpits } from './cockpitfiles.js';
import { CockpitControls } from './cockpitcontrols.js';
import { CockpitLight } from './cockpitlight.js';
import { CockpitParts } from './cockpitparts.js';
import { addPieces, cutPieces } from './cockpitpieces.js';
import { CockpitScreens } from './cockpitscreens.js';

const NEAR = 0.5; // the nearest thing drawn while inside
const CLEAR = 0.12; // the nearest any part of a model may come to the eye, in the model's own units
// A model around the eye looks the same at any size, so it is drawn large enough to clear the nearest distance: the
// depth of the battle outside stays as fine as in the other views.
const SCALE = NEAR / CLEAR;
const SWITCH_TIME = 0.28;
const LOOK = { side: 1.75, down: -0.65, up: 1.15 };
const SWAY = { yaw: 0.018, side: 0.025, pitch: 0.015, lift: 0.02, thrust: 0.042, boost: 0.018, back: 0.04, ahead: 0.05, roll: 0.024, tilt: 0.032, settle: 10, rumble: 0.0028 };
// how fine the directions are kept in which the cockpit is in the way
const GRID = { across: 360, up: 180 };
// instruments start this far below the nose, and are at least this thick each way, in radians
const PANEL = { highest: -0.087, thick: 0.035 };
const BODY = 1;
const SCREEN = 2;

const X = new THREE.Vector3(1, 0, 0);
const _offset = new THREE.Vector3(),
  _ray = new THREE.Vector3(),
  _seen = new THREE.Vector3(),
  _look = new THREE.Quaternion(),
  _tilt = new THREE.Quaternion(),
  _frame = new THREE.Matrix4();
const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const smooth = share => share * share * (3 - 2 * share);

// A camera looks along its own -z with y up; a craft along x with z up.
const TO_CAMERA = new THREE.Quaternion().setFromRotationMatrix(
  _frame.makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0))
);

function gridCell(x, y, z) {
  const across = Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * GRID.across) % GRID.across,
    up = Math.min(GRID.up - 1, Math.floor(((Math.atan2(z, Math.hypot(x, y)) + Math.PI / 2) / Math.PI) * GRID.up));
  return up * GRID.across + across;
}

// Marks every direction a mesh covers, by points across its triangles closer together than the grid.
function coverGrid(grid, { vertices: { pos }, indices }, mark) {
  const corner = (index, axis) => pos[indices[index] * 3 + axis];
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => [0, 1, 2].map(axis => corner(i + k, axis))),
      side = (from, to) => Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]),
      nearest = Math.max(CLEAR, Math.min(Math.hypot(...a), Math.hypot(...b), Math.hypot(...c)) * 0.6),
      steps = clamp(Math.ceil((Math.max(side(a, b), side(b, c), side(c, a)) / nearest) * 80), 1, 200);
    for (let u = 0; u <= steps; u++)
      for (let v = 0; u + v <= steps; v++) {
        const s = u / steps,
          t = v / steps,
          r = 1 - s - t,
          cell = gridCell(a[0] * r + b[0] * s + c[0] * t, a[1] * r + b[1] * s + c[1] * t, a[2] * r + b[2] * s + c[2] * t);
        if (grid[cell] < mark) grid[cell] = mark;
      }
  }
}

// The points of a mesh on a bone, where the bone has them.
function placed(geometry, frame) {
  const pos = geometry.vertices.pos.slice(),
    points = new THREE.BufferAttribute(pos, 3);
  points.applyMatrix4(frame);
  return { vertices: { pos }, indices: geometry.indices };
}

function geometryOf({ vertices, indices, nVerts }) {
  const geometry = new THREE.BufferGeometry(),
    colors = new Float32Array(nVerts * 3).fill(1);
  if (vertices.col) for (let i = 0; i < nVerts; i++) for (let k = 0; k < 3; k++) colors[i * 3 + k] = vertices.col[i * 4 + k];
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices.pos, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(vertices.uv, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
}

// The same with all that a shader of the game or of a mod reads of a point.
const STREAMS = { normal: ['nrm', 3], tangent: ['tan', 3], binormal: ['bin', 3], color: ['col', 4] };
function litGeometryOf(part) {
  const geometry = geometryOf(part);
  for (const [name, [stream, size]] of Object.entries(STREAMS))
    if (part.vertices[stream]) geometry.setAttribute(name, new THREE.BufferAttribute(part.vertices[stream], size));
  return geometry;
}

function picturesOf(group) {
  const pictures = [];
  group.traverse(({ material }) => {
    if (material)
      for (const picture of [material.map, ...Object.values(material.uniforms || {}).map(({ value }) => value)])
        if (picture?.userData?.ready) pictures.push(picture.userData.ready);
  });
  return Promise.allSettled(pictures);
}

function release(group) {
  group.traverse(({ geometry, material, userData }) => {
    geometry?.dispose();
    if (!userData.isShared) material?.dispose();
  });
}

export class CockpitView {
  static async create(shooter, mode) {
    const book = await loadCockpits(mode);
    return book && new CockpitView(shooter, book, await CockpitScreens.create(shooter, book));
  }

  constructor(shooter, book, screens) {
    this.shooter = shooter;
    this.book = book;
    this.screens = screens;
    shooter.r.cockpit = this;
    this.eye = new THREE.Vector3();
    this.wanted = shooter.cfg.cockpit === true;
    this.inside = 0; // from 0, the view from behind, to 1, in the cockpit
    this.cockpit = null;
    this.group = null;
    this.building = null; // the last build that was begun
    this.parts = null; // those that move (cockpitparts.js)
    this.controls = null; // those a hand can use (cockpitcontrols.js)
    this.grid = null;
    this.craft = null;
    this.sway = { ahead: 0, left: 0, up: 0, roll: 0, speed: 0, thrust: 0 };
  }

  // How far the pilot can look round, in the cockpit or from behind the craft.
  get reach() {
    return this.isInside ? LOOK : null;
  }

  get isInside() {
    return this.inside > 0.9;
  }

  toggle() {
    this.wanted = !this.wanted;
    this.shooter.cfg.cockpit = this.wanted;
    this.shooter.saveCfg();
  }

  // Which cockpit the craft has. Its model loads in the background; until then the view stays behind the craft.
  choose(craft) {
    this.craft = craft;
    this.inside = 0;
    this.sway.speed = craft.speed || 0;
    const cockpit = cockpitFor(this.book, craft.type);
    if (cockpit === this.cockpit) return;
    this.clear();
    this.cockpit = cockpit;
    if (cockpit)
      this.build(cockpit).catch(error => console.warn(`Cockpit ${cockpit.name}: ${error.message}`));
  }

  async build(cockpit) {
    const building = (this.building = {}),
      borrowed = cockpit.pieces.filter(({ from }) => from),
      names = [...new Set([cockpit.model, ...borrowed.map(({ from }) => from)])],
      models = new Map(await Promise.all(names.map(async name => [name, await loadALO(name)]))),
      model = models.get(cockpit.model);
    for (const name of names) if (name !== cockpit.model && !models.get(name)) console.warn(`Cockpit ${cockpit.name}: ${name} was not found`);
    if (!model) throw new Error(`${cockpit.model} was not found`);
    if (cockpit.lit) for (const each of models.values()) if (each) await loadEffectsOf(each);
    if (this.building !== building) return;
    const pictures = this.screens?.use(cockpit) || new Map(),
      grid = new Uint8Array(GRID.across * GRID.up),
      group = new THREE.Group(),
      own = cutPieces(model, cockpit.pieces.filter(({ from }) => !from), ({ name }) => pictures.has(name.toUpperCase())),
      { meshes, bones } = addPieces(own, borrowed, from => models.get(from)),
      hung = [...cockpit.controls, ...cockpit.pieces.map(({ name, isShared }) => ({ bone: name, isShared }))],
      parts = cockpit.parts.length || hung.length ? new CockpitParts(cockpit.parts, bones, hung) : null,
      light = new CockpitLight();
    for (const mesh of meshes) {
      const picture = pictures.get(mesh.name.toUpperCase()),
        moving = parts?.of(mesh.bone);
      for (const { geometry, material } of mesh.subs) {
        if (!geometry.vertices || !geometry.indices) continue;
        const drawn =
          cockpit.lit && !picture
            ? this.litParts(geometry, material, light)
            : [this.part(geometryOf(geometry), picture || loadTexture(material.params.BaseTexture), !!picture)];
        // the pilot sees through glass
        if (picture || !drawn.every(({ material: { transparent } }) => transparent))
          coverGrid(grid, moving ? placed(geometry, moving.rest) : geometry, picture ? SCREEN : BODY);
        (moving?.group || group).add(...drawn);
        light.add(mesh.name, drawn);
      }
    }
    if (parts?.groups.length) group.add(...parts.groups);
    this.screens?.useLight(cockpit, light);
    const controls = parts && cockpit.controls.length ? new CockpitControls(cockpit.controls, parts, group) : null;
    group.scale.setScalar(SCALE);
    // nothing is drawn before its pictures and shaders are there: the pilot would sit among the screens alone
    const { renderer, camera } = this.shooter.r;
    await picturesOf(group);
    await renderer?.compileAsync?.(group, camera)?.catch?.(() => {});
    if (this.building !== building) {
      controls?.close();
      release(group);
      return;
    }
    group.visible = false;
    this.grid = grid;
    this.group = group;
    this.parts = parts;
    this.controls = controls;
    this.shooter.r.scene.add(group);
  }

  // Drawn by the model's own shaders in the light of the battle, as the craft outside (<Lit>).
  litParts(geometry, material, light) {
    const { materials, values } = surfaceMaterials(material, geometry.format),
      shape = litGeometryOf(geometry);
    if (values) light.values.push(values);
    return materials.map((surface, pass) => {
      const mesh = new THREE.Mesh(shape, surface);
      mesh.frustumCulled = false;
      mesh.renderOrder = (surface.transparent ? 12 : 10) + pass;
      mesh.userData.isShared = !values; // one of the game's own, which craft outside are drawn with too
      return mesh;
    });
  }

  // Painted light, so the battle's own lights leave it alone.
  part(geometry, map, isScreen) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map, vertexColors: true, side: THREE.DoubleSide, transparent: isScreen, fog: false, toneMapped: false }));
    mesh.frustumCulled = false;
    mesh.renderOrder = isScreen ? 11 : 10;
    return mesh;
  }

  // The camera of this frame, after the view from behind was set up.
  place(camera, dt, size) {
    const goal = this.wanted && this.group && !this.shooter.views?.current ? 1 : 0;
    this.inside = clamp(this.inside + Math.sign(goal - this.inside) * (dt / SWITCH_TIME), Math.min(goal, this.inside), Math.max(goal, this.inside));
    this.show(this.inside > 0.5);
    if (!this.inside) return 0;
    const { shooter, craft, eye } = this,
      share = smooth(this.inside),
      turn = shooter.qShow;
    eye.set(this.book.eye.ahead * size, 0, this.book.eye.up * size).applyQuaternion(turn).add(craft);
    this.lookAround(turn);
    camera.position.lerp(eye, share);
    camera.quaternion.slerp(_look, share);
    this.move(dt);
    this.parts?.move(shooter, dt);
    if (this.group?.visible) this.screens?.setLight(performance.now());
    if (this.isInside) this.screens?.draw(performance.now());
    return share;
  }

  // Looking round, or to the target while the pilot holds the focus key.
  lookAround(turn) {
    const { cam, focusK, target, me } = this.shooter;
    _look.setFromAxisAngle(_ray.set(0, 0, 1), clamp(cam.lookYaw, -LOOK.side, LOOK.side));
    _look.multiply(_tilt.setFromAxisAngle(_ray.set(0, 1, 0), -clamp(cam.lookPitch, LOOK.down, LOOK.up)));
    if (target && !target.dead && focusK > 0.01) {
      _ray.set(target.x - me.x, target.y - me.y, (target.z || 0) - me.z).applyQuaternion(_tilt.copy(turn).invert());
      const side = clamp(Math.atan2(_ray.y, _ray.x), -LOOK.side, LOOK.side),
        up = clamp(Math.atan2(_ray.z, Math.hypot(_ray.x, _ray.y)), LOOK.down, LOOK.up);
      const goal = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -up, side, 'ZYX'));
      _look.slerp(goal, focusK);
    }
    _look.premultiply(turn).multiply(TO_CAMERA);
  }

  // The cockpit gives a little under turns, thrust and boost.
  move(dt) {
    const { shooter, craft, sway, group } = this,
      boost = shooter.boosting ? 1 : 0,
      ease = 1 - Math.exp(-SWAY.settle * dt),
      most = Math.max(1, craft.maxSpeed || 1);
    if (dt > 0) sway.thrust += (clamp(((craft.speed || 0) - sway.speed) / dt / most, -1, 1) - sway.thrust) * ease;
    sway.speed = craft.speed || 0;
    sway.left += (clamp(shooter.av.y * SWAY.yaw, -SWAY.side, SWAY.side) - sway.left) * ease;
    sway.up += (clamp(-shooter.av.p * SWAY.pitch, -SWAY.lift, SWAY.lift) - sway.up) * ease;
    sway.ahead += (clamp(sway.thrust * SWAY.thrust + boost * SWAY.boost, -SWAY.ahead, SWAY.back) - sway.ahead) * ease;
    sway.roll += (clamp(shooter.av.r * SWAY.roll, -SWAY.tilt, SWAY.tilt) - sway.roll) * ease;
    const shake = () => (Math.random() - 0.5) * boost * SWAY.rumble * shooter.liking.shake;
    // (in a VR headset it stays where the hands of the player find it)
    if (shooter.r.headset) {
      group.position.copy(this.eye);
      group.quaternion.copy(shooter.qShow);
      return;
    }
    _offset.set(sway.ahead, sway.left + shake(), sway.up + shake()).multiplyScalar(SCALE).applyQuaternion(shooter.qShow);
    group.position.copy(this.eye).add(_offset);
    group.quaternion.copy(shooter.qShow).multiply(_tilt.setFromAxisAngle(X, sway.roll));
  }

  // Inside, the cockpit takes the place of the pilot's own craft.
  show(inside) {
    if (this.group) this.group.visible = inside;
    if (this.craft) this.craft.flownInside = inside;
    this.shooter.setNear(inside ? NEAR : this.shooter.fighterNear());
  }

  // At once behind the craft again, for another camera (pilotviews.js).
  stepOut() {
    this.inside = 0;
    this.show(false);
  }

  leave() {
    if (this.craft) this.craft.flownInside = false;
    if (this.group) this.group.visible = false;
    this.inside = 0;
    this.craft = null;
  }

  // Whether the cockpit is in front of something: for the marks, dust and glare of the sun drawn over the battle.
  covers(x, y, z, only = BODY) {
    if (!this.isInside || !this.grid) return false;
    const { x: ahead, y: left, z: up } = _ray.set(x - this.eye.x, y - this.eye.y, z - this.eye.z).applyQuaternion(_tilt.copy(this.shooter.qShow).invert());
    return this.grid[gridCell(ahead, left, up)] >= only;
  }

  // Whether instruments are there: a screen, or a panel below the nose that is wider than a strut of the window.
  hasInstruments(x, y, z) {
    if (this.coversWithScreen(x, y, z)) return true;
    if (!this.covers(x, y, z)) return false;
    const { x: ahead, y: left, z: up } = _ray,
      flat = Math.hypot(ahead, left),
      side = Math.atan2(left, ahead),
      height = Math.atan2(up, flat);
    if (height > PANEL.highest) return false;
    const solid = (turn, lift) =>
      this.grid[gridCell(Math.cos(side + turn) * Math.cos(height + lift), Math.sin(side + turn) * Math.cos(height + lift), Math.sin(height + lift))] >= BODY;
    return solid(-PANEL.thick, 0) && solid(PANEL.thick, 0) && solid(0, -PANEL.thick);
  }

  // The same for a point of the picture, from 0 (left, top) to 1 (right, bottom).
  hasInstrumentsAt(camera, right, down) {
    if (!this.isInside) return false;
    _seen.set(right * 2 - 1, 1 - down * 2, 0.5).unproject(camera);
    return this.hasInstruments(_seen.x, _seen.y, _seen.z);
  }

  coversWithScreen(x, y, z) {
    return this.covers(x, y, z, SCREEN);
  }

  clear() {
    this.screens?.close();
    this.controls?.close();
    if (this.group) {
      this.shooter.r.scene.remove(this.group);
      release(this.group);
    }
    this.building = this.group = this.parts = this.controls = this.grid = this.cockpit = null;
  }

  dispose() {
    this.leave();
    this.clear();
    this.shooter.r.cockpit = null;
  }
}
