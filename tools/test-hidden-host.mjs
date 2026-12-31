// The battle of a page that hosts pilots goes on while nobody looks at the page (hiddenhost.js).
import assert from 'node:assert';
import { keepHosting, stepHidden } from '../public/js/game/hiddenhost.js';

let time = 1000;
const now = () => time;
const battle = cost => ({
  last: 1000,
  over: false,
  paused: false,
  done: [],
  ownClockFrame(seconds) {
    this.done.push(seconds);
    time += cost;
  }
});

// quick steps: every moment of the battle is stepped, also the time the steps took
const quick = battle(5);
for (let i = 0; i < 30; i++) {
  time = 1000 + (i + 1) * 40;
  stepHidden(quick, now);
}
assert.ok(Math.abs(quick.done.reduce((sum, seconds) => sum + seconds, 0) - 1.2) < 1e-9, 'a quick host keeps the time of the battle');

// steps longer than the time they are for: the clock moves on past them, so there is always time for messages
time = 1000;
const slow = battle(90);
time = 1033;
stepHidden(slow, now);
assert.equal(slow.last, time, 'a slow host does not owe the time its steps took');
time += 33;
stepHidden(slow, now);
assert.ok(slow.done[1] < 0.034, 'so it is not late again at once');

// after a long wait it does not run far ahead
time += 60000;
stepHidden(slow, now);
assert.ok(slow.done[2] <= 0.1);

const told = battle(5);
Object.assign(told, { speed: 2, last: time, scripts: { updateStory: seconds => (told.story = seconds) } });
time += 50;
stepHidden(told, now);
assert.ok(Math.abs(told.story - 0.1) < 1e-9, 'scripts of a story go on at the speed of the battle');

const paused = battle(5);
paused.paused = true;
time += 40;
stepHidden(paused, now);
assert.equal(paused.done.length, 0, 'a paused battle stands still');
assert.equal(paused.last, time);

// the clock: only while the page is hidden, and only until the battle is over
const wait = ms => new Promise(done => setTimeout(done, ms));
const hosted = {
  last: performance.now(),
  over: false,
  steps: 0,
  ownClockFrame() {
    this.steps++;
  }
};
let isHidden = false;
const clock = keepHosting(hosted, 0.01, () => isHidden);
await wait(80);
assert.equal(hosted.steps, 0, 'a page in view steps as it draws');
isHidden = true;
for (let i = 0; i < 200 && hosted.steps <= 2; i++) await wait(25); // a busy computer needs longer
assert.ok(hosted.steps > 2, 'a hidden one by its own clock');
hosted.over = true;
await wait(40);
const steps = hosted.steps;
await wait(80);
assert.equal(hosted.steps, steps, 'not after the battle');
clock.stop();

// a dedicated server steps its battles itself, so a second clock would run them at twice the speed
globalThis.headlessHost = true;
const served = { ...hosted, over: false, steps: 0 };
assert.equal(keepHosting(served, 0.01, () => true), null, 'a server gets no clock');
await wait(80);
assert.equal(served.steps, 0, 'and its battle is not stepped twice');
delete globalThis.headlessHost;
console.log('hidden host ok');
process.exit(0);
