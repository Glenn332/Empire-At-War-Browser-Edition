// How long the boost of a craft lasts and how it comes back (Boost_Size of Control.Set_Craft, the rules Boost_Refill_Throttle
// and Boost_Restart): as ever without them, and on the page of a player who joined.
import assert from 'node:assert/strict';
import { ControlRules } from '../public/js/game/controlrules.js';
import { craftNumbersFrom } from '../public/js/game/craftnumbers.js';
import { flownCraft, TICK } from './flown-craft.mjs';

const near = (value, wanted, off, what) => assert(Math.abs(value - wanted) <= off, `${what}: ${value} for ${wanted}`);

// Seconds until what is asked for, flown with these keys.
function until(one, isThere, input, most = 200) {
  for (let count = 1; count * TICK < most; count++) {
    one.fly(TICK, input);
    if (isThere(one.pilot)) return count * TICK;
  }
  return Infinity;
}
const isEmpty = ({ boost }) => boost <= 0.02,
  isFull = ({ boost }) => boost === 1;
const craft = (rules, Boost_Size) => flownCraft(rules, { numbers: Boost_Size ? { Boost_Size } : null });

// ---- how long it lasts, and until it is full again ----
for (const [size, rules, lasts, slow, fast] of [
  [undefined, {}, 0.98 / 0.34, 0.98 / 0.13, 0.98 / 0.13],
  [1, {}, 0.98 / 0.34, 0.98 / 0.13, 0.98 / 0.13],
  [1.5, {}, (0.98 * 1.5) / 0.34, (0.98 * 1.5) / 0.13, (0.98 * 1.5) / 0.13],
  [0.5, { Boost_Drain: 0.28, Boost_Refill: 0.16, Boost_Refill_Throttle: 0.25 }, 0.49 / 0.28, 0.49 / 0.16, 0.49 / 0.04],
  [undefined, { Boost_Refill_Throttle: 0 }, 0.98 / 0.34, 0.98 / 0.13, Infinity]
]) {
  for (const [throttle, full] of [
    [0.9, slow],
    [1, fast]
  ]) {
    const one = craft(rules, size);
    near(until(one, isEmpty, { boost: true, throttle }), lasts, 0.1, `a boost of ${size}`);
    const back = until(one, isFull, { throttle });
    assert(back === full || Math.abs(back - full) < 0.15, `full again at throttle ${throttle}: ${back} for ${full}`);
  }
}
{
  // a drift uses the same store
  const [usual, large] = [1, 2].map(size => {
    const one = craft({}, size);
    return until(one, ({ boost }) => boost < 0.5, { drift: true, throttle: 1 });
  });
  near(large, usual * 2, 0.1, 'a drift');
}

// ---- once it is empty ----
{
  // as ever: with the key held it starts again at 15 %
  const one = craft();
  until(one, isEmpty, { boost: true });
  one.fly(0.1, { boost: true });
  assert(!one.pilot.boosting && !one.pilot.canBoost);
  until(one, ({ boosting }) => boosting, { boost: true });
  near(one.pilot.boost, 0.15, 0.02, 'again');
}
{
  const one = craft({ Boost_Restart: 0.25 }),
    { pilot } = one;
  one.fly(0.2, { boost: true });
  pilot.boost = 0.05;
  one.fly(TICK, { boost: false });
  one.fly(TICK, { boost: true });
  assert(pilot.boosting, 'one that was never empty starts however little is left');
  until(one, isEmpty, { boost: true });
  assert.equal(
    until(one, ({ boosting }) => boosting, { boost: true }, 5),
    Infinity,
    'not while the key is held'
  );
  assert(pilot.boost > 0.25);
  one.fly(TICK);
  assert(pilot.canBoost);
  one.fly(TICK, { boost: true });
  assert(pilot.boosting, 'let go and pressed again');
  until(one, isEmpty, { boost: true });
  until(one, ({ boost }) => boost > 0.2, {});
  one.fly(TICK, { boost: true });
  assert(!pilot.boosting, 'nor before it is full enough');
  one.fly(0.1, { boost: true, drift: true });
  assert(pilot.drifting);
  one.fly(TICK, { boost: true });
  assert(!pilot.boosting && !pilot.drifting, 'not out of a drift either');
  until(one, ({ canBoost }) => canBoost, {});
  near(pilot.boost, 0.25, 0.01, 'then it is');
}

// ---- what a script may give, and a player who joined ----
assert.deepEqual([craftNumbersFrom({ Boost_Size: 0 }), craftNumbersFrom({ Boost_Size: 99 })], [{ Boost_Size: 0.05 }, { Boost_Size: 20 }]);
{
  const [host, page] = [new ControlRules(), new ControlRules()];
  host.setCraft('Dart', { Boost_Size: 1.4 });
  host.set('Boost_Refill_Throttle', 0.33);
  host.set('Boost_Restart', 0.25);
  page.takeNet(JSON.parse(JSON.stringify(host.netRows())));
  assert.deepEqual(
    [page.values.Boost_Refill_Throttle, page.values.Boost_Restart, page.craft.of({ type: { name: 'Dart' } }).Boost_Size],
    [0.33, 0.25, 1.4]
  );
}
console.log('craft boost: OK');
