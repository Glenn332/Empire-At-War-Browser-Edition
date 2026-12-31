// What computer pilots know of the battle around them (combatpilots.js): who flies near, who is behind them, which
// missiles come at them and how many are after a person. Filled once a step, so hundreds of craft can ask cheaply.
import { isInWeather } from './battleweather.js';

const CELL = 800;
const COLUMN = 4096; // more than a map has cells across
const TAIL = { reach: 560, cone: Math.cos(0.26) };
const ODDS_REACH = 1500;
const SHIP_REACH = 1600;

const place = (x, y) => Math.floor(x / CELL) * COLUMN + Math.floor(y / CELL);
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

// How far `other` is in front of a craft's nose: 1 dead ahead, -1 straight behind.
export function ahead(craft, other) {
  const pitch = craft.pitch || 0,
    flat = Math.cos(pitch),
    x = other.x - craft.x,
    y = other.y - craft.y,
    z = (other.z || 0) - (craft.z || 0);
  return (x * Math.cos(craft.heading) * flat + y * Math.sin(craft.heading) * flat + z * Math.sin(pitch)) / (Math.hypot(x, y, z) || 1);
}

export const canFight = (craft, enemy) =>
  !!enemy &&
  !!enemy.isFighter &&
  !enemy.dead &&
  !enemy.hyper &&
  !enemy.suspended &&
  !enemy.cloaked &&
  enemy.player.id >= 0 &&
  enemy.player.team !== craft.player.team &&
  !isInWeather(craft, enemy);

export class PilotSenses {
  constructor(world) {
    this.world = world;
    this.at = -1;
    this.cells = new Map();
    this.ships = [];
    this.missiles = new Map();
    this.hunters = new Map();
  }

  refresh() {
    const { world } = this;
    if (this.at === world.time) return;
    this.at = world.time;
    for (const list of this.cells.values()) list.length = 0;
    if (this.cells.size > COLUMN) this.cells.clear();
    this.ships.length = 0;
    this.hunters.clear();
    for (const unit of world.units) {
      if (unit.dead || unit.hyper || unit.suspended || unit.player.id < 0) continue;
      if (unit.isFighter) this.file(unit);
      else if (unit.isStation || (unit.isMobile && unit.hitRadius >= 65)) this.ships.push(unit);
    }
    this.missiles.clear();
    for (const shot of world.projectiles) {
      if (!shot.homing || shot.dead || !shot.target?.isFighter) continue;
      const list = this.missiles.get(shot.target);
      if (list) list.push(shot);
      else this.missiles.set(shot.target, [shot]);
    }
  }

  file(craft) {
    const key = place(craft.x, craft.y),
      list = this.cells.get(key);
    if (list) list.push(craft);
    else this.cells.set(key, [craft]);
    const prey = craft.pilot ? null : craft.fstate?.mind?.target;
    if (prey) this.hunters.set(prey, (this.hunters.get(prey) || 0) + 1);
  }

  // Calls `each` with every craft within `reach` of a craft, and how far it is.
  near(craft, reach, each) {
    const left = Math.floor((craft.x - reach) / CELL),
      right = Math.floor((craft.x + reach) / CELL),
      low = Math.floor((craft.y - reach) / CELL),
      high = Math.floor((craft.y + reach) / CELL);
    for (let column = left; column <= right; column++)
      for (let row = low; row <= high; row++) {
        const list = this.cells.get(column * COLUMN + row);
        if (!list) continue;
        for (const other of list) {
          if (other === craft || other.dead) continue;
          const far = distance(craft, other);
          if (far <= reach) each(other, far);
        }
      }
  }

  // The nearest enemy behind a craft with its nose on it.
  tail(craft) {
    let nearest = null,
      least = TAIL.reach;
    this.near(craft, TAIL.reach, (other, far) => {
      if (far < least && canFight(craft, other) && ahead(craft, other) < 0 && ahead(other, craft) > TAIL.cone) {
        nearest = other;
        least = far;
      }
    });
    return nearest;
  }

  odds(craft, out) {
    out.friends = out.enemies = 0;
    this.near(craft, ODDS_REACH, other => {
      if (other.player.team === craft.player.team) out.friends++;
      else out.enemies++;
    });
    const ship = this.nearestShip(craft, SHIP_REACH);
    out.sheltered = !!ship;
    return out;
  }

  nearestShip(craft, reach) {
    let nearest = null,
      least = reach;
    for (const ship of this.ships) {
      const far = ship.player.team === craft.player.team && !ship.dead ? distance(craft, ship) : Infinity;
      if (far < least) {
        nearest = ship;
        least = far;
      }
    }
    return nearest;
  }

  missilesAt(craft) {
    return this.missiles.get(craft) || null;
  }

  changeHunted(from, to) {
    if (from) this.hunters.set(from, Math.max(0, (this.hunters.get(from) || 0) - 1));
    if (to) this.hunters.set(to, (this.hunters.get(to) || 0) + 1);
  }

  huntersOf(craft) {
    return this.hunters.get(craft) || 0;
  }
}
