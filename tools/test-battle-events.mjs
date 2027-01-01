// What a script has for something that reaches the whole battle: who stands in cover from a place, a unit or a direction,
// shields that are filled or go out for a while, and locks that break, on their own or with the missiles on their way.
//   node tools/test-battle-events.mjs
import assert from 'node:assert/strict';
import { breakLocks, eventFunctions, isExposed, setShield } from '../public/js/game/battleevents.js';
import { lookStep } from '../public/js/game/shooterbattle.js';
import { db } from '../public/js/gamedata.js';
import { World } from '../public/js/game/sim.js';

const type = { bool: () => false, behaviors: () => new Set(), num: (name, usual) => usual, str: () => '', name: 'Hull' };
const craft = (id, x, y, z = 0) => ({ id, x, y, z, isFighter: true, type, player: { team: 0 } });
const hull = {
  id: 9,
  x: 0,
  y: 0,
  z: 0,
  heading: 0,
  scale: 1,
  hitRadius: 60,
  lookBox: [-50, -50, -50, 50, 50, 50],
  type,
  player: { team: 1 }
};
const east = craft(1, 400, 0),
  aside = craft(2, 400, 300),
  world = {
    time: 10,
    units: [hull, east, aside],
    projectiles: [],
    min: { x: -5000, y: -5000 },
    max: { x: 5000, y: 5000 }
  };
world.lookStep = (...line) => lookStep(world, ...line);

// ---- cover ----
assert(!isExposed(world, east, { x: -400, y: 0 }), 'a hull between them');
assert(isExposed(world, aside, { x: -400, y: 300 }));
assert(isExposed(world, east, hull), 'the source of it does not hide itself');
assert(
  !isExposed(world, east, { Facing: 180 }) && isExposed(world, east, { Facing: 180, Height: 45 }) && isExposed(world, east, { Facing: 0 })
);
const environment = { lights: [{ dir: [-2, 0, 0] }] };
assert(!isExposed(world, east, 'Sun', environment) && isExposed(world, aside, 'Sun', environment), 'the sun of the map');
const pair = { isSquad: true, fighters: [{ ...east, dead: true }, aside] };
assert(isExposed(world, pair, { x: -400, y: 300 }), 'a squadron counts by the first that is left');

// ---- shields ----
const ship = { maxShield: 200, shield: 150, shieldSides: { most: [80, 40, 40, 40], left: [0, 40, 40, 40] }, shieldDownTimer: 3 };
setShield(ship, 0.5);
assert.deepEqual([ship.shield, ship.shieldSides.left, ship.shieldDownTimer], [100, [40, 20, 20, 20], 0]);
setShield(ship, 1, 8);
assert.deepEqual([ship.shield, ship.shieldDownTimer, ship.shieldBarDown], [0, 8, true], 'out for a while');
const bare = { maxShield: 0, shield: 0 };
setShield(bare, 1);
assert.equal(bare.shield, 0);
// a hit does not bring it back sooner, as it would with the game's own five seconds
db.constants = { num: (name, usual) => usual, bool: () => false };
const target = {
  ...craft(5, 0, 0),
  health: 100,
  maxHealth: 100,
  maxShield: 200,
  shield: 0,
  shieldDownTimer: 8,
  ionStormAt: -1,
  mods: { damageTaken: 1 },
  bonus: { defense: 1 },
  abilities: [],
  shieldAt: {},
  hardpoints: []
};
const { applyDamage } = World.prototype;
const battle = Object.assign(Object.create(World.prototype), {
  units: [target],
  time: 10,
  fields: [],
  audio: {},
  fx: { hit() {} },
  viewerSees: () => false,
  damageProxies() {},
  kill() {}
});
applyDamage.call(battle, target, 1, { damageType: 'Any' });
assert(target.shieldDownTimer >= 8, `${target.shieldDownTimer}`);

// ---- locks ----
const enemy = { ...craft(3, 0, 500), fstate: { mind: { target: east } } },
  other = { ...craft(4, 0, 600), fstate: { mind: { target: aside } } },
  late = [],
  sent = [],
  shot = (from, at) => ({ from, target: at, targetHp: {}, homing: true, scan: 500 }),
  me = craft(6, 0, 0);
let broken = 0;
Object.assign(world, { units: [enemy, other, east, aside, me], projectiles: [shot(enemy, east), shot(east, enemy), shot(other, aside)] });
const spaceShooter = {
    me,
    target: east,
    breakLock: () => broken++,
    combatPilots: { missiles: { lostLock: unit => late.push(unit.id) } },
    net: { peers: new Set([3]), session: { send: (peer, message) => sent.push([peer, message]) } }
  },
  game = { world, spaceShooter };
breakLocks(game, [east], {});
assert.deepEqual([broken, late, sent], [1, [3], [[3, { k: 'ss-unlock', on: [1], by: [1] }]]]);
assert(
  world.projectiles.every(({ target: at }) => at),
  'what is on its way flies on'
);
breakLocks(game, [east], { by: false, isInFlight: true });
assert.deepEqual(
  world.projectiles.map(({ target: at, scan }) => [at?.id, scan]),
  [
    [undefined, 0],
    [3, 500],
    [2, 500]
  ]
);
breakLocks(game, [east], { on: false, isInFlight: true });
assert.equal(world.projectiles[1].target, null, 'and those it has fired itself');
assert.equal(broken, 2, 'the lock of a person on somebody else stays');

// ---- as a script has them ----
const scripts = { world, game, at: value => (value?.__pos ? value : null), of: value => value?.__entity || null },
  Battle = eventFunctions(scripts),
  asUnit = entity => ({ __entity: entity });
assert.equal(Battle.Is_Exposed(asUnit(east), asUnit(aside)), true);
assert.throws(() => Battle.Is_Exposed(asUnit(east), 'Moon'), /needs a unit/);
assert.throws(() => Battle.Set_Shields(undefined, 1), /needs a craft/);
Object.assign(east, { maxShield: 50, shield: 0 });
Object.assign(aside, { maxShield: 50, shield: 0 });
Battle.Set_Shields([asUnit(east), asUnit(pair)], 1);
assert.deepEqual([east.shield, aside.shield], [50, 50]);
Battle.Set_Shields('All', 0.5);
assert.equal(east.shield, 25);
Battle.Break_Locks('All', { Missiles: true });
assert.equal(world.projectiles[2].target, null);
console.log('battle events ok');
