// The fields of space maps in a mode with <Space_Fields>: with Height a nebula or an ion storm works only where it is drawn,
// a storm finds a craft by itself, and the HUD script hears it. Without the row all stays as in the original.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { db } from '../public/js/gamedata.js';
import { fieldState } from '../public/js/game/cockpitdata.js';
import { World } from '../public/js/game/sim.js';
import { measureField, readSpaceFields } from '../public/js/game/spacefields.js';
import { parseXML } from '../public/js/xml.js';

db.constants = { num: (name, fallback) => fallback };
const typeOf = flags => ({
  bool: name => !!flags[name],
  num: (name, fallback) => (name === 'Space_Obstacle_Radius' ? 600 : fallback),
  has: () => false,
  str: () => ''
});
const battle = () => Object.assign(Object.create(World.prototype), { fields: [], fieldGrid: { cells: new Map(), count: 0 }, time: 100 });
const craftAt = (x, z) => ({ x, y: 0, z, type: typeOf({}), abilities: [], ionStormAt: -1, maxShield: 100 });
const storm = typeOf({ Is_Nebula: true, Is_Ion_Storm: true });

// ---- the rows ----
const warned = [];
const rulesOf = text => readSpaceFields(parseXML(text).child('Space_Fields'), line => warned.push(line));
assert.equal(readSpaceFields(undefined), null, 'no rules without the row');
assert.deepEqual(rulesOf('<Space_Fields />'), { height: false, clouds: null, rocks: null }, 'all has to be asked for');
assert.equal(rulesOf('<Space_Fields Height="yes" />').height, true);
const { clouds } = rulesOf(
  `<Space_Fields><Solid_Cloud Kind="Nebula" /><Solid_Cloud Kind="ion_storm" Color="0.4 0.7 1" Density="99" Size="tall" Brightness="0.5" Lightning="No" /></Space_Fields>`
);
assert.deepEqual(clouds.Nebula, { color: null, density: 1, size: 1, brightness: 1, lightning: false }, 'the row alone is enough');
assert.deepEqual(
  clouds.Ion_Storm,
  { color: [0.4, 0.7, 1], density: 3, size: 1, brightness: 0.5, lightning: false },
  'a bad value falls back or is held'
);
assert.equal(
  rulesOf('<Space_Fields><Solid_Cloud Kind="Ion_Storm" /></Space_Fields>').clouds.Ion_Storm.lightning,
  true,
  'a storm has lightning'
);
assert.equal(rulesOf('<Space_Fields><Solid_Cloud Kind="Dust" /></Space_Fields>').clouds, null);
const madeOf = attrs => rulesOf(`<Space_Fields><Solid_Cloud Kind="Nebula" ${attrs} /></Space_Fields>`).clouds.Nebula;
assert.equal(madeOf('Color="9 -4 0.5"').color, null, 'a color out of its range is left out');
assert.equal(madeOf('Color="red"').color, null, 'a word is no color');
assert.deepEqual(warned, ['Solid_Cloud: there is no kind Dust']);
const rocksOf = row => rulesOf(`<Space_Fields>${row}</Space_Fields>`).rocks;
assert.deepEqual(rocksOf('<Rocks />'), { small: 1, isSteady: true }, 'the row alone is enough');
assert.deepEqual(rocksOf('<Rocks Small="9" Steady="No" />'), { small: 3, isSteady: false });

// ---- the height it is drawn with ----
const model = new THREE.Group(),
  hidden = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 9000));
model.position.z = -200;
model.scale.setScalar(2);
model.add(new THREE.Mesh(new THREE.BoxGeometry(600, 600, 200)), hidden);
hidden.visible = false;
const world = battle(),
  field = world.addField(storm, 0, 0);
assert.equal(field.r, 600);
measureField(field, { obj: model });
assert.deepEqual([Math.round(field.z), Math.round(field.h)], [-200, 200], 'what is not shown does not count');
model.rotation.y = 0.5;
measureField(field, { obj: model });
assert.equal(Math.round(field.h), 200, 'a tilted one is not higher');
const effect = new THREE.Group(),
  ball = new THREE.Mesh(new THREE.BoxGeometry(100, 100, 80)),
  measured = { z: 5, h: 7 };
ball.visible = false;
measureField(measured, { obj: effect });
assert.deepEqual(measured, { z: 5, h: 7 }, 'without a model it keeps what it has');
effect.add(ball);
measureField(measured, { obj: effect });
assert.deepEqual([measured.z, measured.h], [0, 40], 'an effect is as high as its hidden ball');

// ---- where it works ----
const isInside = (x, z) => {
  const craft = craftAt(x, z);
  world.updateFields(craft, 0.25);
  assert.equal(craft.inIon, craft.inNebula);
  return craft.inNebula;
};
for (const [x, z, inside, where] of [
  [0, -200, true, 'its middle'],
  [0, -20, true, 'under its top'],
  [0, 60, false, 'above it'],
  [0, -420, false, 'below it'],
  [580, -200, true, 'inside its rim'],
  [580, -60, false, 'over its rim']
])
  assert.equal(isInside(x, z), inside, where);

// ---- the storm and the shields ----
const craft = craftAt(0, -200);
world.updateFields(craft, 0.25);
assert(world.inIonStorm(craft), 'the storm finds a craft at the next look');
craft.x = 5000;
world.time += 4.9;
world.updateFields(craft, 0.25);
assert(world.inIonStorm(craft), 'its shields stay out for a while');
world.time += 0.2;
assert(!world.inIonStorm(craft), 'and come back');

// ---- what the HUD script hears ----
const heard = (x, z) => fieldState({ world, me: { ...craftAt(x, z), shieldBarDown: x === 0 } });
assert.deepEqual(heard(0, -200), { Is_In_Nebula: true, Is_In_Ion_Storm: true, Is_In_Asteroid_Field: false, Are_Shields_Out: true });
assert.equal(heard(1, 500).Is_In_Ion_Storm, false, 'not above it');

// ---- without the row ----
const plain = battle(),
  flat = plain.addField(storm, 0, 0),
  high = craftAt(599, 9000);
assert.equal('h' in flat, false);
plain.updateFields(high, 0.25);
assert(high.inIon && high.inNebula, 'it works at every height');
assert.equal(high.ionStormAt, -1, 'and the shields notice it only as they recharge');
high.x = 601;
plain.updateFields(high, 0.25);
assert(!high.inIon, 'its circle is the same');
// ---- solid clouds ----
const { lightningOf, patches } = await import('../public/js/game/fieldclouds.js');
const { data } = patches([
  [200, 40, 10],
  [20, 60, 240]
]).image;
let red = 0,
  blue = 0;
for (let i = 0; i < data.length; i += 4) data[i] > data[i + 2] ? red++ : blue++;
assert(red > 100 && blue > 100, 'each color has its patches');
const tracks = [0, 0, 0, 0, 0].map(() => new Float32Array(4).fill(9)),
  bolt = { lifetime: 0.1, slave: true, tracks },
  left = lightningOf([{ lifetime: 20, tracks }, { lifetime: 0.02, trail: bolt, tracks }, bolt]);
assert.deepEqual(
  left.map(({ tracks: [red, , , , size] }) => [red[0], size[0]]),
  [
    [9, 0],
    [9, 9]
  ],
  'the puffs go, the flash is not seen, its lightning is'
);
const { cloudMaterial, fillMaterial } = await import('../public/js/game/fieldcloudmaterials.js');
const { families } = await import('../public/js/gpu/programs.js');
await import('../public/js/gpu/programs-fieldclouds.js');
// (WebGPU has a copy of the depth of its own)
const depthOfGl = ['depth', 'lens', 'known'];
for (const material of [cloudMaterial({}), fillMaterial({})]) {
  const twin = families.find(family => family.name === material.name);
  assert(twin, `${material.name} has a program for WebGPU`);
  const ofGl = [...material.fragmentShader.matchAll(/uniform (?:sampler2D|vec\d|float) ([^;]+);/g)].flatMap(([, names]) =>
      names.split(', ')
    ),
    ofGpu = twin.code(material);
  for (const name of ofGl.filter(name => !depthOfGl.includes(name)))
    assert(ofGpu.includes(`D.${name}`) || ofGpu.includes(`${name}T`), `${material.name} uses ${name} in both`);
}

// a hull inside a cloud ends the way, but does not move the middle of the cloud nearer
const middleOf = text => {
  const whole = text.search(/whole = (to - from|end - start);/),
    cut = text.search(/\b(to = mix\(to, min|end = min\(end)/);
  return whole > 0 && cut > whole && /smoothstep\(0\.3, 0\.7, \(t - (from|start)\) \/ whole\)/.test(text);
};
assert(middleOf(cloudMaterial({}).fragmentShader), 'in WebGL');
assert(middleOf(families.find(({ name }) => name === 'fieldCloud').code({})), 'and in WebGPU');

// ---- how far off things are, in WebGL ----
const { CloudDepth, depthShare } = await import('../public/js/game/fieldclouddepth.js');
assert.equal(depthShare(Math.sqrt(3)), 1, 'it counts in all of the box of a cloud');
assert.equal(depthShare(3), 0, 'and not from far off');
const drawerThat = fault => {
  const drawer = {
    copies: 0,
    info: { render: { frame: 1 } },
    getRenderTarget: () => null,
    getDrawingBufferSize: size => size.set(64, 32),
    initRenderTarget() {},
    properties: { get: () => ({ __webglFramebuffer: 'copy' }) },
    state: { bindFramebuffer: (place, buffer) => (drawer[place] = buffer) },
    getContext: () => ({
      NO_ERROR: 0,
      FRAMEBUFFER: 'drawn',
      READ_FRAMEBUFFER: 'read',
      DRAW_FRAMEBUFFER: 'written',
      getError: () => (drawer.copies ? fault : 0),
      blitFramebuffer: () => drawer.copies++
    })
  };
  return drawer;
};
const good = drawerThat(0),
  depth = new CloudDepth();
assert(depth.read(good) && depth.read(good));
assert.equal(good.copies, 1, 'one copy a picture');
assert.equal(good.drawn, null, 'what follows is drawn where it was');
good.info.render.frame++;
depth.read(good);
assert.equal(good.copies, 2);
const refused = new CloudDepth(),
  bad = drawerThat(1282);
assert.equal(refused.read(bad), null, 'a card that cannot copy it goes on without');
bad.info.render.frame++;
refused.read(bad);
assert.equal(bad.copies, 1, 'and is not asked again');

// ---- craft inside a field ----
const { Renderer } = await import('../public/js/game/render.js');
db.constants.list = () => [];
const opacityInside = (fieldClouds, x = 0) => {
  const craft = { x, y: 0, inNebula: true, obj: new THREE.Object3D() };
  const view = Object.assign(Object.create(Renderer.prototype), { fieldClouds, fade() {}, unfade() {} });
  for (let i = 0; i < 100; i++) Renderer.prototype.updateHaze.call(view, craft, 0.05);
  return craft.haze.color.w === 0 ? 1 : craft.haze.color.w + 2;
};
assert(opacityInside(null) < 0.5, 'the game draws craft in a nebula see-through');
const { FieldClouds } = await import('../public/js/game/fieldclouds.js');
const shown = () => ({ id: 1, obj: new THREE.Object3D(), pendingProxies: [] }),
  cloudsFor = rows => {
    const made = new FieldClouds({ scene: new THREE.Scene() }, rows);
    made.add({ x: 0, y: 0, z: 0, r: 600, h: 200, nebula: true }, shown());
    made.add({ x: 5000, y: 0, z: 0, r: 600, h: 200, nebula: true, ion: true }, shown());
    return made;
  },
  storms = cloudsFor({ Ion_Storm: clouds.Ion_Storm }),
  mists = cloudsFor({ Nebula: clouds.Nebula });
assert.equal(opacityInside(mists), 1, 'inside a solid cloud they stay solid');
assert.equal(opacityInside(storms, 5000), 1);
assert(opacityInside(storms) < 0.5, 'a nebula that is not drawn as a cloud keeps the look of the game');
assert(opacityInside(mists, 5000) < 0.5, 'and so does a storm that is not');
console.log('space fields ok');
