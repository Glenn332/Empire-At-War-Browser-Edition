import { db, ObjType, loadFileList } from '../gamedata.js';
import { offLaneReach } from './fleetreach.js';
import { galaxyCheatRecord, galaxyCheatFlags } from './cheats.js';
import { useMadeTypes } from './madetypes.js';
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';
import { advisorHintFlags } from './advisorhints.js';
import { retreatDisabledList, setRetreatDisabledList } from './retreat.js';
import { strategicStealth } from './galacticfog.js';
import { setDiplomacy, allied } from './galacticrelation.js';
import { overrideState } from './abilityoverride.js';
import { unlockBelowTech } from './galacticproduction.js';
import { presenceController, stationaryFleetsByPlanet, surfaceReachable } from './galacticpolitics.js';
import { unitNameFor, unitNamesState, restoreUnitNames } from './unitnames.js';

let orbitListener = null;
export function onOrbit(fn) {
  orbitListener = fn;
  return () => {
    if (orbitListener === fn) orbitListener = null;
  };
}
export function enteredOrbit(planet, owner, units, raid = false) {
  if (planet) orbitListener?.(planet, owner, units || [], raid);
}

const XML = 'Data/XML/';

async function readNamed(files) {
  const out = new Map();
  const texts = await Promise.all(files.map(f => fetchText(XML + f).catch(() => null)));
  for (const txt of texts) {
    if (!txt) continue;
    for (const top of parseXML(txt).children)
      for (const node of top.children) {
        const name = node.attrs.Name;
        if (!name) continue;
        const t = new ObjType(node.tag, name);
        for (const c of node.children) {
          const key = c.tag.toLowerCase();
          if (c.children.length) {
            let a = t.subs.get(key);
            if (!a) t.subs.set(key, (a = []));
            a.push(c);
            continue;
          }
          let a = t.props.get(key);
          if (!a) t.props.set(key, (a = []));
          a.push(c.text.trim());
        }
        out.set(name.toUpperCase(), t);
      }
  }
  return out;
}

let loaded = null;

export function loadCampaignData() {
  return (loaded ||= (async () => {
    const [campFiles, routeFiles] = await Promise.all([loadFileList('CampaignFiles.xml'), loadFileList('TradeRouteFiles.xml')]);
    const [campaigns, routes, lines] = await Promise.all([readNamed(campFiles), readNamed(routeFiles), readNamed(['TradeRouteLines.xml'])]);
    return { campaigns, routes, lines };
  })());
}

const DEFAULT_CAMPAIGN = 'SANDBOX_EQUAL_FOOTING_EMPIRE';

// The campaign of that name, or null when the game data has none. Without a name it is the one a conquest starts with
// when nothing was chosen.
export function findCampaign({ campaigns }, name) {
  const wanted = String(name || '').trim().toUpperCase();
  if (wanted) return campaigns.get(wanted) || null;
  return campaigns.get(DEFAULT_CAMPAIGN) || [...campaigns.values()][0] || null;
}

// The name of a campaign asked for in the page's address, where a part of the name is enough.
export function campaignFromAddress({ campaigns }, name) {
  const wanted = String(name || '').trim().toUpperCase();
  if (!wanted || campaigns.has(wanted)) return name;
  return [...campaigns.values()].find(campaign => campaign.name.toUpperCase().includes(wanted))?.name || name;
}

export const missingCampaignText = name =>
  `The campaign ${name} cannot be started. The installed game and mod files do not contain it.`;

export class MissingCampaignError extends Error {
  constructor(name) {
    super(missingCampaignText(name));
  }
}

const same = (a, b) => String(a).trim().toUpperCase() === String(b).trim().toUpperCase();
const vec3 = (t, k) => {
  const v = t.vec(k, [0, 0, 0]);
  return [v[0] || 0, v[1] || 0, v[2] || 0];
};

export const PLANET_RADIUS = 4.92;

const FORCE_KINDS = [
  ['DUMMY_GROUND_BASE', 'skip'],
  ['DUMMY_STAR_BASE', 'station'],
  ['DUMMY_GROUND_STRUCTURE', 'ground structure'],
  ['DUMMY_ORBITAL_STRUCTURE', 'orbital structure'],
  ['DUMMY_GROUND_COMPANY', 'company'],
  ['DUMMY_SPACE_FIGHTER_SQUADRON', 'squadron'],
  ['DUMMY_STARSHIP', 'starship']
];
const forceKinds = new WeakMap();
export function forceKind(type) {
  let kind = forceKinds.get(type);
  if (kind === undefined) {
    const b = new Set(type.list('Behavior').map(x => x.toUpperCase()));
    kind = null;
    for (const [flag, k] of FORCE_KINDS)
      if (b.has(flag)) {
        kind = k;
        break;
      }
    forceKinds.set(type, kind);
  }
  return kind;
}

function newFleet(fleets, planet, owner) {
  const f = { owner, units: [], planet, pos: null, path: [], dest: -1, leg: null };
  fleets.push(f);
  return f;
}

export function placeStartingForce(p, owner, type, fleets, depth = 0, seen = new Set()) {
  const kind = forceKind(type),
    open = surfaceReachable(p);
  if (seen.has(type) || (!open && ['skip', 'ground structure'].includes(kind))) return undefined;
  seen.add(type);
  let record;
  if (kind === 'station') {
    p.station = type;
    p.stationOwner = owner;
    p.spaceLevel = type.num('Base_Level', 0);
  } else if (kind === 'ground structure') {
    if (open && !(p.groundLevel > 5)) p.groundStructures.push((record = { type, owner }));
  } else if (kind === 'orbital structure') {
    if (!(p.spaceLevel > 5)) p.orbitalStructures.push((record = { type, owner }));
  } else if (kind === 'company') {
    const transport = db.type(type.list('Company_Transport_Unit')[0]);
    const units = type
      .list('Company_Units')
      .map(n => db.type(n))
      .filter(Boolean);
    const hostile = fleets.some(
      f =>
        f.planet === planetIndexOf(p) &&
        !f.leg &&
        !allied(f.owner, owner) &&
        f.units.some(u => !u.dead && !strategicStealth(u, f.owner))
    );
    const orbit = units.some(u => u.bool('Always_Spawn_In_Orbit')) && (strategicStealth({ type }) || !hostile);
    const surface = p.garrison.filter(u => !u.dead && !strategicStealth(u)).length;
    if (open && !orbit && surface < db.constants.num('Max_Ground_Forces_On_Planet', 10))
      p.garrison.push((record = { type, owner }));
    else {
      const fleet = newFleet(fleets, planetIndexOf(p), owner);
      if (transport && strategicStealth({ type }) && !strategicStealth({ type: transport }))
        fleet.slot = [1, 2].find(s => !fleets.some(f => f !== fleet && f.planet === planetIndexOf(p) && !f.leg && (f.slot ?? 0) === s)) ?? 0;
      fleet.units.push((record = { type: transport || type, carries: type, group: (p.fleetSeq = (p.fleetSeq || 0) + 1) }));
      enteredOrbit(p, owner, [record]);
    }
  } else if (kind === 'squadron' || kind === 'starship') {
    enteredOrbit(p, owner, []);
    newFleet(fleets, planetIndexOf(p), owner).units.push((record = { type, group: (p.fleetSeq = (p.fleetSeq || 0) + 1) }));
  }
  const extra = db.type(type.str('Create_Additional_Object'));
  if (extra) placeStartingForce(p, owner, extra, fleets, depth + 1, seen);
  return record;
}
const planetIndexOf = p => p.index;

export function replaceFirstFleet(g, p) {
  const here = g.fleets.filter(f => f.planet === p.index && !f.leg && f.units.length),
    first = here[0];
  if (!first) return null;
  const group = first.units[0].group,
    units = group === undefined ? first.units.slice() : first.units.filter(u => u.group === group),
    old = first.slot ?? 0;
  let moving = first;
  if (units.length < first.units.length) {
    first.units = first.units.filter(u => !units.includes(u));
    moving = { owner: first.owner, units, planet: first.planet, pos: null, path: [], dest: -1, leg: null };
  } else g.fleets.splice(g.fleets.indexOf(first), 1);
  const held = s => g.fleets.some(f => f !== moving && f.planet === p.index && !f.leg && f.owner === first.owner && f.units.length && (f.slot ?? 0) === s);
  moving.slot = [old, 1, 2, 0].find(s => s >= 0 && s <= 2 && !held(s)) ?? 0;
  g.fleets.push(moving);
  return moving;
}
export function startingGalaxy(data, campaign) {
  setDiplomacy(null);
  const c = campaign;
  const planets = [],
    byName = new Map();
  for (const n of c.list('Locations')) {
    const type = db.type(n);
    if (!type || byName.has(type.name.toUpperCase())) continue;
    const p = {
      type,
      name: type.name,
      pos: vec3(type, 'Galactic_Position'),
      background: type.bool('In_Background') || !type.list('Behavior').some(b => same(b, 'PLANET')),
      selectable: type.list('Behavior').some(b => same(b, 'SELECTABLE')),
      owner: null,
      forces: [],
      index: planets.length,
      revealed: false,
      restricted: false,
      currentCorruption: -1,
      creditSiphonOwner: -1
    };
    byName.set(type.name.toUpperCase(), planets.length);
    planets.push(p);
  }
  const at = n => byName.get(String(n).trim().toUpperCase());
  for (const [name, value] of c.tuples('Corruption_Level_Override')) {
    const p = planets[at(name)];
    if (p) p.currentCorruption = +value >= 1 ? 3 : -1;
  }

  const routes = [];
  for (const n of c.list('Trade_Routes')) {
    const r = data.routes.get(n.toUpperCase());
    if (!r) continue;
    const a = at(r.str('Point_A')),
      b = at(r.str('Point_B'));
    if (a === undefined || b === undefined) continue;
    routes.push({ type: r, a, b });
  }

  const perFaction = k => new Map(c.tuples(k).map(t => [t[0].toUpperCase(), t.slice(1)]));
  const credits = perFaction('Starting_Credits'),
    tech = perFaction('Starting_Tech_Level'),
    maxTech = perFaction('Max_Tech_Level');
  const ai = perFaction('AI_Player_Control'),
    home = perFaction('Home_Location');

  const neutral = [...db.factions.values()].find(f => f.bool('Is_Neutral'));
  for (const p of planets) {
    p.owner = neutral ? neutral.name : null;
    p.station = null;
    p.groundStructures = [];
    p.orbitalStructures = [];
    p.garrison = [];
    p.production = { space: [], ground: [] };
    p.radius = p.type.num('Scale_Factor', 1) * PLANET_RADIUS;
  }
  for (const [, pl, typeName] of c.tuples('Special_Case_Production')) {
    const p = planets[at(pl)],
      type = db.type(typeName);
    if (p && type?.bool('Build_Requires_Initial_Placement')) (p.specialProduction ||= []).push(type.name.toUpperCase());
  }
  const fleets = [];
  const startingForces = c.tuples('Starting_Forces').map(([f, pl, typeName], order) => ({ f, at: at(pl), typeName, order }));
  // Forces are placed planet by planet, but a script listing them (Find_All_Objects_Of_Type) sees them in the order
  // the campaign file gives them; `born` keeps that order.
  // Keep the first non-ship faction as residual influence if no placed force controls the planet.
  // Ships only count through orbital control, so stealthed setup markers leave empty worlds neutral.
  const claimed = new Set();
  for (const [f, pl, typeName, order] of planets.flatMap((_, i) =>
    startingForces.filter(e => e.at === i).map(e => [e.f, i, e.typeName, e.order])
  )) {
    const p = planets[pl],
      type = db.type(typeName),
      fac = db.faction(f);
    if (!p || !type || !fac) continue;
    p.forces.push({ faction: fac.name, type });
    const orbitOnly = ['starship', 'squadron'].includes(forceKind(type));
    if (!claimed.has(pl) && !orbitOnly) {
      claimed.add(pl);
      p.owner = fac.name;
    }
    const record = placeStartingForce(p, fac.name, type, fleets, 0);
    if (record) record.born = order;
  }
  const factions = new Set([...credits.keys(), ...ai.keys(), ...home.keys()]);
  const players = [...factions]
    .filter(f => db.faction(f))
    .map(f => ({
      faction: db.faction(f).name,
      ai: ai.has(f) ? ai.get(f)[0] : null,
      credits: +(credits.get(f) || [0])[0] || 0,
      tech: +(tech.get(f) || [0])[0] || 0,
      maxTech: maxTech.has(f) ? +maxTech.get(f)[0] || 0 : 5,
      home: home.has(f) ? (at(home.get(f)[0]) ?? -1) : -1,
      unlockedTypes: [],
      lockedTypes: [],
      disabledTypes: [],
      builtCounts: {},
      blackMarket: [],
      corruptionMissions: Array(8).fill(0),
      advisorHints: advisorHintFlags(),
      advisorHintIndex: 0,
      advisorHintFrame: 90
    }));
  const reach = offLaneReach();
  const links = planets.map(() => []);
  const dist = (a, b) => Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]);
  for (let i = 0; i < planets.length; i++)
    for (let j = i + 1; j < planets.length; j++) {
      if (planets[i].background || planets[j].background) continue;
      const route = routes.find(r => (r.a === i && r.b === j) || (r.a === j && r.b === i)) || null,
        d = dist(planets[i], planets[j]);
      if (!route && d > reach) continue;
      const cost = route ? d / (route.type.num('HS_Speed_Factor', 1) || 1) : d;
      links[i].push({ to: j, route, cost });
      links[j].push({ to: i, route, cost });
    }
  for (const p of players) unlockBelowTech(p);
  const galaxy = {
    campaign: c,
    planets,
    routes,
    links,
    fleets,
    players,
    active: c.str('Starting_Active_Player'),
    autoReveal: c.has('Planet_Auto_Reveal') ? c.bool('Planet_Auto_Reveal') : undefined,
    aiPathfinders: db.constants.bool('Initially_Enable_AI_Fleet_Pathfinder'),
    time: 0,
    fiscal: null
  };
  // Resolve control before scripts run. Correcting a mixed start later counts as a
  // conquest and can end a campaign while the player is still choosing a faction.
  const orbit = stationaryFleetsByPlanet(fleets);
  for (const planet of planets) {
    if (!planet.background) planet.owner = presenceController(galaxy, planet, orbit.get(planet.index)).owner;
    if (planet.owner && db.faction(planet.owner)?.bool('Benefits_From_Corruption') && (planet.currentCorruption ?? -1) === -1)
      planet.currentCorruption = 3;
  }
  return galaxy;
}

export function isHumanFaction(g, faction) {
  const id = String(faction || '').toUpperCase();
  return !!id && (g.humans ? g.humans.includes(id) : id === String(g.active || '').toUpperCase());
}

const visibilitySnapshot = v => ({
  viewer: v.viewer,
  clock: v.clock,
  planets: v.planets.map(p => ({
    discovered: p?.discovered,
    revealFrames: p?.revealFrames,
    rememberedOwner: p?.rememberedOwner,
    mask: p?.mask || 0
  }))
});
const visibilityState = v => ({ viewer: v.viewer, clock: v.clock || 0, planets: (v.planets || []).map(p => ({ ...p })) });

// every fleet and unit record gets an id that multiplayer orders name, since array positions shift before an order runs;
// the campaign host assigns them before publishing new objects
// Give each shared tick its own range. A temporary fleet that vanishes before the next
// tick must not shift all subsequent order targets. Larger spawns take more whole ranges.
const IDS_PER_TICK = 1024;
export function stampIds(g, endOfTick = false) {
  const seen = new Set();
  let next = Math.max(1, g.nextId || 1);
  const first = next;
  const history = g.recentAssignments;
  const stamp = (record, planet, owner) => {
    if (!Number.isInteger(record.nid) || record.nid <= 0 || seen.has(record.nid)) {
      record.nid = next++;
      // A fleet may merge before the desync report arrives. Keep its identity without retaining any game objects.
      if (history) {
        const name = record.units ? 'fleet ' + (record.units[0]?.type?.name || '') : record.type?.name;
        history.push([record.nid, g.time, planet, record.owner || owner, name]);
      }
    } else if (record.nid >= next) next = record.nid + 1;
    seen.add(record.nid);
  };
  for (const fleet of g.fleets) {
    stamp(fleet, fleet.planet, fleet.owner);
    for (const unit of fleet.units) stamp(unit, fleet.planet, fleet.owner);
  }
  for (const planet of g.planets)
    for (const records of [planet.garrison, planet.groundStructures, planet.orbitalStructures])
      for (const unit of records) stamp(unit, planet.index, planet.owner);
  if (history?.length > 128) history.splice(0, history.length - 128);
  g.nextId = endOfTick ? first + Math.max(1, Math.ceil((next - first) / IDS_PER_TICK)) * IDS_PER_TICK : next;
}

// Every galactic object of a type with a name list gets its name once, the first step it exists, in the same order
// on every machine; null marks one that was looked at and has none.
export function nameGalacticUnits(g) {
  const name = x => {
    if (x.unitName === undefined) x.unitName = unitNameFor(x.type);
  };
  for (const f of g.fleets) for (const u of f.units) name(u);
  for (const p of g.planets) for (const l of [p.garrison, p.groundStructures, p.orbitalStructures]) for (const u of l) name(u);
}

// `projection` is the map the other players are shown while the game runs. Where a player puts units in the slots of a
// planet (guiIndex) is that player's own view, so it stays out of it.
export function snapshotGalaxy(g, { projection = false } = {}) {
  const n = t => (t ? t.name : null),
    list = l =>
      l.map(x => [
        x.type.name,
        x.owner,
        x.markerId ?? -1,
        {
          checkContestedSpace: x.checkContestedSpace,
          ...(x.nid ? { nid: x.nid } : {}),
          ...(x.unitName ? { unitName: x.unitName } : {}),
          ...(x.detectNext ? { detectNext: { ...x.detectNext } } : {}),
          ...(!projection && Number.isInteger(x.guiIndex) ? { guiIndex: x.guiIndex } : {}),
          ...(x.speedScale ? { speedScale: x.speedScale } : {}),
          ...(x.noAI ? { noAI: true } : {}),
          ...(Number.isInteger(x.viewer) ? { viewer: x.viewer } : {})
        }
      ]);
  return {
    campaign: g.campaign.name,
    ...(g.humans ? { humans: g.humans.slice() } : {}),
    ...(g.interfaceViews ? { interfaceViews: structuredClone(g.interfaceViews) } : {}),
    time: g.time || 0,
    ...(g.nextId ? { nextId: g.nextId } : {}),
    ...(g.madeTypes?.length ? { madeTypes: structuredClone(g.madeTypes) } : {}),
    unitNames: unitNamesState(),
    sabotageOff: !!g.sabotageOff,
    victoryMovies: !!g.victoryMovies,
    fiscal: g.fiscal ? { ...g.fiscal } : null,
    retreatDisabled: retreatDisabledList(),
    ...(projection ? {} : {
      ai: g.aiSnapshot?.() ?? g.aiSaved ?? null,
      story: g.storySnapshot?.() ?? g.storySaved ?? null,
      storyLua: g.storyLuaReady ?? g.storyLuaSnapshot?.() ?? g.storyLuaSaved ?? null,
      scriptUI: g.scriptUISnapshot?.() ?? g.scriptUISaved ?? null,
      screenText: g.screenTextSnapshot?.() ?? g.screenTextSaved ?? null,
      hostState: g.hostSnapshot?.() ?? g.hostSaved ?? null,
      storyFlags: g.storyFlagSnapshot?.() ?? g.storyFlagsSaved ?? null,
      victory: g.victorySnapshot?.() ?? g.victorySaved ?? null,
      log: g.log ? structuredClone(g.log) : null,
      displayFilters: g.displayFilters || 0,
    }),
    autoReveal: g.autoReveal,
    ...(g.campaignAutoResolve !== undefined ? { campaignAutoResolve: g.campaignAutoResolve } : {}),
    ...(g.groundAutoResolve !== undefined ? { groundAutoResolve: !!g.groundAutoResolve } : {}),
    ...(g.storyBonus ? { storyBonus: g.storyBonus } : {}),
    ...(g.randomEvents !== undefined ? { randomEvents: !!g.randomEvents } : {}),
    ...(g.battleModes && Object.values(g.battleModes).some(Boolean) ? { battleModes: { ...g.battleModes } } : {}),
    ...(g.landPopCap ? { landPopCap: g.landPopCap } : {}),
    ...(g.spacePopCap ? { spacePopCap: g.spacePopCap } : {}),
    ...(g.storyFogOff ? { storyFogOff: true } : {}),
    cheats: galaxyCheatRecord(g) || undefined,
    aiPathfinders: !!g.aiPathfinders,
    ...(g.diplomacy ? { diplomacy: { ...g.diplomacy } } : {}),
    visibility: g.visibility
      ? {
          ...visibilitySnapshot(g.visibility),
          ...(g.visibilityByFaction
            ? {
                byFaction: Object.fromEntries(
                  Object.entries(g.visibilityByFaction)
                    .filter(([, v]) => v)
                    .map(([k, v]) => [k, visibilitySnapshot(v)])
                )
              }
            : {})
        }
      : null,
    players: g.players.map(p => ({
      faction: p.faction,
      ai: p.ai,
      credits: p.credits,
      tech: p.tech,
      maxTech: p.maxTech,
      bribeMultiplier: p.bribeMultiplier,
      creditMultiplier: p.creditMultiplier,
      tutorial: !!p.tutorial,
      bounty: p.bounty || 0,
      captureRewards: (p.captureRewards || []).slice(),
      lastSpaceDefense: p.lastSpaceDefense,
      lastGroundDefense: p.lastGroundDefense,
      lastSpaceAttack: p.lastSpaceAttack,
      lastGroundAttack: p.lastGroundAttack,
      advisorHints: advisorHintFlags(p.advisorHints),
      advisorHintIndex: p.advisorHintIndex || 0,
      advisorHintFrame: p.advisorHintFrame ?? 90,
      unlockedTypes: (p.unlockedTypes || []).slice(),
      lockedTypes: (p.lockedTypes || []).slice(),
      disabledTypes: (p.disabledTypes || []).slice(),
      builtCounts: { ...p.builtCounts },
      blackMarket: (p.blackMarket || []).slice(),
      ...(p.abilityOverrides ? { abilityOverrides: { ...p.abilityOverrides } } : {}),
      ...(p.reinforcementsDisabled ? { reinforcementsDisabled: true } : {}),
      ...(p.blackMarketTutorial ? { blackMarketTutorial: true } : {}),
      ...(p.sabotageTutorial ? { sabotageTutorial: true } : {}),
      corruptionMissions: (p.corruptionMissions || Array(8).fill(0)).slice()
    })),
    planets: g.planets.map(p => ({
      owner: p.owner,
      revealed: !!p.revealed,
      restricted: !!p.restricted,
      ...(p.modelHidden ? { modelHidden: true } : {}),
      ...(p.storyRevealed !== undefined ? { storyRevealed: !!p.storyRevealed } : {}),
      marketRestricted: !!p.marketRestricted,
      invasionEnabled: p.invasionEnabled !== false,
      currentCorruption: p.currentCorruption ?? -1,
      ...(p.spawnOverrides ? { spawnOverrides: { ...p.spawnOverrides } } : {}),
      ...(p.statCreditValue !== undefined ? { statCreditValue: p.statCreditValue } : {}),
      ...(p.statPolitical !== undefined ? { statPolitical: p.statPolitical } : {}),
      ...(p.statMaxStarbase !== undefined ? { statMaxStarbase: p.statMaxStarbase } : {}),
      creditSiphonOwner: p.creditSiphonOwner ?? -1,
      corruption: {
        kind: p.corruptionKind || null,
        pending: p.corruptionPending ?? -1,
        start: p.corruptionStart || 0,
        end: p.corruptionEnd || 0,
        last: p.corruptionLast || 0,
        hologram: p.showCorruptionHologram !== false,
        restricted: !!p.corruptionRestricted,
        abilities: !!p.abilitiesRestricted,
        sabotage: !!p.sabotageRestricted
      },
      siphon: { pct: p.creditSiphonPct || 0, end: p.creditSiphonEnd || 0, amount: p.creditSiphonAmount || 0, found: !!p.creditSiphonFound, type: p.creditSiphonType || null },
      piracy: p.piracy || 0,
      ...(p.politicalEffects?.length ? { politicalEffects: p.politicalEffects.map(e => ({ ...e })) } : {}),
      sabotageCount: p.sabotageCount || 0,
      ...(p.fleetSeq ? { fleetSeq: p.fleetSeq } : {}),
      incomeHaltUntil: p.incomeHaltUntil || 0,
      incomeMult: p.incomeMult ?? 1,
      gambling: p.gambling ? { ...p.gambling } : null,
      station: n(p.station),
      stationOwner: p.stationOwner || null,
      spaceLevel: p.spaceLevel || 0,
      lastSpaceConflict: p.lastSpaceConflict,
      destroyed: !!p.destroyed,
      killedHeroes: structuredClone(p.killedHeroes || []),
      extra: {
        finalBlowOwner: p.finalBlowOwner,
        ownerSeen: p.ownerSeen,
        conversionTime: p.conversionTime,
        lastGroundConflict: p.lastGroundConflict,
        groundBaseOwner: p.groundBaseOwner,
        structureSlots: p.structureSlots,
        groundLevel: p.groundLevel,
        corruptionOwner: p.corruptionOwner,
        incomeHalted: p.incomeHalted
      },
      politicalOwner: p.politicalOwner,
      politicalTargetOwner: p.politicalTargetOwner,
      politicalValue: p.politicalValue,
      tacticalStructures: (p.tacticalStructures || []).map(u => ({
        type: u.type.name,
        owner: u.owner,
        position: u.position.slice()
      })),
      ground: list(p.groundStructures),
      orbital: list(p.orbitalStructures),
      garrison: list(p.garrison),
      visibilityModifiers: p.visibilityModifiers?.map(m => ({ ...m })),
      ...(p.upgrades?.length ? { upgrades: p.upgrades.map(u => ({ ...u })) } : {}),
      production: Object.fromEntries(['space', 'ground'].map(k => [k, p.production[k].map(q => ({ ...q, type: n(q.type) }))]))
    })),
    fleets: g.fleets.map(f => ({
      ...(f.nid ? { nid: f.nid } : {}),
      owner: f.owner,
      planet: f.planet,
      ...(f.slot !== undefined ? { slot: f.slot } : {}),
      ...(f.destinationSlot !== undefined ? { destinationSlot: f.destinationSlot } : {}),
      ...(f.humanOrder ? { humanOrder: true } : {}),
      ...(f.playerOrder ? { playerOrder: true } : {}),
      ...(f.routed !== undefined ? { routed: f.routed } : {}),
      ...(f.aiStatus !== undefined ? { aiStatus: f.aiStatus } : {}),
      ...(f.raid !== undefined ? { raid: f.raid } : {}),
      ...(f.landOn !== undefined ? { landOn: f.landOn } : {}),
      ...(f.departSlot !== undefined ? { departSlot: f.departSlot } : {}),
      units: f.units.map(u => [
        u.type.name,
        n(u.carries),
        u.markerId ?? -1,
        {
          checkContestedSpace: u.checkContestedSpace,
          ...(u.nid ? { nid: u.nid } : {}),
          ...(u.unitName ? { unitName: u.unitName } : {}),
          ...(u.kept ? { kept: { ...u.kept, ...(u.kept.points ? { points: u.kept.points.slice() } : {}) } } : {}),
          ...(u.raiding ? { raiding: true } : {}),
          ...(u.owner ? { owner: u.owner } : {}),
          ...(u.pathfinder ? { pathfinder: true } : {}),
          ...(!projection && Number.isInteger(u.guiIndex) ? { guiIndex: u.guiIndex } : {}),
          ...(u.speedScale ? { speedScale: u.speedScale } : {}),
          ...(u.group !== undefined ? { group: u.group } : {}),
          ...(u.pendingAbility !== undefined ? { pendingAbility: u.pendingAbility } : {}),
          ...(u.pendingAbilityBy !== undefined ? { pendingAbilityBy: u.pendingAbilityBy } : {}),
          ...(u.noAI ? { noAI: true } : {}),
          ...(u.detectNext ? { detectNext: { ...u.detectNext } } : {})
        }
      ]),
      path: f.path.slice(),
      dest: f.dest,
      leg: f.leg ? { a: f.leg.a, b: f.leg.b, from: f.leg.from, to: f.leg.to, dir: f.leg.dir, speed: f.leg.speed, t: f.leg.t } : null,
      pos: f.pos ? f.pos.slice() : null
    }))
  };
}

export function applyGalaxy(g, s) {
  const t = name => (name ? db.type(name) || null : null),
    list = l => l.map(([n, owner, markerId = -1, flags = {}]) => ({ type: t(n), owner, markerId, ...flags })).filter(x => x.type);
  // before anything is looked up by its type
  useMadeTypes(s.madeTypes);
  if (s.madeTypes?.length) g.madeTypes = structuredClone(s.madeTypes);
  else delete g.madeTypes;
  g.time = s.time || 0;
  restoreUnitNames(s.unitNames);
  if (s.nextId) g.nextId = s.nextId;
  else delete g.nextId;
  g.diplomacy = s.diplomacy ? { ...s.diplomacy } : undefined;
  setDiplomacy(g.diplomacy);
  g.sabotageOff = !!s.sabotageOff;
  g.victoryMovies = !!s.victoryMovies;
  if (s.humans) g.humans = s.humans.slice();
  g.aiSaved = s.ai || null;
  g.storySaved = s.story || null;
  g.storyLuaSaved = s.storyLua || null;
  g.scriptUISaved = s.scriptUI || null;
  g.screenTextSaved = s.screenText || null;
  g.hostSaved = s.hostState || null;
  g.storyFlagsSaved = s.storyFlags || null;
  setRetreatDisabledList(s.retreatDisabled);
  g.victorySaved = s.victory || null;
  g.fiscal = s.fiscal ? { ...s.fiscal } : null;
  g.log = s.log ? structuredClone(s.log) : null;
  g.displayFilters = s.displayFilters || 0;
  if (Object.hasOwn(s, 'autoReveal')) g.autoReveal = s.autoReveal;
  if (Object.hasOwn(s, 'campaignAutoResolve')) g.campaignAutoResolve = s.campaignAutoResolve;
  if (Object.hasOwn(s, 'groundAutoResolve')) g.groundAutoResolve = !!s.groundAutoResolve;
  if (s.storyBonus) g.storyBonus = s.storyBonus;
  if (Object.hasOwn(s, 'randomEvents')) g.randomEvents = !!s.randomEvents;
  g.battleModes = { ...s.battleModes };
  g.landPopCap = s.landPopCap | 0;
  g.spacePopCap = s.spacePopCap | 0;
  g.cheatFlags = galaxyCheatFlags(s.cheats);
  if (s.storyFogOff) g.storyFogOff = true;
  else delete g.storyFogOff;
  if (Object.hasOwn(s, 'aiPathfinders')) g.aiPathfinders = !!s.aiPathfinders;
  g.visibility = s.visibility ? visibilityState(s.visibility) : null;
  if (s.interfaceViews) g.interfaceViews = structuredClone(s.interfaceViews);
  else delete g.interfaceViews;
  g.visibilityByFaction = s.visibility?.byFaction
    ? Object.fromEntries(Object.entries(s.visibility.byFaction).map(([k, v]) => [k, visibilityState(v)]))
    : undefined;
  for (const saved of s.players || []) {
    const player = g.players.find(p => p.faction === saved.faction);
    if (player) {
      if (Object.hasOwn(saved, 'ai')) player.ai = saved.ai;
      player.lastSpaceDefense = saved.lastSpaceDefense ?? undefined;
      player.lastGroundDefense = saved.lastGroundDefense ?? undefined;
      player.lastSpaceAttack = saved.lastSpaceAttack ?? undefined;
      player.lastGroundAttack = saved.lastGroundAttack ?? undefined;
      player.advisorHints = advisorHintFlags(saved.advisorHints);
      player.advisorHintIndex = saved.advisorHintIndex || 0;
      player.advisorHintFrame = saved.advisorHintFrame ?? 90;
      player.credits = saved.credits;
      player.captureRewards = (saved.captureRewards || []).slice();
      if (saved.tech !== undefined) {
        player.maxTech = saved.maxTech;
        player.tech = saved.tech;
      }
      if (saved.bribeMultiplier !== undefined) player.bribeMultiplier = saved.bribeMultiplier;
      if (saved.creditMultiplier !== undefined) player.creditMultiplier = saved.creditMultiplier;
      player.tutorial = !!saved.tutorial;
      player.bounty = saved.bounty || 0;
      player.unlockedTypes = (saved.unlockedTypes || []).slice();
      player.lockedTypes = (saved.lockedTypes || []).slice();
      player.disabledTypes = (saved.disabledTypes || []).slice();
      player.builtCounts = { ...saved.builtCounts };
      player.blackMarket = (saved.blackMarket || []).slice();
      player.blackMarketTutorial = !!saved.blackMarketTutorial;
      player.sabotageTutorial = !!saved.sabotageTutorial;
      if (saved.abilityOverrides) {
        player.abilityOverrides = { ...saved.abilityOverrides };
        overrideState.any = true;
      }
      else delete player.abilityOverrides;
      if (saved.reinforcementsDisabled) player.reinforcementsDisabled = true;
      else delete player.reinforcementsDisabled;
      player.corruptionMissions = (saved.corruptionMissions || Array(8).fill(0)).slice();
    }
  }
  s.planets.forEach((sp, i) => {
    const p = g.planets[i];
    if (!p) return;
    p.owner = sp.owner;
    p.station = t(sp.station);
    p.stationOwner = sp.stationOwner;
    p.spaceLevel = sp.spaceLevel;
    p.lastSpaceConflict = sp.lastSpaceConflict ?? undefined;
    p.destroyed = !!sp.destroyed;
    p.killedHeroes = structuredClone(sp.killedHeroes || []);
    for (const [k, v] of Object.entries(sp.extra || {})) {
      if (v !== undefined) p[k] = v;
      else delete p[k];
    }
    p.politicalOwner = sp.politicalOwner;
    p.politicalTargetOwner = sp.politicalTargetOwner;
    p.politicalValue = sp.politicalValue;
    p.politicalChecked = -1;
    p.tacticalStructures = (sp.tacticalStructures || []).flatMap(u => {
      const type = t(u.type);
      return type ? [{ ...u, type, position: u.position.slice() }] : [];
    });
    p.revealed = !!sp.revealed;
    p.restricted = !!sp.restricted;
    p.modelHidden = !!sp.modelHidden;
    if (sp.storyRevealed !== undefined) p.storyRevealed = !!sp.storyRevealed;
    else delete p.storyRevealed;
    p.marketRestricted = !!sp.marketRestricted;
    p.invasionEnabled = sp.invasionEnabled !== false;
    p.currentCorruption = sp.currentCorruption ?? -1;
    p.spawnOverrides = sp.spawnOverrides ? { ...sp.spawnOverrides } : undefined;
    for (const k of ['statCreditValue', 'statPolitical', 'statMaxStarbase'])
      if (sp[k] !== undefined) p[k] = sp[k];
      else delete p[k];
    p.creditSiphonOwner = sp.creditSiphonOwner ?? -1;
    p.corruptionKind = sp.corruption?.kind || null;
    p.corruptionPending = sp.corruption?.pending ?? -1;
    p.corruptionStart = sp.corruption?.start || 0;
    p.corruptionEnd = sp.corruption?.end || 0;
    p.corruptionLast = sp.corruption?.last || 0;
    p.showCorruptionHologram = sp.corruption?.hologram !== false;
    p.corruptionRestricted = !!sp.corruption?.restricted;
    p.abilitiesRestricted = !!sp.corruption?.abilities;
    p.sabotageRestricted = !!sp.corruption?.sabotage;
    p.creditSiphonPct = sp.siphon?.pct || 0;
    p.creditSiphonEnd = sp.siphon?.end || 0;
    p.creditSiphonAmount = sp.siphon?.amount || 0;
    p.creditSiphonFound = !!sp.siphon?.found;
    p.creditSiphonType = sp.siphon?.type || null;
    p.piracy = sp.piracy || 0;
    p.politicalEffects = (sp.politicalEffects || []).map(e => ({ ...e }));
    p.sabotageCount = sp.sabotageCount || 0;
    if (sp.fleetSeq) p.fleetSeq = sp.fleetSeq;
    p.incomeHaltUntil = sp.incomeHaltUntil || 0;
    p.incomeMult = sp.incomeMult ?? 1;
    p.gambling = sp.gambling ? { ...sp.gambling } : null;
    p.visibilityModifiers = sp.visibilityModifiers?.map(m => ({ ...m }));
    p.upgrades = sp.upgrades?.map(u => ({ ...u })) || [];
    p.groundStructures = list(sp.ground);
    p.orbitalStructures = list(sp.orbital);
    p.garrison = list(sp.garrison);
    p.production = Object.fromEntries(
      ['space', 'ground'].map(k => [k, (sp.production?.[k] || []).map(q => ({ ...q, type: t(q.type) })).filter(q => q.type)])
    );
  });
  g.fleets = s.fleets
    .map(f => ({
      ...(f.nid ? { nid: f.nid } : {}),
      owner: f.owner,
      planet: f.planet,
      ...(f.slot !== undefined ? { slot: f.slot } : {}),
      ...(f.destinationSlot !== undefined ? { destinationSlot: f.destinationSlot } : {}),
      ...(f.humanOrder ? { humanOrder: true } : {}),
      ...(f.playerOrder ? { playerOrder: true } : {}),
      ...(f.routed !== undefined ? { routed: f.routed } : {}),
      ...(f.aiStatus !== undefined ? { aiStatus: f.aiStatus } : {}),
      ...(f.raid !== undefined ? { raid: f.raid } : {}),
      ...(f.landOn !== undefined ? { landOn: f.landOn } : {}),
      ...(f.departSlot !== undefined ? { departSlot: f.departSlot } : {}),
      units: f.units
        .map(([a, b, markerId = -1, flags = {}]) => ({ type: t(a), carries: t(b) || undefined, markerId, ...flags }))
        .filter(u => u.type),
      path: f.path || [],
      dest: f.dest ?? -1,
      leg: f.leg,
      pos: f.pos
    }))
    .filter(f => f.units.length);
}
