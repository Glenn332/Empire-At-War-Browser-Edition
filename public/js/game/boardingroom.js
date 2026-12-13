import * as THREE from 'three';

// Batch the repeating metal panels and strip lights into one textured draw.
// The palette supplies face shading without adding lights to the space scene.
class Panels {
  constructor() {
    this.points = [];
    this.coordinates = [];
    this.palette = new Map();
    this.origin = new THREE.Vector3();
    this.turn = new THREE.Quaternion();
  }

  at(x, y, yaw = 0) {
    this.origin.set(x, y, 0);
    this.turn.setFromAxisAngle(new THREE.Vector3(0, 0, 1), yaw);
    return this;
  }

  box(x, y, z, width, length, height, paint, lit = false) {
    const color = new THREE.Color(paint);
    const point = new THREE.Vector3();
    const shade = [0.85, 0.76, 0.94, 0.7, 1, 0.54];
    for (let i = 0; i < cube.index.count; i++) {
      const index = cube.index.getX(i);
      point.fromBufferAttribute(cube.attributes.position, index);
      point
        .set(x + width * point.x, y + length * point.y, z + height * point.z)
        .applyQuaternion(this.turn)
        .add(this.origin);
      this.points.push(point.x, point.y, point.z);
      const tint = color.clone().multiplyScalar(lit ? 1 : shade[Math.floor(i / 6)]);
      const key = tint.getHex();
      if (!this.palette.has(key)) this.palette.set(key, tint);
      this.coordinates.push(key);
    }
  }

  mesh() {
    const pixels = [],
      lookup = new Map();
    for (const [key, color] of this.palette) {
      lookup.set(key, (lookup.size + 0.5) / this.palette.size);
      pixels.push(color.r * 255, color.g * 255, color.b * 255, 255);
    }
    const map = new THREE.DataTexture(new Uint8Array(pixels), this.palette.size, 1);
    map.needsUpdate = true;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.points, 3));
    geometry.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(
        this.coordinates.flatMap(key => [lookup.get(key), 0.5]),
        2
      )
    );
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map, fog: false }));
  }
}

const cube = new THREE.BoxGeometry();
const steel = 0x647787,
  dark = 0x283646,
  light = 0xc3eeff,
  amber = 0xffaa43;

export function accessDoor() {
  const panels = new Panels();
  panels.box(0, 0, 0.84, 0.15, 2.1, 1.68, dark);
  for (const side of [-1, 1]) {
    panels.box(0.09, side * 0.39, 0.72, 0.06, 0.75, 1.43, steel);
    panels.box(0.13, side * 0.42, 0.89, 0.05, 0.5, 0.23, 0x152436);
    panels.box(0.14, side * 0.89, 0.76, 0.16, 0.18, 1.52, 0x485561);
    panels.box(0.23, side * 0.89, 0.82, 0.04, 0.045, 1.14, light, true);
    for (let i = 0; i < 4; i++) panels.box(0.14, side * 0.4, 0.19 + i * 0.075, 0.05, 0.46, 0.032, dark);
  }
  panels.box(0.12, 0, 1.57, 0.12, 1.47, 0.07, 0x55ffdb, true);
  panels.box(0.19, -1.08, 0.81, 0.14, 0.23, 0.4, dark);
  panels.box(0.27, -1.08, 0.85, 0.04, 0.17, 0.14, amber, true);
  return panels.mesh();
}

export function buildRoom(plan) {
  const panels = new Panels();
  for (const [x, y] of plan.cells) {
    panels.at(x, y, y ? Math.PI / 2 : 0);
    panels.box(0, 0, -0.06, 4.01, 4.01, 0.1, 0x18202d);
    panels.box(0, 0, 2.47, 4.01, 4.01, 0.14, dark);
    for (let i = 0; i < 4; i++) {
      const offset = i - 1.5;
      panels.box(offset, 0, -0.01, 0.985, 3.98, 0.02, i % 2 ? 0x556578 : 0x515e71);
      panels.box(offset, 0, 2.35, 0.83, 2.95, 0.1, 0x42546a);
      for (const side of [-1, 1]) {
        panels.box(offset, side * 0.98, 0.004, 0.985, 0.12, 0.008, dark);
        panels.box(offset, side * 0.98, 0.01, 0.37, 0.034, 0.008, light, true);
        panels.box(offset, side * 0.8, 2.28, 0.6, 0.19, 0.05, light, true);
        panels.box(offset, side * 1.52, 2.24, 0.96, 0.3, 0.14, steel);
      }
    }
  }
  for (const wall of plan.walls) {
    panels.at(wall.x, wall.y, Math.atan2(wall.dy, wall.dx));
    panels.box(0.06, 0, 1.2, 0.14, 4.03, 2.43, dark);
    for (const side of [-1, 1]) {
      panels.box(-0.04, side * 0.99, 1.25, 0.09, 1.92, 1.92, steel);
      panels.box(-0.11, side * 0.99, 1.23, 0.07, 1.56, 1.46, 0x495c71);
      panels.box(-0.16, side * 0.99, 1.54, 0.06, 1.29, 0.36, 0x283543);
      for (let i = 0; i < 8; i++) panels.box(-0.2, side * (0.49 + i * 0.14), 1.54, 0.03, 0.06, 0.23, 0x526279);
      panels.box(-0.19, side * 1.84, 1.17, 0.18, 0.22, 2.34, dark);
      panels.box(-0.29, side * 1.84, 1.05, 0.04, 0.066, 1.43, light, true);
      panels.box(-0.13, side * 1, 0.19, 0.24, 2, 0.25, 0x344356);
      panels.box(-0.26, side * 1, 0.24, 0.025, 0.58, 0.043, amber, true);
    }
  }
  for (const terminal of plan.terminals) {
    panels.at(terminal.x, terminal.y, terminal.yaw);
    panels.box(-0.06, 0, 1.12, 0.49, 1.69, 2.24, 0x162231);
    panels.box(0.08, 0, 0.55, 0.6, 1.44, 0.7, steel);
    panels.box(0.19, 0, 1.48, 0.08, 1.25, 0.65, 0x1e4761);
    for (let i = 0; i < 9; i++) {
      const height = 0.13 + ((i * 37) % 31) * 0.01;
      panels.box(0.24, 0.48 - i * 0.12, 1.23 + height / 2, 0.03, 0.065, height, 0x78d5ed, true);
      panels.box(0.39, 0.48 - i * 0.12, 0.8, 0.035, 0.09, 0.066, i % 3 ? light : amber, true);
    }
  }
  return panels.mesh();
}

export function disposeRoom(root) {
  root.removeFromParent();
  root.traverse(child => {
    if (!child.isMesh) return;
    if (child.geometry !== cube) child.geometry.dispose();
    child.material.map?.dispose();
    child.material.dispose();
  });
}

export function marker(parent, color, width, length, height) {
  const mesh = new THREE.Mesh(cube, new THREE.MeshBasicMaterial({ color, fog: false }));
  mesh.scale.set(width, length, height);
  parent.add(mesh);
  return mesh;
}
