import { battleEra } from './battleera.js';
import { tacticalIntro } from './tacticalintro.js';
import { cheatsAllowed, startBattleCheats, battleCheatRecord, battleCheatResult, restoreGodUnits, landOwners } from './cheats.js';
import { followRevealCheat } from './reveal.js';
import { TacticalMarker } from './tacticalobjects.js';
import { colorizes } from './teamcolor.js';
import { setTacticalRules } from './tacticalrules.js';
import { linkedParent, reportLinkedVictory, authoredMapOwner, keepDefendersVersion, ensureMissionPlayers, missionMapActor, alliedTeam } from './linktactical.js';
import { mpBattleParent } from './galacticmpbattle.js';

import * as THREE from 'three';
import { landImpact } from './landimpact.js';
import { savedShieldTimes, restoreShieldTimes } from './landshields.js';
import { db, selectionBoxColors } from '../gamedata.js';
import { switchTarget } from './switchsides.js';
import { BattleEditor, editsBattle } from './battleeditor.js';
import { applyMapAI, loadMap, startEnvironment } from '../ted.js';
import { loadModel, lighting, throughCloud, setPlanetEnvironment, setWind, depthMaterial, programSources, planetClock } from '../model.js';
import { env as gpuEnv, wantGPU } from '../gpu/env.js';
import { hasShadowVolume, loadALO } from '../alo.js';
import { iconUrl, iconCanvasRect, iconAtlas, atlasIcon } from '../icons.js';
import { renderSkyAtlas, clearSkyAtlas } from '../skyreflect.js';
import { refreshModEffects } from '../d3d9/material.js';
import { texturesReady } from '../dds.js';
import { buildTerrain, buildWater, drawSky, skyMaterial, lightSky, heightAt, paintFog, fogTexture, CELL } from './terrain.js';
import { LandWorld, costOf, timeOf, isUpgrade, buildsFor, FACING, placeRotation, landPop } from './land.js';
import { showHand, formation, slotAt, stretched, laidOut, WHEEL_TURN } from './placehand.js';
import { ArcView } from './directview.js';
import { ChaseView } from './chaseview.js';
import { OrbitalRTS } from './orbitalrts.js';
import { orbitalWanted, standaloneSpace } from './orbitlink.js';
import { ForceRules } from './forcerules.js';
import { ControlScreens } from './controlscreens.js';
import { ControlRules } from './controlrules.js';
import { chooseSingleUnits } from './singleunits.js';
import { addModScripts, withControlRules, withFrontRules } from './gamemodes.js';
import { useMadeTypes } from './madetypes.js';
import { Shooter, shooterWanted } from './shooter.js';
import { ShooterNet } from './shooternet.js';
import { TrackCam, TRACK_LOOK } from './trackcam.js';
import { Menus } from './menus.js';
import { loadHudAssets } from './hud.js';
import { LandUI, sidePlayersOf } from './landhud.js';
import { VictoryNotice } from './victorynotice.js';
import { TacticalPauseShell } from './pauseshell.js';
import { SelectionRings, loadBlobMaterials } from './render.js';
import { shownAbility, abilityIconName } from './ui.js';
import { landBarWidth, showsHealthBar } from './healthbars.js';
import { grabBarArt, grabIconSize, GrabIconStamps, ICON_MODE } from './grabicon.js';
// The bar over a squad of soldiers, its thickness, and how fast bars grow as the camera closes in: measured on the
// original game's bars at two zoom levels (our own fit).
const SQUAD_BAR_WIDTH = 22,
  BAR_THICKNESS = 1.6,
  BAR_GROWTH_POWER = 0.6;
import { Pointers, tacticalPointer } from './pointers.js';
import { showSummary } from './summary.js';
import { openRetryDialog } from './retrydialog.js';
import { openRetreatDialog, resolveTactical, landRosters } from './tacticalautoresolve.js';
import { landConquestRosters, loseLandPool } from './battlefrontresolve.js';
import { tacticalSpeed } from './galacticspeed.js';
import { RetreatCoordinator, createCountdownLabel, showRetreatLine, hasRetreatPrevention } from './retreat.js';
import { aiAbilities, setMine } from './landabilities.js';
import { commandArmy } from './landai.js';
import { LandGoals } from './landgoals.js';
import { DoubleClick } from './doubleclick.js';
import { Decals, scorch } from './landdecals.js';
import {
  activateSpawners,
  addHouse,
  addWall,
  putInside,
  ROUNDING,
  tickCapturables,
  usedOf,
  setupBombard,
  setupBombingRuns,
  bombRunOf,
  bombardOf,
  bombardLightsNow,
  windDisturbances
} from './landbase.js';
import { loadLandTables } from './landtables.js';
import { loadClashes } from './landclash.js';
import { cinematicOpacity } from './tacticalcameradata.js';
import { fogOpacity } from './fogfade.js';
import { hidesInFog, knownFromStart } from './fogreveal.js';
import { LandCinematic } from './landcine.js';
import { Wildlife, isAmbient } from './landlife.js';
import { Bolts } from './landbolts.js';
import { Shots } from './landshots.js';
import { BenchOverlay } from '../benchoverlay.js';
import { loadBrain, Mind, target, buildGoal, aiFreeStore } from './landbrain.js';
import { loadPrioritySets } from './priorities.js';
import { weaponFireSound } from './weaponswap.js';
import { LandScripts, SiteThing } from './landscripts.js';
import { TacticalStoryHost } from './tacticalstory.js';
import { stepTacticalSpeech, releaseTacticalSpeech } from './tacticalspeech.js';
import { fetchText } from '../vfs.js';
import { gfx, pixelRatio, shadowSize, shadowReach, gammaOn, frameCap, menuFrameCap, FrameGate } from '../gfx.js';
import { headsetContext, headsetReady } from '../headset.js';
import { fitShadowToView, shadowBiasFor } from './shadowfit.js';
import { tickGarrisons, adoptGarrisons, applyMapGarrison } from './landgarrison.js';
import { PostFX } from './post.js';
import { photoMode } from './photoslot.js';
import { BoltFeed, boltTint, clearBolts, extraFxOn, useGrade, GRADE } from './extrafx.js';
import { categoryOf, CAT } from './projflight.js';
import { padCounterparts } from './landpads.js';
import { placeLandInvasion, invasionWinner, landInvasionResult, invasionStructureDeath, restoreSheltered } from './campaignland.js';
import { campaignSetup } from './savegame.js';
import { trySaveBattleScripts, restoreBattleScripts, scriptFlags, applyScriptFlags } from './tacticalsave.js';
import { plainGlobalValues } from './globalvalues.js';

async function landCamera() {
  const own = {
    steps: [
      [170, 27],
      [271.5, 45],
      [460, 55],
      [1000, 65],
      [1600, 80]
    ],
    start: 460,
    maxDistance: 460
  };
  const xml = await fetchText('Data/XML/TacticalCameras.xml').catch(() => null);
  const m = xml && /<TacticalCamera\s+Name="Land_Mode">([^]*?)<\/TacticalCamera>/i.exec(xml.replace(/<!--[^]*?-->/g, ''));
  if (!m) return own;
  const get = k => {
    const x = new RegExp('<' + k + '>\\s*([^<]*?)\\s*</' + k + '>', 'i').exec(m[1]);
    return x ? x[1] : '';
  };
  const num = (k, d) => {
    const v = parseFloat(get(k));
    return Number.isFinite(v) ? v : d;
  };
  const pairs = k => {
    const v = get(k)
        .split(/[\s,]+/)
        .map(parseFloat)
        .filter(Number.isFinite),
      out = [];
    for (let i = 0; i + 1 < v.length; i += 2) out.push([v[i], v[i + 1]]);
    return out;
  };
  const steps = [];
  const ps = pairs('Pitch_Spline'),
    ds = pairs('Distance_Spline');
  if (/^(yes|true|1)$/i.test(get('Use_Splines')) && ps.length > 1 && ds.length > 1) {
    const near = ds[0][1],
      far = ds[ds.length - 1][1];
    for (const [f, pitch] of ps) if (f <= 1) steps.push([near + f * (far - near), pitch]);
  } else {
    const pitch = num('Pitch_Default', 50);
    steps.push([num('Distance_Min', 170), pitch], [num('Distance_Max', 460), pitch]);
  }
  for (const n of ['', '2']) {
    const d = num('Tactical_Overview_Distance' + n, 0),
      p = num('Tactical_Overview_Pitch' + n, 0);
    if (d > steps[steps.length - 1][0] && p > 0) steps.push([d, Math.min(89, p)]);
  }
  if (steps.length < 2 || !(steps[steps.length - 1][0] > steps[0][0])) return own;
  return {
    steps,
    start: Math.min(steps[steps.length - 1][0], Math.max(steps[0][0], num('Distance_Default', 460))),
    horizontalFov: num('Fov_Default', 55),
    maxDistance: num('Distance_Max', 460)
  };
}
import { ParticleManager, loadParticles } from '../particles.js';
import { basisOf } from '../particlesim.js';
import { LandInstances, viewTest, shaderScene } from './landinstances.js';
import { MirrorRenderer, mirrorSupported } from '../mirror.js';
import { loadBlackMarket } from './blackmarket.js';
import { giveFreeUpgrades } from './planetabilities.js';
import { stageStart } from './transit.js';
import { stepDualFlash, tutorialFx, tacticalTutorialInput } from './tutorialrewards.js';
import { lightningState, stepLightning } from './weatherlightning.js';
import { loadALA, animName, AnimState } from '../ala.js';
import { simRandom, seedSim, simRandomState, simSeed } from './simrandom.js';
import { startUnitNames } from './unitnames.js';
import { resetLandIds, preloadLand, landModelName } from './land.js';
import { resetBrainIds, adjustmentKey } from './landbrain.js';
import {
  startLandSetup, stepLandSetup, setupPrompt, setupVisible, paintSetupFog,
  beginSetupDrag, cancelSetupDrag, previewSetupDrag, finishSetupDrag
} from './landsetup.js';
import { executeLand } from './landcommands.js';
import { Lockstep, TURN, CHAT_MAX, chatText, loadBeacon, waitText } from './netgame.js';
import { unitHash } from './desyncreport.js';
import { ticker } from '../net.js';
import { openDialog } from './dialogs.js';

import { showLoadScreen, endLoadScreen, showLoadWait } from './loadscreen.js';
import { showSplash, hideSplash } from '../splash.js';
import { RightButtonScroll } from './rightscroll.js';
import { pressed, held, groupKey, bothButtonsRotate, rightButtonScroll, keysOf, keyName, edgePan, mouseBind, scrollScale, fastScrollFactor } from './keybinds.js';
import { drawGroupBadge } from './controlgroups.js';
import { beaconType } from './beacons.js';
import { SpectatorView } from './spectator.js';
import { releaseRenderer } from '../rendererrelease.js';
import { releaseCanvas } from '../canvasrelease.js';
import { TacticalMovies } from './tacticalmovies.js';
import { escapeStoryCutscene, stepCutsceneSkip } from './cutsceneskip.js';
import { modePage } from './modepage.js';
import { shareOf } from './modshare.js';
import { ownLine, ownText } from '../ownlabels.js';

const LAND_TICK = 1 / 30;
// how often a Battlefront side looks whether it can research the next tech level, in seconds
const TECH_CHECK = 3;
// The engine blends into an ability's attack animation over 0.2 s before its model proxy starts emitting.
const PROXY_FX_BLEND_SECONDS = 0.2;
// cos of 10 degrees: how far a unit's proxy bone may turn before its particle system is made again
const PROXY_FX_REAIM_COS = Math.cos((10 * Math.PI) / 180);
const proxyAxisZ = basis => (basis ? basis[8] : 1),
  proxyAxisCos = (a, b) => (a ? a[6] : 0) * (b ? b[6] : 0) + (a ? a[7] : 0) * (b ? b[7] : 0) + proxyAxisZ(a) * proxyAxisZ(b);
const ARMED_ORDERS = new Set(['guard', 'attack', 'move', 'attackmove']);
const nextTask = () =>
  new Promise(r => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => r();
    ch.port2.postMessage(0);
  });

const DEG = Math.PI / 180;
// the hull fraction a map object was placed with (ted.js health): its units start at that share of their health
const startHealth = (list, o) => {
  const f = o.health;
  if (!(f > 0 && f < 1)) return;
  for (const x of list) for (const m of x.members || [x]) if (m && m.maxHealth > 0) m.health = m.maxHealth * f;
};
const beh = t => (t._landBeh ||= new Set([...t.list('Behavior'), ...t.list('LandBehavior')].map(x => x.toUpperCase())));
const $ = id => document.getElementById(id);
const nameOf = t => db.t(t.str('Text_ID')) || t.name.replace(/^UC_/, '').replace(/_/g, ' ');
const iconOf = t => {
  let n = t.str('Icon_Name');
  if (!n) {
    const c = db.type(t.list('Company_Units')[0]) || db.type(t.str('Tactical_Buildable_Constructed'));
    n = c ? c.str('Icon_Name') : '';
  }
  return n ? iconUrl(n) : '';
};

// A unit of the Neutral player (a story map's bystanders, such as Thyferra's Field Commander) is no enemy: its HUD
// marks take the Neutral faction's own colour, as the original draws a neutral owner, not the enemy red.
// A building that is not one of the structures, such as a mission's palace: it has no way to move.
const isStanding = type => (type._isStanding ??= ![...beh(type)].some(name => /LOCOMOTOR/.test(name)));
const neutralOwned = (world, unit) => unit.side === world.wild && !unit.squad?.native;
const BOMBARDMENT_BARRED = new THREE.Color(0xff0000),
  BOMBARDMENT_ALLOWED = new THREE.Color(0x00ff00);
let neutralColor = null;
const neutralFactionColor = () =>
  (neutralColor ??= (() => {
    const rgb = db.faction('Neutral')?.vec('Color', [150, 150, 150]) || [150, 150, 150];
    return `rgb(${rgb.slice(0, 3).map(n => Math.round(n)).join(',')})`;
  })());
const FOG_PAINT_RATE = 30;
const healthColor = fraction => (fraction > 0.5 ? '#35e04a' : fraction > 0.25 ? '#e0c435' : '#e04535');

const playerSpawnMarker = /^PLAYER_\d+_SPAWN_POINT_MARKER$/i;

// Empire at War numbers player markers separately for each map faction.
// Match the owner to its commander even when the lobby lists the factions in reverse order.
function landStartOwners(objects, teams, factions, setup) {
  const owners = new Map();
  if (setup.campaign || setup.linkedTactical || setup.emptyBattle) return owners;
  const markers = objects.filter(object => playerSpawnMarker.test(object.type.name));
  if (!markers.length || objects.some(object => /^TEAM_\d+_SPAWN_POINT_MARKER$/i.test(object.type.name))) return owners;
  const mapFactions = [...db.factions.values()];
  const remaining = new Set(teams.map(team => teams.indexOf(team)));
  const markerOwners = [...new Set(markers.map(marker => marker.owner))].filter(owner => mapFactions[owner]);
  for (const owner of markerOwners) {
    const side = [...remaining].find(side => factions[side].toUpperCase() === mapFactions[owner].name.toUpperCase());
    if (side === undefined) continue;
    owners.set(owner, side);
    remaining.delete(side);
  }
  // For a mirror match, give the other team the unused starting area.
  for (const owner of markerOwners) {
    if (owners.has(owner) || !remaining.size) continue;
    const side = remaining.values().next().value;
    owners.set(owner, side);
    remaining.delete(side);
  }
  return owners;
}

// Finds the pad a start area's build pad becomes for the side that starts there: the map's own pad, or in a same-faction
// match the counterpart of the side's faction for a pad made for the other one (landpads.js).
function startPads(startOwners, factions) {
  const mapFactions = [...db.factions.values()],
    counterparts = new Map();
  for (const [owner, side] of startOwners) {
    const areaFaction = mapFactions[owner].name;
    if (areaFaction.toUpperCase() !== factions[side].toUpperCase()) counterparts.set(owner, padCounterparts(areaFaction, factions[side]));
  }
  const padFor = object => {
    const side = startOwners.get(object.owner);
    if (side === undefined || !beh(object.type).has('TACTICAL_BUILD_OBJECTS')) return null;
    if (buildsFor(object.type, factions[side]).length) return object.type;
    return counterparts.get(object.owner)?.(object.type) || null;
  };
  return { padFor, exchanged: counterparts.size > 0 };
}

function hostileOwner(t, o) {
  const affil = t.list('Affiliation').map(f => f.trim().toUpperCase());
  if (affil.length) return affil.includes('HOSTILE') && !affil.some(f => f !== 'HOSTILE' && f !== 'NEUTRAL');
  const owner = o.owner >= 0 ? [...db.factions.values()][o.owner]?.name : null;
  return !!owner && owner.toUpperCase() === 'HOSTILE';
}

async function spawnMapLoadTables(game, world, map) {
  const rows = [];
  for (const o of map.objects) {
    const text = o.type.str('Map_Load_Spawn_Table');
    if (!text) continue;
    const parts = text
        .split(',')
        .map(x => x.trim())
        .filter(Boolean),
      table = [];
    let total = 0;
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const t = db.type(parts[i]),
        w = parseFloat(parts[i + 1]);
      if (t && w > 0) table.push({ t, at: (total += w) });
    }
    if (!table.length || simRandom() < 1 - total) continue;
    const r = simRandom() * total,
      pick = (table.find(e => r <= e.at) || table[table.length - 1]).t;
    rows.push({ o, t: pick });
  }
  for (const { o, t } of rows) {
    const affil = t
      .list('Affiliation')
      .map(f => f.trim().toUpperCase())
      .filter(Boolean);
    let side = -1;
    const present = f => world.factions.findIndex(x => String(x).toUpperCase() === f),
      neutral = f => !!db.faction(f)?.bool('Is_Neutral') || f === 'NEUTRAL',
      owned = affil.find(f => present(f) >= 0 || neutral(f) || f === 'HOSTILE');
    if (owned) side = present(owned) >= 0 ? present(owned) : neutral(owned) ? -1 : world.wild;
    else {
      const owner = o.owner >= 0 ? [...db.factions.values()][o.owner]?.name : null;
      side = owner ? present(owner.toUpperCase()) : -1;
      if (side < 0 && owner) side = db.faction(owner)?.bool('Is_Neutral') ? -1 : world.wild;
    }
    const forced = world.alwaysSide(t);
    if (forced !== undefined) side = forced;
    const at = { type: t, pos: o.pos, rot: o.rot, scale: 1 };
    let made = null;
    try {
      if (beh(t).has('CAPTURE_POINT')) {
        const { pt, capturable } = await world.addCapturePoint(at, side);
        pt.hostile = side === world.wild && hostileOwner(t, o);
        made = capturable || { type: t, point: pt };
      } else if (t.has('Company_Units') || beh(t).has('WALK_LOCOMOTOR')) {
        const q = await world.spawn(t.name, o.pos[0], o.pos[1], o.rot[2] * DEG, side < 0 ? world.wild : side);
        if (q && (side < 0 || side === world.wild)) {
          q.native = true;
          for (const m of q.members) m.captures = false;
        }
        made = q?.members?.[0] || null;
      } else if (t.str('Lua_Script') && !t.str('Behavior').trim() && !t.str('LandBehavior').trim()) {
        const q = await world.spawn(t.name, o.pos[0], o.pos[1], o.rot[2] * DEG, side);
        made = q?.members?.[0] || null;
      } else if (t.str('Land_Model_Name')) {
        const site = {
          base: false,
          side: side < 0 ? world.wild : side,
          point: { side: -1, type: t },
          x: o.pos[0],
          y: o.pos[1],
          z: o.pos[2],
          rot: o.rot,
          scale: 1,
          options: [],
          structure: null,
          building: null
        };
        made = await world.finishSite(site, t, site.side);
      }
    } catch (e) {
      console.warn('map load spawn', t.name, e);
    }
    game.sandboxStructure = made || { type: t };
  }
}

function readyDrawsOnly(R) {
  if (!R.extensions.get('KHR_parallel_shader_compile')) return;
  R.skippedDraws = 0;
  const props = R.properties,
    direct = R.renderBufferDirect.bind(R),
    building = new WeakSet();
  R.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    const prog = props.get(material).currentProgram;
    if (prog) {
      if (prog.isReady()) return direct(camera, scene, geometry, material, object, group);
      R.skippedDraws++;
      return;
    }
    R.skippedDraws++;
    if (!scene || building.has(material)) return;
    building.add(material);
    queueMicrotask(() =>
      Promise.resolve(R.compileAsync(object, camera, shaderScene(scene)))
        .catch(() => {})
        .then(() => building.delete(material))
    );
  };
}

const LAND_BOLT = { radius: 45, power: 0.9, blast: 110, blastPower: 1.6, blastTime: 0.18 };
const LOAD_WAIT = { first: 20000, after: 2000 },
  LOAD_LATE = Symbol('late');
// What a vehicle's model has for its end: blasts and the fire under the wreck.
const DEATH_EMITTER = /^P_(EXPLOSION|GROUND_FIRE_DEATH)/i;

// What an enemy builds stays unknown until the player sees the place.
export const siteBarShown = (world, site, side) => world.ally(site.building.side, side) || !world.viewFogged(site.x, site.y);

// Kept once what is being drawn is in sight: two frames after finished() is kept, and that twice, as the first picture
// can lack what was still being prepared.
const onCanvas = async finished => {
  for (let i = 0; i < 2; i++) {
    await finished();
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  }
};

export class LandGame {
  constructor(setup, { audio, progress }) {
    this.setup = setup;
    this.audio = audio;
    this.progress = progress;
    this.environmentFogEnabled = true;
    this.noSave = !!(setup.campaign && setup.net);
    this.paused = false;
    this.over = false;
    this.landBattle = true;
    this.netRole = setup.shooterNet?.role || null;
    this.remoteBattle = !!setup.net && setup.net.me !== 0;
    this.speed = setup.net || setup.benchmark || setup.attract ? 1 : tacticalSpeed();
    this.tacticalWinner = undefined;
    if (setup.net) {
      resetLandIds();
      resetBrainIds();
      seedSim(setup.seed >>> 0);
    }
    if (!setup.campaign) startUnitNames(setup.seed ?? simSeed());
    const netMe = setup.net ? setup.net.me : setup.shooterNet && (setup.shooterNet.role === 'client' || setup.campaign || setup.hotjoin) ? setup.shooterNet.me : undefined;
    const human =
      (netMe !== undefined && setup.players.find(p => (p.human && p.peer === netMe) || p.peers?.includes(netMe))) ||
      setup.players.find(p => p.human) ||
      setup.players[0];
    this.observer = !!setup.spectate || (!setup.campaign && !!setup.net?.spectators?.includes(setup.net.me));
    this.spectator = this.observer || !!setup.net?.spectators?.includes(setup.net.me);
    this.players = setup.players;
    this.me = setup.players.indexOf(human);
    this.teams = setup.players.map(p => p.team);
    this.myTeam = human.team;
    this.factions = setup.players.map(p => p.faction || setup.teamFactions[p.team] || setup.teamFactions[0]);
    this.ai = setup.players.map(() => ({ timer: 4 + simRandom() * 3, wait: null, sleep: 0 }));
    this.view = { x: 0, y: 0, dist: 460, yaw: -90 * DEG, pitch: 55 * DEG };
    this.keys = new Set();
    this.bolts = [];
    this.zones = [];
    this.aiTimer = 5;
    this.hudTimer = 0;
    this.frame = this.frame.bind(this);
    this.life = new AbortController();
  }

  listen(ev, fn, opts) {
    addEventListener(ev, fn, { ...(typeof opts === 'boolean' ? { capture: opts } : opts), signal: this.life.signal });
  }

  dispose() {
    clearSkyAtlas();
    this.modeDisplay?.dispose();
    this.modeScreens?.dispose();
    this.modShare?.dispose();
    this.editor?.dispose();
    this.orbitalRTS?.dispose();
    this.headset?.dispose();
    this.headset = null;
    this.shooter?.dispose();
    this.shooterNet?.dispose();
    this.fx?.dispose();
    releaseTacticalSpeech(this);
    this.modeSuspended = true;
    this.over = true;
    this.life.abort();
    this.setupLabel?.remove();
    this.missTicker?.stop();
    this.lock?.close();
    this.cine?.stop?.();
    if (this.menus) while (this.menus.stack.length) this.menus.stack.pop().close();
    this.ui?.destroy?.();
    this.pauseShell?.dispose();
    this.pauseShell = null;
    this.spectatorView?.destroy();
    this.spectatorView = null;
    this.reportView?.destroy();
    this.reportView = null;
    this.victoryNotice?.remove();
    this.bench?.dispose?.();
    releaseCanvas(this.bars);
    this.bars = null;
    if (this.cast?.target) {
      this.cast.target.depthTexture?.dispose?.();
      this.cast.target.dispose?.();
      this.cast = null;
    }
    if (this.extraFx) {
      this.extraFx.resize(1, 1);
      this.extraFx = null;
    }
    const R = this.renderer;
    if (R?.isMirror) R.dispose?.();
    else if (R) {
      releaseRenderer(R);
      R.dispose();
      R.forceContextLoss();
    }
    releaseCanvas(R?.domElement);
    this.renderer = null;
    if (this.gpu) {
      this.gpu.dispose();
      releaseCanvas(this.gpu.domElement);
      this.gpu = null;
    }
    this.endTrack();
    this.track?.destroy();
    this.chase?.destroy();
    if (window.game === this) window.game = null;
  }

  resumeModeMusic() {
    if (!this.music) return;
    const mode = this.music.mode || 'ambient';
    this.music.mode = '';
    this.setMusic(mode);
  }

  setMusic(mode, fade = false) {
    const m = this.music;
    if (!m || !this.audio.setPlaylist) return;
    const list = m[mode] && m[mode].length ? m[mode] : m.battle.length ? m.battle : m.ambient;
    if (m.mode === mode || !list.length) return;
    m.mode = mode;
    // Battlefront crossfades between the calm and battle music.
    this.audio.setPlaylist(list, fade, false, fade && this.shooter ? 2.5 : 0);
  }

  updateMusic() {
    const m = this.music,
      w = this.world;
    if (!m || this.over || !w) return;
    const sh = this.shooter;
    if (sh) {
      // Battlefront: the battle music comes in with the fight around the player and swells with it
      const H = sh.heat || 0;
      if (m.mode !== 'battle' && (H > 0.18 || w.time - m.fought < 1)) this.setMusic('battle', true);
      else if (m.mode === 'battle' && H < 0.06 && w.time - m.fought >= m.peace) this.setMusic('ambient', true);
      this.audio.setMusicSwell?.(m.mode === 'battle' ? 0.62 + 0.38 * H : 0.9);
      return;
    }
    if (m.mode !== 'battle' && w.time - m.fought < 1) this.setMusic('battle', true);
    else if (m.mode === 'battle' && w.time - m.fought >= m.peace) this.setMusic('ambient', true);
  }

  scriptEffect(kind, d) {
    if (kind !== 'scriptHighlight' || !d?.unit) return;
    const u = d.unit.members?.find(m => !m.dead) || d.unit.site?.structure || d.unit,
      parent = u.holder || u.mesh || u.inst?.root;
    if (parent) tutorialFx(this).highlight(d.unit, d.on, { parent, kind: d.small ? 'Object_Highlight_Small' : 'Object_Highlight', z: d.z || 0 });
  }

  message(text, cls, color, life) {
    this.say(text, cls, color, life);
  }
  togglePause() {
    if (this.lock) this.lock.togglePause();
    else this.userPaused = this.paused = !this.paused;
  }
  setSpeed(s) {
    if (this.lock) {
      if (s !== this.speed) this.lock.setSpeed(s);
    } else this.speed = s;
  }

  command(cmd) {
    if (this.observer) return null;
    if (this.spectator) {
      this.message?.(ownText('You are watching this battle.'), 'bad');
      return null;
    }
    if (this.lock) {
      this.lock.command(cmd);
      return null;
    }
    this.tacticalStory?.command?.(this.world, cmd);
    const r = executeLand(this, this.me, cmd);
    this.commandResult(cmd, r);
    return r;
  }
  execute(pid, cmd) {
    const planetary = this.orbitalRTS;
    if (cmd.c === 'spaceOrder') {
      if (!planetary?.space || planetary.spaceFinished) return;
      const player = planetary.world.players[pid];
      if (player && typeof cmd.order?.c === 'string') return planetary.lib.execute(planetary.world, player, cmd.order);
      return;
    }
    if (planetary?.landFinished && cmd.c !== 'left') return;
    return executeLand(this, pid, cmd);
  }
  commandResult(cmd, r) {
    if (cmd.c === 'spaceOrder') {
      if (r) this.orbitalRTS.space.commandResult(cmd.order, r);
      return;
    }
    if (!r || !r.why) return;
    if (r.soft) {
      this.say(r.why);
      return;
    }
    this.say(r.why, 'bad');
    this.audio.play('GUI_Bad_Sound');
    if (cmd.c === 'build' && /population cap|unit max/i.test(r.why))
      this.audio.play(db.faction(this.factions[this.me])?.str('SFXEvent_Tactical_Pop_Cap_Reached'));
  }
  netPlayer(i) {
    const p = this.players[i];
    if (!p) return null;
    return ((this.netPlayers ||= [])[i] ||= {
      id: i,
      get name() {
        return p.name || 'Player';
      },
      get team() {
        return p.team;
      },
      get human() {
        return !!p.human;
      },
      left: false,
      color: p.color
    });
  }
  // What this player hears and sees on the radar of a death.
  reportDeath(unit) {
    const { world } = this,
      ours = world.ally(unit.side, this.me);
    if (unit.structure && ours) this.audio.play(unit.type.str('SFXEvent_Unit_Lost'));
    if (!world.fog || ours || unit.seen !== false) this.ui?.radar?.event('Default_Unit_Die', unit.x, unit.y);
  }

  countDeath(unit) {
    this.reportView?.landDeath(unit);
    if (!this.world.companyLost(unit)) return;
    const team = this.teams[unit.side] ?? 'w' + unit.side,
      type = unit.squad?.type || unit.type;
    if (!this.losses.has(team)) this.losses.set(team, new Map());
    const lost = this.losses.get(team);
    lost.set(type, (lost.get(type) || 0) + 1);
  }
  // The battle report's figures, carried over a resync (Lockstep.relaunch): the save holds the battle, not what
  // this machine has counted about it, so without this the report would start again at Built 0 / Lost 0 with a flat
  // graph. Earned income is only report figures as well (World.earned and collected decide nothing).
  keepReport() {
    const w = this.world;
    return {
      view: this.reportView?.carry?.() || null,
      losses: [...(this.losses || new Map())].map(([k, m]) => [k, [...m].map(([t, n]) => [t.name, n])]),
      earned: w?.earned ? w.earned.slice() : null,
      collected: Array.isArray(w?.collected) ? w.collected.slice() : null
    };
  }
  takeReport(k) {
    const w = this.world;
    if (k.view) this.reportView?.adopt?.(k.view);
    if (Array.isArray(k.losses))
      for (const [key, list] of k.losses) {
        const m = new Map();
        for (const [name, n] of list) {
          const t = db.type(name);
          if (t) m.set(t, n);
        }
        this.losses.set(key, m);
      }
    for (const f of ['earned', 'collected'])
      if (Array.isArray(k[f]) && Array.isArray(w[f]) && k[f].length === w[f].length) for (let i = 0; i < k[f].length; i++) w[f][i] = Math.max(w[f][i], k[f][i]);
  }
  hashState(keep = null) {
    const w = this.world;
    let h = 0x811c9dc5 | 0;
    const f64 = new Float64Array(1),
      u32 = new Uint32Array(f64.buffer);
    const mixInt = v => {
      h = Math.imul(h ^ (v | 0), 0x01000193);
    };
    const mix = v => {
      f64[0] = v || 0;
      mixInt(u32[0]);
      mixInt(u32[1]);
    };
    mix(w.time);
    const planetary = this.orbitalRTS;
    if (planetary?.space) {
      mixInt(planetary.lib.stateHash(planetary.world));
      mixInt(planetary.spaceFinished);
      mixInt(planetary.landFinished);
      for (const drop of planetary.drops.drops) {
        mixInt(drop.unit?.id);
        mixInt(drop.F.side);
        mix(drop.t);
        mix(drop.wait);
      }
    }
    for (const x of simRandomState()) mixInt(x);
    for (const c of w.credits) mix(c);
    mixInt(w.units.length);
    mixInt(w.squads.length);
    mixInt(w.shots.length);
    for (let i = 0; i < w.units.length; i++) {
      const u = w.units[i],
        g = unitHash([u.x, u.y, u.heading, u.health, u.shield, u.dead ? 1 : 0]);
      mixInt(u.squad?.id || 0);
      mixInt(g);
      if (keep) {
        keep.ids.push(u.id ?? 'u' + i);
        keep.hs.push(g);
      }
    }
    return h >>> 0;
  }
  switchSides(target = '') {
    if (this.setup.net || this.observer) return false;
    const n = this.players.length,
      from = this.me,
      to = switchTarget(n, from, i => !!db.faction(this.factions[i])?.bool('Is_Debug_Switchable_To', false), i => this.factions[i], target);
    if (to === from || !this.players[to]) return false;
    this.players[from].human = false;
    this.players[from].difficulty ||= 'medium';
    this.players[to].human = true;
    this.me = to;
    this.world.viewer = to;
    this.ui?.refresh?.();
    return true;
  }
  landFreeStore(side, scriptName) {
    const world = this.world;
    return () =>
      this.scripts.host.freeStore(
        world.sidePlayers[side],
        scriptName,
        () => {
          const assigned = new Set((this.ai[side].plans || []).flatMap(plan => plan.force));
          return world.squads.filter(
            squadron =>
              squadron.side === side &&
              squadron.members.length &&
              !squadron.structure &&
              !squadron.arriving &&
              !squadron.native &&
              !squadron.members[0].inside &&
              !squadron.members[0].flies &&
              !squadron.aiPlan &&
              !squadron.noAI &&
              !squadron.loose &&
              !squadron.mine &&
              !squadron.busy &&
              !squadron.pending &&
              !squadron.entering &&
              !assigned.has(squadron)
          );
        },
        this.scripts.commanders[side]
      );
  }

  switchLandControl(side, profile) {
    const commander = this.scripts?.commanders[side];
    if (commander) {
      commander.tried.clear();
      commander.mind = null;
    }
    const controller = { timer: 4, wait: null, sleep: 0, playerType: profile?.name, disabled: true };
    this.ai[side] = controller;
    this.freeStores?.delete(side);
    this.brains[side] = null;
    if (!this.players[side].human) this.applyLandDifficulty(side, null);
    if (!profile) return;
    controller.ready = loadBrain(this.factions[side], profile.name)
      .then(brain => {
        if (this.ai[side] !== controller) return;
        this.brains[side] = brain;
        const player = this.players[side];
        if (!player.human) this.applyLandDifficulty(side, this.world.tables?.difficulty.get(adjustmentKey(brain, player.difficulty)));
        controller.disabled = false;
        if (profile.land && this.storyFreeStores) this.landFreeStore(side, profile.land)();
      })
      .catch(error => this.tacticalStory.errors.set('AI control ' + this.factions[side], error.message));
    if (this.setup.net) this.freeStoreJobs?.push(controller.ready);
  }

  applyLandDifficulty(side, adjustment) {
    const previous = this.world.mods[side];
    const { build, credit, damage, health, shield, sleep } = adjustment || { build: 1, credit: 1, damage: 1, health: 1, shield: 1, sleep: 0 };
    this.ai[side].sleep = sleep;
    this.world.mods[side] = { build, credit, damage, health, shield };
    const healthRatio = health / previous.health;
    const shieldRatio = shield / previous.shield;
    if (healthRatio === 1 && shieldRatio === 1) return;
    for (const unit of this.world.units) {
      if (unit.side !== side || unit.dead) continue;
      unit.health *= healthRatio;
      unit.maxHealth *= healthRatio;
      unit.shield *= shieldRatio;
      unit.maxShield *= shieldRatio;
    }
  }

  takeOver(p, pid) {
    const space = this.orbitalRTS?.space;
    if (space && !this.orbitalRTS.spaceFinished) {
      const player = space.world.players[pid];
      space.takeOver(player);
      player.left = true;
    }
    const cfg = this.players[pid];
    if (!cfg || !cfg.human || this.world.beaten.has(this.teams[pid])) return false;
    cfg.human = false;
    cfg.difficulty = cfg.difficulty || 'medium';
    if (this.netPlayers?.[pid]) this.netPlayers[pid].left = true;
    const fs = this.freeStores?.get(pid);
    if (fs) fs();
    return true;
  }
  beaconReady() {
    const w = this.world;
    return !!this.lock && !!beaconType(db.faction(this.factions[this.me])) && (!w.beacons || w.beacons.ready(this.me, w.time));
  }

  beaconPlaced(b) {
    if (!this.world.ally(b.owner, this.me)) return;
    this.audio.play(b.type.str('SFXEvent_Beacon_Placed'));
    this.ui.radar?.event(b.type.str('Beacon_Radar_Map_Event_Name').trim(), b.x, b.y);
  }

  async openChat() {
    if (this.chatDlg) {
      this.chatDlg.edit('IDC_IME_EDITBOX')?.focus();
      return;
    }
    if (this.chatOpening) return;
    this.chatOpening = true;
    const dlg = await openDialog('IDD_INGAME_CHAT_DIALOG', { modal: false }).catch(() => null);
    this.chatOpening = false;
    if (!dlg) return;
    this.chatDlg = dlg;
    this.spectatorView?.placeChat(dlg);
    let team = !!this.chatTeam;
    const box = dlg.edit('IDC_IME_EDITBOX');
    dlg.check('IDC_TEAM_MEMBERS_ONLY', team, v => {
      team = this.chatTeam = v;
      box?.focus();
    });
    const close = () => {
      dlg.close();
      this.chatDlg = null;
    };
    if (!box) {
      close();
      return;
    }
    box.maxLength = CHAT_MAX;
    box.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (box.value.trim()) this.audio.play('GUI_Common_Chat_Send');
        this.lock?.say(box.value, team);
        close();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });
    box.focus();
  }
  chatLine(from, text, team, mine) {
    if (this.orbitalRTS?.inSpace) return this.orbitalRTS.space.chatLine(from, text, team, mine);
    if (!from) return;
    this.say(chatText(from, text, team), 'chat', from.color || '');
    if (!mine) this.audio.play('GUI_Common_Chat_Receive');
  }

  // the loading screen's word on who a multiplayer battle waits for (Lockstep.showWait); null once it begins
  loadWait(info, skip = null) {
    showLoadWait(waitText(info), skip);
  }

  async prepareLockstep() {
    this.progress('Preparing the battle', 0.97);
    if (this.scripts) await this.scripts.host.preloadAll();
    await Promise.all(this.freeStoreJobs || []);
    this.speed = 1;
    this.lock = new Lockstep(this, this.setup.net);
    this.lock.shareMods(shareOf(this));
    if (this.orbitalRTS) {
      // A single-front snapshot cannot resume a paired battle.
      this.lock.noResync = true;
      return;
    }
    await this.startLockstep();
  }

  async startLockstep() {
    const { networkLand } = await import('./landauthority.js');
    networkLand(this);
    this.progress('Waiting for the other players', 1);
    await this.lock.ready();
    const planetary = this.orbitalRTS;
    if (this.lock.spaceUnavailable) planetary?.fail();
    else if (planetary && !this.remoteBattle) planetary.companies.connect(planetary.drops);
    if (globalThis.autofireDefault && !this.spectator) {
      this.command({ c: 'autofire', on: true });
      planetary?.space?.command({ c: 'autofire', on: true });
    }
    this.missTicker = ticker(1000 / 30, () => {
      if (this.over) {
        this.missTicker.stop();
        return;
      }
      const now = performance.now();
      if (!document.hidden && now - this.last < 100) return;
      const real = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.lockFrame(real);
    });
  }

  lockFrame(real) {
    if (this.orbitalRTS && !this.begun) return;
    const lock = this.lock;
    if (lock.tacticalStream && !lock.host) {
      lock.tacticalStream.view.frame(real);
      return;
    }
    const behind = lock.behind();
    if (this.paused) this.owed = 0;
    this.owed = Math.min((this.owed || 0) + (this.paused ? 0 : real * this.speed), (4 + behind * TURN) * LAND_TICK);
    if (behind > 1) this.owed = Math.max(this.owed, Math.min(behind, 3) * LAND_TICK);
    if (!this.pumping) this.pump();
    lock.frame(this.owed / LAND_TICK, 3, null);
    if (lock.started && !this.paused && this.owed >= LAND_TICK) {
      if ((this.stalled = (this.stalled || 0) + real) > 2 && !this.stallSaid) {
        this.stallSaid = true;
        const who = lock.waitingFor();
        this.say(who.length ? ownText('Waiting for {who}…', { who: who.join(', ') }) : ownText('Waiting…'), 'bad');
      }
    } else {
      this.stalled = 0;
      this.stallSaid = false;
    }
  }
  async pump() {
    this.pumping = true;
    const w = this.world,
      lock = this.lock;
    try {
      // a company or transport the last tick asked for is still loading: it must come in before the next tick on
      // every machine, so no tick runs until it is placed (World.spawnTurn)
      const loading = () => w.spawnsPending > 0 && ((lock.blocked = 'loading arriving units'), true);
      const planetary = this.orbitalRTS?.space ? this.orbitalRTS : null;
      while (!this.over && this.owed >= LAND_TICK && !loading()) {
        if (planetary && !planetary.prepareTick()) {
          lock.blocked = 'waiting for space battle';
          break;
        }
        if (!lock.step()) break;
        if (this.paused) {
          this.owed = 0;
          break;
        }
        planetary?.stepSpace(LAND_TICK);
        if (this.setupPhase) stepLandSetup(this, LAND_TICK);
        else if (!planetary?.landFinished) {
          w.update(LAND_TICK);
          this.cinematicTransports?.update();
          if (this.scripts) this.scripts.update(LAND_TICK);
          this.landRetreat?.step(LAND_TICK);
          this.stepCommanders(LAND_TICK);
          this.stepEnd(LAND_TICK);
          this.scripts?.host.updateStory(LAND_TICK);
        } else this.stepEnd(LAND_TICK);
        lock.stepped();
        lock.tacticalStream?.publish();
        this.owed -= LAND_TICK;
        await nextTask();
      }
    } catch (e) {
      console.error('[land lockstep]', e);
    } finally {
      this.pumping = false;
    }
  }

  toggleMenu() {
    this.menus.toggle();
  }

  async start() {
    const P = this.progress,
      setup = this.setup;
    if (setup.net && !setup.attract) this.stopBeacon = loadBeacon(setup.net);
    $('lobby').classList.add('hidden');
    if (!setup.attract) showSplash();
    else document.body.classList.add('attract', 'hud-hidden');
    P('Loading map', 0);
    const map = (this.map = await loadMap(setup.mapFile));
    keepDefendersVersion(setup, map);
    ensureMissionPlayers(setup, map);
    startEnvironment(map, setup);
    if (!setup.attract && (await showLoadScreen({ setup, map, land: true }))) hideSplash();
    this.teams = this.players.map(p => p.team);
    this.factions = this.players.map(p => p.faction || setup.teamFactions[p.team]);
    if (setup.linkedTactical) {
      let team = Math.max(-1, ...this.teams) + 1;
      for (const o of map.objects || []) {
        const owner = o.type && authoredMapOwner(setup, o),
          faction = owner && db.faction(owner);
        if (!faction || faction.bool('Is_Neutral') || /^(NEUTRAL|HOSTILE)$/i.test(faction.name) || !missionMapActor(setup, o)) continue;
        if (faction.bool('Can_Control_Planets') && o.type.bool('Is_Branched_Map_Discardable', true) && !o.type.bool('Is_Marker')) continue;
        if (this.factions.some(f => String(f).toUpperCase() === faction.name.toUpperCase())) continue;
        // a faction allied with a side fights on that side's team (linktactical alliedTeam)
        const beside = alliedTeam(setup.teamFactions, faction.name);
        this.factions.push(faction.name);
        this.teams.push(beside >= 0 ? beside : team++);
      }
    }
    while (this.ai.length < this.players.length) this.ai.push({ timer: 4, wait: null, sleep: 0 });
    const t = (this.terrain = map.terrain);
    if (!t) throw new Error('not a land map: ' + setup.mapFile);

    const glOpts = { antialias: gfx.aa !== false, powerPreference: 'high-performance', stencil: true };
    // A battle of Battlefront that can be seen in a VR headset: not with a space battle overhead yet. (WebGPU cannot be
    // shown in one.)
    const forHeadset =
      headsetReady() && shooterWanted(setup) && !setup.attract && !setup.campaign?.orbital && !orbitalWanted(setup) && !globalThis.headlessHost;
    const onThread = !forHeadset && /[?&]worker(&|$)/.test(location.search) && mirrorSupported();
    const renderer = (this.renderer = globalThis.headlessHost?.renderer() ?? (onThread ? new MirrorRenderer({ ...glOpts, webgpu: wantGPU() }) : new THREE.WebGLRenderer(forHeadset ? headsetContext(glOpts) : glOpts)));
    if (renderer.isMirror && renderer.webgpu) renderer.gpuEnv(lighting, programSources);
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.debug.checkShaderErrors = /[?&]shadercheck/.test(location.search);
    readyDrawsOnly(renderer);
    renderer.setPixelRatio(pixelRatio());
    $('view').appendChild(renderer.domElement);
    gammaOn(renderer.domElement);
    if (wantGPU() && !renderer.isMirror && !forHeadset) await this.startGPU();
    this.camera = new THREE.PerspectiveCamera(55, 1, 5, 40000);
    this.camera.up.set(0, 0, 1);
    const scene = (this.scene = new THREE.Scene());
    this.sky = new THREE.Scene();
    this.skyTick = [];

    const env = map.environment;
    P('Building the ground', 0.2);
    t.extraLayers = [
      ...new Set(
        [...db.types.values()]
          .filter(x => x.has('Terrain_Texture_Modifier_Material'))
          .map(x => x.num('Terrain_Texture_Modifier_Material', -1))
          .filter(i => i >= 0)
      )
    ];
    this.ground = await buildTerrain(t);
    lighting.fowMap.value = fogTexture(t);
    lighting.fowSide.value = (t.size - 1) * CELL;
    scene.add(this.ground);
    this.water = await buildWater(t);
    if (this.water) scene.add(this.water);
    await this.applyEnvironment(env);

    if (shooterWanted(setup)) setup.fog = false;
    const world = (this.world = new LandWorld(map, scene, {
      factions: this.factions,
      teams: this.teams,
      credits: setup.credits,
      popCap: setup.popCap
    }));
    world.battleEra = battleEra(setup.battleEra);
    world.campaign = !!setup.campaign;
    world.campaignSides = setup.campaign?.attacker && setup.campaign?.defender ? { attacker: setup.campaign.attacker.side, defender: setup.campaign.defender.side } : null;
    world.landControl = setup.type === 'control';
    world.tacticalRules = setTacticalRules({
      campaign: !!setup.campaign,
      linked: !!(setup.linkedTactical || setup.campaign?.linked),
      skirmish: !!setup.campaign?.skirmishRules,
      corrupted: (setup.campaign?.corruption ?? -1) !== -1
    });
    world.playerSides = this.players.length;
    world.clearShots = !setup.net;
    world.fowOn = setup.fog !== false;
    world.cheats = cheatsAllowed(setup, !!setup.net);
    if (setup.orbitalRTS) this.orbitalRTS = new OrbitalRTS(this);
    startBattleCheats(world, setup, setup.restore?.battle, landOwners(this.factions));
    followRevealCheat(this);
    useMadeTypes(setup.campaign?.galaxy?.madeTypes);
    await addModScripts(setup, 'land');
    chooseSingleUnits(setup, shooterWanted(setup) || !!setup.shooter);
    world.singleUnits = !!setup.singleUnits;
    world.hullFollowsMainGun = !!setup.battleRules?.hullFollowsMainGun;
    if (orbitalWanted(setup)) setup.modes = await withFrontRules(setup);
    if (shooterWanted(setup)) {
      if (this.netRole !== 'client') {
        setup.modes = await withControlRules(setup);
        // play.html?tickets=20 makes a short battle
        const tickets = parseInt(new URLSearchParams(location.search).get('tickets'), 10);
        if (tickets > 0) setup.modes = setup.modes.map(mode => ({ ...mode, settings: { ...mode.settings, Land_Tickets: tickets } }));
      }
      world.forceRules = await ForceRules.of(setup);
      world.controlScreens = new ControlScreens();
      world.controlRules = new ControlRules();
      world.shooter = this.shooter = new Shooter(this);
    }
    world.autofireSides = new Set(!setup.net && !this.observer && this.me >= 0 && globalThis.autofireDefault ? [this.me] : []);
    world.isHumanSide = s => !!this.players?.[s]?.human;
    {
      const c = setup.campaign,
        up = s => String(s || '').toUpperCase(),
        galaxyPlayers = c?.galaxy?.players || [];
      world.spawnerReward =
        c && !c.linked && !setup.linkedTactical && !setup.tacticalStoryPlot
          ? Math.trunc(db.constants.num('Indigenous_Spawn_Destruction_Reward', 0))
          : 0;
      world.spawnerSides = this.factions.map(
        (f, s) => !!this.players?.[s]?.human && !galaxyPlayers.find(q => up(q.faction) === up(f))?.tutorial
      );
    }
    const treasury = setup.campaign?.treasury;
    if (treasury)
      world.tacticalSessions = this.factions.map((f, side) => {
        const t = treasury[String(f).toUpperCase()];
        if (!t) return null;
        const cap = !setup.campaign.skirmishRules && Number.isFinite(t.cap) ? t.cap : Infinity;
        (world.creditCap ||= [])[side] = t.ai ? Math.max(0, cap - Math.max(0, t.credits - t.share)) : cap;
        if (!t.ai) {
          world.credits[side] = t.credits;
          return { ai: false };
        }
        world.credits[side] = t.share;
        return { ai: true, reserve: Math.max(0, t.credits - t.share), released: 0, adjust: t.adjust ?? 1, parts: t.parts || [] };
      });
    world.viewer = this.me;
    world.colorize = colorizes(setup);
    world.colors = this.factions.map((f, i) => {
      const p = this.players[i];
      if (p) return p.color ? new THREE.Color(p.color) : null;
      const c = db.faction(f)?.vec('Color', null);
      return c ? new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255) : null;
    });
    world.tables = await loadLandTables().catch(() => null);
    await loadBlobMaterials().catch(() => null);
    await loadPrioritySets().catch(e => console.warn('targeting priorities not loaded', e));
    await loadClashes().catch(() => null);
    // a campaign battle's computer side plays the AI player type the campaign gives it
    this.factions.forEach((f, side) => {
      if (this.ai?.[side] && !this.players[side]?.human && this.players[side]?.aiPlayerType) this.ai[side].playerType = this.players[side].aiPlayerType;
    });
    this.brains = await Promise.all(this.factions.map((f, side) => loadBrain(f, this.ai?.[side]?.playerType || null).catch(() => null)));
    // START_MOVIE from a battle story; `done` lets STORY_MOVIE_DONE fire
    this.playStoryMovie = (name, done) => {
      const movies = (this.tacticalMovies ||= new TacticalMovies(this, { missing: new Map() }));
      // a full-screen movie over the command bar; the battle waits for it, as the original's movie mode does
      movies.canvas.style.zIndex = '70';
      movies.play(name, { skippable: true, pause: !this.setup?.net });
      movies.onFinish = typeof done === 'function' ? done : null;
      return true;
    };
    this.goals = new URLSearchParams(location.search).has('oldai') ? null : new LandGoals(this);
    world.setWeather(env && env.weather);
    this.players.forEach((p, i) => {
      const d =
        !p.human &&
        world.tables &&
        world.tables.difficulty.get(adjustmentKey(this.brains[i], p.difficulty));
      if (d) {
        world.mods[i] = { build: d.build, credit: d.credit, damage: d.damage, health: d.health, shield: d.shield };
        this.ai[i].sleep = d.sleep;
      }
    });
    const captain = team => this.teams.indexOf(team);
    const startOwners = landStartOwners(map.objects, this.teams, this.factions, setup);
    const savedBattle = setup.restore?.battle;
    const { padFor, exchanged } = startPads(startOwners, this.factions);
    // A battle saved before same-faction matches had a second base continues without it: its sites are kept by their place.
    this.exchangedPads = exchanged && (!savedBattle || !!savedBattle.exchangedPads);
    const startPad = object => {
      const pad = padFor(object);
      return pad === object.type || this.exchangedPads ? pad : null;
    };
    const preBuilt = setup.preBuilt !== false;
    this.wildlife = new Wildlife(world, scene, setup.fog !== false);
    this.lightning = new Bolts(scene);
    world.onWeather = name => {
      if (name !== 'clear')
        this.say(db.text.get('TEXT_WEATHER_NAME_' + name.toUpperCase()) || name.charAt(0).toUpperCase() + name.slice(1));
    };
    if (setup.net) {
      const roots = [];
      for (const f of this.factions)
        for (const n of db.faction(f)?.list('Land_Skirmish_AI_Default_Forces') || []) {
          const t = db.type(n);
          if (t) roots.push(t);
        }
      this.preloaded = await preloadLand(roots, this.factions, (d, n) => P(`Loading units (${d}/${n})`, 0.3 + (0.1 * d) / Math.max(1, n)), [
        ...new Set(map.objects.map(o => startPad(o) || o.type))
      ], map);
      world.fixed = true;
    }
    const savedStructures = savedBattle?.mapStructures && new Map(savedBattle.mapStructures.map(record => [record.index, record]));
    P('Placing the map', 0.4);
    let done = 0;
    await Promise.all(
      map.objects.map(async (o, mapIndex) => {
        const name = o.type.name,
          team = /^TEAM_(\d\d)_(.+)$/i.exec(name),
          side = team ? captain(+team[1]) : -1,
          startSide = startOwners.get(o.owner) ?? -1,
          pad = startPad(o),
          padOptions = pad && buildsFor(pad, this.factions[startSide]);
        try {
          if (beh(o.type).has('MARKER') || o.type.bool('Is_Marker')) {
            const marker = new TacticalMarker(o, () => world.sidePlayers[side >= 0 ? side : world.wild]);
            marker.mapIndex = mapIndex;
            world.mapObjects.set(mapIndex, [marker]);
          }
          if (beh(o.type).has('CAPTURE_POINT')) {
            const { pt } = await world.addCapturePoint(o, beh(o.type).has('REINFORCEMENT_POINT') ? startSide : -1);
            pt.hostile = hostileOwner(o.type, o);
            world.mapObjects.set(mapIndex, [{ point: pt }]);
          } else if (setup.emptyBattle && team) {
            // an empty battle starts with no bases or team points: the player places what it needs
          } else if (team && /^REINFORCEMENT_POINT/i.test(team[2]) && db.type(team[2])) {
            if (side >= 0) await world.addPoint(o, side, db.type(team[2]));
          } else if (team && o.type.has('Marker_For_Specific_Object_Type')) {
            if (side >= 0 && !/SPACE_STATION/i.test(team[2])) await world.addBaseSite(o, side, preBuilt && !/BUILDPADS/i.test(team[2]));
          } else if (padOptions?.length) {
            // Fixed base buildings have one choice. Leave multi-purpose defence pads empty.
            await world.addBaseSite(pad === o.type ? o : { ...o, type: pad }, startSide, preBuilt && padOptions.length === 1, padOptions);
          } else if (isAmbient(o.type)) {
            await this.wildlife.add(o.type, o.pos[0], o.pos[1], o.rot[2] * DEG, o.scale || 1);
          } else if (
            o.type.has('Spawned_Indigenous_Units_Type') &&
            o.type.list('Spawned_Indigenous_Units_Type').every(n => db.type(n) && isAmbient(db.type(n)))
          ) {
            const kinds = o.type.list('Spawned_Indigenous_Units_Type'),
              n = Math.min(12, o.type.num('Spawned_Indigenous_Units_Quantity', 6)),
              r = o.type.num('Spawn_Indigenous_Units_Radius', 80);
            for (let i = 0; i < n; i++)
              await this.wildlife.add(
                db.type(kinds[i % kinds.length]),
                o.pos[0] + (Math.random() - 0.5) * r,
                o.pos[1] + (Math.random() - 0.5) * r,
                Math.random() * 6.28
              );
          } else if (
            authoredMapOwner(setup, o) &&
            !this.factions.slice(0, this.players.length).some(f => String(f).toUpperCase() === String(authoredMapOwner(setup, o)).toUpperCase()) &&
            db.faction(authoredMapOwner(setup, o))?.bool('Can_Control_Planets') &&
            o.type.bool('Is_Branched_Map_Discardable', true) &&
            !o.type.bool('Is_Marker')
          ) {
          } else if (
            authoredMapOwner(setup, o) &&
            missionMapActor(setup, o) &&
            /structure$/i.test(o.type.tag) &&
            !beh(o.type).has('WALK_LOCOMOTOR')
          ) {
            const owner = this.factions.indexOf(authoredMapOwner(setup, o)),
              side = owner < 0 ? world.wild : owner;
            const site = {
              base: false,
              side,
              point: { side: -1, type: o.type },
              x: o.pos[0],
              y: o.pos[1],
              z: o.pos[2],
              rot: o.rot,
              scale: o.scale || 1,
              options: [],
              structure: null,
              building: null
            };
            const saved = savedStructures?.get(mapIndex);
            if (savedStructures && !saved) return;
            const u = await world.finishSite(site, o.type, saved?.side ?? side);
            if (u) {
              startHealth([u], o);
              applyMapGarrison(u, o);
              if (saved) {
                u.health = Math.min(u.maxHealth, saved.hp);
                u.shield = Math.min(u.maxShield, saved.sh);
                applyScriptFlags(u, saved.flags);
              }
              // scripts hold a map structure by its squad, like any other land object (hull, damage, owner)
              const q = u.squad || u;
              applyMapAI(q, o);
              world.mapObjects.set(mapIndex, [q]);
              u.mapIndex = q.mapIndex = mapIndex;
            }
          } else if (authoredMapOwner(setup, o) && missionMapActor(setup, o)) {
            // The save already includes every surviving mobile squad, even those placed by the map.
            if (savedBattle?.squads) return;
            const owner = this.factions.indexOf(authoredMapOwner(setup, o)),
              q = await world.spawn(o.type.name, o.pos[0], o.pos[1], o.rot[2] * DEG, owner < 0 ? world.wild : owner);
            if (q) {
              startHealth(q.mates || [q], o);
              // the engine keeps a unit the map places on its own (no company, no team) out of its AI's free store, so
              // no free-store service or plan ever moves it: only scripts and its own targeting do (Kessel's Dark Troopers)
              if (!o.type.has('Company_Units') && !beh(o.type).has('TEAM')) for (const m of q.mates || [q]) m.loose = true;
              world.mapObjects.set(mapIndex, q.mates || [q]);
              for (const squad of q.mates || [q]) {
                applyMapAI(squad, o);
                squad.mapIndex = mapIndex;
                for (const member of squad.members) applyMapGarrison(member, o);
              }
            }
          } else if (!team && beh(o.type).has('TACTICAL_BUILD_OBJECTS') && !beh(o.type).has('CAPTURE_POINT')) {
            // a plain build pad: drawn as its map model, a working pad for the scripts (world.addPlainPad)
            const site = world.addPlainPad(o, side >= 0 ? side : world.wild, o.hint || '');
            site.thing = new SiteThing(world, site);
            site.thing.mapSite = true;
            world.mapObjects.set(mapIndex, [site.thing]);
            const entry = await this.addProp(o, side, mapIndex);
            if (entry) entry.source = null;
          } else if (!team && beh(o.type).has('WEAPON') && beh(o.type).has('WALK_LOCOMOTOR') && !o.type.has('Company_Units')) {
            const q = await world.spawn(o.type.name, o.pos[0], o.pos[1], o.rot[2] * DEG, world.wild);
            if (q) {
              startHealth([q], o);
              q.native = true;
              for (const m of q.members) m.captures = false;
            }
          } else {
            // walls and indigenous houses are map objects too: a mission finds them by their hint (Fondor's houses)
            const placed =
              (beh(o.type).has('WALL') && (await addWall(world, o, startSide))) ||
              (o.type.has('Spawned_Indigenous_Units_Type') && (await addHouse(world, o)));
            if (placed) {
              startHealth([placed], o);
              const q = placed.squad || placed;
              applyMapAI(q, o);
              world.mapObjects.set(mapIndex, [q]);
              placed.mapIndex = q.mapIndex = mapIndex;
            } else await this.addProp(o, side, mapIndex);
          }
        } catch (e) {
          console.warn('map object', name, e);
        }
        if (++done % 100 === 0) P(`Placing the map (${done}/${map.objects.length})`, 0.4 + (0.5 * done) / map.objects.length);
      })
    );

    // Prop models finish out of order. Scripts visit markers in insertion order, so
    // restore map order before attaching scripts or creating units from their tables.
    world.mapObjects = new Map([...world.mapObjects].sort(([first], [second]) => first - second));
    this.props?.sort((first, second) => (first.source?.mapIndex ?? Infinity) - (second.source?.mapIndex ?? Infinity));
    if (!(setup.restore && setup.restore.battle) && this.netRole !== 'client') await spawnMapLoadTables(this, world, map);
    const save = setup.restore && setup.restore.battle;
    const marks = team =>
      map.objects
        .filter(object => startOwners.size
          ? startOwners.get(object.owner) === captain(team) && playerSpawnMarker.test(object.type.name)
          : new RegExp('^TEAM_0' + team + '_SPAWN_POINT_MARKER$', 'i').test(object.type.name))
        .map(o => world.nearestOpen(o.pos[0], o.pos[1]))
        .filter(Boolean);
    const homeOf = side => world.points.find(p => p.reinforce && p.side >= 0 && world.ally(p.side, side));
    const sides = this.players.map((_, i) => i);
    const spots = sides.map(side => {
      const m = marks(this.teams[side]);
      if (m.length) return m;
      const h = homeOf(side);
      const middle = (world.n * CELL) / 2;
      return [world.nearestOpen(h ? h.x + 40 : 400, h ? h.y : 400) || world.nearestOpen(middle + side * 200, middle)];
    });
    if (setup.campaign?.tech) world.campaignTech = this.factions.map(f => setup.campaign.tech[f]);
    if (setup.campaign) world.planetCorruption = setup.campaign.corruption ?? -1;
    for (const [name, f] of Object.entries(setup.campaign?.spawn || {})) activateSpawners(world, name, f);
    if (setup.campaign)
      this.factions.forEach((f, i) =>
        giveFreeUpgrades(
          setup.campaign.upgrades?.[f]?.land,
          f,
          t => world.owned[i].has(t.name),
          t => world.grant(i, t)
        )
      );
    if (setup.campaign) await loadBlackMarket();
    if (setup.campaign) world.market = this.factions.map(f => setup.campaign.blackMarket?.[f] || []);
    if (setup.campaign?.abilityOverrides && Object.keys(setup.campaign.abilityOverrides).length)
      world.powerOverrides = JSON.parse(JSON.stringify(setup.campaign.abilityOverrides));
    // the factions whose reinforcements a campaign story turned off
    if (setup.campaign?.reinforcementsOff?.length) {
      world.reinforcementsOff = new Set(setup.campaign.reinforcementsOff.map(f => String(f).toUpperCase()));
      this.reinforcementsEnabled = Object.fromEntries([...world.reinforcementsOff].map(f => [f, false]));
    }
    if (setup.campaign) world.defenderSide = setup.campaign.defender.side;
    setupBombard(world, setup.campaign || null);
    if (setup.campaign) {
      const had = new Set(world.squads);
      this.invasionBook = await placeLandInvasion(world, map, setup.campaign);
      setupBombingRuns(world, setup.campaign);
      if (save && setup.restore.campaign) {
        for (const q of world.squads)
          if (!had.has(q) && !q.structure) {
            for (const u of q.members) {
              u.dead = true;
              u.died = -1e9;
            }
            q.members = [];
          }
        this.restoreLandCampaign(setup.restore.campaign, (this.loadedLand = await this.landRestore(save)));
      }
    }
    if (this.invasionBook) {
      world.retreat = this.landRetreat = this.makeRetreat();
      if (this.loadedLand && save.retreat)
        this.landRetreat.restore(save.retreat, r => {
          const [q, m] = String(r).slice(1).split('.').map(Number);
          return this.loadedLand.squads[q]?.members[m] || null;
        });
    } else if (save) this.loadedLand = await this.landRestore(save);
    else if (this.netRole !== 'client' && !setup.emptyBattle)
      await Promise.all(
        sides.flatMap(side => {
          const enemy = sides.find(o => !world.ally(o, side)) ?? side,
            other = spots[enemy][0],
            list = db.faction(this.factions[side]).list('Land_Skirmish_AI_Default_Forces');
          const nth = world.teamSides(side).indexOf(side);
          return list.map((n, i) => {
            const sp = spots[side],
              at = sp[(i + nth) % sp.length],
              o = world.nearestOpen(at.x + (i >= sp.length ? 40 : 0) + nth * 70, at.y + nth * 50) || at;
            return world.spawn(n, o.x, o.y, Math.atan2(other.y - o.y, other.x - o.x), side);
          });
        })
      );
    world.onReady = (side, type) => {
      if (side !== this.me) return;
      this.say(isUpgrade(type) ? `${nameOf(type)} complete` : `${nameOf(type)} ready - call it in from Reinforcements`, 'good');
      if (!this.audio.play(type.str('SFXEvent_Build_Complete')))
        this.audio.play(db.faction(this.factions[side]).str('Reinforcements_Ready_SFXEvent'));
    };
    const fx = (this.fx = new ParticleManager(scene));
    // heat haze is drawn into a picture of its own, which bends the finished one (post.js)
    fx.heatScene = new THREE.Scene();
    this.shotLooks = new Shots(scene, fx);
    const decals = (this.decals = new Decals(world, scene));
    const particle = name => {
      const t = db.type(name);
      return t ? t.str('Land_Model_Name') || t.str('Space_Model_Name') : '';
    };
    const burst = (file, x, y, z) => {
      if (file && fx.systems.length < 300 && fx.state(file) === 'ready') return fx.burst(file, x, y, z);
    };
    world.onAttachFx = (u, file, seconds) => {
      if (!file || fx.systems.length >= 300 || world.viewFogged(u.x, u.y) || fx.state(file) !== 'ready') return;
      const until = world.time + seconds;
      fx.spawn(
        file,
        f => {
          f.x = u.x;
          f.y = u.y;
          f.z = u.z || 0;
          f.rot = 0;
          f.scale = 1;
          f.vx = f.vy = 0;
          return !u.dead && world.time < until;
        },
        { maxEmit: 4 }
      );
    };
    world.onProxyFx = (unit, proxyName, running) => {
      if (!proxyName) return;
      fx.state(proxyName);
      (this.unitProxyFx ||= []).push({ unit, name: proxyName.toUpperCase(), running, wait: PROXY_FX_BLEND_SECONDS, sys: null, basis: null });
    };
    world.onShot = s => {
      const made = (s.w.proj._landMade ??= particle(s.w.proj.str('Projectile_Object_Creation_Particle')));
      if (made && !world.viewFogged(s.x, s.y)) burst(made, s.x, s.y, s.z);
      const own = !!this.shooter && this.shooter.mine(s.from);
      if (this.music && s.from && (this.shooter ? own || this.shooter.nearFight(s.x, s.y) : world.ally(s.from.side, this.me) || (s.target && s.target.side >= 0 && world.ally(s.target.side, this.me))))
        this.music.fought = world.time;
      if (!own && s.from?.seen === false) return;
      if (own) {
        this.audio.forceNext = true;
        this.audio.boostNext = this.shooter.shotBoost(s);
        this.shooter.recoil(s.from, s);
      }
      this.audio.playFrom(s.from, weaponFireSound(s.from.type, s.w), s.x, s.y);
    };
    world.onBombardReady = side => {
      const whose = side === this.me ? '' : world.ally(side, this.me) ? 'Ally_' : 'Enemy_';
      world.onSound(db.faction(world.factions[side])?.str(`SFXEvent_Bombard_${whose}Available`));
    };
    world.onOverrun = side => {
      if (side === this.me) this.audio.play(db.faction(world.factions[side])?.str('SFXEvent_HUD_Tactical_Victory_Near'));
    };
    world.onImpact = shot => {
      const target = shot.struck;
      if (target && !target.dead && target.side !== undefined ? target.seen === false : world.viewFogged(shot.ax, shot.ay)) return;
      if (!this.shooter && extraFxOn()) this.blastAt(shot);
      landImpact(shot, gfx.particle, decals, this.audio, burst);
    };
    this.losses = new Map();
    this.floats = [];
    world.onDeath = u => {
      if (this.invasionBook) invasionStructureDeath(world, this.invasionBook, u);
      this.countDeath(u);
      this.reportDeath(u);
    };
    world.onDeathModel = (unit, replacement) => this.trackDeathModel(unit, replacement);
    world.onBounty = (u, n, side) => {
      if (side !== world.viewer) return;
      if (this.floats.length < 64) this.floats.push({ x: u.x, y: u.y, z: u.z + (u.aimZ || 6) * 2, text: '+' + n, at: performance.now() });
    };
    world.onReselect = (from, to) => {
      const ui = this.ui;
      if (!ui?.selection.includes(from)) return;
      ui.select([...ui.selection.filter(s => s !== from), ...(to ? [to] : [])]);
      ui.groups?.replace(from, to);
    };
    const transition = (pt, tag, a, b) => {
      if ((a >= 0 && world.ally(a, this.me)) || (b >= 0 && world.ally(b, this.me)))
        this.ui.radar?.event(pt.type.str(tag).trim(), pt.x, pt.y);
    };
    world.onCaptureStart = (pt, taker) => transition(pt, 'Begin_Control_Transition_Radar_Event', pt.side, taker);
    // shownWith: a unit whose effect it is, which the fog hides together with the unit
    world.onFx = (name, x, y, z, shownWith) => {
      if (shownWith?.seen === false) return;
      scorch(decals, name, x, y);
      const t = db.type(name),
        file = t ? t.str('Land_Model_Name') || t.str('Space_Model_Name') : name;
      if (!file) return;
      // an effect seen for the first time is still loading: it plays once it has loaded, in the same spot (an
      // ability's effects, such as the bribe's, are not among those warmed up at the start of the battle)
      if (fx.state(file) === 'loading') {
        const at = world.time;
        Promise.resolve(loadParticles(file))
          .then(d => d && world.time - at < 1 && burst(file, x, y, z))
          .catch(() => null);
      } else burst(file, x, y, z);
      if (t && t.num('Particle_Lifetime_Frames', 0) > 0) this.effectModel(t, file, x, y, z);
    };
    // whileSeen: only while this player sees who makes the sound
    world.onSound = (name, x, y, side, from, whileSeen) => {
      if (whileSeen && from?.seen === false) return;
      if (side !== undefined && side !== this.me && this.audio.isVoice(name)) return;
      this.audio.playFrom(from, name, x, y);
    };
    world.onCapture = (pt, was) => {
      transition(pt, 'End_Control_Transition_Radar_Event', was, pt.side);
      if (pt.side >= 0 && this.factions[pt.side]) this.tacticalStory?.signalCapture(pt.type.name, this.factions[pt.side]);
      const f = db.faction(this.factions[this.me]);
      if (pt.reinforce)
        this.audio.play(f.str(world.ally(pt.side, this.me) ? 'SFXEvent_HUD_Landing_Zone_Captured' : 'SFXEvent_HUD_Landing_Zone_Lost'));
      else if (world.ally(pt.side, this.me)) this.audio.play(f.str('SFXEvent_HUD_Build_Pad_Captured'));
      if (this.setup.type === 'control') this.dominationCheck(pt.side);
    };

    const own = world.units.find(u => !u.dead && u.side === this.me);
    const home = this.invasionBook?.anchors[this.me] ||
      homeOf(this.me) ||
      spots[this.me]?.[0] ||
      own || { x: (world.n * CELL) / 2, y: (world.n * CELL) / 2 };
    this.view.x = home.x;
    this.view.y = home.y;
    if (save && save.view && (!setup.net || setup.restoreSlot === this.me)) Object.assign(this.view, save.view);
    this.menus = new Menus(this);
    this.buildHud();
    P('Command bar', 0.95);
    const headless = setup.headless ?? globalThis.headlessHost?.land();
    if (headless) {
      Object.assign(this, { ui: headless.ui, cine: headless.cine, cam: headless.cam });
      sidePlayersOf(this);
    } else {
      const assets = await loadHudAssets(this.factions[this.me]).catch(e => {
        console.warn('command bar', e);
        return null;
      });
      if (!assets) throw new Error('the command bar art is missing');
      this.ui = new LandUI(this, assets);
      for (const [n, list] of this.loadedLand?.groups || []) this.ui.groups.set(n, list);
      this.pauseShell = new TacticalPauseShell(this, assets.comps);
      this.cine = new LandCinematic(this);
      this.cam = await landCamera();
    }
    this.view.dist = this.cam.start;
    this.viewHome = { ...this.view };
    if (!headless) this.bindInput();
    const me = db.faction(this.factions[this.me]);
    const climate = String(db.type(this.map.planet || '')?.str('Terrain') || '').toUpperCase();
    const tracks = tag => {
      const all = me.tuples(tag),
        tu = all.find(x => x[0].toUpperCase() === climate) || all.find(x => x[0].toUpperCase() === 'LAND') || all.find(x => x[0].toUpperCase() !== 'SPACE');
      const ev = tu && db.music.get(tu[1].toUpperCase());
      return ev ? ev.list('Files') : [];
    };
    this.music = { ambient: tracks('Music_Event_List_Ambient'), battle: tracks('Music_Event_List_Battle'), mode: '', fought: -1e9, peace: 15 };
    this.modeMusic = this.music.ambient.length ? this.music.ambient : this.music.battle;
    this.setMusic(this.music.ambient.length ? 'ambient' : 'battle');
    this.audio.audioXml?.().then(x => {
      const m = x && /<Music_Land_Battle_To_Ambient_Peace_Seconds>\s*([\d.]+)/i.exec(x);
      if (m && this.music) this.music.peace = parseFloat(m[1]);
    });

    const q = new URLSearchParams(location.search);
    this.noBatch = q.has('nobatch');
    this.noCull = q.has('nocull');
    this.noLoose = q.has('noloose');
    this.noMerge = q.has('nomerge');
    this.noDepthTwin = q.has('nodepthtwin');
    // (a player who joined draws between the host's updates instead, see landauthority.js)
    this.world.interp = !this.remoteBattle && !q.has('nofixedstep');
    if (!this.noBatch)
      this.world.prepare = holder => {
        holder.userData.ready = false;
        const R = this.gpuOn ? this.gpu : this.renderer;
        // Under WebGPU, skip synchronous texture uploads in compile() so sendTextures() keeps its 2-per-frame budget.
        const job = Promise.resolve(
          R === this.gpu
            ? R.compileAsync(holder, this.camera, null, { upload: false })
            : R.compileAsync(holder, this.camera, shaderScene(this.scene))
        )
          .catch(() => {})
          .then(() => {
            const props = R === this.gpu ? null : this.renderer.properties,
              texs = new Set();
            holder.traverse(o => {
              for (const m of [].concat(o.material || [])) {
                if (m.map) texs.add(m.map);
                if (m.uniforms)
                  for (const k in m.uniforms) {
                    const v = m.uniforms[k].value;
                    if (v && v.isTexture) texs.add(v);
                  }
              }
            });
            const todo = [...texs].filter(t => t.version > 0 && (!props || props.get(t).__version !== t.version));
            if (!todo.length) {
              holder.userData.ready = true;
              return;
            }
            holder.userData.uploads = todo;
            (this.uploading ||= []).push(holder);
          });
        (this.preparing ||= new Set()).add(job);
        holder.userData.preparing = job;
        job.then(() => {
          this.preparing.delete(job);
          holder.userData.preparing = null;
        });
      };
    this.world.poseCache = !this.noBatch && !q.has('nocache');
    if (!this.remoteBattle && !q.has('noscripts')) {
      this.scripts = await LandScripts.create(this).catch(() => null);
      if (this.scripts && !setup.net) this.scripts.host.budgetMs = 4;
      this.savedScripts = this.scripts && this.loadedLand && setup.restore?.battle?.scripts;
      if (this.scripts) {
        if (q.has('noplans')) this.scripts.off = true;
        // Run opening unit scripts on shared ticks, after every player has loaded the scripts.
        if (this.savedScripts || setup.net) await this.scripts.host.compileAll();
        else await this.scripts.host.warm();
        this.scripts.host.modes?.open();
      }
      this.freeStores = new Map();
      this.freeStoreJobs = [];
      this.storyFreeStores = !!this.scripts && !q.has('nofreestore') && !setup.benchmark;
      if (this.storyFreeStores)
        this.factions.forEach((f, side) => {
          if (!this.ai || !this.ai[side]) return;
          const controller = this.ai[side];
          const human = !!this.players[side]?.human;
          if (human && !setup.net) return;
          this.freeStoreJobs.push(
            aiFreeStore(f, this.ai[side].playerType || null)
              .then(fs => {
                if (!fs.land) return;
                if (this.ai[side] !== controller) return;
                const attach = this.landFreeStore(side, fs.land);
                if (human) this.freeStores.set(side, attach);
                else attach();
              })
              .catch(() => {})
          );
        });
    }
    await this.audio.useAudioMode?.('Land');
    this.audio.heightAt = (x, y) => heightAt(this.terrain, x, y);
    startLandSetup(this, save);
    if (!this.remoteBattle)
      await TacticalStoryHost.create(this, this.scripts?.host, { restoring: !!this.savedScripts, page: await import('./tacticalstorypage.js') });
    if (this.savedScripts) {
      try {
        restoreBattleScripts(this, this.savedScripts, null, this.savedThing(this.loadedLand));
      } catch (error) {
        console.warn('the saved scripts could not be put back, they start over:', error);
        this.savedScripts = null;
      }
    }
    if (setup.net) await this.prepareLockstep();
    if (setup.shooterNet) {
      this.progress(this.netRole === 'client' ? 'Joining the battle' : 'Opening the battle to other players', 1);
      this.shooterNet = new ShooterNet(this, setup.shooterNet);
      try {
        await this.shooterNet.start();
      } catch (e) {
        console.warn('shooter net', e);
        this.say(ownText('Could not open the battle to other players: ') + e.message, 'bad');
      }
    }
    this.fit();
    this.listen('resize', () => this.fit());
    if (this.observer) this.spectatorView = new SpectatorView(this, 'land');
    this.reportView = this.spectatorView || (this.setup.benchmark ? null : new SpectatorView(this, 'land', { quiet: true }));
    if (this.setup.keepReport) {
      this.takeReport(this.setup.keepReport);
      delete this.setup.keepReport;
    }
    window.game = this;
    const planetary = this.orbitalRTS || (setup.campaign?.orbital && !this.shooterNet && !setup.net && this.shooter?.openOrbit());
    const spaceReady = this.orbitalRTS?.open() || planetary?.spaceReady;
    if (this.setup.benchmark) await this.startBenchmark(this.setup.benchmark);
    if (this.scripts && !setup.net && this.netRole !== 'client' && !q.has('nowarm') && !this.savedScripts)
      await this.scripts.host.settle().catch(e => console.warn('scripts settle', e));
    if (!q.has('nowarm')) await this.warmFrames().catch(e => console.warn('warm frames', e));
    if (spaceReady) {
      if (!planetary.ready) P('Loading space battle', 1);
      await spaceReady;
      if (this.modeSuspended || planetary.gone) return;
      if (planetary.failed) {
        const space = standaloneSpace(setup);
        if (space) {
          P('Planetary battle unavailable · engaging in space first', 1);
          return stageStart(space);
        }
      }
      if (this.lock) await this.startLockstep();
    }
    if (!setup.attract) hideSplash();
    $('loading').classList.add('hidden');
    if (
      (await endLoadScreen({
        direct: setup.benchmark || setup.restore || setup.direct || setup.net || setup.shooterNet,
        unlock: () => this.audio.unlock?.()
      })) === false ||
      this.ended
    )
      return;
    // (past the loading screen: the battle is under way)
    this.begun = true;
    if (forHeadset && !this.modeSuspended) {
      const { HeadsetGround } = await import('./headsetground.js');
      if (this.modeSuspended) return;
      this.headset = new HeadsetGround(this);
    }
    this.bench?.restart();
    this.last = performance.now();
    requestAnimationFrame(this.frame);
    if (editsBattle(setup)) {
      this.editor = new BattleEditor(this, this.scripts?.host);
      this.editor.start();
    }
    if (!setup.campaign && !setup.emptyBattle)
      this.say('Take reinforcement points with infantry, build from your command centre, destroy the enemy command centre');
    this.orbitalRTS?.startView();
  }

  // A map prop: its model placed as the map has it, an idle animation when it has one, and the ground it blocks.
  // Map objects and props an editor places both come here; mapIndex is -1 for a placed prop. Returns the entry.
  async addProp(o, side = -1, mapIndex = -1) {
    let entry = null;
    const file = landModelName(o.type, this.map);
    if (file && !beh(o.type).has('MARKER') && !o.type.bool('Is_Marker')) {
      const inst = await loadModel(file).catch(() => null);
      if (inst) {
        const grp = new THREE.Group();
        grp.add(inst.root);
        grp.position.set(o.pos[0], o.pos[1], o.pos[2]);
        placeRotation(grp, o.rot);
        grp.scale.setScalar(o.type.num('Scale_Factor', 1) * (o.scale || 1));
        this.scene.add(grp);
        this.castPropShadow(grp, inst);
        {
          const ghost = inst.meshByName.get('STEALTH');
          if (ghost) ghost.visible = false;
        }
        const idle = beh(o.type).has('IDLE') ? await Promise.resolve(loadALA(animName(file, 'IDLE'))).catch(() => null) : null;
        if (idle) (this.propAnims ||= []).push(this.propEntry(grp, inst, new AnimState(inst, idle, { loop: true, speed: o.type.num('Idle_Anim_00_Rate_Mod', 1) })));
        grp.updateMatrixWorld(true);
        if (!idle) {
          grp.traverse(x => {
            x.matrixAutoUpdate = false;
          });
          grp.matrixWorldAutoUpdate = false;
        }
        entry = { grp, holder: grp, inst, x: o.pos[0], y: o.pos[1], scriptHidden: false, cells: null, removed: false, type: o.type, rot: [...(o.rot || [0, 0, 0])], scale: o.scale || 1 };
        entry.source = { o, file, mapIndex };
        (this.props ||= []).push(entry);
        this.world.bonusSource(o.type, side);
        if (o.hint || o.type.str('Lua_Script')) this.propMarker(entry);
        if (beh(o.type).has('LAND_OBSTACLE') || beh(o.type).has('WALL')) {
          const cells = [],
            c = this.world.blockObstacle(o, await loadALO(file).catch(() => null), cells);
          entry.cells = cells;
          const prop = this.world.mapObjects.get(mapIndex)?.[0]?.prop;
          if (prop) prop.cells = cells;
          if (c) (this.propBlocks ||= new Map()).set(o.type.name, (this.propBlocks.get(o.type.name) || 0) + c);
        }
      }
    }
    return entry;
  }

  // Grass, bushes and the like have no shadow volume: they cast no shadow, drawn by themselves or in a batch.
  castPropShadow(group, { model }) {
    group.userData.casts = hasShadowVolume(model);
    if (!group.userData.casts) group.traverse(({ geometry }) => geometry && (geometry.userData.castsNothing = true));
  }

  // The script object of a map prop. A prop with a hint gets one as the map is placed; any other gets one when a
  // script first looks for its type (Coruscant's vault mission finds the holocron prop UM05_CINE_HOLOCRON by type),
  // since the original makes every map object a game object the scripts can find.
  propMarker(entry) {
    if (entry.marker || !entry.source) return entry.marker || null;
    const { o, file, mapIndex } = entry.source,
      prop = new TacticalMarker(o, () => this.world.sidePlayers[this.world.wild]);
    prop.members = [entry];
    prop.prop = { grp: entry.grp, inst: entry.inst, file, entry: (this.propAnims || []).find(p => p.grp === entry.grp) || null };
    if (mapIndex >= 0) this.world.mapObjects.set(mapIndex, [prop]);
    return (entry.marker = prop);
  }
  // Gives the props of a type, and the environment's land skies of that type, their script objects. The skies are
  // objects in the original too: Coruscant's vault mission hides its interior sky (GIRDER_SKY_INTERIOR) for the
  // outside shots and shows it again after. Hiding one hides its dome.
  revealScriptObjects(type) {
    const seen = (this.scriptRevealed ||= new Set());
    if (!type || seen.has(type)) return;
    seen.add(type);
    for (const entry of this.props || []) if (entry.type === type && !entry.removed) this.propMarker(entry);
    const env = this.map?.environment,
      roots = env && this.environmentSkies?.get(env)?.roots;
    for (const sky of roots || [])
      if (sky.type === type) {
        const marker = new TacticalMarker({ type, pos: [0, 0, 0] }, () => this.world.sidePlayers[this.world.wild]);
        marker.members = [{ holder: sky.root, scriptHidden: false }];
        this.world.mapObjects.set('sky:' + type.name, [marker]);
      }
  }

  // Moves a prop (battle editing): its model to the spot and turn given, and, when block is set, the ground it holds
  // with it. A drag moves only the model and blocks once when it is let go.
  async moveProp(entry, x, y, turn = entry.rot?.[2] ?? 0, block = true) {
    const z = heightAt(this.terrain, x, y);
    entry.x = x;
    entry.y = y;
    entry.rot = [entry.rot?.[0] ?? 0, entry.rot?.[1] ?? 0, turn];
    entry.grp.position.set(x, y, z);
    placeRotation(entry.grp, entry.rot);
    // a still prop keeps its world matrix fixed for drawing; it is worked out again once for the new place
    const fixed = entry.grp.matrixWorldAutoUpdate;
    entry.grp.matrixWorldAutoUpdate = true;
    entry.grp.updateMatrix();
    entry.grp.updateMatrixWorld(true);
    entry.grp.matrixWorldAutoUpdate = fixed;
    if (!block) return;
    if (entry.cells?.length) this.world.vacate(entry.cells);
    entry.cells = [];
    const type = entry.type;
    if (type && (beh(type).has('LAND_OBSTACLE') || beh(type).has('WALL')))
      this.world.blockObstacle({ type, pos: [x, y, z], rot: entry.rot, scale: entry.scale || 1 }, await loadALO(landModelName(type, this.map)).catch(() => null), entry.cells);
  }

  removeProp(entry) {
    this.scene.remove(entry.grp);
    if (entry.cells?.length) this.world.vacate(entry.cells);
    entry.cells = [];
    entry.removed = true;
    this.props = (this.props || []).filter(prop => prop !== entry);
    this.propAnims = (this.propAnims || []).filter(anim => anim.grp !== entry.grp);
  }

  landSnapshot(name, { version, build }) {
    const w = this.world,
      s = this.setup,
      r1 = v => Math.round(v * 10) / 10,
      en = u => ({
        ...(u.energy ? { en: [r1(u.energy.value), +u.energy.tick.toFixed(3), +u.energy.every.toFixed(3)] } : {}),
        ...savedShieldTimes(w, u)
      });
    const live = w.squads.filter(q => !q.structure && !q.arriving && q.members.length);
    const { scripts, lost } = trySaveBattleScripts(this, this.thingRef(live));
    const players = s.players.map(p => ({ human: !!p.human, team: p.team, color: p.color, difficulty: p.difficulty, ...(p.faction ? { faction: p.faction } : {}) }));
    return {
      format: 'sw-revival-save',
      version,
      build,
      saved: new Date().toISOString(),
      ...(lost ? { scriptsLost: lost } : {}),
      name:
        name ||
        `${db.t(this.map.textId) || this.map.planet || ownText('Land skirmish')} — ${Math.floor(w.time / 60)}:${String(Math.floor(w.time % 60)).padStart(2, '0')}`,
      setup: {
        mode: 'land',
        preBuilt: s.preBuilt !== false,
        mapFile: s.mapFile,
        credits: s.credits,
        popCap: s.popCap,
        fog: s.fog,
        battleEra: s.battleEra,
        ...(s.singleUnits ? { singleUnits: true } : {}),
        ...(s.spectate ? { spectate: true } : {}),
        teamFactions: s.teamFactions.slice(),
        players,
        ...(s.modes ? { modes: s.modes } : {}),
        ...(this.editor ? this.editor.setupForSave(players) : {})
      },
      mode: 'land',
      summary: {
        mode: 'land',
        planet: this.map.planet || '',
        factions: s.teamFactions.slice(),
        time: Math.round(w.time),
        units: live.filter(q => q.side === this.me).length
      },
      battle: {
        kind: 'land',
        ...(this.setupPhase ? { setupPhase: { ...this.setupPhase, ready: [...this.setupPhase.ready] } } : {}),
        environment: this.savedEnvironment ? this.savedEnvironment.index : this.map.activeEnvironment,
        ...(this.exchangedPads ? { exchangedPads: true } : {}),
        time: r1(w.time),
        speed: this.speed,
        view: {
          x: r1(this.view.x),
          y: r1(this.view.y),
          dist: r1(this.view.dist),
          yaw: +this.view.yaw.toFixed(3),
          pitch: +this.view.pitch.toFixed(3)
        },
        // control groups, by index into squads below
        groups: [...(this.ui?.groups || [])]
          .map(([n, list]) => [n, list.map(q => live.indexOf(q)).filter(i => i >= 0)])
          .filter(([, l]) => l.length),
        weather: { i: w.weather.i, left: r1(w.weather.left), ...(w.weather.out ? { out: 1 } : {}) },
        captured: w.units
          .filter(u => u.capturable && !u.dead)
          .map(u => ({ pt: w.points.indexOf(u.capturable), hp: r1(u.health), sh: r1(u.shield), ...en(u) })),
        houses: w.units
          .filter(u => u.house && !u.dead)
          .map(u => ({ x: Math.round(u.x), y: Math.round(u.y), hp: r1(u.health), timer: r1(u.house.timer), on: u.house.state })),
        spawnersPaid: [...(w.spawners || [])].filter(([, s]) => s.paid).map(([kind]) => kind),
        queues: w.queues.map(q => ({
          units: q.units.map(x => [x.type.name, r1(x.left)]),
          upgrades: q.upgrades.map(x => [x.type.name, r1(x.left)])
        })),
        owned: w.owned.map(s => [...s]),
        bombard: (w.orbitals || []).map(r =>
          r ? { present: r.present, readyAt: r1(r.readyAt), countdownStart: r1(r.countdownStart), ship: r.ship ? r.ship.name : '' } : null
        ),
        bombRuns: (w.bombRuns || []).map(r =>
          r && r.present ? { type: r.type ? r.type.name : '', interval: r1(r.interval), readyAt: r1(r.running ? w.time + r.interval : r.readyAt), countdownStart: r1(r.running ? w.time : r.countdownStart) } : null
        ),
        credits: w.credits.map(Math.round),
        cheats: battleCheatRecord(w, landOwners(this.factions), squad => (live.includes(squad) ? live.indexOf(squad) : null)),
        ready: w.ready.map(l => l.map(t => t.name)),
        // capture points a script made during the battle (the EaW-X field base pads) are not on the map, so a load makes
        // them again before the points and sites, which are kept by their place in the list, are restored
        scriptPoints: (w.scriptPoints || []).map(p => ({ type: p.type.name, x: r1(p.x), y: r1(p.y) })),
        points: w.points.map(p => ({ side: p.side, taker: p.taker, progress: +p.progress.toFixed(3) })),
        sites: w.sites.map(st => ({
          structure:
            st.structure && !st.structure.dead
              ? {
                  uc: st.builtFrom || '',
                  type: st.structure.type.name,
                  side: st.structure.side,
                  hp: r1(st.structure.health),
                  sh: r1(st.structure.shield),
                  ...en(st.structure)
                }
              : null,
          building: st.building ? { uc: st.building.uc.name, side: st.building.side, left: r1(st.building.left) } : null
        })),
        mapStructures: w.units
          .filter(unit => unit.structure && unit.mapIndex !== undefined && !unit.dead && !unit.house)
          .map(unit => ({
            index: unit.mapIndex, side: unit.side, hp: r1(unit.health), sh: r1(unit.shield || 0),
            flags: scriptFlags(unit, w.time)
          })),
        squads: live.map(q => ({
          ...(q.unitEra != null ? { unitEra: q.unitEra } : {}),
          ...(q.mapIndex !== undefined ? { mapIndex: q.mapIndex, loose: q.loose } : {}),
          type: q.type.name,
          side: q.side,
          co: q.company,
          in: q.members[0].inside && q.members[0].inside.site ? w.sites.indexOf(q.members[0].inside.site) : -1,
          ...(q.members[0].inside?.capturable ? { bunker: w.points.indexOf(q.members[0].inside.capturable) } : {}),
          home: q.native
            ? (h => (h ? [Math.round(h.x), Math.round(h.y)] : null))(w.units.find(u => u.house && u.house.out.includes(q)))
            : undefined,
          ab: q.abilities.map(a => [
            a.def.kind,
            a.active && a.def.toggle ? 1 : 0,
            Math.round(a.active && !a.def.toggle ? a.def.recharge : Math.max(0, a.cooldown))
          ]),
          members: q.members.map(u => ({
            type: u.type.name,
            x: r1(u.x),
            y: r1(u.y),
            h: +u.heading.toFixed(3),
            hp: r1(u.health),
            sh: r1(u.shield),
            o: [u.off.x, u.off.y],
            ...en(u),
            ...(u.rider ? { rider: u.rider.name } : {}),
            ...(u.limbo ? { limbo: 1 } : {}),
            ...(u.noOpportunity ? { nof: 1 } : {}),
            ...(u.mine?.trigger ? { mine: { ...u.mine } } : {}),
            ...(fl => (fl ? { fl } : {}))(scriptFlags(u, w.time, false))
          })),
          ...(fl => (fl ? { fl } : {}))(scriptFlags(q))
        })),
        // which squads each garrison spawner already has out, so a load neither forgets them nor spawns them again
        garrisons: [...w.garrisons].map(([unit, garrison]) => {
          const site = w.sites.findIndex(candidate => candidate.structure === unit);
          return {
            ...(site >= 0
              ? { site }
              : unit.structure && unit.mapIndex !== undefined
                ? { mapIndex: unit.mapIndex }
                : { squad: live.indexOf(unit.squad), member: unit.squad?.members.indexOf(unit) }),
            remaining: garrison.entries.map(entry => entry.remaining),
            wait: r1(Math.max(0, garrison.timer - w.time)),
            out: garrison.entries.map(entry => entry.out.map(group => group.map(squad => live.indexOf(squad)).filter(index => index >= 0)).filter(group => group.length))
          };
        }),
        unloading: w.transports
          .filter(t => t.stage === 'unload' && t.queue?.length)
          .map(t => ({
            type: t.typeName,
            side: t.side,
            x: r1(t.x),
            y: r1(t.y),
            h: +(t.heading || 0).toFixed(3),
            wait: r1(t.wait),
            interval: t.interval,
            held: t.queue
              .filter(u => !u.dead)
              .map(u => {
                const i = live.indexOf(u.squad);
                return i >= 0 ? [i, live[i].members.indexOf(u)] : null;
              })
              .filter(Boolean)
          })),
        landing: w.transports
          .filter(t => t.stage === 'land')
          .map(t => ({
            type: t.typeName,
            side: t.side,
            x: r1(t.x),
            y: r1(t.y),
            ...(this.invasionBook?.transports.has(t) ? { gid: this.invasionBook.transports.get(t) } : {})
          })),
        ...(this.landRetreat
          ? {
              retreat: this.landRetreat.snapshot(u => {
                const i = live.indexOf(u.squad);
                return i >= 0 && !u.dead ? 'q' + i + '.' + live[i].members.indexOf(u) : null;
              })
            }
          : {}),
        ...(scripts ? { scripts } : {}),
        ...(this.editor ? { editor: this.editor.saveState() } : {})
      },
      ...(s.campaign && this.invasionBook ? { campaign: this.landCampaign(live) } : {})
    };
  }

  landCampaign(live) {
    const w = this.world,
      book = this.invasionBook;
    const sq = q => {
        const i = live.indexOf(q);
        return i >= 0 ? 'q' + i : null;
      },
      st = u => {
        const i = u && !u.dead && u.site ? w.sites.indexOf(u.site) : -1;
        return i >= 0 ? 's' + i : null;
      };
    return {
      setup: campaignSetup(this),
      book: {
        companies: [...book.companies].map(([gid, list]) => [gid, list.map(sq).filter(Boolean)]),
        structures: [...book.structures].map(([gid, list]) => [gid, list.map(st).filter(Boolean)]),
        replacements: [...book.replacements].map(([u, gid]) => [st(u), gid]).filter(([r]) => r),
        proxyStructures: [...book.proxyStructures],
        lostStructures: [...book.lostStructures],
        waiting: book.waiting.map(u => ({ ...u, type: u.type.name })),
        absent: book.absent.slice(),
        contained: [...(book.contained || [])].map(([gid, home]) => [gid, st(home)]),
        persistent: [...book.persistent].map(([key, e]) => [
          key,
          { type: e.type, owner: e.owner, position: e.position, baseLevel: e.baseLevel, unit: st(e.unit) }
        ])
      }
    };
  }

  restoreLandCampaign(c, made) {
    const w = this.world,
      book = this.invasionBook;
    const sq = r => made.squads[+String(r).slice(1)] || null,
      st = r => (r ? w.sites[+String(r).slice(1)]?.structure || null : null);
    book.companies = new Map(c.book.companies.map(([gid, refs]) => [gid, refs.map(sq).filter(Boolean)]));
    (made.landing || []).forEach((q, i) => {
      const gid = made.landingGids[i];
      if (q && gid !== undefined) book.companies.set(gid, q.mates || [q]);
    });
    book.structures = new Map(c.book.structures.map(([gid, refs]) => [gid, refs.map(st).filter(Boolean)]));
    book.replacements = new Map(c.book.replacements.map(([r, gid]) => [st(r), gid]).filter(([u]) => u));
    book.proxyStructures = new Set(c.book.proxyStructures);
    book.lostStructures = new Set(c.book.lostStructures);
    book.waiting = c.book.waiting.map(u => ({ ...u, type: db.type(u.type) })).filter(u => u.type);
    book.absent = c.book.absent.slice();
    if (c.book.contained)
      restoreSheltered(
        w,
        book,
        this.setup.campaign || {},
        c.book.contained.map(([gid, r]) => [gid, st(r)])
      );
    book.transports = new Map();
    book.pending = 0;
    book.persistent = new Map(
      c.book.persistent.map(([key, e]) => {
        const unit = st(e.unit);
        return [key, { ...e, position: e.position.slice(), unit, site: unit?.site || null }];
      })
    );
  }

  thingRef(live) {
    const w = this.world,
      sites = x => w.sites.indexOf(x),
      points = x => w.points.indexOf(x);
    return x => {
      if (!x) return null;
      if (x.isPoint && x.point) {
        const i = points(x.point);
        return i >= 0 ? 'pt' + i : null;
      }
      if (x.isSite && x.site) {
        const i = sites(x.site);
        return i >= 0 ? 'st' + i : null;
      }
      if (x.dead) return null;
      const placed = () => {
        const list = w.mapObjects?.get(x.mapIndex) || [],
          k = list.indexOf(x);
        return k >= 0 ? 'm' + x.mapIndex + (k ? '.' + k : '') : null;
      };
      if (x.members) {
        const i = live.indexOf(x);
        if (i >= 0) return 'q' + i;
        const u = x.members[0],
          si = u && u.site ? sites(u.site) : -1;
        if (si >= 0) return 'sq' + si;
        if (x.mapIndex !== undefined) return placed();
        return x.structure && u ? 'at:' + x.type.name + ':' + Math.round(u.x) + ':' + Math.round(u.y) : null;
      }
      if (x.site) {
        const i = sites(x.site);
        if (i >= 0) return 's' + i;
      }
      if (x.capturable) {
        const i = points(x.capturable);
        if (i >= 0) return 'c' + i;
      }
      if (x.squad) {
        const i = live.indexOf(x.squad);
        if (i >= 0) return 'q' + i + '.' + x.squad.members.indexOf(x);
      }
      if (x.mapIndex !== undefined) return placed();
      return x.structure && x.type ? 'at:' + x.type.name + ':' + Math.round(x.x) + ':' + Math.round(x.y) : null;
    };
  }

  savedThing(made) {
    const w = this.world,
      view = this.scripts?.view;
    return r => {
      const at = /^at:(.+):(-?\d+):(-?\d+)$/.exec(String(r || ''));
      if (at) {
        const near = u => u && !u.dead && Math.abs(u.x - +at[2]) < 2 && Math.abs(u.y - +at[3]) < 2;
        return (
          w.squads.find(q => q.structure && q.type.name === at[1] && near(q.members[0])) ||
          w.units.find(u => u.structure && u.type.name === at[1] && near(u)) ||
          null
        );
      }
      const m = /^(q|sq|s|c|pt|st|m)(\d+)(?:\.(\d+))?$/.exec(String(r || ''));
      if (!m) return null;
      const i = +m[2];
      switch (m[1]) {
        case 'q': {
          const q = made.squads[i];
          return m[3] === undefined ? q || null : q?.members[+m[3]] || null;
        }
        case 'sq':
          return w.sites[i]?.structure?.squad || null;
        case 's':
          return w.sites[i]?.structure || null;
        case 'c':
          return w.units.find(u => !u.dead && u.capturable === w.points[i]) || null;
        case 'pt':
          return w.points[i] && view ? view.point(w.points[i]) : null;
        case 'st':
          return w.sites[i] && view ? view.site(w.sites[i]) : null;
        case 'm': {
          const x = (w.mapObjects?.get(i) || [])[m[3] === undefined ? 0 : +m[3]];
          return x && !x.dead ? x : null;
        }
      }
      return null;
    };
  }

  async landRestore(b) {
    const w = this.world;
    w.time = b.time || 0;
    if (!this.setup.net) this.speed = b.speed || 1;
    if (b.credits) w.credits = b.credits.slice();
    (b.bombard || []).forEach((r, side) => {
      if (!r) return;
      Object.assign(bombardOf(w, side), {
        present: !!r.present,
        readyAt: r.readyAt || 0,
        countdownStart: r.countdownStart || 0,
        ship: db.type(r.ship) || null,
        told: w.time >= (r.readyAt || 0)
      });
    });
    (b.bombRuns || []).forEach((r, side) => {
      if (!r || !db.type(r.type)) return;
      Object.assign(bombRunOf(w, side), {
        present: true,
        type: db.type(r.type),
        interval: r.interval || 0,
        readyAt: r.readyAt || 0,
        countdownStart: r.countdownStart || 0,
        running: false
      });
    });
    (b.owned || []).forEach((l, i) => {
      if (w.owned[i]) for (const n of l) w.owned[i].add(n);
    });
    w.ready = (b.ready || []).map(l => l.map(n => db.type(n)).filter(Boolean));
    while (w.ready.length < this.factions.length) w.ready.push([]);
    const reorder = (side, name, left) => {
      const t = db.type(name);
      if (!t || !w.queues[side]) return;
      const from = w.units.find(u => u.structure && !u.dead && w.ally(u.side, side) && u.builds && u.builds.includes(t));
      w.queueOf(side, t).push({ type: t, left, total: Math.max(left, timeOf(t) * w.mods[side].build), from, side });
    };
    this.reorder = reorder;
    for (const made of b.scriptPoints || []) {
      const type = db.type(made.type);
      if (type) await w.addCapturePoint({ type, pos: [made.x, made.y, w.groundZ(made.x, made.y)], rot: [0, 0, 0], scale: 1 }, -1, { madeByScript: true });
    }
    (b.points || []).forEach((p, i) => {
      const pt = w.points[i];
      if (!pt) return;
      pt.side = p.side;
      pt.taker = p.taker;
      pt.progress = p.progress || 0;
      w.showOwner(pt);
    });
    this.later = [];
    const energies = [];
    await Promise.all(
      (b.sites || []).map(async (sv, i) => {
        const st = w.sites[i];
        if (!st) return;
        if (st.structure && !sv.structure) {
          const u = st.structure;
          w.unstamp(u);
          u.dead = true;
          u.died = -1e9;
          st.structure = null;
          u.squad.members = [];
        }
        if (sv.structure) {
          if (!st.structure) {
            const t = db.type(sv.structure.uc) || db.type(sv.structure.type);
            if (t) await w.finishSite(st, t, sv.structure.side);
          }
          const u = st.structure;
          if (u) {
            u.health = Math.min(u.maxHealth, sv.structure.hp);
            u.shield = Math.min(u.maxShield, sv.structure.sh || 0);
            if (sv.structure.en) energies.push([u, sv.structure.en]);
            restoreShieldTimes(w, u, sv.structure.st);
            for (const q of sv.structure.queue || []) this.later.push([sv.structure.side, q.type, q.left]);
          }
        }
        if (sv.building) {
          const uc = db.type(sv.building.uc);
          if (uc) st.building = { uc, type: uc, side: sv.building.side, left: sv.building.left, total: timeOf(uc) };
        }
      })
    );
    const raze = u => {
      w.unstamp(u);
      u.dead = true;
      u.died = -1e9;
      if (u.site) u.site.structure = null;
      u.squad.members = [];
    };
    const houseAt = at => at && w.units.find(u => u.house && !u.dead && Math.abs(u.x - at[0]) < 2 && Math.abs(u.y - at[1]) < 2);
    if (b.captured) {
      tickCapturables(w);
      for (const u of w.units.filter(x => x.capturable)) {
        const sv = b.captured.find(c => c.pt === w.points.indexOf(u.capturable));
        if (!sv) {
          raze(u);
          continue;
        }
        u.health = Math.min(u.maxHealth, sv.hp);
        u.shield = Math.min(u.maxShield, sv.sh || 0);
        if (sv.en) energies.push([u, sv.en]);
        restoreShieldTimes(w, u, sv.st);
        for (const q of sv.queue || []) this.later.push([u.side, q.type, q.left]);
      }
    }
    if (b.houses)
      for (const u of w.units.filter(x => x.house)) {
        const sv = b.houses.find(h => Math.abs(h.x - u.x) < 2 && Math.abs(h.y - u.y) < 2);
        if (!sv) raze(u);
        else {
          u.health = Math.min(u.maxHealth, sv.hp);
          u.house.timer = sv.timer ?? u.house.timer;
          if (sv.on !== undefined) u.house.state = sv.on;
        }
      }
    for (const kind of b.spawnersPaid || []) {
      const s = w.spawners?.get(kind);
      if (s) s.paid = true;
    }
    if (b.weather && w.weather.phases.length) {
      const wx = w.weather;
      wx.i = b.weather.i % wx.phases.length;
      w.weatherPhase(wx.phases[wx.i]);
      wx.out = !!b.weather.out;
      if (wx.out) wx.ease = wx.phases[wx.i].ease;
      wx.left = b.weather.left;
    }
    const squads = await Promise.all(
      (b.squads || []).map(q => {
        const m = q.members[0];
        return m
          ? w.spawn(q.type, m.x, m.y, m.h, q.side, q.members, null, null, q.unitEra).then(sq => {
              sq?.members?.forEach((u, i) => {
                if (q.members[i]?.limbo) u.limbo = true;
                if (q.members[i]?.nof) u.noOpportunity = true;
                if (q.members[i]?.mine) setMine(w, u, q.members[i].mine);
                if (q.members[i]?.en) energies.push([u, q.members[i].en]);
                restoreShieldTimes(w, u, q.members[i]?.st);
                applyScriptFlags(u, q.members[i]?.fl);
              });
              if (sq && q.fl) {
                applyScriptFlags(sq, q.fl);
                if (sq.scriptHidden)
                  for (const u of sq.members) {
                    u.scriptHidden = true;
                    if (u.holder) u.holder.visible = false;
                  }
              }
              if (sq && q.co !== undefined) sq.company = 's' + q.co;
              if (sq && q.in >= 0 && w.sites[q.in] && w.sites[q.in].structure) putInside(w, sq, w.sites[q.in].structure);
              else if (sq && q.bunker >= 0 && w.points[q.bunker]?.bunker) putInside(w, sq, w.points[q.bunker].bunker);
              if (sq && q.home) {
                sq.native = true;
                for (const u of sq.members) u.captures = false;
                const h = houseAt(q.home);
                if (h) h.house.out.push(sq);
              }
              for (const [kind, on, cd] of (sq && q.ab) || []) {
                const st = sq.abilityState(kind);
                if (!st) continue;
                st.cooldown = cd;
                if (on) w.useAbility(sq, kind);
              }
              return sq;
            })
          : null;
      })
    );
    for (const [index, squad] of squads.entries()) {
      const record = b.squads[index];
      if (!squad || record.mapIndex === undefined) continue;
      squad.mapIndex = record.mapIndex;
      squad.loose = record.loose;
      applyMapAI(squad, this.map.objects[record.mapIndex]);
      if (!w.mapObjects.has(record.mapIndex)) w.mapObjects.set(record.mapIndex, []);
      w.mapObjects.get(record.mapIndex).push(squad);
    }
    const landing = await Promise.all((b.landing || []).map(l => w.spawn(l.type, l.x, l.y, 0, l.side)));
    for (const t of b.unloading || []) {
      const units = t.held.map(([i, j]) => squads[i]?.members?.[j]).filter(Boolean);
      if (units.length) await w.reinforce(t.side, t.type, t.x, t.y, t.h, { units, wait: t.wait, interval: t.interval });
    }
    (b.queues || []).forEach((q, side) => {
      for (const [n, left] of q.units || []) reorder(side, n, left);
      for (const [n, left] of q.upgrades || []) reorder(side, n, left);
    });
    for (const [side, n, left] of this.later) reorder(side, n, left);
    for (const [u, [value, tick, every]] of energies) {
      const e = w.energyOf(u);
      if (!e) continue;
      e.value = Math.max(0, Math.min(e.cap, value));
      e.tick = tick || 0;
      if (every > 0) e.every = every;
    }
    adoptGarrisons(w);
    const restoredSpawners = new Set();
    for (const saved of b.garrisons || []) {
      const source = saved.mapIndex !== undefined ? w.mapObjects.get(saved.mapIndex)?.[0] : squads[saved.squad];
      let spawner = saved.site >= 0 ? w.sites[saved.site]?.structure : source?.members?.[saved.member ?? 0];
      if (source && saved.squad >= 0 && saved.member === undefined) {
        // Older saves list spawners in squad order, including members with no reinforcements.
        spawner = source.members.find(member =>
          !restoredSpawners.has(member) && w.garrisons.get(member)?.entries.length === saved.out?.length
        );
      }
      const garrison = spawner && w.garrisons.get(spawner);
      if (!garrison) continue;
      restoredSpawners.add(spawner);
      garrison.timer = w.time + (saved.wait || 0);
      (saved.out || []).forEach((groups, index) => {
        if (!garrison.entries[index]) return;
        if (Number.isFinite(saved.remaining?.[index])) garrison.entries[index].remaining = saved.remaining[index];
        garrison.entries[index].out = groups.map(group => group.map(squadIndex => squads[squadIndex]).filter(Boolean)).filter(group => group.length);
      });
    }
    restoreGodUnits(w, b, index => squads[index]);
    this.say(ownText('Loaded: {name}', { name: this.setup.restore.name }));
    const groups = (b.groups || [])
      .map(([n, list]) => [n, list.map(i => squads[i]).filter(q => q && !q.dead)])
      .filter(([, l]) => l.length);
    return { squads, landing, landingGids: (b.landing || []).map(l => l.gid), groups };
  }

  async applyEnvironment(env) {
    this.map.environment = env;
    if (env) {
      setPlanetEnvironment(env);
      const [sun, f1, f2] = env.lights,
        n = v => new THREE.Vector3(...v).normalize();
      lighting.sunDir.value.copy(n(sun.dir));
      lighting.sunColor.value.setRGB(...sun.color.map(c => c * 1.6));
      lighting.sunSpecular.value.setRGB(...(sun.specular || [1, 1, 1]).map(c => c * 2 * (sun.intensity ?? 0.5)));
      lighting.fillDir.value.copy(n(f1.dir).add(n(f2.dir)).normalize());
      lighting.fillColor.value.setRGB(...f1.color.map((c, i) => (c + f2.color[i]) * 0.8));
      lighting.fillColor2.value.setRGB(0, 0, 0);
      lighting.fillWrap.value = 0;
      lighting.ambient.value.setRGB(...env.ambient.map(c => Math.max(c, 0.25)));
      // the colours above are our land look; a mod's own effects take the map's lights as the original game hands them
      lighting.mapLights.value = {
        lights: env.lights.map(light => ({ direction: n(light.dir).toArray(), color: [...light.color], specular: [...(light.specular || [1, 1, 1])] })),
        ambient: [...env.ambient]
      };
    } else lighting.mapLights.value = null;
    lighting.shadowTint.value.setRGB(...(env?.shadow || [0.5, 0.5, 0.5]));
    setWind(env?.wind);
    lightSky(lighting.mapLights.value);

    const generation = (this.environmentGeneration = (this.environmentGeneration || 0) + 1);
    this.environmentSkies ||= new Map();
    let entry = this.environmentSkies.get(env);
    if (!entry) {
      entry = { sky: new THREE.Scene(), ticks: [], roots: [] };
      this.environmentSkies.set(env, entry);
      entry.loading = (async () => {
        for (const type of (env && env.landSkies) || []) {
          const file = landModelName(type, this.map),
            inst = await loadModel(file).catch(() => null);
          if (!inst) continue;
          inst.root.scale.setScalar(type.num('Scale_Factor', 1));
          const [ax, az] = env.skyAngles?.[type.name.toUpperCase()] || [0, 0];
          inst.root.quaternion
            .setFromEuler(new THREE.Euler((ax * Math.PI) / 180, 0, (az * Math.PI) / 180, 'ZYX'))
            .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2));
          const data = await loadALO(file).catch(() => null);
          const domes = new Map(
            (data ? data.meshes : [])
              .filter(m => /skydome/i.test(m.subs[0]?.material.shader || ''))
              .map(m => [m.name.toUpperCase(), m.subs[0].material.params])
          );
          for (const [name, node] of inst.meshByName)
            node.traverse(o => {
              if (!o.isMesh) return;
              const params = domes.get(name);
              if (params) {
                o.material = skyMaterial(params, o.geometry);
                entry.ticks.push(o.material.userData.tick);
              } else {
                const src = o.material;
                o.material = src.clone();
                if (src.uniforms?.map) o.material.uniforms.map.value = src.uniforms.map.value;
                // (a copy of these would be sent also without any layers)
                if (src.uniforms?.hazeLayers) o.material.uniforms.hazeLayers = src.uniforms.hazeLayers;
                o.material.depthTest = false;
                o.material.depthWrite = false;
              }
              o.frustumCulled = false;
            });
          entry.sky.add(inst.root);
          entry.roots.push({ type, root: inst.root });
          break;
        }
      })();
    }
    await entry.loading;
    if (generation !== this.environmentGeneration) return;
    this.sky = entry.sky;
    this.skyTick = entry.ticks;
  }
  refreshSkyAtlas(R) {
    const A = (this.skyAtlasState ||= { sky: null, by: null, left: 0, wait: 0 });
    if (A.sky !== this.sky || A.by !== R) {
      A.sky = this.sky;
      A.by = R;
      A.left = 5;
      A.wait = 0;
    }
    if (A.left <= 0 || performance.now() < A.wait || !this.sky.children.length) return;
    A.left--;
    A.wait = performance.now() + 1000;
    renderSkyAtlas(R, this.sky);
  }
  weatherLightning(L, real) {
    const s = (this.lightningNow ||= lightningState()),
      was = !!s.light,
      light = stepLightning(s, L, real);
    if (light || was) lightSky(lighting.mapLights.value, light);
    if (light) {
      const b = light.strength;
      if (this.bombardLit) lighting.fillColor2.value.setRGB(...lighting.fillColor2.value.toArray().map(c => c + b));
      else {
        lighting.fillDir2.value.set(...light.dir);
        lighting.fillColor2.value.setRGB(b, b, b);
      }
    } else if (was && !this.bombardLit) lighting.fillColor2.value.setRGB(0, 0, 0);
  }
  setEnvironmentIndex(n) {
    const envs = this.map?.environments || [];
    if (!envs.length) return;
    const i = Math.max(0, Math.min(envs.length - 1, n | 0));
    this.map.activeEnvironment = i;
    this.applyEnvironment(envs[i]).catch(error => console.warn('environment', error));
  }
  setCinematicEnvironment(on) {
    const map = this.map,
      cinematic = map.environments?.findIndex(e => e.name === 'Cinematic');
    if (on) {
      if (cinematic === undefined || cinematic < 0 || this.savedEnvironment) return;
      this.savedEnvironment = { environment: map.environment, index: map.activeEnvironment };
      map.activeEnvironment = cinematic;
      this.applyEnvironment(map.environments[cinematic]).catch(error => console.warn('cinematic environment', error));
    } else if (this.savedEnvironment) {
      const saved = this.savedEnvironment;
      this.savedEnvironment = null;
      map.activeEnvironment = saved.index;
      this.applyEnvironment(saved.environment).catch(error => console.warn('cinematic environment', error));
    }
  }

  fit() {
    this.ratioWas = pixelRatio();
    if (this.gpuOn && this.gpu) {
      // Keep the WebGL canvas CSS-sized for pointer/camera events, without a full-size GPU backing buffer.
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(1, 1, false);
      if (this.renderer.domElement.style) {
        this.renderer.domElement.style.width = innerWidth + 'px';
        this.renderer.domElement.style.height = innerHeight + 'px';
      }
      this.gpu.setPixelRatio(this.ratioWas);
      this.gpu.setSize(innerWidth, innerHeight);
    } else {
      this.renderer.setPixelRatio(this.ratioWas);
      this.renderer.setSize(innerWidth, innerHeight);
      if (this.gpu) {
        this.gpu.setPixelRatio(this.ratioWas);
        this.gpu.setSize(innerWidth, innerHeight);
      }
    }
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  buildHud() {
    const bars = (this.bars = document.createElement('canvas'));
    bars.className = 'overlay';
    $('view').appendChild(bars);
  }

  say(line, cls = '', color = '', life = 6000) {
    if (!line) return;
    const text = ownLine(line);
    const box = $('messages');
    if (box.lastChild && box.lastChild.textContent === text) return;
    const d = document.createElement('div');
    d.textContent = text;
    d.className = cls;
    if (color) d.style.color = color;
    const wrap = document.createElement('p');
    wrap.style.margin = '0';
    wrap.appendChild(d);
    box.appendChild(wrap);
    while (box.childElementCount > 5) box.firstChild.remove();
    setTimeout(() => wrap.remove(), life);
  }

  updateSetupPrompt() {
    if (!this.setupPhase) {
      this.setupLabel?.remove();
      this.setupLabel = null;
      return;
    }
    this.setupLabel ||= createCountdownLabel(0.005, 0.01);
    const text = setupPrompt(this.setupPhase);
    if (this.setupLabel.textContent !== text) this.setupLabel.textContent = text;
  }

  tacticalCredits() {
    const w = this.world,
      out = {};
    (w.tacticalSessions || []).forEach((s, side) => {
      if (!s) return;
      const left = w.credits[side] || 0,
        id = String(this.factions[side]).toUpperCase();
      if (!s.ai) {
        out[id] = { credits: Math.max(0, left), ai: false };
        return;
      }
      const delta = left - s.released;
      out[id] = { credits: Math.max(0, s.reserve + (delta > 0 ? delta * s.adjust : delta)), ai: true, delta, parts: s.parts };
    });
    return out;
  }

  lookAt(p) {
    this.following = null;
    this.view.x = p.x;
    this.view.y = p.y;
  }

  touchView(dx, dy, turn) {
    if (this.controlsLocked || this.cine.on || this.menus.open) return;
    const v = this.view,
      k = (v.dist * 1.1) / innerHeight,
      fx = -Math.cos(v.yaw),
      fy = -Math.sin(v.yaw),
      f = dy * k,
      r = -dx * k;
    v.x += fx * f + fy * r;
    v.y += fy * f - fx * r;
    v.yaw += turn;
  }

  startTrack(q, whole) {
    this.following = q;
    (this.track ||= new TrackCam(this.renderer.domElement, () => this.endTrack())).start(whole);
  }

  // How far from the look point things are drawn: out to where the top of the view meets the ground, so a low tilt
  // keeps the far hills and mountains it looks at, and everything when the view reaches the horizon.
  // The frustum test still culls what is off screen.
  lookReach(v) {
    const base = v.dist * 2.5 + 300,
      top = v.pitch - ((this.camera?.fov || 55) * DEG) / 2;
    if (top < 0.05) return Infinity;
    return Math.max(base, (Math.sin(v.pitch) * v.dist) / Math.tan(top) - Math.cos(v.pitch) * v.dist + 1000);
  }

  tacticalReturn(camera) {
    const view = this.view;
    view.dist = this.cam.maxDistance;
    view.pitch = this.viewTilt(view.dist);
    const z = heightAt(this.terrain, view.x, view.y);
    this.placeTacticalCamera(camera, z);
    return { x: view.x, y: view.y, z };
  }

  placeTacticalCamera(camera, z) {
    const view = this.view;
    const horizontal = Math.cos(view.pitch) * view.dist;
    const x = view.x + Math.cos(view.yaw) * horizontal;
    const y = view.y + Math.sin(view.yaw) * horizontal;
    camera.position.set(x, y, Math.max(z + Math.sin(view.pitch) * view.dist, heightAt(this.terrain, x, y) + 8));
    camera.lookAt(view.x, view.y, z);
  }

  endTrack() {
    if (!this.direct) this.following = null;
    if (!this.track?.on) return;
    this.track.stop();
    if (this.viewDist) this.view.dist = this.viewDist(this.view.dist);
    if (this.viewTilt) this.view.pitch = this.viewTilt(this.view.dist);
  }

  toggleDirect() {
    if (this.direct) return this.releaseDirect();
    if (!globalThis.directControl) return;
    if (this.lock) {
      this.say('Direct control is not available in multiplayer', 'bad');
      return;
    }
    const q = this.ui.selection.find(
      s => !s.dead && s.side === this.me && !s.structure && s.members?.length && s.members[0].x !== undefined && !s.members[0].inside
    );
    if (!q) {
      this.say('Select one of your units to take control of it', 'bad');
      return;
    }
    this.ui.placing = this.ui.armed = this.ui.aiming = null;
    q.foe = null;
    for (const m of q.members) {
      m.path = [];
      m.target = null;
    }
    const D = {
      turn: 0,
      throttle: 0,
      firing: false,
      target: null,
      lead: q.members[0],
      spot: { x: 0, y: 0, z: 0, aimZ: 0, hitRadius: 0, kind: 'INFANTRY', dead: false, side: -1, mvx: 0, mvy: 0, mvz: 0, path: [] }
    };
    D.slots = new Map();
    q.direct = D;
    for (const m of q.members) m.direct = D;
    this.endTrack();
    this.direct = q;
    this.following = q;
    this.ui.select([q]);
    this.directNote(true);
  }

  releaseDirect() {
    const q = this.direct;
    if (!q) return;
    for (const m of q.members) m.direct = null;
    if (q.direct && q.direct.lead) q.direct.lead.direct = null;
    q.direct = null;
    this.direct = null;
    this.following = null;
    this.fireHeld = false;
    this.chase?.exit();
    this.directNote(false);
  }

  toggleChase() {
    const C = (this.chase ||= new ChaseView(this.renderer.domElement));
    C.onLost = () => C.exit();
    if (C.on) {
      C.exit();
      return;
    }
    const q = this.direct,
      u = q.direct?.lead;
    let spread = 0;
    if (u) for (const m of q.members) spread = Math.max(spread, Math.hypot(m.x - u.x, m.y - u.y));
    if (u) C.enter(u.x, u.y, u.z, Math.max(u.hitRadius || 0, u.aimZ || 0, 8), u.heading, 40 + spread * 1.6, u.holder);
  }

  steerDirect() {
    const q = this.direct,
      D = q && q.direct,
      k = this.keys,
      m = this.ui.mouse;
    if (!D) return false;
    if (q.dead || !q.members.length || !globalThis.directControl) {
      this.releaseDirect();
      return false;
    }
    if (q.members[0] !== D.lead) {
      D.lead = q.members[0];
      D.slots.clear();
    }
    for (const m of q.members) m.direct = D;
    D.turn = (held(k, 'SCROLL_RIGHT') ? 1 : 0) - (held(k, 'SCROLL_LEFT') ? 1 : 0);
    D.throttle = (held(k, 'SCROLL_UP') ? 1 : 0) - (held(k, 'SCROLL_DOWN') ? 1 : 0);
    let t = null;
    const C = this.chase;
    if (C && C.on) {
      const L = D.lead,
        W = innerWidth / 2,
        H = innerHeight / 2;
      C.setPivot(L.x, L.y, L.z);
      const u = this.unitAt(W, H);
      if (u && !u.dead && u.side >= 0 && this.world.enemy(L, u)) t = u;
      else {
        const g = this.groundAt(W, H);
        if (g) {
          const s = D.spot;
          s.x = g.x;
          s.y = g.y;
          s.z = heightAt(this.terrain, g.x, g.y);
          t = s;
        }
      }
      D.target = t;
      D.firing = !!this.fireHeld && !!t;
      C.aim(q.members.some(u => this.world.directBears(u, t)) ? 'in' : 'out');
      return true;
    }
    if (m.inside) {
      const u = this.unitAt(m.x, m.y);
      if (u && !u.dead && u.side >= 0 && this.world.enemy(D.lead, u)) t = u;
      else {
        const g = this.groundAt(m.x, m.y);
        if (g) {
          const s = D.spot;
          s.x = g.x;
          s.y = g.y;
          s.z = heightAt(this.terrain, g.x, g.y);
          t = s;
        }
      }
    }
    D.target = t;
    D.firing = !!this.fireHeld && !!t;
    return true;
  }

  directNote(on) {
    if (!this.directEl) {
      const d = (this.directEl = document.createElement('div'));
      d.style.cssText =
        'position:fixed;left:50%;top:56px;transform:translateX(-50%);z-index:50;pointer-events:none;font:13px "Segoe UI",sans-serif;color:#ffd76a;text-shadow:0 0 3px #000,0 0 3px #000';
      document.body.appendChild(d);
    }
    this.directEl.textContent = ownText('Direct control: W A S D to steer, hold the left button to fire, {key} for the view behind it, V or Esc to let go', { key: keyName(keysOf('DIRECT_VIEW')[0] || null) });
    this.directEl.style.display = on ? 'block' : 'none';
  }

  moveLayout(scene) {
    const ui = this.ui,
      dn = this.down,
      m = ui.mouse,
      marks = (this.moveMarks ||= []);
    let A = null;
    const squads =
      dn && dn[2] === 2 && !ui.placing && !ui.armed && !rightButtonScroll() && globalThis.lineMove !== false ? ui.movers().filter(q => q.members.length) : [];
    const on = squads.length > 1 && Math.hypot(m.x - dn[0], m.y - dn[1]) > 5;
    if (on) {
      const a = this.groundAt(dn[0], dn[1]),
        b = this.groundAt(m.x, m.y);
      if (a && b) {
        const radii = squads.map(q => {
          const c = q.members.reduce((s, u) => [s[0] + u.x / q.members.length, s[1] + u.y / q.members.length], [0, 0]);
          return Math.max(15, ...q.members.map(u => Math.hypot(u.x - c[0], u.y - c[1]) + (u.hitRadius || 5)));
        });
        const L = laidOut(
          squads.map(q => q.type),
          radii,
          this.movePerm || 0,
          r => stretched(r, 12, a, b)
        );
        A = { squads, pts: L.pts, facing: L.facing, radii };
        showHand(
          L.seq.map(i => squads[i].type),
          m.x,
          m.y
        );
      }
    } else this.movePerm = 0;
    if (this.moveDragOn && !on) showHand(null);
    this.moveDragOn = on;
    this.moveAt = A;
    this.moveMat ||= new THREE.MeshBasicMaterial({
      color: 0x6be675,
      transparent: true,
      opacity: 0.55,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.moveRing ||= new THREE.RingGeometry(0.88, 1, 40);
    this.moveTip ||= (() => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([1.05, 0.22, 0, 1.05, -0.22, 0, 1.45, 0, 0], 3));
      return g;
    })();
    this.moveGhostsFor(scene, A);
    const n = A ? A.squads.length : 0;
    while (marks.length < n) {
      const g = new THREE.Group(),
        ring = new THREE.Mesh(this.moveRing, this.moveMat),
        tip = new THREE.Mesh(this.moveTip, this.moveMat);
      ring.renderOrder = tip.renderOrder = 9;
      g.add(ring, tip);
      scene.add(g);
      marks.push(g);
    }
    marks.forEach((g, i) => {
      g.visible = i < n;
      if (i >= n) return;
      const p = A.pts[i],
        r = A.radii[i];
      g.position.set(p.x, p.y, heightAt(this.terrain, p.x, p.y) + 2);
      g.scale.setScalar(r);
      g.rotation.z = A.facing;
    });
  }

  moveGhostsFor(scene, A) {
    const G = this.moveGhosts;
    if (!A) {
      if (G) {
        for (const o of G.list) scene.remove(o.holder);
        this.moveGhosts = null;
      }
      return;
    }
    if (!G || G.squads !== A.squads.map(q => q.id).join()) {
      if (G) for (const o of G.list) scene.remove(o.holder);
      this.ghostMat ||= new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { tint: { value: new THREE.Color(0x55ff77) } },
        vertexShader:
          'varying vec3 vN, vP; void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vP = wp.xyz; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * wp; }',
        fragmentShader:
          'uniform vec3 tint; varying vec3 vN, vP; void main() { float f = abs(dot(normalize(vN), normalize(cameraPosition - vP))); gl_FragColor = vec4(tint * (0.55 + 0.75 * (1.0 - f)), 0.3 + 0.4 * (1.0 - f)); }'
      });
      const mat = this.ghostMat,
        list = [];
      for (const q of A.squads) {
        const m = q.members.filter(u => !u.dead && u.x !== undefined),
          cx = m.reduce((s, u) => s + u.x, 0) / m.length,
          cy = m.reduce((s, u) => s + u.y, 0) / m.length;
        const h = m[0].heading,
          ch = Math.cos(h),
          sh = Math.sin(h);
        for (const u of m) {
          const file = landModelName(u.type, this.map);
          if (!file) continue;
          const holder = new THREE.Group();
          holder.visible = false;
          holder.scale.setScalar(u.holder ? u.holder.scale.x : 1);
          scene.add(holder);
          const dx = u.x - cx,
            dy = u.y - cy;
          const entry = {
            q,
            u,
            holder,
            inst: null,
            a: dx * ch + dy * sh,
            c: -dx * sh + dy * ch,
            turn: u.heading - h,
            up: (u.z || 0) - heightAt(this.terrain, u.x, u.y)
          };
          list.push(entry);
          loadModel(file)
            .then(inst => {
              if (!inst || !this.moveGhosts || !this.moveGhosts.list.includes(entry)) return;
              inst.root.traverse(o => {
                if (!o.isMesh) return;
                if (o.material.transparent || o.material.userData?.additive) {
                  o.visible = false;
                  return;
                }
                const gm = this.ghostMaterialOf(o.material);
                o.material = gm;
                o.renderOrder = 7;
                const si = inst.skins ? inst.skins.findIndex(s => s.mesh === o) : -1,
                  src = si >= 0 && u.inst && u.inst.skins ? u.inst.skins[si] : null;
                o.onBeforeRender = src
                  ? () => {
                      if (src.mats) {
                        gm.uniforms.boneMatrices.value = src.mats;
                        gm.uniformsNeedUpdate = true;
                      }
                    }
                  : () => {};
              });
              entry.inst = inst;
              holder.add(inst.root);
            })
            .catch(() => {});
        }
      }
      this.moveGhosts = { squads: A.squads.map(q => q.id).join(), list };
    }
    const ch = Math.cos(A.facing),
      sh = Math.sin(A.facing);
    for (const o of this.moveGhosts.list) {
      const gb = o.inst && o.inst.bones,
        sb = o.u.inst && o.u.inst.bones;
      if (gb && sb && gb.length === sb.length)
        for (let k = 0; k < gb.length; k++) {
          if (gb[k] && sb[k]) {
            gb[k].position.copy(sb[k].position);
            gb[k].quaternion.copy(sb[k].quaternion);
            gb[k].scale.copy(sb[k].scale);
          }
        }
      const i = A.squads.indexOf(o.q),
        p = A.pts[i];
      if (!p) {
        o.holder.visible = false;
        continue;
      }
      const x = p.x + ch * o.a - sh * o.c,
        y = p.y + sh * o.a + ch * o.c;
      o.holder.position.set(x, y, heightAt(this.terrain, x, y) + o.up);
      o.holder.rotation.z = A.facing + o.turn + Math.PI / 2;
      o.holder.visible = true;
    }
  }

  ghostMaterialOf(m) {
    const memo = (this.ghostMats ||= new Map());
    let g = memo.get(m);
    if (g) return g;
    if (!m.isShaderMaterial || !m.uniforms || !('ghost' in m.uniforms)) g = this.ghostMat;
    else {
      g = m.clone();
      g.uniforms = { ...m.uniforms, ghost: { value: 1 }, tint: { value: new THREE.Vector4(0.33, 1, 0.47, 0.7) } };
      if (m.uniforms.boneMatrices) g.uniforms.boneMatrices = { value: m.uniforms.boneMatrices.value };
    }
    memo.set(m, g);
    return g;
  }

  // A unit's own model, for a ghost where it does not come down in a landing craft (editor placement).
  ownLook(type) {
    const body = type.has('Land_Model_Name') ? type : db.type(type.list('Company_Units').find(name => db.type(name)?.has('Land_Model_Name')) || '');
    return body ? { file: body.str('Land_Model_Name'), scale: body.num('Scale_Factor', 1) } : null;
  }

  landGhost(type, scene, own = false) {
    this.ghostMat ||= new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { tint: { value: new THREE.Color(0x55ff77) } },
      vertexShader:
        'varying vec3 vN, vP; void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vP = wp.xyz; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * wp; }',
      fragmentShader:
        'uniform vec3 tint; varying vec3 vN, vP; void main() { float f = abs(dot(normalize(vN), normalize(cameraPosition - vP))); gl_FragColor = vec4(tint * (0.55 + 0.75 * (1.0 - f)), 0.3 + 0.4 * (1.0 - f)); }'
    });
    const mat = this.ghostMat.clone(),
      c = own ? this.ownLook(type) : this.world.craftOf(type.name),
      holder = new THREE.Group();
    const gh = { type, holder, mat, r: 0 };
    holder.visible = false;
    scene.add(holder);
    if (c) {
      holder.scale.setScalar(c.scale);
      loadModel(c.file)
        .then(inst => {
          inst.root.traverse(o => {
            if (!o.isMesh) return;
            if (o.material.transparent) {
              o.visible = false;
              return;
            }
            o.material = mat;
            o.onBeforeRender = () => {};
            o.renderOrder = 7;
          });
          const b = new THREE.Box3(),
            s = new THREE.Vector3();
          inst.root.updateMatrixWorld(true);
          inst.root.traverse(o => {
            if (o.isMesh && o.visible && o.geometry) {
              o.geometry.computeBoundingBox();
              b.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
            }
          });
          if (!b.isEmpty()) {
            b.getSize(s);
            gh.r = (Math.max(s.x, s.y) / 2) * c.scale;
          }
          holder.add(inst.root);
        })
        .catch(() => {});
    }
    return gh;
  }

  placeSlots(list, x, y, from = null) {
    const w = this.world,
      G = this.ghosts || [],
      h = this.ui.placeTurn || 0,
      radii = list.map((t, i) => Math.max(40, G[i]?.r || 0));
    let L;
    if (from) {
      L = laidOut(list, radii, this.ui.placePerm || 0, r => stretched(r, 20, from, { x, y }));
      this.placeFace = globalThis.reinforceTurn !== false ? L.facing : h;
    } else {
      L = laidOut(list, radii, this.ui.placePerm || 0, r => formation(r, 20).map(o => slotAt(o, x, y, h)));
      this.placeFace = h;
    }
    const pts = L.pts;
    this.placeSeq = L.seq;
    let extra = 0;
    return list.map((t, i) => {
      const p = pts[i];
      p.why = this.ui.placeCustom ? '' : w.cantReinforce(this.me, t.name, p.x, p.y, extra);
      extra += w.popOf(t, this.me);
      return p;
    });
  }

  bindInput() {
    const el = this.renderer.domElement,
      // the canvas outlives the battle (three keeps the renderer that drew shared textures): its handlers go with the battle
      elListen = (ev, fn, opts) => el.addEventListener(ev, fn, { ...(typeof opts === 'boolean' ? { capture: opts } : opts), signal: this.life.signal }),
      v = this.view,
      ui = this.ui,
      w = this.world;
    const addEventListener = (ev, fn, opts) => this.listen(ev, this.setup.attract && ev !== 'resize' ? () => {} : fn, opts);
    addEventListener('blur', () => cancelSetupDrag(this));
    addEventListener('keydown', e => {
      const storyEscape = () => !!this.scripts?.host.storyEscape();
      if (
        e.code === 'Escape' &&
        escapeStoryCutscene(this, storyEscape)
      ) {
        e.preventDefault();
        return;
      }
      if (this.controlsLocked) return;
      if (e.code === 'End' && this.setupPhase && !this.menus.open) {
        e.preventDefault();
        if (!e.repeat && this.setupPhase.remaining === null) this.command({ c: 'endSetup' });
        return;
      }
      if (e.code === 'F2' && !this.setup.attract) {
        e.preventDefault();
        this.toggleBenchmark();
        return;
      }
      if (pressed(e, 'PLACE_BEACON') && !this.menus.open) {
        this.ui.bar?.bPing?.click();
        return;
      }
      if (pressed(e, 'REINFORCE') && !this.menus.open) {
        this.ui.bar?.bReinforce?.click();
        return;
      }
      if (pressed(e, 'RETREAT') && !this.menus.open) {
        this.ui.bar?.bRetreat?.click();
        return;
      }
      if (pressed(e, 'DIRECT_CONTROL') && !this.menus.open) {
        this.toggleDirect();
        return;
      }
      if (pressed(e, 'DIRECT_VIEW') && this.direct && !this.menus.open) {
        this.toggleChase();
        return;
      }
      if (pressed(e, 'TOGGLE_HUD') && !this.menus.open) {
        document.body.classList.toggle('hud-hidden');
        return;
      }
      if (e.code === 'Escape' && this.track?.on) {
        this.endTrack();
        return;
      }
      if (e.code === 'Escape' && this.direct) {
        this.releaseDirect();
        return;
      }
      const home = pressed(e, 'CAMERA_HOME');
      if ((home || pressed(e, 'CAMERA_RESET')) && !this.menus.open && !this.controlsLocked && !this.cine.on && this.viewHome) {
        e.preventDefault();
        const h = this.viewHome,
          v = this.view;
        if (home) {
          this.following = null;
          v.x = h.x;
          v.y = h.y;
        }
        v.dist = h.dist;
        v.yaw = h.yaw;
        v.pitch = h.pitch;
        return;
      }
      if ((pressed(e, 'DROID_ADVISOR') || pressed(e, 'MISSION_HOLOCRON')) && !this.menus.open) {
        e.preventDefault();
        if (pressed(e, 'DROID_ADVISOR')) this.advisor?.openLog();
        else this.advisor?.openHolocron();
        return;
      }
      const squadCam = pressed(e, 'SQUAD_CAM');
      if ((squadCam || pressed(e, 'BATTLE_CAM')) && !this.menus.open) {
        e.preventDefault();
        const pick = ui.selection.find(s => !s.dead && s.members?.length);
        if (this.track?.on && this.track.whole !== squadCam) this.track.start(squadCam);
        else if (!this.cine.on && (this.following || pick)) {
          if (this.following) this.endTrack();
          else this.startTrack(pick, squadCam);
        } else if (!squadCam) this.cine.toggle();
        return;
      }
      if (this.cine.on) {
        if (e.code === 'Escape') this.cine.stop();
        else if (pressed(e, 'PAUSE')) this.togglePause();
        return;
      }
      if (e.code === 'Escape') {
        if (ui.placing || ui.armed) {
          ui.placing = ui.armed = ui.aiming = null;
        } else this.toggleMenu();
        return;
      }
      if (this.menus.open) return;
      if (this.lock && pressed(e, 'INITIATE_CHAT')) {
        e.preventDefault();
        this.openChat();
        return;
      }
      if (pressed(e, 'PAUSE')) this.togglePause();
      const order = [
        ['ATTACK', 'attack'],
        ['ATTACK_MOVE', 'attackmove'],
        ['MOVE', 'move'],
        ['GUARD', 'guard']
      ].find(([id]) => pressed(e, id))?.[1];
      if (order && ui.movers().length) ui.arm(order);
      if (pressed(e, 'SELECT_ALL')) {
        e.preventDefault();
        ui.select(this.ownSquads());
      }
      if (pressed(e, 'SELECT_LIKE')) {
        e.preventDefault();
        const h = ui.hover;
        if (h && !h.dead && !h.isPad && h.side === this.me)
          ui.select(
            this.ownSquads(q => q.type === h.type && this.onScreen(q)),
            true
          );
      }
      if (pressed(e, 'STOP')) ui.stop();
      for (let n = 1; n <= 5; n++)
        if (pressed(e, 'ABILITY_' + n)) {
          const a = ui.bar?.abilityAt(n);
          if (a) ui.useAbility(a.kind, a.units);
        }
      const group = groupKey(e);
      if (group) {
        e.preventDefault();
        if (group.assign) ui.setGroup(group.n);
        else ui.recallGroup(group.n);
      }
      this.keys.add(e.code);
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    const k = this.cam.steps,
      far = k[k.length - 1];
    const tilt = d => {
      for (let i = 1; i < k.length; i++)
        if (d <= k[i][0]) return (k[i - 1][1] + ((k[i][1] - k[i - 1][1]) * Math.max(0, d - k[i - 1][0])) / (k[i][0] - k[i - 1][0])) * DEG;
      return far[1] * DEG;
    };
    // The zoom reaches well past the map's camera spline both ways (closer in than its nearest step, out to three
    // times its farthest), and the pitch keeps following the spline's ends beyond them.
    const distLo = k[0][0] * 0.25,
      distHi = far[0] * 3;
    v.dist = Math.min(far[0], Math.max(k[0][0], v.dist));
    v.pitch = tilt(v.dist);
    this.viewTilt = tilt;
    this.viewDist = d => Math.min(distHi, Math.max(distLo, d));
    // The player's own tilt (Tilt Camera Up / Down keys, or the turn / tilt drag) rides on top of the zoom's pitch
    // and runs from just above the horizon to straight down, whatever the zoom.
    const pitchLo = 3 * DEG,
      pitchHi = 89 * DEG;
    const pitchOf = p => Math.min(pitchHi, Math.max(pitchLo, p));
    this.viewPitch = pitchOf;
    const zoomTo = d => {
      const off = v.pitch - tilt(v.dist);
      v.dist = d;
      v.pitch = pitchOf(tilt(d) + off);
    };
    elListen(
      'wheel',
      e => {
        if (this.controlsLocked || this.setup.attract) return;
        const dn = this.down,
          dragged = dn && Math.hypot(ui.mouse.x - dn[0], ui.mouse.y - dn[1]) > 5;
        if (this.moveDragOn) {
          this.movePerm = (this.movePerm || 0) + Math.sign(e.deltaY);
          return;
        }
        if (ui.placing && (e.shiftKey || (dragged && dn[2] === 0 && (ui.placeList || []).length > 1))) {
          ui.placePerm = (ui.placePerm || 0) + Math.sign(e.deltaY);
          return;
        }
        if (this.chase?.on) {
          this.chase.wheel(e.deltaY / 100);
          return;
        }
        if (this.track?.on) {
          v.dist = this.viewDist(v.dist * Math.exp(e.deltaY * 0.0011));
          return;
        }
        if (ui.placing && globalThis.reinforceTurn !== false) {
          ui.placeTurn = (ui.placeTurn || 0) + Math.sign(e.deltaY) * WHEEL_TURN;
          return;
        }
        zoomTo(this.viewDist(v.dist * (e.deltaY > 0 ? 1.12 : 0.89)));
      },
      { passive: true }
    );
    elListen('contextmenu', e => e.preventDefault());
    document.documentElement.addEventListener('mouseleave', () => (ui.mouse.gone = true), { signal: this.life.signal });
    addEventListener('mouseup', e => (ui.mouse.buttons = e.buttons));
    addEventListener('mousemove', e => {
      ui.mouse.x = e.clientX;
      ui.mouse.y = e.clientY;
      ui.mouse.inside = e.target === el;
      ui.mouse.moved = true;
      ui.mouse.gone = false;
      ui.mouse.buttons = e.buttons;
      if (ui.bribeTip && !ui.bribeTip.hidden) {
        ui.bribeTip.style.left = e.clientX + 'px';
        ui.bribeTip.style.top = e.clientY + 'px';
      }
      if (this.chase?.on) {
        if (!this.controlsLocked) this.chase.look(e.movementX || 0, e.movementY || 0);
        return;
      }
      if (this.track?.on) {
        if (this.controlsLocked) return;
        v.yaw -= (e.movementX || 0) * TRACK_LOOK;
        v.pitch = Math.min(1.5, Math.max(0.02, v.pitch + (e.movementY || 0) * TRACK_LOOK));
        return;
      }
      if (
        this.ctrlTurn &&
        !this.turnDrag &&
        e.buttons & this.ctrlTurn[2] &&
        Math.abs(e.clientX - this.ctrlTurn[0]) + Math.abs(e.clientY - this.ctrlTurn[1]) > 5
      ) {
        this.turnDrag = 'tilt';
        this.tiltDrag = this.ctrlTurn;
        this.down = null;
      }
      if (!(e.buttons & 2)) this.rightScroll.stop();
      const scrolled = this.rightScroll.move(e.clientX, e.clientY);
      if (scrolled) {
        this.down = null;
        this.following = null;
        this.touchView(-scrolled.x, -scrolled.y, 0);
      }
      const tilting = this.turnDrag === 'tilt' && e.buttons & this.tiltDrag[2];
      // a plain middle drag moves the camera the way the mouse goes
      if (this.midPan && e.buttons & 4 && !tilting && (e.movementX || e.movementY)) {
        this.following = null;
        this.touchView(-(e.movementX || 0), -(e.movementY || 0), 0);
      }
      if (!this.controlsLocked && (tilting || (this.turnDrag === true && e.buttons & 3))) v.yaw -= e.movementX * 0.005;
      if (!this.controlsLocked && tilting)
        v.pitch = pitchOf(v.pitch + e.movementY * 0.005);
    });
    const send = (x, y, mode = '', twice = false) => {
      if (this.controlsLocked) return;
      issue(this.unitAt(x, y), this.groundAt(x, y), mode, twice);
    };
    const rightTwice = new DoubleClick();
    const midTwice = new DoubleClick();
    const rightScroll = (this.rightScroll = new RightButtonScroll());
    // A right click on the minimap (or a click there with a move order armed) sends the selection to that spot of the map,
    // the way a right click on the ground does.
    this.mapOrder = (x, y, mode = '', twice = false) => {
      if (this.controlsLocked || this.setup.attract || this.cine.on || this.direct) return false;
      const lo = this.map.playMin || [0, 0],
        hi = this.map.playMax || lo;
      x = Math.min(hi[0], Math.max(lo[0], x));
      y = Math.min(hi[1], Math.max(lo[1], y));
      const armed = ARMED_ORDERS.has(ui.armed) && !ui.placing && !ui.aiming ? ui.armed : null;
      issue(null, { x, y }, armed || mode, twice && !armed);
      if (armed && armed !== 'attackmove') ui.armed = null;
      this.hudTimer = 0;
      return true;
    };
    const issue = (foe, g, mode = '', twice = false) => {
      const attack = this.canAttack(foe);
      // A double right-click on the ground sends every squad at its own top speed, not the group's shared pace.
      twice = twice && !attack && !mode && !!g;
      let spoke = false;
      const sel = ui.movers();
      if (!sel.length || (!attack && !g)) return;
      const r = this.command({ c: 'move', u: sel.map(q => q.id), mode, t: attack ? foe.squad.id : 0, ...(g ? { x: g.x, y: g.y } : {}), ...(twice ? { max: true } : {}) });
      if (!attack && g) ui.radar?.click(g.x, g.y, mode === 'attack', twice);
      const at = r?.at || new Map();
      for (const q of sel) {
        if (!attack && g && mode === 'attack' && q.members.some(u => u.needsDeploy && u.weapon)) {
          (this.pings ||= []).push({ x: g.x, y: g.y, t: 0, color: '#ff5544' });
          continue;
        }
        if (g || attack)
          (this.pings ||= []).push({
            x: attack ? foe.x : (at.get(q) || g).x,
            y: attack ? foe.y : (at.get(q) || g).y,
            t: 0,
            color: attack
              ? '#ff5544'
              : mode === 'attackmove'
                ? '#ffb347'
                : mode === 'waypoint'
                  ? '#7fd4ff'
                  : mode === 'guard'
                    ? '#4fb3ff'
                    : twice
                      ? '#d8ffd8'
                      : '#6be675'
          });
        if (!spoke) spoke = !!this.audio.playVoice(q.members[0], q.members[0].type.str(attack ? 'SFXEvent_Attack' : 'SFXEvent_Move'));
      }
    };
    const place = (sx, sy, ex, ey) => {
      const list = ui.placeList || [ui.placing],
        from = ex !== undefined ? this.groundAt(sx, sy) : null;
      const g = ex !== undefined ? this.groundAt(ex, ey) : this.groundAt(sx, sy),
        at = g && (ex === undefined || from) && this.placeSlots(list, g.x, g.y, from);
      const why = !g ? ownText('Not on the map') : at.find(p => p.why)?.why;
      if (why) {
        this.say(why, 'bad');
        this.audio.play('GUI_Bad_Sound');
        ui.placing = null;
        this.hudTimer = 0;
        return;
      }
      // An editor placement hands the spots over, and stays on for another click when it says so.
      if (ui.placeCustom) {
        const keep = ui.placeCustom.onPlace(
          list.map((type, i) => ({ type, x: at[i].x, y: at[i].y })),
          this.placeFace || 0
        );
        if (!keep) ui.placing = ui.placeList = ui.placeCustom = null;
        return;
      }
      list.forEach((t, i) => this.command({ c: 'reinforce', type: t.name, x: at[i].x, y: at[i].y, h: this.placeFace || 0 }));
      ui.placing = null;
      this.hudTimer = 0;
    };
    elListen('mousedown', e => {
      if (this.setup.attract) return;
      this.audio.unlock && this.audio.unlock();
      if (this.controlsLocked) {
        this.down = null;
        return;
      }
      if (this.cine.on) {
        this.cine.stop();
        this.down = null;
        return;
      }
      if (this.direct) {
        if (e.button === 0) this.fireHeld = true;
        this.down = null;
        return;
      }
      if (this.track?.on) {
        this.track.relock();
        this.down = null;
        return;
      }
      if (e.button === 0 || e.button === 2) {
        tacticalTutorialInput(this, 'click');
        if (this.setupPhase) {
          this.down = null;
          beginSetupDrag(this, e);
          return;
        }
      }
      // The camera turn / tilt drag (Ctrl + middle by default) only takes over once the mouse moves.
      const orbit = ui.placing ? 0 : mouseBind(e, 'CAMERA_ORBIT');
      this.ctrlTurn = orbit ? [e.clientX, e.clientY, orbit, e.button] : null;
      if (e.button === 1) {
        e.preventDefault();
        // A double tap of the middle button puts the camera back to its starting angle, as in the original game.
        if (midTwice.hit(e.clientX, e.clientY) && this.viewHome) {
          v.yaw = this.viewHome.yaw;
          v.pitch = tilt(v.dist);
          this.ctrlTurn = null;
          this.turnDrag = false;
          this.midPan = false;
          this.down = null;
          return;
        }
        this.midPan = !orbit && !ui.placing;
      }
      if (bothButtonsRotate() && (e.buttons & 3) === 3 && !ui.placing) {
        this.turnDrag = true;
        rightScroll.stop();
        this.down = null;
        return;
      }
      this.down = [e.clientX, e.clientY, e.button];
      if (e.button === 2 && rightButtonScroll() && !orbit && !ui.placing && !ui.armed && !ui.aiming && !this.scrollLocked)
        rightScroll.press(e.clientX, e.clientY, innerWidth, innerHeight);
    });
    addEventListener('mouseup', e => {
      if (this.setupDrag) {
        finishSetupDrag(this, e);
        return;
      }
      if (e.button === 1) this.midPan = false;
      if (e.button === 2) rightScroll.stop();
      if (this.controlsLocked) {
        this.down = null;
        return;
      }
      if (e.button === 0 && this.fireHeld) {
        this.fireHeld = false;
        return;
      }
      if (e.button === this.ctrlTurn?.[3]) this.ctrlTurn = null;
      if (this.turnDrag === 'tilt' ? e.button === this.tiltDrag[3] : (e.button === 0 || e.button === 2) && this.turnDrag) {
        this.turnDrag = false;
        return;
      }
      const down = this.down;
      this.down = null;
      if (e.button === 0 && ui.placing && ui.dragPlace) {
        ui.dragPlace = false;
        if (e.target === el) place(e.clientX, e.clientY);
        return;
      }
      if (this.over || !down || e.button !== down[2]) return;
      const dragged = Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5;
      if (e.button === 0 && dragged && !ui.placing && !ui.armed) {
        const x0 = Math.min(down[0], e.clientX),
          x1 = Math.max(down[0], e.clientX),
          y0 = Math.min(down[1], e.clientY),
          y1 = Math.max(down[1], e.clientY);
        const p = this.proj || (this.proj = new THREE.Vector3()),
          hit = new Set();
        for (const u of w.units) {
          if (u.dead || u.side !== this.me || u.structure || u.inside || u.squad.native || u.squad.selectable === false) continue;
          p.set(u.x, u.y, u.z + 4).project(this.camera);
          const sx = ((p.x + 1) / 2) * innerWidth,
            sy = ((1 - p.y) / 2) * innerHeight;
          if (p.z < 1 && sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) hit.add(u.squad);
        }
        if (hit.size || (e.shiftKey && ui.selection.length)) tacticalTutorialInput(this, 'drag_select');
        ui.select([...hit], e.shiftKey);
        if (hit.size) this.audio.playVoice([...hit][0].members[0], [...hit][0].members[0].type.str('SFXEvent_Select'));
        return;
      }
      if (e.target !== el && !dragged) return;
      if (e.target !== el && document.elementFromPoint(down[0], down[1]) !== el) return;
      const cx = down[0],
        cy = down[1];
      if (e.button === 0 && ui.placing) {
        if (dragged && (ui.placeList || []).length > 1) place(cx, cy, e.clientX, e.clientY);
        else place(cx, cy);
      } else if (e.button === 0 && ui.armed === 'beacon') {
        const g = this.groundAt(cx, cy);
        if (g && this.beaconReady()) this.command({ c: 'beacon', x: g.x, y: g.y, z: g.z || 0 });
        ui.armed = null;
      } else if (e.button === 0 && ui.armed === 'bombing') {
        ui.bombAt(this.groundAt(cx, cy));
      } else if (e.button === 0 && ui.armed === 'orbital') {
        ui.orbitalAt(this.groundAt(cx, cy));
      } else if (e.button === 0 && ui.aiming) {
        ui.aimAt(this.unitAt(cx, cy), this.groundAt(cx, cy));
      } else if (e.button === 0 && ui.armed === 'waypoint') {
        send(cx, cy, ui.armed);
        this.hudTimer = 0;
      } else if (e.button === 0 && ui.armed) {
        if (ui.armed !== 'guard') ui.armed = null;
        this.hudTimer = 0;
      } else if (e.button === 0) {
        let u = this.unitAt(cx, cy);
        const g = this.groundAt(cx, cy),
          built = u && u.padSite && u.padSite.mdu === u ? u.padSite.structure : null;
        if (built && !built.dead) u = built;
        const pad = !u && g ? ui.padAt(g.x, g.y) : null;
        if (u && !u.dead && !u.squad.craft) {
          const now = performance.now(),
            twice = this.lastPick && now - this.lastPick.t < 400 && this.lastPick.type === u.squad.type && u.side === this.me && !u.structure;
          this.lastPick = { t: now, type: u.squad.type };
          if (twice) {
            ui.select(
              this.ownSquads(q => q.type === u.squad.type && this.onScreen(q)),
              e.shiftKey
            );
            this.audio.playVoice(u, u.type.str('SFXEvent_Select'));
          } else if (u.side === this.me || (u.structure && w.ally(u.side, this.me))) {
            ui.select([u.squad], e.shiftKey && ui.mine().length === ui.selection.length);
            this.audio.playVoice(u, u.type.str('SFXEvent_Select'));
          } else if (u.side < 0 || w.ally(u.side, this.me)) ui.select([u.squad]);
        } else if (pad) ui.select([pad]);
        else if (!e.shiftKey) ui.select([]);
      } else if (e.button === 2) {
        if (!ui.placing && !ui.aiming && ARMED_ORDERS.has(ui.armed)) {
          send(cx, cy, ui.armed);
          if (ui.armed !== 'attackmove') ui.armed = null;
          this.hudTimer = 0;
        } else if (ui.placing || ui.armed) {
          ui.placing = ui.armed = ui.aiming = null;
          this.hudTimer = 0;
        } else if (dragged && this.moveDragOn && this.moveAt) {
          const A = this.moveAt;
          this.command({
            c: 'formmove',
            p: A.squads.map((q, i) => [q.id, A.pts[i].x, A.pts[i].y]),
            h: A.facing,
            mode: e.ctrlKey ? 'attackmove' : ''
          });
          for (const p of A.pts) (this.pings ||= []).push({ x: p.x, y: p.y, t: 0, color: e.ctrlKey ? '#ffb347' : '#6be675' });
          this.audio.playVoice(A.squads[0].members[0], A.squads[0].members[0]?.type.str('SFXEvent_Move'));
        } else {
          const on = this.unitAt(cx, cy),
            g = this.groundAt(cx, cy);
          if (on && ui.canLeave(on)) {
            if (w.canExit(on)) ui.leave(on);
            else this.audio.play('GUI_Bad_Sound');
          } else if (on && w.ally(on.side, this.me) && on.slots && ui.movers().length) ui.enter(on);
          else send(cx, cy, '', rightTwice.hit(e.clientX, e.clientY));
        }
      }
    });
  }

  ownSquads(keep = () => true) {
    return this.world.squads.filter(
      q =>
        q.side === this.me &&
        q.members.length &&
        !q.structure &&
        !q.native &&
        !q.craft &&
        q.selectable !== false &&
        !q.members[0].inside &&
        keep(q)
    );
  }

  onScreen(q) {
    const pr = (this.proj ||= new THREE.Vector3());
    return q.members.some(m => {
      pr.set(m.x, m.y, m.z + 4).project(this.camera);
      return pr.z < 1 && Math.abs(pr.x) <= 1 && Math.abs(pr.y) <= 1;
    });
  }

  groundAt(sx, sy) {
    const ray = this.ray || (this.ray = new THREE.Raycaster());
    ray.setFromCamera(new THREE.Vector2((sx / innerWidth) * 2 - 1, -(sy / innerHeight) * 2 + 1), this.camera);
    const o = ray.ray.origin,
      d = ray.ray.direction;
    let prev = 0;
    for (let t = 10; t < 12000; t += 8) {
      const x = o.x + d.x * t,
        y = o.y + d.y * t,
        z = o.z + d.z * t;
      if (z <= heightAt(this.terrain, x, y)) {
        const m = (prev + t) / 2;
        return { x: o.x + d.x * m, y: o.y + d.y * m };
      }
      prev = t;
    }
    return null;
  }

  // How far the screen point is from a unit standing on the ground, in its own half widths (under 1 is on it):
  // the distance to the segment from its feet to its head as the camera sees it. Infinity when off screen.
  standHit(u, sx, sy) {
    const p = this.proj || (this.proj = new THREE.Vector3()),
      W = innerWidth,
      H = innerHeight;
    p.set(u.x, u.y, u.z).project(this.camera);
    if (p.z >= 1) return Infinity;
    const x0 = ((p.x + 1) / 2) * W,
      y0 = ((1 - p.y) / 2) * H;
    const tall = Math.max(8, (u.aimZ || 6) * 2.1);
    p.set(u.x, u.y, u.z + tall).project(this.camera);
    if (p.z >= 1) return Infinity;
    const x1 = ((p.x + 1) / 2) * W,
      y1 = ((1 - p.y) / 2) * H;
    if (
      (x0 < -W / 4 && x1 < -W / 4) ||
      (x0 > W * 1.25 && x1 > W * 1.25) ||
      (y0 < -H / 4 && y1 < -H / 4) ||
      (y0 > H * 1.25 && y1 > H * 1.25)
    )
      return Infinity;
    const len = Math.hypot(x1 - x0, y1 - y0) || 1,
      ppu = len / tall;
    const t = Math.max(0, Math.min(1, ((sx - x0) * (x1 - x0) + (sy - y0) * (y1 - y0)) / (len * len)));
    const d = Math.hypot(sx - (x0 + (x1 - x0) * t), sy - (y0 + (y1 - y0) * t));
    const half = Math.max(u.structure ? 30 : 12, (u.structure ? u.hitRadius : u.body || u.hitRadius || 6) * ppu * 1.15);
    return d / half;
  }

  // Whether the screen point is still on a member of this squad: its hero icon, or the member itself.
  squadUnder(squad, sx, sy) {
    if (!squad || squad.dead) return false;
    for (const h of this.iconHits || []) if (h.u?.squad === squad && Math.abs(sx - h.x) <= h.r && Math.abs(sy - h.y) <= h.r) return true;
    for (const u of squad.members || [])
      if (!u.dead && u.seen !== false && !u.inside && !u.scriptHidden && !u.structure && this.standHit(u, sx, sy) < 1) return true;
    return false;
  }

  unitAt(sx, sy) {
    for (const h of this.iconHits || []) if (Math.abs(sx - h.x) <= h.r && Math.abs(sy - h.y) <= h.r) return h.u;
    const p = this.proj || (this.proj = new THREE.Vector3()),
      W = innerWidth,
      H = innerHeight;
    let best = null,
      bd = 1;
    // what a script has hidden is not under the mouse either: the senator of Bothawui's mission, out of sight until his
    // palace falls
    const isShown = u => u.seen !== false && !u.inside && !u.dead && !u.scriptHidden;
    const boxedBuilding = u => (u.structure || isStanding(u.type)) && u.inst && u.inst.box && !u.inst.box.isEmpty() && u.holder;
    for (const u of this.world.units) {
      if (!isShown(u) || (u.untargetable && u.squad.selectable === false)) continue;
      if (boxedBuilding(u)) continue;
      const score = this.standHit(u, sx, sy);
      if (score < bd) {
        bd = score;
        best = u;
      }
    }
    let boxed = null,
      area = Infinity;
    for (const u of this.world.units) {
      if (u.untargetable && u.squad.selectable === false) continue;
      if (!isShown(u) || u.structure || boxedBuilding(u) || !u.inView || !u.inst || !u.inst.box || u.inst.box.isEmpty()) continue;
      const b = u.inst.box,
        m = u.holder.matrixWorld;
      let x0 = Infinity,
        x1 = -Infinity,
        y0 = Infinity,
        y1 = -Infinity,
        behind = false;
      for (let i = 0; i < 8; i++) {
        p.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z)
          .applyMatrix4(m)
          .project(this.camera);
        if (p.z >= 1) {
          behind = true;
          break;
        }
        const x = ((p.x + 1) / 2) * W,
          y = ((1 - p.y) / 2) * H;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
      if (behind) continue;
      const gx = (x1 - x0) * 0.08,
        gy = (y1 - y0) * 0.08;
      if (sx < x0 + gx || sx > x1 - gx || sy < y0 + gy || sy > y1 - gy) continue;
      const ar = (x1 - x0) * (y1 - y0);
      if (ar < area) {
        area = ar;
        boxed = u;
      }
    }
    if (boxed && (!best || best.structure || bd > 0.6 || boxed === best)) return boxed;
    if (best) return best;
    const ray = (this.pickRay ||= new THREE.Raycaster()),
      inv = (this.pickInv ||= new THREE.Matrix4()),
      hit = (this.pickHit ||= new THREE.Vector3());
    ray.setFromCamera({ x: (sx / W) * 2 - 1, y: 1 - (sy / H) * 2 }, this.camera);
    const r0 = ray.ray.clone();
    let near = null,
      nd = Infinity;
    for (const u of this.world.units) {
      if (!isShown(u) || !boxedBuilding(u)) continue;
      let d;
      if (this.world.meshOf(u)) d = this.distanceAlong(r0, u);
      else {
        inv.copy(u.holder.matrixWorld).invert();
        const r = ray.ray.copy(r0).applyMatrix4(inv);
        d = r.intersectBox(u.inst.box, hit) ? hit.applyMatrix4(u.holder.matrixWorld).distanceTo(r0.origin) : Infinity;
      }
      if (d < nd) {
        nd = d;
        near = u;
      }
    }
    ray.ray.copy(r0);
    if (near) return this.ui?.padBefore(near, sx, sy) ? null : near;
    const g = this.groundAt(sx, sy);
    if (g)
      for (const u of this.world.units)
        if (u.structure && isShown(u) && !boxedBuilding(u) && Math.hypot(u.x - g.x, u.y - g.y) < u.hitRadius * 2.2)
          return u;
    return best;
  }

  // How far along a line a building's collision shape is met, Infinity when the line misses it. As in the original game
  // the pointer is on a building only where it is on the building itself: the box around one can hold a good deal of
  // open ground.
  distanceAlong({ origin, direction }, u) {
    const size = u.inst.box.getSize((this.pickSize ||= new THREE.Vector3())).length() * u.holder.scale.x,
      reach = Math.hypot(u.x - origin.x, u.y - origin.y, u.z - origin.z) + size,
      share = this.world.meshStrike(
        u,
        origin.x,
        origin.y,
        origin.z,
        origin.x + direction.x * reach,
        origin.y + direction.y * reach,
        origin.z + direction.z * reach
      );
    return share >= 0 ? share * reach : Infinity;
  }

  // Whether an attack order can be given on this unit: an enemy's, and one that shots can hit. Neutral people and
  // houses are not.
  canAttack(u) {
    return !!u && !u.dead && this.world.enemy({ side: this.me }, u) && u.type.bool('Collidable_By_Projectile_Living');
  }

  // Battlefront replaces skirmish mining and unit production with income and
  // respawns, so the usual upgrade goals can stay inactive for the whole match.
  // A player's side researches by itself too, or its bigger vehicles would never come.
  researchBattlefrontTech(side) {
    const world = this.world,
      buildings = world.units.filter(unit => unit.structure && !unit.dead && world.ally(unit.side, side)),
      advancesTech = type => isUpgrade(type) && type.bool('Tactical_Build_Increments_Tech_Level');
    if (world.teamSides(side).some(ally => world.queues[ally].upgrades.some(item => advancesTech(item.type)))) return;
    for (const building of buildings) {
      for (const type of world.productionOptions(building.type, side)) {
        if (advancesTech(type) && !world.owned[side].has(type.name) && !world.buy(building, type, side)) return;
      }
    }
  }

  stepBattlefrontTech(dt) {
    const world = this.world;
    if (!this.shooter || world.campaign || world.aiSuspended || this.setup.benchmark || (this.techTimer = (this.techTimer ?? TECH_CHECK) - dt) > 0) return;
    this.techTimer = TECH_CHECK;
    for (let side = 0; side < this.players.length; side++)
      if (!world.beaten.has(this.teams[side]) && !this.ai[side].disabled && !this.editor?.commanderIdle(side)) this.researchBattlefrontTech(side);
  }

  think(side, army = true) {
    const w = this.world,
      ai = this.ai[side],
      faction = this.factions[side];
    const mine = w.units.filter(u => u.structure && w.ally(u.side, side) && !u.dead);
    const going = w.sites.some(s => s.building && s.building.side === side);
    const brain = this.brains[side] || null;
    const mind = brain ? new Mind(brain, w, side, { difficulty: this.players[side].difficulty || 'Normal' }) : null;
    // In the shooter soldiers take the posts: the side's AI does not build on them.
    if (!going && mind && !ai.led && !this.shooter) {
      let best = null;
      for (const s of w.sites)
        for (const uc of w.siteOptions(s, side)) {
          const d = mind.desire(buildGoal(uc), target.site(s, s.base ? s.pad : s.point && s.point.type));
          if (d > 0 && (!best || d > best.d)) best = { d, s, uc };
        }
      const cs = best && this.scripts && !this.scripts.off ? this.scripts.commanders[side] : null;
      if (cs && !cs.mind) cs.look(mind, []);
      if (cs && cs.plan(buildGoal(best.uc), this.scripts.view.site(best.s))) {
      } else if (best && w.credits[side] >= costOf(best.uc)) w.startSite(best.s, best.uc, side);
      ai.building = best ? [best.uc.name, +best.d.toFixed(1)] : null;
    }
    const wants = mind
      ? {
          units: Math.max(
            mind.desire('Tactical_Multiplayer_Build_Land_Units_Generic'),
            mind.desire('Tactical_Multiplayer_Build_Infantry_Emergency'),
            mind.desire('Burn_Units_Land')
          ),
          tech: mind.desire('Tech_Upgrade_Emergency'),
          upgrades: Math.max(mind.desire('Purchase_Land_Upgrades_Generic'), mind.desire('Purchase_Early_Land_Upgrades'))
        }
      : { units: 1, tech: 1, upgrades: 1 };
    if (mind && !w.points.some(p => /MINERAL|MINING/i.test(p.type.name))) wants.units = Math.max(wants.units, 1);
    ai.wantsTo = wants;
    let scripted = false;
    const cmdr = mind && this.scripts && !this.scripts.off ? this.scripts.commanders[side] : null;
    if (ai.led) scripted = true;
    else if (cmdr && this.scripts.host.plans.ready) {
      const P = this.scripts.host.plans,
        goals = [
          'Tech_Upgrade_Emergency',
          'Tactical_Multiplayer_Build_Land_Units_Generic',
          'Tactical_Multiplayer_Build_Infantry_Emergency',
          'Purchase_Land_Upgrades_Generic',
          'Purchase_Early_Land_Upgrades'
        ];
      const order = goals
        .map(g => [
          g,
          g === 'Tactical_Multiplayer_Build_Land_Units_Generic'
            ? Math.max(
                mind.desire(g),
                wants.units > 0 && mind.desire(g) <= 0 && mind.desire('Tactical_Multiplayer_Build_Infantry_Emergency') <= 0
                  ? wants.units
                  : 0
              )
            : mind.desire(g)
        ])
        .filter(x => x[1] > 0)
        .sort((a, b) => b[1] - a[1]);
      if (order.length && order.every(([g]) => P.can(g))) {
        if (!cmdr.mind) cmdr.look(mind, []);
        for (const [g] of order) if (!P.count(cmdr, g) && P.canBegin(cmdr, g)) cmdr.plan(g);
        scripted = order.some(([g]) => P.count(cmdr, g) > 0);
      }
    }
    const tech = [...w.owned[side]].filter(n => /TECH/i.test(n) && /LEVEL/i.test(n)).length;
    if (ai.wait && (w.credits[side] >= ai.wait.credits || w.time >= ai.wait.until)) {
      ai.next = w.time + ai.sleep;
      ai.wait = null;
    }
    if (!scripted && !ai.wait && w.time >= (ai.next || 0) && !w.queues[side].units.length) {
      const sold = [];
      for (const u of mine)
        for (const t of w.productionOptions(u.type, side)) if (t.has('Company_Units') || isUpgrade(t)) sold.push([u, t]);
      const pick = (test, most) => {
        let n = Math.floor(simRandom() * (most + 1));
        const can = () => sold.filter(([u, t]) => test(t) && !w.cantBuy(u, t, side));
        for (let list = can(); n > 0 && list.length; n--, list = can()) {
          const [u, t] = list[Math.floor(simRandom() * list.length)];
          w.buy(u, t, side);
        }
      };
      const hero = t => /HERO/i.test(t.tag) || t.list('Company_Units').some(n => /HERO/i.test(db.type(n)?.str('CategoryMask') || ''));
      if (wants.tech > 0) pick(t => isUpgrade(t) && /TECH/i.test(t.name) && /LEVEL/i.test(t.name), 1);
      if (wants.upgrades > 0) pick(t => isUpgrade(t) && !(/TECH/i.test(t.name) && /LEVEL/i.test(t.name)), 1);
      if (wants.units > 0) {
        pick(t => !isUpgrade(t) && hero(t), 1);
        pick(t => !isUpgrade(t) && !hero(t), 3);
      }
      ai.wait = { credits: [2000, 3000, 4000][Math.min(2, tech)], until: w.time + [30, 45, 60][Math.min(2, tech)] };
    }
    const home = w.points.find(p => p.reinforce && p.side >= 0 && w.ally(p.side, side)) || this.shooter?.home(side) || null;
    if (
      home &&
      w.ready[side].length &&
      !ai.led &&
      this.reinforcementsEnabled?.[String(this.factions[side] || '').toUpperCase()] !== false
    ) {
      // in the shooter the field cap holds back soldier companies, but not heroes, so heroes go first
      const t = (this.shooter && w.ready[side].find(k => this.shooter.passesFieldCap(k))) || w.ready[side][0],
        o = w.nearestOpen(home.x + 40 + simRandom() * 80, home.y - 60 + simRandom() * 120);
      if (o && !w.cantReinforce(side, t.name, o.x, o.y)) {
        w.ready[side].splice(w.ready[side].indexOf(t), 1);
        w.reinforce(side, t.name, o.x, o.y, 0);
      }
    }
    for (const q of w.squads)
      if (q.side === side && q.members.length && !q.structure && !q.arriving && !q.native && q.abilities.length && !this.shooter?.playerHeld(q))
        aiAbilities(w, q, mind && mind.b.eq.has('BRIBE_TARGET_SCORE') ? u => mind.fn('BRIBE_TARGET_SCORE', target.unit(u)) : null);
    if (army && !ai.led) commandArmy(this, side);
  }

  stepCommanders(dt) {
    const w = this.world;
    if (this.setup.benchmark && !this.shooter) this.benchOrders(dt);
    this.shooter?.tick(dt);
    this.stepBattlefrontTech(dt);
    this.players.forEach((p, i) => {
      if (this.ai[i].disabled || (p.human && !this.ai[i].playerType && !(this.shooter && i === this.me))) return;
      if (w.aiSuspended || w.beaten.has(this.teams[i]) || this.setup.benchmark) return;
      if (this.editor?.commanderIdle(i)) return;
      const ai = this.ai[i];
      const led = this.goals ? this.goals.tick(i, dt) : false;
      ai.led = led;
      if (ai.armyDue) {
        ai.armyDue = false;
        if (!led) commandArmy(this, i);
      } else if ((ai.timer -= dt) <= 0) {
        ai.timer = 3;
        this.think(i, false);
        ai.armyDue = true;
      }
    });
  }

  dominationCheck(side) {
    const w = this.world,
      relevant = w.points.filter(p => p.type?.bool?.('Control_Point_Domination_Condition_Relevant'));
    const playable = side >= 0 && !!db.faction(this.factions[side])?.bool('Is_Playable');
    if (playable && relevant.length && relevant.every(p => p.side >= 0 && (p.side === side || w.ally(p.side, side))))
      this.domination = { side, left: db.constants.num('Control_Point_Domination_Victory_Time_In_Secs', 30) };
    else this.domination = null;
  }

  // A game mode's script gave the battle to a team.
  modeVictory(team) {
    if (this.over) return;
    this.world.winner = team.id;
    this.end(this.world.winner === this.myTeam);
  }

  // What a script does with a click on its screen. The rest is in modshare.js.
  runModeInput(mode, number, values, player) {
    this.scripts?.host?.modes?.input(mode, number, values, player);
  }
  showModeLine(text, good) {
    this.say(text, good === undefined ? '' : good ? 'good' : 'bad');
  }

  dominationStep(dt) {
    const d = this.domination;
    if (!d || this.over) return;
    const was = d.left;
    d.left -= dt;
    const f = db.faction(this.factions[this.me]),
      whose = d.side === this.me ? ownText('Owned') : this.world.ally(d.side, this.me) ? 'Ally_Owned' : 'Enemy_Owned';
    for (const mark of [60, 30, 15, 5])
      if (was > mark && d.left <= mark && f) this.audio.play(f.str(`SFXEvent_HUD_Reinforcement_Point_${whose}_${String(mark).padStart(2, '0')}_Seconds`));
    if (d.left <= 0) {
      this.domination = null;
      this.world.winner = this.teams[d.side];
      this.end(this.world.winner === this.myTeam);
    }
  }

  stepEnd(dt) {
    const w = this.world;
    const fronts = this.fronts?.link.failed ? null : this.fronts;
    if (fronts?.surface && fronts.freezes && !this.invasionVictory) {
      fronts.close();
      return;
    }
    const pairedBattlefront = !!this.shooter && !!fronts && !fronts.conquest;
    if (pairedBattlefront && w.winner !== undefined) {
      fronts.surfaceWon(w.winner);
      return;
    }
    if (!w.planetary?.surface) tickGarrisons(w).catch(e => console.error('garrison', e));
    if (this.setup.type === 'control') this.dominationStep(dt);
    if (this.invasionVictory && !this.over) {
      this.invasionVictory.left -= dt;
      if (this.invasionVictory.left <= 0 && !this.invasionBook.pending && !w.garrisonBusy && !this.tacticalStory?.disableDepth) {
        this.over = true;
        this.invasionVictory.finish();
        this.invasionVictory = null;
      }
    } else if (this.invasionBook && !this.over) {
      const winner = invasionWinner(w, this.invasionBook, this.setup.campaign);
      // (an Orbital Battlefront holds the surface's decision until the space battle overhead is decided too, see
      // fronts.js: it ends the two together)
      if (winner !== null && !this.shooter?.conquestHolds(winner)) {
        if (!this.orbitalHeld(winner)) {
          w.winner = this.teams[winner];
          this.end(w.winner === this.myTeam);
        }
      } else if (this.shooter && this.teams.includes(w.winner)) {
        // Battlefront decided it (a side out of reinforcements and its last stand over): the defender's base
        // buildings still standing don't keep the battle going.
        if (!this.orbitalHeld(this.teams.indexOf(w.winner))) this.end(w.winner === this.myTeam);
      }
    } else if (this.lock && this.orbitalRTS?.space) {
      if (w.winner !== undefined) this.fronts.surfaceWon(w.winner);
    } else if (this.observer) {
      if (!this.over && w.winner !== undefined) {
        this.spectatorView?.followTeam(w.winner);
        this.spectatorView?.finished(w.winner);
        this.end(true);
      }
    } else if (!this.over && !this.setup.emptyBattle && (w.beaten.has(this.myTeam) || w.winner !== undefined)) {
      if (pairedBattlefront) return;
      if (fronts) fronts.surfaceWon(w.winner);
      else if (this.lock && w.winner === undefined) this.knockedOut();
      else this.end(w.winner === this.myTeam);
    }
  }

  // The battle's own steps for the time that passed, by whichever clock this machine runs it on.
  advanceBattle(real, dt) {
    const w = this.world;
    const surfaceDone = () => !!this.fronts?.surface && this.fronts.freezes && !this.fronts.link.failed;
    if (surfaceDone() && !this.lock && this.netRole !== 'client') {
      if (dt > 0) this.stepEnd(dt);
    } else if (this.lock) this.lockFrame(real);
    else if (this.netRole === 'client') {
      if (dt > 0) this.shooterNet?.clientStep(dt);
    } else if (this.setupPhase) {
      if (dt > 0) stepLandSetup(this, dt);
    } else if (dt > 0 && w.interp) {
      this.acc = Math.min((this.acc || 0) + dt, 0.1 * (this.speed || 1) + LAND_TICK);
      while (this.acc >= LAND_TICK && !this.over && !surfaceDone()) {
        w.update(LAND_TICK);
        this.cinematicTransports?.update();
        if (this.scripts) this.scripts.update(LAND_TICK);
        this.landRetreat?.step(LAND_TICK);
        this.stepCommanders(LAND_TICK);
        this.stepEnd(LAND_TICK);
        this.acc -= LAND_TICK;
        // a skipped cutscene ends on the step that hands control back: the battle goes on at its own speed from there
        if (this.cutsceneSkip) {
          stepCutsceneSkip(this);
          if (!this.cutsceneSkip) this.acc = Math.min(this.acc, LAND_TICK);
        }
      }
    } else if (dt > 0) {
      for (let left = dt; left > 1e-5; left -= 1 / 30) {
        w.update(Math.min(left, 1 / 30));
        this.cinematicTransports?.update();
        if (this.scripts) this.scripts.update(Math.min(left, 1 / 30));
        this.landRetreat?.step(Math.min(left, 1 / 30));
      }
      this.stepCommanders(dt);
      this.stepEnd(dt);
    }
    if (this.netRole === 'host') this.shooterNet?.hostStep();
  }

  // A frame of a battle that is run and not drawn: Battlefront on a dedicated server (server/).
  unseenFrame(real) {
    if (this.modeSuspended) return;
    const w = this.world,
      dt = this.paused || this.over ? 0 : real * this.speed;
    w.look = null;
    this.advanceBattle(real, dt);
    w.poseQueued(w.interp ? dt : 0);
    this.scripts?.host.updateStory(dt);
    this.tacticalStory?.update();
    if (this.deathModels?.length) this.stepDeathModels();
    if ((this.hudTimer -= real) <= 0) {
      this.hudTimer = 0.25;
      this.showEveryUnit();
    }
    this.shooter?.frame(real, this.camera);
  }

  showEveryUnit() {
    const w = this.world;
    for (const u of w.units) {
      u.seen = true;
      const concealed = this.tacticalCinematics?.on && u.cloaked && !w.ally(u.side, this.me);
      u.holder.visible = !concealed && !u.inside && !u.scriptHidden && !u.netHidden;
    }
  }

  frame(now) {
    if (this.modeSuspended) return;
    this.orbitalRTS?.sync();
    // (a call without a usable time counts as no time passed, so the view and timers never take a NaN)
    if (!Number.isFinite(now)) now = this.last ?? performance.now();
    // a battle draws at most the frame cap (the menu backdrop at most MENU_FPS); warm-up and the benchmark are uncapped
    const gate = (this.frameGate ||= new FrameGate(this.setup.benchmark ? 0 : this.setup.attract ? menuFrameCap : frameCap));
    if (!this.warming) {
      gate.cancel();
      if (this.headset?.isOn) this.headset.askFrame(this.frame);
      else if (gate.skip(now)) return gate.later(this.frame, now);
      else requestAnimationFrame(this.frame);
    }
    const raw = this.last === undefined ? 0 : now - this.last,
      real = Math.max(0, Math.min(0.1, raw / 1000));
    this.last = now;
    const w = this.world,
      v = this.view,
      k = this.keys,
      dt = this.warming || this.paused || this.over || this.tacticalMovies?.pausesMode ? 0 : real * this.speed;
    if (!this.menus.open && !this.controlsLocked) {
      const sp = v.dist * 1.1 * real * scrollScale() * fastScrollFactor(k),
        fx = -Math.cos(v.yaw),
        fy = -Math.sin(v.yaw);
      const steer = !!this.direct && this.steerDirect();
      let f = steer ? 0 : (held(k, 'SCROLL_UP') ? 1 : 0) - (held(k, 'SCROLL_DOWN') ? 1 : 0);
      let r = steer ? 0 : (held(k, 'SCROLL_RIGHT') ? 1 : 0) - (held(k, 'SCROLL_LEFT') ? 1 : 0);
      // the cursor pushed against the window edge pans too, the way it does in space and on the galaxy map;
      // the edges count over the HUD as well, since the bottom bar covers the battle canvas there
      const m = this.ui.mouse;
      if (!steer && edgePan() && m.moved && !m.gone && !m.buttons && !this.track?.on && !this.chase?.on && !document.pointerLockElement && document.hasFocus()) {
        const edge = 6;
        if (m.x < edge) r -= 1;
        else if (m.x > innerWidth - edge) r += 1;
        if (m.y < edge) f += 1;
        else if (m.y > innerHeight - edge) f -= 1;
        f = Math.max(-1, Math.min(1, f));
        r = Math.max(-1, Math.min(1, r));
      }
      // a story's SCROLL_LOCK holds the camera still
      if (this.scrollLocked) f = r = 0;
      v.x += (fx * f + fy * r) * sp;
      v.y += (fy * f - fx * r) * sp;
      if (held(k, 'ROTATE_LEFT')) v.yaw -= real * 1.2;
      if (held(k, 'ROTATE_RIGHT')) v.yaw += real * 1.2;
      if (this.viewPitch && !this.track?.on && !this.chase?.on) {
        const t = (held(k, 'TILT_DOWN') ? 1 : 0) - (held(k, 'TILT_UP') ? 1 : 0);
        if (t) v.pitch = this.viewPitch(v.pitch + t * real * 0.9);
      }
      const fq = this.following;
      if (fq && (fq.dead || !fq.members?.length || f || r)) this.following = null;
      else if (fq) {
        v.x = fq.x;
        v.y = fq.y;
      }
    }
    {
      const lo = this.map.playMin || [0, 0],
        hi = this.map.playMax || [(this.terrain.size - 1) * 20, (this.terrain.size - 1) * 20];
      v.x = Math.min(hi[0], Math.max(lo[0], v.x));
      v.y = Math.min(hi[1], Math.max(lo[1], v.y));
    }
    w.look =
      this.warming || this.tacticalCinematics?.on || this.cine?.on || photoMode.isOn
        ? null
        : { x: v.x, y: v.y, r: this.lookReach(v) + (this.chase?.active ? 3000 : 0) };
    if (w.look && !this.noCull) w.look.see = viewTest(this.camera);
    w.lerpOut();
    this.advanceBattle(real, dt);
    if (!w.interp) w.poseQueued();
    if (!this.lock) this.scripts?.host.updateStory(dt);
    this.tacticalMovies?.update(real, !!this.paused || !!this.menus?.open);
    this.movies?.update(real);
    if (this.setupPhase || this.setupLabel) this.updateSetupPrompt();
    this.tacticalStory?.update();
    tacticalIntro(this);
    stepTacticalSpeech(this, real);
    if (this.tutorialFx || this.dualFlash) {
      stepDualFlash(this, real);
      this.tutorialFx?.update(real);
    }
    for (const pt of w.points) if (pt.anim) pt.anim.step(this.paused ? 0 : real * (this.speed || 1));
    for (const p of this.propAnims || []) {
      if (p.grp.visible && p.anim) p.anim.step(this.paused ? 0 : real * (this.speed || 1));
      if (p.proxies?.length) this.stepPropProxies(p);
    }
    if (this.deathModels?.length) this.stepDeathModels();
    if (this.unitProxyFx?.length) this.stepUnitProxyFx(this.paused ? 0 : real * (this.speed || 1));
    if (this.effectModels?.length) this.stepEffectModels(this.paused ? 0 : real * (this.speed || 1));
    this.linkedPresentation?.update(real, !!this.menus?.open);
    this.linkedPresentation?.paint();
    this.modeDisplay?.frame();
    this.pauseShell?.update();
    const fogged = this.setup.fog !== false && !this.reveal && !this.tacticalCinematics?.on;
    if (fogged && this.setupPhase) paintSetupFog(this);
    else if (fogged) this.paintLiveFog(real);
    if ((this.hudTimer -= real) <= 0) {
      this.hudTimer = 0.25;
      this.ui.refresh();
      if (fogged) {
        if (this.setupPhase) {
          for (const unit of w.units)
            unit.seen =
              w.ally(unit.side, this.me) ||
              (!unit.cloaked && (!hidesInFog(unit.type) || setupVisible(this, this.me, unit.x, unit.y))) ||
              knownFromStart(unit.type);
        } else w.updateSight(this.me);
        for (const u of w.units) u.holder.visible = u.seen && !u.inside && !u.scriptHidden && !u.netHidden;
        for (const p of this.props || []) p.grp.visible = !p.scriptHidden;
      } else {
        w.viewSide = undefined;
        this.showEveryUnit();
        for (const prop of this.props || []) prop.grp.visible = !prop.scriptHidden;
        paintFog(this.terrain, null, false);
      }
    }
    {
      // The minimap repaints at the space HUD's 0.15 s cadence, or at once when the camera moves so its view box stays smooth.
      const v = this.view;
      if ((this.radarTimer = (this.radarTimer || 0) - real) <= 0 || v.x !== this.radarX || v.y !== this.radarY || v.dist !== this.radarDist) {
        this.radarTimer = 0.15;
        this.radarX = v.x;
        this.radarY = v.y;
        this.radarDist = v.dist;
        this.ui.drawRadar();
      }
    }
    if (w.interp) {
      w.lerpIn(((this.lock ? this.owed : this.acc) || 0) / LAND_TICK);
      w.poseQueued(dt);
    }
    {
      const fq = this.following,
        lo = this.map.playMin || [0, 0],
        hi = this.map.playMax || [(this.terrain.size - 1) * 20, (this.terrain.size - 1) * 20];
      if (this.track?.on && (!fq || fq.dead || !fq.members?.length)) this.endTrack();
      if (fq && !fq.dead && fq.members?.length) {
        const c = this.track?.on ? this.track.focus(fq) : fq;
        v.x = Math.min(hi[0], Math.max(lo[0], c.x));
        v.y = Math.min(hi[1], Math.max(lo[1], c.y));
      }
      const lead = this.direct?.direct?.lead;
      if (lead && this.chase?.on) this.chase.setPivot(lead.x, lead.y, lead.z);
    }
    const z =
        this.track?.on && this.following
          ? Math.max(heightAt(this.terrain, v.x, v.y), this.track.focus(this.following).z)
          : heightAt(this.terrain, v.x, v.y),
      cam = this.camera;
    if (this.cine && this.cine.on) this.cine.frame(real);
    else {
      this.placeTacticalCamera(cam, z);
      if (this.chase && this.chase.active) this.chase.frame(cam, v.x, v.y, z, (x, y) => heightAt(this.terrain, x, y) + 3);
      if (this.shooter) this.shooter.frame(real, cam);
      if (this.headset?.isOn) this.headset.place(cam);
    }
    if (photoMode.isOn) photoMode.place(cam);
    this.tacticalCinematics?.update(dt);
    stepCutsceneSkip(this);
    this.tacticalCinematics?.paint();
    this.fogFade();
    if (this.setupDrag) previewSetupDrag(this);
    this.drawMarks();
    planetClock.value += dt;
    if (dt > 0 && (this.trailTimer = (this.trailTimer || 0) - real) <= 0) {
      this.trailTimer = 0.1;
      this.decals.trail(w.units, w.look, this.audio, (name, x, y) => w.onFx && w.onFx(name, x, y, heightAt(this.terrain, x, y) + 1));
      this.decals.update();
    }
    {
      const F = this.map.environment && this.map.environment.fog,
        a = w.weather.fog || 0;
      if (this.environmentFogEnabled !== false && F && F.on && F.end > 0) {
        lighting.fogTint.value.setRGB(...F.color);
        // Zoomed out past the map's farthest camera step, the fog moves out with the camera, so the far view
        // looks the way the farthest zoom does instead of fading into a flat sheet.
        const st = this.cam?.steps,
          // (a mode with the eye higher than the map's zoom goes may move the fog out further, see orbitlink.js fogLift)
          s = Math.max(st && !this.cine?.on ? Math.max(1, this.view.dist / st[st.length - 1][0]) : 1, this.fogLift?.() || 1);
        lighting.fogRange.value.set(((1 - a) * F.start + a * (F.end - 0.0001)) * s, F.end * s);
      } else lighting.fogRange.value.set(0, 0);
      // (a mode laying its own weather over the map's, e.g. cloud a craft comes down through, see orbitride.js)
      this.fogOver?.(lighting.fogTint.value, lighting.fogRange.value);
    }
    {
      const L = bombardLightsNow(w, this.view.x, this.view.y),
        base = (this.ambientBase ||= new THREE.Color());
      if (!this.bombardLit) base.copy(lighting.ambient.value);
      if (L) {
        this.bombardLit = true;
        lighting.fillDir2.value.set(...L.dir);
        lighting.fillColor2.value.setRGB(...L.color);
        lighting.ambient.value.setRGB(base.r + 0.4 * L.color[0], base.g + 0.4 * L.color[1], base.b + 0.4 * L.color[2]);
      } else if (this.bombardLit) {
        this.bombardLit = false;
        lighting.fillColor2.value.setRGB(0, 0, 0);
        lighting.ambient.value.copy(base);
      }
    }
    if (dt > 0) this.wildlife.update(dt, w.look);
    this.lightning.update(dt, w, w.tables && w.tables.lightning, cam);
    const wx = w.weather;
    if (wx.emitter && wx.level > 0.01 && !this.wxFx)
      this.wxFx = this.fx.spawn(wx.emitter, f => {
        const c = this.camera,
          d = c.getWorldDirection((this.wxDir ||= new THREE.Vector3()));
        f.x = c.position.x;
        f.y = c.position.y;
        f.z = c.position.z;
        f.dx = d.x;
        f.dy = d.y;
        f.dz = d.z;
        f.rot = 0;
        f.scale = 1;
        f.vx = f.vy = 0;
        f.energy = Math.min(1, w.weather.level);
      });
    else if (this.wxFx && (wx.level <= 0.01 || this.wxFx.dead)) {
      this.wxFx.stop();
      this.wxFx = null;
    }
    const WA = w.tables && w.tables.weatherAudio;
    if (WA && dt > 0 && !this.weatherAudioPaused) {
      const at = list => list.filter(e => e.weather === wx.name && wx.level >= e.from).sort((a, b) => b.from - a.from)[0];
      const loop = at(WA.loops),
        now = at(WA.now);
      this.wxLoop = loop ? loop.event : '';
      if (now && (this.wxNext = (this.wxNext ?? now.lo + Math.random() * (now.hi - now.lo)) - real) <= 0) {
        this.audio.play(now.event);
        this.wxNext = now.lo + Math.random() * (now.hi - now.lo);
      }
    }
    this.weatherLightning(wx.lightning || 0, real);
    this.fx.wind = windDisturbances(w, dt, this.fx.wind || []);
    this.fx.heatOn = !!gfx.heat && !this.shooter;
    this.fx.update(dt);
    const L = this.audio.listener;
    const cineLook = this.tacticalCinematics?.on ? this.tacticalCinematics.evaluate('target') : null;
    if (L && cineLook) {
      L.x = cineLook.x;
      L.y = cineLook.y;
      L.dist = Math.max(100, Math.hypot(cam.position.x - cineLook.x, cam.position.y - cineLook.y, cam.position.z - (cineLook.z || 0)));
      L.cx = cam.position.x;
      L.cy = cam.position.y;
      L.cz = cam.position.z;
    } else if (L) {
      L.x = v.x;
      L.y = v.y;
      L.dist = v.dist;
      L.cx = cam.position.x;
      L.cy = cam.position.y;
      L.cz = cam.position.z;
    }
    this.audio.listenFrom?.(cam);
    if (L && this.shooter) this.shooter.listen(L, cam);
    this.updateMusic();
    if (this.audio.setLoops && (this.loopTimer = (this.loopTimer || 0) - real) <= 0) {
      this.loopTimer = 0.25;
      const ear = cineLook && L ? L : v,
        em = [],
        reach2 = (ear.dist * 1.6 + 200) ** 2;
      if (!this.paused && !this.over)
        for (const u of w.units) {
          if (u.dead || u.inside || u.scriptHidden || u.seen === false || (u.x - ear.x) ** 2 + (u.y - ear.y) ** 2 > reach2) continue;
          if (u.loops === undefined)
            u.loops = [
              u.type.str('SFXEvent_Engine_Idle_Loop') || u.type.str('SFXEvent_Ambient_Loop') || u.type.str('SFXEvent_Powered_Active_Loop'),
              u.type.str('SFXEvent_Engine_Moving_Loop')
            ];
          if (u.holstered) continue;
          const ev = (u.path && u.path.length && u.loops[1]) || u.loops[0];
          if (ev) em.push({ id: u, event: ev, x: u.x, y: u.y });
        }
      if (this.wxLoop && !this.paused && !this.weatherAudioPaused) em.push({ id: 'weather', event: this.wxLoop, x: ear.x, y: ear.y });
      this.audio.setLoops(em);
    }
    if (this.water) this.water.userData.tick(dt);
    this.ground.userData.tick(dt);
    for (const f of this.skyTick) f(dt);
    const R = this.gpuOn ? this.gpu : this.renderer;
    this.refreshSkyAtlas(R);
    refreshModEffects();
    const headset = this.headset?.isOn ? this.headset : null;
    const skip = this.orbitalRTS?.inSpace || (R.isMirror && R.behind());
    R.autoClear = false;
    if ('antialias' in R) R.antialias = gfx.aa !== false;
    const draw = eye => {
      for (const d of this.sky.children) d.position.setFromMatrixPosition(eye.matrixWorld);
      const hold = 'holdResolve' in R,
        held = hold && R.holdResolve;
      const drop = 'discardDepth' in R,
        dropped = drop && R.discardDepth;
      if (hold) R.holdResolve = true;
      if (drop) R.discardDepth = true;
      try {
        drawSky(R, this.sky, eye);
      } finally {
        if (hold) R.holdResolve = held;
        if (drop) R.discardDepth = dropped;
      }
      R.clearDepth();
      if (drop) R.discardDepth = true;
      try {
        R.render(this.scene, eye);
      } finally {
        if (drop) R.discardDepth = dropped;
      }
    };
    if (!skip) this.orbitalRTS?.flight?.pose(false);
    cam.updateMatrixWorld();
    this.sendTextures();
    const B = this.noBatch ? null : (this.batches ||= new LandInstances(this.scene, R, this.camera));
    if (B) {
      B.renderer = R;
      B.poseNow ||= u => w.pose(u, 0);
      B.noGL = R === this.gpu;
      B.noMerge = this.noMerge;
      // (on foot the camera can stand under a single-sided roof)
      B.allSides = !!this.shooter;
      B.bothSides(false);
    }
    if (w.look && w.look.see) {
      cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      w.look.see = viewTest(cam);
    }
    if (B) {
      const loose = (this.looseList ||= []);
      loose.length = 0;
      if (!this.noLoose) {
        for (const p of this.props || []) loose.push(p.grp);
      }
      const cockpit = this.shooter?.ownHandling()?.pit?.v;
      B.collect(w.units, w.look, [this.wildlife ? this.wildlife.list : [], w.points, this.props || []], cam.position, loose, cockpit);
      this.scene.matrixWorldAutoUpdate = false;
    }
    if (!skip) {
      if (!this.shooter) this.extraBolts(cam);
      const didCast = this.castShadows();
      if (this.water) this.water.userData.mirror(R, cam, eye => this.mirrorCards(() => draw(eye)), didCast);
      // (up in an Orbital Battlefront's space battle the player sees the space game's frame: nothing drawn here)
      if (headset) headset.drawEyes(draw);
      else if (!this.shooter?.link?.spaceShown) {
        const own = this.shooter ? this.shooter.postFor(R) : this.extraPost(R),
          fx = photoMode.isOn ? photoMode.effectsFor(own, R, innerWidth, innerHeight) : own;
        if (!fx && 'canvasFlat' in R) R.canvasFlat = false;
        const off = fx ? fx.begin() : false;
        R.clear();
        const entry = this.shooter?.link?.entry;
        const orbitalLight = entry?.spaceLight(this.shooter.ownHandling()?.orbitalLight);
        if (orbitalLight) {
          entry.lightFlight(lighting, orbitalLight);
          try {
            draw(cam);
          } finally {
            entry.restoreLights(lighting);
          }
        } else draw(cam);
        if (off) fx.end(cam);
        if (photoMode.isOn) photoMode.finish();
      }
      if (R === this.gpu) R.endFrame();
      if (this.sameFrame) this.sameFrame(cam);
    }
    if (!skip && !R.isMirror) this.shooter?.link?.cover?.drawn('land', R === this.gpu ? () => onCanvas(() => R.settle()) : null);
    if (photoMode.isOn) photoMode.restore();
    if (B) {
      this.scene.matrixWorldAutoUpdate = true;
      B.restore();
    }
    if (!skip) {
      this.drawBars();
      this.shooter?.ov?.paint();
    }
    w.lerpOut();
    if (R.isMirror) {
      this.skipped = (this.skipped || 0) + raw;
      if (skip) {
        R.skip();
        return;
      }
      R.flush();
      this.shooter?.link?.cover?.drawn('land', () => onCanvas(() => R.idle()));
      if (this.bench) this.bench.tick(this.skipped, performance.now());
      this.skipped = 0;
      return;
    }
    if (this.bench) this.bench.tick(raw, performance.now());
  }

  benchOrders(dt) {
    const w = this.world,
      sides = [this.teams.indexOf(0), this.teams.indexOf(1)],
      all = w.squads,
      n = all.length;
    if (!n) return;
    this.benchOwed = Math.min(n, (this.benchOwed || 0) + n * dt);
    let k = Math.floor(this.benchOwed),
      at = this.benchAt || 0;
    this.benchOwed -= k;
    const batch = [];
    while (k-- > 0) {
      if (at >= n) at = 0;
      batch.push(all[at++]);
    }
    this.benchAt = at;
    const live = q => q.members.length && !q.structure && !q.native && !q.members[0].inside && q.members.some(u => u.speed > 0);
    for (const q of batch) {
      if (!sides.includes(q.side) || !live(q) || q.foe || q.busy || q.entering || q.arriving || q.box?.path?.length) continue;
      if (q.march && q.members.some(u => u.path.length || u.v > 0.5)) continue;
      if (q.members.some(u => u.path.length || u.v > 0.5 || u.target)) continue;
      let best = null,
        bd = Infinity;
      for (const e of w.squads) {
        if (!e.members.length || !sides.includes(e.side) || this.teams[e.side] === this.teams[q.side] || e.members[0].inside) continue;
        const d = Math.hypot(e.x - q.x, e.y - q.y) + (e.structure ? 1e5 : 0);
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
      if (!best) continue;
      const need = Math.max(1, ...q.members.map(u => u.need || 1)),
        o = w.nearestOpen(best.x, best.y, need) || w.nearestOpen(best.x, best.y);
      if (!o || Math.hypot(o.x - q.x, o.y - q.y) < 40) continue;
      w.order(q, o.x, o.y);
      q.march = { x: o.x, y: o.y };
    }
  }

  async startBenchmark(n) {
    if (this.shooter) {
      this.bench = this.benchOverlay(`${n} v ${n} soldiers, shooter`, { shooter: `${n} vs ${n}` });
      return;
    }
    const w = this.world,
      m = this.map,
      lo = m.playMin || [0, 0],
      hi = m.playMax || [(this.terrain.size - 1) * 20, (this.terrain.size - 1) * 20];
    const cx = (lo[0] + hi[0]) / 2,
      cy = (lo[1] + hi[1]) / 2;
    const sides = [this.teams.indexOf(0), this.teams.indexOf(1)];
    const kinds = side => {
      const out = new Set();
      for (const q of w.squads)
        if (q.side >= 0 && this.teams[q.side] === this.teams[side] && q.structure && q.members[0])
          for (const t of buildsFor(q.members[0].type, this.factions[side])) if (t.has('Company_Units') && !/HERO/i.test(t.tag)) out.add(t);
      return [...out].sort((a, b) => (a.name < b.name ? -1 : 1));
    };
    const cols = Math.ceil(Math.sqrt(n)),
      gap = 90,
      all = [];
    await Promise.all(
      sides.map((side, k) => {
        const list = kinds(side),
          dir = k ? 1 : -1;
        if (!list.length || side < 0) return null;
        const jobs = [];
        for (let i = 0; i < n; i++) {
          const row = Math.floor(i / cols),
            col = i % cols;
          const o = w.nearestOpen(cx + dir * (350 + row * gap), cy + (col - (cols - 1) / 2) * gap) || { x: cx + dir * 350, y: cy };
          jobs.push(
            w
              .spawn(list[i % list.length].name, o.x, o.y, dir > 0 ? Math.PI : 0, side)
              .then(q => {
                if (q) all.push([q, -dir]);
              })
              .catch(() => {})
          );
        }
        return Promise.all(jobs);
      })
    );
    for (const [q, dir] of all) {
      const o = w.nearestOpen(cx + dir * 300, q.members[0] ? q.members[0].y : cy) || { x: cx, y: cy };
      w.order(q, o.x, o.y);
      q.march = { x: o.x, y: o.y };
    }
    const v = this.view;
    v.x = cx;
    v.y = cy;
    v.dist = 900;
    this.bench = this.benchOverlay(`${n} v ${n} companies`, { companies: `${n} vs ${n}` });
  }

  async waitForWarmup(job, step) {
    const limit = this.loadSlow ? LOAD_WAIT.after : LOAD_WAIT.first;
    let timer = 0;
    const late = new Promise(resolve => {
      timer = setTimeout(() => resolve(LOAD_LATE), limit);
    });
    const result = await Promise.race([Promise.resolve(job).catch(() => null), late]);
    clearTimeout(timer);
    if (result !== LOAD_LATE) return result;
    this.loadSlow = true;
    const stuck = this.gpuOn ? this.gpu.pendingPipelines() : [];
    console.warn(`land load: ${step} not finished after ${limit} ms, starting anyway`, stuck.length ? stuck : '');
    return null;
  }

  async warmFrames() {
    if (this.preparing) await this.waitForWarmup(Promise.all([...this.preparing]), 'model preparation');
    // Finish the initial material loads before drawing and uploading the first view.
    await this.waitForWarmup(texturesReady(), 'battle textures');
    this.sendTextures(Infinity);
    const v = this.view,
      keep = { x: v.x, y: v.y, dist: v.dist },
      reveal = this.reveal,
      m = this.map;
    const lo = m.playMin || [0, 0],
      hi = m.playMax || [(this.terrain.size - 1) * 20, (this.terrain.size - 1) * 20];
    const next = async () => {
      await new Promise(r => {
        requestAnimationFrame(() => r());
        setTimeout(r, 100);
      });
      if (this.gpuOn) await this.waitForWarmup(this.gpu.settle(), 'graphics pipelines');
    };
    const drawn = this.renderer.isMirror ? () => this.waitForWarmup(this.renderer.idle(), 'render worker') : () => null;
    this.warming = true;
    if (!this.noBatch) (this.batches ||= new LandInstances(this.scene, this.gpuOn ? this.gpu : this.renderer, this.camera)).warm = true;
    this.warmGround();
    const effects = this.warmEffects((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2).catch(e => {
        console.warn('warm effects', e);
        return () => {};
      }),
      putAway = (await this.waitForWarmup(effects, 'effect warm-up')) || (() => effects.then(late => late?.()));
    try {
      v.x = (lo[0] + hi[0]) / 2;
      v.y = (lo[1] + hi[1]) / 2;
      v.dist = Math.max(hi[0] - lo[0], hi[1] - lo[1]) * 0.9;
      this.reveal = true;
      this.hudTimer = 0;
      this.frame(performance.now());
      await drawn();
      await next();
      if (this.batches) {
        this.batches.readyAll();
        this.frame(performance.now());
        await drawn();
        await next();
      }
      Object.assign(v, keep);
      this.reveal = reveal;
      this.hudTimer = 0;
      for (let i = 0; i < 2; i++) {
        this.frame(performance.now());
        await drawn();
        await next();
      }
      if (this.gpuOn || this.renderer.webgpu)
        for (let i = 0; i < 2; i++) {
          this.frame(performance.now());
          await drawn();
          await next();
        }
    } finally {
      this.warming = false;
      Object.assign(v, keep);
      this.reveal = reveal;
      this.hudTimer = 0;
      if (this.batches) this.batches.warm = false;
      putAway();
    }
  }

  warmGround() {
    const w = this.world,
      done = new Set();
    for (const u of w.units) {
      if (u.dead) continue;
      const need = u.need || 1;
      for (const nd of [need, (need & ~3) | 1, u.need || 2]) {
        if (done.has(nd)) continue;
        done.add(nd);
        w.openness(w.rooms(nd), nd & 3);
      }
    }
    const B = this.batches;
    if (B)
      for (const list of [this.props || [], this.wildlife ? this.wildlife.list : [], w.points])
        for (const e of list) {
          const h = e.holder || e.grp;
          if (h) B.reachOf(h);
        }
  }

  async warmEffects(x, y) {
    const w = this.world,
      fx = this.fx,
      L = this.shotLooks;
    if (!fx || !L) return () => {};
    const z = heightAt(this.terrain, x, y) + 30;
    const particle = name => {
      const t = db.type(name);
      return (t ? t.str('Land_Model_Name') || t.str('Space_Model_Name') : name) || '';
    };
    const projs = new Set(),
      effects = new Set(),
      models = new Set(),
      undo = [];
    for (const u of w.units) {
      for (const W of [u.weapon, ...(u.weapons || []), ...(u.guns || [])]) if (W && W.proj) projs.add(W.proj);
      for (const tag of ['Death_Explosions', 'Damage_Hit_Particles', 'Shield_Hit_Particles'])
        for (const name of u.type.list(tag)) effects.add(particle(name));
      if (u.inst)
        for (const [k, g] of u.inst.meshByName)
          if (/_FLASH/.test(k) && !g.visible) {
            g.visible = true;
            undo.push(() => {
              g.visible = false;
            });
          }
    }
    for (const P of projs) {
      for (const k of [
        'Projectile_Object_Creation_Particle',
        'Projectile_Ground_Detonation_Particle',
        'Projectile_Object_Detonation_Particle',
        'Projectile_Object_Armor_Reduced_Detonation_Particle',
        'Projectile_Absorbed_By_Shields_Particle',
        'Projectile_Lifetime_Detonation_Particle'
      ])
        if (P.str(k)) effects.add(particle(P.str(k)));
      const surface = w.tables?.surface.get(P.str('Projectile_Ground_Detonation_SurfaceFX').toUpperCase());
      if (surface) for (const entry of surface.values()) if (entry.particle) effects.add(particle(entry.particle));
      const look = L.lookOf(P);
      if (look.kind === 'model') models.add(look.ready);
    }
    effects.delete('');
    await Promise.all([...effects].map(n => Promise.resolve(loadParticles(n)).catch(() => null)));
    const bursts = [...effects].map(n => fx.burst(n, x, y, z)).filter(Boolean);
    fx.update(LAND_TICK);
    L.warmup = { models: await Promise.all(models), x, y, z };
    const D = this.decals;
    if (D) D.put(x, y, 8, 8, 0, { uv: [0, 0, 0.01, 0.01], strength: 0 }, { born: w.time, seconds: 1, keeps: false });
    this.warmDomes = true;
    return () => {
      for (const h of bursts) h.dead = true;
      L.warmup = null;
      for (const f of undo) f();
      if (D) {
        D.mesh.count = 0;
        D.next = 0;
        D.marks.length = 0;
      }
      this.warmDomes = false;
    };
  }

  sendTextures(budget = 2) {
    const list = this.uploading;
    if (!list || !list.length) return;
    const R = this.renderer,
      props = R.properties;
    while (list.length && budget > 0) {
      const h = list[0],
        todo = h.userData.uploads;
      const t = todo.pop();
      if (this.gpuOn) {
        if (t && t.version > 0 && this.gpu.sent(t)) budget--;
      } else if (t && t.version > 0 && props.get(t).__version !== t.version) {
        R.initTexture(t);
        budget--;
      }
      if (!todo.length) {
        list.shift();
        h.userData.uploads = null;
        h.userData.ready = true;
      }
    }
  }

  benchOverlay(label, result, seconds = 60) {
    return new BenchOverlay({
      label,
      result,
      seconds,
      renderer: this.gpuOn ? this.gpu : this.renderer,
      parent: document.getElementById('hud') || document.body,
      net: this.lock ? () => this.lock.netStats(LAND_TICK) : null,
      ticks: () => (this.paused || this.over ? null : this.world.time / LAND_TICK),
      count: () => ({ units: this.world.units.filter(u => !u.dead && u.side >= 0 && !u.structure).length, shots: this.world.shots.length })
    });
  }

  toggleBenchmark() {
    if (this.setup.benchmark) return;
    if (this.bench) {
      this.bench.dispose();
      this.bench = null;
      return;
    }
    this.bench = this.benchOverlay('live battle', { battle: 'live' }, Infinity);
  }

  async startGPU() {
    gpuEnv.programSources = programSources;
    gpuEnv.lighting = lighting;
    const { GPURenderer } = await import('../gpu/renderer.js');
    const gpu = await GPURenderer.create().catch(e => {
      console.warn('webgpu', e);
      return null;
    });
    if (!gpu) {
      console.warn('webgpu: not available here, drawn with WebGL');
      return;
    }
    gpu.sceneName = this.setup.attract ? 'land menu' : 'land battle';
    this.gpu = gpu;
    this.gpuOn = true;
    gpu.domElement.style.pointerEvents = 'none';
    this.renderer.domElement.after(gpu.domElement);
    gammaOn(gpu.domElement);
    gpu.setPixelRatio(this.renderer.getPixelRatio());
    gpu.setSize(innerWidth, innerHeight);
    // Shrink the unused WebGL canvas backing store while keeping its CSS box for event listeners.
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(1, 1, false);
    if (this.renderer.domElement.style) {
      this.renderer.domElement.style.width = innerWidth + 'px';
      this.renderer.domElement.style.height = innerHeight + 'px';
    }
  }

  async gpuCompare() {
    if (!this.gpu) return null;
    const was = { paused: this.paused, on: this.gpuOn, raf: window.requestAnimationFrame };
    if (was.on) {
      this.renderer.setPixelRatio(this.ratioWas || pixelRatio());
      this.renderer.setSize(innerWidth, innerHeight, false);
    }
    const gl = this.renderer.getContext();
    this.paused = true;
    const W = gl.drawingBufferWidth,
      H = gl.drawingBufferHeight;
    const readGL = () => {
      const px = new Uint8Array(W * H * 4),
        out = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (let y = 0; y < H; y++) out.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
      return { width: W, height: H, data: out };
    };
    const draw = on => {
      this.gpuOn = on;
      if (this.cast) this.cast.frame = 0;
      window.requestAnimationFrame = () => 0;
      try {
        this.frame(this.last);
      } finally {
        window.requestAnimationFrame = was.raf;
      }
    };
    const both = () => {
      let gl = null,
        shot = null;
      this.sameFrame = cam => {
        this.sameFrame = null;
        gl = readGL();
        const G = this.gpu;
        this.gpuOn = true;
        try {
          if (this.cast) this.cast.frame = 0;
          this.castShadows();
          G.autoClear = false;
          G.canvasFlat = false;
          G.antialias = gfx.aa !== false;
          const drawG = eye => {
            for (const d of this.sky.children) d.position.setFromMatrixPosition(eye.matrixWorld);
            const held = G.holdResolve,
              dropped = G.discardDepth;
            G.holdResolve = true;
            G.discardDepth = true;
            try {
              drawSky(G, this.sky, eye);
            } finally {
              G.holdResolve = held;
              G.discardDepth = dropped;
            }
            G.clearDepth();
            G.discardDepth = true;
            try {
              G.render(this.scene, eye);
            } finally {
              G.discardDepth = dropped;
            }
          };
          if (this.water) this.water.userData.mirror(G, cam, eye => this.mirrorCards(() => drawG(eye)));
          G.clear();
          drawG(cam);
          shot = G.readNext();
          G.endFrame();
        } finally {
          this.gpuOn = false;
        }
      };
      draw(false);
      return shot.then(gpu => [gl, gpu]);
    };
    let a, b, c;
    try {
      draw(false);
      draw(false);
      [a, b] = await both();
      draw(false);
      [c] = await both();
    } finally {
      this.paused = was.paused;
      this.gpuOn = was.on;
      this.sameFrame = null;
      if (was.on) {
        this.renderer.setPixelRatio(1);
        this.renderer.setSize(1, 1, false);
      }
    }
    const diff = (p, q) => {
      if (p.width !== q.width || p.height !== q.height) return { size: [p.width, p.height, q.width, q.height] };
      let n = 0,
        max = 0,
        sum = 0;
      const hist = new Array(9).fill(0),
        img = new Uint8ClampedArray(p.data.length);
      for (let i = 0; i < p.data.length; i += 4) {
        const d = Math.max(
          Math.abs(p.data[i] - q.data[i]),
          Math.abs(p.data[i + 1] - q.data[i + 1]),
          Math.abs(p.data[i + 2] - q.data[i + 2])
        );
        img[i + 3] = 255;
        if (!d) continue;
        n++;
        sum += d;
        if (d > max) max = d;
        hist[Math.min(8, Math.ceil(Math.log2(d + 1)))]++;
        img[i] = Math.min(255, 64 + d * 8);
        img[i + 1] = d > 8 ? 0 : 255;
      }
      return { pixels: p.data.length / 4, differ: n, share: n / (p.data.length / 4), max, mean: n ? sum / n : 0, hist, img };
    };
    const ab = diff(a, b),
      ac = diff(a, c);
    window.GPU_COMPARE = { webgl: a, webgpu: b, webglAgain: c, diff: ab, control: ac };
    const brief = d =>
      d.img ? { differ: d.differ, share: +d.share.toFixed(5), max: d.max, mean: +d.mean.toFixed(2), hist: d.hist.join(' ') } : d;
    return { size: [W, H], webglVsWebgpu: brief(ab), webglVsWebgl: brief(ac), unsupported: Object.fromEntries(this.gpu.unsupported) };
  }

  groundGlow() {
    const list = [];
    this.ground?.traverse?.(o => {
      const U = o.material && o.material.uniforms;
      if (U && U.glowAt) list.push(U);
    });
    for (let i = 1; i < list.length; i++) {
      list[i].glowAt.value = list[0].glowAt.value;
      list[i].glowTint.value = list[0].glowTint.value;
    }
    return list[0] || null;
  }

  blastAt(s) {
    const c = s.w && s.w.proj ? categoryOf(s.w.proj) : -1;
    if (c !== CAT.ROCKET && c !== CAT.MPTL_ROCKET && c !== CAT.MISSILE && c !== CAT.GRENADE && c !== CAT.BOMB) return;
    const list = (this.blasts ||= []);
    list.push({ x: s.ax ?? s.x, y: s.ay ?? s.y, z: (s.z ?? heightAt(this.terrain, s.ax ?? s.x, s.ay ?? s.y)) + 6, until: performance.now() + LAND_BOLT.blastTime * 1000 });
    if (list.length > 6) list.shift();
  }

  extraBolts(cam) {
    const w = this.world,
      U = this.groundU === undefined ? (this.groundU = this.groundGlow()) : this.groundU;
    if (!extraFxOn() || !w) {
      if (this.boltsWere) clearBolts(U);
      this.boltsWere = false;
      return;
    }
    this.boltsWere = true;
    const F = (this.boltFeed ||= new BoltFeed(8)),
      fr = (this.boltFrustum ||= new THREE.Frustum()),
      at = (this.boltAt ||= new THREE.Vector3()),
      now = performance.now();
    fr.setFromProjectionMatrix((this.boltPm ||= new THREE.Matrix4()).multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    F.begin(cam.position.x, cam.position.y, cam.position.z);
    if (this.blasts) {
      this.blasts = this.blasts.filter(b => now < b.until);
      for (const b of this.blasts) F.add(b.x, b.y, b.z, LAND_BOLT.blast, 1, 0.7, 0.35, LAND_BOLT.blastPower * ((b.until - now) / (LAND_BOLT.blastTime * 1000)));
    }
    for (const s of w.shots) {
      if (s.done || s.hidden || !s.w || !s.w.proj) continue;
      const z = s.z ?? heightAt(this.terrain, s.x, s.y) + 6;
      if (!fr.containsPoint(at.set(s.x, s.y, z))) continue;
      const t = boltTint(s.w.proj);
      F.add(s.x, s.y, z, LAND_BOLT.radius, t[0], t[1], t[2], LAND_BOLT.power);
    }
    F.end(U);
  }

  // The glow of bright parts and the heat haze over the finished picture, with the grade of Cinematic Lighting on top.
  extraPost(R) {
    const isGraded = extraFxOn();
    if (!isGraded && !gfx.bloom && !gfx.heat) return null;
    if (this.gpuOn && !this.extraGpu) {
      this.extraGpuLoad ||= Promise.all([import('../gpu/programs-space.js'), import('../gpu/programs-lens.js')]).then(
        () => (this.extraGpu = true),
        () => {}
      );
      return null;
    }
    let P = this.extraFx;
    if (!P) {
      P = this.extraFx = new PostFX(R);
      P.heatScene = this.fx.heatScene;
      this.extraCompiled = !R.compileAsync || !!R.isMirror || R === this.gpu;
      if (!this.extraCompiled)
        (async () => {
          for (const m of [P.mBright, P.mBlur, P.mCombine]) {
            P.quad.material = m;
            await Promise.resolve(R.compileAsync(P.quad, P.quadCam, P.quadScene)).catch(() => {});
          }
          this.extraCompiled = true;
        })();
    }
    if (!this.extraCompiled) return null;
    P.r = R;
    if (P.w !== innerWidth || P.h !== innerHeight || P.pr !== R.getPixelRatio()) {
      P.resize(innerWidth, innerHeight);
      P.pr = R.getPixelRatio();
    }
    P.bloom = !!gfx.bloom;
    P.heat = !!gfx.heat;
    useGrade(P, isGraded);
    P.smoothsEdges = isGraded;
    const mapBloom = this.map.environment?.bloom;
    // (the grade has a soft glow of its own on maps that ask for less)
    P.setBloom(isGraded && (mapBloom?.strength ?? 0) < GRADE.bloom ? { strength: GRADE.bloom, cutoff: GRADE.cutoff, size: 0.25 } : mapBloom);
    return P;
  }

  castShadows() {
    this.castOn = !!gfx.shadows;
    if (this.ratioWas !== pixelRatio()) this.fit();
    if (this.cast && this.cast.size !== shadowSize()) {
      this.cast.target.depthTexture.dispose();
      this.cast.target.dispose();
      this.cast = null;
    }
    this.noShadow ||= lighting.shadowMap.value;
    if (!this.castOn) {
      lighting.shadowOn.value = 0;
      lighting.shadowMap.value = this.noShadow;
      return false;
    }
    let S = this.cast;
    if (!S) {
      const size = shadowSize(),
        target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true });
      target.depthOnly = true;
      target.depthTexture = new THREE.DepthTexture(size, size);
      target.depthTexture.type = THREE.UnsignedIntType;
      target.depthTexture.compareFunction = THREE.LessEqualCompare;
      target.depthTexture.magFilter = target.depthTexture.minFilter = THREE.LinearFilter;
      S = this.cast = {
        target,
        camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2),
        frame: 0,
        size,
        bias: new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      };
    }
    const box = this.shooter && !photoMode.isOn ? this.shooter.shadowBox(S.size) : null;
    let didCast = false;
    if (S.frame++ % 2 === 0 || box?.every) {
      didCast = !box?.every;
      const look = this.tacticalCinematics?.on ? this.tacticalCinematics.evaluate('target') : null,
        eye = this.camera.position;
      const v = look ? { x: look.x, y: look.y, dist: Math.hypot(eye.x - look.x, eye.y - look.y, eye.z - (look.z || 0)) } : photoMode.isOn ? photoMode.shadowView() : this.view;
      const R = this.gpuOn ? this.gpu : this.renderer,
        cam = S.camera,
        cx = box ? box.x : v.x,
        cy = box ? box.y : v.y,
        half = box ? box.half : Math.max(350, v.dist * 1.25) * shadowReach(),
        far = box?.far || half * 3,
        dir = box?.dir || lighting.sunDir.value,
        z0 = box && box.z !== undefined ? box.z : heightAt(this.terrain, cx, cy);
      const dz = Math.max(0.3, dir.z),
        k = 1 / Math.hypot(dir.x, dir.y, dz);
      cam.left = cam.bottom = -half;
      cam.right = cam.top = half;
      cam.near = 1;
      cam.far = far * 2;
      cam.position.set(cx + dir.x * k * far, cy + dir.y * k * far, z0 + dz * k * far);
      cam.up.set(0, 0, 1);
      cam.lookAt(cx, cy, z0);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      if (!box) fitShadowToView(this.camera, cam, cx, cy, z0, half);
      lighting.shadowBias.value = shadowBiasFor(cam, S.size);
      this.batches?.bothSides(true);
      this.batches?.onlyCasters(true);
      const hidden = [],
        L = cam.layers,
        swapped = (this.depthSwaps ||= []);
      const twin = o => {
        const m = o.material,
          d = this.noDepthTwin || Array.isArray(m) ? null : depthMaterial(m);
        if (!d) return;
        const st = d.userData,
          kind = o.isInstancedMesh ? 'inst' : 'one';
        if (st[kind] === true) {
          o.material = d;
          swapped.push(o, m);
          return;
        }
        if (st[kind]) return;
        st[kind] = 'making';
        o.material = d;
        let job;
        if (R === this.gpu) {
          const prevTarget = R.getRenderTarget();
          R.setRenderTarget(S.target);
          try {
            job = R.compileAsync(o, cam, shaderScene(this.scene));
          } finally {
            R.setRenderTarget(prevTarget);
          }
        } else {
          job = R.compileAsync(o, cam, shaderScene(this.scene));
        }
        o.material = m;
        Promise.resolve(job).then(
          () => {
            st[kind] = true;
          },
          () => {
            st[kind] = 'failed';
          }
        );
      };
      const writes = o => {
        if (!o.visible) return 0;
        let n = 0;
        if (
          o.isMesh &&
          o.layers.test(L) &&
          (Array.isArray(o.material) ? o.material.some(m => m.depthWrite !== false) : o.material.depthWrite !== false)
        ) {
          n++;
          twin(o);
        }
        for (const c of o.children) n += writes(c);
        return n;
      };
      for (const c of this.scene.children)
        if (c.visible && (!c.userData.casts || !writes(c))) {
          c.visible = false;
          hidden.push(c);
        }
      lighting.shadowOn.value = 0;
      lighting.shadowMap.value = this.noShadow;
      const was = R.getRenderTarget();
      try {
        this.shooter?.shadowPass(true);
        R.setRenderTarget(S.target);
        R.clear();
        R.render(this.scene, cam);
        R.setRenderTarget(was);
      } finally {
        this.shooter?.shadowPass(false);
        this.batches?.bothSides(false);
        this.batches?.onlyCasters(false);
        for (let i = 0; i < swapped.length; i += 2) swapped[i].material = swapped[i + 1];
        swapped.length = 0;
      }
      for (const c of hidden) c.visible = true;
      lighting.shadowMatrix.value.copy(S.bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    }
    lighting.shadowMap.value = S.target.depthTexture;
    lighting.shadowTexel.value = 1 / S.size;
    lighting.shadowOn.value = 1;
    return didCast;
  }

  canRetreat() {
    return !!this.invasionBook && !this.world.planetary?.surface && !this.spectator && !this.over && this.tacticalWinner === undefined;
  }
  retreatClicked() {
    if (!this.canRetreat()) return;
    if (this.lock) {
      this.command({ c: 'retreat' });
      return;
    }
    const retreat = (this.landRetreat ||= this.makeRetreat());
    if (retreat.active?.player === this.me) {
      retreat.cancel();
      return;
    }
    const go = () => retreat.request(this.me);
    if (this.setup.campaign.autoResolve?.allowed) openRetreatDialog({ retreat: go, autoResolve: () => this.autoResolveNow() });
    else go();
  }
  makeRetreat() {
    const w = this.world,
      cb = this.setup.campaign,
      sides = [cb.attacker.side, cb.defender.side],
      game = this;
    const mine = side => w.units.filter(u => !u.dead && u.side === side);
    const evacuationPoint = side =>
      w.points.some(point => point.side >= 0 && w.ally(point.side, side) && point.type?.num('Reinforcement_Enabling_Radius', 0) > 0) ||
      w.units.some(unit => !unit.dead && w.ally(unit.side, side) && unit.type.num('Reinforcement_Enabling_Radius', 0) > 0);
    return new RetreatCoordinator({
      prefix: 'Land',
      campaign: !!this.invasionBook,
      skirmishRules: () => !!cb?.skirmishRules || !!this.skirmishRules,
      principals: cb?.sides || null,
      time: () => w.time,
      generic: name => this.tacticalStory?.generic(name),
      players: () => this.players.map((_, i) => i),
      factionOf: s => this.factions[s],
      teamOf: s => this.teams[s],
      isSide: s => sides.includes(s),
      units: s => mine(s).filter(u => !u.structure),
      everything: mine,
      blocker: side => {
        if (w.planetary && (!w.planetary.canEvacuate(side) || !evacuationPoint(side))) return 3;
        return mine(side).some(unit => hasRetreatPrevention(unit.type)) ? 4 : 0;
      },
      retreatReachable: evacuationPoint,
      keptAnyway: u => !!u.type?.behaviors?.().has('TRANSPORT'),
      blockaded: s => w.planetary?.space ? !w.planetary.canEvacuate(s) : (cb.orbitOwners || []).some(o => String(o).toUpperCase() !== String(this.factions[s]).toUpperCase()),
      isLocal: s => (this.setup.net ? !!this.players[s]?.human : s === this.me),
      begin: state => {
        w.retreatState = state;
        for (const u of state.list) {
          u.retreating = true;
          u.path = [];
          u.target = null;
          if (u.squad) w.stop(u.squad);
        }
      },
      cancelled: state => {
        for (const u of state.list) u.retreating = false;
        w.retreatState = null;
      },
      // Retreating units stay targets and take damage through the countdown, as in the original game; only the
      // flight out takes them off the enemy's target list.
      flightStart: state => {
        for (const u of state.list) {
          u.retreating = true;
          u.retreatFlight = true;
        }
      },
      flightEnd: () => {
        w.retreatState = null;
      },
      remove: (u, lost) => {
        if (lost && !u.structure) {
          w.hurt(u, 1e9, null);
          return;
        }
        u.dead = true;
        u.path = [];
        u.target = null;
        u.died = -1e9;
        if (!lost) u.retreated = true;
        // a structure left behind is gone from its squad and its pad, as a destroyed one is, so the story's
        // DESTROY_ALL and the victory checks stop counting it
        if (u.site?.structure === u) u.site.structure = null;
        if (u.structure) w.unstamp?.(u);
        if (u.squad) u.squad.members = u.squad.members.filter(m => m !== u);
      },
      // A finished retreat clears a story's hold on victory (ENABLE_VICTORY 0) before the other side wins, as the
      // original does and as space battles here do: Fondor holds victory all battle and the Rebels may retreat.
      end: enemy => {
        if (this.tacticalStory) this.tacticalStory.disableDepth = 0;
        // (a side's retreat from the surface decides the surface, see orbitalHeld)
        if (this.orbitalHeld(enemy)) return;
        w.winner = this.teams[enemy];
        this.end(w.winner === this.myTeam);
      },
      play: (sfx, s) => {
        if (s === this.me && sfx) game.audio.play(sfx);
      },
      show: showRetreatLine
    });
  }
  // Settles the battle by auto resolve for `side` (the one who asked). Returns false when it was refused.
  autoResolveNow(side = this.me) {
    const w = this.world,
      cb = this.setup.campaign;
    if (!this.canRetreat()) return false;
    const retreat = (this.landRetreat ||= this.makeRetreat()),
      code = retreat.canRetreat(side);
    if (code) {
      const sfx = retreat.refusal(side, code);
      if (sfx && side === this.me) this.audio.play(sfx);
      return false;
    }
    if (this.paused) this.togglePause();
    const book = this.invasionBook,
      sides = [cb.attacker.side, cb.defender.side],
      shooter = this.shooter?.conquest?.ready ? this.shooter : null,
      waiting = (book?.waiting || []).filter(record => !w.planetary?.cutOff(record.side)),
      rosters = shooter ? landConquestRosters(shooter, sides, waiting) : landRosters(w, this.factions, sides, waiting),
      { winner, doomed } = resolveTactical(rosters, cb, { space: false });
    const lose = e => {
      if (e.pool) {
        if (!e.dead) loseLandPool(shooter, e.pool);
        e.dead = true;
      } else if (e.waiting) {
        e.dead = true;
        if (e.vehicle) {
          const members = e.waiting.vehicles;
          const index = members.indexOf(e.vehicle);
          if (index >= 0) members.splice(index, 1);
          if (members.length) return;
        }
        const at = book.waiting.indexOf(e.waiting),
          ready = w.ready[e.waiting.side],
          t = ready ? ready.indexOf(e.waiting.type) : -1;
        if (at >= 0) book.waiting.splice(at, 1);
        if (t >= 0) ready.splice(t, 1);
      } else if (!e.dead) w.hurt(e, 1e9, null);
    };
    for (const e of doomed) lose(e);
    const lost = sides[1 - winner];
    if (retreat.canRetreat(lost) !== 0) for (const c of rosters[1 - winner]) lose(c.entity);
    if (this.orbitalHeld(sides[winner])) return true;
    w.winner = this.teams[sides[winner]];
    this.end(w.winner === this.myTeam);
    return true;
  }

  storyTacticalVictory(owner, suppress) {
    const side = this.factions.findIndex(f => f.toUpperCase() === String(owner).toUpperCase());
    if (side < 0) return false;
    this.tacticalStory.disableDepth = 0;
    if (this.tacticalWinner !== undefined) return true;
    if (this.setup.orbital && this.orbitalHeld(side)) return true;
    this.world.winner = this.teams[side];
    this.end(this.world.winner === this.myTeam, { frames: suppress ? 30 : 210, suppress });
    return true;
  }

  async playPropAnimation(prop, kind, loop, index = 0) {
    const P = prop.prop;
    if (!P) return;
    const ask = (P.asked = (P.asked || 0) + 1);
    const load = n =>
      Promise.resolve()
        .then(() => loadALA(n))
        .catch(() => null);
    const a = (await load(animName(P.file, kind, index))) || (index ? await load(animName(P.file, kind, 0)) : null);
    if (!a || ask !== P.asked) return;
    if (!P.entry) {
      P.entry = this.propEntry(P.grp, P.inst, null);
      (this.propAnims ||= []).push(P.entry);
      P.grp.traverse(x => {
        if (x !== P.grp) x.matrixAutoUpdate = true;
      });
      P.grp.matrixWorldAutoUpdate = true;
    }
    P.entry.anim = new AnimState(P.inst, a, { loop: !!loop });
  }

  // The meshes of a particle object (the bribe's spinning credit sign, w_bribery_credit): the engine places the object
  // with its model, idle animation and Scale_Factor and removes it after Particle_Lifetime_Frames. Its emitters, if
  // any, play through the particle manager; an effect with no meshes stops here.
  async effectModel(t, file, x, y, z) {
    if (this.setup.headless || globalThis.headlessHost || !this.scene) return;
    const kinds = (this.effectMeshes ||= new Map()),
      key = file.toUpperCase();
    if (kinds.get(key) === false) return;
    const w = this.world,
      until = w.time + t.num('Particle_Lifetime_Frames', 0) * LAND_TICK;
    const inst = await loadModel(file).catch(() => null);
    const drawable = !!inst && (inst.meshByName.size > 0 || inst.proxies.length > 0);
    kinds.set(key, drawable);
    if (!drawable || this.disposed || w.time >= until) return;
    const grp = new THREE.Group();
    grp.add(inst.root);
    grp.position.set(x, y, z);
    grp.scale.setScalar(t.num('Scale_Factor', 1));
    grp.visible = !w.viewFogged(x, y);
    this.scene.add(grp);
    const idle = beh(t).has('IDLE') ? await Promise.resolve(loadALA(animName(file, 'IDLE'))).catch(() => null) : null;
    const entry = this.propEntry(grp, inst, idle ? new AnimState(inst, idle, { loop: true }) : null);
    (this.effectModels ||= []).push({ ...entry, until });
  }
  stepEffectModels(dt) {
    const w = this.world;
    this.effectModels = this.effectModels.filter(e => {
      if (w.time >= e.until || this.disposed) {
        this.scene.remove(e.grp);
        for (const proxy of e.proxies) proxy.sys?.release();
        return false;
      }
      e.anim?.step(dt);
      if (e.proxies.length) this.stepPropProxies(e);
      return true;
    });
  }

  trackDeathModel(unit, replacement) {
    if (!this.fx || this.disposed) return;
    // On the living model only the attachments switched by the death clip belong to the collapse.
    const switched = new Set(unit.anim?.bound.filter(binding => binding.t.vis).map(binding => binding.bone));
    // Without a clip to switch them on, and without an explosion of its type, the wreck burns with all of its own emitters.
    const silent = !replacement && !unit.anim && !unit.ragdoll && !unit.type.list('Death_Explosions').length;
    const belongs = proxy => {
      if (replacement) return true;
      if (silent) return DEATH_EMITTER.test(proxy.name);
      for (let bone = proxy.bone; bone && bone !== unit.inst.root; bone = bone.parent)
        if (switched.has(bone)) return true;
      return false;
    };
    const entry = this.propEntry(unit.holder, unit.inst, null, belongs);
    if (!entry.proxies.length) return;
    if (silent) for (const proxy of entry.proxies) proxy.bone.visible = true;
    (this.deathModels ||= []).push({ ...entry, unit });
    this.stepPropProxies(entry);
  }

  stepDeathModels() {
    let count = 0;
    for (const entry of this.deathModels) {
      if (entry.unit.gone || this.disposed) {
        for (const proxy of entry.proxies) proxy.sys?.release();
        continue;
      }
      this.stepPropProxies(entry);
      if (entry.unit.anim || entry.proxies.some(proxy => proxy.pending || (proxy.sys && !proxy.sys.gone)))
        this.deathModels[count++] = entry;
    }
    this.deathModels.length = count;
  }

  propEntry(grp, inst, anim, include = null) {
    const proxies = (inst.proxies || [])
      .filter(p => !/engine/i.test(p.name))
      .filter(proxy => !proxy.hidden && !/_ALT\d+$/i.test(proxy.name) && (!include || include(proxy)))
      .map(proxy => ({ name: proxy.name, bone: proxy.bone, on: false, sys: null, pending: false }));
    for (const p of proxies) this.fx?.state(p.name);
    return { grp, inst, anim, proxies };
  }
  // Runs a particle proxy of a unit's own model (such as a flame thrower emitter on a hand bone) while the
  // ability that asked for it is running, then stops its emission so the last particles burn out. A system keeps
  // the orientation it was made with, so when the bone turns further than PROXY_FX_REAIM_COS allows (the unit
  // turns or the animation moves the arm) a fresh system takes over and the old particles burn out.
  stepUnitProxyFx(dt) {
    this.unitProxyFx = this.unitProxyFx.filter(entry => {
      const unit = entry.unit;
      if (!entry.running()) {
        entry.sys?.release();
        return false;
      }
      if (!unit.inst || !unit.holder) return true;
      const proxy = unit.inst.proxies?.find(p => p.name.toUpperCase() === entry.name);
      if (!proxy) return false;
      entry.wait -= dt;
      const posing = unit.animKind === '~cast' && unit.anim ? unit.anim.time < PROXY_FX_BLEND_SECONDS : entry.wait > 0;
      if (posing || this.fx.state(proxy.name) !== 'ready') return true;
      const bone = proxy.bone;
      bone.updateWorldMatrix(true, false);
      const basis = basisOf(bone.matrixWorld.elements);
      if (entry.sys && !entry.sys.dead && proxyAxisCos(basis, entry.basis) >= PROXY_FX_REAIM_COS) return true;
      if (!entry.sys && this.fx.systems.length >= 300) return true;
      entry.sys?.release();
      entry.basis = basis;
      const at = new THREE.Vector3();
      entry.sys = this.fx.spawn(
        proxy.name,
        f => {
          bone.getWorldPosition(at);
          f.x = at.x;
          f.y = at.y;
          f.z = at.z;
          f.rot = 0;
          f.scale = 1;
          f.vx = f.vy = 0;
          return unit.holder.visible !== false;
        },
        { scale: unit.holder.scale.x, basis }
      );
      return true;
    });
  }

  stepPropProxies(entry) {
    for (const proxy of entry.proxies) {
      let visible = entry.grp.visible;
      for (let bone = proxy.bone; visible && bone && bone !== entry.inst.root; bone = bone.parent)
        if (!bone.visible) visible = false;
      if (!entry.grp.visible) proxy.pending = false;
      if ((visible || proxy.pending) && !proxy.on) {
        const bone = proxy.bone;
        const position = new THREE.Vector3();
        bone.updateWorldMatrix(true, false);
        proxy.sys = this.fx.spawn(
          proxy.name,
          frame => {
            bone.getWorldPosition(position);
            frame.x = position.x;
            frame.y = position.y;
            frame.z = position.z;
          },
          { scale: entry.grp.scale.x, basis: basisOf(bone.matrixWorld.elements) }
        );
        proxy.pending = !proxy.sys && this.fx.state(proxy.name) === 'loading';
        if (proxy.pending) continue;
        // A short flash may have ended while its file loaded. Give it one update before release.
        proxy.on = true;
      } else if (!visible && proxy.on) {
        proxy.sys?.release();
        proxy.sys = null;
        proxy.on = false;
      }
    }
  }

  knockedOut() {
    if (this.watching) return;
    this.watching = true;
    this.spectator = true;
    this.reveal = true;
    this.hudTimer = 0;
    this.say('You are out of the battle. You are watching the rest of it with full vision.', 'bad');
  }

  end(won, { frames = 210, suppress = false } = {}) {
    if (this.tacticalWinner !== undefined || this.tacticalStory?.disableDepth) return;
    if (!won && this.useRetry) {
      if (this.retryPending) return;
      this.retryPending = true;
      if (!suppress) this.showEndNotice(db.t('TEXT_LOSE_TACTICAL'), false);
      const f = db.faction(this.factions[this.me]);
      if (!suppress) this.audio.play(f.str('SFXEvent_HUD_Lost_Land_Battle'));
      setTimeout(
        () => {
          this.victoryNotice?.remove();
          openRetryDialog(this);
        },
        (frames / 30) * 1000
      );
      return;
    }
    this.tacticalWinner = this.teams.includes(this.world.winner)
      ? this.world.winner
      : won
        ? this.myTeam
        : this.teams.find(t => t !== this.myTeam);
    const winner = this.players.find(p => p.team === this.tacticalWinner);
    if (winner) {
      const faction = this.factions[this.players.indexOf(winner)];
      this.tacticalStory?.signal('STORY_VICTORY', faction);
      reportLinkedVictory(this, faction);
    }
    this.over = !this.invasionBook;
    this.reportView?.finished(this.tacticalWinner);
    const ownEnd = !!this.shooter;
    if (!suppress && !ownEnd)
      this.showEndNotice(
        this.fronts?.title || (this.observer
          ? this.spectatorView?.winnerTitle(this.tacticalWinner) || ownText('Battle over')
          : db.t(won ? 'TEXT_WIN_TACTICAL' : 'TEXT_LOSE_TACTICAL')),
        won || this.observer
      );
    const f = db.faction(this.factions[this.me]);
    if (!suppress) this.audio.play(f.str(won ? 'SFXEvent_HUD_Won_Land_Battle' : 'SFXEvent_HUD_Lost_Land_Battle'));
    const ev = db.music.get(f.str(won ? 'Music_Event_Tactical_Win' : 'Music_Event_Tactical_Lose').toUpperCase());
    if (ev && this.audio.setPlaylist) this.audio.setPlaylist(ev.list('Files'), true, true);
    if (this.scripts) this.scripts.view.onEvent('gameover', {});
    const finish = () => {
      if (this.invasionBook && this.remoteBattle) this.campaignOutcome = {};
      else if (this.invasionBook)
        this.campaignOutcome = landInvasionResult(
          this.world,
          this.invasionBook,
          this.setup.campaign,
          // (an Orbital Battlefront's surface winner is its own, not the player's, see fronts.js)
          this.landWinner ?? (won ? this.me : this.players.findIndex(p => p.team !== this.myTeam))
        );
      if (this.campaignOutcome && this.world.tacticalSessions) this.campaignOutcome.credits = this.tacticalCredits();
      if (this.campaignOutcome) this.campaignOutcome.globalValues = plainGlobalValues(this.scripts?.host?.values);
      if (this.campaignOutcome) this.campaignOutcome.cheats = battleCheatResult(this.world, landOwners(this.factions));
      if (this.campaignOutcome && this.world.powerOverrides) this.campaignOutcome.powers = this.world.powerOverrides;
      if (this.campaignOutcome && this.tacticalStory?.galaxyRewards?.length) this.campaignOutcome.galaxyRewards = this.tacticalStory.galaxyRewards.slice();
      if (this.campaignOutcome && this.world.builtUpgrades?.length) this.campaignOutcome.upgradesBuilt = this.world.builtUpgrades.slice();
      if (this.campaignOutcome && this.shooter) this.shooter.conquestOutcome(this.campaignOutcome);
      if (this.campaignOutcome && this.fronts && !this.remoteBattle) this.campaignOutcome = this.fronts.combine(this.campaignOutcome);
      if (ownEnd) {
        this.over = true;
        if (this.netRole === 'host' && this.campaignOutcome && mpBattleParent())
          setTimeout(() => {
            if (!this.returned) this.returnToGalaxy();
          }, 15000);
        return;
      }
      showSummary(this, won, this.myTeam).then(shown => {
        if (shown) this.victoryNotice?.remove();
      });
    };
    if (this.invasionBook) this.invasionVictory = { left: frames / 30, finish };
    else setTimeout(finish, 2500);
  }

  // Whether an Orbital Battlefront keeps the battle going past the surface's decision (`winner`, a player index):
  // its link decides once it is up, and until then the battle waits for it.
  orbitalHeld(winner) {
    if (!this.setup.orbital) return false;
    return this.fronts ? this.fronts.surfaceDecided(winner) : true;
  }

  // The ground's fog follows the player's units as they move, repainted up to FOG_PAINT_RATE times a second (as
  // smooth as the space fog grid); which enemies are seen still updates on the HUD's quarter-second cadence.
  paintLiveFog(real) {
    this.fogPaintWait = (this.fogPaintWait || 0) - real;
    this.fogPaintElapsed = (this.fogPaintElapsed || 0) + (this.paused ? 0 : real * (this.speed || 1));
    if (this.fogPaintWait > 0) return;
    this.fogPaintWait = 1 / FOG_PAINT_RATE;
    paintFog(this.terrain, this.world.fogEyes(this.me), true, this.fogPaintElapsed, db.constants.num('LandFOWRegrowTime', 6));
    this.fogPaintElapsed = 0;
  }

  // the same win/lose line a space battle shows
  showEndNotice(text, won) {
    if (!this.victoryNotice) {
      this.victoryNotice = new VictoryNotice();
      this.listen('resize', () => this.victoryNotice.render());
    }
    this.victoryNotice.show(text, won);
  }

  returnToGalaxy() {
    const cb = this.setup.campaign;
    if (linkedParent(this)) {
      linkedParent(this).returnLinkedTactical({ ...this.campaignOutcome, storyFlags: this.tacticalStory?.flags.snapshot() });
      return;
    }
    if (mpBattleParent()) {
      if (this.netRole === 'client') {
        this.say?.('Waiting for the host to close the battle', 'info');
        return;
      }
      this.returned = true;
      mpBattleParent().mpBattles.returned(
        this.campaignOutcome && {
          ...this.campaignOutcome,
          storyDelayed: this.storyDelayed || [],
          ...(this.setup.linkedTactical ? { storyFlags: this.tacticalStory?.flags?.snapshot?.() || [] } : {})
        }
      );
      return;
    }
    if (this.tacticalStory) cb.galaxy.storyFlags = this.tacticalStory.flags.snapshot();
    stageStart({
      mode: 'galactic',
      players: [],
      teamFactions: [],
      campaign: cb.campaignName,
      ...(cb.difficulty ? { difficulty: cb.difficulty } : {}),
      restore: cb.galaxy,
      result: this.campaignOutcome && { ...this.campaignOutcome, storyDelayed: this.storyDelayed || [] }
    });
  }

  mirrorCards(drawIt) {
    const props = this.props || [];
    if (!this.cardMats || this.cardCount !== props.length) {
      const set = new Set();
      for (const p of props)
        if (p.inst && p.inst.billboards && p.inst.billboards.length)
          p.inst.root.traverse(o => {
            if (o.isMesh) for (const m of [].concat(o.material)) if (m.side === THREE.FrontSide) set.add(m);
          });
      this.cardMats = [...set];
      this.cardCount = props.length;
    }
    for (const m of this.cardMats) m.side = THREE.DoubleSide;
    this.batches?.bothSides(true);
    try {
      drawIt();
    } finally {
      this.batches?.bothSides(false);
      for (const m of this.cardMats) m.side = THREE.FrontSide;
    }
  }

  teamMark(q) {
    if (!q || q.structure) return null;
    const T =
      q._teamType !== undefined
        ? q._teamType
        : (q._teamType = (() => {
            const t = db.type(q.type.str('Create_Team_Type'));
            return t && t.behaviors && [...t.list('Behavior'), ...t.list('LandBehavior')].some(b => b.toUpperCase() === 'SELECTABLE')
              ? t
              : null;
          })());
    if (!T) return null;
    let x = 0,
      y = 0,
      z = 0,
      n = 0,
      top = 0;
    for (const m of q.members)
      if (!m.dead && !m.inside) {
        x += m.x;
        y += m.y;
        z += m.z;
        n++;
        top = Math.max(top, m.aimZ || 0);
      }
    if (!n) return null;
    return { x: x / n, y: y / n, z: z / n, top, size: T.num('Select_Box_Scale', 50) || 50, type: T };
  }

  // The role mark stays aligned to the ground and uses the individual selection size even in a team.
  drawHighlights(rings) {
    for (const unit of this.world.units) {
      if (unit.dead || unit.inside || unit.seen === false || unit.side < 0 || !this.world.ally(unit.side, this.me) || unit.holder?.visible === false) continue;
      const type = unit.type;
      const name = (type._highlight ??= type.str('Highlight_Blob_Material_Name').trim().toUpperCase());
      if (!name) continue;
      const size = (type._highlightSize ??= type.num('Select_Box_Scale', 0) * type.num('Scale_Factor', 1));
      if (size > 0) rings.addHighlight(name, unit.x, unit.y, heightAt(this.terrain, unit.x, unit.y), size, 0);
    }
  }

  // A team draws one ring about its members when the team itself has a Select_Box_Scale (Thrawn's Revenge's and the
  // base game's infantry squads); a team without one shows each member's own ring (Awakening of the Rebellion's), as
  // seen in the original game.
  teamRing(q) {
    const tm = this.teamMark(q);
    return tm && tm.type.num('Select_Box_Scale', 0) > 0 ? tm : null;
  }

  // A selected unit of the player's side that heals others shows each Force_Healing_Ability's
  // Heal_Range_Blob_Material over the area it mends, as wide as twice its Heal_Range.
  drawHealRanges(rings) {
    const me = this.me;
    for (const u of this.world.units) {
      if (!u.squad.selected || u.dead || u.inside || u.side !== me) continue;
      const ranges = (u.type._healRanges ??= (u.type.sub ? u.type.sub('Abilities').flatMap(a => a.all('Force_Healing_Ability')) : [])
        .map(a => ({ blob: a.val('Heal_Range_Blob_Material').trim().toUpperCase(), range: a.num('Heal_Range', 0) }))
        .filter(h => h.blob && h.range > 0));
      for (const h of ranges) rings.addBlob(h.blob, u.x, u.y, heightAt(this.terrain, u.x, u.y) + 0.6, h.range * 2);
    }
  }

  drawMarks() {
    const w = this.world,
      scene = this.scene,
      me = this.me;
    const R = (this.selRings ||= (() => {
      const f = db.faction(this.factions[me]);
      const playerColor = this.setup?.net ? this.world.colors[me] : null;
      return f ? new SelectionRings(scene, f, true, (x, y) => heightAt(this.terrain, x, y), playerColor) : null;
    })());
    if (R) {
      R.begin();
      const teams = new Set();
      // selection rings and highlight marks are HUD: H (hide HUD) takes them away with the rest
      const hidden = document.body.classList.contains('hud-hidden');
      for (const u of this.endScreen || this.track?.on || hidden ? [] : w.units) {
        if (!u.squad.selected || u.dead || u.inside) continue;
        const own = u.side === me;
        const tm = this.teamRing(u.squad);
        if (tm) {
          if (!teams.has(u.squad)) {
            teams.add(u.squad);
            R.add(tm.x, tm.y, heightAt(this.terrain, tm.x, tm.y), tm.size, 0, own, tm.type, u.side);
          }
          continue;
        }
        const t = u.type,
          size =
            t.num('Select_Box_Scale', 0) ||
            (u.inst && u.inst.radius ? u.inst.radius * (u.holder ? u.holder.scale.x : 1) * 2.2 : u.foot ? 12 : 44);
        // on land a selection ring is a mark on the ground under the unit, like its highlight mark
        R.add(u.x, u.y, heightAt(this.terrain, u.x, u.y), size, u.heading || 0, own, t, u.side);
      }
      if (!this.endScreen && !this.track?.on && !hidden) {
        this.drawHighlights(R);
        this.drawHealRanges(R);
      }
      R.end();
    }
    this.boltGeo ||= new THREE.BoxGeometry(1, 1, 1);
    const mat = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.boltMats ||= { red: mat(0xff3a2a), green: mat(0x4dff5a), other: mat(0xffd070) };
    this.shotLooks.update(w.shots, this.camera, w.look);
    if (!this.shadows) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const c2 = cv.getContext('2d'),
        gr = c2.createRadialGradient(32, 32, 2, 32, 32, 31);
      gr.addColorStop(0, 'rgba(0,0,0,0.42)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      c2.fillStyle = gr;
      c2.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(cv);
      this.shadows = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3
        }),
        600
      );
      this.shadows.frustumCulled = false;
      this.shadows.renderOrder = 0.8;
      scene.add(this.shadows);
      this.shadowM = new THREE.Matrix4();
      this.shadowQ = new THREE.Quaternion();
      this.shadowS = new THREE.Vector3();
      this.shadowP = new THREE.Vector3();
    }
    {
      const L = w.look,
        r2 = L ? Math.min(L.r, 1600) ** 2 : 1e12,
        Z = new THREE.Vector3(0, 0, 1);
      let n = 0;
      for (const u of w.units) {
        if (n >= 600) break;
        if (u.dead || u.structure || u.inside || u.seen === false || (L && (u.x - L.x) ** 2 + (u.y - L.y) ** 2 > r2)) continue;
        if (u.shadow === undefined) {
          const sc = u.type
            .str('Blob_Shadow_Scale')
            .split(/[\s,]+/)
            .map(Number)
            .filter(Number.isFinite);
          u.shadow = sc.length
            ? [sc[0] * (u.foot ? 2 : 1), (sc[1] ?? sc[0]) * (u.foot ? 2 : 1)]
            : [u.foot ? 9 : u.body * 2, u.foot ? 9 : u.body * 2];
        }
        this.shadowS.set(u.shadow[0], u.shadow[1], 1);
        this.shadowP.set(u.x, u.y, heightAt(this.terrain, u.x, u.y) + 0.5);
        this.shadows.setMatrixAt(n++, this.shadowM.compose(this.shadowP, this.shadowQ.setFromAxisAngle(Z, u.heading), this.shadowS));
      }
      this.shadows.count = lighting.shadowOn.value > 0.5 ? 0 : n;
      this.shadows.material.opacity = throughCloud(this.camera.position.z);
      this.shadows.instanceMatrix.needsUpdate = true;
    }
    this.beams ||= [];
    this.beamMats ||= new Map();
    let k = 0;
    for (const bm of w.beams) {
      const a = bm.a,
        b2 = bm.b;
      if (a.dead || b2.dead) continue;
      const m = this.beams[k] || (this.beams[k] = new THREE.Mesh(this.boltGeo, this.boltMats.other));
      if (m.parent !== scene) scene.add(m);
      if (!this.beamMats.has(bm.color)) this.beamMats.set(bm.color, mat(bm.color));
      m.material = this.beamMats.get(bm.color);
      const az = a.aimZ !== undefined ? a.z + a.aimZ : a.z,
        bz = b2.aimZ !== undefined ? b2.z + b2.aimZ : b2.z;
      const dx = b2.x - a.x,
        dy = b2.y - a.y,
        dz = bz - az,
        len = Math.hypot(dx, dy, dz) || 1,
        j = () => (Math.random() - 0.5) * 2.5;
      m.position.set((a.x + b2.x) / 2 + j(), (a.y + b2.y) / 2 + j(), (az + bz) / 2 + j());
      m.scale.set(len, 0.35 + Math.random() * 0.5, 0.35 + Math.random() * 0.5);
      m.rotation.set(0, -Math.asin(Math.max(-1, Math.min(1, dz / len))), Math.atan2(dy, dx), 'ZYX');
      m.visible = true;
      k++;
    }
    for (; k < this.beams.length; k++) this.beams[k].visible = false;
    {
      const ui = this.ui,
        m = ui.mouse,
        dn = this.down,
        // the unit under the mouse is picked every frame, as in space, so its health bar shows at once
        picked = m.inside && !this.menus?.open ? this.unitAt(m.x, m.y) : null,
        h = ui.updateHover(picked),
        k = this.keys,
        sel = ui.selection.filter(s => !s.dead && !s.isPad && s.side === this.me),
        hu = h && !ui.armed && !ui.placing ? picked : null;
      (this.pointers ||= new Pointers(this.renderer.domElement)).set(
        tacticalPointer({
          land: true,
          turning: !!this.turnDrag,
          scrolling: !!this.midPan || !!this.rightScroll?.on,
          direct: this.direct ? (this.direct.members.some(m => w.directBears(m, this.direct.direct?.target)) ? 'in' : 'out') : null,
          box: dn && dn[2] === 0 && !ui.placing && !ui.armed && Math.hypot(m.x - dn[0], m.y - dn[1]) > 5,
          armed: ui.armed,
          placing: ui.placing,
          pad: () => m.inside && !this.menus?.open && ui.openPadUnder(h, m.x, m.y),
          garrison: hu && ui.canLeave(hu) ? 'out' : hu && w.ally(hu.side, this.me) && ui.canEnter(hu) ? 'in' : null,
          hover: !h ? null : h.side === this.me ? 'own' : this.canAttack(ui.hoverMember || h.members?.[0]) ? 'enemy' : 'other',
          act: sel.length > 0,
          attack: sel.length > 0,
          force: !!(k && (k.has('ControlLeft') || k.has('ControlRight')))
        })
      );
    }
    {
      const q = this.direct,
        D = q && q.direct,
        out = (this.arcs ||= []);
      out.length = 0;
      if (D) for (const m of q.members) out.push(...w.directArcs(m, (this.arcOne ||= [])));
      (this.arcView ||= new ArcView(scene)).update(out, (x, y) => heightAt(this.terrain, x, y) + 2);
    }
    this.moveLayout(scene);
    {
      const ui = this.ui,
        g = ui.armed === 'orbital' && ui.mouse.inside ? this.groundAt(ui.mouse.x, ui.mouse.y) : null,
        F = db.faction(this.factions[this.me]);
      const B = F ? (this.orbitalBlob ||= new SelectionRings(scene, F, true, (x, y) => heightAt(this.terrain, x, y))) : null;
      if (B) {
        const b = B.batch(F.str('Bombardment_Shadow_Blob_Material_Name').trim().toUpperCase(), false, true);
        B.begin();
        if (b && g) {
          b.setColor(ui.orbitalWhy(g) ? BOMBARDMENT_BARRED : BOMBARDMENT_ALLOWED);
          b.add(g.x, g.y, heightAt(this.terrain, g.x, g.y) + 0.6, 2 * F.num('Bombardment_Blob_Size', 200), 0);
        }
        B.end();
      }
    }
    {
      const ui = this.ui,
        list = ui.placing ? ui.placeList || [ui.placing] : [],
        G = (this.ghosts ||= []);
      while (G.length > list.length) scene.remove(G.pop().holder);
      for (let i = 0; i < list.length; i++)
        if (!G[i] || G[i].type !== list[i]) {
          if (G[i]) scene.remove(G[i].holder);
          G[i] = this.landGhost(list[i], scene, !!ui.placeCustom);
        }
      const m = ui.mouse,
        g2 = list.length && (m.inside || ui.dragPlace) ? this.groundAt(m.x, m.y) : null;
      const dn = this.down,
        from = g2 && dn && dn[2] === 0 && list.length > 1 && Math.hypot(m.x - dn[0], m.y - dn[1]) > 5 ? this.groundAt(dn[0], dn[1]) : null;
      const at = g2 ? this.placeSlots(list, g2.x, g2.y, from) : null;
      if (!this.moveDragOn)
        showHand(list.length && !ui.dragPlace ? (at && this.placeSeq ? this.placeSeq.map(i => list[i]) : list) : null, m.x, m.y);
      G.forEach((gh, i) => {
        gh.holder.visible = !!at;
        if (!at) return;
        const p = at[i];
        gh.holder.position.set(p.x, p.y, heightAt(this.terrain, p.x, p.y));
        gh.holder.rotation.z = (this.placeFace ?? ui.placeTurn ?? 0) + Math.PI / 2;
        gh.mat.uniforms.tint.value.setHex(p.why ? 0xff5544 : 0x55ff77);
      });
    }
    this.domes ||= new Map();
    for (const u of w.units) {
      if (!u.dome) continue;
      if (u.holder && u.holder.children.length && u.dome.meshes === undefined) {
        const own = [];
        u.holder.updateMatrixWorld(true);
        u.holder.traverse(o => {
          const m = o.isMesh && o.material;
          if (!m || Array.isArray(m) || !m.userData.shield) return;
          const c = m.clone();
          for (const k of ['time', 'map', 'waveMap', 'distortMap']) if (m.uniforms[k]) c.uniforms[k] = m.uniforms[k];
          if (c.uniforms.steady) c.uniforms.steady.value = 1;
          c.userData = { ...m.userData };
          const d = new THREE.Mesh(o.geometry, c);
          d.matrixAutoUpdate = false;
          d.matrix.copy(o.matrixWorld);
          d.matrixWorld.copy(o.matrixWorld);
          d.renderOrder = 5;
          d.frustumCulled = false;
          d.visible = false;
          d.userData.src = o;
          scene.add(d);
          own.push(d);
        });
        u.dome.meshes = own.length ? own : null;
      }
      if (u.dome.meshes) {
        const on = !u.dead && !!u.dome.on;
        const c = u.dome.color.split(/[\s,]+/).map(Number);
        for (const o of u.dome.meshes) {
          o.visible = (on || !!this.warmDomes) && u.seen !== false;
          // (a shield drawn with a mod's own effect keeps the colour its model gives it)
          if (!o.material.userData.modEffect)
            (o.material.uniforms.tint || o.material.uniforms.shieldColor)?.value.setRGB(c[0] || 0.2, c[1] || 0.2, c[2] ?? 0.8);
          if (o.visible) {
            const s = o.userData.src;
            s.updateWorldMatrix(true, false);
            o.matrix.copy(s.matrixWorld);
            o.matrixWorld.copy(s.matrixWorld);
          }
        }
        continue;
      }
      let d = this.domes.get(u);
      if (!d) {
        const c = u.dome.color.split(/[\s,]+/).map(Number);
        d = new THREE.Mesh(
          new THREE.SphereGeometry(u.dome.r, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2),
          new THREE.MeshBasicMaterial({
            color: new THREE.Color(c[0] || 0.2, c[1] || 0.2, c[2] ?? 0.8),
            transparent: true,
            opacity: 0.09,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide
          })
        );
        d.rotation.x = Math.PI / 2;
        d.position.set(u.x, u.y, u.z - 20);
        d.renderOrder = 5;
        scene.add(d);
        this.domes.set(u, d);
      }
      d.visible = !u.dead && (!!u.dome.on || !!this.warmDomes) && u.seen !== false;
      if (d.userData.color !== u.dome.color) {
        d.userData.color = u.dome.color;
        const c = u.dome.color.split(/[\s,]+/).map(Number);
        d.material.color.setRGB(c[0] || 0.2, c[1] || 0.2, c[2] ?? 0.8);
      }
    }
    this.zoneGeo ||= new THREE.RingGeometry(0.985, 1, 64);
    this.zoneMat ||= new THREE.MeshBasicMaterial({ color: 0xffd421, transparent: true, opacity: 0.8, depthTest: false });
    k = 0;
    if (this.ui.placing && !this.ui.placeCustom)
      for (const p of w.points) {
        if (!(p.side >= 0 && w.ally(p.side, me)) || !p.reinforce) continue;
        const z = this.zones[k] || (this.zones[k] = new THREE.Mesh(this.zoneGeo, this.zoneMat));
        if (z.parent !== scene) scene.add(z);
        z.scale.setScalar(p.enable);
        z.position.set(p.x, p.y, p.z + 2);
        z.visible = true;
        z.renderOrder = 6;
        k++;
      }
    for (; k < this.zones.length; k++) this.zones[k].visible = false;
  }

  fogFade() {
    const world = this.world;
    const scripted = this.tacticalCinematics?.on;
    const fogged = this.setup.fog !== false && !this.reveal && !scripted;
    const lens = (scripted || this.cine?.on) && this.tacticalCameraData;
    if (lens) this.camera.updateMatrixWorld();
    const frame = Math.floor(world.time * 30 + 1e-6);
    for (const u of world.units) {
      // (what the player sits in or looks out of stays out of view)
      if (u.dead || u.inside || u.scriptHidden || !u.holder || this.shooter?.hides(u)) continue;
      const concealed = scripted && u.cloaked && !world.ally(u.side, this.me);
      const visible = !concealed && (!fogged || u.seen !== false);
      const fogAlpha = fogOpacity(u, visible, frame, this.me);
      const opacity = lens && fogAlpha >= 0.025
        ? fogAlpha * cinematicOpacity(u, this.camera, lens) : fogAlpha;
      u.holder.visible = fogAlpha >= 0.025 && opacity > 0 && !u.netHidden;
      if (u.cloakFade || (opacity >= 1 && !u.fogFading)) continue;
      u.fogFading = opacity < 1;
      world.skin(u).fade = u.fogFading ? 1 - opacity : -1;
    }
  }

  garrisonPips(g, u, x, y) {
    const img = name => {
      const c = (this.pipImages ||= new Map());
      if (!c.has(name)) {
        const im = new Image();
        const url = iconUrl(name);
        if (url) im.src = url;
        c.set(name, im);
      }
      return c.get(name);
    };
    const c = this.ui.bar?.comp('garrison_slot_icon'),
      on = img(c?.val('Icon_Alternate_Texture_Name') || 'i_dialogue_radio_on.tga'),
      off = img(c?.val('Icon_Texture_Name') || 'i_dialogue_radio_off.tga');
    if (!off.complete || !off.naturalWidth) return;
    const k = (c ? c.num('Scale', 1) : 0.5) * Math.min(innerHeight / 768, innerWidth / 1024),
      pw = Math.max(1, Math.round(off.naturalWidth * k)),
      ph = Math.max(1, Math.round(off.naturalHeight * k)),
      used = Math.ceil(usedOf(u) - ROUNDING),
      n = u.slots;
    const onName = c?.val('Icon_Alternate_Texture_Name') || 'i_dialogue_radio_on.tga',
      offName = c?.val('Icon_Texture_Name') || 'i_dialogue_radio_off.tga',
      onRect = iconCanvasRect(onName),
      offRect = iconCanvasRect(offName);
    let px = Math.round(x - (n * pw) / 2);
    const py = Math.round(y - ph);
    for (let i = 0; i < n; i++, px += pw) {
      const lit = i < used && on.naturalWidth,
        rect = lit ? onRect : offRect;
      g.drawImage(rect ? atlasIcon(rect, pw, ph) : lit ? on : off, px, py, pw, ph);
    }
  }

  drawBars() {
    const c = this.bars,
      w = this.world,
      me = this.me,
      cam = this.camera,
      p = this.proj || (this.proj = new THREE.Vector3());
    // at the screen's pixel ratio: a canvas of CSS pixels was stretched by the browser on high-DPI screens
    const pr = Math.min(devicePixelRatio || 1, 2);
    if (c.width !== Math.round(innerWidth * pr) || c.height !== Math.round(innerHeight * pr)) {
      c.width = Math.round(innerWidth * pr);
      c.height = Math.round(innerHeight * pr);
    }
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    g.setTransform(pr, 0, 0, pr, 0, 0);
    if (this.endScreen) return;
    const at = (x, y, z) => {
      p.set(x, y, z).project(cam);
      return p.z < 1 ? [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight] : null;
    };
    // Bars grow as the camera closes in, never below Min_Health_Bar_Scale (GameConstants.xml). The curve is our own
    // fit to the original game's bars: Land_Health_Bar_Scale over the camera's distance, to the power BAR_GROWTH_POWER,
    // gives the bar sizes measured in the original both zoomed out and close up.
    const barNear = db.constants.num('Land_Health_Bar_Scale', 500),
      barLeast = db.constants.num('Min_Health_Bar_Scale', 1);
    const barGrowth = (x, y, z) =>
      Math.max(barLeast, (barNear / Math.max(1, Math.hypot(cam.position.x - x, cam.position.y - y, cam.position.z - z))) ** BAR_GROWTH_POWER);
    const barThickness = grow => Math.max(3, Math.round(BAR_THICKNESS * grow));
    // whole pixels: bars filled at fractional positions got soft, blended edges
    const healthBar = (x, y, wd, thick, f, color) => {
      const left = Math.round(x - wd / 2),
        top = Math.round(y);
      g.fillStyle = 'rgba(0,0,0,.7)';
      g.fillRect(left - 1, top - 1, wd + 2, thick + 2);
      g.fillStyle = color;
      g.fillRect(left, top, Math.round(wd * f), thick);
    };
    const atlas = iconAtlas(),
      iz = Math.max(18, Math.round(24 * Math.min(innerHeight / 768, innerWidth / 1024)));
    const abilityMark = (q, x, y) => {
      if (!atlas || !q || q.side < 0 || !w.ally(q.side, me)) return;
      const a = shownAbility(q.abilities),
        name = a && abilityIconName(a.def.kind, a.def.icon),
        rect = name && iconCanvasRect(name);
      if (rect) g.drawImage(atlasIcon(rect, iz), Math.round(x - iz / 2), Math.round(y - iz - 4), iz, iz);
    };
    const uiScale = Math.min(innerHeight / 768, innerWidth / 1024);
    const surfaceMark = (icon, x, y, wd) => {
      const rect = atlas && icon && iconCanvasRect(icon);
      if (!rect) return;
      const iw = Math.max(1, Math.round(rect.w * uiScale)),
        ih = Math.max(1, Math.round(rect.h * uiScale));
      g.drawImage(atlasIcon(rect, iw, ih), Math.round(x - Math.round(wd / 2) - 1 - iw), Math.round(y + 1.5 - ih / 2), iw, ih);
    };
    // the squad's control group number, just right of its bar
    const groupMark = (q, x, y, wd, thick) => {
      const n = this.ui.groups?.numberOf(q);
      if (n !== undefined) drawGroupBadge(g, n, Math.round(x - wd / 2) + wd + 3, Math.round(y) + thick / 2, Math.max(9, Math.round(11 * uiScale)));
    };
    const barColor = (u, f) => (w.ally(u.side, me) || neutralOwned(w, u) ? healthColor(f) : '#e04535');
    // one unit's own bar (and shield bar) over it, at its screen point s
    const unitBar = (u, s, barZ) => {
      const grow = barGrowth(u.x, u.y, barZ),
        thick = barThickness(grow),
        wd = Math.round(landBarWidth(u) * grow),
        f = Math.max(0, u.health / u.maxHealth);
      if (showsHealthBar(u, u.squad.selected, u === hovered)) healthBar(s[0], s[1], wd, thick, f, barColor(u, f));
      if (u.maxShield) {
        const shieldThick = Math.max(2, Math.round(2 * grow));
        const left = Math.round(s[0] - wd / 2),
          top = Math.round(s[1]) + thick + 1;
        g.fillStyle = 'rgba(0,0,0,.7)';
        g.fillRect(left - 1, top, wd + 2, shieldThick + 1);
        g.fillStyle = '#4aa8ff';
        g.fillRect(left, top, Math.round(wd * Math.max(0, u.shield / u.maxShield)), shieldThick);
      }
      return wd;
    };
    // Bars show only over what is selected and over the unit under the mouse, damaged or not: the soldier under the
    // mouse shows his own bar while his squad is not selected, and a selected squad shows the squad's bar, as in the
    // original game.
    const hovered = this.ui.hoverMember && !this.ui.hoverMember.squad.selected ? this.ui.hoverMember : null;
    const teamBars = new Set();
    for (const u of w.units) {
      if (u.dead || u.seen === false || u.inside) continue;
      const tm = this.teamMark(u.squad);
      if (tm) {
        if (u === hovered) {
          const barZ = u.z + u.aimZ * 2.2 + 4,
            s = at(u.x, u.y, barZ);
          if (s) unitBar(u, s, barZ);
        }
        if (teamBars.has(u.squad)) continue;
        teamBars.add(u.squad);
        const f = u.squad.healthFrac;
        if (!u.squad.selected) continue;
        const barZ = tm.z + tm.top * 2.2 + 8,
          s = at(tm.x, tm.y, barZ);
        if (!s) continue;
        const grow = barGrowth(tm.x, tm.y, barZ),
          wd = Math.round(SQUAD_BAR_WIDTH * uiScale * grow);
        healthBar(s[0], s[1], wd, barThickness(grow), f, barColor(u, f));
        groupMark(u.squad, s[0], s[1], wd, barThickness(grow));
        surfaceMark(u.squad.members.find(m => !m.dead && m.surfaceIcon)?.surfaceIcon, s[0], s[1], wd);
        abilityMark(u.squad, s[0], s[1]);
        continue;
      }
      const pips = u.slots > 0 && (u.squad.selected || this.ui.hover === u.squad),
        shown = u.squad.selected || u === hovered;
      if (!pips && !shown) continue;
      const barZ = u.z + u.aimZ * 2.2 + 4,
        s = at(u.x, u.y, barZ);
      if (!s) continue;
      if (pips) this.garrisonPips(g, u, s[0], s[1] - 2);
      if (!shown) continue;
      const wd = unitBar(u, s, barZ);
      surfaceMark(u.surfaceIcon, s[0], s[1], wd);
      if (u.squad.members.find(m => !m.dead && !m.inside) === u) {
        abilityMark(u.squad, s[0], s[1]);
        groupMark(u.squad, s[0], s[1], wd, barThickness(barGrowth(u.x, u.y, barZ)));
      }
    }
    this.drawHeroIcons(g, at);
    const hv = this.ui.hover,
      lead = hv && hv.members && hv.members.find(m => !m.dead);
    if (this.lock && lead && hv.side >= 0 && hv.side !== me && lead.seen !== false) {
      const s = at(lead.x, lead.y, lead.z + (lead.aimZ || 6) * 2.2 + 16),
        pl = this.netPlayer(hv.side);
      if (s && pl && pl.name) {
        g.font = 'bold 12px "Segoe UI", sans-serif';
        g.textAlign = 'center';
        const tw = g.measureText(pl.name).width,
          col = w.ally(hv.side, me) ? '#35e04a' : '#e04535';
        g.fillStyle = 'rgba(0,0,0,0.7)';
        g.fillRect(s[0] - tw / 2 - 4, s[1] - 12, tw + 8, 16);
        g.fillStyle = col;
        g.fillText(pl.name, s[0], s[1]);
      }
    }
    const bar = (x, y, z, f, col) => {
      const s = at(x, y, z);
      if (!s) return;
      const left = Math.round(s[0]) - 40,
        top = Math.round(s[1]);
      g.fillStyle = 'rgba(0,0,0,.75)';
      g.fillRect(left - 1, top - 1, 82, 8);
      g.fillStyle = col;
      g.fillRect(left, top, Math.round(80 * f), 6);
    };
    if (globalThis.showCaptureBars)
      for (const pt of w.points)
        if (pt.taker !== -1)
          bar(pt.x, pt.y, pt.z + 60, pt.progress, (pt.taker >= 0 ? w.ally(pt.taker, me) : !w.ally(pt.side, me)) ? '#35e04a' : '#e04535');
    for (const s of w.sites)
      if (s.building && siteBarShown(w, s, me))
        bar(s.x, s.y, s.z + 40, 1 - s.building.left / s.building.total, w.ally(s.building.side, me) ? '#ffd421' : '#e08a35');
    if (this.pings && this.pings.length) {
      let n = 0;
      for (const pg of this.pings) {
        pg.t += 0.016;
        if (pg.t > 0.6) continue;
        const s2 = at(pg.x, pg.y, heightAt(this.terrain, pg.x, pg.y) + 1);
        if (s2) {
          g.strokeStyle = pg.color;
          g.globalAlpha = 1 - pg.t / 0.6;
          g.lineWidth = 2;
          g.beginPath();
          g.ellipse(s2[0], s2[1], 8 + pg.t * 40, (8 + pg.t * 40) * 0.6, 0, 0, 6.283);
          g.stroke();
        }
        this.pings[n++] = pg;
      }
      this.pings.length = n;
      g.globalAlpha = 1;
    }
    if (this.floats && this.floats.length) {
      const now = performance.now();
      let n = 0;
      g.font = 'bold 13px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.fillStyle = '#ffe27a';
      for (const t of this.floats) {
        const age = (now - t.at) / 1000;
        if (age > 1.6) continue;
        const s2 = at(t.x, t.y, t.z);
        if (s2) {
          g.globalAlpha = 1 - age / 1.6;
          g.fillText(t.text, s2[0], s2[1] - 20 - age * 22);
        }
        this.floats[n++] = t;
      }
      this.floats.length = n;
      g.globalAlpha = 1;
    }
    const dn = this.down,
      m = this.ui.mouse;
    if (dn && dn[2] === 0 && !this.ui.placing && !this.ui.armed && Math.hypot(m.x - dn[0], m.y - dn[1]) > 5) {
      const tone = (this.boxTone ||= selectionBoxColors(this.factions?.[this.me]));
      g.strokeStyle = tone.stroke;
      g.lineWidth = 3;
      g.fillStyle = tone.fill;
      g.fillRect(dn[0], dn[1], m.x - dn[0], m.y - dn[1]);
      g.strokeRect(dn[0] + 0.5, dn[1] + 0.5, m.x - dn[0], m.y - dn[1]);
    }
  }

  // the owner's colour on a unit's icon frame, as space colours it by its player
  iconColor(unit) {
    const w = this.world;
    if (neutralOwned(w, unit)) return neutralFactionColor();
    const color = unit.side >= 0 ? w.colors?.[unit.side] : null;
    return color ? (color._hex ||= '#' + color.getHexString()) : '#9aa7b4';
  }

  drawHeroIcons(g, at) {
    const w = this.world,
      me = this.me,
      hits = (this.iconHits ||= []),
      atlas = iconAtlas();
    hits.length = 0;
    if (!atlas) return;
    // the same framed icon a space battle draws over a hero: ST_GRAB_BAR art tinted the owner's colour
    const hudScale = Math.min(innerHeight / 768, innerWidth / 1024),
      grabBar = (this.grabBar ??= grabBarArt(this.ui?.bar?.comps)),
      size = grabIconSize(grabBar, hudScale) || Math.max(22, Math.round(28 * hudScale)),
      step = size + 4,
      pad = 12,
      stamps = (this.grabStamps ||= new GrabIconStamps()),
      hovered = this.ui.hover;
    const heroes = (this.heroTypes ||= new Map());
    const heroOf = u => {
      let r = heroes.get(u.type);
      if (r === undefined) {
        const t = u.type,
          name = t && (t.bool('Is_Named_Hero') || t.bool('Is_Generic_Hero')) && t.str('Icon_Name');
        heroes.set(t, (r = (name && iconCanvasRect(name)) || null));
      }
      return r;
    };
    const groups = (this.iconGroups ||= new Map());
    groups.clear();
    const all = !!globalThis.showAllUnitIcons,
      icons = (this.unitIconRects ||= new Map()),
      done = (this.iconSquads ||= new Set());
    const iconOf = t => {
      let r = icons.get(t);
      if (r === undefined) {
        const name = t && t.str('Icon_Name');
        icons.set(t, (r = (name && iconCanvasRect(name)) || null));
      }
      return r;
    };
    done.clear();
    const add = (host, e) => {
      let list = groups.get(host);
      if (!list) groups.set(host, (list = []));
      list.push(e);
    };
    for (const u of w.units) {
      if (u.dead || u.seen === false) continue;
      const rect = heroOf(u);
      if (rect) {
        add(u.inside && !u.inside.away ? u.inside : u.squad && u.squad.members.length > 1 ? u.squad : u, { u, rect });
        continue;
      }
      const q = u.squad;
      if (!all || u.structure || u.inside || !q || done.has(q)) continue;
      done.add(q);
      if (q.spot || q.members.some(heroOf)) continue;
      const own = iconOf(q.type) || iconOf(u.type);
      if (!own) continue;
      add(q.members.length > 1 ? q : u, { u, rect: own });
    }
    for (const [host, list] of groups) {
      let x = 0,
        y = 0,
        z = 0,
        n = 0,
        top = 0;
      if (host.members) {
        for (const m of host.members)
          if (!m.dead && !m.inside) {
            x += m.x;
            y += m.y;
            z += m.z;
            n++;
            top = Math.max(top, m.aimZ || 0);
          }
        if (!n) continue;
        x /= n;
        y /= n;
        z /= n;
      } else {
        x = host.x;
        y = host.y;
        z = host.z;
        top = host.aimZ || 0;
      }
      const s = at(x, y, z + top * 2.2 + 4);
      if (!s) continue;
      list.forEach(({ u, rect }, i) => {
        const cx = s[0] - ((list.length - 1) * step) / 2 + i * step,
          cy = s[1] - size / 2 - 8;
        const selected = !!u.squad?.selected && w.ally(u.side, me),
          mode = selected ? ICON_MODE.selected : hovered && hovered === u.squad ? ICON_MODE.hovered : ICON_MODE.plain,
          alpha = mode ? 1 : 0.9,
          name = rect.x + ',' + rect.y + ',' + rect.w + ',' + rect.h,
          stamp = stamps.stamp(grabBar, name, rect, this.iconColor(u), size, mode, alpha, pad),
          ix = Math.round(cx - size / 2),
          iy = Math.round(cy - size / 2);
        g.drawImage(stamp, ix - pad, iy - pad, size + pad * 2, size + pad * 2);
        hits.push({ x: cx, y: cy, r: size / 2 + 2, u: u.inside && !u.inside.away ? u.inside : u });
      });
    }
  }
}
Object.assign(LandGame.prototype, modePage);
