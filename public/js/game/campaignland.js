import { db, isLandBaseComponent } from '../gamedata.js';
import { markers } from './campaignbattle.js';
import { takeUnitName } from './unitnames.js';
import { tickGarrisons } from './landgarrison.js';
import { assignBaseLayout, layoutMarkerGroups } from './baselayoutdata.js';
import { rosterUnitIds } from './battleunits.js';

const normalize = s => s.toUpperCase().replace(/[\s_]+/g, ' ');
// Only a type that says it is victory relevant keeps a side in the battle; laid mines, for one, say nothing about it.
const relevant = type => type.bool('Victory_Relevant', false) || type.bool('Land_Victory_Relevant', false);

export function pathfinder(units, authoredHero = '') {
  const named = String(authoredHero).toUpperCase();
  const selected = units.find(
    u =>
      u.pathfinder ||
      (!!named &&
        (u.type.toUpperCase() === named ||
          db
            .type(u.type)
            ?.list('Company_Units')
            .some(n => n.toUpperCase() === named)))
  );
  if (selected) return selected;
  const isHero = type => type && (type.bool('Is_Named_Hero') || type.bool('Is_Generic_Hero'));
  const regulars = [];
  const heroes = [];
  for (const unit of units) {
    const type = db.type(unit.type);
    const hero = isHero(type) || type?.list('Company_Units').some(name => isHero(db.type(name)));
    (hero ? heroes : regulars).push(unit);
  }
  const preferred = db.constants.list('Preferred_Pathfinder_Types');
  for (const group of [regulars, heroes]) {
    for (const name of preferred) {
      const match = group.find(unit => unit.type.toUpperCase() === name.toUpperCase());
      if (match) return match;
    }
  }
  return regulars[0] || heroes[0];
}

function staysInTransport(t) {
  const stays = x => !!x && x.bool('Stay_In_Transport_During_Ground_Battle') && !x.str('Unique_Ground_Unit');
  const inner = t.list('Company_Units').map(n => db.type(n));
  return inner.length ? inner.every(stays) : stays(t);
}

export function remember(book, gid, squad) {
  const squads = squad ? squad.mates || [squad] : [];
  book.companies.set(gid, squads);
  takeUnitName(squads, book.names?.get(gid));
}

// A Battlefront company can arrive in several loads. Keep every load under
// its original galactic id so losses and survivors are settled together.
function rememberVehicles(book, gid, squad) {
  const previous = book.companies.get(gid);
  remember(book, gid, squad);
  if (previous) book.companies.set(gid, previous.concat(book.companies.get(gid)));
}

// The forces on the defending side: the planet's owner, and each ally with troops on the planet, who fights beside the
// owner with an own side of the battle.
export const defendingForces = campaign => [campaign.defender, ...(campaign.defender.allies || [])];

export function vehicleReserves(world, book, battle) {
  const shooter = world.shooter;
  const reinforce = world.reinforce.bind(world);
  const sending = new Set();

  function enqueue(record, side, type) {
    const vehicles = shooter.vehicleMembers(type);
    if (!vehicles.length) return null;
    (book.vehicleSizes ||= new Map()).set(record.gid, vehicles.length);
    const entry = { ...record, type, side, vehicles };
    book.waiting.push(entry);
    return entry;
  }

  async function deploy(entry, location, initial = false) {
    const { side, type, gid, vehicles } = entry;
    const count = Math.min(vehicles.length, shooter.vehicleRoom(side));
    if (!count || sending.has(side) || world.planetary?.cutOff(side)) return;
    const spot = world.nearestOpen(location.x, location.y);
    if (!spot) return;
    const drop = !initial && side === battle.attacker.side;
    if (drop && world.cantReinforce(side, type.name, spot.x, spot.y)) return;
    sending.add(side);
    book.pending++;
    const release = shooter.reserveVehicles(side, count);
    const vehicleMembers = vehicles.slice(0, count);
    try {
      const heading = location.heading || 0;
      const made = drop
        ? await reinforce(side, type.name, spot.x, spot.y, heading, null, { vehicleMembers })
        : await world.spawn(type.name, spot.x, spot.y, heading, side, null, null, vehicleMembers);
      if (!made) return;
      if (made.pending) book.transports.set(made, gid);
      else rememberVehicles(book, gid, made);
      vehicles.splice(0, count);
      const index = book.waiting.indexOf(entry);
      if (!vehicles.length && index >= 0) book.waiting.splice(index, 1);
    } finally {
      book.pending--;
      release();
      sending.delete(side);
    }
  }

  function nextDrop(side) {
    if (world.planetary?.surface || shooter.game.over || sending.has(side) || world.planetary?.cutOff(side)) return;
    if (world.beaten.has(world.team[side]) || world.reinforcementsOff?.has(world.factions[side].toUpperCase())) return;
    const entry = book.waiting.find(record => record.side === side && record.vehicles?.length);
    if (!entry || !shooter.vehicleRoom(side)) return;
    const location = shooter.points(side).find(point => side !== battle.attacker.side ||
      !world.cantReinforce(side, entry.type.name, point.x, point.y));
    if (location) return { entry, location };
  }

  function fill() {
    for (const { side } of [battle.attacker, ...defendingForces(battle)]) {
      const drop = nextDrop(side);
      if (drop) deploy(drop.entry, drop.location).catch(error => console.warn('Vehicle deployment failed', error));
    }
  }

  return { enqueue, deploy, fill, nextDrop };
}

// The names the galactic objects bring into the battle, by their record.
const recordNames = records => new Map(records.filter(record => record && record.unitName).map(record => [record.gid, record.unitName]));

export function structureMarkers(map, type) {
  const compatible = map.objects.filter(o =>
    o.type.list('Marker_For_Specific_Object_Type').some(n => n.toUpperCase() === type.name.toUpperCase())
  );
  if (compatible.length) return compatible;
  const groups = layoutMarkerGroups(map.objects.map(o => ({ ...o, x: o.pos[0], y: o.pos[1] })));
  return /^OUT_BASE$/i.test(type.str('Base_Position')) ? [...groups.outside, ...groups.inside] : [...groups.inside, ...groups.outside];
}

export function savedCompanyMarker(map, markerId) {
  const slot = map.objects.find(o => o.id === markerId && normalize(o.type.name) === 'DEFENDING FORCES POSITION');
  return slot ? { x: slot.pos[0], y: slot.pos[1], heading: (slot.rot[2] * Math.PI) / 180 - Math.PI / 2 } : null;
}

export async function placeLandInvasion(w, map, cb) {
  const a = cb.attacker,
    d = cb.defender;
  w.campaignAttacker = a.side;
  if (cb.orbital) w.planetaryDefender = d.side;
  if (cb.linked && !cb.linked.sandbox)
    return {
      companies: new Map(),
      structures: new Map(),
      replacements: new Map(),
      proxyStructures: new Set(),
      lostStructures: new Set(),
      transports: new Map(),
      waiting: [],
      pending: 0,
      absent: [],
      persistent: new Map(),
      anchors: {}
    };
  const defs = markers(map, 'Defending Forces Position'),
    defend = defs[0];
  // A side places its forces only where the map has its marker: a story map without a defenders' position (the
  // Empire's Kashyyyk) or without any start marker (Carida, where only the map's own units fight) leaves that side's
  // forces out of the battle, unharmed.
  const entries = markers(map, 'Attacker Entry Position');
  const d3 = (p, q) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 + ((p.z || 0) - (q.z || 0)) ** 2;
  let entry = defend ? [...entries].sort((p, q) => d3(p, defend) - d3(q, defend))[0] : entries[0];
  const book = {
    companies: new Map(),
    structures: new Map(),
    replacements: new Map(),
    proxyStructures: new Set(),
    lostStructures: new Set(),
    transports: new Map(),
    waiting: [],
    pending: 0,
    absent: [],
    planetType: db.type(cb.planetType),
    anchors: { ...(entry ? { [a.side]: entry } : {}), ...(defend ? { [d.side]: defend } : {}) },
    contained: new Map(),
    names: recordNames([...(a.units || []), ...defendingForces(cb).flatMap(force => force.units || []), ...(d.structures || [])])
  };
  book.persistent = new Map();
  book.records = [];
  const finishSite = w.finishSite.bind(w),
    positionKey = site => site.x + ':' + site.y;
  w.finishSite = async (site, type, side) => {
    const unit = await finishSite(site, type, side),
      pad = site.pad || site.mdu?.type;
    const held = book.persistent.get(positionKey(site));
    if (held?.unit && (held.unit.dead || held.site?.structure !== held.unit)) {
      book.persistent.delete(positionKey(site));
      book.records = book.records.filter(r => r !== held);
    }
    if (unit && !cb.linked?.sandbox && pad?.bool('Tactically_Built_Child_Object_Persists') && !book.persistent.has(positionKey(site)))
      book.persistent.set(positionKey(site), {
        unit,
        site,
        type: type.name,
        owner: cb.sides[side === a.side ? 0 : 1],
        position: [site.x, site.y, site.z]
      });
    return unit;
  };
  for (const saved of d.tacticalStructures || []) {
    const site = w.sites.find(s => s.pad && Math.abs(s.x - saved.position[0]) < 0.0001 && Math.abs(s.y - saved.position[1]) < 0.0001),
      type = db.type(saved.type),
      record = { type: saved.type, owner: saved.owner, position: saved.position.slice(), unit: null, site: site || null };
    book.records.push(record);
    if (!site || !type || book.persistent.has(positionKey(site))) continue;
    book.persistent.set(positionKey(site), record);
    record.unit = await w.finishSite(site, type, saved.owner === cb.sides[0] ? a.side : d.side);
  }
  const records = d.structures.flatMap(s => {
    const type = db.type(s.type);
    return type ? [{ ...s, type, owner: d.side }] : [];
  });
  const layout = assignBaseLayout(
    { owner: d.side, groundStructures: records, garrison: [] },
    map.objects.map(o => ({ ...o, x: o.pos[0], y: o.pos[1] })),
    false,
    true
  );
  const build = async slot => {
    const record = slot.record,
      additional = !!slot.additional,
      other = !additional && db.type(record.type.str('Place_Other_Type_At_Every_Specific_Marker_Position'));
    const type = other || slot.type,
      mark = slot.marker;
    const site = {
      base: true,
      side: d.side,
      point: null,
      pad: null,
      x: mark.pos[0],
      y: mark.pos[1],
      z: mark.pos[2],
      rot: mark.rot,
      scale: mark.scale || 1,
      options: [],
      structure: null,
      building: null
    };
    w.sites.push(site);
    const u = await w.finishSite(site, type, d.side);
    if (!additional && u) {
      const objects = book.structures.get(record.gid) || [];
      objects.push(u);
      takeUnitName(u, record.unitName);
      book.structures.set(record.gid, objects);
      if (other) {
        book.replacements.set(u, record.gid);
        book.proxyStructures.add(record.gid);
      }
    }
  };
  const slots = layout.buildings.filter(s => s.record);
  for (const s of slots.filter(s => !s.additional && s.record.type.str('Place_Other_Type_At_Every_Specific_Marker_Position')))
    await build(s);
  for (const s of slots.filter(s => !s.additional && !s.record.type.str('Place_Other_Type_At_Every_Specific_Marker_Position')))
    await build(s);
  for (const s of slots.filter(s => s.additional)) await build(s);
  for (const record of records) if (!book.structures.has(record.gid)) book.absent.push(record.gid);
  const vehicles = w.shooter?.conquest ? vehicleReserves(w, book, cb) : null;
  if (vehicles) book.vehicles = vehicles;
  const spawn = async (u, side, at) => {
    const entry = vehicles?.enqueue(u, side, db.type(u.type));
    if (entry) return vehicles.deploy(entry, at, true);
    const open = w.nearestOpen(at.x, at.y);
    if (!open) {
      book.absent.push(u.gid);
      return;
    }
    remember(book, u.gid, await w.spawn(u.type, open.x, open.y, at.heading || 0, side));
  };
  const shelters = (w.units || [])
    .filter(u => !u.dead && u.type.bool('Can_Contain_Heroes_During_Ground_Battle'))
    .sort((x, y) => (y.maxHealth || 0) - (x.maxHealth || 0));
  const stay = (r, t, side) => {
    const i = shelters.findIndex(u => u.side === side),
      home = i >= 0 ? shelters.splice(i, 1)[0] : null;
    if (home) {
      book.contained.set(r.gid, home);
      w.carryBonuses?.(t, home);
    } else {
      book.absent.push(r.gid);
      w.carryBonuses?.(t, null, [], side);
    }
  };
  const garrison = defendingForces(cb).flatMap(force => force.units.map(record => ({ record, side: force.side })));
  for (let i = 0; i < garrison.length; i++) {
    const { record: r, side } = garrison[i],
      t = db.type(r.type);
    if (!defend) {
      book.absent.push(r.gid);
      continue;
    }
    if (t && staysInTransport(t)) {
      stay(r, t, side);
      continue;
    }
    await spawn(r, side, savedCompanyMarker(map, r.markerId) || defs[i % defs.length]);
  }
  const preventer = w.units.find(
    u => !u.dead && u.side !== a.side && u.type.behaviors().has('DUMMY_GROUND_STRUCTURE') && u.type.num('Reinforcement_Prevention_Radius', 0) !== 0
  );
  if (preventer && entries.length) {
    const at = { x: preventer.x, y: preventer.y, z: preventer.z || 0 };
    entry = [...entries].sort((p, q) => d3(q, at) - d3(p, at))[0];
    book.anchors[a.side] = entry;
  }
  const landing = a.units.filter(u => {
    if (!entry) {
      book.absent.push(u.gid);
      return false;
    }
    const t = db.type(u.type);
    if (!t || !staysInTransport(t)) return true;
    stay(u, t, a.side);
    return false;
  });
  const leads = landing.filter(u => u.lead);
  const heroes = landing.filter(u => u.missionHero);
  const starting = new Set(
    heroes.length ? heroes : a.raid && leads.length ? leads : [pathfinder(leads.length ? leads : landing, cb.linked?.hero)]
  );
  for (const u of landing) {
    const type = db.type(u.type);
    if (!type) continue;
    if (starting.has(u)) await spawn(u, a.side, entry);
    else if (!vehicles?.enqueue(u, a.side, type)) {
      w.ready[a.side].push(type);
      book.waiting.push({ ...u, side: a.side, type });
    }
  }
  for (const p of w.points.filter(p => p.reinforce)) {
    const counted = w.units.filter(
      u =>
        !u.dead &&
        u.side >= 0 &&
        u.side < w.factions.length &&
        (u.captures || u.side === a.side) &&
        (u.x - p.x) ** 2 + (u.y - p.y) ** 2 + ((u.z || 0) - (p.z || 0)) ** 2 <= p.radius * p.radius
    );
    if (counted.length) {
      const owner = p.side >= 0 ? p.side : counted[0].side;
      p.side = counted.every(u => u.side === owner || w.ally(u.side, owner)) ? owner : -1;
    }
    w.showOwner(p);
  }
  if (cb.orbital) {
    book.trained = [];
    w.onCompanyTrained = (side, type) => {
      if (side !== d.side) return;
      const gid = 'local:' + book.trained.length;
      book.trained.push({ gid, type: type.name });
      if (vehicles?.enqueue({ gid }, side, type)) return true;
      book.waiting.push({ gid, type, side });
      return w.shooter?.trainCompany(gid, type, side);
    };
  }
  const reinforce = w.reinforce.bind(w);
  w.reinforce = async (side, name, x, y, heading, landed = null, opts = null) => {
    if (opts?.cargo && cb.orbital) {
      // The final shuttle may be handing its passengers over to the land map
      // when the fleet withdraws. Wait for the landing craft to be registered.
      book.pending++;
      try {
        return await reinforce(side, name, x, y, heading, landed, opts);
      } finally {
        book.pending--;
      }
    }
    if (landed || opts?.cargo || opts?.scripted) return reinforce(side, name, x, y, heading, landed, opts);
    if (w.planetary?.cutOff(side)) return null;
    const record = book.waiting.find(r => !r.vehicles && r.side === side && r.type.name.toUpperCase() === name.toUpperCase());
    if (record) book.waiting.splice(book.waiting.indexOf(record), 1);
    book.pending++;
    try {
      const made = await reinforce(side, name, x, y, heading);
      if (record) {
        if (!made && w.planetary?.cutOff(side)) book.waiting.push(record);
        else if (made && made.pending) {
          book.transports.set(made, record.gid);
        } else remember(book, record.gid, made);
      }
      return made;
    } finally {
      book.pending--;
    }
  };
  w.onTransportOut = (transport, squad) => {
    const id = book.transports.get(transport);
    if (id !== undefined) {
      if (transport.vehicleMembers) rememberVehicles(book, id, squad);
      else remember(book, id, squad);
      book.transports.delete(transport);
    }
  };
  w.garrisonPlanet = book.planetType;
  await tickGarrisons(w, true);
  return book;
}

export function restoreSheltered(w, book, cb, saved) {
  const types = new Map([...(cb.defender ? defendingForces(cb).flatMap(force => force.units || []) : []), ...(cb.attacker?.units || [])].map(r => [r.gid, db.type(r.type)])),
    was = book.contained || new Map(),
    now = new Map(saved.filter(([, home]) => home && !home.dead)),
    stale = new Set([...was].filter(([gid, home]) => now.get(gid) !== home).map(([, home]) => home));
  w.dropCarried?.(stale);
  for (const [gid, home] of now) {
    const t = types.get(gid);
    if (t && (was.get(gid) !== home || stale.has(home))) w.carryBonuses?.(t, home);
  }
  book.contained = now;
}

export function invasionStructureDeath(w, book, u) {
  const id = book.replacements.get(u);
  if (id !== undefined && !w.units.some(other => other !== u && !other.dead && other.type === u.type && w.ally(other.side, u.side)))
    book.lostStructures.add(id);
}

export function invasionWinner(w, book, cb) {
  // Spawn_Unit can still be loading the troops after their flag has run its first step.
  if (book.pending || w.garrisonBusy || w.spawnsPending) return null;
  // An object whose own script has not had its first step yet still counts: company spawners (a flag that is not
  // victory relevant and spawns the real company from its script) would otherwise lose the battle on its first step.
  const scriptStarting = entity => {
    const host = w.scriptHost;
    if (!host) return false;
    if (entity.scripted) return host.scriptStarting(entity);
    const type = entity.scriptType || entity.type;
    return !!type?.str?.('Lua_Script') && !host.inert.has(type);
  };
  // Land scripts attach to squads. A member can supply the script type but never gets its own instance.
  const present = side =>
    w.squads.some(
      squad =>
        squad.side === side &&
        !squad.native &&
        !squad.craft &&
        (squad.forming || squad.arriving || scriptStarting(squad) || squad.members.some(unit => !unit.dead && relevant(unit.type)))
    ) || w.transports.some(transport => transport.side === side && transport.stage === 'land' && !transport.craft.dead);
  if (!present(cb.attacker.side)) return cb.defender.side;
  if (!defendingForces(cb).some(force => present(force.side))) return cb.attacker.side;
  if (
    db.constants.bool('Land_Base_Destruction_Forces_Retreat') &&
    cb.defender.structures.length &&
    // A generator can be excluded from unit elimination and still be part of the base.
    !w.units.some(unit => !unit.dead && unit.side === cb.defender.side && isLandBaseComponent(unit.type))
  )
    return cb.attacker.side;
  return null;
}

export function consolidatedCompanies(records, companies, untouched = new Set(), side = undefined) {
  const groups = new Map(),
    spotted = new Map(),
    ids = [];
  for (const record of records) {
    const type = db.type(record.type);
    if (!type) continue;
    const nominal = Math.max(1, type.list('Company_Units').length);
    const squads = companies.get(record.gid) || [];
    const count = untouched.has(record.gid)
      ? nominal
      : squads.reduce(
          (n, q) => n + q.members.filter(u => (!u.dead || u.retreated) && !(side !== undefined && u.side !== side)).length,
          0
        );
    const spotter = db.type(type.str('Ignore_For_Reoptimization').trim());
    if (spotter) {
      const key = s => String(s).toUpperCase(),
        size = type.list('Company_Units').filter(n => key(n) !== key(spotter.name)).length,
        alive = untouched.has(record.gid)
          ? size
          : squads.reduce(
              (n, q) =>
                n +
                q.members.filter(u => (!u.dead || u.retreated) && !(side !== undefined && u.side !== side) && key(u.type?.name) !== key(spotter.name))
                  .length,
              0
            );
      if (!spotted.has(type)) spotted.set(type, { size, rows: [] });
      spotted.get(type).rows.push({ gid: record.gid, count: alive });
      continue;
    }
    if (!type.bool('Is_Homogeneous', true)) {
      if (count > 0) ids.push(record.gid);
      continue;
    }
    if (!groups.has(type)) groups.set(type, { nominal, count: 0, records: [] });
    const group = groups.get(type);
    group.count += count;
    group.records.push(record);
  }
  const threshold = db.constants.num('Transport_Refill_Threshold', 0.5);
  for (const { size, rows } of spotted.values()) {
    const list = rows.slice().reverse();
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length && list[i].count >= 1 && list[i].count < size; ) {
        if (list[j].count > 0 && list[j].count < size) {
          list[i].count++;
          list[j].count--;
        } else j++;
      }
    for (const r of list) if (r.count > 0 && size > 0 && r.count / size >= threshold) ids.push(r.gid);
  }
  for (const group of groups.values()) {
    let left = group.count;
    for (const record of group.records) {
      const count = Math.min(group.nominal, left);
      left -= count;
      if (count > 0 && count / group.nominal >= threshold) ids.push(record.gid);
    }
  }
  return ids;
}

function survivingRecruits(book, companies, side, untouched, pools) {
  const survivors = new Set(consolidatedCompanies(book.trained, companies, untouched, side));
  return book.trained.filter(record => {
    const pool = pools?.get(record.gid);
    return pool ? pool.lives > 0 : survivors.has(record.gid);
  }).map(record => record.type);
}

export function landInvasionResult(w, book, cb, winnerSide) {
  const untouched = new Set(book.absent);
  const companies = new Map(book.companies);
  // Only the members still waiting or on surviving transports are protected.
  // An earlier load of the same company may already have taken casualties.
  const held = new Map();
  function preserve(gid, vehicles, side) {
    if (!vehicles) return untouched.add(gid);
    const members = vehicles.map(type => ({ type, side }));
    companies.set(gid, [...(companies.get(gid) || []), { members }]);
    held.set(gid, (held.get(gid) || 0) + members.length);
  }
  for (const record of book.waiting) preserve(record.gid, record.vehicles, record.side);
  for (const [transport, gid] of book.transports)
    if (transport.recalled || (transport.stage === 'land' && !transport.craft.dead))
      preserve(gid, transport.vehicleMembers, transport.side);
  for (const [gid, count] of held) {
    if (!book.companies.has(gid) && count >= (book.vehicleSizes?.get(gid) || 1)) untouched.add(gid);
  }
  for (const [id, home] of book.contained || []) if (!home.dead) untouched.add(id);
  // Keep undeployed companies out of casualty consolidation with landed companies of the same type.
  const reserves = new Set();
  if (cb.orbital) {
    for (const record of cb.attacker.units) {
      if (untouched.has(record.gid) && !book.companies.has(record.gid)) reserves.add(record.gid);
    }
    for (const [transport, id] of book.transports) if (transport.recalled && !transport.vehicleMembers) reserves.add(id);
  }
  const deployed = reserves.size ? cb.attacker.units.filter(record => !reserves.has(record.gid)) : cb.attacker.units;
  const ids = [
    ...reserves,
    ...consolidatedCompanies(deployed, companies, untouched, cb.attacker.side),
    ...defendingForces(cb).flatMap(force => consolidatedCompanies(force.units, companies, untouched, force.side))
  ];
  for (const id of book.absent) if (id.startsWith('s:')) ids.push(id);
  for (const [id, objects] of book.structures)
    if (
      book.proxyStructures.has(id)
        ? !book.lostStructures.has(id)
        : objects.some(u => !u.dead && (u.side === undefined || u.side === cb.defender.side))
    )
      ids.push(id);
  return {
    mode: 'land',
    planet: cb.planet,
    sides: cb.sides,
    winner: winnerSide === cb.attacker.side ? 'attacker' : 'defender',
    alive: ids.filter(
      id =>
        !book.companies.get(id)?.some(q => w.parentModeDeaths?.has(q)) &&
        !book.structures.get(id)?.some(u => w.parentModeDeaths?.has(u.squad || u))
    ),
    participants: cb.attacker.units.map(u => u.gid),
    ...(cb.orbital ? { reserves: [...reserves] } : {}),
    ...(book.trained?.length ? { trained: survivingRecruits(book, companies, cb.defender.side, untouched, w.shooter?.conquest?.pools) } : {}),
    unitIds: rosterUnitIds(cb),
    tacticalStructures: [...new Set([...(book.records || []), ...(book.persistent?.values() || [])])]
      .filter(p => !p.unit || (!p.unit.dead && p.site?.structure === p.unit))
      .map(({ type, owner, position }) => ({ type, owner, position: position.slice() }))
  };
}
