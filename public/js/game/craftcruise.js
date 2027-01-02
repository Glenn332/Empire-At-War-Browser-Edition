// Cruising: how a craft crosses a battle faster than it fights, where a mode's script turns it on (the rule Cruise_Speed
// and those after it, controlrules.js). Held at full throttle and flying fairly straight, a craft at its top speed slowly
// gains more, up to its cruising speed. A boost begun in a cruise takes it a little past that, and once let go it settles
// back. Less throttle, firing, a hit, a hard turn and ion fire end a cruise: the craft soon sheds what it gained, and after
// a shot, a hit or a turn it has to wait before the next.

const AT_TOP = 0.97; // of its top speed: as fast as a craft has to be for a cruise
const LEAST_GAIN = 1.02; // a cruise that is hardly faster than top speed is none
const FORGETS = 1; // seconds after which a craft that was not flown, as in a jump, starts afresh
const SHARE_LASTS = 0.5;

const clamp = value => Math.min(1, Math.max(0, value));

// The fastest a craft can cruise now when this is its top speed; 0 when it cannot. id: its number in the battle, which a
// page that joined does not use for it.
export function cruiseSpeedOf({ values, craft: numbers, orders }, craft, top, time, id = craft.id) {
  if (!(values.Cruise_Speed > 1) || !(top > 0) || !orders.mayCruise(id, time)) return 0;
  const most = top * (numbers.of(craft)?.Cruise ?? values.Cruise_Speed),
    speed = values.Cruise_Fastest > 0 ? Math.min(most, values.Cruise_Fastest) : most;
  return speed > top * LEAST_GAIN ? speed : 0;
}

// How far a craft is into its cruise, 0 to 1, for scripts, the HUD and what is seen and heard of it. Whoever flies it says so
// with every step.
export function tellCruise(craft, share, time) {
  craft.cruiseShare = clamp(share);
  craft.cruiseToldAt = time;
}

export const cruiseShareOf = (craft, time) => (craft?.cruiseShare > 0 && time - craft.cruiseToldAt < SHARE_LASTS ? craft.cruiseShare : 0);

export class Cruise {
  constructor() {
    this.until = 0; // the time of the battle before which it cannot cruise
    this.at = 0;
    this.stop();
  }

  // It starts afresh, with nothing to shed.
  stop() {
    this.speed = 0; // what the cruise gives the craft now, 0 when it is in none
    this.top = this.most = 0; // the speeds it went between
    this.gain = 0; // how fast that grows, and how fast the craft sheds it after the end, in units a second each second
    this.drop = 0;
    this.isBoosting = this.isPushed = false;
  }

  wait(seconds, time) {
    this.until = Math.max(this.until, time + seconds);
  }

  // What the craft has just fired ends the cruise.
  fired({ Cruise_Wait_Fire }, time) {
    this.wait(Cruise_Wait_Fire, time);
  }

  // One step: the speed cruising gives the craft, 0 when it does not cruise. isReady: it is held at full throttle or
  // boosted; load: how hard it turns, as a share of the hardest it can.
  step(rules, craft, { top, time, seconds, isReady, isBoosting = false, load = 0, id }) {
    const { values } = rules,
      most = cruiseSpeedOf(rules, craft, top, time, id);
    if (!most && !this.speed && !this.drop) return 0;
    if (time - this.at > FORGETS) this.stop();
    this.at = time;
    // (a boost counts only if the cruise was on when it began)
    const isPushed = isBoosting && (this.isBoosting ? this.isPushed : this.speed > 0);
    this.isBoosting = isBoosting;
    this.wait(values.Cruise_Wait_Hit, craft.lastHitTime ?? -Infinity);
    if (load > (isPushed ? values.Cruise_Boost_Turn : values.Cruise_Turn)) this.wait(values.Cruise_Wait_Turn, time);
    if (!most || !isReady || time < this.until || craft.ionUntil > time || craft.speed < top * AT_TOP) {
      if (this.speed) this.drop = Math.max(1, this.most - this.top) / values.Cruise_Drop;
      this.speed = this.gain = 0;
      this.isPushed = false;
      return 0;
    }
    const before = this.isPushed && !isPushed ? Math.min(this.speed, craft.speed) : this.speed;
    Object.assign(this, { top, most, isPushed, drop: 0, gain: (most - top) / values.Cruise_Build });
    this.speed = isPushed ? most * values.Cruise_Boost : Math.min(most, Math.max(before, top) + this.gain * seconds);
    return this.speed;
  }

  // The speed of a craft that still sheds what an ended cruise gave it, down to `least`, which is its top speed or more;
  // null when it does not. Below that its own brakes do the rest.
  shed(speed, least, seconds) {
    if (!this.drop) return null;
    const left = speed - this.drop * seconds;
    if (left > least) return left;
    this.drop = 0;
    return speed > least ? least : null;
  }

  // How far the craft is into it, 0 to 1. It goes down with the speed once the cruise is over.
  shareOf({ speed }) {
    return this.speed || this.drop ? clamp((speed - this.top) / (this.most - this.top)) : 0;
  }
}
