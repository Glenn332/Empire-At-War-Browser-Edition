// A galactic object given to another faction by a story reward (CHANGE_OWNER) or a script (Change_Owner) changes owner
// where it is, as in the original game: a ship keeps its place in its fleet, so a fleet can hold ships of another
// owner, and a ground unit or structure stays on its planet. The fleet itself keeps its owner.
const key = name => String(name || '').toUpperCase();

export function fleetOf(galaxy, record) {
  return galaxy.fleets.find(fleet => fleet.units.includes(record)) || null;
}

export function changeGalacticOwner(game, record, faction) {
  const fleet = fleetOf(game.galaxy, record);
  if (fleet && key(fleet.owner) === key(faction)) delete record.owner;
  else record.owner = faction;
  game.ai?.invalidate?.();
  return fleet;
}

// The owner of a ship in a fleet: its own when a script gave it one, else the fleet's.
export const shipOwner = (ship, fleet) => ship.owner || fleet.owner;
