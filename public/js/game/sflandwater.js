// The water of a Starfighter battle over a land map (sflandview.js), flown low over and seen from close by: it mirrors
// strongly across its surface and little straight down, where its bed shows and goes dark with depth; the sun glitters on
// it; small ripples run over its waves; and what it mirrors is drawn at the screen's own size every frame, craft too. The
// sheet itself, and the map's colours and waves for it, are the land game's (terrain.js buildWater). Lava, ice, and water
// a mod draws with its own effect stay as they are.
import * as THREE from 'three';
import { loadTexture } from '../dds.js';
import { lighting } from '../model.js';
import { SF_PREFS } from './sfprefs.js';

// How far from the eye, and how high over the water, a craft is mirrored (units).
const CRAFT_FAR = 1500,
  CRAFT_HIGH = 500;
// How deep it is where it is all there: its edge fades out over this, and no more of it.
const EDGE = 5;

// (gpu/programs-sf.js has their twins for WebGPU: change both together)
const VERT = `
  attribute float depth;
  uniform mat4 mirror;
  varying vec3 vWorld; varying vec4 vMirror; varying float vDepth;
  void main() { vWorld = position; vDepth = depth; vMirror = mirror * vec4(position, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const COMMON = `
  uniform vec3 fogTint; uniform vec2 fogRange, shore;
  varying vec3 vWorld; varying vec4 vMirror; varying float vDepth;
  float cover() {
    float haze = fogRange.y > 0.0 ? clamp((fogRange.y - distance(cameraPosition, vWorld)) / max(1.0, fogRange.y - fogRange.x), 0.0, 1.0) : 1.0;
    return smoothstep(0.0, 1.0, vDepth * shore.y) * haze;
  }
  float mirrored(float c) { float k = 1.0 - c; return 0.32 + 0.64 * k * k * k; }
  float deep() { return 1.0 - exp(-max(vDepth, 0.0) * shore.x * 1.3); }`;
// what is under it: tinted, and darker the deeper it is
const BED = `
  uniform vec3 tint;
  ${COMMON}
  void main() {
    float a = cover(), c = clamp(normalize(cameraPosition - vWorld).z, 0.0, 1.0);
    gl_FragColor = vec4(mix(vec3(1.0), mix(vec3(1.0), tint, 0.4 + 0.6 * deep()) * (1.0 - 0.93 * deep()) * (1.0 - mirrored(c)), a), 1.0);
  }`;
const TOP = `
  uniform sampler2D bump, glass, own; uniform vec3 sheen, body, sunDir, sunColor; uniform vec4 wave; uniform float time, bend;
  ${COMMON}
  vec2 slide(vec4 r, float aside) { return vec2((vWorld.x * cos(r.y) + vWorld.y * sin(r.y)) / r.x + r.z * cos(r.w + aside) * time, vWorld.y * cos(r.y) / r.x + r.z * sin(r.w + aside) * time); }
  void main() {
    vec3 eye = cameraPosition - vWorld; float far = length(eye); eye /= far;
    vec4 fine = vec4(wave.x * 0.21, wave.y + 0.9, wave.z * 2.3, wave.w + 0.5);
    vec2 d = (texture2D(bump, slide(wave, -0.7853982)).xy - 0.5) * 2.0 + (texture2D(bump, slide(wave, 0.7853982)).xy - 0.5) * 2.0;
    vec2 f = (texture2D(bump, slide(fine, -1.1)).xy - 0.5) * 2.0 + (texture2D(bump, slide(fine, 0.8)).xy - 0.5) * 2.0;
    f *= 1.0 / (1.0 + far * far / 810000.0);
    vec3 n = normalize(vec3(d * 0.09 + f * 0.13, 1.0));
    float F = mirrored(clamp(dot(n, eye), 0.0, 1.0));
    vec3 r = texture2D(glass, clamp((vMirror.xy + (d + f * 0.7) * bend) / vMirror.w, 0.002, 0.998)).rgb;
    float h = max(dot(n, normalize(eye + sunDir)), 0.0);
    // (the sun is not on the water where a hill it mirrors stands before it)
    float open = smoothstep(0.12, 0.45, dot(r, vec3(0.333)));
    vec3 glare = sunColor * (pow(h, 900.0) * 2.2 + pow(h, 120.0) * 0.16) * open;
    gl_FragColor = vec4((r * sheen * F + body * texture2D(own, slide(vec4(wave.x * 6.0, wave.yzw), 0.0)).rgb * deep() * (1.0 - F) + glare) * cover(), 1.0);
  }`;

// The scene mirrored in the water at height `level`, for a camera over it.
class Mirror {
  constructor(level) {
    this.level = level;
    // (with a depth picture of its own, or WebGPU draws it with its depth turned about, which leaves out the near plane laid
    // along the water below: the lake's bed was mirrored too, in dark bands and slivers)
    this.target = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, depthTexture: new THREE.DepthTexture(4, 4) });
    this.target.texture.minFilter = this.target.texture.magFilter = THREE.LinearFilter;
    this.target.texture.colorSpace = THREE.NoColorSpace;
    this.eye = new THREE.PerspectiveCamera();
    this.matrix = new THREE.Matrix4();
  }

  draw(renderer, camera, half, skyFar, draw) {
    const { eye, level, target } = this,
      p = eye.projectionMatrix;
    renderer.getDrawingBufferSize(_size);
    const w = Math.max(4, half ? _size.x >> 1 : _size.x),
      h = Math.max(4, half ? _size.y >> 1 : _size.y);
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    // the camera's place, way and up, turned over in the water
    _at.setFromMatrixPosition(camera.matrixWorld);
    _look.set(0, 0, -1).transformDirection(camera.matrixWorld).add(_at);
    eye.up.set(0, 1, 0).transformDirection(camera.matrixWorld);
    eye.up.z *= -1;
    eye.position.set(_at.x, _at.y, 2 * level - _at.z);
    eye.lookAt(_look.x, _look.y, 2 * level - _look.z);
    eye.far = camera.far;
    eye.updateMatrixWorld();
    p.copy(camera.projectionMatrix);
    // (the sky's dome can stand further off than the camera sees)
    const sky = (eye.userData.plain ??= new THREE.Matrix4()).copy(p),
      s = sky.elements,
      far = Math.max(camera.far, skyFar + _at.length()),
      close = s[14] / (s[10] - 1);
    s[10] = -(far + close) / (far - close);
    s[14] = (-2 * far * close) / (far - close);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(p).multiply(eye.matrixWorldInverse);
    // (its near plane laid along the water, so nothing under it is drawn)
    _plane.setFromNormalAndCoplanarPoint(_up, _at.set(0, 0, level)).applyMatrix4(eye.matrixWorldInverse);
    const e = p.elements;
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    _q.set((Math.sign(_clip.x) + e[8]) / e[0], (Math.sign(_clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    _clip.multiplyScalar(2 / _clip.dot(_q));
    e[2] = _clip.x;
    e[6] = _clip.y;
    // (no lower than the water)
    e[10] = _clip.z + 1 + 0.00002;
    e[14] = _clip.w;
    eye.projectionMatrixInverse.copy(p).invert();
    const was = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    draw(eye);
    renderer.setRenderTarget(was);
  }
}

const _size = new THREE.Vector2(),
  _at = new THREE.Vector3(),
  _look = new THREE.Vector3(),
  _up = new THREE.Vector3(0, 0, 1),
  _plane = new THREE.Plane(),
  _clip = new THREE.Vector4(),
  _q = new THREE.Vector4(),
  _pv = new THREE.Matrix4(),
  _frustum = new THREE.Frustum(),
  _box = new THREE.Box3();

// The water sheet cut into pieces, so what is out of sight is neither drawn nor mirrored for.
const PIECE = 2400;
function pieces(geo) {
  const P = geo.attributes.position.array,
    D = geo.attributes.depth.array,
    by = new Map();
  for (let i = 0; i < D.length; i += 6) {
    const key = `${Math.floor(P[i * 3] / PIECE)}|${Math.floor(P[i * 3 + 1] / PIECE)}`;
    let q = by.get(key);
    if (!q) by.set(key, (q = []));
    q.push(i);
  }
  return [...by.values()].map(q => {
    const pos = new Float32Array(q.length * 18),
      depth = new Float32Array(q.length * 6);
    q.forEach((i, k) => {
      pos.set(P.subarray(i * 3, i * 3 + 18), k * 18);
      depth.set(D.subarray(i, i + 6), k * 6);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('depth', new THREE.BufferAttribute(depth, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  });
}

// Our water in place of `sheet` (terrain.js buildWater's, laid over the battle's ground), or `sheet` itself where it is
// not plain water. `units`: the battle's craft now.
export function landWater(sheet, land, units) {
  const plain = sheet?.children.find(o => o.material?.uniforms?.over && o.material.uniforms.ripple);
  if (!plain) return sheet;
  const U = plain.material.uniforms,
    tint = new THREE.Vector3(...land.source.terrain.water.tint),
    // (many maps name the picture of the waves there, whose colours are slopes and no colour of water)
    named = land.source.terrain.water.textures[1],
    own = named && !/bump/i.test(named) ? named : 'w_water_fallback_blue',
    mirror = new Mirror(land.water),
    time = { value: 0 },
    light = lighting.ambient.value,
    sun = lighting.sunColor.value,
    lit = new THREE.Vector3(light.r + sun.r * 0.4, light.g + sun.g * 0.4, light.b + sun.b * 0.4),
    // (nothing at the very edge, whatever the map asks for: it would end in a line)
    shared = { time, mirror: { value: mirror.matrix }, shore: { value: new THREE.Vector2(U.shore.value.x, 1 / EDGE) }, fogTint: lighting.fogTint, fogRange: lighting.fogRange },
    make = (name, fragmentShader, uniforms, blendSrc, blendDst) =>
      new THREE.ShaderMaterial({ name, vertexShader: VERT, fragmentShader, uniforms: { ...shared, ...uniforms }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc, blendDst }),
    bed = make('sfWaterBed', BED, { tint: { value: tint } }, THREE.ZeroFactor, THREE.SrcColorFactor),
    top = make(
      'sfWaterTop',
      TOP,
      {
        bump: U.bump,
        // (the map's own picture of its water, for its colour)
        own: { value: loadTexture(/\.\w+$/.test(own) ? own : own + '.tga') },
        glass: { value: mirror.target.texture },
        // (what it mirrors keeps its own colours, but for a little of the water's)
        sheen: { value: tint.clone().lerp(new THREE.Vector3(1, 1, 1), 0.65) },
        // (its own colour, deep down, as the light has it)
        body: { value: tint.clone().multiply(lit).multiplyScalar(0.85) },
        sunDir: lighting.sunDir,
        sunColor: lighting.sunColor,
        wave: U.ripple,
        bend: { value: U.bend.value * 200 }
      },
      THREE.OneFactor,
      THREE.OneFactor
    ),
    group = new THREE.Group();
  for (const g of pieces(plain.geometry))
    [bed, top].forEach((m, k) => {
      const o = new THREE.Mesh(g, m);
      o.renderOrder = 1 + k * 0.1;
      o.matrixAutoUpdate = false;
      group.add(o);
    });
  sheet.traverse(o => o.geometry?.dispose());
  let turn = 0;
  group.userData.tick = dt => (time.value = (time.value + dt) % 36000);
  // `draw(eye, craft)`: draws the scene, and those craft, for the mirrored camera
  group.userData.mirror = (renderer, camera, skyFar, draw) => {
    if (camera.matrixWorld.elements[14] <= land.water) return;
    _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if (!group.children.some(o => _frustum.intersectsBox(_box.copy(o.geometry.boundingBox)))) {
      turn = 0;
      return;
    }
    const full = SF_PREFS.water > 0;
    if (!full && turn++ & 1) return;
    const e = camera.matrixWorld.elements,
      craft = full ? units().filter(u => u.isFighter && !u.dead && u.obj && u.z < land.water + CRAFT_HIGH && Math.hypot(u.x - e[12], u.y - e[13]) < CRAFT_FAR) : [];
    group.visible = false;
    mirror.draw(renderer, camera, !full, skyFar, eye => draw(eye, craft));
    group.visible = true;
  };
  group.userData.dispose = () => mirror.target.dispose();
  return group;
}
