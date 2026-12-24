// The lengths a mode of a mod gives ships and craft (truesizes.js): what the file may say, and the sizes it leads to.
import assert from 'node:assert/strict';
import { readTrueSizes, TrueSizes } from '../public/js/game/truesizes.js';
import { db } from '../public/js/gamedata.js';

assert.equal(readTrueSizes('<Something />'), null);
const rules = readTrueSizes(`<True_Sizes Units_Per_Metre="2" Full_Size_Map="10000" Other_Ships="3">
  <Craft_Hits Least="14" Most="26" />
  <Ship_Shots><Shot Shots="ION_LARGE" Size="1.5" /><Shot Shots="ION" Size="0.5" /></Ship_Shots>
  <Game Marker="Only_Here" Model_Metres="4"><Ship Length="900" Types="Cruiser" /><Ship_Shots><Shot Shots="LASER" Size="0.25" /></Ship_Shots></Game>
  <Ship Length="1600" Types="Destroyer, Cruiser" />
  <Ship Length="-5" Types="Broken" />
  <Craft Height="8.8" Models="Dart.alo old_dart" />
</True_Sizes>`);
assert.deepEqual([rules.unitsPerMetre, rules.fullSizeMap, rules.otherShips], [2, 10000, 3]);
assert.deepEqual([...rules.ships], [['DESTROYER', 1600], ['CRUISER', 1600]]);
assert.deepEqual(rules.craft.get('DART'), { axis: 'z', metres: 8.8 });
assert.deepEqual(rules.craft.get('OLD_DART'), rules.craft.get('DART'));
assert.deepEqual(rules.craftHits, { least: 14, most: 26 });

const known = new Set();
db.type = name => (known.has(name) ? { name } : undefined);
const world = side => ({ min: { x: 0, y: 0 }, max: { x: side, y: 20000 } });
const shipType = (name, scale = 1, speed = 3) => ({ name, num: (tag, usual) => ({ Scale_Factor: scale, Max_Speed: speed })[tag] ?? usual });
const box = { min: { x: -50, y: -100, z: -20 }, max: { x: 50, y: 100, z: 20 } }; // 200 long

// ---- ships ----
const sizes = new TrueSizes(rules, world(20000));
assert.equal(sizes.shipScale(shipType('Destroyer'), box), 16, '1600 metres of 2 units, from a model of 200');
assert.equal(sizes.shipScale(shipType('Unheard_Of', 1.5), box), 4.5);
assert.equal(sizes.shipScale(shipType('Station', 1.5, 0), box), 0, 'a station keeps its own');
assert.equal(new TrueSizes(rules, world(5000)).shipScale(shipType('Destroyer'), box), 8, 'half the map, half the ship');

// ---- a game with lengths of its own ----
known.add('Only_Here');
const there = new TrueSizes(rules, world(20000));
assert.equal(there.shipScale(shipType('Cruiser'), box), 9);
assert.equal(there.shipScale(shipType('Unheard_Of', 1.5), box), 12);

// ---- craft ----
const craft = { name: 'Dart_Fighter', num: (tag, usual) => usual };
assert.equal(sizes.craftScale(craft, 'DART.ALO', box), 17.6 / 40);
assert.equal(sizes.craftScale(craft, 'Other.alo', box), 0, 'without a length it keeps its own');
assert.equal(new TrueSizes(rules, world(5000)).craftScale(craft, 'dart.alo', box), 17.6 / 40, 'craft do not shrink with the map');
assert.equal(sizes.craftBall(box, 0.01), 14);
assert.equal(sizes.craftBall(box, 0.2), 26);

// ---- shots grow with the ship that fires them, those of craft do not ----
const destroyer = shipType('Destroyer', 4);
sizes.scales.set(destroyer, 16);
assert.equal(sizes.growthOf(destroyer), 4);
assert.equal(sizes.shotSize({ type: destroyer }, { name: 'Proj_Ion_Large_Blue' }), 6);
assert.equal(sizes.shotSize({ type: destroyer }, { name: 'Proj_Ion_Blue' }), 2);
assert.equal(sizes.shotSize({ type: destroyer }, { name: 'Proj_Laser' }), 4);
assert.equal(sizes.shotSize({ type: destroyer, isFighter: true }, { name: 'Proj_Ion_Blue' }), 1);
there.scales.set(destroyer, 16);
assert.equal(there.shotSize({ type: destroyer }, { name: 'Proj_Laser' }), 1, 'the rows of the game that runs come first');
assert.equal(there.shotSize({ type: destroyer }, { name: 'Proj_Ion_Blue' }), 2);
console.log('true sizes ok');
