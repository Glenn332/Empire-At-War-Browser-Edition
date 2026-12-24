// Where the ships of a battle that is only there to be seen are (HUD.Show_Distant_Battle), and who fires at whom.
// Everything follows from a seed, so all players see the same battle and nothing is sent. distantlines.js lays the same
// ships out as two fleets with a front between them.
const TURN = Math.PI * 2;
const ROOM = 6000; // between the edge of the map and the nearest ships
const REACH = 30000; // how far the ships go on from there
const MAP_HEIGHT = 8800; // a craft can be this far above or below the middle of the map
// the heights ships gather at, how far they scatter around those, and how many of them do
const LAYERS = [
  { z: 300, deep: 2600, share: 0.31 },
  { z: -5200, deep: 2500, share: 0.2 },
  { z: -11300, deep: 1700, share: 0.24 },
  { z: 5800, deep: 2700, share: 0.13 },
  { z: 12300, deep: 2600, share: 0.12 }
];
const WAVE = 900; // a layer goes up and down by this much
// more ships at every height, too far away for anything but their shapes
const RING = { from: 42000, to: 64000, high: 23000 };
const FIGHT_ROOM = 4100; // between the middles of two fights
const FIGHT_REACH = 5200; // a fight with its ships' drift and shots
const NEIGHBOURS = 5200; // ships this near each other are seen side by side
const GUN_RANGE = 6000;
const USUAL_REACH = 2500; // half a small ship with its drift and craft
const OVER_PLANETS = 2500; // more room over a planet, or the ships seem to skim it
const BEST_KNOWN = 9; // ships that come this often also stand where the largest do
const ALONGSIDE = 0.93; // two ships that point the same way
const MOST_TRIES = 6000;
const MOST_LOOKS = 10;
const DEFAULT_LENGTHS = [500, 900, 1600, 2600].map(length => ({ length, often: 1 }));
// how many of a side's ships are in a fight, from which part of its list (shortest first), and how far apart they are
const RANKS = [
  { least: 1, more: 0.35, from: 0.6, to: 1, along: 1100, near: 750, wide: 500, high: 700, next: 2700 },
  { least: 2, more: 0.5, from: 0.3, to: 0.8, along: 3000, near: 900, wide: 1800, high: 900, next: 0 },
  { least: 1, more: 0.5, from: 0, to: 0.35, along: 3400, near: 300, wide: 2400, high: 1100, next: 0 }
];

export function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

// The same number from 0 to 1 whenever it is asked for, for a thing, its turn and a use.
export function chance(thing, turn, use = 0) {
  let hash = Math.imul(thing + 1, 374761393) ^ Math.imul(turn + 1, 668265263) ^ Math.imul(use + 1, 2147483629);
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
  hash = Math.imul(hash ^ (hash >>> 16), 2246822519);
  return ((hash ^ (hash >>> 15)) >>> 0) / 4294967296;
}

export function shipAt(ship, time, out) {
  const along = ship.drift * Math.sin(time * ship.pace + ship.phase);
  out.x = ship.x + ship.dx * along;
  out.y = ship.y + ship.dy * along;
  out.z = ship.z + ship.dz * along;
  return out;
}

// Plans a battle as if everything were `spread` times smaller. grow() brings it to its real size.
export class DistantPlan {
  constructor(seed, { min, max }, solids, sides) {
    const random = (this.random = randomFrom(seed));
    this.sides = sides.map(kinds => (kinds.length ? kinds : DEFAULT_LENGTHS));
    this.middle = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 };
    this.half = { x: (max.x - min.x) / 2 + ROOM, y: (max.y - min.y) / 2 + ROOM };
    // what a ship outside the map could never touch does not matter
    this.solids = solids.filter(ball => !this.isInside(ball, -ROOM - ball.r));
    this.ships = [];
    this.fights = [];
    this.squadrons = [];
    // some directions are more crowded than others
    this.waves = [1, 2, 3].map(count => ({ count, at: random() * TURN, high: (0.4 + 0.6 * random()) / count }));
    this.bend = [random() * TURN, random() * TURN];
    // (a layer clear of the map stays clear of it)
    const layers = LAYERS.map(({ z, deep, share }) => ({
        z: z + (Math.abs(z) > MAP_HEIGHT ? Math.sign(z) * 900 * random() : 700 * this.around()),
        deep,
        share: share * (0.65 + 0.7 * random())
      })),
      shares = layers.reduce((sum, layer) => sum + layer.share, 0);
    this.layers = layers.map(layer => ({ ...layer, share: layer.share / shares }));
  }

  // from -1 to 1, mostly near 0
  around() {
    return this.random() + this.random() - 1;
  }

  isInside(at, room) {
    return Math.abs(at.x - this.middle.x) < this.half.x + room && Math.abs(at.y - this.middle.y) < this.half.y + room && Math.abs(at.z) < MAP_HEIGHT + Math.max(-ROOM, room);
  }

  isFree(at, reach = USUAL_REACH) {
    if (this.isInside(at, Math.max(0, reach - USUAL_REACH))) return false;
    return this.solids.every(ball => {
      const gap = ball.z < 0 && at.z > ball.z ? OVER_PLANETS : 0;
      return Math.hypot(at.x - ball.x, at.y - ball.y, at.z - ball.z) > ball.r + reach + gap;
    });
  }

  crowd(angle) {
    return Math.max(0.35, 0.55 + 0.55 * this.waves.reduce((sum, wave) => sum + wave.high * Math.cos(wave.count * angle - wave.at), 0));
  }

  fill(ships, outerShips, craft) {
    this.placeShips(ships, outerShips);
    this.addSquadrons(craft);
    const { fights, squadrons } = this;
    return { ships: this.ships, fights, squadrons, spread: 1 };
  }

  placeShips(ships, outerShips) {
    let wanted = 0;
    for (const layer of this.layers) {
      wanted += layer.share * ships;
      this.addFights(wanted, angle => this.placeIn(layer, angle), false);
    }
    this.addFights(this.ships.length + outerShips, angle => this.placeInRing(angle), true);
  }

  addFights(until, place, isFar) {
    for (let tries = 0; this.ships.length < until && tries < MOST_TRIES; tries++) {
      const angle = this.random() * TURN;
      if (this.random() > this.crowd(angle)) continue;
      const { away, at } = place(angle);
      this.addFight(at, FIGHT_ROOM + 0.05 * Math.max(0, away - 12000), { isFar });
    }
  }

  // A layer above or below the map goes on right over it; the others begin outside.
  placeIn({ z, deep }, angle) {
    const { half, middle, bend } = this,
      edge = Math.min(half.x / Math.max(1e-6, Math.abs(Math.cos(angle))), half.y / Math.max(1e-6, Math.abs(Math.sin(angle)))),
      isAbove = Math.abs(z) - deep > MAP_HEIGHT,
      away = isAbove ? (edge + REACH) * this.random() ** 1.15 : edge + 1500 + REACH * this.random() ** 1.5,
      x = middle.x + Math.cos(angle) * away,
      y = middle.y + Math.sin(angle) * away,
      wave = WAVE * Math.sin(x / 7000 + bend[0]) * Math.sin(y / 8000 + bend[1]);
    return { away, at: { x, y, z: z + wave + (deep - WAVE) * this.around() } };
  }

  placeInRing(angle) {
    const away = RING.from + (RING.to - RING.from) * this.random();
    return { away, at: { x: this.middle.x + Math.cos(angle) * away, y: this.middle.y + Math.sin(angle) * away, z: RING.high * (2 * this.random() - 1) } };
  }

  // A fight unless another is too near. In one with fronts each side keeps to its own half: the first side at the low x.
  addFight(at, room, { isFar = false, hasFront = false } = {}) {
    const { fights, ships, random } = this;
    if (!this.isFree(at) || fights.some(other => Math.hypot(other.x - at.x, other.y - at.y, 1.5 * (other.z - at.z)) < room)) return;
    const fight = { ...at, first: ships.length, count: 0, reach: FIGHT_REACH, isFar, isFormed: false, rhythm: 35 + 50 * random(), phase: random() * TURN };
    this.fillFight(fight, hasFront);
    this.keepFight(fight);
  }

  keepFight(fight) {
    fight.count = this.ships.length - fight.first;
    if (!fight.count) return;
    this.fights.push(fight);
    this.pairFoes(fight);
  }

  // The large ships of both sides pass each other or run side by side, with smaller ones about them.
  fillFight(fight, hasFront) {
    const { random } = this,
      way = hasFront ? (random() < 0.5 ? 1 : -1) * (Math.PI / 2) + 0.5 * this.around() : random() * TURN,
      opposed = random() < 0.6 ? Math.PI : 0,
      second = hasFront ? -Math.sign(Math.sin(way)) : random() < 0.5 ? 1 : -1,
      pace = 0.008 + 0.006 * random(),
      phase = random() * TURN,
      drift = 300 + 700 * random();
    for (const side of [0, 1])
      for (const rank of RANKS) {
        const count = rank.least + (random() < rank.more ? 1 : 0);
        for (let index = 0; index < count; index++) this.addShip(fight, { side, rank, index, way, turned: side ? opposed : 0, hand: side ? second : -second, pace, phase, drift });
      }
  }

  addShip(fight, { side, rank, index, way, turned, hand, pace, phase, drift }) {
    const { random } = this,
      along = rank.along * this.around() + index * rank.next,
      across = hand * (rank.near + rank.wide * random()),
      at = {
        x: fight.x + Math.cos(way) * along - Math.sin(way) * across,
        y: fight.y + Math.sin(way) * along + Math.cos(way) * across,
        z: fight.z + rank.high * this.around()
      },
      near = this.shipsNear(at),
      { kind, course } = this.pickShip(side, rank, way + turned, near),
      { length } = this.sides[side][kind],
      ownDrift = drift * (0.6 + 0.8 * random());
    if (!this.isFree(at, length / 2 + ownDrift + 1500) || this.isTaken(at, length, near)) return;
    this.ships.push({
      ...at,
      fight: this.fights.length,
      side,
      kind,
      length,
      ...course,
      roll: 0.14 * this.around(),
      // goes on and comes back so slowly that nobody sees it turn
      drift: ownDrift,
      pace,
      phase: phase + this.around(),
      foe: -1,
      isLongShot: false,
      every: 2.4 + 4 * random(),
      fires: random() < 0.2 ? 1 + Math.floor(3 * random()) : 0
    });
  }

  shipsNear(at) {
    return this.ships.filter(other => Math.abs(other.x - at.x) < NEIGHBOURS && Math.abs(other.y - at.y) < NEIGHBOURS && Math.abs(other.z - at.z) < NEIGHBOURS);
  }

  isTaken(at, length, near) {
    return near.some(ship => Math.hypot(ship.x - at.x, ship.y - at.y, 1.5 * (ship.z - at.z)) < (ship.length + length) / 2);
  }

  // Of a few kinds and courses the one least like the ships nearby: rows of the same ship look made.
  pickShip(side, rank, way, near) {
    let best = null;
    for (let look = 0; look < MOST_LOOKS && best?.alike !== 0; look++) {
      const kind = this.pickKind(side, rank),
        heading = way + (0.35 + 0.25 * look) * this.around(),
        climb = 0.1 * this.around(),
        course = { dx: Math.cos(heading) * Math.cos(climb), dy: Math.sin(heading) * Math.cos(climb), dz: Math.sin(climb) },
        alike = this.likeness(side, kind, course, near);
      if (!best || alike < best.alike) best = { alike, kind, course };
    }
    return best;
  }

  likeness(side, kind, course, near) {
    let alike = 0;
    for (const other of near) {
      const isSame = other.side === side && other.kind === kind;
      if (other.dx * course.dx + other.dy * course.dy > ALONGSIDE) alike += isSame ? 3.5 : 1.5;
      else if (isSame && this.sides[side][kind].often <= 1) alike += 1;
    }
    return alike;
  }

  pickKind(side, { from, to }) {
    const kinds = this.sides[side],
      weights = kinds.map(({ often }, index) => {
        const place = (index + 0.5) / kinds.length;
        return (place >= from && place <= to) || (to === 1 && often >= BEST_KNOWN) ? often : 0;
      }),
      all = weights.reduce((sum, weight) => sum + weight, 0);
    if (!all) return Math.min(kinds.length - 1, Math.floor(kinds.length * (from + (to - from) * this.random())));
    let at = this.random() * all;
    return Math.max(0, weights.findIndex(weight => weight && (at -= weight) < 0));
  }

  // Each ship fires at one of the nearest.
  pairFoes(fight) {
    const last = fight.first + fight.count;
    for (let number = fight.first; number < last; number++) {
      const ship = this.ships[number];
      let nearest = GUN_RANGE;
      for (let other = fight.first; other < last; other++) {
        const foe = this.ships[other];
        if (foe.side === ship.side) continue;
        const away = Math.hypot(ship.x - foe.x, ship.y - foe.y, ship.z - foe.z) * (0.75 + 0.5 * chance(number, other));
        if (away >= nearest) continue;
        nearest = away;
        ship.foe = other;
      }
    }
  }

  // Craft circle the ships of the nearer fights, mostly those that fire.
  addSquadrons(craft) {
    const { random, ships, fights } = this,
      near = ships.map((_, number) => number).filter(number => !fights[ships[number].fight].isFar),
      fighting = near.filter(number => ships[number].foe >= 0 && !ships[number].isLongShot);
    for (let count = 0; count < craft && near.length; ) {
      const size = 5 + Math.floor(random() * 8),
        among = fighting.length && random() < 0.8 ? fighting : near;
      this.squadrons.push({
        ship: among[Math.floor(random() * among.length)],
        size,
        reach: 500 + 1800 * random(),
        tilt: (random() - 0.5) * 0.45,
        turn: random() * TURN,
        pace: (random() < 0.5 ? -1 : 1) * (0.05 + 0.09 * random()),
        phase: random() * TURN
      });
      count += size;
    }
  }
}

const scaledAbout = (at, middle, factor) => ({ ...at, x: middle.x + (at.x - middle.x) * factor, y: middle.y + (at.y - middle.y) * factor, ...(at.z === undefined ? {} : { z: at.z * factor }) });

// bounds are the map's, solids its planets and other large things as balls ({ x, y, z, r }), sides the ships of each side
// as { length, often }, shortest first. spread moves everything apart, for mods with much longer ships.
export function fillPlan(Plan, { seed, bounds, solids, sides, ships, outerShips, craft, spread }) {
  const middle = { x: (bounds.min.x + bounds.max.x) / 2, y: (bounds.min.y + bounds.max.y) / 2 },
    small = at => scaledAbout(at, middle, 1 / spread),
    plan = new Plan(
      seed,
      { min: small(bounds.min), max: small(bounds.max) },
      solids.map(ball => ({ ...small(ball), r: ball.r / spread })),
      sides.map(kinds => kinds.map(({ length, often }) => ({ length: length / spread, often })))
    ).fill(ships, outerShips, craft);
  return spread === 1 ? plan : grown(plan, middle, spread);
}

function grown({ ships, fights, squadrons }, middle, spread) {
  return {
    ships: ships.map(ship => ({ ...scaledAbout(ship, middle, spread), length: ship.length * spread, drift: ship.drift * spread })),
    fights: fights.map(fight => ({ ...scaledAbout(fight, middle, spread), reach: fight.reach * spread })),
    squadrons: squadrons.map(squadron => ({ ...squadron, reach: squadron.reach * spread })),
    spread
  };
}
