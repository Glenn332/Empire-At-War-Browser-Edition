import assert from 'node:assert/strict';
import { GpuTiming } from '../public/js/gpu/timing.js';

globalThis.GPUBufferUsage = { QUERY_RESOLVE: 1, COPY_SRC: 2, COPY_DST: 4, MAP_READ: 8 };
globalThis.GPUMapMode = { READ: 1 };
let destroyed = 0;
const device = {
  createQuerySet: () => ({ destroy: () => destroyed++ }),
  createBuffer: () => ({
    mapAsync: async () => {},
    getMappedRange: () => new BigUint64Array([0n, 2000000n, 3000000n, 8000000n]).buffer,
    unmap() {},
    destroy: () => destroyed++
  })
};
const timing = new GpuTiming(device);
timing.begin();
assert.equal(timing.writes('scene'), undefined, 'disabled timing does not allocate queries');
timing.enabled = true;
for (let i = 0; i < 30; i++) timing.begin();
assert.equal(timing.writes('scene').beginningOfPassWriteIndex, 0);
assert.equal(timing.writes('post').beginningOfPassWriteIndex, 2);
const encoder = {
  resolveQuerySet: (_query, first, count) => assert.deepEqual([first, count], [0, 4]),
  copyBufferToBuffer: (_src, _from, _dst, _to, size) => assert.equal(size, 32)
};
timing.submitted(timing.resolve(encoder));
assert.equal(timing.pending, true);
await new Promise(resolve => setTimeout(resolve, 0));
assert.deepEqual(timing.report(), { averageMs: 7, worstMs: 7, sampledFrames: 1, passes: { scene: 2, post: 5 } });
assert.equal(timing.pending, false);
assert.equal(destroyed, 3);
console.log('WebGPU timing: ok');
