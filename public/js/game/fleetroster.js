// What a faction of the game that runs can field in space, for a script that has no list of its own for that game.
import { db } from '../gamedata.js';
import { unitTypeOf } from './hangar.js';
import { buildCost, buildListFor, isSquadronType, sizeClass } from './sim.js';
import { basesOf, craftType, shipType } from './spacefleet.js';

const KINDS = { FIGHTER: 'Fighter', BOMBER: 'Bomber', CORVETTE: 'Corvette', FRIGATE: 'Frigate', CAPITAL: 'Capital', SUPER: 'Super' };

const titleOf = item => db.t(item.str('Text_ID')) || item.name.replace(/_/g, ' ');
const isOf = (type, faction) => type.list('Affiliation').some(name => name.toUpperCase() === faction);
const isHero = type => type.bool('Is_Named_Hero') || type.categories().has('SPACEHERO') || type.categories().has('HERO');

function kindOf(type) {
  if (isHero(type) || isHero(unitTypeOf(type)) || !(craftType(type) || shipType(type))) return undefined;
  return KINDS[sizeClass(unitTypeOf(type))];
}

const cheapestFirst = (one, other) => one.Cost - other.Cost || (one.Type < other.Type ? -1 : 1);

// One row for each ship and craft among the types; squadrons of the same craft count once.
function rowsOf(types, faction) {
  const rows = new Map();
  for (const type of types) {
    const kind = kindOf(type),
      craft = unitTypeOf(type);
    if (kind && !rows.has(craft)) rows.set(craft, { Type: type.name, Name: titleOf(type), Kind: kind, Cost: buildCost(type, faction) || 0 });
  }
  return [...rows.values()].sort(cheapestFirst);
}

const isCraft = ({ Kind: kind }) => kind === KINDS.FIGHTER || kind === KINDS.BOMBER;

// All that the space stations of the faction build at any level, and its highest station. The fighters of many a game only
// come with carriers and are built nowhere: then every squadron of the faction counts.
export function rosterOf(player) {
  const faction = player.factionName.toUpperCase(),
    stations = basesOf(),
    rows = rowsOf(new Set(stations.flatMap(station => buildListFor(station, faction))), faction);
  if (!rows.some(isCraft)) rows.push(...rowsOf([...db.types.values()].filter(type => isSquadronType(type) && isOf(type, faction)), faction));
  const [highest] = stations.filter(station => isOf(station, faction) && station.has('Space_Model_Name')).sort((one, other) => other.num('Base_Level', 0) - one.num('Base_Level', 0));
  if (highest) rows.push({ Type: highest.name, Name: titleOf(highest), Kind: 'Station', Cost: 0 });
  return { Faction: titleOf(player.faction), Builds: rows };
}
