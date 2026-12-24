// A battle's roster names each galactic unit by where it stood when the battle began: 'fleet:unit' in the fleet list,
// 'g:i', 's:i' and 'o:i' in the planet's garrison, ground structure and orbital structure lists. Those places move
// before the result comes back: in multiplayer the other players go on merging and splitting fleets while the battle
// is fought, and a single-player galaxy is rebuilt from its save, which merges the fleets that share an orbit. So each
// roster entry also carries the unit's id, and the result is applied to the units it names by id. Units that were not
// in the roster never fought and keep whatever the result says.

// [gid, unit id] for every unit in a battle's roster that has an id.
export function rosterUnitIds(campaign) {
  const ids = [];
  const add = list => {
    for (const entry of Array.isArray(list) ? list : [])
      if (entry && typeof entry.gid === 'string' && Number.isInteger(entry.nid) && entry.nid > 0) ids.push([entry.gid, entry.nid]);
  };
  add(campaign?.attacker?.units);
  add(campaign?.defender?.units);
  for (const ally of campaign?.defender?.allies || []) add(ally.units);
  add(campaign?.defender?.structures);
  add(campaign?.defender?.orbital);
  return ids;
}

// The galaxy's units that a result's roster names, each with the gid the battle knew it by; null for a result that
// names units only by place (auto resolve, a landing on an undefended planet, a result from before unit ids).
export function battleUnits(galaxy, unitIds) {
  if (!Array.isArray(unitIds) || !unitIds.length) return null;
  const byId = new Map();
  for (const fleet of galaxy.fleets) for (const unit of fleet.units) if (unit.nid) byId.set(unit.nid, unit);
  for (const planet of galaxy.planets)
    for (const list of [planet.garrison, planet.groundStructures, planet.orbitalStructures]) for (const unit of list || []) if (unit.nid) byId.set(unit.nid, unit);
  const gids = new Map();
  for (const [gid, nid] of unitIds) {
    const unit = byId.get(nid);
    if (unit) gids.set(unit, gid);
  }
  return gids;
}

// How a result knows `unit`: its roster gid, its place now when the result names units only by place, or undefined
// for a unit that was not in the battle.
export const battleGid = (gids, unit, place) => (gids ? gids.get(unit) : place);
