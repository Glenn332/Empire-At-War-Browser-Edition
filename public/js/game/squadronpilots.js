// The commanders who fly a craft of their own squadrons in a strategy battle, on the side that runs the battle
// (<Squadron_Piloting> in <Battle_Rules>, squadronpiloting.js is the page's part). A pilot's page flies the craft and sends
// the same messages a joined player of the Battlefront sends its host, a few in each order; here they are checked and carried out the
// same way. All times are the battle's own, so a recorded battle plays them back alike.
import { ControlRules } from './controlrules.js';
import { PilotHost, RemotePilot } from './remotepilot.js';
import { isMissile } from './craftcommander.js';

// seconds of battle without a word from the page until the squadron is the battle's again
const SILENCE = 10;
const DOGFIGHT = 4;
const LEAST_POSE = 7;

// The rules a mod wrote for its pilots, over the usual ones. A craft here never lands inside a ship.
export function pilotRules({ rules }) {
  const control = new ControlRules();
  for (const [name, value] of Object.entries(rules || {})) {
    try {
      control.set(name, value);
    } catch (error) {
      console.warn(`Squadron_Piloting: ${error.message}`);
    }
  }
  control.allow('Ship_Hangar', false);
  return control;
}

const leadOf = squad => squad.fighters.find(fighter => !fighter.dead);
const isFree = squad => !squad.dead && !squad.pilot && !squad.hyper && !!leadOf(squad) && !leadOf(squad).hyper;

class SquadronPilot extends RemotePilot {
  constructor(pilots, seat, squad) {
    super(pilots, seat, squad);
    this.toldAt = pilots.world.time;
  }

  get clock() {
    return this.world.time * 1000;
  }

  get control() {
    return this.net.rules.values;
  }

  fighterStep(unit, elapsed) {
    if (this.world.time - this.toldAt <= SILENCE) return super.fighterStep(unit, elapsed);
    this.net.tell(this.peer, { k: 'ss-gone' });
    this.net.free(this.peer);
  }
}

export class SquadronPilots extends PilotHost {
  constructor(world, rule) {
    super();
    this.world = world;
    this.rules = pilotRules(rule);
    // who flies, by seat: the player and the page of that player
    this.remote = new Map();
    this.isHooked = false;
    // who hit a unit last, where that is a pilot or the unit is flown
    this.lastBy = new WeakMap();
    this.battle = { correct: (seat, id, offset) => this.tell(seat, { k: 'ss-moved', id, by: offset }) };
  }

  pilotFor(seat, squad) {
    return new SquadronPilot(this, seat, squad);
  }

  order(player, { who, say }) {
    if (!Array.isArray(say)) return;
    const seat = `${player.id}:${who}`;
    for (const message of say) this.receive(player, seat, message);
  }

  receive(player, seat, message) {
    const pilot = this.remote.get(seat);
    if (message.k === 'ss-take') return this.seat(player, seat, message.id);
    if (!pilot) return;
    pilot.toldAt = this.world.time;
    if (message.k === 'ss-free') this.free(seat);
    else if (message.k === 'ss-pose') this.place(pilot, message);
    else if (message.k === 'ss-aim') pilot.target = message.t ? this.find(message.t) : null;
    else if (message.k === 'ss-l') this.remoteLaunch(seat, message);
    else if (message.k === 'ss-do' && message.a === 'end') this.world.kill(pilot.me);
    else if (message.k === 'ss-do' && message.a !== 'resolve') this.remoteDo(seat, message);
  }

  seat(player, seat, id) {
    const squad = this.find(id),
      ok = !!squad?.isSquad && squad.player === player && isFree(squad);
    if (ok) {
      this.hook();
      squad.direct = null;
      this.take(seat, squad);
    }
    this.tell(seat, { k: 'ss-took', id, ok, unit: ok ? this.remote.get(seat).me.id : 0 });
  }

  place(pilot, { id, p, t, a, c }) {
    if (pilot.me.id === id && Array.isArray(p) && p.length >= LEAST_POSE && p.every(Number.isFinite)) pilot.hear(p, +t, a, +c);
  }

  // To the page of a pilot. Every page of a multiplayer battle gets it, the others leave it.
  tell(seat, message) {
    this.world.onEvent('squadronPilot', { seat, message });
  }

  // From the first pilot on: a craft that is flown gives and takes damage by the rules for pilots, and its page hears of it.
  hook() {
    if (this.isHooked) return;
    this.isHooked = true;
    const { world } = this,
      { damage, kill } = world;
    world.damage = (target, amount, options) => {
      if (!this.remote.size) return damage.call(world, target, amount, options);
      return this.hit(target, amount, options, damage);
    };
    world.kill = (unit, player) => {
      const stood = !unit.dead,
        result = kill.call(world, unit, player);
      if (this.remote.size && stood && unit.dead) this.lost(unit);
      return result;
    };
  }

  pilotOf(unit) {
    const pilot = unit?.pilot;
    return pilot instanceof SquadronPilot && pilot.me === unit ? pilot : null;
  }

  hit(target, amount, options, damage) {
    const { world } = this,
      from = options?.from || options?.attacker || null,
      flown = this.pilotOf(target),
      shooter = target === from ? null : this.pilotOf(from);
    if (!flown && !shooter) {
      if (from) this.lastBy.delete(target);
      return damage.call(world, target, amount, options);
    }
    if (from && from !== target) this.lastBy.set(target, from);
    const shield = target.shield || 0,
      before = (target.health || 0) + shield,
      result = this.harm(target, amount * this.factor(target, from, flown), options, from, damage),
      lost = before - (target.health || 0) - (target.shield || 0);
    if (lost > 0 && shooter) this.tell(shooter.peer, { k: 'ss-hit', t: target.id, l: lost, s: shield > 0, m: !!options?.proj && isMissile(options.proj) });
    if (lost > 0 && flown) this.tell(flown.peer, { k: 'ss-hurt', l: lost, s: shield > 0, f: from?.id || 0, x: options?.x, y: options?.y, z: options?.z });
    return result;
  }

  factor(target, from, flown) {
    const { Fighter_Damage_Taken, Dogfight_Damage_Taken } = this.rules.values,
      isDogfight = target.isFighter && !!from?.isFighter && from !== target;
    if (flown) return from === target ? 1 : Fighter_Damage_Taken * (isDogfight ? Dogfight_Damage_Taken : 1);
    return isDogfight ? DOGFIGHT : 1;
  }

  // Craft hit each other for all their shots do, as between pilots of the Battlefront.
  harm(target, amount, options, from, damage) {
    const mods = target.isFighter && from?.isFighter && from.mods;
    if (!mods || mods.diminish === false) return damage.call(this.world, target, amount, options);
    mods.diminish = false;
    try {
      return damage.call(this.world, target, amount, options);
    } finally {
      mods.diminish = true;
    }
  }

  lost(unit) {
    const by = this.lastBy.get(unit),
      flown = this.pilotOf(unit),
      shooter = this.pilotOf(by);
    if (shooter && unit.player.team !== by.player.team) this.tell(shooter.peer, { k: 'ss-kill', name: unit.name });
    if (flown) {
      this.tell(flown.peer, { k: 'ss-died', by: by?.id || 0 });
      this.free(flown.peer);
    }
    for (const pilot of this.remote.values()) if (pilot.target === unit) pilot.target = null;
  }
}
