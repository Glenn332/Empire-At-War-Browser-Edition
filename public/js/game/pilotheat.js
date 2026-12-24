// The guns of computer pilots run hot too, where the mode's guns do (Gun_Heat) and their level says how hot a pilot lets
// them get (Gun_Rest in pilotlevels.js).
import { isIonGun } from './alternatefire.js';
import { GunHeat } from './gunheat.js';
import { isMissileGun } from './sim.js';

const COOL_AGAIN = 0.35; // a pilot who rests the guns fires again from here on

const secondsOf = ({ recharge, rechargeMin, rechargeMax, pulses, pulseDelay }) => ((recharge ?? (rechargeMin + rechargeMax) / 2) + (pulses - 1) * pulseDelay) / pulses;

export class PilotHeat {
  constructor(pilots) {
    this.pilots = pilots;
    this.guns = new WeakMap();
  }

  get rules() {
    return this.pilots.world.controlRules?.values;
  }

  // The level of a pilot whose guns run hot; null for anybody else.
  careOf(craft) {
    if (!(this.rules?.Gun_Heat > 0) || craft.pilot) return 0;
    return this.pilots.levelOf(craft)?.Gun_Rest || 0;
  }

  stateOf(craft) {
    let state = this.guns.get(craft);
    if (!state) this.guns.set(craft, (state = { heat: new GunHeat(), resting: false, ...this.kindOf(craft) }));
    return state;
  }

  // Seconds between two shots of all its guns together, and what they are.
  kindOf(craft) {
    const guns = [craft.weapon, ...craft.hardpoints.filter(({ isWeapon }) => isWeapon)].filter(gun => gun?.proj && !isMissileGun(gun)),
      often = guns.reduce((sum, gun) => sum + 1 / Math.max(0.05, secondsOf(gun)), 0);
    return { every: often > 0 ? 1 / often : 1, ion: guns.length > 0 && guns.every(({ proj }) => isIonGun(proj)), hero: craft.type.bool('Is_Named_Hero') };
  }

  // Whether a pilot who could fire a gun now lets it cool.
  holds(craft) {
    const care = this.careOf(craft);
    if (!care) return false;
    const state = this.stateOf(craft),
      { heat } = state,
      { time } = this.pilots.world;
    heat.catchUp(this.rules, time);
    if (heat.isLocked(time)) return true;
    if (care >= 1) return false;
    if (heat.heat >= care) state.resting = true;
    else if (heat.heat <= COOL_AGAIN) state.resting = false;
    return state.resting;
  }

  fired(craft) {
    if (!this.careOf(craft)) return;
    const state = this.stateOf(craft),
      { time } = this.pilots.world;
    state.heat.catchUp(this.rules, time);
    if (!state.heat.isLocked(time)) state.heat.shot(this.rules, time, state);
  }
}
