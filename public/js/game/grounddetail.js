// The ground of a battle over land as craft see it that fly low: the <Ground_Detail> of the file of its maps. The land game's
// ground (terrain.js) is seen from high above. With this row its pictures do not show how they repeat, lie on slopes from the
// side instead of running down them, and stay sharp close by, and light and shade differ more. Only these battles get the
// other shader; its twin for WebGPU is below, and gpu/programs.js puts it into its own.
//
//   <Ground_Detail Close="1" Contrast="1.2" />
import { number } from './effectrows.js';

const PLAIN = { close: 1, contrast: 1.2 };

// { close, contrast } of a <Ground_Detail>, or null.
export const readGroundDetail = node =>
  node
    ? {
        close: Math.min(2, number(node, 'Close', PLAIN.close)),
        contrast: Math.min(2, Math.max(1, number(node, 'Contrast', PLAIN.contrast)))
      }
    : null;

// Both take the place of `layer` in the shader of the ground. detailed: close, contrast
export const DETAILED_LAYER_GLSL = `
  uniform vec2 detailed;
  float hills(vec2 at) {
    vec2 c = floor(at), f = fract(at); f = f * f * (3.0 - 2.0 * f);
    const vec2 K = vec2(12.9898, 78.233);
    vec4 h = fract(sin(vec4(dot(c, K), dot(c + vec2(1.0, 0.0), K), dot(c + vec2(0.0, 1.0), K), dot(c + 1.0, K))) * 4375.8545);
    return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
  }
  // one part of a picture, laid along U and V
  vec3 laid(float slot, vec3 U, vec3 V, vec2 part) {
    const vec3 Y = vec3(0.299, 0.587, 0.114);
    const mat2 FINER = mat2(17.3, 23.3, -23.3, 17.3);
    int i = int(slot + 0.5);
    vec2 at = vec2(dot(U, vWorld), dot(V, vWorld)) + part, gx = vec2(dot(U, dPx), dot(V, dPx)), gy = vec2(dot(U, dPy), dot(V, dPy));
    vec4 t = textureGrad(map, vec3(at, slot), gx, gy);
    vec3 b = textureGrad(bump, vec3(at, slot), gx, gy).xyz * 2.0 - 1.0;
    float away = distance(cameraPosition, vWorld), near = max(nearK, min(detailed.x, 1.0) * (1.0 - smoothstep(120.0, 900.0, away))), nearest = detailed.x * (1.0 - smoothstep(20.0, 220.0, away));
    if (near > 0.0) {
      vec3 whole = textureLod(map, vec3(at, slot), 9.0).rgb; float mean = max(dot(whole, Y), 0.04);
      // (this near its small faults of colour are spots of purple and blue: more of the colour it has as a whole)
      t.rgb = mix(t.rgb, whole * dot(t.rgb, Y) / mean, 0.35 * near + 0.45 * min(nearest, 1.0));
      t.rgb *= mix(1.0, clamp(dot(textureGrad(map, vec3(at * 7.0, slot), gx * 7.0, gy * 7.0).rgb, Y) / mean, 0.55, 1.6), near);
      b.xy += (textureGrad(bump, vec3(at * 7.0, slot), gx * 7.0, gy * 7.0).xy * 2.0 - 1.0) * near * 0.8;
      if (nearest > 0.0) {
        vec2 fx = FINER * gx, fy = FINER * gy;
        t.rgb *= mix(1.0, clamp(dot(textureGrad(map, vec3(FINER * at, slot), fx, fy).rgb, Y) / mean, 0.55, 1.6), min(nearest, 1.0) * 0.8);
        b.xy += (textureGrad(bump, vec3(FINER * at, slot), fx, fy).xy * 2.0 - 1.0) * nearest * 0.6;
      }
      b = normalize(b);
    }
    vec3 T = normalize(U - n * dot(U, n)), B = normalize(V - n * dot(V, n)), bent = T * b.x + B * b.y + n * b.z;
    float shine = clamp(dot(bent, normalize(toEye + sunDir)), 0.0, 1.0); shine *= shine; shine *= shine; shine *= shine; shine *= shine;
    vec3 light = sunColor * clamp(dot(bent, sunDir), 0.0, 1.0) + soft;
    light *= pow(clamp(dot(light, Y) / max(dot(sunColor * max(sunDir.z, 0.2) + soft, Y), 0.01), 0.2, 2.0), (detailed.y - 1.0) * 2.0);
    return t.rgb * light * matDiffuse[i] + t.a * shine * 0.5 * sunColor * matSpecular[i];
  }
  // a picture, of which another part goes on every so far
  vec3 spread(float slot, vec3 U, vec3 V) {
    const vec2 NEXT = vec2(0.387, 0.619);
    float part = 6.0 * hills(vec2(dot(U, vWorld), dot(V, vWorld)) * 0.4 + slot * 7.0), share = smoothstep(0.4, 0.6, fract(part));
    vec3 c = vec3(0.0);
    if (share < 1.0) c += laid(slot, U, V, floor(part) * NEXT) * (1.0 - share);
    if (share > 0.0) c += laid(slot, U, V, (floor(part) + 1.0) * NEXT) * share;
    return c;
  }
  vec3 layer(float slot) {
    int i = int(slot + 0.5);
    vec3 U = texU[i].xyz, V = texV[i].xyz, c = vec3(0.0);
    float size = length(U), top = smoothstep(0.5, 0.64, abs(dot(n, cross(U, V))) / (size * size)), turned = smoothstep(0.42, 0.58, abs(n.x) / max(abs(n.x) + abs(n.y), 0.0001)), flatter = (1.0 - top) * smoothstep(0.5, 0.64, n.z), side = 1.0 - top - flatter;
    // (a picture that hangs down a wall of the map is laid flat where that wall runs out into level ground, or it is drawn out there)
    if (top > 0.0) c += spread(slot, U, V) * top;
    if (flatter > 0.0) c += spread(slot, vec3(size, 0.0, 0.0), vec3(0.0, size, 0.0)) * flatter;
    if (side > 0.0 && turned > 0.0) c += spread(slot, vec3(0.0, size, 0.0), vec3(0.0, 0.0, -size)) * side * turned;
    if (side > 0.0 && turned < 1.0) c += spread(slot, vec3(size, 0.0, 0.0), vec3(0.0, 0.0, -size)) * side * (1.0 - turned);
    return c;
  }`;

export const DETAILED_LAYER_WGSL = `
fn hills(at: vec2f) -> f32 {
  let c = floor(at); var f = fract(at); f = f * f * (3.0 - 2.0 * f);
  let K = vec2f(12.9898, 78.233);
  let h = fract(sin(vec4f(dot(c, K), dot(c + vec2f(1.0, 0.0), K), dot(c + vec2f(0.0, 1.0), K), dot(c + 1.0, K))) * 4375.8545);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
fn laid(i: i32, U: vec3f, V: vec3f, part: vec2f) -> vec3f {
  let detailed = T.side.zw; let Y = vec3f(0.299, 0.587, 0.114);
  let FINER = mat2x2f(17.3, 23.3, -23.3, 17.3);
  let at = vec2f(dot(U, vWorld), dot(V, vWorld)) + part; let gx = vec2f(dot(U, dPx), dot(V, dPx)); let gy = vec2f(dot(U, dPy), dot(V, dPy));
  var t = textureSampleGrad(mapT, mapS, at, i, gx, gy);
  var b = textureSampleGrad(bumpT, bumpS, at, i, gx, gy).xyz * 2.0 - 1.0;
  let away = distance(P.cameraPosition, vWorld); let near = max(nearK, min(detailed.x, 1.0) * (1.0 - smoothstep(120.0, 900.0, away))); let nearest = detailed.x * (1.0 - smoothstep(20.0, 220.0, away));
  if (near > 0.0) {
    let whole = textureSampleLevel(mapT, mapS, at, i, 9.0).rgb; let mean = max(dot(whole, Y), 0.04);
    t = vec4f(mix(t.rgb, whole * dot(t.rgb, Y) / mean, 0.35 * near + 0.45 * min(nearest, 1.0)), t.a);
    t = vec4f(t.rgb * mix(1.0, clamp(dot(textureSampleGrad(mapT, mapS, at * 7.0, i, gx * 7.0, gy * 7.0).rgb, Y) / mean, 0.55, 1.6), near), t.a);
    b += vec3f((textureSampleGrad(bumpT, bumpS, at * 7.0, i, gx * 7.0, gy * 7.0).xy * 2.0 - 1.0) * near * 0.8, 0.0);
    if (nearest > 0.0) {
      let fx = FINER * gx; let fy = FINER * gy;
      t = vec4f(t.rgb * mix(1.0, clamp(dot(textureSampleGrad(mapT, mapS, FINER * at, i, fx, fy).rgb, Y) / mean, 0.55, 1.6), min(nearest, 1.0) * 0.8), t.a);
      b += vec3f((textureSampleGrad(bumpT, bumpS, FINER * at, i, fx, fy).xy * 2.0 - 1.0) * nearest * 0.6, 0.0);
    }
    b = normalize(b);
  }
  let bent = normalize(U - n * dot(U, n)) * b.x + normalize(V - n * dot(V, n)) * b.y + n * b.z;
  var shine = clamp(dot(bent, normalize(toEye + P.sunDir)), 0.0, 1.0); shine *= shine; shine *= shine; shine *= shine; shine *= shine;
  var light = P.sunColor * clamp(dot(bent, P.sunDir), 0.0, 1.0) + soft;
  light *= pow(clamp(dot(light, Y) / max(dot(P.sunColor * max(P.sunDir.z, 0.2) + soft, Y), 0.01), 0.2, 2.0), (detailed.y - 1.0) * 2.0);
  return t.rgb * light * T.matDiffuse[i].xyz + t.a * shine * 0.5 * P.sunColor * T.matSpecular[i].xyz;
}
fn spread(i: i32, U: vec3f, V: vec3f) -> vec3f {
  let NEXT = vec2f(0.387, 0.619);
  let part = 6.0 * hills(vec2f(dot(U, vWorld), dot(V, vWorld)) * 0.4 + f32(i) * 7.0); let share = smoothstep(0.4, 0.6, fract(part));
  var c = vec3f(0.0);
  if (share < 1.0) { c += laid(i, U, V, floor(part) * NEXT) * (1.0 - share); }
  if (share > 0.0) { c += laid(i, U, V, (floor(part) + 1.0) * NEXT) * share; }
  return c;
}
fn layer(slot: f32) -> vec3f {
  let i = clamp(i32(slot + 0.5), 0, 63);
  let U = T.texU[i].xyz; let V = T.texV[i].xyz; var c = vec3f(0.0);
  let size = length(U); let top = smoothstep(0.5, 0.64, abs(dot(n, cross(U, V))) / (size * size)); let turned = smoothstep(0.42, 0.58, abs(n.x) / max(abs(n.x) + abs(n.y), 0.0001));
  let flatter = (1.0 - top) * smoothstep(0.5, 0.64, n.z); let side = 1.0 - top - flatter;
  if (top > 0.0) { c += spread(i, U, V) * top; }
  if (flatter > 0.0) { c += spread(i, vec3f(size, 0.0, 0.0), vec3f(0.0, size, 0.0)) * flatter; }
  if (side > 0.0 && turned > 0.0) { c += spread(i, vec3f(0.0, size, 0.0), vec3f(0.0, 0.0, -size)) * side * turned; }
  if (side > 0.0 && turned < 1.0) { c += spread(i, vec3f(size, 0.0, 0.0), vec3f(0.0, 0.0, -size)) * side * (1.0 - turned); }
  return c;
}`;
