// Vapor off the wing tips of craft in a battle over land, from <Wing_Vapor> of <Battle_Effects> (battleeffects.js): in hard
// turns, dives and a boost, for a moment. Drawn by each page for itself, in one batch with one entry for each piece of a
// trail (flighteffects.js asks for it). Its WebGPU twin is wingVapor in gpu/programs-space.js.
import * as THREE from 'three';
import { lighting } from '../model.js';
import { clamp, easedBetween } from './groundshape.js';

const MOST = { craft: 14, pieces: 1200 }; // drawn at once
const FAR = 1500; // units from the eye
const EVERY = 0.045; // seconds a piece takes to be flown
const WIDE = { first: 0.04, more: 0.075 }; // half its width, in sizes of the craft, and what it gains until it is gone
const TURNS = [0.58, 1]; // it begins at this share of the hardest turn a craft can fly, and is whole at the second
const DIVES = [0.45, 0.9]; // the same for the steepness of a dive
const BOOST = 0.55; // how much of it a boost gives
const COMES = 0.1; // seconds it takes to come, and to go
const GOES = 0.25;
const SIZE = { least: 5, most: 24 };

const between = (one, other) => Math.atan2(Math.sin(one - other), Math.cos(one - other));

const FIELDS = ['from', 'to', 'fromWay', 'toWay', 'look'];
// from and to: the ends of a piece and half its width there. fromWay and toWay: the way the trail runs there, and how thick it
// is. look: how far along the trail the ends are, in widths, and a number of its own.
const VERTEX = `attribute vec4 from; attribute vec4 to; attribute vec4 fromWay; attribute vec4 toWay; attribute vec4 look;
  varying vec4 vPlace;
  void main() {
    float y = position.y;
    vec4 at = mix(from, to, y), run = mix(fromWay, toWay, y);
    vec3 p = (viewMatrix * vec4(at.xyz, 1.0)).xyz, way = (viewMatrix * vec4(run.xyz, 0.0)).xyz;
    float far = max(length(p), 1e-3), wide = max(at.w, far * 0.0008);
    vec3 side = cross(way, p / far); float l = length(side);
    side = l > 1e-4 ? side / l : vec3(1.0, 0.0, 0.0);
    // (none right before the eye, nor seen from its end, where it would lie folded over itself)
    float seen = smoothstep(1.5, 9.0, far / (1.0 + at.w)) * smoothstep(0.03, 0.2, l) * mix(0.35, 1.0, at.w / wide);
    vPlace = vec4(position.x, mix(look.x, look.y, y), run.w * seen, look.z);
    gl_Position = projectionMatrix * vec4(p + side * position.x * wide, 1.0); }`;
const FRAGMENT = `uniform vec3 tint; varying vec4 vPlace;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float wisp(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
  void main() {
    float x = vPlace.x, g = max(0.0, 1.0 - x * x), thick = vPlace.z;
    float torn = wisp(vec2(vPlace.y * 0.5 + vPlace.w, x * 1.3)) * 0.65 + wisp(vec2(vPlace.y * 1.3 + vPlace.w, x * 2.7 + 5.0)) * 0.35;
    float a = g * smoothstep(1.0 - thick, 1.75 - thick, torn + g * 0.45) * min(1.0, thick * 1.6);
    gl_FragColor = vec4(tint * (0.8 + 0.3 * torn), a); }`;

export class WingVapor {
  // look: { seconds, color }; tipsOf: the two wing tips of a unit in its own frame
  constructor(renderer, look, tipsOf) {
    Object.assign(this, { renderer, look, tipsOf });
    this.now = 0;
    this.trails = new Map();
    const geometry = (this.geometry = new THREE.InstancedBufferGeometry());
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.fields = FIELDS.map(name => {
      const field = new THREE.InstancedBufferAttribute(new Float32Array(MOST.pieces * 4), 4).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, field);
      return field;
    });
    geometry.instanceCount = 0;
    this.tint = new THREE.Color(1, 1, 1);
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        name: 'wingVapor',
        uniforms: { tint: { value: this.tint } },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    renderer.scene.add(this.mesh);
  }

  // place: gives a place of a unit's own frame as it is in the world. boosting: the craft of this page's player in a boost, or null.
  step(units, seconds, place, boosting = null) {
    const eye = this.renderer.camera.position;
    this.count = 0;
    this.now += seconds;
    if (seconds > 0) for (const unit of this.nearest(units, eye)) this.follow(unit, seconds, place(unit), unit === boosting);
    const { ambient, sunColor } = lighting,
      light = part => Math.min(1, 0.35 + 0.65 * (ambient.value[part] + sunColor.value[part] * 0.55));
    this.tint.setRGB(...['r', 'g', 'b'].map((part, i) => this.look.color[i] * light(part)));
    for (const [unit, trail] of this.trails) {
      while (trail.points.length && this.now - trail.points[0].time > this.look.seconds) trail.points.shift();
      if (trail.points.length) this.draw(unit, trail, place(unit));
      else if (this.now - trail.seen > 1) this.trails.delete(unit);
    }
    this.finish();
  }

  nearest(units, eye) {
    const near = [];
    for (const unit of units) {
      if (!unit.isFighter || unit.dead || unit.hyper || !unit.obj?.visible) continue;
      const away = Math.hypot(unit.x - eye.x, unit.y - eye.y, (unit.z || 0) - eye.z);
      if (away < FAR) near.push({ unit, away });
    }
    return near
      .sort((one, other) => one.away - other.away)
      .slice(0, MOST.craft)
      .map(({ unit }) => unit);
  }

  // How much vapor a craft draws now, 0 to 1, and the piece that begins there.
  follow(unit, seconds, at, isBoosting) {
    const pitch = unit.pitch || 0;
    let trail = this.trails.get(unit);
    if (!trail) this.trails.set(unit, (trail = { points: [], thick: 0, turning: 0, heading: unit.heading, pitch }));
    const turned = Math.hypot(between(unit.heading, trail.heading) * Math.cos(pitch), pitch - trail.pitch) / seconds,
      pace = (unit.speed || 0) / Math.max(1, unit.maxSpeed || 1);
    trail.turning += (clamp(turned / Math.max(0.1, unit.turnRate || 1), 0, 1.5) - trail.turning) * (1 - Math.exp(-seconds / 0.12));
    Object.assign(trail, { heading: unit.heading, pitch, seen: this.now });
    const wanted = Math.max(
      easedBetween(...TURNS, trail.turning) * easedBetween(0.35, 0.8, pace),
      0.8 * easedBetween(...DIVES, -Math.sin(pitch)) * easedBetween(0.7, 1.1, pace),
      isBoosting ? BOOST : 0
    );
    trail.thick += (wanted - trail.thick) * (1 - Math.exp(-seconds / (wanted > trail.thick ? COMES : GOES)));
    const last = trail.points.at(-1),
      thick = trail.thick > 0.03 ? trail.thick : 0;
    if ((thick || last?.thick) && (!last || this.now - last.time >= EVERY))
      trail.points.push({ time: this.now, thick, tips: this.tipsNow(unit, at) });
  }

  tipsNow(unit, at) {
    return this.tipsOf(unit).map(({ x, y, z }) => ({ ...at(x, y, z) }));
  }

  draw(unit, { points, thick }, at) {
    const size = clamp(unit.visualRadius || 8, SIZE.least, SIZE.most),
      isGoing = points.at(-1).thick && !unit.dead && unit.obj?.visible,
      all = isGoing ? [...points, { time: this.now, thick, tips: this.tipsNow(unit, at) }] : points;
    for (let tip = 0; tip < 2; tip++) {
      const ends = all.map((point, i) => {
        const age = clamp((this.now - point.time) / this.look.seconds),
          { x, y, z } = point.tips[tip],
          before = all[Math.max(0, i - 1)].tips[tip],
          after = all[Math.min(all.length - 1, i + 1)].tips[tip],
          long = Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z) || 1;
        return {
          x,
          y,
          z,
          wide: size * (WIDE.first + WIDE.more * age),
          thick: 0.9 * point.thick * (1 - age) ** 1.4 * clamp((6 * i) / all.length),
          way: [(after.x - before.x) / long, (after.y - before.y) / long, (after.z - before.z) / long]
        };
      });
      // (counted by time, so that the wisps stand still as the old end goes)
      const along = i => (all[i].time * (unit.maxSpeed || 100)) / size;
      for (let i = 1; i < ends.length; i++)
        this.put(ends[i - 1], ends[i], along(i - 1) % 1000, (along(i - 1) % 1000) + along(i) - along(i - 1), (unit.id % 50) * 7 + tip * 3);
    }
  }

  put(one, other, start, end, seed) {
    if (this.count >= MOST.pieces || (one.thick < 0.004 && other.thick < 0.004)) return;
    const [froms, tos, fromWays, toWays, looks] = this.fields,
      i = this.count++;
    froms.setXYZW(i, one.x, one.y, one.z, one.wide);
    tos.setXYZW(i, other.x, other.y, other.z, other.wide);
    fromWays.setXYZW(i, ...one.way, one.thick);
    toWays.setXYZW(i, ...other.way, other.thick);
    looks.setXYZW(i, start, end, seed, 0);
  }

  finish() {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const field of this.count ? this.fields : []) {
      field.clearUpdateRanges();
      field.addUpdateRange(0, this.count * 4);
      field.needsUpdate = true;
    }
  }

  dispose() {
    this.renderer.scene.remove(this.mesh);
    this.geometry.dispose();
    this.mesh.material.dispose();
  }
}

// The tips of the wings from the points of a hull ({ x, y, z }, y to the left): its widest on one side and just across from it
// on the other. (Craft with two tips a side would else trail from the top one here and the bottom one there.)
export function tipsAmong(points) {
  let [left] = points,
    right = left;
  for (const point of points) {
    if (point.y > left.y) left = point;
    if (point.y < right.y) right = point;
  }
  return Math.abs(left.y + right.y) < 0.05 * (left.y - right.y) ? [left, { ...left, y: -left.y }] : [left, right];
}
