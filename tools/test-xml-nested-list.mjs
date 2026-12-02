import assert from 'node:assert/strict';

// A mod may put a value list inside a second copy of its own tag, as Thrawn's Revenge does for the Eclipse:
// <HardPoints><HardPoints>HP_...</HardPoints></HardPoints>. The type must still read the names.
const files = {
  'Data/XML/GameObjectFiles.xml': '<Files><File>Units_Test.xml</File></Files>',
  'Data/XML/HardPointDataFiles.xml': '<Files><File>Hardpoints_Test.xml</File></Files>',
  'Data/XML/SFXEventFiles.xml': '<Files/>',
  'Data/XML/FactionFiles.xml': '<Files/>',
  'Data/XML/Units_Test.xml': `<SpaceUnits><SpaceUnit Name="Nested_Hardpoints_Test">
    <Space_Model_Name>Test.ALO</Space_Model_Name>
    <HardPoints>
      <HardPoints>HP_Test_Laser, HP_Test_Ion</HardPoints>
    </HardPoints>
  </SpaceUnit></SpaceUnits>`,
  'Data/XML/Hardpoints_Test.xml': `<Hardpoints>
    <HardPoint Name="HP_Test_Laser"><Type>HARD_POINT_WEAPON_LASER</Type></HardPoint>
    <HardPoint Name="HP_Test_Ion"><Type>HARD_POINT_WEAPON_ION_CANNON</Type></HardPoint>
  </Hardpoints>`,
  'Data/XML/GameConstants.xml': '<GameConstants></GameConstants>',
  'Data/XML/MusicEvents.xml': '<MusicEvents></MusicEvents>',
  'Data/XML/Factions.xml': '<Factions></Factions>',
  'Data/XML/Expansion_Factions.xml': '<Factions></Factions>',
  'Data/XML/Enum/GameObjectCategoryType.xml': '<GameObjectCategoryType></GameObjectCategoryType>'
};
globalThis.fetch = async input => {
  const path = String(input)
    .replace(/^asset\//, '')
    .split('?')[0];
  const data = files[path];
  return data === undefined ? new Response(null, { status: 404 }) : new Response(data);
};

const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();

const type = db.type('Nested_Hardpoints_Test');
assert(type, 'the test type is loaded');
assert.deepEqual(type.list('HardPoints'), ['HP_Test_Laser', 'HP_Test_Ion'], 'a list nested in its own tag is read');
assert.equal(db.hardpoint('HP_Test_Ion').str('Type').trim(), 'HARD_POINT_WEAPON_ION_CANNON', 'the nested names find their hardpoints');
console.log('nested xml list ok');
