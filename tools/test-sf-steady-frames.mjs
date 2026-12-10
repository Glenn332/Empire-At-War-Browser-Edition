// The starfighter modes' frame pacing (steadyframes.js): a whole share of the refresh, slower for a page that cannot keep
// up, and back up once it can.
import assert from 'node:assert/strict';
import { SteadyFrames } from '../public/js/game/steadyframes.js';

// A screen of `hz` and a page whose frames take `work(t)` ms: the shown rate over each second.
function run(hz, seconds, work) {
  const S = new SteadyFrames(),
    refresh = 1000 / hz,
    rates = [];
  let drawnAt = -1e9,
    busy = 0,
    shown = 0,
    second = 1;
  for (let k = 0; k * refresh < seconds * 1000; k++) {
    const now = k * refresh;
    if (now >= second * 1000) {
      rates.push(shown);
      shown = 0;
      second++;
    }
    if (now < busy) continue; // (still at work on the last frame: no callback)
    S.note(now);
    const cap = S.cap(60);
    if (now - drawnAt < 1000 / cap - refresh * 0.5) continue;
    S.frameDrawn(now, cap);
    const ms = work(now / 1000);
    S.worked(ms);
    busy = now + ms;
    drawnAt = now;
    shown++;
  }
  return { S, rates };
}
const near = (a, b, why) => assert.ok(Math.abs(a - b) <= 2, `${why}: ${a}, not ${b}`);

near(run(200, 20, () => 8).rates.at(-1), 67, 'a page that keeps up, on 200 Hz');
near(run(60, 20, () => 8).rates.at(-1), 60, 'on 60 Hz');
near(run(200, 30, () => 18).rates.at(-1), 50, 'too slow for 67');
{
  const { rates } = run(200, 120, t => (t < 20 ? 23 : 9));
  near(rates[18], 40, 'in heavy fire');
  near(rates.at(-1), 67, 'and back up after it');
}
{
  // work that fits the faster pace, though its frames come late there (the graphics card is the slow one): few tries
  const S = new SteadyFrames();
  S.hz = 200;
  let steps = 0,
    was = 0;
  for (let c = 0; c < 400; c++) {
    S.late = S.extra ? 0 : 60;
    S.works = Array(120).fill(8);
    S.check(3 + S.extra);
    if (S.extra !== was) steps++;
    was = S.extra;
  }
  assert.ok(steps < 45, `it does not keep changing pace (${steps} changes in 400 checks)`);
}
console.log('sf steady frames ok');
