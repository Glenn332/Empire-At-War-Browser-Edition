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
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.pos = glDepth(vec4f(i.position.xy, 0.0, 1.0)); return o; }`;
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
    ['haze', 'f'],
    ['fxaa', 'f']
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
  if (D.haze > 0.0) {
    let hz = textureSampleLevel(heatT, heatS, v.vUv, 0.0).rg - 0.5;
    uv += hz * step(0.006, max(abs(hz.x), abs(hz.y))) * D.haze;
  }
  var c: vec3f;
  if (D.fxaa > 0.5) { c = smoothEdges(uv); } else { c = textureSampleLevel(sceneT, sceneS, uv, 0.0).rgb; }
  if (D.bloom > 0.0) {
    let gl = textureSampleLevel(glowT, glowS, v.vUv, 0.0).rgb;
    let g = clamp(gl * D.bloom, vec3f(0.0), vec3f(1.0));
    c = clamp(c, vec3f(0.0), vec3f(1.0));
    c += g * (1.0 - c);
  }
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

function bayProgram(through) {
  return simple({
    name: through ? 'throughDeck' : 'bayPortal',
    match: material => !!material.userData?.bayPortal && !!material.defines?.THROUGH_DECK === through,
    textures: ['map'],
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1],
      ['aColor', 3, 2]
    ],
    code: () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) tint: vec3f }
struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) eye: vec3f, @location(1) local: vec3f, @location(2) tile: vec2f, @location(3) tint: vec3f
}
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let basis = mat3x3f(D.modelView[0].xyz, D.modelView[1].xyz, D.modelView[2].xyz);
  o.eye = -(D.modelView[3].xyz * basis) / dot(basis[0], basis[0]);
  o.local = i.position;
  o.tile = i.uv;
  o.tint = i.tint;
  ${
    through
      ? 'o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0));'
      : `let shift = max(0.0, -i.position.z - 0.105) * 0.94 / max(0.001, o.eye.z + 0.105);
  o.pos = glDepth(P.proj * D.modelView * vec4f(i.position + o.eye * shift, 1.0 + shift));`
  }
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  var surface = textureSample(mapT, mapS, v.tile).rgb * v.tint;
  ${
    through
      ? '{ let haze = 0.035;'
      : `if (v.eye.z <= -0.045) { discard; }
  if (v.local.z < -0.105) {
    let p = abs(mix(v.eye.xy, v.local.xy, (v.eye.z + 0.105) / (v.eye.z - v.local.z)));
    let edge = min(min(0.92 - p.x, 0.4232 - p.y), 1.2328 - p.x - p.y);
    if (edge < 0.0) { discard; }
    let haze = 0.022 + 0.22 * exp(-edge * 29.0) + 0.028 * abs(v.local.z);`
  }
    let lamp = abs(fract((-v.local.z - 0.2) / 0.49 + 0.5) - 0.5);
    let strip = abs(fract(v.local.x / 0.28 + 0.5) - 0.5);
    let arch = exp(-lamp * 7.0) * smoothstep(0.05, 0.4, v.local.y);
    let reflection = exp(-strip * 6.0) * exp(-lamp * 4.0) * smoothstep(0.37, 0.39, -v.local.y);
    let side = smoothstep(0.69, 0.89, abs(v.local.x)) * exp(-lamp * 5.0);
    surface *= 0.74 + 0.26 * cos(lamp * 6.283);
    surface += vec3f(0.18, 0.55, 1.0) * haze + vec3f(0.62, 0.8, 1.0) * (0.32 * arch + 0.19 * reflection + 0.15 * side);
  }
  return vec4f(surface, 1.0);
}`
  });
}

const compartment = simple({
  name: 'compartment',
  match: material => !!material.userData?.compartment,
  textures: ['map'],
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1],
    ['color', 3, 2]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) tint: vec3f }
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) tint: vec3f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0));
  o.uv = i.uv;
  o.tint = i.tint;
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  return vec4f(textureSample(mapT, mapS, v.uv).rgb * v.tint, 1.0);
}`
});

compartment.textures = material => [material.map];

const bayField = simple({
  name: 'bayField',
  match: material => !!material.userData?.bayField,
  params: [['time', 'f']],
  vertex: () => [['position', 3, 0]],
  code: () => `
struct VOut { @builtin(position) pos: vec4f, @location(0) field: vec2f }
@vertex fn vs(@location(0) position: vec3f) -> VOut {
  return VOut(glDepth(P.proj * D.modelView * vec4f(position, 1.0)), position.xy / 0.948);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let p = abs(v.field);
  let edge = max(0.0, min(min(1.0 - p.x, 0.46 - p.y), (1.34 - p.x - p.y) * 0.7071));
  let ripple = sin(v.field.x * 17.0 + D.time * 1.3) + sin(v.field.x * 31.0 - D.time);
  let band = 0.5 + 0.5 * cos(v.field.y * 22.0 - D.time * 2.4 + ripple * 0.25);
  let lines = sin(v.field.y * 340.0 + ripple + D.time * 3.0) * (1.0 - smoothstep(0.003, 0.015, fwidth(v.field.y)));
  let glow = exp(-edge * 13.0) * (0.38 + 0.10 * band);
  let veil = 0.064 + 0.028 * band + 0.012 * lines;
  let light = vec3f(0.06, 0.43, 1.0) * (veil + glow) + vec3f(0.46, 0.9, 1.0) * (exp(-edge * 115.0) + 0.19 * exp(-abs(edge - 0.053) * 125.0));
  return vec4f(light, 1.0);
}`
});

// game/engineflames.js
const engineFlames = simple({
  name: 'engineFlames',
  match: m => m.isShaderMaterial && m.name === 'engineFlames',
  vertex: () => [['position', 3, 0]],
  perInstance: ['at', 'back', 'side', 'tint', 'look'].map((field, i) => [field, 4, i + 1]),
  params: [
    ['time', 'f'],
    ['pixel', 'f']
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) at: vec4f, @location(2) back: vec4f, @location(3) side: vec4f, @location(4) tint: vec4f, @location(5) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vPlace: vec4f, @location(1) vTint: vec4f, @location(2) vLook: vec3f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let A = (P.view * vec4f(i.at.xyz, 1.0)).xyz; let B = (P.view * vec4f(i.back.xyz, 0.0)).xyz; let S = (P.view * vec4f(i.side.xyz, 0.0)).xyz; let U = cross(S, B);
  let far = max(length(A), 1e-3); let w = i.at.w; let h = i.side.w; let small = min(w, h); let part = i.position.z;
  let E = -A / far; let q = i.position.xy; let face = dot(E, B); let slot = step(1.8, max(w / h, h / w));
  var broad = 0.0; var p: vec3f; var strength: f32;
  if (part < 0.5) {
    p = A + S * q.x * w + U * q.y * h + B * small * 0.08;
    strength = smoothstep(0.02, 0.3, face);
  } else if (part < 1.5) {
    var X = S - E * dot(S, E); let l = length(X);
    if (l > 0.05) { X = X / l; } else { X = normalize(U - E * dot(U, E)); }
    let Y = cross(E, X);
    let wide = max(small, max(abs(dot(S, X)) * w, abs(dot(U, X)) * h)); let tall = max(small, max(abs(dot(S, Y)) * w, abs(dot(U, Y)) * h));
    p = (A + B * small * 0.5 + (X * q.x * wide + Y * q.y * tall) * i.look.z) * max(0.3, 1.0 - small * 1.2 / far);
    strength = smoothstep(-0.35, 0.7, face);
  } else {
    var across = cross(B, E); let l = length(across); let y = q.y * 0.5 + 0.5;
    across = across / max(l, 1e-4);
    p = A + B * (y * (i.back.w + 0.3 * small) - 0.3 * small) + across * q.x * length(vec2f(dot(S, across) * w, dot(U, across) * h));
    strength = smoothstep(0.04, 0.32, l) * smoothstep(0.05, 0.6, i.back.w / small);
    let level = abs(dot(S, across)); let up = abs(dot(U, across));
    broad = slot * select(step(level, up), step(up, level), w > h);
    strength = strength * mix(1.0, smoothstep(0.35, 0.7, l) * smoothstep(0.8, 0.96, max(level, up)), slot);
  }
  strength = strength * (1.0 + 0.08 * (1.0 - i.look.w) * (0.6 * sin(D.time * 47.0 + i.look.y) + 0.4 * sin(D.time * 69.0 + i.look.y * 2.3)));
  o.vPlace = vec4f(q, part, select(2.0 * small / (far * D.pixel), broad, part > 1.5));
  o.vTint = vec4f(i.tint.rgb, i.tint.a * strength); o.vLook = vec3f(i.look.x, w / h, i.look.y);
  o.pos = glDepth(P.proj * vec4f(p, 1.0));
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let t = v.vTint.rgb; var c: vec3f; let x = v.vPlace.x; let y = v.vPlace.y; let r = v.vLook.y; let slot = step(1.8, max(r, 1.0 / r));
  let hot = mix(t, vec3f(1.0), mix(0.25 + 0.7 * v.vLook.x, 0.1 + 0.4 * v.vLook.x, slot));
  if (v.vPlace.z < 0.5) {
    let d = mix(length(v.vPlace.xy), pow(x * x * x * x + y * y * y * y, 0.25), slot);
    let across = select(d, select(x, y, r > 1.0), slot > 0.5); let core = exp(-across * across * mix(9.0, 3.4, v.vLook.x));
    let rings = 0.5 + 0.5 * cos(d * 21.0 - D.time * 0.7 + v.vLook.z); let blades = 0.5 + 0.5 * cos(atan2(y, x) * 12.0 + v.vLook.z); let ribs = 0.5 + 0.5 * cos(select(y / r, x * r, r > 1.0) * 7.0);
    let made = mix(mix(0.55 + 0.45 * rings, 1.0, 0.45 * blades), 0.72 + 0.28 * ribs, slot);
    c = (t * mix(0.5 + 0.35 * core, 0.45, slot) + hot * core * mix(0.95, 0.5, slot)) * (1.0 - smoothstep(0.8, 1.0, d)) * mix(1.0, made, smoothstep(36.0, 130.0, v.vPlace.w) * (1.0 - 0.75 * core));
  } else if (v.vPlace.z < 1.5) {
    let d = length(v.vPlace.xy); let g = max(0.0, 1.0 - d);
    c = (t * g * g * 0.62 + hot * exp(-d * d * 16.0) * 0.3) * mix(1.0, 0.5, slot);
  } else {
    let k = clamp(y * 0.5 + 0.5, 0.0, 1.0); let s = 1.0 - k; let n = x / mix(1.0, 0.28, pow(k, 0.8)); let edge = 1.0 - smoothstep(0.64, 1.0, x * x);
    c = (t * mix(exp(-n * n * 4.0), 0.7, v.vPlace.w) * edge * 0.8 + hot * mix(exp(-n * n * 15.0), 0.3 * edge, v.vPlace.w) * s * s * 0.85) * pow(s, 1.35) * smoothstep(0.0, 0.1, k);
  }
  return vec4f(c * v.vTint.a, 1.0);
}`
});

families.push(
  engineFlames,
  compartment,
  bayField,
  bayProgram(true),
  bayProgram(false),
  sprites,
  beams,
  ringCut,
  spaceFog,
  bright,
  blur,
  combine,
  flare
);
