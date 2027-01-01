// What a mode's script orders for single craft with Control (craftorders.js): how the page of a player who joined hears of
// it, and what the page that flies the craft does. What the side that runs the battle does with real craft, also of
// players who joined, is in test-pilot-thread-battle.mjs.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { useAbility } from '../public/js/game/abilities.js';
import { controlObject, ControlRules } from '../public/js/game/controlrules.js';
import { mayFire, takeRearms, WEAPONS } from '../public/js/game/craftorders.js';
import { RemotePilot } from '../public/js/game/remotepilot.js';
import { Seating } from '../public/js/game/seating.js';
import { SpaceNet } from '../public/js/game/spacenet.js';
import { SpaceShooter } from '../public/js/game/spaceshooter.js';

const craft = (id, more) => ({
    id,
    x: 0,
    y: 0,
    z: 0,
    heading: 0,
    speed: 50,
    isFighter: true,
    isMobile: true,
    dead: false,
    syncObj() {},
    ...more
  }),
  wing = [craft(1), craft(2)],
  squadron = { id: 9, isSquad: true, fighters: wing },
  other = craft(3),
  rules = new ControlRules(),
  field = { controlRules: rules, time: 0 },
  Control = controlObject({ world: field, at: where => where, game: {}, absent: () => () => undefined }),
  handle = entity => ({ __entity: entity }),
  // the page of a player who joined numbers its craft by itself
  page = new ControlRules(),
  shown = craft(70, { x: 5 }),
  game = { mirror: { toW: new Map([[shown, 2]]) } },
  send = () => page.takeNet(JSON.parse(JSON.stringify(rules.netRows())));

function shooterFor(unit) {
  const shooter = Object.create(SpaceShooter.prototype),
    world = { controlRules: page, time: 0, units: [unit], flight: () => ({}) };
  return Object.assign(shooter, {
    world,
    game,
    me: unit,
    kind: 'fighter',
    q: new THREE.Quaternion(),
    qPrev: new THREE.Quaternion(),
    vel: new THREE.Vector3(50, 0, 0),
    av: { p: 1, y: 1, r: 1 },
    energy: 0.5,
    energyWait: 0,
    pow: [2, 2, 2],
    boosting: true
  });
}

// ---- held ----
assert.throws(() => Control.Hold('X'), /craft, squadron or ship/);
const version = rules.version;
Control.Hold(handle(squadron));
Control.Hold(handle(other), true);
assert(rules.version > version, 'the pages are told');
assert([...wing, other].every(unit => unit.standsStill && rules.orders.holds(unit.id)));
send();
assert.deepEqual(
  [1, 2, 3, 4].map(id => page.orders.holds(id)),
  [true, true, true, false]
);

page.orders.step(0);
assert.equal(page.orders.rows.size, 3, 'the step of that page leaves them');
const shooter = shooterFor(shown);
assert(shooter.isHeld, 'by the number the battle has for it');
shooter.fighterStep(shown, 1 / 30);
assert.deepEqual([shown.x, shown.speed, shooter.vel.length(), shooter.av.y, shooter.boosting], [5, 0, 0, 0, false]);
assert(shooter.energy > 0.5, 'its guns charge meanwhile');
shooter.kind = 'ship';
Object.assign(shown, { speed: 9 });
shooter.shipStep(shown, 1 / 30);
assert.equal(shown.speed, 0);

const state = { def: { kind: 'TURBO', toggle: true }, active: false, cooldown: 0 };
assert.equal(useAbility({ controlRules: rules }, Object.assign(other, { abilities: [state] }), 'TURBO'), 'Not available');

wing[0].dead = true;
rules.orders.step();
assert(!rules.orders.rows.has(1), 'a lost craft is forgotten');
Control.Hold(handle(squadron), false);
send();
assert(!shooter.isHeld && !wing[1].standsStill && page.orders.holds(3));
Control.Hold(handle(other), false);
assert.equal(rules.orders.rows.size, 0);

// ---- lists, ships, and what a script can ask ----
const ship = { id: 5, speed: 9, maxSpeed: 20, turnRate: 0.4, isMobile: true, statuses: [], mods: {}, abilities: [], hardpoints: [] };
Control.Hold([handle(other), handle(ship)]);
assert(Control.Is_Held(handle(ship)) && Control.Is_Held(handle(other)) && !Control.Is_Held(handle(squadron)));
Control.Hold({ 1: handle(other), 2: handle(ship) }, false);
assert.equal(rules.orders.rows.size, 0);
Control.Set_Weapons([handle(ship), handle(squadron)], { Missiles: false });
assert.deepEqual(
  [Control.Get_Weapons(handle(ship)).Missiles, Control.Get_Weapons(handle(ship)).Guns, Control.Get_Weapons(handle(squadron)).Missiles],
  [false, true, false]
);
Control.Set_Weapons([handle(ship), handle(squadron)], { Missiles: true });
assert.equal(Control.Get_Pace(handle(ship)), undefined);
Control.Set_Pace([handle(ship)], { Speed: 0.5, Turning: 0.25, Seconds: 3 });
assert.deepEqual([ship.mods.speed, ship.turnRate, Control.Get_Pace(handle(ship))], [0.5, 0.1, { Speed: 0.5, Turning: 0.25, Seconds: 3 }]);
rules.orders.step(3);
assert.deepEqual([ship.turnRate, Control.Get_Pace(handle(ship))], [0.4, undefined], 'a ship turns as before again');
assert.equal(Control.Get_Record(0), undefined, 'nothing is counted without the rule');

// ---- weapons ----
const shot = category => ({ str: () => category, bool: () => false, num: (name, usual) => usual, name: category }),
  bolt = shot('LASER'),
  missile = shot('MISSILE'),
  rocket = shot('ROCKET');
assert.throws(() => Control.Set_Weapons(handle(squadron), { Lasers: false }), /Lasers is not among/);
wing[0].dead = false;
Object.assign(shooter, { kind: 'fighter', guns: [{ proj: bolt }], gun2: [{ proj: missile, homing: true }], ammo: 1, ammoMax: 4 });
assert.deepEqual([shooter.armedGuns.length, shooter.armedLaunchers.length, shooter.switchedOff], [1, 1, undefined]);
Control.Set_Weapons(handle(squadron), { Guns: false, Lock: false });
send();
assert.deepEqual([shooter.armedGuns.length, shooter.armedLaunchers.length, shooter.switchedOff], [0, 1, { Guns: true, Lock: true }]);
const may = (...shots) => shots.map(([proj, strong]) => mayFire(rules, 2, proj, strong));
assert.deepEqual(may([bolt], [bolt, true], [missile], [rocket]), [false, true, false, true], 'what is guided needs its lock');
rules.set('Missile_Cone', 20);
assert.deepEqual(may([missile]), [true], 'but not where missiles are fired without one');
Control.Set_Weapons(handle(squadron), { Guns: true, Missiles: false, Strong_Shot: false });
send();
assert.deepEqual(
  [shooter.armedGuns.length, shooter.armedLaunchers.length, shooter.switchedOff],
  [1, 0, { Missiles: true, Lock: true, Strong_Shot: true }],
  'the others stay as they were'
);
assert.deepEqual(may([bolt], [bolt, true], [missile], [rocket]), [true, false, false, false]);
assert(mayFire(rules, 3, missile), 'nobody else');
Control.Hold(handle(squadron), true);
Control.Hold(handle(squadron), false);
assert.deepEqual(rules.orders.of(2).off, ['Missiles', 'Lock', 'Strong_Shot'], 'holding a craft changes none of it');
Control.Set_Weapons(handle(squadron), Object.fromEntries(WEAPONS.map(name => [name, true])));
assert.equal(rules.orders.rows.size, 0);
Control.Set_Weapons(handle(other), { Abilities: false });
assert.equal(useAbility({ controlRules: rules }, other, 'TURBO'), 'Not available');
Control.Set_Weapons(handle(other), { Abilities: true });
send();

// ---- missiles for whoever flies the craft ----
wing[0].pilot = shooter;
Control.Rearm(handle(squadron), 2);
assert.equal(shooter.ammo, 3);
Control.Rearm(handle(squadron));
assert.equal(shooter.ammo, 4);
Control.Rearm(handle(squadron), -9);
assert.equal(shooter.ammo, 0);
// (its wingman, whom nobody flies, gets the missiles with the next pilot)
assert.deepEqual(takeRearms(wing[1]), [2, 99, -9]);
assert.deepEqual(takeRearms(wing[1]), []);
const told = [];
wing[0].pilot = Object.assign(Object.create(RemotePilot.prototype), {
  peer: 3,
  me: wing[0],
  net: { session: { send: (...message) => told.push(message) } }
});
Control.Rearm(handle(squadron), 2);
assert.deepEqual(told, [[3, { k: 'ss-rearm', id: 1, n: 2 }]]);
const joined = Object.assign(Object.create(SpaceNet.prototype), {
  game: { spaceShooter: shooter },
  session: { send() {} },
  ownUnit: shown,
  mirror: { toW: new Map([[shown, 1]]), netOwn: new Set() }
});
joined.clientMessage(told[0][1]);
assert.equal(shooter.ammo, 2, 'on the page of the player who joined');
joined.clientMessage({ k: 'ss-rearm', id: 4, n: -1 });
assert.equal(shooter.ammo, 2, 'not in another craft than the one meant');
const following = craft(80);
joined.mirror.toW.set(following, 4);
shooter.me = following;
shooter.ammo = shooter.ammoMax;
joined.claim(following);
assert.equal(shooter.ammo, 3, 'but once they sit in that one');
shooter.me = shown;

// ---- a person in another craft ----
const team = { id: 0 },
  people = { id: 0, team },
  seated = [],
  battle = { ...field, splitSquad: squad => squad.fighters.splice(1) },
  pilots = {
    game: { human: people },
    world: battle,
    canSit: false,
    sitIn: flight => seated.push([0, flight.id]),
    net: {
      peers: new Set([3]),
      cfg: { name: 'Host' },
      remote: new Map(),
      peerName: () => 'Guest',
      playerOf: () => people,
      seatOf: () => people,
      take: (person, flight) => (flight.fighters[0].pilot = person),
      session: { send: (person, message) => seated.push([person, message]) }
    }
  },
  flight = (id, more) => {
    const squad = {
      id,
      isSquad: true,
      player: people,
      fighters: [craft(id + 1, { player: people, ...more }), craft(id + 2, { player: people })]
    };
    for (const unit of squad.fighters) unit.squad = squad;
    return squad;
  },
  seating = (pilots.seating = new Seating(pilots)),
  Seats = controlObject({
    world: battle,
    game: { spaceShooter: pilots },
    absent: () => () => undefined,
    player: player => player,
    wrap: unit => unit.id
  }),
  [first, second] = [flight(100, { hyper: {} }), flight(200)];
assert.equal(Seats.Seat(3, handle(flight(300, { dead: true }))), false, 'a lost one');
assert.equal(Seats.Seat(3, handle(flight(300, { player: { team: {} } }))), false, 'one of the others');
assert.equal(Seats.Seat(4, handle(first)), false, 'nobody of that number');
assert.throws(() => Seats.Seat(3, null), /craft/);
assert(Seats.Seat(3, handle(first)) && Seats.Seat(0, handle(second)));
assert.equal(Seats.Seat(0, handle(first)), false, 'somebody else has it');
seating.step();
assert.deepEqual(seated, [], 'one is still in hyperspace, and the other person watches a scene');
first.fighters[0].hyper = null;
pilots.canSit = true;
seating.step();
assert.deepEqual(seated, [
  [3, { k: 'ss-seat', id: 100 }],
  [0, 200]
]);
assert.equal(first.fighters.length, 1, 'each craft flies on its own');
pilots.net.remote.set(3, { me: first.fighters[0] });
assert.deepEqual(Seats.Get_People(), [
  { Person: 0, Name: 'Host', Player: people, Craft: undefined },
  { Person: 3, Name: 'Guest', Player: people, Craft: 100 }
]);
seating.step();
assert.equal(seated.length, 2);
assert.equal(Seats.Seat(0, handle(first)), false, 'a craft somebody flies');

// their page sits down once it sees the craft
const sat = [],
  sitter = { canSit: true, sitIn: craft => sat.push(craft.id) },
  seen = flight(100, { hyper: {} }),
  guest = Object.assign(Object.create(SpaceNet.prototype), { game: { spaceShooter: sitter }, mirror: { byW: new Map() } });
guest.clientMessage({ k: 'ss-seat', id: 100 });
guest.sitDown(sitter);
guest.mirror.byW.set(100, seen);
guest.sitDown(sitter);
assert.deepEqual(sat, []);
seen.fighters[0].hyper = null;
guest.sitDown(sitter);
assert.deepEqual([sat, guest.seatIn], [[100], null]);

// ---- the pace of a craft ----
const mods = unit => [unit.mods.speed, unit.mods.turn];
for (const unit of [...wing, shown]) Object.assign(unit, { statuses: [], mods: {}, abilities: [], pilot: null });
Control.Set_Pace(handle(squadron), { Speed: 1.5, Turning: 0.5, Seconds: 2 });
assert.deepEqual(wing.map(mods), [
  [1.5, 0.5],
  [1.5, 0.5]
]);
send();
shooter.game = game;
shooter.keepPace(shown);
assert.deepEqual(mods(shown), [1.5, 0.5], 'on the page that flies it');
Control.Set_Pace(handle(squadron), { Speed: 9 });
assert.deepEqual([wing[0].mods.speed, wing[0].statuses.length], [4, 1], 'instead of the first, and no faster than that');
Control.Set_Pace(handle(squadron), { Speed: 1.5, Seconds: 2 });
rules.orders.step(1);
assert.equal(rules.orders.of(2).pace.speed, 1.5);
send();
shooter.keepPace(shown);
shooter.world.time = 2.5;
shooter.keepPace(shown);
assert.deepEqual(mods(shown), [1, 1], 'a page ends it by the time of the battle');
rules.orders.step(2.5);
assert.equal(rules.orders.rows.size, 0, 'and so does the side that runs it');
Control.Set_Pace(handle(squadron), { Speed: 0.5 });
Control.Set_Weapons(handle(squadron), { Guns: false });
Control.Set_Pace(handle(squadron), false);
assert.deepEqual([mods(wing[0]), rules.orders.of(1).pace, rules.orders.allows(1, 'Guns')], [[1, 1], undefined, false]);
Control.Set_Weapons(handle(squadron), { Guns: true });
assert.throws(() => Control.Set_Pace(handle(squadron), { Speed: 'fast' }), /Speed needs a number/);
shooter.boost = 0.5;
wing[0].pilot = shooter;
Control.Set_Pace(handle(squadron), { Boost: 1 });
assert.deepEqual([shooter.boost, rules.orders.rows.size], [1, 0]);
Control.Set_Pace(handle(squadron), { Boost: -0.25 });
assert.equal(shooter.boost, 0.75);
wing[0].pilot = Object.assign(Object.create(RemotePilot.prototype), {
  peer: 3,
  net: { session: { send: (...message) => told.push(message) } }
});
Control.Set_Pace(handle(squadron), { Boost: -0.5 });
SpaceNet.prototype.clientMessage.call({ game: { spaceShooter: Object.assign(shooter, { game: null }) } }, told.at(-1)[1]);
assert.equal(shooter.boost, 0.25);

// ---- put somewhere else ----
const DEGREE = Math.PI / 180,
  close = (one, other) => one.forEach((value, index) => assert(Math.abs(value - other[index]) < 1e-9, `${one} is not ${other}`)),
  poseOf = ({ x, y, z, heading, pitch, speed }) => [x, y, z, heading, pitch, speed],
  forgotten = [];
for (const [index, unit] of wing.entries())
  Object.assign(unit, {
    x: 100 - index * 10,
    y: index * 5,
    z: 0,
    heading: 0,
    speed: 50,
    maxSpeed: 100,
    l1x: 100,
    l1y: 0,
    l1z: 0,
    pilot: null
  });
Object.assign(field, { min: { x: -1000, y: -1000 }, max: { x: 1000, y: 1000 }, gates: { forget: unit => forgotten.push(unit) } });
assert.equal(Control.Put(handle(squadron), { x: 300, y: 400, z: 50 }, 90, 30, 20), true);
close(poseOf(wing[0]), [300, 400, 50, 90 * DEGREE, 30 * DEGREE, 20]);
close(poseOf(wing[1]), [295, 390, 50, 90 * DEGREE, 30 * DEGREE, 20]);
assert.deepEqual([wing[0].l1x, wing[0].l2y, forgotten.length], [300, 400, 2]);
Control.Put(handle(squadron), { x: 5000, y: 0 });
close(poseOf(wing[0]), [1000, 0, 0, 90 * DEGREE, 0, 20]);
wing[1].hyper = {};
assert.equal(Control.Put(handle(squadron), { x: 0, y: 0 }), false);
wing[1].hyper = null;
assert.throws(() => Control.Put(handle(squadron), null), /position/);

// the page that flies it: its own first, then that of a player who joined
Object.assign(shooter, {
  game,
  stick: { x: 1, y: 1 },
  qShow: new THREE.Quaternion(),
  cam: { ready: true },
  inside: new Set([1]),
  bayFlight: { reset() {} }
});
shooter.me = wing[0];
wing[0].pilot = shooter;
Control.Put(handle(squadron), { x: 0, y: 0 }, 180, 0, 40, { Safe: 3 });
close(shooter.vel.toArray(), [-40, 0, 0]);
assert.deepEqual([shooter.cam.ready, shooter.inside.size, shooter.stick.x], [false, 0, 0]);
assert(rules.orders.isSafe(1, 2.9) && !rules.orders.isSafe(1, 3) && !rules.orders.isSafe(3, 0));
send();
shooter.me = shown;
assert.equal(shooter.safeUntil, 3);
rules.orders.step(3);
assert.equal(rules.orders.rows.size, 0);

told.length = 0;
const stand = (wing[0].pilot = Object.assign(Object.create(RemotePilot.prototype), {
  peer: 3,
  net: { session: { send: (...message) => told.push(message) }, battle: { correct: (...row) => told.push(row) } }
}));
Control.Put(handle(squadron), { x: 70, y: 80, z: 90 }, 0, 0, 40);
assert.deepEqual(
  told,
  [
    [3, { k: 'ss-put', id: 1, p: [70, 80, 90, 0, 0, 0, 40] }],
    [3, 1, [0, 0, 0]]
  ],
  'told where before its poses count again'
);
assert.deepEqual(stand.pose, [70, 80, 90, 0, 0, 0, 40]);
const guestPage = Object.assign(Object.create(SpaceNet.prototype), {
  game: { spaceShooter: shooter },
  ownUnit: shown,
  mirror: { toW: new Map([[shown, 1]]) }
});
guestPage.clientMessage(told[0][1]);
close(poseOf(shown), [70, 80, 90, 0, 0, 40]);
close(shooter.vel.toArray(), [40, 0, 0]);
guestPage.clientMessage({ ...told[0][1], id: 2, p: [0, 0, 0, 0, 0, 0, 0] });
assert.equal(shown.x, 70, 'another craft than its own');

// ---- the page names the craft it speaks of ----
const asked = [],
  field2 = { kill: () => assert.fail('the page ends nothing by itself') },
  flying = { world: field2, me: shown, oobKill: true, target: null };
const speaker = Object.assign(Object.create(SpaceNet.prototype), {
  own: 9,
  ownUnit: shown,
  mirror: { toW: new Map([[shown, 1]]) },
  session: { send: (host, message) => asked.push(message) }
});
speaker.attachFlight(flying);
field2.kill(shown);
field2.damage(shown, 5);
assert.deepEqual(asked, [
  { k: 'ss-do', a: 'end', u: 1 },
  { k: 'ss-do', a: 'hurt', u: 1, d: 5 }
]);

// ---- rows that make no sense ----
for (const rows of [undefined, 'x', [1], [[1]], [['1', { H: 1 }]], [[1, null]]]) page.takeNet({ O: rows });
assert.equal(page.orders.rows.size, 0);
console.log('craft orders ok');
