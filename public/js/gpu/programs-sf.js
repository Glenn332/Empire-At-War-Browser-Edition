// The Starfighter modes' own shaders for WebGPU, kept apart from the engine's. Each is the twin of a ShaderMaterial of
// ours: change both together.
import { families, simple } from './programs.js';

// game/sffx.js FxBatch: flames, smoke, scorches, sparks and wreckage, cut from one sheet of shapes.
const sfFx = simple({
  name: 'sfFx',
  textures: ['map'],
  soft: true,
  match: m => m.isShaderMaterial && m.name === 'sfFx',
  vertex: () => [['position', 3, 0]],
  perInstance: [
    ['fxAt', 4, 1],
    ['fxTint', 4, 2],
    ['fxShape', 4, 3],
    ['fxAxis', 4, 4]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) at: vec4f, @location(2) tint: vec4f, @location(3) shape: vec4f, @location(4) axis: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vTint: vec4f, @location(2) vLook: vec2f, @location(3) vView: vec2f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vUv = (vec2f(i.shape.y % 4.0, floor(i.shape.y / 4.0)) + i.position.xy * 0.49 + 0.5) * 0.25;
  o.vTint = i.tint; o.vLook = vec2f(i.shape.w, i.axis.w);
  let q = i.position.xy * i.at.w * vec2f(1.0, i.shape.z);
  let c = cos(i.shape.x); let s = sin(i.shape.x);
  var mv = P.view * vec4f(i.at.xyz, 1.0);
  if (i.axis.w > 1.5) {
    let n = i.axis.xyz;
    let e = normalize(select(vec3f(-n.y, n.x, 0.0), vec3f(1.0, 0.0, 0.0), abs(n.z) > 0.98));
    let f = cross(n, e);
    mv = P.view * vec4f(i.at.xyz + e * (q.x * c - q.y * s) + f * (q.x * s + q.y * c), 1.0);
  } else {
    var up = vec2f(-s, c); var tall = 1.0;
    if (i.axis.w > 0.5) {
      let a = (P.view * vec4f(i.axis.xyz, 0.0)).xy; let l = length(a);
      up = select(up, a / max(l, 1e-4), l > 0.05);
      tall = max(l, 0.4);
    }
    mv = vec4f(mv.xy + vec2f(up.y, -up.x) * q.x + up * q.y * tall, mv.zw);
  }
  o.vView = vec2f(-mv.z, i.at.w);
  o.pos = glDepth(P.proj * mv);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let t = textureSample(mapT, mapS, v.vUv);
  let soft = select(softFade(v.pos, v.vView), 1.0, v.vLook.y > 1.5);
  let a = clamp(t.g * v.vTint.a, 0.0, 1.0) * soft;
  let hot = clamp((0.88 - v.vLook.x) * 20.0, 0.0, 1.0) * step(0.0, v.vLook.x) * t.r * t.r * t.r;
  let c = v.vTint.rgb * (0.3 + 0.9 * t.r) + vec3f(1.0, 0.72, 0.36) * hot;
  return vec4f(c * a, a * max(0.0, v.vLook.x));
}`
});

// game/sfbolts.js ShipBolts: ships' and craft's laser and ion shots.
const sfBolt = simple({
  name: 'sfBolt',
  match: m => m.isShaderMaterial && m.name === 'sfBolt',
  vertex: () => [['position', 3, 0]],
  perInstance: [
    ['boltAt', 4, 1],
    ['boltWay', 4, 2],
    ['boltTint', 4, 3]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) at: vec4f, @location(2) way: vec4f, @location(3) tint: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vP: vec3f, @location(1) vTint: vec4f, @location(2) vDim: f32 }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let A = (P.view * vec4f(i.at.xyz, 1.0)).xyz; let w = (P.view * vec4f(i.way.xyz, 0.0)).xyz; let B = A - w * i.way.w;
  let eye = normalize(A); var side = cross(w, eye); let sl = length(side);
  side = select(vec3f(1.0, 0.0, 0.0), side / max(sl, 1e-6), sl > 1e-4);
  var up = cross(eye, side); if (dot(up, w) < 0.0) { up = -up; }
  let s = max(i.at.w, -A.z * 0.0014); let n = i.way.w * abs(dot(w, up)) / s;
  o.vDim = 0.35 + 0.65 * i.at.w / s; o.vTint = i.tint;
  o.vP = vec3f(i.position.x, mix(-1.0, n + 1.0, i.position.y), n);
  o.pos = glDepth(P.proj * vec4f(mix(A + up * s, B - up * s, i.position.y) + side * i.position.x * s, 1.0));
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let k = clamp(v.vP.y / max(v.vP.z, 1e-3), 0.0, 1.0); let past = select(max(0.0, v.vP.y - v.vP.z), v.vP.y, v.vP.y < 0.0);
  let ion = step(1.0, v.vTint.a); let beat = 0.5 + 0.5 * sin(v.vP.y * 2.3 + v.vTint.a * 6.2832);
  let r = mix(1.0, 0.55, k * k) * mix(1.0, 0.5 + 0.4 * beat, ion * smoothstep(0.0, 0.2, k));
  let d = length(vec2f(v.vP.x, past)) / r; let q = max(0.0, 1.0 - d * d);
  let core = exp(-d * d * 30.0) * mix(1.0, 0.2 + 0.5 * beat, ion * smoothstep(0.0, 0.2, k)); let body = exp(-d * d * 9.0) * step(d, 1.0);
  let fade = 1.0 - 0.92 * smoothstep(0.4, 1.0, k);
  let c = v.vTint.rgb * (body * 1.15 + q * q * 0.2) + mix(vec3f(1.0, 0.98, 0.94), vec3f(0.5, 0.75, 1.0) * 0.8, ion) * core;
  return vec4f(c * fade * v.vDim * step(d, 1.0), 1.0);
}`
});

// game/sfhyperstreaks.js Streaks: the lines a ship jumping in or out of hyperspace is smeared into.
const sfStreak = simple({
  name: 'sfStreak',
  match: m => m.isShaderMaterial && m.name === 'sfStreak',
  vertex: () => [['position', 3, 0]],
  perInstance: [
    ['lineAt', 4, 1],
    ['lineWay', 4, 2],
    ['lineTint', 4, 3],
    ['lineLook', 4, 4]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) at: vec4f, @location(2) way: vec4f, @location(3) tint: vec4f, @location(4) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vP: vec3f, @location(1) vTint: vec4f, @location(2) vLook: vec2f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  var A = (P.view * vec4f(i.at.xyz, 1.0)).xyz; var B = A + (P.view * vec4f(i.way.xyz, 0.0)).xyz;
  let near = -4.0;
  if (A.z > near && B.z < near) { A = mix(A, B, (A.z - near) / (A.z - B.z)); }
  else if (B.z > near && A.z < near) { B = mix(B, A, (B.z - near) / (B.z - A.z)); }
  let w = B - A; let eye = normalize(mix(A, B, 0.5)); var side = cross(w, eye); let sl = length(side);
  side = select(vec3f(1.0, 0.0, 0.0), side / max(sl, 1e-6), sl > 1e-4);
  var up = cross(eye, side); if (dot(up, w) < 0.0) { up = -up; }
  let sa = max(i.at.w, -A.z * i.look.y); let sb = max(i.at.w, -B.z * i.look.y); let s = mix(sa, sb, i.position.y);
  let dim = mix(0.4 + 0.6 * i.at.w / sa, 0.4 + 0.6 * i.at.w / sb, i.position.y);
  o.vP = vec3f(i.position.x, i.position.y, abs(dot(w, up)) / max(max(sa, sb), 1e-4));
  o.vTint = vec4f(i.tint.rgb, i.tint.a * dim); o.vLook = i.look.xz;
  let at = mix(A - up * sa, B + up * sb, i.position.y) + side * i.position.x * s;
  o.pos = glDepth(P.proj * vec4f(at, 1.0));
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let n = v.vP.z + 2.0; let y = v.vP.y * n; let cap = min(1.0, n * 0.5); let soft = max(1.0, n * 0.22);
  let ends = clamp(y / soft, 0.0, 1.0) * clamp((n - y) / soft, 0.0, 1.0);
  let q = 1.0 - v.vP.x * v.vP.x;
  let a = v.vTint.a * q * q * ends * (2.0 - ends) * mix(1.0, v.vP.y, v.vLook.x) * cap;
  return vec4f(v.vTint.rgb * a, clamp(a * v.vLook.y, 0.0, 1.0));
}`
});

families.push(sfFx, sfBolt, sfStreak);
