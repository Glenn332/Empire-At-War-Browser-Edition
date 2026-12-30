// The draw slots on the card hold what was written for them after every frame, and slots that stayed the same are not sent.
import assert from 'node:assert/strict';
import { GPURenderer } from '../public/js/gpu/renderer.js';

const WORDS = 256 / 4,
  CAP = 64;
const card = { slots: new Uint32Array(CAP * WORDS), draws: new Uint32Array(CAP * 5) };
let writes = 0;
const queue = {
  writeBuffer(name, offset, data, from, count) {
    writes++;
    card[name].set(new Uint32Array(data.buffer, data.byteOffset + from * 4, count), offset / 4);
  }
};
const f32 = new Float32Array(CAP * WORDS);
const renderer = {
  pslots: { buffer: 'slots', f32, u32: new Uint32Array(f32.buffer), cap: CAP, used: 0, written: [], sent: null },
  indirect: { buffer: 'draws', u32: new Uint32Array(CAP * 5) }
};
const { pslots, indirect } = renderer;
const write = (slot, value, count = 36) => {
  f32[slot * WORDS + 3] = value;
  indirect.u32[slot * 5] = count;
  pslots.written.push(slot);
};
const frame = () => {
  writes = 0;
  GPURenderer.prototype.sendSlots.call(renderer, queue);
  const used = pslots.used;
  assert.deepEqual(card.slots.slice(0, used * WORDS), pslots.u32.slice(0, used * WORDS), 'the card has every slot');
  assert.deepEqual(card.draws.slice(0, used * 5), indirect.u32.slice(0, used * 5), 'the card has every draw');
  assert.equal(pslots.written.length, 0, 'the next frame starts with none written');
  return writes;
};

// ---- the first frame sends all ----
pslots.used = 30;
for (let slot = 0; slot < 30; slot++) write(slot, slot);
assert.equal(frame(), 2);

// ---- the same again ----
for (let slot = 0; slot < 30; slot++) write(slot, slot);
assert.equal(frame(), 0, 'nothing goes to the card when nothing changed');

// ---- a few changes ----
for (let slot = 0; slot < 30; slot++) write(slot, slot === 4 || slot === 7 || slot === 29 ? -slot : slot);
assert.equal(frame(), 4, 'neighbours go together, the far one by itself');

// ---- only the count of a draw ----
write(12, 12, 72);
assert.equal(frame(), 2);

// ---- new slots, and one written twice ----
pslots.used = 33;
for (const slot of [32, 30, 31, 30]) write(slot, 100 + slot);
assert.equal(frame(), 2);
console.log('gpu slots ok');
