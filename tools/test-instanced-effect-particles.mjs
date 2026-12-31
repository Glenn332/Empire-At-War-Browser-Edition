// Particles drawn with a mod's own effect are laid out by the graphics card, from 68 bytes each. The shaders' own layout
// code (GLSL and WGSL) is run here and compared with the layout the page used to work out for every vertex.
import assert from 'node:assert/strict';

globalThis.Worker = class {
  postMessage() {}
  terminate() {}
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { Batch, EffectBatch } = await import('../public/js/particles.js');
const { compileEffectBytes, particleEffect } = await import('../public/js/d3d9/material.js');
const { fourcc } = await import('../public/js/d3d9/shadercode.js');
const { families } = await import('../public/js/gpu/programs.js');

// --- compiled effects as the shader compiler writes them

const bytesOf = words => new Uint8Array(Uint32Array.from(words).buffer);
const textBytes = text => {
  const bytes = new Uint8Array((text.length + 4) & ~3);
  bytes.set(new TextEncoder().encode(text));
  return bytes;
};

// constants: [name, register set (2 float, 3 sampler), register, count, type info (class, type, rows, columns)]
function constantTable(constants) {
  const HEAD = 28,
    names = HEAD + constants.length * 36;
  let end = names;
  const at = constants.map(([name]) => {
    const start = end;
    end += textBytes(name).length;
    return start;
  });
  const bytes = new Uint8Array(end),
    view = new DataView(bytes.buffer);
  view.setUint32(0, HEAD, true);
  view.setUint32(12, constants.length, true);
  view.setUint32(16, HEAD, true);
  constants.forEach(([name, set, index, count, info], i) => {
    const entry = HEAD + i * 20,
      type = HEAD + constants.length * 20 + i * 16;
    view.setUint32(entry, at[i], true);
    [set, index, count].forEach((value, k) => view.setUint16(entry + 4 + k * 2, value, true));
    view.setUint32(entry + 12, type, true);
    info.forEach((value, k) => view.setUint16(type + k * 2, value, true));
    bytes.set(textBytes(name), at[i]);
  });
  const words = new Uint32Array(bytes.buffer);
  return [0xfffe | ((words.length + 1) << 16), fourcc('CTAB'), ...words];
}

const register = (type, index) => (0x80000000 | ((type & 7) << 28) | ((type & 0x18) << 8) | index) >>> 0;
const to = (type, index, mask = 15) => (register(type, index) | (mask << 16)) >>> 0;
const from = (type, index) => (register(type, index) | (0xe4 << 16)) >>> 0;
const declare = (usage, index) => [31, (0x80000000 | usage) >>> 0, to(1, index)];
const END = 0x0000ffff;
// vs_1_1: the position projected, the colour and texture coordinate handed on (the normal and tangent read as well)
const VERTEX = [
  0xfffe0101,
  ...constantTable([['m_worldViewProj', 2, 0, 4, [3, 3, 4, 4, 1, 0]]]),
  ...declare(0, 0),
  ...declare(3, 1),
  ...declare(5, 2),
  ...declare(10, 3),
  ...declare(6, 4),
  ...[20, to(4, 0), from(1, 0), from(2, 0)],
  ...[1, to(5, 0), from(1, 3)],
  ...[1, to(6, 0, 3), from(1, 2)],
  ...[1, to(6, 1), from(1, 1)],
  ...[1, to(6, 2), from(1, 4)],
  END
];
// ps_1_1: the texture times the colour
const PIXEL = [
  0xffff0101,
  ...constantTable([['BaseSampler', 3, 0, 1, [4, 12, 1, 1, 1, 0]]]),
  66,
  to(3, 0),
  5,
  to(0, 0),
  from(1, 0),
  from(3, 0),
  END
];

// An effect of one pass alpha blended, with these shaders (null: the fixed function).
function effectFile(vertex, pixel) {
  const pool = [];
  let size = 0;
  const put = bytes => {
    pool.push(bytes);
    size += bytes.length;
    return size - bytes.length;
  };
  const name = text => put(new Uint8Array([...bytesOf([text.length + 1]), ...textBytes(text)]));
  const none = put(bytesOf([0]));
  const number = value => [put(bytesOf([2, 0, none, none, 0, 1, 1])), put(bytesOf([value]))];
  const object = (type, id) => [put(bytesOf([type, 4, none, none, 0])), put(bytesOf([id]))];
  const matrix = [put(bytesOf([3, 2, name('m_worldViewProj'), name('WORLDVIEWPROJECTION'), 0, 4, 4])), put(bytesOf(Array(16).fill(0)))];
  const states = [
    [0x92, 0, ...object(16, 1)],
    [0x93, 0, ...object(15, 2)],
    [3, 0, ...number(0)],
    [13, 0, ...number(1)],
    [6, 0, ...number(5)],
    [7, 0, ...number(6)]
  ];
  const technique = name('t0'),
    pass = name('t0_p0');
  const shaders = [vertex, pixel].flatMap((tokens, i) => (tokens ? [0, 0, 0xffffffff, i, 0, tokens.length * 4, ...tokens] : []));
  const table = [
    1,
    1,
    0,
    3,
    ...matrix,
    0,
    0,
    technique,
    0,
    1,
    pass,
    0,
    states.length,
    ...states.flat(),
    0,
    (vertex ? 1 : 0) + (pixel ? 1 : 0)
  ];
  const file = [...bytesOf([0xfeff0901, size]), ...pool.flatMap(bytes => [...bytes]), ...bytesOf([...table, ...shaders])];
  return new Uint8Array(file);
}

const effects = {
  'its own shaders': compileEffectBytes(effectFile(VERTEX, PIXEL), 'PrimAlpha.fx', 3),
  'the fixed function': compileEffectBytes(effectFile(null, null), 'PrimAlpha.fx', 3)
};
assert.ok(effects['its own shaders'].vertex.program && effects['its own shaders'].pixel.program, 'the shaders were read');
assert.ok(effects['the fixed function'].vertex.fixed && effects['the fixed function'].pixel.fixed, 'the fixed pass was read');

// --- the batch

const frameData = new Float32Array(16 * 8);
frameData.set([12, -7, 3, 0.7, -0.4, 0.25], 5 * 8);
const frames = { value: new THREE.DataTexture(frameData, 2, 16, THREE.RGBAFormat, THREE.FloatType) };
const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
const INSTANCED = { center: 4, tint: 4, cell: 4, slot: 1, dir: 4 };

const batch = new EffectBatch(particleEffect(effects['its own shaders']), texture, false, frames);
assert.ok(batch instanceof Batch);
assert.equal(EffectBatch.prototype.place, undefined, 'nothing is laid out in the page');
assert.equal(batch.mesh.frustumCulled, false);
assert.equal(batch.mesh.renderOrder, 3);
assert.equal(batch.material.depthTest, true);
assert.equal(batch.material.depthWrite, false);
assert.equal(batch.material.blending, THREE.NormalBlending);

const checkGeometry = () => {
  const geometry = batch.mesh.geometry;
  assert.ok(geometry.isInstancedBufferGeometry);
  assert.deepEqual([...geometry.attributes.position.array], [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 'one quad');
  assert.deepEqual([...geometry.index.array], [0, 1, 2, 0, 2, 3]);
  const instanced = new Set(Object.values(geometry.attributes).filter(attribute => attribute.isInstancedBufferAttribute));
  for (const [name, size] of Object.entries(INSTANCED)) {
    assert.equal(geometry.attributes[name].itemSize, size, name);
    assert.ok(instanced.has(geometry.attributes[name]), name + ' is per particle');
  }
  assert.deepEqual(Object.keys(geometry.attributes).sort(), ['cell', 'center', 'dir', 'particleTint', 'position', 'slot', 'tint']);
  assert.equal(geometry.attributes.particleTint, geometry.attributes.tint, 'one buffer under both names');
  assert.equal(
    [...instanced].reduce((sum, attribute) => sum + attribute.itemSize * 4, 0),
    68,
    'bytes per particle'
  );
};
checkGeometry();
const some = (n, per, value) => new Float32Array(n * per).fill(value);
const set = (n, stretch) => batch.set(n, some(n, 4, 1), some(n, 4, 2), some(n, 4, 3), some(n, 1, -1), stretch ? some(n, 4, 9) : null);
const dir = () => batch.mesh.geometry.attributes.dir;

set(10, true);
assert.equal(batch.count, 10);
assert.equal(batch.mesh.geometry.instanceCount, 10);
assert.equal(batch.mesh.visible, true);
assert.ok(
  dir()
    .array.subarray(0, 40)
    .every(value => value === 9)
);
let version = dir().version;
set(3, false);
assert.equal(batch.mesh.geometry.instanceCount, 3);
assert.ok(
  dir().array.every(value => value === 0),
  'no stretch is left over, in the places still empty either'
);
assert.ok(dir().version > version && !dir().updateRanges.length, 'all of it is sent again');
version = dir().version;
set(10, false);
assert.equal(dir().version, version, 'and only once');
set(700, true);
checkGeometry();
assert.equal(batch.mesh.geometry.instanceCount, 700);
assert.ok(batch.mesh.geometry.attributes.center.count >= 700, 'it grows');
batch.set(0);
assert.equal(batch.mesh.visible, false);
assert.equal(batch.mesh.geometry.instanceCount, 0);
let gone = 0;
for (const thing of [batch.mesh.geometry, batch.material]) thing.addEventListener('dispose', () => gone++);
batch.dispose();
assert.equal(gone, 2);

// --- the programs

const family = m => families.find(f => f.match(m));
const names = (source, pattern) => [...source.matchAll(pattern)].map(match => match[1]);
const unique = (list, what) => assert.equal(new Set(list).size, list.length, 'declared once: ' + what + ' ' + list);
const balanced = (source, what) => {
  const open = [];
  for (const c of source.replace(/\/\/.*$/gm, '')) {
    if ('({['.includes(c)) open.push(c);
    else if (')}]'.includes(c)) assert.equal(open.pop(), '({['[')}]'.indexOf(c)], 'brackets of ' + what);
  }
  assert.equal(open.length, 0, 'brackets of ' + what);
};
const globalsOf = (source, kind) =>
  [...source.matchAll(new RegExp(`^\\s*${kind} (?:highp )?\\w+ ([^;]+);`, 'gm'))].flatMap(match =>
    match[1].split(',').map(name => name.replace(/\[.*/, '').trim())
  );

function checkPrograms(what, compiled) {
  const plain = compiled.glsl.vertexShader;
  const drawn = particleEffect(compiled);
  assert.equal(particleEffect(compiled), drawn, 'translated once');
  assert.notEqual(drawn.id, compiled.id);
  assert.equal(compiled.glsl.vertexShader, plain, 'the effect itself is left for meshes');
  assert.match(plain, /attribute vec3 tangent;/);
  const { material } = new EffectBatch(drawn, texture, true, frames);
  assert.equal(material.depthTest, false, 'a particle without depth');

  const { vertexShader, fragmentShader } = material;
  balanced(vertexShader, 'GLSL vertex, ' + what);
  balanced(fragmentShader, 'GLSL fragment, ' + what);
  const attributes = globalsOf(vertexShader, 'attribute'),
    uniforms = [...globalsOf(vertexShader, 'uniform'), ...globalsOf(fragmentShader, 'uniform')];
  assert.deepEqual(attributes.filter(name => !/^(skin|instance)/.test(name)).sort(), ['cell', 'center', 'dir', 'particleTint', 'slot']);
  unique(globalsOf(vertexShader, 'uniform'), 'uniforms');
  for (const name of [...attributes, 'position', 'normal', 'uv']) assert.ok(!uniforms.includes(name), name + ' is not a uniform as well');
  for (const name of uniforms) assert.ok(name in material.uniforms || /^bone/.test(name), 'the material has ' + name);
  const main = vertexShader.slice(vertexShader.indexOf('void main'));
  assert.match(
    main,
    /^void main\(\) \{\s*vec3 position = sw_particlePosition\(\), normal = vec3\(0\.0\), tangent = vec3\(0\.0\), binormal = vec3\(0\.0\);/
  );
  assert.ok(main.indexOf('vec2 uv = sw_particleUv();') < main.indexOf('oPos = '));
  assert.ok(main.indexOf('vec4 color = particleTint;') < main.indexOf('sw_vertexColor = color;'));

  const fam = family(material);
  assert.equal(fam.name, 'd3d9Particle');
  const wgsl = fam.code(material, false);
  balanced(wgsl, 'WGSL, ' + what);
  unique(names(wgsl, /^(?:fn|struct|var<private>) (\w+)/gm), 'functions and structures');
  const bindings = [...wgsl.matchAll(/@group\((\d)\) @binding\((\d+)\) var(?:<[^>]*>)? (\w+): ([^;]+);/g)];
  unique(
    bindings.map(([, group, binding]) => group + '.' + binding),
    'bindings'
  );
  const own = bindings.filter(([, group]) => group === '1').map(([, , binding]) => +binding);
  assert.deepEqual(
    own.sort((a, b) => a - b),
    fam.layout.map(entry => entry.binding).sort((a, b) => a - b),
    'the layout has what the program reads'
  );
  const [, , framesAt, , framesType] = bindings.find(([, , , name]) => name === 'sw_frames');
  assert.equal(framesType, 'texture_2d<f32>');
  const entry = fam.layout.find(x => x.binding === +framesAt);
  assert.equal(entry.visibility & 1, 1, 'the vertex shader sees the frames');
  assert.equal(entry.texture.sampleType, 'unfilterable-float');
  const textured = fam.layout.filter(x => x.texture);
  assert.equal(fam.textures(material).length, textured.length);
  assert.equal(fam.textures(material)[textured.indexOf(entry)], frames.value);

  const input = wgsl.match(/struct ParticleIn \{([^}]+)\}/)[1];
  const read = [...input.matchAll(/@location\((\d+)\) \w+: (f32|vec(\d)f)/g)].map(([, location, , size]) => [+location, +(size || 1)]);
  const { vertex, instance } = fam.attributes(material, false);
  assert.deepEqual(
    read,
    [...vertex, ...instance].map(([, size, location]) => [location, size]),
    'the buffers feed what the program reads'
  );
  assert.deepEqual(Object.fromEntries(instance.map(([name, size]) => [name, size])), INSTANCED);
  const between = wgsl.match(/struct VOut \{([^}]+)\}/)[1];
  unique(names(between, /@location\((\d+)\)/g), 'values between the shaders');
  assert.match(wgsl, /@vertex fn vs\(p: ParticleIn\) -> VOut \{\s*let i = sw_particle\(p\);/);
  assert.ok(!/\bi\.ii\b/.test(wgsl));

  // the same effect on a mesh keeps its own family
  assert.equal(family({ isShaderMaterial: true, defines: { D3D9_EFFECT: 2 }, uniforms: { sw_wgsl: {} } }).name, 'd3d9Effect');
  return { vertexShader, wgsl };
}
const programs = Object.entries(effects).map(([what, compiled]) => checkPrograms(what, compiled));

// --- the layout: the shaders' own functions run by a small interpreter

const zip = (a, b, f) => {
  if (Array.isArray(a)) return a.map((x, i) => zip(x, Array.isArray(b) ? b[i] : b, f));
  return Array.isArray(b) ? b.map(y => zip(a, y, f)) : f(a, b);
};
const times = (a, b) =>
  Array.isArray(a?.[0]) ? a[0].map((_, r) => a.reduce((sum, column, k) => sum + column[r] * b[k], 0)) : zip(a, b, (x, y) => x * y);
const OPERATORS = [
  { '<': (a, b) => a < b, '>': (a, b) => a > b, '>=': (a, b) => a >= b },
  { '+': (a, b) => zip(a, b, (x, y) => x + y), '-': (a, b) => zip(a, b, (x, y) => x - y) },
  { '*': times, '/': (a, b) => zip(a, b, (x, y) => x / y) }
];
const vector =
  size =>
  (...parts) => {
    const all = parts.flat();
    return all.length === 1 ? Array(size).fill(all[0]) : all.slice(0, size);
  };
const texel = (data, [x, y]) => [...data.subarray((y * 2 + x) * 4, (y * 2 + x) * 4 + 4)];
const BUILT_IN = {
  cos: Math.cos,
  sin: Math.sin,
  max: Math.max,
  min: Math.min,
  int: Math.trunc,
  i32: Math.trunc,
  length: v => Math.hypot(...v),
  normalize: v => v.map(x => x / Math.hypot(...v)),
  clamp: (x, low, high) => Math.min(Math.max(x, low), high),
  select: (no, yes, when) => (when ? yes : no),
  mat3: m => m.slice(0, 3).map(column => column.slice(0, 3)),
  texelFetch: texel,
  textureLoad: texel,
  textureDimensions: data => ({ x: 2, y: data.length / 8 }),
  vec2: vector(2),
  vec3: vector(3),
  vec4: vector(4),
  ivec2: vector(2),
  vec2f: vector(2),
  vec3f: vector(3),
  vec4f: vector(4),
  vec2i: vector(2),
  VIn: (position, normal, uv, tangent, binormal, color) => ({ position, normal, uv, tangent, binormal, color })
};

// What the function `name` of `source` returns, given the globals or arguments in `scope`.
function run(source, name, scope) {
  const start = source.search(new RegExp(`^\\w+ ${name}\\(`, 'm'));
  assert.ok(start >= 0, 'function ' + name);
  const body = source.slice(source.indexOf('{', start)).split(/^\}/m)[0] + '}';
  const tokens = body.match(/\d+\.?\d*(?:e-?\d+)?|\w+|>=|[^\s\w]/g),
    values = { ...scope };
  let at = 0;
  const peek = () => tokens[at],
    accept = token => peek() === token && !!++at,
    expect = token => assert.ok(accept(token), `${token} expected, ${tokens.slice(at - 3, at + 4).join(' ')}`);
  const list = close => {
    const out = [];
    while (!accept(close)) {
      out.push(expression());
      accept(',');
    }
    return out;
  };
  const primary = () => {
    const token = tokens[at++];
    let value;
    if (token === '-') return zip(primary(), -1, (x, y) => x * y);
    if (token === '(') {
      value = expression();
      expect(')');
    } else if (/^\d/.test(token)) value = +token;
    else if (accept('(')) {
      assert.ok(BUILT_IN[token], 'function ' + token);
      value = BUILT_IN[token](...list(')'));
    } else {
      assert.ok(token in values, 'value ' + token);
      value = values[token];
    }
    for (;;) {
      if (accept('[')) {
        value = value[expression()];
        expect(']');
      } else if (accept('.')) {
        const field = tokens[at++];
        if (!Array.isArray(value)) value = value[field];
        else value = field.length === 1 ? value['xyzw'.indexOf(field)] : [...field].map(c => value['xyzw'.indexOf(c)]);
        assert.notEqual(value, undefined, 'field ' + field);
      } else return value;
    }
  };
  const binary = level => {
    if (level === OPERATORS.length) return primary();
    let value = binary(level + 1);
    while (Object.hasOwn(OPERATORS[level], peek())) value = OPERATORS[level][tokens[at++]](value, binary(level + 1));
    return value;
  };
  const expression = () => {
    const value = binary(0);
    if (!accept('?')) return value;
    const yes = expression();
    expect(':');
    const no = expression();
    return value ? yes : no;
  };
  const skip = () => {
    let depth = 0;
    do depth += { '{': 1, '}': -1 }[tokens[at++]] || 0;
    while (depth);
  };
  const block = () => {
    expect('{');
    while (!accept('}')) {
      if (accept('return')) return { value: expression() };
      if (accept('if')) {
        const when = expression();
        if (!when) skip();
        else {
          const returned = block();
          if (returned) return returned;
        }
        continue;
      }
      if (/^(let|var|float|vec[234])$/.test(peek())) at++;
      do {
        const target = tokens[at++];
        expect('=');
        values[target] = expression();
      } while (accept(','));
      expect(';');
    }
    return null;
  };
  return block().value;
}

// The layout of one particle's corner as the page worked it out before.
function laidOut(camera, F, [x, y, z, size], [column, row, cell, spin], slot, [dx, dy, dz, stretch], [px, py]) {
  const cw = camera.matrixWorld.elements,
    V = camera.matrixWorldInverse.elements,
    P = camera.projectionMatrix.elements;
  if (slot >= 0) {
    const o = ((slot + 0.5) | 0) * 8;
    const [cr, co, cq] = [3, 4, 5].map(k => Math.cos(F[o + k])),
      [sr, so, sq] = [3, 4, 5].map(k => Math.sin(F[o + k]));
    const lx = x * co + z * so,
      rz = z * co - x * so;
    const ly = y * cq + rz * sq,
      lz = rz * cq - y * sq;
    x = F[o] + cr * lx - sr * ly;
    y = F[o + 1] + sr * lx + cr * ly;
    z = F[o + 2] + lz;
  }
  let ux = 0,
    uy = 0,
    long = 1;
  if (stretch > 0) {
    const [vx, vy, vz] = [0, 1, 2].map(k => V[k] * dx + V[4 + k] * dy + V[8 + k] * dz);
    const sp = Math.hypot(vx, vy);
    if (sp > 0) {
      const m = [0, 1, 2].map(k => V[k] * x + V[4 + k] * y + V[8 + k] * z + V[12 + k]);
      const k = 100 / Math.hypot(vx, vy, vz),
        n = [m[0] + vx * k, m[1] + vy * k, m[2] + vz * k];
      const seen = (v, r) => P[r] * v[0] + P[4 + r] * v[1] + P[8 + r] * v[2] + P[12 + r];
      const ex = (seen(n, 0) / seen(n, 3) - seen(m, 0) / seen(m, 3)) / P[0],
        ey = (seen(n, 1) / seen(n, 3) - seen(m, 1) / seen(m, 3)) / P[5],
        el = Math.hypot(ex, ey);
      if (el > 0) {
        ux = ex / el;
        uy = ey / el;
        long = 1 + (stretch * sp) / Math.max(sp, 1);
      }
    }
  }
  let ox, oy;
  if (ux || uy) {
    const a = 0.5 * (px + py),
      b = 0.5 * (py - px),
      m = b > 0 ? long : 1;
    ox = (-a * uy - b * m * ux) * size;
    oy = (a * ux - b * m * uy) * size;
  } else {
    ox = (px * Math.cos(spin) - py * Math.sin(spin)) * size;
    oy = (px * Math.sin(spin) + py * Math.cos(spin)) * size;
  }
  return {
    position: [x + cw[0] * ox + cw[4] * oy, y + cw[1] * ox + cw[5] * oy, z + cw[2] * ox + cw[6] * oy],
    uv: [(column + px * 0.5 + 0.5) * cell, (row + 0.5 - py * 0.5) * cell]
  };
}

const camera = new THREE.PerspectiveCamera(50, 1.6, 1, 1000);
camera.up.set(0, 0, 1);
camera.position.set(60, -110, 70);
camera.lookAt(4, 2, 0);
camera.updateMatrixWorld();
const columns = m => [0, 4, 8, 12].map(k => m.elements.slice(k, k + 4));
const view = columns(camera.matrixWorldInverse),
  proj = columns(camera.projectionMatrix);
const cases = {
  'in the world': { slot: -1, cell: [0, 0, 1, 0], dir: [0, 0, 0, 0] },
  turned: { slot: -1, cell: [1, 2, 0.25, 0.9], dir: [0, 0, 0, 0] },
  stretched: { slot: -1, cell: [3, 1, 0.25, 0.9], dir: [6, -2, 1.5, 0.8] },
  'stretched, slow': { slot: -1, cell: [0, 0, 1, 0], dir: [0.1, 0.2, -0.1, 2] },
  'stretch without motion': { slot: -1, cell: [0, 0, 1, 0.4], dir: [0, 0, 0, 1] },
  'carried by its system': { slot: 5, cell: [0, 1, 0.5, -1.3], dir: [0, 0, 0, 0] },
  'carried and stretched': { slot: 5, cell: [0, 1, 0.5, 0], dir: [-3, 4, 2, 0.5] },
  'carried by the first slot': { slot: 0, cell: [0, 0, 1, 0], dir: [0, 0, 0, 0] }
};
const center = [8, -5, 6, 3.5],
  tint = [0.2, 0.4, 0.6, 0.8];
const close = (got, wanted, what) => {
  assert.equal(got.length, wanted.length, what);
  got.forEach((value, k) => assert.ok(Math.abs(value - wanted[k]) < 1e-5, `${what}: ${got} for ${wanted}`));
};
for (const { vertexShader, wgsl } of programs)
  for (const [what, { slot, cell, dir }] of Object.entries(cases))
    for (const corner of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1]
    ]) {
      const wanted = laidOut(camera, frameData, center, cell, slot, dir, corner);
      const attributes = { center, cell, slot, dir, sw_frames: frameData };
      const glsl = { ...attributes, position: [...corner, 0], viewMatrix: view, projectionMatrix: proj };
      close(run(vertexShader, 'sw_particlePosition', glsl), wanted.position, 'GLSL position, ' + what);
      close(run(vertexShader, 'sw_particleUv', glsl), wanted.uv, 'GLSL texture coordinate, ' + what);
      const out = run(wgsl, 'sw_particle', { P: { view, proj }, p: { ...attributes, tint, corner: [...corner, 0] }, sw_frames: frameData });
      close(out.position, wanted.position, 'WGSL position, ' + what);
      close(out.uv, wanted.uv, 'WGSL texture coordinate, ' + what);
      assert.deepEqual(out.color, tint);
      for (const name of ['normal', 'tangent', 'binormal']) assert.deepEqual(out[name], [0, 0, 0], name);
    }

console.log('instanced effect particles: ok');
