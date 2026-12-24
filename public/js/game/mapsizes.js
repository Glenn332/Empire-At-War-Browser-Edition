// How large the area ships can fly in is on each space map, for modes that need room (<Smallest_Map>) or
// little of it (<Largest_Map>). Only the few bytes that say so are read from a map's file.
import { fetchPart } from '../vfs.js';
import { dynamicSize, isDynamic } from './dynamicmap.js';
import { mapPath } from '../ted.js';

const CONTAINER = 0x80000000;
const MAP_PART = 1,
  EDGES = 0x103;
const MOST_PARTS = 64;
const sizes = new Map();
const keyOf = name => String(name).toUpperCase();

async function view(path, from, length) {
  const part = await fetchPart(path, from, length);
  return part && part.bytes.byteLength >= length ? new DataView(part.bytes, 0, length) : null;
}

// The place and length of the first part of a kind, among those from a place on.
async function findPart(path, from, wanted) {
  let at = from;
  for (let count = 0; count < MOST_PARTS; count++) {
    const head = await view(path, at, 8);
    if (!head) return null;
    const length = (head.getUint32(4, true) & ~CONTAINER) >>> 0;
    if (head.getUint32(0, true) === wanted) return { from: at + 8, length };
    at += 8 + length;
  }
  return null;
}

// The corners of the map (4 and 5), or of the area within it that is played in (7 and 8).
function sidesOf(body, length) {
  const corners = new Map();
  for (let at = 0; at + 2 <= length; ) {
    const kind = body.getUint8(at),
      size = body.getUint8(at + 1);
    if (size === 12 && at + 10 <= length) corners.set(kind, [body.getFloat32(at + 2, true), body.getFloat32(at + 6, true)]);
    at += 2 + size;
  }
  const least = corners.get(7) || corners.get(4),
    most = corners.get(8) || corners.get(5);
  return least && most ? [most[0] - least[0], most[1] - least[1]] : null;
}

async function readSize(name) {
  const path = mapPath(name),
    map = await findPart(path, 0, MAP_PART),
    edges = map && (await findPart(path, map.from, EDGES)),
    body = edges && (await view(path, edges.from, edges.length));
  return body ? sidesOf(body, edges.length) : null;
}

export async function loadMapSizes(names) {
  await Promise.all(
    names.filter(name => !isDynamic(name) && !sizes.has(keyOf(name))).map(async name => sizes.set(keyOf(name), await readSize(name).catch(() => null)))
  );
}

const dynamicSides = name => Array(2).fill(dynamicSize(name).half * 2);

// Whether a map has the room a mode asks for with smallestMap and largestMap. One whose size is not known is offered.
export const limitsMaps = mode => mode?.smallestMap > 0 || mode?.largestMap > 0;
export function mapFits(name, mode) {
  if (!limitsMaps(mode)) return true;
  const sides = isDynamic(name) ? dynamicSides(name) : sizes.get(keyOf(name));
  return !sides || !(Math.min(...sides) < mode.smallestMap || (mode.largestMap > 0 && Math.max(...sides) > mode.largestMap));
}
