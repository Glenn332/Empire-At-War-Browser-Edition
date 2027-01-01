// What is heard of a craft that is lost, by the rows <Unit_Death> of <Battle_Sounds>: for what it flew into or came down
// on, and for what it is built of. Without a row nothing is made.
import assert from 'node:assert/strict';
import { ObjType, db } from '../public/js/gamedata.js';
import { collisionOf } from '../public/js/game/collmesh.js';
import { DeathSounds } from '../public/js/game/deathsounds.js';
import { FlightGround } from '../public/js/game/flightground.js';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { Renderer } from '../public/js/game/render.js';

for (const name of ['Splash', 'Thud', 'Clang', 'Crack', 'Crunch', 'Leaves', 'Hiss', 'Boom', 'Tin', 'Coral', 'Brick'])
  db.sfx.set(name.toUpperCase(), new ObjType('SFXEvent', name));
const [full, plain] = readGameModes(`<Game_Modes>
  <Game_Mode Name="A"><Direct_Control>Yes</Direct_Control><Battle_Sounds>
    <Unit_Death On="Water" Event="Nobody_Has_This Splash" Volume="50" />
    <Unit_Death On="Snow" Event="Crunch" />
    <Unit_Death On="Ground" Types="HEAVY_*" Event="Crack" />
    <Unit_Death On="Ground" Event="Thud" />
    <Unit_Death On="Ship Rock" Event="Clang" />
    <Unit_Death On="Building Thing" Event="Brick" />
    <Unit_Death On="Plant" Event="Leaves" />
    <Unit_Death On="Shield" Event="Hiss" />
    <Unit_Death On="Air" Event="Wrong" Game="NOWHERE" />
    <Unit_Death On="Air" Event="Boom" />
    <Unit_Death Types="DROID_*" Event="Tin" />
    <Unit_Death Types="DROID_CORAL CORAL_*" Event="Coral" Volume="30" />
  </Battle_Sounds></Game_Mode>
  <Game_Mode Name="B"><Direct_Control>Yes</Direct_Control><Battle_Sounds /></Game_Mode>
</Game_Modes>`);
assert.deepEqual(plain.battleSounds.deaths, []);

const heard = [],
  audio = { boostNext: 0, play: (name, x, y, language, z) => heard.push([name, audio.boostNext, z]) },
  sounds = new DeathSounds(full.battleSounds.deaths, audio),
  still = { x: 0, y: 0, z: 0 };
const craftIn = (world, type, x, y, z) => ({ world, type: { name: type }, isFighter: true, hitRadius: 8, x, y, z });
const lost = (craft, way = still, kindAt = undefined) => {
  heard.length = 0;
  sounds.lost(craft, way, kindAt);
  return heard.map(([name]) => name);
};

// ---- in space ----
const box = (x, player) => ({ x, y: 0, z: 0, heading: 0, scale: 1, hitRadius: 60, lookBox: [-50, -50, -50, 50, 50, 50], player }),
  space = { units: [box(0, { id: 1 }), box(1000, { id: -1 }), { ...box(2000, { id: 1 }), dead: true }] };
assert.deepEqual(lost(craftIn(space, 'WING', 500, 0, 0)), ['Boom'], 'shot down, and not the row for another game');
assert.deepEqual(lost(craftIn(space, 'WING', -60, 0, 0)), ['Clang'], 'at the hull of a ship');
assert.deepEqual(lost(craftIn(space, 'WING', 940, 0, 0)), ['Clang'], 'at a rock');
assert.deepEqual(lost(craftIn(space, 'WING', 1940, 0, 0)), ['Boom'], 'a ship that is gone counts no more');
assert.deepEqual(lost(craftIn(space, 'DROID_1', 500, 0, 0)), ['Boom', 'Tin'], 'what it is built of is heard as well');
assert.deepEqual(lost(craftIn(space, 'DROID_CORAL', 500, 0, 0)), ['Boom', 'Tin'], 'the first row that fits');
assert.deepEqual(lost(craftIn(space, 'CORAL_1', 500, 0, 9)), ['Boom', 'Coral']);
assert.deepEqual(heard, [
  ['Boom', 1, 9],
  ['Coral', 0.3, 9]
]);
assert.deepEqual(lost({ ...craftIn(space, 'CORVETTE', 500, 0, 0), isFighter: false }), [], 'a ship only by a row that names it');
assert.deepEqual(lost({ ...craftIn(space, 'DROID_1', 500, 0, 0), isFighter: false }), ['Tin']);

// what draws the loss of a craft tells them, also of one without a model
{
  const told = [],
    kindAt = () => 'water',
    craft = { type: new ObjType('SpaceUnit', 'WING'), obj: { visible: true }, isFighter: false, x: 0, y: 0, z: 0 },
    renderer = { deathSounds: { lost: (...what) => told.push(what) }, groundView: { kindAt }, clones: [] };
  Renderer.prototype.deathClone.call(renderer, craft, '', false, 1, 2, 3);
  assert.deepEqual(told, [[craft, { x: 1, y: 2, z: 3 }, kindAt]]);
}

// ---- over land ----
const SIZE = 201,
  side = (SIZE - 1) * 20,
  ground = new FlightGround({
    objects: [],
    playMin: [0, 0],
    playMax: [side, side],
    terrain: {
      size: SIZE,
      heights: Float32Array.from({ length: SIZE * SIZE }, (_, at) => (at % SIZE > 150 ? 0 : 20)),
      layerIndex: new Uint8Array(SIZE * SIZE),
      shade: new Uint8Array(SIZE * SIZE).fill(200),
      layers: [{ texture: 'grass' }]
    }
  }),
  land = { units: [], ground };
const corner = at => [at & 1 ? 30 : -30, at & 2 ? 30 : -30, at & 4 ? 200 : 0],
  faces = [0, 1, 3, 0, 3, 2, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 3, 7, 1, 7, 5],
  geometry = { nVerts: 8, vertices: { pos: Float32Array.from([...Array(8).keys()].flatMap(corner)) }, indices: Uint32Array.from(faces) },
  shape = collisionOf({ bones: [{ parent: -1 }], meshes: [{ name: 'Hull', collision: true, bone: 0, subs: [{ geometry }] }] });
for (const [name, y] of [
  ['Tower', 0],
  ['Prop_Tree_Large', 1000]
])
  ground.standing.putBuilding({ type: { name }, model: 'Box', state: 0, x: 0, y, heading: 0, scale: 1, shape });
ground.standing.setBuilding(
  { id: 7, type: { name: 'Factory' }, x: 0, y: -1000, z: 0, heading: 0, scale: 1, player: { id: 1 }, hitRadius: 60 },
  shape
);
const base = ground.surfaceAt(-500, 500),
  over = (x, y, high, type = 'WING') => craftIn(land, type, x, y, ground.surfaceAt(x, y) + high),
  of = kind => () => kind;
assert.deepEqual(lost(over(-500, 500, 300)), ['Boom']);
assert.deepEqual(lost(over(-500, 500, 4), still, of('dust')), ['Thud']);
assert.deepEqual(lost(over(-500, 500, 4), still, of('grit')), ['Thud'], 'stone is ground');
assert.deepEqual(lost(over(-500, 500, 4, 'HEAVY_1'), still, of('grass')), ['Crack']);
assert.deepEqual(lost(over(-500, 500, 4, 'HEAVY_1'), still, of('snow')), ['Crunch'], 'the row for snow comes first');
assert.deepEqual(lost(over(-500, 500, 4), still, of('water')), ['Splash']);
assert.deepEqual(heard[0].slice(0, 2), ['Splash', 0.5], 'the first event the game has');
assert.deepEqual(lost(over(-500, 500, 4), still, of('lava')), [], 'no row for it');
assert.deepEqual(lost(over(-500, 500, 4)), ['Thud'], 'before the land is drawn');
assert.deepEqual(lost(over(-36, 0, 100), { x: 200, y: 0, z: 0 }, of('dust')), ['Brick'], 'against a tower');
assert.deepEqual(lost(over(-36, -1000, 100), still), ['Brick'], 'against a building of the battle');
assert.deepEqual(lost(over(-36, 1000, 100), still), ['Leaves'], 'in a tree');
ground.domes = [{ x: -500, y: 500, z: base, radius: 200, isUp: true }];
assert.deepEqual(lost(over(-500, 500, 196)), ['Hiss']);
ground.domes = [];

// ---- one that falls ----
heard.length = 0;
sounds.down(craftIn(land, 'DROID_1', 0, 0, 900), { x: -500, y: 500, z: base }, { x: 50, y: 0, z: -80 }, of('snow'));
assert.deepEqual(heard, [['Crunch', 1, base]], 'where it comes down, and what it is built of only once');

// ---- no sound that exists, or no row ----
heard.length = 0;
new DeathSounds([], audio).lost(over(-500, 500, 4), still);
assert.equal(heard.length, 0);
console.log('death sounds ok');
