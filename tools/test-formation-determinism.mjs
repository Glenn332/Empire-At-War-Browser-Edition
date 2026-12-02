import assert from 'node:assert/strict';
import { formationSlots } from '../public/js/game/orders.js';

globalThis.SWR_DESKTOP_APP = true;

const squad = (x, y) => ({ x, y, isSquad: true, radius: 40 });
// Two members are always equidistant from their midpoint. Floating-point
// rounding in Math.hypot can reverse their order on different engines.
const a = [squad(-1982.606252712378, -4134.360813758052), squad(-2022.3451565306784, -4005.71248902564)];
const b = [squad(-1982.6062527123782, -4134.360813758052), squad(-2022.3451565306784, -4005.712489025641)];
const left = formationSlots(a, 303.57774810315084, -3663.1892951646105);
const right = formationSlots(b, 303.57774810315084, -3663.1892951646105);
for (let i = 0; i < left.length; i++) {
  assert.ok(Math.hypot(left[i].x - right[i].x, left[i].y - right[i].y) < 1e-6);
}
console.log('formation ordering remains stable across floating-point differences');
