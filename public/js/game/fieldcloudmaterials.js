// The materials of nebulae and ion storms as solid clouds (fieldclouds.js). gpu/programs-fieldclouds.js has the same programs
// for WebGPU, found by the name of the material: change both together.
//
// fieldCloudFill   works out what fills one kind of cloud, once: 96 slices from its foot to its top, eight in a row of one
//                  picture. Red, green and blue are its light, alpha is how much of the view it takes
// fieldCloud       goes along each line of sight through those slices, between the eye and what is behind the cloud
//
// Both know a cloud as a ball around 0 with the radius 1. `size` is how large it is, in times its largest shapes.
import * as THREE from 'three';

const NOISE = `
  // one look into the picture of numbers gives noise in all three directions (fieldclouds.js grainMap)
  float noise(vec3 p) {
    vec3 cell = floor(p), f = p - cell; f = f * f * (3.0 - 2.0 * f);
    vec2 both = textureLod(grain, (cell.xy + vec2(37.0, 239.0) * cell.z + f.xy + 0.5) / 256.0, 0.0).rg;
    return mix(both.x, both.y, f.z);
  }`;

const FILL_VERTEX = `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// map: the colours; sun: the way to the light, in the ball; edge: how much of the ball the field is; rough: how many times finer
// folds are added
const FILL = `
  uniform sampler2D map, grain; uniform vec3 size, sun; uniform float seed, rough, edge;
  varying vec2 vUv;
  const mat3 TURN = mat3(0.0, -0.8, -0.6, 0.8, 0.36, -0.48, 0.6, -0.48, 0.64);
  ${NOISE}
  // how thick it is at a place, how far inside its rim that is, and how far its colours are carried off there
  vec4 cloudAt(vec3 p) {
    vec3 w = TURN * (p * size + seed);
    // (bent first: the grid the numbers lie on would show as straight walls)
    vec3 bent = w * 0.8 + (noise(w * 1.7 + 12.0) - 0.5) * vec3(1.3, -1.1, 1.2);
    vec2 off = vec2(noise(bent + 3.0), noise(TURN * bent + 40.0)) - 0.5;
    w += vec3(off * 1.9, (off.x - off.y) * 1.5) + (noise(w * 3.1 + 90.0) - 0.5) * vec3(0.35, -0.3, 0.3);
    // (small folds only in places: with all of one size it looks like marbled paint)
    vec3 v = TURN * w * 2.3 + 7.0;
    float folds = (noise(w * 1.05) * 0.62 + noise(v) * 0.38 - 0.5) * 3.4, much = mix(0.25, 1.7, smoothstep(0.35, 0.68, noise(w * 0.65 + 55.0)));
    for (float i = 0.0; i < rough; i++) { v = TURN * v * 2.05 + 11.0; folds += (noise(v) - 0.5) * much; much *= 0.65; }
    // its shape is that of the field, with a few large bulges and bays, and wisps that reach past its edge. It is thin at the
    // edge and thicker further in, so that it has no skin
    vec3 inField = p / edge, low = TURN * (inField * 1.15 + seed * vec3(1.0, 1.7, 0.6)) + vec3(off, off.x - off.y) * 1.6;
    float bulge = noise(low) * 0.6 + noise(TURN * low * 2.3 + 9.0) * 0.4 - 0.5, deep = 1.2 + 0.55 * bulge - length(inField);
    float heap = noise(w * 0.45 + 17.0) - 0.5, body = deep * 2.4 + heap * 1.1 + folds * (0.34 + 0.3 * clamp(deep, 0.0, 1.0));
    return vec4(smoothstep(0.0, 1.25, body) * smoothstep(0.0, 0.25, 1.0 - dot(p, p)), body, off);
  }
  void main() {
    vec2 spot = vUv * vec2(8.0, 12.0), slice = floor(spot);
    vec3 p = vec3((spot - slice) * 2.0 - 1.0, (slice.y * 8.0 + slice.x + 0.5) / 48.0 - 1.0);
    vec4 here = cloudAt(p); float thick = here.x;
    // (light goes a little way into it, and less where more of the cloud is before the sun)
    float lit = exp(-1.5 * cloudAt(p + sun * 0.22 / size).x - 1.1 * cloudAt(p + sun * 0.6 / size).x);
    vec3 w = TURN * (p * size + seed) + vec3(here.zw * 1.9, (here.z - here.w) * 1.5);
    float thread = 1.0 - abs(2.0 * noise(TURN * w * 6.1 + 23.0) - 1.0), dust = smoothstep(0.5, 0.72, noise(w * 1.7 + 70.0) * 0.7 + noise(w * 5.1 + 5.0) * 0.3);
    // a thin glow of its colours in two sheets, above and below: a line of sight from inside meets each in one place, and so
    // in one clear colour (summed over the whole way, blue and red are grey)
    float sheet = (abs(p.z + 0.5 * here.z) - 0.42 - 0.3 * here.w) / 0.15;
    float glow = (0.12 + exp(-sheet * sheet)) * smoothstep(-2.6, 0.2, here.y) * smoothstep(0.0, 0.35, 1.0 - dot(p, p));
    vec2 at = p.xy * 0.33 + 0.5 + here.zw * 0.24 + (smoothstep(-0.35, 0.35, p.z) - 0.5) * vec2(0.32, 0.2);
    vec3 color = textureLod(map, at, log2(float(textureSize(map, 0).x) / 32.0)).rgb, full = color / max(max(color.r, color.g), max(color.b, 0.03));
    // (what is nearly grey stays so: made stronger, a trace of blue in it would show as a blue line)
    float strong = max(color.r, max(color.g, color.b)), vivid = smoothstep(0.1, 0.4, 1.0 - min(full.r, min(full.g, full.b)));
    color -= 0.8 * min(color.r, min(color.g, color.b));
    float most = max(color.r, max(color.g, color.b));
    color = mix(pow(full, vec3(1.3)), pow(color / max(most, 0.03), vec3(2.6)), 0.5 * vivid) * clamp(max(most * 2.4, strong * 0.6), 0.2, 1.0);
    float threads = 2.6 * (1.0 - thick) * thread * thread * thread * smoothstep(0.45, 0.7, noise(w * 0.9 + 31.0));
    float light = thick * (0.26 + 1.25 * lit + 0.9 * thick * thick * thick + threads) * (1.0 - 0.85 * dust);
    vec3 shown = light * (color + 0.1 * smoothstep(0.8, 1.8, light)) + 0.4 * glow * color;
    gl_FragColor = vec4(sqrt(clamp(shown / 3.0, 0.0, 1.0)), clamp((thick * (0.9 + 2.4 * dust) + 0.3 * glow) / 5.0, 0.0, 1.0));
  }`;

const CLOUD_VERTEX = `
  varying vec3 vPlace; varying float vAhead;
  void main() { vPlace = position; vec4 p = modelViewMatrix * vec4(position, 1.0); vAhead = -p.z; gl_Position = projectionMatrix * p; }`;

// A hull takes little of the cloud's shade, or it would be hidden, and so little of its light: with all of it a rock far in
// the cloud would shine brighter than the cloud. Bare sky takes both in full: stars that show through a thick cloud as
// bright as beside it make it look like a pane of glass.
export const HULL_SHINE = 0.4;

// eye: in the ball; look: steps, brightness, half a dot of a slice, and how far off the eye it begins (from inside);
// density: how much of the view it takes; depth: of what is drawn already, lens: to read it, known: how much it counts
// (fieldclouddepth.js); part: see gpu/programs-fieldclouds.js, which draws a cloud in the same two
const CLOUD = `
  uniform sampler2D slices, grain; uniform vec3 eye, size; uniform vec4 look; uniform float density;
  uniform highp sampler2D depth; uniform vec2 lens; uniform float known, part;
  varying vec3 vPlace; varying float vAhead;
  ${NOISE}
  // (a dot at the edge of a hull may hold the depth of the sky: the nearest of it and those beside it counts)
  float depthAt(ivec2 at) {
    float z = texelFetch(depth, at, 0).r;
    if (z < 1.0) return z;
    z = min(texelFetch(depth, at + ivec2(1, 0), 0).r, texelFetch(depth, max(at - ivec2(1, 0), 0), 0).r);
    return min(z, min(texelFetch(depth, at + ivec2(0, 1), 0).r, texelFetch(depth, max(at - ivec2(0, 1), 0), 0).r));
  }
  float most(vec3 color) { return max(color.r, max(color.g, color.b)); }
  // threads finer than the slices hold, as far off as the screen can show them. The nearest fade, or they would lie across the
  // view as one passes them
  float threadsAt(vec3 q, float far) {
    if (far <= 0.1) return 0.0;
    float wide = noise(q * 4.3) - 0.5; vec3 w = q + wide * vec3(0.24, -0.2, 0.22); float small = noise(w * 9.7) - 0.5;
    float all = 0.75 * wide + (1.0 - smoothstep(18.0, 45.0, far)) * small + (1.0 - smoothstep(8.0, 20.0, far)) * (0.7 + small) * (noise(w.yzx * 22.0 + small * 0.9) - 0.5);
    return all * smoothstep(0.1, 1.2, far);
  }
  // How much they add to the light of the nearer or the farther half of a cloud. They lie on planes that stand still in it and
  // face the way: one a share of its size from its middle, or a little before the eye once that lies behind, where two planes
  // fade into each other. At a place counted from the eye they would slide along as one flies, and if the distance changed from
  // one way to the next they would be smeared. Most where there is little light: the edges of a cloud break up as one comes near
  float fineAt(vec3 ray, float share, float ahead, vec3 light) {
    if (look.x < 10.5 || most(light) < 0.012) return 1.0;
    vec3 from = eye * size, way = ray * size, side = sign(way), middle = side * max(size * share, side * from + ahead); float far = length(way), all = 0.0;
    vec3 face = way * way / (far * far); face *= face; face *= face; face = max(face / (face.x + face.y + face.z) - 0.1, 0.0); face /= face.x + face.y + face.z;
    for (int i = 0; i < 3; i++) {
      if (face[i] <= 0.0) continue;
      float low = floor(middle[i]), part = smoothstep(0.0, 1.0, middle[i] - low), first = (low - from[i]) / way[i], second = (low + 1.0 - from[i]) / way[i];
      all += 1.2 * face[i] * ((1.0 - part) * threadsAt(from + way * first, far * first) + part * threadsAt(from + way * second, far * second));
    }
    float inside = min(1.0, look.w * 5.0);
    return max(0.0, 1.0 + (mix(1.7, 1.15, inside) - mix(1.2, 0.45, inside) * smoothstep(0.0, 0.7, most(light))) * all);
  }
  vec4 sliceAt(float number, vec2 at) { return textureLod(slices, (vec2(mod(number, 8.0), floor(number / 8.0)) + at) / vec2(8.0, 12.0), 0.0); }
  vec4 cloudAt(vec3 p) {
    vec2 at = clamp(p.xy * 0.5 + 0.5, look.z, 1.0 - look.z);
    float z = p.z * 48.0 + 47.5, low = clamp(floor(z), 0.0, 94.0);
    return mix(sliceAt(low, at), sliceAt(low + 1.0, at), clamp(z - low, 0.0, 1.0));
  }
  void main() {
    vec3 ray = vPlace - eye; float a = dot(ray, ray), b = dot(eye, ray), root = b * b - a * (dot(eye, eye) - 1.0);
    if (root <= 0.0) discard;
    root = sqrt(root);
    float from = max((-b - root) / a, 0.0), to = (-b + root) / a, whole = to - from;
    float sky = 0.0, shine = 1.0;
    if (part > 1.5 && known > 0.0) {
      float z = depthAt(ivec2(gl_FragCoord.xy)), solid = z < 1.0 && z > 0.0 ? lens.y / (z * 2.0 - 1.0 + lens.x) / max(vAhead, 1e-3) : 1e9;
      if (solid <= from) discard;
      to = mix(to, min(to, solid), known); shine = mix(1.0, ${HULL_SHINE}, known);
    } else if (part > 0.0) sky = known;
    if (to <= from) discard;
    // (dots side by side begin half a step apart, and the mean of two is shown: else its steps would be seen)
    vec2 pair = floor(gl_FragCoord.xy * 0.5); float second = floor(gl_FragCoord.x) - pair.x * 2.0;
    float odd = look.x > 10.5 ? fract(sin(dot(pair, vec2(12.9898, 78.233))) * 43758.5453) * 0.08 : 0.0;
    float step1 = (to - from) / look.x, t = from + step1 * fract(odd + second * 0.5), way = length(ray * size) * step1 * min(1.0, 4.5 / size.x), clear = 1.0, outside = 1.0 - look.w * 5.0;
    vec3 front = vec3(0.0), rear = vec3(0.0);
    for (float i = 0.0; i < look.x; i++) {
      vec4 here = cloudAt(eye + ray * t); vec3 light = here.rgb * here.rgb * 3.0; float bright = most(light);
      // (from outside its thin glow is left out, or it would show as a ball)
      light *= clear * way * mix(1.5, 1.9 * bright / (bright + 0.4), outside) * smoothstep(0.0, look.w, t);
      float back = smoothstep(0.3, 0.7, (t - from) / whole);
      front += light * (1.0 - back); rear += light * back;
      clear *= exp(-5.0 * density * here.a * way); t += step1;
    }
    vec3 sum = front * fineAt(ray, -0.4, 1.5, front) + rear * fineAt(ray, 0.4, 4.0, rear);
    // (it never takes more than a fifth of a craft or a ship away: it must not hide them)
    vec4 shown = vec4(shine * (1.0 - exp(-sum * look.y)), mix(min(0.2, (1.0 - clear) * 0.3), 0.92 * (1.0 - clear), sky));
    shown.rgb += most(shown.rgb) * most(shown.rgb) * vec3(0.09, 0.13, 0.05);
    gl_FragColor = max(shown + dFdx(shown) * (0.5 - second), 0.0);
  }`;

export const fillMaterial = uniforms =>
  new THREE.ShaderMaterial({
    name: 'fieldCloudFill',
    vertexShader: FILL_VERTEX,
    fragmentShader: FILL,
    uniforms,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending
  });

export const cloudMaterial = uniforms =>
  new THREE.ShaderMaterial({
    name: 'fieldCloud',
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor
  });
