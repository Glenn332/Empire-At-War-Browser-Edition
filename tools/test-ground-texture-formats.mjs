// The ground keeps the picture of a layer whichever DXT format its file is in, or none, at every size it is drawn at.
import assert from 'node:assert/strict';
import * as THREE from 'three';

// The only file there is: one that is no picture.
globalThis.fetch = async url => (String(url).includes('unreadable') ? new Response('no picture') : new Response(null, { status: 404 }));

const { buildMips, dxt3To5, encodeDXT, halved } = await import('../public/js/ddsmips.js');
const { decodeDXT } = await import('../public/js/ddsdecode.js');
const { effectPictures, groundMaterial, layerChain } = await import('../public/js/game/terrain.js');

const LARGEST = 512,
  FLAT = [128, 128, 128, 0],
  FLAT_BUMP = [128, 128, 255, 255];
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

// Uncompressed pictures, for the ground and for its bumps, with and without smaller sizes in the file.
function uncompressedOf(picture, width, { sizes = true } = {}) {
  const mipmaps = [{ data: picture, width, height: width }];
  while (sizes && mipmaps.at(-1).width > 1) mipmaps.push(halved(mipmaps.at(-1)));
  return { width, height: width, compressed: false, format: THREE.RGBAFormat, mipmaps };
}
// Eight round bumps along each side, as directions packed into colours.
function bumpsOf(width) {
  const rgba = new Uint8Array(width * width * 4),
    across = width / 8,
    packed = value => Math.round((value * 0.5 + 0.5) * 255);
  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++) {
      const alongX = 0.6 * Math.sin((x / across) * Math.PI * 2),
        alongY = 0.6 * Math.sin((y / across) * Math.PI * 2),
        up = Math.sqrt(1 - alongX * alongX - alongY * alongY);
      rgba.set([packed(alongX), packed(alongY), packed(up), 255], (y * width + x) * 4);
    }
  return rgba;
}
// A square picture read at `size` pixels a side.
function sampled({ data, width }, size) {
  const out = new Uint8Array(size * size * 4),
    step = width / size;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const from = (Math.floor(y * step) * width + Math.floor(x * step)) * 4;
      out.set(data.subarray(from, from + 4), (y * size + x) * 4);
    }
  return out;
}
const directionAt = (rgba, at) => {
  const direction = [0, 1, 2].map(i => rgba[at + i] / 127.5 - 1);
  return direction.map(value => value / Math.hypot(...direction));
};
function degreesBetween(one, other) {
  let total = 0;
  for (let at = 0; at < one.length; at += 4) {
    const a = directionAt(one, at),
      b = directionAt(other, at);
    total += Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  }
  return ((total / (one.length / 4)) * 180) / Math.PI;
}

for (const width of [4, 256, 512, 1024])
  for (const sizes of [true, false]) {
    const label = `uncompressed ${width}${sizes ? '' : ' without smaller sizes'}`,
      chain = layerChain(uncompressedOf(pictureOf(width), width, { sizes }), FLAT);
    assert.equal(chain.length, Math.log2(LARGEST) + 1, label);
    chain.forEach((blocks, level) => assert.equal(blocks.length, Math.max(1, (LARGEST >> level) >> 2) ** 2 * 16, `${label} size ${level}`));
    const smallest = decodeDXT(chain.at(-1), 1, 1, 5);
    assert.ok(smallest[0] > smallest[2] + 40, `${label} keeps its colour at the smallest size`);
    if (width < 256) continue;
    const drawn = decodeDXT(chain[0], LARGEST, LARGEST, 5);
    assert.ok(spread(greenOf(drawn)) > 50, `${label} keeps its detail`);
    assert.ok(drawn[3] < 10 && drawn[(LARGEST - 1) * 4 + 3] > 245, `${label} keeps its shine`);

    const bumps = uncompressedOf(bumpsOf(width), width, { sizes }),
      size = Math.min(width, LARGEST),
      original = bumps.mipmaps.find(mipmap => mipmap.width === size) ?? halved(bumps.mipmaps[0]),
      drawnBumps = decodeDXT(layerChain(bumps, FLAT_BUMP)[0], LARGEST, LARGEST, 5),
      off = degreesBetween(sampled(original, LARGEST), drawnBumps);
    assert.ok(off < 3, `${label}: bumps lean ${off.toFixed(2)} degrees off`);
    if (width === 256) assert.ok(off < 2.5, `${label}: bumps lean ${off.toFixed(2)} degrees off, more than when enlarged first`);
  }

// A picture that is not square, or cut off before its first size, leaves the layer plain.
for (const unusable of [
  { ...uncompressedOf(pictureOf(64), 64), height: 32 },
  { ...uncompressedOf(pictureOf(64), 64), mipmaps: [] }
])
  assert.equal(spread(greenOf(decodeDXT(layerChain(unusable, FLAT)[0], LARGEST, LARGEST, 5))), 0);

// The alphas of DXT3 come through, and its colours are the same ones.
const source = encodeDXT(pictureOf(64), 64, 64, 3),
  before = decodeDXT(source, 64, 64, 3),
  after = decodeDXT(dxt3To5(source), 64, 64, 5);
before.forEach((value, i) => assert.ok(Math.abs(value - after[i]) <= (i % 4 === 3 ? 9 : 0), `value ${i}: ${value} became ${after[i]}`));

// A layer without a picture is still plain.
assert.equal(spread(greenOf(decodeDXT(layerChain(null, FLAT)[0], LARGEST, LARGEST, 5))), 0);

// A texture or bump map whose file is missing is white, one that cannot be read is plain, and no bump map is flat.
const layers = [{ texture: 'missing', bump: 'missing_b' }, { texture: 'missing' }, { texture: 'unreadable', bump: 'unreadable_b' }],
  drawn = await groundMaterial({ layers }, [0, 1, 2], null, 1),
  { map, bump } = drawn.uniforms,
  colourOf = ({ value }, layer) => {
    const { data, width } = value.mipmaps[0],
      blocks = data.length / layers.length;
    return [...decodeDXT(data.subarray(blocks * layer, blocks * (layer + 1)), width, width, 5).subarray(0, 4)];
  },
  near = (colour, expected, label) =>
    colour.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) <= 4, `${label}: ${colour} instead of ${expected}`));
near(colourOf(map, 0), [255, 255, 255, 255], 'missing texture');
near(colourOf(bump, 0), [255, 255, 255, 255], 'missing bump map');
near(colourOf(map, 1), [255, 255, 255, 255], 'missing texture without bumps');
near(colourOf(bump, 1), FLAT_BUMP, 'no bump map');
near(colourOf(map, 2), FLAT, 'unreadable texture');
near(colourOf(bump, 2), FLAT_BUMP, 'unreadable bump map');
assert.equal(effectPictures({ texture: 'ground' }).normalTexture, 'Generic_Flat_B.tga');
assert.equal(effectPictures({ texture: 'ground', bump: 'ground_b' }).normalTexture, 'ground_b');

{
  // the ground of a land battle has nothing of the one a mode can ask for to fly over (<Ground_Detail>)
  const flown = await groundMaterial({ layers }, [0, 1, 2], null, 1, { close: 0.5, contrast: 1.4 });
  assert(!drawn.uniforms.detailed && !drawn.fragmentShader.includes('detailed'));
  assert.deepEqual(flown.uniforms.detailed.value.toArray(), [0.5, 1.4]);
  assert.equal(flown.fragmentShader.match(/vec3 layer\(/g).length, 1);
}
console.log('ground texture formats: ok');
