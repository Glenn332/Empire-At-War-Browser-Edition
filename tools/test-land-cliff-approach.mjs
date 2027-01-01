import assert from 'node:assert/strict';
import { LandPaths } from '../public/js/game/landpath.js';
import { TERRAIN } from '../public/js/game/landtables.js';
import { LandWorld } from '../public/js/game/land.js';

// A foe stands on a plateau whose only ramp is at the far end. The place at weapon range straight ahead is on the
// cliff edge itself, and the nearest the squad can get to that is below it, out of range.
const CELL = 20,
  SIZE = 80,
  MASK = TERRAIN.CLEAR,
  kind = new Uint16Array(SIZE * SIZE).fill(TERRAIN.CLEAR);
for (let y = 0; y < 60; y++) for (let x = 30; x < 50; x++) kind[y * SIZE + x] = TERRAIN.OBSTACLE;
const ground = {
  n: SIZE,
  kind,
  open: new Uint8Array(SIZE * SIZE).fill(1),
  groundVer: 0,
  map: { playMin: [0, 0], playMax: [(SIZE - 1) * CELL, (SIZE - 1) * CELL] }
};

function battle(withBox, foeAt) {
  const world = Object.create(LandWorld.prototype);
  world.paths = new LandPaths(ground);
  world.maskOf = () => MASK;
  world.time = 0;
  const orders = [];
  world.order = (squad, x, y, facing) => orders.push({ x, y, facing });
  world.edgeOf = () => 0;
  const walker = { x: 400, y: 400, range: 300, need: 1, path: [], type: { num: () => 0 }, off: { x: 0, y: 0 } },
    foe = { members: [{ ...foeAt, body: 0, hitRadius: 0 }] },
    squad = { members: [walker], foe, x: walker.x, y: walker.y, box: withBox ? { x: walker.x, y: walker.y, path: [] } : null };
  world.teamOf = q => q.box || null;
  return { world, squad, walker, orders };
}

for (const withBox of [true, false]) {
  const name = withBox ? 'a formation' : 'a single vehicle',
    foe = { x: 1100, y: 400 },
    { world, squad, walker, orders } = battle(withBox, foe);
  let travelled = 0;
  for (let i = 0; i < 60; i++) {
    const before = orders.length;
    world.advance(squad);
    if (orders.length === before) break;
    const goal = orders.at(-1);
    assert(Math.hypot(goal.x - foe.x, goal.y - foe.y) <= 300, `${name} is sent to a place its weapons reach from`);
    if (withBox) {
      const facing = Math.atan2(foe.y - goal.y, foe.x - goal.x);
      assert(Math.abs(goal.facing - facing) < 1e-9, 'it faces its foe from there');
    }
    // the squad makes 100 units of its way before it is sent again
    const way = world.route(walker.x, walker.y, goal.x, goal.y, 1);
    assert(way, `${name} can reach the place`);
    let left = 100;
    for (const point of way) {
      const length = Math.hypot(point.x - walker.x, point.y - walker.y),
        part = Math.min(1, left / (length || 1));
      walker.x += (point.x - walker.x) * part;
      walker.y += (point.y - walker.y) * part;
      travelled += length * part;
      left -= length * part;
      if (left <= 0) break;
    }
    squad.x = walker.x;
    squad.y = walker.y;
    if (withBox) Object.assign(squad.box, { x: walker.x, y: walker.y });
  }
  assert(Math.hypot(walker.x - foe.x, walker.y - foe.y) <= 301, `${name} gets into range`);
  assert(travelled < 2500, `${name} does not walk back and forth on the way (${Math.round(travelled)})`);
}

{
  const { world, squad, orders } = battle(true, { x: 400, y: 1000 });
  world.advance(squad);
  assert(Math.abs(orders[0].x - 400) < 1e-6 && Math.abs(orders[0].y - 700) < 1e-6, 'on open ground it goes straight to weapon range');
}
console.log('ok');
