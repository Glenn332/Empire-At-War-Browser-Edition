// <Country> and <Region> outside a land map (groundcountry.js, groundbeyond.js, groundthings.js): chooses the kinds of
// land, shares, growth, clearings, props, textures and far mountains past a map; off without the tag.
import assert from 'node:assert/strict';
import { db, ObjType } from '../public/js/gamedata.js';
import { FlightGround } from '../public/js/game/flightground.js';
import { readCountry } from '../public/js/game/groundcountry.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { sceneryModels } from '../public/js/game/groundthings.js';
import { parseXML } from '../public/js/xml.js';

// ---- XML reading ----
const groundOf = xml => readGroundFile(`<Grounds>${xml}</Grounds>`).grounds[0].numbers;

assert.equal(groundOf('<Ground Map="MY_MAP" />').country, undefined, 'off without the tag on an ordinary map');
assert.equal(groundOf('<Ground Map="MY_MAP" Made="Yes" />').hasCountry, undefined, 'off without the tag on a made map');
assert.deepEqual(
  [
    groundOf('<Ground Map="MY_MAP" Made="Yes" Country="Yes" />').hasCountry,
    groundOf('<Ground Map="MY_MAP" Made="Yes" Country="Yes" />').country
  ],
  [true, undefined],
  'Country="Yes" keeps working without <Country>'
);

const shortRow = groundOf('<Ground Map="MY_MAP"><Country><Region Land="Wood" /></Country></Ground>').country;
assert.deepEqual(
  shortRow,
  {
    mountains: true,
    regions: [{ land: 'wood', share: 1, trees: null, rocks: null, plants: null, clearings: null, things: [], layers: [] }]
  },
  'one short row works with defaults'
);

const madeWithCountry = groundOf(
  '<Ground Map="MY_MAP" Made="Yes"><Country><Region Land="Wood" Trees="1" Clearings="0" /></Country></Ground>'
);
assert.equal(madeWithCountry.hasCountry, true, '<Country> turns on country for a made map');
assert.equal(madeWithCountry.country.regions[0].trees, 1);
assert.equal(madeWithCountry.country.regions[0].clearings, 0);

// bad values warn and fall back or skip without throwing
const warnings = [];
const parsed = readCountry(
  parseXML(
    `<Country Mountains="Tall">
      <Region Land="Swamp" />
      <Region />
      <Region Land="Wood" Share="-3" Trees="5" Rocks="-1" Plants="abc" Clearings="2" Things="My_Tree, My_Fern" Layers="My_Moss" />
    </Country>`
  ).child('Country'),
  text => warnings.push(text)
);
assert.equal(parsed.mountains, true, 'bad Mountains falls back to Yes');
assert.equal(parsed.regions.length, 1, 'unknown or missing Land rows are skipped');
assert.deepEqual(
  parsed.regions[0],
  {
    land: 'wood',
    share: 1,
    trees: 1,
    rocks: 0,
    plants: null,
    clearings: 1,
    things: ['MY_TREE', 'MY_FERN'],
    layers: ['MY_MOSS']
  },
  'numbers are clamped and bad values fall back'
);
assert(warnings.length >= 5, 'bad values produce warnings');

// ---- helper map and models ----
const boxModel = () => ({
  bones: [{ name: 'Root', parent: -1 }],
  meshes: [
    {
      name: 'Body',
      bone: 0,
      subs: [
        {
          geometry: {
            indices: [0, 1, 3, 0, 3, 2, 4, 5, 7, 4, 7, 6],
            vertices: { pos: [-5, -5, 0, 5, -5, 0, -5, 5, 0, 5, 5, 0, -5, -5, 20, 5, -5, 20, -5, 5, 20, 5, 5, 20] },
            nVerts: 8
          }
        }
      ]
    }
  ]
});

function addProp(name, model) {
  const type = new ObjType('Prop', name);
  type.props.set('land_model_name', [model]);
  db.addType(type);
  return type;
}

const pineTree = addProp('Test_Pine_Tree', 'PINE_TREE.ALO'),
  oakTree = addProp('Test_Oak_Tree', 'OAK_TREE.ALO'),
  fernPlant = addProp('Test_Fern_Plant', 'FERN.ALO'),
  graniteRock = addProp('Test_Granite_Rock', 'ROCK.ALO'),
  extraTree = addProp('Test_Extra_Tree', 'EXTRA_TREE.ALO');

const SIZE = 41;
function makeMap({ withWater = false } = {}) {
  const heights = new Float32Array(SIZE * SIZE).fill(10),
    layerIndex = new Uint8Array(SIZE * SIZE),
    shade = new Uint8Array(SIZE * SIZE).fill(200);
  // paint a small corner with layer 1 (moss) and layer 2 (sand)
  for (let row = 0; row < 10; row++)
    for (let col = 0; col < 10; col++) {
      layerIndex[row * SIZE + col] = 1;
      layerIndex[row * SIZE + (SIZE - 1 - col)] = 2;
    }
  if (withWater) for (let row = 15; row < 25; row++) for (let col = 15; col < 25; col++) heights[row * SIZE + col] = -20;
  const objects = [];
  for (let i = 0; i < 4; i++) {
    objects.push({ type: pineTree, pos: [200 + i * 80, 300, 10], rot: [0, 0, 0], scale: 1, hint: '' });
    objects.push({ type: oakTree, pos: [200 + i * 80, 420, 10], rot: [0, 0, 0], scale: 1, hint: '' });
    objects.push({ type: fernPlant, pos: [220 + i * 80, 360, 10], rot: [0, 0, 0], scale: 1, hint: '' });
    objects.push({ type: graniteRock, pos: [240 + i * 80, 480, 10], rot: [0, 0, 0], scale: 1, hint: '' });
  }
  return {
    objects,
    playMin: [100, 100],
    playMax: [700, 700],
    terrain: {
      size: SIZE,
      heights,
      layerIndex,
      shade,
      layers: [
        { texture: 'my_grass.tga', tile: 200 },
        { texture: 'my_moss.tga', tile: 200 },
        { texture: 'my_sand.tga', tile: 200 }
      ],
      water: withWater ? { mode: 1, level: 0, on: true } : null
    }
  };
}

const model = boxModel();
const makeGround = (numbers, opts) =>
  new FlightGround(makeMap(opts), { spread: 1, height: 1, cell: 40, margin: 1200, reach: 14000, ...numbers }, () => model);

// ---- forest all round, no clearings, no lakes ----
const forestCountry = groundOf('<Ground Map="MY_MAP"><Country><Region Land="Wood" Trees="1" Clearings="0" /></Country></Ground>');
const forest = makeGround(forestCountry, { withWater: true });
assert.equal(forest.beyond.lakes.length, 0, 'great lakes are not added when Lake is not listed');
for (let col = -3; col <= 3; col++)
  for (let row = -3; row <= 3; row++) assert.equal(forest.beyond.regionOf(col, row).kind, 'wood', 'every region is wood');

const openWood = makeGround(groundOf('<Ground Map="MY_MAP"><Country><Region Land="Wood" Trees="1" Clearings="1" /></Country></Ground>'));
const forestBeyondTrees = forest.things.filter(thing => (!thing.isKept && thing.type === pineTree) || thing.type === oakTree).length;
const openBeyondTrees = openWood.things.filter(thing => (!thing.isKept && thing.type === pineTree) || thing.type === oakTree).length;
assert(
  forestBeyondTrees > openBeyondTrees * 2,
  `Clearings="0" (${forestBeyondTrees}) sows far more trees than Clearings="1" (${openBeyondTrees})`
);

// ---- multi-region Share and determinism ----
const mixedCountry = groundOf(
  `<Ground Map="MY_MAP">
    <Country>
      <Region Land="Wood" Share="3" />
      <Region Land="Ridge" Share="1" />
    </Country>
  </Ground>`
);
const mixedA = makeGround(mixedCountry),
  mixedB = makeGround(mixedCountry);
let woodCount = 0,
  ridgeCount = 0;
for (let col = -5; col <= 5; col++)
  for (let row = -5; row <= 5; row++) {
    const kindA = mixedA.beyond.regionOf(col, row).kind,
      kindB = mixedB.beyond.regionOf(col, row).kind;
    assert.equal(kindA, kindB, 'regions are deterministic');
    assert(kindA === 'wood' || kindA === 'ridge', `only listed regions are used, got ${kindA}`);
    if (kindA === 'wood') woodCount++;
    else ridgeCount++;
  }
assert(woodCount > ridgeCount * 1.5, `Share="3" vs "1" gives more wood (${woodCount}) than ridge (${ridgeCount})`);

// ---- Mountains="No" ----
const noMountains = makeGround(groundOf('<Ground Map="MY_MAP"><Country Mountains="No"><Region Land="Plain" /></Country></Ground>'));
for (let turn = 0; turn < 12; turn++) {
  const angle = (turn * Math.PI) / 6;
  assert.equal(
    noMountains.beyond.mountainsToward(Math.cos(angle) * 10000, Math.sin(angle) * 10000),
    0,
    'Mountains="No" removes far mountains'
  );
}

// ---- Things and Layers ----
const customCountry = groundOf(
  `<Ground Map="MY_MAP" Made="Yes">
    <Country>
      <Region Land="Wood" Trees="1" Clearings="0" Things="Test_Extra_Tree" Layers="My_Moss" />
    </Country>
  </Ground>`
);
const modelsToLoad = sceneryModels(makeMap(), customCountry);
assert(modelsToLoad.has('EXTRA_TREE.ALO'), 'sceneryModels includes prop types named in Things');

const custom = makeGround(customCountry);
const outside = custom.things.filter(thing => custom.isBeyond(thing.x, thing.y));
assert(outside.length > 0, 'Things from outside the map are sown');
assert(
  outside.every(thing => thing.type === extraTree),
  'only the named Things stand in that region'
);

const mossIds = new Set(custom.beyond.patches.get(1) || [1]);
for (const [x, y] of [
  [3000, 0],
  [-3000, 2000],
  [0, -3500]
]) {
  const layer = custom.beyond.layerIn(custom.beyond.regionAt(x, y), x, y);
  assert(mossIds.has(layer), `Layers="My_Moss" paints the region with moss (got layer ${layer})`);
}

// ---- lakes and rivers need water, and end some way past the battle ----
const wetCountry = groundOf('<Ground Map="MY_MAP"><Country><Region Land="Lake" /><Region Land="River" /></Country></Ground>'),
  warn = console.warn,
  said = [];
console.warn = text => said.push(text);
const dryMap = makeGround(wetCountry),
  wetMap = makeGround(wetCountry, { withWater: true });
console.warn = warn;
assert.equal(said.length, 1, 'only the map without water warns');
assert.equal(dryMap.beyond.regionSpecs, null, 'a map without water keeps its own country');
let farWet = 0;
for (let col = -5; col <= 5; col++)
  for (let row = -5; row <= 5; row++) {
    assert(!['lake', 'river'].includes(dryMap.beyond.regionOf(col, row).kind), 'no dry lake basins');
    if (Math.max(Math.abs(col), Math.abs(row)) === 5 && ['lake', 'river'].includes(wetMap.beyond.regionOf(col, row).kind)) farWet++;
  }
assert.equal(farWet, 0, 'far regions are plain land where there is no water any more');

// ---- unchanged without <Country> ----
const plainA = makeGround({}),
  plainB = makeGround({});
assert.equal(plainA.beyond.heightAt(3200, 1800), plainB.beyond.heightAt(3200, 1800), 'ordinary map without <Country> is deterministic');
assert.equal(plainA.beyond.country, null, 'country is null without the tag');

console.log('ground country ok');
