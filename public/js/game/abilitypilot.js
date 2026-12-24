// The abilities of <Pilot_Abilities> for the pilot at this page: the key that uses them, what they say on the HUD, and
// what the pilot has to know of those of others. On a joined player's page the host does what is asked for here.
import { isFoe } from './abilityacts.js';

const NOTHING = 'GUI_Bad_Sound';

export class AbilityPilot {
  constructor(shooter, abilities) {
    this.shooter = shooter;
    this.abilities = abilities;
    this.hidden = null; // the target that was lost from sight last
  }

  // What each ability of the craft can do now: On, Waiting, Blocked (and by what) or Ready, and the seconds left of the
  // first two.
  statusOf(state) {
    const { shooter } = this,
      { active, timer, cooldown, def } = state;
    if (active) return { Status: 'On', Left: Math.max(0, timer) };
    if (cooldown > 0) return { Status: 'Waiting', Left: cooldown };
    const block = def.skill ? this.abilities.refusal(shooter.me, state, shooter.target) : null;
    return block ? { Status: 'Blocked', Left: 0, Block: block } : { Status: 'Ready', Left: 0 };
  }

  // One key for all of them: it shows the craft again when it hides, else uses the first that is ready.
  press() {
    const { shooter } = this,
      own = shooter.ent.abilities.filter(({ def }) => def.skill),
      hiding = own.find(({ def, active }) => active && def.skill.Hides);
    if (hiding) return shooter.world.useAbility(shooter.ent, hiding.def.kind, false);
    const states = own.map(state => ({ state, ...this.statusOf(state) })),
      ready = states.find(({ Status }) => Status === 'Ready');
    if (ready) return shooter.ability(shooter.ent.abilities.indexOf(ready.state));
    const blocked = states.find(({ Status }) => Status === 'Blocked');
    if (blocked) shooter.say(blocked.Block, undefined, 1.4);
    shooter.sound(NOTHING);
  }

  get hasOwn() {
    return !!this.shooter.ent?.abilities?.some(({ def }) => def.skill);
  }

  step() {
    const { shooter } = this,
      { me, target } = shooter;
    if (!me || me.dead) return;
    if (me.abilities.some(({ def, active }) => active && def.skill?.Fill_Boost)) shooter.boost = 1;
    const how = target && this.howHidden(target);
    if (how && this.hidden !== target) {
      shooter.setTarget(null, true);
      shooter.say(`Lock lost: target ${how}`);
    }
    this.hidden = how ? target : null;
  }

  // An enemy craft no lock holds on: one that hides or jams.
  howHidden(target) {
    if (!isFoe(this.shooter.me, target)) return '';
    if (target.cloaked && !target.revealed) return 'hidden';
    return this.shooter.world.jammed(target) ? 'jammed' : '';
  }

  threat() {
    const { me } = this.shooter;
    return me && !me.dead ? this.abilities.threatTo(me) : null;
  }
}
