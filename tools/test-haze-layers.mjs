// Layers of haze by height (<Layer> in an <Air>, hazelayers.js): which rows count, and what the shaders make of them. Their own
// code, GLSL and WGSL, is run here and compared with the haze added up step by step along the way from the eye.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BoxGeometry, Mesh, ShaderMaterial } from 'three';
import { env } from '../public/js/gpu/env.js';
import { families } from '../public/js/gpu/programs.js';
import { lighting, programSources, resetLighting } from '../public/js/model.js';
import { parseXML } from '../public/js/xml.js';
import { environmentOf, readLights } from '../public/js/game/battletimes.js';
import { readWeathers, underWeather } from '../public/js/game/battleweather.js';
import { GroundSky, hazeLayersOf, setGroundLight } from '../public/js/game/groundlight.js';
import { readGroundLook } from '../public/js/game/groundlook.js';
import { DEPTHS_GLSL, DEPTHS_WGSL } from '../public/js/game/grounddepths.js';
import { HollowMist, hollowsOf } from '../public/js/game/hollowmist.js';
import { HAZE_LAYERS_GLSL, HAZE_LAYERS_WGSL, driftHazeLayers, readHazeLayers, setHazeLayers } from '../public/js/game/hazelayers.js';

const rowsOf = text => parseXML(`<Row>${text}</Row>`).child('Row'),
  lookOf = text => readGroundLook(rowsOf(text)),
  said = [],
  read = text => readHazeLayers(rowsOf(`<Air>${text}</Air>`).child('Air'), words => said.push(words)),
  GOOD = 'Spread="95" Hides_At="1400" Color="0.43 0.48 0.52"';

// ---- rows ----
assert.deepEqual(read(`<Layer Height="-235" ${GOOD} Sun="0.5" />`), [
  { isGround: false, height: -235, spread: 95, thick: 1 / 1400, most: 1, color: [0.43, 0.48, 0.52], sun: 0.5, patches: 0, drift: [0, 0] }
]);
const [low] = read(`<Layer Kind="ground" ${GOOD} Most="0.72" Patches="1" Drift="10" Drift_To="90" />`);
assert.deepEqual([low.isGround, low.height, low.most], [true, null, 0.72]);
assert(low.patches < 1 && Math.abs(low.drift[0]) < 1e-9 && Math.abs(low.drift[1] - 10) < 1e-9);
assert.equal(said.length, 0);
for (const wrong of [
  GOOD,
  'Height="5" Hides_At="1400" Color="1 1 1"',
  'Height="5" Spread="95" Color="1 1 1"',
  'Height="5" Spread="95" Hides_At="9" Color="red"'
])
  assert.deepEqual(read(`<Layer ${wrong} />`), [], wrong);
assert.equal(said.length, 4);
assert.equal(read(`<Layer Height="1" ${GOOD} />`.repeat(9)).length, 6);

// an <Air> with layers has haze and streaks that fly past only when it says so, one without has them as ever
assert.deepEqual([lookOf('<Air />').air, lookOf('<Air />').hazeLayers], [{ haze: 1, streaks: 1 }, []]);
assert.equal(lookOf(`<Air><Layer Height="1" ${GOOD} /></Air>`).air, null);
assert.deepEqual(lookOf(`<Air Haze="0.5"><Layer Height="1" ${GOOD} /></Air>`).air, { haze: 0.5, streaks: 0 });
assert.equal(lookOf('').hazeLayers.length, 0);

// those of the weather come before those of the time of day, and these before those of the look
const layer = height => `<Air><Layer Height="${height}" ${GOOD} /></Air>`,
  look = lookOf(layer(1)),
  lights = readLights(rowsOf(`<Light Time="Day" /><Light Time="Dusk">${layer(2)}</Light><Light Time="Night"><Air /></Light>`), []),
  [day, dusk, night] = lights.map(light => environmentOf({ environments: lights.map(({ time }) => ({ name: time })) }, light)),
  { rows } = readWeathers(
    parseXML(`<W Setting="Sky"><Weather Value="1" Name="Clear" /><Weather Value="2" Name="Haze">${layer(3)}</Weather></W>`).child('W')
  ),
  heightsOf = environment => hazeLayersOf(environment, look).map(({ height }) => height);
assert.deepEqual([heightsOf(null), heightsOf(day), heightsOf(dusk), heightsOf(night)], [[1], [1], [2], []]);
assert.deepEqual([heightsOf(underWeather(dusk, rows[0])), heightsOf(underWeather(dusk, rows[1]))], [[2], [3]]);

// ---- what the shaders get ----
const numbers = lighting.hazeLayers.value;

// WebGL sends nothing until a map has layers, and zeros once it has them no more
const material = new ShaderMaterial({ uniforms: { hazeLayers: lighting.hazeLayers } }),
  // (three.js's own code, which it does not export)
  [, sending] = readFileSync(new URL('../public/vendor/three/build/three.module.js', import.meta.url), 'utf8').match(
    /static upload\( gl, seq, values, textures \) (\{[\s\S]+?\n\t\})/
  ),
  upload = new Function('gl', 'seq', 'values', 'textures', sending),
  sentBy = ({ uniforms }) => {
    let sent = null;
    upload(null, [{ id: 'hazeLayers', setValue: (gl, value) => (sent = [...value]) }], uniforms, null);
    return sent;
  },
  copy = material.clone(),
  // what else a model of the sky has beside its dome
  star = new Mesh(new BoxGeometry(), material);
new GroundSky({}).dress({ meshByName: new Map([['STAR', star]]) }, { meshes: [] }, null);
setHazeLayers(lighting, []);
assert.equal(sentBy(material), null);
assert(star.material !== material && sentBy(star.material) === null, 'nor for a material of the sky');
setHazeLayers(lighting, [low]);
assert.deepEqual(sentBy(material), [...numbers]);
assert.equal(sentBy(material)[2], 5);
assert.deepEqual(sentBy(copy), [...numbers], 'a copy made before that too');
assert.deepEqual(sentBy(star.material), [...numbers]);
setHazeLayers(lighting, []);
assert(sentBy(material)?.every(value => value === 0));

setGroundLight(
  { lights: [0, 1, 2].map(() => ({ dir: [3, 4, 5], color: [0.8, 0.6, 0.4] })), ambient: [0.2, 0.2, 0.2] },
  { ...look, hazeLayers: [low] },
  -130
);
assert.deepEqual(
  [...numbers.slice(0, 3)].map(value => +value.toFixed(3)),
  [0.6, 0.8, 5]
);
assert.deepEqual([numbers[8], numbers[9]], [-130, -95], 'from the lowest ground up');
driftHazeLayers(lighting, [low], 3);
assert.equal(numbers[18], 30);
resetLighting();
assert.equal(lighting.hazeLayers.value, numbers, 'the same numbers, which the materials hold');
assert(
  numbers.every(value => value === 0),
  'none in the next battle'
);

// ---- the shaders, run ----
const zip = (a, b, f) =>
    Array.isArray(a) ? a.map((x, i) => f(x, Array.isArray(b) ? b[i] : b)) : Array.isArray(b) ? b.map(y => f(a, y)) : f(a, b),
  MATH = {
    add: (a, b) => zip(a, b, (x, y) => x + y),
    sub: (a, b) => zip(a, b, (x, y) => x - y),
    mul: (a, b) => zip(a, b, (x, y) => x * y),
    div: (a, b) => zip(a, b, (x, y) => x / y),
    part: (v, name) => (name.length === 1 ? v['xyzwrgba'.indexOf(name) % 4] : [...name].map(c => v['xyzwrgba'.indexOf(c) % 4])),
    vec:
      size =>
      (...parts) =>
        parts.flat().length === 1 ? Array(size).fill(parts.flat()[0]) : parts.flat(),
    length: v => Math.hypot(...v),
    dot: (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0),
    clamp: (x, least, most) => Math.min(most, Math.max(least, x)),
    inversesqrt: x => 1 / Math.sqrt(x),
    select: (no, yes, which) => (which ? yes : no),
    mix: (a, b, k) => zip(a, b, (x, y) => x + (y - x) * k),
    int: Math.trunc
  };
// An expression of a shader in JavaScript.
function expression(text) {
  const tokens = text.match(/\d+\.\d*(?:e-?\d+)?|\w+|[<>!=]=|&&|\|\||\S/g),
    take = wanted => {
      if (wanted) assert.equal(tokens[0], wanted, text);
      return tokens.shift();
    },
    LEVELS = [['&&'], ['<', '>', '<=', '>=', '==', '!='], ['+', '-'], ['*', '/']],
    NAMES = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div' };
  const list = end => {
    const all = [];
    while (tokens[0] !== end) {
      all.push(choice());
      if (tokens[0] === ',') take();
    }
    take(end);
    return all.join();
  };
  const choice = () => {
    const first = level(0);
    if (tokens[0] !== '?') return first;
    take('?');
    const yes = choice();
    take(':');
    return `(${first} ? ${yes} : ${choice()})`;
  };
  const level = at => {
    if (at === LEVELS.length) return single();
    let left = level(at + 1);
    while (LEVELS[at].includes(tokens[0])) {
      const sign = take(),
        right = level(at + 1);
      left = at > 1 ? `M.${NAMES[sign]}(${left}, ${right})` : `(${left} ${sign} ${right})`;
    }
    return left;
  };
  const single = () => {
    if (tokens[0] === '-') return take(), `M.mul(-1, ${single()})`;
    if (tokens[0] === '!') return take(), `!${single()}`;
    let made;
    if (tokens[0] === '(') take(), (made = `(${choice()})`), take(')');
    else made = take();
    for (;;) {
      if (tokens[0] === '.') take(), (made = /^P$/.test(made) ? take() : `M.part(${made}, '${take()}')`);
      else if (tokens[0] === '[') take(), (made = `${made}[${choice()}]`), take(']');
      else if (tokens[0] === '(') {
        take();
        const size = made.match(/^vec(\d)f?$/)?.[1],
          name = { inverseSqrt: 'inversesqrt', i32: 'int' }[made] || made;
        made = `${size ? `M.vec(${size})` : MATH[name] ? `M.${name}` : Math[name] ? `Math.${name}` : name}(${list(')')})`;
      } else return made;
    }
  };
  const made = choice();
  assert.equal(tokens.length, 0, text);
  return made;
}
// Splits at the commas that stand in no brackets.
const pieces = text => {
  let deep = 0;
  return text.split('').reduce(
    (all, c) => {
      deep += '([{'.includes(c) - ')]}'.includes(c);
      if (c === ',' && !deep) all.push('');
      else all[all.length - 1] += c;
      return all;
    },
    ['']
  );
};
function program(source, makes = 'layersTo, inLayers, layersClear', given = []) {
  const code = source
    .replace(/^uniform.*$/gm, '')
    .replace(
      /(?:fn|vec[234]|float) (\w+)\(([^)]*)\)(?: -> \w+)? \{/g,
      (_, name, inputs) =>
        `function ${name}(${inputs
          .split(',')
          .map(one => one.replace(/: \w+/, '').trim().split(' ').at(-1))
          .join()}) {`
    )
    .replace(
      /for \((?:int|var) i = (\d); i < ([^;]+); i \+= (\d)\)/g,
      (_, first, end, step) => `for (let i = ${first}; i < ${expression(end)}; i += ${step})`
    )
    .replace(/^( *(?:else )?)if \((.*?)\)( \{| return)/gm, (_, before, asked, after) => `${before}if (${expression(asked)})${after}`)
    .replace(/(^|[;{]) *(?:(float|bool|vec[234]|let|var) )?(\w+) ([-+*]?)= ([^;{]+)(?=;)/gm, (_, before, kind, name, sign, value) => {
      if (name === 'i') return _;
      const set = { '': '', '+': 'add', '*': 'mul' }[sign],
        parts = pieces(`${name} = ${value}`).map(part => {
          const [, own, made] = part.match(/^\s*(\w+) = ([\s\S]+)$/);
          return `${own} = ${set ? `M.${set}(${own}, ${expression(made)})` : expression(made)}`;
        });
      return `${before} ${kind ? 'let ' : ''}${parts.join(', ')}`;
    })
    .replace(/return ([^;]+);/g, (_, value) => `return ${expression(value)};`);
  return new Function('M', 'cameraPosition', 'hazeLayers', ...given, `${code}\nreturn { ${makes} };`);
}
const shaders = Object.entries({ GLSL: HAZE_LAYERS_GLSL, WGSL: HAZE_LAYERS_WGSL }).map(([name, source]) => [name, program(source)]);

// The same added up step by step.
function summed(layers, eye, place, lowest) {
  const STEPS = 40000,
    far = Math.hypot(...place.map((value, i) => value - eye[i]));
  let all = 0,
    hides = 0,
    color = [0, 0, 0];
  for (const { isGround, height, spread, thick, most, color: own } of layers) {
    let much = 0;
    for (let i = 0; i < STEPS; i++) {
      const up = (eye[2] + ((i + 0.5) / STEPS) * (place[2] - eye[2]) - (height ?? lowest)) / spread;
      much += ((isGround ? Math.exp(-Math.max(0, up)) : (1 + up * up) ** -1.5) * thick * far) / STEPS;
    }
    all += much;
    hides += much * most;
    color = color.map((value, i) => value + much * own[i]);
  }
  return [...color.map(value => value / all), ((1 - Math.exp(-all)) * hides) / all];
}
const four = read(
    '<Layer Height="70" Spread="130" Hides_At="5000" Color="0.58 0.64 0.69" /><Layer Height="-235" Spread="95" Hides_At="1430" Color="0.43 0.48 0.52" /><Layer Height="-690" Spread="70" Hides_At="1250" Color="0.11 0.165 0.19" /><Layer Height="-1075" Spread="45" Hides_At="900" Color="0.075 0.12 0.135" />'
  ),
  ground = read('<Layer Kind="Ground" Spread="380" Hides_At="5200" Most="0.72" Color="0.6 0.66 0.7" />'),
  LOWEST = -130,
  uniforms = () => Array.from({ length: numbers.length / 4 }, (_, i) => [...numbers.slice(i * 4, i * 4 + 4)]);
for (const layers of [four, ground, [...ground, four[0]]]) {
  setHazeLayers(lighting, layers, { lowest: LOWEST });
  for (const [eye, place] of [
    [
      [0, 0, 400],
      [3000, 500, -1100]
    ],
    [
      [0, 0, -235],
      [900, 0, -235]
    ],
    [
      [0, 0, -235],
      [0, 6000, -235.4]
    ],
    [
      [10, 20, -900],
      [500, 20, 300]
    ],
    [
      [0, 0, 60],
      [12, 0, 58]
    ],
    [
      [0, 0, -400],
      [2500, 0, 200]
    ]
  ])
    for (const [name, make] of shaders) {
      const shader = make(MATH, eye, uniforms()),
        got = shader.layersTo(place),
        wanted = summed(layers, eye, place, LOWEST);
      got.forEach((value, i) =>
        assert(Math.abs(value - wanted[i]) < 0.003, `${name} ${layers.length} ${eye} ${place}: ${got} is about ${wanted}`)
      );
      assert(Math.abs(shader.layersClear(place) - (1 - got[3])) < 1e-9);
      assert(Math.abs(shader.inLayers([1, 0, 0], place)[0] - (1 + (got[0] - 1) * got[3])) < 1e-9);
    }
}
// two thirds are hidden where the row says so, and never more than the most
setHazeLayers(lighting, ground, { lowest: 0 });
for (const [, make] of shaders) {
  const hidden = far => make(MATH, [0, 0, 0], uniforms()).layersTo([far, 0, 0])[3];
  assert(Math.abs(hidden(5200) / 0.72 - 0.632) < 0.01);
  assert(hidden(90000) < 0.72001 && hidden(90000) > 0.71);
}
// toward the sun it takes on some of its light, and patches make it thicker here and thinner there
setHazeLayers(lighting, [{ ...four[1], sun: 1, patches: 0.6 }], { sun: { dir: [1, 0, 1], color: [1, 0.8, 0.6] } });
for (const [, make] of shaders) {
  const shader = make(MATH, [0, 0, -200], uniforms()),
    red = place => shader.layersTo(place)[0];
  assert(Math.abs(red([900, 0, -235]) - 0.68) < 0.001 && Math.abs(red([-900, 0, -235]) - 0.43) < 0.001);
  const shares = Array.from(
    { length: 40 },
    (_, i) => shader.layersTo([0, 0, -235].map((v, k) => (k === 2 ? v : 900 * Math.cos(i + k * 1.57))))[3]
  );
  assert(Math.max(...shares) > Math.min(...shares) + 0.05);
}
// none asked for
setHazeLayers(lighting, []);
for (const [, make] of shaders) {
  const shader = make(MATH, [0, 0, 0], uniforms());
  assert.deepEqual([shader.inLayers([1, 2, 3], [9, 9, 9]), shader.layersClear([9, 9, 9])], [[1, 2, 3], 1]);
}
// ---- a model in the shade ----
// (the last lines of a lit model's shaders, run: haze before it covers it in the shade as in the sun)
env.programSources = programSources;
env.lighting = lighting;
const LAST = /tinted\(col, v\.?[vT]\w+\);[^#]*?\n(?: *#ifdef FOW_DIM[^#]*#endif)?([^#]*?)\n *(?:#ifdef ALPHA|return vec4f\(col)/,
  TINT = [0.3, 0.4, 0.5],
  FOG = [0.5, 0.6, 0.7],
  model = families
    .find(({ name }) => name === 'model')
    .code(new ShaderMaterial({ vertexShader: programSources.VERT, fragmentShader: programSources.FRAG, uniforms: {} }), false);
for (const [name, ahead, text] of [
  ['GLSL', DEPTHS_GLSL, programSources.FRAG],
  ['WGSL', DEPTHS_WGSL, model]
]) {
  const lines = text
      .match(LAST)[1]
      .replace(/ *\/\/.*$/gm, '')
      .replace(/^( *if .*\)) (col [^;]+;)$/gm, '$1 { $2 }')
      .replace(/\b(?:v\.)?vWorldPos/g, 'place'),
    make = program(`${ahead}\nvec3 ended(vec3 col, vec3 place) {\n${lines}\nreturn col;\n}`, 'ended, inLayers', [
      'depths',
      'deepHaze',
      'deepShade',
      'fogTint',
      'shadowTint',
      'mapShadow',
      'own',
      'shadowLit',
      'haze',
      'throughCloud'
    ]),
    drawn = (shadowLit, clear, place = [900, 0, -235]) => {
      const nothing = [0, 0, 0, 0],
        shader = make(
          MATH,
          [0, 0, -235],
          uniforms(),
          nothing,
          nothing,
          nothing,
          FOG,
          TINT,
          true,
          [1, 1, 1, 0],
          shadowLit,
          () => clear,
          () => 1
        );
      return [shader.ended([0.6, 0.5, 0.4], place), shader];
    },
    alike = (got, wanted, why) =>
      got.forEach((value, i) => assert(Math.abs(value - wanted[i]) < 1e-6, `${name} ${why}: ${got}, not ${wanted}`)),
    color = [0.6, 0.5, 0.4],
    shaded = color.map((value, i) => value * TINT[i]);
  setHazeLayers(lighting, [four[1]], { lowest: LOWEST });
  for (const clear of [1, 0.4, 0]) {
    const [sun] = drawn(1, clear),
      [shade, { inLayers }] = drawn(0, clear);
    alike(sun, MATH.mix(FOG, inLayers(color, [900, 0, -235]), clear), 'in the sun');
    alike(shade, MATH.mix(FOG, inLayers(shaded, [900, 0, -235]), clear), 'in the shade');
  }
  alike(drawn(0, 1, [90000, 0, -235])[0], four[1].color, 'far behind them');
  // without layers the shadow comes last
  setHazeLayers(lighting, []);
  for (const clear of [1, 0.4, 0]) alike(drawn(0, clear)[0], MATH.mul(MATH.mix(FOG, color, clear), TINT), 'without layers');
}
// ---- mist in hollows ----
assert.equal(lookOf('<Air />').mist, null);
assert.equal(lookOf('<Air><Mist /></Air>').air, null);
const ditch = { halfX: 4000, halfY: 3000, surfaceAt: (x, y) => (Math.abs(x - 1000) < 250 ? -80 : 0) + y * 0 },
  { mist: wisps } = lookOf('<Air><Mist Color="0.2 0.3 0.4" Drift="20" /></Air>'),
  hollows = hollowsOf(ditch, wisps);
assert(
  hollows.length > 5 && hollows.filter(({ share }) => share > 0.9).every(({ x, z }) => Math.abs(x - 1000) < 250 && z < 0),
  'in the ditch'
);
assert(
  hollowsOf({ ...ditch, surfaceAt: (x, y) => x + y }, wisps).every(({ share }) => share < 0.5),
  'a slope is no hollow'
);
// (in a narrow hollow it lies along it, and right beside a wall it is thin)
const narrow = hollowsOf({ ...ditch, surfaceAt: (x, y) => (Math.abs(x) < 70 ? -80 : 0) }, { ...wisps, around: 150 }).filter(
    ({ z }) => z < 0
  ),
  inMiddle = narrow.filter(({ x }) => Math.abs(x) < 20);
assert(inMiddle.length > 2 && inMiddle.every(({ share, turn }) => share > 0.9 && Math.abs(Math.cos(turn)) < 0.5), 'it fits its hollow');
assert(
  narrow.filter(({ x }) => Math.abs(x) > 40).every(({ share }) => share < 0.3),
  'and is thin where it cannot'
);
assert(
  hollows.every(({ x, y, z, size }) => z - size * 0.8 > ditch.surfaceAt(x, y)),
  'its middle is over the ground'
);
const unlit = new HollowMist(ditch, lookOf('<Air><Mist /></Air>').mist, 9000);
for (const light of [1, 0.1]) {
  lighting.ambient.value.setRGB(light, light, light);
  lighting.sunColor.value.setRGB(0, 0, 0);
  unlit.step(0, { x: -1000, y: 0, z: 200 });
  const shown = unlit.attributes[1].array[1];
  assert(Math.abs(shown - 0.8 * light) < 1e-6, 'without a colour it has the light of the day');
}
unlit.dispose();
const drawn = new HollowMist(ditch, wisps, 9000),
  centers = () => Array.from({ length: drawn.count }, (_, i) => [...drawn.attributes[0].array.slice(i * 4, i * 4 + 4)]),
  eye = { x: -1000, y: 0, z: 200 };
drawn.step(0, eye);
const before = centers();
drawn.step(10, eye);
assert.equal(before.length, hollows.length);
centers().forEach(([x, y], i) => {
  const gone = Math.hypot(x - before[i][0], y - before[i][1]);
  assert(gone <= 200.01 && Math.hypot(x - hollows[i].x, y - hollows[i].y) <= hollows[i].size * 1.21, 'it drifts, over its hollow');
});
drawn.step(10, { x: 90000, y: 0, z: 0 });
assert(!drawn.root.visible, 'none past the haze');
const [first] = before;
drawn.step(0, { x: first[0], y: first[1], z: first[2] });
assert.equal(drawn.count, before.length - 1, 'none right before the eye');
drawn.dispose();
console.log('haze layers ok');
