// Noise, chance and smooth fields that go round without a seam: what the shapes of clouds are made of (cloudshapes.js).
import { eased } from './groundshape.js';

export const around = (value, count) => ((value % count) + count) % count;

// Chance that is the same every time.
export function dice(seed) {
  const roll = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  return { roll, between: (least, most) => least + (most - least) * roll() };
}

// ---- noise that repeats ----

export class RoundNoise {
  constructor(seed) {
    this.values = new Float32Array(65536);
    for (let i = 0, value = seed; i < this.values.length; i++) {
      value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
      this.values[i] = value / 2147483648 - 1;
    }
  }

  corner(column, row, columns, rows) {
    return this.values[(around(row, rows) * 251 + around(column, columns) * 7 + columns * 13) & 65535];
  }

  // From -1 to 1 at (x, y), each from 0 to 1, with so many cells across and along.
  at(x, y, columns, rows = columns) {
    const across = (x - Math.floor(x)) * columns,
      along = (y - Math.floor(y)) * rows,
      column = Math.floor(across),
      row = Math.floor(along),
      right = eased(across - column),
      up = eased(along - row),
      corner = (dx, dy) => this.corner(column + dx, row + dy, columns, rows),
      low = corner(0, 0) * (1 - right) + corner(1, 0) * right,
      high = corner(0, 1) * (1 - right) + corner(1, 1) * right;
    return low * (1 - up) + high * up;
  }

  // Layers of it, each twice as fine as the last and `keep` times as strong.
  layers(x, y, cells, count, keep = 0.5) {
    let sum = 0,
      most = 0;
    for (let layer = 0, share = 1; layer < count; layer++, cells *= 2, share *= keep) {
      sum += share * this.at(x + (layer * 0.37) / cells, y + (layer * 0.71) / cells, cells);
      most += share;
    }
    return sum / most;
  }

  // One point in each of `count` by `count` cells: its place in the cell.
  points(count) {
    const points = new Float32Array(count * count * 2);
    for (let row = 0, at = 0; row < count; row++)
      for (let column = 0; column < count; column++) {
        points[at++] = 0.5 + 0.42 * this.corner(column, row, count, count);
        points[at++] = 0.5 + 0.42 * this.corner(column + 57, row + 31, count, count);
      }
    return points;
  }
}

// How far a place is from the nearest of these points, in cells.
export function toNearest(points, count, x, y) {
  const across = (x - Math.floor(x)) * count,
    along = (y - Math.floor(y)) * count,
    column = Math.floor(across),
    row = Math.floor(along);
  let nearest = 9;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const at = (around(row + dy, count) * count + around(column + dx, count)) * 2;
      nearest = Math.min(nearest, (column + dx + points[at] - across) ** 2 + (row + dy + points[at + 1] - along) ** 2);
    }
  return Math.sqrt(nearest);
}

// ---- fields that are drawn out ----

export const COARSE = 4; // what is smooth is worked out for one of so many dots each way, and drawn out

// A coarse field at a dot of the map. (The sides of all maps are powers of two, which makes going round them quick.)
export function drawnOut(field, side) {
  const last = side - 1,
    at = (x, y) => field[(y & last) * side + (x & last)];
  return (x, y) => {
    const across = (x + 0.5) / COARSE - 0.5,
      along = (y + 0.5) / COARSE - 0.5,
      column = Math.floor(across),
      row = Math.floor(along),
      right = across - column,
      up = along - row,
      low = at(column, row) * (1 - right) + at(column + 1, row) * right,
      high = at(column, row + 1) * (1 - right) + at(column + 1, row + 1) * right;
    return low * (1 - up) + high * up;
  };
}

export const coarse = (side, valueAt) =>
  drawnOut(
    Float32Array.from({ length: side * side }, (_, i) => valueAt(((i % side) + 0.5) / side, (Math.floor(i / side) + 0.5) / side)),
    side
  );

// Every value becomes the average of those up to `reach` off, twice over.
export function blur(field, side, reach) {
  const line = new Float32Array(side);
  for (let turn = 0; turn < 4; turn++)
    for (let row = 0; row < side; row++) {
      const [from, step] = turn & 1 ? [row, side] : [row * side, 1];
      let sum = 0;
      for (let i = -reach; i <= reach; i++) sum += field[from + around(i, side) * step];
      for (let i = 0; i < side; i++) {
        line[i] = sum / (2 * reach + 1);
        sum += field[from + around(i + reach + 1, side) * step] - field[from + around(i - reach, side) * step];
      }
      for (let i = 0; i < side; i++) field[from + i * step] = Math.max(0, line[i]);
    }
}
