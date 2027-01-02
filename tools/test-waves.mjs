// The <Waves> of plain water under a battle over land, and its level (waves.js): off without the row, one height for the
// picture, for craft and for shots, the same on a page that hears of a change later, calm in the shallows.
import assert from 'node:assert/strict';
import { Matrix4, Scene, Texture, Vector2, Vector3, Vector4 } from 'three';
import { EngineWake, washBy } from '../public/js/game/enginewake.js';
import { BuildingSite } from '../public/js/game/groundbuildings.js';
import { FlightGround } from '../public/js/game/flightground.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { groundInFront } from '../public/js/game/groundhits.js';
import { waterMaterials, wavingMaterials } from '../public/js/game/groundmaterials.js';
import { groundObject } from '../public/js/game/groundscript.js';
import { Waves } from '../public/js/game/waves.js';
import { families } from '../public/js/gpu/programs.js';

const near = (value, wanted, room, what) => assert(Math.abs(value - wanted) <= room, `${what}: ${value} is about ${wanted}`);
const numbersOf = text => readGroundFile(`<Grounds><Ground Map="_LAND_A">${text}</Ground></Grounds>`).grounds[0].numbers;

// ---- the row ----
assert.deepEqual(numbersOf(''), {}, 'off without the row');
const SEA =
    '<Waves Solid="Yes" Foam="1" Wind="1"><Wave Height="30" Length="400" Direction="0" Speed="40" Sharpness="0.5" /><Wave Height="10" Length="240" Direction="90" /></Waves>',
  { waves: row } = numbersOf(SEA);
assert.equal(row.waves.length, 2);
assert.deepEqual([row.isSolid, row.calm, row.full], [true, 4, 40]);
near(row.waves[1].speed, 19.4, 0.1, 'a wave runs as fast as one of its length');
assert.equal(numbersOf(`<Waves>${'<Wave />'.repeat(9)}</Waves>`).waves.waves.length, 4, 'no more than four');
assert.equal(readGroundFile(`<Grounds>${SEA}<Ground Map="_LAND_A" /></Grounds>`).grounds[0].numbers.waves.waves.length, 2, 'for all maps');

// ---- the sea of a map: an island in the middle, deep water round it ----
const SIZE = 201;
function seaOf(numbers, mode = 1) {
  const heights = new Float32Array(SIZE * SIZE),
    side = (SIZE - 1) * 20;
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) heights[y * SIZE + x] = Math.max(-100, 150 - Math.hypot(x - 100, y - 100) * 8);
  const ground = new FlightGround(
    {
      objects: [],
      playMin: [0, 0],
      playMax: [side, side],
      terrain: {
        size: SIZE,
        heights,
        layerIndex: new Uint8Array(SIZE * SIZE),
        shade: new Uint8Array(SIZE * SIZE).fill(200),
        layers: [{ texture: 'grass' }],
        water: { mode, on: true, level: 0 }
      }
    },
    { floor: 0, ...numbers }
  );
  return ground;
}
// (grounds take a while to make, so each is used for more than one thing)
const plain = seaOf({}),
  sea = seaOf({ waves: row }),
  lava = seaOf({ waves: row }, 2),
  bare = (weather = null) => ({ grid: null, numbers: sea.numbers, water: 0, weather }),
  out = { x: 2500, y: 300 };
assert.equal(plain.waves, null);
assert.equal(sea.water, plain.water, 'the same level');
assert(sea.heightAt(out.x, out.y) < -100, 'deep water there');
let most = -Infinity,
  least = Infinity,
  sum = 0;
for (let time = 0; time < 100; time += 0.1) {
  sea.follow(time);
  const height = sea.surfaceAt(out.x, out.y);
  assert.equal(height, sea.waterAt(out.x, out.y));
  most = Math.max(most, height);
  least = Math.min(least, height);
  sum += height / 1000;
}
assert(most - least > 30 && most <= sea.waves.highest + 1e-6 && most > sea.waves.highest - 4, 'as high as its rows add up to');
near(sum, sea.water, 1.5, 'about the level of the map');
// (corners are 40 apart here, and a square is drawn as two flat triangles)
const risen = (x, y) => sea.surfaceAt(x, y);
near(
  risen(2570, 325),
  (risen(2560, 320) * 3) / 4 + (risen(2600, 320) * 1) / 8 + risen(2600, 360) / 8,
  1e-6,
  'on the very triangle that is drawn'
);
assert.equal(sea.surfaceAt(0, 0), plain.surfaceAt(0, 0), 'the land is as before');
const shore = Array.from({ length: 400 }, (_, i) => 500 + i).find(x => sea.heightAt(x, 0) < -1);
near(sea.surfaceAt(shore, 0), sea.water, 1, 'calm in the shallows');

// craft and shots meet the wave and not the level
sea.follow(3);
// how far the mirror has to reach goes by the steepest the water can be: never less, and hardly more, than one wave has
for (const power of [1, 1.9, 4]) {
  const waves = new Waves(bare(), { ...row, wind: 0, waves: [{ height: 10, length: 800, direction: 0, speed: 0, power }] });
  let most = 0;
  for (let x = 0; x < 800; x++) most = Math.max(most, Math.abs(waves.riseAt(x + 1, 0, 1000) - waves.riseAt(x, 0, 1000)));
  assert(waves.steepest >= most && waves.steepest < most * 1.01, `${waves.steepest} for ${most}`);
}
const crest = Array.from({ length: 400 }, (_, i) => ({ x: 2300 + i, y: 300 })).sort(
    (one, other) => sea.surfaceAt(other.x, other.y) - sea.surfaceAt(one.x, one.y)
  )[0],
  top = sea.surfaceAt(crest.x, crest.y),
  facing = { x: 0, y: 0, z: 1 };
assert(top > 12);
near(100 - 200 * sea.hit(crest.x, crest.y, 100, crest.x, crest.y, -100), top, 0.3, 'straight down onto a crest');
const along = sea.hit(crest.x - 150, crest.y, top - 4, crest.x + 150, crest.y, top - 4, facing);
assert(along > 0 && along < 0.5, 'flying low it meets the side of the wave');
assert(facing.x < -0.05, 'which faces it');
assert.equal(plain.hit(crest.x - 150, crest.y, top - 4, crest.x + 150, crest.y, top - 4), -1, 'over a flat sheet it would not');
assert(groundInFront(sea, -1, crest.x - 150, crest.y, top - 4, crest.x + 150, crest.y, top - 4) > 0, 'shots too');
near(sea.hit(crest.x, crest.y, -60, crest.x, crest.y, -80), 0, 0.01, 'one that is under it already');
assert(sea.clearHeightAt(out.x, out.y) >= sea.waves.highest + sea.numbers.clearance - 0.1, 'computer pilots keep above the highest wave');
assert.equal(
  sea.withoutWater(() => sea.hit(crest.x, crest.y, 100, crest.x, crest.y, -50)),
  -1
);

// computer pilots keep above a higher or lower sea, and the land is not measured again for it
const { paths } = sea;
sea.waves.setHeights(2, 10, 3);
assert(sea.clearHeightAt(out.x, out.y) >= sea.waves.highest + sea.numbers.clearance - 0.1, 'over those to come');
const high = sea.clearHeightAt(out.x, out.y);
sea.waves.setHeights(1, 10, 20);
assert.equal(sea.clearHeightAt(out.x, out.y), high, 'still over them while they go down');
sea.follow(31);
assert(sea.clearHeightAt(out.x, out.y) < high - 15, 'and lower again after it');
assert(paths && sea.paths === paths);

// nor do they keep clear of water that a script took away, where their heights were asked for before it
const drained = seaOf({}),
  depth = drained.heightAt(out.x, out.y),
  ownHighest = () => drained.highestUnder(out.x, out.y, 0, 100, 40);
assert(drained.clearHeightAt(out.x, out.y) >= drained.numbers.clearance && ownHighest() === 0);
drained.movingWater().setLevel(-200, 0, 0);
drained.follow(1);
near(drained.clearHeightAt(out.x, out.y), depth + drained.numbers.clearance, 1, 'over the ground that lies dry now');
near(ownHighest(), depth, 1, 'ships too');
assert.equal(drained.movingWater(), drained.waves, 'made once');
sea.waves.setHeights(1, 0, 3);

// only to look at
const seen = seaOf({ waves: { ...row, isSolid: false } });
seen.follow(3);
assert.equal(seen.surfaceAt(crest.x, crest.y), seen.water, 'without Solid nothing meets them');
near(seen.waves.drawnAt(crest.x, crest.y), top, 1e-6, 'but spray lies on them');
assert.equal(lava.waves, null, 'only plain water has waves');

// the wind of the battle
const windy = new Waves(bare({ wind: { strength: 1, gusts: 0.4, from: 0 } }), row);
near(windy.crest, sea.waves.crest * 1.8, 0.01, 'a steady wind raises them by the share the mod gives');

// ---- by script, and on another page ----
const world = { ground: sea, time: 10, units: [], players: [] },
  scripts = { world, game: {}, at: place => place, pos: (x, y, z) => ({ x, y, z }), absent: () => () => undefined, wrap: value => value },
  Ground = groundObject(scripts),
  other = seaOf({ waves: row }),
  late = new BuildingSite({ ground: other }, { isHost: false }),
  both = time => {
    world.time = time;
    sea.follow(time);
    other.follow(time);
  };
both(10);
Ground.Set_Waves(0, 20);
Ground.Set_Water_Level(40, 30);
both(18);
for (const act of sea.site.acts) late.act(...structuredClone(act));
both(18);
for (const time of [18, 25, 31, 50]) {
  both(time);
  assert.equal(other.water, sea.water);
  assert.equal(other.surfaceAt(out.x, out.y), sea.surfaceAt(out.x, out.y), 'the same on a page that came later');
}
assert.equal(Ground.Get_Water_Level(), 40);
assert.deepEqual(Ground.Get_Waves(), [0, 0]);
assert.equal(sea.surfaceAt(out.x, out.y), 40, 'a calm sea at its new level');
assert(sea.surfaceAt(shore, 0) === 40, 'over what was dry');
Ground.Set_Waves([5], 0);
assert.deepEqual(Ground.Get_Waves(), [5, 0], 'one wave alone');
world.ground = lava;
Ground.Set_Water_Level(25, 0);
assert.equal(lava.surfaceAt(out.x, out.y), 25, 'the level of lava can move too');

// ---- the picture ----
globalThis.GPUShaderStage ||= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
const known = families.length;
await import('../public/js/gpu/programs-ground.js');
const texture = new Texture(),
  color = () => new Vector3(0.1, 0.2, 0.3),
  looks = weather => ({
    mirror: new Matrix4(),
    glass: texture,
    bump: texture,
    own: texture,
    shore: new Vector2(0.1, 0.2),
    tint: color(),
    sheen: color(),
    body: color(),
    wave: new Vector4(150, 0, 0.05, 0),
    bend: 4,
    time: { value: 0 },
    foam: 1,
    weather
  }),
  familiesOf = material => families.slice(known).filter(family => family.match(material));
for (const weather of [null, new Vector2(0.5, 1)]) {
  const movers = { high: new Vector4(11, 12, 0, 0), phase: new Vector4(1, 2, 0, 0), rise: { value: 7 } },
    drawn = wavingMaterials(looks(weather), sea.waves, movers),
    still = waterMaterials(looks(weather));
  assert(
    !still.hides && drawn.hides.depthWrite && !drawn.hides.colorWrite && !drawn.top.depthWrite,
    'only a mark no one sees hides what is behind a wave'
  );
  for (const part of ['hides', 'bed', 'top']) {
    assert(!/wavesAt|rise/.test(still[part]?.vertexShader), 'water without waves is drawn as before');
    const [family, ...others] = familiesOf(drawn[part]),
      key = family.key(drawn[part], false),
      code = family.code(drawn[part], false),
      block = new Float32Array(64);
    assert.equal(others.length, 0);
    assert(key.includes('fn wavesAt'), 'other waves are another program');
    assert(code.includes('fn wavesAt') && drawn[part].vertexShader.includes('float wavesAt'));
    for (const name of code.match(/\bD\.\w+/g)) assert(new RegExp(`struct Draw \\{[^}]*\\b${name.slice(2)}:`).test(code), name);
    family.params(drawn[part], block, 0);
    for (const value of [11, 12, 7]) assert(block.includes(value), 'what moves them reaches WebGPU');
    for (const text of [code, drawn[part].vertexShader])
      assert.equal(
        /lace - (P\.)?cameraPosition\) \* 0\.004, 1\.0\)/.test(text),
        part === 'hides',
        'which lies a little farther from the eye'
      );
    const numbers = text => text.match(/wavesAt[^{]*\{ return ([^;]*);/)[1].match(/\d+\.\d+/g);
    assert.deepEqual(numbers(code), numbers(drawn[part].vertexShader), 'the same waves in both');
  }
}

// What a craft low over it throws up starts from the waves, not from the level of still water.
for (const isWaving of [true, false]) {
  const craft = { id: 1 },
    wake = new EngineWake(new Scene()),
    wash = { half: 3, mid: 0, back: 0, ...washBy(1) };
  if (isWaving) wake.heightAt = risen;
  for (let i = 0; i < 20; i++) {
    wake.follow(craft, { x: 2300 + i * 8, y: 300, z: -50 }, { heading: 0, speed: 200, high: 10, lean: 0, share: 1, wash, isOwn: true });
    wake.step(0.04);
  }
  assert(wake.count > 20);
  for (const places of wake.arrays.slice(0, 2))
    for (let i = 0; i < wake.count * 4; i += 4)
      near(places[i + 2], isWaving ? risen(places[i], places[i + 1]) : -50, 0.01, 'the foot of the spray');
}
console.log('waves ok');
