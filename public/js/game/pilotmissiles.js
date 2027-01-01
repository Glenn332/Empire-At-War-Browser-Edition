// When computer pilots spend their missiles and torpedoes, by the level they fly at (pilotlevels.js).
import { lockTimes } from './battleclouds.js';
import { distance } from './pilotsenses.js';
import { isMissileGun } from './sim.js';
import { simRandom } from './simrandom.js';

// A pilot who decides against it thinks again after so many seconds; a bomber takes longer over a craft.
const AGAIN = 1.2;
const BOMBER_AGAIN = 3.5;
const APART = 0.9; // seconds between the first missiles of pilots who came together
const TURNS = 5;

export class PilotMissiles {
  constructor(pilots) {
    this.pilots = pilots;
    this.readyAt = new WeakMap();
    this.haveFired = new WeakSet();
    this.lastAt = new WeakMap(); // when the last missile left for a craft
    this.inFlight = { time: -1, at: new Map() };
  }

  // Asked when a gun could fire at a target.
  holds(craft, weapon, target) {
    const { world } = this.pilots,
      level = craft.pilot ? null : this.pilots.levelOf(craft);
    if (!level || !isMissileGun(weapon)) return false;
    if (!this.readyAt.has(craft)) this.readyAt.set(craft, this.firstAt(craft, level));
    if (this.haveFired.delete(craft)) this.readyAt.set(craft, world.time + simRandom() * level.Missile_Pause_Random);
    if (world.time < this.readyAt.get(craft) || this.isNear(craft, weapon, target, level)) return true;
    const atCraft = !!target.isFighter;
    if (atCraft && this.isChased(craft, target, level)) return true;
    const bomber = !!craft.squad?.isBomber;
    if (atCraft && simRandom() >= this.chance(craft, bomber, level)) {
      this.readyAt.set(craft, world.time + (bomber ? BOMBER_AGAIN : AGAIN));
      return true;
    }
    craft.fstate.missileDelay =
      level.Missile_Pause * (bomber && atCraft ? level.Bomber_Missile_Pause : 1) * lockTimes(world, craft, target);
    return false;
  }

  // Its lock was broken: it takes as long to lock on again as a person.
  lostLock(craft, seconds) {
    this.readyAt.set(craft, Math.max(this.readyAt.get(craft) ?? 0, this.pilots.world.time + seconds));
  }

  // Whether enough missiles are after a craft already.
  isChased(craft, target, level) {
    const person = this.pilots.isPerson(target),
      most = person ? level.Missiles_On_Person : level.Missiles_On_Craft,
      gap = person ? level.Missile_Gap_On_Person : level.Missile_Gap_On_Craft;
    if (gap && this.pilots.world.time - (this.lastAt.get(target) ?? -Infinity) < gap) return true;
    return most > 0 && this.missilesAfter(target, craft.player?.team) >= most;
  }

  missilesAfter(target, team) {
    const { world } = this.pilots,
      { inFlight } = this;
    if (inFlight.time !== world.time) {
      inFlight.time = world.time;
      inFlight.at.clear();
      for (const shot of world.projectiles) {
        const mark = shot.sight?.firedAt || shot.target;
        if (shot.dead || !shot.missile || !mark) continue;
        const teams = inFlight.at.get(mark) || [];
        teams.push(shot.team);
        inFlight.at.set(mark, teams);
      }
    }
    const teams = inFlight.at.get(target);
    return teams ? teams.filter(other => other === team).length : 0;
  }

  // The random part of its wait begins once the launcher is ready again.
  fired(craft, target) {
    if (target?.isFighter) {
      this.lastAt.set(target, this.pilots.world.time);
      this.inFlight.time = -1; // others who fire in the same step count it
    }
    if (this.pilots.levelOf(craft)?.Missile_Pause_Random) this.haveFired.add(craft);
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
