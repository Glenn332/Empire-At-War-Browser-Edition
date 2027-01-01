// Turrets that fire by themselves on the craft people fly, for craft a mode's script offers with a Turret
// (Deploy.Set_Craft): at the nearest enemy in reach, whatever way the craft points. The host fires them for everyone.
import { db } from '../gamedata.js';
import { isDecor } from './spacefleet.js';

const LONGEST_REACH = 3000;
const BEYOND = 60; // a shot flies this much farther than the turret looks
const number = (value, standard, least, most) => (Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : standard);

// Shot can name several types of shots: the first one the game has is fired.
const shotOf = turret => (turret.type === undefined ? (turret.type = turret.Shot.split(/[\s,|]+/).filter(Boolean).map(name => db.type(name)).find(Boolean) || null) : turret.type);

// The turret of a row of Deploy.Set_Craft, or null.
export function turretOf(row) {
  if (!row || typeof row !== 'object') return null;
  return { Shot: String(row.Shot || ''), Range: number(row.Range, 600, 0, LONGEST_REACH), Delay: number(row.Delay, 1, 0.1, 60), Damage: number(row.Damage, 10, 0, 1000) };
}

const canHit = (craft, unit) =>
  !unit.dead && !unit.cloaked && !unit.hyper && !unit.invulnerable && !unit.isPad && unit.player.id >= 0 && unit.player.team !== craft.player.team && !isDecor(unit);

function nearestTo(craft, { units }, reach) {
  let best = null,
    least = reach * reach;
  for (const unit of units) {
    const away = (unit.x - craft.x) ** 2 + (unit.y - craft.y) ** 2 + ((unit.z || 0) - (craft.z || 0)) ** 2;
    if (away < least && canHit(craft, unit)) {
      best = unit;
      least = away;
    }
  }
  return best;
}

export class AutoTurrets {
  constructor(shooter) {
    this.shooter = shooter;
    // when the turret of a craft can fire again
    this.readyAt = new WeakMap();
  }

  step() {
    const { shooter } = this,
      { net, offers, me, kind } = shooter;
    if (!offers?.haveTurrets || (net && net.role !== 'host')) return;
    if (me && kind === 'fighter') this.fire(me);
    for (const { me: craft } of net?.remote.values() || []) if (craft?.isFighter) this.fire(craft);
  }

  fire(craft) {
    const { world, offers } = this.shooter;
    if (world.controlRules?.orders.allows(craft.id, 'Guns') === false) return;
    if (craft.dead || craft.cloaked || craft.hyper || craft.holdFire || craft.ionUntil > world.time || world.time < (this.readyAt.get(craft) || 0)) return;
    const turret = offers.turretOf(craft),
      shot = turret && shotOf(turret),
      target = shot && nearestTo(craft, world, turret.Range);
    if (!target) return;
    this.readyAt.set(craft, world.time + turret.Delay);
    world.launch(shot, craft, target, null, craft.x, craft.y, craft.z || 0, shot.str('Damage_Type'), 0, {
      range: turret.Range + BEYOND,
      damage: turret.Damage,
      isSelfAimed: true
    });
    if (world.viewerSees(craft)) world.hearWeapon(craft, (turret.weapon ||= { proj: shot }), craft.x, craft.y, craft.z);
  }
}
