// The ground keeps the picture of a layer whichever DXT format its file is in, at every size it is drawn at.
import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.fetch = async () => new Response(null, { status: 404 });

const { buildMips, dxt3To5, encodeDXT } = await import('../public/js/ddsmips.js');
const { decodeDXT } = await import('../public/js/ddsdecode.js');
const { layerChain } = await import('../public/js/game/terrain.js');

const LARGEST = 512,
  FLAT = [128, 128, 128, 0];
const FORMATS = { 1: THREE.RGBA_S3TC_DXT1_Format, 3: THREE.RGBA_S3TC_DXT3_Format, 5: THREE.RGBA_S3TC_DXT5_Format };

// Brown ground with darker squares, its alpha (the shine) rising from left to right.
function pictureOf(width) {
  const rgba = new Uint8Array(width * width * 4);
  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++) {
      const dark = ((x >> 3) + (y >> 3)) & 1;
      rgba.set(dark ? [90, 60, 30, 255] : [180, 130, 60, 255], (y * width + x) * 4);
      rgba[(y * width + x) * 4 + 3] = Math.round((x / (width - 1)) * 255);
    }
  return rgba;
}

function textureOf(width, kind, { sizes = true } = {}) {
  const rgba = pictureOf(width);
  if (kind === 1) for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  const data = encodeDXT(rgba, width, width, kind);
  return {
    width,
    height: width,
    compressed: true,
    format: FORMATS[kind],
    mipmaps: [{ data, width, height: width }, ...(sizes ? buildMips(data, width, width, kind) : [])]
  };
}

const greenOf = rgba => rgba.filter((_, i) => i % 4 === 1);
const spread = values => values.reduce((most, value) => Math.max(most, value)) - values.reduce((least, value) => Math.min(least, value));

for (const kind of [1, 3, 5])
  for (const width of [256, 512, 1024])
    for (const sizes of [true, false]) {
      const label = `DXT${kind} ${width}${sizes ? '' : ' without smaller sizes'}`;
      const chain = layerChain(textureOf(width, kind, { sizes }), FLAT);
      assert.equal(chain.length, Math.log2(LARGEST) + 1, label);
      chain.forEach((blocks, level) =>
        assert.equal(blocks.length, Math.max(1, (LARGEST >> level) >> 2) ** 2 * 16, `${label} size ${level}`)
      );
      assert.ok(spread(greenOf(decodeDXT(chain[0], LARGEST, LARGEST, 5))) > 50, `${label} keeps its detail`);
      const small = decodeDXT(chain[5], 16, 16, 5);
      assert.ok(small[0] > small[2] + 40, `${label} keeps its colour far away`);
    }

// The alphas of DXT3 come through, and its colours are the same ones.
const source = encodeDXT(pictureOf(64), 64, 64, 3),
  before = decodeDXT(source, 64, 64, 3),
  after = decodeDXT(dxt3To5(source), 64, 64, 5);
before.forEach((value, i) => assert.ok(Math.abs(value - after[i]) <= (i % 4 === 3 ? 9 : 0), `value ${i}: ${value} became ${after[i]}`));

// A layer without a picture is still plain.
assert.equal(spread(greenOf(decodeDXT(layerChain(null, FLAT)[0], LARGEST, LARGEST, 5))), 0);

console.log('ground texture formats: ok');
