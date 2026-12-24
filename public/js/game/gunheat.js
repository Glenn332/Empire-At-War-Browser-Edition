// Guns that run hot, for a mode whose script sets the rule Gun_Heat: they heat up while a pilot fires, cool when they
// rest, and stop for a moment when they overheat. Without the rule the guns draw on a charge that refills.

// Seconds between shots of the quickest and the slowest guns; the time until they overheat goes from one to the other.
const QUICK = 0.14;
const SLOW = 0.4;
const WARM = 0.72; // from here on the pilot hears it
const COOLER = 0.2; // and hears it again once they have cooled so far below that
const BETWEEN = 1.25; // a shot heats for the time since the last one, but no longer than this many times its interval

export class GunHeat {
  constructor() {
    this.cool();
  }

  cool() {
    this.heat = 0;
    this.isWarm = false;
    this.lockedUntil = 0;
    this.lastShot = -Infinity;
    this.rest = 0;
    this.settledAt = 0;
  }

  // Seconds of firing until these guns overheat.
  static holdOf(rules, { every, ion, hero }) {
    if (ion && rules.Gun_Heat_Ion > 0) return rules.Gun_Heat_Ion;
    if (hero && rules.Gun_Heat_Hero > 0) return rules.Gun_Heat_Hero;
    const slow = Math.min(1, Math.max(0, (every - QUICK) / (SLOW - QUICK)));
    return rules.Gun_Heat + ((rules.Gun_Heat_Slow || rules.Gun_Heat) - rules.Gun_Heat) * slow;
  }

  isLocked(now) {
    return now < this.lockedUntil;
  }

  // What the gauge shows: the heat, or how much of the wait is left.
  share(rules, now) {
    return this.isLocked(now) ? Math.min(1, (this.lockedUntil - now) / Math.max(0.01, rules.Gun_Overheat)) : this.heat;
  }

  // Gives 'warm', 'locked' or 'ready' when the pilot should hear something.
  step(rules, now, dt) {
    if (this.lockedUntil && !this.isLocked(now)) {
      this.cool();
      return 'ready';
    }
    if (!this.lockedUntil && now - this.lastShot > this.rest) this.heat = Math.max(0, this.heat - dt / rules.Gun_Cooling);
    if (this.heat <= WARM - COOLER) this.isWarm = false;
    return '';
  }

  // The same as step after any time, for guns nobody looks at in between.
  catchUp(rules, now) {
    const from = Math.max(this.settledAt, this.lastShot + this.rest);
    if (this.lockedUntil && !this.isLocked(now)) this.cool();
    else if (!this.lockedUntil && now > from) this.heat = Math.max(0, this.heat - (now - from) / rules.Gun_Cooling);
    this.settledAt = now;
  }

  // guns: every (seconds between shots), ion and hero
  shot(rules, now, guns) {
    const since = Math.min(now - this.lastShot, guns.every * BETWEEN);
    this.lastShot = now;
    this.rest = Math.max(rules.Gun_Cooling_Delay, guns.every * 1.4);
    return this.add(rules, now, since / GunHeat.holdOf(rules, guns));
  }

  add(rules, now, share) {
    const wasWarm = this.isWarm;
    this.heat = Math.min(1, this.heat + share);
    this.isWarm ||= this.heat >= WARM;
    if (this.heat >= 1) {
      this.lockedUntil = now + rules.Gun_Overheat;
      return 'locked';
    }
    return this.isWarm && !wasWarm ? 'warm' : '';
  }
}
