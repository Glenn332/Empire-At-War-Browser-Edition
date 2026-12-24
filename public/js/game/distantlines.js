// The ships of a distant battle (distantplan.js) as two fleets with a front between them: fights all along it, and behind
// it each side's ships in formation, some of them firing across. The front runs along y through the middle of the map, the
// first side's fleet lies at the low x.
import { DistantPlan } from './distantplan.js';

const TURN = Math.PI * 2;
const AT_FRONT = 0.4; // this share of the ships fights there
const DEEP = 7500; // how far from the front its fights lie
const BEND = 2200; // how far the front itself winds
const ALONG = 62000; // how far it runs each way
const BEHIND = { from: 12500, to: 58000 }; // where the fleets stand
const DIVISION_ROOM = 6200; // between the middles of two divisions
const FIRE_ACROSS = 0.6; // this share of the ships that stand fires
const ACROSS_RANGE = 52000;
const MOST_TRIES = 20000;
const LARGE = { from: 0.55, to: 1, row: 0, gap: 1900, high: 420 };
const SMALL = { from: 0, to: 0.55, row: 2300, gap: 1250, high: -600 };

export class DistantLines extends DistantPlan {
  placeShips(ships, outerShips) {
    const all = ships + outerShips;
    this.along(all * AT_FRONT, y => {
      const at = { x: this.frontAt(y) + DEEP * this.around(), y, z: this.pickHeight() };
      this.addFight(at, 4100 + 0.05 * Math.max(0, Math.abs(y - this.middle.y) - 12000), { hasFront: this.random() < 0.6 });
    });
    let side = 0;
    this.along(all, y => {
      const behind = BEHIND.from + (BEHIND.to - BEHIND.from) * this.random() ** 1.5;
      // by turns, so neither fleet is the larger
      side = 1 - side;
      this.addDivision(side, { x: this.frontAt(y) + (side ? behind : -behind), y, z: this.pickHeight() });
    });
    this.fireAcross();
  }

  // Calls place for spots along the front until there are so many ships.
  along(until, place) {
    for (let tries = 0; this.ships.length < until && tries < MOST_TRIES; tries++) {
      const share = 2 * this.random() - 1;
      if (this.random() <= this.crowd(share * Math.PI)) place(this.middle.y + ALONG * share);
    }
  }

  frontAt(y) {
    return this.middle.x + BEND * Math.sin(y / 15000 + this.bend[0]);
  }

  pickHeight() {
    let at = this.random();
    const layer = this.layers.find(({ share }) => (at -= share) < 0) || this.layers.at(-1);
    return layer.z + layer.deep * this.around();
  }

  // Ships of one side that face the front: the large ones in a slanted row, smaller ones ahead of them.
  addDivision(side, at) {
    const { random, fights, ships } = this;
    if (!this.isFree(at) || fights.some(other => Math.hypot(other.x - at.x, other.y - at.y, 2.2 * (other.z - at.z)) < DIVISION_ROOM)) return;
    const division = { ...at, first: ships.length, count: 0, reach: DIVISION_ROOM, isFar: false, isFormed: true, rhythm: 35 + 50 * random(), phase: random() * TURN },
      order = {
        ahead: side ? -1 : 1,
        heading: (side ? Math.PI : 0) + 0.12 * this.around(),
        slant: 500 * this.around(),
        pace: 0.008 + 0.006 * random(),
        phase: random() * TURN,
        drift: 250 + 350 * random()
      };
    this.addRow(division, side, LARGE, 2 + Math.floor(3 * random()), order);
    this.addRow(division, side, SMALL, 3 + Math.floor(4 * random()), order);
    this.keepFight(division);
  }

  addRow(division, side, row, count, order) {
    for (let index = 0; index < count; index++) {
      const place = index - (count - 1) / 2,
        kind = this.pickKind(side, row),
        { length } = this.sides[side][kind],
        at = {
          x: division.x + order.ahead * (row.row + order.slant * place + 260 * this.around()),
          y: division.y + place * row.gap + 200 * this.around(),
          z: division.z + (index % 2 ? row.high : -row.high) + 240 * this.around()
        },
        heading = order.heading + 0.05 * this.around();
      if (!this.isFree(at, length / 2 + order.drift + 1500) || this.isTaken(at, length, this.shipsNear(at))) continue;
      this.ships.push({
        ...at,
        fight: this.fights.length,
        side,
        kind,
        length,
        dx: Math.cos(heading),
        dy: Math.sin(heading),
        dz: 0,
        roll: 0.03 * this.around(),
        drift: order.drift,
        pace: order.pace,
        phase: order.phase,
        foe: -1,
        isLongShot: false,
        every: 7 + 8 * this.random(),
        fires: this.random() < 0.04 ? 1 : 0
      });
    }
  }

  // Some of the ships in formation fire at one far across the front, where nothing is in the way.
  fireAcross() {
    const { ships, random } = this;
    for (const ship of ships) {
      if (!this.fights[ship.fight].isFormed || random() > FIRE_ACROSS) continue;
      for (let tries = 0; tries < 24 && ship.foe < 0; tries++) {
        const number = Math.floor(random() * ships.length);
        if (this.canReach(ship, ships[number])) ship.foe = number;
      }
      ship.isLongShot = ship.foe >= 0;
    }
  }

  canReach(ship, foe) {
    const dx = foe.x - ship.x,
      dy = foe.y - ship.y,
      dz = foe.z - ship.z,
      away = Math.hypot(dx, dy, dz);
    if (foe.side === ship.side || away > ACROSS_RANGE || Math.abs(dy) > 0.6 * Math.abs(dx)) return false;
    const steps = Math.ceil(away / 600);
    for (let step = 1; step < steps; step++) {
      const share = step / steps;
      if (!this.isFree({ x: ship.x + dx * share, y: ship.y + dy * share, z: ship.z + dz * share })) return false;
    }
    return true;
  }
}
