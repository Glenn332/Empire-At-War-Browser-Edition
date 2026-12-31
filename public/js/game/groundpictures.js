// The <Sharper_Pictures> of a battle over land (<Ground_Look>): the land game keeps every picture of the ground at 512 dots across,
// which is much from high above and little for a craft that flies low. With the row, larger ones are kept and small ones are
// enlarged with smooth lines and their edges kept. A player who has turned textures down gets less, as everywhere.
//
//   <Sharper_Pictures Most="1024" />
import * as THREE from 'three';
import { loadDDS, textureFound } from '../dds.js';
import { gfx } from '../gfx.js';
import { number } from './effectrows.js';
import { sharperPicture } from './sharperpictures.js';
import { MISSING_FILE, PLAIN_BUMP, PLAIN_TEXTURE, arrayTexture } from './terrain.js';

const SIZES = { least: 512, most: 2048, usual: 1024, bump: 1024 }; // relief shows less: larger ones are not worth their room
const MANY = { pictures: 24, most: 1024 }; // a ground of more pictures than this has none larger
const WORKERS = 4;
const KINDS = new Map([
  [THREE.RGBA_S3TC_DXT1_Format, 1],
  [THREE.RGB_S3TC_DXT1_Format, 1],
  [THREE.RGBA_S3TC_DXT3_Format, 3],
  [THREE.RGBA_S3TC_DXT5_Format, 5]
]);

// { most }, or null without the row
export function readSharperPictures(node) {
  if (!node) return null;
  const most = Math.min(SIZES.most, Math.max(SIZES.least, number(node, 'Most', SIZES.usual)));
  return { most: 2 ** Math.floor(Math.log2(most)) };
}

// How large the pictures of a ground are made. files: of its pictures, or null where there is none
export function sizeFor(files, most, less = 0) {
  const widest = Math.max(0, ...files.map(file => file?.width || 0)),
    size = Math.min(
      most,
      Math.max(SIZES.usual, 2 ** Math.ceil(Math.log2(Math.max(1, widest)))),
      files.length > MANY.pictures ? MANY.most : SIZES.most
    );
  return Math.max(256, size >> less);
}

// Null for one that cannot be made: the battle then has a plain one there.
function madeHere(picture) {
  try {
    return sharperPicture(picture);
  } catch (error) {
    console.warn('picture of the ground:', error.message);
    return null;
  }
}

// The workers that make them, gone once all is done.
class Makers {
  constructor(count) {
    this.waiting = new Map();
    this.next = 0;
    this.workers =
      typeof Worker === 'undefined'
        ? []
        : Array.from({ length: count }, () => new Worker(new URL('./sharperworker.js', import.meta.url), { type: 'module' }));
    for (const worker of this.workers) {
      worker.onmessage = ({ data: { id, blocks } }) => this.done(id, blocks);
      worker.onerror = () => this.end();
    }
  }

  make(picture) {
    if (!this.workers.length) return madeHere(picture);
    const id = this.next++;
    return new Promise(resolve => {
      this.waiting.set(id, { resolve, picture });
      this.workers[id % this.workers.length].postMessage({ id, picture });
    });
  }

  done(id, blocks) {
    this.waiting.get(id)?.resolve(blocks);
    this.waiting.delete(id);
  }

  // Also where a worker cannot be started: what still waits is made here.
  end() {
    for (const worker of this.workers) worker.terminate();
    this.workers = [];
    for (const [id, { picture }] of this.waiting) this.done(id, madeHere(picture));
  }
}

// (copies of the blocks: a piece of a file would take the whole file with it to the worker)
const forMaking = ({ compressed, format, mipmaps }, size) => {
  const kind = compressed ? KINDS.get(format) : 0;
  if (kind === undefined || !mipmaps?.length) return null;
  return {
    sizes: mipmaps.filter(({ data }) => data?.length).map(({ data, width, height }) => ({ data: new Uint8Array(data), width, height })),
    kind,
    size
  };
};

async function pictures(names, plain, most, makers) {
  const files = await Promise.all(names.map(name => (name ? loadDDS(name) : null))),
    size = sizeFor(files, most, gfx.texMip | 0),
    made = await Promise.all(
      files.map(async (file, i) => {
        const picture = file && forMaking(file, size),
          blocks = picture && (await makers.make(picture));
        return blocks || flatPicture(size, file || !names[i] || (await textureFound(names[i])) ? plain : MISSING_FILE);
      })
    );
  return arrayTexture(made, size);
}

const flatPicture = (size, [red, green, blue, alpha]) => {
  const dot = new Uint8Array([red, green, blue, alpha]);
  return sharperPicture({ sizes: [{ data: new Uint8Array(64).map((_, i) => dot[i % 4]), width: 4, height: 4 }], kind: 0, size });
};

// The pictures of a ground and their relief, for terrain.js groundMaterial. layers: those it is painted with
export async function sharperGround(layers, { most }) {
  const makers = new Makers(WORKERS);
  try {
    const [map, bump] = await Promise.all([
      pictures(
        layers.map(layer => layer.texture),
        PLAIN_TEXTURE,
        most,
        makers
      ),
      pictures(
        layers.map(layer => layer.bump),
        PLAIN_BUMP,
        Math.min(most, SIZES.bump),
        makers
      )
    ]);
    return { map, bump };
  } finally {
    makers.end();
  }
}
