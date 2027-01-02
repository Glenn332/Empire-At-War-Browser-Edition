// What a script changes in the picture of a battle (the Lua object Scene): the light goes over to another in its time, and
// effects stand, grow and fly their way, all from what the script said and the time of the battle, on every page alike.
//   node tools/test-battle-scene.mjs
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { cleanElement } from '../public/js/game/modescreendata.js';
import { EffectWay, isOver, lightAt, sceneObject } from '../public/js/game/scenedata.js';
import { ScriptDisplay } from '../public/js/game/scriptdisplay.js';

const near = (got, wanted, what = '') =>
  got.forEach((value, index) => assert(Math.abs(value - wanted[index]) < 1e-6, `${what} ${got} is not ${wanted}`));
db.type = name => (name === 'Buoy' ? { str: tag => (tag === 'Space_Model_Name' ? 'NB_Buoy.alo' : '') } : null);

// ---- what a script says ----
const world = { time: 100 },
  at = what => (Number.isFinite(what?.x) ? what : what?.__entity || null),
  display = new ScriptDisplay({ at, playerId: player => player?.id, absent: () => undefined }),
  inst = { mode: { id: 'FLARE' }, ...ScriptDisplay.fields() },
  Scene = sceneObject({ world, at, absent: () => undefined }, display, inst),
  HUD = display.objects(inst).HUD,
  wire = key => cleanElement(JSON.parse(JSON.stringify(inst.hud.get(key))));

Scene.Set_Light({ Sun: 5, Sun_Color: { 1: 1, 2: 0.5, 3: 0 }, Seconds: 4 });
const light = wire('light:light');
near(lightAt(light, 100), [1, 1, 1, 1, 1, 1]);
near(lightAt(light, 102), [3, 1.75, 0.5, 1, 1, 1], 'half the way');
near(lightAt(light, 200), [5, 2.5, 0, 1, 1, 1]);
world.time = 102;
Scene.Set_Light({ Seconds: 2 });
near(lightAt(wire('light:light'), 102), [3, 1.75, 0.5, 1, 1, 1], 'it goes back from where it is');
near(lightAt(wire('light:light'), 104), [1, 1, 1, 1, 1, 1]);

Scene.Show('burst', 'P_Flare', { Position: { x: 1, y: 2, z: 3 }, Seconds: 5, Size: 2, End_Size: 40 });
const burst = wire('effect:burst');
assert.deepEqual([burst.file, burst.points, burst.sizes, burst.at, burst.seconds], ['P_Flare.alo', [[1, 2, 3]], [2, 40], 102, 5]);
assert(!isOver(burst, 106.9) && isOver(burst, 107));
Scene.Show('buoy', 'Buoy', { Position: { __entity: { id: 12, x: 5, y: 6 } }, Facing: 90 });
assert.equal(wire('effect:buoy').file, 'NB_Buoy.alo', 'the looks of a type');
assert.equal(wire('effect:buoy').unit, 12, 'it goes along with a unit');
Scene.Show('comet', 'Comet.alo', { Path: { 1: { x: 0, y: 0 }, 2: { x: 100, y: 0 } }, Seconds: 10, Stays: true });
const comet = wire('effect:comet');
assert(comet.ahead && comet.stays && !isOver(comet, 1000));
assert.throws(() => Scene.Show('bad', '../x', { Position: { x: 0, y: 0 } }), /no name/);
assert.throws(() => Scene.Show('bad', 'x', {}), /position/);

// what is over makes room, and the HUD keeps to its own
world.time = 120;
HUD.Text('hello', 'Hello', 0.5, 0.5);
Scene.Show('late', 'P_Flare', { Position: { x: 0, y: 0 } });
assert(!inst.hud.has('effect:burst') && inst.hud.has('effect:comet'));
HUD.Clear();
assert(!inst.hud.has('text:hello') && inst.hud.has('effect:late') && inst.hud.has('light:light'));
Scene.Remove('late');
assert(!inst.hud.has('effect:late'));
Scene.Remove_All();
assert.deepEqual([...inst.hud.keys()], ['light:light']);

// ---- what another computer could send ----
assert.equal(cleanElement({ ...light, to: [1, 2] }), null);
assert.equal(cleanElement({ ...light, to: [1e9, 1, 1, 1, 1, 1] }).to[0], 20);
assert.equal(cleanElement({ ...burst, file: 'http://x/y.alo' }), null);
assert.equal(cleanElement({ ...burst, points: [[1, 2]] }), null);
assert.equal(cleanElement({ ...burst, points: Array(33).fill([0, 0, 0]) }), null);

// ---- the way ----
const straight = new EffectWay([
  [0, 0, 0],
  [100, 0, 0]
]);
near(straight.place(0.25), [25, 0, 0]);
near(straight.way(0.5), [100, 0, 0]);
const bend = new EffectWay([
  [0, 0, 0],
  [1000, 0, 0],
  [1000, 3000, 0]
]);
near(bend.place(0), [0, 0, 0]);
near(bend.place(1), [1000, 3000, 0]);
const steps = [...Array(20).keys()].map(step => bend.place(step / 20)),
  lengths = steps.slice(1).map((place, step) => Math.hypot(place[0] - steps[step][0], place[1] - steps[step][1]));
assert(Math.max(...lengths) / Math.min(...lengths) < 1.15, `always as fast: ${lengths.map(Math.round)}`);
assert.equal(new EffectWay([[4, 5, 6]]).place(0.5)[2], 6);
console.log('battle scene ok');
