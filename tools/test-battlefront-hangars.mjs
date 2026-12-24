// The hangars and boarding of a battle fought as one of the units: Battlefront's own rules against what the game did
// before they were a script, what another mode can change, and what the page of another player gets.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { battlefrontModes } from './battlefront-lua.mjs';
import { boardingRecord, consoleRows, damageConsole, disabled, takeConsoles } from '../public/js/game/boarding.js';
import { BoardingParty } from '../public/js/game/boardingparty.js';
import { controlObject, ControlRules } from '../public/js/game/controlrules.js';
import { boardingObject, consolesFrom, mixFrom } from '../public/js/game/hangarscript.js';
import { SpaceDirector } from '../public/js/game/spacefleet.js';

const players = [0, 1].map(id => ({ id, team: { id, players: [] }, factionName: 'SIDE' + id, faction: { name: 'SIDE' + id }, upgrades: new Set() }));
const w = { time: 0, players, units: [], controlRules: new ControlRules() };
const { host, modes, clean } = await battlefrontModes({ director: { w, game: {}, started: new Map(), reserve: () => 9, grant() {}, flying: () => 1, fleetValue: () => 0 } });
const world = host.world;
world.scripts = host;
const lost = [];
Object.assign(world, {
  destroyHardpoint(ship, part, by) {
    part.alive = false;
    lost.push([part.kind, by]);
  },
  damageProxies() {},
  kill(ship, by) {
    ship.dead = true;
    ship.killer = by;
  },
  damage(ship, amount) {
    ship.health -= amount;
  }
});
const KINDS = ['ENGINE', 'SHIELD_GENERATOR', 'FIGHTER_BAY', 'GRAVITY_WELL', 'WEAPON_LASER', 'WEAPON_ION_CANNON', 'TRACTOR_BEAM'].map(kind => 'HARD_POINT_' + kind);
const NAMES = new Map([
  ['HARD_POINT_SHIELD_GENERATOR', 'Shields'],
  ['HARD_POINT_ENGINE', 'Propulsion'],
  ['HARD_POINT_FIGHTER_BAY', 'Flight control'],
  ['HARD_POINT_GRAVITY_WELL', 'Gravity well']
]);
let seed = 7;
const random = most => (seed = (seed * 48271) % 2147483647) % most;
const shipType = { name: 'Test_Ship', str: () => '', num: (key, value) => value, bool: () => false, has: () => false, list: () => [] };
let serial = 100;
const shipOf = kinds => ({
  id: serial++, type: shipType, player: players[1], health: 1200, maxHealth: 1200, hpDies: true, x: 0, y: 0, z: 0,
  hardpoints: kinds.map(kind => ({ kind, destroyable: true, alive: true }))
});
const fighter = { player: players[0], isFighter: true };

// the consoles of a ship, as the game chose them before
function oldConsoles(ship) {
  const groups = new Map(NAMES);
  for (const { kind } of ship.hardpoints) if (!groups.has(kind)) groups.set(kind, kind.replace(/^HARD_POINT_(WEAPON_)?/, '').replaceAll('_', ' ').toLowerCase());
  const found = [...groups].filter(([kind]) => ship.hardpoints.some(part => part.kind === kind)).slice(0, 3);
  return found.length ? found.map(([, name]) => name) : ['Reactor'];
}
for (let i = 0; i < 300; i++) {
  const ship = shipOf(Array.from({ length: random(8) }, () => KINDS[random(KINDS.length)]));
  const { targets } = boardingRecord(ship, world);
  assert.deepEqual(targets.map(target => target.name), oldConsoles(ship));
  assert.ok(targets.every(target => target.health === 8));
}

// the fighter mix, as before: fighters twice and bombers once for every bay that launches them
for (let i = 0; i < 100; i++) {
  const craft = Array.from({ length: 1 + random(9) }, (_, place) => ({ name: 'CRAFT' + place, bool: () => random(2) === 1, num: () => 100 }));
  for (const type of craft) type.bool = (is => () => is)(type.bool());
  const before = craft.flatMap(type => (type.bool() ? [type] : [type, type]));
  assert.deepEqual(modes.stockHangar(players[0], craft), before);
}
clean();

// destroying a console takes its system, and the loss counts for the boarder
{
  const ship = shipOf([KINDS[0], KINDS[1], KINDS[0]]);
  const { targets } = boardingRecord(ship, world);
  assert.equal(targets[1].name, 'Propulsion');
  assert.ok(damageConsole(world, ship, fighter, 1, 5));
  assert.equal(targets[1].health, 3);
  assert.ok(damageConsole(world, ship, fighter, 1, 5));
  assert.deepEqual(lost, [[KINDS[0], fighter], [KINDS[0], fighter]]);
  assert.ok(disabled(targets[1]) && !disabled(targets[0]) && !ship.dead);
  assert.ok(damageConsole(world, ship, fighter, 0, 8));
  assert.ok(ship.dead);
  assert.equal(ship.killer, fighter);
  assert.equal(modes.saboteur, undefined);
  const plain = shipOf([]);
  assert.ok(damageConsole(world, plain, fighter, 0, 8));
  assert.equal(plain.health, 900);
  assert.ok(!damageConsole(world, plain, fighter, 0, 8), 'a console is destroyed once');
  clean();
}

// what another mode can do: its own consoles, its own effect, its own numbers
{
  const Control = controlObject(host);
  Control.Set_Rule('Console_Hits', 20);
  const script = { chooseConsoles: () => consolesFrom([{ Kind: KINDS[4], Name: 'Gunnery' }, { Kind: 'Moon' }, { Kind: 'Reactor' }]), consoleDestroyed: () => true };
  const other = { ...world, controlRules: world.controlRules, scripts: { modes: script } };
  const ship = shipOf([KINDS[0], KINDS[4]]);
  const { targets } = boardingRecord(ship, other);
  assert.deepEqual(targets.map(({ name, health }) => [name, health]), [['Gunnery', 20], ['Reactor', 20]]);
  lost.length = 0;
  assert.ok(damageConsole(other, ship, fighter, 0, 20));
  assert.equal(lost.length, 0, 'the script chose another effect');
  assert.ok(disabled(targets[0]) && ship.hardpoints.every(part => part.alive));

  const Boarding = boardingObject(host);
  const wrapped = host.wrap(ship);
  assert.deepEqual(Boarding.Get_Consoles(wrapped).map(row => [row.Name, row.Health, row.Is_Destroyed]), [['Gunnery', 0, true], ['Reactor', 1, false]]);
  Boarding.Damage_Hull(wrapped, 0.5);
  assert.equal(ship.health, 600);
  Boarding.Destroy_System(wrapped, KINDS[4]);
  assert.deepEqual(lost, [[KINDS[4], undefined]]);
  assert.throws(() => Boarding.Damage_Hull(wrapped, 'half'), /needs a share/);
  assert.throws(() => Boarding.Get_Consoles(undefined), /needs a ship/);

  assert.equal(mixFrom(undefined, [1, 2]), null);
  assert.equal(mixFrom([9, 'x'], [1, 2]), null);
  assert.deepEqual(mixFrom([2, 2, 9, 1], ['a', 'b']), ['b', 'b', 'a']);

  // the page of another player builds its room around the host's consoles
  const mirrored = shipOf([KINDS[0], KINDS[4]]);
  assert.equal(takeConsoles(mirrored, null).targets[0].strength, 8);
  const taken = takeConsoles(mirrored, JSON.parse(JSON.stringify(consoleRows(boardingRecord(ship)))));
  assert.deepEqual(taken.targets.map(({ name, strength }) => [name, strength]), [['Gunnery', 20], ['Reactor', 20]]);
  assert.equal(taken.targets[0].members[0], mirrored.hardpoints[1]);

  // the numbers inside, and a mode that keeps people out
  Control.Set_Rule('Guard_Hits', 5);
  Control.Set_Rule('Detonators', 4);
  const deck = { ship, group: new THREE.Group(), index: 0, span: 20, slots: [{ x: 0, y: 12 }, { x: 12.8, y: 12 }] };
  const foot = { H: deck, P: 1, x: 0, y: 0, walker: { holder: new THREE.Group(), set() {} } };
  const boarded = [];
  other.scripts.modes.boarded = (...who) => boarded.push(who);
  const party = new BoardingParty(foot, players[0], other);
  foot.x = party.door.position.x;
  foot.y = party.door.position.y - 1;
  assert.equal(party.prompt(foot), 'Enter ship');
  Control.Allow('Boarding', false);
  assert.equal(party.prompt(foot), '');
  assert.equal(party.interact(foot), false);
  Control.Allow('Boarding', true);
  assert.ok(party.interact(foot));
  assert.deepEqual(boarded, [[ship, players[0]]]);
  assert.equal(party.ammunition, 4);
  assert.equal(party.guards[0].health, 5);
  party.dispose(foot);
}

// a side's list is made again when its craft change, and asked for until a script answers
{
  const type = name => ({ name, bool: () => false, num: () => 0, str: () => '', list: () => [] });
  const [first, second] = [type('A'), type('B')];
  const side = { team: players[0].team, players: [players[0]], craft: [first], types: [first], mixed: false, next: 5 };
  let craft = [first],
    asked = 0,
    answers = false;
  const director = Object.assign(Object.create(SpaceDirector.prototype), {
    sides: new Map([[side.team, side]]),
    game: { scripts: { modes: { stockHangar: (player, types) => (asked++, answers ? [...types, ...types] : null) } } },
    craftTypes: () => craft,
    stockFrom() {}
  });
  director.refreshCrafts();
  assert.deepEqual([asked, side.next, side.types.length], [1, 5, 1], 'the order goes on while no script answers');
  answers = true;
  director.refreshCrafts();
  director.refreshCrafts();
  assert.deepEqual([asked, side.types.length], [2, 2]);
  craft = [first, second];
  director.refreshCrafts();
  assert.deepEqual([asked, side.types.length, side.next], [3, 4, 0]);
}

console.log('battlefront hangars ok');
