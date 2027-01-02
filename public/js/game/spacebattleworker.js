import { Onlookers } from './onlookers.js';
import '../detmath.js';
// before anything that reads files: it links this thread to the mods the player added
import './workeroverlay.js';
import { useMadeTypes } from './madetypes.js';
import * as THREE from '../../vendor/three/build/three.module.js';
import { loadGameData, db } from '../gamedata.js';
import { useEdition } from '../edition.js';
import { setTacticalRules } from './tacticalrules.js';
import { loadSuperLaserAnimations } from './tacticalsuperweapon.js';
import { applyMapAI, loadMap } from '../ted.js';
import { World, Player, Team, Unit, Squad, modelsForType, resetEntityIds } from './sim.js';
import { seedSim, simRandomState, simRandomDraws } from './simrandom.js';
import { unitDetail } from './desyncreport.js';
import { TacticalMarker } from './tacticalobjects.js';
import { restore, snapshot } from './savegame.js';
import { restoreBattleScripts } from './tacticalsave.js';
import { preloadModels, modelSettled } from '../model.js';
import { restoreEntityTypes, buildsAside } from './artpreload.js';
import { keepPositionsOnly } from '../alo.js';
import { scriptTypes } from './storyart.js';
import { wreckPieces, wreckScripts } from './scriptobjects.js';
import { loadALA, animName } from '../ala.js';
import { findFiles } from '../vfs.js';
import { startBattleCheats, restoreGodUnits, spaceOwners } from './cheats.js';
import { loadPrioritySets } from './priorities.js';
import { SpaceRecorder } from './spacerecord.js';
import { plain, keeper, hookBattle, stepRecord, guard, send, applyDirect } from './spacebattlehooks.js';
import { ScriptHost } from './scripts.js';
import { SkirmishAI } from './ai.js';
import { SpaceGoals } from './spacegoals.js';
import { aiFreeStore } from './landbrain.js';
import { execute } from './commands.js';
import { stateHash } from './netgame.js';
import { loadSpaceBrain } from './spacebrain.js';
import { placeSpecialWeapons, specialWeaponSource } from './superweapon.js';
import { InstantRules } from './instantrules.js';
import { campaignBattle } from './spacecampaignworker.js';
import { addBattlePilots } from './battlepilots.js';
import { keepDefendersVersion } from './linktactical.js';
import { addPortals } from './portalrules.js';
import { layGround } from './battlegrounds.js';

keepPositionsOnly();

const TICK = 1 / 30;
const AI_STEP_MS = 4,
  AI_STEP_WORK = 80,
  AHEAD = 15,
  CHECK_EVERY = 300,
  REPLAY_SPEED = 16;
// The battle thread's errors and warnings also go to the page: a worker's own console is in neither the page's log
// nor a bug report, so a battle that went wrong here left no trace in either.
const logText = v => {
  if (v instanceof Error) return v.stack || String(v);
  if (v && typeof v === 'object') {
    try {
      return JSON.stringify(v).slice(0, 500);
    } catch {
      return String(v);
    }
  }
  return String(v);
};
for (const level of ['error', 'warn']) {
  const own = console[level].bind(console);
  let told = 0;
  console[level] = (...a) => {
    own(...a);
    if (told >= 200) return;
    told++;
    try {
      postMessage({ k: 'log', level, text: a.map(logText).join(' ') });
    } catch {}
  };
}
// a battle of pilots, whose steps run here as well (pilotthread.js)
const pilotBattle = () => import('./pilotbattle.js');
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });

const CLIP_KINDS = ['IDLE', 'DIE', 'DEPLOY', 'UNDEPLOY', 'BUILD'];
const loadClip = name => Promise.resolve(loadALA(name)).catch(() => null);
const fixedSeed = m => (m.net ? m.net.seed : m.record ? m.record.seed : null);

// A script spawning a type whose models are not loaded yet waits for them (its thread yields on the promise), so the
// unit never comes without its hardpoints. A unit made where nothing can wait (a game event or story callback) is
// made at once and takes its models when they are in (world.lateArt). In a recorded or multiplayer battle the battle
// also stops stepping while the models load (world.artLoading), so the thread resumes, and a late unit takes its
// models, at the same step in every run and on every peer.
// What a side builds loads when it is queued (world.bring), and is not finished before its models are in (world.artReady).
export function artLoader(world, fixed, net = false) {
  const loads = new Map(),
    settled = new Set(),
    late = new Set();
  world.artLoading = new Set();
  const giveLateModels = () => {
    for (const unit of late) {
      if (!unit.dead && !settled.has(unit.type)) continue;
      late.delete(unit);
      unit.takeLateModel();
    }
  };
  const artFor = type => {
    if (!type || settled.has(type)) return null;
    const want = [...modelsForType(type, null, new Set(), new Set(), buildsAside(type, net))].filter(Boolean);
    if (want.every(modelSettled)) return null;
    let load = loads.get(type);
    if (!load) {
      load = preloadModels(want)
        .then(() => Promise.all(want.flatMap(name => CLIP_KINDS.map(kind => loadClip(animName(name, kind))))))
        .catch(() => null)
        .then(() => {
          settled.add(type);
          if (!fixed) giveLateModels();
        });
      loads.set(type, load);
      if (fixed) {
        world.artLoading.add(load);
        // a macrotask later, so the waiting script thread sees its models before the battle steps again
        load.then(() =>
          setTimeout(() => {
            world.artLoading.delete(load);
            if (world.artLoading.size) return;
            giveLateModels();
            world.onArtLoaded?.();
          }, 0)
        );
      }
    }
    return load;
  };
  world.lateArt = unit => {
    if (artFor(unit.type)) late.add(unit);
  };
  world.bring = artFor;
  world.artReady = type => !artFor(type);
  return artFor;
}

// The models a battle starts with: its map's objects, the units of its save, and their queues and reserves. What they
// can build loads when it is queued, and a unit a script spawns when it is made, through artLoader (see buildsAside).
export function startModels(m) {
  const names = new Set(),
    seen = new Set();
  for (const n of new Set([...m.mapObjects.map(x => x.type), ...restoreEntityTypes(m.save)])) {
    const type = db.type(n);
    if (type) modelsForType(type, null, names, seen, buildsAside(type, m.net));
  }
  return names;
}

let battleData;
function prepareData(message) {
  if (!battleData) {
    useEdition(message.edition);
    battleData = loadGameData(() => {}, { language: message.language });
  }
  return battleData;
}

async function setUp(m, events) {
  const seed = fixedSeed(m);
  const fixed = seed !== null;
  const ms = {};
  let t = performance.now();
  const lap = k => {
    const n = performance.now();
    ms[k] = Math.round(n - t);
    t = n;
  };
  await prepareData(m);
  useMadeTypes(m.madeTypes);
  lap('data');
  let map = m.map
    ? { ...m.map, objects: m.map.objects.map(o => ({ ...o, type: db.type(o.type) })).filter(o => o.type) }
    : await loadMap(m.mapFile);
  // the same objects as on the page, which are matched by their place in the list
  keepDefendersVersion(m.setup, map);
  if (m.pilot && m.setup.ground) map = await layGround(map, m.setup.ground);
  lap('map');
  const names = startModels(m);
  await preloadModels([...names].filter(Boolean));
  const clips = new Set((await findFiles('MODELS\\\\[^\\\\]*_(IDLE|DIE|DEPLOY|UNDEPLOY|BUILD)_00\\.ALA$')).map(n => n.split('\\').pop()));
  const wanted = [];
  for (const n of names)
    for (const kind of CLIP_KINDS) {
      const a = animName(n, kind);
      if (clips.has(a)) wanted.push(a);
    }
  await Promise.all([loadSuperLaserAnimations(), ...wanted.map(name => loadALA(name))]);
  await loadPrioritySets().catch(() => null);
  lap('models');

  if (fixed) {
    resetEntityIds();
    seedSim(seed);
  } else if (Number.isFinite(m.pilot?.seed)) seedSim(m.pilot.seed);
  const w = new World({
    battleEra: m.setup?.battleEra,
    carrierFighters: m.setup?.carrierFighters,
    battleRules: m.setup?.battleRules,
    singleUnits: m.setup?.singleUnits,
    scene: new THREE.Scene(),
    fx: events ? keeper('fx', events, () => w?.audience ?? null) : nothing,
    audio: events ? keeper('audio', events, () => w?.audience ?? null) : nothing,
    map
  });
  if (w.battleRules?.squadronPiloting) {
    const { SquadronPilots } = await import('./squadronpilots.js');
    w.squadronPilots = new SquadronPilots(w, w.battleRules.squadronPiloting);
  }
  if (m.pilot) await (await pilotBattle()).readyWorld(w, m.setup);
  else await addBattlePilots(w);
  await addPortals(w, m.setup);
  if (m.craftScale) w.craftScale = m.craftScale;
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  w.onEvent = () => {};
  w.fog = !!m.fog;
  w.cheats = !!m.cheats;
  w.autofire = m.autofire;
  w.skirmish = !!m.skirmish;
  w.sharedStarts = !!m.sharedStarts; // this thread writes the saves
  w.campaign = !!m.campaign;
  w.tacticalRules = setTacticalRules(m.rules || { campaign: w.campaign });
  const teams = m.teams.map((tm, i) => {
    const t = w.addTeam(new Team(i, tm.faction));
    t.mapSide = !!tm.mapSide;
    t.spawnPoints.push(...tm.spawnPoints);
    return t;
  });
  for (const p of m.players) {
    const pl = w.addPlayer(
      new Player(p.id, teams[p.team], {
        human: p.human,
        credits: p.credits,
        popCap: p.popCap,
        color: new THREE.Color(p.color),
        difficulty: p.difficulty,
        faction: p.faction,
        name: p.name
      })
    );
    if (p.adjust) pl.adjust = p.adjust;
    if (p.aiPlayerType) pl.aiPlayerType = p.aiPlayerType;
    if (p.campaignTech !== undefined) pl.campaignTech = p.campaignTech;
    if (Number.isFinite(p.creditCap)) pl.creditCap = p.creditCap;
    if (p.autofire !== undefined) pl.autofire = p.autofire;
    if (p.spawn) pl.spawn = p.spawn;
    if (p.upgrades) for (const u of p.upgrades) pl.upgrades.add(u);
  }
  w.viewer = w.players.find(p => p.human) || null;
  startBattleCheats(w, m.setup, m.save.battle, spaceOwners(w));
  w.specialWeaponSource = specialWeaponSource(map.objects);
  if (w.skirmish) placeSpecialWeapons(w, map.objects);
  for (const f of m.fields) w.fields.push(f);
  w.mapObjects = new Map();
  for (const [i, o] of map.objects.entries())
    if (o.type.behaviors().has('MARKER') || o.type.bool('Is_Marker')) w.mapObjects.set(i, [new TacticalMarker(o, () => w.neutral)]);
  const byId = id => (id < 0 ? w.neutral : w.players.find(p => p.id === id));
  for (const x of m.mapObjects) {
    const ty = db.type(x.type),
      owner = byId(x.player);
    if (!ty || !owner) continue;
    const u = w.spawn(ty, owner, x.x, x.y, x.heading);
    if (!u || u.isSquad) continue;
    u.z = x.z || 0;
    u.roll = x.roll;
    u.pitch = x.pitch;
    u.mapIndex = x.mapIndex;
    applyMapAI(u, map.objects[x.mapIndex]);
    u.syncObj?.();
    w.mapObjects.set(x.mapIndex, [u]);
  }
  m.teams.forEach((tm, i) => {
    if (tm.station !== null) {
      const u = w.units.find(u => u.mapIndex === tm.station);
      if (u) teams[i].beginWith(u);
    }
  });
  const { refs } = restore({ world: w }, m.save);
  for (const [i, tm] of m.teams.entries())
    if (!teams[i].station && tm.station !== null) {
      const u = refs.get('m' + tm.station);
      if (u) teams[i].beginWith(u);
    }
  const thing = r => {
    const [e, n] = String(r).split('.'),
      x = refs.get(e) || null;
    return n === undefined ? x : x?.fighters?.[+n] || null;
  };
  restoreGodUnits(w, m.save.battle, thing);
  const ids = [];
  for (const [r, pid] of m.pids) {
    const x = thing(r);
    if (x) ids.push([x.id, pid]);
  }
  w.holdHyperspace = !!m.holdHyperspace;
  for (const r of m.hyper || []) {
    const x = thing(r);
    if (x && !x.dead && !(x.isSquad ? x.hyper > 0 : x.hyper)) w.startHyperspace(x);
  }
  w.recountPop();
  lap('spawn');
  return { w, ms, ids, map, thing, refs };
}

onmessage = async e => {
  const m = e.data;
  if (m && m.k === 'vfsr') return;
  globalThis.SWR_BASE = m.base;
  if (m.k === 'prepare') {
    // The run request reports any load error through the normal startup path.
    prepareData(m).catch(() => {});
    return;
  }
  try {
    if (m.k === 'run') {
      globalThis.SWR_NOJOBS = !!m.nojobs;
      globalThis.SWR_SPAWN_JOBS = (sh, n) => postMessage({ k: 'spawnJobs', sh, n });
      globalThis.SWR_SPAWN_ROUTE = port => postMessage({ k: 'spawnRoute', port }, [port]);
      return await run(m);
    }
    const { w, ms } = await setUp(m, null);
    const rec = new SpaceRecorder(w);
    const steps = [],
      recs = [];
    let bytes = 0;
    for (let i = 0; i < m.steps; i++) {
      const s = performance.now();
      w.updateBegin(TICK);
      w.updateSome(Infinity);
      w.updateEnd();
      const r = performance.now();
      bytes = rec.write();
      steps.push(r - s);
      recs.push(performance.now() - r);
    }
    const avg = a => +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(3);
    const p99 = a =>
      +a
        .slice()
        .sort((x, y) => x - y)
        [Math.floor(a.length * 0.99)].toFixed(2);
    postMessage({
      ok: true,
      ms,
      put: w.units.length,
      units: w.units.length,
      alive: w.units.filter(u => !u.dead).length,
      shots: w.projectiles.length,
      stepAvg: avg(steps),
      stepP99: p99(steps),
      stepWorst: +Math.max(...steps).toFixed(1),
      recordAvg: avg(recs),
      recordKB: Math.round(bytes / 1024),
      time: +w.time.toFixed(2),
      bySecond: Array.from({ length: Math.ceil(steps.length / 30) }, (_, k) => avg(steps.slice(k * 30, k * 30 + 30)))
    });
  } catch (err) {
    postMessage({ ok: false, error: String((err && err.stack) || err) });
  }
};

async function minds(w, m, map, events, thing, refs) {
  const fixed = fixedSeed(m) !== null;
  const has = k => (m.switches || []).includes(k);
  const tell =
    name =>
    (...a) => {
      events.push(['game', name, a.map(x => plain(x))]);
    };
  const game = {
    world: w,
    land: false,
    map,
    setup: m.setup,
    // a multiplayer battle: every machine steps it alike, so scripts and story may not lean on this machine's player
    lockstepBattle: !!m.net,
    human: w.viewer,
    ownSettings: m.pilot?.settings,
    boxes: m.pilot?.boxes,
    ais: [],
    message: tell('message'),
    modeHud: tell('modeHud'),
    modeMessage: tell('modeMessage'),
    // sent at once, not with the next step: a panel also answers while the battle is paused
    modeScreen: (...screen) => postMessage({ k: 'modeScreen', screen }),
    unitNamed: tell('unitNamed'),
    setEnvironmentIndex: tell('setEnvironmentIndex'),
    startCinematicRetreat: tell('startCinematicRetreat')
  };
  const campaign = m.campaignWorld ? await campaignBattle(game, m, refs, thing, events) : null;
  const scripts = has('noscripts')
    ? null
    : await ScriptHost.create(game).catch(e => {
        console.warn('space worker: scripts', e);
        return null;
      });
  if (scripts && fixed) {
    const named = new Set(),
      wrecks = new Set(),
      known = new Set();
    for (const e of [...w.units, ...(w.squads || [])])
      if (e.type) {
        named.add(e.type.str('Lua_Script').trim());
        for (const name of wreckScripts(e.type)) wrecks.add(name);
      }
    const more = new Set(),
      made = await scriptTypes([...named]).catch(() => []),
      pieces = wreckPieces(await scriptTypes([...wrecks]).catch(() => []));
    scripts.readAhead(pieces);
    for (const t of new Set([...made, ...pieces])) modelsForType(t, null, more, known, buildsAside(t, m.net));
    await preloadModels([...more].filter(Boolean)).catch(() => null);
  }
  const artFor = artLoader(w, fixed, !!m.net);
  if (scripts) {
    const brought = new Set();
    game.artFor = type => {
      // the page of a pilot loads it as well, before it is there
      if (m.pilot && type && !brought.has(type)) events.push(['world', 'bring', [plain(type)]]);
      brought.add(type);
      return artFor(type);
    };
    game.scripts = w.scripts = scripts;
    if (!fixed) scripts.budgetMs = 4;
    if (has('noplans')) scripts.plansOff = true;
  }
  const ais = (game.ais = m.ai
    ? w.players.filter(p => p.id >= 0 && (!p.human || m.pilot) && !p.team.mapSide).map(p => new SkirmishAI(w, p, p.difficulty))
    : []);
  w.goals = has('oldai') ? null : new SpaceGoals(w, () => ais);
  const freeStore = (ai, fs) => {
    if (scripts && fs && fs.space && !has('nofreestore'))
      scripts.freeStore(ai.player, fs.space, () => ai.mine().filter(e => !e.aiPlan), ai);
  };
  for (const ai of ais) freeStore(ai, await aiFreeStore(ai.player.factionName, ai.player.aiPlayerType).catch(() => null));
  // a faction a story script brings into the battle under a computer player type (ScriptHost.inBattle)
  game.addComputerPlayer = player => {
    const ai = new SkirmishAI(w, player, player.difficulty || 'medium');
    ais.push(ai);
    aiFreeStore(player.factionName, player.aiPlayerType)
      .then(fs => freeStore(ai, fs))
      .catch(() => {});
    return ai;
  };
  const takeovers = new Map();
  if (m.net)
    for (const p of w.players.filter(p => p.human))
      takeovers.set(p, {
        brain: await loadSpaceBrain(p.factionName).catch(() => null),
        fs: await aiFreeStore(p.factionName).catch(() => null)
      });
  await Promise.all(ais.map(ai => ai.brainReady));
  const saved = scripts && m.save.battle.scripts;
  let scriptsFrom = scripts ? (saved ? 'the save' : 'the start') : 'none';
  if (scripts && !saved) await scripts.prime().catch(e => console.warn('space worker: scripts', e));
  if (scripts) await scripts.compileAll(3000).catch(() => null);
  if (campaign) await campaign.story(scripts, !!saved);
  if (saved) {
    try {
      restoreBattleScripts(game, saved, null, thing);
    } catch (error) {
      console.warn('space worker: the saved scripts could not be put back, they start over:', error);
      scriptsFrom = 'the start (the saved ones could not be put back: ' + (error.message || error) + ')';
      await scripts.prime().catch(() => null);
    }
  }
  if (fixed) {
    await w.paths?.deterministic?.();
    if (scripts) await scripts.preloadAll();
  }
  let turn = 0;
  const think = phaseMs => {
    const aiFrom = performance.now();
    if (ais.length && !w.aiSuspended) {
      const G = w.goals,
        first = (turn = (turn + 1) % ais.length);
      if (G) {
        if (fixed) G.budget = AI_STEP_WORK;
        else G.deadline = performance.now() + AI_STEP_MS;
      }
      try {
        for (let i = 0; i < ais.length; i++) ais[(first + i) % ais.length].update(TICK);
      } finally {
        if (G) {
          G.deadline = undefined;
          G.budget = undefined;
        }
      }
    }
    const scriptsFrom = performance.now();
    phaseMs.ai += scriptsFrom - aiFrom;
    if (scripts) scripts.update(TICK);
    if (campaign) campaign.step();
    phaseMs.scripts += performance.now() - scriptsFrom;
  };
  const takeOver = p => {
    const pre = takeovers.get(p);
    if (!pre || !pre.brain || p.defeated) return;
    p.human = false;
    p.difficulty = 'medium';
    const ai = new SkirmishAI(w, p, 'medium', pre.brain);
    ais.push(ai);
    freeStore(ai, pre.fs);
  };
  // A tutorial's switch of sides: the human plays `to`, the side it leaves goes to the computer.
  const switchSides = to => {
    const old = w.players.find(p => p.human && p === (game.human || w.viewer)) || w.viewer,
      next = w.players.find(p => p.id === to);
    if (!old || !next || old === next) return;
    old.human = false;
    old.difficulty ||= 'medium';
    next.human = true;
    for (let i = ais.length - 1; i >= 0; i--) if (ais[i].player === next) ais.splice(i, 1);
    if (!old.team.mapSide) ais.push(new SkirmishAI(w, old, old.difficulty));
    game.human = next;
    w.viewer = next;
  };
  return { think, game, takeOver, scriptsFrom, campaign, switchSides };
}

async function run(m) {
  const fixed = fixedSeed(m) !== null;
  const events = [],
    spawns = [];
  const { w, ms, ids, map, thing, refs } = await setUp(m, events);
  w.onEvent = (kind, data) => {
    events.push(['world', 'onEvent', [kind, plain(data)]]);
  };
  const { think, game, takeOver, scriptsFrom, campaign, switchSides } = await minds(w, m, map, events, thing, refs);
  // The viewer is this page's own player: what it is shown and hears (fog-gated sounds, income numbers, effects).
  // In multiplayer the first human is another peer for all but one page, so the page names its player. Scripts keep
  // game.human, which every peer agrees on.
  if (!m.observer && m.viewer !== null && m.viewer !== undefined) w.viewer = w.players.find(p => p.id === m.viewer) || w.viewer;
  if (m.net) w.onlookers = new Onlookers(w);
  events.splice(0, events.length, ...events.filter(([to, name]) => to === 'world' && name === 'bring'));
  const told = w.onEvent;
  let pilots = null;
  hookBattle(w, events, spawns, unit => pilots?.net.spawnRec(unit));
  w.onEvent = told;
  if (m.pilot) pilots = await (await pilotBattle()).startPilotBattle(game, m.pilot, events, message => postMessage(message));
  const rules = m.setup?.instant
    ? new InstantRules(
        w,
        () => (m.observer ? null : w.players.find(p => p.id === m.viewer) || w.viewer),
        (...a) => events.push(['game', 'message', a.map(x => plain(x))]),
        !!m.net
      )
    : null;
  const entity = id => w.units.find(u => u.id === id) || w.squads.find(q => q.id === id) || null;
  const rec = new SpaceRecorder(w);
  if (pilots) pilots.net.rec = rec;
  let stepMs = 0,
    steps = 0;
  const phaseMs = { sim: 0, ai: 0, scripts: 0, rules: 0, record: 0, routeWait: 0 };
  const hashLog = [];
  const said = new Set();
  const replay = m.record?.replay || null;
  const replayInputs = new Map();
  for (const [at, ...entry] of replay?.inputs || []) {
    if (at >= replay.until) continue;
    if (!replayInputs.has(at)) replayInputs.set(at, []);
    replayInputs.get(at).push(entry);
  }
  const expectedChecks = new Map(replay?.checks || []);
  const recording = m.record
    ? { inputs: (replay?.inputs || []).filter(([at]) => at < replay.until), checks: [], drift: null, checked: 0 }
    : null;
  let replaying = !!replay && replay.until > 0;
  const applyInput = entry => {
    const [pid, input] = entry;
    if (pid !== -1) return false;
    if (input.k === 'direct') applyDirect(w, input.id, input.m);
    else if (input.k === 'mode') w.scripts?.modes?.input(input.id, input.n, input.values, input.player);
    else if (input.k === 'rules') w.tacticalRules = setTacticalRules(input.rules);
    else if (input.k === 'viewer') w.viewer = w.players.find(p => p.id === input.id) || null;
    return true;
  };
  const checkpoint = () => {
    if (!recording || steps % CHECK_EVERY !== 0) return;
    const hash = stateHash(w);
    if (!replaying) {
      recording.checks.push([steps, hash]);
      return;
    }
    const expected = expectedChecks.get(steps);
    if (expected === undefined) return;
    recording.checks.push([steps, hash]);
    recording.checked++;
    if (expected !== hash && recording.drift === null) recording.drift = steps;
  };
  const step = (cmds, wantHash) => {
    const s = performance.now();
    if (replaying) cmds = replayInputs.get(steps) || [];
    else if (recording) for (const entry of cmds) recording.inputs.push([steps, ...entry]);
    checkpoint();
    let hash;
    if (wantHash) {
      const keep = { step: steps, ids: [], hs: [] };
      hash = stateHash(w, keep);
      hashLog.push(keep);
      if (hashLog.length > 6) hashLog.shift();
    }
    for (const entry of cmds) {
      if (applyInput(entry)) continue;
      const [pid, cmd] = entry;
      const player = w.players.find(p => p.id === pid);
      if (!player) continue;
      if (cmd.c === 'left' && !player.left) takeOver(player);
      if (cmd.c === 'switchSides') {
        // a tutorial's own switch, sent by the page for its local player: never a multiplayer peer's order
        if (!m.net && player === (game.human || w.viewer)) switchSides(cmd.to);
        continue;
      }
      if (campaign && campaign.command(player, cmd)) continue;
      let r;
      try {
        r = execute(w, player, cmd) || {};
      } catch (e) {
        console.error('space worker: command', cmd, e);
        continue;
      }
      if (r.why && (m.net || player === w.viewer)) postMessage({ k: 'result', pid, cmd, why: r.why });
    }
    const simFrom = performance.now();
    guard(said, 'the battle step', () => {
      w.updateBegin(TICK);
      try {
        w.updateSome(Infinity);
      } finally {
        w.updateEnd();
      }
    });
    phaseMs.sim += performance.now() - simFrom;
    guard(said, 'the computer players and scripts', () => think(phaseMs));
    const rulesFrom = performance.now();
    if (rules) guard(said, 'the battle rules', () => rules.step(TICK));
    if (pilots) guard(said, 'the battle of the pilots', () => pilots.step(TICK));
    phaseMs.rules += performance.now() - rulesFrom;
    stepMs += performance.now() - s;
    steps++;
    const recordFrom = performance.now();
    let sent = false;
    guard(said, 'sending the step', () => {
      const { message, transfer } = stepRecord(w, rec, spawns, events);
      message.hash = hash;
      message.stepMs = steps % 30 === 0 ? stepMs / 30 : undefined;
      if (steps % 30 === 0) {
        message.stepPhases = {};
        for (const phase in phaseMs) {
          message.stepPhases[phase] = phaseMs[phase] / 30;
          phaseMs[phase] = 0;
        }
        for (const part in w.stepTimes) {
          message.stepPhases['sim.' + part] = w.stepTimes[part] / 30;
          w.stepTimes[part] = 0;
        }
      }
      message.jobs = steps % 30 === 0 && w.ahead ? w.ahead.report() : undefined;
      pilots?.net.passOn(message);
      send(postMessage, message, transfer, said);
      sent = true;
    });
    phaseMs.record += performance.now() - recordFrom;
    if (steps % 30 === 0) stepMs = 0;
    if (replaying && steps >= replay.until) {
      replaying = false;
      paused = true;
      commands.length = 0;
      postMessage({ k: 'replayed', step: steps, checked: recording.checked, drift: recording.drift });
    }
    return sent;
  };
  const held = [];
  let heldFor = null;
  let heldSince = 0,
    heldTimer = 0;
  const loadingArt = () => fixed && w.artLoading?.size > 0;
  const drain = () => {
    while (held.length && !loadingArt() && (!w.paths || w.paths.ready())) {
      const c = held.shift();
      step(c.cmds, c.hash);
    }
    const why = held.length ? (loadingArt() ? 'loading models' : 'route planning') : null;
    if (why !== heldFor) {
      if (why) heldSince = performance.now();
      else if (heldSince) phaseMs.routeWait += performance.now() - heldSince;
      heldFor = why;
      postMessage({ k: 'held', why });
    }
  };
  const commands = [];
  let speed = 1,
    paused = !!pilots, // until the page of the player is there and says how fast the battle runs
    unseen = 0,
    waiting = false,
    routesPending = false,
    artPending = false;
  w.onArtLoaded = () => {
    drain();
    if (artPending) {
      artPending = false;
      tick();
    }
  };
  if (w.paths)
    w.paths.onArrive = () => {
      drain();
      if (routesPending) {
        routesPending = false;
        tick();
      }
    };
  const stepInput = (input, applyNow) => (recording ? commands.push([-1, input]) : applyNow());
  onmessage = e => {
    const c = e.data;
    if (c.k === 'seen') {
      unseen = Math.max(0, unseen - c.n);
      if (waiting && unseen < AHEAD) {
        waiting = false;
        tick();
      }
    } else if (c.k === 'pilot') guard(said, 'a message of a pilot', () => pilots.hear(c));
    else if (c.k === 'cmd') commands.push([w.viewer ? w.viewer.id : 0, c.cmd]);
    else if (c.k === 'diag') {
      const record = hashLog.find(r => r.step === c.step) || null;
      postMessage({
        k: 'diag',
        id: c.id,
        rng: { draws: simRandomDraws(), state: simRandomState() },
        record,
        units: unitDetail(w),
        routes: w.paths?.routeLog ? w.paths.routeLog.slice() : null
      });
    } else if (c.k === 'lockstep') {
      held.push(c);
      drain();
    } else if (c.k === 'rules') {
      stepInput({ k: 'rules', rules: c.rules }, () => (w.tacticalRules = setTacticalRules(c.rules)));
    } else if (c.k === 'viewer') {
      stepInput({ k: 'viewer', id: c.id }, () => (w.viewer = w.players.find(p => p.id === c.id) || null));
    } else if (c.k === 'story') campaign?.input(c);
    else if (c.k === 'direct') stepInput({ k: 'direct', id: c.id, m: c.m }, () => applyDirect(w, c.id, c.m));
    else if (c.k === 'mode')
      stepInput({ k: 'mode', id: c.id, n: c.n, values: c.values, player: c.player }, () => w.scripts?.modes?.input(c.id, c.n, c.values, c.player));
    else if (c.k === 'ping') {
      postMessage({
        k: 'pong',
        id: c.id,
        state: {
          steps,
          time: w.time,
          paused,
          speed,
          unseen,
          waiting,
          routesPending,
          artPending,
          heldFor,
          held: held.length,
          artLoading: w.artLoading?.size || 0,
          routesReady: w.paths ? w.paths.ready() : null
        }
      });
    } else if (c.k === 'replaylog') {
      postMessage({ k: 'replaylog', id: c.id, step: steps, inputs: recording ? recording.inputs : null, checks: recording ? recording.checks : null });
    }
    else if (c.k === 'jobs') {
      if (w.ahead) w.ahead.on = !!c.on;
    } else if (c.k === 'resendAbilities') rec.sentAbilities.clear();
    else if (c.k === 'pace') {
      speed = game.speed = c.speed || 1;
      paused = game.paused = !!c.paused && !replaying;
    } else if (c.k === 'save') {
      try {
        const v = c.view,
          list = ids => ids.map(entity).filter(Boolean);
        const g = {
          ...game,
          speed: v.speed,
          renderer: { rig: v.camera },
          ui: { groups: new Map(v.groups.map(([n, l]) => [n, list(l)])), selection: list(v.selection) },
          retreat: game.retreat || null,
          campaignBook: game.campaignBook || null
        };
        postMessage({ k: 'saved', id: c.id, save: snapshot(g, c.name) });
      } catch (err) {
        postMessage({ k: 'saved', id: c.id, error: String((err && err.message) || err) });
      }
    }
  };
  postMessage({ k: 'ready', ms, ids, scriptsFrom });
  if (m.net) return;
  let next = performance.now();
  const tick = () => {
    const now = performance.now();
    let n = 0;
    if (paused) next = now;
    const rate = replaying ? REPLAY_SPEED : speed;
    while (!paused && next <= now && n < (replaying ? 16 : 4) && unseen < AHEAD) {
      if (loadingArt()) {
        artPending = true;
        if (heldFor !== 'loading models') {
          heldFor = 'loading models';
          heldSince = performance.now();
          postMessage({ k: 'held', why: heldFor });
        }
        return;
      }
      if (fixed && w.paths && !w.paths.ready()) {
        routesPending = true;
        // a wait of more than half a second is reported, as lockstep does, so the page can tell it from a stopped
        // battle thread
        heldTimer ||= setTimeout(() => {
          heldTimer = 0;
          if (routesPending && heldFor !== 'route planning') {
            heldFor = 'route planning';
            heldSince = performance.now();
            postMessage({ k: 'held', why: heldFor });
          }
        }, 500);
        return;
      }
      if (heldFor && !held.length) {
        phaseMs.routeWait += performance.now() - heldSince;
        heldFor = null;
        postMessage({ k: 'held', why: null });
      }
      // only a step the page got is waited on: one that could not be sent is never shown, so counting it would
      // leave this thread waiting for the page for good once fifteen were lost
      if (step(commands.splice(0), false)) unseen++;
      next += (TICK * 1000) / rate;
      n++;
    }
    if (next < now - 200) next = now;
    if (!paused && unseen >= AHEAD) {
      waiting = true;
      return;
    }
    setTimeout(tick, Math.max(0, next - performance.now()));
  };
  tick();
}
