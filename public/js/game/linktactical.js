import { retreatGround } from './fleetretreat.js';
import { db, autoColors } from '../gamedata.js';
import { snapshotGalaxy, stampIds } from './galaxy.js';
import { carriedCompany, companySpaceForm } from './invasion.js';
import { ridesFlagship } from './campaignbattle.js';
import { destroyPlanet } from './planetdestruction.js';
import { StoryFlags } from './storyflags.js';
import { adjustCredits } from './galacticeconomy.js';
import { missionResult } from './galacticcorruption.js';
import { defeatHeroStory } from './galacticbattleevents.js';
import { orbitBombingRun } from './galacticautoresolve.js';
import { takeBattleGlobalValues } from './globalvalues.js';
import { campaignPowers, campaignFog, campaignReinforcementsOff, replayGalaxyRewards, takeBattlePowers } from './battlepowers.js';
import { shipOwner } from './galacticowner.js';
import { battlePopulationFree } from './cheats.js';
import { battleUnits } from './battleunits.js';
const key = s => String(s || '').toUpperCase();
const integer = (s, d = 0) => (s === undefined || s === '' ? d : parseInt(s, 10) || 0);
export function readLinkedTactical(game, params) {
  if (params.slice(0, 5).length < 5 || [0, 1, 2, 3, 4].some(i => !params[i])) return null;
  const g = game.galaxy,
    planet = g.planets.find(p => key(p.name) === key(params[0]));
  const attacker = g.players.find(p => key(p.faction) === key(params[2]))?.faction;
  if (!planet || !attacker) return null;
  if (params[1] === 'EITHER') return null;
  const mode = params[1] === 'SPACE' ? 'space' : 'land';
  let defender = g.players.find(p => key(p.faction) === key(params[4]))?.faction;
  if (!defender)
    defender =
      mode === 'space'
        ? g.fleets.find(f => f.planet === planet.index && !f.leg && key(f.owner) !== key(attacker) && f.units.some(u => !u.dead))?.owner ||
          planet.stationOwner ||
          planet.owner
        : planet.owner;
  if (!defender || key(defender) === key(attacker)) return null;
  return {
    planet: planet.index,
    mode,
    attacker,
    defender,
    map: params[3],
    hero: db.type(params[5])?.name || '',
    plot: params[6] || '',
    sandbox: !!integer(params[7]),
    cinematic: integer(params[8], 1),
    faded: !!integer(params[9]),
    letterbox: !!integer(params[10]),
    resolution: { RETREAT_PLAYER: 1, RETREAT_AI: 2, DESTROY_AI: 3 }[params[11]] || 3,
    pending: !!integer(params[12], 1),
    pathfinder: !!integer(params[13], 1)
  };
}

export function linkedTacticalSetup(game, request) {
  const g = game.galaxy,
    p = g.planets[request.planet],
    space = request.mode === 'space',
    owners = [request.attacker, request.defender];
  stampIds(g);
  // In multiplayer every machine builds the same setup: the two sides in order, each played by its own people when
  // human (the battle binds them to their machines); alone, the local player comes first.
  const net = !!game.setup.net,
    humanSide = faction => (net ? game.isHuman(faction) : faction === game.me);
  const teamFactions = owners.slice();
  if (!net && !teamFactions.includes(game.me)) teamFactions.push(game.me);
  const order = net ? owners.slice() : [game.me, ...teamFactions.filter(n => n !== game.me)],
    players = order.map((f, i) => ({
      human: net ? humanSide(f) : i === 0,
      team: teamFactions.indexOf(f),
      auto: true,
      color: (net ? teamFactions.indexOf(f) : i) ? '#e0352b' : '#3686f2',
      difficulty: game.setup.difficulty || 'medium',
      ...(net ? { faction: f } : {})
    }));
  const side = owner => order.indexOf(owner),
    participants = new Map();
  const add = (gid, record, owner, kind) => {
    participants.set(gid, { record, owner, kind });
    const company = carriedCompany(record),
      form = space && company && companySpaceForm(company),
      missionHero = space && company && key(company.name) === key(request.hero);
    return {
      gid,
      ...(record.nid ? { nid: record.nid } : {}),
      type: (form || (space ? record.type : company || record.type)).name,
      // a hero who rides the ship (Tyber Zann in his shuttle) comes along as its passenger, as in a galactic battle
      ...(form || missionHero || (space && company && ridesFlagship(company)) ? { company: company.name } : {}),
      markerId: record.markerId ?? -1,
      ...(request.invasionIds?.includes(gid) ? { lead: true } : {}),
      pathfinder: !!record.pathfinder
    };
  };
  const units = (owner, defender = false) => {
    if (!request.sandbox || !humanSide(owner)) return [];
    const garrison = () => p.garrison.flatMap((u, i) => (u.owner === owner && !u.dead ? [add('g:' + i, u, owner, 'garrison')] : []));
    if (!space && defender) return garrison();
    // An empty planet is taken the moment the troops land, before the story's STORY_LAND_ON starts its battle
    // (the Empire's Kashyyyk): the troops are on the ground by then and fight for the attacker.
    const landed = !space && p.owner === owner ? garrison() : [];
    return landed.concat(g.fleets.flatMap((f, fi) =>
      f.planet === p.index && !f.leg
        ? f.units.flatMap((u, ui) =>
            !u.dead && shipOwner(u, f) === owner && (space || carriedCompany(u)) ? [add(fi + ':' + ui, u, owner, 'fleet')] : []
          )
        : []
    ));
  };
  const attacker = { team: 0, side: side(owners[0]), units: units(owners[0]) },
    defender = {
      team: 1,
      side: side(owners[1]),
      units: units(owners[1], true),
      structures: [],
      orbital: [],
      station: null,
      tech: g.players.find(p => p.faction === owners[1])?.tech || 0
    };
  // The story battle's hero (LINK_TACTICAL parameter 6) fights for the attacker in a sandbox battle: the original hands
  // it to the attacker's forces, and mission scripts find it without spawning it (AotR's Endor: Rogue Squadron for the
  // Rebels, the E_TIE_Defender_S scout for the Empire). One already in the attacking fleet is not doubled.
  // A hero company flies as its own ship in space (Boba_Fett_Team is Slave_I there), so that ship counts as the hero too.
  // A company whose units include the hero brings it as well (Tyber_Zann_Team_No_Peacebringer is Tyber_Zann_Passenger
  // on the ground at Bespin).
  const heroType = db.type(request.hero || ''),
    heroShip = space && heroType ? companySpaceForm(heroType) : null,
    holds = name =>
      db
        .type(name || '')
        ?.list('Company_Units')
        .some(n => key(n) === key(request.hero));
  if (
    request.sandbox &&
    request.hero &&
    !attacker.units.some(
      u =>
        key(u.type) === key(request.hero) ||
        key(u.company) === key(request.hero) ||
        (heroShip && key(u.type) === key(heroShip.name)) ||
        holds(u.type) ||
        holds(u.company)
    )
  )
    attacker.units.push({ gid: 'hero', type: request.hero, markerId: -1, pathfinder: false });
  const defending = owners[1];
  if (request.sandbox && humanSide(defending)) {
    if (space) {
      defender.station = p.station?.name || null;
      defender.orbital = p.orbitalStructures.filter(u => u.owner === defending).map(u => u.type.name);
      defender.weapons = (p.groundStructures || [])
        .filter(
          u => !u.dead && u.owner === defending && u.type.bool('Is_Special_Weapon_In_Space') && u.type.num('Special_Weapon_Index', -1) >= 0
        )
        .map(u => u.type.name);
    } else {
      defender.structures = p.groundStructures.flatMap((u, i) => (u.owner === defending ? [add('s:' + i, u, defending, 'structure')] : []));
      defender.tacticalStructures = (p.tacticalStructures || [])
        .filter(u => u.owner === defending)
        .map(u => ({ ...u, type: u.type.name, position: u.position.slice() }));
    }
  }
  const context = space ? game.story?.battleContext(p, owners) : null;
  const storyPlots = [];
  const fog = campaignFog(g, space ? 'space' : 'land');
  // a land battle switches the story fog back on for the battles after it
  if (!space) delete g.storyFogOff;
  const setup = {
    mode: request.mode,
    mapFile: request.map,
    credits: 0,
    popCap: 0,
    popFree: battlePopulationFree(g),
    fog,
    preBuilt: false,
    teamFactions,
    players,
    // the campaign's AI player type of each computer faction (AI_Player_Control), for the players the map adds
    aiPlayerTypes: Object.fromEntries(
      g.players.filter(q => q.ai && !/human/i.test(q.ai)).map(q => [String(q.faction).toUpperCase(), q.ai])
    ),
    linkedTactical: { ...request },
    tacticalStoryPlot: request.plot,
    campaign: {
      planet: p.index,
      planetType: p.type.name,
      campaignName: g.campaign.name,
      difficulty: game.setup.difficulty,
      galaxy: snapshotGalaxy(g),
      sides: owners,
      storyPlots,
      linked: request,
      planetOwner: defender.weapons?.length ? defending : null,
      planetWeapons: defender.weapons || [],
      globalValues: game.globalValues?.() || {},
      // a story battle is fought inside the campaign too, so its AI scripts read galactic values as in any battle
      // (FundTacticalStructures funds the Empire at Bespin from Land_Tactical_Budget_Clamped)
      galacticPerceptions: game.galacticPerceptions?.({ p: p.index }) || {},
      abilityOverrides: campaignPowers(g.players),
      reinforcementsOff: campaignReinforcementsOff(g.players),
      // the players of a story battle are the campaign's own, with their galactic credits
      treasury: game.tacticalTreasury?.({ attacker: request.attacker, defender: request.defender, p: p.index }) || null,
      bombingRun: space ? null : orbitBombingRun(g, p.index, request.attacker),
      attacker,
      defender
    }
  };
  return { setup, participants, context, request };
}

const nameList = s =>
  String(s || '')
    .split(/[\s,|]+/)
    .map(key)
    .filter(Boolean);
const mapMode = s => (key(s) === 'SPACE' ? 'space' : key(s) === 'LAND' || key(s) === 'GROUND' ? 'land' : null);

export function tacticalMapLoad(host, planet, mode) {
  if (!host?.eventTypes || !planet) return;
  const g = host.game.galaxy;
  const places = name => {
    const out = [];
    for (const p of g.planets)
      for (const r of [...(p.groundStructures || []), ...(p.orbitalStructures || []), ...(p.garrison || [])])
        if (!r.dead && (key(r.type.name) === name || key(r.carries?.name) === name)) out.push(p.index);
    for (const f of g.fleets)
      for (const r of f.units) if (!r.dead && (key(r.type.name) === name || key(r.carries?.name) === name)) out.push(f.leg ? -1 : f.planet);
    return out;
  };
  for (const e of [...(host.eventTypes.get('STORY_LOAD_TACTICAL_MAP') || [])]) {
    if (mapMode(e.params[2]) !== mode || !nameList(e.params[0]).includes(key(planet.type.name))) continue;
    const heroes = nameList(e.params[1]);
    if (!heroes.length || heroes.some((h, i) => places(h)[i] === planet.index)) host.fire(e, false, planet);
  }
}

export function takeStoryMap(game, mode) {
  const maps = game.storyMaps;
  const file = maps?.[mode] || '';
  if (maps) maps[mode] = '';
  return file;
}

export function linkedMapLoaded(host, request) {
  if (!host) return;
  const planet = host.game.galaxy.planets[request.planet];
  for (const e of host.eventTypes.get('STORY_LOAD_TACTICAL_MAP') || []) {
    const names = String(e.params[0] || '')
      .split(',')
      .map(n => key(n.trim()));
    if (!names.includes(key(planet.name))) continue;
    const heroes = String(e.params[1] || '')
      .split(',')
      .map(n => key(n.trim()))
      .filter(Boolean);
    if (heroes.length && !heroes.includes(key(request.hero))) continue;
    if ((e.params[2] === 'SPACE') !== (request.mode === 'space')) continue;
    host.fire(e);
  }
}

function removeRecord(game, p, record, owner, killer, refund = false) {
  if (record.dead) return;
  const type = record.carries || record.type;
  game.victory?.heroKilled(record, p, owner, killer);
  const members = [
    type,
    ...type
      .list('Company_Units')
      .map(n => db.type(n))
      .filter(Boolean),
    ...type
      .list('Squadron_Units')
      .map(n => db.type(n))
      .filter(Boolean)
  ];
  for (const t of new Set(members)) defeatHeroStory(game.story, t, p);
  if (refund) refundType(game, type, owner);
  record.dead = true;
  const object = game.story?.objectWrappers?.get(record)?.__object;
  if (object) object.dead = true;
}
function refundType(game, type, owner) {
  const amount = type.num('Build_Cost_Credits', 0),
    adjust = game.ai?.controllers?.get(key(owner))?.adjustment?.credit ?? 1;
  if (amount > 0) adjustCredits(game.galaxy, owner, amount * adjust);
}
export function finishLinkedTactical(game, session, result) {
  const g = game.galaxy,
    request = session.request,
    p = g.planets[request.planet],
    space = request.mode === 'space',
    owners = [request.attacker, request.defender],
    me = request.player ?? game.me;
  const winner = result.winner === 'attacker' ? 0 : 1,
    winning = owners[winner],
    losing = owners[1 - winner],
    humanWin = winning === me;
  if (request.corruption) {
    session.popped = true;
    if (game.story && (result.storyFlags || result.galaxy?.storyFlags))
      game.story.flags = new StoryFlags(result.storyFlags || result.galaxy.storyFlags);
    takeBattleGlobalValues(game.story, result.globalValues);
    takeBattlePowers(game.galaxy.players, result.powers);
    replayGalaxyRewards(game.story, result.galaxyRewards);
    if (result.credits) game.applyTacticalCredits?.(result);
    game.battle = null;
    missionResult(game, request, winner === 0);
    if (game.story) {
      game.story.objectCache = null;
      game.story.reasonCache.clear();
    }
    game.ai?.invalidate();
    game.battles?.dirty.add(p.index);
    game.lastResult = result;
    return { winning, losing };
  }
  if (space) {
    const combat = { ...result, sides: owners };
    game.victory?.superweaponBattle(combat);
    result = { ...result, alive: combat.alive, superweaponDestroyed: combat.superweaponDestroyed };
  }
  if (game.story && (result.storyFlags || result.galaxy?.storyFlags))
    game.story.flags = new StoryFlags(result.storyFlags || result.galaxy.storyFlags);
  takeBattleGlobalValues(game.story, result.globalValues);
  takeBattlePowers(game.galaxy.players, result.powers);
  replayGalaxyRewards(game.story, result.galaxyRewards);
  if (result.credits) game.applyTacticalCredits?.(result);
  const alive = new Set(result.alive || []),
    marked = new Set(result.markedDead || []);
  if (space && Object.hasOwn(result, 'linkedStation')) {
    const level = Math.min(p.spaceLevel || p.station?.num('Base_Level', 0) || 0, result.linkedStation?.level || 0);
    let type = level ? db.type(result.linkedStation.type) : null;
    const seen = new Set();
    while (type && type.num('Base_Level', 0) > level && !seen.has(type)) {
      seen.add(type);
      type = db.type(type.str('Prev_Level_Base'));
    }
    game.story?.stationChanged(p, p.station, type, winning);
    p.station = type;
    p.spaceLevel = level;
    if (!level) {
      p.stationOwner = null;
      for (const u of p.orbitalStructures) removeRecord(game, p, u, u.owner, winning);
    }
    if (winner === 0) p.production.space = [];
  } else if (!space) {
    if (winner === 0) {
      for (const u of p.groundStructures) removeRecord(game, p, u, u.owner, winning);
      p.groundLevel = 0;
      p.tacticalStructures = (p.tacticalStructures || []).filter(u => u.owner === winning);
      p.production.ground = [];
      if (p.station && (p.stationOwner || p.owner) !== winning) {
        game.story?.stationChanged(p, p.station, null, winning);
        p.station = null;
        p.stationOwner = null;
        p.spaceLevel = 0;
        for (const u of p.orbitalStructures) removeRecord(game, p, u, u.owner, winning);
        p.production.space = [];
      }
    }
    p.groundBaseOwner = winning;
  }
  session.popped = true;
  for (const [gid, { record, owner }] of session.participants)
    if (!alive.has(gid) || marked.has(gid)) removeRecord(game, p, record, owner, winning);
  let retreating = null;
  const retire = (owner, forced = false) => {
    const present = space
      ? g.fleets.some(f => f.planet === p.index && !f.leg && f.owner === owner && f.units.some(u => !u.dead))
      : p.garrison.some(u => u.owner === owner && !u.dead);
    if (!present) return;
    if (space) game.battles?.retreat(p.index, owner);
    else retreatGround(game, p, owner, forced);
    retreating = owner;
  };
  if (humanWin) {
    if (request.resolution === 1) for (const owner of owners) if (owner === me) retire(owner);
    if (request.resolution === 2) for (const owner of owners) if (owner !== me) retire(owner);
    if (request.resolution === 3) {
      if (space) {
        for (const f of g.fleets)
          if (f.planet === p.index && !f.leg)
            for (const u of f.units) if (shipOwner(u, f) !== me) removeRecord(game, p, u, shipOwner(u, f), winning, true);
      } else {
        for (const u of p.garrison) if (u.owner !== me) removeRecord(game, p, u, u.owner, winning, true);
      }
    }
    const controller = space ? p.stationOwner || p.owner : p.owner,
      clear = request.resolution === 1 ? controller === me : controller !== me;
    if (clear) {
      if (space) {
        if (p.station) {
          const old = p.station;
          game.story?.stationChanged(p, old, null, winning);
          if (request.resolution !== 1) refundType(game, old, controller);
          p.station = null;
          p.stationOwner = null;
          p.spaceLevel = 0;
        }
        for (const u of p.orbitalStructures) removeRecord(game, p, u, u.owner, winning, request.resolution !== 1);
        p.production.space = [];
      } else {
        for (const u of p.groundStructures) removeRecord(game, p, u, u.owner, winning, request.resolution !== 1);
        p.groundLevel = 0;
        p.tacticalStructures = (p.tacticalStructures || []).filter(u => u.owner === winning);
        p.production.ground = [];
      }
    }
  } else retire(losing, true);
  g.fleets = g.fleets.filter(f => {
    f.units = f.units.filter(u => !u.dead);
    return f.units.length;
  });
  p.garrison = p.garrison.filter(u => !u.dead);
  p.groundStructures = p.groundStructures.filter(u => !u.dead);
  p.orbitalStructures = p.orbitalStructures.filter(u => !u.dead);
  if (result.planetDestroyed) destroyPlanet(game, p, false);
  game.battle = null;
  if (game.story) {
    game.story.objectCache = null;
    game.story.reasonCache.clear();
    game.story.battleFinished(p, owners, [], winner, space, session.context);
  }
  if (retreating)
    for (const e of game.story?.eventTypes.get('STORY_RETREAT') || []) {
      const friendly = e.params[0] === 'FRIENDLY' && key(e.plot.owner) === key(retreating),
        enemy =
          e.params[0] === 'ENEMY' &&
          db
            .faction(retreating)
            ?.list('Enemies')
            .some(n => key(n) === key(e.plot.owner));
      if (friendly || enemy) game.story.fire(e);
    }
  game.ai?.invalidate();
  game.battles?.dirty.add(p.index);
  game.lastResult = result;
  return { winning, losing };
}

// A mission loaded from a save has no galaxy waiting behind it: its result carries what the rebuilt galaxy needs to finish
// it as a story battle, the request and the units it brought. A save from before the roster held unit ids finds them in
// its galaxy by place.
export function linkedRecord(cb) {
  if (!cb?.linked) return null;
  const { fleets, planets } = cb.galaxy,
    idAt = gid => {
      const [list, i] = gid.split(':'),
        planet = planets[cb.planet];
      return (list === 'g' ? planet.garrison : list === 's' ? planet.ground : fleets[list]?.units)?.[i]?.[3]?.nid;
    };
  const side = (owner, list = []) => list.map(u => ({ gid: u.gid, owner, nid: u.nid ?? idAt(u.gid) }));
  return {
    request: cb.linked,
    units: [
      ...side(cb.sides[0], cb.attacker.units),
      ...side(cb.sides[1], cb.defender.units),
      ...side(cb.sides[1], cb.defender.structures)
    ]
  };
}
export function finishLoadedTactical(game, result) {
  const { request, units } = result.linked,
    owners = new Map(units.map(u => [u.gid, u.owner])),
    records = battleUnits(
      game.galaxy,
      units.map(u => [u.gid, u.nid])
    ),
    participants = new Map([...(records || [])].map(([record, gid]) => [gid, { record, owner: owners.get(gid) }]));
  const context =
    request.mode === 'space'
      ? game.story?.battleContext(game.galaxy.planets[request.planet], [request.attacker, request.defender])
      : null;
  return finishLinkedTactical(game, { request, participants, context }, result);
}

export function linkedParent(game) {
  if (!game.setup.linkedTactical || typeof window === 'undefined' || window.parent === window) return null;
  const parent = window.parent.game;
  return parent?.linkedMission?.frame.contentWindow === window ? parent : null;
}
export function recordMissionLost(game, winner) {
  if (linkedParent(game) || !game.setup?.campaign) return;
  const human = game.setup.campaign.missionPlayer ?? game.human?.factionName ?? game.factions?.[game.me],
    name = game.setup.tacticalStoryPlot || game.setup.campaign.storyPlots?.at(-1)?.name;
  if (!name || String(winner).toUpperCase() === String(human).toUpperCase()) return;
  (game.storyDelayed ||= []).push({ type: 'STORY_MISSION_LOST', name });
}
export function reportLinkedVictory(game, winner) {
  recordMissionLost(game, winner);
  const parent = linkedParent(game);
  if (!parent) return;
  const flags = parent.linkedMissionVictory(winner, game.tacticalStory?.flags.snapshot() || []);
  if (flags && game.tacticalStory) game.tacticalStory.flags = new StoryFlags(flags);
}
let factionOrder = null,
  factionDatabase = null;
export function authoredMapOwner(setup, object) {
  if (!setup.linkedTactical || object.owner == null || object.owner < 0) return null;
  if (factionDatabase !== db.factions) {
    factionDatabase = db.factions;
    factionOrder = [...db.factions.values()];
  }
  return factionOrder[object.owner]?.name || null;
}
export function missionMapActor(setup, object) {
  const type = object.type,
    beh =
      setup.mode === 'land'
        ? (type._landBeh ||= new Set([...type.list('Behavior'), ...type.list('LandBehavior')].map(n => n.toUpperCase())))
        : type.behaviors();
  return (
    !type.bool('Is_Marker') &&
    !beh.has('MARKER') &&
    (beh.has('SELECTABLE') ||
      type.list('Company_Units').length > 0 ||
      type.list('Squadron_Units').length > 0 ||
      (setup.mode === 'land' && beh.has('WALK_LOCOMOTOR')))
  );
}
// The team a mission faction fights beside: the first side one of the two lists as an ally (the faction's Allies)
// while neither lists the other as an enemy. -1 when it stands alone.
export function alliedTeam(teamFactions, owner) {
  const up = s => String(s || '').toUpperCase(),
    lists = (a, b, tag) => !!db.faction(a)?.list(tag).some(n => up(n) === up(b));
  return teamFactions.findIndex(
    f => up(f) !== up(owner) && (lists(f, owner, 'Allies') || lists(owner, f, 'Allies')) && !lists(f, owner, 'Enemies') && !lists(owner, f, 'Enemies')
  );
}
export function ensureMissionPlayers(setup, map) {
  if (!setup.linkedTactical) return;
  for (const o of map.objects) {
    const owner = authoredMapOwner(setup, o);
    if (
      !owner ||
      db.faction(owner)?.bool('Is_Neutral') ||
      setup.teamFactions.includes(owner) ||
      setup.players.some(p => p.faction === owner) ||
      !missionMapActor(setup, o)
    )
      continue;
    // A faction allied with a side (the Ewok-owned Falcon at Corellia, for the Rebels) is its own player on that
    // side's team; any other gets a team of its own.
    const side = alliedTeam(setup.teamFactions, owner),
      aiPlayerType = setup.aiPlayerTypes?.[owner.toUpperCase()],
      player = { human: false, auto: true, color: '#f7c90d', difficulty: 'medium', ...(aiPlayerType ? { aiPlayerType } : {}) };
    if (side >= 0) {
      setup.players.push({ ...player, team: side, faction: owner });
      continue;
    }
    setup.players.push({ ...player, team: setup.teamFactions.length });
    setup.teamFactions.push(owner);
  }
  autoColors(setup.players, setup.teamFactions, ['#3686f2', '#e0352b', '#f7c90d', '#3fc45a', '#b05cf0', '#ff8a1f', '#27c9c9', '#f06aa8']);
}
