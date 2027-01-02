// The <Lamp> rows of a battle over land (groundlamps.js): which count, how bright each is at a time of day, what they throw on
// the ground and on plants, and that the shaders add it to the daylight and leave it out of the shadows.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { lighting } from '../public/js/model.js';
import { environmentOf, readLights } from '../public/js/game/battletimes.js';
import { FINISH_GLSL, FINISH_WGSL, finishValues } from '../public/js/game/groundfinish.js';
import { GroundLamps, MOST_LIGHT, readGroundLamps } from '../public/js/game/groundlamps.js';
import { readGroundLook } from '../public/js/game/groundlook.js';
import { GroundColors } from '../public/js/game/groundplants.js';
import { families } from '../public/js/gpu/programs.js';
import { parseXML } from '../public/js/xml.js';

const rowsOf = text => parseXML(`<Row>${text}</Row>`).child('Row'),
  said = [],
  read = text => readGroundLamps(rowsOf(text), words => said.push(words)),
  near = (one, other, room, text) => assert(Math.abs(one - other) <= room, `${text}: ${one}, not ${other}`);

// ---- rows ----
assert.equal(readGroundLook(rowsOf('')).lamps, null, 'off without a row');
assert.deepEqual(read('<Lamp Types="My_Lantern my_fire" Color="1 0.5 0" Reach="200" />'), [
  { types: ['MY_LANTERN', 'MY_FIRE'], places: [], color: [1, 0.5, 0], reach: 200, group: '', height: 0, bright: 1, air: 0.5 }
]);
assert.deepEqual(read('<Lamp Color="1 1 1" Reach="9"><Place>1, 2, 3</Place><Place>4, 5</Place><Place>6</Place></Lamp>')[0].places, [
  [1, 2, 3],
  [4, 5, null]
]);
assert.equal(said.length, 0);
for (const wrong of ['Color="1 1 1" Reach="9"', 'Types="A" Reach="9"', 'Types="A" Color="1 1 1"', 'Types="A" Color="1 1 9" Reach="9"'])
  assert.equal(read(`<Lamp ${wrong} />`), null, wrong);
assert.equal(said.length, 4);

// ---- the land: flat, with a cliff 100 high at x = 1000 and a slope beyond x = 2000 ----
const heightOf = x => (x < 1000 ? 0 : x < 2000 ? 100 : 100 + (x - 2000) * 0.5),
  thing = (name, x, y, more) => ({ type: { name }, x, y, z: heightOf(x), scale: 1, ...more }),
  ground = {
    halfX: 5600,
    halfY: 5600,
    version: 1,
    things: [],
    surfaceAt: heightOf,
    normalAt(x, y, out) {
      const rise = (heightOf(x + 4) - heightOf(x - 4)) / 8,
        long = Math.hypot(rise, 1);
      return Object.assign(out, { x: -rise / long, y: 0, z: 1 / long });
    }
  },
  MUSHROOM = '<Lamp Types="Mushroom" Color="0.3 0.8 0.6" Reach="38" Height="8" Group="Plants" />',
  lampsOf = (rows, things, environment = null) => new GroundLamps(Object.assign(ground, { things }), read(rows), environment),
  sum = light => light[0] + light[1] + light[2];

// a small pool of light on a wide map is round and falls off evenly
const wide = lampsOf(MUSHROOM, [thing('Mushroom', -5500, -5500), thing('MUSHROOM', -3000.3, 17.7), thing('Mushroom', 900, 5500)]);
assert(wide.dot * 6 <= 38, `six dots in the reach of the smallest: ${wide.dot}`);
const around = (lamps, x, y, far) =>
  Array.from({ length: 16 }, (_, i) => sum(lamps.lightAt(x + far * Math.cos((i * Math.PI) / 8), y + far * Math.sin((i * Math.PI) / 8))));
const middle = sum(wide.lightAt(-3000.3, 17.7));
assert(middle > 1 && middle < 1.8, `bright in its middle: ${middle}`);
const half = around(wide, -3000.3, 17.7, 19);
assert(Math.max(...half) - Math.min(...half) < 0.35 * middle && Math.min(...half) > 0.1 * middle, `the same all round: ${half}`);
assert(
  around(wide, -3000.3, 17.7, 48).every(value => value === 0),
  'and nothing past its reach'
);
assert(around(wide, -5500, -5500, 48).every(value => value === 0));
const edge = wide.size - 1;
for (let i = 0; i <= edge; i++)
  for (const at of [i, edge * wide.size + i, i * wide.size, i * wide.size + edge])
    assert.equal(wide.dots[at * 4 + 1], 0, 'its border is dark, as it goes on for ever');

// many close together add up softly, and keep their colour
const field = lampsOf(
    MUSHROOM,
    Array.from({ length: 60 }, (_, i) => thing('Mushroom', (i % 8) * 6, Math.floor(i / 8) * 6))
  ),
  crowd = field.lightAt(21, 21);
assert(sum(crowd) > middle && sum(crowd) < 2 * middle, `a field of them is not white: ${sum(crowd)} beside ${middle}`);
near(crowd[0] / crowd[1], 0.3 / 0.8, 0.03, 'its colour');
assert(field.glows.length < 30 && field.glows.every(({ thick }) => thick <= 0.8), 'and they share their glows');

// the top of a cliff takes none from a lamp at its foot; a slope does, and so does the ground under a lamp on a pole
const LANTERN = '<Lamp Color="1 1 1" Reach="200">',
  foot = lampsOf(`${LANTERN}<Place>960, 0, 20</Place></Lamp>`, []);
assert(sum(foot.lightAt(900, 0)) > 1, 'bright before the cliff');
assert(sum(foot.lightAt(1030, 0)) < 0.05 * sum(foot.lightAt(890, 0)), `dark on it: ${foot.lightAt(1030, 0)}`);
const slope = lampsOf(`${LANTERN}<Place>2100, 0, 158</Place></Lamp>`, []);
near(sum(slope.lightAt(2160, 0)) / sum(slope.lightAt(2040, 0)), 1, 0.35, 'up and down a slope');
const pole = lampsOf(`${LANTERN}<Place>0, 0, 150</Place></Lamp>`, []);
assert(sum(pole.lightAt(0, 0)) < 0.25 * sum(lampsOf(`${LANTERN}<Place>0, 0, 5</Place></Lamp>`, []).lightAt(0, 0)), 'weaker from high up');
assert.equal(
  sum(lampsOf('<Lamp Color="1 1 1" Reach="99" Bright="0"><Place>0, 0</Place></Lamp>', []).lightAt(0, 0)),
  0,
  'none from one that only glows'
);

// ---- the time of day ----
const lights = readLights(rowsOf('<Light Time="Day" Lamps="Plants:0.1" /><Light Time="Night" />'), ['Signs', 'Plants']),
  at = time =>
    environmentOf(
      { environments: [{ name: 'Day' }, { name: 'Night' }] },
      lights.find(light => light.time === time)
    ),
  [day, night] = ['Day', 'Night'].map(time => lampsOf(MUSHROOM, [thing('Mushroom', 0, 0)], at(time)));
near(sum(day.lightAt(0, 0)) / sum(night.lightAt(0, 0)), 0.1, 0.02, 'a tenth of it by day');
near(day.glows[0].thick, 0.05, 1e-9, 'its glow too');
assert(
  sum(
    lampsOf(
      MUSHROOM,
      [1, 2, 3, 4, 5].map(i => thing('Mushroom', i * 5, 0)),
      at('Day')
    ).lightAt(15, 0)
  ) <
    0.2 * middle,
  'a crowd by day is weak as well'
);

// ---- while the battle goes on ----
const things = [thing('Mushroom', 0, 0), thing('Mushroom', 30, 0), thing('My_Rock', 300, 0)],
  lamps = lampsOf(MUSHROOM, things),
  fresh = lamps.dots.slice(),
  upload = lamps.texture.version;
ground.version++;
lamps.follow(0);
assert.equal(lamps.texture.version, upload, 'nothing is sent again when no lamp was touched');
Object.assign(ground, { things: things.slice(0, 1), version: ground.version + 1 });
lamps.follow(5000);
assert.equal(sum(lamps.lightAt(45, 0)), 0, 'one that is gone is dark');
assert(sum(lamps.lightAt(0, 0)) > 1, 'and its neighbour is not');
assert.equal(lamps.glows.length, 1);
Object.assign(ground, { things, version: ground.version + 1 });
lamps.follow(5500);
assert.equal(sum(lamps.lightAt(45, 0)), 0, 'changes are gathered');
lamps.follow(9000);
assert.deepEqual(lamps.dots, fresh, 'and as before once it is back');
things[1].state = 1;
assert.equal(lampsOf(MUSHROOM, things).lamps.length, 1, 'a wreck gives no light');
assert.equal(lampsOf(MUSHROOM + MUSHROOM.replace('38', '90'), things).lamps[0].row.reach, 38, 'the first row that names a type counts');

// the air: near ones as bright as they are, none right before the eye or far off
const seenFrom = z => (night.step({ x: 0, y: 0, z }), night.count && night.attributes[1].array[3]);
near(seenFrom(300), 0.5, 1e-6, 'near');
assert.deepEqual([seenFrom(9), seenFrom(3300)], [0, 0]);
assert(seenFrom(2300) > 0 && seenFrom(2300) < 0.4);

// ---- plants ----
const colors = new GroundColors({
  map: { terrain: { layers: [{}] } },
  far: { xs: [-9, 9], ys: [-9, 9], columns: 2, layers: [0, 0, 0, 0], shades: [254, 254, 254, 254] },
  columnAt: () => 0,
  rowAt: () => 0
});
colors.colors = [[0.4, 0.4, 0.4]];
assert.deepEqual(colors.lookOfGrass(0, 0), [0.4, 0.4, 0.4, 1], 'as ever without lamps');
colors.lamps = night;
lighting.ambient.value.setRGB(0.5, 0.5, 0.5);
for (const name of ['sunColor', 'fillColor', 'fillColor2']) lighting[name].value.setRGB(0, 0, 0);
const grass = colors.lookOfGrass(0, 0),
  onGround = night.lightAt(0, 0);
[0, 1, 2].forEach(i => near(0.5 * grass[i] * grass[3], 0.4 * (0.5 + onGround[i]), 1e-6, 'grass is as light as the ground under it'));
lighting.ambient.value.setRGB(0, 0, 0);
assert(
  night.onPlant(0, 0).every(value => value <= 6),
  'and never without end in the dark'
);

// ---- the shaders ----
const values = finishValues({ lamps: night });
assert.equal(values.lampLight.value, night.texture);
assert.equal(values.lampAt.value.w, 1);
assert.equal(finishValues({ foot: null }).lampAt.value.w, 0, 'none without lamps');
const [x, y, across] = night.place,
  pixel = Math.floor((0 - y) * across * night.size) * night.size + Math.floor((0 - x) * across * night.size);
near((night.dots[pixel * 4 + 1] / 255) ** 2 * MOST_LIGHT, onGround[1], 1e-9, 'the shader finds the place the picture was painted for');
// (run with plain numbers for each colour: ground of 0.3 under sky, sun and lamp, in a shadow that leaves 0.4)
const runs = ({ read: before, applied }) => {
  const lines = [...before.split('\n').filter(line => /soft \+=/.test(line)), applied.match(/if \((?:T\.)?lampAt[\s\S]*?\n {4}\}/)[0]];
  const code = pieces =>
    pieces
      .replace(/\b[TP]\./g, '')
      .replace(/vec3f?\(([\d.]+)\)/g, '$1')
      .replace(/\b(?:vec3|let) (?=\w+ =)/g, 'var ');
  return new Function(
    'lampsHere',
    `var lampAt = { w: 1 }, soft = 0.2, sunColor = 0.9, n = 0, sunDir = 0, dot = () => 0.5, max = Math.max, shade = 0.4, albedo = 0.3, c;
    ${code(lines[0])} c = albedo * (sunColor * 0.5 + soft) * shade; ${code(lines[1])} return c;`
  );
};
for (const [name, finish] of Object.entries({ GLSL: FINISH_GLSL, WGSL: FINISH_WGSL })) {
  const lit = runs(finish);
  near(lit(0), 0.3 * 0.65 * 0.4, 1e-9, `${name}: as it was where no lamp reaches`);
  near(lit(1.5), 0.3 * (0.65 * 0.4 + 1.5), 1e-9, `${name}: a lamp is as bright in a shadow`);
}
globalThis.GPUShaderStage ||= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
await import('../public/js/gpu/programs-ground.js');
const glow = families.find(({ name }) => name === 'groundGlow');
assert(glow?.match(night.root.material), 'the glow has its twin for WebGPU');
assert(glow.code(night.root.material, false).includes('soft * soft * soft * smoothstep(0.0, 0.6, v.vOver) * leftAt(v.vPlace)'));
assert(night.root.material.fragmentShader.includes('soft * soft * soft * smoothstep(0.0, 0.6, vOver) * leftAt(vPlace)'));
// a sheet faces the eye from every side, also where the way it is drawn out along is the one the eye looks along
const Vec = THREE.Vector3,
  facesOf = source => {
    const steps = source
      .slice(source.search(/(?:vec3|let) seen = /), source.search(/(?:float|let) drawn = /))
      .replace(/\b[iP]\./g, '')
      .replace(/normalize\(([\w.]+) - ([\w.]+)\)/, 'normalize(minus($1, $2))')
      .replace(/\b(?:vec3|let|var) (?=\w+ = )/g, 'var ');
    return new Function('center', 'cameraPosition', 'way', `with (this) { ${steps} return [across, along]; }`);
  },
  MATH = {
    minus: (one, other) => one.clone().sub(other),
    normalize: value => value.clone().divideScalar(value.length()),
    cross: (one, other) => one.clone().cross(other),
    dot: (one, other) => one.dot(other),
    select: (no, yes, is) => (is ? yes : no),
    abs: Math.abs,
    vec3: (...parts) => new Vec(...parts),
    vec3f: (...parts) => new Vec(...parts)
  };
for (const [name, source] of Object.entries({ GLSL: night.root.material.vertexShader, WGSL: glow.code(night.root.material, false) }))
  for (const way of [new Vec(0, 0, 8), new Vec(1, 0, 0), new Vec(0, 1, 0)])
    for (const side of [1, -1]) {
      const seen = way.clone().normalize().multiplyScalar(side),
        found = facesOf(source).call(MATH, { xyz: seen.clone().multiplyScalar(90) }, new Vec(), { xyz: way });
      for (const edge of [...found, found[0].clone().cross(found[1])]) near(edge.length(), 1, 1e-9, `${name}: seen along ${way.toArray()}`);
      found.forEach(edge => near(edge.dot(seen), 0, 1e-9, `${name}: it faces the eye`));
    }

// the glow knows how the ground under it lies, so that it can fade toward it
const overOf = x => lampsOf(MUSHROOM, [thing('Mushroom', x, 0)]).glows[0].over;
overOf(0).forEach((value, i) => near(value, [0, 0, 8, 1][i], 1e-9, 'over flat ground'));
const [west, , high] = overOf(3000);
near(-west / high, 0.5, 1e-9, 'on a slope it faces as the slope does');
near(Math.hypot(west, high), 8 / Math.hypot(0.5, 1), 1e-9, 'and its middle is as near to the ground as it is there');
night.dispose();
console.log('ground lamps ok');
