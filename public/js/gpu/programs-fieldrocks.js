// The small stones of asteroid fields for WebGPU: the same as in game/fieldrocks.js, found by the name of their material, and
// explained there. Loaded only by a battle that has them.
import { families, simple } from './programs.js';

const fieldRocks = simple({
  name: 'fieldRocks',
  match: material => material.isShaderMaterial && material.name === 'fieldRocks',
  textures: ['map'],
  params: [['time', 'f']],
  vertex: () => [['position', 3, 0]],
  perInstance: [
    ['spot', 4, 1],
    ['turn', 4, 2]
  ],
  code: () => `
struct VOut { @builtin(position) pos: vec4f, @location(0) vP: vec3f, @location(1) vN: vec3f }
@vertex fn vs(@location(0) p: vec3f, @location(1) spot: vec4f, @location(2) turn: vec4f) -> VOut {
  var o: VOut; let u = normalize(turn.xyz); let a = turn.w * 6.2832 + D.time * (0.05 + 0.25 * fract(turn.w * 7.3));
  let c = cos(a); let s = sin(a); let away = distance(spot.xyz, P.cameraPosition);
  var q = p * (1.0 + 0.35 * turn.xyz) * (0.8 + 0.22 * sin(p.x * 2.6 + turn.x * 9.0) +
    0.2 * sin(p.y * 3.4 + turn.y * 9.0) + 0.14 * sin(p.z * 5.0 + turn.z * 9.0));
  o.vP = q; o.vN = p * c + cross(u, p) * s + u * dot(u, p) * (1.0 - c);
  q = q * c + cross(u, q) * s + u * dot(u, q) * (1.0 - c);
  let ahead = -vec3f(P.view[0].z, P.view[1].z, P.view[2].z); let to = spot.xyz - P.cameraPosition;
  let along = dot(to, ahead); let side = to - ahead * along; let off = max(length(side), 1e-3); let clear = spot.w + 11.0;
  let near = smoothstep(-60.0, 0.0, along) * (1.0 - smoothstep(60.0, 420.0, along));
  let place = spot.xyz + side / off * (sqrt(off * off + clear * clear * near) - off);
  o.pos = glDepth(P.proj * P.view * vec4f(place + q * spot.w * smoothstep(0.0003, 0.0009, spot.w / away), 1.0));
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let w = abs(v.vP); let uv = select(select(v.vP.xz, v.vP.yz, w.x > w.y), v.vP.xy, w.z > max(w.x, w.y)) * 0.23 + 0.37;
  let rock = textureSample(mapT, mapS, uv).rgb; let n = normalize(normalize(v.vN) + (rock.g - 0.35) * vec3f(0.7, -0.6, 0.5));
  let light = P.ambient + P.sunColor * max(dot(n, P.sunDir), 0.0) * 1.1 + P.fillColor * max(dot(n, P.fillDir), 0.0) * 0.5 +
    P.fillColor2 * max(dot(n, P.fillDir2), 0.0) * 0.5;
  return vec4f(rock * light, 1.0);
}`
});

families.push(fieldRocks);
