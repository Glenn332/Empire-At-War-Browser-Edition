// What stands in a city below a battle (groundcity.js): the map's own towers in rows along the streets and facing them,
// low walls along the blocks with masts and statues on them, and towers past where anyone flies, which are only seen.
import { clamp, noise } from './groundshape.js';
import { SEEN_PAST, SOLID_PAST, chanceAt } from './groundcity.js';

const RINGS = 5, // rows of towers one behind the other in a block
  FIRST_ROW = 58, // how far the first one is from the street
  ROW_APART = 112,
  ROW_OFF = 11,
  ROW_MOVES = 60; // a tower is moved no farther than this to stand in its row
const MOST_STEPS = 400;
const GAP = 12, // between two towers of a row
  LEAST_GAP = 8;
const YARDS = 0.3; // the share of places behind the first row that stay empty
const SUNK = 2;
const STRAIGHT = 14; // degrees: a tower that faces nearly along the grid or its diagonals is turned so
const SQUARE_TOWER = 1.45, // how much larger the tower on a square is
  SQUARE_ROOM = 120;
const WALL_FROM_BLOCK = 6,
  WALL_LOOK = 24;
const FAR = [100, 190], // between two towers only seen, near the battle and far out
  FAR_EMPTY = [0.12, 0.42],
  FAR_WIDER = 0.35;
const SHARES = 160; // the side of a square towers are looked up in
const ON_WALL_EVERY = 3,
  OTHER_EVERY = 12;
const DEGREES = 180 / Math.PI;

// The way out of a block, in degrees.
function facingOut(way) {
  const angle = Math.atan2(-way.y, -way.x) * DEGREES,
    straight = Math.round(angle / 45) * 45;
  return Math.abs(angle - straight) < STRAIGHT ? straight : angle;
}

export class CityTowers {
  // kinds: the map's towers, [{ type, name, model, shape, scale, wide }]; wall: the same of a piece of wall, or null;
  // isFree(x, y, room): whether nothing else stands there
  constructor(ground, { kinds, wall, onWalls, isFree }) {
    Object.assign(this, { ground, city: ground.city, wall, onWalls, isFree });
    this.kinds = [...kinds].sort((one, other) => (one.type.name < other.type.name ? -1 : 1));
    this.places = [];
    this.walls = [];
    this.taken = new Map();
  }

  // All of them, as places for GroundThings.
  all() {
    if (this.kinds.length) for (let ring = 0; ring < RINGS; ring++) this.fillRing(ring);
    this.city.grid.forEachBlock(SEEN_PAST + this.ground.half, block => this.surround(block));
    if (this.wall) this.wallCanal();
    this.places.push(...this.walls, ...this.thingsOnWalls());
    return this.places;
  }

  put(item, x, y, turn, { size = 1, z = this.ground.heightAt(x, y) - SUNK, stretch = 1, isFar = false, places = this.places } = {}) {
    places.push({ ...item, x, y, z, lift: 0, turns: [0, 0, turn], scale: item.scale * size, stretch, isOwn: false, isFixed: true, isFar });
  }

  // ---- rows of towers ----

  keyAt(x, y) {
    return Math.floor(x / SHARES) * 65536 + Math.floor(y / SHARES);
  }

  fits(x, y, half) {
    for (let across = -SHARES; across <= SHARES; across += SHARES)
      for (let along = -SHARES; along <= SHARES; along += SHARES) for (const other of this.taken.get(this.keyAt(x + across, y + along)) || []) if (Math.hypot(other.x - x, other.y - y) < half + other.half + LEAST_GAP) return false;
    return true;
  }

  take(x, y, half) {
    const key = this.keyAt(x, y);
    if (!this.taken.has(key)) this.taken.set(key, []);
    this.taken.get(key).push({ x, y, half });
  }

  // Which tower stands at a place, and how much larger than on the map. Some quarters are taller than others.
  chosenAt(x, y, ring) {
    const tall = clamp(0.5 + 0.9 * noise(x / 2100 + 3.3, y / 2100 - 8.1), 0, 1),
      size = 0.76 + 0.2 * chanceAt(x / 31, y / 37) + 0.06 * ring + (this.ground.pastBattle(x, y) > 0 ? 1 : 0.5) * tall * tall;
    return { item: this.kinds[Math.floor(chanceAt(y / 23, x / 29) * 9973) % this.kinds.length], size };
  }

  // One row in every block, so far from its streets.
  fillRing(ring) {
    const depth = FIRST_ROW + ring * ROW_APART;
    this.city.forEachAtDepth(depth, ROW_OFF, (x, y) => this.followRow(x, y, depth, ring));
  }

  // Sets towers one beside the other along the row, from a place on until two in a row do not fit.
  followRow(startX, startY, depth, ring) {
    const { city } = this;
    let x = startX,
      y = startY,
      missed = 0;
    for (let step = 0; step < MOST_STEPS && missed < 2; step++) {
      const way = city.wayIn(x, y),
        { item, size } = this.chosenAt(x, y, ring),
        half = (item.wide * size) / 2;
      if (way) {
        // (a wide one stands further back)
        const move = Math.max(depth, half + 14) - city.depthAt(x, y);
        if (Math.abs(move) > ROW_MOVES) return;
        x += way.x * move;
        y += way.y * move;
      }
      if (Math.max(Math.abs(x), Math.abs(y)) < city.solidReach && city.depthAt(x, y) > half + 6 && this.fits(x, y, half)) {
        missed = 0;
        this.take(x, y, half);
        if ((!ring || chanceAt(x / 19, y / 17) > YARDS) && this.isFree(x, y, half)) this.put(item, x, y, way ? facingOut(way) - 90 : 0, { size });
      } else missed++;
      if (!way) return;
      x -= way.y * (2 * half + GAP);
      y += way.x * (2 * half + GAP);
    }
  }

  // ---- about a block ----

  surround(block) {
    const { ground } = this,
      x = (block.left + block.right) / 2,
      y = (block.bottom + block.top) / 2,
      past = ground.pastBattle(x, y);
    if (block.isSquare) {
      if (past < SOLID_PAST - 400) this.fillSquare(block, x, y);
      return;
    }
    if (this.wall && past < SOLID_PAST - 200) this.wallBlock(block);
    if (this.kinds.length && past >= SOLID_PAST - 500) this.fillFarBlock(block, past);
  }

  fillSquare({ column, row }, x, y) {
    const { city, kinds } = this;
    if (!kinds.length || city.kindAt(x, y) !== 'street' || city.roomAt(x, y) <= SQUARE_ROOM || !this.isFree(x, y, 90)) return;
    this.put(kinds[kinds.length - 1 - ((column * 5 + row * 3 + 400) % Math.min(3, kinds.length))], x, y, 0, { size: SQUARE_TOWER });
  }

  // Towers along the sides of a block far out: the further, the fewer and the wider.
  fillFarBlock({ left, right, bottom, top }, past) {
    const share = clamp((past - SOLID_PAST) / (SEEN_PAST - SOLID_PAST), 0, 1),
      apart = FAR[0] + (FAR[1] - FAR[0]) * share,
      empty = FAR_EMPTY[0] + (FAR_EMPTY[1] - FAR_EMPTY[0]) * share;
    const row = (fromX, fromY, toX, toY, turn) => {
      const count = Math.floor(Math.hypot(toX - fromX, toY - fromY) / apart);
      for (let i = 0; i < count; i++) {
        const x = fromX + ((toX - fromX) * (i + 0.5)) / count,
          y = fromY + ((toY - fromY) * (i + 0.5)) / count;
        if (Math.max(Math.abs(x), Math.abs(y)) < this.city.solidReach || chanceAt(x / 19, y / 17) < empty) continue;
        const { item, size } = this.chosenAt(x, y, 1);
        this.put(item, x, y, turn, { size: size * (1 + FAR_WIDER * share), isFar: true });
      }
    };
    row(left, bottom + 60, right, bottom + 60, 180);
    row(left, top - 60, right, top - 60, 0);
    if (top - bottom <= 220) return;
    row(left + 60, bottom + 110, left + 60, top - 110, 90);
    row(right - 60, bottom + 110, right - 60, top - 110, 270);
  }

  // ---- walls ----

  wallBlock({ left, right, bottom, top }) {
    const off = WALL_FROM_BLOCK;
    this.wallLine(left + off, bottom, left + off, top, [1, 0]);
    this.wallLine(right - off, bottom, right - off, top, [-1, 0]);
    this.wallLine(left, bottom + off, right, bottom + off, [0, 1]);
    this.wallLine(left, top - off, right, top - off, [0, -1]);
  }

  // Along both sides of the canal past the map, between the avenues that cross it.
  wallCanal() {
    const { city, ground } = this;
    if (!city.canal) return;
    const { across } = city.grid;
    for (let i = 0; i + 1 < across.length; i++) {
      const left = across[i].to,
        right = across[i + 1].from,
        x = Math.abs(left + right) / 2;
      if (x < city.solidReach && x > -ground.mapEdges.left) for (const y of city.canal) this.wallLine(left, y, right, y, null);
    }
  }

  // Pieces of wall, drawn out to meet end to end. into: the way into the block a piece must stand at the edge of.
  wallLine(fromX, fromY, toX, toY, into) {
    const { ground, wall } = this,
      long = Math.hypot(toX - fromX, toY - fromY),
      count = Math.max(1, Math.round(long / (wall.long * 1.5)));
    for (let i = 0; i < count; i++) {
      const x = fromX + ((toX - fromX) * (i + 0.5)) / count,
        y = fromY + ((toY - fromY) * (i + 0.5)) / count,
        reachX = ((toX - fromX) / count) * 0.4,
        reachY = ((toY - fromY) / count) * 0.4;
      if (into && ![-1, 0, 1].every(end => this.isAtEdge(x + reachX * end, y + reachY * end, into))) continue;
      this.put(wall, x, y, fromX === toX ? 0 : 90, { z: ground.heightAt(x, y), stretch: long / count / wall.long, places: this.walls });
    }
  }

  isAtEdge(x, y, [alongX, alongY]) {
    const { city } = this;
    return city.kindAt(x + alongX * WALL_LOOK, y + alongY * WALL_LOOK) === 'block' && city.kindAt(x - alongX * WALL_LOOK, y - alongY * WALL_LOOK) === 'street';
  }

  // The first kind most often, now and then one of the others in turn.
  thingsOnWalls() {
    const [usual, ...others] = this.onWalls,
      places = [];
    if (!usual) return places;
    this.walls.forEach((wall, number) => {
      if (number % ON_WALL_EVERY) return;
      const item = number % OTHER_EVERY || !others.length ? usual : others[(number / OTHER_EVERY) % others.length];
      this.put(item, wall.x, wall.y, wall.turns[2], { z: wall.z + this.wall.tall, places });
    });
    return places;
  }
}
