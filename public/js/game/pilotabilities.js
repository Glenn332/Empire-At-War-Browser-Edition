// The abilities of the Heroes in a battle of a mode with <Pilot_Abilities> (abilityfile.js). A squadron in the list gets
// its abilities as it appears, on every page alike: only its leader has them. The game's own abilities of these kinds are
// kept within the numbers of the mode. In other battles world.pilotAbilities is null and nothing here runs.
import { db } from '../gamedata.js';
import { ACT, clusterOf, holdOf, isFoe } from './abilityacts.js';
import { AbilityMark, markRows, marksFrom } from './abilitymarks.js';
import { refreshMods, useAbility } from './abilities.js';
import { clusterTargets } from './missilecluster.js';
import { ahead, distance } from './pilotsenses.js';
import { isForThisGame } from './standinsounds.js';

const BLAST_NEAR = 1.15; // of its radius: whoever is so near is warned of a charge
const PING_EVERY = 0.12;
const NO_NODE = { num: (tag, usual = 0) => usual, val: (tag, usual = '') => usual, str: () => '', bool: () => false, all: () => [], children: [] };
const PLAIN = { node: NO_NODE, icon: '', gui: '', sfxOn: '', sfxOff: '', sfxTarget: '', ownerParticle: '', ownerParticleBones: [], label: '', description: '', ownName: '' };

const shorter = (own, most) => (own > 0 ? Math.min(own, most) : most);

// The numbers of an ability, with those its game has for it where they are weaker.
function heldTo({ values, Exact, projectiles }, own) {
  if (!own) return { values, projectiles };
  const time = own.duration > 0 && own.duration < Infinity ? own.duration : own.spec?.num('Duration_In_Seconds', 0) || 0,
    shot = own.node.val('Projectile_Types_Override').trim();
  return {
    values: {
      ...values,
      Seconds: Exact ? values.Seconds : shorter(time, values.Seconds),
      Recharge: Math.max(own.recharge || 0, values.Recharge),
      Fuse: shorter(own.node.num('Bomb_Countdown_Seconds', 0), values.Fuse)
    },
    projectiles: shot ? [...projectiles, shot] : projectiles
  };
}

const boostMods = ({ act, values }) =>
  new Map(act === 'Boost' ? [['WEAPON_DELAY_MULTIPLIER', 1 / values.Gun_Rate], ['SPEED_MULTIPLIER', values.Speed], ['TURN_RATE_MULTIPLIER', values.Turn]] : []);

// An ability as units have them (abilities.js). own: that of the game it stands for, or nothing
function definitionOf(ability, own) {
  const skill = { ...ability, ...heldTo(ability, own) },
    { values } = skill,
    ownName = ability.text || own?.ownName || own?.label || '';
  return {
    ...PLAIN, ...own, kind: ability.kind, skill, mods: boostMods(skill), noDiminish: false, spec: null, blast: null, target: skill.isAimed ? 'unit' : 'none',
    duration: skill.lasts ? values.Seconds : 0, recharge: values.Recharge, byDefault: false, toggle: false, mustBuy: false, immobile: false, autofire: false,
    range: skill.isAimed || skill.act === 'Missiles' ? values.Range : 0, ownName, label: ownName, description: ability.info || own?.description || '',
    shieldFill: values.Shield_Fill, shieldRefill: values.Shield_Refill
  };
}

const stateOf = def => ({ def, active: false, timer: 0, cooldown: 0, data: null, acc: 0, auto: false, pend: false });
const leadOf = entity => (entity.isSquad ? entity.fighters[0] : entity);

export class PilotAbilities {
  constructor(world, file) {
    this.world = world;
    this.abilities = file.abilities;
    this.spare = file.spare;
    this.off = file.off;
    this.heroes = file.heroes.filter(isForThisGame);
    this.byKind = new Map();
    for (const ability of file.abilities.values()) if (!this.byKind.has(ability.kind)) this.byKind.set(ability.kind, ability);
    this.marks = [];
    this.pingAt = 0;
    this.isHosted = false; // the battle runs at another page (take)
  }

  // ---- who has which ----

  heroOf(...types) {
    const names = types.filter(Boolean).map(type => type.name.toUpperCase());
    return this.heroes.find(hero => hero.types.some(name => names.includes(name))) || null;
  }

  // Those of a Hero whose game gives it `own`.
  kitOf(hero, own) {
    const chosen = hero.abilities.length ? hero.abilities.map(name => this.abilities.get(name)) : own.map(({ kind }) => this.byKind.get(kind)),
      kit = chosen.filter(Boolean),
      had = kind => own.find(def => def.kind === kind);
    return (kit.length || !this.spare ? kit : [this.spare]).map(ability => definitionOf(this.namedLike(ability, had(ability.kind)), had(ability.kind)));
  }

  // An ability of the same kind made for what the game calls it, or the ability itself.
  namedLike(ability, own) {
    const called = `${own?.ownName || ''} ${own?.label || ''}`.toUpperCase();
    return [...this.abilities.values()].find(({ kind, named }) => kind === ability.kind && named.some(word => called.includes(word))) || ability;
  }

  equip(entity) {
    const lead = leadOf(entity),
      hero = lead && this.heroOf(entity.type, lead.type);
    if (!hero) return;
    const kit = this.kitOf(hero, lead.abilities.map(({ def }) => def));
    for (const craft of entity.isSquad ? entity.fighters : [entity]) {
      craft.abilities = craft.abilities.filter(({ def }) => !this.byKind.has(def.kind));
      if (craft === lead) craft.abilities.unshift(...kit.map(stateOf));
      craft.tickedAbilities = craft.passives?.length ? craft.abilities.concat(craft.passives) : craft.abilities;
    }
  }

  // What a type of squadron would have. own: what its game gives it
  definitionsFor(type, own) {
    const hero = this.heroOf(type, db.type(type.list('Squadron_Units')[0] || ''));
    return hero ? [...this.kitOf(hero, own), ...own.filter(({ kind }) => !this.byKind.has(kind))] : own;
  }

  isOff({ kind, skill }) {
    return !skill && this.off.has(kind);
  }

  // ---- using them ----

  // Why this ability cannot go off now, in a few words; null when nothing is in the way. Its recharge is no reason here.
  refusal(user, state, target) {
    const { skill } = state.def;
    if (state.active) return 'Already on';
    if ((user.abilityLock || 0) > this.world.time) return 'Blocked by nebula';
    if (skill.act === 'Missiles') return clusterTargets(this.world, user, clusterOf(skill, user)).length ? null : 'No craft ahead';
    if (!skill.isAimed) return null;
    const lead = target?.isSquad ? target.fighters[0] : target;
    if (!lead?.type || lead.dead || lead.hyper || lead.cloaked || !isFoe(user, lead) || !lead.targetableUnit) return 'Lock a target';
    if (skill.Craft_Only && !lead.isFighter) return 'Wrong target';
    if (distance(user, lead) - (lead.hitRadius || 0) > skill.values.Range) return 'Out of range';
    return ahead(user, lead) < skill.least ? 'Aim at it' : null;
  }

  start(user, state, target) {
    const { skill } = state.def;
    ACT[skill.act].start(this, user, state, target);
    this.sound(skill, 'START', user);
  }

  tick(user, state) {
    ACT[state.def.skill.act].tick?.(this, user, state);
  }

  stop(user, state) {
    const { skill } = state.def,
      mark = this.markOf(user, state.def.kind);
    ACT[skill.act].stop?.(this, user, state);
    if (mark && !mark.work?.stays) mark.until = 0;
    this.sound(skill, 'END', user);
  }

  // ---- what is on ----

  mark(user, state, phase, seconds, targets) {
    const { time } = this.world,
      mark = new AbilityMark(user, state.def.kind, phase, time, time + seconds, targets);
    this.marks.push(mark);
    return mark;
  }

  // The latest of this kind.
  markOf(user, kind) {
    return this.marks.findLast(mark => mark.user === user && mark.kind === kind);
  }

  definitionOf({ user, kind }) {
    return user.abilities.find(({ def }) => def.kind === kind && def.skill)?.def || null;
  }

  skillOf(mark) {
    return this.definitionOf(mark)?.skill || null;
  }

  // Each step of the battle, where it runs.
  step(dt) {
    if (!this.marks.length) return;
    for (const mark of this.marks.slice()) {
      const skill = this.skillOf(mark);
      if (!skill || (mark.user.dead && !mark.work?.stays)) mark.until = 0;
      else ACT[skill.act].step?.(this, mark, dt);
    }
    this.marks = this.marks.filter(mark => mark.until > this.world.time);
  }

  launch(shot, craft, target, damageType, options) {
    return this.world.launch(shot, craft, target, null, craft.x, craft.y, craft.z || 0, damageType, new Map(), options);
  }

  // A craft that hides shows itself when it fires.
  fired(craft) {
    if (this.isHosted) return;
    const hidden = craft.abilities?.find(({ def, active }) => active && def.skill?.Hides);
    if (hidden) useAbility(this.world, craft, hidden.def.kind, false);
  }

  // Whether an ability keeps this hit off. A crash still hurts: nobody fired it.
  blocks(target, options) {
    if (!(options?.proj || options?.from) || options.script) return false;
    const guard = target.abilities?.find(({ def, active }) => active && def.skill?.No_Damage);
    if (!guard) return false;
    const { time, fx } = this.world;
    this.world.forEveryone?.();
    if (time >= this.pingAt && options.x !== undefined) {
      this.pingAt = time + PING_EVERY;
      fx.hit(options.x, options.y, options.z, 8);
      this.sound(guard.def.skill, 'BLOCK', target);
    }
    return true;
  }

  jam({ x, y, z, player }, radius) {
    for (const unit of this.world.units) if (unit.isMobile && !unit.dead && unit.player.team === player.team && distance(unit, { x, y, z }) <= radius) unit.jammedAt = this.world.time;
  }

  isEnemyWithin(user, reach) {
    return this.world.units.some(unit => unit.isFighter && !unit.dead && isFoe(user, unit) && distance(user, unit) < reach);
  }

  // The first of an ability's sounds the game has, where it happens. from: who made it, when that is not where it is
  sound({ sounds }, when, place, from = place) {
    const row = sounds.find(({ at }) => at.includes(when)),
      event = row?.events.find(name => db.sfx.has(name.toUpperCase()));
    this.world.forEveryone?.();
    if (event) this.world.audio.playAt?.(from.player, event, place.x, place.y, place.type ? place : null, place.z);
  }

  // ---- the pilot who is hit ----

  // What is done to a craft now that its pilot has to know of, the most pressing first: the ability, who uses it, the
  // seconds it still has, and how far off it is for one that hurts all around it.
  threatTo(craft) {
    let worst = null;
    for (const mark of this.marks) {
      const threat = isFoe(craft, mark.user) && this.asThreat(mark, craft);
      if (threat && (!worst || threat.seconds < worst.seconds)) worst = threat;
    }
    return worst;
  }

  asThreat(mark, craft) {
    const def = this.definitionOf(mark),
      seconds = mark.until - this.world.time,
      warning = def?.skill.warning;
    if (!warning || seconds <= 0 || mark.phase === 'Fly' || mark.phase === 'Gone') return null;
    const threat = { warning, name: def.ownName, user: mark.user, seconds, far: null };
    if (def.skill.act !== 'Blast') return mark.targets[0] === craft ? threat : null;
    const [x, y, z] = mark.places,
      far = distance(craft, { x, y, z });
    return far <= def.skill.values.Radius * BLAST_NEAR ? { ...threat, far } : null;
  }

  // ---- the pages of a multiplayer battle ----

  rows() {
    return markRows(this.marks);
  }

  // What the host said is on. The craft flown at this page feels it itself, as its page moves it.
  take(rows, unitOf, own) {
    this.isHosted = true;
    this.marks = marksFrom(rows, unitOf, this.marks);
    for (const mark of this.marks) {
      const skill = this.skillOf(mark);
      if (skill?.values.Jam_Radius && mark.phase === 'On') this.jam(mark.user, skill.values.Jam_Radius);
    }
    if (own) for (const unit of own) if (unit.statuses && !unit.isSquad) this.holdOwn(unit);
  }

  holdOwn(craft) {
    const holds = this.marks.filter(mark => mark.targets[0] === craft && this.skillOf(mark)?.act === 'Hold'),
      isStill = status => holds.some(mark => mark.user === status.source && status.kind === 'HELD_' + mark.kind),
      kept = craft.statuses.filter(status => !status.fromHost || isStill(status)),
      fresh = holds.filter(mark => !kept.some(status => status.source === mark.user && status.kind === 'HELD_' + mark.kind));
    if (!fresh.length && kept.length === craft.statuses.length) return;
    craft.statuses = [...kept, ...fresh.map(mark => ({ ...holdOf(this.skillOf(mark), mark.user, mark.until - mark.since), until: mark.until, fromHost: true }))];
    refreshMods(craft);
  }
}
