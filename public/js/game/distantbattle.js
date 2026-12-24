// What a battle that is only there to be seen (HUD.Show_Distant_Battle) looks like at any moment: what its ships fire, and
// their engines, fires, craft and explosions. distantplan.js says where the ships are, distantships.js draws them,
// distantview.js puts both on the screen. The real battle knows nothing of it.
import { DistantLines } from './distantlines.js';
import { DistantPlan, chance, fillPlan, shipAt } from './distantplan.js';
import { drawVolleys } from './distantvolleys.js';

export function planDistantBattle({ seed, bounds, solids = [], sides, ships = 2200, outerShips = 1100, craft = 4200, spread = 1, layout = 'Melee' }) {
  return fillPlan(layout === 'Lines' ? DistantLines : DistantPlan, { seed, bounds, solids, sides, ships, outerShips, craft, spread });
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

  // Whether anything within `reach` of the line between two places can be in the picture.
  seesLine(one, other, reach) {
    for (let index = 0; index < this.planes.length; index++) {
      const { normal, constant } = this.planes[index],
        least = -reach - constant;
      if (normal.x * one.x + normal.y * one.y + normal.z * one.z < least && normal.x * other.x + normal.y * other.y + normal.z * other.z < least) return false;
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

const BLAZE = 0.5; // seconds the light of an explosion lasts
const ENGINES = [[0.5, 0.75, 1], [1, 0.62, 0.38]];
const PLAIN = 34000; // farther fights show no smoke or craft
const BLAST_TIME = 3.2;
const BURSTS = 6;
const LEAST_BLAST = 0.01; // an explosion smaller than this share of its distance is only a glow
const at = { x: 0, y: 0, z: 0 };

// The lights of the battle: shots, hits, engines, fires, craft and explosions. glows, bolts and smoke are batches of the
// renderer; looks has the color and the kinds of volley (distantvolleys.js) of each side.
// playBlast(x, y, z, size) plays an explosion of the mode's own there; false when it cannot.
export class DistantLights {
  constructor(plan, { glows, bolts, smoke }, looks, playBlast = () => false) {
    this.plan = plan;
    this.glows = glows;
    this.bolts = bolts;
    this.smoke = smoke;
    this.looks = looks;
    this.playBlast = playBlast;
    // the turn of each fight whose explosion the mode's own file shows
    this.played = new Int32Array(plan.fights.length).fill(-1);
    // the ships whose shots go far beyond their own fight
    this.longShots = plan.ships.map((ship, number) => (ship.isLongShot ? number : -1)).filter(number => number >= 0);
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
      const { first, count, isFormed } = fights[index];
      for (let number = first; number < first + count; number++) this.ship(number, ships[number], time, seen === 2);
      if (isFormed) continue;
      this.explosion(index, time);
      if (seen === 2) this.bursts(index, time);
    }
    for (const number of this.longShots) if (!this.seen[ships[number].fight]) drawVolleys(this, number, ships[number], time);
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

  bolt(x0, y0, z0, x1, y1, z1, width, [r, g, b], strength = 1) {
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
      r * strength,
      g * strength,
      b * strength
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
    if (ship.foe >= 0) drawVolleys(this, number, ship, time);
  }

  // Smoke drifts astern of a burning ship and thins out.
  trail(number, ship, time, x, y, z) {
    const life = 16,
      puffs = 9,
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
        z + age * length * 0.1 + (chance(number, name, 52) - 0.5) * wide,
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
    if (age < BLAZE) this.glow(x + ship.dx * along, y + ship.dy * along, z + ship.dz * along, size * 2.2, 1, 0.7, 0.4, 0.7 * (1 - age / BLAZE) ** 2);
    if (this.isPlayed(index, turn, age, x + ship.dx * along, y + ship.dy * along, z + ship.dz * along, size)) return;
    for (let puff = 0; puff < 7; puff++) {
      const px = x + ship.dx * along + (chance(index, turn, 20 + puff) - 0.5) * size * 1.4 * grown,
        py = y + ship.dy * along + (chance(index, turn, 30 + puff) - 0.5) * size * 1.4 * grown,
        pz = z + (chance(index, turn, 40 + puff) - 0.3) * size * grown,
        heat = (1 - share) ** 2;
      this.puff(this.smoke, px, py, pz, size * (0.25 + 0.4 * grown), 0.8, 0.9, 1, 0.55 * Math.min(1, share * 5) * (1 - share));
      this.glow(px, py, pz, size * (0.2 + 0.3 * grown), 1, 0.25 + 0.5 * heat, 0.08 + 0.3 * heat * heat, 0.9 * heat);
    }
  }

  // Whether the mode's own explosion shows this one. It starts with the explosion, and only in the nearer fights.
  isPlayed(index, turn, age, x, y, z, size) {
    if (this.played[index] === turn) return true;
    if (this.seen[index] < 2 || age > 0.1) return false;
    const { view } = this,
      share = view.shareOf(x, y, z);
    if (size < Math.hypot(x - view.x, y - view.y, z - view.z) * LEAST_BLAST) return false;
    if (!this.playBlast(view.x + (x - view.x) * share, view.y + (y - view.y) * share, view.z + (z - view.z) * share, size * share)) return false;
    this.played[index] = turn;
    return true;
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
