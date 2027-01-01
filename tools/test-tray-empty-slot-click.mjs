// An empty build or queue slot of the galaxy's command bar has no button, and the bar art can be see-through there, so
// the click reaches the galaxy canvas. It must not count as a click on empty space, which deselects the planet.
import assert from 'node:assert/strict';

const { GalacticGame } = await import('../public/js/game/galactic.js');
const { GalacticBar } = await import('../public/js/game/galactichud.js');

globalThis.addEventListener ||= () => {};
globalThis.removeEventListener ||= () => {};
Object.assign(globalThis, { innerWidth: 1000, innerHeight: 800 });

// The bar is 400 x 200 of its own units, drawn at twice that size with its top left corner at (100, 300). Only the
// lower half of the art is solid; the build slot and the queue slot sit in the see-through upper half.
const C = 4,
  mw = 100,
  mh = 50,
  mask = new Uint8Array(mw * mh).fill(1, mw * 25);
const slot = (x, y) => ({ rect: { x, y, w: 50, h: 50 }, verts: new Array(4) });
const named = name => ({ dataset: { control: name } });
const bar = Object.assign(Object.create(GalacticBar.prototype), {
  shell: new Map([
    ['B_CREATE_00', slot(40, 120)],
    ['QUEUE00', slot(200, 120)]
  ]),
  slots: [named('b_Create_00'), named('b_Create_01')],
  queueSlots: [named('queue00')],
  solid: { H: 200, C, mw, mh, mask, cut: 0, plateW: 400, plateH: 200 },
  plate: { getBoundingClientRect: () => ({ left: 100, top: 300, right: 900, bottom: 700, width: 800, height: 400 }) }
});
const at = (x, y) => [100 + x * 2, 300 + (200 - y) * 2];

const handlers = new Map();
let under = -1;
const game = Object.assign(Object.create(GalacticGame.prototype), {
  renderer: { domElement: { addEventListener: (type, fn) => handlers.set(type, fn), setPointerCapture() {} } },
  life: new AbortController(),
  listen() {},
  tutorialInput() {},
  inputBlocked: () => false,
  pickStack: () => null,
  pick: () => under,
  select(i) {
    this.selected = i;
  },
  ui: bar
});
game.bindInput();
const click = (point, planet = -1) => {
  game.selected = 3;
  under = planet;
  handlers.get('pointerdown')({ button: 0, clientX: point[0], clientY: point[1], pointerId: 1, preventDefault() {} });
  return game.selected;
};

assert.equal(click(at(65, 145)), 3, 'an empty build slot leaves the planet selected');
assert.equal(click(at(225, 145)), 3, 'an empty queue slot leaves the planet selected');
assert.equal(click(at(300, 50)), 3, 'so does the solid art, which a first touch reaches the map through');
assert.equal(click(at(150, 145)), -1, 'a see-through part of the bar beside the slots is the map');
assert.equal(click([950, 100]), -1, 'empty space deselects');
assert.equal(click([950, 100], 5), 5, 'a planet is selected');
assert.equal(click(at(225, 145), 5), 5, 'a planet seen through an empty slot is selected');
game.ui = null;
assert.equal(click(at(65, 145)), -1, 'without the bar the whole screen is the map');
console.log('tray empty slot click ok');
