// Companies that reach a conquest battle as one spawner whose script makes the real units: vehicles among those count
// once each and never crew another vehicle, and soldiers still count as the lives of their company.
import assert from 'node:assert/strict';
import { db, ObjType } from '../public/js/gamedata.js';
import { Shooter } from '../public/js/game/shooter.js';

function addType(tag, name, properties) {
  const type = new ObjType(tag, name);
  for (const [property, value] of Object.entries(properties)) type.props.set(property.toLowerCase(), [value]);
  db.addType(type);
  return type;
}
const spawnerType = name => addType('GroundInfantry', name, { MovementClass: 'Infantry', Lua_Script: 'Company_Spawner', CategoryMask: 'Infantry' });
const companyType = (name, units) => addType('GroundCompany', name, { Company_Units: units });

db.constants = new ObjType('GameConstants', 'GameConstants');
const tank = addType('GroundVehicle', 'Test_Tank', { MovementClass: 'Tracked', CategoryMask: 'Vehicle' });
const carrier = addType('GroundVehicle', 'Test_Carrier', { MovementClass: 'Tracked', CategoryMask: 'Vehicle' });
const rifleman = addType('GroundInfantry', 'Test_Rifleman', { MovementClass: 'Infantry', CategoryMask: 'Infantry' });
const regimentSpawner = spawnerType('Test_Regiment_Spawner');
const supportSpawner = spawnerType('Test_Support_Spawner');
const platoonSpawner = spawnerType('Test_Platoon_Spawner');
const regiment = companyType('Test_Regiment', 'Test_Regiment_Spawner');
const platoon = companyType('Test_Platoon', 'Test_Platoon_Spawner');

const LIVES_PER_SOLDIER = 2;
const squadOf = (type, side, count = 1) => {
  const squad = { side, type, members: [] };
  for (let i = 0; i < count; i++) squad.members.push({ type, side, squad, speed: 1, kind: /Vehicle/.test(type.tag) ? 'VEHICLE' : 'INFANTRY', foot: /Infantry/.test(type.tag), dead: false, x: 0, y: 0, heading: 0 });
  return squad;
};

function battle(forces) {
  const world = {
    time: 1, team: [0, 1], units: [], squads: [], points: [], transports: [], ready: [[], []], unstamp() {}, scene: { remove() {} },
    ally: (one, other) => one === other,
    spawned: [],
    async spawn(name, x, y, heading, side) {
      this.spawned.push(name);
      const squad = squadOf(db.type(name), side);
      this.units.push(...squad.members);
      shooter.made(squad);
      return squad;
    }
  };
  const book = { companies: new Map(), waiting: [], transports: new Map(), pending: 0 };
  const units = forces.map(([gid, type]) => ({ gid, type: type.name }));
  for (const { gid, type } of units) book.waiting.push({ gid, side: 0, type: db.type(type) });
  const shooter = Object.assign(Object.create(Shooter.prototype), {
    world, tickets: null, ticketStart: 1, companyLives: LIVES_PER_SOLDIER,
    game: { factions: ['ONE', 'TWO'], invasionBook: book, setup: { campaign: { attacker: { side: 0, units }, defender: { side: 1, units: [] } } } },
    conquest: { ready: false, pools: new Map(), vehicleCompanies: new Map(), byUnit: new WeakMap(), crewed: new WeakSet() },
    crewed: new Set(), spent: new Set(), kept: new WeakSet(), mute: new WeakSet(), studied: new WeakSet(), singles: new WeakSet(), firstOf: new WeakMap(),
    dummyOf: new Map(), bornOf: new WeakMap(), siblingOf: new WeakMap(), madeBy: new WeakMap(), companyOf: new Map(), companyOfSquad: new WeakMap(),
    pendingDummies: [], spawningN: [0, 0],
    ticketBar() {}, veil() {}, study() {}, trim: () => false,
    board(soldier, squad) { squad.crew.in = soldier; soldier.inside = squad.members[0]; }
  });
  // What a spawner's script does: it makes the squads, which stand at once.
  const runScript = (spawner, ...squads) => {
    for (const squad of squads) world.units.push(...squad.members);
    shooter.scriptSpawned(squads[0], spawner, squads);
    for (const squad of squads) shooter.made(squad);
  };
  const land = (gid, spawner) => {
    book.companies.set(gid, [spawner]);
    book.waiting = book.waiting.filter(record => record.gid !== gid);
  };
  const second = async () => {
    shooter.conquestMap();
    shooter.conquestTally();
    await shooter.crewVehicles();
  };
  return { shooter, world, book, runScript, land, second };
}

// A regiment of tanks lands, a second one of the same kind waits.
{
  const { shooter, world, book, runScript, land, second } = battle([['first', regiment], ['second', regiment]]);
  const spawner = squadOf(regimentSpawner, 0),
    support = squadOf(supportSpawner, 0);
  land('first', spawner);
  shooter.conquestSetup();
  const tanks = [1, 2, 3, 4].map(() => squadOf(tank, 0));
  runScript(spawner, ...tanks, support);
  runScript(support, squadOf(carrier, 0));
  world.units.push(...squadOf(rifleman, 0).members);
  for (let i = 0; i < 6; i++) await second();
  assert.ok(world.spawned.length > 0, 'the vehicles get drivers');
  assert.deepEqual([...new Set(world.spawned)], [rifleman.name], 'a driver is a soldier, never another vehicle');
  assert.equal(world.units.filter(unit => unit.type === tank).length, 4, 'no tank is added');
  assert.equal(shooter.conquest.pools.size, 0);
  assert.deepEqual(book.waiting[0].vehicles.map(type => type.name), [tank, tank, tank, tank, carrier].map(type => type.name), 'the waiting regiment lands as its vehicles');
  assert.equal(shooter.tickets[0], 10, 'every vehicle counts once');
  assert.deepEqual(shooter.conquestClasses(0), [], 'nobody deploys as a tank');

  tanks[0].members[0].dead = true;
  await second();
  assert.equal(shooter.tickets[0], 9, 'a lost tank costs one');
  const outcome = { alive: ['first', 'second'] };
  shooter.conquestOutcome(outcome);
  assert.deepEqual(outcome.alive.sort(), ['first', 'second']);
  for (const squad of tanks) squad.members[0].dead = true;
  shooter.conquestOutcome(outcome);
  assert.deepEqual(outcome.alive, ['second'], 'a regiment with one of five vehicles left is lost');
}

// A platoon is worth all its soldiers, also one that has not landed yet.
{
  const { shooter, runScript, land, second } = battle([['platoon', platoon], ['waiting', platoon]]);
  const spawner = squadOf(platoonSpawner, 0);
  land('platoon', spawner);
  shooter.conquestSetup();
  runScript(spawner, ...[1, 2, 3, 4, 5].map(() => squadOf(rifleman, 0)));
  await second();
  await second();
  assert.equal(shooter.conquest.pools.get('platoon').size, 5);
  assert.equal(shooter.conquest.pools.get('waiting').size, 5);
  assert.equal(shooter.tickets[0], 10 * LIVES_PER_SOLDIER);
  assert.equal(shooter.conquest.start.get(0), 10 * LIVES_PER_SOLDIER);
  assert.equal(shooter.ticketStart, 10 * LIVES_PER_SOLDIER);
  await second();
  assert.equal(shooter.tickets[0], 10 * LIVES_PER_SOLDIER, 'a company is sized once');
  assert.equal(shooter.crewType(0), rifleman);
}
console.log('Battlefront companies made by spawners passed');
