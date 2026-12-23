import { db } from '../gamedata.js';
import { forceKind, enteredOrbit } from './galaxy.js';
import { ownerCorruption } from './galacticbounty.js';
import { changeController, surfaceReachable } from './galacticpolitics.js';
import { retreatDestination } from './fleetretreat.js';
import { orderMove } from './fleets.js';
import { unitNameField } from './unitnames.js';
import { hidden, allied, hostileTo } from './galacticrelation.js';
import { battleGid } from './battleunits.js';
import { dropForeignUpgrades } from './planetabilities.js';

export const carriedCompany = u => u.carries || (forceKind(u.type) === 'company' ? u.type : null);
export const companyTransport = type => type && db.type(type.list('Company_Transport_Unit')[0]);
export const tacticalTransportType = record =>
  forceKind(record.type) === 'company' ? companyTransport(carriedCompany(record)) || record.type : record.type;
export function companySpaceForm(company) {
  for (const n of company?.list('Company_Units') || []) {
    const unique = db.type(db.type(n)?.str('Unique_Space_Unit') || '');
    if (unique) return unique;
  }
  return null;
}
export const spaceBattleType = record => {
  const company = carriedCompany(record);
  return (company && companySpaceForm(company)) || tacticalTransportType(record);
};
const hostile = (owner, other) => !!other && hostileTo(owner, other);
const restrictions = new WeakMap(),
  masks = new WeakMap();
let landListener = null;
export function onLanded(fn) {
  landListener = fn;
  return () => {
    if (landListener === fn) landListener = null;
  };
}
export function landedOnSurface(g, pl, u) {
  landListener?.(g, pl, u);
}

export function planetAllowsCompany(pl, type) {
  let r = restrictions.get(pl.type);
  if (!r) {
    r = {
      names: new Set(pl.type.list('Planet_Restricted_Unit_Types').map(n => n.toUpperCase())),
      categories: new Set(pl.type.list('Planet_Restricted_Unit_Categories').map(n => n.toUpperCase()))
    };
    restrictions.set(pl.type, r);
  }
  if (!r.names.size && !r.categories.size) return true;
  let m = masks.get(type);
  if (!m) {
    m = { name: type.name.toUpperCase(), cats: type.list('CategoryMask').map(n => n.toUpperCase()) };
    masks.set(type, m);
  }
  return !r.names.has(m.name) && !m.cats.some(n => r.categories.has(n));
}

export function embarkGround(g, p, owner, { records = null, fleet = null, slot, fresh = false } = {}) {
  const pl = g.planets[p];
  if (!pl) return null;
  if (slot !== undefined && (!Number.isInteger(slot) || slot < 0 || slot > 2)) return null;
  if (fleet && (!g.fleets.includes(fleet) || fleet.planet !== p || fleet.owner !== owner || fleet.leg)) return null;
  const selected = records === null ? null : new Set(records);
  const troops = pl.garrison.filter(
    u => !u.dead && u.owner === owner && (!selected || selected.has(u)) && companyTransport(carriedCompany(u))
  );
  if (!troops.length) return null;
  fleet ||= !fresh && g.fleets.find(f => f.planet === p && f.owner === owner && !f.leg && (slot === undefined || (f.slot ?? 0) === slot));
  if (!fleet) {
    fleet = { owner, units: [], planet: p, pos: null, path: [], dest: -1, leg: null };
    if (slot !== undefined) fleet.slot = slot;
    g.fleets.push(fleet);
    enteredOrbit(pl, owner, []);
  }
  for (const u of troops) {
    u.carries = carriedCompany(u);
    u.type = companyTransport(u.carries);
    fleet.units.push(u);
  }
  const moved = new Set(troops);
  pl.garrison = pl.garrison.filter(u => !moved.has(u));
  return fleet;
}

export function raiseGround(g, pl, owner) {
  const units = pl.garrison.filter(u => !u.dead && u.owner === owner && companyTransport(carriedCompany(u)));
  if (!units.length) return null;
  for (const u of units) {
    u.carries = carriedCompany(u);
    u.type = companyTransport(u.carries);
  }
  const moved = new Set(units);
  pl.garrison = pl.garrison.filter(u => !moved.has(u));
  const fleet = { owner, units, planet: pl.index, pos: null, path: [], dest: -1, leg: null };
  g.fleets.push(fleet);
  enteredOrbit(pl, owner, units);
  return fleet;
}

// story: the landing a story's INVADE_PLANET orders. It goes ahead on a planet the story closed to invasion and past
// enemies in orbit, as a raid does (Bespin in the Zann campaign is closed until Tyber Zann and Urai Fen are both in
// orbit, and then invaded for you, even with an Imperial shuttle waiting there)
export function canLand(g, fleet, p, { raid = false, story = false } = {}) {
  const pl = g.planets[p];
  return (
    !!pl &&
    !pl.background &&
    (allied(fleet.owner, pl.owner) || story || pl.invasionEnabled !== false) &&
    surfaceReachable(pl) &&
    fleet.planet === p &&
    !fleet.leg &&
    fleet.units.some(u => carriedCompany(u) && planetAllowsCompany(pl, carriedCompany(u))) &&
    (raid ||
      story ||
      hidden(fleet) ||
      (!(pl.station && hostile(fleet.owner, pl.stationOwner || pl.owner)) &&
        !g.fleets.some(f => f !== fleet && f.planet === p && !f.leg && f.units.length && !hidden(f) && hostile(fleet.owner, f.owner))))
  );
}

// Lands on the fleet owner's own planet or an ally's. The troops stay their owner's and share the planet's room with
// the troops already there.
export function landFriendly(g, fleet, p, { records = null, raid = false } = {}) {
  const pl = g.planets[p];
  if (!canLand(g, fleet, p, { raid }) || !allied(fleet.owner, pl.owner)) return false;
  const selected = records === null ? null : new Set(records);
  let room = Math.max(0, db.constants.num('Max_Ground_Forces_On_Planet', 10) - pl.garrison.length),
    landed = false;
  fleet.units = fleet.units.filter(u => {
    const type = carriedCompany(u);
    if (u.dead || (selected && !selected.has(u)) || !type || !planetAllowsCompany(pl, type) || room <= 0) return true;
    u.type = type;
    u.carries = null;
    u.owner = fleet.owner;
    pl.garrison.push(u);
    landedOnSurface(g, pl, u);
    room--;
    landed = true;
    return false;
  });
  g.fleets = g.fleets.filter(f => f.units.length);
  return landed;
}

export function invasionForces(g, p, attacker) {
  return g.fleets.flatMap((f, fi) =>
    f.planet === p && !f.leg && f.owner === attacker
      ? f.units.flatMap((u, ui) => {
          const type = carriedCompany(u);
          return type && planetAllowsCompany(g.planets[p], type)
            ? [{ gid: fi + ':' + ui, ...(u.nid ? { nid: u.nid } : {}), type: type.name, ...(u.pathfinder ? { pathfinder: true } : {}), ...unitNameField(u) }]
            : [];
        })
      : []
  );
}

// gids: the battle's units with the ids it knew them by (battleUnits); without it the result's ids are places in the
// fleet and planet lists as they stand now.
export function applyInvasionResult(g, r, gids = null) {
  const pl = g.planets[r.planet];
  if (!pl || !r.sides || !Array.isArray(r.participants)) return;
  const [attacker, defender] = r.sides,
    alive = new Set(r.alive),
    involved = new Set(r.participants),
    reserves = new Set(r.reserves),
    blockaded = r.orbitWinner === 'defender';
  for (const f of g.fleets) for (const u of f.units) delete u.raiding;
  const won = r.winner === 'attacker',
    landed = [];
  g.fleets.forEach((f, fi) => {
    if (f.planet !== r.planet || f.leg || f.owner !== attacker) return;
    f.units = f.units.filter((u, ui) => {
      const id = battleGid(gids, u, fi + ':' + ui);
      if (!involved.has(id) || reserves.has(id)) return true;
      if (!alive.has(id)) {
        u.dead = true;
        return false;
      }
      if (won) {
        u.type = carriedCompany(u);
        u.carries = null;
        u.owner = attacker;
        landed.push(u);
        return false;
      }
      return true;
    });
  });
  g.fleets = g.fleets.filter(f => f.units.length);
  // a defending unit that was not in the battle (no id) is not lost with it, nor are an ally's troops when the battle
  // was resolved without them
  const retain = (u, id) => {
    const fought = u.owner === defender || (!!gids && u.owner !== attacker),
      keep = won ? u.owner === attacker : !fought || id === undefined || alive.has(id);
    if (!keep) u.dead = true;
    return keep;
  };
  const garrisonIds = new Map(pl.garrison.map((u, i) => [u, battleGid(gids, u, 'g:' + i)]));
  const evacuees = won
    ? pl.garrison.filter(u => u.owner === defender && !u.dead && alive.has(garrisonIds.get(u)) && companyTransport(u.type))
    : [];
  pl.garrison = pl.garrison.filter(u => !evacuees.includes(u));
  if (evacuees.length) {
    for (const u of evacuees) {
      u.carries = u.type;
      u.type = companyTransport(u.type);
    }
    const fleet = { owner: defender, planet: r.planet, units: evacuees, path: [], dest: -1, leg: null, pos: null };
    g.fleets.push(fleet);
    enteredOrbit(pl, defender, evacuees);
    const dest = retreatDestination(g, pl, defender, true, false);
    if (dest && dest !== pl) orderMove(g, fleet, dest.index, null, 0, { free: true });
  }
  pl.garrison = pl.garrison.filter(u => retain(u, garrisonIds.get(u)));
  pl.groundStructures = pl.groundStructures.filter((u, i) => retain(u, battleGid(gids, u, 's:' + i)));
  if (won) {
    const oldOwner = pl.owner;
    if (blockaded && pl.station) pl.stationOwner ||= oldOwner;
    changeController(pl, attacker, g);
    ownerCorruption(pl, oldOwner, attacker, g);
    const capacity = db.constants.num('Max_Ground_Forces_On_Planet', 10);
    for (const u of landed) {
      if (blockaded || pl.garrison.length < capacity) {
        pl.garrison.push(u);
        landedOnSurface(g, pl, u);
      } else {
        let fleet = g.fleets.find(f => f.planet === r.planet && !f.leg && f.owner === attacker);
        if (!fleet) {
          fleet = { owner: attacker, units: [], planet: r.planet, pos: null, path: [], dest: -1, leg: null };
          g.fleets.push(fleet);
        }
        u.carries = u.type;
        u.type = companyTransport(u.type) || u.type;
        fleet.units.push(u);
        enteredOrbit(pl, attacker, [u]);
      }
    }
    if (!blockaded) {
      if (pl.station && (pl.stationOwner || oldOwner) !== attacker) {
        pl.station = null;
        pl.spaceLevel = 0;
        pl.stationOwner = null;
      }
      pl.orbitalStructures = pl.orbitalStructures.filter(record => {
        if (record.owner === attacker) return true;
        record.dead = true;
        return false;
      });
    }
  }
  if (!won && r.orbitWinner && r.trained) {
    const capacity = db.constants.num('Max_Ground_Forces_On_Planet', 10);
    for (const name of r.trained) {
      if (pl.garrison.length >= capacity) break;
      const type = db.type(name);
      if (type) pl.garrison.push({ type, owner: defender });
    }
  }
  if (Array.isArray(r.tacticalStructures))
    pl.tacticalStructures = r.tacticalStructures.flatMap(u => {
      const type = db.type(u.type);
      return type ? [{ ...u, type, position: u.position.slice() }] : [];
    });
  pl.tacticalStructures = (pl.tacticalStructures || []).filter(u => u.owner === pl.owner);
  dropForeignUpgrades(pl);
}
