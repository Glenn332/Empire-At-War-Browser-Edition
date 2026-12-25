// A face nobody has is drawn with Arial's glyphs. Once loaded it must be found under its own name: components ask for it
// by that name and load it again when it is not there, which never ended and froze the page.
import assert from 'node:assert/strict';
import { componentFont, loadComponentFont } from '../public/js/nativefont.js';

globalThis.fetch = async input => {
  const path = decodeURIComponent(String(input));
  if (!path.includes('Data/Fonts/Raster/Arial~')) return new Response(null, { status: 404 });
  return new Response(
    JSON.stringify({
      height: 1,
      ascent: 1,
      face: 'Arial',
      widths: Array(256).fill(1),
      offsets: Array.from({ length: 256 }, (_, i) => i),
      mask: Buffer.alloc(256).toString('base64')
    })
  );
};
const font = await loadComponentFont('No Such Face', 13);
assert.equal(font.face, 'Arial', 'a missing face falls back to Arial');
assert.strictEqual(componentFont('No Such Face', 13), font, 'the fallback is found under the name it was asked for');
console.log('missing font face: ok');
