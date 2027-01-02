import { isTacticalSuperweapon } from './tacticalsuperweapon.js';

import { db } from '../gamedata.js';
import { tacticalTransportType } from './invasion.js';
import { getModelData, buildModel } from '../model.js';
import { HYPER, LOGIC_FPS, spaceHullHealth, spaceVictoryRelevant } from './sim.js';
import { MOD } from './combatmods.js';
import { simRandom } from './simrandom.js';
import { takeUnitName } from './unitnames.js';
import { giveFreeUpgrades } from './planetabilities.js';
import { rosterUnitIds } from './battleunits.js';
import { keptShips, startWith, usesRecords } from './shiprecords.js';
import { chosenToBegin, standAt } from './fleetplacing.js';
import { capturedShips } from './shipcontrol.js';
import { cameLate, placeLateFleets } from './latefleets.js';

const CLASS = s => {
  const v = String(s || '').toLowerCase();
  return v.startsWith('fighter')
    ? 0
    : v.startsWith('bomber')
      ? 1
      : v.startsWith('transport')
        ? 2
        : v.startsWith('corvette')
          ? 3
          : v.startsWith('frigate')
            ? 4
            : v.startsWith('super')
              ? 6
              : v.startsWith('capital')
                ? 5
                : 4;
};
export function shipClass(t) {
  if (t.has('Ship_Class')) return CLASS(t.str('Ship_Class'));
  const f = db.type(t.list('Squadron_Units')[0]);
  return f ? (f.has('Ship_Class') ? CLASS(f.str('Ship_Class')) : 0) : 4;
}

export const spacePop = t =>
  t.has('Space_Override_Population_Value') ? t.num('Space_Override_Population_Value', 0) : t.num('Population_Value', 0);

const sizes = new Map();
export function halfSize(t) {
  if (sizes.has(t)) return sizes.get(t);
  let r = 30;
  const f = !t.has('Space_Model_Name') && db.type(t.list('Squadron_Units')[0]);
  const m = getModelData((f || t).str('Space_Model_Name'));
  if (m) {
    const inst = buildModel(m);
    r = inst.radius * (f || t).num('Scale_Factor', 1) * (f ? 3 : 1);
  }
  sizes.set(t, r);
  return r;
}

export const flagshipRider = t =>
  !!t && t.bool('Attach_To_Flagship_During_Space_Battle') && !t.str('Unique_Space_Unit') && !t.has('Space_Model_Name');

export function ridesFlagship(company) {
  const members = company.list('Company_Units').map(n => db.type(n));
  return members.length > 0 && members.every(flagshipRider);
}

export function flagshipScore(t, e = null) {
  if (t.has('Squadron_Units') || t.has('Company_Units') || t.list('CategoryMask').some(c => /^super$/i.test(c.trim()))) return 0;
  const m = e && !e.isSquad && e.cmods && e.cmods.size ? e.cmods : null,
    adj = e && e.player ? e.player.adjust : null;
  return (
    spaceHullHealth(t, 0) *
      (m ? m.factor(MOD.HEALTH) : 1) *
      (adj ? adj.health : 1) +
    t.num('Shield_Points', 0) * (m ? m.factor(MOD.SHIELD) : 1) * (adj ? adj.shield : 1)
  );
}

export function pickFlagship(spawned) {
  let best = null,
    top = 0;
  for (const [u, e] of spawned) {
    const s = u.companyType ? 0 : flagshipScore(u.type, e);
    if (s > top) {
      best = e;
      top = s;
    }
  }
  return best;
}

export function flagshipRecord(field) {
  let best = null,
    top = 0;
  for (const u of field) {
    const s = u.companyType ? 0 : flagshipScore(u.type);
    if (s > top) {
      best = u;
      top = s;
    }
  }
  return best;
}

export function splitForCap(units, cap, linked = null, admit = null) {
  if (linked) {
    const ordinary = units.filter(u => !isTacticalSuperweapon(u.type));
    const first =
      ordinary.find(u => (u.companyType || u.type).name.toUpperCase() === String(linked.hero).toUpperCase()) ||
      (linked.pathfinder && ordinary.find(u => u.pathfinder));
    if (first)
      return { field: units.filter(u => u === first || isTacticalSuperweapon(u.type)), waiting: ordinary.filter(u => u !== first) };
  } else if (units.some(unit => unit.pathfinder && !isTacticalSuperweapon(unit.type))) {
    let population = cap > 0 ? cap : Infinity;
    const field = [], waiting = [];
    let hasLeader = false;
    for (const unit of units) {
      if (isTacticalSuperweapon(unit.type)) field.push(unit);
      else if (unit.pathfinder && (!admit || (spacePop(unit.type) <= population && admit(unit.type)))) {
        field.push(unit);
        population -= spacePop(unit.type);
        hasLeader = true;
      } else waiting.push(unit);
    }
    if (hasLeader) return { field, waiting };
  }
  const field = [],
    rest = [];
  let left = cap > 0 ? cap : Infinity;
  for (const unit of units) {
    const free = (admit ? spacePop(unit.type) <= 0 : spacePop(unit.type) < 1) || (linked && isTacticalSuperweapon(unit.type));
    if (free && (!admit || admit(unit.type))) field.push(unit);
    else rest.push(unit);
  }
  const take = unit => {
    if (admit && !admit(unit.type)) return;
    field.push(unit);
    rest.splice(rest.indexOf(unit), 1);
    left -= spacePop(unit.type);
  };
  for (const t of [...new Set(rest.map(u => u.type))]) {
    const u = rest.find(x => x.type === t);
    if (u && spacePop(t) <= left) take(u);
  }
  const total = rest.length,
    room = left;
  for (const t of [...new Set(rest.map(u => u.type))]) {
    const of = rest.filter(x => x.type === t),
      n = Math.floor(Math.floor((of.length / total) * room + 0.5) / Math.max(1, spacePop(t)));
    for (const u of of.slice(0, n)) if (spacePop(t) <= left) take(u);
  }
  for (const u of rest.slice()) if (spacePop(u.type) <= left) take(u);
  return { field, waiting: rest };
}

const extents = new Map();
function extentOf(t) {
  if (extents.has(t)) return extents.get(t);
  let e = { along: 30, across: 30 };
  const m = getModelData(t.str('Space_Model_Name'));
  if (m) {
    const box = buildModel(m, { headless: true }).box,
      k = t.num('Scale_Factor', 1);
    e = { along: box.max.x * k, across: box.max.y * k };
    extents.set(t, e);
  }
  return e;
}
function groupSize(list) {
  let a = 0,
    b = 0;
  for (const u of list) {
    const t = u.type,
      members = t.has('Space_Model_Name') ? [] : t.list('Squadron_Units');
    if (!members.length) {
      const e = extentOf(t);
      b = Math.max(b, e.along);
      a = Math.max(a, e.across);
      continue;
    }
    const offsets = t.tuples('Squadron_Offsets').map(o => o.map(parseFloat));
    let x0 = 0,
      x1 = 0,
      y0 = 0,
      y1 = 0;
    members.forEach((n, i) => {
      const f = db.type(n);
      if (!f) return;
      const e = extentOf(f),
        o = offsets[i] || [0, 0];
      x0 = Math.min(x0, o[0] - e.across);
      x1 = Math.max(x1, o[0] + e.across);
      y0 = Math.min(y0, (o[1] || 0) - e.along);
      y1 = Math.max(y1, (o[1] || 0) + e.along);
    });
    b = Math.max(b, (x1 - x0) / 2);
    a = Math.max(a, (y1 - y0) / 2);
  }
  return [a * 2, b * 2, 0];
}

// Full size of one ship or squadron from its model box: [length, beam, 0].
// Space models run nose to tail along their Y axis, so `across` above is the length.
export const footprint = t => groupSize([{ type: t }]);

export function smallCraftOrder(list) {
  const f = list.filter(u => shipClass(u.type) === 0),
    b = list.filter(u => shipClass(u.type) === 1);
  if (!f.length || !b.length) return list;
  const out = [];
  if (f.length < b.length) {
    const k = Math.trunc((b.length - f.length) / 2);
    out.push(...b.slice(0, k));
    f.forEach((u, i) => out.push(b[k + i], u));
    out.push(...b.slice(k + f.length));
  } else {
    const h = Math.trunc(b.length / 2),
      extra = f.length - b.length;
    for (let i = 0; i < h; i++) out.push(b[i], f[i]);
    out.push(...f.slice(h, h + extra));
    for (let j = 0; j < b.length - h; j++) out.push(b[h + j], f[h + extra + j]);
  }
  return out;
}

const gridRows = n => (n < 3 ? 1 : n < 7 ? 2 : n < 10 ? 3 : n < 17 ? 4 : n <= 25 ? 5 : 6);
const EXTRA = {
  3: { 1: [1], 2: [0, 2] },
  4: { 1: [0], 2: [0, 2], 3: [0, 1, 2] },
  5: { 1: [0], 2: [1, 3], 3: [0, 2, 4], 4: [0, 1, 2, 3] },
  6: { 1: [0], 2: [2, 3], 3: [1, 3, 5], 4: [1, 2, 3, 4], 5: [0, 1, 2, 3, 4] }
};

export function arrange(units, at, facing) {
  const out = [],
    fx = Math.cos(facing),
    fy = Math.sin(facing);
  const put = (u, along, left) => out.push({ u, x: at.x + fx * along - fy * left, y: at.y + fy * along + fx * left });
  const grid = (list, size) => {
    if (!list.length) return size;
    const n = list.length,
      rows = gridRows(n),
      per = Math.trunc(n / rows),
      counts = Array(rows).fill(per),
      extra = n - rows * per;
    if (extra > 0) {
      const add = rows < 3 ? [...Array(extra).keys()] : EXTRA[rows]?.[extra] || [...Array(extra).keys()];
      for (const r of add) counts[r]++;
    }
    let y = rows * size[1] * 0.5 - size[1] * 0.5,
      k = 0,
      prev = 0,
      shifted = false;
    for (const cnt of counts) {
      let x0 = size[0] * 0.5 - (cnt * size[0]) / 2;
      if (prev) {
        if (prev === cnt) {
          shifted = !shifted;
          if (shifted) x0 += size[0];
        } else if (shifted) {
          x0 -= size[0];
          shifted = false;
        }
      }
      for (let c = 0; c < cnt; c++) put(list[k++], y, -(size[0] * c + x0));
      prev = cnt;
      y -= size[1];
    }
    const last = Math.max(...counts) - 1,
      v = last === 0 ? size[0] * 0.5 : last * 0.5 * size[0];
    return [v, v, size[2]];
  };
  const ring = (list, start, arc, sizeFactor, perRing) => {
    const g = groupSize(list),
      s = Math.hypot(g[0], g[1], g[2]),
      counts = [];
    let r = start + s * 0.5,
      left = list.length;
    const r0 = r;
    while (left > 0) {
      const n = Math.min(left, perRing(s, r));
      counts.push(n);
      left -= n;
      r += s * sizeFactor;
    }
    let k = 0,
      radius = r0;
    for (const n of counts) {
      const first = n === 1 ? 90 : arc.first,
        step = n === 1 ? 90 : arc.span / (n - 1);
      for (let i = 0; i < n; i++) {
        const t = ((first + i * step + 270) * Math.PI) / 180;
        put(list[k++], Math.cos(t) * radius, Math.sin(t) * radius);
      }
      radius += s;
    }
    return arc.returns === 'count' ? r : radius;
  };
  const screen = (list, start) =>
    ring(list, start, { first: 337.5, span: 225, returns: 'count' }, 0.5, (s, r) => Math.trunc(Math.max(s * 3, r * 3.926991) / (s * 0.5)));
  const lead = (list, start) =>
    ring(list, start, { first: 25, span: 130, returns: 'place' }, 1, (s, r) => Math.trunc(Math.max(s * 2, r * 2) / s) + 1);
  const cls = u => shipClass(u.type);
  const groups = [
    units.filter(u => cls(u) === 5),
    units.filter(u => cls(u) === 3 || cls(u) === 4),
    [],
    smallCraftOrder(units.filter(u => cls(u) <= 1))
  ];
  const transports = units.filter(u => cls(u) === 2);
  grid(
    units.filter(u => cls(u) === 6),
    [0, 0, 0]
  );
  let base = [0, 0, 0];
  const first = groups.findIndex(g => g.length);
  if (first < 0) grid(transports, groupSize(transports));
  else {
    base = grid(groups[first], groupSize(groups[first]));
    let radius = Math.hypot(base[0], base[1], base[2]);
    if (first + 1 < 4) {
      if (groups[first + 1].length) radius = screen(groups[first + 1], radius);
      for (let i = first + 2; i < 4; i++) if (groups[i].length) radius = lead(groups[i], radius);
    }
    if (transports.length) {
      const g = groupSize(transports),
        per = Math.max(2, Math.trunc(Math.sqrt(transports.length) + 0.99));
      let y = -base[1] - 200,
        k = 0;
      while (k < transports.length) {
        const cnt = Math.min(per, transports.length - k),
          x0 = g[0] * 0.5 - (cnt * g[0] + (cnt - 1) * 20) / 2;
        for (let c = 0; c < cnt; c++) put(transports[k++], y, -(c * (g[0] + 20) + x0));
        y -= g[1] + 20;
      }
    }
  }
  return out;
}

// Super-category units (the Death Stars) start exactly on the map's Death_Star_Position marker when it has one.
function placeAtMarker(unit, marker) {
  unit.x = marker.x;
  unit.y = marker.y;
  unit.z = marker.z;
  unit.heading = marker.heading;
  unit.syncObj?.();
}

const markerName = type => type.name.toUpperCase().replace(/[\s_]+/g, ' ');

const markerAt = o => ({ x: o.pos[0], y: o.pos[1], z: o.pos[2] || 0, heading: (o.rot[2] * Math.PI) / 180 });

export function markers(map, name) {
  const want = name.toUpperCase().replace(/[\s_]+/g, ' ');
  return map.objects
    .filter(o => markerName(o.type) === want)
    .map(markerAt);
}

// Where a planet's orbital structures stand in its space battle, as in the original game: a structure takes the first
// free map marker whose Marker_For_Specific_Object_Type lists its type (mods such as Awakening of the Rebellion put
// those between the station and the attacker's approach), otherwise the next free Orbital Special Structure Position
// in map order. A structure left over once its own markers are taken uses the general markers too (our own guess).
// `first` picks a marker for a type, or null when every marker is taken; `every` takes all free markers that list it.
export function orbitalStructureSlots(map) {
  const general = markers(map, 'Orbital Special Structure Position'),
    specific = map.objects
      .filter(o => o.type.list('Marker_For_Specific_Object_Type').length)
      .map(o => ({ ...markerAt(o), types: new Set(o.type.list('Marker_For_Specific_Object_Type').map(n => n.toUpperCase())) }));
  const taken = new Set();
  const listing = type => specific.filter(m => !taken.has(m) && m.types.has(type.name.toUpperCase()));
  return {
    first(type) {
      const marker = listing(type)[0] || general.find(m => !taken.has(m));
      if (!marker) return null;
      taken.add(marker);
      return marker;
    },
    every(type) {
      const free = listing(type);
      for (const marker of free) taken.add(marker);
      return free;
    }
  };
}

const placedInstead = type => db.type(type.str('Place_Other_Type_At_Every_Specific_Marker_Position'));

// The structures that stand in a planet's space battle, as [{ type, index }]: the planet's own by their index, then
// the ones they bring along (Tactical_Additional_Structure_Type), each kind once and with index -1.
function orbitalStructuresInBattle(types) {
  const all = types.map((type, index) => ({ type, index }));
  for (const type of types) {
    const extra = type && db.type(type.list('Tactical_Additional_Structure_Type')[0]);
    if (extra?.behaviors().has('DUMMY_ORBITAL_STRUCTURE') && !all.some(entry => entry.type === extra)) all.push({ type: extra, index: -1 });
  }
  return all.filter(entry => entry.type);
}

// Every type a planet's orbital structures put into the battle, for loading their models.
export const orbitalBattleTypes = types => orbitalStructuresInBattle(types).map(({ type }) => placedInstead(type) || type);

// What is built where: a structure that places another type (the Golan stations of the Remake mod) is only a stand-in,
// and the other type goes to every marker that lists it; without such a marker nothing of it is in the battle.
export function orbitalStructurePlan(map, types) {
  const slots = orbitalStructureSlots(map),
    all = orbitalStructuresInBattle(types),
    plan = [];
  for (const { type, index } of all) {
    const other = placedInstead(type);
    if (other) for (const marker of slots.every(other)) plan.push({ type: other, index, marker });
  }
  for (const { type, index } of all) {
    const marker = !placedInstead(type) && slots.first(type);
    if (marker) plan.push({ type, index, marker });
  }
  return plan;
}

// The attacker's entry markers belong to the attacking player, so story scripts counting that player's objects
// (Find_All_Objects_Of_Type(player)) count them too, as in the original game. Thrawn's Revenge's Katana Fleet battle
// reads "fewer than two objects" as "the player never arrived". Other markers stay neutral.
export function giveEntryMarkersToAttacker(world, cb) {
  const team = world.teams[cb?.attacker?.team];
  const attacker = team && (world.players.find(p => p.team === team && p.human) || world.players.find(p => p.team === team));
  if (!attacker || !world.mapObjects) return;
  for (const list of world.mapObjects.values())
    for (const object of list)
      if (object?.mapMarker && markerName(object.type) === 'ATTACKER ENTRY POSITION') object.player = attacker;
}

export function campaignIntro(game) {
  const cb = game.setup.campaign,
    team = game.human?.team,
    book = game.campaignBook;
  if (!team || !book || game.setup.net) return;
  const arriving = book.anchors[cb.attacker.team];
  if (!arriving) return;
  const units = [...book.entity.values()].filter(e => e && !e.dead && e.player.team.id === cb.attacker.team);
  if (!units.length) return;
  const attacking = team.id === cb.attacker.team;
  hyperspaceOpening(game, {
    entry: arriving,
    own: book.anchors[team.id] || arriving,
    local: attacking,
    lead: units.find(u => !u.isSquad) || units[0],
    station: attacking ? null : book.station && !book.station.dead ? book.station : null
  });
}

const CRUISE_FRAME = 45,
  KEY_TENSION = 0.5;

function cameraSpline(keys, f) {
  const n = keys.length;
  if (f <= keys[0][0]) return keys[0][1];
  if (f >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (i < n - 2 && f > keys[i + 1][0]) i++;
  const [f0, a] = keys[i],
    [f1, b] = keys[i + 1],
    prev = keys[i - 1]?.[1],
    next = keys[i + 2]?.[1],
    k = (f - f0) / (f1 - f0 || 1),
    k2 = k * k,
    k3 = k2 * k;
  const out = {};
  for (const c of ['x', 'y', 'z']) {
    const ta = KEY_TENSION * (prev ? b[c] - prev[c] : b[c] - a[c]),
      tb = KEY_TENSION * (next ? next[c] - a[c] : b[c] - a[c]);
    out[c] = (2 * k3 - 3 * k2 + 1) * a[c] + (k3 - 2 * k2 + k) * ta + (-2 * k3 + 3 * k2) * b[c] + (k3 - k2) * tb;
  }
  return out;
}

const KEY_END = 120,
  OPENING_SECONDS = 5,
  SPEECH_AFTER = 10;

export function hyperspaceOpening(g, { entry, own = entry, local, lead, speech, station = null }) {
  const cine = g.cine,
    R = g.renderer,
    rig = R?.rig;
  if (!cine || !rig) return;
  const facing = Math.atan2(entry.toward.y - entry.y, entry.toward.x - entry.x),
    fx = Math.cos(facing),
    fy = Math.sin(facing),
    ez = entry.z || 0,
    back = HYPER.far - HYPER.gone[CRUISE_FRAME],
    start = { x: entry.x - fx * back, y: entry.y - fy * back, z: ez };
  let from,
    watch = null;
  if (local) {
    from =
      Math.random() < 0.5
        ? { x: entry.x + (start.x - entry.x) * 0.05 - fy * 300, y: entry.y + (start.y - entry.y) * 0.05 + fx * 300, z: ez + 70 }
        : { x: 2 * start.x - entry.x, y: 2 * start.y - entry.y, z: ez - 70 };
  } else watch = station ? { x: station.x, y: station.y, z: 0 } : { x: own.x, y: own.y, z: 0 };
  rig.x = watch ? watch.x : own.x;
  rig.y = watch ? watch.y : own.y;
  rig.clamp?.();
  rig.home = { ...(rig.home || {}), x: rig.x, y: rig.y };
  const pitch = rig.viewPitch ? rig.viewPitch() : rig.pitch,
    cp = Math.cos(pitch);
  const home = { x: rig.x + Math.cos(rig.yaw) * cp * rig.dist, y: rig.y + Math.sin(rig.yaw) * cp * rig.dist, z: (rig.z || 0) + Math.sin(pitch) * rig.dist };
  if (watch) from = { x: watch.x + (watch.y - home.y), y: watch.y + (watch.x - home.x), z: watch.z + 20 };
  const eyeKeys = local ? [[0, from], [35, from], [KEY_END, home]] : [[0, from], [KEY_END, home]],
    lookKeys = local ? [[0, start], [23, start], [KEY_END, { ...entry, z: ez }]] : null;
  const spot = f => cameraSpline(eyeKeys, f);
  const aim = f => (local ? cameraSpline(lookKeys, f) : watch);
  let t = 0,
    spoke = false;
  const say = () => {
    if (spoke || !speech) return;
    spoke = true;
    const wait = Math.max(0, SPEECH_AFTER - t) * 1000;
    setTimeout(() => !g.over && g.audio.speech?.enqueue(speech), wait);
  };
  cine.start({ letterbox: false });
  cine.subject = local ? lead || null : station;
  cine.sequence = {
    stop() {
      cine.subject = null;
      say();
    },
    frame(dt) {
      if (!g.paused) t += Math.min(dt, 0.1);
      if (t >= OPENING_SECONDS || g.over) return false;
      const f = Math.min(KEY_END, t * LOGIC_FPS),
        p = spot(f),
        q = aim(f),
        cam = R.camera;
      cam.position.set(p.x, p.y, p.z);
      cam.up.set(0, 0, 1);
      cam.lookAt(q.x, q.y, q.z);
      cine.lookX = q.x;
      cine.lookY = q.y;
      cine.camDist = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
      return true;
    }
  };
}

// Where the defenders gather and where the attackers arrive.
export function gatheringPlaces(map) {
  const defend = markers(map, 'Defending Forces Position')[0] || { x: 0, y: 0 },
    entries = markers(map, 'Attacker Entry Position'),
    entry = entries.sort((a, b) => Math.hypot(a.x - defend.x, a.y - defend.y) - Math.hypot(b.x - defend.x, b.y - defend.y))[0] || {
      x: -defend.x || -2000,
      y: -defend.y || 0
    };
  return { defend, entry };
}

// Units that begin a battle whatever is chosen: those without a population and passengers of the flagship.
export const isNoChoice = u => spacePop(u.type) < 1 || (!!u.companyType && ridesFlagship(u.companyType));

// The units of one side as they fight: troops in the ship that carries them.
export function battleUnits(units) {
  return units.map(u => {
    const company = u.company && db.type(u.company);
    if (company) return { ...u, companyType: company };
    const type = tacticalTransportType(u);
    return type === u.type ? u : { ...u, type, companyType: u.type };
  });
}

// `random` picks the station position: the battle's seeded random, so every peer agrees.
export function placeCampaignBattle(w, map, teams, cb, random = simRandom) {
  w.holdHyperspace = cb.linked?.cinematic === 2;
  const stations = markers(map, 'Space Station Position'),
    superPosition = markers(map, 'Death Star Position')[0] || null,
    { defend, entry } = gatheringPlaces(map);
  {
    const m = map.objects.find(o => markerName(o.type) === 'ATTACKER ENTRY POSITION');
    const p = ((m?.rot[1] || 0) * Math.PI) / 180,
      y = ((m?.rot[2] || 0) * Math.PI) / 180;
    w.retreatDir = { x: -Math.cos(p) * Math.cos(y), y: -Math.cos(p) * Math.sin(y), z: Math.sin(p) };
    w.retreatMarker = m ? { x: m.pos[0], y: m.pos[1], z: m.pos[2] || 0 } : null;
  }
  const book = {
    entity: new Map(),
    waiting: [],
    absent: [],
    station: null,
    orbital: new Map(),
    anchors: { [cb.attacker.team]: { ...entry, toward: defend }, [cb.defender.team]: { ...defend, toward: entry } }
  };
  const owner = team => team.players.find(p => p.human) || team.players[0];
  const side = (s, at, facing, hyper) => {
    const team = teams[s.team],
      p = owner(team);
    const roster = battleUnits(s.units);
    const factionCap = p.faction?.num('Space_Tactical_Unit_Cap', 0) ?? 0;
    const populationCap = w.conquestFleet && p.popCapFixed > 0 ? p.popCapFixed : factionCap;
    const usual = splitForCap(roster, populationCap, s === cb.attacker ? cb.linked : null, w.conquestFleet?.placement(team));
    // who a mod's script chose to begin (fleetplacing.js)
    const { field, waiting } = roster.some(u => u.begins !== undefined) ? chosenToBegin(usual, populationCap, isNoChoice, w.conquestFleet?.placement(team)) : usual;
    const lead = flagshipRecord(field),
      aboard = lead ? field.filter(u => u.companyType && ridesFlagship(u.companyType)) : [];
    const companies = [],
      spawned = [];
    // A hero who rides a ship is a passenger of the flagship, or with no flagship of its own transport (Tyber Zann's
    // shuttle): missions find it by type and take the ship as its parent (Find_First_Object("TYBER_ZANN_PASSENGER")).
    const board = (ship, company) => {
      const riders = (w.flagshipRiders ||= new Map()),
        list = riders.get(ship) || [];
      for (const n of company.list('Company_Units')) {
        const t = db.type(n);
        if (t && flagshipRider(t)) list.push(t);
      }
      if (list.length) riders.set(ship, list);
    };
    const placed = field.filter(r => !aboard.includes(r));
    for (const { u, x, y, heading = facing } of standAt(arrange(placed, at, facing), at, facing, s === cb.attacker ? defend : entry)) {
      const e = w.spawn(u.type, p, x, y, heading);
      if (!e) {
        book.absent.push(u.gid);
        continue;
      }
      if (superPosition && !u.place && !e.isSquad && e.type.ownCategories().has('SUPER')) placeAtMarker(e, superPosition);
      spawned.push([u, e]);
      if (u.companyType) companies.push([u.companyType, e]);
      if (u.companyType && ridesFlagship(u.companyType)) board(e, u.companyType);
      if (hyper && !w.tacticalSuperweapons?.record(e)) w.startHyperspace(e);
      book.entity.set(u.gid, e);
      takeUnitName(e, u.unitName);
      startWith(w, e, u);
    }
    const flagship = lead ? pickFlagship(spawned) : null;
    if (flagship && (aboard.length || companies.some(([c]) => c.list('Company_Units').some(n => flagshipRider(db.type(n))))))
      flagship.flagship = true;
    for (const [company, e] of companies)
      if (!flagship) w.carryBonuses?.(company, p, e);
      else {
        w.carryBonuses?.(company, p, e, [], t => !flagshipRider(t));
        w.carryBonuses?.(company, p, flagship, [], flagshipRider);
      }
    for (const u of aboard) {
      const e = flagship || w.spawn(u.type, p, at.x, at.y, facing);
      if (!e) {
        book.absent.push(u.gid);
        continue;
      }
      w.carryBonuses?.(u.companyType, p, e);
      board(e, u.companyType);
      if (!flagship && hyper && !w.tacticalSuperweapons?.record(e)) w.startHyperspace(e);
      book.entity.set(u.gid, e);
      takeUnitName(e, u.unitName);
    }
    for (const u of waiting) {
      p.reinforcements.push(u.type);
      if (u.companyType) w.carryOnArrival?.(p, u.type, u.companyType);
      if (!p.human || w.conquestFleet) (p.aiPool ||= []).push({ type: u.type, owner: null });
      book.waiting.push({ ...u, team: s.team });
    }
  };
  const raisesStation = t => t.sub('Abilities').some(ab => ab.children.some(a => a.tag.toLowerCase() === 'starbase_upgrade_ability'));
  if (cb.upgrades && w.applyUpgrade)
    for (const p of w.players)
      if (p.id >= 0)
        giveFreeUpgrades(
          cb.upgrades[p.factionName]?.space,
          p.factionName,
          t => p.upgrades.has(t.name.toUpperCase()),
          t => raisesStation(t) || w.applyUpgrade(p, t)
        );
  const d = cb.defender;
  if (d.station) {
    const st = stations[Math.floor(random() * stations.length)] || defend; // seeded: every peer puts the station in the same place
    const team = teams[d.team];
    // not the team's firstStation: only the station a skirmish begins with counts for nothing to the computer player
    book.station = team.station = w.spawn(db.type(d.station), owner(team), st.x, st.y, st.heading);
  }
  const orbital = d.orbital || [];
  for (const record of orbital) if (record.gid) book.orbital.set(record.gid, null);
  for (const { type, index, marker } of orbitalStructurePlan(map, orbital.map(record => db.type(record.type ?? record)))) {
    const structure = w.spawn(type, owner(teams[d.team]), marker.x, marker.y, marker.heading),
      record = orbital[index];
    if (!record) continue;
    if (record.gid && !book.orbital.get(record.gid)) book.orbital.set(record.gid, structure || null);
    takeUnitName(structure, record.unitName);
  }
  side(d, defend, Math.atan2(entry.y - defend.y, entry.x - defend.x), false);
  side(cb.attacker, entry, Math.atan2(defend.y - entry.y, defend.x - entry.x), true);
  for (const t of teams)
    if (!t.spawnPoints.length) {
      const at = t === teams[d.team] ? defend : entry;
      t.spawnPoints.push({ x: at.x, y: at.y, heading: Number.isFinite(at.heading) ? at.heading : Math.atan2(-at.y, -at.x) });
    }
  placeLateFleets(cb, book.anchors);
  w.recountPop();
  return book;
}

// A campaign side is its faction: a story script that allies it with another side (Make_Ally moves its player onto
// that team, FoC's Kuat mission joins the Zann Consortium to the Rebels) does not leave its own side beaten.
const onSide = (p, team) => p.team === team || (!!p.factionName && p.factionName === team.factionName);
export function sideBeaten(w, team) {
  for (const u of w.units) if (!u.dead && u.player.id >= 0 && onSide(u.player, team) && spaceVictoryRelevant(u.type)) return false;
  for (const s of w.squads) if (!s.dead && s.player.id >= 0 && onSide(s.player, team) && spaceVictoryRelevant(s.type)) return false;
  return true;
}
export { spaceVictoryRelevant };

function wholeTeamLost(e) {
  return (
    !!e.members &&
    !!e.fighters &&
    e.members.some((name, i) =>
      db.type(name)?.bool('Respawn_Whole_Team_When_Killed') &&
      i < e.members.length - (e.reserveMembers || 0) &&
      !splitFighters(e).some(fighter => !fighter.dead && fighter.member === i)
    )
  );
}

// Space Battlefront mode flies a squadron's fighters as single-fighter flights (sim splitSquad: the squadron keeps
// one fighter, the others go to the squads in `split`); the squadron lives while any of them does.
const splitFighters = e => (e.split ? e.fighters.concat(...e.split.map(q => q.fighters)) : e.fighters);
// (a squadron whose fighters take orders alone got away with any of them, as one that retreats together does)
const gotAway = e => e.retreated || !!e.split?.some(flight => flight.partOf === e && flight.retreated);
const splitAlive = e => e.reserveMembers > 0 || !e.dead || !!(e.split && e.split.some(q => !q.dead && q.fighters.some(f => !f.dead)));

// fieldLost: a victory handed out by a story script. The loser's ships still on the field are lost with the battle
// (the original game leaves none of them in orbit or at a neighbouring planet); ships that had retreated or were
// still waiting as reinforcements are kept.
export function battleResult(w, book, cb, winnerTeam, { fieldLost = false } = {}) {
  const gone = (e, team) => fieldLost && team !== w.teams[winnerTeam] && !gotAway(e);
  const alive = book.absent.slice();
  const attackers = new Set((cb.attacker.units || []).map(u => u.gid));
  for (const [gid, e] of book.entity) {
    const team = w.teams[attackers.has(gid) ? cb.attacker.team : cb.defender.team],
      changedSides = !!team && w.teams.includes(e.player?.team) && !onSide(e.player, team);
    if ((splitAlive(e) || gotAway(e)) && !changedSides && !w.parentModeDeaths?.has(e) && !(wholeTeamLost(e) && !gotAway(e)) && !gone(e, team)) alive.push(gid);
  }
  const squadrons = new Map();
  for (const [gid, e] of book.entity) {
    if (!e.fighters || !e.members?.length || !alive.includes(gid)) continue;
    const k = (attackers.has(gid) ? 'a:' : 'd:') + e.type.name;
    if (!squadrons.has(k)) squadrons.set(k, { nominal: e.members.length, count: 0, gids: [] });
    const group = squadrons.get(k);
    group.count += gotAway(e) ? e.members.length : splitFighters(e).filter(f => !f.dead).length + (e.reserveMembers || 0);
    group.gids.push(gid);
  }
  const refill = db.constants.num('Squadron_Refill_Threshold', 0.5);
  for (const group of squadrons.values()) {
    let left = group.count;
    for (const gid of group.gids) {
      const count = Math.min(group.nominal, left);
      left -= count;
      if (!(count > 0 && count / group.nominal >= refill)) alive.splice(alive.indexOf(gid), 1);
    }
  }
  for (const team of [cb.attacker.team, cb.defender.team]) {
    const t = w.teams[team],
      waiting = book.waiting.filter(u => u.team === team),
      left = new Map();
    for (const p of t.players) for (const ty of p.reinforcements) left.set(ty.name, (left.get(ty.name) || 0) + 1);
    const called = new Map();
    for (const u of waiting) {
      const n = u.type.name;
      if ((left.get(n) || 0) > 0) {
        left.set(n, left.get(n) - 1);
        alive.push(u.gid);
        continue;
      }
      const e = book.called && book.called.get(team) && book.called.get(team).find(x => x.type === u.type && !called.has(x));
      if (e) {
        called.set(e, true);
        if ((splitAlive(e) || gotAway(e)) && !w.parentModeDeaths?.has(e) && !gone(e, t)) alive.push(u.gid);
      }
    }
  }
  const linked = {};
  if (cb.linked) {
    const station = w.units.find(u => !u.dead && u.isStation && u.player.id >= 0);
    linked.linkedStation = station ? { type: station.type.name, level: station.type.num('Base_Level', 0) } : null;
  }
  const stationLevel =
    book.station && !book.station.dead ? (book.station.stationLevel ?? book.station.type.num('Base_Level', 0)) : undefined;
  // Orbital structures that never spawned (no marker) count as surviving, and so does one that placed another type
  // while any of that type is left on its side.
  const orbitalTypes = new Map((cb.defender.orbital || []).map(record => [record.gid, db.type(record.type ?? record)]));
  const placedLives = gid => {
    const type = orbitalTypes.get(gid),
      other = type && placedInstead(type);
    return !!other && w.units.some(unit => !unit.dead && unit.type === other && unit.player.team === w.teams[cb.defender.team]);
  };
  for (const [gid, structure] of book.orbital || []) if (!structure || !structure.dead || placedLives(gid)) alive.push(gid);
  return {
    planet: cb.planet,
    alive,
    station: !!(book.station && !book.station.dead),
    stationLevel,
    stationFought: cb.defender.station || null,
    orbitalFought: [...(book.orbital || new Map()).keys()],
    unitIds: rosterUnitIds(cb),
    ...cameLate(cb),
    ...capturedShips(w, unit => gone(unit, unit.player.team)),
    ...(usesRecords(w.battleRules) ? { kept: keptShips(w, book) } : {}),
    winner: winnerTeam === cb.attacker.team ? 'attacker' : 'defender',
    ...linked
  };
}
