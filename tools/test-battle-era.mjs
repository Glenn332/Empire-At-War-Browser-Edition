import assert from 'node:assert/strict';
import { fighterCounts } from '../public/js/game/carrierpreview.js';
import { db, ObjType } from '../public/js/gamedata.js';
import { provideFile } from '../public/js/vfs.js';
import { applyEraGlobals, battleEra, spaceLoadout, unitGlobal } from '../public/js/game/battleera.js';
import { armyCost, canAdd, fleetPick, pickEra, pickName } from '../public/js/game/instantbattle.js';
import { isFighterFlight, World } from '../public/js/game/sim.js';
import { sideTech } from '../public/js/game/landgarrison.js';
import { emptyBattleSetup } from '../public/js/game/modesetup.js';

function unitType(name, properties = {}) {
  const type = new ObjType('SpaceUnit', name);
  for (const [key, value] of Object.entries(properties)) type.props.set(key.toLowerCase(), [value]);
  db.types.set(name.toUpperCase(), type);
  return type;
}

const scout = unitType('Scout');
const bomber = unitType('Bomber');
const wings = {
  Starting_Spawned_Units_Tech_0: 'Scout, 1',
  Starting_Spawned_Units_Tech_2: 'Bomber, 2',
  Reserve_Spawned_Units_Tech_2: 'Bomber, 3',
  Reserve_Spawned_Units_Tech_5: 'Bomber, -1'
};
const carrier = unitType('Carrier', { ...wings, SpaceBehavior: 'SPAWN_SQUADRON', Lua_Script: 'Ship' });
const scripted = unitType('Scripted', { ...wings, Lua_Script: 'Ship' });
const player = { techLevel: 1 };
const early = [{ type: scout, start: 1, remaining: 1 }];
assert.deepEqual(spaceLoadout(carrier, player, null), early);
assert.deepEqual(spaceLoadout(carrier, player, 0), early);
assert.deepEqual(spaceLoadout(carrier, player, 3), [{ type: bomber, start: 2, remaining: 5 }]);
assert.deepEqual(spaceLoadout(carrier, player, 7), [{ type: bomber, start: 2, remaining: -1 }]);
assert.deepEqual(spaceLoadout(scripted, player, null), early);
assert.deepEqual(spaceLoadout(scripted, player, 2), []);
assert.equal(player.techLevel, 1);

const globals = new Map();
for (const value of [undefined, null, -1, 1.5, '2', 8]) {
  assert.equal(battleEra(value), null);
  await applyEraGlobals(globals, value, []);
}
await applyEraGlobals(globals, 0, []);
assert.equal(globals.size, 0);
db.factions.set('BLUE', new ObjType('Faction', 'Blue'));
db.factions.set('RED', new ObjType('Faction', 'Red'));
provideFile('Data/Scripts/Library/GovernmentBlue.lua', 'GlobalValue.Set("COUNCIL_HOST", "BLUE")\nGlobalValue.Set("COUNCIL_HOST", "RED")');
await applyEraGlobals(globals, 7, ['DATA\\SCRIPTS\\LIBRARY\\GOVERNMENTBLUE.LUA']);
assert.equal(globals.get('COUNCIL_HOST'), 'BLUE');
assert.equal(globals.get('CURRENT_ERA'), 7);
assert.equal(globals.get('REGIME_INDEX'), 7);

const editing = { id: 'EDITING', edits: true, pages: [], ownMenu: { teams: 6, active: 2, credits: 10000, lines: [] } };
for (const field of ['space', 'land']) {
  const setup = emptyBattleSetup({ mode: editing, field, factions: ['Blue', 'Red'], battleEra: 3 });
  assert.equal(setup.battleEra, undefined);
}
assert.equal(sideTech({ battleEra: 7 }, 0), 5);
assert.equal(sideTech({ battleEra: 7 }, 0, 2), 2);
assert.equal(sideTech({ battleEra: 0 }, 1), 0);
assert.equal(sideTech({ campaignTech: [2], owned: [[]] }, 0), 2);

const roster = [{ name: 'Carrier', cost: 200 }, { name: 'Captain', cost: 300, hero: true }];
const picks = JSON.parse(JSON.stringify(['Carrier', fleetPick('Carrier', 0), fleetPick('Carrier', 2), fleetPick('Captain', 1)]));
assert.deepEqual(picks.map(pickName), ['Carrier', 'Carrier', 'Carrier', 'Captain']);
assert.deepEqual(picks.map(pickEra), [null, 0, 2, 1]);
assert.equal(armyCost(roster, picks), 900);
assert.equal(canAdd(roster, picks, 1000, roster[0]), false);
assert.equal(canAdd(roster, picks, 2000, roster[1]), false);
assert.equal(canAdd(roster, picks, 1100, roster[0]), true);
const governments = new Map([['COUNCIL_HOST', 'BLUE']]);
assert.equal(unitGlobal(globals, governments, 2, 'CURRENT_ERA'), 2);
assert.equal(unitGlobal(globals, governments, 1, 'REGIME_INDEX'), 1);
assert.equal(unitGlobal(globals, governments, 0, 'CURRENT_ERA'), undefined);
assert.equal(unitGlobal(globals, governments, null, 'CURRENT_ERA'), 7);
assert.equal(unitGlobal(new Map(), governments, 2, 'COUNCIL_HOST'), 'BLUE');
assert.equal(unitGlobal(new Map(), governments, null, 'COUNCIL_HOST'), undefined);
assert.equal(isFighterFlight(carrier), false);
assert.equal(isFighterFlight(unitType('Interceptor', { SpaceBehavior: 'FIGHTER_LOCOMOTOR', Icon_Name: 'CraftIcon' })), true);
const wing = unitType('Wing', { Squadron_Units: 'Interceptor, Interceptor', Icon_Name: 'WingIcon' });
assert.equal(isFighterFlight(wing), true);
const hangar = unitType('Hangar', {
  Starting_Spawned_Units_Tech_0: 'Wing, 1',
  Starting_Spawned_Units_Tech_2: 'Wing, 2',
  Reserve_Spawned_Units_Tech_2: 'Wing, 3',
  Reserve_Spawned_Units_Tech_5: 'Wing, -1'
});
assert.deepEqual(fighterCounts([...early, ...spaceLoadout(hangar, player, null)], name => name),
  [{ name: 'Wing', icon: 'WingIcon', size: 2, count: 1, reserve: 0 }]);
const later = spaceLoadout(hangar, player, 3);
assert.deepEqual(fighterCounts([...later, ...later], name => name === 'WingIcon' ? '' : name),
  [{ name: 'Wing', icon: 'CraftIcon', size: 2, count: 4, reserve: 6 }]);
assert.equal(fighterCounts(spaceLoadout(hangar, player, 7))[0].reserve, Infinity);
assert.equal(emptyBattleSetup({ mode: editing, field: 'space', factions: ['Blue'] }).fog, false);
assert.equal(emptyBattleSetup({ mode: editing, field: 'space', factions: ['Blue'] }).carrierFighters, true);

// A mixed loadout with no launch bay places its escort immediately. Switching
// fighters back on must not place that escort twice or spend the reserve early.
const battle = Object.create(World.prototype);
battle.carrierFighters = false;
battle.freeSpot = () => null;
battle.recountPop = () => {};
const flights = [];
battle.spawn = type => {
  const flight = { type };
  flights.push(flight);
  return flight;
};
const ship = {
  type: carrier, x: 0, y: 0, heading: 0, player, hardpoints: [], abilities: [],
  garrison: [scout, db.type('Wing')].map(type => ({ type, want: 1, remaining: 2, live: [] }))
};
battle.updateGarrison(ship, 1);
assert.deepEqual(flights.map(flight => flight.type.name), ['Scout']);
assert.equal(ship.garrison[1].remaining, 2);
battle.carrierFighters = true;
battle.updateGarrison(ship, 1);
assert.deepEqual(flights.map(flight => flight.type.name), ['Scout', 'Wing']);
assert.equal(ship.garrison[1].remaining, 1);
battle.carrierFighters = false;
battle.updateGarrison(ship, 1);
assert.equal(ship.garrison[1].live.length, 1);
