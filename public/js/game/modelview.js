// A unit in 3D on a script's screen (the element Model, see modescreendata.js). The player turns it with the mouse and
// zooms with the wheel. Points lie on it: at a hardpoint of the unit or at a place on its hull, each with a colour and
// perhaps the arc it fires in. A click on a point or on the hull goes to the script.
import * as THREE from '../../vendor/three/build/three.module.js';
import { db } from '../gamedata.js';
import { buildModel, getModelData, preloadModels } from '../model.js';

const DEGREES = Math.PI / 180;
const DRAG = 3;
const TURN = 0.008;
const NEAREST = 0.6;
const FARTHEST = 8;
const START = { around: -2.2, down: 0.95 };
const HULL = { color: 0x9fb2c6, metalness: 0.35, roughness: 0.55, flatShading: true };
const POINT_BONES = ['Attachment_Bone', 'Fire_Bone_A', 'Collision_Mesh', 'Engine_Particles'];
const round = value => Math.round(value * 10) / 10;

export class ModelView {
  constructor(canvas, { point, place }) {
    this.canvas = canvas;
    this.point = point;
    this.place = place;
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

  click(event) {
    const box = this.canvas.getBoundingClientRect(),
      at = new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    this.ray.setFromCamera(at, this.camera);
    const [point] = this.ray.intersectObjects(
      this.points.children.filter(mark => mark.userData.value !== undefined),
      false
    );
    if (point) return this.point(point.object.userData.value, event.button === 2);
    const [hit] = event.button === 2 ? [] : this.ray.intersectObjects(this.meshes, false);
    if (hit) this.place(...hit.point.toArray().map(round));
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
        distance = this.distance * Math.max(1, 1 / camera.aspect); // a narrow view shows the whole ship too
      camera.position.set(Math.sin(down) * Math.cos(around), Math.sin(down) * Math.sin(around), Math.cos(down)).multiplyScalar(distance).add(center);
      camera.lookAt(center);
      camera.updateMatrixWorld();
      this.renderer.render(this.scene, camera);
    });
  }

  show({ object, points }) {
    if (this.object !== object) {
      this.object = object;
      this.load(object).catch(error => console.warn('Model view: ' + error.message));
    }
    this.marks = points;
    this.mark();
  }

  async load(name) {
    const type = db.type(name || ''),
      parts = (type?.list('HardPoints') || []).map(part => db.hardpoint(part)).filter(Boolean),
      file = type?.str('Space_Model_Name') || type?.str('Land_Model_Name');
    this.model = null;
    this.meshes = [];
    this.hull.clear();
    this.mark();
    if (!file) return;
    await preloadModels([file, ...parts.map(part => part.str('Model_To_Attach')).filter(Boolean)]);
    if (this.gone || this.object !== name || !getModelData(file)) return;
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
    this.distance = this.size * 2.6;
    this.mark();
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
    for (const mark of this.points.children) {
      mark.geometry.dispose();
      mark.material.dispose();
    }
    this.points.clear();
    if (this.model) for (const point of this.marks || []) this.addPoint(point);
    this.draw();
  }

  addPoint(point) {
    const at = this.placeOf(point);
    if (!at) return;
    const size = this.size * 0.03 * (point.selected ? 1.5 : 1),
      color = point.color || '#d7e6f5',
      add = (geometry, material, order) => {
        const mark = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true, ...material }));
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
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.waiting);
    this.resized.disconnect();
    this.mark();
    this.material.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
