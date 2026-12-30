// The <Plants> of a battle over land (groundleaves.js, groundsway.js): off without the row, plants get fuller but no taller or
// wider, their own leaves come first, wind and low craft move them, and what they stand on stays put.
import assert from 'node:assert/strict';
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, Mesh, ShaderMaterial, Texture, Vector4 } from 'three';
import { fullerPlant, leafMaterial, ownLook, readPlants } from '../public/js/game/groundleaves.js';
import { readGroundLook } from '../public/js/game/groundlook.js';
import { grassMaterial } from '../public/js/game/groundmaterials.js';
import { GroundSway, swayValues } from '../public/js/game/groundsway.js';
import { families } from '../public/js/gpu/programs.js';
import { lighting } from '../public/js/model.js';
import { parseXML } from '../public/js/xml.js';

// ---- the row ----
const plantsOf = text => readGroundLook(parseXML(`<Ground_Look>${text}</Ground_Look>`).child('Ground_Look')).plants;
assert.equal(plantsOf(''), null, 'off without the row');
assert.equal(readPlants(null), null);
assert.deepEqual(plantsOf('<Plants />'), { fuller: 1, sway: 1, bend: 1 }, 'the short row is enough');
assert.deepEqual(
  plantsOf('<Plants Fuller="0" Sway="90" Bend="lots" />'),
  { fuller: 0, sway: 3, bend: 1 },
  'kept in its limits, and a bad value is left out'
);

// ---- fuller plants ----
const material = transparent =>
  new ShaderMaterial({
    transparent,
    uniforms: { map: { value: new Texture() }, alphaRef: { value: 0.5 }, diffuse: { value: new Color(1, 1, 1) } }
  });
const trunk = new Mesh(new BoxGeometry(2, 2, 100), material(false));
trunk.position.z = 50;
// four upright cards round the top of the trunk
const cards = new BufferGeometry(),
  corners = [],
  index = [];
for (let card = 0; card < 4; card++) {
  const x = Math.cos((card * Math.PI) / 2),
    y = Math.sin((card * Math.PI) / 2),
    first = card * 4;
  for (const [out, up] of [
    [1, 60],
    [30, 60],
    [30, 98],
    [1, 98]
  ])
    corners.push(x * out, y * out, up);
  index.push(first, first + 1, first + 2, first, first + 2, first + 3);
}
cards.setAttribute('position', new BufferAttribute(new Float32Array(corners), 3));
cards.setAttribute('uv', new BufferAttribute(new Float32Array(Array.from({ length: 4 }, () => [0, 1, 1, 1, 1, 0, 0, 0]).flat()), 2));
cards.setIndex(index);
const crown = new Mesh(cards, material(true));
for (const mesh of [trunk, crown]) mesh.updateMatrixWorld(true);
// (a picture that is half gaps)
const pixels = new Uint8Array(16 * 16 * 4).map((_, i) => (i % 4 === 3 ? ((i >> 2) % 2) * 255 : 90)),
  pictureOf = async () => ({ pixels, across: 16 }),
  plant = fuller => fullerPlant([trunk, crown], { isTree: true, fuller, pictureOf });
const [wood, leaves] = await plant(1),
  [, few] = await plant(0),
  [, many] = await plant(2);
assert.equal(few.geometry.index.count, index.length, 'with 0 it keeps its own leaves');
assert(leaves.geometry.index.count > index.length && many.geometry.index.count >= leaves.geometry.index.count, 'and gets more with more');
assert.deepEqual([wood.cut, leaves.cut, leaves.own], [0, 0.5, index.length]);
const places = leaves.geometry.attributes.position.array;
for (let i = 0; i < corners.length; i++) assert(Math.abs(places[i] - corners[i]) < 1e-3, 'its own leaves come first, where they were');
for (const { geometry } of [wood, leaves, many]) {
  for (const value of [...geometry.attributes.position.array, ...geometry.attributes.normal.array, ...geometry.attributes.leaf.array])
    assert(Number.isFinite(value));
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++)
    assert(
      Math.hypot(position.getX(i), position.getY(i)) < 31 && position.getZ(i) > -0.01,
      'no leaf reaches further out than its own, nor into the ground'
    );
}
for (const isTree of [true, false])
  for (const value of ownLook({ x: 3000, y: -40 }, [0.3, 0.3, 0.2, 0.8], [0.2, 0.5, 0.1], isTree)) assert(value >= 0 && value <= 2.5);

// ---- wind and craft ----
const ground = { surfaceAt: () => 100 },
  eye = { x: 0, y: 0, z: 150 },
  { wind, clock, push } = swayValues,
  sway = new GroundSway(ground, { sway: 1, bend: 1 }),
  craft = { isFighter: true, speed: 200, x: 50, y: 0, z: 130, visualRadius: 14 };
lighting.weatherWind.value = null;
sway.step([], 0.1, 5, eye);
assert(wind.value.z > 0 && wind.value.z < 0.5 && clock.value.y === 0, 'a breeze without a wind');
lighting.weatherWind.value = { x: 0, y: 1, strength: 1.2, blown: 300 };
sway.step([craft], 0.1, 5.1, eye);
assert.deepEqual([wind.value.x, wind.value.y, wind.value.w], [0, 1, 300], 'the wind of the weather');
assert.equal(clock.value.y, 1, 'a low craft pushes them');
assert.deepEqual([push.value[0].x, push.value[0].y], [50, 0]);
for (const other of [
  { ...craft, z: 400 },
  { ...craft, dead: true },
  { ...craft, speed: 5 },
  { ...craft, x: 5000 }
]) {
  const still = new GroundSway(ground, { sway: 1, bend: 1 });
  still.step([other], 0.1, 5, eye);
  assert.equal(clock.value.y, 0, 'one high up, lost, slow or far off does not');
}
const stiff = new GroundSway(ground, { sway: 0, bend: 0 });
stiff.step([craft], 0.1, 5, eye);
assert.deepEqual([wind.value.z, clock.value.y], [0, 0], 'neither with 0');
for (let i = 0; i < 40; i++) sway.step([], 0.1, 6 + i / 10, eye);
assert.equal(clock.value.y, 0, 'they come to rest again');
lighting.weatherWind.value = null;

// ---- both renderers ----
const known = families.length;
await import('../public/js/gpu/programs-ground.js');
const leaf = leafMaterial(crown.material, { cut: 0.5, bright: 1.2, isTree: true });
for (const each of [leaf, grassMaterial(new Texture(), 1, true)]) {
  const [family, ...others] = families.slice(known).filter(({ match }) => match(each));
  assert(family?.name === each.name && !others.length, each.name);
  const numbers = new Float32Array(family.block.size / 4);
  swayValues.push.value[11] = new Vector4(1, 2, 3, 4);
  family.block.fill(each, numbers);
  assert.deepEqual([...numbers.slice(-4)], [1, 2, 3, 4], 'the wind and every push reach it');
}
assert(!grassMaterial(new Texture(), 1).vertexShader.includes('swayed'), 'grass is as before without the row');

console.log('ground plants ok');
