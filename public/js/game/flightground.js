// The ground under a space mode that is fought over a land map (<Battle_Ground> of a game mode, grounds.js): the map's
// heights spread out to the size of a space battle and carried on past its edges, what stands on it, and what craft and
// shots meet of it all. What is drawn (groundview.js) and what is hit are the same numbers. Nothing of the page and
// no three.js in here, so a test or a battle without a screen makes the same ground from the same map.
//
//   world.ground      this, or null: a battle in space
//   grid              the even grid over the battle and its margin: { columns, rows, cell, left, bottom, heights, layers,
//                     shades }, row after row from the left bottom corner. Each square is two triangles, cut from its left
//                     bottom corner to its right top corner. layers: the place in map.terrain.layers; shades: 0 to 255
//   things            what stands on it; state: which of its damaged states a wrecked building shows, else 0
//   far               the same ground out to the horizon, on lines that get further apart: { xs, ys, columns, rows,
//                     heights, layers, shades, firstColumn, firstRow }. The grid is the part of it from there on, so only
//                     what lies around the grid is drawn from it
//   version           goes up when the ground was made level or something was put on it or taken off it: draw them again
import { GroundThings } from './groundthings.js';
import { LandBeyond } from './groundbeyond.js';
import { MadeCountry, MadeLand, keepMap } from './groundmade.js';
import { GroundCity } from './groundcity.js';
import { GroundTraffic } from './groundtraffic.js';
import { drawnSolidOf } from './collmesh.js';
import { clamp, eased, easedBetween, noise, shapeField } from './groundshape.js';
import { Waves } from './waves.js';

export const MAP_CELL = 20; // units between two corners of a land map

export const GROUND_NUMBERS = {
  spread: 2, // how many times larger than its map the ground is
  height: 2, // how many times higher
  widest: 11200, // a map that would be larger than this is spread less
  half: Infinity, // the battle goes no farther than this from its middle
  cell: 40,
  margin: 3400, // the even grid goes on this far past the battle
  reach: 60000, // and lines further and further apart go on to here
  ceiling: 1100, // how high above the highest ground craft can fly
  clearance: 70, // how far above everything near it a craft flies in safety
  look: 240, // and how far round it that counts
  deadly: 0.6, // the share of its top speed at which a craft that flies into the ground is lost
  steepest: 1.45, // the most the ground rises over as far
  mountains: 1500, // how high the mountains far off are
  morePlants: 3, // how many more of each plant and small rock there are
  mostThings: 13000,
  flyOver: 240, // craft fly over things up to this tall, and round taller ones
  keepsBuildings: true, // whether what is built on the map stays
  craftFall: false, // whether craft shot down fall to the ground (groundfalls.js)
  isMade: false, // whether the map was made for such a battle and is taken as it is (groundmade.js)
  hasCountry: false, // whether open country goes on past the edge of a made map, as round other maps
  country: null, // how the open country past the map is made (groundcountry.js), or null: the engine chooses
  isDrawn: true, // whether the ground is seen: a made map can have models of its own over it
  floor: null, // the height on the map that is height 0 of the battle, or null: its middling ground
  notSolid: [], // parts of names of things on a made map that craft and shots go through
  looks: [], // things that stand in a pose or a tint of their own (groundposes.js)
  far: [], // lighter models and draw distances for props (groundfar.js)
  lanes: [], // along which things fly (groundtraffic.js)
  city: null, // how a city goes on past its map (groundcity.js), or null: the land beyond it is open country
  waves: null, // how high plain water stands in waves (waves.js)
  waterContacts: [], // what water does to craft that touch it (watercontact.js)
  shotsPassWater: false, // whether shots fly through it
  ways: '' // the file with the ways through it (groundways.js)
};

const GROWS = 1.07;
const MOUNTAINS_FROM = 2500,
  MOUNTAINS_TO = 16000;
const GIVES_WAY = 900; // how far past the map's edge its own ground gives way to the land beyond
const PATH_CELL = 80,
  PATH_MARGIN = 9000;
const PIECE = 150; // the longest piece of a line looked at at once
const MOST_CELLS = 4000;
const LEVEL_EDGE = 0.35;
const ABOVE_WATER = 8;
const SLOPE = 6; // units to either side between which the slope of a wave is taken

// The lines of one axis: even over the battle and its margin, then further and further apart.
function linesOver(half, { margin, cell, reach }) {
  const each = Math.ceil((half + margin) / cell),
    outer = [];
  let gap = cell,
    at = each * cell;
  while (at < reach) {
    gap *= GROWS;
    at += gap;
    outer.push(at);
  }
  const even = Array.from({ length: 2 * each + 1 }, (_, index) => (index - each) * cell);
  return { lines: Float64Array.from([...outer.map(value => -value).reverse(), ...even, ...outer]), first: outer.length, count: even.length, edge: each * cell };
}

// Every corner becomes the highest within `reach` corners of it.
function highestAround(values, columns, rows, reach) {
  const over = (source, step, length, count, stride) => {
    const out = new Float32Array(source.length);
    for (let line = 0; line < count; line++)
      for (let at = 0; at < length; at++) {
        let most = -Infinity;
        for (let near = Math.max(0, at - reach), last = Math.min(length - 1, at + reach); near <= last; near++) most = Math.max(most, source[line * stride + near * step]);
        out[line * stride + at * step] = most;
      }
    return out;
  };
  return over(over(values, 1, columns, rows, columns), columns, rows, columns, 1);
}

export class FlightGround {
  // map: a land map (ted.js); numbers: what differs from GROUND_NUMBERS; modelOf(file): the data of a model that is
  // loaded, or null to leave out all that stands on the map
  constructor(map, numbers = {}, modelOf = null) {
    this.numbers = { ...GROUND_NUMBERS, ...numbers };
    this.map = map;
    this.version = 0;
    // places made level for buildings: { x, y, radius, height, isKept }
    this.levels = [];
    this.domes = [];
    // the buildings a mode's script put on it (groundbuildings.js), and the fight it wants to be seen below (groundfight.js)
    this.site = null;
    this.fight = null;
    this.waves = null;
    this.isDry = false; // (see withoutWater)
    this.measure(map);
    this.city = this.numbers.city ? new GroundCity(this, this.numbers.city) : null;
    this.beyond = this.city
      ? null
      : !this.numbers.isMade
        ? new LandBeyond(this)
        : this.numbers.hasCountry
          ? new MadeCountry(this)
          : new MadeLand(this);
    this.layOut();
    this.paths = null;
    this.ways = null; // the ways computer pilots know through it (groundways.js)
    this.standing = new GroundThings(this, modelOf);
    this.traffic = modelOf && this.numbers.lanes.length ? new GroundTraffic(this.numbers.lanes, file => drawnSolidOf(modelOf(file))) : null;
    if (this.numbers.waves && map.terrain.water?.mode === 1) this.waves = new Waves(this, this.numbers.waves);
  }

  // What stands on the ground: [{ type, model, x, y, z, heading, tilt, scale, isSolid, matrix }]
  get things() {
    return this.standing.list;
  }

  measure({ terrain, playMin, playMax }) {
    const { numbers } = this,
      wide = playMax[0] - playMin[0],
      deep = playMax[1] - playMin[1],
      share = numbers.city || numbers.isMade ? 1 : Math.min(1, numbers.widest / (numbers.spread * Math.max(wide, deep))),
      // (a battle goes on into the city past the edges of its map)
      halfOf = side => (numbers.city && numbers.half < Infinity ? Math.max : Math.min)(numbers.half, (side * this.spread) / 2);
    this.spread = numbers.spread * share;
    this.rise = numbers.height * share;
    this.middle = { x: (playMin[0] + playMax[0]) / 2, y: (playMin[1] + playMax[1]) / 2 };
    // (the lines of the ground go through the corners of a made map, so that it keeps its edges)
    if (numbers.isMade) for (const axis of ['x', 'y']) this.middle[axis] = Math.round(this.middle[axis] / MAP_CELL) * MAP_CELL;
    this.halfX = halfOf(wide);
    this.halfY = halfOf(deep);
    this.half = Math.max(this.halfX, this.halfY);
    // heights count from the middling ground of the map, so that the battle is about height 0, as one in space
    const sorted = Float32Array.from(terrain.heights).sort();
    this.base = numbers.floor ?? sorted[sorted.length >> 1];
    this.water = terrain.water?.mode ? this.fromMapHeight(terrain.water.level) : null;
    // (`water` is its level now, which a script can move; `mapWater` that of the map)
    this.mapWater = this.water;
    this.hasOpenWater = this.water !== null && !!terrain.water.on;
    const side = (terrain.size - 1) * MAP_CELL,
      low = this.fromMap(0, 0),
      high = this.fromMap(side, side);
    this.mapEdges = { left: low.x, bottom: low.y, right: high.x, top: high.y };
  }

  // ---- the map and the battle ----

  fromMap(x, y) {
    return { x: (x - this.middle.x) * this.spread, y: (y - this.middle.y) * this.spread };
  }

  fromMapHeight(height) {
    return (height - this.base) * this.rise;
  }

  columnOf(x) {
    return (x / this.spread + this.middle.x) / MAP_CELL;
  }

  rowOf(y) {
    return (y / this.spread + this.middle.y) / MAP_CELL;
  }

  // A place past an edge of the map is the one as far inside it, or the edge itself where nothing goes on round a made map.
  mirrored(value) {
    const last = this.map.terrain.size - 1;
    if (this.beyond instanceof MadeLand) return clamp(value, 0, last - 0.001);
    const whole = 2 * last,
      inside = ((value % whole) + whole) % whole;
    return clamp(inside > last ? whole - inside : inside, 0, last - 0.001);
  }

  // The height the map has at a corner of its own, or between them.
  mapHeight(column, row) {
    const { size, heights } = this.map.terrain,
      x = this.mirrored(column),
      y = this.mirrored(row),
      left = x | 0,
      bottom = y | 0,
      across = x - left,
      along = y - bottom,
      at = bottom * size + left;
    const height = (heights[at] * (1 - across) + heights[at + 1] * across) * (1 - along) + (heights[at + size] * (1 - across) + heights[at + size + 1] * across) * along;
    return this.fromMapHeight(height);
  }

  // The corner of the map nearest to a place.
  mapCorner(column, row) {
    return Math.round(this.mirrored(row)) * this.map.terrain.size + Math.round(this.mirrored(column));
  }

  pastMap(x, y) {
    const { left, bottom, right, top } = this.mapEdges;
    return Math.hypot(Math.max(0, left - x, x - right), Math.max(0, bottom - y, y - top));
  }

  // How far past the edge of the battle a place is, less than 0 inside.
  pastBattle(x, y) {
    return Math.max(Math.abs(x) - this.halfX, Math.abs(y) - this.halfY);
  }

  // From 0 to 1: how much of the ground there is the land beyond the map.
  shareBeyond(x, y) {
    const past = this.pastMap(x, y);
    if (past <= 0) return 0;
    return eased(clamp((past + 330 * noise(x / 700, y / 700) * clamp(past / 330, 0, 1)) / GIVES_WAY, 0, 1));
  }

  isBeyond(x, y) {
    return this.shareBeyond(x, y) > 0.5;
  }

  // ---- the ground ----

  plainHeight(x, y) {
    if (this.city) return this.city.heightAt(x, y);
    if (this.beyond instanceof MadeLand) return this.beyond.heightAt(x, y);
    const { beyond, numbers } = this,
      share = this.shareBeyond(x, y),
      past = this.pastMap(x, y);
    let height = this.mapHeight(this.columnOf(x), this.rowOf(y));
    if (numbers.isMade) height += share && (beyond.withLakes(x, y, beyond.heightAt(x, y)) - height) * share;
    else {
      if (share > 0) height += (beyond.heightAt(x, y) - height) * share;
      height = beyond.withLakes(x, y, height);
    }
    if (past <= MOUNTAINS_FROM) return height;
    // (ridges: noise folded over its middle, in three sizes)
    const ridges =
      (1 - Math.abs(noise(x / 7000, y / 7000))) * 0.6 + (1 - Math.abs(noise(x / 2600 + 31, y / 2600))) * 0.28 + (1 - Math.abs(noise(x / 1100, y / 1100 + 57))) * 0.12;
    return height + easedBetween(MOUNTAINS_FROM, MOUNTAINS_TO, past) * beyond.mountainsToward(x, y) * numbers.mountains * Math.max(0, ridges - 0.42) * 1.7;
  }

  layOut() {
    const { numbers } = this,
      across = linesOver(this.halfX, numbers),
      along = linesOver(this.halfY, numbers),
      xs = across.lines,
      ys = along.lines,
      heights = new Float32Array(xs.length * ys.length);
    for (let row = 0, at = 0; row < ys.length; row++) for (let column = 0; column < xs.length; column++, at++) heights[at] = this.plainHeight(xs[column], ys[row]);
    // (the streets of a city keep their edges, and a made map all it has)
    const own = numbers.hasCountry ? heights.slice() : null;
    this.shore =
      this.city || (numbers.isMade && !own)
        ? null
        : shapeField(
            { xs, ys, heights },
            { water: this.water, steepest: numbers.steepest, freeAt: this.hasOpenWater ? this.beyond.freeOfBuildings() : null }
          );
    if (own) keepMap(this, { xs, ys, heights }, own);
    this.far = new PaintedGrid(this, { xs, ys, columns: xs.length, rows: ys.length, heights, firstColumn: across.first, firstRow: along.first });
    const left = -across.edge,
      bottom = -along.edge,
      { cell } = numbers;
    this.grid = new PaintedGrid(this, { columns: across.count, rows: along.count, cell, left, bottom, xs: xs.subarray(across.first, across.first + across.count), ys: ys.subarray(along.first, along.first + along.count), heights: new Float32Array(across.count * along.count) });
    this.copyToGrid(0, along.count - 1);
    this.measureHeights();
  }

  // The even part of the ground, copied from the whole of it.
  copyToGrid(firstRow, lastRow) {
    const { grid, far } = this;
    for (let row = firstRow; row <= lastRow; row++) {
      const from = (row + far.firstRow) * far.columns + far.firstColumn;
      grid.heights.set(far.heights.subarray(from, from + grid.columns), row * grid.columns);
    }
  }

  measureHeights() {
    this.lowest = Infinity;
    this.highest = -Infinity;
    for (let y = -this.halfY; y <= this.halfY; y += PATH_CELL)
      for (let x = -this.halfX; x <= this.halfX; x += PATH_CELL) {
        const height = this.heightAt(x, y);
        this.lowest = Math.min(this.lowest, height);
        this.highest = Math.max(this.highest, height);
      }
    this.ceiling = this.highest + this.numbers.ceiling;
  }

  // The gap between two lines a place is in.
  gapAt(lines, first, edge, value) {
    if (value >= -edge && value < edge) return (((value + edge) / this.numbers.cell) | 0) + first;
    let low = 0,
      high = lines.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (lines[middle] <= value) low = middle;
      else high = middle;
    }
    return low;
  }

  columnAt(x) {
    return this.gapAt(this.far.xs, this.far.firstColumn, -this.grid.left, x);
  }

  rowAt(y) {
    return this.gapAt(this.far.ys, this.far.firstRow, -this.grid.bottom, y);
  }

  // The height of the ground, on the very triangle that is drawn there.
  heightAt(x, y) {
    const { xs, ys, columns, heights } = this.far,
      column = this.columnAt(x),
      row = this.rowAt(y),
      across = (x - xs[column]) / (xs[column + 1] - xs[column]),
      along = (y - ys[row]) / (ys[row + 1] - ys[row]),
      at = row * columns + column,
      here = heights[at],
      opposite = heights[at + columns + 1];
    if (across >= along) {
      const beside = heights[at + 1];
      return here + (beside - here) * across + (opposite - beside) * along;
    }
    const above = heights[at + columns];
    return here + (above - here) * along + (opposite - above) * across;
  }

  // How high the water is, where it lies over the ground, or -Infinity.
  waterAt(x, y) {
    if (this.waves?.isSolid) return this.waves.drawnAt(x, y);
    return this.water !== null && this.water > this.heightAt(x, y) ? this.water : -Infinity;
  }

  // Moves the water on to this time of the battle.
  follow(time) {
    this.waves?.follow(time);
  }

  // What moves the water, made when a script first does.
  movingWater() {
    if (this.water === null || this.waves) return this.waves;
    this.waves = new Waves(this, null);
    // (the water as it stood may be in what was measured)
    this.paths = null;
    return this.waves;
  }

  // The ground, or the water over it.
  surfaceAt(x, y) {
    const height = this.heightAt(x, y);
    if (this.water === null || this.water <= height) return height;
    return this.waves?.isSolid ? Math.max(height, this.water + this.waves.drawnRiseAt(x, y)) : this.water;
  }

  normalAt(x, y, out) {
    const step = this.numbers.cell / 2,
      alongX = (this.surfaceAt(x + step, y) - this.surfaceAt(x - step, y)) / (2 * step),
      alongY = (this.surfaceAt(x, y + step) - this.surfaceAt(x, y - step)) / (2 * step);
    return facing(out, alongX, alongY);
  }

  slopeAt(x, y, step = 24) {
    return Math.hypot(this.heightAt(x + step, y) - this.heightAt(x - step, y), this.heightAt(x, y + step) - this.heightAt(x, y - step)) / (2 * step);
  }

  // ---- places for buildings ----

  // Makes the ground level about a place, easing back to what it was over as far again. What was made level before stays.
  // height: the height it gets, or null for the average there; isKept: nothing of the map stays there. Returns the height.
  makeLevel(x, y, radius, { height = null, isKept = true } = {}) {
    const near = this.levels.filter(level => Math.hypot(level.x - x, level.y - y) < level.radius * (1 + LEVEL_EDGE) + radius * 2);
    let wanted = height ?? this.averageHeight(x, y, radius);
    if (height === null) for (const level of near) if (Math.hypot(level.x - x, level.y - y) < level.radius * (1 + LEVEL_EDGE) + radius) wanted = level.height;
    const level = { x, y, radius, height: wanted, isKept };
    this.applyLevel(level, near.filter(other => Math.abs(other.height - wanted) > 0.5));
    return wanted;
  }

  averageHeight(x, y, radius) {
    let sum = this.heightAt(x, y);
    for (let turn = 0; turn < 12; turn++)
      for (const share of [0.4, 0.8]) sum += this.heightAt(x + Math.cos((turn * Math.PI) / 6) * radius * share, y + Math.sin((turn * Math.PI) / 6) * radius * share);
    return Math.max(sum / 25, this.water === null ? -Infinity : this.mapWater + ABOVE_WATER);
  }

  applyLevel(level, others) {
    const { xs, ys, columns, heights } = this.far,
      { x, y, radius, height } = level,
      firstColumn = this.columnAt(x - radius * 2),
      lastColumn = Math.min(xs.length - 1, this.columnAt(x + radius * 2) + 1),
      firstRow = this.rowAt(y - radius * 2),
      lastRow = Math.min(ys.length - 1, this.rowAt(y + radius * 2) + 1);
    for (let row = firstRow; row <= lastRow; row++)
      for (let column = firstColumn; column <= lastColumn; column++) {
        const away = Math.hypot(xs[column] - x, ys[row] - y);
        if (away >= radius * 2) continue;
        let share = eased(clamp(2 - away / radius, 0, 1));
        for (const other of others) share *= eased(clamp((Math.hypot(xs[column] - other.x, ys[row] - other.y) / other.radius - 1) / LEVEL_EDGE, 0, 1));
        const at = row * columns + column;
        heights[at] += (height - heights[at]) * share;
      }
    this.levels.push(level);
    this.copyToGrid(clamp(firstRow - this.far.firstRow, 0, this.grid.rows - 1), clamp(lastRow - this.far.firstRow, 0, this.grid.rows - 1));
    this.standing?.settle(level);
    this.touch();
  }

  // Something about the ground changed.
  touch() {
    this.version++;
    this.paths = null;
  }

  // ---- how low craft can fly ----

  // The highest there is around each place of a coarse grid: `ground` alone, `all` with the domes that are up and what
  // craft fly over, and `tops` with everything that stands on it, for ships.
  measurePaths() {
    const outX = this.halfX + PATH_MARGIN,
      outY = this.halfY + PATH_MARGIN,
      columns = Math.ceil((2 * outX) / PATH_CELL) + 1,
      rows = Math.ceil((2 * outY) / PATH_CELL) + 1,
      reach = Math.round(this.numbers.look / PATH_CELL),
      heights = new Float32Array(columns * rows),
      // (water that moves is added when a height is asked for, so that the land is not measured again for it)
      heightAt = (x, y) => (this.waves ? this.heightAt(x, y) : this.surfaceAt(x, y));
    for (let row = 0, at = 0; row < rows; row++)
      for (let column = 0; column < columns; column++, at++) heights[at] = heightAt(column * PATH_CELL - outX, row * PATH_CELL - outY);
    const raise = (x, y, height) => {
      const column = Math.floor((x + outX) / PATH_CELL),
        row = Math.floor((y + outY) / PATH_CELL);
      if (column < 0 || row < 0 || column >= columns - 1 || row >= rows - 1) return;
      const at = row * columns + column;
      for (const corner of [at, at + 1, at + columns, at + columns + 1]) if (height > heights[corner]) heights[corner] = height;
    };
    const raiseAround = (x, y, wide, height) => {
      for (let across = -wide; across <= wide; across += PATH_CELL / 2) for (let along = -wide; along <= wide; along += PATH_CELL / 2) raise(x + across, y + along, height);
    };
    const { far } = this;
    for (let row = 0, at = 0; row < far.rows; row++) for (let column = 0; column < far.columns; column++, at++) raise(far.xs[column], far.ys[row], far.heights[at]);
    this.paths = { outX, outY, columns, rows, ground: highestAround(heights, columns, rows, reach), all: null, tops: null };
    this.standing?.raise(raiseAround);
    for (const dome of this.domes) if (dome.isUp) raiseAround(dome.x, dome.y, dome.radius + PATH_CELL, dome.z + dome.radius);
    this.paths.all = highestAround(heights, columns, rows, reach);
    this.standing?.raise(raiseAround, Infinity);
    this.paths.tops = highestAround(heights, columns, rows, 1);
    return this.paths;
  }

  // The highest that water with waves, or whose level moves, can stand. Where it is over all ground near, it is there.
  get highestWater() {
    return this.waves ? this.waves.highest : -Infinity;
  }

  isKnown(x, y) {
    return Math.abs(x) < this.halfX + PATH_MARGIN - 200 && Math.abs(y) < this.halfY + PATH_MARGIN - 200;
  }

  highestNear(values, x, y) {
    const { outX, outY, columns, rows } = this.paths,
      across = clamp((x + outX) / PATH_CELL, 0, columns - 1.001),
      along = clamp((y + outY) / PATH_CELL, 0, rows - 1.001),
      column = across | 0,
      row = along | 0,
      shareX = across - column,
      shareY = along - row,
      at = row * columns + column;
    const height =
      (values[at] * (1 - shareX) + values[at + 1] * shareX) * (1 - shareY) +
      (values[at + columns] * (1 - shareX) + values[at + columns + 1] * shareX) * shareY;
    return Math.max(height, this.highestWater);
  }

  // The height a craft must stay above to be clear of everything near: hills, water, trees, buildings and domes. Things
  // taller than a craft flies over (`flyOver`) are not in it: it flies round those.
  clearHeightAt(x, y, room = this.numbers.clearance) {
    if (!this.isKnown(x, y)) return this.surfaceAt(x, y) + this.numbers.look + room;
    return this.highestNear((this.paths || this.measurePaths()).all, x, y) + room;
  }

  // The highest there is under a hull that lies this way: hills, water and all that stands there, however tall. long, wide:
  // half its length and width.
  highestUnder(x, y, heading, long, wide) {
    const { outX, outY, columns, rows, tops } = this.paths || this.measurePaths(),
      cos = Math.cos(heading),
      sin = Math.sin(heading),
      // (each corner of the grid knows the next ones too)
      alongs = Math.max(1, Math.ceil(long / PATH_CELL)),
      asides = Math.max(1, Math.ceil(wide / PATH_CELL));
    let highest = this.highestWater;
    for (let i = 0; i <= alongs; i++)
      for (let k = 0; k <= asides; k++) {
        const along = ((2 * i) / alongs - 1) * long,
          aside = ((2 * k) / asides - 1) * wide,
          column = clamp(Math.round((x + cos * along - sin * aside + outX) / PATH_CELL), 0, columns - 1),
          row = clamp(Math.round((y + sin * along + cos * aside + outY) / PATH_CELL), 0, rows - 1);
        highest = Math.max(highest, tops[row * columns + column]);
      }
    return highest;
  }

  // The height to aim for on the way to a place, so that a craft begins to climb in time for what lies between.
  clearHeightAhead(x, y, z, toX, toY, ahead = 1500, room = this.numbers.clearance) {
    const distance = Math.hypot(toX - x, toY - y) || 1,
      wayX = (toX - x) / distance,
      wayY = (toY - y) / distance,
      end = Math.min(distance, ahead);
    let climb = -Infinity;
    for (let along = PATH_CELL; along < end; along += PATH_CELL) climb = Math.max(climb, (this.clearHeightAt(x + wayX * along, y + wayY * along, room) - z) / along);
    return Math.max(climb > 0 ? z + climb * distance : -Infinity, this.clearHeightAt(toX, toY, room));
  }

  // ---- what a line meets ----

  // Whether the ground may be within `room` of a place.
  isNearGround(x, y, z, room) {
    return room > PIECE || !this.isKnown(x, y) || z - room < this.highestNear((this.paths || this.measurePaths()).ground, x, y);
  }

  // Whether the ground, or anything on it, may be within `room` of a place.
  near(x, y, z, room) {
    return (
      this.isNearGround(x, y, z, room) ||
      this.standing.near(x, y, z, room) ||
      this.isNearDome(x, y, z, room) ||
      !!this.traffic?.near(x, y, z, room)
    );
  }

  // The share, 0 to 1, of the way from one place to another at which it first meets the ground, something on it, a
  // building or a dome, or -1. outNormal gets the way the surface faces. forShots: buildings that are units of the battle
  // are left to the battle, which knows whose shots hit them.
  hit(x0, y0, z0, x1, y1, z1, outNormal = null, forShots = false) {
    const first = this.hitSolid(x0, y0, z0, x1, y1, z1, outNormal, forShots),
      share = this.domes.length ? this.hitDome(x0, y0, z0, x1, y1, z1, outNormal && met) : -1;
    if (share < 0 || (first >= 0 && first <= share)) return first;
    if (outNormal) copyTo(outNormal, met);
    return share;
  }

  // The same without the domes, which light goes through.
  hitSolid(x0, y0, z0, x1, y1, z1, outNormal = null, forShots = false) {
    let first = this.hitGround(x0, y0, z0, x1, y1, z1, outNormal);
    const take = share => {
      if (share < 0 || (first >= 0 && first <= share)) return;
      first = share;
      if (outNormal) copyTo(outNormal, met);
    };
    take(this.standing.hit(x0, y0, z0, x1, y1, z1, outNormal && met, forShots));
    if (this.traffic) take(this.traffic.hit(x0, y0, z0, x1, y1, z1, outNormal && met));
    return first;
  }

  hitGround(x0, y0, z0, x1, y1, z1, outNormal = null) {
    const pieces = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / PIECE)),
      { ground } = this.paths || this.measurePaths();
    for (let piece = 0; piece < pieces; piece++) {
      const from = piece / pieces,
        to = (piece + 1) / pieces,
        toX = x0 + (x1 - x0) * to,
        toY = y0 + (y1 - y0) * to,
        fromZ = z0 + (z1 - z0) * from,
        toZ = z0 + (z1 - z0) * to;
      // (far above everything near, as most shots and craft are)
      if (this.isKnown(toX, toY) && Math.min(fromZ, toZ) > this.highestNear(ground, toX, toY)) continue;
      const share = this.hitPiece(x0 + (x1 - x0) * from, y0 + (y1 - y0) * from, fromZ, toX, toY, toZ, outNormal);
      if (share >= 0) return from + (to - from) * share;
    }
    return -1;
  }

  // Follows a short line from one square of the ground to the next.
  hitPiece(x0, y0, z0, x1, y1, z1, outNormal) {
    const { xs, ys, columns, rows, heights } = this.far,
      dx = x1 - x0,
      dy = y1 - y0,
      dz = z1 - z0;
    let column = this.columnAt(x0),
      row = this.rowAt(y0),
      from = 0,
      found = -1;
    for (let count = 0; count < MOST_CELLS && found < 0; count++) {
      const left = xs[column],
        bottom = ys[row],
        wide = xs[column + 1] - left,
        deep = ys[row + 1] - bottom,
        leavesX = dx ? (xs[column + (dx > 0 ? 1 : 0)] - x0) / dx : Infinity,
        leavesY = dy ? (ys[row + (dy > 0 ? 1 : 0)] - y0) / dy : Infinity,
        to = Math.max(from, Math.min(1, leavesX, leavesY)),
        at = row * columns + column,
        here = heights[at],
        beside = heights[at + 1],
        above = heights[at + columns],
        opposite = heights[at + columns + 1];
      if (Math.min(z0 + dz * from, z0 + dz * to) < Math.max(here, beside, above, opposite)) {
        // (more than 0 on the triangle at the right bottom, less on the other)
        const sideAt = share => (x0 + dx * share - left) / wide - (y0 + dy * share - bottom) / deep,
          first = sideAt(from),
          last = sideAt(to),
          crosses = first * last < 0 ? from + ((to - from) * first) / (first - last) : to;
        const meet = (start, end) => {
          const isRight = sideAt((start + end) / 2) >= 0,
            slopeX = (isRight ? beside - here : opposite - above) / wide,
            slopeY = (isRight ? opposite - beside : above - here) / deep,
            overAt = share => z0 + dz * share - here - slopeX * (x0 + dx * share - left) - slopeY * (y0 + dy * share - bottom),
            before = overAt(start),
            after = overAt(end);
          if (before >= -1e-3 && after >= 0) return;
          found = before <= 0 ? start : start + ((end - start) * before) / (before - after);
          if (outNormal) facing(outNormal, slopeX, slopeY);
        };
        meet(from, crosses);
        if (found < 0 && crosses < to) meet(crosses, to);
      }
      if (to >= 1) break;
      from = to;
      if (leavesX <= leavesY) column += dx > 0 ? 1 : -1;
      else row += dy > 0 ? 1 : -1;
      if (column < 0 || row < 0 || column > columns - 2 || row > rows - 2) break;
    }
    return this.waves?.isSolid ? this.hitWaves(x0, y0, z0, x1, y1, z1, found, outNormal) : this.hitWater(z0, z1, found, outNormal);
  }

  hitWater(z0, z1, found, outNormal) {
    if (this.water === null || this.isDry || Math.min(z0, z1) >= this.water) return found;
    const share = z0 <= this.water ? 0 : (z0 - this.water) / (z0 - z1);
    if (found >= 0 && found <= share) return found;
    if (outNormal) facing(outNormal, 0, 0);
    return share;
  }

  hitWaves(x0, y0, z0, x1, y1, z1, found, outNormal) {
    const share = this.isDry ? -1 : this.waves.hit(x0, y0, z0, x1, y1, z1);
    if (share < 0 || (found >= 0 && found <= share)) return found;
    if (outNormal) this.waterNormal(x0 + (x1 - x0) * share, y0 + (y1 - y0) * share, outNormal);
    return share;
  }

  // The way the water faces.
  waterNormal(x, y, out) {
    if (!this.waves?.isSolid) return facing(out, 0, 0);
    const at = (toX, toY) => this.water + this.waves.riseAt(x + toX, y + toY, this.water - this.heightAt(x + toX, y + toY));
    return facing(out, (at(SLOPE, 0) - at(-SLOPE, 0)) / (2 * SLOPE), (at(0, SLOPE) - at(0, -SLOPE)) / (2 * SLOPE));
  }

  // What `work` gives where no line meets the water, only the ground under it and what stands there.
  withoutWater(work) {
    this.isDry = true;
    try {
      return work();
    } finally {
      this.isDry = false;
    }
  }

  // ---- domes ----

  // A dome is a ball about its foot, met from either side.
  hitDome(x0, y0, z0, x1, y1, z1, outNormal = null) {
    let first = -1;
    for (const dome of this.domes) {
      if (!dome.isUp) continue;
      const share = hitBall(dome, x0, y0, z0, x1, y1, z1);
      if (share < 0 || (first >= 0 && first <= share)) continue;
      first = share;
      if (!outNormal) continue;
      const side = Math.hypot(x0 - dome.x, y0 - dome.y, z0 - dome.z) >= dome.radius ? 1 : -1;
      outNormal.x = ((x0 + (x1 - x0) * share - dome.x) / dome.radius) * side;
      outNormal.y = ((y0 + (y1 - y0) * share - dome.y) / dome.radius) * side;
      outNormal.z = ((z0 + (z1 - z0) * share - dome.z) / dome.radius) * side;
    }
    return first;
  }

  isNearDome(x, y, z, room) {
    return this.domes.some(dome => dome.isUp && Math.abs(Math.hypot(x - dome.x, y - dome.y, z - dome.z) - dome.radius) < room);
  }
}

const met = { x: 0, y: 0, z: 1 };
const copyTo = (out, from) => {
  out.x = from.x;
  out.y = from.y;
  out.z = from.z;
};

// The way ground faces that rises so much along x and along y.
function facing(out, alongX, alongY) {
  const long = Math.hypot(alongX, alongY, 1);
  out.x = -alongX / long;
  out.y = -alongY / long;
  out.z = 1 / long;
  return out;
}

function hitBall({ x, y, z, radius }, x0, y0, z0, x1, y1, z1) {
  const fromX = x0 - x,
    fromY = y0 - y,
    fromZ = z0 - z,
    dx = x1 - x0,
    dy = y1 - y0,
    dz = z1 - z0,
    long = dx * dx + dy * dy + dz * dz,
    along = fromX * dx + fromY * dy + fromZ * dz,
    outside = fromX * fromX + fromY * fromY + fromZ * fromZ - radius * radius,
    root = along * along - long * outside;
  if (root < 0 || long < 1e-12) return -1;
  const share = (-along - (outside > 0 ? 1 : -1) * Math.sqrt(root)) / long;
  return share >= 0 && share <= 1 ? share : -1;
}

// Heights with the ground's textures, which are only worked out when something draws them.
class PaintedGrid {
  constructor(ground, parts) {
    Object.assign(this, parts);
    this.ground = ground;
    this.painted = null;
  }

  get layers() {
    return (this.painted ||= this.paint()).layers;
  }

  get shades() {
    return (this.painted ||= this.paint()).shades;
  }

  paint() {
    const { columns, rows, xs, ys, ground } = this,
      layers = new Uint8Array(columns * rows),
      shades = new Uint8Array(columns * rows),
      out = { layer: 0, shade: 254 };
    for (let row = 0, at = 0; row < rows; row++)
      for (let column = 0; column < columns; column++, at++) {
        (ground.city || ground.beyond).paintAt(xs[column], ys[row], out);
        layers[at] = out.layer;
        shades[at] = out.shade;
      }
    return { layers, shades };
  }
}
