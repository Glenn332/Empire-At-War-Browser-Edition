// Bursts between ships of both sides that are near each other, from <Flak>, and with `At_Craft` beside craft that fly at a ship
// (craftflak.js). It is only drawn: nothing is hit by it.
import { CraftFlak } from './craftflak.js';
import { hasLeapt } from './departure.js';

const OFF = [120, 120, 90]; // so far a burst is off the line between the two
const PAIRS_TRIED = 12;

const between = ([least, most]) => least + Math.random() * (most - least);
const isShip = unit => !unit.dead && !unit.hyper && !unit.isFighter && unit.isMobile && unit.player?.id >= 0 && !hasLeapt(unit);

// Two ships of different sides that are as far apart as asked, or null.
export function pairOf(units, [least, most], random = Math.random) {
  const ships = units.filter(isShip),
    one = () => ships[Math.floor(random() * ships.length)];
  for (let i = 0; ships.length > 1 && i < PAIRS_TRIED; i++) {
    const from = one(),
      to = one(),
      away = Math.hypot(to.x - from.x, to.y - from.y, (to.z || 0) - (from.z || 0));
    if (from.player.team !== to.player.team && away >= least && away <= most) return [from, to];
  }
  return null;
}

export class BattleFlak {
  constructor(flight, options) {
    this.flight = flight;
    this.options = options;
    this.left = 0;
    this.atCraft = options.atCraft ? new CraftFlak(flight, options, (x, y, z) => this.show(x, y, z, between(options.craftSize))) : null;
  }

  step(dt) {
    if (!(dt > 0)) return;
    this.atCraft?.step(dt);
    if ((this.left -= dt) > 0) return;
    this.left = between(this.options.every);
    const pair = pairOf(this.flight.world.units, this.options.reach);
    if (pair) this.burst(...pair);
  }

  burst(from, to) {
    const share = between([0.25, 0.75]),
      [x, y, z] = ['x', 'y', 'z'].map(
        (axis, i) => (from[axis] || 0) + ((to[axis] || 0) - (from[axis] || 0)) * share + (Math.random() - 0.5) * 2 * OFF[i]
      );
    this.show(x, y, z, between(this.options.size));
  }

  show(x, y, z, size) {
    if (this.flight.play(this.options.file, x, y, z, size / 100)) return;
    this.flight.renderer.spawnParticle(x, y, z, 0, 0, 0, size, size * 2, 0.18, 1, 0.75, 0.35, 1);
  }
}
