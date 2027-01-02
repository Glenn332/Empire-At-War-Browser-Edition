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
    only(m, 'map', 'cloudRange') &&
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
  o.vUv = i.position.xy * 0.5 + 0.5; o.vTint = i.tint * vec4f(1.0, 1.0, 1.0, throughCloud(i.center.xyz));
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
    m.isShaderMaterial && only(m, 'map', 'cloudRange') && m.vertexShader.startsWith('attribute vec4 tail; attribute vec4 head; attribute vec3 tint;'),
  vertex: () => [['position', 3, 0]],
  perInstance: [
    ['tail', 4, 1],
    ['head', 4, 2],
    ['tint', 3, 3]
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) tail: vec4f, @location(2) head: vec4f, @location(3) tint: vec3f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vTint: vec3f, @location(2) vThrough: f32 }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vThrough = throughCloud(mix(i.tail.xyz, i.head.xyz, i.position.y));
  o.vTint = i.tint; o.vUv = vec2f(i.position.x * 0.5 + 0.5, i.position.y);
  let a = P.view * vec4f(i.tail.xyz, 1.0); let b = P.view * vec4f(i.head.xyz, 1.0);
  var d = b.xy - a.xy; let l = length(d); d = select(vec2f(0.0, 1.0), d / l, l > 1e-4);
  var p = mix(a, b, i.position.y); p = vec4f(p.xy + vec2f(-d.y, d.x) * i.position.x * i.tail.w, p.zw);
  o.pos = glDepth(P.proj * p);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let t = textureSample(mapT, mapS, v.vUv);
  return vec4f((v.vTint * t.r * 2.2 + vec3f(t.a) * 0.55) * v.vThrough, 1.0);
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
    ['smoothing', 'f']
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
    let push = textureSampleLevel(heatT, heatS, v.vUv, 0.0).rg - 0.501961;
    uv = clamp(uv + push * D.haze, vec2f(0.0), vec2f(1.0));
  }
  var c: vec3f;
  if (D.smoothing > 0.5) { c = smoothEdges(uv); } else { c = textureSampleLevel(sceneT, sceneS, uv, 0.0).rgb; }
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
  @location(0) eye: vec3f, @location(1) local: vec3f, @location(2) tile: vec2f, @location(3) tint: vec3f, @location(4) through: f32
}
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let basis = mat3x3f(D.modelView[0].xyz, D.modelView[1].xyz, D.modelView[2].xyz);
  o.eye = -(D.modelView[3].xyz * basis) / dot(basis[0], basis[0]);
  o.local = i.position;
  o.tile = i.uv;
  o.tint = i.tint;
  o.through = throughCloud((D.model * vec4f(i.position, 1.0)).xyz);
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
  return vec4f(mix(P.fogTint, surface, v.through), 1.0);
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
struct VOut { @builtin(position) pos: vec4f, @location(0) field: vec2f, @location(1) through: f32 }
@vertex fn vs(@location(0) position: vec3f) -> VOut {
  return VOut(glDepth(P.proj * D.modelView * vec4f(position, 1.0)), position.xy / 0.948, throughCloud((D.model * vec4f(position, 1.0)).xyz));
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
  return vec4f(light * v.through, 1.0);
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

// game/wingvapor.js
const wingVapor = simple({
  name: 'wingVapor',
  match: m => m.isShaderMaterial && m.name === 'wingVapor',
  vertex: () => [['position', 3, 0]],
  perInstance: ['from', 'to', 'fromWay', 'toWay', 'look'].map((field, i) => [field, 4, i + 1]),
  params: [['tint', 'c3']],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) start: vec4f, @location(2) end: vec4f, @location(3) startWay: vec4f, @location(4) endWay: vec4f, @location(5) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vPlace: vec4f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let y = i.position.y; let at = mix(i.start, i.end, y); let run = mix(i.startWay, i.endWay, y);
  let p = (P.view * vec4f(at.xyz, 1.0)).xyz; let way = (P.view * vec4f(run.xyz, 0.0)).xyz;
  let far = max(length(p), 1e-3); let wide = max(at.w, far * 0.0008);
  var side = cross(way, p / far); let l = length(side);
  if (l > 1e-4) { side = side / l; } else { side = vec3f(1.0, 0.0, 0.0); }
  let seen = smoothstep(1.5, 9.0, far / (1.0 + at.w)) * smoothstep(0.03, 0.2, l) * mix(0.35, 1.0, at.w / wide);
  o.vPlace = vec4f(i.position.x, mix(i.look.x, i.look.y, y), run.w * seen, i.look.z);
  o.pos = glDepth(P.proj * vec4f(p + side * i.position.x * wide, 1.0));
  return o;
}
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453); }
fn wisp(p: vec2f) -> f32 {
  let i = floor(p); let r = fract(p); let f = r * r * (3.0 - 2.0 * r);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), f.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), f.x), f.y);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let x = v.vPlace.x; let g = max(0.0, 1.0 - x * x); let thick = v.vPlace.z;
  let torn = wisp(vec2f(v.vPlace.y * 0.5 + v.vPlace.w, x * 1.3)) * 0.65 + wisp(vec2f(v.vPlace.y * 1.3 + v.vPlace.w, x * 2.7 + 5.0)) * 0.35;
  let a = g * smoothstep(1.0 - thick, 1.75 - thick, torn + g * 0.45) * min(1.0, thick * 1.6);
  return vec4f(D.tint * (0.8 + 0.3 * torn), a);
}`
});

// game/hullsoot.js
const hullSoot = simple({
  name: 'hullSoot',
  match: m => m.isShaderMaterial && m.name === 'hullSoot',
  vertex: () => [
    ['position', 3, 0],
    ['soot', 1, 1]
  ],
  params: [['color', 'c3']],
  code: () => `
struct VOut { @builtin(position) pos: vec4f, @location(0) vSoot: f32 }
@vertex fn vs(@location(0) position: vec3f, @location(1) soot: f32) -> VOut {
  var o: VOut;
  let p = D.modelView * vec4f(position, 1.0); o.pos = glDepth(P.proj * vec4f(p.xyz * 0.9992, 1.0)); o.vSoot = soot;
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f { return vec4f(D.color, v.vSoot); }`
});

// game/waterwake.js
const waterWake = simple({
  name: 'waterWake',
  match: m => m.isShaderMaterial && m.name === 'waterWake',
  vertex: () => [['position', 3, 0]],
  perInstance: ['from', 'to', 'fromThrow', 'toThrow', 'look', 'fromTurn', 'toTurn'].map((field, i) => [field, 4, i + 1]),
  params: [
    ['tint', 'c3'],
    ['own', 'v4'],
    ['sun', 'v4']
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) start: vec4f, @location(2) end: vec4f, @location(3) startThrow: vec4f, @location(4) endThrow: vec4f, @location(5) look: vec4f, @location(6) startTurn: vec4f, @location(7) endTurn: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vPlace: vec4f, @location(1) vLook: vec4f, @location(2) vFace: vec3f, @location(3) vAway: vec4f }
fn aside(t: f32) -> f32 { return (1.0 - exp(-1.5 * t)) / 1.5; }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let x = i.position.x; let y = i.position.y; let at = mix(i.start, i.end, x); let thrown = mix(i.startThrow, i.endThrow, x);
  let t = at.w; var z = 0.45; let c = y * 2.0 - 1.0; var wet = 1.0; var above = 0.0; var off = thrown.xy * thrown.z * c;
  if (i.look.z < 0.5) {
    z = thrown.z * y * t - 31.0 * t * t;
    above = z;
    wet = smoothstep(0.0, 0.3, t);
    z = max(z, 0.2);
    off = thrown.xy * (pow(y, 1.6) + 0.1) * aside(t);
  }
  let p = vec3f(at.xy + off, at.z + z); let away = p - P.cameraPosition; let far = length(away);
  wet *= smoothstep(3.0, 18.0, far);
  let rises = vec3f(thrown.xy * 1.6 * pow(max(y, 0.02), 0.6) * aside(t), thrown.z * t) + vec3f(0.0, 0.0, 1e-3);
  let turn = mix(i.startTurn, i.endTurn, x);
  let along = vec3f(turn.xy + thrown.xy * (pow(y, 1.6) + 0.1) * exp(-1.5 * t) * turn.z, turn.w * y * t + (thrown.z * y - 62.0 * t) * turn.z);
  let face = cross(along, rises);
  o.vFace = face / max(length(face), 1e-6); o.vAway = vec4f(away, above);
  if (D.own.w > 0.0) {
    let line = D.own.xyz - P.cameraPosition; let k = dot(away, line) / max(dot(line, line), 1e-3);
    wet *= 1.0 - 0.88 * smoothstep(0.0, 0.25, k) * (1.0 - smoothstep(0.85, 1.3, k)) * (1.0 - smoothstep(0.0, 9.0, length(away - line * k) - D.own.w * k * 0.5));
  }
  o.vPlace = vec4f(mix(i.look.x, i.look.y, x), y, t, thrown.w * wet);
  o.vLook = vec4f(i.look.z, i.look.w, D.sun.w * pow(max(dot(away / max(far, 1e-3), D.sun.xyz), 0.0), 5.0), 1.0 - smoothstep(120.0, 700.0, far));
  o.pos = glDepth(P.proj * P.view * vec4f(p, 1.0));
  return o;
}
fn hash(p: vec2f) -> f32 { var q = fract(p * vec2f(0.1031, 0.1137)); q += dot(q, q.yx + 33.33); return fract((q.x + q.y) * q.x); }
fn wisp(p: vec2f) -> f32 {
  let i = floor(p); let r = fract(p); let f = r * r * (3.0 - 2.0 * r);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), f.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), f.x), f.y);
}
fn turned(p: vec2f) -> f32 { return wisp(vec2f(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8)); }
fn drop(p: vec2f) -> f32 {
  let i = floor(p); let k = hash(i + vec2f(31.0, 7.0)); let l = hash(i + vec2f(5.0, 53.0)); let size = 0.08 + 0.14 * k;
  return (1.0 - smoothstep(size * 0.4, size, length(p - i - 0.5 - (vec2f(k, l * 1.8 - 0.8) - 0.5) * 0.56))) * smoothstep(0.45, 0.6, l);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let a = v.vPlace.x; let y = v.vPlace.y; let t = v.vPlace.z; let seed = v.vLook.y; var thick = 0.0; var light = 1.0;
  if (v.vLook.x < 0.5) {
    let s = a + (wisp(vec2f(a * 0.1, y + seed)) - 0.5) * 8.0 * y + (turned(vec2f(a * 0.4, y * 2.0 + seed)) - 0.5) * 2.0;
    let old = t / 1.15; let top = wisp(vec2f(s * 0.22, y * 1.5 + seed + 7.0)) * 0.42 + 0.56; let h = y / top;
    let torn = turned(vec2f(s * 0.3, h * 1.9 + seed)) * 0.5 + turned(vec2f(s * 0.7, h * 4.5 - t * 2.0)) * 0.3 + turned(vec2f(h * 9.0 + seed, s * 1.5)) * 0.2;
    let need = 0.2 + 0.36 * h + 0.24 * old;
    let sheet = smoothstep(need, need + 0.4, torn) * (1.0 - 0.55 * h);
    let drops = drop(vec2f(a * 1.5 + h * 11.0, h * 17.0 - a)) * (1.0 - 0.5 * old) * smoothstep(need - 0.2, need + 0.12, torn) * v.vLook.w;
    let mist = (0.22 + 0.24 * wisp(vec2f(s * 0.22, h * 1.4 + t))) * (1.0 - h) * (1.0 - 0.4 * old);
    thick = (0.6 * sheet + 0.7 * drops + max(mist, 0.0)) * (1.0 - smoothstep(0.8, 1.0, h)) * (1.0 - old * old) * smoothstep(0.0, 0.2, y);
    thick *= smoothstep(0.06, 0.5, abs(dot(v.vFace, v.vAway.xyz)) / max(length(v.vFace) * length(v.vAway.xyz), 1e-4));
    thick *= smoothstep(0.0, 2.5, v.vAway.w) * smoothstep(4.0, 22.0, length(v.vAway.xyz));
    light = 0.92 + 0.12 * torn + 0.1 * drops + v.vLook.z * (1.0 - 0.6 * sheet);
  } else {
    let c = abs(y * 2.0 - 1.0); let old = t / 3.4;
    let torn = wisp(vec2f(a * 0.35, y * 3.0 + seed)) * 0.5 + wisp(vec2f(a * 0.95, y * 7.0 - seed)) * 0.3 + wisp(vec2f(a * 2.6, y * 17.0)) * 0.2;
    let need = 0.12 + 0.42 * old + 0.2 * c;
    thick = smoothstep(need, need + 0.38, torn) * (1.0 - c * c) * (1.0 - old) * smoothstep(0.0, 0.1, t);
  }
  return vec4f(D.tint * light, clamp(thick * v.vPlace.w, 0.0, 0.78));
}`
});

// game/enginewake.js
const engineWake = simple({
  name: 'engineWake',
  match: m => m.isShaderMaterial && m.name === 'engineWake',
  vertex: () => [['position', 3, 0]],
  perInstance: ['from', 'to', 'fromThrow', 'toThrow', 'look', 'fromTurn', 'toTurn'].map((field, i) => [field, 4, i + 1]),
  params: [
    ['tint', 'c3'],
    ['own', 'v4'],
    ['sun', 'v4']
  ],
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) start: vec4f, @location(2) end: vec4f, @location(3) startThrow: vec4f, @location(4) endThrow: vec4f, @location(5) look: vec4f, @location(6) startTurn: vec4f, @location(7) endTurn: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vPlace: vec4f, @location(1) vLook: vec4f, @location(2) vFace: vec3f, @location(3) vAway: vec4f }
fn aside(t: f32) -> f32 { return (1.0 - exp(-1.5 * t)) / 1.5; }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let x = i.position.x; let y = i.position.y; let at = mix(i.start, i.end, x); let thrown = mix(i.startThrow, i.endThrow, x);
  let t = at.w; var z = 0.45; let c = y * 2.0 - 1.0; var wet = 1.0; var above = 0.0; var off = thrown.xy * thrown.z * c;
  let turn = mix(i.startTurn, i.endTurn, x); let ahead = turn.xy / max(length(turn.xy), 1e-3); var back = vec2f(0.0);
  above = thrown.z * c;
  if (i.look.z > 1.5) {
    z = thrown.z * y * (0.35 + 0.65 * (1.0 - exp(-1.6 * t)));
    above = z;
    off = thrown.xy * (0.4 + y) * aside(t);
  } else if (i.look.z < 0.5) {
    z = thrown.z * y * t - 31.0 * t * t;
    above = z;
    wet = smoothstep(0.0, 0.3, t);
    z = max(z, 0.2);
    back = -ahead * 34.0 * y * y;
    off = thrown.xy * (pow(y, 1.6) + 0.1) * aside(t) + back * aside(t);
  }
  let p = vec3f(at.xy + off, at.z + z); let away = p - P.cameraPosition; let far = length(away);
  wet *= smoothstep(3.0, 18.0, far);
  let rises = vec3f((thrown.xy * 1.6 * pow(max(y, 0.02), 0.6) + back * 2.0 / max(y, 0.02)) * aside(t), thrown.z * t) + vec3f(0.0, 0.0, 1e-3);
  let along = vec3f(turn.xy + thrown.xy * (pow(y, 1.6) + 0.1) * exp(-1.5 * t) * turn.z, turn.w * y * t + (thrown.z * y - 62.0 * t) * turn.z);
  let face = cross(along, rises);
  o.vFace = face / max(length(face), 1e-6); o.vAway = vec4f(away, above);
  if (D.own.w > 0.0) {
    let line = D.own.xyz - P.cameraPosition; let k = dot(away, line) / max(dot(line, line), 1e-3);
    wet *= 1.0 - 0.88 * smoothstep(0.0, 0.25, k) * (1.0 - smoothstep(0.85, 1.3, k)) * (1.0 - smoothstep(0.0, 9.0, length(away - line * k) - D.own.w * k * 0.5));
  }
  o.vPlace = vec4f(mix(i.look.x, i.look.y, x), y, t, thrown.w * wet);
  o.vLook = vec4f(i.look.z, i.look.w, D.sun.w * pow(max(dot(away / max(far, 1e-3), D.sun.xyz), 0.0), 5.0), 1.0 - smoothstep(120.0, 700.0, far));
  o.pos = glDepth(P.proj * P.view * vec4f(p, 1.0));
  return o;
}
fn hash(p: vec2f) -> f32 { var q = fract(p * vec2f(0.1031, 0.1137)); q += dot(q, q.yx + 33.33); return fract((q.x + q.y) * q.x); }
fn wisp(p: vec2f) -> f32 {
  let i = floor(p); let r = fract(p); let f = r * r * (3.0 - 2.0 * r);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), f.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), f.x), f.y);
}
fn turned(p: vec2f) -> f32 { return wisp(vec2f(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8)); }
fn drop(p: vec2f) -> f32 {
  let i = floor(p); let k = hash(i + vec2f(31.0, 7.0)); let l = hash(i + vec2f(5.0, 53.0)); let size = 0.1 + 0.14 * k;
  return (1.0 - smoothstep(0.0, size, length(p - i - 0.5 - (vec2f(k, l * 1.8 - 0.8) - 0.5) * 0.56))) * smoothstep(0.45, 0.6, l);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let a = v.vPlace.x; let y = v.vPlace.y; let t = v.vPlace.z; let seed = v.vLook.y; var thick = 0.0; var light = 1.0;
  if (v.vLook.x > 1.5) {
    let old = t / 2.8; let soft = turned(vec2f(a * 0.05 + seed, y * 1.3 - t * 0.15)) * 0.6 + turned(vec2f(a * 0.13 + t * 0.2, y * 2.6 + seed)) * 0.4;
    thick = smoothstep(0.22, 0.75, soft) * smoothstep(0.0, 0.25, y) * (1.0 - y) * (1.0 - y * y) * 1.6 * smoothstep(0.1, 0.7, t) * (1.0 - old) * smoothstep(10.0, 50.0, length(v.vAway.xyz));
    thick *= (1.0 - 0.94 * smoothstep(0.06, 0.34, -v.vAway.z / max(length(v.vAway.xyz), 1e-3))) * smoothstep(0.3, 0.62, turned(vec2f(a * 0.035 - seed, y * 0.7 + seed * 1.3)));
    thick *= smoothstep(0.03, 0.3, abs(dot(v.vFace, v.vAway.xyz)) / max(length(v.vFace) * length(v.vAway.xyz), 1e-4));
    light = 0.96 + v.vLook.z;
  } else if (v.vLook.x < 0.5) {
    let old = t / 1.8; let s = a + (turned(vec2f(a * 0.09, y * 2.0 + seed)) - 0.5) * 12.0 * y; let high = y * 26.0;
    let top = wisp(vec2f(s * 0.13, seed + 7.0)) * 0.42 + 0.56; let h = y / top;
    let torn = turned(vec2f(s * 0.16 + seed, high * 0.15)) * 0.5 + turned(vec2f(s * 0.41, high * 0.36 + seed)) * 0.3 + turned(vec2f(s * 1.05 + seed, high * 0.8)) * 0.2;
    let need = 0.16 + 0.3 * h + 0.34 * old;
    let sheet = smoothstep(need, need + 0.34, torn) * (1.0 - 0.4 * h) * (0.32 + 0.68 * smoothstep(0.32, 0.74, turned(vec2f(s * 0.62 + torn * 5.0, high * 0.17 - seed)) * 0.55 + turned(vec2f(s * 1.7 - seed, high * 0.5 + torn * 4.0)) * 0.45));
    let drops = (drop(vec2f(s * 0.95 + seed, high * 0.8)) + 0.7 * drop(vec2f(s * 1.9, high * 1.55 + seed))) * smoothstep(need - 0.26, need + 0.06, torn) * v.vLook.w * (0.3 + 0.7 * smoothstep(12.0, 60.0, length(v.vAway.xyz)));
    let mist = (0.16 + 0.2 * turned(vec2f(s * 0.12, h * 1.4 + t))) * (1.0 - h) * (1.0 - 0.5 * old);
    thick = (0.72 * sheet + 0.75 * drops + max(mist, 0.0)) * (1.0 - smoothstep(0.8, 1.0, h)) * (1.0 - old * old * old) * smoothstep(0.0, 0.16, y);
    thick *= smoothstep(0.06, 0.5, abs(dot(v.vFace, v.vAway.xyz)) / max(length(v.vFace) * length(v.vAway.xyz), 1e-4));
    thick *= smoothstep(0.0, 2.5, v.vAway.w) * smoothstep(4.0, 22.0, length(v.vAway.xyz));
    light = 0.92 + 0.12 * torn + 0.1 * drops + v.vLook.z * (1.0 - 0.6 * sheet);
  } else {
    let drawn = select(1.0, 0.3, v.vLook.x > 1.1);
    let old = t / 3.4; let over = v.vAway.w; let c = min(1.0, abs(y * 2.0 - 1.0) * (0.6 + 1.1 * turned(vec2f(a * 0.08 - seed, y * 1.5 + seed))));
    let torn = turned(vec2f(a * 0.11 * drawn + seed, over * 0.13)) * 0.45 + turned(vec2f(a * 0.29 * drawn, over * 0.33 - seed)) * 0.33 + turned(vec2f(a * 0.7 + seed, over * 0.95)) * 0.22;
    let broken = smoothstep(0.36, 0.7, turned(vec2f(a * 0.05 * drawn + seed, seed * 1.7 + over * 0.05)));
    let need = 0.12 + 0.4 * old + 0.5 * c + 0.4 * broken + 0.2 * (1.0 - drawn);
    // (open like lace, or a patch would be one smooth white shape)
    let lace = 1.0 - abs(2.0 * turned(vec2f(a * 0.8 * drawn + seed + torn * 3.0, over * 1.0)) - 1.0) * 0.6 - abs(2.0 * turned(vec2f(a * 2.3 * drawn, over * 2.6 + seed + torn * 4.0)) - 1.0) * 0.4;
    thick = smoothstep(need, need + 0.36, torn) * (1.0 - c * c) * (1.0 - old) * smoothstep(0.0, 0.1, t) * (1.0 - 0.45 * broken) * (1.0 + 0.9 * exp(-2.2 * t)) * (0.42 + 0.58 * smoothstep(0.36, 0.86, lace)) * (0.55 + 0.45 * drawn);
  }
  return vec4f(D.tint * light, clamp(thick * v.vPlace.w, 0.0, 0.78));
}`
});

// game/effectcards.js
const effectCard = simple({
  name: 'effectCard',
  match: m => m.isShaderMaterial && m.name === 'effectCard',
  textures: ['map'],
  soft: true,
  vertex: () => [['position', 3, 0]],
  perInstance: ['center', 'tint', 'shape', 'way'].map((field, i) => [field, 4, i + 1]),
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) center: vec4f, @location(2) tint: vec4f, @location(3) shape: vec4f, @location(4) way: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vTint: vec4f, @location(2) vLook: vec2f, @location(3) vView: vec2f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vUv = (vec2f(i.shape.y % 4.0, floor(i.shape.y / 4.0)) + i.position.xy * 0.49 + 0.5) / vec2f(4.0, 3.0);
  o.vTint = i.tint; o.vLook = vec2f(i.shape.w, i.way.w);
  let q = i.position.xy * i.center.w * vec2f(1.0, i.shape.z); let c = cos(i.shape.x); let s = sin(i.shape.x);
  var at = P.view * vec4f(i.center.xyz, 1.0);
  if (i.way.w > 1.5) {
    let n = i.way.xyz; let e = normalize(select(vec3f(-n.y, n.x, 0.0), vec3f(1.0, 0.0, 0.0), abs(n.z) > 0.98)); let f = cross(n, e);
    at = P.view * vec4f(i.center.xyz + e * (q.x * c - q.y * s) + f * (q.x * s + q.y * c), 1.0);
  } else {
    var up = vec2f(-s, c); var tall = 1.0;
    if (i.way.w > 0.5) { let run = (P.view * vec4f(i.way.xyz, 0.0)).xy; let l = length(run); up = select(up, run / max(l, 1e-4), l > 0.05); tall = max(l, 0.4); }
    at = vec4f(at.xy + vec2f(up.y, -up.x) * q.x + up * q.y * tall, at.zw);
  }
  o.vView = vec2f(-at.z, i.center.w);
  o.pos = glDepth(P.proj * at);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let t = textureSample(mapT, mapS, v.vUv);
  let a = clamp(t.g * v.vTint.a, 0.0, 1.0) * select(softFade(v.pos, v.vView), 1.0, v.vLook.y > 1.5);
  let hot = clamp((0.88 - v.vLook.x) * 20.0, 0.0, 1.0) * t.r * t.r * t.r;
  return vec4f((v.vTint.rgb * (0.3 + 0.9 * t.r) + vec3f(1.0, 0.72, 0.36) * hot) * a, a * v.vLook.x);
}`
});

// game/portalview.js
const portalFace = simple({
  name: 'portalFace',
  match: m => m.isShaderMaterial && m.name === 'portalFace',
  params: [['time', 'f']],
  vertex: () => [['position', 3, 0]],
  perInstance: ['center', 'facing', 'rim', 'deep'].map((field, i) => [field, 4, i + 1]),
  code: () => `
struct VIn { @location(0) position: vec3f, @location(1) center: vec4f, @location(2) facing: vec4f, @location(3) rim: vec4f, @location(4) deep: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vRim: vec4f, @location(2) vDeep: vec4f, @location(3) vSeed: f32 }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.vUv = i.position.xy; o.vRim = i.rim; o.vDeep = i.deep; o.vSeed = i.facing.w;
  let at = i.center.xyz + vec3f(-i.facing.y, i.facing.x, 0.0) * i.position.x * i.center.w + vec3f(0.0, 0.0, 1.0) * i.position.y * i.center.w;
  o.pos = glDepth(P.proj * P.view * vec4f(at, 1.0));
  return o;
}
fn grain(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn wrap(x: f32, cells: f32) -> f32 { return x - cells * floor((x + 0.5) / cells); }
fn noise(p: vec2f, cells: f32) -> f32 {
  let i = floor(p); var f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  let x0 = wrap(i.x, cells); let x1 = wrap(i.x + 1.0, cells);
  return mix(mix(grain(vec2f(x0, i.y)), grain(vec2f(x1, i.y)), f.x), mix(grain(vec2f(x0, i.y + 1.0)), grain(vec2f(x1, i.y + 1.0)), f.x), f.y);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let away = length(v.vUv); let turn = atan2(v.vUv.y, v.vUv.x) / 6.2831853 + 0.5; let t = D.time + v.vSeed;
  let edge = 0.9 + 0.06 * noise(vec2f(turn * 14.0, t * 0.9), 14.0) + 0.04 * noise(vec2f(turn * 37.0, t * 1.7), 37.0);
  if (away > edge) { discard; }
  let swirl = turn + 0.35 * log(away + 0.06) - t * 0.03;
  let broad = noise(vec2f(swirl * 7.0, away * 2.5 - t * 0.35), 7.0);
  let middle = noise(vec2f(swirl * 19.0, away * 5.0 - t * 0.6), 19.0);
  let fine = noise(vec2f(swirl * 43.0, away * 7.0 - t * 0.9), 43.0);
  let light = smoothstep(0.42, 0.85, broad * 0.5 + middle * 0.32 + fine * 0.18) * (0.35 + 0.65 * away) + 0.55 * exp(-away * away * 7.0);
  var color = v.vDeep.rgb * (0.45 + 0.9 * broad) + mix(v.vRim.rgb, vec3f(1.0), 0.35 * light) * light * v.vDeep.a;
  let inside = (edge - away) / v.vRim.a;
  color = mix(color, v.vRim.rgb * 1.1, exp(-inside * inside * 2.2) * 0.85) + vec3f(0.8, 0.9, 1.0) * exp(-inside * inside * 22.0) * (0.6 + 0.4 * middle);
  return vec4f(color, 1.0);
}`
});

families.push(
  engineFlames,
  wingVapor,
  waterWake,
  engineWake,
  hullSoot,
  effectCard,
  portalFace,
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
