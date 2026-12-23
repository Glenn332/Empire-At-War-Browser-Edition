import * as THREE from 'three';
import { db } from '../gamedata.js';
import { Bolts } from './landbolts.js';
import { loadLandTables } from './landtables.js';

const DOT_PHASES = [0.45, 0.7, 0.5, 0.89];
const DOT_PERIOD_TICKS = 50;
const DOT_SIZE = 3.5;
const MAX_BEAMS = 32;
const cameraPosition = new THREE.Vector3();
const direction = new THREE.Vector3();
const side = new THREE.Vector3();
const dotStart = new THREE.Vector3();
const dotEnd = new THREE.Vector3();

// The beam and its dots share a plane, with V decreasing towards the target.
function createBatch(scene, capacity, material, color) {
  const geometry = new THREE.BufferGeometry();
  const coordinates = new Float32Array(capacity * 8);
  const colors = new Float32Array(capacity * 16);
  const indices = new Uint16Array(capacity * 6);
  for (let i = 0; i < capacity; i++) {
    coordinates.set([0, 1, 1, 1, 0, 0, 1, 0], i * 8);
    for (let j = 0; j < 4; j++) colors.set(color, i * 16 + j * 4);
    indices.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * 12), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(coordinates, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  scene.add(mesh);
  return mesh;
}

function writeQuad(mesh, index, start, end, halfWidth) {
  const positions = mesh.geometry.attributes.position;
  const x = side.x * halfWidth,
    y = side.y * halfWidth,
    z = side.z * halfWidth;
  positions.setXYZ(index * 4, start.x + x, start.y + y, start.z + z);
  positions.setXYZ(index * 4 + 1, start.x - x, start.y - y, start.z - z);
  positions.setXYZ(index * 4 + 2, end.x + x, end.y + y, end.z + z);
  positions.setXYZ(index * 4 + 3, end.x - x, end.y - y, end.z - z);
}

function showBatch(mesh, count) {
  mesh.geometry.setDrawRange(0, count * 6);
  if (count) mesh.geometry.attributes.position.needsUpdate = true;
  mesh.visible = count > 0;
}

export class TractorBeams {
  constructor(scene) {
    this.lightning = new Bolts(scene);
    this.defs = null;
    loadLandTables()
      .then(tables => (this.defs = tables.lightning))
      .catch(() => {});
    const constants = db.constants;
    const texture = constants.str('Tractor_Beam_Texture').trim() || 'tractor_beam00.tga';
    const color = constants.vec('Tractor_Beam_Color', []);
    const channels = [0, 1, 2, 3].map(index => (Number.isFinite(color[index]) ? THREE.MathUtils.clamp(color[index], 0, 255) : 255));
    this.width = constants.num('Tractor_Beam_Width', 2);
    this.mesh = createBatch(
      scene,
      MAX_BEAMS,
      this.lightning.material(texture),
      channels.map(value => Math.floor(value) / 255)
    );
    this.dots = createBatch(
      scene,
      MAX_BEAMS * DOT_PHASES.length,
      this.lightning.material('w_galaxy_dot.tga'),
      channels.map(value => Math.floor(value * 0.7) / 255)
    );
    this.arcs = new Map();
  }

  update(elapsed, beams, camera) {
    camera.getWorldPosition(cameraPosition);
    const width = this.width > 0 ? this.width : this.mesh.material.uniforms.map.value.image?.width || 2;
    const seen = new Set();
    let lineCount = 0;
    let dotCount = 0;
    for (const beam of beams) {
      const key = beam.a.id + '>' + beam.b.id;
      seen.add(key);
      let arc = this.arcs.get(key);
      if (!arc) {
        arc = { a: beam.a, b: beam.b, effect: 'Tractor_Beam', until: Infinity, from: new THREE.Vector3(), to: new THREE.Vector3() };
        this.arcs.set(key, arc);
      }
      arc.from.copy(beam.from);
      arc.to.copy(beam.to);
      if (lineCount >= MAX_BEAMS) continue;
      direction.subVectors(beam.to, beam.from);
      const length = direction.length();
      if (!length) continue;
      direction.divideScalar(length);
      side.subVectors(cameraPosition, beam.from).cross(direction).normalize();
      writeQuad(this.mesh, lineCount++, beam.from, beam.to, width / 2);
      // The first step happens on activation. Each link has its own game clock.
      const ticks = Math.max(1, Math.round((beam.age || 0) * 30));
      for (const phase of DOT_PHASES) {
        const progress = 1 + phase - ticks / DOT_PERIOD_TICKS;
        const wrapped = progress > 1 ? progress % 1 : progress < 0 ? 1 + (progress % 1) : progress;
        dotStart.copy(beam.from).addScaledVector(direction, wrapped * length - DOT_SIZE / 2);
        dotEnd.copy(dotStart).addScaledVector(direction, DOT_SIZE);
        writeQuad(this.dots, dotCount++, dotStart, dotEnd, DOT_SIZE / 2);
      }
    }
    for (const key of this.arcs.keys()) if (!seen.has(key)) this.arcs.delete(key);
    showBatch(this.mesh, lineCount);
    showBatch(this.dots, dotCount);
    if (this.defs) this.lightning.update(elapsed, { bolts: [...this.arcs.values()], time: 0, look: null }, this.defs, camera);
  }
}
