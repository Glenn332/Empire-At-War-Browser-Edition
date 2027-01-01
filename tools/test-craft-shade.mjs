// Craft hull lighting and ground shade in pilot battles over land (craftshade.js, model.js, gpu/programs.js, d3d9/material.js):
// full sun levels off instead of burning white hulls flat, craft take the shade under towers, roofs and trees, and ordinary
// strategy battles are untouched. Needs no game files.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lighting } from '../public/js/model.js';
import { CraftShade, MARK, lightAt, shut, underFoot } from '../public/js/game/craftshade.js';
import { FlightGround } from '../public/js/game/flightground.js';
import { cloudedShare } from '../public/js/game/groundlight.js';
import { underWeather } from '../public/js/game/battleweather.js';
import { Renderer } from '../public/js/game/render.js';

lighting.sunDir.value.set(0.5, 0, 0.8).normalize();
lighting.shadowOn.value = 1;

// ---- hull light clamping ----
// (what the shaders of both renderers say, worked out here for a grey light)
for (const file of ['model.js', 'gpu/programs.js']) {
  const [, sum] = /hullLight\(.*?return (.*?); }/.exec(readFileSync(new URL('../public/js/' + file, import.meta.url), 'utf8')),
    worked = new Function('c', 'own', 'p', 'exp', 'select', `return ${sum}`),
    level = (peak, own = 1) => worked(peak, own, Math.max(peak, 0.001), Math.exp, (no, yes, when) => (when ? yes : no));
  for (let peak = 0, previous = -1; peak < 4; peak += 0.01) {
    const out = level(peak);
    assert(out > previous, `${file}: hull light stays strictly increasing`);
    assert(out <= 1.05, `${file}: hull light stays capped below 1.05 (got ${out})`);
    assert(out <= peak + 1e-9, `${file}: hull light never brightens beyond input`);
    if (peak <= 0.7) assert.equal(out, peak, `${file}: darker light under 0.7 is untouched`);
    assert.equal(level(peak, 0), peak, `${file}: and all light on what is no craft`);
    previous = out;
  }
}

// ---- open sky, streets, roofs and weather ----
assert.equal(underFoot(null, 100, 100), 1, 'no FootShade means open sky');
assert.deepEqual(lightAt(0, 0, 50, 1, 1, true), [1, 1, 1], 'open sky in shadow map gets full light');
{
  const shade = new CraftShade(),
    tint = { set: (...light) => light };
  shade.light = { shade: 1, least: 0 };
  assert.deepEqual(shade.tinted(tint, 0.5, 0.25, 0), [0.5, 0.25, 0, MARK]);
  shade.light = { shade: 0.5, least: 0 };
  assert.deepEqual(shade.tinted(tint, 0.5, 0, 1), [0.75, 0.5, 1, MARK], 'a mod says how much of the shade counts');
}
assert.deepEqual(lightAt(0, 0, 50, 1, 1, false), [1, 1, 1], 'open sky past shadow map gets full light');

const streetMapped = lightAt(0, 0, 50, 0.2, 0, true),
  streetFar = lightAt(0, 0, 50, 0.2, 0, false);
assert(streetMapped[1] < 0.5 && streetMapped[2] < 0.7 && streetMapped[0] === 1, `street cuts sky and highlight: ${streetMapped}`);
assert(streetFar[0] === 0 && streetFar[2] === 0, `street past shadow map cuts sun and highlight: ${streetFar}`);

const underRoof = lightAt(0, 0, 50, 0, 0, false);
assert(underRoof[0] === 0 && underRoof[1] <= 0.35 && underRoof[2] === 0, `under a roof: ${underRoof}`);

// ---- the clouds of a weather take as much from a craft as from the ground ----
{
  const lamp = (color, z) => ({ color, dir: [0, Math.sqrt(1 - z * z), z] }),
    clear = { ambient: [0.2, 0.2, 0.2], lights: [lamp([1, 1, 1], 0.8), lamp([0.1, 0.1, 0.1], 0.5), lamp([0.1, 0.1, 0.1], 0.5)] },
    night = { ambient: [0.1, 0.1, 0.1], lights: [lamp([0.2, 0.2, 0.3], 0.8), lamp([0, 0, 0], 0.5), lamp([0, 0, 0], 0.5)] },
    look = { sun: 1, dimmest: 0.1 },
    rain = { sun: 0.3, sky: null, haze: 1 },
    share = cloudedShare(underWeather(clear, rain), look);
  assert.equal(cloudedShare(clear, look), 1);
  assert(share > 0.5 && share < 0.95, `white hulls turn grey too: ${share}`);
  assert(Math.abs(cloudedShare(underWeather(night, rain), look) - 1) < 1e-9, 'at night they lose it already');
  assert.equal(cloudedShare({}, look), 1, 'a land without lights of its own');
}

// ---- a shield over a base is no roof ----
{
  const ground = Object.assign(Object.create(FlightGround.prototype), {
    ceiling: 1000,
    domes: [{ x: 0, y: 0, z: 0, radius: 300, isUp: true }],
    standing: { hit: () => -1 },
    hitGround: () => -1
  });
  assert(ground.hit(0, 0, 50, 0, 0, 900) > 0, 'craft and shots meet it');
  assert(!shut(ground, 0, 0, 50, { x: 0, y: 0, z: 1 }), 'light does not');
}

// ---- FootShade under trees ----
const size = 64,
  dots = new Uint8Array(size * size);
for (let i = 0; i < size * size; i++) dots[i] = i % size < size / 2 ? 0 : 255;
const foot = { dots, reach: 256, strength: 1 };
const underTrees = lightAt(-150, 0, 20, 1, 1, false, foot),
  overTrees = lightAt(-150, 0, 400, 1, 1, false, foot),
  inGlade = lightAt(150, 0, 20, 1, 1, false, foot);
assert(underTrees[0] < 0.2 && underTrees[1] < 0.45, `under the crowns: ${underTrees}`);
assert(
  overTrees.every(value => value > 0.99),
  `over the crowns: ${overTrees}`
);
assert(
  inGlade.every(value => value > 0.99),
  `in a glade: ${inGlade}`
);

// ---- ray probes against roofs/towers and smooth transition ----
const roofGround = {
  ceiling: 1000,
  surfaceAt: () => 0,
  // a roof covering x < 0 at height 100
  hitSolid: (x0, y0, z0, x1, y1, z1) => (x0 < 0 && z0 < 100 && z1 >= 100 ? 0.5 : -1)
};
assert.equal(shut(roofGround, -50, 0, 40, { x: 0, y: 0, z: 1 }), true, 'roof above blocks sky');
assert.equal(shut(roofGround, 50, 0, 40, { x: 0, y: 0, z: 1 }), false, 'open sky is clear');

const craft = { id: 1, isFighter: true, x: 150, y: 0, z: 20 },
  world = { ground: roofGround, units: [craft] },
  groundView = { foot, pilot: () => craft, isCovered: false, weather: null },
  shade = Object.assign(new CraftShade(), { light: { shade: 1, least: 0.3 } }),
  frame = () => (shade.begin(world, 1 / 60, { x: 0, y: 0, z: 40 }, groundView), shade.of(craft));

assert.equal(frame().w, MARK, 'craft receives the shade alpha mark');
assert.equal(shade.isNew(craft), true, 'isNew is true once on first sight');
assert.equal(shade.isNew(craft), false, 'isNew is false after');

let previousSky = frame().y;
assert(previousSky > 0.99, 'starts in bright glade');
craft.x = -150;
for (let i = 0; i < 120; i++) {
  const now = frame().y;
  assert(now <= previousSky + 1e-9 && previousSky - now < 0.08, `smooth step (${previousSky - now})`);
  previousSky = now;
}
assert(previousSky < 0.45, `two seconds under roof and trees it is in shade: ${previousSky}`);

craft.x = 9000;
assert.deepEqual(frame().toArray(), [1, 1, 1, MARK], 'far craft gets open sky light with hullLight mark');

groundView.cloudedShare = 0.75;
assert.deepEqual(frame().toArray(), [0.75, 0.75, 0.75, MARK], 'and what a weather leaves of it');

// ---- shaders and pilot-over-land guard ----
const readSource = file => readFileSync(new URL('../public/js/' + file, import.meta.url), 'utf8');
for (const file of ['model.js', 'gpu/programs.js']) {
  const text = readSource(file);
  assert(text.includes('hullLight(') && text.includes('placeShade('), `${file} has hullLight and placeShade`);
  assert(text.includes('t.a < -2.5'), `${file} checks the shade alpha mark`);
}
assert(readSource('d3d9/material.js').includes('t.a < -2.5'), 'd3d9/material.js handles the shade alpha mark');
assert(readSource('game/instances.js').includes('ta > -2.5'), 'instances.js does not treat shade mark as fading');

const renderText = readSource('game/render.js');
assert(
  renderText.includes('this.groundView && this.flightEffects') && renderText.includes('craftShade && u.isFighter && !u.hyper'),
  'render.js applies CraftShade only to fighters in pilot battles over land'
);

// ---- a craft that came out of a cloud or faded in ----
{
  const renderer = Object.create(Renderer.prototype),
    haze = { v: 0, vel: 0, color: { w: 0 } },
    isHazy = craft => renderer.isHazy(craft);
  assert(!isHazy({}), 'never in a cloud');
  assert(!isHazy({ haze }), 'the cloud is gone: its place lights it again');
  assert(!isHazy({ haze: { ...haze, color: { w: MARK } } }), 'lit by its place');
  assert(isHazy({ haze: { ...haze, v: 0.3, color: { w: -1.2 } } }), 'still on its way out');
  assert(isHazy({ haze, fogFading: true }), 'fading in');
}

console.log('craft shade ok');
