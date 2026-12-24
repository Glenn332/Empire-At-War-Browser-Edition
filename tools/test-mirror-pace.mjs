// The page of a player who joined a battle in space draws steady movement also when the host's updates lie unevenly
// far apart, and the host sends them in an even rhythm although its steps end a little early or late.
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
performance.now = realNow;
console.log('mirror pace ok');
