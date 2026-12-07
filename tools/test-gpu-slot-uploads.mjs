// The WebGPU renderer's persistent slots (bundled draws) go to the card only where a slot written this frame differs
// from what the card holds (GPURenderer.sendSlots). Checks, with a recording queue standing in for the card, that the
// card's copy always ends equal to the page's after each frame, and that unchanged slots are not sent again.
import assert from 'node:assert/strict';
import { GPURenderer } from '../public/js/gpu/renderer.js';

const SLOT = 256, W = SLOT / 4;
const cap = 64;
const card = { slots: new Uint32Array(cap * W), ind: new Uint32Array(cap * 5) };
let bytes = 0, writes = 0;
const P = { buffer: 'slots', f32: new Float32Array(cap * W), cap, used: 40, sent: new Uint32Array(cap * W), sentInd: new Uint32Array(cap * 5), touched: [], all: true };
P.u32 = new Uint32Array(P.f32.buffer);
const I = { buffer: 'ind', u32: new Uint32Array(cap * 5) };
const q = {
  writeBuffer(buf, off, src, at, n) {
    const dst = buf === 'slots' ? card.slots : card.ind;
    const s = new Uint32Array(src.buffer, src.byteOffset, src.length);
    dst.set(s.subarray(at, at + n), off / 4);
    bytes += n * 4;
    writes++;
  }
};
const r = Object.create(GPURenderer.prototype);
r.pslots = P;
r.indirect = I;
let seed = 1;
const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
const frame = touch => {
  bytes = writes = 0;
  for (const [k, change] of touch) {
    if (change) {
      P.f32[k * W + Math.floor(rnd() * W)] = rnd();
      if (rnd() < 0.3) I.u32[k * 5 + Math.floor(rnd() * 5)] = Math.floor(rnd() * 1000);
    }
    P.touched.push(k);
  }
  r.sendSlots(q);
  assert.deepEqual(card.slots.subarray(0, P.used * W), P.u32.subarray(0, P.used * W), 'the card holds the page slots');
  assert.deepEqual(card.ind.subarray(0, P.used * 5), I.u32.subarray(0, P.used * 5), 'and the indirect draws');
  assert.equal(P.touched.length, 0, 'the frame list is emptied');
};
for (let k = 0; k < 40; k++) P.f32[k * W] = k + 1;
frame([]);
assert.equal(bytes, 40 * (SLOT + 20), 'a new buffer goes whole');
frame(Array.from({ length: 40 }, (_, k) => [k, false]));
assert.equal(writes, 0, 'nothing changed: nothing sent');
frame([[5, true]]);
assert.equal(writes, 2, 'one changed slot: one slot write and one indirect write');
assert.equal(bytes, SLOT + 20);
frame([[3, true], [9, true], [30, true], [3, false]]);
assert.equal(writes, 4, 'slots within 8 of each other go in one run; a far one in its own');
for (let f = 0; f < 200; f++) frame(Array.from({ length: 1 + Math.floor(rnd() * 40) }, () => [Math.floor(rnd() * 40), rnd() < 0.4]));
// a -0 written over 0 (same number, other bytes) is sent: the comparison is by bytes
P.f32[7 * W + 3] = -0;
frame([[7, false]]);
assert.equal(writes, 2, 'a change of bytes alone is sent');
console.log('gpu slot uploads: ok');
