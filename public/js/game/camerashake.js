import * as THREE from 'three';

// Standard Perlin permutation with cubic interpolation.
const permutation = [
  151,160,137,91,90,15,131,13,201,95,96,53,194,233,7,225,140,36,103,30,69,142,8,99,37,240,21,10,23,190,6,148,
  247,120,234,75,0,26,197,62,94,252,219,203,117,35,11,32,57,177,33,88,237,149,56,87,174,20,125,136,171,168,68,175,
  74,165,71,134,139,48,27,166,77,146,158,231,83,111,229,122,60,211,133,230,220,105,92,41,55,46,245,40,244,102,143,54,
  65,25,63,161,1,216,80,73,209,76,132,187,208,89,18,169,200,196,135,130,116,188,159,86,164,100,109,198,173,186,3,64,
  52,217,226,250,124,123,5,202,38,147,118,126,255,82,85,212,207,206,59,227,47,16,58,17,182,189,28,42,223,183,170,213,
  119,248,152,2,44,154,163,70,221,153,101,155,167,43,172,9,129,22,39,253,19,98,108,110,79,113,224,232,178,185,112,104,
  218,246,97,228,251,34,242,193,238,210,144,12,191,179,162,241,81,51,145,235,249,14,239,107,49,192,214,31,181,199,106,
  157,184,84,204,176,115,121,50,45,127,4,150,254,138,236,205,93,222,114,67,29,24,72,243,141,128,195,78,66,215,61,156,180
];
const hash = index => permutation[index & 255];
const smooth = value => value * value * (3 - 2 * value);
const blend = (from, to, weight) => from + (to - from) * weight;

function gradient(index, x, y, z) {
  const direction = hash(index) & 15;
  const first = direction < 8 ? x : y;
  const second = direction < 4 ? y : direction === 12 || direction === 14 ? x : z;
  return (direction & 1 ? -first : first) + (direction & 2 ? -second : second);
}

export function cameraNoise(x, y, z) {
  const column = Math.floor(x), row = Math.floor(y), layer = Math.floor(z);
  x -= column;
  y -= row;
  z -= layer;
  const left = hash(column) + row, right = hash(column + 1) + row;
  const horizontal = smooth(x), vertical = smooth(y);
  function slice(depth, height) {
    return blend(
      blend(gradient(hash(left) + depth, x, y, height), gradient(hash(right) + depth, x - 1, y, height), horizontal),
      blend(gradient(hash(left + 1) + depth, x, y - 1, height), gradient(hash(right + 1) + depth, x - 1, y - 1, height), horizontal),
      vertical
    );
  }
  return blend(slice(layer, z), slice(layer + 1, z - 1), smooth(z));
}

function screenNoise(time, depth) {
  let total = 0, scale = 1;
  for (let i = 0; i < 3; i++) {
    time *= scale;
    depth *= scale;
    total += cameraNoise(time, 0, depth) / scale;
    scale *= 1.9;
  }
  return total;
}

const displacement = new THREE.Vector3();
const aim = new THREE.Vector3();

// Compute offsets from the unshaken pose so shake never feeds back into the camera lag.
export function shakeCamera(camera, target, progress, frequency, horizontal, vertical, length = 0, easeIn = 0, easeOut = 0.1) {
  if (progress < 0 || progress >= 1) return;
  const eye = camera.position;
  const envelope = smooth(Math.min(1, easeIn ? progress / easeIn : 1, easeOut ? (1 - progress) / easeOut : 1));
  const time = progress * frequency;
  displacement.set(horizontal * screenNoise(time, 0) * envelope, vertical * screenNoise(time, 100) * envelope, 0);
  if (length) {
    const x = eye.x * 0.001, y = eye.y * 0.001, z = eye.z * 0.001;
    displacement.x += 10 * length * cameraNoise(x, y, z);
    displacement.y += length * cameraNoise(x, y, z + 100);
    displacement.z += 10 * length * cameraNoise(x, y, z + 303.14159);
  }
  displacement.applyQuaternion(camera.quaternion);
  aim.subVectors(target, eye).normalize().multiplyScalar(1000).add(eye).add(displacement);
  eye.addScaledVector(displacement, 0.1);
  camera.lookAt(aim);
}
