// The rocks of asteroid fields for modes with <Rocks> in <Space_Fields> (spacefields.js). The game draws the small stones
// between the large rocks as flat cards that last ten seconds, fade and come again elsewhere. Here each is a small lump of its
// field's own rock that stays in its place for the whole battle and turns slowly; in a field of wreckage a bent scrap of its
// hull. main.js hands over each unit of the map, and render.js calls `frame` before each picture. Craft fly through the small
// ones, as before: all are smaller than a fighter, and one straight ahead slides past the eye.
import * as THREE from 'three';
import { gfx } from '../gfx.js';
import { lighting } from '../model.js';
import { turnOn } from './steadyturn.js';

const EACH = [130, 90, 50]; // stones in the place of one effect of cards, by the texture setting
const MOST = 12000; // of one kind of rock
const CARDS = /asteroid_field|^p_junk\d/i; // the effects with cards of rock, and of wreckage
const WRECKAGE = /^p_junk/i;
const SPREAD = [0.95, 0.95, 0.62]; // of the size of the field: they thin out toward its edge, above and below too
const SMALLEST = 0.9; // units from the middle of a stone to its side
const LARGEST = 6.4;

// (a stone near the line ahead moves aside as it comes, and a far one grows from nothing, so none flickers. The same for
// WebGPU is in gpu/programs-fieldrocks.js: change both together)
const VERT = `
  attribute vec4 spot, turn; uniform float time; varying vec3 vP, vN, vWorldPos;
  void main() {
    vec3 u = normalize(turn.xyz); float a = turn.w * 6.2832 + time * (0.05 + 0.25 * fract(turn.w * 7.3)), c = cos(a), s = sin(a);
    float away = distance(spot.xyz, cameraPosition);
    vec3 q = position * (1.0 + 0.35 * turn.xyz) * (0.8 + 0.22 * sin(position.x * 2.6 + turn.x * 9.0) +
      0.2 * sin(position.y * 3.4 + turn.y * 9.0) + 0.14 * sin(position.z * 5.0 + turn.z * 9.0));
    vP = q; vN = position * c + cross(u, position) * s + u * dot(u, position) * (1.0 - c);
    q = q * c + cross(u, q) * s + u * dot(u, q) * (1.0 - c);
    vec3 ahead = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]), to = spot.xyz - cameraPosition;
    float along = dot(to, ahead); vec3 side = to - ahead * along; float off = max(length(side), 1e-3), clear = spot.w + 11.0;
    float near = smoothstep(-60.0, 0.0, along) * (1.0 - smoothstep(60.0, 420.0, along));
    vec3 where = spot.xyz + side / off * (sqrt(off * off + clear * clear * near) - off);
    q = where + q * spot.w * smoothstep(0.0003, 0.0009, spot.w / away);
    vWorldPos = q; gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0);
  }`;
const FRAG = `
  uniform sampler2D map; uniform vec3 sunDir, sunColor, fillDir, fillColor, fillDir2, fillColor2, ambient;
  varying vec3 vP, vN, vWorldPos;
  void main() {
    vec3 w = abs(vP); vec2 uv = (w.z > max(w.x, w.y) ? vP.xy : w.x > w.y ? vP.yz : vP.xz) * 0.23 + 0.37;
    vec3 rock = texture2D(map, uv).rgb, n = normalize(normalize(vN) + (rock.g - 0.35) * vec3(0.7, -0.6, 0.5));
    vec3 light = ambient + sunColor * max(dot(n, sunDir), 0.0) * 1.1 + fillColor * max(dot(n, fillDir), 0.0) * 0.5 +
      fillColor2 * max(dot(n, fillDir2), 0.0) * 0.5;
    gl_FragColor = vec4(rock * light, 1.0);
  }`;
const LIGHTS = ['sunDir', 'sunColor', 'fillDir', 'fillColor', 'fillDir2', 'fillColor2', 'ambient'];

const rockMaterial = map =>
  new THREE.ShaderMaterial({
    name: 'fieldRocks',
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { map: { value: map }, time: { value: 0 }, ...Object.fromEntries(LIGHTS.map(name => [name, lighting[name]])) }
  });

const stone = new THREE.IcosahedronGeometry(1, 1);
const scrap = new THREE.BoxGeometry(1.7, 0.95, 0.13, 4, 2, 1);

// The same numbers for every player.
function numbersFrom(seed) {
  let last = seed;
  return () => (last = (last * 48271) % 2147483647) / 2147483647;
}

// Whether a unit of the map is a field of rocks or of wreckage.
const isRocks = ({ type }) => type.bool('Is_Asteroid_Field') || /ASTEROID|JUNK/i.test(type.name);

export class FieldRocks {
  // scene: of the battle; rules: { small, isSteady } of the row
  static async create(renderer, rules) {
    if (renderer.gpu) await import('../gpu/programs-fieldrocks.js');
    return new FieldRocks(renderer.scene, rules);
  }

  constructor(scene, { small, isSteady }) {
    Object.assign(this, { scene, isSteady });
    this.each = Math.round((EACH[gfx.texMip | 0] || EACH[EACH.length - 1]) * small);
    this.sets = new Map(); // by the picture of the rock
    this.turning = [];
    this.fields = []; // which stones belong to which unit
  }

  // A unit of the map: its cards become stones, and its large rocks turn on.
  add(unit) {
    if (!isRocks(unit) || !unit.obj) return;
    if (this.isSteady) this.turning.push(unit);
    let map = null;
    unit.obj.traverse(({ isMesh, material }) => (map ||= (isMesh && !material.transparent && material.uniforms?.map?.value) || null));
    if (!map || !this.each) return;
    unit.pendingProxies = unit.pendingProxies.filter(effect => {
      if (!CARDS.test(effect.name)) return true;
      this.fill(unit, effect, map);
      return false;
    });
  }

  fill(unit, { name, local }, map) {
    if (!this.sets.has(map)) this.sets.set(map, this.newSet(map, WRECKAGE.test(name) ? scrap : stone));
    const set = this.sets.get(map),
      size = unit.visualRadius || 500,
      cos = Math.cos(unit.heading || 0),
      sin = Math.sin(unit.heading || 0),
      middle = [unit.x + cos * local.x - sin * local.y, unit.y + sin * local.x + cos * local.y, (unit.z || 0) + local.z],
      next = numbersFrom(1 + ((unit.id * 7919 + Math.round(Math.abs(local.x * 31 + local.y * 17 + local.z))) % 2147483000));
    const first = set.count;
    for (let i = 0; i < this.each && set.count < MOST; i++) {
      const at = set.count++ * 4,
        place = middle.map((from, k) => from + (next() + next() + next() - 1.5) * size * SPREAD[k]);
      set.spot.array.set([...place, SMALLEST + (LARGEST - SMALLEST) * next() ** 4], at);
      set.turn.array.set([next() * 2 - 1, next() * 2 - 1, next() * 2 - 1, next()], at);
    }
    this.fields.push({ unit, set, first, end: set.count, isShown: true });
    set.mesh.geometry.instanceCount = set.count;
    set.spot.needsUpdate = set.turn.needsUpdate = true;
  }

  newSet(map, shape) {
    const geometry = new THREE.InstancedBufferGeometry(),
      four = name => {
        const numbers = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
        geometry.setAttribute(name, numbers);
        return numbers;
      };
    geometry.setAttribute('position', shape.attributes.position);
    if (shape.index) geometry.setIndex(shape.index);
    const set = { spot: four('spot'), turn: four('turn'), count: 0, mesh: new THREE.Mesh(geometry, rockMaterial(map)) };
    set.mesh.frustumCulled = false;
    this.scene.add(set.mesh);
    return set;
  }

  // The stones of a field that is gone or not drawn are not drawn either: their size is negative, which the shaders draw as
  // nothing.
  show(field, isShown) {
    const { set, first, end } = field;
    field.isShown = isShown;
    for (let at = first * 4 + 3; at < end * 4; at += 4) set.spot.array[at] *= -1;
    set.spot.needsUpdate = true;
  }

  frame(time) {
    for (const field of this.fields) {
      const isShown = !field.unit.dead && field.unit.obj.visible;
      if (isShown !== field.isShown) this.show(field, isShown);
    }
    if (this.turning.length) this.turning = this.turning.filter(({ dead, anim }) => !dead && !(anim && turnOn(anim)));
    for (const { mesh } of this.sets.values()) {
      mesh.material.uniforms.time.value = time % 3600;
      mesh.material.uniformsNeedUpdate = true;
    }
  }

  dispose() {
    for (const { mesh } of this.sets.values()) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.sets.clear();
    this.fields = [];
  }
}
