// Ships captured in a battle of a conquest (shipcontrol.js) join their new owners at that planet, with their damage.
import { db } from '../gamedata.js';
import { placeStartingForce } from './galaxy.js';
import { checkedDamage } from './shiprecords.js';

const NAME_LIMIT = 60;
const same = (a, b) => String(a || '').toUpperCase() === String(b || '').toUpperCase();

export function joinCaptured(galaxy, planet, result, rules) {
  for (const { type: name, owner, kept, unitName } of result.captured || []) {
    const type = db.type(name),
      player = galaxy.players.find(candidate => same(candidate.faction, owner)),
      record = type && player && placeStartingForce(planet, player.faction, type, galaxy.fleets);
    if (!record) continue;
    if (unitName) record.unitName = unitName;
    if (kept && rules?.lastingDamage) record.kept = { hull: kept.hull, points: kept.points.slice() };
  }
}

// In multiplayer the result comes from a player: only types that were in the battle, no more of them than there were, for
// one of its sides.
export function checkedCaptured(list, roster, sides) {
  const left = new Map();
  for (const { type } of roster.values()) if (type) left.set(type.name, (left.get(type.name) || 0) + 1);
  return (Array.isArray(list) ? list : []).flatMap(ship => {
    const owner = sides.find(side => same(side, ship?.owner)),
      kept = checkedDamage(ship?.kept);
    if (!owner || !(left.get(ship.type) > 0)) return [];
    left.set(ship.type, left.get(ship.type) - 1);
    return [{ type: ship.type, owner, ...(kept ? { kept } : {}), ...(typeof ship.unitName === 'string' ? { unitName: ship.unitName.slice(0, NAME_LIMIT) } : {}) }];
  });
}
