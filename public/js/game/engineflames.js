// The engines of all craft and ships, from <Engine_Flames> of <Battle_Effects> (battleeffects.js): light in each nozzle, a
// glow about it and a flame behind it, as bright and as long as the engine works. Drawn by each page for itself, in one
// batch with one entry for each nozzle (flighteffects.js asks for it). Its WebGPU twin is engineFlames in gpu/programs-space.js.
import * as THREE from 'three';
import { clamp } from './groundshape.js';

const MOST = 3000; // nozzles drawn at once
const FAR = { one: 2, each: 3.5 }; // a nozzle this many pixels wide or less is one light for the whole craft, and each its own from there
const FOLLOWS = { craft: 0.12, ship: 0.75, boost: 0.08 }; // seconds the light takes to follow the engine
const OPENS_UP = 0.8; // how much of its light an engine shows before its craft is fast
const OWN_BOOST = 0.48; // the share of the boost seen on the pilot's own craft, from right behind
const SHIP = 0.25; // how long flames of ships are beside those of craft
const NOZZLE = { craft: 0.16, ship: 0.11 }; // half the width of a nozzle, as a share of the hull's radius and by how many there are
const BEHIND = 12; // a craft this many of its radii behind the camera has no flame that reaches into view
const FORGETS = 0.5; // seconds out of view after which an engine is as hard at work as its craft is fast
const COUGHS_BELOW = 0.35; // hull below which an engine sputters

const FIELDS = ['at', 'back', 'side', 'tint', 'look'];

// A corner is (x, y, part): the light in the nozzle, the glow, the flame. at: the nozzle and half its width. back: the way its
// flame goes and how far. side: across it and half its height. tint: its colour and strength. look: heat, a number of its own, the
// width of the glow, and 1 for a ship.
const VERTEX = `uniform float time; uniform float pixel;
  attribute vec4 at; attribute vec4 back; attribute vec4 side; attribute vec4 tint; attribute vec4 look;
  varying vec4 vPlace; varying vec4 vTint; varying vec3 vLook;
  // (not abs: Direct3D's compiler fails on it here)
  float size(float v) { return sqrt(v * v + 1e-12); }
  void main() {
    vec3 A = (viewMatrix * vec4(at.xyz, 1.0)).xyz, B = (viewMatrix * vec4(back.xyz, 0.0)).xyz, S = (viewMatrix * vec4(side.xyz, 0.0)).xyz, U = cross(S, B), p;
    float far = max(length(A), 1e-3), w = at.w, h = side.w, small = min(w, h), part = position.z, strength;
    vec3 E = -A / far; vec2 q = position.xy;
    float face = dot(E, B), slot = step(1.8, max(w / h, h / w)), broad = 0.0;
    if (part < 0.5) {
      p = A + S * q.x * w + U * q.y * h + B * small * 0.08;
      strength = smoothstep(0.02, 0.3, face);
    } else if (part < 1.5) {
      vec3 X = S - E * dot(S, E); float l = length(X);
      X = l > 0.05 ? X / l : normalize(U - E * dot(U, E));
      vec3 Y = cross(E, X);
      float wide = max(small, max(size(dot(S, X)) * w, size(dot(U, X)) * h)), tall = max(small, max(size(dot(S, Y)) * w, size(dot(U, Y)) * h));
      p = (A + B * small * 0.5 + (X * q.x * wide + Y * q.y * tall) * look.z) * max(0.3, 1.0 - small * 1.2 / far);
      strength = smoothstep(-0.35, 0.7, face);
    } else {
      vec3 across = cross(B, E); float l = length(across), y = q.y * 0.5 + 0.5;
      across /= max(l, 1e-4);
      p = A + B * (y * (back.w + 0.3 * small) - 0.3 * small) + across * q.x * length(vec2(dot(S, across) * w, dot(U, across) * h));
      strength = smoothstep(0.04, 0.32, l) * smoothstep(0.05, 0.6, back.w / small);
      // (the flame of a wide nozzle is a flat sheet, so a card turned to the eye is only right from its broad side)
      float level = size(dot(S, across)), up = size(dot(U, across));
      broad = slot * step(w > h ? up : level, w > h ? level : up);
      strength *= mix(1.0, smoothstep(0.35, 0.7, l) * smoothstep(0.8, 0.96, max(level, up)), slot);
    }
    strength *= 1.0 + 0.08 * (1.0 - look.w) * (0.6 * sin(time * 47.0 + look.y) + 0.4 * sin(time * 69.0 + look.y * 2.3));
    vPlace = vec4(q, part, part > 1.5 ? broad : 2.0 * small / (far * pixel));
    vTint = vec4(tint.rgb, tint.a * strength); vLook = vec3(look.x, w / h, look.y);
    gl_Position = projectionMatrix * vec4(p, 1.0); }`;
const FRAGMENT = `uniform float time; varying vec4 vPlace; varying vec4 vTint; varying vec3 vLook;
  void main() {
    vec3 t = vTint.rgb, c; float x = vPlace.x, y = vPlace.y, r = vLook.y, slot = step(1.8, max(r, 1.0 / r));
    vec3 hot = mix(t, vec3(1.0), mix(0.25 + 0.7 * vLook.x, 0.1 + 0.4 * vLook.x, slot));
    if (vPlace.z < 0.5) {
      float d = mix(length(vPlace.xy), pow(x * x * x * x + y * y * y * y, 0.25), slot);
      float across = slot > 0.5 ? (r > 1.0 ? y : x) : d, core = exp(-across * across * mix(9.0, 3.4, vLook.x));
      // rings and blades in the nozzle, seen from close by
      float rings = 0.5 + 0.5 * cos(d * 21.0 - time * 0.7 + vLook.z), blades = 0.5 + 0.5 * cos(atan(y, x) * 12.0 + vLook.z), ribs = 0.5 + 0.5 * cos((r > 1.0 ? x * r : y / r) * 7.0);
      float made = mix(mix(0.55 + 0.45 * rings, 1.0, 0.45 * blades), 0.72 + 0.28 * ribs, slot);
      c = (t * mix(0.5 + 0.35 * core, 0.45, slot) + hot * core * mix(0.95, 0.5, slot)) * (1.0 - smoothstep(0.8, 1.0, d)) * mix(1.0, made, smoothstep(36.0, 130.0, vPlace.w) * (1.0 - 0.75 * core));
    } else if (vPlace.z < 1.5) {
      float d = length(vPlace.xy), g = max(0.0, 1.0 - d);
      c = (t * g * g * 0.62 + hot * exp(-d * d * 16.0) * 0.3) * mix(1.0, 0.5, slot);
    } else {
      float k = clamp(y * 0.5 + 0.5, 0.0, 1.0), s = 1.0 - k, n = x / mix(1.0, 0.28, pow(k, 0.8)), edge = 1.0 - smoothstep(0.64, 1.0, x * x);
      c = (t * mix(exp(-n * n * 4.0), 0.7, vPlace.w) * edge * 0.8 + hot * mix(exp(-n * n * 15.0), 0.3 * edge, vPlace.w) * s * s * 0.85) * pow(s, 1.35) * smoothstep(0.0, 0.1, k);
    }
    gl_FragColor = vec4(c * vTint.a, 1.0); }`;

export class EngineFlames {
  constructor(renderer) {
    this.renderer = renderer;
    this.units = new WeakMap();
    this.count = 0;
    this.now = 0;
    this.view = new THREE.Vector3();
    const geometry = new THREE.InstancedBufferGeometry(),
      corners = [],
      index = [];
    for (let part = 0; part < 3; part++) {
      index.push(...[0, 1, 2, 0, 2, 3].map(corner => corner + corners.length / 3));
      corners.push(-1, -1, part, 1, -1, part, 1, 1, part, -1, 1, part);
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners), 3));
    geometry.setIndex(index);
    this.fields = FIELDS.map(name => {
      const field = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, field);
      return field;
    });
    geometry.instanceCount = 0;
    this.uniforms = { time: { value: 0 }, pixel: { value: 0.001 } };
    const material = new THREE.ShaderMaterial({
      name: 'engineFlames',
      uniforms: this.uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5; // with the glowing particles (particles.js), after smoke
    renderer.scene.add(this.mesh);
  }

  begin(seconds) {
    const { camera, height } = this.renderer;
    this.count = 0;
    this.seconds = seconds;
    this.now += seconds;
    this.eye = camera.position;
    this.view = camera.getWorldDirection(this.view);
    this.uniforms.time.value = (this.uniforms.time.value + seconds) % 1000;
    this.uniforms.pixel.value = 2 / Math.max(1e-6, camera.projectionMatrix.elements[5] * Math.max(1, height || window.innerHeight));
  }

  isBehind({ x, y, z, visualRadius }) {
    const { eye, view } = this;
    return (x - eye.x) * view.x + (y - eye.y) * view.y + ((z || 0) - eye.z) * view.z < -BEHIND * (visualRadius || 10);
  }

  // How hard the engines of a unit work, 0 to 1, and its boost. `asked` holds { throttle, boost } of the pilot's own craft.
  workOf(unit, asked) {
    const pace = Math.max(0, unit.speed || 0) / Math.max(1, unit.maxSpeed || 1),
      { seconds } = this;
    let work = this.units.get(unit);
    if (!work || this.now - work.at > FORGETS) this.units.set(unit, (work = { pace, gain: 0, thrust: clamp(pace), boost: 0 }));
    work.at = this.now;
    if (!(seconds > 0)) return work;
    // (it burns before the craft is fast, and goes out before it is slow)
    work.gain += (clamp((pace - work.pace) / seconds, -2, 2) - work.gain) * Math.min(1, seconds * 10);
    work.pace = pace;
    const wanted = asked ? Math.max(asked.throttle, clamp(pace - 1)) : clamp(pace + clamp(work.gain * OPENS_UP, -0.5, 0.5)),
      boost = asked ? asked.boost * OWN_BOOST : unit.isFighter ? clamp((pace - 1.05) * 2.5) : 0,
      ease = time => 1 - Math.exp(-seconds / time);
    work.thrust += (wanted - work.thrust) * ease(unit.isFighter ? FOLLOWS.craft : FOLLOWS.ship);
    work.boost += (boost - work.boost) * ease(FOLLOWS.boost);
    return work;
  }

  // Draws the engines of a unit that burn now, of `count` it has. `place` gives a place of its own frame as it is in
  // the world, `isStunned` that ion holds it.
  draw(unit, nozzles, look, place, asked, isStunned, count = nozzles.length) {
    const { thrust, boost } = this.workOf(unit, asked),
      { isFighter } = unit,
      { eye } = this,
      time = this.uniforms.time.value,
      { x, y, z } = place(0, 0, 0),
      ahead = turned(place(1, 0, 0), x, y, z),
      left = turned(place(0, 1, 0), x, y, z),
      width = ((isFighter ? NOZZLE.craft : NOZZLE.ship) * (unit.visualRadius || 10)) / Math.sqrt(Math.max(2, count)),
      pixels = (2 * (nozzles[0].wide || width)) / (Math.max(1, Math.hypot(eye.x - x, eye.y - y, eye.z - z)) * this.uniforms.pixel.value),
      own = nozzles.length > 1 ? clamp((pixels - FAR.one) / (FAR.each - FAR.one)) : 1,
      beat = Math.sin(time * 23 + (unit.id % 97)) * Math.sin(time * 9.1 + (unit.id % 31)),
      isHurt = isFighter && unit.health < unit.maxHealth * COUGHS_BELOW && beat > 0.45;
    const strength =
        (look.idle + (1 - look.idle) * thrust ** 1.25 + 0.7 * boost) *
        (unit.cloaked ? 0.3 : 1) *
        (isHurt ? 0.45 : 1) *
        (isStunned ? (beat > 0.1 ? 0.5 : 0.08) : 1),
      long = (look.length * thrust ** 1.15 * (1 - boost) + look.boost * boost) * (isFighter ? 1 : SHIP),
      heat = clamp(0.55 * thrust + 0.45 * boost),
      grown = 0.8 + 0.2 * thrust + 0.06 * boost,
      glow = look.glow * (1 + look.boostGlow * boost);
    const put = (at, wide, tall, share, reach, seed) =>
      this.put(at, wide * grown, ahead, reach, left, tall * grown, look.color, strength * share, heat, seed, glow, isFighter ? 0 : 1);
    if (own < 1) {
      const middle = key => nozzles.reduce((sum, nozzle) => sum + nozzle[key], 0) / nozzles.length,
        wide = Math.max(width * Math.sqrt(nozzles.length), width * (2.2 / Math.max(0.01, pixels)));
      put(place(middle('x'), middle('y'), middle('z')), wide, wide, 1 - own, 0, 0);
    }
    if (own > 0)
      nozzles.forEach((nozzle, i) => {
        const wide = nozzle.wide || width,
          tall = nozzle.tall || wide;
        put(place(nozzle.x, nozzle.y, nozzle.z), wide, tall, own, long * 2 * Math.min(wide, tall), i * 2.4 + (unit.id % 50));
      });
  }

  put(at, wide, ahead, long, left, tall, color, strength, heat, seed, glow, isShip) {
    if (this.count >= MOST) return;
    const [ats, backs, sides, tints, looks] = this.fields,
      i = this.count++;
    ats.setXYZW(i, at.x, at.y, at.z, wide);
    backs.setXYZW(i, -ahead.x, -ahead.y, -ahead.z, long);
    sides.setXYZW(i, left.x, left.y, left.z, tall);
    tints.setXYZW(i, color[0], color[1], color[2], strength);
    looks.setXYZW(i, heat, seed, glow, isShip);
  }

  end() {
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const field of this.count ? this.fields : []) {
      field.clearUpdateRanges();
      field.addUpdateRange(0, this.count * 4);
      field.needsUpdate = true;
    }
  }

  dispose() {
    this.renderer.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const turned = (point, x, y, z) => ({ x: point.x - x, y: point.y - y, z: point.z - z });
