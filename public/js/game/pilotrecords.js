// What each person in a battle did with their own hands, for a mode whose script sets the rule Pilot_Records: kills by kind,
// shots and hits, damage, losses by cause, and the time in each craft. Only what a person does while they fly counts, so
// nothing of their wingmen or of the computer in their craft; a shot counts whenever it lands. It is counted where the
// battle runs. Every page hears of its own person and gives it to the mode's screens (Get_Record).
import { POINTS } from './controlrules.js';
import { isMissile } from './craftcommander.js';

const TELL_EVERY = 1; // seconds of the battle
const MOST_CRAFT = 100;
const CAUSES = ['Craft', 'Ship', 'Crash', 'Other'];
const COUNTS = [
  'People',
  'Heroes',
  'Assists',
  'Hardpoints',
  'Shots',
  'Hits',
  'Missiles',
  'Missile_Hits',
  'Damage_To_Craft',
  'Damage_To_Ships',
  'Best_Streak'
];
const IN_CRAFT = ['Time', 'Kills', 'Losses', 'Shots', 'Hits'];
const KINDS = Object.keys(POINTS).filter(kind => !['Soldier', 'Vehicle', 'Capture', 'Hardpoint', 'Hero'].includes(kind));

const zeros = names => Object.fromEntries(names.map(name => [name, 0]));
const newRecord = () => ({ Kills: zeros(KINDS), Losses: zeros(CAUSES), ...zeros(COUNTS), Craft: {} });
const sizeOf = unit => {
  const name = String(unit.sizeClass || ''),
    kind = name.charAt(0) + name.slice(1).toLowerCase();
  return KINDS.includes(kind) ? kind : unit.isFighter ? 'Fighter' : 'Structure';
};
const typeOf = unit => (unit.squad?.type || unit.type).name;
const areEnemies = (one, other) => one.player?.id >= 0 && other.player?.id >= 0 && one.player.team !== other.player.team;

// A record from the side that runs the battle: only what belongs in one.
export function recordFrom(sent) {
  if (!sent || typeof sent !== 'object') return undefined;
  const numbers = (names, from) =>
    Object.fromEntries(names.map(name => [name, Number.isFinite(from?.[name]) ? Math.max(0, from[name]) : 0]));
  return {
    Kills: numbers(KINDS, sent.Kills),
    Losses: numbers(CAUSES, sent.Losses),
    ...numbers(COUNTS, sent),
    Craft: Object.fromEntries(
      Object.entries(sent.Craft || {})
        .slice(0, MOST_CRAFT)
        .map(([type, row]) => [type, numbers(IN_CRAFT, row)])
    )
  };
}

// The same for a script, with the craft as a list, the longest flown first.
export const recordRow = record =>
  record && {
    ...record,
    Craft: Object.entries(record.Craft)
      .map(([Type, row]) => ({ Type, ...row }))
      .sort((one, other) => other.Time - one.Time)
  };

export class PilotRecords {
  constructor(shooter) {
    this.shooter = shooter;
    this.people = new Map();
    this.streaks = new Map();
    // who hit a unit last, and every person who hit it with the time
    this.lastHit = new WeakMap();
    this.helpers = new WeakMap();
    this.harm = null;
    this.toldAt = -Infinity;
  }

  get isOn() {
    const { control, game } = this.shooter;
    return !!control.Pilot_Records && !game.over && !game.netClient;
  }

  // person: as ShooterBattle.personIn gives it
  of(person) {
    if (!this.people.has(person)) this.people.set(person, newRecord());
    return this.people.get(person);
  }

  // For a script; undefined for somebody who has not flown.
  rowOf(person) {
    return recordRow(this.people.get(person));
  }

  craftOf(person, unit) {
    return (this.of(person).Craft[typeOf(unit)] ||= zeros(IN_CRAFT));
  }

  step(seconds) {
    if (!this.isOn) return;
    const { me, net, world } = this.shooter;
    for (const unit of [me, ...[...(net?.remote?.values() || [])].map(pilot => pilot.me)]) {
      const person = unit && !unit.dead ? this.shooter.personIn(unit) : undefined;
      if (person !== undefined) this.craftOf(person, unit).Time += seconds;
    }
    if (world.time < this.toldAt + TELL_EVERY) return;
    this.toldAt = world.time;
    this.tell();
  }

  tell() {
    const { net } = this.shooter;
    if (!net?.session || !this.people.size) return;
    for (const peer of net.peers || []) if (this.people.has(peer)) net.session.send(peer, { k: 'ss-record', r: this.of(peer) });
  }

  fired(unit, proj, options) {
    const person = this.isOn ? this.shooter.personIn(unit) : undefined;
    if (person === undefined || options?.isSelfAimed) return;
    if (isMissile(proj)) this.of(person).Missiles++;
    else {
      this.of(person).Shots++;
      this.craftOf(person, unit).Shots++;
    }
  }

  // Around everything that harms a unit.
  watch(target, options, strike) {
    if (!this.isOn) return strike();
    const from = options?.from,
      // (a blast does not know its shot)
      person = !from ? undefined : options.person === undefined ? this.shooter.personIn(from) : (options.person ?? undefined),
      isCounted = person !== undefined && areEnemies(from, target),
      before = target.health + (target.shield || 0),
      outer = this.harm;
    this.harm = {
      target,
      cause: from ? (from.isFighter ? 'Craft' : 'Ship') : options?.damageType === 'Damage_Default' && !options.quiet ? 'Crash' : 'Other'
    };
    if (from) this.lastHit.set(target, { from, person });
    if (isCounted) this.hit(person, target, options);
    try {
      return strike();
    } finally {
      this.harm = outer;
      const taken = before - Math.max(0, target.health) - (target.shield || 0);
      if (isCounted && taken > 0) this.of(person)[target.isFighter ? 'Damage_To_Craft' : 'Damage_To_Ships'] += taken;
    }
  }

  hit(person, target, { from, proj, blast, isSelfAimed }) {
    let helpers = this.helpers.get(target);
    if (!helpers) this.helpers.set(target, (helpers = new Map()));
    helpers.set(person, this.shooter.world.time);
    if (!proj || blast || isSelfAimed) return;
    if (isMissile(proj)) this.of(person).Missile_Hits++;
    else {
      this.of(person).Hits++;
      this.craftOf(person, from).Hits++;
    }
  }

  // Who has destroyed a unit: { from, person }
  killerOf(victim) {
    const from = this.shooter.lastBy.get(victim),
      last = this.lastHit.get(victim);
    return !from ? {} : last?.from === from ? last : { from, person: this.shooter.personIn(from) };
  }

  lost(victim) {
    if (!this.isOn) return;
    const { shooter } = this,
      own = shooter.personIn(victim),
      { from, person } = this.killerOf(victim);
    if (own !== undefined) {
      this.of(own).Losses[this.harm?.target === victim ? this.harm.cause : 'Other']++;
      this.craftOf(own, victim).Losses++;
      this.streaks.set(own, 0);
    }
    if (person !== undefined && areEnemies(from, victim)) this.killed(person, from, victim, own !== undefined);
    if (!(victim.player?.id >= 0)) return;
    for (const [helper, at] of this.helpers.get(victim) || [])
      if (helper !== person && shooter.world.time - at < shooter.control.Assist_Time) this.of(helper).Assists++;
    this.helpers.delete(victim);
  }

  killed(person, from, victim, wasPerson) {
    const record = this.of(person),
      streak = (this.streaks.get(person) || 0) + 1;
    record.Kills[sizeOf(victim)]++;
    this.craftOf(person, from).Kills++;
    if (wasPerson) record.People++;
    if (victim.type.bool('Is_Named_Hero') || victim.squad?.type.bool('Is_Named_Hero')) record.Heroes++;
    this.streaks.set(person, streak);
    record.Best_Streak = Math.max(record.Best_Streak, streak);
  }

  hardpoint(unit) {
    const { from, person } = this.isOn ? this.killerOf(unit) : {};
    if (person !== undefined && areEnemies(from, unit)) this.of(person).Hardpoints++;
  }
}
