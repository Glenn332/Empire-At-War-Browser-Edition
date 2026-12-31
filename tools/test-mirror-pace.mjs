// A battle on the battle thread is drawn at an even speed, also when the page gets to its pictures late. The page of a player who
// joined a battle in space draws steady movement also when the host's updates lie unevenly far apart, and the host sends them in
// an even rhythm although its steps end a little early or late. And a battle thread counts as stopped only when it is.
import assert from 'node:assert/strict';
import { serveMods } from './front-rules.mjs';

serveMods(new Map());
const { SpaceMirror } = await import('../public/js/game/spacemirror.js');
const { TacticalStream } = await import('../public/js/game/tacticalstream.js');

const STEP = 1 / 30,
  FRAME = 1000 / 120;
const realNow = performance.now.bind(performance);
let now = 0;
performance.now = () => now;

// A craft flies 90 a second. How fast it is drawn, frame by frame, once the page has found its pace.
function drawnSpeeds(gaps) {
  let before = 0,
    after = 0,
    drawn = 0;
  const game = { speed: 1, world: { units: [], time: 0 }, settle() {}, remember() {}, present(k) { drawn = before + (after - before) * k; } };
  const mirror = SpaceMirror.headless(game);
  mirror.tick = 2 * STEP;
  mirror.apply = record => { before = after; after = record.time * 90; };
  const speeds = [];
  let time = 0,
    last = 0,
    index = 0;
  now = 1000;
  for (let frame = 0; frame < 1800; frame++) {
    now += FRAME;
    while (time + gaps[index % gaps.length] * STEP <= (now - 1000) / 1000) {
      time += gaps[index++ % gaps.length] * STEP;
      mirror.queue.push({ time });
      mirror.arrivedAt = now;
    }
    mirror.steady(FRAME / 1000, Infinity, false);
    if (frame > 600) speeds.push(((drawn - last) / FRAME) * 1000);
    last = drawn;
  }

  return speeds;
}
for (const gaps of [[2], [4], [2, 4, 4], [2, 4, 4, 2, 2, 4], [3, 3, 6]]) {
  const speeds = drawnSpeeds(gaps);
  assert(Math.min(...speeds) > 90 * 0.6 && Math.max(...speeds) < 90 * 1.5, `updates ${gaps} steps apart are drawn at ${Math.min(...speeds).toFixed(0)} to ${Math.max(...speeds).toFixed(0)} instead of 90`);
}

// A battle on the battle thread, on a screen of 60 pictures a second whose page works up to 6 ms before it gets to the
// craft: how much the drawn speed changes from one picture to the next.
function unevenness() {
  let before = 0,
    after = 0,
    drawn = 0;
  const game = {
    speed: 1,
    world: { units: [], time: 0 },
    settle() {},
    remember() {},
    present(k) {
      drawn = before + (after - before) * k;
    }
  };
  const mirror = SpaceMirror.headless(game);
  mirror.worker = { postMessage() {} };
  mirror.apply = record => {
    before = after;
    after = record.time * 90;
  };
  const speeds = [];
  let time = 0,
    last = 0;
  for (let picture = 0; picture < 1800; picture++) {
    const screen = 1000 + (picture * 1000) / 60;
    now = screen + ((picture * 7) % 6);
    while (1000 + time * 1000 <= now) {
      mirror.arrivedAt = 1000 + time * 1000;
      time += STEP;
      mirror.queue.push({ time });
    }
    mirror.steady(1 / 60, 1, true);
    if (picture > 600) speeds.push((drawn - last) * 60);
    last = drawn;
  }
  return speeds.reduce((sum, speed, i) => sum + (i ? Math.abs(speed - speeds[i - 1]) : 0), 0) / speeds.length / 90;
}
const uneven = unevenness();
assert(uneven < 0.04, `the drawn speed changes by ${(uneven * 100).toFixed(1)}% from picture to picture`);

// the battle hands over an update every second step, a few milliseconds early or late
const sent = [];
const lock = { host: true, peers: [1], gone: new Set(), started: true, tick: 0, game: { speed: 1 }, tx() {} };
const stream = new TacticalStream(lock, { available: () => true, capture: () => { sent.push(now); return {}; } });
const connection = stream.publisher.connections.get(1);
stream.publisher.ready = () => true;
const wobble = [0, -4, 5, -6, 3, -2, 6, -5];
for (let turn = 1; turn <= 300; turn++) {
  now = 5000 + turn * 2 * STEP * 1000 + wobble[turn % wobble.length];
  connection.sequence = connection.acknowledged = 0;
  stream.publish(now);
}
assert(sent.length >= 298, `${sent.length} of 300 updates were sent`);

// steps at twice the speed do not double the updates
sent.length = 0;
for (let turn = 1; turn <= 600; turn++) {
  now += STEP * 1000;
  connection.sequence = connection.acknowledged = 0;
  stream.publish(now);
}
assert(sent.length >= 295 && sent.length <= 305, `${sent.length} updates in 20 seconds`);
stream.close();

// ---- a battle thread that has stopped ----
// Draws `seconds` of a battle whose steps come `every` so many seconds, and returns when it was taken for stopped, if ever.
function stoppedAfter(seconds, every, { erredAt, frame = 1 / 60, cap = 1, first = 0, isPiloted = true } = {}) {
  const game = { speed: 1, world: { units: [], time: 0 }, settle() {}, remember() {}, present() {} },
    mirror = SpaceMirror.headless(game),
    from = now;
  let stopped = null,
    next = first;
  Object.assign(mirror, { saves: new Map(), worker: { postMessage() {} }, apply() {}, ping: async () => null });
  if (isPiloted) mirror.onStopped = () => (stopped ??= (now - from) / 1000);
  for (let time = 0; time < seconds; time += frame) {
    now = from + time * 1000;
    if (time >= next) {
      mirror.queue.push({ time: time + STEP });
      mirror.arrivedAt = now;
      next += every;
    }
    if (erredAt <= time) mirror.erredAt ??= now;
    mirror.steady(frame, cap, true);
  }
  now += 5000;
  return isPiloted ? stopped : !!mirror.silent;
}
const said = console.error;
console.error = () => {};
assert.equal(stoppedAfter(60, 8), null, 'a slow computer, with a step every eight seconds, is not taken for a stopped thread');
assert.equal(stoppedAfter(60, 1000, { frame: 1.1 }), null, 'nor is a page that is hardly drawn, as in a hidden tab');
assert.equal(stoppedAfter(60, 1000, { cap: 0 }), null, 'nor a pause');
assert.equal(stoppedAfter(60, 0.5, { erredAt: 3 }), null, 'nor an error after which the steps go on');
const quiet = stoppedAfter(60, 1000),
  broken = stoppedAfter(60, 1000, { erredAt: 5 });
assert(quiet > 10 && quiet < 10.5, `a silent thread is noticed after ${quiet} s`);
assert(broken >= 5 && broken < 5.5, `one that reported an error at 5 s is noticed at ${broken} s`);
const never = stoppedAfter(60, 1000, { first: Infinity }),
  dead = stoppedAfter(60, 1000, { first: Infinity, erredAt: 0 });
assert(never > 10 && never < 10.5, `one that hangs in its first step is noticed after ${never} s`);
assert(dead >= 1.5 && dead < 2, `one that died before it is noticed after ${dead} s`);
assert.equal(stoppedAfter(60, 1, { first: 8 }), null, 'a slow first step is not taken for one');
assert.equal(stoppedAfter(60, 1000, { first: Infinity, cap: 0 }), null, 'nor a pause before it');
const strategy = stoppedAfter(60, 1000, { first: Infinity, isPiloted: false });
assert.equal(strategy, false, 'a strategy battle waits for its first step as long as it takes');
await new Promise(setImmediate);
console.error = said;

// ---- a save the thread does not answer ----
const game = { world: {}, renderer: { rig: {} } },
  copy = SpaceMirror.headless(game),
  stuck = SpaceMirror.headless(game),
  asked = [];
await assert.rejects(copy.save(), /another player's battle/, 'a joined page has no battle of its own to save');
Object.assign(stuck, { saves: new Map(), worker: { postMessage: ({ id }) => asked.push(id), terminate() {} } });
const later = globalThis.setTimeout,
  waits = [];
globalThis.setTimeout = then => waits.push(then);
const unanswered = stuck.save(),
  left = stuck.save(),
  answered = stuck.save();
globalThis.setTimeout = later;
waits[0]();
await assert.rejects(unanswered, /stopped responding/, 'the wait ends');
stuck.saves.get(asked[2]).res('the save');
assert.equal(await answered, 'the save');
stuck.stop();
await assert.rejects(left, /stopped responding/, 'and it ends with the battle');
performance.now = realNow;
console.log('mirror pace ok');
