// Changing battles in Planetary Battlefront (public/js/game/switchcover.js): the battle left stays on screen until the
// other one has drawn itself, never longer than the time limit.
import assert from 'node:assert/strict';
import { SwitchCover } from '../public/js/game/switchcover.js';

const looks = new Set(),
  menu = { style: { visibility: '' } },
  frame = { classList: { add: name => looks.add(name), remove: (...names) => names.forEach(name => looks.delete(name)) } },
  cover = new SwitchCover(frame, () => [menu, null]);

cover.toLand();
assert.ok(looks.has('held') && menu.style.visibility === 'hidden');
cover.drawn('space');
assert.ok(looks.has('held'));
cover.drawn('land');
assert.ok(!looks.size && menu.style.visibility === '');

cover.toSpace();
cover.drawn('land');
assert.ok(looks.has('waiting'));
cover.toLand();
assert.equal(looks.size, 0, 'the space battle never came in sight, so there is nothing to hold');

cover.toSpace();
let isReady = false;
cover.holdUntil(() => isReady);
cover.drawn('space');
assert.ok(looks.has('waiting'), 'a picture that is passed over is not shown');
isReady = true;
cover.drawn('space');
assert.equal(looks.size, 0);

cover.toSpace();
await new Promise(resolve => setTimeout(resolve, 500));
assert.equal(looks.size, 0, 'shown in any case after the time limit');
console.log('switch cover: ok');
