// Soot on the hull of a piece that broke off a craft (brokencraft.js): in patches, thickest toward where the craft broke. A
// mesh of its own that lies on the piece. Its WebGPU twin is hullSoot in gpu/programs-space.js.
import * as THREE from 'three';

const DARK = { least: 0.12, most: 0.93, middle: 0.42, toBreak: 0.5, patches: 0.55 }; // how black it is, 0 to 1
const PATCHES = 3; // patches across half a piece
const COLOR = [0.012, 0.011, 0.01];

let paint = null;
const sootPaint = () =>
  (paint ||= new THREE.ShaderMaterial({
    name: 'hullSoot',
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { color: { value: new THREE.Color().fromArray(COLOR) } },
    // (a hair nearer to the eye than the hull it lies on)
    vertexShader:
      'attribute float soot; varying float vSoot; void main() { vSoot = soot; vec4 p = modelViewMatrix * vec4(position, 1.0); p.xyz *= 0.9992; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'uniform vec3 color; varying float vSoot; void main() { gl_FragColor = vec4(color, vSoot); }'
  }));

function chance(x, y) {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

// group: a piece with its hull in it, `size` from its middle to its edge.
export function laySoot(group, size) {
  const places = [],
    dark = [],
    index = [],
    place = new THREE.Vector3(),
    toBreak = group.position.clone().negate().normalize(),
    patch = value => Math.round((value / size) * PATCHES);
  for (const { geometry, material, matrix, userData } of group.children) {
    const hull = geometry?.attributes?.position;
    if (!hull || !geometry.index || userData.inside || material.transparent || material.userData?.additive || material.defines?.SKINNED)
      continue;
    const known = new Map();
    for (const corner of geometry.index.array) {
      if (!known.has(corner)) {
        known.set(corner, dark.length);
        place.fromBufferAttribute(hull, corner).applyMatrix4(matrix);
        places.push(place.x, place.y, place.z);
        const own = chance(patch(place.x), patch(place.y) + 7 * patch(place.z)) - 0.5;
        dark.push(Math.max(DARK.least, Math.min(DARK.most, DARK.middle + (DARK.toBreak * place.dot(toBreak)) / size + DARK.patches * own)));
      }
      index.push(known.get(corner));
    }
  }
  if (!index.length) return;
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(places), 3));
  shape.setAttribute('soot', new THREE.BufferAttribute(new Float32Array(dark), 1));
  shape.setIndex(index);
  const soot = new THREE.Mesh(shape, sootPaint());
  soot.userData.inside = true;
  soot.renderOrder = 1;
  group.add(soot);
}
