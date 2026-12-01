// A proximity handler's range is a script's number and can be far larger than the map: the stock
// Exploding_Nav_Buoy.lua registers one at 20000000. The unit grid walk must clip to the cells that
// hold units, or every service of such a script walks tens of thousands of empty cells each way.
import assert from 'node:assert/strict';
const { World } = await import('../public/js/game/sim.js');

const CELL = 1024,
  at = (x, y, gridAt) => ({ x, y, gridAt }),
  units = [at(-3000, 100, 0), at(2000, -1500, 1), at(500, 500, 2)],
  grid = new Map();
for (const u of units) {
  const key = Math.floor(u.x / CELL) * 65536 + Math.floor(u.y / CELL);
  if (!grid.has(key)) grid.set(key, []);
  grid.get(key).push(u);
}
const world = {
  unitGrid: grid,
  unitGridN: units.length,
  units,
  unitGridCells: { minX: -3, maxX: 2, minY: -2, maxY: 1 }
};
const near = (x, y, range) => {
  const out = [];
  World.prototype.near.call(world, { x, y }, range, out);
  return out.map(u => u.gridAt).sort();
};

assert.deepEqual(near(0, 0, 100), [2], 'a short range still finds only what is in reach');

const started = performance.now(),
  all = near(0, 0, 20000000),
  ms = performance.now() - started;
assert.deepEqual(all, [0, 1, 2], 'a whole-map range finds every unit');
assert(ms < 1000, `a whole-map range walked the grid in ${ms.toFixed(1)} ms`);
console.log('PASS: a proximity range beyond the map is clipped to the cells that hold units');
