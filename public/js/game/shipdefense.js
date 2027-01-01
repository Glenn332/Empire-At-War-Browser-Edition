// Ships that are the goal of a battle: how much of what hits them counts, what their guns do to craft near and far, and
// bomber strikes that do a set share of the work whatever they fly. A mode's script asks for it with
// Fleet.Set_Defense, Fleet.Set_Strike and Fleet.Strengthen_Hardpoint; without that every hit is as always.
import { asNumber } from './scriptdisplay.js';
import { closeShip, openHardpoints, unprotectPart } from './closedtargets.js';

const MISSILE = /MISSILE|TORP|ROCKET|BOMB/i;
const MOST_TIMES = 100;
const NEAR_GOAL = 150; // a hit so near a hardpoint without a mesh of its own counts for it
const SLIVER = 0.02; // what is left of a bomber's share when it counts as spent

const between = (value, least, most) => Math.min(most, Math.max(least, value));
const portion = (value, usual) => between(asNumber(value, usual), 0, MOST_TIMES);
const listOf = table => (Array.isArray(table) ? table : table && typeof table === 'object' ? Object.values(table) : []);

const usualDefense = () => ({
  fromCraft: 1, // the shares of damage by fighters and by bombers that count
  fromBombers: 1,
  hullOnly: false, // hits on hardpoints count for the hull
  strikeShare: 0, // what a whole strike does, as a share of the hull and shield or of the hardpoints below
  personHit: 0, // what a missile of a person's bomber counts, as a share of a strike
  goals: [] // hardpoints a strike goes for
});

const hardpointsOf = (ship, numbers) => listOf(numbers).map(number => ship.hardpoints[Math.trunc(number) - 1]).filter(Boolean);

// open: a list of numbers, or of { Number, Health }; false protects them all again
function unprotect(ship, open) {
  const given = new Map(listOf(open).map(one => [Math.trunc(asNumber(one?.Number ?? one)) - 1, one?.Health]));
  ship.hardpoints.forEach((part, index) => {
    const health = given.get(index);
    unprotectPart(part, given.has(index));
    if (health !== undefined && part.alive) part.health = part.maxHealth = Math.max(1, asNumber(health));
  });
}

function setGuns(ship, given) {
  if (given.Damage_To_Craft === undefined && given.Damage_To_Ships === undefined && given.Craft_Range === undefined) return;
  const [near, far, share] = listOf(given.Craft_Range).map(value => asNumber(value)),
    old = ship.harm || { ships: 1, craft: 1 };
  ship.harm = {
    ...old,
    ships: portion(given.Damage_To_Ships, old.ships),
    craft: portion(given.Damage_To_Craft, old.craft),
    ...(far > near ? { near, far, farShare: between(share || 0, 0, 1) } : {})
  };
}

export function setLeastHull(unit, { Least_Hull }) {
  if (Least_Hull !== undefined) unit.leastHull = between(asNumber(Least_Hull), 0, 1);
}

// Changes only what the table names.
export function setDefense(ship, given) {
  const defense = (ship.defense ||= usualDefense());
  setLeastHull(ship, given);
  if (given.From_Craft !== undefined) defense.fromCraft = defense.fromBombers = portion(given.From_Craft, 1);
  if (given.From_Bombers !== undefined) defense.fromBombers = portion(given.From_Bombers, 1);
  if (given.Hull_Only !== undefined) defense.hullOnly = given.Hull_Only === true;
  if (given.Own_Hull !== undefined) ship.hpDies = given.Own_Hull !== true;
  if (given.Strike_Share !== undefined) defense.strikeShare = portion(given.Strike_Share, 0);
  if (given.Person_Hit !== undefined) defense.personHit = between(asNumber(given.Person_Hit), 0, 1);
  if (given.Open_Hardpoints !== undefined) unprotect(ship, given.Open_Hardpoints);
  if (given.Strike_Hardpoints !== undefined) defense.goals = hardpointsOf(ship, given.Strike_Hardpoints).filter(part => part.destroyable);
  if (given.Targetable !== undefined) closeShip(ship, given.Targetable === false);
  if (given.Targets !== undefined) openHardpoints(ship, given.Targets === true ? null : hardpointsOf(ship, given.Targets));
  if (given.Shield_Recharge !== undefined) ship.shieldRate = Math.max(0, asNumber(given.Shield_Recharge));
  setGuns(ship, given);
}

export function strengthenHardpoint(ship, number, times) {
  const [part] = hardpointsOf(ship, [number]);
  if (!part?.destroyable) return;
  const by = between(asNumber(times, 1), 0.01, MOST_TIMES);
  part.maxHealth *= by;
  part.health *= by;
}

// The craft of these squadrons share the work of one strike: each uses its part up with so many missiles that hit. They
// are flown as bombers, also those a game does not call bombers.
export function setStrike(squadrons, given) {
  const craft = squadrons.flatMap(squadron => (squadron.isSquad ? squadron.fighters : [squadron])).filter(one => !one.dead),
    hits = Math.max(1, asNumber(given.Hits, 2));
  for (const squadron of squadrons) if (squadron.isSquad) squadron.isBomber = true;
  for (const one of craft) if (one.squad) one.squad.isBomber = true;
  for (const one of craft) one.strike = { left: 1 / craft.length, each: 1 / (craft.length * hits), other: portion(given.Other_Damage, 1), taken: portion(given.Damage_Taken, 1) };
}

export const strikeSpent = squadron => (squadron.isSquad ? squadron.fighters : [squadron]).every(craft => craft.dead || !(craft.strike?.left > 0));

// The share of its usual damage a ship's or squadron's hit does.
export function harmTo(target, from) {
  const { harm } = from;
  if (!target.isFighter) return harm.ships;
  if (!harm.far) return harm.craft;
  const away = Math.hypot(target.x - from.x, target.y - from.y, (target.z || 0) - (from.z || 0));
  return harm.craft * (1 - (1 - harm.farShare) * between((away - harm.near) / (harm.far - harm.near), 0, 1));
}

const isMissile = proj => !!proj && (MISSILE.test(proj.str('Projectile_Category')) || MISSILE.test(proj.name));

// The damage that takes this much off the target, through what its armour and its side do to it.
function damageFor(world, target, wanted, options, shielded, mods) {
  const by = options.attacker?.player || options.attacker,
    side = by?.adjust && by !== target.player ? by.adjust.damage : 1,
    counts = mods.damageMod('Damage_Default', shielded ? target.shieldArmor : target.armor) * target.mods.damageTaken * world.defenseOf(target) * side;
  return counts > 0 ? wanted / counts : 0;
}

// A missile of a strike does its part of the share, whatever it is and whatever it hits. What the target does not need is
// kept for the next one.
function strikeHit(world, target, craft, options, load, mods) {
  const { defense } = target,
    open = defense.goals.filter(part => part.alive),
    goals = defense.goals.length > 0;
  if (goals && !open.length) return null;
  const aimed = options.hp?.route,
    part = goals ? (open.includes(aimed) ? aimed : open[0]) : null,
    shielded = options.shields !== false && target.shield > 0,
    pool = (goals ? defense.goals.reduce((sum, goal) => sum + goal.maxHealth, 0) : target.maxHealth) + (shielded ? target.maxShield : 0),
    whole = defense.strikeShare * pool,
    left = part ? part.health : Math.max(0, target.health - target.leastHull * target.maxHealth),
    wanted = Math.min(load * whole, shielded ? Infinity : left);
  if (craft.strike) {
    craft.strike.left -= Math.max(wanted / whole, load * 0.05);
    if (craft.strike.left < craft.strike.each * SLIVER) craft.strike.left = 0;
  }
  return { amount: damageFor(world, target, wanted, options, shielded, mods), options: { ...options, damageType: 'Damage_Default', proj: null, quiet: true, hp: part && { unit: target, route: part } } };
}

// The hardpoint a strike is for that a hit is close to, of those that no shot can hit by themselves.
const place = { x: 0, y: 0, z: 0 };
function goalNear(target, { x, y, z }) {
  let best = null,
    least = NEAR_GOAL;
  for (const goal of target.defense.goals) {
    if (!goal.alive || goal.route) continue;
    goal.worldPos(place);
    const away = Math.hypot(place.x - x, place.y - y, place.z - (z || 0));
    if (away <= least) {
      least = away;
      best = goal;
    }
  }
  return best;
}

// The hardpoint an ordinary hit is for, or null when it goes to the hull.
function partOf(target, options) {
  const { hullOnly, goals } = target.defense;
  if (hullOnly) return null;
  return options.hp?.route || (goals.length && options.x !== undefined ? goalNear(target, options) : null);
}

// What a hit by a craft comes down to: `amount` of damage with these options. `mods` tells what armour does (db).
export function defended(world, target, amount, options, from, mods) {
  if (!from?.isFighter) return { amount, options };
  if (target.isFighter) return { amount: amount * (target.strike?.taken ?? 1), options };
  const { defense } = target;
  if (!defense) return { amount, options };
  if (defense.strikeShare > 0 && isMissile(options.proj)) {
    const person = !from.strike && !options.blast && from.pilot && from.squad?.isBomber ? defense.personHit : 0,
      load = from.strike ? Math.min(from.strike.left, from.strike.each) : person,
      hit = load > 0 && strikeHit(world, target, from, options, load, mods);
    if (hit) return hit;
  }
  const part = partOf(target, options);
  return {
    amount: amount * (from.strike ? from.strike.other : from.squad?.isBomber ? defense.fromBombers : defense.fromCraft),
    options: part === (options.hp?.route || null) ? options : { ...options, hp: part && { unit: target, route: part } }
  };
}

// Whether a hit lands on a hardpoint of a ship whose hull does not depend on them: its least hull does not stop that.
export const sparesHull = (target, options) => !!target.defense && !target.hpDies && options?.hp?.unit === target && !!options.hp.route?.destroyable;
