import assert from 'node:assert/strict';
import { createContext, runInContext } from 'node:vm';

// A battle's page in a frame, with the game's own page above it. Each page has its own Object, so what a page made can
// be told from its prototype.
const top = createContext({});
top.Object = runInContext('Object', top);
globalThis.window = { top };
const { inputState, setInputMethod, sharePointerPlace, shareWantedMode } = await import('../public/js/inputmethod.js');

const madeByTop = value => Object.getPrototypeOf(value) === top.Object.prototype;
setInputMethod('pad');
sharePointerPlace(12, 34);
shareWantedMode('map', 500);
assert.equal(inputState, top.swrInput, 'the state lives on the top page');
assert.equal(top.swrInput.method, 'pad');
assert.deepEqual({ ...top.swrInput.pointer }, { x: 12, y: 34 });
assert.deepEqual({ ...top.swrInput.wanted }, { mode: 'map', at: 500 });
// An object the frame made would keep the closed battle's page in memory.
for (const value of [top.swrInput, top.swrInput.pointer, top.swrInput.wanted]) assert.ok(madeByTop(value), 'made by the top page');
console.log('shared input state holds nothing of a battle page: ok');
