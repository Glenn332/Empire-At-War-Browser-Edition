// Fire of the big guns of ships at the craft of the other side, for `At_Craft` of <Flak>. Those guns may not aim at craft, so
// their shots burst well beside one, a little ahead of it where its pilot sees them. It is only drawn, by each page for
// itself: nothing is hit by it.
import { boltSize, boltSpeed } from './boltspeeds.js';
import { hasLeapt } from './departure.js';
import { isMissileGun } from './sim.js';

const CRAFT = ['FIGHTER', 'BOMBER'];
const GUNS = 14; // of a ship that fire at the same time
const LOOKS = 0.2; // seconds between two looks for a craft
const WAIT = [2.5, 6]; // seconds between two bursts of a gun
const SHOTS = { most: 4, apart: 45 }; // of a burst, and how far from each other they go off at most
const AHEAD = [-80, 750]; // so far before the craft they go off, or behind it
const MOST = 120; // shots in flight

const between = ([least, most]) => least + Math.random() * (most - least);
const isAway = unit => unit.dead || unit.hyper || hasLeapt(unit) || !(unit.player?.id >= 0);
const _at = { x: 0, y: 0, z: 0 };

export class CraftFlak {
  // options: { atCraft, beside }, each from and to; burst: shows one at a place.
  constructor(flight, options, burst) {
    Object.assign(this, { flight, options, burst });
    this.guns = new WeakMap(); // by hardpoint: { next, left, mark }
    this.shots = [];
    this.now = 0;
    this.wait = 0;
  }

  step(seconds) {
    this.now += seconds;
    this.shots = this.shots.filter(shot => {
      shot.age += seconds;
      for (const axis of ['x', 'y', 'z']) shot[axis] = shot['s' + axis] + shot['v' + axis] * shot.age;
      shot.flown = shot.speed * shot.age;
      if (shot.flown < shot.far) return true;
      this.burst(shot.x, shot.y, shot.z);
      return false;
    });
    if ((this.wait -= seconds) > 0) return;
    this.wait = LOOKS;
    const { units } = this.flight.world,
      craft = units.filter(unit => unit.isFighter && !isAway(unit));
    if (craft.length) for (const ship of units) if (!ship.isFighter && ship.isMobile && !isAway(ship)) this.fire(ship, craft);
  }

  fire(ship, craft) {
    const guns = (ship.hardpoints || []).filter(
      gun => gun.isWeapon && gun.alive && gun.proj && !isMissileGun(gun) && CRAFT.every(kind => gun.restrict.has(kind))
    );
    for (const gun of guns.slice(0, GUNS)) {
      let turn = this.guns.get(gun);
      if (!turn) this.guns.set(gun, (turn = { next: this.now + Math.random() * WAIT[1], left: 0, mark: null }));
      // (one that has a ship to fire at is busy)
      if (this.now < turn.next || (gun.target && !gun.target.dead)) continue;
      if (!turn.left) {
        turn.mark = this.markFor(ship, gun, craft);
        turn.left = turn.mark ? Math.min(SHOTS.most, Math.max(1, gun.pulses || 1)) : 0;
      }
      if (turn.left) {
        this.launch(ship, gun, turn.mark);
        turn.left--;
      }
      turn.next = this.now + (turn.left ? Math.max(LOOKS, gun.pulseDelay || 0) : between(WAIT));
    }
  }

  // Where a gun fires: beside a craft in its reach, the near ones first, or null.
  markFor(ship, gun, craft) {
    const { world } = this.flight,
      [least, most] = this.options.atCraft;
    let near = null,
      worth = Infinity;
    for (const one of craft) {
      if (one.player.team === ship.player.team) continue;
      const away = Math.hypot(one.x - ship.x, one.y - ship.y, (one.z || 0) - (ship.z || 0)),
        rank = away * between([0.6, 1.4]);
      if (away < least || away > most || rank >= worth || !world.inArc(world.arcOf(ship, gun), one.x, one.y, one.z || 0)) continue;
      worth = rank;
      near = { one, away };
    }
    if (!near) return null;
    const { one, away } = near,
      level = Math.cos(one.pitch || 0),
      way = [Math.cos(one.heading) * level, Math.sin(one.heading) * level, Math.sin(one.pitch || 0)],
      onward = ((one.speed || 0) * away) / this.speedOf(ship, gun) + between(AHEAD),
      turn = Math.random() * Math.PI * 2,
      beside = between(this.options.beside),
      side = Math.cos(turn) * beside,
      mark = {
        x: one.x + way[0] * onward - Math.sin(one.heading) * side,
        y: one.y + way[1] * onward + Math.cos(one.heading) * side,
        z: (one.z || 0) + way[2] * onward + Math.sin(turn) * beside
      };
    return world.inArc(world.arcOf(ship, gun), mark.x, mark.y, mark.z) ? mark : null;
  }

  speedOf(ship, gun) {
    return Math.max(200, boltSpeed(this.flight.world.controlRules?.values, ship, gun.proj) || 0);
  }

  launch(ship, gun, mark) {
    if (this.shots.length >= MOST) return;
    const { x, y, z } = gun.worldPos(_at),
      [toX, toY, toZ] = [mark.x - x, mark.y - y, mark.z - z].map(way => way + between([-SHOTS.apart, SHOTS.apart])),
      far = Math.hypot(toX, toY, toZ) || 1,
      speed = this.speedOf(ship, gun),
      { proj } = gun,
      { trueSizes, controlRules } = this.flight.world,
      size = (trueSizes?.shotSize(ship, proj) ?? 1) * boltSize(controlRules?.values, ship, proj),
      isDrawn = proj.num('Projectile_Custom_Render', 0) > 0;
    this.shots.push({
      def: proj,
      from: ship,
      sx: x,
      sy: y,
      sz: z,
      x,
      y,
      z,
      far,
      speed,
      age: 0,
      flown: 0,
      vx: (toX / far) * speed,
      vy: (toY / far) * speed,
      vz: (toZ / far) * speed,
      width: proj.num('Projectile_Width', isDrawn ? 1 : 3) * size,
      length: proj.num('Projectile_Length', isDrawn ? 4 : 10) * size
    });
    this.flight.world.hearHardpoint(ship, gun, x, y, z);
  }

  // The shots on their way, as any of their kind.
  draw(sprites, bolts) {
    for (const shot of this.shots) {
      if (!(shot.age > 0) || this.flight.styled(shot, sprites, bolts) || this.flight.shot(shot, 1 / shot.speed)) continue;
      const long = Math.min(shot.flown, shot.length * 2) / shot.speed,
        [r, g, b] = this.flight.tintOf(shot);
      bolts.add(shot.x - shot.vx * long, shot.y - shot.vy * long, shot.z - shot.vz * long, shot.x, shot.y, shot.z, shot.width, r, g, b);
    }
  }
}
