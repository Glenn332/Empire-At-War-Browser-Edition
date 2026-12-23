import { families, simple } from './programs.js';
import './programs-galactic.js';

const f32 = (...xs) => {
  let v = Math.fround(xs[0]);
  for (let i = 1; i < xs.length; i++) v = Math.fround(v * Math.fround(xs[i]));
  return v.toPrecision(9);
};
const only = (m, ...names) => !!m.uniforms && Object.keys(m.uniforms).length === names.length && names.every(n => n in m.uniforms);

const sprites = simple({
  name: 'sprites',
  textures: ['map'],
  soft: true,
  match: m =>
    m.isShaderMaterial &&
    only(m, 'map') &&
    m.vertexShader.startsWith('attribute vec4 center; attribute vec4 tint; varying vec2 vUv; varying vec4 vTint;'),
  vertex: () => [['position', 3, 0]],
  perInstance: [
    ['center', 4, 1],
    ['tint', 4, 2]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) center: vec4f, @location(2) tint: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vTint: vec4f, @location(2) vView: vec2f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vUv = i.position.xy * 0.5 + 0.5; o.vTint = i.tint;
  var mv = P.view * vec4f(i.center.xyz, 1.0);
  o.vView = vec2f(-mv.z, i.center.w);
  mv = vec4f(mv.xy + i.position.xy * i.center.w, mv.zw);
  o.pos = glDepth(P.proj * mv);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let t = textureSample(mapT, mapS, v.vUv);
  return vec4f(t.rgb * v.vTint.rgb * v.vTint.a * t.a * softFade(v.pos, v.vView), 1.0);
}`
});

const beams = simple({
  name: 'beams',
  textures: ['map'],
  match: m =>
    m.isShaderMaterial && only(m, 'map') && m.vertexShader.startsWith('attribute vec4 tail; attribute vec4 head; attribute vec3 tint;'),
  vertex: () => [['position', 3, 0]],
  perInstance: [
    ['tail', 4, 1],
    ['head', 4, 2],
    ['tint', 3, 3]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) tail: vec4f, @location(2) head: vec4f, @location(3) tint: vec3f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vTint: vec3f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vTint = i.tint; o.vUv = vec2f(i.position.x * 0.5 + 0.5, i.position.y);
  let a = P.view * vec4f(i.tail.xyz, 1.0); let b = P.view * vec4f(i.head.xyz, 1.0);
  var d = b.xy - a.xy; let l = length(d); d = select(vec2f(0.0, 1.0), d / l, l > 1e-4);
  var p = mix(a, b, i.position.y); p = vec4f(p.xy + vec2f(-d.y, d.x) * i.position.x * i.tail.w, p.zw);
  o.pos = glDepth(P.proj * p);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let t = textureSample(mapT, mapS, v.vUv);
  return vec4f(v.vTint * t.r * 2.2 + vec3f(t.a) * 0.55, 1.0);
}`
});

const ringCut = simple({
  name: 'ringCut',
  textures: ['map'],
  match: m =>
    m.isShaderMaterial &&
    only(m, 'map') &&
    m.vertexShader.startsWith(
      'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix'
    ),
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1]
  ],
  code: (m, instanced) => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, ${instanced ? '@location(8) im0: vec4f, @location(9) im1: vec4f, @location(10) im2: vec4f, @location(11) im3: vec4f,' : ''} }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vUv = i.uv;
  ${instanced ? 'let im = mat4x4f(i.im0, i.im1, i.im2, i.im3);' : 'let im = mat4x4f(1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0);'}
  o.pos = glDepth(P.proj * P.view * D.model * im * vec4f(i.position, 1.0));
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let t = textureSample(mapT, mapS, v.vUv);
  if (max(t.r, max(t.g, t.b)) * t.a < 0.5) { discard; }
  return vec4f(0.0);
}`
});

const spaceFog = simple({
  name: 'spaceFog',
  textures: ['state', 'grid', 'gridRed'],
  params: [
    ['cells', 'v2'],
    ['tint', 'c3'],
    ['tintRed', 'c3'],
    ['tintRedAlpha', 'f'],
    ['haveGrid', 'f'],
    ['placing', 'f']
  ],
  match: m => m.isShaderMaterial && !!m.uniforms && !!m.uniforms.state && !!m.uniforms.gridRed && !!m.uniforms.tintRed,
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let m = v.vUv * 3.0 - 1.0;
  let inside = step(0.0, m.x) * step(m.x, 1.0) * step(0.0, m.y) * step(m.y, 1.0);
  let fog = mix(1.0, textureSample(stateT, stateS, clamp(m, vec2f(0.0), vec2f(1.0))).r, inside);
  let t = m * D.cells;
  let g = textureSample(gridT, gridS, t); let r = textureSample(gridRedT, gridRedS, t);
  let cellMask = smoothstep(0.1, 0.34, max(g.r, max(g.g, g.b)));
  let blue = mix(vec3f(0.0), vec3f(0.78, 0.8, 0.84) * D.tint, cellMask);
  let blueA = mix(0.32, 0.09, cellMask);
  let red = D.tintRed;
  let redA = D.tintRedAlpha * r.a;
  var col = mix(blue, red, D.placing);
  var a = mix(blueA, redA, D.placing);
  col = mix(vec3f(0.008, 0.02, 0.04), col, D.haveGrid);
  a = mix(0.72, a, D.haveGrid);
  return vec4f(col, a * fog);
}`
});

const POST_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const screenVS = `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.pos = glScreen(vec4f(i.position.xy, 0.0, 1.0)); return o; }`;
const screen = (name, test, spec) =>
  simple({
    name,
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1]
    ],
    match: m => m.isShaderMaterial && m.vertexShader === POST_VERT && test(m.fragmentShader),
    ...spec
  });

const bright = screen('bright', f => f.includes('uniform float cutoff;'), {
  textures: ['map'],
  params: [['cutoff', 'f']],
  code: () =>
    screenVS +
    `
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let c = clamp(textureSample(mapT, mapS, v.vUv).rgb, vec3f(0.0), vec3f(1.0)); let c2 = c * c;
  return vec4f(select(c * c2 * c2, c, dot(c, vec3f(0.299, 0.587, 0.114)) > D.cutoff), 1.0);
}`
});

const blur = screen('blur', f => f.includes('uniform vec2 offset;'), {
  textures: ['map'],
  params: [['offset', 'v2']],
  code: () =>
    screenVS +
    `
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let o = D.offset; let p = vec2f(D.offset.x, -D.offset.y);
  return vec4f((textureSample(mapT, mapS, v.vUv + o).rgb + textureSample(mapT, mapS, v.vUv - o).rgb + textureSample(mapT, mapS, v.vUv + p).rgb + textureSample(mapT, mapS, v.vUv - p).rgb) * 0.25, 1.0);
}`
});

const combine = screen('combine', f => f.includes('vec3 smoothEdges(vec2 uv)'), {
  textures: ['scene', 'glow', 'heat'],
  params: [
    ['texel', 'v2'],
    ['bloom', 'f'],
    ['haze', 'f']
  ],
  code: () =>
    screenVS +
    `
const L = vec3f(0.299, 0.587, 0.114);
fn smoothEdges(uv: vec2f) -> vec3f {
  let tx = D.texel;
  let nw = textureSampleLevel(sceneT, sceneS, uv + vec2f(-1.0, -1.0) * tx, 0.0).rgb; let ne = textureSampleLevel(sceneT, sceneS, uv + vec2f(1.0, -1.0) * tx, 0.0).rgb;
  let sw = textureSampleLevel(sceneT, sceneS, uv + vec2f(-1.0, 1.0) * tx, 0.0).rgb; let se = textureSampleLevel(sceneT, sceneS, uv + vec2f(1.0, 1.0) * tx, 0.0).rgb;
  let m = textureSampleLevel(sceneT, sceneS, uv, 0.0).rgb;
  let lnw = dot(nw, L); let lne = dot(ne, L); let lsw = dot(sw, L); let lse = dot(se, L); let lm = dot(m, L);
  let lo = min(lm, min(min(lnw, lne), min(lsw, lse))); let hi = max(lm, max(max(lnw, lne), max(lsw, lse)));
  var dir = vec2f(-((lnw + lne) - (lsw + lse)), (lnw + lsw) - (lne + lse));
  let reduce = max((lnw + lne + lsw + lse) * 0.03125, 0.0078125);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), vec2f(-8.0), vec2f(8.0)) * tx;
  let a = 0.5 * (textureSampleLevel(sceneT, sceneS, uv + dir * (${f32(1 / 3)} - 0.5), 0.0).rgb + textureSampleLevel(sceneT, sceneS, uv + dir * (${f32(2 / 3)} - 0.5), 0.0).rgb);
  let b = a * 0.5 + 0.25 * (textureSampleLevel(sceneT, sceneS, uv - dir * 0.5, 0.0).rgb + textureSampleLevel(sceneT, sceneS, uv + dir * 0.5, 0.0).rgb);
  let lb = dot(b, L);
  return select(b, a, lb < lo || lb > hi);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  var uv = v.vUv;
  let hz = textureSample(heatT, heatS, v.vUv).rg - 0.5;
  if (D.haze > 0.0) { uv += hz * step(0.006, max(abs(hz.x), abs(hz.y))) * D.haze; }
  var c = smoothEdges(uv);
  let gl = textureSample(glowT, glowS, v.vUv).rgb;
  if (D.bloom > 0.0) { let g = clamp(gl * D.bloom, vec3f(0.0), vec3f(1.0)); c = clamp(c, vec3f(0.0), vec3f(1.0)); c += g * (1.0 - c); }
  return vec4f(c, 1.0);
}`
});

const flare = simple({
  name: 'flare',
  textures: ['map'],
  params: [
    ['cell', 'c3'],
    ['tint', 'c3'],
    ['level', 'f']
  ],
  match: m =>
    m.isShaderMaterial && only(m, 'map', 'cell', 'tint', 'level') && m.vertexShader.startsWith('uniform vec3 cell; varying vec2 vUv;'),
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = (D.cell.xy + vec2f(i.uv.x, 1.0 - i.uv.y)) * D.cell.z; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let t = textureSample(mapT, mapS, v.vUv);
  return vec4f(t.rgb * D.tint * t.a * D.level, 1.0);
}`
});


// The hyperspace tunnel the player rides in on (chaseview.js): a tapered tube fixed to the camera (cloud, bloom, streak lines), and
// the bright vanishing point at its far end. Both mirror the GLSL there line for line.
const hyperTunnel = simple({
  name: 'hyperTunnel',
  params: [
    ['uTime', 'f'],
    ['uHyper', 'f']
  ],
  match: m => m.isShaderMaterial && only(m, 'uTime', 'uHyper') && m.fragmentShader.includes('Film hyperspace'),
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
fn tunHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn tunWrap(x: f32, per: f32) -> f32 { return x - per * floor(x / per); }
fn tunNoiseP(p: vec2f, per: f32) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let x0 = tunWrap(i.x, per);
  let x1 = tunWrap(i.x + 1.0, per);
  let a = tunHash(vec2f(x0, i.y));
  let b = tunHash(vec2f(x1, i.y));
  let c = tunHash(vec2f(x0, i.y + 1.0));
  let d = tunHash(vec2f(x1, i.y + 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let ride = clamp((1.0 - D.uHyper) / 0.28, 0.0, 1.0);
  let exitT = clamp((0.64 - D.uHyper) / 0.64, 0.0, 1.0);
  let dropped = select(0.0, 1.0, D.uHyper < 0.68);
  let x = v.vUv.x;
  let z = v.vUv.y;
  let t = D.uTime;
  let sw = z * 0.45 + t * 0.04;
  let warp = tunNoiseP(vec2f((x + sw) * 5.0, z * 2.5 - t * 1.3), 5.0);
  let xs = x + sw + (warp - 0.5) * 0.09;
  let n1 = tunNoiseP(vec2f(xs * 6.0, z * 3.0 - t * 1.9), 6.0);
  let n2 = tunNoiseP(vec2f(xs * 12.0, z * 6.0 - t * 2.6), 12.0);
  let n3 = tunNoiseP(vec2f(xs * 24.0, z * 11.0 - t * 3.4), 24.0);
  let n4 = tunNoiseP(vec2f(xs * 48.0, z * 19.0 - t * 4.6), 48.0);
  let wisp = tunNoiseP(vec2f(xs * 40.0 + z * 4.0, z * 2.2 - t * 4.2), 40.0);
  let fine = 1.0 - smoothstep(0.55, 0.95, z);
  let cloud = clamp(n1 * 0.48 + n2 * 0.28 + (n3 * 0.16 + n4 * 0.08) * fine + (0.24 - 0.24 * fine) * 0.5, 0.0, 1.0);
  let fold = smoothstep(0.5, 0.85, n3) * fine;
  let deep = vec3f(0.02, 0.09, 0.3);
  let mid = vec3f(0.16, 0.42, 0.78);
  let pale = vec3f(0.7, 0.86, 0.98);
  var col = mix(deep * 0.75, mid, smoothstep(0.3, 0.7, cloud));
  col = mix(col, deep * 0.4, (1.0 - smoothstep(0.22, 0.42, cloud)) * 0.45);
  col += pale * fold * fold * 0.22 * smoothstep(0.38, 0.72, cloud);
  col += pale * pow(max(wisp, 1e-6), 3.0) * 0.6 * smoothstep(0.35, 0.8, cloud);
  col += pale * pow(max(z, 1e-6), 5.0) * 0.9;
  let bloom = smoothstep(0.25, 0.75, ride);
  let rays = pow(max(tunNoiseP(vec2f(x * 90.0, z * 1.2 - t * 2.0), 90.0), 1e-6), 2.0);
  col = mix(col, vec3f(0.62, 0.84, 0.96) + rays * 0.25, bloom * 0.8);
  let white = smoothstep(0.55, 0.8, ride) * (1.0 - 0.55 * smoothstep(0.85, 1.0, ride));
  col = mix(col, vec3f(0.93, 0.97, 1.0), white * 0.85);
  let cells = 420.0;
  let cx = x * cells;
  let ci = floor(cx);
  let h = tunHash(vec2f(ci, 7.13));
  let h2 = tunHash(vec2f(ci, 19.7));
  let width = (0.16 + 0.22 * h2) * mix(0.3, 1.0, smoothstep(0.0, 0.6, z));
  let line = 1.0 - smoothstep(width * 0.5, width * 0.5 + 0.18, abs(fract(cx) - 0.5));
  let len = mix(0.88, 0.04, smoothstep(0.05, 0.65, exitT));
  let seg = fract(z * (2.0 + 2.5 * h) + t * (2.6 + 2.2 * h) + h * 17.0);
  let on = (1.0 - smoothstep(len - 0.05, len, seg)) * smoothstep(0.0, 0.04, seg) * step(0.22, h2);
  let hole = 1.0 - smoothstep(0.78 - 0.45 * exitT, 0.98 - 0.45 * exitT, z);
  let streak = line * on * mix(1.0, hole, max(dropped, smoothstep(0.85, 1.0, ride)));
  let streakCol = mix(vec3f(0.42, 0.62, 0.95), vec3f(0.88, 0.95, 1.0), h);
  let edgeFade = smoothstep(0.0, 0.08, z);
  if (dropped < 0.5) {
    let s = smoothstep(0.72, 0.95, ride);
    col = mix(col * (1.0 - 0.3 * s), streakCol + 0.15, streak * s);
    return vec4f(col, edgeFade);
  }
  let bg = mix(vec3f(0.55, 0.78, 0.92), vec3f(0.02, 0.05, 0.14), smoothstep(0.0, 0.2, exitT));
  let bgA = (1.0 - smoothstep(0.1, 0.55, exitT)) * (0.35 + 0.65 * hole);
  let sA = streak * (1.0 - smoothstep(0.75, 1.0, exitT));
  let alpha = sA + bgA * (1.0 - sA);
  if (alpha < 0.01) { discard; }
  let c = (streakCol * sA + bg * bgA * (1.0 - sA)) / alpha;
  return vec4f(c, alpha * edgeFade);
}`
});

const hyperTunnelCap = simple({
  name: 'hyperTunnelCap',
  params: [['uHyper', 'f']],
  match: m => m.isShaderMaterial && only(m, 'uHyper') && m.fragmentShader.includes('float d = length(vUv - 0.5) * 2.0;'),
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let d = length(v.vUv - 0.5) * 2.0;
  let ride = clamp((1.0 - D.uHyper) / 0.28, 0.0, 1.0);
  let exitT = clamp((0.64 - D.uHyper) / 0.64, 0.0, 1.0);
  let a = (1.0 - smoothstep(0.92, 1.0, d)) * (1.0 - smoothstep(0.0, 0.3, exitT));
  if (a < 0.01) { discard; }
  let core = mix(vec3f(0.72, 0.9, 1.0), vec3f(0.97, 0.99, 1.0), 1.0 - d);
  let s = smoothstep(0.8, 1.0, ride);
  var col = mix(core, mix(vec3f(0.3, 0.45, 0.62), vec3f(0.62, 0.8, 0.92), d), s);
  col = mix(col, vec3f(0.02, 0.05, 0.14), smoothstep(0.0, 0.12, exitT));
  return vec4f(col, a);
}`
});

// The same ride through slipspace (sfslipspace.js slipTunnel), for a source whose ships jump that way.
const slipTunnel = simple({
  name: 'slipTunnel',
  params: [
    ['uTime', 'f'],
    ['uHyper', 'f']
  ],
  match: m => m.isShaderMaterial && only(m, 'uTime', 'uHyper') && m.fragmentShader.startsWith('// Slipspace tunnel\n'),
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
fn tunHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn tunWrap(x: f32, per: f32) -> f32 { return x - per * floor((x + 0.5) / per); }
fn tunNoiseP(p: vec2f, per: f32) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let x0 = tunWrap(i.x, per);
  let x1 = tunWrap(i.x + 1.0, per);
  let a = tunHash(vec2f(x0, i.y));
  let b = tunHash(vec2f(x1, i.y));
  let c = tunHash(vec2f(x0, i.y + 1.0));
  let d = tunHash(vec2f(x1, i.y + 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
fn band(x: f32, z: f32, t: f32) -> f32 {
  return tunNoiseP(vec2f(x * 6.0, z * 1.4 - t * 0.55), 6.0) * 0.6 + tunNoiseP(vec2f(x * 13.0, z * 2.3 - t * 0.95), 13.0) * 0.4;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let z = v.vUv.y;
  let t = D.uTime;
  let left = 1.0 - clamp((1.0 - D.uHyper) / 0.28, 0.0, 1.0);
  if (D.uHyper < 0.68 || (t >= 0.0 && z * 620.0 - 25.0 > 25.0 + 69.0 * left + 500.0 * left * left * left)) { discard; }
  let u = v.vUv.x + z * 0.12 + t * 0.012 + 0.05 * tunNoiseP(vec2f(v.vUv.x * 4.0, z * 1.5 - t * 0.3), 4.0);
  let bands = smoothstep(vec3f(0.38), vec3f(0.8), vec3f(band(u - 0.014, z, t), band(u, z, t), band(u + 0.014, z, t)));
  let ahead = z * z;
  let wisp = smoothstep(0.55, 0.95, tunNoiseP(vec2f(u * 9.0, z * 3.0 - t * 1.3), 9.0));
  var col = vec3f(0.004, 0.01, 0.028) + bands * vec3f(0.16, 0.5, 0.74) * (0.3 + 0.8 * ahead);
  col += vec3f(0.15, 0.1, 0.36) * wisp * (0.4 + 0.5 * ahead) + vec3f(0.14, 0.46, 0.66) * pow(max(z, 0.0001), 9.0);
  let alpha = smoothstep(0.0, 0.08, z);
  if (alpha < 0.01) { discard; }
  return vec4f(col, alpha);
}`
});

const slipTunnelCap = simple({
  name: 'slipTunnelCap',
  params: [
    ['uTime', 'f'],
    ['uHyper', 'f']
  ],
  match: m => m.isShaderMaterial && only(m, 'uTime', 'uHyper') && m.fragmentShader.startsWith("// Slipspace tunnel's end"),
  vertex: () => [['position', 3, 0]],
  code: () => `
struct VIn { @location(0) position: vec3f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vTan: f32 }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let left = 1.0 - clamp((1.0 - D.uHyper) / 0.28, 0.0, 1.0);
  let away = select(593.0, 24.0 + 69.0 * left + 500.0 * left * left * left, i.position.z < 0.0);
  let r = min((125.0 - 0.1403 * (away + 25.0)) * 1.04, away * 2.6 + 2.0);
  o.vUv = i.position.xy / 42.0;
  o.vTan = select(-1.0, r / away, i.position.z < 0.0);
  o.pos = glDepth(P.proj * D.modelView * vec4f(o.vUv * r, sign(i.position.z) * away, 1.0));
  return o;
}
fn tunHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn tunWrap(x: f32, per: f32) -> f32 { return x - per * floor((x + 0.5) / per); }
fn tunNoiseP(p: vec2f, per: f32) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let x0 = tunWrap(i.x, per);
  let x1 = tunWrap(i.x + 1.0, per);
  let a = tunHash(vec2f(x0, i.y));
  let b = tunHash(vec2f(x1, i.y));
  let c = tunHash(vec2f(x0, i.y + 1.0));
  let d = tunHash(vec2f(x1, i.y + 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let ride = clamp((1.0 - D.uHyper) / 0.28, 0.0, 1.0);
  let exitT = clamp((0.64 - D.uHyper) / 0.64, 0.0, 1.0);
  let d = length(v.vUv);
  let turn = atan2(v.vUv.y, v.vUv.x) / 6.2831853 + 0.5;
  let t = D.uTime;
  let swirl = turn + 0.35 * log(d + 0.06) - t * 0.03;
  let n1 = tunNoiseP(vec2f(swirl * 7.0, d * 2.5 - t * 0.35), 7.0);
  let n2 = tunNoiseP(vec2f(swirl * 19.0, d * 5.0 - t * 0.6), 19.0);
  let light = smoothstep(0.42, 0.85, n1 * 0.6 + n2 * 0.4) * (0.35 + 0.65 * d) + 0.4 * exp(-d * d * 7.0);
  let face = vec3f(0.02, 0.075, 0.2) * (0.6 + 1.0 * n1) + vec3f(0.36, 0.78, 1.0) * light * 0.6 + vec3f(0.3, 0.75, 1.0) * smoothstep(0.86, 0.99, d) * 0.7;
  var col = mix(vec3f(0.42, 0.8, 0.98) * (1.0 - 0.45 * d), face, smoothstep(0.0, 0.55, ride));
  if (exitT > 0.0) {
    if (v.vTan < 0.0) { discard; }
    let edge = 2.6 * exitT * (0.75 + 0.5 * tunNoiseP(vec2f(turn * 9.0, t * 1.2), 9.0));
    let in1 = (d * v.vTan - edge) / (0.05 + 0.2 * exitT);
    if (in1 < 0.0) { discard; }
    col += vec3f(0.3, 0.78, 1.0) * exp(-in1 * 2.2) * smoothstep(0.0, 0.1, exitT);
  }
  return vec4f(col, 1.0);
}`
});

// A slipspace portal's face (sfslipspace.js PORTAL): solid, from both sides.
const slipPortal = simple({
  name: 'slipPortal',
  params: [['uTime', 'f']],
  match: m => m.isShaderMaterial && only(m, 'uTime') && m.fragmentShader.startsWith('// Slipspace portal\n'),
  vertex: () => [['position', 3, 0]],
  perInstance: [
    ['center', 4, 1],
    ['facing', 4, 2],
    ['rim', 4, 3],
    ['deep', 4, 4]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) center: vec4f, @location(2) facing: vec4f, @location(3) rim: vec4f, @location(4) deep: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vRim: vec4f, @location(2) vDeep: vec4f, @location(3) vLook: vec2f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vUv = i.position.xy; o.vRim = i.rim; o.vDeep = i.deep; o.vLook = i.facing.zw;
  let at = i.center.xyz + vec3f(-i.facing.y, i.facing.x, 0.0) * i.position.x * i.center.w + vec3f(0.0, 0.0, 1.0) * i.position.y * i.center.w;
  o.pos = glDepth(P.proj * P.view * vec4f(at, 1.0));
  return o;
}
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn wrap(x: f32, per: f32) -> f32 { return x - per * floor((x + 0.5) / per); }
fn noiseP(p: vec2f, per: f32) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  let x0 = wrap(i.x, per);
  let x1 = wrap(i.x + 1.0, per);
  return mix(mix(hash(vec2f(x0, i.y)), hash(vec2f(x1, i.y)), f.x), mix(hash(vec2f(x0, i.y + 1.0)), hash(vec2f(x1, i.y + 1.0)), f.x), f.y);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let d = length(v.vUv);
  let turn = atan2(v.vUv.y, v.vUv.x) / 6.2831853 + 0.5;
  let t = D.uTime + v.vLook.y;
  let ragged = noiseP(vec2f(turn * 14.0, t * 0.9), 14.0) * 0.6 + noiseP(vec2f(turn * 37.0, t * 1.7), 37.0) * 0.4;
  let edge = 0.9 + 0.1 * ragged;
  if (d > edge) { discard; }
  let swirl = turn + 0.35 * log(d + 0.06) - t * 0.03;
  let n1 = noiseP(vec2f(swirl * 7.0, d * 2.5 - t * 0.35), 7.0);
  let n2 = noiseP(vec2f(swirl * 19.0, d * 5.0 - t * 0.6), 19.0);
  let n3 = noiseP(vec2f(swirl * 43.0, d * 7.0 - t * 0.9), 43.0);
  let fold = n1 * 0.5 + n2 * 0.32 + n3 * 0.18;
  let light = smoothstep(0.42, 0.85, fold) * (0.35 + 0.65 * d) + 0.55 * exp(-d * d * 7.0);
  var col = v.vDeep.rgb * (0.45 + 0.9 * n1) + mix(v.vRim.rgb, vec3f(1.0), 0.35 * light) * light * v.vDeep.a;
  let in1 = (edge - d) / v.vRim.a;
  let ring = exp(-in1 * in1 * 2.2);
  col = mix(col, v.vRim.rgb * 1.1, ring * 0.85) + vec3f(0.8, 0.9, 1.0) * exp(-in1 * in1 * 22.0) * (0.6 + 0.4 * n2);
  return vec4f(col, 1.0);
}`
});

families.push(sprites, beams, ringCut, spaceFog, bright, blur, combine, flare, hyperTunnel, hyperTunnelCap, slipTunnel, slipTunnelCap, slipPortal);
