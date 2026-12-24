import assert from 'node:assert/strict';

// A picture of the interface lives on in its canvas: the file it came from is not kept as well.
const picture = new Uint32Array(33);
picture[0] = 0x20534444;
picture[3] = picture[4] = 1;
picture[22] = 32;
picture[23] = 255;
picture[24] = 65280;
picture[25] = 16711680;
picture[26] = 4278190080;
picture[32] = 4294967295;

let reads = 0;
globalThis.fetch = async url => {
  if (!/panel/i.test(String(url))) return new Response(null, { status: 404 });
  reads++;
  return new Response(picture.slice());
};
globalThis.ImageData = class {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
};
const { loadTextureCanvas } = await import('../public/js/dds.js');
globalThis.document = { createElement: () => ({ getContext: () => ({ putImageData() {} }) }) };

const [first, second] = await Promise.all([loadTextureCanvas('panel.dds'), loadTextureCanvas('panel.dds')]);
assert.deepEqual([first.width, second.width, reads], [1, 1, 1], 'loads under way at the same time share one read');
await loadTextureCanvas('panel.dds');
assert.equal(reads, 2, 'the file is let go once the canvas is made');
console.log('interface picture files: ok');
