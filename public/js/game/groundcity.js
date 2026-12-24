// A city as the ground of a battle over a land map (<City> in a Grounds file, groundfiles.js). The map's own streets,
// squares and canals stay. A grid of streets carries on from them, over the map's sunken lots and open country and on past
// its edges as far as can be seen, and all of it is as high as the streets. Between the streets are blocks, which
// groundtowers.js fills. Nothing here is left to chance, so every page makes the same city.
//
//   numbers.city    { level, lots: [least, most] or null, open, avenue: [from, to] or null, quays, canal, towers, lines,
//                   wall, onWalls }: heights and places are those of the map; towers and lines: parts of names
import { clamp, noise } from './groundshape.js';

const MAP_CELL = 20;
const CELL = 40; // streets begin and end on a corner of the ground's grid, so that their edges are straight
const SIDE_STREET = 160,
  AVENUE = 360,
  AVENUE_EVERY = 3,
  BLOCK_LEAST = 10, // cells
  BLOCK_MOST = 17;
const SQUARES = 0.16, // the share of blocks that are a square
  JOINED = 0.34; // and of side streets that are built over
export const SOLID_PAST = 3200; // towers so far past the edge of the battle can be met
export const SEEN_PAST = 15000; // and so far out there are any
const CANAL_PAST = 6000; // a canal goes on so far past the map
const FINE = 20; // the grid the distances to the nearest street are measured on
const BLOCK_ROOM = 50, // a block with less room than this from its middle to a street is a part of the street
  BLOCK_EDGE = 62;
const STREET = 1,
  LOT = 0,
  OPEN = 2,
  WATER = 3,
  PAST = -1;
const DARK = 0.74, // how light the ground of blocks and of canals is
  BRIGHT = 0.6; // the map's own ground is kept in a street where it is lighter than this
const SHADE = 254;
const WIDE_ROOM = 60;

// A number from 0 to 1, always the same one for the same place.
export const chanceAt = (x, y) => (noise(x * 1.37 + 5.13, y * 1.91 - 3.71) + 1) / 2;

// The streets across one axis, in order, from the first one on both ways: { from, to, isAvenue }.
function streetsFrom([from, to], reach, salt) {
  const streets = [{ from, to, isAvenue: true }];
  for (const way of [1, -1]) {
    let edge = way > 0 ? to : from;
    for (let count = 1; Math.abs(edge) < reach; count++) {
      const isAvenue = count % AVENUE_EVERY === 0,
        cells = Math.round(BLOCK_LEAST + (BLOCK_MOST - BLOCK_LEAST) * chanceAt(count * way + 0.5, salt)),
        near = edge + way * CELL * cells,
        far = near + way * (isAvenue ? AVENUE : SIDE_STREET);
      streets.push({ from: Math.min(near, far), to: Math.max(near, far), isAvenue });
      edge = far;
    }
  }
  return streets.sort((one, other) => one.from - other.from);
}

// The number of the last street that begins before a place.
function streetBefore(streets, value) {
  let low = 0,
    high = streets.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (streets[middle].from <= value) low = middle;
    else high = middle - 1;
  }
  return low;
}

class StreetGrid {
  constructor(firstAcross, firstAlong, reach) {
    this.across = streetsFrom(firstAcross, reach, 1.7);
    this.along = streetsFrom(firstAlong, reach, 8.3);
  }

  isSquare(column, row) {
    return chanceAt(column * 3.1, row * 2.3 + 40) < SQUARES;
  }

  // Whether the side street before a block is built over, so that it is one with the block on the other side.
  isJoined(column, row, otherColumn, otherRow, salt) {
    return chanceAt(column * 2.7 + salt, row * 3.3) < JOINED && !this.isSquare(column, row) && !this.isSquare(otherColumn, otherRow);
  }

  // Whether a place is in a street or on a square of the grid.
  isStreet(x, y) {
    const column = streetBefore(this.across, x),
      row = streetBefore(this.along, y),
      isAcross = x < this.across[column].to,
      isAlong = y < this.along[row].to;
    if (isAcross && isAlong) return true;
    if (isAcross) return this.across[column].isAvenue || !this.isJoined(column, row, column - 1, row, 11);
    if (isAlong) return this.along[row].isAvenue || !this.isJoined(column, row, column, row - 1, 57);
    return this.isSquare(column, row);
  }

  isOnAvenue(x) {
    const street = this.across[streetBefore(this.across, x)];
    return street.isAvenue && x < street.to;
  }

  // Calls each(block) for every block and square: { column, row, left, right, bottom, top, isSquare }.
  forEachBlock(reach, each) {
    for (let column = 0; column + 1 < this.across.length; column++) {
      const left = this.across[column].to,
        right = this.across[column + 1].from;
      if (Math.abs(left + right) / 2 > reach) continue;
      for (let row = 0; row + 1 < this.along.length; row++) {
        const bottom = this.along[row].to,
          top = this.along[row + 1].from;
        if (Math.abs(bottom + top) / 2 <= reach) each({ column, row, left, right, bottom, top, isSquare: this.isSquare(column, row) });
      }
    }
  }
}

// How far each corner of a square grid is from the nearest one that is not marked, in steps along its lines and across.
function distancesInside(marks, side) {
  const distances = Float32Array.from(marks, mark => (mark ? 1e6 : 0)),
    slant = FINE * Math.SQRT2;
  const sweep = (row, way) => {
    const before = row - way,
      hasBefore = before >= 0 && before < side;
    for (const step of [1, -1])
      for (let count = 0, column = step > 0 ? 0 : side - 1; count < side; count++, column += step) {
        const at = row * side + column;
        if (!distances[at]) continue;
        let least = distances[at];
        if (column > 0) least = Math.min(least, distances[at - 1] + FINE);
        if (column < side - 1) least = Math.min(least, distances[at + 1] + FINE);
        if (hasBefore) {
          const beside = before * side + column;
          least = Math.min(least, distances[beside] + FINE);
          if (column > 0) least = Math.min(least, distances[beside - 1] + slant);
          if (column < side - 1) least = Math.min(least, distances[beside + 1] + slant);
        }
        distances[at] = least;
      }
  };
  for (let row = 0; row < side; row++) sweep(row, 1);
  for (let row = side - 1; row >= 0; row--) sweep(row, -1);
  return distances;
}

const invert = marks => marks.map(mark => (mark ? 0 : 1));

export class GroundCity {
  constructor(ground, options) {
    const { terrain } = ground.map;
    this.ground = ground;
    this.options = options;
    this.size = terrain.size;
    this.mapHeights = terrain.heights; // as they are in the map's file
    const { left, bottom, right, top } = ground.mapEdges,
      reach = Math.max(right - left, top - bottom) + SEEN_PAST,
      onGrid = (range, toPlace) => range.map(value => Math.round(toPlace(value) / CELL) * CELL),
      placeX = value => ground.fromMap(value, 0).x,
      placeY = value => ground.fromMap(0, value).y,
      middle = [-AVENUE / 2 + CELL / 2, AVENUE / 2 + CELL / 2];
    this.grid = new StreetGrid(options.avenue ? onGrid(options.avenue, placeX) : middle, options.quays ? onGrid(options.quays, placeY) : middle, reach);
    this.canal = options.canal ? onGrid(options.canal, placeY) : null;
    this.canalEnd = (right - left) / 2 + CANAL_PAST;
    this.canalBed = terrain.heights.reduce((least, height) => Math.min(least, height), Infinity);
    this.corners = this.readMap(terrain);
    this.solidReach = Math.max(right, -left, top, -bottom, ground.half + SOLID_PAST);
    this.blocks = null; // on the fine grid: 1 in a block with room for a tower
    this.measureBlocks();
    ground.map = { ...ground.map, terrain: { ...terrain, heights: this.levelled(), ...this.paving(terrain) } };
  }

  // What each corner of the map is.
  readMap({ size, heights, water }) {
    const { lots, open } = this.options,
      wet = lots ? lots[0] : water?.mode ? water.level : -Infinity,
      sunken = lots ? lots[1] : -Infinity;
    return Int8Array.from(heights, (height, at) => {
      if (Math.floor(at / size) * MAP_CELL < open) return OPEN;
      if (height < wet) return WATER;
      return height < sunken ? LOT : STREET;
    });
  }

  cornerAt(x, y) {
    const column = Math.round(this.ground.columnOf(x)),
      row = Math.round(this.ground.rowOf(y));
    return column < 0 || row < 0 || column >= this.size || row >= this.size ? -1 : row * this.size + column;
  }

  ownKind(x, y) {
    const corner = this.cornerAt(x, y);
    return corner < 0 ? PAST : this.corners[corner];
  }

  isInCanal(x, y) {
    return !!this.canal && y > this.canal[0] && y < this.canal[1] && Math.abs(x) < this.canalEnd && !this.grid.isOnAvenue(x);
  }

  // What the ground is at a place: 'street', 'block' or 'water'.
  kindAt(x, y) {
    const own = this.ownKind(x, y);
    if (own === STREET) return 'street';
    if (own === WATER || (own === PAST && this.isInCanal(x, y))) return 'water';
    return this.grid.isStreet(x, y) || !this.hasRoom(x, y) ? 'street' : 'block';
  }

  // Whether the map had a lot or open country where the city goes on now.
  isBuiltOver(x, y) {
    const own = this.ownKind(x, y);
    return own === LOT || own === OPEN;
  }

  // ---- how far it is to the nearest street ----

  measureBlocks() {
    this.fineReach = this.solidReach + 200;
    const side = (this.fineSide = Math.ceil((2 * this.fineReach) / FINE) + 1),
      marks = new Uint8Array(side * side);
    for (let row = 0, at = 0; row < side; row++) for (let column = 0; column < side; column++, at++) marks[at] = this.kindAt(column * FINE - this.fineReach, row * FINE - this.fineReach) === 'block' ? 1 : 0;
    // (a strip or a corner of a block with no room for a tower becomes street)
    const isNarrow = distancesInside(marks, side).map(distance => (distance >= BLOCK_ROOM ? 0 : 1)),
      fromWide = distancesInside(isNarrow, side);
    this.blocks = marks.map((mark, at) => (mark && fromWide[at] <= BLOCK_EDGE ? 1 : 0));
    this.depths = distancesInside(this.blocks, side);
    this.widths = distancesInside(invert(this.blocks), side);
  }

  hasRoom(x, y) {
    const { blocks, fineReach, fineSide } = this;
    if (!blocks || Math.abs(x) >= fineReach || Math.abs(y) >= fineReach) return true;
    return !!blocks[Math.round((y + fineReach) / FINE) * fineSide + Math.round((x + fineReach) / FINE)];
  }

  between(distances, x, y) {
    const { fineReach, fineSide } = this,
      across = clamp((x + fineReach) / FINE, 0, fineSide - 1.001),
      along = clamp((y + fineReach) / FINE, 0, fineSide - 1.001),
      column = across | 0,
      row = along | 0,
      shareX = across - column,
      shareY = along - row,
      at = row * fineSide + column;
    return (distances[at] * (1 - shareX) + distances[at + 1] * shareX) * (1 - shareY) + (distances[at + fineSide] * (1 - shareX) + distances[at + fineSide + 1] * shareX) * shareY;
  }

  // How far a place in a block is from the nearest street.
  depthAt(x, y) {
    return this.between(this.depths, x, y);
  }

  // How far a place in a street is from the nearest block.
  roomAt(x, y) {
    return this.between(this.widths, x, y);
  }

  // Calls each(x, y) for the places of the fine grid that are so far into a block.
  forEachAtDepth(depth, off, each) {
    const { depths, fineReach, fineSide } = this;
    for (let row = 1; row < fineSide - 1; row++) for (let column = 1; column < fineSide - 1; column++) if (Math.abs(depths[row * fineSide + column] - depth) <= off) each(column * FINE - fineReach, row * FINE - fineReach);
  }

  // The way into a block at a place, or null in its middle: { x, y }.
  wayIn(x, y) {
    const alongX = this.depthAt(x + 50, y) - this.depthAt(x - 50, y),
      alongY = this.depthAt(x, y + 50) - this.depthAt(x, y - 50),
      long = Math.hypot(alongX, alongY);
    return long < 8 ? null : { x: alongX / long, y: alongY / long };
  }

  // ---- its ground ----

  // The map's heights, with its lots and open country and the edges of the streets beside a lot as high as its streets.
  levelled() {
    const { corners, size, mapHeights } = this,
      { level } = this.options;
    const isByLot = at => {
      const column = at % size,
        row = Math.floor(at / size);
      for (let across = Math.max(0, column - 2); across <= Math.min(size - 1, column + 2); across++) for (let along = Math.max(0, row - 2); along <= Math.min(size - 1, row + 2); along++) if (corners[along * size + across] === LOT) return true;
      return false;
    };
    return Float32Array.from(mapHeights, (height, at) => {
      const kind = corners[at];
      return kind === LOT || kind === OPEN || (kind === STREET && height < level && isByLot(at)) ? level : height;
    });
  }

  heightAt(x, y) {
    const { ground } = this;
    if (this.cornerAt(x, y) >= 0) return ground.mapHeight(ground.columnOf(x), ground.rowOf(y));
    return ((this.isInCanal(x, y) ? this.canalBed : this.options.level) - ground.base) * ground.rise;
  }

  // The two textures the map uses most in its streets, and a dark one of the first for the ground of blocks.
  paving({ layers, layerIndex }) {
    const counts = new Map();
    layerIndex.forEach((layer, at) => {
      if (this.corners[at] === STREET && layers[layer]?.texture) counts.set(layer, (counts.get(layer) || 0) + 1);
    });
    const [first = 0, second = first] = [...counts].sort((one, other) => other[1] - one[1] || one[0] - other[0]).map(([layer]) => layer);
    this.paved = { first, second, dark: Math.min(255, layers.length) };
    return { layers: [...layers.slice(0, 255), { ...layers[first], diffuse: [DARK, DARK, DARK + 0.02] }] };
  }

  paintAt(x, y, out) {
    const { terrain } = this.ground.map,
      { first, second, dark } = this.paved,
      corner = this.cornerAt(x, y),
      own = corner < 0 ? PAST : this.corners[corner];
    out.shade = SHADE;
    if (own === STREET && Math.min(...(terrain.layers[terrain.layerIndex[corner]]?.diffuse || [1])) > BRIGHT) {
      out.layer = terrain.layerIndex[corner];
      out.shade = terrain.shade[corner];
    } else if (own === WATER || this.kindAt(x, y) === 'block') out.layer = dark;
    else out.layer = this.roomAt(x, y) > WIDE_ROOM && noise(x / 130, y / 130) > 0.1 ? second : first;
  }
}
