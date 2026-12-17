import assert from 'node:assert/strict';
import { db, ObjType } from '../public/js/gamedata.js';
import { instantRoster } from '../public/js/game/instantbattle.js';

function addType(name, properties) {
  const type = new ObjType('SpaceUnit', name);
  for (const [key, value] of Object.entries(properties)) type.props.set(key.toLowerCase(), [value]);
  db.types.set(name.toUpperCase(), type);
}

for (const faction of ['Blue', 'Red']) db.factions.set(faction.toUpperCase(), new ObjType('Faction', faction));
addType('Team_00_Space_Station', { Marker_For_Specific_Object_Type: 'Station' });
addType('Station', { Affiliation: 'Blue', Next_Level_Base: 'AdvancedStation' });
addType('AdvancedStation', { Tactical_Buildable_Objects_Multiplayer: 'Blue, DirectYard, Scout' });
addType('DirectYard', { Next_Level_Base: 'AdvancedYard' });
addType('AdvancedYard', {
  Next_Level_Base: 'DirectYard',
  Tactical_Buildable_Objects_Multiplayer: 'Blue, Cruiser, Scout, Red, EnemyShip'
});
addType('Asteroid', {
  SpaceBehavior: 'CAPTURE_POINT',
  Tactical_Buildable_Objects_Multiplayer: 'Blue, Construction, Red, EnemyYard'
});
addType('Construction', { Tactical_Buildable_Constructed: 'AsteroidYard' });
addType('AsteroidYard', { Tactical_Buildable_Objects_Multiplayer: 'Blue, Frigate, Scout' });
addType('EnemyYard', { Tactical_Buildable_Objects_Multiplayer: 'Blue, EnemyShip, Red, EnemyShip' });
for (const ship of ['Scout', 'Frigate', 'Cruiser', 'EnemyShip'])
  addType(ship, { Space_Model_Name: ship, SpaceBehavior: 'STARSHIP_LOCOMOTOR', Tactical_Build_Cost_Multiplayer: '500' });

for (const allHeroes of [false, true])
  assert.deepEqual(
    instantRoster('Blue', allHeroes)
      .map(row => row.name)
      .sort(),
    ['Cruiser', 'Frigate', 'Scout']
  );
assert.deepEqual(
  instantRoster('Red', false).map(row => row.name),
  ['EnemyShip']
);
