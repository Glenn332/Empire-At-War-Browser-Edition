// A planet portrait is drawn once: its textures are in by then, and none of them stays in memory for it.
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import * as THREE from 'three';

v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
let reads = 0,
  offline = false;
// a 2048x1024 DXT5 picture with every level, answered a moment later
const dds = () => {
  const sizes = [];
  for (let w = 2048, h = 1024; ; w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) {
    sizes.push(Math.ceil(w / 4) * Math.ceil(h / 4) * 16);
    if (w === 1 && h === 1) break;
  }
  const out = new DataView(new ArrayBuffer(128 + sizes.reduce((a, b) => a + b)));
  out.setUint32(0, 0x20534444, true);
  for (const [at, v] of [[4, 124], [8, 0x21007], [12, 1024], [16, 2048], [28, sizes.length], [76, 32], [80, 4], [84, 0x35545844]]) // prettier-ignore
    out.setUint32(at, v, true);
  return out.buffer;
};
globalThis.fetch = async input => {
  if (!/portrait_/i.test(String(input))) return new Response(null, { status: 404 });
  reads++;
  await new Promise(done => setTimeout(done, 5));
  if (offline) throw new Error('offline');
  return new Response(dds(), { status: 200 });
};

const { buildModel, setPlanetTextureCap } = await import('../public/js/model.js');
const { preparePlanetPortrait } = await import('../public/js/game/planetportrait.js');

const vertices = new Float32Array(3 * 8).map((_, i) => i % 5);
const model = {
  bones: [{ name: 'Root', parent: -1, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], visible: true }],
  proxies: [],
  meshes: [
    {
      name: 'Planet',
      bone: 0,
      bbox: [0, 0, 0, 4, 4, 4],
      subs: [
        {
          material: { shader: 'planet.fx', params: { BaseTexture: 'portrait_base.dds', NormalTexture: 'portrait_normal.dds' } },
          geometry: {
            format: 'alD3dVertNU2',
            stride: 32,
            vertices: new DataView(vertices.buffer),
            indices: new Uint16Array([0, 1, 2]),
            vertexCount: 3,
            indexCount: 3
          }
        }
      ]
    }
  ]
};

const bytes = t => (t.mipmaps || []).reduce((n, m) => n + (m.data?.byteLength || 0), 0);
const texturesOf = inst => {
  const out = new Set();
  inst.root.traverse(o => {
    for (const u of Object.values(o.material?.uniforms || {})) if (u.value?.isTexture && u.value.image?.width > 1) out.add(u.value);
  });
  return out;
};
// sends a texture the way the renderers do: one without its pictures asks for them, one with them lets them go
const onCard = new Set();
const send = t => {
  if (!bytes(t)) return onCard.has(t) || void t.image?.complete;
  onCard.add(t);
  t.onUpdate?.(t);
};
const renderer = { initTexture: send };
const settle = () => new Promise(done => setTimeout(done, 600));
const draw = inst => {
  for (const t of texturesOf(inst)) {
    assert(bytes(t) || onCard.has(t), 'a portrait is drawn with its textures in');
    send(t);
  }
};

const before = setPlanetTextureCap(1024);
const source = buildModel(model);
setPlanetTextureCap(before);
await settle();
const map = texturesOf(source);
assert.equal(map.size, 2);
map.forEach(send);
const readForMap = reads;

const small = await preparePlanetPortrait(source, { renderer });
draw(small.inst);
small.dispose();
await settle();
assert.deepEqual(texturesOf(small.inst), map, "a small portrait uses the map's own textures");
assert.equal(reads, readForMap, 'and reads no file');

// Whole portraits read the full pictures for one drawing. What the process holds afterwards is what stays for them.
const held = async () => {
  for (let i = 0; i < 3; i++) {
    await settle();
    gc();
  }
  return process.memoryUsage().arrayBuffers;
};
const openLarge = async () => {
  const large = await preparePlanetPortrait(source, { info: true, whole: true, renderer });
  for (const t of texturesOf(large.inst)) {
    assert.equal(t.image.width, 2048, 'a whole portrait has the full picture');
    t.addEventListener('dispose', () => onCard.delete(t));
  }
  return large;
};
const drawLarge = large => {
  draw(large.inst);
  large.dispose();
};
const atFirst = await held();
for (let i = 0; i < 4; i++) drawLarge(await openLarge());
const more = (await held()) - atFirst;
assert(more < 1e6, `whole pictures stay after the drawing: ${(more / 1e6).toFixed(1)} MB`);
for (const t of map) assert(onCard.has(t), "the map's textures stay");

// opened, closed and opened again while the first one still loads: the end of the first takes nothing from the second
let dropped = 0;
const watch = inst => texturesOf(inst).forEach(t => t.addEventListener('dispose', () => dropped++));
const [first, second] = await Promise.all([openLarge(), openLarge()]);
watch(second.inst);
drawLarge(first);
assert.equal(dropped, 0, 'a portrait drops no texture of another one');
drawLarge(second);

// a destroyed planet's model is loaded without the map's limit, and is on the map while its portrait is made
const wreck = buildModel(model);
await settle();
dropped = 0;
watch(wreck);
drawLarge(await openLarge());
assert.equal(dropped, 0, 'a portrait drops no texture of the map');

// a file that could not be read leaves the portrait without it, and is read again the next time
onCard.clear();
offline = true;
(await preparePlanetPortrait(source, { renderer })).dispose();
(await preparePlanetPortrait(source, { info: true, whole: true, renderer })).dispose();
offline = false;
draw((await preparePlanetPortrait(source, { renderer })).inst);

console.log('planet portrait textures: ok');
