import * as THREE from '../../vendor/three/build/three.module.js';
import { textureRGBA } from '../dds.js';
import { fetchBinary } from '../vfs.js';

// Shared by the corridor batch, access doors and both kinds of flight deck.
// Source rectangles are fractions of the installed art, including mod replacements.
const tiles = {
  plain: [],
  floor: ['EB_DEATHSTAR_TRENCH', 0, 0, 0.5, 0.5],
  grate: ['W_INTERIOR_FLOOR00'],
  wall: ['W_INTERIOR_WALL00', 0, 0, 1, 0.71],
  lights: ['W_INTERIOR_WALL02', 0, 0, 1, 0.71],
  trim: ['W_URBAN_METAL07'],
  rib: ['W_WALL_METALS_C'],
  machinery: ['W_PROP_GENERATOR'],
  hatch: ['W_WALL_METALS_A'],
  console: ['W_CONSOLE_GENERIC', 0, 0.26, 1, 0.74],
  controls: ['W_INTERIOR_WALL01', 0, 0, 1, 0.42],
  hazard: ['W_URBAN_METAL01'],
  armour: ['EB_DEATHSTAR_TRENCH'],
  rack: ['W_R2_TERMINAL', 0, 0.5, 0.25, 0.5],
  stencil: ['W_INTERIOR_WALL00', 0, 0, 0.24, 0.68],
  display: ['W_R2_TERMINAL_TEXT']
};
const size = 512;
const columns = 4;
const indices = new Map(Object.keys(tiles).map((name, index) => [name, index]));
export function panelUV(output, name, u, v) {
  const index = indices.get(name);
  const margin = 0.018;
  output.push(
    ((index % columns) + margin + u * (1 - 2 * margin)) / columns,
    (Math.floor(index / columns) + margin + v * (1 - 2 * margin)) / columns
  );
}

async function sourceArt(name) {
  const buffer = await fetchBinary('Data/Art/Textures/' + name + '.dds', { keep: false });
  const image = textureRGBA(buffer);
  if (!image) return null;
  // Alpha on these diffuse sheets is a material mask.
  for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d').putImageData(image, 0, 0);
  return canvas;
}

function finishTile(context, name) {
  if (name === 'hazard') {
    context.globalCompositeOperation = 'multiply';
    for (let i = -1; i < 9; i++) {
      context.fillStyle = i % 2 ? '#241f1a' : '#ffc451';
      context.beginPath();
      context.moveTo(i * 64, 0);
      context.lineTo(i * 64 + 65, 0);
      context.lineTo(i * 64 + 1, size);
      context.lineTo(i * 64 - 64, size);
      context.fill();
    }
    context.globalCompositeOperation = 'source-over';
  }
  if (name === 'stencil') {
    context.fillStyle = '#742d25';
    context.fillRect(0, 65, size, 312);
    context.font = 'bold 276px Arial';
    context.textAlign = 'center';
    context.fillStyle = '#e3decb';
    context.fillText('07', 256, 320);
    context.fillStyle = '#742d25';
    context.fillRect(0, 394, size, 17);
  }
  if (name === 'display') return;
  // Contact shadows at the returns, with a soft pool under each ceiling fixture.
  for (const vertical of [false, true]) {
    const shade = context.createLinearGradient(0, 0, vertical ? 0 : size, vertical ? size : 0);
    shade.addColorStop(0, 'rgba(6,9,13,.63)');
    shade.addColorStop(0.09, 'rgba(10,12,17,.15)');
    shade.addColorStop(0.42, 'rgba(10,12,17,0)');
    shade.addColorStop(0.85, 'rgba(6,9,13,.13)');
    shade.addColorStop(1, 'rgba(4,6,9,.7)');
    context.fillStyle = shade;
    context.fillRect(0, 0, size, size);
  }
  if (name === 'floor' || name === 'wall' || name === 'lights') {
    const glow = context.createRadialGradient(256, 80, 0, 256, 80, 330);
    glow.addColorStop(0, 'rgba(255,244,218,.26)');
    glow.addColorStop(1, 'rgba(190,210,239,0)');
    context.fillStyle = glow;
    context.fillRect(0, 0, size, size);
  }
}

let atlas;
export function shipFinish() {
  if (atlas) return atlas;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size * columns;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  atlas = new THREE.CanvasTexture(canvas);
  atlas.flipY = false;
  atlas.anisotropy = 4;
  const sources = new Map();
  for (const [file] of Object.values(tiles))
    if (file && !sources.has(file))
      sources.set(
        file,
        sourceArt(file).catch(() => null)
      );
  atlas.userData.ready = Promise.all([...sources.values()]).then(async () => {
    for (const [name, index] of indices) {
      const [file, x = 0, y = 0, width = 1, height = 1] = tiles[name];
      if (!file) continue;
      // Base installs without the expansion use the urban and trench sheets.
      const image = (await sources.get(file)) || (await sources.get('W_URBAN_METAL07')) || (await sources.get('EB_DEATHSTAR_TRENCH'));
      context.save();
      context.translate((index % columns) * size, Math.floor(index / columns) * size);
      context.beginPath();
      context.rect(0, 0, size, size);
      context.clip();
      if (image) context.drawImage(image, image.width * x, image.height * y, image.width * width, image.height * height, 0, 0, size, size);
      finishTile(context, name);
      context.restore();
    }
    atlas.needsUpdate = true;
  });
  return atlas;
}
