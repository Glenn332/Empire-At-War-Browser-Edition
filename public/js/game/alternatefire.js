// The second trigger of craft that carry no missiles, for a mode whose script sets the rule Linked_Shot or Ion_Shot: all
// guns fire one strong shot together. It charges while the trigger is held and fires when it is let go. Its damage is that
// of so many seconds of ordinary fire, so every craft keeps the strength its own data gives it.
const MOST_BOLTS = 4;
const SIZE = { Linked: 1.7, Ion: 1.4 };
const SLACK = 1.05;
const VOLLEY_TIME = 0.5; // seconds in which the bolts of one shot reach the host

export const isIonGun = proj => proj.num('Projectile_Ion_Stun_Duration', 0) > 0 || /(^|_)ION(_|$)/i.test(proj.str('Damage_Type'));

export class AlternateFire {
  constructor(shooter) {
    this.shooter = shooter;
    this.reset();
  }

  reset() {
    this.charge = 0;
    this.isCharging = false;
    this.wait = 0;
  }

  // 'Ion' for a craft with ion guns, else 'Linked'; undefined when this craft has no such shot.
  get kind() {
    const { guns, gun2, control } = this.shooter;
    if (gun2.length || !guns.length || !this.shooter.allows('Strong_Shot')) return undefined;
    if (control.Ion_Shot > 0 && guns.some(gun => gun.ion)) return 'Ion';
    return control.Linked_Shot > 0 ? 'Linked' : undefined;
  }

  // Ion guns wait for the second trigger when the craft has others for the first.
  leavesOut(gun) {
    return gun.ion && this.kind === 'Ion' && this.shooter.guns.some(other => !other.ion);
  }

  get share() {
    return this.isCharging ? Math.max(this.shooter.control.Shot_Least_Charge, this.charge) : 0;
  }

  step(dt, held) {
    const { kind, shooter } = this,
      { control } = shooter;
    this.wait = Math.max(0, this.wait - dt);
    if (!kind) {
      // (one that was switched off while it charged does not fire later)
      if (!shooter.allows('Strong_Shot')) {
        this.isCharging = false;
        this.charge = 0;
      }
      return;
    }
    if (held && !this.isCharging && this.wait <= 0 && shooter.gunsReady) this.isCharging = true;
    if (!this.isCharging) return;
    if (held) {
      const before = this.charge;
      this.charge = control.Shot_Charge > 0 ? Math.min(1, before + dt / control.Shot_Charge) : 1;
      if (before < 1 && this.charge >= 1) shooter.tone('pip');
      return;
    }
    const share = this.share;
    this.charge = 0;
    this.isCharging = false;
    if (shooter.gunsReady && this.fire(kind, share)) {
      this.wait = control.Shot_Delay;
      if (kind === 'Linked') shooter.heatGuns(control.Linked_Shot_Heat);
    }
  }

  // The guns that fire, as [group, gun], up to four; a gun with several muzzles fires from each.
  bolts(groups) {
    const list = groups.flatMap(group => group.src.filter(gun => shooterCanUse(this.shooter, gun)).map(gun => [group, gun]));
    if (!list.length) return list;
    const muzzles = ([, gun]) => (gun.hp ? gun.hp.fireLocal?.length : gun.w?.fixed >= 0 ? 1 : gun.w?.muzzles.length) || 1,
      most = Math.min(MOST_BOLTS, list.reduce((sum, bolt) => sum + muzzles(bolt), 0));
    for (let from = 0; list.length < most; from++) if (muzzles(list[from]) > 1 || from >= list.length - 1) list.push(list[from % list.length]);
    return list.slice(0, MOST_BOLTS);
  }

  fire(kind, share) {
    const { shooter } = this,
      { control } = shooter,
      groups = shooter.guns.filter(group => kind !== 'Ion' || group.ion),
      bolts = this.bolts(groups),
      seconds = (kind === 'Ion' ? control.Ion_Shot : control.Linked_Shot) * share,
      damage = (seconds * groups.reduce((sum, group) => sum + shooter.damageRate(group), 0)) / Math.max(1, bolts.length);
    let fired = false;
    for (const [group, gun] of bolts) fired = shooter.fireGun(group, gun, { damage, mult: 1, size: SIZE[kind], alternate: true }) || fired;
    return fired;
  }
}

const shooterCanUse = (shooter, gun) => !gun.hp || shooter.canUse(gun.hp);

// On the host: how much damage the strong shots of another player's craft may still do.
export class AlternateBudget {
  constructor() {
    this.at = -Infinity;
    this.left = 0;
    this.shots = 0;
  }

  // The damage this bolt does, or 0 when it is one too many. rate: the damage the craft's guns do in a second.
  take(rules, now, rate, asked) {
    const most = Math.max(rules.Linked_Shot, rules.Ion_Shot) * rate * SLACK;
    if (!(most > 0) || !(asked > 0)) return 0;
    if (now - this.at >= Math.max(VOLLEY_TIME, rules.Shot_Delay * 0.85)) {
      this.at = now;
      this.left = most;
      this.shots = MOST_BOLTS;
    } else if (now - this.at > VOLLEY_TIME) return 0;
    if (this.shots <= 0) return 0;
    this.shots--;
    const damage = Math.min(asked, this.left);
    this.left -= damage;
    return damage;
  }
}
