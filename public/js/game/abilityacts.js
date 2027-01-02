// What the abilities of <Pilot_Abilities> do (abilityfile.js), by act. Each has a start, and may have what it does while it
// is on (tick), as it ends (stop), and what goes on afterwards by itself (step), such as a ring that runs out from a bomb.
// `rules` is the battle's PilotAbilities. All of it runs where the battle runs, so on the host of a multiplayer battle.
import { db } from '../gamedata.js';
import { addStatus, refreshMods, useAbility } from './abilities.js';
import { clusterTargets, fireCluster, missileShareAtCraft } from './missilecluster.js';
import { ahead, distance } from './pilotsenses.js';
import { PLACE } from './abilitymarks.js';
import { isMissileGun } from './sim.js';

const ANY_ARMOR = 'Damage_By_Numbers'; // a type no armor table knows
const STANDARD_MISSILE = 'Proj_Ship_Concussion_Missile';
const REACHED = 40; // a missile that ends so near its target has hit it
const HARM_EVERY = 0.25; // seconds between two looks at who is in a cloud
const GONE = 1.2; // seconds the droids a craft shook off are still drawn

const gap = (one, other) => distance(one, other) - (other.hitRadius || 0);
export const isFoe = (user, other) => other.player.id >= 0 && other.player.team !== user.player.team;
const isHere = unit => !unit.dead && !unit.hyper;

const gunsOf = craft => [craft.weapon, ...(craft.weapons || []), ...craft.hardpoints.filter(({ isWeapon, alive }) => isWeapon && alive)].filter(gun => gun?.proj);

// The shot an ability fires: the first of its own there is, else one the craft has.
function shotOf({ projectiles, act }, craft) {
  const own = projectiles.map(name => db.type(name)).find(Boolean),
    asMissile = act !== 'Volley';
  return own || gunsOf(craft).find(gun => isMissileGun(gun) === asMissile)?.proj || (asMissile ? db.type(STANDARD_MISSILE) : null);
}

// A shot that does what the ability says, whatever the armor.
function fire(rules, craft, skill, shot, target, options) {
  const { Damage, Damage_To_Craft, Shot_Range, Shot_Speed } = skill.values,
    isMissile = isMissileGun((shot.asGun ??= { proj: shot })),
    damage = target.isFighter ? Damage_To_Craft / (isMissile ? missileShareAtCraft(craft) : 1) : Damage;
  return rules.launch(shot, craft, target, ANY_ARMOR, { damage, pace: Shot_Speed, ...(Shot_Range ? { range: Shot_Range } : {}), ...options });
}

const hurt = (rules, user, target, amount) => rules.world.damage(target, amount, { damageType: ANY_ARMOR, attacker: user.player, from: user, x: target.x, y: target.y, z: target.z, exact: true });

// ---- Hold: a target that flies slower, turns slower or loses its shields for as long as it is held ----

export const holdOf = ({ kind, values }, user, seconds) => ({
  kind: 'HELD_' + kind, source: user, dur: seconds, speed: values.Target_Speed, turn: values.Target_Turn, damageDealt: values.Target_Damage, shieldDps: values.Shield_Drain
});

const Hold = {
  start(rules, user, state, target) {
    const { skill, duration } = state.def;
    addStatus(rules.world, target, holdOf(skill, user, duration));
    rules.mark(user, state, 'On', duration, [target]);
  },
  tick(rules, user, state) {
    const { skill } = state.def,
      { Break_Range, Range } = skill.values,
      { target } = state.data;
    if (isHere(target) && !target.cloaked && gap(user, target) <= (Break_Range || Range) && ahead(user, target) >= skill.least) return;
    useAbility(rules.world, user, state.def.kind, false);
  },
  stop(rules, user, state) {
    const target = state.data?.target;
    if (!target) return;
    target.statuses = target.statuses.filter(status => !(status.kind === 'HELD_' + state.def.kind && status.source === user));
    refreshMods(target);
  }
};

// ---- Boost: the user itself, faster, better armed, hidden or harder to hit ----

const Boost = {
  start(rules, user, state) {
    rules.mark(user, state, 'On', state.def.duration);
  },
  tick(rules, user, state) {
    const { Jam_Radius, Seen_Within } = state.def.skill.values;
    if (Jam_Radius) rules.jam(user, Jam_Radius);
    if (state.def.skill.Hides) user.cloaked = !rules.isEnemyWithin(user, Seen_Within);
  }
};

// ---- Shot: a moment to aim, then one heavy shot ----

const Shot = {
  start(rules, user, state, target) {
    const { skill } = state.def,
      { Aim_Seconds } = skill.values;
    rules.mark(user, state, 'Aim', Aim_Seconds, [target]);
    rules.world.delayed(Aim_Seconds, user.x, user.y, user.z, () => {
      if (user.dead) return;
      const shot = shotOf(skill, user);
      // one that cannot go costs nothing
      if (!shot || !isHere(target) || target.cloaked || !fire(rules, user, skill, shot, target)) state.cooldown = 0;
      else rules.sound(skill, 'FIRE', user);
    });
  }
};

// ---- Volley: the user and those of its squadron who can fire at the target together ----

function helpersOf(rules, user, target, { Helpers, Range }) {
  const type = user.squad?.type;
  return rules.world.units
    .filter(craft => craft !== user && craft.isFighter && craft.player === user.player && !!type && craft.squad?.type === type && canJoin(craft, target, Range))
    .sort((one, other) => distance(one, target) - distance(other, target))
    .slice(0, Helpers);
}
const canJoin = (craft, target, range) => isHere(craft) && !craft.pilot && distance(craft, target) < range && ahead(craft, target) > 0;

const Volley = {
  start(rules, user, state, target) {
    const { skill } = state.def,
      { Aim_Seconds, Seconds_Between, Range } = skill.values,
      helpers = helpersOf(rules, user, target, skill.values);
    if (user.squad && !user.pilot) user.squad.target = target.squad || target;
    rules.mark(user, state, 'Aim', Aim_Seconds, [target, ...helpers]);
    [user, ...helpers].forEach((craft, place) =>
      rules.world.delayed(Aim_Seconds + place * Seconds_Between, craft.x, craft.y, craft.z, () => {
        const shot = shotOf(skill, craft);
        if (!shot || craft.dead || !isHere(target) || (craft !== user && !canJoin(craft, target, Range))) return;
        if (fire(rules, craft, skill, shot, target) && craft === user) rules.sound(skill, 'FIRE', user);
      })
    );
  }
};

// ---- Missiles: a handful of light ones at the craft ahead ----

export function clusterOf(skill, craft) {
  const { Range, Missiles, Most_Targets, Missiles_Each, Seconds_Between, Damage_To_Craft } = skill.values;
  return { shot: shotOf(skill, craft), range: Range, least: skill.least, count: Math.round(Missiles), targets: Math.round(Most_Targets), each: Math.round(Missiles_Each), gap: Seconds_Between, damage: Damage_To_Craft };
}

const Missiles = {
  start(rules, user, state) {
    const cluster = clusterOf(state.def.skill, user),
      targets = clusterTargets(rules.world, user, cluster);
    rules.mark(user, state, 'Aim', cluster.count * cluster.gap, targets);
    fireCluster(rules.world, user, cluster, targets);
  }
};

// ---- Droids: a missile that brings them, and what they do to the hull until the craft shakes them off ----

const Droids = {
  start(rules, user, state, target) {
    const { skill } = state.def,
      { world } = rules,
      shot = shotOf(skill, user);
    if (!shot || !fire(rules, user, skill, shot, target)) {
      state.cooldown = 0;
      return;
    }
    const mark = rules.mark(user, state, 'Fly', skill.values.Flight_Seconds, [target]),
      missile = world.projectiles.findLast(each => each.from === user && each.def === shot);
    mark.work = { missile, number: missile?.id, x: user.x, y: user.y, z: user.z || 0, run: 0, status: null };
  },
  step(rules, mark, dt) {
    if (mark.phase === 'Fly') return flyOver(rules, mark);
    if (mark.phase === 'On') cut(rules, mark, dt);
  }
};

function flyOver(rules, mark) {
  const { work, user } = mark,
    [target] = mark.targets,
    { missile } = work;
  if (missile && missile.id === work.number && rules.world.projectiles.includes(missile)) {
    ({ x: work.x, y: work.y, z: work.z } = missile);
    return;
  }
  mark.until = 0;
  if (!missile || !isHere(target) || gap(work, target) > REACHED) return;
  const { time } = rules.world,
    skill = rules.skillOf(mark),
    { Seconds, Hull_Per_Second } = skill.values;
  work.status = { kind: 'DROIDS_' + mark.kind, source: user, dur: Seconds, dps: Hull_Per_Second, damageType: ANY_ARMOR, owner: user.player };
  addStatus(rules.world, target, work.status);
  mark.turn('On', time, time + Seconds);
  rules.sound(skill, 'HIT', target);
}

function cut(rules, mark, dt) {
  const { work } = mark,
    [target] = mark.targets,
    { Throw_Off_Seconds, Throw_Off_Speed } = rules.skillOf(mark).values;
  if (target.speed > target.maxSpeed * target.bonus.speed * target.mods.speed * Throw_Off_Speed) work.run += dt;
  if (target.dead) mark.until = 0;
  else if (work.run >= Throw_Off_Seconds || !target.statuses.includes(work.status)) {
    const { time } = rules.world;
    target.statuses = target.statuses.filter(status => status !== work.status);
    mark.put(target, time);
    mark.turn('Gone', time, time + GONE);
  }
}

// ---- Cloud: puffs laid behind the user that hurt enemy craft who fly through them ----

const Cloud = {
  start(rules, user, state) {
    const { skill, duration } = state.def,
      mark = rules.mark(user, state, 'On', duration + skill.values.Hang_Seconds);
    mark.work = { harmed: new Map(), next: 0, stays: true };
    mark.put(user, rules.world.time);
  },
  tick(rules, user, state) {
    const mark = rules.markOf(user, state.def.kind),
      { time } = rules.world;
    if (mark && time >= mark.places.at(-1) + state.def.skill.values.Every) mark.put(user, time);
  },
  step(rules, mark) {
    const { work } = mark,
      { time, units } = rules.world,
      skill = rules.skillOf(mark);
    if (time < work.next) return;
    work.next = time + HARM_EVERY;
    for (const craft of units) if (craft.isFighter && isHere(craft) && isFoe(mark.user, craft) && isInCloud(mark, craft, skill.values, time)) harm(rules, mark, craft, skill.values);
  }
};

function isInCloud({ places }, craft, { Size, Hang_Seconds }, time) {
  const reach = Size + (craft.hitRadius || 0);
  for (let at = 0; at < places.length; at += PLACE)
    if (time < places[at + 3] + Hang_Seconds && Math.hypot(craft.x - places[at], craft.y - places[at + 1], (craft.z || 0) - places[at + 2]) < reach) return true;
  return false;
}

function harm(rules, { user, work }, craft, { Damage_Per_Second, Most_Damage }) {
  const had = work.harmed.get(craft) || 0,
    amount = Math.min(Damage_Per_Second * HARM_EVERY, (Most_Damage || Infinity) - had);
  if (amount <= 0) return;
  work.harmed.set(craft, had + amount);
  hurt(rules, user, craft, amount);
}

// ---- Blast: a charge that stays where it was let go, and a ring that hurts every enemy as it reaches them ----

const Blast = {
  start(rules, user, state) {
    const mark = rules.mark(user, state, 'Aim', state.def.skill.values.Fuse);
    mark.put(user, rules.world.time);
    mark.work = { reached: new Set(), stays: true };
  },
  step(rules, mark) {
    const { world } = rules,
      skill = rules.skillOf(mark),
      { Radius, Wave_Speed, Damage, Edge_Damage, Damage_To_Craft, Edge_Damage_To_Craft } = skill.values,
      [x, y, z] = mark.places,
      place = { x, y, z };
    if (mark.phase === 'Aim') {
      if (world.time < mark.until - 1e-6) return;
      mark.turn('Boom', world.time, world.time + Radius / Wave_Speed + 0.1);
      rules.sound(skill, 'FIRE', place, mark.user);
    }
    const reach = Math.min(Radius, (world.time - mark.since) * Wave_Speed);
    for (const unit of world.units.slice()) {
      if (mark.work.reached.has(unit) || !isHere(unit) || !isFoe(mark.user, unit) || !unit.targetableUnit) continue;
      const far = Math.max(0, gap(place, unit));
      if (far > reach) continue;
      mark.work.reached.add(unit);
      const center = unit.isFighter && skill.hasCraftDamage ? Damage_To_Craft : Damage,
        edge = unit.isFighter && skill.hasCraftEdge ? Edge_Damage_To_Craft : Edge_Damage;
      hurt(rules, mark.user, unit, center + (edge - center) * (far / Radius));
    }
  }
};

export const ACT = { Boost, Hold, Shot, Volley, Missiles, Droids, Cloud, Blast };
