import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { installSimMath } from '../public/js/game/simmath.js';

const bytes = await readFile(new URL('../public/js/game/simmath.wasm', import.meta.url));
const module = new WebAssembly.Module(bytes);
assert.deepEqual(WebAssembly.Module.imports(module), []);
const native = { sin: Math.sin, hypot: Math.hypot };
globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => bytes });
await installSimMath();
for (const x of [-10, -1, 0, 0.1, 1, 10]) assert.ok(Math.abs(Math.sin(x) - native.sin(x)) < 1e-14);
assert.ok(Math.abs(Math.hypot(3, 4, 12) - native.hypot(3, 4, 12)) < 1e-12);
assert.equal(Math.hypot(), 0);
assert.equal(Math.hypot(Infinity, NaN), Infinity);
console.log('desktop simulation math: standalone module and math checks passed');
