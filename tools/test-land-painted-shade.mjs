import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';
let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const archive = openGame(gameDir);
const { parseTED } = await import('../public/js/ted.js');
const { ChunkReader } = await import('../public/js/vfs.js');

function mapFile(name) {
  const bytes = archive.read([...archive.index.keys()].find(key => key.endsWith('\\' + name)));
  return new Uint8Array(bytes).buffer;
}

// the tag of the terrain header that says whether the stored darkness counts
function paintedShadeTag(buffer) {
  const reader = new ChunkReader(buffer);
  const search = (start, end, depth) => {
    for (const chunk of reader.chunks(start, end)) {
      if (chunk.container && depth < 2) {
        const found = search(chunk.start, chunk.end, depth + 1);
        if (found) return found;
      } else if (!chunk.container && depth === 2 && chunk.type === 0) {
        const tags = new Map([...reader.minis(chunk)].map(tag => [tag.type, tag]));
        if (tags.has(0) && tags.has(17)) return tags.get(17).start;
      }
    }
    return 0;
  };
  return search(undefined, undefined, 0);
}

const buffer = mapFile('_LAND_PLANET_ALDERAAN_02.TED');
const plain = parseTED(buffer).terrain;
assert.equal(plain.hasPaintedShade, false);
assert(plain.shade.every(value => value === 255), 'a map that does not use its stored darkness has bright ground everywhere');

new Uint8Array(buffer)[paintedShadeTag(buffer)] = 1;
const painted = parseTED(buffer).terrain;
assert.equal(painted.hasPaintedShade, true);
assert(painted.shade.some(value => value < 40) && painted.shade.some(value => value > 250), 'a map that uses it keeps it');

console.log('painted shade of land maps: all fine');
