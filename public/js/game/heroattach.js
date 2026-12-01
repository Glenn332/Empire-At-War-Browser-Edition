import { db } from '../gamedata.js';
import { fetchText } from '../vfs.js';
import { strategicCategories, factionRelated } from './galacticforces.js';

const limits = new Map();
export const heroScriptOf = type => {
  const own = type.str('Lua_Script').trim();
  if (own) return own;
  for (const n of type.list('Company_Units')) {
    const s = db.type(n)?.str('Lua_Script').trim();
    if (s) return s;
  }
  return '';
};
const isHero = t => t.bool('Is_Named_Hero') || t.bool('Is_Generic_Hero') || t.list('Company_Units').some(n => db.type(n)?.bool('Is_Named_Hero') || db.type(n)?.bool('Is_Generic_Hero'));

export async function loadHeroAttach() {
  const files = new Map();
  for (const t of db.types.values()) {
    if (!isHero(t)) continue;
    const name = heroScriptOf(t);
    if (!name) continue;
    (files.get(name.toUpperCase()) || files.set(name.toUpperCase(), []).get(name.toUpperCase())).push(t);
  }
  await Promise.all(
    [...files].map(async ([name, types]) => {
      const text = await fetchText('Data/Scripts/GameObject/' + name + '.lua').catch(() => '');
      if (!text) return;
      const read = tag => {
        const m = new RegExp('^\\s*' + tag + '\\s*=\\s*(-?[\\d.]+)', 'm').exec(text);
        return m ? +m[1] : 0;
      };
      const limit = { min: read('MinPlanAttachCost'), max: read('MaxPlanAttachCost') };
      for (const t of types) limits.set(t, limit);
    })
  );
}

// The entries of a weighted type list in the order the script gave them: { type } for a unit type, { category } for a
// category name such as "Fighter".
export function weightedEntries(list) {
  if (!list) return [];
  if (list.__order) return list.__order;
  return [
    ...(list.__weighted || []).map(([type, weight]) => ({ type, weight })),
    ...(list.__kinds || []).map(([category, weight]) => ({ category, weight }))
  ];
}

const entryMatches = (entry, type) => (entry.type ? entry.type === type : strategicCategories(type).has(entry.category));

// A type's weight in a weighted type list: its own entry when the list names it, otherwise the mean weight of the
// category entries it belongs to.
export function weightOfType(list, type) {
  if (!type) return 0;
  const entries = weightedEntries(list);
  const own = entries.find(entry => entry.type === type);
  if (own) return own.weight;
  let sum = 0,
    count = 0;
  for (const entry of entries)
    if (entry.category && entryMatches(entry, type)) {
      sum += entry.weight;
      count++;
    }
  return count ? sum / count : 0;
}

// What stands at a planet that a player is opposed to, by type: the fleets in orbit, the ships they carry, the
// garrison and the structures.
function opposingTypesAt(galaxy, faction, planet) {
  const types = [],
    opposed = owner => !!owner && factionRelated(faction, owner, false);
  const take = record => {
    if (!record || record.dead) return;
    types.push(record.type);
    if (record.carries) types.push(record.carries);
  };
  for (const fleet of galaxy.fleets || [])
    if (fleet.planet === planet.index && !fleet.leg && opposed(fleet.owner)) for (const record of fleet.units) take(record);
  for (const list of [planet.garrison, planet.groundStructures, planet.orbitalStructures])
    for (const record of list || []) if (opposed(record.owner || planet.owner)) take(record);
  if (planet.station && opposed(planet.owner)) types.push(planet.station);
  return types.filter(Boolean);
}

// EvaluateTypeList(player, target, list): for each entry of the list, in order, whether something of that type or
// category stands at the target for the player's opponents.
export function typesPresent(galaxy, faction, planet, list) {
  const entries = weightedEntries(list);
  if (!planet) return entries.map(() => false);
  const present = opposingTypesAt(galaxy, faction, planet);
  return entries.map(entry => present.some(type => entryMatches(entry, type)));
}

export function heroAttachRefused(type, planCost) {
  const limit = limits.get(type);
  if (!limit) return false;
  return (limit.min > 0 && planCost < limit.min) || (limit.max > 0 && planCost > limit.max);
}
