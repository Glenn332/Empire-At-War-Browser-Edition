import { orderMove, retreatFleet } from './fleets.js';
import { enteredOrbit } from './galaxy.js';
import { db } from '../gamedata.js';
import { strategicStealth } from './galacticfog.js';
const key = s => String(s || '').toUpperCase();
export function retreatOrbit(galaxy, planetIndex, owner) {
  const destination = retreatDestination(galaxy, galaxy.planets[planetIndex], owner);
  for (const fleet of galaxy.fleets)
    if (fleet.planet === planetIndex && !fleet.leg && key(fleet.owner) === key(owner)) retreatFleet(galaxy, fleet, destination.index);
}

export function retreatGround(game, planet, owner, forced = false) {
  const units = [];
  for (const unit of planet.garrison) {
    if (unit.dead || unit.owner !== owner) continue;
    const transport = db.type(unit.type.list('Company_Transport_Unit')[0]);
    if (!transport) continue;
    unit.carries = unit.type;
    unit.type = transport;
    units.push(unit);
  }
  if (!units.length) return false;
  planet.garrison = planet.garrison.filter(unit => !units.includes(unit));
  const galaxy = game.galaxy;
  const fleet = { owner, planet: planet.index, units, path: [], dest: -1, leg: null, pos: null };
  galaxy.fleets.push(fleet);
  enteredOrbit(planet, owner, units);
  const destination = retreatDestination(galaxy, planet, owner, true, forced);
  if (destination !== planet) orderMove(galaxy, fleet, destination.index, null, 0, { free: true });
  return true;
}

export function retreatDestination(g, from, owner, land = false, forced = false) {
  const same = n => key(n) === key(owner);
  const spaceOwner = q => {
    if (q.station) return q.stationOwner || q.owner;
    const fleets = g.fleets.filter(f => f.planet === q.index && !f.leg && f.units.some(u => !u.dead));
    return (fleets.find(f => f.units.some(u => !u.dead && !strategicStealth(u, f.owner))) || fleets[0])?.owner;
  };
  const tiers = [
    q => same(spaceOwner(q)),
    q => same(q.groundBaseOwner ?? (q.garrison.length || q.groundStructures.length ? q.owner : null)) || same(q.stationOwner),
    q => !q.owner || db.faction(q.politicalOwner ?? q.owner)?.bool('Is_Neutral'),
    () => true
  ];
  const order = land && forced ? [1, 0, 2, 3] : [0, 1, 2, 3];
  for (const i of order) {
    let dest = null,
      best = Infinity;
    for (const q of g.planets) {
      if (q.destroyed || q.background || !q.owner || (q === from && (!land || i === 3)) || !tiers[i](q)) continue;
      const d = q.pos.reduce((n, v, j) => n + (v - from.pos[j]) ** 2, 0);
      if (d < best) {
        best = d;
        dest = q;
      }
    }
    if (dest) return dest;
  }
  return from;
}
