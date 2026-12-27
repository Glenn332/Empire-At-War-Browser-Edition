import { abilityLocked } from './blackmarket.js';
import { powerSwitchedOff } from './battlepowers.js';

// Whether the button of an ability is grey for the selected units because their side does not have it: it was not bought
// on the Black Market (which is only done on the galaxy map, and not asked for in skirmish), or a story switched it off.
// The same in space and on land.
export function abilityWithheld(world, def, units) {
  if (!units.length) return false;
  if (def.mustBuy && abilityLocked(world.campaign, def, world.marketOf(units[0]))) return true;
  if (!world.powerOverrides) return false;
  return units.every(unit => powerSwitchedOff(world, unit.player?.factionName ?? world.factions?.[unit.side], unit.type, def));
}
