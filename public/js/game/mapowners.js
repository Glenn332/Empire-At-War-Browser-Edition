import { expansion } from '../edition.js';

export const playable = faction => /^(yes|true)$/i.test(faction.str('Is_Playable'));

// How a space skirmish starts on a map. Each map of Forces of Corruption says so itself: at the numbered team markers,
// or, when that setting is off or missing, with the stations and ships the map gives to each faction. The first game
// only knows the second way. A generated map has no setting and always uses markers.
export const startsByOwner = (map, setup) =>
  (!expansion() || map.teamStarts === false) && !setup.attract && !setup.campaign && !setup.linkedTactical && !setup.instant;

// The players an object belonging to this faction can go to (the first one gets it), or null when it is left out:
// the side is not in the battle. Decoration always stays.
export function playersForOwner(faction, type, players) {
  const found = faction ? players.filter(p => p.id >= 0 && p.factionName?.toUpperCase() === faction.name.toUpperCase()) : [];
  if (!faction || found.length || faction.bool('Is_Neutral')) return found;
  const joins = !playable(faction) && faction.bool('Create_Player_In_Multiplayer_Games');
  return joins || (type.bool('Is_Decoration') && !type.bool('Is_Discardable')) ? found : null;
}
