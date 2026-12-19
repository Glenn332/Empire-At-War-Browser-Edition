import { eraTech } from './battleera.js';
import { db, spawnList } from '../gamedata.js';
import { planetAllowsCompany } from './invasion.js';
import { simRandom } from './simrandom.js';
import * as THREE from '../../vendor/three/build/three.module.js';

const spawners = new Map();
export const isSpawner = t => {
  let v = spawners.get(t);
  if (v === undefined) spawners.set(t, (v = /\bSPAWN_SQUADRON\b/i.test(t.str('LandBehavior') + ' ' + t.str('Behavior'))));
  return v;
};
// Only objects placed by the map have this setting. A later Set_Garrison_Spawn
// call can still enable or disable replacements during the mission.
export function applyMapGarrison(unit, placement) {
  if (placement.garrisonSpawn !== undefined && isSpawner(unit.type)) unit.noGarrison = !placement.garrisonSpawn;
}

const alive = group => group.some(q => q.forming || q.arriving || q.members.some(u => !u.dead));

export function sideTech(world, side, unitEra = null) {
  const era = unitEra ?? world.battleEra;
  if (era != null) return eraTech(era);
  let level = world.campaignTech?.[side] ?? 1;
  for (const name of world.owned[side] || []) {
    if (db.type(name)?.bool('Tactical_Build_Increments_Tech_Level')) level++;
  }
  return level;
}

function attach(w, u, load) {
  if (!(u.side >= 0 && u.side < w.factions.length)) return null;
  const list = spawnList(u.type, sideTech(w, u.side, u.squad?.unitEra)).filter(
    e => e.start > 0 && (!w.garrisonPlanet || planetAllowsCompany({ type: w.garrisonPlanet }, e.type))
  );
  const g = {
    entries: list.map(e => ({ type: e.type, start: e.start, remaining: e.remaining, out: [] })),
    timer: w.time,
    busy: false,
    load: load && w.campaign && u.type.bool('Spawn_Garrison_On_Load')
  };
  w.garrisons.set(u, g);
  return g;
}

export function adoptGarrisons(w) {
  for (const u of w.units) if (!u.dead && !u.inside && isSpawner(u.type) && !w.garrisons.has(u)) attach(w, u, false);
}

function exitPoint(w, u) {
  const names = u.type
      .list('Spawned_Squadron_Location_Bones')
      .flatMap(n => n.split(/[\s,]+/))
      .filter(Boolean),
    flyouts = u.type
      .list('Spawned_Squadron_Location_Flyout_Distances')
      .flatMap(n => n.split(/[\s,]+/))
      .filter(Boolean)
      .map(Number);
  const bones = u.inst?.bone ? names.map((n, k) => ({ bone: u.inst.bone(n), k })).filter(b => b.bone) : [];
  const reach = i => (Number.isFinite(flyouts[i]) ? flyouts[i] : u.radius || 110);
  if (!bones.length) return { x: u.x, y: u.y, angle: u.heading, distance: reach(-1) };
  const i = Math.min(bones.length - 1, Math.floor(simRandom() * bones.length)),
    { bone, k } = bones[i],
    at = new THREE.Vector3();
  u.holder?.updateMatrixWorld(true);
  w.boneAt(u, bone, at);
  const m = bone.matrixWorld?.elements,
    angle = m && (m[0] || m[1]) ? Math.atan2(m[1], m[0]) : u.heading;
  return { x: at.x, y: at.y, angle, distance: reach(k) };
}

async function letOut(w, u, entry, spot = exitPoint(w, u)) {
  const at = w.nearestOpen(spot.x + Math.cos(spot.angle) * spot.distance, spot.y + Math.sin(spot.angle) * spot.distance);
  if (!at) return null;
  const shooter = w.shooter?.conquest ? w.shooter : null;
  const vehicles = entry.partial?.vehicles || shooter?.vehicleMembers(entry.type);
  const from = { x: spot.x, y: spot.y };
  if (!vehicles?.length) {
    if (entry.remaining > 0) entry.remaining--;
    const squad = await w.spawn(entry.type.name, at.x, at.y, spot.angle, u.side, null, from);
    if (!squad?.members.length) return null;
    const group = squad.mates || [squad];
    entry.out.push(group);
    for (const member of group) w.uncountedCompanies.add(member.company);
    return group;
  }
  const count = Math.min(vehicles.length, shooter.vehicleRoom(u.side));
  if (!count) return null;
  const release = shooter.reserveVehicles(u.side, count);
  try {
    const squad = await w.spawn(entry.type.name, at.x, at.y, spot.angle, u.side, null,
      from, vehicles.slice(0, count));
    if (!squad?.members.length) return null;
    const group = entry.partial?.group || [];
    for (const member of squad.mates || [squad]) {
      group.push(member);
      w.uncountedCompanies.add(member.company);
    }
    if (count < vehicles.length) {
      // Finish this group before consuming the next garrison company.
      entry.partial = { vehicles: vehicles.slice(count), group };
    } else {
      entry.partial = null;
      entry.out.push(group);
      if (entry.remaining > 0) entry.remaining--;
    }
    return group;
  } finally {
    release();
  }
}

export async function tickGarrisons(w, initial = false) {
  if (!initial && w.time < (w.garrisonAt || 0)) return;
  w.garrisonAt = w.time + 0.25;
  const list = [];
  for (const u of w.units) if (!u.dead && !u.inside && isSpawner(u.type)) list.push(u);
  for (const u of list) {
    const g = w.garrisons.get(u) || attach(w, u, true);
    if (!g || !g.entries.length || g.busy) continue;
    const delay = u.type.num('Spawned_Squadron_Delay_Seconds', 15);
    let full = true;
    for (const e of g.entries) {
      const n = e.out.length,
        was = n >= e.start;
      e.out = e.out.filter(alive);
      if (e.out.length < n && full && was) g.timer = w.time + delay;
      full = full && was && e.out.length === n;
    }
    if (u.noGarrison || (w.planetCorruption === 5 && !db.faction(w.factions[u.side])?.bool('Benefits_From_Corruption'))) continue;
    g.busy = true;
    w.garrisonBusy++;
    try {
      if (g.load) {
        g.load = false;
        const spot = exitPoint(w, u);
        for (const e of g.entries) for (let i = 0; i < e.start && e.remaining !== 0 && !u.dead; i++) await letOut(w, u, e, spot);
        g.timer = w.time + delay;
        continue;
      }
      if (w.time < g.timer) continue;
      const es = g.entries,
        first = Math.min(es.length - 1, Math.floor(simRandom() * es.length));
      for (let k = 0; k < es.length; k++) {
        const e = es[(first + k) % es.length];
        if (e.out.length >= e.start || e.remaining === 0) continue;
        await letOut(w, u, e);
        g.timer = w.time + delay;
        break;
      }
    } finally {
      g.busy = false;
      w.garrisonBusy--;
    }
  }
}
