// Trees and bushes for eyes that fly past them (<Plants> in the <Ground_Look> of a mod). The game's own are a trunk with a few
// flat cards of leaves. Here more of a plant's own cards stand between those it has, none of them reaching further out, and
// the crown is lit as one round thing, darker within and with the light coming through against the sun. Trunk, height and
// what is solid stay as they are. groundprops.js puts them on the ground; gpu/programs-ground.js has the shader for WebGPU.
import * as THREE from 'three';
import { lighting } from '../model.js';
import { number } from './effectrows.js';
import { DEPTHS_GLSL } from './grounddepths.js';
import { leavesOf } from './groundplants.js';
import { clamp } from './groundshape.js';
import { SWAY_GLSL, swayValues } from './groundsway.js';

const GOLDEN_TURN = 2.399963; // no two near each other look the same way
const FULL = 760, // triangles of leaves one plant is filled up to
  MOST_MORE = 3, // times each card is added
  DEEPEST = 2.3; // how many leaves deep a crown is at most: with more it is a solid lump
const EDGE = 0.008; // of a picture, which is let in at the edges of a leaf: what lies past them in the file showed there
const CLEAR = 110, // alpha below which a dot of a picture is a gap
  LEAFY = 0.1; // a piece with so many gaps is leaves, and not wood
const PLAIN_CUT = 0.35;
// how far off added leaves begin to go, one by one, and where the last is gone
export const THINS = [800, 2100];

// Places in a triangle at which its picture is looked at.
const PROBES = [
  [0.33, 0.33],
  [0.1, 0.1],
  [0.8, 0.1],
  [0.1, 0.8],
  [0.45, 0.1],
  [0.1, 0.45],
  [0.45, 0.45]
];

// { fuller, sway, bend } of a <Plants>, or null.
export const readPlants = node =>
  node
    ? {
        fuller: Math.min(2, number(node, 'Fuller', 1)),
        sway: Math.min(3, number(node, 'Sway', 1)),
        bend: Math.min(2, number(node, 'Bend', 1))
      }
    : null;

// ---- the shape of a plant ----

// The corners of a mesh as they stand in its model.
function placed({ geometry, matrixWorld }) {
  const { position, normal } = geometry.attributes,
    places = new Float32Array(position.count * 3),
    normals = new Float32Array(position.count * 3),
    turn = new THREE.Matrix3().getNormalMatrix(matrixWorld),
    corner = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    corner
      .fromBufferAttribute(position, i)
      .applyMatrix4(matrixWorld)
      .toArray(places, i * 3);
    if (normal) corner.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
    else corner.set(0, 0, 1);
    corner.toArray(normals, i * 3);
  }
  return { places, normals };
}

// How much of the triangles is gaps in their picture, 0 to 1.
function gapsIn(triangles, uv, picture) {
  if (!picture) return 1;
  const { pixels, across } = picture;
  let gaps = 0;
  for (let at = 0; at < triangles.length; at += 3)
    for (const [second, third] of PROBES) {
      const [column, row] = [0, 1].map(axis => {
        const value =
          uv[triangles[at] * 2 + axis] * (1 - second - third) +
          uv[triangles[at + 1] * 2 + axis] * second +
          uv[triangles[at + 2] * 2 + axis] * third;
        return Math.min(across - 1, Math.floor((value - Math.floor(value)) * across));
      });
      if (pixels[(row * across + column) * 4 + 3] < CLEAR) gaps++;
    }
  return gaps / ((triangles.length / 3) * PROBES.length);
}

// The pieces of a mesh, whose triangles hang together: { corners, triangles, gaps, isLeaf }.
function piecesOf({ geometry }, uv, picture, isCut) {
  const whole = leavesOf(geometry),
    owner = new Int32Array(geometry.attributes.position.count);
  whole.forEach((corners, i) => corners.forEach(corner => (owner[corner] = i)));
  const triangles = whole.map(() => []),
    index = geometry.index.array;
  for (let at = 0; at + 2 < index.length; at += 3) triangles[owner[index[at]]].push(index[at], index[at + 1], index[at + 2]);
  return whole
    .map((corners, i) => ({ corners, triangles: triangles[i] }))
    .filter(piece => piece.triangles.length)
    .map(piece => {
      const gaps = isCut ? gapsIn(piece.triangles, uv, picture) : 0;
      return { ...piece, gaps, isLeaf: isCut && gaps > LEAFY };
    });
}

// The nearest place to (x, y, z) on the edges of a trunk and its branches (six numbers each), and how far that is.
function nearestWood(wood, x, y, z) {
  let nearest = null,
    least = Infinity;
  for (let at = 0; at < wood.length; at += 6) {
    const alongX = wood[at + 3] - wood[at],
      alongY = wood[at + 4] - wood[at + 1],
      alongZ = wood[at + 5] - wood[at + 2],
      long = alongX * alongX + alongY * alongY + alongZ * alongZ || 1,
      share = clamp(((x - wood[at]) * alongX + (y - wood[at + 1]) * alongY + (z - wood[at + 2]) * alongZ) / long, 0, 1),
      place = [wood[at] + alongX * share, wood[at + 1] + alongY * share, wood[at + 2] + alongZ * share],
      away = (place[0] - x) ** 2 + (place[1] - y) ** 2 + (place[2] - z) ** 2;
    if (away < least) [nearest, least] = [place, away];
  }
  return { nearest, away: Math.sqrt(least) };
}

// How many leaves deep a crown is on the average, seen from two sides.
function depthOf(leaves) {
  const STEPS = 40,
    size = Math.max(
      1,
      ...leaves.flatMap(({ places, corners }) =>
        corners.map(i => Math.max(Math.abs(places[i * 3]), Math.abs(places[i * 3 + 1]), Math.abs(places[i * 3 + 2])))
      )
    ),
    cell = (2.01 * size) / STEPS;
  let deep = 0;
  for (const side of [0, 1]) {
    const seen = new Map();
    for (const { places, triangles, gaps } of leaves)
      for (let at = 0; at < triangles.length; at += 3) {
        const [a, b, c] = [0, 1, 2].map(i => [places[triangles[at + i] * 3 + side], places[triangles[at + i] * 3 + 2]]),
          area = (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2) * (1 - gaps);
        for (const [second, third] of PROBES) {
          const [column, row] = [0, 1].map(axis =>
              Math.floor((a[axis] + (b[axis] - a[axis]) * second + (c[axis] - a[axis]) * third + size) / cell)
            ),
            key = column * 64 + row;
          seen.set(key, (seen.get(key) || 0) + area / PROBES.length);
        }
      }
    for (const area of seen.values()) deep += area / Math.max(1, seen.size) / (cell * cell) / 2;
  }
  return deep;
}

const minOf = list => list.reduce((least, value) => Math.min(least, value), Infinity),
  maxOf = list => list.reduce((most, value) => Math.max(most, value), -Infinity);

// Where each leaf hangs on its wood, how far out it reaches from there and whether it lies flat, as the boughs of a fir do.
function hang(leaves, wood, middle, isTree) {
  for (const leaf of leaves) {
    const { places, corners } = leaf,
      heights = corners.map(i => places[i * 3 + 2]);
    leaf.foot = [...middle, heights.reduce((sum, value) => sum + value, 0) / heights.length];
    leaf.away = 0;
    if (isTree && wood.length) {
      leaf.away = Infinity;
      for (const i of corners) {
        const { nearest, away } = nearestWood(wood, places[i * 3], places[i * 3 + 1], places[i * 3 + 2]);
        if (away < leaf.away) [leaf.foot, leaf.away] = [nearest, away];
      }
    }
    leaf.reach = Math.max(0.01, maxOf(corners.map(i => Math.hypot(places[i * 3] - leaf.foot[0], places[i * 3 + 1] - leaf.foot[1]))));
    leaf.tall = maxOf(heights) - minOf(heights);
    leaf.isFlat = leaf.tall < leaf.reach * 0.7;
  }
}

// The plant whose drawn meshes are these: a part for each of them, { geometry, mesh, cut, own }, with the corners of its own
// leaves first (`own` of the index). fuller: how many leaves are added, 1 the usual. pictureOf(mesh): { pixels, across } of
// its picture, or null.
export async function fullerPlant(meshes, { isTree, fuller, pictureOf }) {
  const parts = [],
    leaves = [],
    wood = [];
  for (const mesh of meshes) {
    const cut = mesh.material.transparent ? Math.max(mesh.material.uniforms.alphaRef?.value ?? 0, 0) || PLAIN_CUT : 0,
      uv = mesh.geometry.attributes.uv?.array || new Float32Array(mesh.geometry.attributes.position.count * 2),
      part = { mesh, cut, uv, ...placed(mesh), position: [], normal: [], picture: [], leaf: [], index: [] };
    part.pieces = piecesOf(mesh, uv, cut ? await pictureOf(mesh) : null, cut > 0);
    parts.push(part);
    for (const piece of part.pieces) {
      if (piece.isLeaf) leaves.push({ part, places: part.places, ...piece });
      else
        for (let at = 0; at < piece.triangles.length; at += 3)
          for (const [one, other] of [
            [0, 1],
            [1, 2],
            [2, 0]
          ])
            wood.push(
              ...[one, other].flatMap(i => [...part.places.subarray(piece.triangles[at + i] * 3, piece.triangles[at + i] * 3 + 3)])
            );
    }
  }
  const crown = crownOf(parts, leaves);
  hang(leaves, wood, crown.middle, isTree);
  crown.wide = Math.max(1, maxOf(leaves.map(leaf => leaf.reach)));
  const more = addedTo(leaves, crown, isTree, fuller);
  for (const part of parts) for (const piece of part.pieces) if (!piece.isLeaf) putWood(part, piece);
  leaves.forEach((leaf, order) => putLeaf(leaf, order, 0, more, crown, leaves, isTree));
  for (const part of parts) part.own = part.index.length;
  for (let copy = 1; copy <= more; copy++) leaves.forEach((leaf, order) => putLeaf(leaf, order, copy, more, crown, leaves, isTree));
  return parts.filter(part => part.index.length).map(({ mesh, cut, own, ...part }) => ({ mesh, cut, own, geometry: geometryOf(part) }));
}

// The box and the middle of the leaves, and the foot and height of all.
function crownOf(parts, leaves) {
  const heights = parts.flatMap(({ places }) => Array.from({ length: places.length / 3 }, (_, i) => places[i * 3 + 2])),
    corners = leaves.flatMap(({ places, corners }) => corners.map(i => [places[i * 3], places[i * 3 + 1], places[i * 3 + 2]])),
    mean = axis => (corners.length ? corners.reduce((sum, corner) => sum + corner[axis], 0) / corners.length : 0),
    low = minOf(corners.map(corner => corner[2])),
    high = maxOf(corners.map(corner => corner[2]));
  return {
    foot: minOf(heights),
    tall: Math.max(1, maxOf(heights) - minOf(heights)),
    middle: [mean(0), mean(1)],
    center: (low + high) / 2,
    half: Math.max(1, (high - low) / 2)
  };
}

// How often each leaf is added.
function addedTo(leaves, { middle, wide }, isTree, fuller) {
  const triangles = leaves.reduce((sum, leaf) => sum + leaf.triangles.length / 3, 0);
  if (!triangles || !fuller) return 0;
  const spread = maxOf(leaves.map(({ foot }) => Math.hypot(foot[0] - middle[0], foot[1] - middle[1]))),
    trunks = clamp(Math.round((spread / wide) * 2), 1, 4),
    room = Math.floor((FULL * fuller * trunks) / triangles - 0.5),
    deep = isTree ? Math.floor((DEEPEST * fuller) / Math.max(0.01, depthOf(leaves)) - 0.5) : Infinity,
    isFir = isTree && leaves.filter(leaf => leaf.isFlat).length > leaves.length * 0.6;
  return clamp(Math.min(isFir ? 1 : Math.round(MOST_MORE * fuller), deep, room), 0, MOST_MORE + 1);
}

function putWood(part, { corners, triangles }) {
  const first = part.position.length / 3,
    order = new Map(corners.map((corner, i) => [corner, first + i]));
  for (const i of corners) {
    part.position.push(...part.places.subarray(i * 3, i * 3 + 3));
    part.normal.push(...part.normals.subarray(i * 3, i * 3 + 3));
    part.picture.push(part.uv[i * 2], part.uv[i * 2 + 1]);
    part.leaf.push(0, 1, 0, 0);
  }
  part.index.push(...triangles.map(corner => order.get(corner)));
}

// Puts a leaf in: as it is, or as its copy so many, turned about the wood it hangs on, a little smaller and askew.
function putLeaf(leaf, order, copy, more, crown, leaves, isTree) {
  const { part, places, corners, triangles, foot, reach } = leaf,
    { middle, wide, center, half } = crown;
  // (one that hangs free of its wood would float when turned about it)
  if (copy && leaf.away > Math.max(1.5, wide * 0.12)) return;
  const above = isTree && leaf.isFlat ? gapAbove(leaf, leaves, crown) : Infinity,
    isBetween = copy > 0 && above < crown.tall * 0.4,
    turn = copy ? copy * GOLDEN_TURN + order * 0.7 : 0,
    size = !copy ? 1 : isBetween ? 0.93 - 0.06 * copy : 1 - 0.13 * copy,
    lift = isBetween ? above * 0.14 * copy : 0,
    slant = copy ? Math.sin(order * 5.1 + copy * 2.3) * 0.12 : 0,
    // (the leaves of bushes lie nearly flat, for eyes high over them: those added stand up out of it)
    rise = !isTree && copy && leaf.tall < reach * 0.75 ? [0, 0.8, 1.15, 0.5, 0.95][copy] : 0,
    [cos, sin] = [Math.cos(turn) * size, Math.sin(turn) * size],
    [acrossX, acrossY] = [Math.cos(turn * 1.7 + 0.5), Math.sin(turn * 1.7 + 0.5)],
    offset = (order * 0.618034 + copy * 0.37) % 1,
    first = part.position.length / 3,
    letIn = pictureInset(part.uv, corners);
  for (const i of corners) {
    const fromX = places[i * 3] - foot[0],
      fromY = places[i * 3 + 1] - foot[1],
      high = (places[i * 3 + 2] - foot[2]) * (isTree ? size : 1),
      across = (fromY * cos + fromX * sin) * acrossX - (fromX * cos - fromY * sin) * acrossY,
      back = across * (Math.cos(rise) - 1) - high * Math.sin(rise),
      x = fromX * cos - fromY * sin - acrossY * back,
      y = fromX * sin + fromY * cos + acrossX * back,
      out = Math.hypot(x, y),
      z = rise
        ? foot[2] + high * Math.cos(rise) + (across + reach * 0.25) * Math.sin(rise)
        : Math.max(crown.foot, foot[2] + lift + high + slant * out),
      up = clamp((z - center) / half, -1, 1),
      isBough = isTree && leaf.isFlat,
      // (round, as the whole crown is; boughs of a fir are told apart by the dark between them)
      round = new THREE.Vector3(
        (x + (isTree ? 0 : foot[0] - middle[0])) / wide,
        (y + (isTree ? 0 : foot[1] - middle[1])) / wide,
        0.35 + 0.55 * up
      ).normalize(),
      outer = isBough ? Math.min(1, out / reach) ** 1.5 : Math.min(1, out / (wide * Math.max(0.35, 1 - 0.6 * Math.max(0, up)))),
      light = (isBough ? 0.44 + 0.66 * outer : 0.7 + 0.3 * outer) * (0.88 + 0.12 * up) * (0.84 + 0.32 * offset);
    part.position.push(foot[0] + x, foot[1] + y, z);
    part.normal.push(round.x, round.y, round.z);
    part.picture.push(...letIn(part.uv[i * 2], part.uv[i * 2 + 1]));
    part.leaf.push(Math.min(1, out / reach), Math.min(1, light), offset + (copy ? 2 : 0), 1);
  }
  const now = new Map(corners.map((corner, i) => [corner, first + i]));
  part.index.push(...triangles.map(corner => now.get(corner)));
}

// How far over a bough the next one of the same trunk is.
function gapAbove({ foot }, leaves, { tall, wide }) {
  let gap = Infinity;
  for (const other of leaves) {
    const up = other.foot[2] - foot[2];
    if (other.isFlat && up > tall * 0.03 && up < gap && Math.hypot(other.foot[0] - foot[0], other.foot[1] - foot[1]) < wide * 0.4) gap = up;
  }
  return gap;
}

function pictureInset(uv, corners) {
  const [across, down] = [0, 1].map(axis => {
    const values = corners.map(i => uv[i * 2 + axis]),
      least = minOf(values),
      most = maxOf(values);
    return { middle: (least + most) / 2, share: most > least ? 1 - Math.min(0.1, (2 * EDGE) / (most - least)) : 1 };
  });
  return (u, v) => [across.middle + (u - across.middle) * across.share, down.middle + (v - down.middle) * down.share];
}

function geometryOf({ position, normal, picture, leaf, index }) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(picture, 2));
  geometry.setAttribute('leaf', new THREE.Float32BufferAttribute(leaf, 4));
  geometry.setIndex(index);
  geometry.computeBoundingBox();
  return geometry;
}

// ---- how it is drawn ----

// leaf: how far out on its card a corner is, how light it lies in the crown, an offset of the card (2 more for one that was
// added), and 1 for leaves, 0 for wood. own (for each plant): an offset, and its colour
// look: where the picture is cut, how easily it bends in the wind and before craft, and how much brighter its picture is drawn
const VERTEX = `
  attribute vec4 leaf, own;
  uniform vec4 look;
  varying vec2 vUv; varying vec3 vNormal, vPlace; varying vec4 vLeaf, vOwn;
  ${SWAY_GLSL}
  void main() {
    vec3 place = (instanceMatrix * vec4(position, 1.0)).xyz, foot = instanceMatrix[3].xyz;
    float size = length(instanceMatrix[0].xyz), high = max(0.0, place.z - foot.z), turn = fract(leaf.z);
    vec3 to = swayed(mix(foot.xy, place.xy, look.z), high, own.x, look.y, look.z * (0.2 + 0.8 * leaf.x * leaf.w));
    // (and the leaves by themselves, up and down)
    to.z += leaf.x * leaf.w * (0.25 + 0.75 * wind.z) * min(size, 2.0) * 0.55 * sin(clock.x * (2.3 + turn) + (turn + own.x) * 6.283) * min(1.0, wind.z * 5.0);
    vPlace = place + to; vUv = uv; vLeaf = leaf; vOwn = vec4(own.yzw, high);
    vLeaf.z = leaf.z < 1.5 ? 0.0 : smoothstep(0.78 * turn, 0.78 * turn + 0.22, clamp((distance(cameraPosition, foot) - ${THINS[0]}.0) / ${THINS[1] - THINS[0]}.0, 0.0, 1.0));
    vNormal = normalize(mat3(instanceMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.0);
  }`;
const FRAGMENT = `
  uniform sampler2D map; uniform vec4 look; uniform vec3 diffuse, emissive;
  uniform vec3 sunDir, sunColor, fillDir, fillColor, fillDir2, fillColor2, ambient, fogTint; uniform vec2 fogRange;
  uniform highp sampler2DShadow shadowMap; uniform mat4 shadowMatrix; uniform float shadowOn;
  varying vec2 vUv; varying vec3 vNormal, vPlace; varying vec4 vLeaf, vOwn;
  ${DEPTHS_GLSL}
  float sunlit(vec3 place) {
    if (shadowOn < 0.5) return 1.0;
    vec3 at = (shadowMatrix * vec4(place, 1.0)).xyz;
    if (min(at.x, at.y) < 0.0 || max(at.x, max(at.y, at.z)) > 1.0) return 1.0;
    vec2 edge = min(at.xy, 1.0 - at.xy);
    return mix(1.0, texture(shadowMap, vec3(at.xy, at.z - 0.0022)), smoothstep(0.0, 0.05, min(edge.x, edge.y)));
  }
  void main() {
    vec4 picture = texture2D(map, vUv);
    float away = distance(cameraPosition, vPlace), isLeaf = vLeaf.w;
    vec3 view = (vPlace - cameraPosition) / away, normal = normalize(vNormal);
    // (a card seen along its board is no plank, and from far off no row of dots in the air)
    float facing = abs(dot(normalize(cross(dFdx(vPlace), dFdy(vPlace))), view)), far = smoothstep(350.0, 800.0, away);
    float edge = isLeaf * (1.0 - smoothstep(mix(0.09, 0.02, far), mix(0.13, 0.05, far), facing));
    // (far off a dot is a mean of leaf and gaps: less is cut)
    if (picture.a <= mix(look.x * (1.0 - 0.3 * smoothstep(1500.0, 3000.0, away)), 1.01, max(vLeaf.z, edge))) discard;
    if (isLeaf < 0.5 && dot(normal, view) > 0.0) normal = -normal;
    float open = sunlit(vPlace + normal * 2.0 + sunDir * 12.0 * isLeaf), toSun = dot(normal, sunDir), deep = shadeShare(vPlace);
    vec3 soft = mix(ambient, deepShade.rgb, deep) + (fillColor * max(dot(normal, fillDir) * 0.5 + 0.5, 0.0) + fillColor2 * max(dot(normal, fillDir2) * 0.5 + 0.5, 0.0)) * 0.7 * (1.0 - deep);
    soft *= mix(0.82, 1.0, open);
    // (leaves keep their own colour under a coloured sky)
    soft = mix(soft, vec3(dot(soft, vec3(0.3, 0.59, 0.11))) * 1.08, 0.45 * isLeaf);
    float sun = mix(max(toSun, 0.0), max(0.0, (toSun + 0.4) / 1.4), isLeaf), through = pow(max(dot(view, sunDir), 0.0), 5.0) * isLeaf * 0.7;
    vec3 color = picture.rgb * mix(vec3(1.0), look.w * vOwn.rgb, isLeaf);
    color *= emissive * 2.0 + diffuse * (soft * vLeaf.y * (1.0 - 0.45 * (1.0 - isLeaf) * exp(-vOwn.w * 0.25)) + sunColor * (0.09 * isLeaf + open * (sun * mix(1.0, vLeaf.y, 0.6) + through * vec3(1.0, 1.1, 0.55))));
    // (none is one loud green)
    float top = max(color.r, max(color.g, color.b)), much = (top - min(color.r, min(color.g, color.b))) / max(top, 0.001);
    if (much > 0.44) color = mix(color, mix(vec3(dot(color, vec3(0.3, 0.59, 0.11))), color, (0.44 + (much - 0.44) * 0.4) / much), isLeaf);
    float clear = fogRange.y > 0.0 ? clamp((fogRange.y - away) / max(1.0, fogRange.y - fogRange.x), 0.0, 1.0) : 1.0;
    gl_FragColor = vec4(inHaze(color, vPlace, clear), 1.0);
  }`;

const LIGHTS = [
  'sunDir',
  'sunColor',
  'fillDir',
  'fillColor',
  'fillDir2',
  'fillColor2',
  'ambient',
  'fogTint',
  'fogRange',
  'depths',
  'deepHaze',
  'deepShade',
  'hazeLayers',
  'shadowMap',
  'shadowMatrix',
  'shadowOn'
];

// source: the plant's own material; cut: the alpha its picture is cut at, 0 for wood; bright: how much brighter its leaves are
export function leafMaterial(source, { cut, bright, isTree }) {
  const colorOf = (name, plain) =>
      source.uniforms[name]?.value?.isColor ? source.uniforms[name].value.clone() : new THREE.Color(plain, plain, plain),
    isUnlit = !!source.defines?.UNLIT;
  return new THREE.ShaderMaterial({
    name: 'groundLeaves',
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: THREE.DoubleSide,
    uniforms: {
      map: source.uniforms.map,
      look: { value: new THREE.Vector4(cut || -1, isTree ? 1 : 1.6, isTree ? 0.15 : 1, bright) },
      diffuse: { value: isUnlit ? new THREE.Color(1, 1, 1) : colorOf('diffuse', 1) },
      emissive: { value: isUnlit ? new THREE.Color(0, 0, 0) : colorOf('emissive', 0) },
      ...swayValues,
      ...Object.fromEntries(LIGHTS.map(name => [name, lighting[name]]))
    }
  });
}

const DARKEST = 0.22, // leaves whose picture is darker are drawn brighter
  MOST_BRIGHTER = 1.35;
const lightOf = ([red, green, blue]) => 0.3 * red + 0.59 * green + 0.11 * blue;

// How much brighter leaves of this mean colour are drawn: many pictures are nearly black.
export const brighterFor = color => (color ? clamp(DARKEST / Math.max(0.004, lightOf(color)), 1, MOST_BRIGHTER) : 1);

// What sets one plant apart from the next: an offset, and its colour as a share of its picture's. The leaves of a bush are
// brought near to the light of the ground it stands on (groundplants.js lookAt), or it lies like plastic on dirt.
export function ownLook({ x, y }, ground, leaves, isTree) {
  const one = 0.5 + 0.5 * Math.sin(x * 0.31 + Math.sin(y * 0.17) * 3),
    other = 0.5 + 0.5 * Math.sin(y * 0.27 + Math.sin(x * 0.23) * 3),
    own = [0.96 + 0.08 * one, 1, 0.95 + 0.06 * one].map(value => value * (0.92 + 0.16 * other));
  if (isTree || !leaves) return [one, ...own];
  const light = Math.max(0.02, lightOf(leaves)),
    under = lightOf(ground) * ground[3],
    share = 0.82 * Math.min(1.1, Math.max(0.7 * under, Math.min(under, light)) / light);
  return [
    one,
    ...own.map((value, i) => clamp(value * share * 0.85 + (0.15 * ground[i] * ground[3]) / Math.max(0.05, leaves[i]), 0.1, 2.5))
  ];
}
