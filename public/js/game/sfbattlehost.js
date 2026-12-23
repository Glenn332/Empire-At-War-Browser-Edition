// A Starfighter battle without a page: built from what the page that shows it sends (battleSnapshot, spaceprobe.js),
// stepped, and told to that page as SfNet's host tells any other (sfnet.js). sfbattleworker.js runs it on a thread of
// its own.
import * as THREE from '../../vendor/three/build/three.module.js';
import { db } from '../gamedata.js';
import { findFiles } from '../vfs.js';
import { getModelData, preloadModels } from '../model.js';
import { loadALA, animName } from '../ala.js';
import { Player, Team, World, modelsForType } from './sim.js';
import { seedSim } from './simrandom.js';
import { setTacticalRules } from './tacticalrules.js';
import { TacticalMarker } from './tacticalobjects.js';
import { placeSpecialWeapons, specialWeaponSource } from './superweapon.js';
import { loadPrioritySets } from './priorities.js';
import { ScriptHost } from './scripts.js';
import { StarfighterMode, fleetForFaction } from './sfmode.js';
import { wantsLand } from './sfland.js';
import { layRaid } from './sflandraid.js';
import { sfModeKey } from './sfmodes.js';
import { fleetTypes } from './sffactions.js';
import { SfNet } from './sfnet.js';
import { PAGE_PEER, PORT_LINK, THREAD_PEER } from './sfport.js';
import { guard } from './spacebattlehooks.js';
import { warmSolids } from './collmesh.js';

const TICK = 1 / 30;
const CLIP_KINDS = ['IDLE', 'DIE', 'DEPLOY', 'UNDEPLOY', 'BUILD'];
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });

export async function loadArt(types) {
  const names = new Set(),
    seen = new Set();
  for (const t of types) if (t) modelsForType(t, null, names, seen);
  const want = [...names].filter(n => n && !getModelData(n));
  await preloadModels(want);
  const clips = new Set((await findFiles('MODELS\\\\[^\\\\]*_(IDLE|DIE|DEPLOY|UNDEPLOY|BUILD)_00\\.ALA$')).map(n => n.split('\\').pop()));
  await Promise.all(
    want
      .flatMap(n => CLIP_KINDS.map(kind => animName(n, kind)))
      .filter(a => clips.has(a))
      .map(a => Promise.resolve(loadALA(a)).catch(() => null))
  );
}

// The fleets' ship types of `setup`.
const fleetsOf = setup => {
  const command = sfModeKey(setup.starfighterMode) === 'bf2_fleet_battle';
  return (setup.teamFactions || []).flatMap(f => [...fleetTypes(fleetForFaction(f), { command })]);
};

// The fleets' art, loaded while the page still loads its own (sfbattlelink.js prepare): all `setup` needs is its
// factions and mode. buildBattle then loads only what this did not (the map's objects and scenery).
export async function loadFleetArt(setup) {
  await loadArt(fleetsOf(setup).map(n => db.type(n)));
  // (and their hull shapes, the bulk of what buildBattle would make, while the page is still loading)
  warmSolids(fleetsOf(setup).map(n => getModelData(db.type(n)?.str('Space_Model_Name'))));
}

// The battle of `m` (what the page has placed, and `map`), as the page's own battle is made (main.js): its scenery and
// fields, then the mode's fleets and pilots. Its scripts go with it (null with no scripts).
// With `warmLater`, the hull shapes are not made here: they come back as `warm`, for the caller to make (each is made
// on its first use otherwise, the same either way).
export async function buildBattle(m, map, { warmLater = false } = {}) {
  await loadArt([...m.mapObjects.map(x => x.type), ...(m.scenery || []).map(x => x.type), ...fleetsOf(m.setup)].map(n => db.type(n)));
  await loadPrioritySets().catch(() => null);
  // (a raid on a ground base: this thread lays the same ground the page has)
  if (wantsLand(m.setup)) await layRaid(map, m.setup);
  if (Number.isFinite(m.seed)) seedSim(m.seed);

  const w = new World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  w.fog = !!m.fog;
  w.fotgAI = !!m.setup.spaceBattlefront;
  w.autofire = !!m.autofire;
  w.skirmish = !!m.skirmish;
  w.tacticalRules = setTacticalRules(m.rules || { skirmish: true });
  const teams = m.teams.map((t, i) => {
    const team = w.addTeam(new Team(i, t.faction));
    team.mapSide = !!t.mapSide;
    team.spawnPoints.push(...t.spawnPoints);
    return team;
  });
  for (const p of m.players) {
    const player = w.addPlayer(
      new Player(p.id, teams[p.team], {
        human: p.human,
        credits: p.credits,
        popCap: p.popCap,
        color: new THREE.Color(p.color),
        difficulty: p.difficulty,
        name: p.name
      })
    );
    player.adjust = p.adjust;
    if (p.spawn) player.spawn = p.spawn;
    if (p.id === m.viewer) player.peer = PAGE_PEER;
  }
  w.viewer = w.players.find(p => p.id === m.viewer) || null;

  w.specialWeaponSource = specialWeaponSource(map.objects);
  if (w.skirmish) placeSpecialWeapons(w, map.objects);
  for (const f of m.fields) w.fields.push(f);
  w.mapObjects = new Map();
  for (const [i, o] of map.objects.entries())
    if (o.type.behaviors().has('MARKER') || o.type.bool('Is_Marker')) w.mapObjects.set(i, [new TacticalMarker(o, () => w.neutral)]);
  for (const x of m.mapObjects) {
    const type = db.type(x.type),
      owner = x.player < 0 ? w.neutral : w.players.find(p => p.id === x.player);
    const u = type && owner && w.spawn(type, owner, x.x, x.y, x.heading);
    if (!u || u.isSquad) continue;
    u.z = x.z || 0;
    u.roll = x.roll;
    u.pitch = x.pitch;
    u.mapIndex = x.mapIndex;
    u.syncObj?.();
    w.mapObjects.set(x.mapIndex, [u]);
  }
  // (the map's decorations craft can hit: main.js placeScenery)
  if (m.scenery?.length)
    w.sfScenery = m.scenery.flatMap(({ type, ...o }) => {
      const t = db.type(type),
        rawModel = t && getModelData(t.str('Space_Model_Name'));
      return rawModel ? [{ ...o, type: t, rawModel, isScenery: true, dead: false }] : [];
    });

  const game = { world: w, land: false, map, setup: m.setup, human: w.viewer, ais: [], message() {}, setEnvironmentIndex() {} };
  // A type met in the battle whose models are not loaded: its units take them once they are.
  const loads = new Map();
  const artFor = (game.artFor = type => {
    if (!type) return null;
    if (!loads.has(type)) {
      const here = [...modelsForType(type, null, new Set(), new Set())].every(n => !n || getModelData(n));
      const load = here ? null : loadArt([type]).catch(() => null);
      loads.set(type, load);
      load?.then(() => loads.set(type, null));
    }
    return loads.get(type);
  });
  w.lateArt = unit => artFor(unit.type)?.then(() => unit.takeLateModel());

  const scripts = m.switches?.includes('noscripts')
    ? null
    : await ScriptHost.create(game).catch(e => {
        console.warn('battle thread: scripts', e);
        return null;
      });
  if (scripts) {
    game.scripts = w.scripts = scripts;
    scripts.budgetMs = 4;
    if (m.switches?.includes('noplans')) scripts.plansOff = true;
  }
  w.starfighterMode = new StarfighterMode(w, m.setup.starfighterMode, m.setup.sfOptions);
  w.starfighterMode.init();
  w.radarAlways = true;
  // (the hull shapes shots and crashes meet, made before the battle runs rather than on each kind of ship's first hit:
  // sim.js meshStepNormal)
  const warm = [
    ...fleetsOf(m.setup).map(n => getModelData(db.type(n)?.str('Space_Model_Name'))),
    ...w.units.map(u => u.rawModel),
    ...(w.sfScenery || []).map(o => o.rawModel)
  ];
  if (!warmLater) warmSolids(warm);
  if (scripts) {
    await scripts.prime().catch(e => console.warn('battle thread: scripts', e));
    await scripts.compileAll(3000).catch(() => null);
  }
  return { world: w, game, scripts, warm: warmLater ? warm : [] };
}

// The battle's steps, and its news to the page on `session` (a PortSession).
export class BattleHost {
  constructor({ world, game, scripts }, session, cfg = {}) {
    this.world = world;
    this.scripts = scripts;
    this.said = new Set();
    this.times = { n: 0, sim: 0, net: 0, scripts: 0, worst: 0 };
    // (the link's own work, inside the step's end)
    const net = (this.net = new SfNet(game, { link: PORT_LINK, ...cfg, role: 'host', me: THREAD_PEER, session, peers: [PAGE_PEER] }));
    net.start();
    // (the page may ask for the battle before its first step)
    net.primed = true;
    net.scanNew([]);
    const hostStep = net.hostStep;
    net.hostStep = () => {
      const from = performance.now();
      try {
        hostStep.call(net);
      } finally {
        this.times.net += performance.now() - from;
      }
    };
  }

  step() {
    const w = this.world,
      T = this.times,
      from = performance.now();
    guard(this.said, 'the battle step', () => {
      w.updateBegin(TICK);
      try {
        w.updateSome(Infinity);
      } finally {
        w.updateEnd();
      }
    });
    const then = performance.now();
    if (this.scripts) guard(this.said, 'the scripts', () => this.scripts.update(TICK));
    const end = performance.now();
    T.n++;
    T.sim += then - from;
    T.scripts += end - then;
    T.worst = Math.max(T.worst, end - from);
  }

  // What the steps since the last look cost, in milliseconds a step (`net` is part of `sim`).
  report() {
    const { n, sim, net, scripts, worst } = this.times;
    this.times = { n: 0, sim: 0, net: 0, scripts: 0, worst: 0 };
    return n ? { steps: n, step: (sim + scripts) / n, sim: sim / n, net: net / n, scripts: scripts / n, worst } : null;
  }

  // The pilot has skipped the opening (ui.js): their jump need not wait for it any more.
  skipOpening(player = this.world.viewer) {
    const w = this.world,
      mode = w.starfighterMode;
    if (!(mode.openingUntil > w.time)) return;
    mode.openingUntil = w.time;
    for (const u of w.units) if (u.player === player && u.hyper && !u.hyper.out && u.hyper.holdUntil > w.time) u.hyper.holdUntil = w.time;
  }
}
