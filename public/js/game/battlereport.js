// Who fought in a space battle of a conquest and who was lost, for the galaxy scripts of mods (On_Battle_Decided).
// Taken before the losses leave their fleets.
import { shipOwner } from './galacticowner.js';

const entry = (record, owner, lost) => ({ type: record.type, owner, lost });

// The ships and squadrons of a battle that was fought; `gidOf(unit, fleetIndex, unitIndex)` is undefined for one that was not in it.
export function foughtBattle(galaxy, result, gidOf) {
  const alive = new Set(result.alive),
    report = [];
  galaxy.fleets.forEach((fleet, fleetIndex) => {
    if (fleet.planet !== result.planet || fleet.leg || !result.sides?.includes(fleet.owner)) return;
    fleet.units.forEach((record, unitIndex) => {
      const gid = gidOf(record, fleetIndex, unitIndex),
        owner = shipOwner(record, fleet);
      if (gid !== undefined && result.sides.includes(owner)) report.push(entry(record, owner, !alive.has(gid)));
    });
  });
  return report;
}

// The same for a battle that was resolved without being fought.
export const resolvedBattle = (sides, result) =>
  sides.flatMap((roster, side) => roster.filter(row => row.record && !row.station).map(row => entry(row.record, row.owner, !result.sides[side].alive.has(row))));
