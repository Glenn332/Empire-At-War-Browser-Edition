// When computer pilots use the abilities of a mode with <Pilot_Abilities>, by the <Use> and <Stop> rows of each
// (abilityfile.js). A pilot thinks of it twice a second, and its level says how often it takes a chance it sees.
import { useAbility } from './abilities.js';
import { clusterOf, isFoe } from './abilityacts.js';
import { clusterTargets } from './missilecluster.js';
import { ahead, distance } from './pilotsenses.js';
import { simRandom } from './simrandom.js';

const LOOK_EVERY = 0.5;
const HURT = { strength: 0.5, shield: 0.3 };
const BEHIND = -0.5; // how far off its nose a craft is that counts as behind it
const DEGREES = 180 / Math.PI;

const shieldOf = craft => (craft.maxShield > 0 ? craft.shield / craft.maxShield : 0);

export class PilotSkills {
  // crew: the computer pilots of the battle (combatpilots.js)
  constructor(crew) {
    this.crew = crew;
    this.world = crew.world;
    this.lookAt = new WeakMap();
  }

  consider(pilot) {
    const { craft, level, now } = pilot;
    if (now < (this.lookAt.get(craft) || 0)) return;
    this.lookAt.set(craft, now + LOOK_EVERY);
    if (this.crew.choiceFor(craft)?.keeps || !craft.abilities.some(({ def }) => def.skill)) return;
    const sight = this.sightOf(pilot);
    for (const { def, active, cooldown } of craft.abilities) {
      if (!def.skill) continue;
      if (active) {
        if (def.skill.stops.some(row => this.holds(row, sight, def))) useAbility(this.world, craft, def.kind, false);
      } else if (!(cooldown > 0) && def.skill.uses.some(row => this.holds(row, sight, def))) {
        // one at a time, so that a Hero does not spend all it has in one moment
        if (simRandom() < level.Ability_Chance && !useAbility(this.world, craft, def.kind, true, sight.target)) return;
      }
    }
  }

  // What it knows of itself and whom it fights.
  sightOf({ craft, target: chased, behind, share }) {
    const sent = craft.squad?.target,
      target = chased || behind || (sent?.isSquad ? sent.fighters[0] : sent) || null,
      isThere = !!target && !target.dead && !target.cloaked;
    return {
      craft,
      target: isThere ? target : null,
      far: isThere ? distance(craft, target) - (target.hitRadius || 0) : Infinity,
      angle: isThere ? Math.acos(Math.min(1, Math.max(-1, ahead(craft, target)))) * DEGREES : 180,
      shield: shieldOf(craft),
      isHurt: share < HURT.strength && shieldOf(craft) < HURT.shield,
      isFollowed: !!behind,
      isShotAt: !!this.crew.senses.missilesAt(craft)
    };
  }

  // Whether all a row asks for is so.
  holds(row, sight, { skill }) {
    const { craft, target, far, angle, shield } = sight;
    return (
      (!row.Is_Hurt || sight.isHurt) &&
      (!row.Is_Followed || sight.isFollowed) &&
      (!row.Missile_Near || sight.isShotAt) &&
      (!row.Craft_Only || !!target?.isFighter) &&
      (!row.Enemy_Within || far <= row.Enemy_Within) &&
      (!row.Enemy_Beyond || (!!target && far >= row.Enemy_Beyond)) &&
      (!row.Aim_Within || angle <= row.Aim_Within) &&
      (!row.Aim_Beyond || (!!target && angle >= row.Aim_Beyond)) &&
      (!row.Shield_Below || shield < row.Shield_Below) &&
      (!row.Shield_Above || shield > row.Shield_Above) &&
      (!row.Behind_Within || this.isAnyBehind(craft, row.Behind_Within)) &&
      (!row.Craft_Ahead || clusterTargets(this.world, craft, { ...clusterOf(skill, craft), range: row.Ahead_Within || skill.values.Range }).length >= row.Craft_Ahead)
    );
  }

  isAnyBehind(craft, reach) {
    let found = false;
    this.crew.senses.near(craft, reach, other => {
      found ||= isFoe(craft, other) && !other.cloaked && ahead(craft, other) < BEHIND;
    });
    return found;
  }
}
