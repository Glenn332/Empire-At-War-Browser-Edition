// What a mode of a mod can add to flying a craft: guns that overheat, a charged shot, wing orders and formations,
// ships that repair, and keys of its own. Without its rules everything is off.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { AlternateBudget, AlternateFire } from '../public/js/game/alternatefire.js';
import { ControlRules, RULES } from '../public/js/game/controlrules.js';
import { FlightKeys, changeableLayouts, changeFlightKeys, readFlightKeys } from '../public/js/game/flightkeys.js';
import { readHeadset } from '../public/js/game/headsetoptions.js';
import { GunHeat } from '../public/js/game/gunheat.js';
import { RepairShips } from '../public/js/game/repairships.js';
import { UnitPoses } from '../public/js/game/unitposes.js';
import { FORMATIONS, formationPlace, WingOrders } from '../public/js/game/wingorders.js';
import { parseXML } from '../public/js/xml.js';

const near = (value, wanted, slack, what) => assert(Math.abs(value - wanted) <= slack, `${what}: ${value} for ${wanted}`);
const STEP = 1 / 30;

// ---- off until a mode asks ----
const plain = new ControlRules().values;
for (const name of ['Gun_Heat', 'Linked_Shot', 'Ion_Shot', 'Wing_Orders', 'Ride_Arrival', 'Turn_Strain', 'Self_Aimed_Guns', 'Ion_Fire_Rate', 'Weapon_Choice']) assert.equal(plain[name], 0, name);
assert(plain.Power_Split === 1 && plain.Countermeasures === 1 && RULES.Ending_Time[0] === 2.6);

// ---- heat ----
const rules = { ...plain, Gun_Heat: 4, Gun_Heat_Slow: 6, Gun_Heat_Ion: 3, Gun_Overheat: 2, Linked_Shot: 1.2, Ion_Shot: 0.9 };
const quick = { every: 0.14 };
assert.equal(GunHeat.holdOf(rules, quick), 4);
assert.equal(GunHeat.holdOf(rules, { every: 1 }), 6);
assert.equal(GunHeat.holdOf(rules, { every: 0.14, ion: true }), 3);
const heat = new GunHeat(),
  heard = [];
let now = 0,
  next = 0;
while (now < 10 && !heat.isLocked(now)) {
  const change = heat.step(rules, now, STEP);
  if (now >= next) {
    next = now + quick.every;
    heard.push(heat.shot(rules, now, quick));
  }
  if (change) heard.push(change);
  now += STEP;
}
near(now, 4, 0.4, 'the guns overheat after the seconds of the rule');
assert.deepEqual(heard.filter(Boolean), ['warm', 'locked']);
assert(heat.share(rules, now) > 0.9);
now += 2.1;
assert.equal(heat.step(rules, now, STEP), 'ready');
assert.equal(heat.heat, 0);
heat.shot(rules, now, quick);
heat.heat = 0.5;
heat.step(rules, now + 0.1, STEP);
assert.equal(heat.heat, 0.5, 'it does not cool right after a shot');
heat.step(rules, now + 1, 0.3);
assert(heat.heat < 0.5);
// the pilot is warned again only once the guns have cooled well below the warning
const again = new GunHeat();
assert.deepEqual([again.add(rules, now, 0.75), again.add(rules, now, 0.1)], ['warm', '']);
again.heat = 0.6;
again.step(rules, now, 0);
assert.equal(again.add(rules, now, 0.2), '');
again.heat = 0.5;
again.step(rules, now, 0);
assert.equal(again.add(rules, now, 0.3), 'warm');

// ---- the charged shot ----
const gun = name => ({ name, ion: name === 'Ion', src: [{ w: { fixed: -1, muzzles: [0, 1] } }] });
const craft = (guns, more = {}) => ({
  guns,
  gun2: [],
  control: rules,
  allows: () => true,
  gunsReady: true,
  shots: [],
  heated: 0,
  damageRate: () => 10,
  tone() {},
  heatGuns(share) {
    this.heated += share;
  },
  fireGun(group, _, shot) {
    return this.shots.push([group.name, shot]) > 0;
  },
  ...more
});
const linked = craft([gun('Laser')]);
linked.alternate = new AlternateFire(linked);
assert.equal(linked.alternate.kind, 'Linked');
for (let time = 0; time < 1.5; time += STEP) linked.alternate.step(STEP, true);
assert.equal(linked.alternate.share, 1);
linked.alternate.step(STEP, false);
near(linked.shots.reduce((sum, [, shot]) => sum + shot.damage, 0), 12, 1e-9, 'its damage is that of 1.2 seconds of fire');
assert.equal(linked.heated, rules.Linked_Shot_Heat);
linked.shots.length = 0;
linked.alternate.step(STEP, true);
linked.alternate.step(STEP, false);
assert.equal(linked.shots.length, 0, 'the next one has to wait');
const mixed = craft([gun('Laser'), gun('Ion')]);
mixed.alternate = new AlternateFire(mixed);
assert(mixed.alternate.kind === 'Ion' && mixed.alternate.leavesOut(mixed.guns[1]) && !mixed.alternate.leavesOut(mixed.guns[0]));
assert.equal(new AlternateFire(craft([gun('Laser')], { gun2: [{}] })).kind, undefined, 'craft with missiles keep them');
assert.equal(new AlternateFire(craft([gun('Ion')], { control: plain })).kind, undefined);

// what a joined player asks for is held to what the craft can do
const budget = new AlternateBudget();
assert.equal(budget.take(plain, 0, 10, 5), 0);
let done = 0;
for (let bolt = 0; bolt < 20; bolt++) done += budget.take(rules, 1, 10, 1000);
near(done, 12, 0.7, 'one shot at most');
assert.equal(budget.take(rules, 2, 10, 5), 0, 'not again so soon');
assert(budget.take(rules, 1 + rules.Shot_Delay, 10, 5) > 0);

// ---- wing orders ----
const team = id => ({ id, team: { id } });
const fighter = (id, x, player) => ({ id, x, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, speed: 100, turnRate: 1, isFighter: true, dead: false, player });
const me = fighter(1, 0, team(0)),
  mate = fighter(2, -100, me.player),
  foe = fighter(3, 700, team(1)),
  far = fighter(4, 2500, foe.player);
const pilot = { me, target: far, world: { time: 5, units: [me, mate, foe, far], flight: () => ({}) } },
  wing = new WingOrders(pilot),
  out = {};
wing.give('Attack');
assert.equal(wing.targetFor(1), far);
wing.give('Cover');
assert.equal(wing.targetFor(1), foe);
wing.give('Form_Up');
assert.equal(wing.targetFor(1), null);
wing.steer(mate, me, 120, 20, 1, 3, out);
assert(out.fire === null && out.x > mate.x, 'it flies ahead, along with the leader');
wing.give('Form_Up');
assert.equal(wing.order, 'Free', 'the same order again leaves them free');
for (const formation of FORMATIONS) {
  const places = Array.from({ length: 8 }, (_, index) => formationPlace(formation, index, 8, new THREE.Vector3()));
  places.push(new THREE.Vector3());
  for (const [index, place] of places.entries()) for (const other of places.slice(index + 1)) assert(place.distanceTo(other) > 30, `${formation} keeps its craft apart`);
}
const waiting = new WingOrders({ ...pilot, me: null });
assert.equal(waiting.steer(mate, me, 120, 20, 1, 3, out).fire, null, 'wingmen of a pilot who has not sat down yet stay in formation');
const copy = new WingOrders(pilot);
wing.nextFormation();
copy.take(wing.rows());
assert.deepEqual(copy.rows(), wing.rows());
copy.take(['constructor', 'x', '__proto__']);
copy.take(7);
assert.deepEqual(copy.rows(), wing.rows(), 'nonsense changes nothing');

// ---- ships that repair ----
const control = new ControlRules();
control.setRepairs(9, { Range: 300, Hull: 0.5, Shield: 0.2, Weapon: 2 });
const joined = new ControlRules();
joined.takeNet(JSON.parse(JSON.stringify(control.netRows())));
assert.deepEqual([...joined.repairs], [...control.repairs]);
const ship = { id: 9, x: 0, y: 0, z: 0, hitRadius: 100, player: me.player };
const hurt = { ...me, x: 350, health: 10, maxHealth: 100, shield: 0, maxShield: 0, lastHitTime: 0 };
const page = { me: hurt, kind: 'fighter', controlRules: control, rearmed: 0, rearm(amount) { this.rearmed += amount; }, world: { time: 100, units: [ship, hurt] }, game: {} };
page.game.world = page.world;
const repairs = new RepairShips(page);
repairs.serving = unit => (unit.x < 400 ? control.repairs.get(9) : null);
repairs.step();
page.world.time += 1;
repairs.step();
assert(hurt.health >= 60 && page.rearmed >= 2 && repairs.mine);
hurt.x = 900;
page.world.time += 1;
repairs.step();
assert.equal(repairs.mine, null);
control.setRepairs(9, null);
assert.equal(control.repairs.size, 0);

// ---- keys ----
const warned = [];
const keys = readFlightKeys(parseXML('<R><Flight_Keys><Group Name="All"><Key Label="Mouse" Text="Aim" /><Key Code="KeyW KeyS" Action="Throttle_Up Throttle_Down" /><Key Code="Pad_A" Action="Boost" /><Key Code="Pad_LB_A" Action="Level" /><Key Code="KeyP" Action="Dance" /></Group></Flight_Keys></R>').child('R').child('Flight_Keys'), text => void warned.push(text));
assert(keys instanceof FlightKeys && keys.hasPad && warned.length === 1);
assert.deepEqual([keys.of('KeyW'), keys.of('KeyS'), keys.of('KeyP'), keys.of('KeyX')], ['KeyW', 'KeyS', undefined, undefined]);
assert.equal(keys.rows.length, 4, 'an action that does not exist leaves no line');
assert.equal(readFlightKeys(undefined), null);
const calls = [],
  held = Array(16).fill(false),
  buttons = change => {
    const was = [...held];
    Object.assign(held, change);
    keys.pad(held, was, code => calls.push('+' + code), code => calls.push('-' + code));
  };
buttons({ 4: true });
buttons({ 0: true });
buttons({ 4: false });
buttons({ 0: false });
assert.deepEqual(calls, ['+Level', '-Level'], 'a button ends what it began, though LB went first');

// ---- buttons of the controllers of a VR headset ----
const inHands = readFlightKeys(parseXML('<R><Flight_Keys><Group Name="Keys"><Key Label="Mouse" Text="Aim" /><Key Code="KeyE VR_B" Action="Nearest_Enemy Nearest_Enemy" /></Group><Group Name="Hands" Headset="Yes"><Key Label="Right grip" Text="Aim" /><Key Code="VR_A" Action="Boost" /><Key Code="VR_Grip_A" Action="Level" /><Key Code="VR_Grip_Stick_Up" Action="Wing_Attack" /></Group></Flight_Keys></R>').child('R').child('Flight_Keys'));
assert(inHands.hasHands && inHands.hasHandStick && !inHands.hasPad && !keys.hasHands);
const begun = [],
  hold = (...names) => inHands.hands(new Set(names), code => begun.push('+' + code), code => begun.push('-' + code));
hold('A');
hold();
hold('Left_Grip');
hold('Left_Grip', 'A');
hold('A');
hold();
hold('Left_Grip', 'Stick_Up');
hold('Left_Grip');
assert.deepEqual(begun, ['+ShiftLeft', '-ShiftLeft', '+Level', '-Level', '+Wing_Attack', '-Wing_Attack'], 'the grip chooses when a button goes down');
assert(!inHands.rows.some(row => row.text === 'Aim' && row.group === 'Hands') && !inHands.handRows.some(row => row.group === 'Keys' && row.text === 'Aim'), 'each list leaves out the other one');
assert.equal(inHands.handRows.filter(row => row.group === 'Hands').length, 4);
assert.equal(inHands.keyOf('Boost', true), 'A');
assert.notEqual(inHands.keyOf('Nearest_Enemy', true), inHands.keyOf('Nearest_Enemy'));

const headset = xml => readHeadset(parseXML(`<R>${xml}</R>`).child('R').child('Headset'));
assert.equal(headset(''), null);
assert.deepEqual(headset('<Headset />'), { startsInside: true, hud: null, screen: { width: 2.2, distance: 1.7 } });
assert.deepEqual(headset('<Headset HUD="Yes" HUD_Width="500" Start_View="Behind" Screen_Width="3" />'), { startsInside: false, hud: { width: 110, distance: 60 }, screen: { width: 3, distance: 1.7 } });

// ---- keys whose work the script of the battle does ----
{
  const { OwnKeys, hearKey, hearPeerKey } = await import('../public/js/game/ownkeys.js');
  const told = [],
    layout = readFlightKeys(
      parseXML(
        '<R><Flight_Keys><Group Name="All"><Key Code="KeyH Pad_LB_B" Action="Own_1" Hold="0.6" Text="Back" /><Key Code="KeyJ" Action="Own_2" /><Key Code="KeyL" Action="Own_3" Hold="99" /></Group></Flight_Keys></R>'
      )
        .child('R')
        .child('Flight_Keys')
    ),
    pilot = {
      flightKeys: layout,
      keys: new Set(),
      world: {},
      game: { human: 'me', scripts: { modes: { flightKey: (...what) => told.push(what) } } }
    },
    own = new OwnKeys(pilot),
    down = name => (pilot.keys.add(name), own.press(name));
  assert.deepEqual([layout.of('KeyH'), layout.of('Pad_LB_B'), layout.holds.get('Own_3')], ['Own_1', 'Own_1', 5]);
  down('Own_2');
  own.step(1);
  assert.deepEqual(told, [['me', 'Own_2', 0]], 'at once, and once');
  pilot.keys.clear();
  own.step(0.1);
  down('Own_1');
  own.step(0.3);
  assert.deepEqual([own.state(), told.length], [{ Action: 'Own_1', Share: 0.5 }, 1]);
  pilot.keys.clear();
  own.step(0.4);
  assert.deepEqual([own.state(), told.length], [undefined, 1], 'let go too early');
  down('Own_1');
  for (let count = 0; count < 9; count++) own.step(0.2);
  assert.deepEqual(told.slice(1), [['me', 'Own_1', 0]]);
  pilot.world.tellKey = name => told.push(name);
  down('Own_2');
  assert.equal(told.at(-1), 'Own_2', 'a page that joined tells the host');
  hearKey(pilot.game, 'you', 'Own_1', 7);
  hearKey(pilot.game, 'you', 'Fire', 7);
  assert.deepEqual(told.slice(3), [['you', 'Own_1', 7]], 'who hears of no other key');
  const joined = { me: { dead: false } },
    game = { ...pilot.game, world: { time: 10 } },
    hear = () => hearPeerKey(game, joined, 'you', 'Own_1', 7);
  hear();
  hear();
  assert.equal(told.length, 5, 'not twice in one moment');
  game.world.time = 11;
  joined.me.dead = true;
  hear();
  hearPeerKey(game, undefined, 'you', 'Own_1', 7);
  assert.equal(told.length, 5, 'only from a player who flies');
  joined.me.dead = false;
  hear();
  assert.equal(told.length, 6);
}

// ---- keys a player may change ----
const saved = new Map();
globalThis.localStorage = {
  getItem: key => saved.get(key) ?? null,
  setItem: (key, value) => void saved.set(key, value),
  removeItem: key => void saved.delete(key)
};
const layoutXml = name =>
    `<R><Flight_Keys ${name}><Group Name="All"><Key Label="Mouse" Text="Aim" /><Key Code="KeyW KeyS" Action="Throttle_Up Throttle_Down" /><Key Code="ShiftLeft ShiftRight" Action="Boost" Label="Shift" /><Key Action="Second_Weapon" Label="Right click" /><Key Code="Pad_A" Action="Boost" /></Group></Flight_Keys></R>`,
  read = name => ({ flightKeys: readFlightKeys(parseXML(layoutXml(name)).child('R').child('Flight_Keys')) }),
  modes = [read('Change_As="Mine"'), read('Change_As="Mine"'), read('')],
  [first, second, fixed] = modes.map(mode => mode.flightKeys);
assert.deepEqual(
  changeableLayouts(modes).map(layout => layout.changeAs),
  ['Mine'],
  'one page for each name, none for a layout without one'
);
const more = {
  flightKeys: readFlightKeys(
    parseXML('<R><Flight_Keys Change_As="Mine"><Group Name="All"><Key Code="KeyY" Action="Chat" /></Group></Flight_Keys></R>')
      .child('R')
      .child('Flight_Keys')
  )
};
assert.deepEqual(
  changeableLayouts([...modes, more])[0].actions.map(({ action, keys }) => action + ':' + keys),
  ['Throttle_Up:KeyW', 'Throttle_Down:KeyS', 'Boost:ShiftLeft,ShiftRight', 'Second_Weapon:', 'Chat:KeyY'],
  'with what any of its modes has'
);
assert.deepEqual(
  first.changeable().map(({ action }) => action),
  ['Throttle_Up', 'Throttle_Down', 'Boost', 'Second_Weapon']
);
const before = first.rows.map(row => row.key);
changeFlightKeys(modes, 'Mine', { Throttle_Up: ['KeyW'], Boost: ['KeyB'], Second_Weapon: ['KeyV'] });
for (const layout of [first, second, read('Change_As="Mine"').flightKeys]) {
  assert.deepEqual(
    [layout.of('KeyB'), layout.of('ShiftLeft'), layout.of('KeyV'), layout.of('KeyW'), layout.of('Pad_A')],
    ['ShiftLeft', undefined, 'Second_Weapon', 'KeyW', 'ShiftLeft']
  );
  assert.deepEqual(
    layout.rows.slice(1).map(row => row.key),
    [before[1], 'B', 'V', 'A'],
    'the list of controls says the new keys'
  );
}
assert.deepEqual([fixed.of('KeyB'), fixed.of('ShiftLeft')], [undefined, 'ShiftLeft'], 'a layout without a name stays');
assert.deepEqual(
  JSON.parse(saved.get('swr-flight-keys')),
  { Mine: { Boost: ['KeyB'], Second_Weapon: ['KeyV'] } },
  'only what differs is kept'
);
changeFlightKeys(modes, 'Mine', { Boost: [] });
assert.equal(first.of('ShiftLeft'), undefined, 'an action can be left without a key');
changeFlightKeys(modes, 'Mine', {});
assert.deepEqual(
  [first.of('ShiftLeft'), first.rows.map(row => row.key), saved.size],
  ['ShiftLeft', before, 0],
  'and back as the mode has it'
);
saved.set('swr-flight-keys', '{"Mine":{"Boost":[5,"Pad_B","KeyJ"],"Dance":["KeyD"],"Throttle_Up":7}}');
const odd = read('Change_As="Mine"').flightKeys;
assert.deepEqual(
  [odd.of('KeyJ'), odd.of('Pad_B'), odd.of('KeyD'), odd.of('KeyW')],
  ['ShiftLeft', undefined, undefined, 'KeyW'],
  'what makes no sense in the store is left out'
);

// ---- a ship that never moves is drawn where it is, also for a player who joins later ----
const poses = new UnitPoses(),
  still = { x: 1, y: 2, z: 30, heading: 0, roll: 0, pitch: 0, poseSlot: -1, synced: 0, syncObj() { this.synced++; } };
for (let step = 0; step < 4; step++) {
  poses.remember([still]);
  poses.present([still], 0.5, []);
}
assert.equal(still.synced, 1);
// ---- a craft that stands still and only lifts its nose is drawn doing so ----
const lifting = { x: 1, y: 2, z: 30, heading: 0, roll: 0, pitch: 0, poseSlot: -1, syncObj() {}, obj: { position: { set() {} }, scale: { x: 1 }, matrix: { elements: new Array(16).fill(0) } } };
poses.remember([lifting]);
for (let step = 1; step <= 10; step++) {
  lifting.pitch = step * 0.1;
  poses.remember([lifting]);
  const shown = [];
  poses.present([lifting], 0.5, shown);
  near(-lifting.obj.matrix.elements[6], Math.sin(step * 0.1 - 0.05), 1e-9, 'the nose halfway between two steps');
  poses.settle(shown);
  near(lifting.pitch, step * 0.1, 1e-9, 'its own pitch afterwards');
}
console.log('flight options ok');
