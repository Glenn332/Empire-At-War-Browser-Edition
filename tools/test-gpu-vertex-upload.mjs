// The WebGPU renderer sends a rewritten geometry's changed vertex rows only, not its whole buffer. A draped ring
// batch (selection rings, the highlight marks under every unit on land) is rewritten every frame; sending all of its
// rows each time doubled the land benchmark's frame time after 0.1.22.
import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.GPUBufferUsage ||= { VERTEX: 32, INDEX: 16, COPY_DST: 8, STORAGE: 128, UNIFORM: 64 };
const { GPURenderer } = await import('../public/js/gpu/renderer.js');

// A device whose buffers are plain arrays, counting the floats each frame sends.
function fakeRenderer() {
  const r = Object.create(GPURenderer.prototype),
    stats = { floats: 0, writes: 0, buffers: 0 };
  r.device = {
    createBuffer: ({ size }) => {
      stats.buffers++;
      return { size, mem: new Float32Array(size / 4) };
    },
    queue: {
      writeBuffer: (buffer, at, data, from = 0, count = data.length - from) => {
        stats.floats += count;
        stats.writes++;
        buffer.mem.set(data.subarray(from, from + count), at / 4);
      }
    }
  };
  Object.assign(r, { geos: new WeakMap(), geoSeen: new WeakMap(), later() {} });
  return { r, stats };
}

const pipe = {
  vertex: [
    ['position', 3],
    ['uv', 2]
  ],
  instance: [],
  stride: 20
};
const expected = geo => {
  const p = geo.attributes.position.array,
    uv = geo.attributes.uv.array,
    out = new Float32Array(geo.attributes.position.count * 5);
  for (let i = 0; i < geo.attributes.position.count; i++) out.set([p[i * 3], p[i * 3 + 1], p[i * 3 + 2], uv[i * 2], uv[i * 2 + 1]], i * 5);
  return out;
};
// a batch laid out like a draped ring batch: `max` rings of 9 x 9 points, rewritten in place every frame
function ringBatch(max) {
  const points = 81,
    geo = new THREE.BufferGeometry(),
    pos = new THREE.BufferAttribute(new Float32Array(max * points * 3), 3);
  pos.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', pos);
  geo.setAttribute(
    'uv',
    new THREE.BufferAttribute(
      Float32Array.from({ length: max * points * 2 }, (_, i) => i % 7),
      2
    )
  );
  const frame = (n, t) => {
    for (let k = 0; k < n * points * 3; k++) pos.array[k] = Math.sin(k * 0.37 + t);
    pos.clearUpdateRanges();
    pos.addUpdateRange(0, n * points * 3);
    pos.needsUpdate = true;
  };
  return { geo, frame, points };
}

{
  const { r, stats } = fakeRenderer(),
    { geo, frame, points } = ringBatch(1024);
  const buffer = r.geometryOf(pipe, geo);
  assert.equal(stats.floats, 1024 * points * 5, 'the first frame sends the whole batch');
  for (let t = 1; t <= 60; t++) {
    stats.floats = 0;
    frame(50, t);
    assert.equal(r.geometryOf(pipe, geo), buffer, 'the batch keeps its buffer');
    assert.ok(stats.floats <= 50 * points * 5, `frame ${t} sends ${stats.floats} floats for 50 rings of 1024`);
  }
  assert.deepEqual(buffer.mem, expected(geo), 'and the buffer holds every row as the geometry has it');
  stats.floats = 0;
  r.geometryOf(pipe, geo);
  assert.equal(stats.floats, 0, 'an unchanged frame sends nothing');
}

// a range in the middle of the buffer sends just those rows, at their place
{
  const { r, stats } = fakeRenderer(),
    { geo } = ringBatch(4);
  const buffer = r.geometryOf(pipe, geo),
    pos = geo.attributes.position;
  for (let k = 30; k < 63; k++) pos.array[k] = 100 + k;
  pos.clearUpdateRanges();
  pos.addUpdateRange(30, 33);
  pos.needsUpdate = true;
  stats.floats = 0;
  r.geometryOf(pipe, geo);
  assert.equal(stats.floats, 11 * 5, 'rows 10 to 20');
  assert.deepEqual(buffer.mem, expected(geo));
}

// a change without update ranges, or a swapped attribute, rebuilds the whole buffer
{
  const { r, stats } = fakeRenderer(),
    { geo } = ringBatch(2);
  const buffer = r.geometryOf(pipe, geo),
    pos = geo.attributes.position,
    all = pos.count * 5;
  pos.array[5] = 42;
  pos.clearUpdateRanges();
  pos.needsUpdate = true;
  stats.floats = 0;
  r.geometryOf(pipe, geo);
  assert.equal(stats.floats, all, 'no ranges: everything');
  assert.deepEqual(buffer.mem, expected(geo));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2).fill(0.5), 2));
  stats.floats = 0;
  r.geometryOf(pipe, geo);
  assert.equal(stats.floats, all, 'a new attribute: everything');
  assert.deepEqual(buffer.mem, expected(geo));
}

// static geometry keeps no second copy of its vertices
{
  const { r } = fakeRenderer(),
    geo = new THREE.PlaneGeometry(10, 10, 8, 8);
  r.geometryOf(pipe, geo);
  assert.equal(r.geos.get(geo.attributes.position).get('position,uv').data, null);
}

// the values of a material go out when they change, compared by their bits, and once a frame at most
{
  const { r, stats } = fakeRenderer(),
    material = { glow: 0.5 },
    f32 = new Float32Array(4),
    state = {
      fam: { block: { size: 16, fill: ({ glow }, out) => out.set([1, 2, 3, glow]) } },
      block: { buffer: r.device.createBuffer({ size: 16 }), f32, bits: new Uint32Array(f32.buffer), sent: null, frame: -1 }
    },
    draw = frame => {
      r.frameNo = frame;
      r.fillBlock(state, material);
      return stats.writes;
    };
  assert.equal(draw(1), 1, 'the first time they are sent');
  assert.equal(draw(1), 1, 'once a frame');
  assert.equal(draw(2), 1, 'unchanged values are not sent again');
  material.glow = 0;
  assert.equal(draw(3), 2);
  material.glow = -0;
  assert.equal(draw(4), 3, 'minus zero is another value');
  material.glow = NaN;
  assert.equal(draw(5), 4);
  assert.equal(draw(6), 4, 'and no number stays no number');
  material.glow = 0.25;
  draw(7);
  assert.deepEqual([...state.block.buffer.mem], [1, 2, 3, 0.25]);
}

console.log('gpu vertex upload ok');
