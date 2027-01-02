// Ships that repair and rearm the craft of the pilots near them, as a mode's script says (Control.Set_Repairs). The host
// repairs hulls and shields; every page fills up the missiles of its own pilot. Craft can also mend themselves for a while,
// when a script says so (Pilot.Repair).
import { unitById } from './battleids.js';

const EVERY = 0.2;

// How far a craft is from the hull of a ship.
function hullDistance(unit, ship) {
  const box = ship.cull;
  if (!box) return Math.max(0, Math.hypot(ship.x - unit.x, ship.y - unit.y, (ship.z || 0) - (unit.z || 0)) - (ship.hitRadius || 0));
  const beyond = (at, middle, half) => Math.max(0, Math.abs(at - middle) - half);
  return Math.hypot(beyond(unit.x, box[0], box[3]), beyond(unit.y, box[1], box[4]), beyond(unit.z || 0, box[2], box[5]));
}

export const isTorpedo = proj => /TORPEDO/i.test(`${proj.name} ${proj.str('Projectile_Category')}`);

export class RepairShips {
  constructor(shooter) {
    this.shooter = shooter;
    this.at = 0;
    // what the pilot of this page gets now, for the HUD
    this.mine = null;
    this.mending = new Map(); // craft that mend themselves, with the share of the hull a second and for how long still
  }

  // person: 0 for the pilot of this page, or the number of one who joined. Whether their craft needs it and has begun.
  mend(person, share, seconds) {
    const { net, me } = this.shooter,
      craft = person > 0 ? net?.remote.get(person)?.me : me;
    if (!craft?.isFighter || craft.dead || craft.hyper || craft.health >= craft.maxHealth || this.mending.has(craft)) return false;
    this.mending.set(craft, { Hull: share / seconds, Shield: 0, left: seconds });
    return true;
  }

  // Whether the side of this player has a ship that gives missiles back.
  get canRearm() {
    const { game, controlRules } = this.shooter;
    for (const [id, { Weapon, Missile }] of controlRules.repairs) {
      const ship = (Weapon > 0 || Missile > 0) && unitById(game, id);
      if (ship && !ship.dead && ship.player.team === game.human?.team) return true;
    }
    return false;
  }

  // The missiles a ship gives back each second: torpedoes and bombs can have another number than missiles.
  missilesFrom({ Weapon, Missile }) {
    if (!(Missile >= 0)) return Weapon;
    const [weapon] = this.shooter.gun2;
    return weapon && !weapon.bomb && !isTorpedo(weapon.proj) ? Missile : Weapon;
  }

  // The rules of the ship that repairs this craft now.
  serving(unit) {
    const { game, controlRules, world } = this.shooter;
    if (unit.dead || unit.hyper) return null;
    for (const [id, rules] of controlRules.repairs) {
      if (world.time - (unit.lastHitTime ?? -100) < rules.Delay) continue;
      const ship = unitById(game, id);
      if (ship && !ship.dead && !ship.hyper && ship.player.team === unit.player.team && hullDistance(unit, ship) <= rules.Range) return rules;
    }
    return null;
  }

  step() {
    const { shooter } = this,
      { world, net, me, controlRules } = shooter;
    if (!controlRules.repairs.size && !this.mending.size) {
      this.mine = null;
      return;
    }
    const passed = world.time - this.at;
    if (passed >= 0 && passed < EVERY) return;
    this.at = world.time;
    const time = Math.min(1, Math.max(0, passed));
    this.mine = me && shooter.kind === 'fighter' ? this.serving(me) : null;
    if (this.mine) shooter.rearm(this.missilesFrom(this.mine) * time);
    if (net && net.role !== 'host') return;
    for (const [craft, rules] of this.mending) {
      if (!craft.dead) heal(craft, rules, Math.min(time, rules.left));
      rules.left -= time;
      if (craft.dead || rules.left <= 0) this.mending.delete(craft);
    }
    if (this.mine) heal(me, this.mine, time);
    for (const { me: craft } of net?.remote.values() || []) {
      const rules = craft?.isFighter && this.serving(craft);
      if (rules) heal(craft, rules, time);
    }
  }
}

function heal(craft, { Hull, Shield }, time) {
  craft.health = Math.min(craft.maxHealth, craft.health + craft.maxHealth * Hull * time);
  if (craft.maxShield > 0) craft.shield = Math.min(craft.maxShield, craft.shield + craft.maxShield * Shield * time);
}
