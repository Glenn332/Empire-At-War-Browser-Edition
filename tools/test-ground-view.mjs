// What is drawn and heard of the ground of a battle over land (groundview.js): the drawn ground is the one craft meet,
// water lies where the ground is under it, far shapes are simpler, plants, dust and weather go by the map, the camera
// stays out of hills, the fight below is the same on every page, and WebGPU knows every material.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BoxGeometry, BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, Group, OrthographicCamera, PerspectiveCamera, Scene, Texture, Vector3 } from 'three';
import { FlightGround } from '../public/js/game/flightground.js';
import { GroundCamera } from '../public/js/game/groundcamera.js';
import { GroundDust, groundKind } from '../public/js/game/grounddust.js';
import { chancesFrom, findPlaces, isLevel } from '../public/js/game/groundfight.js';
import { daylightAround } from '../public/js/game/groundlight.js';
import { readGroundLook } from '../public/js/game/groundlook.js';
import { blotMaterial, domeMaterial, grassMaterial, puffMaterial, waterMaterials } from '../public/js/game/groundmaterials.js';
import { largestPieces, seenFrom, simplerIndex } from '../public/js/game/groundprops.js';
import { GroundShadows } from '../public/js/game/groundshadows.js';
import { weatherAt } from '../public/js/game/groundtimes.js';
import { waterPieces } from '../public/js/game/groundwater.js';
import { skyMaterial } from '../public/js/game/terrain.js';
import { families } from '../public/js/gpu/programs.js';
import { parseXML } from '../public/js/xml.js';

const SIZE = 101,
  close = (one, other, room = 1e-3) => assert(Math.abs(one - other) <= room, `${one} is ${other}`);

function landOf(heightAt, water = null) {
  const heights = new Float32Array(SIZE * SIZE),
    side = (SIZE - 1) * 20;
  for (let row = 0; row < SIZE; row++) for (let column = 0; column < SIZE; column++) heights[row * SIZE + column] = heightAt(column * 20, row * 20);
  return new FlightGround({ objects: [], playMin: [0, 0], playMax: [side, side], terrain: { size: SIZE, heights, layerIndex: new Uint8Array(SIZE * SIZE), layers: [{ texture: 'w_grass00.tga' }], water } });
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

// ---- light and weather ----
for (const value of daylightAround({ ambient: [0.1, 0.1, 0.1], fog: { color: [0.5, 0.6, 0.9] } }, 0.56)) assert(value > 0.3 && value <= 0.56);
assert.deepEqual(daylightAround({ ambient: [0.9, 0.9, 0.9] }, 0.56), [0.9, 0.9, 0.9], 'a bright map stays as it is');
const phases = [{ name: 'clear', strength: 0, seconds: 10, ease: 4 }, { name: 'rain', strength: 1, seconds: 20, ease: 2, fog: 0.5 }];
assert.equal(weatherAt(phases, 5).name, 'clear');
close(weatherAt(phases, 12).level, 0.5);
assert.deepEqual([weatherAt(phases, 20).name, weatherAt(phases, 20).level, weatherAt(phases, 20).fog], ['rain', 1, 0.5]);
assert.deepEqual(weatherAt(phases, 5), weatherAt(phases, 5 + 36), 'round and round');

// (a sky is only covered by weather that asks for it)
assert.equal(skyMaterial({}).uniforms.cover.value.w, 0);

// ---- water ----
const lake = landOf((x, y) => Math.hypot(x - 1000, y - 1000) / 10 - 40, { mode: 1, on: true, level: 0 }),
  pieces = waterPieces(lake.far, lake.water);
assert(pieces.length > 0);
for (const { position, depth } of pieces)
  for (let corner = 0; corner < depth.length; corner++) close(depth[corner], lake.water - lake.heightAt(position[corner * 3] + 1e-6, position[corner * 3 + 1] + 1e-6), 0.05);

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
for (const material of [bed, top, grassMaterial(texture, 1), puffMaterial(texture), blotMaterial(texture), domeMaterial({ map: texture, bend: texture })]) {
  const matching = added.filter(family => family.match(material));
  assert.deepEqual(matching.map(family => family.name), [material.name]);
}
assert(!/groundview|programs-ground/.test(readFileSync(new URL('../public/js/game/render.js', import.meta.url), 'utf8').match(/^import.*$/gm).join('\n')), 'only loaded for a battle over land');

console.log('ground view ok');
