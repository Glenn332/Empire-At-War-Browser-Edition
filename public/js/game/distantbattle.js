// A battle far outside the map that is only there to be seen (HUD.Show_Distant_Battle): where its ships are, and what they
// fire at any moment. Everything follows from a seed and the time of the battle, so all players see the same one and
// nothing is sent. The real battle knows nothing of it. distantships.js draws the ships, distantview.js puts both on the
// screen.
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
// more ships at every height, too far away for anything but their shapes
const RING = { from: 42000, to: 64000, high: 23000 };
const FIGHT_ROOM = 4100; // between the middles of two fights
const FIGHT_REACH = 5200; // a fight with its ships' drift and shots
const MOST_TRIES = 6000;
const DEFAULT_LENGTHS = [500, 900, 1600, 2600].map(length => ({ length, often: 1 }));
// how many of a side's ships are in a fight, from which part of its list (shortest first), and how far apart they are
const RANKS = [
  { least: 1, more: 0.35, from: 0.6, to: 1, along: 1100, near: 750, wide: 500 },
  { least: 2, more: 1, from: 0.3, to: 0.8, along: 3000, near: 900, wide: 1800 },
  { least: 1, more: 1, from: 0, to: 0.35, along: 3400, near: 300, wide: 2400 }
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

// bounds are the map's, solids its planets and other large things as balls ({ x, y, z, r }), sides the ships of each side
// as { length, often }, shortest first. spread moves everything apart, for mods with much longer ships.
export function planDistantBattle({ seed, bounds, solids = [], sides, ships = 2200, outerShips = 1100, craft = 4200, spread = 1 }) {
  return new Plan(seed, bounds, solids, sides, spread).fill(ships, outerShips, craft);
}

class Plan {
  constructor(seed, { min, max }, solids, sides, spread) {
    const random = (this.random = randomFrom(seed));
    this.spread = spread;
    this.sides = sides.map(kinds => (kinds.length ? kinds : DEFAULT_LENGTHS));
    this.middle = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 };
    this.half = { x: (max.x - min.x) / 2, y: (max.y - min.y) / 2 };
    // what a ship outside the map could never touch does not matter
    this.solids = solids.filter(ball => !this.isInside(ball, -ball.r));
    this.ships = [];
    this.fights = [];
    this.squadrons = [];
    // some directions are more crowded than others
    this.waves = [1, 2, 3].map(count => ({ count, at: random() * TURN, high: (0.4 + 0.6 * random()) / count }));
  }

  // from -1 to 1, mostly near 0
  around() {
    return this.random() + this.random() - 1;
  }

  isInside(at, room) {
    return Math.abs(at.x - this.middle.x) < this.half.x + room && Math.abs(at.y - this.middle.y) < this.half.y + room && Math.abs(at.z) < MAP_HEIGHT + room;
  }

  isFree(at, reach) {
    if (this.isInside(at, reach)) return false;
    return this.solids.every(ball => Math.hypot(at.x - ball.x, at.y - ball.y, at.z - ball.z) > ball.r + reach);
  }

  crowd(angle) {
    return Math.max(0.35, 0.55 + 0.55 * this.waves.reduce((sum, wave) => sum + wave.high * Math.cos(wave.count * angle - wave.at), 0));
  }

  fill(ships, outerShips, craft) {
    let wanted = 0;
    for (const layer of LAYERS) {
      wanted += layer.share * ships;
      this.addFights(wanted, () => this.placeIn(layer));
    }
    const near = this.ships.length;
    this.addFights(near + outerShips, () => this.placeInRing(), true);
    this.addSquadrons(craft, near);
    return { ships: this.ships, fights: this.fights, squadrons: this.squadrons, spread: this.spread };
  }

  addFights(until, place, isFar = false) {
    for (let tries = 0; this.ships.length < until && tries < MOST_TRIES; tries++) {
      const angle = this.random() * TURN;
      if (this.random() <= this.crowd(angle)) this.addFight(place, angle, isFar);
    }
  }

  // A layer above or below the map goes on right over it; the others begin outside.
  placeIn({ z, deep }) {
    const { spread, half } = this,
      above = Math.abs(z) - deep > MAP_HEIGHT;
    return angle => {
      const edge = Math.min(half.x / Math.max(1e-6, Math.abs(Math.cos(angle))), half.y / Math.max(1e-6, Math.abs(Math.sin(angle)))) + ROOM;
      return { away: above ? (edge + REACH) * spread * this.random() ** 1.15 : edge + (1500 + REACH * this.random() ** 1.5) * spread, z: (z + deep * this.around()) * spread };
    };
  }

  placeInRing() {
    return () => ({ away: (RING.from + (RING.to - RING.from) * this.random()) * this.spread, z: RING.high * (2 * this.random() - 1) * this.spread });
  }

  addFight(place, angle, isFar) {
    const { spread, fights, ships } = this,
      { away, z } = place()(angle),
      at = { x: this.middle.x + Math.cos(angle) * away, y: this.middle.y + Math.sin(angle) * away, z },
      room = FIGHT_ROOM * spread + 0.05 * Math.max(0, away - 12000);
    if (!this.isFree(at, 2500) || fights.some(other => Math.hypot(other.x - at.x, other.y - at.y, 1.5 * (other.z - at.z)) < room)) return;
    const fight = { ...at, first: ships.length, count: 0, reach: FIGHT_REACH * spread, isFar, rhythm: 35 + 50 * this.random(), phase: this.random() * TURN };
    this.fillFight(fight, fights.length);
    fight.count = ships.length - fight.first;
    if (!fight.count) return;
    fights.push(fight);
    this.pairFoes(fight);
  }

  // The large ships of both sides pass each other or run side by side, with smaller ones about them.
  fillFight(fight, number) {
    const { random } = this,
      way = random() * TURN,
      opposed = random() < 0.6 ? Math.PI : 0,
      first = random() < 0.5 ? 1 : -1;
    for (const side of [0, 1])
      for (const rank of RANKS)
        for (let count = rank.least + (random() < rank.more ? 1 : 0); count > 0; count--)
          for (let tries = 0; tries < 4; tries++) if (this.addShip(fight, number, side, rank, way, side ? opposed : 0, side ? first : -first)) break;
  }

  addShip(fight, number, side, rank, way, turned, hand) {
    const { random, spread } = this,
      kind = this.pickKind(side, rank),
      { length } = this.sides[side][kind],
      along = rank.along * this.around() * spread,
      across = hand * (rank.near + rank.wide * random()) * spread,
      at = { x: fight.x + Math.cos(way) * along - Math.sin(way) * across, y: fight.y + Math.sin(way) * along + Math.cos(way) * across, z: fight.z + 900 * this.around() * spread },
      drift = (300 + 500 * random()) * spread;
    if (!this.isFree(at, length / 2 + drift + 1000)) return false;
    for (let other = fight.first; other < this.ships.length; other++) {
      const ship = this.ships[other];
      if (Math.hypot(ship.x - at.x, ship.y - at.y, 1.5 * (ship.z - at.z)) < (ship.length + length) / 2) return false;
    }
    const heading = way + turned + 0.8 * this.around(),
      climb = 0.1 * this.around();
    this.ships.push({
      ...at,
      fight: number,
      side,
      kind,
      length,
      dx: Math.cos(heading) * Math.cos(climb),
      dy: Math.sin(heading) * Math.cos(climb),
      dz: Math.sin(climb),
      roll: 0.14 * this.around(),
      // goes on and comes back so slowly that nobody sees it turn
      drift,
      pace: 0.008 + 0.006 * random(),
      phase: random() * TURN,
      foe: -1,
      every: 2.4 + 4 * random(),
      fires: random() < 0.2 ? 1 + Math.floor(3 * random()) : 0
    });
    return true;
  }

  pickKind(side, { from, to }) {
    const kinds = this.sides[side],
      fits = kinds.map((_, index) => (index + 0.5) / kinds.length).map(place => place >= from && place <= to),
      weights = kinds.map((kind, index) => (fits[index] ? kind.often : 0)),
      all = weights.reduce((sum, weight) => sum + weight, 0);
    if (!all) return Math.min(kinds.length - 1, Math.floor(kinds.length * (from + (to - from) * this.random())));
    let at = this.random() * all;
    return Math.max(0, weights.findIndex(weight => weight && (at -= weight) < 0));
  }

  pairFoes(fight) {
    const members = this.ships.slice(fight.first, fight.first + fight.count);
    for (const ship of members) {
      const foes = members.map((other, index) => (other.side === ship.side ? -1 : fight.first + index)).filter(index => index >= 0);
      if (foes.length) ship.foe = foes[Math.floor(this.random() * foes.length)];
    }
  }

  // Craft circle a ship of the nearer fights.
  addSquadrons(craft, ships) {
    const { random, spread } = this;
    for (let count = 0; count < craft && ships; ) {
      const size = 5 + Math.floor(random() * 8);
      this.squadrons.push({
        ship: Math.floor(random() * ships),
        size,
        reach: (500 + 1800 * random()) * spread,
        tilt: (random() - 0.5) * 0.45,
        turn: random() * TURN,
        pace: (random() < 0.5 ? -1 : 1) * (0.05 + 0.09 * random()),
        phase: random() * TURN
      });
      count += size;
    }
  }
}

export function shipAt(ship, time, out) {
  const along = ship.drift * Math.sin(time * ship.pace + ship.phase);
  out.x = ship.x + ship.dx * along;
  out.y = ship.y + ship.dy * along;
  out.z = ship.z + ship.dz * along;
  return out;
}

// What the camera can show: where it is, the four planes at the sides of its picture, and how far it draws. Things farther
// than that come nearer and get smaller by the same share, so they look the same.
const LEVEL = 0.55;
const FARTHEST = 0.93;
const SQUEEZE = 25000;
export class DistantView {
  constructor() {
    this.x = this.y = this.z = 0;
    this.planes = [];
    this.set({ x: 0, y: 0, z: 0 }, [], 30000);
  }

  set(eye, planes, far) {
    this.x = eye.x;
    this.y = eye.y;
    this.z = eye.z;
    this.planes = planes;
    this.level = far * LEVEL;
    this.depth = far * (FARTHEST - LEVEL);
  }

  sees(x, y, z, reach) {
    for (let index = 0; index < this.planes.length; index++) {
      const { normal, constant } = this.planes[index];
      if (normal.x * x + normal.y * y + normal.z * z + constant < -reach) return false;
    }
    return true;
  }

  // The share of the way from the eye to a place at which it is drawn.
  shareOf(x, y, z) {
    const away = Math.hypot(x - this.x, y - this.y, z - this.z),
      over = away - this.level;
    return over <= 0 ? 1 : (this.level + (this.depth * over) / (over + SQUEEZE)) / away;
  }
}

// How a side's guns fire: the bolts of a volley, the seconds between them, and their speed, length and width.
export const SHOT_STYLES = {
  Lasers: { bolts: 3, more: 4, gap: 0.17, speed: 2600, long: 420, wide: 16, ember: 0 },
  Shells: { bolts: 8, more: 8, gap: 0.06, speed: 3900, long: 190, wide: 8, ember: 0 },
  Plasma: { bolts: 2, more: 3, gap: 0.32, speed: 1450, long: 200, wide: 14, ember: 34 }
};
const LANDED = 0.3; // seconds a hit lights up
const HEAVY = 1400; // the length of ships with heavier guns
const ENGINES = [[0.5, 0.75, 1], [1, 0.62, 0.38]];
const PLAIN = 34000; // farther fights show no smoke or craft
const BLAST_TIME = 3.2;
const BURSTS = 6;
const at = { x: 0, y: 0, z: 0 };
const aim = { x: 0, y: 0, z: 0 };

// The lights of the battle: shots, hits, engines, fires, craft and explosions. glows, bolts and smoke are batches of the
// renderer; looks has the color and the style of each side's shots.
export class DistantLights {
  constructor(plan, { glows, bolts, smoke }, looks) {
    this.plan = plan;
    this.glows = glows;
    this.bolts = bolts;
    this.smoke = smoke;
    this.looks = looks;
    // whether each fight is in view: 0 not at all, 1 far away, 2 near
    this.seen = new Uint8Array(plan.fights.length);
    this.view = null;
  }

  // Which fights the view shows. The ships are drawn by the same answer.
  look(view) {
    const { fights, spread } = this.plan;
    this.view = view;
    for (let index = 0; index < fights.length; index++) {
      const fight = fights[index];
      if (!view.sees(fight.x, fight.y, fight.z, fight.reach)) this.seen[index] = 0;
      else this.seen[index] = fight.isFar || Math.hypot(fight.x - view.x, fight.y - view.y, fight.z - view.z) > PLAIN * spread ? 1 : 2;
    }
  }

  draw(time) {
    const { ships, fights, squadrons } = this.plan,
      batches = [this.glows, this.bolts, this.smoke];
    for (const batch of batches) batch.begin();
    for (let index = 0; index < fights.length; index++) {
      const seen = this.seen[index];
      if (!seen) continue;
      const { first, count } = fights[index];
      for (let number = first; number < first + count; number++) this.ship(number, ships[number], time, seen === 2);
      this.explosion(index, time);
      if (seen === 2) this.bursts(index, time);
    }
    for (const squadron of squadrons) if (this.seen[ships[squadron.ship].fight] === 2) this.craft(squadron, time);
    for (const batch of batches) batch.end();
  }

  glow(x, y, z, size, r, g, b, a) {
    this.puff(this.glows, x, y, z, size, r, g, b, a);
  }

  puff(batch, x, y, z, size, r, g, b, a) {
    const { view } = this,
      share = view.shareOf(x, y, z);
    batch.add(view.x + (x - view.x) * share, view.y + (y - view.y) * share, view.z + (z - view.z) * share, size * share, r, g, b, a);
  }

  bolt(x0, y0, z0, x1, y1, z1, width, [r, g, b]) {
    const { view } = this,
      tail = view.shareOf(x0, y0, z0),
      head = view.shareOf(x1, y1, z1);
    this.bolts.add(
      view.x + (x0 - view.x) * tail,
      view.y + (y0 - view.y) * tail,
      view.z + (z0 - view.z) * tail,
      view.x + (x1 - view.x) * head,
      view.y + (y1 - view.y) * head,
      view.z + (z1 - view.z) * head,
      (width * (tail + head)) / 2,
      r,
      g,
      b
    );
  }

  ship(number, ship, time, isNear) {
    const { x, y, z } = shipAt(ship, time, at),
      { length, dx, dy, dz } = ship,
      [r, g, b] = ENGINES[ship.side];
    this.glow(x - dx * length * 0.5, y - dy * length * 0.5, z - dz * length * 0.5, length * 0.03, r, g, b, 0.9);
    for (let fire = 0; fire < ship.fires; fire++) {
      const along = (chance(number, fire, 40) - 0.5) * length * 0.7,
        flicker = 0.75 + 0.25 * Math.sin(time * (5 + 4 * chance(number, fire, 41)) + number);
      this.glow(x + dx * along, y + dy * along, z + length * 0.03, length * (0.035 + 0.04 * chance(number, fire, 42)) * flicker, 1, 0.5, 0.16, 0.9 * flicker);
      if (!fire && isNear) this.trail(number, ship, time, x + dx * along, y + dy * along, z + length * 0.03);
    }
    if (ship.foe >= 0) this.volleys(number, ship, time, x, y, z);
  }

  // Every shot from where it was fired to where it lands, and a light there.
  volleys(number, ship, time, x, y, z) {
    const { ships, fights, spread } = this.plan,
      { color, style } = this.looks[ship.side],
      foe = ships[ship.foe],
      fight = fights[ship.fight],
      target = shipAt(foe, time, aim),
      heavy = ship.length > HEAVY * spread ? 1.6 : 1,
      away = Math.hypot(target.x - x, target.y - y, target.z - z) || 1,
      flight = away / (style.speed * spread),
      long = (style.long * spread * heavy) / away,
      // the fight is hot at times and calm at others
      busy = 0.5 + 0.35 * Math.sin((time * TURN) / fight.rhythm + fight.phase),
      now = Math.floor(time / ship.every);
    for (let turn = now; turn >= 0 && turn * ship.every > time - ship.every - flight - 3; turn--) {
      if (chance(number, turn) > busy * 0.8) continue;
      const fired = (turn + 0.6 * chance(number, turn, 1)) * ship.every,
        bolts = style.bolts + Math.floor(style.more * heavy * chance(number, turn, 2));
      for (let index = 0; index < bolts; index++) {
        const age = time - fired - index * style.gap;
        if (age < 0 || age > flight + LANDED) continue;
        const ex = target.x - x + (chance(number, turn, 10 + index) - 0.5) * foe.length * 0.5,
          ey = target.y - y + (chance(number, turn, 40 + index) - 0.5) * foe.length * 0.5,
          ez = target.z - z + (chance(number, turn, 70 + index) - 0.5) * foe.length * 0.15;
        if (age > flight) {
          const left = 1 - (age - flight) / LANDED;
          this.glow(x + ex, y + ey, z + ez, (160 - 70 * left) * heavy * spread, 1, 0.75, 0.45, left);
          continue;
        }
        const head = age / flight,
          tail = Math.max(0, head - long);
        this.bolt(x + ex * tail, y + ey * tail, z + ez * tail, x + ex * head, y + ey * head, z + ez * head, style.wide * heavy * spread, color);
        if (style.ember) this.glow(x + ex * head, y + ey * head, z + ez * head, style.ember * heavy * spread, color[0], color[1], color[2], 0.8);
      }
    }
  }

  // Smoke drifts astern of a burning ship and thins out.
  trail(number, ship, time, x, y, z) {
    const life = 16,
      puffs = 8,
      { length } = ship;
    for (let puff = 0; puff < puffs; puff++) {
      const turn = time / life + puff / puffs,
        age = turn - Math.floor(turn),
        name = Math.floor(turn) * puffs + puff,
        back = age * length * 0.75,
        wide = length * 0.09 * age;
      this.puff(
        this.smoke,
        x - ship.dx * back + (chance(number, name, 50) - 0.5) * wide * 2,
        y - ship.dy * back + (chance(number, name, 51) - 0.5) * wide * 2,
        z + age * length * 0.1,
        length * (0.03 + 0.1 * age),
        0.8,
        0.9,
        1,
        0.75 * Math.min(1, age * 8) * (1 - age) ** 1.3
      );
    }
  }

  // Shells against craft: a flash and a dark cloud.
  bursts(index, time) {
    const fight = this.plan.fights[index],
      { spread } = this.plan;
    for (let burst = 0; burst < BURSTS; burst++) {
      const every = 2.2 + 2.6 * chance(index, burst, 60),
        turns = time / every + burst / BURSTS,
        turn = Math.floor(turns),
        age = (turns - turn) * every,
        x = fight.x + (chance(index, turn, 61 + burst) - 0.5) * 4200 * spread,
        y = fight.y + (chance(index, turn, 71 + burst) - 0.5) * 4200 * spread,
        z = fight.z + (chance(index, turn, 81 + burst) - 0.5) * 1800 * spread;
      if (age < 0.22) this.glow(x, y, z, (130 + 300 * age) * spread, 1, 0.72, 0.4, 1 - age / 0.22);
      this.puff(this.smoke, x, y, z, (70 + 45 * age) * spread, 0.85, 0.92, 1, 0.6 * Math.max(0, 1 - age / every));
    }
  }

  // Now and then a ship is hit hard: a flash, a ball of fire that cools, and smoke.
  explosion(index, time) {
    const { fights, ships } = this.plan,
      fight = fights[index],
      every = 8 + 14 * chance(index, 0, 5),
      turn = Math.floor(time / every),
      age = time - (turn + 0.5 * chance(index, turn, 6)) * every;
    if (age < 0 || age >= BLAST_TIME) return;
    const ship = ships[fight.first + Math.floor(chance(index, turn, 7) * fight.count)],
      along = (chance(index, turn, 8) - 0.5) * ship.length * 0.7,
      { x, y, z } = shipAt(ship, time, at),
      size = ship.length * (0.16 + 0.14 * chance(index, turn, 9)),
      share = age / BLAST_TIME,
      grown = 1 - (1 - share) ** 3;
    if (age < 0.5) this.glow(x + ship.dx * along, y + ship.dy * along, z, size * 2.2, 1, 0.7, 0.4, 0.7 * (1 - age / 0.5) ** 2);
    for (let puff = 0; puff < 7; puff++) {
      const px = x + ship.dx * along + (chance(index, turn, 20 + puff) - 0.5) * size * 1.4 * grown,
        py = y + ship.dy * along + (chance(index, turn, 30 + puff) - 0.5) * size * 1.4 * grown,
        pz = z + (chance(index, turn, 40 + puff) - 0.3) * size * grown,
        heat = (1 - share) ** 2;
      this.puff(this.smoke, px, py, pz, size * (0.25 + 0.4 * grown), 0.8, 0.9, 1, 0.55 * Math.min(1, share * 5) * (1 - share));
      this.glow(px, py, pz, size * (0.2 + 0.3 * grown), 1, 0.25 + 0.5 * heat, 0.08 + 0.3 * heat * heat, 0.9 * heat);
    }
  }

  craft({ ship, size, reach, tilt, turn, pace, phase }, time) {
    const { spread, ships } = this.plan,
      { x, y, z } = shipAt(ships[ship], time, at),
      cos = Math.cos(turn),
      sin = Math.sin(turn),
      gap = (Math.sign(pace) * 70 * spread) / reach;
    if (!this.view.sees(x, y, z, reach * 1.1)) return;
    for (let index = 0; index < size; index++) {
      const angle = phase + pace * time - index * gap,
        along = Math.cos(angle) * reach,
        across = Math.sin(angle) * reach * 0.6;
      this.glow(x + along * cos - across * sin, y + along * sin + across * cos, z + Math.sin(angle + 1) * reach * tilt + ((index % 3) - 1) * 45 * spread, 26 * spread, 0.75, 0.85, 1, 0.55);
    }
  }
}
