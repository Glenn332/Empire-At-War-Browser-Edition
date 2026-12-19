import assert from 'node:assert/strict';
import { db, ObjType } from '../public/js/gamedata.js';
import { provideFile } from '../public/js/vfs.js';
import { applyEraGlobals, battleEra, spaceLoadout } from '../public/js/game/battleera.js';
import { sideTech } from '../public/js/game/landgarrison.js';
import { sandboxSetup } from '../public/js/game/sandboxmenu.js';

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

for (const mode of ['space', 'land']) {
  const setup = sandboxSetup({ mode, factions: ['Blue', 'Red'], battleEra: 3 });
  assert.equal(setup.battleEra, 3);
}
assert.equal(sideTech({ battleEra: 7 }, 0), 5);
assert.equal(sideTech({ battleEra: 0 }, 1), 0);
assert.equal(sideTech({ campaignTech: [2], owned: [[]] }, 0), 2);
