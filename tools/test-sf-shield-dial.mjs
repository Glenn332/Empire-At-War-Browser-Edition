// The shield dial in an ion storm: none while the storm has the shields knocked out, their own value once they have been
// back for half a second, and no flicker when they go and come back several times a second along its edge. Runs on CI.
import assert from 'node:assert/strict';
import { shieldsJammed } from '../public/js/game/sfion.js';

const world = { time: 10 };
const craft = { world, sfStormed: false };
assert.equal(shieldsJammed(null), false);
assert.equal(shieldsJammed(craft), false);
let flips = 0,
  was = null;
for (let i = 0; i < 100; i++) {
  world.time += 0.1;
  craft.sfStormed = i % 4 < 2;
  const now = shieldsJammed(craft);
  if (was !== null && now !== was) flips++;
  was = now;
}
assert.equal(flips, 0);
craft.sfStormed = true;
assert.equal(shieldsJammed(craft), true);
craft.sfStormed = false;
world.time += 0.4;
assert.equal(shieldsJammed(craft), true);
world.time += 0.2;
assert.equal(shieldsJammed(craft), false);
// (a craft met again in a battle whose clock starts anew)
craft.sfStormed = true;
shieldsJammed(craft);
craft.sfStormed = false;
world.time = 0;
assert.equal(shieldsJammed(craft), false);
console.log('shield dial ok');
