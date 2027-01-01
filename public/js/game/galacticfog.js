import { db } from '../gamedata.js';
import { offLaneReach } from './fleetreach.js';
import { planetIncome } from './galacticeconomy.js';
import { spyMask } from './galacticspy.js';
import { planetCreditValue } from './planetstats.js';
import { abilityEnabled, overrideState } from './abilityoverride.js';
import { allied } from './galacticrelation.js';

export const VIS = Object.freeze({
  OWNER: 1,
  SPACE_LEVEL: 2,
  GROUND_LEVEL: 4,
  INCOME: 8,
  FLEET_PRESENCE: 16,
  FLEET_COUNT: 32,
  FLEET_CONTENTS: 64,
  GROUND_COUNT: 128,
  GROUND_CONTENTS: 256,
  SPECIAL: 512,
  POLITICAL: 0x400,
  POLITICAL_BREAKDOWN: 0x800,
  PRODUCTION: 0x1000,
  MINOR_HEROES: 0x2000,
  MAJOR_HEROES: 0x4000,
  INCOME_BREAKDOWN: 0x8000,
  MOST_POWERFUL: 0x10000,
  FORCE_SENSITIVE: 0x20000,
  SUPER_WEAPONS: 0x40000,
  ALL: 0x9fff
});
const LEVELS = {
  PLANET_OWNERSHIP: 0x1,
  STARBASE_LEVEL: 0x2,
  GROUND_BASE_LEVEL: 0x4,
  CREDIT_INCOME: 0x8,
  FLEET_PRESENCE: 0x10,
  NUM_FLEETS: 0x20,
  FLEET_CONTENTS: 0x40,
  NUM_GROUND_COMPANIES: 0x80,
  GROUND_COMPANY_CONTENTS: 0x100,
  SPECIAL_STRUCTURES: 0x200,
  POLITICAL_CONTROL: 0x400,
  POLITICAL_CONTROL_BREAKDOWN: 0x800,
  OBJECT_UNDER_PRODUCTION: 0x1000,
  ENEMY_MINOR_STEALTH_HEROES: 0x2000,
  ENEMY_MAJOR_STEALTH_HEROES: 0x4000,
  CREDIT_INCOME_BREAKDOWN: 0x8000,
  MOST_POWERFUL_SHIP: 0x10000,
  FORCE_SENSITIVE_HEROES: 0x20000,
  SUPER_WEAPONS: 0x40000,
  EVIL_DEFAULT: 0,
  GOOD_DEFAULT: 0x11,
  PLANET_OWNER: 0x9fff,
  MAXIMUM: 0xffffffff
};
export function visibilityLevel(text) {
  let mask = 0,
    any = false;
  for (const part of String(text || '').split(/[|\s]+/)) {
    if (!part) continue;
    const m = LEVELS[part.toUpperCase()];
    if (m === undefined) return null;
    mask = (mask | m) >>> 0;
    any = true;
  }
  return any ? mask : null;
}
const upper = new Map(),
  up = s => {
    let u = upper.get(s);
    if (u === undefined) {
      u = s.toUpperCase();
      if (upper.size < 10000) upper.set(s, u);
    }
    return u;
  };
const same = (a, b) => !!a && !!b && (a === b || up(a) === up(b));
const friendly = (owner, viewer) => same(owner, viewer);
const controller = p => p.politicalOwner ?? p.owner;
const targetController = p => p.politicalTargetOwner ?? controller(p);
const strength = p => p.politicalControl ?? (db.faction(controller(p))?.bool('Is_Neutral') ? 0 : 1);
const caches = new WeakMap(),
  typeEffects = new WeakMap();
const yes = value => !/^(no|false|0)$/i.test(String(value ?? 'Yes').trim());
function effects(type, depth = 0) {
  const cached = typeEffects.get(type);
  if (cached) return cached;
  const result = { stealth: type.bool('Is_Stealth_Company'), company: type.bool('Is_Stealth_Company'), cloaks: [], members: [], spies: [] };
  typeEffects.set(type, result);
  for (const a of type.sub('Abilities').flatMap(n => n.children)) {
    if (/^Galactic_Stealth_Ability$/i.test(a.tag)) {
      result.cloaks.push(a);
      if (yes(a.val('Initially_Enabled'))) result.stealth = true;
    }
    if (!yes(a.val('Initially_Enabled')) || !/^Galactic_Automatic$/i.test(a.val('Activation_Style'))) continue;
    if (!/^System_Spy_Ability$/i.test(a.tag) || a.num('Duration_In_Secs', 30) >= 0) continue;
    const mask = spyMask(a);
    if (mask) result.spies.push({ mask, range: type.num('Galactic_Influence_Range', 0) });
  }
  const members = [];
  if (depth < 8)
    for (const n of [...type.list('Company_Units'), ...type.list('Squadron_Units')]) {
      const child = db.type(n);
      if (child && child !== type) {
        const e = effects(child, depth + 1);
        result.spies.push(...e.spies);
        members.push(e);
        result.members.push(child);
      }
    }
  if (!result.stealth && members.length && members.every(e => e.stealth)) result.stealth = true;
  return result;
}
let roster = null;
export const useGalaxy = g => (roster = g);
const overridden = () => overrideState.any && !!roster;
function cloaked(type, owner, depth = 0) {
  const e = effects(type);
  if (e.company) return true;
  if (e.cloaks.some(a => abilityEnabled(roster, owner, type, a))) return true;
  return depth < 8 && e.members.length > 0 && e.members.every(t => cloaked(t, owner, depth + 1));
}
export function strategicStealth(u, owner = u.owner) {
  if (u.stealth != null) return u.stealth;
  const type = u.carries || u.type;
  return overridden() && owner ? cloaked(type, owner) : effects(type).stealth;
}
export function unitVisible(g, u, viewer, p, { ground = false, structure = false, owner = u.owner } = {}) {
  if (g.observer || allied(owner, viewer)) return true;
  const v = intelligence(g, p),
    mask = v?.mask || 0,
    corrupted = (p.currentCorruption ?? -1) !== -1 && !!db.faction(viewer)?.bool('Benefits_From_Corruption');
  const type = u.carries || u.type;
  if (structure) {
    if (corrupted) return true;
    return !!(mask & VIS.SPECIAL) && !(ground ? v?.groundBlocked : v?.spaceBlocked);
  }
  const major = type.bool('Is_Named_Hero'),
    minor = type.bool('Is_Generic_Hero');
  if (major || minor) {
    const seen = corrupted || !!(mask & (major ? VIS.MAJOR_HEROES : VIS.MINOR_HEROES));
    if (strategicStealth(u, owner)) return seen;
    if (seen) return true;
  }
  return !!(ground ? v?.groundContents : v?.fleetContents);
}
// Record presence while gathering the viewer's spies. A hidden fleet can scout but cannot reveal neighbouring planets.
function scouting(galaxy, viewer) {
  const masks = new Uint32Array(galaxy.planets.length),
    inOrbit = new Uint8Array(galaxy.planets.length),
    visible = new Uint8Array(galaxy.planets.length);
  function grant(type, origin) {
    for (const spy of effects(type).spies) {
      if (spy.range <= 0) masks[origin.index] |= spy.mask;
      else
        for (const planet of galaxy.planets)
          if (!planet.background && planet.pos.reduce((sum, value, index) => sum + (value - origin.pos[index]) ** 2, 0) < spy.range ** 2)
            masks[planet.index] |= spy.mask;
    }
  }
  function grantOwned(records, planet) {
    for (const record of records) if (same(record.owner, viewer)) grant(record.type, planet);
  }
  for (const planet of galaxy.planets) {
    if (same(planet.owner, viewer)) grant(planet.type, planet);
    if (planet.station && same(planet.stationOwner || planet.owner, viewer)) grant(planet.station, planet);
    grantOwned(planet.groundStructures, planet);
    grantOwned(planet.orbitalStructures, planet);
    grantOwned(planet.garrison, planet);
  }
  for (const fleet of galaxy.fleets) {
    if (fleet.leg || !fleet.units.length || !same(fleet.owner, viewer)) continue;
    const planet = galaxy.planets[fleet.planet];
    if (!planet) continue;
    inOrbit[planet.index] = 1;
    for (const unit of fleet.units) {
      grant(unit.carries || unit.type, planet);
      if (!visible[planet.index] && !strategicStealth(unit, fleet.owner)) visible[planet.index] = 1;
    }
  }
  return { masks, inOrbit, visible };
}

function neighbours(g) {
  let list = caches.get(g);
  if (list) return list;
  const range = offLaneReach(),
    rr = range * range;
  list = g.planets.map(() => new Set());
  for (let i = 0; i < g.planets.length; i++)
    for (let j = i + 1; j < g.planets.length; j++) {
      const a = g.planets[i],
        b = g.planets[j];
      if (a.background || b.background) continue;
      if (range === 0 || a.pos.reduce((s, n, k) => s + (n - b.pos[k]) ** 2, 0) < rr) {
        list[i].add(j);
        list[j].add(i);
      }
    }
  for (const r of g.routes) {
    list[r.a].add(r.b);
    list[r.b].add(r.a);
  }
  caches.set(g, list);
  return list;
}

export const intelligence = (g, p) => g.visibility?.planets[p.index];
export const displayOwner = (g, p) => {
  const v = intelligence(g, p);
  return v?.discovered && v.ownerKnown ? p.owner : [...db.factions.values()].find(f => f.bool('Is_Neutral'))?.name;
};
export const displayIncome = (g, p, orbit = null) =>
  intelligence(g, p)?.income
    ? planetIncome(g, p, p.owner, orbit)
    : (p.destroyed ? p.type.num('Planet_Destroyed_Credit_Value', 0) : planetCreditValue(p));
export const connectionOwner = (g, p) => (intelligence(g, p)?.ownerKnown ? p.owner : intelligence(g, p)?.rememberedOwner);

// Multiplayer keeps a fog history for every human faction, so a save loaded by another faction never shows
// it what the saver discovered. Single player keeps one history that follows the viewer.
const tracked = g => (g.humans?.length ? (g.visibilityByFaction ||= {}) : null);

export function stepVisibility(g, viewer, elapsedFrames = 0) {
  let state = g.visibility;
  if (!state || !same(state.viewer, viewer)) {
    const byFaction = tracked(g);
    if (byFaction) {
      if (state?.viewer) byFaction[up(String(state.viewer))] = state;
      state = byFaction[up(String(viewer))] || { viewer, clock: 0, planets: [] };
      delete byFaction[up(String(viewer))];
      state.viewer = viewer;
    } else {
      const kept = state?.planets.map(v => ({ discovered: !!v?.discovered, revealFrames: 0, rememberedOwner: null })) || [];
      state = { viewer, clock: 0, planets: kept };
    }
    g.visibility = state;
  }
  return advance(g, state, viewer, elapsedFrames);
}

// The fog history of one faction: the viewer's own, or in multiplayer another human faction's. Null for a faction no
// human plays in multiplayer, whose fog nobody keeps.
function fogOf(g, faction) {
  const byFaction = tracked(g);
  if (!byFaction || !faction || same(faction, g.visibility?.viewer)) return g.visibility;
  const human = g.humans.find(name => same(name, faction) || same(db.faction(name)?.name, faction));
  if (!human) return null;
  return (byFaction[up(String(human))] ||= { viewer: db.faction(human)?.name || human, clock: 0, planets: [] });
}

// A story reveal (REVEAL_ALL_PLANETS, REVEAL_PLANET) uncovers the planets for the plot's own player. In multiplayer
// it goes into that faction's fog history, so another peer's view is not touched and a save keeps it for whoever
// loads that faction.
export function setPlanetsDiscovered(g, faction, planets, discovered = true) {
  const state = fogOf(g, faction);
  if (!state) return;
  for (const planet of planets)
    (state.planets[planet.index] ||= { discovered: false, revealFrames: 0, rememberedOwner: null }).discovered = discovered;
}

// Keeps the fog history of the other human factions current, so whichever peer saves records all of them.
export function stepOtherVisibility(g, elapsedFrames = 0) {
  const byFaction = tracked(g);
  if (!byFaction) return;
  for (const faction of g.humans) {
    if (same(faction, g.visibility?.viewer)) continue;
    const name = db.faction(faction)?.name || faction;
    advance(g, (byFaction[up(String(faction))] ||= { viewer: name, clock: 0, planets: [] }), name, elapsedFrames);
  }
}

function advance(g, state, viewer, elapsedFrames) {
  roster = g;
  state.clock = (state.clock || 0) + elapsedFrames;
  const ticks = Math.floor(state.clock + 1e-8);
  state.clock -= ticks;
  const known = state.planets.map(v => !!v?.discovered);
  const faction = db.faction(viewer),
    minLevel = faction?.num('Minimum_Visible_Base_Level', 1) ?? 1;
  const baseline = same(viewer, 'Rebel') || same(viewer, 'Underworld') ? 0x11 : 0;
  const scouts = scouting(g, viewer);
  const qualified = [],
    adjacent = neighbours(g),
    limit = 30 * db.constants.num('Planet_Reveal_Delay_Time', 0.5),
    // the map shows everything to this page's player only, not to the other human factions
    seesAll = g.observer && state === g.visibility;
  for (const p of g.planets) {
    const v = (state.planets[p.index] ||= { discovered: !!p.storyRevealed, revealFrames: 0, rememberedOwner: null });
    if (p.background) {
      v.discovered = true;
      continue;
    }
    if (seesAll) {
      v.discovered = true;
    }
    const corrupted = (p.currentCorruption ?? -1) !== -1 && !!faction?.bool('Benefits_From_Corruption');
    let direct = (strength(p) > 0 && friendly(controller(p), viewer)) || corrupted;
    if (!scouts.visible[p.index]) v.revealFrames = 0;
    else if (!direct) {
      direct = ticks > 0 && (v.revealFrames > limit || v.revealFrames + ticks > Math.floor(limit) + 1);
      v.revealFrames = Math.min(Math.floor(limit) + 1, v.revealFrames + ticks);
    }
    if (direct) {
      v.discovered = true;
      qualified.push(p.index);
    }
    let mask = (seesAll || friendly(targetController(p), viewer) ? VIS.ALL : baseline) | scouts.masks[p.index];
    for (const m of p.visibilityModifiers || []) if (same(m.owner, viewer) && (m.expires == null || m.expires > g.time)) mask |= m.mask;
    if (corrupted) mask |= VIS.ALL;
    if (v.mask & VIS.OWNER && !(mask & VIS.OWNER)) v.rememberedOwner = controller(p);
    v.mask = mask;
    const groundOwner = p.groundStructures[0]?.owner;
    const spaceOwner = p.station ? p.stationOwner || p.owner : null;
    const hiddenGround = p.type.bool('Planet_Groundbase_Stealth'),
      hiddenSpace = p.type.bool('Planet_Starbase_Stealth');
    const groundBlocked = hiddenGround && groundOwner && !friendly(groundOwner, viewer) && !corrupted;
    const spaceBlocked = hiddenSpace && spaceOwner && !friendly(spaceOwner, viewer) && !corrupted;
    let groundLevel = 0;
    for (const structure of p.groundStructures) if (same(structure.owner, groundOwner) && ++groundLevel === 5) break;
    v.groundBlocked = !!groundBlocked;
    v.spaceBlocked = !!spaceBlocked;
    v.groundLevel = !groundBlocked && (!!(mask & VIS.GROUND_LEVEL) || friendly(groundOwner, viewer) || groundLevel >= minLevel);
    v.spaceLevel = !spaceBlocked && (!!(mask & VIS.SPACE_LEVEL) || friendly(spaceOwner, viewer) || (p.spaceLevel || 0) >= minLevel);
    v.groundContents = !groundBlocked && !!(mask & VIS.GROUND_CONTENTS);
    v.groundCount = !groundBlocked && !!(mask & (VIS.GROUND_CONTENTS | VIS.GROUND_COUNT));
    v.fleetContents = !spaceBlocked && !!(mask & VIS.FLEET_CONTENTS);
    v.fleetCount = !spaceBlocked && !!(mask & (VIS.FLEET_CONTENTS | VIS.FLEET_COUNT));
    v.fleetPresence = !spaceBlocked && !!(mask & (VIS.FLEET_CONTENTS | VIS.FLEET_COUNT | VIS.FLEET_PRESENCE));
    v.fleetOverlay = !spaceBlocked && !!(mask & (VIS.FLEET_CONTENTS | VIS.FLEET_COUNT | VIS.MOST_POWERFUL));
    v.income = !!(mask & (VIS.INCOME | 0x8000));
    v.ownerKnown =
      corrupted ||
      same(controller(p), viewer) ||
      (!hiddenGround &&
        ((!hiddenSpace && !!(mask & VIS.OWNER)) || !!scouts.inOrbit[p.index])) ||
      (v.spaceLevel && (p.spaceLevel || 0) > 0) ||
      (v.groundLevel && groundLevel > 0) ||
      (v.groundContents && p.garrison.length > 0);
  }
  if (g.autoReveal !== false) for (const i of qualified) for (const j of adjacent[i]) state.planets[j].discovered = true;
  const revealed = g.planets.some((p, i) => !p.background && state.planets[i]?.discovered && !known[i]);
  state.revealed = ticks > 0 && (revealed || !!state.revealPending);
  state.revealPending = ticks > 0 ? false : state.revealPending || revealed;
  return state;
}

export function visibleTransit(g, f, viewer) {
  if (!f.leg) return false;
  if (g.observer || same(f.owner, viewer)) return true;
  const hidden = f.units.length > 0 && f.units.every(strategicStealth);
  if (!hidden && same(g.planets[f.leg.b]?.owner, viewer)) return true;
  if (!intelligence(g, g.planets[f.leg.a])?.discovered && !intelligence(g, g.planets[f.leg.b])?.discovered) return false;
  if (f.units.every(strategicStealth)) return false;
  const benefits = !!db.faction(viewer)?.bool('Benefits_From_Corruption'),
    bribery = db.constants.num('Bribery_Fleet_Reveal_Range', 0);
  const near = (p, range) => f.pos.reduce((s, n, i) => s + (n - p.pos[i]) ** 2, 0) < range ** 2;
  return g.planets.some(p => {
    const type = p.currentCorruption ?? -1;
    if (benefits && type === 5) return near(p, bribery);
    return same(p.owner, viewer) && type !== 0 && near(p, p.type.num('Hyperspace_Fleet_Reveal_Range', 0));
  });
}
