// The materials of the finer sky over a battle in space (spacesky.js). gpu/programs-spacesky.js has the same programs for
// WebGPU, found by the name of the material: change both together.
//
// spaceSkyBake   works out the sky once, into six pictures round the battle: the nebula of the map's own sky with finer
//                threads and dust, and the planet below. Alpha is how much of the stars it hides
// spaceSky       shows those pictures, the sun, and the thin air of the planet. With `over` it is laid over what is left of
//                the map's own sky, and hides as much of it as alpha says
// spaceStars     the stars, as points of many strengths
import * as THREE from 'three';

export const FACE_EDGE = 1.04; // each picture reaches this far past its own edge, so that none shows a seam

const QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// Where direction d is in a picture of six faces, three wide and two high .
const FACES = `
  vec2 faceAt(vec3 r) {
    vec3 a = abs(r), F, U; float i;
    if (a.x >= a.y && a.x >= a.z) { i = r.x > 0.0 ? 0.0 : 1.0; F = vec3(sign(r.x), 0.0, 0.0); U = vec3(0.0, 0.0, 1.0); }
    else if (a.y >= a.z) { i = r.y > 0.0 ? 2.0 : 3.0; F = vec3(0.0, sign(r.y), 0.0); U = vec3(0.0, 0.0, 1.0); }
    else { i = r.z > 0.0 ? 4.0 : 5.0; F = vec3(0.0, 0.0, sign(r.z)); U = vec3(0.0, 1.0, 0.0); }
    vec2 f = vec2(dot(r, cross(F, U)), dot(r, U)) / max(dot(r, F), 1e-4) * ${(0.5 / FACE_EDGE).toFixed(6)} + 0.5;
    return vec2((mod(i, 3.0) + f.x) / 3.0, (floor(i / 3.0) + f.y) / 2.0);
  }`;

const BAKE = `
  uniform sampler2D guide, deep, ground, clouds; uniform vec3 ahead, above, globeSun, air, city; uniform vec4 globe, look, band;
  varying vec2 vUv;
  ${FACES}
  float hash(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u;
  v.x += v.y * v.z; return float(v.x >> 8u) / 16777216.0; }
  float noise(vec3 p) {
    vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); uvec3 b = uvec3(ivec3(i) + 4096);
    return mix(mix(mix(hash(b), hash(b + uvec3(1, 0, 0)), f.x), mix(hash(b + uvec3(0, 1, 0)), hash(b + uvec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(b + uvec3(0, 0, 1)), hash(b + uvec3(1, 0, 1)), f.x), mix(hash(b + uvec3(0, 1, 1)), hash(b + uvec3(1, 1, 1)), f.x),
        f.y), f.z);
  }
  float fbm(vec3 p, int n) { float s = 0.0, a = 1.0, t = 0.0; for (int i = 0; i < n; i++) { s += a * noise(p); t += a; a *= 0.55;
  p = p.yzx * 2.03 + 17.3; } return s / t; }
  float ridge(vec3 p, int n) { float s = 0.0, a = 1.0, t = 0.0; for (int i = 0; i < n; i++) { float r = 1.0 - abs(2.0 * noise(p) - 1.0);
  s += a * r * r; t += a; a *= 0.57; p = p.yzx * 2.07 + 9.1; } return s / t; }
  vec3 bend(vec3 p, int n) { return vec3(fbm(p, n), fbm(p + 31.7, n), fbm(p + 63.4, n)) - 0.5; }
  // the map's own colour about direction q, as far round it as given, its cracks and blocks smoothed out
  vec3 own(vec3 q, float wide) {
    vec3 s = cross(q, abs(q.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)), sum = vec3(0.0); s = normalize(s); vec3 t = cross(q, s);
    float w = 0.0;
    for (int i = 0; i < 24; i++) { float k = float(i), r = sqrt((k + 0.5) / 24.0), a = k * 2.399963, g = exp(-2.2 * r * r);
    sum += g * texture2D(guide, faceAt(q + (s * cos(a) + t * sin(a)) * r * wide)).rgb; w += g; }
    return sum / w;
  }
  // the colour of the map's own dark between its stars
  vec3 dark(vec3 q) {
    vec3 s = normalize(cross(q, abs(q.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0))), t = cross(q, s), sum = vec3(0.0);
    float w = 1e-6;
    for (int i = 0; i < 24; i++) { float k = float(i), r = sqrt((k + 0.5) / 24.0) * 0.5, a = k * 2.399963;
    vec3 c = texture2D(deep, faceAt(q + (s * cos(a) + t * sin(a)) * r)).rgb; float g = exp(-40.0 * max(c.r, max(c.g, c.b))); sum += g * c;
    w += g; }
    return sum / w;
  }
  // the planet under the battle, as the eye sees it that way: its colour, and how much of the view it has. Its map is
  // laid over the part of it that shows several times finer than it is, its coasts are bent by numbers, and more of its land and
  // clouds are made of them.
  vec4 planet(vec3 d) {
    float c = dot(d, globe.xyz), S = globe.w, cover = smoothstep(-0.0008, 0.0008, c - sqrt(max(1.0 - S * S, 0.0)));
    if (S <= 0.0 || cover <= 0.0) return vec4(0.0);
    vec3 N = (d * (c - sqrt(max(S * S - 1.0 + c * c, 0.0))) - globe.xyz) / S, A = normalize(cross(globe.xyz, vec3(0.0, 1.0, 0.2))), B =
      cross(A, globe.xyz);
    vec2 m = vec2(dot(N, A), dot(N, B)) * 2.9; vec3 w = vec3(m * 2.4, look.x + 3.0);
    vec2 bent = vec2(fbm(w * 1.7, 9), fbm(w * 1.7 + 31.0, 9)) - 0.5;
    vec2 q = vec2(0.5 + look.x * 0.13, 0.5) + m * vec2(0.17, 0.26) + bent * 0.13; vec4 land = textureLod(ground, q, 0.0);
    vec3 wide = textureLod(ground, q, 2.6).rgb; float wet = smoothstep(-0.06, 0.12, wide.b - max(wide.r, wide.g));
    land.rgb += vec3(0.1, 0.17, 0.15) * pow(4.0 * wet * (1.0 - wet), 2.0);
    float rough = fbm(w * 11.0 + bent.xyx * 3.0, 7), storm = textureLod(clouds, vec2(0.2, 0.5) + m * vec2(0.17, 0.26) + bent * 0.2, 0.0).a;
    float high; vec3 sky = vec3(w.xy * vec2(1.5, 2.4) + bent * 2.6, look.x + 40.0); high = fbm(sky, 9);
    float cloud = clamp(smoothstep(0.5, 0.68, high * 0.88 + storm * 0.18) * (0.35 + 1.25 * rough), 0.0, 1.0) * (1.0 - look.w), side =
      clamp(1.0 + 5.0 * (high - fbm(sky + vec3(dot(globeSun, A), dot(globeSun, B), 0.0) * 0.09, 9)), 0.55, 1.3), mu =
        clamp(-dot(N, d), 0.0, 1.0), day = dot(N, globeSun), lit = smoothstep(-0.06, 0.34, day), dusk = smoothstep(-0.12, 0.02, day) *
          (1.0 - smoothstep(0.02, 0.24, day));
    vec3 c3 = mix(land.rgb * (0.3 + 1.4 * rough), vec3(0.86, 0.9, 0.94) * side, min(cloud, 0.92)) *
      mix(vec3(1.0), vec3(1.0, 0.6, 0.36), dusk) * lit * 1.05;
    c3 = mix(c3, air * (0.75 * lit + 0.02), 0.62 * pow(1.0 - mu, 3.2)) + city * land.a * (1.0 - smoothstep(-0.1, 0.06, day)) *
      (1.0 - 0.8 * cloud) * (0.5 + 9.0 * pow(smoothstep(0.42, 0.75, fbm(w * 34.0, 5)), 1.5)) * smoothstep(0.24, 0.5, rough) * 1.6 + air *
        0.012;
    return vec4(c3 / (1.0 + 0.45 * max(c3.r, max(c3.g, c3.b))), cover); // (never white: a craft must show against it)
  }
  void main() {
    vec2 f = (vUv * 2.0 - 1.0) * ${FACE_EDGE.toFixed(6)};
    vec3 d = normalize(ahead + cross(ahead, above) * f.x + above * f.y), o = d + look.x;
    vec3 w = bend(o * 2.2, 3), w2 = bend(o * 7.0 + 80.0, 4);
    vec3 g = own(normalize(d + w * 0.34), 0.085), g2 = own(normalize(d + w * 0.5), 0.32), p = o * 3.4 + w * 1.1 + w2 * 0.32;
    float L = max(g.r, max(g.g, g.b)), n = fbm(p * 1.5, 8), r = ridge(p * 1.3 + 4.0, 7);
    // where the cloud is comes from the map, its body and its torn edge from numbers
    float D = pow(clamp(L * 2.4, 0.0, 1.0), 0.65), body = smoothstep(0.38, 1.05, D + (n - 0.5) * 1.5 + (r - 0.4) * 0.4) *
      smoothstep(0.02, 0.3, D), thread = smoothstep(0.42, 1.0, r);
    float e = body * (0.22 + 0.5 * thread * thread + 0.85 * max(0.0, n - 0.4)) * min(1.1, L * 1.7 + 0.15) + pow(D, 1.6) *
      (0.35 + 0.65 * n) * 0.24;
    vec3 hue = g / max(L, 0.02), c = pow(hue, vec3(1.15)) * e + (hue * 0.45 + 0.55) * pow(clamp(e - 0.4, 0.0, 1.0), 1.6) * 0.8;
    // dust in front of it, in sheets with torn edges, that lets red through
    float x = ridge(o * 1.9 + w + w2 * 0.22 + 50.0, 7) * 0.55 + fbm(p * 1.3 + 70.0, 8) * 0.45, dust = smoothstep(0.5, 0.68, x) *
      smoothstep(0.05, 0.45, D);
    c *= exp(-dust * vec3(1.5, 1.9, 2.2)) * look.y; // (never a white sky: a craft must show against it)
    c /= 1.0 + 0.35 * dot(c, c);
    // under it all the map's colours once more, in large soft forms, darkest along the level where the battle is
    c += g2 * look.z * smoothstep(0.2, 0.75, fbm(o * 1.7 + w * 0.8 + 120.0, 4)) * (0.6 + 0.4 * smoothstep(0.05, 0.5, abs(d.z))) *
      (1.0 - 0.5 * dust);
    c += min(dark(d), 0.12) * (1.0 - 0.5 * dust);
    // (a map whose sky is only stars: the faint light of the stars too far to tell apart, along their band, with dust before it)
    float side = dot(d, band.xyz);
    c += band.w * exp(-side * side * 16.0) * (0.15 + 1.5 * n * n) * (1.0 - 0.8 * smoothstep(0.42, 0.62, x)) *
      mix(vec3(0.55, 0.66, 1.0), vec3(1.0, 0.8, 0.6), smoothstep(0.4, 0.62, fbm(o * 1.3 + 9.0, 4)));
    float l = max(dot(c, vec3(0.3, 0.59, 0.11)), 1e-3), much = max(l - 0.22, 0.0);
    c *= (min(l, 0.22) + 0.85 * much / (1.0 + 1.3 * much)) / l;
    // (never brighter than this)
    vec4 world = planet(d); c = mix(c, world.rgb, world.a);
    c += (hash(uvec3(gl_FragCoord.xy, 7.0)) - 0.5) / 255.0;
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), clamp(body * 0.7 + dust * 0.6, 0.0, 1.0));
  }`;

// (the sun is light in a lens, round on the screen wherever it stands: it is measured there, `vHere` against `vSun`)
const SKY_VERT = `
  uniform vec3 sunAt; varying vec3 vDir, vHere, vSun;
  void main() {
    vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vec4 s = projectionMatrix * modelViewMatrix * vec4(sunAt, 0.0); vec2 f = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
    vHere = vec3(gl_Position.xy / f, gl_Position.w); vSun = vec3(s.xy / f, s.w);
  }`;
const SKY = `
  uniform sampler2D baked; uniform vec3 sunAt, sunTint, globeSun, air; uniform vec4 globe; uniform float over; varying vec3 vDir, vHere, vSun;
  ${FACES}
  void main() {
    vec3 d = normalize(vDir); vec4 made = textureLod(baked, faceAt(d), 0.0); vec3 c = made.rgb; float cover = made.a;
    // the sun: a small white disc, a tight glow of its own colour and a faint wide one
    float a = distance(vHere.xy / vHere.z, vSun.xy / max(vSun.z, 1e-3)), front = step(1e-3, vSun.z);
    if (globe.w > 0.0) {
      // the planet hides it; and the planet's air: a thin bright line, and a faint glow over it, on the side the light falls on
      float rim = sqrt(1.0 - globe.w * globe.w), up = (rim - dot(d, globe.xyz)) / globe.w, day =
        dot((d * rim - globe.xyz) / globe.w, globeSun);
      front *= smoothstep(-0.002, 0.002, up); cover = max(cover, 1.0 - smoothstep(-0.001, 0.001, up));
      c += mix(vec3(1.0, 0.42, 0.18), air, smoothstep(-0.02, 0.22, day)) * smoothstep(-0.14, 0.3, day) *
        (up > 0.0 ? 0.62 * exp(-up * 420.0) + 0.13 * exp(-up * 70.0) : 0.75 * exp(up * 160.0));
    }
    c += front * (vec3(1.0) * (1.0 - smoothstep(0.0062, 0.0078, a)) + sunTint * (0.00035 / (a * a + 0.00035) + 0.05 * exp(-a * 11.0)));
    gl_FragColor = vec4(c + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0, mix(1.0, cover, over));
  }`;

const STAR_VERT = `
  attribute vec4 color; uniform vec2 dot2; uniform vec4 globe; varying vec2 vAt; varying vec3 vTint, vDir;
  void main() {
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vAt = uv; vTint = color.rgb; vDir = position; p.xy += uv * dot2 * color.a * p.w;
    if (globe.w > 0.0 && dot(normalize(position), globe.xyz) > sqrt(1.0 - globe.w * globe.w)) p = vec4(2.0, 2.0, 2.0, 1.0); gl_Position = p;
  }`;
const STAR = `
  uniform sampler2D baked; varying vec2 vAt; varying vec3 vTint, vDir;
  ${FACES}
  void main() {
    float r = dot(vAt, vAt);
    gl_FragColor = vec4(vTint * (exp(-r * 5.0) - 0.0067) * step(r, 1.0) * (1.0 - 0.85 * textureLod(baked, faceAt(vDir), 0.0).a), 1.0);
  }`;

const FLAT = { depthTest: false, depthWrite: false };

export const bakeMaterial = uniforms =>
  new THREE.ShaderMaterial({
    name: 'spaceSkyBake',
    vertexShader: QUAD,
    fragmentShader: BAKE,
    uniforms,
    ...FLAT,
    blending: THREE.NoBlending
  });
export const skyMaterial = uniforms =>
  new THREE.ShaderMaterial({
    name: 'spaceSky',
    vertexShader: SKY_VERT,
    fragmentShader: SKY,
    uniforms,
    ...FLAT,
    side: THREE.DoubleSide,
    transparent: uniforms.over.value > 0,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: uniforms.over.value > 0 ? THREE.OneMinusSrcAlphaFactor : THREE.ZeroFactor
  });
export const starMaterial = uniforms =>
  new THREE.ShaderMaterial({
    name: 'spaceStars',
    vertexShader: STAR_VERT,
    fragmentShader: STAR,
    uniforms,
    ...FLAT,
    side: THREE.DoubleSide,
    transparent: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor
  });
