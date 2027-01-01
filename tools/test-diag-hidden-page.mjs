// The time a page spends hidden is not reported as one slow frame, nor blamed on garbage collection.
import assert from 'node:assert/strict';

let now = 0,
  seen = null;
globalThis.document = { hidden: false, addEventListener: (type, listener) => type === 'visibilitychange' && (seen = listener) };
Object.defineProperty(performance, 'memory', { value: { usedJSHeapSize: 500e6 }, configurable: true });
const { Diag } = await import('../public/js/diag.js');
const diag = new Diag(),
  frame = ms => {
    diag.begin((now += ms));
    diag.end();
  },
  hide = hidden => {
    document.hidden = hidden;
    seen?.();
  };

for (let i = 0; i < 60; i++) frame(16.7);
hide(true);
performance.memory.usedJSHeapSize = 400e6; // collected in the meantime
hide(false);
frame(12000);
frame(16.7);
assert.equal(diag.hitches.length, 0, 'coming back to the page is not a hitch');
assert(diag.median() < 20);

frame(300);
assert.equal(diag.hitches.length, 1, 'a slow frame on a visible page still is');
assert.equal(diag.hitches[0].ms, 300);

console.log('diag: hidden page ok');
