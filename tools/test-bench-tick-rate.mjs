// The tick rate in the performance overlay: over the last two seconds, its average and its lowest, and nothing counted
// while the battle is paused.
import assert from 'node:assert/strict';

const { TickRate } = await import('../public/js/benchoverlay.js');

const rate = new TickRate();
let now = 1000,
  ticks = 0;
const run = (seconds, perSecond) => {
  for (let i = 0; i < seconds * 2; i++) {
    now += 500;
    ticks += perSecond / 2;
    rate.add(ticks, now);
  }
};
rate.add(ticks, now);
assert.equal(rate.current, null, 'one reading says nothing yet');
run(1, 30);
assert.equal(rate.current, 30);
assert.equal(rate.lowest, null, 'the lowest is taken over whole two seconds');
run(9, 30);
assert.equal(rate.lowest, 30);
run(4, 15);
assert.equal(rate.current, 15);
assert.equal(rate.lowest, 15);
assert.ok(rate.average > 15 && rate.average < 30);

const { average } = rate;
rate.add(null, (now += 500));
assert.equal(rate.current, null);
now += 60000;
rate.add(ticks, now);
assert.equal(rate.average, average, 'a pause does not lower it');
run(4, 30);
assert.equal(rate.current, 30);

// ticks come in bunches: a reading may fall one short or one over
const bunched = new TickRate();
for (let i = 0; i <= 40; i++) bunched.add(i * 15 + (i % 2), i * 500);
assert.ok(Math.abs(bunched.current - 30) < 1 && bunched.lowest > 29);
console.log('The tick rate of the performance overlay passed');
