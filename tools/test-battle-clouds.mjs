// The clouds of a battle over land (<Clouds>, battleclouds.js): one short row is enough, a map and a weather can have their
// own, everyone has the same ones, and only with a rule do they make locks and missiles worse.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cloudsOver, cloudsUnder, hiddenShare, lockTimes, missileSight, readClouds, thicknessAt } from '../public/js/game/battleclouds.js';
import { GroundClouds } from '../public/js/game/groundclouds.js';
import { highMaterial, layMaterial, marchMaterial } from '../public/js/game/cloudmaterials.js';
import { BLOCK, blockPicture, cloudMap } from '../public/js/game/cloudshapes.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { highPicture } from '../public/js/game/highclouds.js';
import { keepInSight } from '../public/js/game/missilesights.js';
import { drawClouds, squarestCorner } from './cloud-sides.mjs';

// ---- the rows ----
const fileOf = text => readGroundFile(`<Grounds>${text}</Grounds>`).grounds;
assert.equal(fileOf('<Ground Map="A" />')[0].clouds, undefined, 'none without the row');
const [plain, own] = fileOf('<Clouds /><Ground Map="A" /><Ground Map="B"><Clouds Cover="0.1" Foot="900 500" Color="1 0.5 0" /></Ground>');
assert.equal(plain.clouds.kind, 'Heaps');
assert.deepEqual([plain.clouds.lockTime, plain.clouds.missileCone, plain.clouds.missileLooks], [1, 1, 0], 'only to be seen');
assert.deepEqual([own.clouds.cover, own.clouds.foot, own.clouds.color], [0.1, [500, 900], [1, 0.5, 0]], 'a map has its own');
const warned = [],
  attrs = { Kind: 'Balls', Cover: '7', Color: 'red', Foot: 'high', Softness: '-3' },
  odd = readClouds({ attrs }, text => warned.push(text));
assert.deepEqual(warned, ['Clouds: there is no kind Balls']);
{
  const { warn } = console,
    said = [];
  console.warn = text => said.push(text);
  fileOf('<Clouds Kind="Balls" /><Ground Map="A" /><Ground Map="B" />');
  console.warn = warn;
  assert.equal(said.length, 1, 'a file with many maps says it once');
}
assert.deepEqual(
  [odd.kind, odd.cover, odd.color, odd.foot, odd.softness],
  ['Heaps', 1, plain.clouds.color, plain.clouds.foot, 0.1],
  'a bad value falls back or is held'
);
assert.ok(readClouds({ attrs: { Foot: '3000' } }).top > 3000, 'they end above where they begin');

// ---- a row for none ----
{
  const map = readClouds({ attrs: {} }),
    none = readClouds({ attrs: { Cover: '0' } }),
    thin = readClouds({ attrs: { Cover: '0', High: '0.5' } });
  assert.equal(cloudsUnder({ clouds: none }, map), null, 'a clear day over a map with clouds');
  assert.equal(cloudsUnder(null, none), null);
  assert.equal(cloudsUnder(null, map), map);
  assert.equal(cloudsUnder({ clouds: thin }, map), thin, 'only the thin ones');
  const empty = cloudMap({ side: 64, cover: 0 }),
    over = cloudsOver(thin, { highest: 0, lowest: 0, halfX: 3000, halfY: 3000 }, { seed: 7 });
  assert.ok(
    empty.every((value, at) => at % 4 !== 0 || value === 0),
    'and nothing below them'
  );
  for (let x = -6000; x < 6000; x += 400) for (let z = 300; z < 2500; z += 200) assert.equal(thicknessAt(over, 0, x, x / 2, z), 0);
}

// ---- rows that make no sense ----
const ATTRIBUTES = [
    'Cover',
    'Foot',
    'Top',
    'Color',
    'Dark',
    'Softness',
    'Shadow',
    'Speed',
    'High',
    'Lock_Time',
    'Missile_Cone',
    'Missile_Looks'
  ],
  isSound = value =>
    typeof value === 'number'
      ? Number.isFinite(value)
      : !value || typeof value !== 'object' || ArrayBuffer.isView(value) || Object.values(value).every(isSound);
for (const wrong of ['', 'word', '-1e9', '1e9', '1e400', 'NaN', '-5 word', '1 2 3 4 5 6 7'])
  for (const Kind of ['Heaps', 'Ceiling', 'Banks', wrong]) {
    const row = readClouds({ attrs: { Kind, ...Object.fromEntries(ATTRIBUTES.map(name => [name, wrong])) } }, () => {}),
      clouds = cloudsOver(row, { highest: 300, lowest: -100, halfX: 5000, halfY: 5000 }, { seed: 7 }),
      battle = { time: 5, ground: { clouds } },
      asked = `${Kind} with "${wrong}"`;
    assert.ok(isSound(row) && isSound(clouds), asked);
    assert.ok(clouds.to > clouds.from && clouds.from > -2000 && clouds.to < 21000, `${asked}: from ${clouds.from} to ${clouds.to}`);
    for (const z of [-200, 0, 700, 1500, 10000]) {
      const thick = thicknessAt(clouds, 5, 100, 200, z);
      assert.ok(thick >= 0 && thick <= 1, `${asked}: ${thick} at ${z}`);
    }
    const times = lockTimes(battle, { x: 0, y: 0, z: 500 }, { x: 900, y: 10, z: 900 });
    assert.ok(times >= 1 && times <= 20 && isSound(missileSight(battle, 0.5, 1)), asked);
  }
assert.equal(fileOf('<Clouds Cover="0.1" /><Clouds Cover="0.9" /><Ground Map="A" />')[0].clouds.cover, 0.1, 'the first of two rows counts');
for (const seed of [undefined, 0, -3, 4294967295])
  assert.ok(isSound(cloudsOver(plain.clouds, { highest: 0, lowest: 0, halfX: 1, halfY: 1 }, { seed })), `seed ${seed}`);

// ---- which row counts ----
const rain = { name: 'Rain', sky: [0.4, 0.4, 0.4] },
  storm = { ...rain, clouds: readClouds({ attrs: { Kind: 'ceiling' } }) };
assert.equal(cloudsUnder({}, plain.clouds), plain.clouds);
assert.equal(cloudsUnder(rain, plain.clouds), null, 'a closed sky has no fair clouds');
assert.equal(cloudsUnder(storm, plain.clouds).kind, 'Ceiling');
assert.equal(cloudsUnder({}, null), null);

// ---- over a ground ----
const ground = { highest: 300, lowest: -100, halfX: 5000, halfY: 5000 },
  over = (row, seed = 7, land = 'Temperate') => cloudsOver(row, ground, { seed, land });
assert.equal(over(null), null);
assert.equal(over(plain.clouds).from, 560, 'above the highest ground');
assert.equal(over(readClouds({ attrs: { Kind: 'Banks' } })).from, -160, 'banks lie on the lowest');
assert.ok(over(plain.clouds, 7, 'Desert').cover < over(plain.clouds, 7, 'Swamp').cover, 'a desert has fewer');
assert.equal(over(own.clouds, 7, 'Desert').cover, 0.1, 'as the row says');
assert.notDeepEqual(over(plain.clouds, 7).start, over(plain.clouds, 8).start, 'another sky in another battle');

// ---- how thick they are at a place ----
const ruled = readClouds({ attrs: { Cover: '0.6', Lock_Time: '3', Missile_Cone: '0.5', Missile_Looks: '0.4' } }),
  sky = over(ruled),
  same = over(ruled),
  places = Array.from({ length: 4000 }, (_, i) => [((i * 7919) % 9000) - 4500, ((i * 104729) % 9000) - 4500, 560 + ((i * 31) % 2200)]),
  thickness = places.map(([x, y, z]) => thicknessAt(sky, 12, x, y, z));
assert.deepEqual(
  places.map(([x, y, z]) => thicknessAt(same, 12, x, y, z)),
  thickness,
  'the same on every page'
);
assert.ok(thickness.every(value => value >= 0 && value <= 1));
assert.ok(thickness.some(value => value > 0.9) && thickness.filter(value => !value).length > 2000, 'clouds, and open sky between them');
assert.equal(thicknessAt(sky, 12, 0, 0, 400), 0, 'free below');
assert.equal(thicknessAt(null, 12, 0, 0, 800), 0);
for (const [Kind, z] of [
  ['Ceiling', 1300],
  ['Banks', -50]
]) {
  const others = over(readClouds({ attrs: { Kind } }));
  assert.ok(
    places.some(([x, y]) => thicknessAt(others, 0, x, y, z) > 0.5),
    Kind
  );
}

// ---- what they do ----
const inside = places[thickness.indexOf(Math.max(...thickness))],
  at = ([x, y, z], side = 0) => ({ x: x + side, y, z }),
  world = { time: 12, ground: { clouds: sky } },
  [one, other] = [at(inside, -400), at(inside, 400)],
  hidden = hiddenShare(world, one, other);
assert.ok(hidden > 0.3 && hidden <= 1, `hidden: ${hidden}`);
assert.ok(Math.abs(hidden - hiddenShare(world, other, one)) < 1e-9, 'both ways the same');
assert.equal(hiddenShare(world, { ...one, z: 0 }, { ...other, z: 100 }), 0, 'below them nothing is hidden');
assert.equal(lockTimes(world, one, other), 1 + 2 * hidden);
for (const clouds of [null, over(plain.clouds)])
  assert.equal(lockTimes({ time: 12, ground: { clouds } }, one, other), 1, 'as ever without a rule');
assert.equal(lockTimes({ time: 12 }, one, other), 1, 'and in space');
const wide = Math.cos(Math.PI / 3);
assert.deepEqual(missileSight(world, wide, 0), { least: wide, every: 0 });
assert.ok(Math.abs(Math.acos(missileSight(world, wide, 1).least) - Math.PI / 6) < 1e-9, 'half the cone when all is hidden');

const target = { ...other },
  shot = { ...one, vx: 400, vy: 0, vz: 0, speed: 400, scan: 0, target, sight: { least: wide, looksAt: 0, seesAgainAt: 0, seen: null } };
keepInSight(world, shot);
assert.deepEqual(shot.sight.seen, { x: other.x, y: other.y, z: other.z }, 'it flies for where its target was');
assert.ok(shot.sight.seesAgainAt > world.time && shot.sight.seesAgainAt <= world.time + 0.4);
target.x = one.x - 500;
keepInSight(world, shot);
assert.equal(shot.target, target, 'and has not looked again yet');
world.time += 0.5;
keepInSight(world, shot);
assert.deepEqual([shot.target, shot.sight.seen], [null, null], 'then it has lost it');

// ---- their pictures repeat without a seam ----
const SIDE = 128,
  jumps = (data, part) => {
    const value = (x, y) => data[(y * SIDE + x) * 4 + part],
      rows = Array.from({ length: SIDE }, (_, row) => row);
    return [
      Math.max(...rows.map(row => Math.abs(value(0, row) - value(SIDE - 1, row)))),
      Math.max(...rows.flatMap(row => [20, 63, 100].map(x => Math.abs(value(x, row) - value(x + 1, row)))))
    ];
  };
for (const [name, data, part] of [
  ['map', cloudMap({ side: SIDE }), 0],
  ['fields', cloudMap({ side: SIDE, isAlone: false }), 3],
  ['streaks', highPicture({ side: SIDE }), 0],
  ['veil', highPicture({ side: SIDE }), 2]
]) {
  const [seam, within] = jumps(data, part);
  assert.ok(seam <= within * 2 + 24, `${name}: ${seam} at the seam, ${within} within`);
}
{
  // beside a cloud, as far as its heaps are pushed out, the heights have no steps: a heap would end at an upright cut
  const side = 1024,
    data = cloudMap({ side, cover: 0.5 });
  let steep = 0,
    looked = 0;
  for (let at = 0; at < side * (side - 1); at++) {
    const off = (data[at * 4 + 3] / 255) * 2000;
    if (off < 150 || off > 350 || at % side === side - 1) continue;
    looked++;
    if (Math.abs(data[at * 4 + 1] - data[(at + 1) * 4 + 1]) > 10 || Math.abs(data[at * 4 + 1] - data[(at + side) * 4 + 1]) > 10) steep++;
  }
  assert.ok(looked > 50000 && steep < looked / 1000, `${steep} steps in ${looked}`);
}
const block = blockPicture(),
  cell = BLOCK.wide / BLOCK.across,
  dot = (slice, x, y, part) =>
    block[((Math.floor(slice / BLOCK.across) * cell + y) * BLOCK.wide + (slice % BLOCK.across) * cell + x) * 4 + part];
for (let slice = 0; slice < BLOCK.side; slice += 7) {
  assert.equal(dot(slice, 0, 9, 0), dot(slice, BLOCK.side, 9, 0), 'a slice has the dots of its other side round it');
  assert.equal(dot(slice, 9, 9, 2), dot((slice + 1) % BLOCK.side, 9, 9, 0), 'and knows the next one');
}

// ---- they come and go with the battle ----
const inScene = new Set(),
  scene = {
    add(mesh) {
      inScene.add(mesh);
      mesh.removeFromParent = () => inScene.delete(mesh);
    }
  },
  renderer = { scene, gpu: null, camera: { position: { x: 0, y: 0 } } };
for (let round = 0; round < 5; round++) {
  // (the thin ones take longest to make)
  const drawn = new GroundClouds(renderer, round ? { ...sky, high: 0 } : sky),
    loading = drawn.load();
  if (round % 2) drawn.dispose(); // (left while they are made)
  await loading;
  assert.equal(inScene.size, [2, 0, 1, 0, 1][round]);
  drawn.dispose();
  assert.equal(inScene.size, 0, 'nothing of them stays');
}
{
  const { warn } = console,
    said = [];
  console.warn = text => said.push(text);
  globalThis.Worker = class {
    postMessage() {
      this.onerror({ message: 'no worker' });
    }
    terminate() {}
  };
  const drawn = await new GroundClouds(renderer, sky).load();
  delete globalThis.Worker;
  console.warn = warn;
  assert.match(said.join(), /^Clouds: /, 'a failure names the row');
  assert.equal(said.length, 1);
  assert.equal(inScene.size, 0);
  drawn.step(3, 1, null);
  drawn.draw(null); // (would fail if anything was drawn)
}
{
  // left while they are made, or one of them failed: nobody goes on working at the others
  const atWork = new Set();
  let failing = null;
  globalThis.Worker = class {
    postMessage({ name }) {
      atWork.add(this);
      if (name === failing) queueMicrotask(() => this.onerror({ message: 'no picture' }));
    }
    terminate() {
      atWork.delete(this);
    }
  };
  const drawn = new GroundClouds(renderer, sky),
    loading = drawn.load();
  assert.equal(atWork.size, 3);
  drawn.dispose();
  assert.equal(atWork.size, 0, 'a battle that is left takes its workers with it');
  await loading;
  assert.equal(inScene.size, 0);
  const { warn } = console;
  console.warn = () => {};
  failing = 'map';
  await new GroundClouds(renderer, sky).load();
  console.warn = warn;
  delete globalThis.Worker;
  assert.equal(atWork.size, 0, 'nor does one whose clouds failed');
}

// ---- both renderers draw the same ones ----
const text = file => readFileSync(new URL('../public/js/' + file, import.meta.url), 'utf8'),
  [plainShader, twin] = ['game/cloudmaterials.js', 'gpu/programs-clouds.js'].map(text),
  numbers = (source, from, to) =>
    (
      source
        .split(from)[1]
        .split(to)[0]
        .replace(/\/\/.*$/gm, '')
        .replace(/\b[a-zA-Z_]\w*/g, ' ')
        .match(/\d+(?:\.\d+)?/g) || []
    )
      .map(Number)
      .filter(Boolean)
      .sort((a, b) => a - b);
assert.deepEqual(
  numbers(plainShader, 'float cloudAt(', 'float farness('),
  numbers(twin, 'fn cloudAt(', 'fn farness('),
  'the numbers of the shader and its twin'
);
// ---- no cloud stands like a box, an upright side on a flat foot ----
{
  const block = { ...BLOCK, data: blockPicture() },
    map = cloudMap({ side: 1024, cover: 0.4 }),
    { from, feet, flattest, tallest } = over(plain.clouds),
    heights = [from, feet, flattest, tallest],
    // (what each shader does about it, read from its text)
    numberIn = (source, pattern) => Number(pattern.exec(source)?.[1] || 0),
    [shape, twinShape] = [plainShader, twin].map(source => ({
      isHome: /above \+= \(here\.g - home\.g\) \* own\.y; tall = own\.z \+ home\.b \* own\.w/.test(source),
      lift: numberIn(source, /above -= ([\d.]+) \* min\(tall, 900\.0\) \* \(1\.0 - smoothstep\(0\.1, 0\.9, much\)\)/),
      narrow: numberIn(source, /reach = most \* \([\d.]+ \+ ([\d.]+) \* smoothstep\(0\.0, 0\.45, above \/ tall\)\)/)
    }));
  assert.deepEqual(shape, twinShape, 'both shaders shape the foot alike');
  for (const [x, y, way, top, left] of [
    [18000, 14000, 0.2, 330, 860],
    [19000, 4000, 1.1, 400, 1010]
  ]) {
    const view = { eye: [x, y, 1200], way, rows: [top, top + 120], columns: [left, left + 160] },
      squareOf = how => squarestCorner(drawClouds(block, map, { heights, ...how }, view, 1720), 32);
    assert.ok(squareOf({ isHome: false, lift: 0, narrow: 0 }) > 0.7, 'the box is found');
    const square = squareOf(shape);
    assert.ok(square < 0.65, `a cloud seen from ${x}, ${y} stands like a box: ${square.toFixed(2)}`);
  }
}
// (WebGL does not multiply a float by a whole number)
for (const material of [marchMaterial({}), layMaterial({}), highMaterial({})])
  assert.doesNotMatch(material.fragmentShader, /[*/] \d+(?![\d.e])/, `${material.name} would not run in WebGL`);
for (const name of ['cloudMarch', 'cloudEven', 'cloudLay', 'cloudHigh'])
  assert.ok(plainShader.includes(`'${name}'`) && twin.includes(`named('${name}')`), name);
console.log('battle clouds ok');
