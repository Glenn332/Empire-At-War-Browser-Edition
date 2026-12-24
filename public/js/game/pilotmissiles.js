// When computer pilots spend their missiles and torpedoes, by the level they fly at (pilotlevels.js).
import { distance } from './pilotsenses.js';
import { isMissileGun } from './sim.js';

// A pilot who decides against it thinks again after so many seconds; a bomber takes longer over a craft.
const AGAIN = 1.2;
const BOMBER_AGAIN = 3.5;
const APART = 0.9; // seconds between the first missiles of pilots who came together
const TURNS = 5;

export class PilotMissiles {
  constructor(pilots) {
    this.pilots = pilots;
    this.readyAt = new WeakMap();
  }

  // Asked when a gun could fire at a target.
  holds(craft, weapon, target) {
    const { world } = this.pilots,
      level = craft.pilot ? null : this.pilots.levelOf(craft);
    if (!level || !isMissileGun(weapon)) return false;
    if (!this.readyAt.has(craft)) this.readyAt.set(craft, this.firstAt(craft, level));
    if (world.time < this.readyAt.get(craft) || this.isNear(craft, weapon, target, level)) return true;
    const atCraft = !!target.isFighter,
      bomber = !!craft.squad?.isBomber;
    if (atCraft && Math.random() >= this.chance(craft, bomber, level)) {
      this.readyAt.set(craft, world.time + (bomber ? BOMBER_AGAIN : AGAIN));
      return true;
    }
    craft.fstate.missileDelay = level.Missile_Pause * (bomber && atCraft ? level.Bomber_Missile_Pause : 1);
    return false;
  }

  // Counted from when the pilot came into the battle.
  firstAt(craft, level) {
    return level.Missile_First ? (craft.fstate.mind?.since ?? this.pilots.world.time) + level.Missile_First + (craft.id % TURNS) * APART : 0;
  }

  isNear(craft, weapon, target, level) {
    const torpedo = (weapon.firesTorpedoes ??= /TORP/i.test(weapon.proj?.name || ''));
    return distance(craft, target) < (torpedo && target.isFighter ? level.Torpedo_Least : level.Missile_Least);
  }

  chance(craft, bomber, level) {
    if (craft.squad?.wingLead?.pilot) return level.Wingman_Missile_Chance;
    return bomber ? level.Bomber_Missile_Chance : level.Missile_Chance;
  }
}
