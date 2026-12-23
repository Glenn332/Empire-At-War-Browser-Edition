// The big ships' bolts (sfbolts.js): how long and wide a shot is drawn, that its tail never reaches back past its gun, and
// that the batch holds what it is given and no more. Needs no game files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ION, ShipBolts, boltShape } from '../public/js/game/sfbolts.js';

const out = [0, 0];
boltShape(18, 30, true, 750, 5000, out);
assert.ok(out[0] > 5 && out[0] < 10, 'a turbolaser is a few units thick');
assert.ok(out[1] > 100 && out[1] < 200, 'and much longer than that');
const far = out[1];
boltShape(18, 30, true, 750, 10, out);
assert.equal(out[1], 25, 'just out of the gun it reaches back to the gun');
boltShape(9, 30, true, 750, 5000, out);
assert.ok(out[1] < far, 'a smaller gun fires a shorter bolt');

const b = new ShipBolts(3);
b.begin();
for (let i = 0; i < 5; i++) b.add(i, 0, 0, 1, 0, 0, 7, 120, ION, i % 2 ? 2.25 : null);
b.end();
assert.equal(b.count, 3);
assert.equal(b.mesh.geometry.instanceCount, 3);
assert.ok(b.mesh.visible);
assert.deepEqual([...b.arrays[2]].filter((_, i) => i % 4 === 3), [0, 1.25, 0], 'an ion shot carries its beat, a laser none');
b.begin();
b.end();
assert.ok(!b.mesh.visible, 'nothing to draw, nothing drawn');

// (WebGPU draws nothing for a material with no twin of its name)
const gpu = fs.readFileSync(new URL('../public/js/gpu/programs-sf.js', import.meta.url), 'utf8');
assert.ok(gpu.includes(`'${b.mesh.material.name}'`), 'the bolts have a WebGPU twin');
console.log('sf bolts ok');

// a mod's fighter laser too thin to see is drawn with ours; a wider one, and anything but a laser, keeps its model
{
  const { SHIP_FLASH, threadBolt } = await import('../public/js/game/sfbolts.js');
  const look = half => ({ core: [{ half: 60 }, { half }] }),
    type = (name, scale) => ({ name, _shotModel: { scale } });
  assert.equal(threadBolt(type('Proj_Ship_Fighter_Laser_Cannon_Red', 0.015), look(14)), true);
  assert.equal(threadBolt(type('Proj_Ship_Laser_Light_R', 1), look(0.9)), false);
  assert.equal(threadBolt(type('Proj_Ship_Ion_Cannon_Fighter', 0.015), look(14)), false);
  assert.equal(threadBolt(type('Proj_Ship_Laser_Flash_Only', 1), { core: [] }), false, 'a model that is only a flash');
  assert.ok(SHIP_FLASH.test('P_GROUNDFLASH_RED') && SHIP_FLASH.test('P_TURBOFLASH_ION') && !SHIP_FLASH.test('p_laser_light_r'));
}
