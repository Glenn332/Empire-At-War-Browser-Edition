// Paints the icons of the minimap for the page (radaricons.js).
import { paintRadarIcons } from './radaricons.js';

const known = new Map();
let canvas = null;

self.onmessage = ({ data: { id, width, height, added, numbers, count, pictures, colours } }) => {
  for (const [number, image] of added) known.set(number, image);
  if (!canvas || canvas.width !== width || canvas.height !== height) canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  paintRadarIcons(context, { numbers, count, colours, pictures: pictures.map(number => known.get(number)) });
  const image = canvas.transferToImageBitmap(); // (and leaves the canvas empty)
  self.postMessage({ id, image }, [image]);
};
