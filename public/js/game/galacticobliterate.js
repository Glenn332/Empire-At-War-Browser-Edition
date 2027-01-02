import { retreatGround, retreatOrbit } from './fleetretreat.js';
import { changeController } from './galacticpolitics.js';

const key = s => String(s || '').toUpperCase();

export function obliterate(game, planet, owner) {
  const g = game.galaxy,
    same = faction => key(faction) === key(owner),
    kill = (list, fleetOwner) => list.slice().filter(unit => {
      if (!same(unit.owner ?? fleetOwner) || unit.dead) return !unit.dead;
      game.story?.despawn?.(unit);
      unit.dead = true;
      return false;
    });
  if (planet.station && same(planet.stationOwner || planet.owner)) {
    planet.orbitalStructures = kill(planet.orbitalStructures);
    if ((planet.spaceLevel || 0) > 0) game.story?.stationChanged?.(planet, planet.station, null, null);
    planet.station = null;
    planet.spaceLevel = 0;
    planet.stationOwner = null;
  }
  if (same(planet.groundBaseOwner ?? planet.owner)) planet.groundStructures = kill(planet.groundStructures);
  for (const fleet of [...g.fleets])
    if (fleet.planet === planet.index && !fleet.leg && same(fleet.owner)) fleet.units = kill(fleet.units, fleet.owner);
  g.fleets = g.fleets.filter(fleet => fleet.units.length);
  planet.garrison = kill(planet.garrison);
}

export function planetFactionChange(game, planet, faction) {
  if (key(planet.owner) === key(faction)) return planet.owner;
  for (const structure of [...planet.groundStructures, ...planet.orbitalStructures]) {
    game.story?.despawn?.(structure);
    structure.dead = true;
  }
  planet.groundStructures = [];
  planet.orbitalStructures = [];
  if (planet.station && (planet.spaceLevel || 0) > 0) game.story?.stationChanged?.(planet, planet.station, null, null);
  planet.station = null;
  planet.spaceLevel = 0;
  planet.stationOwner = null;
  // An outgoing player evacuates. On other worlds only the incoming faction keeps its forces.
  if (game.isHuman ? game.isHuman(planet.owner) : game.me && key(planet.owner) === key(game.me)) {
    retreatOrbit(game.galaxy, planet.index, planet.owner);
    retreatGround(game, planet, planet.owner, true);
  } else {
    const owners = new Set(planet.garrison.map(unit => unit.owner));
    for (const fleet of game.galaxy.fleets) if (!fleet.leg && fleet.planet === planet.index) owners.add(fleet.owner);
    for (const owner of owners) if (key(owner) !== key(faction)) obliterate(game, planet, owner);
  }
  return changeController(planet, faction, game.galaxy);
}
