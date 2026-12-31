// Things that fly along the lanes of a land map (<Lane>, groundtraffic.js): what the file says, their way along the line by
// the battle's clock alone, and that craft and shots meet them where they are.
import assert from 'node:assert/strict';
import { FlightGround } from '../public/js/game/flightground.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { meetGround } from '../public/js/game/groundhits.js';
import { roundedLine } from '../public/js/game/groundline.js';
import { GroundTraffic } from '../public/js/game/groundtraffic.js';

// ---- the file ----
const read = lanes => readGroundFile(`<Grounds><Ground Map="A">${lanes}</Ground></Grounds>`).grounds[0].numbers;
assert.deepEqual(read(''), {}, 'a map without lanes is as before');
const LINE = '<Point>-3000, 0, 100</Point><Point>1000, 0, 100</Point><Point>1000, 3000, 400</Point>';
assert.deepEqual(
  read(`<Lane Models="Speeder">${LINE}</Lane>`).lanes,
  [
    {
      models: ['Speeder.ALO'],
      speed: 70,
      gap: 100,
      round: 0,
      isSolid: true,
      points: [
        [-3000, 0, 100],
        [1000, 0, 100],
        [1000, 3000, 400]
      ]
    }
  ],
  'the short row alone'
);
const { warn } = console,
  told = [];
console.warn = text => told.push(text);
assert.equal(
  read('<Lane Models="Speeder"><Point>0, 0, 0</Point><Point>1, 2</Point></Lane><Lane><Point>0,0,0</Point><Point>9,0,0</Point></Lane>')
    .lanes,
  undefined,
  'one without a line or a model is left out'
);
assert.match(told.join(), /<Lane> without Models/, 'and the log says so');
const HERE = '<Point>0, 0, 100</Point>';
for (const points of [HERE.repeat(2), HERE.repeat(5), `${HERE}<Point>0.001, 0, 100</Point>`, `${HERE}<Point>1e308, 1e308, -1e308</Point>`])
  assert.equal(
    read(`<Lane Models="Speeder">${points}</Lane>`).lanes,
    undefined,
    'nothing can fly along a line of no length or without an end'
  );
assert.equal(read(`<Lane Models="Speeder">${HERE}<Point>900, 0, 100</Point>${HERE}</Lane>`).lanes.length, 1, 'there and back is a lane');
console.warn = warn;
const { lanes } = read(`<Lane Models="Speeder.alo Truck" Speed="60" Gap="80" Round="300">${LINE}</Lane>`);
assert.deepEqual([lanes[0].models, lanes[0].speed, lanes[0].gap, lanes[0].round], [['Speeder.ALO', 'Truck.ALO'], 60, 80, 300]);

// ---- the line ----
const line = roundedLine(lanes[0].points, 300);
assert(line.length > 10 && line.every(([x, y]) => Math.hypot(x - 1000, y) > 80), 'the corner is cut');
assert.deepEqual(
  [line[0], line.at(-1)],
  [
    [-3000, 0, 100],
    [1000, 3000, 400]
  ]
);
assert.equal(roundedLine(lanes[0].points, 0).length, 3);

// ---- where they are ----
// a box, as a model has it
function boxOf(long, wide, high) {
  const pos = [];
  for (const z of [-high, high]) for (const y of [-long, long]) for (const x of [-wide, wide]) pos.push(x, y, z);
  const indices = [0, 1, 3, 0, 3, 2, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 3, 7, 1, 7, 5];
  return { bones: [{ parent: -1 }], meshes: [{ name: 'Hull', bone: 0, subs: [{ geometry: { indices, vertices: { pos }, nVerts: 8 } }] }] };
}
const models = { 'Speeder.ALO': boxOf(6, 3, 2), 'Truck.ALO': boxOf(13, 4, 3) },
  SIZE = 201,
  land = {
    objects: [],
    playMin: [0, 0],
    playMax: [4000, 4000],
    terrain: {
      size: SIZE,
      heights: new Float32Array(SIZE * SIZE),
      layerIndex: new Uint8Array(SIZE * SIZE),
      shade: new Uint8Array(SIZE * SIZE),
      layers: [{}],
      water: null
    }
  },
  make = numbers => new FlightGround(land, numbers, name => models[name]),
  ground = make({ lanes }),
  world = { time: 0 };
ground.traffic.world = world;
const [lane] = ground.traffic.lanes,
  placeAt = (thing, time) => ({ ...lane.placeOf(thing, time, {}) });
assert(Math.abs(lane.things.length - lane.long / 80) < 1.5, 'one for each gap');
const [thing] = lane.things.filter(({ at }) => at > 500 && at < 1500),
  now = placeAt(thing, 0),
  later = placeAt(thing, 10);
assert(Math.abs(later.x - now.x - 600) < 0.01 && later.y === now.y, 'as far as its speed takes it');
assert(
  lane.things.some(other => placeAt(other, 0).heading > 1.5 && placeAt(other, 0).pitch > 0.05),
  'on the way up they point up'
);
assert.deepEqual(
  placeAt(thing, 4321.5),
  placeAt(new GroundTraffic(JSON.parse(JSON.stringify(lanes)), () => null).lanes[0].things[lane.things.indexOf(thing)], 4321.5),
  'the same on every page'
);

// ---- what meets them ----
for (const time of [0, 33.3, 777]) {
  world.time = time;
  for (const other of lane.things) {
    const { x, y, z } = placeAt(other, time);
    assert(ground.hit(x, y, z + 40, x, y, z - 1) > 0.8, 'each is met where it is');
    assert(ground.near(x, y, z, 5));
  }
}
world.time = 0;
const { x, y, z } = placeAt(thing, 0),
  facing = { x: 0, y: 0, z: 0 },
  share = ground.hit(x, y - 50, z, x, y + 50, z, facing);
assert(share > 0.45 && share < 0.48 && facing.y < -0.99, 'on its near side');
world.time = 10;
assert.equal(ground.hit(x, y - 50, z + 14, x, y + 50, z + 14), -1, 'nothing over them');
world.time = 0;
const craft = { x, y, z, heading: Math.PI / 2, hitRadius: 8, visualRadius: 8 },
  met = meetGround(ground, craft, { x, y: y - 30, z }, { x, y: y - 2, z });
assert(met?.into > 0.9 && met.y < y - 3, 'a craft flies into one and is stopped');
const open = make({ lanes: [{ ...lanes[0], isSolid: false }] });
open.traffic.world = world;
assert.equal(open.hit(x, y - 50, z, x, y + 50, z), -1, 'and through one that is not solid');
assert.equal(make({}).traffic, null, 'no lanes, no traffic');

console.log('ground traffic ok');
