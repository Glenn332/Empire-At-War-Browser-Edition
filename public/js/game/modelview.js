// A unit in 3D on a script's screen (the element Model, see modescreendata.js). The player turns it with the mouse and
// zooms with the wheel. Points lie on it: at a hardpoint of the unit or at a place on its hull, each with a colour and
// perhaps the arc it fires in. A click on a point or on the hull goes to the script. It can show several units instead,
// each at a place of its own (unitgroup.js).
import * as THREE from '../../vendor/three/build/three.module.js';
import { releaseCanvas } from '../canvasrelease.js';
import { db } from '../gamedata.js';
import { buildModel, getModelData, preloadModels } from '../model.js';

const DEGREES = Math.PI / 180;
const DRAG = 3;
const TURN = 0.008;
const NEAREST = 0.6;
const FARTHEST = 8;
const START = { around: -2.2, down: 0.95 };
// A line of units is seen from the front, a few from a corner.
const GROUP = { line: -0.2, corner: -0.55, down: 1.28, distance: 2.1, wide: 40 };
const HULL = { color: 0x9fb2c6, metalness: 0.35, roughness: 0.55, flatShading: true };
const POINT_BONES = ['Attachment_Bone', 'Fire_Bone_A', 'Collision_Mesh', 'Engine_Particles'];
const round = value => Math.round(value * 10) / 10;

export class ModelView {
  constructor(canvas, report, tell) {
    this.canvas = canvas;
    this.report = report;
    this.tell = tell;
    this.grouping = 0;
    this.around = START.around;
    this.down = START.down;
    this.center = new THREE.Vector3();
    this.size = this.distance = 1;
    this.meshes = [];
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 1, 100000);
    this.camera.up.set(0, 0, 1);
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-1, -1.5, 2);
    this.hull = new THREE.Group();
    this.points = new THREE.Group();
    this.scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x1a2430, 1.4), sun, this.hull, this.points);
    this.material = new THREE.MeshStandardMaterial(HULL);
    // The marks change with every step of a slider. Their materials stay, or the graphics card would build them anew each time.
    this.markMaterials = new Map();
    this.ray = new THREE.Raycaster();
    this.resized = new ResizeObserver(() => this.resize());
    this.resized.observe(canvas);
    this.listen();
  }

  listen() {
    const { canvas } = this;
    let drag = null;
    canvas.oncontextmenu = event => event.preventDefault();
    canvas.onpointerdown = event => {
      drag = { x: event.clientX, y: event.clientY, moved: false };
      canvas.setPointerCapture(event.pointerId);
    };
    canvas.onpointermove = event => {
      if (!drag) return;
      const x = event.clientX - drag.x,
        y = event.clientY - drag.y;
      if (!drag.moved && Math.abs(x) + Math.abs(y) <= DRAG) return;
      drag = { x: event.clientX, y: event.clientY, moved: true };
      if (event.buttons & 2 || event.shiftKey) return this.pan(x, y);
      this.around -= x * TURN;
      this.down = Math.max(0.08, Math.min(Math.PI - 0.08, this.down - y * TURN));
      this.draw();
    };
    canvas.onpointerup = event => {
      if (drag && !drag.moved) this.click(event);
      drag = null;
    };
    canvas.addEventListener(
      'wheel',
      event => {
        event.preventDefault();
        this.distance = Math.max(this.size * NEAREST, Math.min(this.size * FARTHEST, this.distance * Math.exp(event.deltaY * 0.001)));
        this.draw();
      },
      { passive: false }
    );
  }

  pan(x, y) {
    const step = (2 * this.reach() * Math.tan((this.camera.fov / 2) * DEGREES)) / Math.max(1, this.canvas.clientHeight),
      { elements } = this.camera.matrixWorld;
    this.center.addScaledVector(new THREE.Vector3(...elements.slice(0, 3)), -x * step).addScaledVector(new THREE.Vector3(...elements.slice(4, 7)), y * step);
    this.draw();
  }
  // how far away the camera is; a narrow view shows the whole ship too
  reach() {
    return this.distance * Math.max(1, 1 / this.camera.aspect);
  }

  // The point under the mouse, or the place on the hull.
  under(event) {
    const box = this.canvas.getBoundingClientRect(),
      at = new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    if (this.group) return { point: this.group.under(at, this.camera) };
    this.ray.setFromCamera(at, this.camera);
    const [point] = this.ray.intersectObjects(
      this.points.children.filter(mark => mark.userData.value !== undefined),
      false
    );
    if (point) return { point: point.object.userData.value };
    const [hit] = this.ray.intersectObjects(this.meshes, false);
    return hit ? { place: hit.point.toArray().map(round) } : {};
  }
  click(event) {
    const { point, place } = this.under(event);
    if (point !== undefined) this.report('click', point, event.button === 2, event.shiftKey);
    else if (place && event.button !== 2) this.report('place', ...place, event.shiftKey);
  }
  // An element of the screen was dragged here.
  dropped(event, value) {
    const { point, place } = this.under(event);
    if (point !== undefined) this.report('drop', value, point);
    else this.report('drop', value, undefined, ...(place || []));
  }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect();
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  // One picture for each change; nothing runs while the player only looks.
  draw() {
    if (this.waiting || this.gone) return;
    this.waiting = requestAnimationFrame(() => {
      this.waiting = 0;
      const { camera, center, around, down } = this,
        distance = this.reach();
      camera.position.set(Math.sin(down) * Math.cos(around), Math.sin(down) * Math.sin(around), Math.cos(down)).multiplyScalar(distance).add(center);
      camera.lookAt(center);
      camera.updateMatrixWorld();
      this.renderer.render(this.scene, camera);
    });
  }

  show({ object, points, arrow, units, color }) {
    if (units?.length || this.group) this.showGroup(units || [], color).catch(error => console.warn('Model view: ' + error.message));
    this.arrow = arrow;
    if (this.object !== object) {
      this.object = object;
      this.tell('loading');
      this.load(object).then(
        state => state && this.tell(state),
        error => {
          console.warn('Model view: ' + error.message);
          this.tell('missing');
        }
      );
    }
    this.marks = points;
    this.mark();
  }

  async showGroup(units, color) {
    const asked = ++this.grouping;
    this.tell('loading');
    if (!this.group) {
      const { UnitGroup } = await import('./unitgroup.js');
      if (this.gone) return;
      this.group ||= new UnitGroup();
      this.scene.add(this.group.root);
    }
    const moved = await this.group.show(units, color);
    if (this.gone) return;
    if (asked === this.grouping) this.tell('ready');
    if (moved) this.frameGroup();
    this.draw();
    this.move();
  }
  frameGroup() {
    const { middle, reach, width } = this.group;
    this.center.copy(middle);
    this.size = reach;
    this.distance = reach * GROUP.distance;
    this.around = width > GROUP.wide ? GROUP.line : GROUP.corner;
    this.down = GROUP.down;
  }
  // The units move while they are shown.
  move() {
    if (this.moving || this.gone) return;
    let last = performance.now();
    const next = now => {
      this.moving = 0;
      const moved = this.group.step((now - last) / 1000);
      last = now;
      if (!moved || this.gone) return;
      this.draw();
      this.moving = requestAnimationFrame(next);
    };
    this.moving = requestAnimationFrame(next);
  }

  // Whether the model is ready or missing; nothing when another one is asked for by now.
  async load(name) {
    const type = db.type(name || ''),
      parts = (type?.list('HardPoints') || []).map(part => db.hardpoint(part)).filter(Boolean),
      file = type?.str('Space_Model_Name') || type?.str('Land_Model_Name');
    this.model = null;
    this.meshes = [];
    this.hull.clear();
    this.mark();
    if (!file) return 'missing';
    await preloadModels([file, ...parts.map(part => part.str('Model_To_Attach')).filter(Boolean)]);
    if (this.gone || this.object !== name) return undefined;
    if (!getModelData(file)) return 'missing';
    this.model = buildModel(getModelData(file), { headless: true });
    this.model.root.updateMatrixWorld(true);
    this.hull.add(this.model.root);
    for (const part of parts) this.attach(part);
    this.hull.updateMatrixWorld(true);
    this.hull.traverseVisible(node => {
      if (!node.isMesh) return;
      node.material = this.material;
      this.meshes.push(node);
    });
    const box = new THREE.Box3();
    for (const mesh of this.meshes) box.expandByObject(mesh);
    if (box.isEmpty()) box.copy(this.model.box);
    box.getCenter(this.center);
    this.size = Math.max(10, box.getSize(new THREE.Vector3()).length() / 2);
    this.bow = new THREE.Vector3(this.center.x, box.min.y, this.center.z);
    this.distance = this.size * 2.6;
    this.mark();
    return 'ready';
  }

  // Turrets and other parts that belong on the hull.
  attach(part) {
    const data = getModelData(part.str('Model_To_Attach')),
      bone = data && this.model.bone(part.str('Attachment_Bone'));
    if (!bone) return;
    const { root } = buildModel(data, { headless: true });
    root.matrixAutoUpdate = false;
    root.matrix.copy(bone.matrixWorld);
    this.hull.add(root);
  }

  placeOf(point) {
    if (!point.part) return new THREE.Vector3(point.x, point.y, point.z);
    const part = db.hardpoint(point.part),
      bone = part && POINT_BONES.map(tag => this.model.bone(part.str(tag))).find(Boolean);
    return bone ? new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld) : null;
  }

  mark() {
    for (const mark of this.points.children) mark.geometry.dispose();
    this.points.clear();
    if (this.model) {
      for (const point of this.marks || []) this.addPoint(point);
      if (this.arrow) this.addArrow();
    }
    this.draw();
  }

  markMaterial(look) {
    const key = JSON.stringify(look);
    if (!this.markMaterials.has(key)) this.markMaterials.set(key, new THREE.MeshBasicMaterial(look));
    return this.markMaterials.get(key);
  }

  // Ahead of the bow, which is at -Y.
  addArrow() {
    const color = getComputedStyle(this.canvas).getPropertyValue('--gold').trim() || '#4fb3ff',
      { size, bow } = this,
      material = this.markMaterial({ color }),
      head = new THREE.Mesh(new THREE.ConeGeometry(size * 0.03, size * 0.09, 12), material),
      line = new THREE.Mesh(new THREE.BoxGeometry(size * 0.003, size * 0.15, size * 0.003), material);
    head.rotation.z = Math.PI;
    line.position.set(bow.x, bow.y - size * 0.135, bow.z);
    head.position.set(bow.x, bow.y - size * 0.255, bow.z);
    this.points.add(line, head);
  }

  addPoint(point) {
    const at = this.placeOf(point);
    if (!at) return;
    const size = this.size * 0.03 * (point.selected ? 1.5 : point.small ? 0.7 : 1),
      color = point.color || '#d7e6f5',
      add = (geometry, material, order) => {
        const mark = new THREE.Mesh(geometry, this.markMaterial({ color, transparent: true, ...material }));
        mark.position.copy(at);
        mark.renderOrder = order;
        this.points.add(mark);
        return mark;
      };
    add(new THREE.SphereGeometry(size, 16, 12), { depthTest: false, opacity: 0.9 }, 10).userData.value = point.value;
    if (!(point.arc > 0)) return;
    const arc = Math.min(360, point.arc) * DEGREES,
      yaw = (point.yaw || 0) * DEGREES;
    add(new THREE.CircleGeometry(size * 6, 40, yaw - arc / 2, arc), { opacity: point.selected ? 0.3 : 0.15, side: THREE.DoubleSide, depthWrite: false }, 9);
    // which way it faces
    const facing = add(new THREE.BoxGeometry(size * 7, size * 0.12, size * 0.12), { depthTest: false }, 12);
    facing.rotation.z = yaw;
    facing.position.add(new THREE.Vector3(Math.cos(yaw), Math.sin(yaw), 0).multiplyScalar(size * 3.5));
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.waiting);
    cancelAnimationFrame(this.moving);
    this.group?.dispose();
    this.resized.disconnect();
    this.mark();
    for (const material of this.markMaterials.values()) material.dispose();
    this.material.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    releaseCanvas(this.canvas);
  }
}
