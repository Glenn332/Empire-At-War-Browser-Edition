import assert from 'node:assert/strict';
import { OrbitMapControls } from '../public/js/game/orbitmapcontrols.js';
import { SpaceOverlord } from '../public/js/game/spaceoverlord.js';

const listeners = new Map();
const canvas = {
  width: 760,
  after() {},
  setPointerCapture() {},
  addEventListener(name, handler) {
    listeners.set(name, handler);
  },
  getBoundingClientRect: () => ({ left: 100, top: 50, width: 380 })
};
const eventAt = (x, y, shiftKey = false) => ({ button: 0, clientX: x / 2 + 100, clientY: y / 2 + 50, shiftKey, preventDefault() {} });
const orders = [],
  held = [];
const land = {
  me: 0,
  world: { time: 20 },
  readyAt: 0,
  ov: { hold: entities => held.push(...entities), takeable: () => true },
  nameOf: type => type.name,
  game: { command: command => orders.push(command) }
};
const link = { shooter: land, craft: {}, game: land.game };
globalThis.document = { createElement: () => ({}) };
const surface = new OrbitMapControls({ link }, canvas, false);
surface.begin(30, 80, 0.1, 200, 6200, 7200, 200);
function soldier(id, side = 0) {
  const squad = { id, isMobile: true };
  const unit = { squad, side, type: { name: 'Infantry' }, path: [1], health: 35, maxHealth: 50 };
  squad.members = [unit];
  return unit;
}
const first = soldier(1),
  second = soldier(2),
  enemy = soldier(3, 1);
surface.mark(first, 150, 160);
surface.mark({ ...first }, 156, 162);
surface.mark(second, 260, 320);
surface.mark(enemy, 200, 200);
assert.match(surface.describe(surface.nearest(surface.point(eventAt(150, 160))), true), /Infantry.*70% health.*Moving/);
surface.down(eventAt(350, 380));
surface.up(eventAt(100, 100));
assert.equal(surface.selected.size, 2);
surface.move({ x: 200, y: 40 });
assert.equal(orders.length, 0);
surface.move({ x: 230, y: 180 });
assert.deepEqual(orders.shift(), { c: 'move', u: [1, 2], x: 2200, y: 5200 });
assert.deepEqual(held, [first.squad, second.squad]);
surface.down(eventAt(260, 320));
surface.up(eventAt(260, 320, true));
assert.deepEqual([...surface.selected], [first.squad]);
first.squad.dead = true;
surface.move({ x: 240, y: 200 });
assert.equal(orders.length, 0);
let taken;
surface.take = unit => {
  taken = unit;
};
surface.down(eventAt(260, 320));
surface.up(eventAt(260, 320));
listeners.get('click')({ detail: 1 });
surface.markers.find(marker => marker.unit === second).x += 50;
surface.down(eventAt(260, 320));
surface.up(eventAt(260, 320));
listeners.get('click')({ detail: 2 });
assert.equal(taken, second);
taken = null;
surface.down(eventAt(310, 320));
surface.up(eventAt(310, 320));
listeners.get('click')({ detail: 1 });
assert.equal(surface.firstPick, second);
second.dead = true;
listeners.get('click')({ detail: 2 });
assert.equal(taken, null);
second.dead = false;
link.game.shooterNet = {};
assert.equal(surface.available(second), false);
delete link.game.shooterNet;
const human = { id: 1, team: 1 };
const space = {
  director: { claim() {}, bypass: false },
  world: { time: 0 },
  isDecor: () => false,
  game: {
    human,
    command(command) {
      assert.ok(space.director.bypass);
      orders.push(command);
    }
  }
};
space.ov = new SpaceOverlord(space, false);
link.space = { spaceShooter: space };
const fleet = new OrbitMapControls({ link }, canvas, true);
delete globalThis.document;
fleet.begin(10, 200, 0.1, -3700, 1800, 3700, -1800);
const squadron = { id: 20, isSquad: true, player: human, order: { kind: 'move', x: 1000, y: 1000 } };
const fighter = { squad: squadron, x: 0, y: 0 };
squadron.fighters = [fighter];
fleet.mark(fighter, 380, 380);
fleet.down(eventAt(380, 380));
fleet.up(eventAt(380, 380));
fleet.move({ x: 480, y: 280 });
assert.deepEqual(orders.shift(), { c: 'move', u: [20], x: 1000, y: 1000 });
assert.equal(space.director.bypass, false);
assert.equal(squadron.held, true);
space.world.time = 1;
space.ov.frame(0.1);
assert.equal(squadron.held, true);
space.world.time = 2;
squadron.order.kind = 'idle';
space.ov.frame(0.1);
assert.equal(squadron.held, false);
// The deploy maps keep single clicks for choosing a spawn. Only a second click takes control.
land.spaceOffered = () => true;
for (const [inSpace, unit] of [[false, second], [true, fighter]]) {
  listeners.clear();
  const deployment = new OrbitMapControls({ link }, canvas, inSpace, true);
  assert.equal(listeners.has('pointerdown'), false);
  deployment.mark(unit, 300, 240);
  const click = detail => listeners.get('click')({ ...eventAt(300, 240), detail });
  taken = null;
  deployment.take = picked => { taken = picked; };
  land.readyAt = 21;
  click(1);
  click(2);
  assert.equal(taken, null);
  land.readyAt = 20;
  click(1);
  assert.equal(taken, null);
  deployment.markers[0].x += 60;
  click(2);
  assert.equal(taken, unit);
  deployment.markers[0].x = 300;
  taken = null;
  click(1);
  unit.dead = true;
  click(2);
  assert.equal(taken, null);
  unit.dead = false;
}
console.log('Orbital marker picking, deployment, orders, handoff and release passed');
