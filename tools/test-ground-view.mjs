// What is drawn and heard of the ground of a battle over land (groundview.js): the drawn ground is the one craft meet,
// water lies where the ground is under it, far shapes are simpler, plants, dust and weather go by the map, the camera
// stays out of hills, the fight below is the same on every page, and WebGPU knows every material.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BoxGeometry, BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, Group, OrthographicCamera, PerspectiveCamera, Scene, Texture, Vector3 } from 'three';
import { isOnGround } from '../public/js/game/groundhits.js';
import { World } from '../public/js/game/sim.js';
import { FlightGround } from '../public/js/game/flightground.js';
import { GroundAir } from '../public/js/game/groundair.js';
import { GroundCamera } from '../public/js/game/groundcamera.js';
import { EngineWash } from '../public/js/game/enginewash.js';
import { LowDust } from '../public/js/game/lowdust.js';
import { GroundDust, groundKind } from '../public/js/game/grounddust.js';
import { FALL, fallOn, GroundFalls } from '../public/js/game/groundfalls.js';
import { chancesFrom, findPlaces, isLevel } from '../public/js/game/groundfight.js';
import { daylightAround, GroundSky } from '../public/js/game/groundlight.js';
import { readDepths, setDepths } from '../public/js/game/grounddepths.js';
import { readGroundLook } from '../public/js/game/groundlook.js';
import { GroundView } from '../public/js/game/groundview.js';
import { airMaterial, blotMaterial, domeMaterial, grassMaterial, puffMaterial, waterMaterials } from '../public/js/game/groundmaterials.js';
import { largestPieces, seenFrom, simplerIndex } from '../public/js/game/groundprops.js';
import { GroundShadows } from '../public/js/game/groundshadows.js';
import { weatherAt } from '../public/js/game/groundtimes.js';
import { waterPieces } from '../public/js/game/groundwater.js';
import { skyMaterial } from '../public/js/game/terrain.js';
import { lighting } from '../public/js/model.js';
import { families } from '../public/js/gpu/programs.js';
import { parseXML } from '../public/js/xml.js';

const SIZE = 101,
  close = (one, other, room = 1e-3) => assert(Math.abs(one - other) <= room, `${one} is ${other}`);

function landOf(heightAt, water = null, numbers = {}) {
  const heights = new Float32Array(SIZE * SIZE),
    side = (SIZE - 1) * 20;
  for (let row = 0; row < SIZE; row++) for (let column = 0; column < SIZE; column++) heights[row * SIZE + column] = heightAt(column * 20, row * 20);
  return new FlightGround({ objects: [], playMin: [0, 0], playMax: [side, side], terrain: { size: SIZE, heights, layerIndex: new Uint8Array(SIZE * SIZE), layers: [{ texture: 'w_grass00.tga' }], water } }, numbers);
}

// ---- the file of a mod ----
const plain = readGroundLook(null);
assert.deepEqual(plain.haze, [2500, 19000]);
const read = readGroundLook(parseXML('<Ground_Look Haze="900, 7000" Sun="1.1" Water_Setting="Sea"><Low_Flight Over="snow" Event="Howl" Volume="0.5"/><Low_Flight Over="Cheese" Event="No"/><Shield Unit="Dome" Color="1, 0, 0"/></Ground_Look>').child('Ground_Look'));
assert.deepEqual(read.haze, [900, 7000]);
assert.equal(read.sun, 1.1);
assert.equal(read.waterSetting, 'Sea');
assert.deepEqual(read.lowFlight, { Snow: { event: 'Howl', volume: 0.5 } });
assert.deepEqual([read.shieldUnit, read.shieldColor], ['Dome', [1, 0, 0]]);
assert.deepEqual(readGroundLook(parseXML('<Ground_Look Haze="9000, 700"/>').child('Ground_Look')).haze, plain.haze, 'haze that ends before it begins is left out');

assert.equal(plain.air, null);
assert.deepEqual(readGroundLook(parseXML('<Ground_Look><Air Haze="0.5" Streaks="90"/></Ground_Look>').child('Ground_Look')).air, {
  haze: 0.5,
  streaks: 4
});

// ---- ground made to be flown over low ----
const detailOf = text => readGroundLook(parseXML(`<Ground_Look>${text}</Ground_Look>`).child('Ground_Look')).detail;
assert.equal(plain.detail, null);
assert.deepEqual(
  [detailOf('<Ground_Detail />'), detailOf('<Ground_Detail Close="9" Contrast="0.1" />')],
  [
    { close: 1, contrast: 1.2 },
    { close: 2, contrast: 1 }
  ]
);

// ---- haze and shade by height ----
{
  const depthsOf = text => readGroundLook(parseXML(`<Ground_Look>${text}</Ground_Look>`).child('Ground_Look')).depths,
    said = [],
    deep = depthsOf('<Depths From="0" To="-600" Haze="0.05 0.14 0.16" Shade="0.1 0.22 0.25"/>');
  assert.equal(plain.depths, null);
  assert.deepEqual(deep, { from: 0, to: -600, haze: [0.05, 0.14, 0.16], shade: [0.1, 0.22, 0.25] });
  assert.equal(depthsOf('<Depths From="0" To="-600" Haze="1 1 1"/>').shade, null, 'one of the two is enough');
  for (const wrong of ['From="-600" To="0" Haze="1 1 1"', 'From="0" To="-600"', 'To="-600" Haze="1 1 1"', 'From="0" To="-600" Haze="blue"'])
    assert.equal(
      readDepths(parseXML(`<Depths ${wrong}/>`).child('Depths'), text => said.push(text)),
      null,
      wrong
    );
  assert.equal(said.length, 4);
  setDepths(lighting, deep);
  const { x: from, y: share } = lighting.depths.value;
  assert.deepEqual(
    [50, 0, -300, -600, -900].map(z => Math.min(1, Math.max(0, (from - z) * share))),
    [0, 0, 0.5, 1, 1]
  );
  assert.deepEqual([lighting.deepHaze.value.w, lighting.deepShade.value.w], [1, 1]);
  setDepths(lighting, null);
  assert.deepEqual([lighting.depths.value.y, lighting.deepHaze.value.w, lighting.deepShade.value.w], [0, 0, 0], 'as before without it');
}

// ---- the air ----
{
  const land = landOf(() => 0),
    air = new GroundAir(land, { haze: 1, streaks: 1 }, [1, 1, 1]),
    craft = { speed: 200, maxSpeed: 200, heading: 0, pitch: 0 },
    eye = { x: 0, y: 0, z: 600 },
    centers = () => Array.from({ length: air.count }, (_, i) => [...air.attributes[0].array.slice(i * 4, i * 4 + 4)]);
  air.step(craft, false, eye);
  const before = centers();
  assert(before.length > 20);
  for (const [x, y, z] of before) assert(x / Math.hypot(x, y, z - 600) < 0.99, 'nothing lies over the way ahead');
  const slow = air.count;
  air.step(craft, false, { ...eye, x: 5 });
  const kept = centers().filter(([x, y]) => before.some(one => Math.abs(one[0] - x) < 0.01 && Math.abs(one[1] - y) < 0.01));
  assert(kept.length > air.count * 0.8, 'it stands still while the craft moves');
  air.step({ ...craft, speed: 20 }, false, eye);
  assert(air.count < slow, 'no streaks for a slow craft');
  air.step(craft, true, { ...eye, z: 1 });
  for (const [x, y, z] of centers()) assert(z - land.surfaceAt(x, y) > 26, 'none down where the dust is');
  for (const none of [null, { ...craft, dead: true }]) {
    air.step(none, false, eye);
    assert(!air.root.visible && !air.count);
  }
  air.dispose();
}

// ---- light and weather ----
for (const value of daylightAround({ ambient: [0.1, 0.1, 0.1], fog: { color: [0.5, 0.6, 0.9] } }, 0.56)) assert(value > 0.3 && value <= 0.56);
assert.deepEqual(daylightAround({ ambient: [0.9, 0.9, 0.9] }, 0.56), [0.9, 0.9, 0.9], 'a bright map stays as it is');
const phases = [{ name: 'clear', strength: 0, seconds: 10, ease: 4 }, { name: 'rain', strength: 1, seconds: 20, ease: 2, fog: 0.5 }];
assert.equal(weatherAt(phases, 5).name, 'clear');
close(weatherAt(phases, 12).level, 0.5);
assert.deepEqual([weatherAt(phases, 20).name, weatherAt(phases, 20).level, weatherAt(phases, 20).fog], ['rain', 1, 0.5]);
assert.deepEqual(weatherAt(phases, 5), weatherAt(phases, 5 + 36), 'round and round');

// ---- the sky ----
// What a grey place of the sky's picture comes out as, by the sum both languages of the shader do.
{
  assert(skyMaterial({}, new BoxGeometry()).fragmentShader.includes('col = mix(col, cover.rgb * ('), 'the sum below is the shader\'s');
  const grey = 0.5,
    shown = material => {
      const { x, w } = material.uniforms.cover.value;
      return grey * (1 - w) + x * 0.78 * w;
    },
    over = cover => {
      const sky = new GroundSky({}),
        dome = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
      sky.dress(
        { meshByName: new Map([['DOME', dome]]) },
        { meshes: [{ name: 'Dome', subs: [{ material: { shader: 'Skydome.fx', params: {} } }] }] },
        cover
      );
      return shown(dome.material);
    };
  close(shown(skyMaterial({}, new BoxGeometry())), grey); // (a plain battle on land)
  close(over(null), grey); // clear weather
  close(over([0.42, 0.47, 0.52]), 0.42 * 0.78); // rain
}

// ---- a craft shot down ----
{
  const slope = landOf(x => (x > 1200 ? 400 : 0)),
    holder = new Group(),
    puffs = [],
    fire = [],
    falls = new GroundFalls(slope, { sprites: { add: (...one) => fire.push(one) }, dust: { smoke: (...one) => puffs.push(one) } }),
    fallFrom = (x, y, z, way) => {
      holder.position.set(x, y, z);
      const pose = { heading: 0, pitch: 0, roll: 0 },
        fall = falls.begin(holder, pose, way, 30);
      let seconds = 0;
      while (seconds < FALL.seconds) {
        seconds += 1 / 30;
        if (!fall.step(1 / 30)) return { pose, seconds };
        falls.step(1 / 30, { x, y, z });
      }
      fall.end();
      return { pose, seconds };
    },
    down = fallFrom(-600, 0, 500, { x: 120, y: 0, z: 0 });
  close(holder.position.z, slope.surfaceAt(holder.position.x, holder.position.y), 0.5);
  assert(holder.position.x > -500 && down.pose.pitch < -0.4 && down.pose.roll !== 0, 'it keeps its way, its nose drops and it rolls over');
  assert(puffs.length > 20 && fire.length > 100 && !falls.falling.size, 'it burns until it is down');
  const place = { x: 0, y: 0, z: 200 };
  assert(fallOn(slope, place, { x: 0, y: 0, z: -9000 }, 0.1), 'a fast one does not fall through');
  close(place.z, 0, 0.5);
  const before = fire.length;
  falls.begin(holder, { heading: 0, pitch: 0, roll: 0 }, { x: 0, y: 0, z: 0 }, 30).end();
  falls.step(1, { x: 0, y: 0, z: 0 });
  assert.equal(fire.length, before);
}

// ---- and one that dies on the ground ----
{
  const slope = landOf(x => (x > 1200 ? 400 : 0)),
    falling = landOf(() => 0, null, { craftFall: true }),
    craftAt = (x, y, z, more) => ({ x, y, z, heading: 0, hitRadius: 12, ...more });
  assert(isOnGround(slope, craftAt(-600, 0, 4)) && isOnGround(slope, craftAt(-600, 0, -5)), 'on it, or in it');
  assert(!isOnGround(slope, craftAt(-600, 0, 60)), 'not over it');
  let edge = -600;
  while (slope.surfaceAt(edge, 0) < 200) edge++;
  const x = edge - 18;
  assert(!isOnGround(slope, craftAt(x, 0, 200, { l1x: x, l1y: 20, l1z: 200 })), 'along a wall');
  assert(isOnGround(slope, craftAt(x, 0, 200, { l1x: x - 10, l1y: 0, l1z: 200 })), 'into it');

  const type = {
      bool: name => name === 'Spin_Away_On_Death',
      num: name => (name === 'Spin_Away_On_Death_Chance' ? 1 : 0),
      str: () => '',
      list: () => []
    },
    dies = (ground, z) => {
      const falls = [],
        killed = [],
        nothing = () => {},
        world = Object.assign(Object.create(World.prototype), {
          ground,
          time: 0,
          fx: { explosion: nothing, deathClone: (unit, name, spins) => falls.push(spins) },
          audio: { play: nothing, playFrom: nothing },
          mapGone: new Set(),
          viewerSees: () => true,
          cloneType: () => type,
          removeUnit: unit => (unit.dead = true),
          respawnLater: nothing,
          collectBounty: nothing,
          recountPop: nothing,
          onEvent: (name, { killer }) => name === 'killed' && killed.push(killer)
        }),
        killer = { id: 1, stats: { killed: 0 } };
      world.kill(craftAt(-600, 0, z, { type, hardpoints: [], visualRadius: 10, l1x: -606, l1y: 0, l1z: z }), killer);
      assert(killed.length === 1 && killer.stats.killed === 1);
      return falls[0];
    };
  assert.deepEqual([dies(falling, 300), dies(falling, 4)], [true, false], 'with Falling_Craft it breaks up where it lies');
  assert.deepEqual([dies(slope, 4), dies(null, 4)], [true, true], 'without it, and in space, as ever');
}

// ---- water ----
const lake = landOf((x, y) => Math.hypot(x - 1000, y - 1000) / 10 - 40, { mode: 1, on: true, level: 0 }),
  pieces = waterPieces(lake.far, lake.water);
assert(pieces.length > 0);
for (const { position, depth } of pieces)
  for (let corner = 0; corner < depth.length; corner++) close(depth[corner], lake.water - lake.heightAt(position[corner * 3] + 1e-6, position[corner * 3 + 1] + 1e-6), 0.05);

// ---- the radar's picture of it ----
{
  const wasDocument = globalThis.document,
    sea = landOf(x => x / 10 - 100, { mode: 1, on: true, level: 0 }),
    view = Object.assign(Object.create(GroundView.prototype), { ground: sea, picture: null, restsAt: null }),
    made = [];
  globalThis.document = {
    createElement: () => {
      const canvas = {
        getContext: () => ({
          createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
          putImageData: ({ data }) => (canvas.wet = data.reduce((sum, value, i) => sum + (i % 4 === 1 && value === 60), 0))
        })
      };
      made.push(canvas);
      return canvas;
    }
  };
  const run = (from, to) => {
    for (let time = from; time < to; time += 0.05) {
      sea.follow(time);
      view.pictureWater(time);
    }
    return made.length;
  };
  view.drawPicture();
  assert.equal(run(0, 5), 1, 'water that stays needs no other');
  sea.movingWater().setLevel(50, 10, 5);
  assert.equal(run(5, 15), 1, 'none while it rises');
  assert.equal(run(15, 30), 2, 'one when it has come to rest');
  assert(made[1].wet > made[0].wet * 1.15 && view.picture === made[1], 'with its new shore');
  assert.equal(made[0].width, 0, 'and the old one is given back');
  // one made on the way, as on a page that joins then, is not the last
  sea.movingWater().setLevel(0, 10, 30);
  run(30, 35);
  view.drawPicture();
  assert.equal(run(35, 60), 4);
  assert.equal(made[3].wet, made[0].wet);
  // nor does a script that moves it by itself, step by step, have one made for each
  for (let time = 60; time < 64; time += 0.2) {
    sea.movingWater().setLevel((time - 60) * 10, 0, time);
    run(time, time + 0.2);
  }
  assert.equal(made.length, 4);
  assert.equal(run(64, 70), 5);
  globalThis.document = wasDocument;
}

// ---- shapes from far off ----
assert(seenFrom(5) < seenFrom(30) && seenFrom(30) < seenFrom(200));
const wall = new BoxGeometry(10, 10, 10, 20, 20, 20),
  simple = simplerIndex(wall);
assert(simple.length < wall.index.count / 8 && simple.length >= 36);
const leaves = [];
for (let leaf = 0; leaf < 50; leaf++) leaves.push(leaf * 100, 0, 0, leaf * 100 + 1 + leaf, 0, 0, leaf * 100, 1 + leaf, 0);
const tree = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(leaves), 3)),
  kept = largestPieces(tree, 10);
assert.equal(kept.length, 30);
assert(Math.min(...kept) >= 40 * 3, 'the largest are kept');

// ---- what the ground is of ----
assert.equal(groundKind({ texture: 'W_Snow01.tga' }, [0.4, 0.4, 0.4]), 'snow');
assert.equal(groundKind({ texture: 'W_Sand03.tga' }, [0.4, 0.4, 0.4]), 'dust');
assert.equal(groundKind({ texture: 'x' }, [0.2, 0.5, 0.2]), 'grass');
assert.equal(groundKind({ texture: 'x' }, [0.9, 0.9, 0.9]), 'snow');

// ---- dust under craft ----
const flat = landOf(() => 0),
  dust = new GroundDust(flat, { colors: [[0.5, 0.5, 0.4]], layerAt: () => 0 }, [1, 1, 1]),
  eye = new Vector3(0, 0, 40);
const craftAt = height => {
  const obj = new Group();
  obj.position.set(0, 0, height);
  return { obj, heading: 0, isFighter: true, dead: false, visualRadius: 8 };
};
function flyBy(craft) {
  dust.puffs.length = 0;
  for (let frame = 0; frame < 20; frame++) {
    craft.obj.position.x += 4;
    dust.followCraft([craft], craft, 1 / 60, eye);
  }
  return dust.puffs.length;
}
assert(flyBy(craftAt(15)) > 0);
assert.equal(dust.under.kind, 'grass');
assert.equal(flyBy(craftAt(200)), 0, 'none high up');
assert.equal(dust.under, null);
dust.burst(0, 0, 20);
assert(dust.puffs.length > 3);
for (let second = 0; second < 8; second++) dust.step(1, eye);
assert.equal(dust.puffs.length, 0);
dust.dispose();

// ---- finer dust, for a mode that asks for it, and by what the engines are ----
for (const Dust of [LowDust, EngineWash]) {
  const lookOf = text => readGroundLook(parseXML(`<Ground_Look>${text}</Ground_Look>`).child('Ground_Look')),
    asked = text => [lookOf(text).lowDust, lookOf(text).engineWash];
  assert.deepEqual(['', '<Low_Dust />', '<Low_Dust Engines="Yes" />'].map(asked), [
    [false, false],
    [true, false],
    [true, true]
  ]);
  const green = { map: { terrain: { layers: [{ texture: 'W_Grass01.tga' }] } }, water: 0, waterAt: () => -Infinity, surfaceAt: () => 0 },
    colors = { colors: [[0.25, 0.4, 0.15]], layerAt: () => 0 },
    fine = new Dust(green, colors, [1, 1, 0.8]),
    [{ kind, color, blade }] = fine.kinds;
  assert.equal(kind, 'grass');
  assert(color[0] >= color[1] - 0.05 && color[1] > color[2], 'earth over grass, not green smoke');
  assert(blade[1] > blade[0], 'and bits of green leaf');
  const craft = craftAt(15),
    pass = () => {
      fine.puffs.length = 0;
      for (let frame = 0; frame < 20; frame++) {
        craft.obj.position.x += 4;
        fine.followCraft([craft], craft, 1 / 60, new Vector3(craft.obj.position.x - 40, 0, 25));
      }
      return fine.puffs;
    };
  assert(
    pass().every(puff => puff.isBit || puff.x < craft.obj.position.x + 6),
    'none of it before the nose'
  );
  green.waterAt = () => 0;
  assert(!pass().length, 'no puffs over water');
  fine.step(1 / 60, new Vector3(0, 0, 25));
  const { fields, count } = fine.wake,
    thrown = Array.from({ length: count }, (_, i) => (fields[4].getZ(i) ? 0 : fields[2].getY(i)));
  assert(count > 20 && Math.abs(thrown.reduce((sum, value) => sum + value, 0)) < 1e-3, 'a wake, alike on both sides in level flight');
  for (let second = 0; second < 4; second++) fine.step(1, new Vector3());
  assert.equal(fine.wake.count, 0, 'and it goes');
  fine.burst(0, 0, 20);
  assert(
    fine.puffs.some(puff => puff.tall) && fine.puffs.some(puff => !puff.tall && !puff.isBit && !puff.isFoam),
    'a shot throws up sheets and mist'
  );
  assert(
    fine.shareSeen({ x: craft.obj.position.x - 10, y: 0, z: 14 }, 4, { x: craft.obj.position.x - 40, y: 0, z: 15 }) < 0.3,
    'thin before the own craft'
  );
  craft.obj.visible = false;
  fine.puffs.length = 0;
  for (let frame = 0; frame < 60; frame++) {
    craft.obj.position.x += 4;
    fine.followCraft([craft], craft, 1 / 60, craft.obj.position);
  }
  const passing = fine.puffs.filter(puff => puff.by);
  assert(
    passing.length > 5 && passing.every(({ by: [ahead, off] }) => Math.abs(off) > 11 && ahead > 0),
    'from the cockpit a few go by on both sides'
  );
  fine.dispose();
}

// ---- the camera ----
const ridge = landOf(x => (Math.abs(x - 900) < 60 ? 150 : 0)),
  camera = new GroundCamera(ridge),
  craft = { x: 0, y: 0, z: 100 },
  behind = new Vector3(-400, 0, 120);
assert(ridge.hit(craft.x, craft.y, craft.z, behind.x, behind.y, behind.z) >= 0, 'the hill is between them');
camera.keep(behind, craft, 10, 1 / 60);
assert(ridge.hit(craft.x, craft.y, craft.z, behind.x, behind.y, behind.z) < 0);
assert(behind.distanceTo(craft) >= 10);
const under = new Vector3(300, 300, -50);
new GroundCamera(ridge).keep(under, null, 10, 1 / 60);
assert(under.z > ridge.surfaceAt(300, 300));

// ---- the fight below ----
const places = seed => findPlaces(flat, 3, 100, [], [{ x: 0, y: 0, room: 200 }], chancesFrom(seed));
assert.deepEqual(places(4), places(4), 'the same on every page');
assert.notDeepEqual(places(4), places(5));
for (const place of places(4)) assert(Math.hypot(place.x, place.y) >= 760);
assert(!isLevel(lake, 0, 0, 100, 0.2), 'not in a lake');

// ---- shadows ----
const near = new Mesh(new BoxGeometry(50, 50, 5), new MeshBasicMaterial());
near.geometry.computeBoundingSphere();
const shadows = new GroundShadows(flat, { pieces: [{ mesh: near }] }, { changes: 0, casters: () => [] }),
  view = new PerspectiveCamera(60, 1.7, 1, 50000),
  map = { size: 2048, camera: new OrthographicCamera(), scene: new Scene() };
view.up.set(0, 0, 1);
view.position.set(0, 0, 100);
view.lookAt(500, 0, 50);
shadows.aim(map, view);
assert(shadows.reachesUnit({ x: 700, y: 0, z: 40, visualRadius: 10 }));
assert(!shadows.reachesUnit({ x: -4000, y: 0, z: 40, visualRadius: 10 }));
const moving = new Group();
moving.add(new Mesh(near.geometry, near.material));
shadows.followMovers([{ obj: moving, x: 100, y: 0, z: 5, visualRadius: 20 }]);
assert.equal(shadows.movers.size, 1);
shadows.followMovers([]);
assert.equal(shadows.movers.size, 0);
shadows.dispose();

// ---- WebGPU has a program for every material, and only for its own ----
const known = families.length;
await import('../public/js/gpu/programs-ground.js');
const added = families.slice(known),
  texture = new Texture(),
  { bed, top } = waterMaterials({ glass: texture, bump: texture, own: texture });
for (const material of [
  bed,
  top,
  grassMaterial(texture, 1),
  puffMaterial(texture),
  airMaterial(),
  blotMaterial(texture),
  domeMaterial({ map: texture, bend: texture })
]) {
  const matching = added.filter(family => family.match(material));
  assert.deepEqual(matching.map(family => family.name), [material.name]);
}
assert(!/groundview|programs-ground/.test(readFileSync(new URL('../public/js/game/render.js', import.meta.url), 'utf8').match(/^import.*$/gm).join('\n')), 'only loaded for a battle over land');

console.log('ground view ok');
