// Land battles pan at the screen edges with the fullscreen mouse capture on, and not under another pointer lock.
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
globalThis.requestAnimationFrame = () => 0;
globalThis.innerWidth = 1000;
globalThis.innerHeight = 800;

const { LandGame } = await import('../public/js/game/landgame.js');
const { setEdgePan } = await import('../public/js/game/keybinds.js');
const { default: trap } = await import('../public/js/pointertrap.js');
globalThis.document = { pointerLockElement: null, hasFocus: () => true };
setEdgePan(true);

// one frame, stopped once the camera has moved
const stop = new Error('camera done');
function pan(x, y) {
  const view = { x: 500, y: 500, yaw: 0, dist: 1000 };
  const game = {
    setup: { benchmark: true },
    world: {},
    view,
    keys: new Set(),
    menus: {},
    ui: { mouse: { x, y, moved: true, buttons: 0 } },
    map: { playMin: [0, 0], playMax: [1000, 1000] },
    last: 0,
    lookReach() {
      throw stop;
    }
  };
  assert.throws(() => LandGame.prototype.frame.call(game, 100), stop);
  return view.x !== 500 || view.y !== 500;
}
const edges = [
  [0, 400],
  [999, 400],
  [500, 0],
  [500, 799]
];
const all = want => edges.forEach(([x, y]) => assert.equal(pan(x, y), want, `edge ${x},${y}`));

all(true);
assert.equal(pan(500, 400), false);
document.pointerLockElement = {};
all(false);
trap.locked = true;
all(true);
console.log('land edge pan: ok');
