// How a slipspace portal looks (ours), for a source whose ships jump that way (`slipspace` in sffactions.js): a round
// opening across the ship's way, solid from both sides, its light swirling in a ragged rim that throws off wisps and
// lightning. The ship comes out through it or goes in, and its hull ends where the portal cuts it. sfslip.js has the
// rules (where the portal stands, where the ship is, what is behind it), and everything here follows from them, so every
// page draws the same one. sfhyperfx.js calls these in place of its own drawing.
import * as THREE from 'three';
import { HYPER, LOGIC_FPS } from './sim.js';
import { slipLeft, slipOf, slipspace } from './sfslip.js';

const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const hash = k => {
  const s = Math.sin(k * 78.233) * 43758.5453;
  return s - Math.floor(s);
};
// How long (s) a portal takes to open, and to close behind the ship.
const OPENS = 0.85,
  CLOSES = 0.9;
// How much wider than the hull it is. (Its ragged edge is a tenth inside this: PORTAL.)
const ROOM = 1.32;

// The portals there are: by the jump they are for, how open each is, and whether its ship was still in it this frame.
const portals = new Map();
let world = null,
  clock = 0,
  step = 0;
// The batch its clouds are drawn in (sffx.js), given once a frame (render.js).
let clouds = null;
export const slipClouds = fx => (clouds = fx?.smoke || null);
export function beginSlip(w, dt) {
  if (w !== world) {
    world = w;
    portals.clear();
  }
  clock += dt;
  step = dt;
  for (const q of portals.values()) q.held = false;
}

function portalOf(u) {
  const h = u.hyper,
    S = slipOf(u);
  let q = portals.get(h);
  if (!q) {
    const looks = slipspace();
    q = {
      x: S.x,
      y: S.y,
      z: 0,
      fx: S.nx,
      fy: S.ny,
      r: Math.hypot(S.B, S.C) * ROOM + 1,
      look: looks[String(u.player?.factionName || '').toUpperCase()] || Object.values(looks)[0],
      small: !!u.isFighter,
      seed: hash(h.tx + h.ty * 3.7) * 100,
      open: 0,
      held: true,
      hidden: false
    };
    portals.set(h, q);
  }
  q.held = true;
  q.z = (u.z || 0) + S.dz;
  return q;
}

const CUT = -8;
// One ship's jump, once a frame: its portal, and the plane its hull is cut at (the instance tint, `cutAway` in the
// models' shaders; what is drawn outside the batches is given the same plane).
export function drawSlip(u) {
  const h = u.hyper,
    S = slipOf(u);
  if (h.shown && u.obj.scale.x !== u.scale) {
    u.obj.scale.setScalar(u.scale);
    u.obj.updateMatrix();
  }
  const g = (u.hyperGlow ||= [0, 0, 0, 0]);
  g[0] = S.nx;
  g[1] = S.ny;
  g[2] = S.x * S.nx + S.y * S.ny;
  g[3] = CUT;
  cutLoose(u);
  // It opens a moment before the ship reaches it, and shuts as soon as the ship is through.
  if (h.out || (h.f >= HYPER.show - OPENS * LOGIC_FPS && S.far - slipLeft(u, h.f, 0) < S.through)) portalOf(u);
}

// The pilot's own squadron rides the tunnel instead (chaseview.js), its craft whole. Their portals are held, unseen,
// until they are out of it, and shut behind them.
export function ownSlip(u) {
  if (!slipOf(u)) return;
  // (a plane that hides nothing, or the hull is drawn dark for the ride as in a regular battle)
  const g = (u.hyperGlow ||= [0, 0, 0, 0]);
  g[0] = g[1] = 0;
  g[2] = -1;
  g[3] = CUT;
  const q = portalOf(u);
  q.hidden = true;
  q.open = 1;
}

// The parts of a jumping ship that are drawn on their own (shields, engines, skinned parts) take the plane as their
// object tint for the time each is drawn.
const cutting = new WeakSet();
function cutLoose(u) {
  if (cutting.has(u.obj)) return;
  cutting.add(u.obj);
  const plane = new THREE.Vector4();
  cutMeshes(u.obj, plane, () => {
    const g = u.hyper && u.hyperGlow;
    if (!g || g[3] !== CUT) return false;
    plane.fromArray(g);
    return true;
  });
}
function cutMeshes(root, plane, on) {
  root.traverse(o => {
    if (!o.isMesh || !o.material?.uniforms?.tint) return;
    const before = o.onBeforeRender,
      after = o.onAfterRender;
    let was = null;
    o.onBeforeRender = function (...a) {
      before.apply(this, a);
      const U = this.material.uniforms;
      if (!U?.tint || !on()) return;
      was = U.tint.value;
      U.tint.value = plane;
      this.material.uniformsNeedUpdate = true;
    };
    o.onAfterRender = function (...a) {
      after.apply(this, a);
      if (!was) return;
      this.material.uniforms.tint.value = was;
      this.material.uniformsNeedUpdate = true;
      was = null;
    };
  });
}

// A ship destroyed halfway through leaves only the part that was: its remains (render.js deathClone) are cut the same.
export function cutRemains(u, root) {
  const S = slipOf(u);
  if (S) cutMeshes(root, new THREE.Vector4(S.nx, S.ny, S.x * S.nx + S.y * S.ny, CUT), () => true);
}

// Once a frame, after the ships: the portals, and those whose ship is through or gone closing.
export function endSlip(sp, bolts, lit, scene) {
  if (!portals.size && !batch) return;
  const B = (batch ||= new Portals());
  if (scene && B.mesh.parent !== scene) scene.add(B.mesh);
  B.n = 0;
  for (const [h, q] of portals) {
    if (q.held) q.open = Math.min(1, q.open + step / OPENS);
    else {
      q.hidden = false;
      q.open -= step / CLOSES;
      if (q.open <= 0) portals.delete(h);
    }
    if (q.hidden || q.open <= 0) continue;
    const e = clamp01(q.open),
      r = q.r * (e * e * (3 - 2 * e)) ** 0.7;
    B.add(q, r);
    trim(q, r, sp, bolts, lit);
    // (as a whole fleet arrives at once, some of the batch is kept for the battle's own smoke)
    if (clouds && clouds.count < CLOUDS) ring(q, r);
  }
  B.end();
}

const CLOUDS = 3500;
// The cloud that boils round the rim, a little before and behind the plane: it gives the portal a thickness, so it can be
// seen from the side. It keeps to the rim, clear of the swirl.
function ring(q, r) {
  const [cr, cg, cb] = q.look.rim,
    n = q.small ? 34 : 44,
    // (a craft's has fewer, so they are larger)
    fat = q.small ? 1.3 : 1,
    a = Math.min(1, q.open * 1.5);
  for (let i = 0; i < n; i++) {
    const own = hash(i * 1.37 + q.seed),
      boil = Math.sin(clock * (0.9 + 0.8 * own) + i * 2.4),
      swell = Math.sin(clock * (1.3 + own) + i * 1.1),
      turn = ((i + 0.6 * own) / n) * Math.PI * 2 - clock * 0.16,
      size = r * fat * (0.11 + 0.06 * own) * (1 + 0.25 * swell),
      d = r * (1.015 + 0.035 * boil),
      out = r * (i % 2 ? 0.13 : -0.13) * (0.55 + 0.45 * Math.sin(clock * 0.7 + i * 0.9)) + (i % 2 ? 1 : -1) * r * 0.02,
      s = Math.cos(turn) * d,
      lit = 0.55 + 0.35 * own + 0.2 * swell;
    clouds.add(q.x - q.fy * s + q.fx * out, q.y + q.fx * s + q.fy * out, q.z + Math.sin(turn) * d, size, cr * lit, cg * lit, cb * lit, (q.small ? 0.8 : 0.6) * a, i % 4, own * 6 + clock * (own - 0.5) * 0.8, 1, 0.3);
  }
}

// What the rim throws off: wisps of light round it, lightning, and its light on the hulls near it.
function trim(q, r, sp, bolts, lit) {
  const [cr, cg, cb] = q.look.rim,
    small = q.small,
    a = Math.min(1, q.open * 1.5);
  const rim = small ? 8 : 26;
  for (let i = 0; i < rim; i++) {
    const boil = Math.sin(clock * (2 + 2 * hash(i + q.seed)) + i * 1.7),
      turn = (i / rim) * Math.PI * 2 - clock * 0.25,
      d = r * (1 + 0.05 * boil),
      s = Math.cos(turn) * d;
    sp.add(q.x - q.fy * s, q.y + q.fx * s, q.z + Math.sin(turn) * d, r * (small ? 0.4 : 0.24) * (1 + 0.35 * boil), cr, cg, cb, 0.3 * a);
  }
  const beat = Math.floor(clock * 14);
  for (let i = 0; i < (small ? 1 : 6); i++) {
    if (hash(beat * 7 + i + q.seed) < 0.35) continue;
    let turn = hash(beat * 3 + i * 11 + q.seed) * Math.PI * 2,
      d = r * 0.97,
      px, py, pz;
    for (let j = 0; j < 5; j++) {
      const s = Math.cos(turn) * d,
        x = q.x - q.fy * s,
        y = q.y + q.fx * s,
        z = q.z + Math.sin(turn) * d;
      if (j) bolts.add(px, py, pz, x, y, z, r * 0.012, cr * a, cg * a, cb * a);
      px = x;
      py = y;
      pz = z;
      d += r * (0.03 + 0.08 * hash(beat + i * 5 + j));
      turn += (hash(beat * 2 + i * 3 + j * 17) - 0.5) * 0.3;
    }
  }
  // (just clear of it, on the side the ship is)
  if (lit) lit.add(q.x + q.fx * r * 0.3, q.y + q.fy * r * 0.3, q.z, Math.max(120, r * 2.4), cr, cg, cb, 1.1 * a);
}

// The portals' faces, all in one draw: solid, seen from both sides, and in the depth picture like a hull, so nothing
// behind one shows through it and what is in front is drawn over it. The WGSL twin is slipPortal in
// public/js/gpu/programs-space.js, line for line.
const PORTAL_VERT = `attribute vec4 center; attribute vec4 facing; attribute vec4 rim; attribute vec4 deep;
varying vec2 vUv; varying vec4 vRim; varying vec4 vDeep; varying vec2 vLook;
void main() {
  vUv = position.xy; vRim = rim; vDeep = deep; vLook = facing.zw;
  vec3 at = center.xyz + vec3(-facing.y, facing.x, 0.0) * position.x * center.w + vec3(0.0, 0.0, 1.0) * position.y * center.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`;
const PORTAL = `// Slipspace portal
uniform float uTime;
varying vec2 vUv; varying vec4 vRim; varying vec4 vDeep; varying vec2 vLook;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// (half a step on, or a division that rounds down leaves the last cell unlike the first, and a hard line where they meet)
float wrap(float x, float per) { return x - per * floor((x + 0.5) / per); }
float noiseP(vec2 p, float per) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float x0 = wrap(i.x, per);
  float x1 = wrap(i.x + 1.0, per);
  return mix(mix(hash(vec2(x0, i.y)), hash(vec2(x1, i.y)), f.x), mix(hash(vec2(x0, i.y + 1.0)), hash(vec2(x1, i.y + 1.0)), f.x), f.y);
}
void main() {
  float d = length(vUv);
  float turn = atan(vUv.y, vUv.x) / 6.2831853 + 0.5;
  float t = uTime + vLook.y;
  float ragged = noiseP(vec2(turn * 14.0, t * 0.9), 14.0) * 0.6 + noiseP(vec2(turn * 37.0, t * 1.7), 37.0) * 0.4;
  float edge = 0.9 + 0.1 * ragged;
  if (d > edge) discard;
  float swirl = turn + 0.35 * log(d + 0.06) - t * 0.03;
  float n1 = noiseP(vec2(swirl * 7.0, d * 2.5 - t * 0.35), 7.0);
  float n2 = noiseP(vec2(swirl * 19.0, d * 5.0 - t * 0.6), 19.0);
  float n3 = noiseP(vec2(swirl * 43.0, d * 7.0 - t * 0.9), 43.0);
  float fold = n1 * 0.5 + n2 * 0.32 + n3 * 0.18;
  float light = smoothstep(0.42, 0.85, fold) * (0.35 + 0.65 * d) + 0.55 * exp(-d * d * 7.0);
  vec3 col = vDeep.rgb * (0.45 + 0.9 * n1) + mix(vRim.rgb, vec3(1.0), 0.35 * light) * light * vDeep.a;
  float in1 = (edge - d) / vRim.a;
  float ring = exp(-in1 * in1 * 2.2);
  col = mix(col, vRim.rgb * 1.1, ring * 0.85) + vec3(0.8, 0.9, 1.0) * exp(-in1 * in1 * 22.0) * (0.6 + 0.4 * n2);
  gl_FragColor = vec4(col, 1.0);
}`;
let batch = null;
class Portals {
  constructor(most = 128) {
    this.most = most;
    this.n = 0;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.parts = ['center', 'facing', 'rim', 'deep'].map(name => {
      const at = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, at);
      return at;
    });
    this.mat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 } }, vertexShader: PORTAL_VERT, fragmentShader: PORTAL, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    geo.instanceCount = 0;
  }
  add(q, r) {
    if (this.n >= this.most) return;
    const i = this.n++ * 4,
      [center, facing, rim, deep] = this.parts.map(p => p.array),
      L = q.look;
    center.set([q.x, q.y, q.z, r], i);
    facing.set([q.fx, q.fy, q.open, q.seed], i);
    rim.set([...L.rim, L.width], i);
    deep.set([...L.deep, L.folds], i);
  }
  end() {
    this.mat.uniforms.uTime.value = clock % 1000;
    this.mesh.visible = this.n > 0;
    this.mesh.geometry.instanceCount = this.n;
    if (!this.n) return;
    for (const p of this.parts) {
      p.clearUpdateRanges();
      p.addUpdateRange(0, this.n * 4);
      p.needsUpdate = true;
    }
  }
}
// For tests and tools: the portals there are now.
export const slipPortals = () => [...portals.values()];

// The pilot's own ride in: the tunnel round their craft (chaseview.js) becomes slipspace, a dark with broad soft bands of
// blue light running out of a round opening far ahead. The way out is that opening: the portal's face comes up, solid,
// the craft goes through it bow first, and it parts from the middle as the view follows (sfslip.js slipRide times it).
// The WGSL twins are slipTunnel and slipTunnelCap in public/js/gpu/programs-space.js, line for line.
const NOISE = `float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// (half a step on, or a division that rounds down leaves the last cell unlike the first, and a hard line where they meet)
float wrap(float x, float per) { return x - per * floor((x + 0.5) / per); }
float noiseP(vec2 p, float per) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float x0 = wrap(i.x, per);
  float x1 = wrap(i.x + 1.0, per);
  return mix(mix(hash(vec2(x0, i.y)), hash(vec2(x1, i.y)), f.x), mix(hash(vec2(x0, i.y + 1.0)), hash(vec2(x1, i.y + 1.0)), f.x), f.y);
}
`;
const TUNNEL = `// Slipspace tunnel
uniform float uTime;
uniform float uHyper;
varying vec2 vUv;
${NOISE}float band(float x, float z, float t) {
  return noiseP(vec2(x * 6.0, z * 1.4 - t * 0.55), 6.0) * 0.6 + noiseP(vec2(x * 13.0, z * 2.3 - t * 0.95), 13.0) * 0.4;
}
void main() {
  float z = vUv.y;
  float t = uTime;
  // (nothing of it past the face as that comes up, nor once out; the clock of the half behind the view runs backward)
  float left = 1.0 - clamp((1.0 - uHyper) / 0.28, 0.0, 1.0);
  if (uHyper < 0.68 || (t >= 0.0 && z * 620.0 - 25.0 > 25.0 + 69.0 * left + 500.0 * left * left * left)) discard;
  float u = vUv.x + z * 0.12 + t * 0.012 + 0.05 * noiseP(vec2(vUv.x * 4.0, z * 1.5 - t * 0.3), 4.0);
  vec3 bands = smoothstep(vec3(0.38), vec3(0.8), vec3(band(u - 0.014, z, t), band(u, z, t), band(u + 0.014, z, t)));
  float ahead = z * z;
  float wisp = smoothstep(0.55, 0.95, noiseP(vec2(u * 9.0, z * 3.0 - t * 1.3), 9.0));
  vec3 col = vec3(0.004, 0.01, 0.028) + bands * vec3(0.16, 0.5, 0.74) * (0.3 + 0.8 * ahead);
  col += vec3(0.15, 0.1, 0.36) * wisp * (0.4 + 0.5 * ahead) + vec3(0.14, 0.46, 0.66) * pow(max(z, 0.0001), 9.0);
  float alpha = smoothstep(0.0, 0.08, z);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
}`;
// (the tunnel is 38 wide 595 ahead and 125 wide 25 behind: the face fills it as it comes, down to 24 from the view, as
// the arrival camera shows nothing nearer than 20)
const TUNNEL_END_VERT = `uniform float uHyper;
varying vec2 vUv; varying float vTan;
void main() {
  float left = 1.0 - clamp((1.0 - uHyper) / 0.28, 0.0, 1.0);
  float away = position.z < 0.0 ? 24.0 + 69.0 * left + 500.0 * left * left * left : 593.0;
  float r = min((125.0 - 0.1403 * (away + 25.0)) * 1.04, away * 2.6 + 2.0);
  vUv = position.xy / 42.0;
  vTan = position.z < 0.0 ? r / away : -1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vUv * r, sign(position.z) * away, 1.0);
}`;
const TUNNEL_END = `// Slipspace tunnel's end
uniform float uTime;
uniform float uHyper;
varying vec2 vUv; varying float vTan;
${NOISE}void main() {
  float ride = clamp((1.0 - uHyper) / 0.28, 0.0, 1.0);
  float exitT = clamp((0.64 - uHyper) / 0.64, 0.0, 1.0);
  float d = length(vUv);
  float turn = atan(vUv.y, vUv.x) / 6.2831853 + 0.5;
  float t = uTime;
  float swirl = turn + 0.35 * log(d + 0.06) - t * 0.03;
  float n1 = noiseP(vec2(swirl * 7.0, d * 2.5 - t * 0.35), 7.0);
  float n2 = noiseP(vec2(swirl * 19.0, d * 5.0 - t * 0.6), 19.0);
  float light = smoothstep(0.42, 0.85, n1 * 0.6 + n2 * 0.4) * (0.35 + 0.65 * d) + 0.4 * exp(-d * d * 7.0);
  vec3 face = vec3(0.02, 0.075, 0.2) * (0.6 + 1.0 * n1) + vec3(0.36, 0.78, 1.0) * light * 0.6 + vec3(0.3, 0.75, 1.0) * smoothstep(0.86, 0.99, d) * 0.7;
  vec3 col = mix(vec3(0.42, 0.8, 0.98) * (1.0 - 0.45 * d), face, smoothstep(0.0, 0.55, ride));
  if (exitT > 0.0) {
    if (vTan < 0.0) discard;
    float edge = 2.6 * exitT * (0.75 + 0.5 * noiseP(vec2(turn * 9.0, t * 1.2), 9.0));
    float in1 = (d * vTan - edge) / (0.05 + 0.2 * exitT);
    if (in1 < 0.0) discard;
    col += vec3(0.3, 0.78, 1.0) * exp(-in1 * 2.2) * smoothstep(0.0, 0.1, exitT);
  }
  gl_FragColor = vec4(col, 1.0);
}`;
export function slipTunnel(tunnels, end) {
  if (!slipspace()) return;
  for (const m of tunnels) m.fragmentShader = TUNNEL;
  end.vertexShader = TUNNEL_END_VERT;
  end.fragmentShader = TUNNEL_END;
  end.uniforms.uTime = tunnels[0].uniforms.uTime;
}
