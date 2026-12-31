// The materials of nebulae and ion storms as solid clouds for WebGPU: the same as in game/fieldcloudmaterials.js, found by
// their names, and explained there. Loaded only by a battle that has such clouds (game/fieldclouds.js).
import { HULL_SHINE } from '../game/fieldcloudmaterials.js';
import { families, simple } from './programs.js';

const named = name => material => material.isShaderMaterial && material.name === name;
const NOISE = `
fn noise(p: vec3f) -> f32 {
  let cell = floor(p); var f = p - cell; f = f * f * (3.0 - 2.0 * f);
  let both = textureSampleLevel(grainT, grainS, (cell.xy + vec2f(37.0, 239.0) * cell.z + f.xy + 0.5) / 256.0, 0.0).rg;
  return mix(both.x, both.y, f.z);
}
fn most(color: vec3f) -> f32 { return max(color.r, max(color.g, color.b)); }`;

const fill = simple({
  name: 'fieldCloudFill',
  match: named('fieldCloudFill'),
  textures: ['map', 'grain'],
  params: [
    ['size', 'c3'],
    ['seed', 'f'],
    ['sun', 'c3'],
    ['rough', 'f'],
    ['edge', 'f']
  ],
  vertex: () => [
    ['position', 3, 0],
    ['uv', 2, 1]
  ],
  code: () => `
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f }
@vertex fn vs(@location(0) position: vec3f, @location(1) uv: vec2f) -> VOut {
  var o: VOut; o.vUv = uv; o.pos = glDepth(vec4f(position.xy, 0.0, 1.0)); return o;
}
const TURN = mat3x3f(0.0, -0.8, -0.6, 0.8, 0.36, -0.48, 0.6, -0.48, 0.64);
${NOISE}
fn cloudAt(p: vec3f) -> vec4f {
  var w = TURN * (p * D.size + D.seed);
  let bent = w * 0.8 + (noise(w * 1.7 + 12.0) - 0.5) * vec3f(1.3, -1.1, 1.2);
  let off = vec2f(noise(bent + 3.0), noise(TURN * bent + 40.0)) - 0.5;
  w += vec3f(off * 1.9, (off.x - off.y) * 1.5) + (noise(w * 3.1 + 90.0) - 0.5) * vec3f(0.35, -0.3, 0.3);
  var v = TURN * w * 2.3 + 7.0;
  var folds = (noise(w * 1.05) * 0.62 + noise(v) * 0.38 - 0.5) * 3.4; var much = mix(0.25, 1.7, smoothstep(0.35, 0.68, noise(w * 0.65 + 55.0)));
  for (var i = 0.0; i < D.rough; i += 1.0) { v = TURN * v * 2.05 + 11.0; folds += (noise(v) - 0.5) * much; much *= 0.65; }
  let inField = p / D.edge; let low = TURN * (inField * 1.15 + D.seed * vec3f(1.0, 1.7, 0.6)) + vec3f(off, off.x - off.y) * 1.6;
  let bulge = noise(low) * 0.6 + noise(TURN * low * 2.3 + 9.0) * 0.4 - 0.5; let deep = 1.2 + 0.55 * bulge - length(inField);
  let heap = noise(w * 0.45 + 17.0) - 0.5; let body = deep * 2.4 + heap * 1.1 + folds * (0.34 + 0.3 * clamp(deep, 0.0, 1.0));
  return vec4f(smoothstep(0.0, 1.25, body) * smoothstep(0.0, 0.25, 1.0 - dot(p, p)), body, off);
}
@fragment fn fs(o: VOut) -> @location(0) vec4f {
  let spot = o.vUv * vec2f(8.0, 12.0); let slice = floor(spot);
  let p = vec3f((spot - slice) * 2.0 - 1.0, (slice.y * 8.0 + slice.x + 0.5) / 48.0 - 1.0);
  let here = cloudAt(p); let thick = here.x;
  let lit = exp(-1.5 * cloudAt(p + D.sun * 0.22 / D.size).x - 1.1 * cloudAt(p + D.sun * 0.6 / D.size).x);
  let w = TURN * (p * D.size + D.seed) + vec3f(here.zw * 1.9, (here.z - here.w) * 1.5);
  let thread = 1.0 - abs(2.0 * noise(TURN * w * 6.1 + 23.0) - 1.0); let dust = smoothstep(0.5, 0.72, noise(w * 1.7 + 70.0) * 0.7 + noise(w * 5.1 + 5.0) * 0.3);
  let sheet = (abs(p.z + 0.5 * here.z) - 0.42 - 0.3 * here.w) / 0.15;
  let glow = (0.12 + exp(-sheet * sheet)) * smoothstep(-2.6, 0.2, here.y) * smoothstep(0.0, 0.35, 1.0 - dot(p, p));
  let at = p.xy * 0.33 + 0.5 + here.zw * 0.24 + (smoothstep(-0.35, 0.35, p.z) - 0.5) * vec2f(0.32, 0.2);
  var color = textureSampleLevel(mapT, mapS, at, log2(f32(textureDimensions(mapT).x) / 32.0)).rgb; let full = color / max(most(color), 0.03);
  let strong = most(color); let vivid = smoothstep(0.1, 0.4, 1.0 - min(full.r, min(full.g, full.b)));
  color -= 0.8 * min(color.r, min(color.g, color.b));
  let top = most(color);
  color = mix(pow(full, vec3f(1.3)), pow(color / max(top, 0.03), vec3f(2.6)), 0.5 * vivid) * clamp(max(top * 2.4, strong * 0.6), 0.2, 1.0);
  let threads = 2.6 * (1.0 - thick) * thread * thread * thread * smoothstep(0.45, 0.7, noise(w * 0.9 + 31.0));
  let light = thick * (0.26 + 1.25 * lit + 0.9 * thick * thick * thick + threads) * (1.0 - 0.85 * dust);
  let shown = light * (color + 0.1 * smoothstep(0.8, 1.8, light)) + 0.4 * glow * color;
  return vec4f(sqrt(clamp(shown / 3.0, vec3f(0.0), vec3f(1.0))), clamp((thick * (0.9 + 2.4 * dust) + 0.3 * glow) / 5.0, 0.0, 1.0));
}`
});

// How far off things are is known here, so the way ends at a hull inside the cloud. But the depth has half the dots of the
// screen, and each is that of the nearest of four: by it alone every hull has a dark, stepped edge. So a cloud is drawn twice,
// both times at the very back of the picture, and the depth test sorts the dots of the screen: `part` 1 is what nothing is
// drawn on, the sky, and 2 is the rest, the hulls. 0 is without the depth.
const cloud = simple({
  name: 'fieldCloud',
  match: named('fieldCloud'),
  textures: ['slices', 'grain'],
  soft: true,
  params: [
    ['eye', 'c3'],
    ['density', 'f'],
    ['size', 'c3'],
    ['look', 'v4'],
    ['part', 'f']
  ],
  vertex: () => [['position', 3, 0]],
  code: () => `
const HULL_SHINE = ${HULL_SHINE};
struct VOut { @builtin(position) pos: vec4f, @location(0) vPlace: vec3f, @location(1) vAhead: f32 }
@vertex fn vs(@location(0) position: vec3f) -> VOut {
  var o: VOut; let p = D.modelView * vec4f(position, 1.0);
  o.vPlace = position; o.vAhead = -p.z; o.pos = glDepth(P.proj * p);
  if (D.part > 0.0) { o.pos.z = o.pos.w * 0.9999999; }
  return o;
}
${NOISE}
fn threadsAt(q: vec3f, far: f32) -> f32 {
  if (far <= 0.1) { return 0.0; }
  let wide = noise(q * 4.3) - 0.5; let w = q + wide * vec3f(0.24, -0.2, 0.22); let small = noise(w * 9.7) - 0.5;
  let all = 0.75 * wide + (1.0 - smoothstep(18.0, 45.0, far)) * small + (1.0 - smoothstep(8.0, 20.0, far)) * (0.7 + small) * (noise(w.yzx * 22.0 + small * 0.9) - 0.5);
  return all * smoothstep(0.1, 1.2, far);
}
fn fineAt(ray: vec3f, share: f32, ahead: f32, light: vec3f) -> f32 {
  if (D.look.x < 10.5 || most(light) < 0.012) { return 1.0; }
  let start = D.eye * D.size; let way = ray * D.size; let side = sign(way); let middle = side * max(D.size * share, side * start + ahead); let far = length(way); var all = 0.0;
  var face = way * way / (far * far); face *= face; face *= face; face = max(face / (face.x + face.y + face.z) - 0.1, vec3f(0.0)); face /= face.x + face.y + face.z;
  for (var i = 0; i < 3; i++) {
    if (face[i] <= 0.0) { continue; }
    let low = floor(middle[i]); let part = smoothstep(0.0, 1.0, middle[i] - low); let first = (low - start[i]) / way[i]; let second = (low + 1.0 - start[i]) / way[i];
    all += 1.2 * face[i] * ((1.0 - part) * threadsAt(start + way * first, far * first) + part * threadsAt(start + way * second, far * second));
  }
  let inside = min(1.0, D.look.w * 5.0);
  return max(0.0, 1.0 + (mix(1.7, 1.15, inside) - mix(1.2, 0.45, inside) * smoothstep(0.0, 0.7, most(light))) * all);
}
fn sliceAt(number: f32, at: vec2f) -> vec4f {
  let row = floor(number / 8.0);
  return textureSampleLevel(slicesT, slicesS, (vec2f(number - 8.0 * row, row) + at) / vec2f(8.0, 12.0), 0.0);
}
fn cloudAt(p: vec3f) -> vec4f {
  let at = clamp(p.xy * 0.5 + 0.5, vec2f(D.look.z), vec2f(1.0 - D.look.z));
  let z = p.z * 48.0 + 47.5; let low = clamp(floor(z), 0.0, 94.0);
  return mix(sliceAt(low, at), sliceAt(low + 1.0, at), clamp(z - low, 0.0, 1.0));
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let ray = v.vPlace - D.eye; let a = dot(ray, ray); let b = dot(D.eye, ray); var root = b * b - a * (dot(D.eye, D.eye) - 1.0);
  if (root <= 0.0) { discard; }
  root = sqrt(max(root, 0.0));
  let start = max((-b - root) / a, 0.0); var end = (-b + root) / a; let whole = end - start;
  var isSky = false; var shine = 1.0;
  if (D.part > 1.5) {
    let z = textureLoad(sceneD, min(vec2i(v.pos.xy * 0.5), vec2i(textureDimensions(sceneD)) - 1), 0).r;
    let solid = select(1e9, P.proj[3][2] / (z * 2.0 - 1.0 + P.proj[2][2]), z > 0.0 && z < 1.0);
    end = min(end, solid / max(v.vAhead, 1e-3)); shine = HULL_SHINE;
  } else if (D.part > 0.0) { isSky = true; }
  if (end <= start) { discard; }
  // (four dots side by side begin at four places of a step, and their mean is shown)
  let one = floor(v.pos.xy) - floor(v.pos.xy * 0.5) * 2.0; let begin = one.x * 0.5 + one.y * 0.25 + 0.125;
  let step1 = (end - start) / D.look.x; var t = start + step1 * begin; let way = length(ray * D.size) * step1 * min(1.0, 4.5 / D.size.x); let outside = 1.0 - D.look.w * 5.0;
  var clear = 1.0; var front = vec3f(0.0); var rear = vec3f(0.0);
  for (var i = 0.0; i < D.look.x; i += 1.0) {
    let here = cloudAt(D.eye + ray * t); var light = here.rgb * here.rgb * 3.0; let bright = most(light);
    light *= clear * way * mix(1.5, 1.9 * bright / (bright + 0.4), outside) * smoothstep(0.0, D.look.w, t);
    let back = smoothstep(0.3, 0.7, (t - start) / whole);
    front += light * (1.0 - back); rear += light * back;
    clear *= exp(-5.0 * D.density * here.a * way); t += step1;
  }
  let sum = front * fineAt(ray, -0.4, 1.5, front) + rear * fineAt(ray, 0.4, 4.0, rear);
  let raw = vec4f(shine * (1.0 - exp(-sum * D.look.y)), select(min(0.2, (1.0 - clear) * 0.3), 0.92 * (1.0 - clear), isSky));
  let shown = raw + most(raw.rgb) * most(raw.rgb) * vec4f(0.09, 0.13, 0.05, 0.0);
  let side = shown + dpdxFine(shown) * (0.5 - one.x);
  return max(side + dpdyFine(side) * (0.5 - one.y), vec4f(0.0));
}`
});

families.push(fill, cloud);
