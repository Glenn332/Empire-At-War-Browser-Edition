import * as THREE from 'three';
import { panelUV, shipFinish } from './shipfinish.js';

const cube = new THREE.BoxGeometry();
const conduit = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
const vertical = new THREE.Vector3(0, 0, 1);
const lateral = new THREE.Vector3(0, 1, 0);
const steel = 0x9ca5ac,
  dark = 0x424953,
  black = 0x1c2026,
  enamel = 0xe6e5dc,
  red = 0x933e32;
const lamp = 0xfff6d8;

// Local X points through a bulkhead and local Y follows it. Keep the whole
// compartment in a single draw, including bevels, cables and instrument faces.
class Panels {
  constructor() {
    this.points = [];
    this.coordinates = [];
    this.colors = [];
    this.origin = new THREE.Vector3();
    this.turn = new THREE.Quaternion();
    this.slope = new THREE.Quaternion();
    this.point = new THREE.Vector3();
  }
  at(x, y, yaw = 0) {
    this.origin.set(x, y, 0);
    this.turn.setFromAxisAngle(vertical, yaw);
    return this;
  }
  box(x, y, z, width, length, height, paint, tile = 'plain', angle = 0, shape = cube) {
    const color = new THREE.Color(paint).convertLinearToSRGB();
    const { position, uv, normal } = shape.attributes;
    this.slope.setFromAxisAngle(lateral, angle);
    const point = this.point;
    for (let i = 0; i < shape.index.count; i++) {
      const index = shape.index.getX(i);
      point.fromBufferAttribute(position, index);
      point.set(point.x * width, point.y * length, point.z * height).applyQuaternion(this.slope);
      point.x += x;
      point.y += y;
      point.z += z;
      point.applyQuaternion(this.turn).add(this.origin);
      this.points.push(point.x, point.y, point.z);
      const shade =
        tile === 'lit'
          ? 1.25
          : (0.81 + 0.14 * normal.getZ(index) - 0.07 * normal.getY(index)) * (0.68 + 0.32 * Math.min(1, Math.max(0, point.z + 0.23)));
      this.colors.push(color.r * shade, color.g * shade, color.b * shade);
      const facing = shape === cube && normal.getX(index);
      const u = facing ? 0.5 + position.getY(index) * facing : uv.getX(index);
      const v = facing ? 0.5 - position.getZ(index) : 1 - uv.getY(index);
      panelUV(this.coordinates, tile === 'lit' ? 'plain' : tile, u, v);
    }
  }
  pipe(x, z, radius, paint) {
    this.box(x, 0, z, radius * 2, 4, radius * 2, paint, 'armour', 0, conduit);
    for (const side of [-1, 1]) this.box(x, side * 1.52, z, radius * 2.35, 0.105, radius * 2.35, steel, 'plain', 0, conduit);
  }
  mesh() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.points, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.coordinates, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    const material = new THREE.MeshBasicMaterial({ map: shipFinish(), vertexColors: true, fog: false });
    material.userData.compartment = true;
    return new THREE.Mesh(geometry, material);
  }
}

export function accessDoor() {
  const panels = new Panels();
  panels.box(0, 0, 0.91, 0.16, 2.38, 1.82, black, 'armour');
  for (const side of [-1, 1]) {
    panels.box(0.09, side * 0.405, 0.77, 0.07, 0.793, 1.52, enamel, 'trim');
    panels.box(0.14, side * 0.405, 0.84, 0.036, 0.79, 0.135, red);
    panels.box(0.13, side * 0.417, 0.29, 0.045, 0.58, 0.28, steel, 'grate');
    panels.box(0.165, side * 0.96, 0.82, 0.22, 0.28, 1.64, steel, 'rib');
    panels.box(0.28, side * 0.96, 1.02, 0.025, 0.11, 0.78, black);
    for (let i = 0; i < 4; i++) panels.box(0.3, side * 0.96, 0.74 + i * 0.18, 0.02, 0.046, 0.138, lamp, 'lit');
    panels.box(0.19, side * 0.82, 1.58, 0.24, 0.46, 0.21, steel, 'trim');
  }
  panels.box(0.17, 0, 1.685, 0.23, 1.57, 0.18, steel, 'hazard');
  panels.box(0.295, 0, 1.69, 0.035, 0.43, 0.09, black);
  panels.box(0.32, 0, 1.69, 0.02, 0.28, 0.044, 0x63df9c, 'lit');
  panels.box(0.31, -1.03, 0.82, 0.12, 0.23, 0.4, enamel, 'rack');
  return panels.mesh();
}

function corridor(panels) {
  panels.box(0, 0, -0.08, 4, 4, 0.12, black);
  panels.box(0, 0, 2.42, 4, 4, 0.1, dark, 'machinery');
  for (const side of [-1, 1]) {
    panels.box(0, side * 1.57, -0.045, 4, 0.83, 0.08, steel, 'trim');
    panels.box(0, side * 1.1, -0.03, 4, 0.052, 0.06, 0xb39c72);
    for (let i = 0; i < 4; i++) {
      const x = i - 1.5;
      panels.box(x, side * 0.433, -0.03, 0.994, 0.859, 0.06, 0xadb3ba, 'floor');
      panels.box(x, side * 0.971, -0.04, 0.987, 0.19, 0.075, steel, 'grate');
      panels.box(x, side * 1.32, 2.335, 0.99, 0.76, 0.114, steel, 'machinery');
      panels.box(x, side * 0.73, 2.32, 0.985, 0.32, 0.12, black, 'rib');
      panels.box(x, side * 0.73, 2.257, 0.76, 0.17, 0.028, lamp, 'lit');
      panels.box(x, side * 0.73, 2.226, 0.036, 0.213, 0.042, dark);
    }
    panels.box(0, side * 0.48, 2.29, 4, 0.08, 0.14, steel, 'trim');
  }
  for (const x of [-1, 1]) panels.box(x, 0, 2.31, 1.96, 0.84, 0.1, steel, 'rib');
}

function bulkhead(panels, index) {
  panels.box(0.048, 0, 1.18, 0.12, 4, 2.4, black);
  panels.box(-0.07, 0, 0.2, 0.17, 4, 0.38, dark, 'rib');
  panels.pipe(-0.145, 0.2, 0.071, steel);
  panels.pipe(-0.123, 2.18, 0.1, steel);
  panels.pipe(-0.265, 2.235, 0.055, 0x9a7962);
  panels.box(-0.145, 0, 2.09, 0.12, 3.98, 0.49, steel, 'trim', -0.81);
  panels.box(-0.15, 0, 0.4, 0.11, 3.98, 0.42, steel, 'trim', 0.84);
  for (const side of [-1, 1]) {
    const y = side * 0.99;
    panels.box(-0.071, y, 1.22, 0.13, 1.94, 1.47, enamel, (index + side) % 4 !== 0 && (index + side) % 3 === 0 ? 'lights' : 'wall');
    panels.box(-0.143, y, 0.67, 0.025, 1.94, 0.115, red, 'trim');
    panels.box(-0.13, side * 1.94, 1.15, 0.24, 0.112, 2.3, dark, 'trim');
    panels.box(-0.18, side * 1.94, 1.88, 0.18, 0.12, 0.46, steel, 'machinery', -0.58);
    if ((index + side) % 4 === 0) panels.box(-0.173, y, 1.07, 0.105, 1.03, 0.56, enamel, 'controls');
  }
  panels.box(-0.155, 0, 1.21, 0.183, 0.365, 1.65, dark, 'armour');
  panels.box(-0.253, 0, 1.36, 0.033, 0.243, 1.25, black);
  for (let i = 0; i < 5; i++) panels.box(-0.275, 0, 0.91 + i * 0.22, 0.025, 0.105, 0.17, i === 0 ? 0xff9949 : lamp, 'lit');
  panels.box(-0.23, 0, 0.65, 0.16, 0.41, 0.21, steel, 'hazard');
}

function consoleBank(panels) {
  panels.box(-0.16, 0, 1.12, 0.41, 1.82, 2.24, black, 'armour');
  panels.box(0.06, 0, 0.47, 0.42, 1.56, 0.86, steel, 'rib');
  panels.box(0.28, 0, 0.36, 0.055, 1.21, 0.37, dark, 'grate');
  panels.box(0.095, 0, 1.39, 0.19, 1.42, 0.97, 0xffffff, 'console');
  panels.box(0.205, -0.29, 1.51, 0.045, 0.74, 0.46, black);
  panels.box(0.232, -0.29, 1.51, 0.01, 0.675, 0.369, 0x99ecff, 'display');
  panels.box(0.205, 0.395, 1.48, 0.06, 0.42, 0.55, enamel, 'rack');
  panels.box(0.246, 0, 0.94, 0.13, 1.49, 0.47, 0xffffff, 'controls', -0.93);
  panels.box(0.44, 0, 0.81, 0.065, 1.53, 0.084, dark);
  for (const side of [-1, 1]) {
    panels.box(0.05, side * 0.862, 1.04, 0.22, 0.16, 2.08, steel, 'machinery');
    panels.box(0.18, side * 0.86, 1.61, 0.045, 0.084, 0.42, lamp, 'lit');
    for (let i = 0; i < 4; i++) panels.box(0.28, side * (0.14 + i * 0.14), 1.142, 0.044, 0.086, 0.04, i === 0 ? 0xff9949 : 0x9ac4d3, 'lit');
  }
  panels.box(0.09, 0, 2, 0.22, 1.51, 0.22, dark, 'rib');
}

export function buildRoom(plan) {
  const panels = new Panels();
  for (const [x, y] of plan.cells) {
    panels.at(x, y, y ? Math.PI / 2 : 0);
    corridor(panels);
  }
  for (const [index, wall] of plan.walls.entries()) {
    panels.at(wall.x, wall.y, Math.atan2(wall.dy, wall.dx));
    bulkhead(panels, index);
  }
  for (const terminal of plan.terminals) {
    panels.at(terminal.x, terminal.y, terminal.yaw);
    terminal.start=panels.colors.length;
    consoleBank(panels);
    terminal.end=panels.colors.length;
  }
  return panels.mesh();
}

export function disposeRoom(root) {
  root.removeFromParent();
  root.traverse(child => {
    if (!child.isMesh) return;
    if (child.geometry !== cube) child.geometry.dispose();
    if (!child.material.userData.compartment) child.material.map?.dispose();
    child.material.dispose();
  });
}

export function marker(parent, color, width, length, height) {
  const mesh = new THREE.Mesh(cube, new THREE.MeshBasicMaterial({ color, fog: false }));
  mesh.scale.set(width, length, height);
  parent.add(mesh);
  return mesh;
}
