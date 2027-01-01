// What water does to craft that touch it (<Water_Contact> and Control.Set_Water_Contact, watercontact.js): without a row it
// stops them as ground does; with one they bounce, slow down, stop, lie on it and take off again, or fly through it.
import assert from 'node:assert/strict';
import { ControlRules, controlObject } from '../public/js/game/controlrules.js';
import { ComputerCrashes } from '../public/js/game/crashes.js';
import { FlightGround } from '../public/js/game/flightground.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { groundInFront, lowOf } from '../public/js/game/groundhits.js';
import { groundObject } from '../public/js/game/groundscript.js';
import { ModeHost } from '../public/js/game/modehost.js';
import { contactOf, contactValues, WaterWatch } from '../public/js/game/watercontact.js';

const STEP = 1 / 30,
  near = (value, wanted, room, what) => assert(Math.abs(value - wanted) <= room, `${what}: ${value} is about ${wanted}`);
const numbersOf = text =>
  readGroundFile(`<Grounds><Water_Contact Types="Bomber" Does="Slow" /><Ground Map="_LAND_A">${text}</Ground></Grounds>`).grounds[0]
    .numbers;
const SIZE = 201,
  side = (SIZE - 1) * 20;
const oceanOf = numbers =>
  new FlightGround(
    {
      objects: [],
      playMin: [0, 0],
      playMax: [side, side],
      terrain: {
        size: SIZE,
        heights: new Float32Array(SIZE * SIZE).fill(-100),
        layerIndex: new Uint8Array(SIZE * SIZE),
        shade: new Uint8Array(SIZE * SIZE),
        layers: [{ texture: 'sand' }],
        water: { mode: 1, on: true, level: 0 }
      }
    },
    { floor: 0, ...numbers }
  );

// ---- the rows ----
const { waterContacts: rows } = numbersOf(
  '<Water_Contact Types="X-Wing" Does="float" Deadly="0.5" Steep="200" /><Water_Contact Types="Gunship, Corvette" Does="Swim" />'
);
assert.deepEqual(
  rows.map(({ types, contact }) => [types, contact.does]),
  [
    [['X-WING'], 'Float'],
    [['BOMBER'], 'Slow']
  ],
  'those of the map first, unknown ones left out'
);
assert.deepEqual([rows[0].contact.deadly, rows[0].contact.steep], [0.5, 90]);
const typed = (name, kinds = 'Fighter | AntiFighter') => ({ name, str: () => kinds }),
  ocean = oceanOf({ waterContacts: rows }),
  rules = new ControlRules(),
  world = {
    ground: ocean,
    controlRules: rules,
    time: 1,
    units: [],
    damage: (craft, amount) => (craft.lost = (craft.lost || 0) + amount / 100)
  };
assert.equal(contactOf(world, { id: 1, type: typed('Rebel_X-Wing') }).does, 'Float');
assert.equal(contactOf(world, { id: 1, type: typed('Y-Wing', 'Bomber | AntiFrigate') }).does, 'Slow', 'by category too');
assert.equal(contactOf(world, { id: 1, type: typed('A-Wing') }), null, 'any other meets it as ground');
assert.equal(contactOf({ ...world, ground: oceanOf({}) }, { id: 1, type: typed('Rebel_X-Wing') }), null);

// ---- flown by the computer ----
let count = 10;
function fly({ does, values = {}, pitch = -0.1, speed = 100, seconds = 4, height = 20, ground = ocean, steer = () => {} }) {
  const craft = {
      id: ++count,
      type: typed('A-Wing'),
      isFighter: true,
      x: 0,
      y: 0,
      z: height,
      heading: 0,
      pitch,
      roll: 0.5,
      speed,
      maxSpeed: 200,
      hitRadius: 8,
      maxHealth: 80,
      maxShield: 20
    },
    shooter = { world: { ...world, ground }, control: rules.values, lastBy: new Map() },
    crashes = new ComputerCrashes(shooter, () => -1),
    way = [];
  if (does) rules.orders.setWater(craft, { Does: does, ...values });
  for (let time = 0; time < seconds && !(craft.lost > 1); time += STEP) {
    shooter.world.time = time;
    ground.follow(time);
    steer(craft, time);
    Object.assign(craft, { l1x: craft.x, l1y: craft.y, l1z: craft.z });
    craft.x += Math.cos(craft.pitch) * Math.cos(craft.heading) * craft.speed * STEP;
    craft.y += Math.cos(craft.pitch) * Math.sin(craft.heading) * craft.speed * STEP;
    craft.z += Math.sin(craft.pitch) * craft.speed * STEP;
    crashes.step(craft, STEP);
    way.push(craft.z);
  }
  rules.orders.setWater(craft, null);
  return { craft, lowest: Math.min(...way), way };
}
const low = lowOf({ hitRadius: 8, type: typed('None') }),
  asGround = fly({ pitch: -0.5, speed: 120 }),
  asCrash = fly({ does: 'Crash', pitch: -0.5, speed: 120 });
assert(asGround.lowest >= 0 && asGround.craft.lost > 0, 'as ground without a row');
assert.deepEqual(
  [asCrash.craft.x, asCrash.craft.z, asCrash.craft.lost],
  [asGround.craft.x, asGround.craft.z, asGround.craft.lost],
  'Crash is the same'
);
assert(
  fly({ does: 'Crash', values: { Deadly: 0.1 }, pitch: -0.5, speed: 120 }).craft.lost > 1,
  'with a speed of its own at which it is deadly'
);
assert(fly({ values: {}, pitch: -1.2, speed: 200 }).craft.lost > 1);

const through = fly({ does: 'Nothing', pitch: -0.5 });
assert(through.lowest < -40 && !through.craft.lost && through.craft.speed === 100, 'it flies on under water');
const slow = fly({ does: 'Slow', values: { Least: 0.2, Damage_A_Second: 0.05 }, pitch: -0.3 });
near(slow.craft.speed, 40, 1, 'slower and slower, down to the least');
near(slow.craft.lost, 0.17, 0.05, 'hurt as long as it is in');
const stop = fly({ does: 'Stop', steer: craft => (craft.stopped ||= craft.speed === 0) });
assert(stop.craft.stopped && !stop.craft.lost, 'stopped at once, unhurt');
const bounce = fly({ does: 'Bounce', values: { Damage: 0.1 }, pitch: -0.15 });
assert(bounce.craft.pitch > 0.05 && bounce.craft.z > 10 && bounce.lowest > -0.5, 'thrown off');
near(bounce.craft.lost, 0.1, 1e-9, 'for the damage of a touch');

const landed = fly({ does: 'Float', seconds: 12 });
near(landed.craft.z, low - 1, 0.3, 'it lies in the water as deep as the row says');
assert(!landed.craft.lost && Math.abs(landed.craft.pitch) < 0.02 && Math.abs(landed.craft.roll) < 0.05, 'level');
assert(fly({ does: 'Float', values: { Depth: -30 }, seconds: 12 }).craft.z > 29, 'or over it');
const off = fly({
  does: 'Float',
  seconds: 12,
  steer: (craft, time) => {
    if (time > 8) Object.assign(craft, { pitch: 0.3, speed: 100 });
  }
});
assert(off.craft.z > 80, 'and takes off again');
assert(fly({ does: 'Float', values: { Steep: 20 }, pitch: -0.6, speed: 40 }).craft.lost > 1, 'too steep');
assert(fly({ does: 'Float', pitch: -0.9, speed: 200 }).craft.lost > 1, 'too fast');

// on waves it goes up and down with them
const waves = {
    isSolid: true,
    foam: 0,
    wind: 0,
    calm: 4,
    full: 40,
    waves: [{ height: 20, length: 400, direction: 0, speed: 40, power: 2 }]
  },
  { way } = fly({ does: 'Float', ground: oceanOf({ waves }), seconds: 30 }),
  late = way.slice(way.length / 2);
assert(Math.max(...late) - Math.min(...late) > 14, 'a craft rises and sinks with the sea');

// ---- by script ----
const entity = { id: 77, type: typed('A-Wing'), player: {}, isFighter: true, z: 50, x: 0, y: 0, hitRadius: 8 },
  object = { __entity: entity },
  scripts = {
    world: { ...world, ground: ocean },
    game: {},
    of: value => value?.__entity,
    at: value => value,
    pos: (x, y, z) => ({ x, y, z }),
    absent: () => () => undefined,
    wrap: value => value
  },
  Control = controlObject(scripts),
  Ground = groundObject(scripts);
assert.equal(Control.Get_Water_Contact(object), undefined);
Control.Set_Water_Contact(object, 'Float');
Control.Set_Water_Contact(object, { Does: 'Float', Drift: 12 });
assert.equal(Control.Get_Water_Contact(object).Drift, 12);
assert.throws(() => Control.Set_Water_Contact(object, 'Swim'), /Swim is not known/);
const joined = new ControlRules();
joined.orders.takeNet(JSON.parse(JSON.stringify(rules.orders.netRows())));
assert.deepEqual(
  contactOf({ ground: ocean, controlRules: joined }, { id: 5, type: typed('A-Wing') }, 77),
  contactOf(world, entity),
  'a joined player has the same numbers'
);
assert.deepEqual(contactValues(contactOf(world, entity)), Control.Get_Water_Contact(object));
Control.Set_Water_Contact(object, false);
assert.equal(Control.Get_Water_Contact(object), undefined);
assert.equal(rules.orders.rows.size, 0, 'nothing is left behind');
assert.equal(Ground.Is_On_Water(object), false);
entity.z = low;
assert.equal(Ground.Is_On_Water(object), true);
entity.z = low + 20;
assert.equal(Ground.Is_On_Water(object), false);
Control.Set_Water_Contact(object, { Does: 'Float', Depth: -20 });
assert.equal(Ground.Is_On_Water(object), true, 'one that is to lie over it does so there');
Control.Set_Water_Contact(object, false);

// ---- what scripts are told ----
const watch = new WaterWatch(),
  told = [],
  step = (time, z, speed) => {
    Object.assign(entity, { z, speed });
    watch.step(
      { ground: ocean, controlRules: rules, units: entity.dead ? [] : [entity], time },
      () => 3,
      (what, craft, person, fast) => told.push([what, craft.id, person, fast])
    );
  };
step(0, 30, 90);
step(0.1, low, 40);
step(0.2, low + 3, 40);
step(0.3, low, 40);
step(1, low + 3, 40);
step(2, 30, 50);
assert.deepEqual(
  told,
  [
    ['On_Water_Touched', 77, 3, 90],
    ['On_Water_Left', 77, 3, undefined]
  ],
  'once for a touch, with the speed it came with, though it bobs a little'
);
told.length = 0;
step(3, 30, 90);
Object.assign(entity, { dead: true, pitch: -1.2 });
step(3.1, 3, 80);
assert.deepEqual(told, [['On_Water_Touched', 77, 3, 90]], 'nose first too, and when it was lost by it');
step(3.2, 3, 80);
assert.equal(told.length, 1);
entity.dead = false;
entity.pitch = 0;
const host = Object.assign(Object.create(ModeHost.prototype), {
  scripts: { vm: { read: (env, name) => env[name] } },
  running: [{ env: { On_Update: {} } }]
});
assert.equal(host.hearsOf('On_Water_Touched', 'On_Water_Left'), false, 'nobody looks when no script asks');
host.running.push({ env: { On_Water_Left: {} } });
assert.equal(host.hearsOf('On_Water_Touched', 'On_Water_Left'), true);

// ---- shots ----
assert(groundInFront(ocean, -1, 0, 0, 10, 10, 0, -10) > 0, 'shots end at the water');
const open = oceanOf(numbersOf('<Water_Contact Does="Nothing" Shots="No" />'));
assert.equal(groundInFront(open, -1, 0, 0, 10, 10, 0, -10), -1, 'or go through it');
assert(groundInFront(open, -1, 0, 0, 10, 10, 0, -500) > 0, 'down to its bed');
assert.equal(
  numbersOf('<Water_Contact Types="X-Wing" Does="Float" /><Water_Contact Does="Crash" Shots="No" />').shotsPassWater,
  true,
  'whichever row says so'
);
console.log('water contact ok');
