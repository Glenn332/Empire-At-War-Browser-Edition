// The orders of the AI in Battlefront: what its Lua rules decide for flights and warships, and what another mod can do
// with the same functions. The squads on land are in test-ground-tactics.mjs.
import assert from 'node:assert/strict';
import { battlefrontModes } from './battlefront-lua.mjs';
import { serveMods } from './front-rules.mjs';
import { SpaceDirector } from '../public/js/game/spacefleet.js';
import { GroundCommand } from '../public/js/game/groundcommand.js';

const type = { name: 'SHIP', str: () => '', num: () => 0, has: () => false, bool: () => true, behaviors: () => new Set(), _decor: false, _decorKind: false };
function setOrder(order) {
  this.order = order;
}

async function spaceBattle() {
  const players = [0, 1].map(id => ({ id, team: { id, players: [] }, factionName: 'SIDE' + id, faction: { name: 'SIDE' + id }, upgrades: new Set() }));
  const w = { time: 100, units: [], squads: [], players };
  const director = Object.assign(Object.create(SpaceDirector.prototype), {
    w, s: {}, game: {}, flights: [], forces: [], flightOf: new WeakMap(), forceOf: new WeakMap(), bypass: false,
    told: { groups: new Map(), ships: new Map(), targets: new Map() }
  });
  const add = (side, x, y, more) => {
    const unit = { id: w.units.length + 1, x, y, player: players[side], type, targetableUnit: true, sizeClass: 'FRIGATE', hasWeapons: true, isMobile: true, order: null, setOrder, ...more };
    w.units.push(unit);
    return unit;
  };
  const fighter = (side, x, y, bomber = false) => {
    const unit = add(side, x, y, { isFighter: true });
    unit.squad = { isSquad: true, player: unit.player, fighters: [unit], mode: 'idle', isBomber: bomber, order: null, setOrder, get dead() { return unit.dead; } };
    if (!side) director.flights.push({ lead: unit.squad, members: [], team: unit.player.team, bomber });
    return unit;
  };
  const group = (...ships) => director.forces.push({ lead: ships[0], members: ships.slice(1) });
  const { clean, host, modes } = await battlefrontModes({ director });
  const pass = seconds => {
    w.time += seconds;
    director.commandFlights();
    director.commandWarships();
    clean();
  };
  return { w, director, add, fighter, group, pass, host, modes };
}

// flights: fighters go for craft and ships, bombers never for craft, and only after a calm moment
{
  const { fighter, add, pass } = await spaceBattle();
  const wing = fighter(0, 0, 0), bomber = fighter(0, 0, 50, true);
  const foe = fighter(1, 500, 0), station = add(1, 300, 0, { isMobile: false, isStation: true }), ship = add(1, 900, 0);
  pass(0);
  assert.equal(wing.squad.order, null);
  pass(3);
  assert.equal(wing.squad.order.target, foe.squad);
  assert.equal(bomber.squad.order.target, station);
  // on its way it keeps to its target for half a minute, once the target is gone it takes another
  ship.x = 100;
  pass(12);
  assert.equal(wing.squad.order.target, foe.squad);
  foe.dead = true;
  pass(1);
  assert.equal(wing.squad.order.target, ship);
  // in a fight it is left alone
  wing.squad.mode = 'combat';
  ship.dead = true;
  pass(60);
  assert.equal(wing.squad.order.target, ship);
  wing.squad.mode = 'idle';
  pass(3);
  assert.equal(wing.squad.order.target, station, 'with nothing else left a station will do');
}

// warships: ships before stations, a far station from a distance, and an enemy close by before a far target
{
  const { add, group, pass, w } = await spaceBattle();
  const lead = add(0, 0, 0), second = add(0, 0, 200);
  group(lead, second);
  const station = add(1, 5000, 0, { isMobile: false, isStation: true });
  pass(0);
  pass(6);
  assert.deepEqual([lead.order.kind, lead.order.x, lead.order.y], ['attackmove', 3800, 0]);
  const far = add(1, 8000, 0);
  pass(20);
  assert.equal(lead.order.target, far);
  const near = add(1, 1500, 0);
  second.order = { kind: 'attack', target: far, held: true };
  second.tfHeld = true;
  pass(2);
  assert.equal(lead.order.target, near);
  assert.deepEqual([second.order.target, second.order.held], [near, true]);
  assert(!station.order && w.units.length === 5);
}

// orders that make no sense are reported and change nothing
{
  const { director, host, modes, fighter, add } = await spaceBattle();
  const wing = fighter(0, 0, 0);
  add(1, 100, 0);
  const inst = modes.running[0];
  const orders = inst.env && host.vm.read(inst.env, 'Orders');
  assert.throws(() => orders.Attack_Move({ Id: 99 }, 1, 2), /no such flight or group/);
  assert.throws(() => orders.Attack_Point({ Id: 1 }, { Id: 1 }), /land battle/);
  director.told.groups.set(1, director.flights[0]);
  assert.throws(() => orders.Attack(1, 77), /no such target/);
  assert.throws(() => orders.Attack_Move(1, undefined, 3), /a place on the map/);
  assert.equal(wing.squad.order, null);
}

// another mod: everyone to the last point, and a squad it forgets advances
{
  const seen = [];
  const world = { time: 5, points: [{ x: 1, y: 2, side: 1 }, { x: 30, y: 40, side: -1, taker: 0, reinforce: true }], ally: (a, b) => a === b, sidePlayers: [{ id: 0 }] };
  const shooter = {
    world, crewed: new Set(), game: { factions: ['first'] }, teams: [1, 2].map(n => ({ n, side: 0, role: '', lead: { x: n, y: n, squad: {} }, mates: [{}] })),
    points: () => [], canGo: (team, post) => team.n !== 1 || post.x !== 1, antiArmor: () => true, shelterOf: () => null, isBot: () => false,
    tactics: { contacts: () => [] }, task: (team, role, post, prey) => Object.assign(team, { role, post, prey })
  };
  const command = new GroundCommand(shooter);
  shooter.game.scripts = { host: { modes: { command(name, player, battle) {
    seen.push([name, player.id, battle]);
    command.order(battle.Squads[0].Id, 'attack', battle.Points.at(-1).Id);
    command.order(55, 'attack', 1);
    command.rally(0, battle.Points[0].Id);
  } } } };
  command.update();
  const [[name, player, battle]] = seen;
  assert.deepEqual([name, player, battle.Squads[0].Avoids, battle.Squads[1].Avoids], ['On_Command_Squads', 0, [battle.Points[0].Id], []]);
  assert.deepEqual([battle.Points[1].We_Are_Taking, battle.Points[1].Owned, battle.Supplied, battle.Squads[0].Anti_Armor], [true, false, false, 1]);
  assert.deepEqual(shooter.teams.map(team => [team.role, team.post]), [['attack', world.points[1]], ['push', null]]);
  assert.equal(command.spawnPoint(0, [{ x: 30, y: 40 }, { x: 0, y: 0 }]).x, 0);
  assert.throws(() => command.order(1, 'defend', 99), /no such point/);
}

// what the orders of a large battle cost
{
  const { fighter, add, group, director } = await spaceBattle();
  for (let i = 0; i < 100; i++) fighter(i % 2, i * 90, (i * 397) % 5000, i % 6 === 0);
  for (let i = 0; i < 24; i++) {
    const ship = add(i % 2, i * 300, (i * 811) % 6000);
    if (!(i % 2)) group(ship);
  }
  const passes = 200, from = performance.now();
  for (let i = 0; i < passes; i++) {
    director.w.time += 2;
    director.commandFlights();
    director.commandWarships();
  }
  console.log(`battlefront ai ok, ${((performance.now() - from) / passes).toFixed(2)} ms for one side of a large fleet battle`);
}
