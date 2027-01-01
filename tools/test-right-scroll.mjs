import assert from 'node:assert/strict';

const saved = new Map();
globalThis.localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
const { RightButtonScroll } = await import('../public/js/game/rightscroll.js');
const { rightButtonScroll, setRightButtonScroll } = await import('../public/js/game/keybinds.js');

assert.equal(rightButtonScroll(), false, 'off until the player turns it on');
setRightButtonScroll(true);
assert.equal(rightButtonScroll(), true);
assert.equal(saved.get('swr-right-scroll'), '1');

const scroll = new RightButtonScroll();
assert.equal(scroll.move(500, 500), null, 'nothing without a press');
scroll.press(100, 100, 1000, 500);
assert.equal(scroll.move(115, 105), null, 'a small slip is still a click');
assert.equal(scroll.on, false);
assert.deepEqual(scroll.move(125, 105), { x: 0, y: 0 }, 'the drag starts without a jump');
assert.equal(scroll.on, true);
assert.deepEqual(scroll.move(135, 100), { x: 10, y: -5 });
assert.deepEqual(scroll.move(100, 100), { x: -35, y: 0 }, 'it stays on back at the start');
scroll.stop();
assert.equal(scroll.move(300, 300), null);
scroll.press(100, 100, 1000, 500);
assert.deepEqual(scroll.move(100, 111), { x: 0, y: 0 }, 'the height counts on its own');
console.log('right button scrolling: ok');
