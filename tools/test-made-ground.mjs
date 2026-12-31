// A land map made for a battle in space (<Ground Made="Yes">) is flown over as its file has it: its heights, everything on
// it where it stands or hangs, and the places it has marked. Its shape is what craft and shots meet, on every page.
import assert from 'node:assert/strict';
import { db, ObjType } from '../public/js/gamedata.js';
import { FlightGround } from '../public/js/game/flightground.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { groundObject } from '../public/js/game/groundscript.js';
import { sceneryModels } from '../public/js/game/groundthings.js';
import { useMadeTypes } from '../public/js/game/madetypes.js';
import { readTypeCopies } from '../public/js/game/typecopies.js';

const near = (value, wanted, what) => assert(Math.abs(value - wanted) < 0.05, `${what}: ${value} is about ${wanted}`);

// ---- the file ----
const read = (attributes, shared = '') =>
  readGroundFile(`<Grounds ${shared}><Ground Map="MY_CITY" ${attributes} /></Grounds>`).grounds[0].numbers;
assert.deepEqual(read('Spread="1.5"', 'Cell="40"'), { spread: 1.5, cell: 40 }, 'other maps are as before');
assert.deepEqual(read('Made="No"'), {});
const short = read('Made="Yes"', 'Spread="2" Height="2" Cell="40" Ceiling="900"');
assert.deepEqual(
  short,
  { spread: 1, height: 1, cell: 20, ceiling: 900, isMade: true, isDrawn: true, notSolid: [] },
  'as large and as fine as its file'
);
assert.deepEqual(read('Made="Yes" Spread="3" Floor="-20" Cell="40" Drawn="No" Not_Solid="Lamp, Leaves"'), {
  spread: 1,
  height: 1,
  cell: 40,
  floor: -20,
  isMade: true,
  isDrawn: false,
  notSolid: ['Lamp', 'Leaves']
});

// ---- a small map ----
// a box, as a model has it
function box(name, [left, front, low], [right, back, high]) {
  const pos = [];
  for (const z of [low, high]) for (const y of [front, back]) for (const x of [left, right]) pos.push(x, y, z);
  const indices = [0, 1, 3, 0, 3, 2, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 3, 7, 1, 7, 5];
  return { name, bone: 0, subs: [{ geometry: { indices, vertices: { pos }, nVerts: 8 } }] };
}
const models = {
  'ROOF.ALO': { bones: [{ parent: -1 }], meshes: [box('Roof', [-100, -100, 0], [100, 100, 10])] },
  'LOW.ALO': { bones: [{ parent: -1 }], meshes: [box('Step', [-20, -20, 0], [20, 20, 3])] },
  'LAMP.ALO': { bones: [{ parent: -1 }], meshes: [box('Post', [-5, -5, 0], [5, 5, 60])] },
  'TALL.ALO': { bones: [{ parent: -1 }], meshes: [box('Trunk', [-5, -5, 0], [5, 5, 100]), box('Leaves', [-60, -60, 60], [60, 60, 100])] }
};
function typeOf(tag, name, model) {
  const type = new ObjType(tag, name);
  if (model) type.props.set('land_model_name', [model]);
  db.addType(type);
  return type;
}
const types = {
  roof: typeOf('Prop', 'My_Waterfall_Roof', 'ROOF.ALO'),
  low: typeOf('Prop', 'My_Step', 'LOW.ALO'),
  lamp: typeOf('Prop', 'My_Lamp', 'LAMP.ALO'),
  tall: typeOf('Prop', 'My_Tall', 'TALL.ALO'),
  gun: typeOf('Marker', 'My_Gun')
};
const SIZE = 151,
  DROP = 75; // the corner where the ground falls away
const thing = (type, pos, turn = 0, hint = '') => ({ type, pos, rot: [0, 0, turn], scale: 1, hint });
function mapOf() {
  const heights = new Float32Array(SIZE * SIZE);
  for (let row = 0; row < SIZE; row++)
    for (let column = 0; column < SIZE; column++) heights[row * SIZE + column] = column < DROP ? 100 : -400;
  const objects = [
    thing(types.roof, [1000, 1000, 400]),
    thing(types.low, [600, 600, 100]),
    thing(types.lamp, [600, 1200, 100]),
    thing(types.tall, [600, 1800, 100]),
    thing(types.gun, [2000, 1000, 50], 450),
    thing(types.lamp, [2400, 2400, -400], -90, 'Gate')
  ];
  return {
    objects,
    playMin: [500, 500],
    playMax: [2500, 2500],
    terrain: {
      size: SIZE,
      heights,
      layerIndex: new Uint8Array(SIZE * SIZE).fill(1),
      shade: new Uint8Array(SIZE * SIZE).fill(200),
      layers: [{ texture: 'a' }, { texture: 'b' }],
      water: null
    }
  };
}
const make = attributes => new FlightGround(mapOf(), read(attributes), name => models[name]),
  ground = make('Made="Yes" Floor="100" Not_Solid="Lamp Leaves"');

assert.deepEqual([ground.halfX, ground.halfY], [1000, 1000], 'the battle is the play area');
near(ground.heightAt(-500, 0), 0, 'the floor is height 0');
near(ground.heightAt(500, 0), -500, 'what lies deeper is as deep as on the map');
near(ground.heightAt(-20, 0), 0, 'the drop stays sheer');
near(ground.heightAt(0, 0), -500, 'within one step of the map');
near(ground.heightAt(-20000, 0), 0, 'the last heights go on past the edge');
near(ground.heightAt(20000, 9000), -500, 'on each side');
assert(
  ground.far.layers.every(layer => layer === 1),
  'with its own ground'
);
near(make('Made="Yes"').heightAt(-500, 0), 500, 'without a floor the middling height is 0');

// ---- what is on it ----
assert.deepEqual([...sceneryModels(mapOf(), read('Made="Yes"'))].sort(), Object.keys(models).sort(), 'nothing is left out by its name');
assert.equal(ground.things.length, 5, 'and nothing is added');
const roof = ground.things.find(({ type }) => type === types.roof);
assert.deepEqual([roof.x, roof.y, roof.z], [-500, -500, 300], 'it hangs where the map has it');
near(ground.hit(-500, -500, 500, -500, -500, 0), 0.38, 'a craft from above meets the roof');
near(ground.hit(-500, -500, 200, -500, -500, 400), 0.5, 'and one from below its underside');
assert.equal(ground.hit(-900, -500, 150, -100, -500, 150), -1, 'there is room under it');
near(ground.hit(-900, -900, 10, -900, -900, 0), 0.7, 'low things are solid too');
assert.equal(ground.hit(-950, -300, 30, -850, -300, 30), -1, 'a craft goes through what is not solid');
assert(ground.hit(-950, 300, 30, -850, 300, 30) > 0, 'a trunk is');
assert.equal(ground.hit(-930, 250, 80, -930, 350, 80), -1, 'its leaves are not');
const whole = make('Made="Yes" Floor="100"');
assert(whole.hit(-950, -300, 30, -850, -300, 30) > 0 && whole.hit(-930, 200, 80, -930, 350, 80) > 0, 'all of it without Not_Solid');
ground.makeLevel(-500, -500, 200, { height: 50 });
assert.deepEqual([ground.things.length, roof.z], [5, 300], 'a building that is placed moves nothing');
near(ground.heightAt(-500, -500), 50, 'but has level ground');

// ---- its markers ----
const scripts = {
    world: { ground, units: [], players: [] },
    game: {},
    at: value => value,
    pos: (x, y, z) => ({ x, y, z }),
    absent: () => () => undefined
  },
  { Get_Markers: markers } = groundObject(scripts);
assert.deepEqual(markers('my_gun'), [{ Name: 'My_Gun', Position: { x: 500, y: -500, z: -50 }, Facing: 90 }]);
assert.deepEqual(
  markers('Gate').map(({ Name, Facing }) => [Name, Facing]),
  [['My_Lamp', 270]],
  'by its hint'
);
assert.deepEqual(markers('Nothing'), []);
const usual = new FlightGround(mapOf(), {}, null),
  [place] = groundObject({ ...scripts, world: { ground: usual, units: [], players: [] } }).Get_Markers('My_Gun');
near(place.Position.x, 1000, 'on another map it lies where the ground was spread to');
near(place.Position.z, usual.surfaceAt(1000, -1000), 'and on the ground');

// ---- props of its own ----
const known = db.typesByCrc.size;
useMadeTypes(
  readTypeCopies(
    '<Type_Copies><Type_Copy Name="My_Bridge" Of="My_Step"><Land_Model_Name>BRIDGE.ALO</Land_Model_Name></Type_Copy></Type_Copies>'
  )
);
const bridge = [...db.typesByCrc.values()].at(-1);
assert.deepEqual(
  [bridge.name, bridge.tag, bridge.str('Land_Model_Name')],
  ['MY_BRIDGE', 'Prop', 'BRIDGE.ALO'],
  'a map file finds a copied type'
);
useMadeTypes([]);
assert.equal(db.typesByCrc.size, known, 'only while the mode is played');

// ---- the same on another page ----
const same = 'Made="Yes" Floor="100" Not_Solid="Lamp Leaves"',
  twin = new FlightGround(mapOf(), JSON.parse(JSON.stringify(read(same))), name => models[name]),
  first = make(same);
assert(twin.far.heights.every((height, at) => height === first.far.heights[at]));
assert.deepEqual(
  twin.things.map(({ matrix, isSolid }) => [...matrix, isSolid]),
  first.things.map(({ matrix, isSolid }) => [...matrix, isSolid])
);

// ---- open country round it ----
assert.equal(read('Made="Yes" Country="Yes"').hasCountry, true);
assert(!('hasCountry' in read('Made="Yes" Country="No"')) && !('hasCountry' in read('Country="Yes"')), 'only for a made map');
const { left, right, bottom, top } = first.mapEdges,
  within = make(same + ' Country="Yes"');
for (let x = left; x < right; x += 130)
  for (let y = bottom; y < top; y += 130) assert.equal(within.heightAt(x, y), first.heightAt(x, y), 'the map keeps its heights');
for (const y of [bottom, 0, top])
  assert(Math.abs(within.heightAt(left - 10, y) - within.heightAt(left, y)) < 20, 'and the country begins at them');
const around = Array.from({ length: 40 }, (_, turn) => within.heightAt(Math.cos(turn) * 9000, Math.sin(turn) * 9000));
assert(Math.max(...around) - Math.min(...around) > 100, 'it has hills');
assert.equal(first.far.layers.length, within.far.layers.length);
within.far.xs.forEach((x, column) =>
  within.far.ys.forEach((y, row) => {
    const at = row * within.far.columns + column;
    if (within.pastMap(x, y) <= 0)
      assert.deepEqual([within.far.layers[at], within.far.shades[at]], [first.far.layers[at], first.far.shades[at]], 'and its ground');
  })
);
assert.deepEqual(
  within.things.slice(0, 5).map(({ matrix }) => [...matrix]),
  first.things.map(({ matrix }) => [...matrix]),
  'what is on the map stays where it is'
);
assert(
  within.things.slice(5).every(({ x, y }) => within.pastMap(x, y) > 0),
  'and nothing is added to it'
);
const wooded = mapOf();
wooded.objects.push(thing(typeOf('Prop', 'My_Pine_Tree', 'TALL.ALO'), [700, 700, 100]));
const woods = new FlightGround(wooded, read(same + ' Country="Yes"'), name => models[name]).things.filter(
  ({ type }) => type.name === 'My_Pine_Tree'
);
assert(
  woods.length > 20 && woods.filter(({ x, y }) => within.pastMap(x, y) <= 0).length === 1,
  'the trees of the map grow in the country too'
);
const again = make(same + ' Country="Yes"');
assert(
  within.far.heights.every((height, at) => height === again.far.heights[at]),
  'the same on every page'
);

console.log('made ground ok');
