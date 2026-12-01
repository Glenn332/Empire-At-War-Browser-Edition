import { strategicCategories, factionRelated } from './galacticforces.js';

// The entries of a weighted type list in the order the script gave them: { type } for a unit type, { category } for a
// category name such as "Fighter".
function weightedEntries(list) {
  if (!list) return [];
  if (list.__order) return list.__order;
  return [
    ...(list.__weighted || []).map(([type, weight]) => ({ type, weight })),
    ...(list.__kinds || []).map(([category, weight]) => ({ category, weight }))
  ];
}

const entryMatches = (entry, type) => (entry.type ? entry.type === type : strategicCategories(type).has(entry.category));

// What stands at a planet for the opponents of a player, by type: the fleets in orbit, the ships they carry, the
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
// category stands at the target for the opponents of the player.
export function typesPresent(galaxy, faction, planet, list) {
  const entries = weightedEntries(list);
  if (!planet) return entries.map(() => false);
  const present = opposingTypesAt(galaxy, faction, planet);
  return entries.map(entry => present.some(type => entryMatches(entry, type)));
}
