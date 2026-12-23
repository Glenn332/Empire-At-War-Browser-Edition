// first: the battle math must be the same on every computer (see detmath.js)
import './detmath.js';
import { ticketLimit } from './game/battlefronttickets.js';
import { skySettings } from './game/skysettings.js';
import { tacticalIntro } from './game/tacticalintro.js';
import { sfModeKey, sfModeFog, SF_NET_FORMAT } from './game/sfmodes.js';
import { rememberShots, presentShots, settleShots } from './game/shots.js';
import { cheatsAllowed, applyBattlePopulation } from './game/cheats.js';
import { TacticalMarker } from './game/tacticalobjects.js';
import { initCursorLock } from './cursorlock.js';
import { initSoftCursor } from './softcursor.js';
import { discordSetting, setDiscord, initDiscord } from './discordpresence.js';
import { inApp } from './platform.js';
import { colorizes } from './game/teamcolor.js';
import { setTacticalRules, setSkirmishRules } from './game/tacticalrules.js';
import { provideBonus } from './game/bonusmissions.js';
import { linkedParent, authoredMapOwner, ensureMissionPlayers, reportLinkedVictory } from './game/linktactical.js';
import { StoryFlags } from './game/storyflags.js';
import { missionAudio } from './game/tacticalmission.js';
import { mpBattleParent } from './game/galacticmpbattle.js';
import { startGalaxyFrame, galaxyFrameSetup } from './game/mpgalaxyframe.js';
import { restoreFullscreen } from './pointertrap.js';
import { gpuFallbackReason, lastGpuLoss } from './gpu/env.js';
import { showGraphicsFailure, warnSlowGpu, webglAvailable } from './gpucheck.js';
import './touch.js';
import * as THREE from 'three';
import { db, loadGameData, skirmishStation, skirmishFactions, autoColors, switchLanguage } from './gamedata.js';
import { findFiles, fetchText, fromInstall, pendingFiles } from './vfs.js';
import { gfx, storeGfx, pixelRatio, frameCap, menuFrameCap, FrameGate } from './gfx.js';
import { SteadyFrames } from './game/steadyframes.js';
import { loadMap, loadMapHeader, startEnvironment, skirmishMaps, mapTitle } from './ted.js';
import { preloadModels, getModelData, buildModel, resetLighting, prebuildModel, dropPrebuilt } from './model.js';
import { loadALA, animName } from './ala.js';
import { loadIcons, iconUrl } from './icons.js';
import { Audio } from './audio.js';
import { Renderer, loadBlobMaterials, BACKDROP_LAYER } from './game/render.js';
import { loadTacticalCamera, loadTacticalCameraData } from './game/tacticalcameradata.js';
import { World, Player, Team, modelsForType, buildListFor, isUpgradeType, resetEntityIds, isBuildPadType, isSquadronType, placeMapShip } from './game/sim.js';
import { StarfighterMode, fleetForFaction } from './game/sfmode.js';
import { fleetTypes, sfPicks } from './game/sffactions.js';
import { academyPlan } from './game/sfacademy.js';
import { showAcademyEnd } from './game/sfacademyend.js';
import { showStarfighterScoreboard } from './game/sfscoreboard.js';
import { sfEndLine } from './game/sfvoice.js';
import { UnitPoses } from './game/unitposes.js';
import { benchFleet } from './game/benchfleet.js';
import { seedSim, simSeed } from './game/simrandom.js';
import { startUnitNames } from './game/unitnames.js';
import { Lockstep, TURN, CHAT_MAX, chatText, loadBeacon, waitText } from './game/netgame.js';
import { SfNet } from './game/sfnet.js';
import { SfCopyLink, wantsCopyWorker } from './game/sfcopylink.js';
import { SfBattleLink, wantsThread, spareBattleThread, dropSpareBattleThread } from './game/sfbattlelink.js';
import { warmSolids } from './game/collmesh.js';
import { craftEngines } from './game/sfengines.js';
import { CraftStock } from './game/sfcraftstock.js';
import { ticker, NetSession, cleanSetupNames } from './net.js';
import { execute } from './game/commands.js';
import { SkirmishAI } from './game/ai.js';
import { loadSpaceBrain } from './game/spacebrain.js';
import { SpaceGoals } from './game/spacegoals.js';
import { ScriptHost } from './game/scripts.js';
import { aiFreeStore, aiPlayerType, difficultyAdjustment } from './game/landbrain.js';
import { UI } from './game/ui.js';
import { Pointers } from './game/pointers.js';
import { expansion } from './edition.js';
import { loadHudAssets } from './game/hud.js';
import { loadGameFonts } from './fonts.js';
import { diag } from './diag.js';
import './aidebug.js';
import './cheatconsole.js';
import { BenchOverlay } from './benchoverlay.js';
import { texturesReady, eachTextureReady, loadTexture, textureBytes, dxtSupported, releaseKeptPictures } from './dds.js';
import { loadParticles } from './particles.js';
import { Advisor } from './game/advisor.js';
import { offerDesktopApp } from './appinvite.js';
import { hostMenu } from './game/sfhost.js';
import { modParams } from './game/sfmodmenu.js';
import { FrontEnd } from './game/frontend.js';
import { InstantBattle, placeInstantBattle, shipsOf, pickName, leftOutOfInstant } from './game/instantbattle.js';
import { openInstantBattle } from './game/instantmenu.js';
import { openSandbox, sandboxSetup } from './game/sandboxmenu.js';
import { Sandbox, spaceSandboxWorld } from './game/sandbox.js';
import { isDynamic, dynamicMaps, warmDynamicMaps, dynamicMapStation } from './game/dynamicmap.js';
import { showSummary } from './game/summary.js';
import { showLoadScreen, endLoadScreen, dropLoadScreen, activeLoadScreen, loadProgress, showLoadWait } from './game/loadscreen.js';
import { chooseVariant } from './game/sfbriefing.js';
import { LandGame } from './game/landgame.js';
import { ConquestFleet } from './game/spacefleet.js';
import { SpaceShooter, spaceShooterWanted, spaceCfg, saveSpaceCfg } from './game/spaceshooter.js';
import { SpaceNet } from './game/spacenet.js';
import { GalacticGame } from './game/galactic.js';
import { startServiceWorker, assetsAvailable } from './pack.js';
import { ensureCurrentBuild } from './update.js';
import { showSplash, hideSplash, showMessage } from './splash.js';
import { Cinematic } from './game/cinematic.js';
import { TacticalMovies } from './game/tacticalmovies.js';
import { loadPrioritySets } from './game/priorities.js';
import { loadDialogs, openDialog } from './game/dialogs.js';
import { Menus } from './game/menus.js';
import { openLobby, skirmishCreditRange } from './game/lobby.js';
import { openMultiplayer, storedName } from './game/multiplayer.js';
import { BUILD } from './build.js';
import {
  snapshot,
  snapshotNow,
  restore,
  restoreView,
  restoreSpaceCampaign,
  validate,
  listSaves,
  putSave,
  getSave,
  deleteSave,
  downloadSave,
  importSaveFile
} from './game/savegame.js';
import { watchForResume, pendingResume, forgetResume } from './game/resume.js';
import { restoreBattleScripts, SCRIPTS_LOST_WARNING } from './game/tacticalsave.js';
import { orderMove } from './game/orders.js';
import { placeSpecialWeapons, placeCampaignSpecialWeapons, specialWeaponSource } from './game/superweapon.js';
import { placeCampaignBattle, campaignIntro, giveEntryMarkersToAttacker } from './game/campaignbattle.js';
import { storyTypes, scriptTypes } from './game/storyart.js';
import { preloadBudget, ensureArtState, restoreEntityTypes } from './game/artpreload.js';
import { openRetreatDialog } from './game/tacticalautoresolve.js';
import { tacticalSpeed } from './game/galacticspeed.js';
import { showRetreatLine } from './game/retreat.js';
import { spaceRetreat, startCinematicRetreat, stepCinematicJumps, autoResolveBattle, campaignCheck, campaignVictoryStep, tacticalCredits } from './game/spacecampaign.js';
import { installTacticalBattle, superweaponMusic } from './game/tacticalbattle.js';
import { superweaponShot } from './game/tacticalsuperweaponcamera.js';
import { TacticalStoryHost } from './game/tacticalstory.js';
import { installCampaignStoryView, addStoryGoal, mergeStoryGoals } from './game/spacecampaignview.js';
import { stepTacticalSpeech, releaseTacticalSpeech } from './game/tacticalspeech.js';
import { disposeObjectivePanel } from './game/objectivepanel.js';
import { isSuperweaponTarget, isTacticalSuperweapon, loadSuperLaserAnimations, superweaponClipNames } from './game/tacticalsuperweapon.js';
import { sfMapHidden, sfBackdropDrop, sfSky } from './game/sfscenery.js';
import { TacticalSuperweaponHUD } from './game/tacticalsuperweaponhud.js';
import { TacticalPauseShell } from './game/pauseshell.js';
import { tacticalAnnouncement } from './game/tacticalvictory.js';
import { SfMusic } from './game/sfmusic.js';
import { loadBlackMarket } from './game/blackmarket.js';
import { giveFreeUpgrades } from './game/planetabilities.js';
import { stageStart, unstash, setInPlace, toMainMenu } from './game/transit.js';
import { TacticalCinematics } from './game/tacticalcinematics.js';
import { stepDualFlash, tutorialFx, tutorialReward } from './game/tutorialrewards.js';
import { openRetryDialog } from './game/retrydialog.js';
import { PALETTE as SLOT_COLORS, MAX_SLOTS } from './game/slotrows.js';
import { leaveTo, guardLeaving } from './leaveguard.js';
import { Beacons, beaconType } from './game/beacons.js';
import { SpectatorView } from './game/spectator.js';
import { switchTarget } from './game/switchsides.js';
import { restoreWindowSize } from './windowsize.js';
import { EXTRA_FX_TIP, extraFxSetting, setExtraFx } from './game/extrafx.js';
import { guardNativeUI } from './nativeui.js';
import { stepCutsceneSkip } from './game/cutsceneskip.js';
const AI_STEP_MS = 4,
  AI_STEP_WORK = 80;

guardLeaving();
guardNativeUI();

const $ = id => document.getElementById(id);
const DEG = Math.PI / 180;
// (scenery below the battle and larger than this, half its size in units, is a backdrop)
const BACKDROP_SIZE = 12000;
const _modelTurn = new THREE.Matrix4().makeRotationZ(Math.PI / 2),
  _modelTurnQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const _tiltM = new THREE.Matrix4(),
  _tiltE = new THREE.Euler();
function tiltAsAuthored(u, o) {
  if (Math.abs(o.rot[0]) + Math.abs(o.rot[1]) <= 0.01) return;
  _tiltM.makeRotationFromEuler(_tiltE.set(o.rot[0] * DEG, o.rot[1] * DEG, o.rot[2] * DEG, 'ZYX')).multiply(_modelTurn);
  _tiltE.setFromRotationMatrix(_tiltM, 'ZXY');
  u.heading = _tiltE.z - Math.PI / 2;
  u.pitch = -_tiltE.x;
  u.roll = _tiltE.y;
}
const FACTIONS = [];
// Flight Academy's battle (its menu and ?sfmode=academy&part=<id>): this game's lesson sides (sfacademy.js academyPlan),
// the pilot against an easy AI side, no fog. `part`: sfacademyparts.js.
function academySetup(part) {
  const plan = academyPlan(),
    side = k => FACTIONS.find(f => String(f).toUpperCase() === k),
    own = side(plan.side) || FACTIONS[0];
  return {
    fog: false,
    teamFactions: [own, side(plan.enemy) || FACTIONS.find(f => f !== own)],
    players: [
      { human: true, team: 0, color: SLOT_COLORS[0], auto: false },
      { human: false, team: 1, difficulty: 'easy', color: SLOT_COLORS[1], auto: false }
    ],
    spaceBattlefront: true,
    starfighterMode: 'flight_academy',
    sfOptions: { academy: part || 'basic' }
  };
}
const ATTRACT_AI_PLAYERS = [
  [0, 'BasicRebel'],
  [6, 'AI_Player_Underworld']
];
const audio = new Audio();
let spareRenderer = null;

let pristine = null;
const menuTexts = ['menuTitle', 'menuBody', 'resumeBtn'];
function notePage() {
  pristine ||= { body: new Set(document.body.children), hud: $('hud').cloneNode(true), menu: menuTexts.map(id => $(id).innerHTML) };
}
const hudButtons = () => {
  $('menuBtn').onclick = () => window.game?.toggleMenu();
};
function resetPage() {
  audio.reset();
  resetLighting();
  if (!pristine) return;
  for (const el of [...document.body.children]) if (!pristine.body.has(el) && !el.hasAttribute('data-page')) el.remove();
  const hud = $('hud'),
    fresh = pristine.hud.cloneNode(true);
  hud.replaceWith(fresh);
  pristine.body.delete(hud);
  pristine.body.add(fresh);
  hudButtons();
  menuTexts.forEach((id, i) => {
    $(id).innerHTML = pristine.menu[i];
  });
  $('view').replaceChildren();
  for (const id of ['menu', 'lobby']) $(id).classList.add('hidden');
  document.body.classList.remove('attract', 'cinematic', 'sbf-cinematic', 'commandbar-hidden', 'hud-hidden', 'shooter-on', 'space-shooter-on', 'ss-fly', 'letterboxed', 'original-hud', 'track-cam');
  document.documentElement.style.removeProperty('--letterbox');
}
// A finished game can still be pointed at after it ends: by work it started that never finishes (a wait on a promise
// that is never settled) or a callback kept somewhere shared. Each such holder kept its whole battle or galaxy, a
// gigabyte or more in a large one, and over a long campaign the page ran into its memory limit. So the game lets go
// of everything it holds: a holder keeps only an empty shell. Plain values stay, for code that asks whether it is over.
function forgetParts(g) {
  g.ended = true;
  for (const k of Object.keys(g)) {
    const v = g[k];
    if (v && (typeof v === 'object' || typeof v === 'function'))
      try {
        g[k] = null;
      } catch {}
  }
}

function endGame(next) {
  const g = window.game;
  if (g) {
    try {
      g.dispose(!['land', 'galactic', 'multiplayer'].includes(next));
    } catch (e) {
      console.warn('ending the game', e);
    }
    // movie players own a decoder thread, whose message handler keeps the whole game alive until it is stopped
    for (const part of [g.tacticalMovies, g.movies, g.tutorialFx, g.sandbox]) {
      try {
        part?.dispose?.();
      } catch (e) {
        console.warn('ending the game', e);
      }
    }
    for (const dlg of [g.summary, g.campaignScore, g.tutorialDialog]) {
      try {
        dlg?.close?.();
      } catch {}
    }
    disposeObjectivePanel(g);
    forgetParts(g);
  }
  window.game = null;
  releaseKeptPictures();
  resetPage();
}

const STAGES = {
  'Loading map': [0, 0.05],
  'Loading models': [0.05, 0.14],
  'Loading animations': [0.14, 0.21],
  'Preparing effects and shaders': [0.21, 0.44],
  'Loading ships': [0.44, 0.97],
  'Preparing the battle': [0.97, 0.98],
  'Waiting for the other players': [1, 1]
};
let stageNow = null;

function mark(stage) {
  const log = (window.loadLog ||= []);
  if (log.at(-1)?.[1] !== stage) log.push([Math.round(performance.now()), stage]);
}

function watchBoot(done) {
  const STALL = 20000;
  let seen = 0,
    since = performance.now(),
    told = false;
  const timer = setInterval(() => {
    const log = window.loadLog || [];
    if (log.length !== seen) {
      seen = log.length;
      since = performance.now();
      told = false;
      return;
    }
    if (told || performance.now() - since < STALL) return;
    told = true;
    console.warn(`Loading has not moved for ${Math.round((performance.now() - since) / 1000)} s, waiting on: ${log.at(-1)?.[1] || 'start'}`, {
      files: pendingFiles(),
      serviceWorker: !!navigator.serviceWorker?.controller,
      log: log.slice(-8)
    });
  }, 2000);
  done.finally(() => clearInterval(timer));
}

function progress(text, frac) {
  mark(String(text).replace(/\s*\(\d+\/\d+\)$/, ''));
  $('loadText').textContent = text;
  if (frac !== undefined) $('loadBar').style.width = Math.round(frac * 100) + '%';
  const screen = activeLoadScreen();
  if (screen) {
    const st = screen.staged && Object.entries(STAGES).find(([k]) => text.startsWith(k));
    const begun = st && st[0] !== stageNow && frac === 1;
    if (st) stageNow = st[0];
    if (st) loadProgress(st[1][0] + (st[1][1] - st[1][0]) * (begun ? 0 : (frac ?? 0)));
    else if (!screen.staged && frac !== undefined) loadProgress(frac);
  }
}

function choices(el, options, initial, onPick) {
  let current = initial;
  for (const [value, label] of options) {
    const b = document.createElement('button');
    b.textContent = label;
    b.classList.toggle('on', value === current);
    b.onclick = () => {
      current = value;
      for (const c of el.children) c.classList.toggle('on', c === b);
      onPick?.(value);
    };
    el.appendChild(b);
  }
  return () => current;
}

const BENCH_SECONDS = 60;
const TICK = 1 / 30;
const STARFIGHTER_FPS = 60;
const PREBUILD_SECONDS = 60;
const WARM_BATCH = 48;

class Game {
  constructor(setup) {
    this.setup = setup;
    if (setup.orbitalSpace && setup.orbitalRTS && setup.net) this.planetaryHost = window.parent.game;
    this.audio = audio;
    this.paused = false;
    this.speed = setup.net || setup.benchmark || setup.attract ? 1 : tacticalSpeed();
    this.over = false;
    this.last = performance.now();
    this.frame = this.frame.bind(this);
  }

  async start() {
    try {
      return await this.startBattle();
    } finally {
      this.loadingWorker?.terminate();
      this.loadingWorker = null;
    }
  }

  async startBattle() {
    const { mapFile, credits, popCap, teamFactions } = this.setup;
    if (this.setup.net && !this.setup.attract) this.stopBeacon = loadBeacon(this.setup.net);
    $('lobby').classList.add('hidden');
    if (!this.setup.attract) showSplash();
    progress('Loading map', 0);
    // (a battle on its own thread starts it now: it loads the game data and the fleets' art while this page loads)
    if (wantsThread(this.setup)) (this.sfThread = new SfBattleLink(this)).prepare();
    else if (!this.setup.attract) dropSpareBattleThread();
    const map = await loadMap(mapFile, { teams: teamFactions.length, instant: !!this.setup.instant, packed: this.setup.dynamicMap });
    ensureMissionPlayers(this.setup, map);
    startEnvironment(map, this.setup);
    audio.useAudioMode('Space');
    this.map = map;
    Game.loading = this;
    if (this.setup.starfighterMode) await chooseVariant(this.setup, map);
    await this.showLoading(map);
    const spaceShooter = spaceShooterWanted(this.setup);
    const networkBattle = !!this.setup.net && !this.setup.orbitalSpace && !spaceShooter;
    this.workerMode = networkBattle || (this.wantsWorker() && !spaceShooter);
    const remoteBattle = networkBattle && this.setup.net.me !== 0;
    if (this.workerMode && this.setup.campaign && !remoteBattle) {
      const { prepareBattleWorker } = await import('./game/spacemirror.js');
      prepareBattleWorker(this);
    }

    const stationType = (f, marker = null) => skirmishStation(f, marker) || (!marker && isDynamic(mapFile) ? dynamicMapStation(f, map) : null);
    const factions = (this.artFactions = [...new Set(teamFactions)]);
    const names = (this.artNames = new Set()),
      seen = (this.artSeen = new Set()),
      later = [];
    const instant = this.setup.instant,
      bare = instant || this.setup.sandbox;
    if (instant)
      for (const army of instant.armies || [])
        for (const pick of army || []) for (const type of shipsOf(db.type(pickName(pick)))) modelsForType(type, factions, names, seen, null);
    if (!this.setup.attract && !this.setup.campaign && !bare)
      for (const f of factions) modelsForType(stationType(f), factions, names, seen, later);
    const cb = this.setup.campaign;
    if (cb)
      for (const n of [
        cb.defender.station,
        ...(cb.defender.orbital || []).map(o => o.type ?? o),
        ...(cb.planetWeapons || []),
        ...cb.attacker.units.map(u => u.type),
        ...cb.defender.units.map(u => u.type)
      ]) {
        const t = db.type(n);
        if (t) modelsForType(t, factions, names, seen, later);
      }
    if (cb)
      for (const t of await storyTypes(
        [...(cb.storyPlots || []).map(p => p.name), this.setup.tacticalStoryPlot, 'SANDBOX_STANDARD.XML'].filter(Boolean)
      ))
        modelsForType(t, factions, names, seen, later);
    if (this.setup.restore)
      for (const n of restoreEntityTypes(this.setup.restore)) {
        const t = db.type(n);
        if (t) modelsForType(t, factions, names, seen, later);
      }
    if (!this.setup.attract && !this.setup.campaign && !bare)
      for (const f of factions)
        for (const k of ['Standalone_Space_Maps_Special_Weapon_A', 'Standalone_Space_Maps_Special_Weapon_B']) {
          const t = db.faction(f) && db.type(db.faction(f).str(k).trim());
          if (t) modelsForType(t, factions, names, seen, later);
        }
    const isPad = t => isBuildPadType(t);
    for (const o of map.objects) modelsForType(o.type, factions, names, seen, isPad(o.type) ? null : later);
    if (this.setup.attract)
      for (const t of await scriptTypes(map.objects.map(o => o.type.str('Lua_Script').trim()))) modelsForType(t, null, names, seen, null);
    const tacticalWeapons = [...seen].filter(isTacticalSuperweapon),
      superweaponAssets = new Set();
    if (tacticalWeapons.length)
      for (const o of map.objects)
        if (isSuperweaponTarget(o.type))
          for (const tag of ['Death_Explosions', 'Death_By_TSW_Replacements'])
            for (const n of o.type.list(tag)) {
              const t = db.type(n);
              if (t) modelsForType(t, factions, superweaponAssets, new Set(), null);
            }
    for (const name of superweaponAssets) names.add(name);
    if (!this.setup.attract && !bare)
      for (const o of map.objects) {
        if (!/^TEAM_\d\d_/i.test(o.type.name) || !o.type.has('Marker_For_Specific_Object_Type')) continue;
        for (const f of factions) {
          const t = stationType(f, o.type);
          if (t) modelsForType(t, factions, names, seen, later);
        }
      }
    // What the stations can build loads before the battle or when it is queued (see preloadBudget). Anything else a
    // side can field (a script spawn, a reserve, a station variant a script swaps in) loads when it first appears: a mod
    // like Thrawn's Revenge has close to 900 such types, most of them galactic conquest units no skirmish uses.
    for (const env of map.environments || []) for (const s of (this.setup.starfighterMode ? sfSky(map, env) : env).skydomes) names.add(s.str('Space_Model_Name'));
    {
      const b = db.constants.str('WaypointFlagModelName').trim();
      if (b) names.add(b);
    }
    if (this.setup.starfighterMode) {
      const sfSeen = new Set();
      for (const fac of this.setup.teamFactions || []) {
        const fl = fleetForFaction(fac);
        for (const k of fleetTypes(fl, { command: sfModeKey(this.setup.starfighterMode) === 'bf2_fleet_battle' })) {
          const t = db.type(k);
          if (t) modelsForType(t, null, names, sfSeen);
        }
      }
    }
    await preloadModels(names, (d, n) => progress(`Loading models (${d}/${n})`, d / n));
    await Promise.all(
      [...superweaponAssets].filter(n => n && !getModelData(n)).map(n => Promise.resolve(loadParticles(n)).catch(() => null))
    );
    progress('Loading animations', 1);
    this.artClips = new Set(
      (await findFiles('MODELS\\\\[^\\\\]*_(IDLE|DIE|DEPLOY|UNDEPLOY|BUILD)_00\\.ALA$')).map(n => n.split('\\').pop())
    );
    await this.loadClips(names);
    await Promise.all([this.loadSuperweaponClips(tacticalWeapons), loadSuperLaserAnimations()]);

    const previousRenderer = spareRenderer;
    spareRenderer = null;
    this.renderer = await Renderer.create($('view'), previousRenderer, this.setup.attract);
    if (this.renderer.gpu) this.renderer.gpu.sceneName = this.setup.attract ? 'space menu' : 'space battle';
    window.applyGraphics(this.renderer);
    if (/[?&]gfxinfo/.test(location.search)) {
      const tag = $('buildTag'),
        g = this.renderer.gpu,
        v = /Version\/([\d.]+)/.exec(navigator.userAgent);
      if (tag) tag.classList.add('always');
      if (tag)
        tag.textContent +=
          ' | ' +
          (g ? 'webgpu' + (g.bundles ? '' : ' nobundle') : 'webgl' + (navigator.gpu ? ' (webgpu here)' : '')) +
          (dxtSupported() ? ' dxt' : ' no-dxt') +
          ' | ' +
          (v ? 'v' + v[1] : 'no version');
    }
    this.renderer.setEnvironment(this.setup.starfighterMode ? sfSky(map) : map.environment);
    progress('Preparing effects and shaders', 1);
    const warmFrom = performance.now();
    const query = new URLSearchParams(location.search),
      warm = !query.has('nowarm');
    await this.renderer.shotModels.prepareSpace(seen);
    if (warm) await this.warmUp(names).catch(e => console.warn('warm-up', e));
    const cap = +query.get('preload');
    const budget = preloadBudget({
      capMB: cap,
      net: !!this.setup.net,
      attract: !!this.setup.attract,
      benchmark: !!this.setup.benchmark,
      battlefront: spaceShooter
    });
    if (this.setup.benchmark) {
      this.benchFleets = new Map(factions.map(f => [f, benchFleet(f, this.setup.benchPads)]));
      const want = new Set();
      for (const fleet of this.benchFleets.values())
        for (const t of fleet) {
          want.add(t);
          for (const k of ['Squadron_Units'])
            for (const n of t.list(k)) {
              const u = db.type(n);
              if (u) want.add(u);
            }
        }
      later.splice(0, later.length, ...later.filter(t => want.has(t)));
    }
    // a type something else already walked has its models loaded with the rest, even if a station can also build it
    later.splice(0, later.length, ...later.filter(t => !seen.has(t)));
    this.artState = new Map();
    for (const t of later) this.artState.set(t, 'later');
    const total = later.length;
    while (later.length && textureBytes() < budget) {
      const batch = later.splice(0, 6),
        done = total - later.length - batch.length;
      progress(`Loading ships (${done}/${total})`, done / total);
      await this.fetchArt(batch, false, warm).catch(e => console.warn('preload', e));
      for (const t of batch) this.artState.set(t, 'here');
    }
    diag.warmUpMs = Math.round(performance.now() - warmFrom);
    diag.preloaded = { types: total - later.length, later: later.length, textureMB: Math.round(textureBytes() / 1048576) };
    this.recording = this.shouldRecord();
    if (this.recording && this.setup.seed === undefined) this.setup.seed = (Math.random() * 4294967296) >>> 0;
    if (this.setup.net || this.recording) {
      resetEntityIds();
      seedSim(this.setup.seed >>> 0);
    }
    if (spaceShooter) this.setup.fog = false;
    if (!this.setup.campaign) startUnitNames(this.setup.seed ?? simSeed());
    const world = (this.world = new World({
      scene: this.renderer.scene,
      fx: this.renderer,
      audio,
      map,
      battleEra: this.setup.battleEra,
      carrierFighters: this.setup.carrierFighters
    }));
    // (for what each page works out by itself and all must have alike: the set-up's, which every page of a battle has)
    world.battleSeed = (this.setup.seed ?? Math.random() * 4294967296) >>> 0;
    // in multiplayer the host's Fighter size counts for everyone: hits are worked out on the host
    if (spaceShooter) world.craftScale = Math.max(1, Math.min(4, +(this.setup.craftScale ?? spaceCfg.size) || 1));
    world.colorize = colorizes(this.setup);
    world.bring = type => {
      this.bring(type);
    };
    // set before the script host starts: it wraps this handler (kills reach STORY_TACTICAL_DESTROY and Lua death events),
    // and an assignment after its async start would drop that wrapper
    world.onEvent = (kind, data) => this.onEvent(kind, data);
    this.mirrorCampaign = this.workerMode && !!this.setup.campaign;
    if (wantsThread(this.setup)) {
      this.sfThread ||= new SfBattleLink(this);
      this.noSave = true; // (the page has only its copy of the battle)
    }
    // Space Battlefront mode in multiplayer: the host runs the battle, the other pages mirror it (game/spacenet.js)
    this.netClient = !!spaceShooter && this.setup.shooterNet?.role === 'client';
    if (!this.workerMode && !this.sfThread && !this.netClient && !new URLSearchParams(location.search).has('noscripts'))
      this.scriptsReady = ScriptHost.create(this)
        .then(h => {
          this.scripts = h;
          world.scripts = h;
          if (h && new URLSearchParams(location.search).has('noplans')) h.plansOff = true;
          if (h && !this.setup.net) h.budgetMs = 4;
        })
        .catch(e => console.warn('scripts', e));
    world.lateArt = unit => this.lateArt(unit);
    world.artReady = type => {
      if (this.lock) return true;
      const st = this.artState.get(type);
      return st === undefined || st === 'here';
    };
    world.autofire = !this.setup.net && !!window.autofireDefault;
    const teams = teamFactions.map((f, i) => world.addTeam(new Team(i, f)));
    let bots = 0;
    // A starfighter battle joined while it is being fought (sfnet.js) has every pilot the host's battle has now.
    const sfn = this.setup.sfNet,
      netted = this.setup.net || sfn,
      netMe = this.setup.net ? this.setup.net.me : sfn?.me;
    (sfn && this.setup.sfNetPlayers ? this.setup.sfNetPlayers : this.setup.players).forEach((cfg, i) => {
      const p = world.addPlayer(
        new Player(cfg.id ?? i, teams[cfg.team], {
          human: !!cfg.human,
          credits,
          popCap,
          color: cfg.color ? new THREE.Color(cfg.color) : null,
          difficulty: cfg.difficulty,
          faction: cfg.faction,
          name: cfg.human || cfg.name ? (netted ? cfg.name || 'Player' : 'You') : `Bot ${++bots}`
        })
      );
      if (cfg.human && cfg.peer !== undefined && cfg.peer !== null) p.peer = cfg.peer;
      // a campaign battle's computer side plays the AI player type the campaign gives it
      if (!cfg.human && cfg.aiPlayerType) p.aiPlayerType = cfg.aiPlayerType;
      // Space Battlefront multiplayer runs without lockstep: the page's player is the slot of its peer, when the lobby
      // gave the slots peers (a direct join plays the host's slot alongside the host)
      const sn = !netted && this.setup.shooterNet,
        me = sn ? sn.me : netMe,
        mine = netted || (sn && (cfg.peer !== undefined || cfg.peers)) ? cfg.peer === me || !!cfg.peers?.includes(me) : true;
      // a player who joined a running Battlefront battle plays on a seat's player, which may be a computer player
      if ((cfg.human || (sn && cfg.peers?.includes(me))) && mine) this.human = p;
      else if (cfg.human && this.setup.net?.spectators?.includes(this.setup.net.me) && !this.human) {
        this.human = p;
        this.spectator = true;
      }
      if (cfg.human && this.setup.net) p.autofire = !!cfg.autofire;
    });
    if (!this.human && this.setup.shooterNet?.spectator) this.human = world.players[0];
    if (this.setup.spectate || (!this.setup.campaign && this.setup.net?.spectators?.includes(this.setup.net.me))) {
      this.observer = true;
      this.spectator = true;
      this.human = world.players[0];
    }
    await Promise.all(
      world.players
        .filter(p => !p.human || (spaceShooter && !p.team.mapSide))
        .map(async p => {
          p.adjust = await difficultyAdjustment(p.factionName, p.difficulty || 'medium').catch(() => null);
        })
    );
    const human = this.human;
    audio.human = human;
    world.viewer = human;
    world.fog = this.setup.fog !== false;
    world.fotgAI = !!this.setup.spaceBattlefront && !spaceShooter;
    // (a Starfighter battle with other pilots counts as networked: its setup has no Cheats option, so they stay off)
    world.cheats = cheatsAllowed(this.setup, !!(this.setup.net || this.setup.sfNet));
    applyBattlePopulation(world, this.setup.popFree, faction => world.players.filter(p => p.factionName?.toUpperCase() === faction));

    world.skirmish = !this.setup.attract && !this.setup.benchmark && !this.setup.campaign && !this.setup.instant && !this.setup.sandbox;
    world.campaign = !!this.setup.campaign;
    world.tacticalRules = setTacticalRules({
      campaign: !!this.setup.campaign,
      linked: !!(this.setup.linkedTactical || this.setup.campaign?.linked),
      skirmish: !!this.setup.campaign?.skirmishRules,
      corrupted: (this.setup.campaign?.corruption ?? -1) !== -1
    });
    await installTacticalBattle(this);
    if (this.mirrorCampaign) {
      // The battle thread runs the superweapons; a press of the page's button goes to it as a command.
      const manager = world.tacticalSuperweapons;
      manager.command = (unit, player, sound = true) => {
        if (unit.dead || unit.player !== player) return false;
        if (sound) audio.play(unit.type.str('TSW_SFXEvent_GUI_Bttton_Press'));
        this.command({ c: 'superweapon', u: [unit.id] });
        return true;
      };
    }
    if (this.setup.campaign)
      for (const p of world.players)
        if (p.id >= 0 && this.setup.campaign.tech?.[p.factionName] !== undefined) p.campaignTech = this.setup.campaign.tech[p.factionName];
    this.placeArgs = [map, teams, stationType];
    this.placeMap(map, teams, stationType);
    if (this.setup.starfighterMode) {
      world.starfighterMode = new StarfighterMode(world, this.setup.starfighterMode, this.setup.sfOptions);
      // a page joining a host's battle takes the battle from the host (sfnet.js) instead of setting it up, and one whose
      // battle is on its own thread takes it from there (sfbattlelink.js)
      if (this.setup.sfNet?.role !== 'client' && !this.sfThread) world.starfighterMode.init();
      world.radarAlways = true;
      // (the hull shapes shots and crashes meet, and the craft's engines, made before the battle runs rather than on
      // each kind of ship's first hit or first flight: sim.js meshStepNormal, sfengines.js)
      const command = sfModeKey(this.setup.starfighterMode) === 'bf2_fleet_battle',
        kinds = (this.setup.teamFactions || []).flatMap(f => [...fleetTypes(fleetForFaction(f), { command })]).map(n => db.type(n)).filter(Boolean),
        modelOf = t => getModelData(t.str('Space_Model_Name')),
        craft = kinds.flatMap(t => t.list('Squadron_Units').map(n => db.type(n)).filter(Boolean)).map(modelOf);
      warmSolids([...kinds.map(modelOf), ...craft, ...world.units.map(u => u.rawModel), ...(world.sfScenery || []).map(o => o.rawModel)]);
      for (const m of craft) craftEngines(m);
    }
    if (this.setup.instant) {
      this.instant = new InstantBattle(this, this.setup.restore ? new Map() : placeInstantBattle(world, teams, this.setup));
      world.radarAlways = true;
    }
    if (this.setup.sandbox) world.radarAlways = true;
    if (this.setup.campaign) {
      const cbk = this.setup.campaign;
      await loadBlackMarket();
      cbk.attacker.units = cbk.attacker.units.map(u => ({ ...u, type: db.type(u.type) })).filter(u => u.type);
      cbk.defender.units = cbk.defender.units.map(u => ({ ...u, type: db.type(u.type) })).filter(u => u.type);
      if (spaceShooter) world.conquestFleet = new ConquestFleet(world);
      this.campaignBook = placeCampaignBattle(world, map, teams, cbk);
      // After placement a joining page takes its flights directly from the host.
      if (this.netClient) world.conquestFleet = null;
      giveEntryMarkersToAttacker(world, cbk);
      world.overrunSides = [teams[cbk.attacker.team], teams[cbk.defender.team]];
      this.retreat = this.spaceRetreat(cbk);
      placeCampaignSpecialWeapons(world, map.objects, cbk, faction => {
        if (!db.faction(faction)) return null;
        const t = world.addTeam(new Team(world.teams.length, db.faction(faction).name));
        t.mapSide = true;
        return world.addPlayer(new Player(world.players.length, t, { credits: 0, name: db.faction(faction).name }));
      });
      for (const p of world.players)
        if (p.id >= 0)
          giveFreeUpgrades(
            cbk.upgrades?.[p.factionName]?.space,
            p.factionName,
            t => p.upgrades.has(t.name.toUpperCase()),
            t => world.applyUpgrade(p, t)
          );
      this.campaignBook.called = new Map();
      world.market = cbk.blackMarket || {};
      if (cbk.abilityOverrides && Object.keys(cbk.abilityOverrides).length) world.powerOverrides = JSON.parse(JSON.stringify(cbk.abilityOverrides));
      // the factions whose reinforcements a campaign story turned off
      if (cbk.reinforcementsOff?.length) {
        world.reinforcementsOff = new Set(cbk.reinforcementsOff.map(f => String(f).toUpperCase()));
        this.reinforcementsEnabled = Object.fromEntries([...world.reinforcementsOff].map(f => [f, false]));
      }
      if (cbk.treasury) {
        world.tacticalSessions = [];
        for (const p of world.players) {
          const t = p.id >= 0 && cbk.treasury[String(p.factionName).toUpperCase()];
          if (!t) continue;
          const cap = !cbk.skirmishRules && Number.isFinite(t.cap) ? t.cap : Infinity;
          if (!t.ai) {
            p.credits = t.credits;
            p.creditCap = cap;
            world.tacticalSessions[p.id] = { ai: false };
            continue;
          }
          p.credits = t.share;
          p.creditCap = Math.max(0, cap - Math.max(0, t.credits - t.share));
          world.tacticalSessions[p.id] = {
            ai: true,
            reserve: Math.max(0, t.credits - t.share),
            released: 0,
            adjust: t.adjust ?? 1,
            parts: t.parts || []
          };
        }
      }
    }
    const loaded = this.setup.restore ? restore(this, this.setup.restore) : null;
    if (loaded && this.campaignBook) restoreSpaceCampaign(this, this.setup.restore, loaded.refs);
    this.savedThing =
      loaded &&
      (r => {
        const [e, n] = String(r).split('.'),
          x = loaded.refs.get(e) || null;
        return n === undefined ? x : x?.fighters?.[+n] || null;
      });
    if (loaded && this.retreat && this.setup.restore.battle.retreat)
      this.retreat.restore(this.setup.restore.battle.retreat, this.savedThing);
    if (loaded) this.loadedSave = { save: this.setup.restore, refs: loaded.refs };
    this.ais =
      this.setup.benchmark || this.workerMode || this.setup.starfighterMode || this.netClient
        ? []
        : this.setup.attract
          ? await this.attractAIs(world)
          : world.players.filter(p => (!p.human || spaceShooter) && !p.team.mapSide).map(p => new SkirmishAI(world, p, p.difficulty));
    world.goals =
      this.workerMode || this.setup.starfighterMode || this.netClient || new URLSearchParams(location.search).has('oldai')
        ? null
        : new SpaceGoals(world, () => this.ais);
    this.freeStores = [];
    if (!new URLSearchParams(location.search).has('nofreestore'))
      for (const ai of this.ais) {
        this.freeStores.push(
          aiFreeStore(ai.player.factionName, ai.player.aiPlayerType)
            .then(async fs => {
              for (let n = 0; n < 200 && !this.scripts; n++) await new Promise(r => setTimeout(r, 100));
              if (this.scripts && fs.space) this.scripts.freeStore(ai.player, fs.space, () => ai.mine().filter(e => !e.aiPlan), ai);
            })
            .catch(() => {})
        );
      }
    this.ai = this.ais[0];
    await loadBlobMaterials().catch(() => null);
    await loadPrioritySets().catch(e => console.warn('targeting priorities not loaded', e));
    await loadGameFonts();
    await loadDialogs().catch(() => null);
    this.losses = new Map();
    this.renderer.setSelectionArt(human.faction);
    this.hudAssets = await loadHudAssets(human.factionName).catch(e => {
      console.warn('command bar', e);
      return null;
    });
    // the Unlocked camera lens (clip planes) the cinematic shot camera and scripted cinematics draw through
    this.tacticalCameraData ||= await loadTacticalCameraData().catch(() => null);
    this.cine = new Cinematic(this);
    this.menus = new Menus(this);
    this.advisor = new Advisor(this);
    this.ui = new UI(this);
    if (this.hudAssets) this.superweaponHUD = new TacticalSuperweaponHUD(this, this.hudAssets);
    // (a Starfighter mode shows its own PAUSED notice, so the RTS Game Paused shell stays away there)
    if (this.hudAssets && !this.setup.starfighterMode) this.pauseShell = new TacticalPauseShell(this, this.hudAssets.comps);
    if (this.ui.bar && this.superweaponHUD) this.ui.bar.covers = [{ node: this.superweaponHUD.button, build: false }];

    const rig = this.renderer.rig;
    rig.bounds = { minX: world.min.x, minY: world.min.y, maxX: world.max.x, maxY: world.max.y };
    rig.setSpec(
      await loadTacticalCamera('Space_Mode', {
        pitchDefault: 50,
        pitchMin: -10,
        pitchMax: 85,
        pitchZoomedIn: 50,
        pitchZoomBegin: -1,
        yawDefault: 0,
        fovDefault: 55,
        fovMin: 55,
        fovMax: 55,
        fovPerUnit: 0,
        distDefault: 1000,
        distMin: 200,
        distMax: 1900,
        distPerUnit: 500
      })
    );
    if (human.station) {
      rig.x = human.station.x;
      rig.y = human.station.y;
    }
    const fleet = this.instant?.fleets.get(human.team);
    if (fleet) {
      rig.x = fleet.center.x;
      rig.y = fleet.center.y;
    }
    if (this.campaignBook) {
      const a = this.campaignBook.anchors[human.team.id];
      if (a) {
        rig.x = a.x;
        rig.y = a.y;
      }
    }
    rig.home = { x: rig.x, y: rig.y, dist: rig.dist, yaw: rig.yaw, pitch: rig.pitch, fovH: rig.fovH };
    if (loaded) restoreView(this, this.setup.restore, loaded.refs);
    if (this.setup.keepView) Object.assign(rig, this.setup.keepView);
    const tracks = tag => {
      const t = human.faction.tuples(tag).find(t => t[0].toUpperCase() === 'SPACE');
      const ev = t && db.music.get(t[1].toUpperCase());
      return ev ? ev.list('Files') : [];
    };
    this.music = { ambient: tracks('Music_Event_List_Ambient'), battle: tracks('Music_Event_List_Battle'), mode: '', check: 0 };
    if (this.setup.attract) {
      const menu = db.music.get('MAIN_MENU_MUSIC_EVENT'),
        files = menu ? menu.list('Files') : [];
      this.music = { ambient: files, battle: files, mode: '', check: 0 };
    }
    // (a starfighter battle has music of its own)
    if (world.starfighterMode && !this.setup.attract) this.sfMusic = new SfMusic(this, audio);
    else this.setMusic(this.music.ambient.length ? 'ambient' : 'battle');
    const audioXml = await fetchText('Data/XML/Audio.xml').catch(() => null);
    const peace = audioXml && /<Music_Space_Battle_To_Ambient_Peace_Seconds>\s*([\d.]+)/i.exec(audioXml);
    this.music.peace = peace ? parseFloat(peace[1]) : 15;

    const icon = iconUrl(human.faction.str('Icon_Name'));
    $('factionIcon').innerHTML = icon ? `<img src="${icon}">` : '';
    if (this.setup.benchmark) this.startBenchmark(this.setup.benchmark);
    if (new URLSearchParams(location.search).has('spaceprobe'))
      import('./game/spaceprobe.js').then(P => {
        this.probeStart = P.battleSnapshot(this);
        window.spaceProbe = steps => P.spaceProbe(this, steps);
      });
    if (warm) await this.warmFrames().catch(e => console.warn('warm frames', e));
    await this.scriptsReady;
    const savedScripts = this.scripts && this.setup.restore?.battle?.scripts;
    if (this.scripts && !savedScripts)
      await this.scripts
        .prime()
        .then(() => this.scripts.compileAll(3000))
        .catch(e => console.warn('scripts', e));
    if (savedScripts) await this.scripts.compileAll(3000).catch(e => console.warn('scripts', e));
    if (this.mirrorCampaign) await installCampaignStoryView(this);
    else await TacticalStoryHost.create(this, this.scripts, { restoring: !!savedScripts });
    if (savedScripts) {
      try {
        restoreBattleScripts(this, savedScripts, null, this.savedThing);
      } catch (error) {
        console.warn('the saved scripts could not be put back, they start over:', error);
        await this.scripts.prime().catch(e => console.warn('scripts', e));
      }
    }
    if (this.workerMode) {
      const { SpaceMirror } = await import('./game/spacemirror.js');
      this.mirror = remoteBattle ? SpaceMirror.headless(this) : new SpaceMirror(this, this.loadedSave);
      progress('Preparing the battle', 1);
      await this.mirror.whenReady;
    }
    if (this.setup.net) await this.prepareLockstep();
    if (this.setup.sfNet) {
      const cfg = this.setup.sfNet;
      // ?sfhost=<room>: a starfighter battle hosted straight from a link opens its own room on the relay
      if (!cfg.session && cfg.room) {
        cfg.session = new NetSession();
        await cfg.session.connect(cfg.room, { host: true, name: cfg.name || 'Host', gated: true });
        cfg.me = 0;
      }
      this.sfNet = new SfNet(this, cfg);
      if (wantsCopyWorker(this.sfNet)) new SfCopyLink(this.sfNet);
      this.sfNet.start();
      // The host's page runs the battle for everyone: it keeps stepping while its tab is hidden (see missedFrame).
      if (cfg.role === 'host') this.missTicker = ticker(TICK * 1000, () => this.missedFrame());
    }
    if (this.sfThread) {
      progress('Preparing the battle', 1);
      try {
        await this.sfThread.start();
      } catch (e) {
        // (a battle left while it loads stops here)
        if (this.over) return;
        // the battle loads again, run on the page
        console.warn('The battle thread did not start: the battle runs on the page.', e);
        dropLoadScreen();
        Game.loading = null;
        window.game = this;
        stageStart({ ...this.setup, sfThread: false });
        return;
      }
    }
    if (world.starfighterMode) await this.renderer.readySfBackdrop(world).catch(e => console.warn('background battle', e));
    if (this.over) return;
    if (!this.setup.attract) hideSplash();
    // (the main menu is up: a battle thread gets the game data ready for the next battle fought alone)
    else setTimeout(() => !this.over && spareBattleThread(), 2000);
    if (this.setup.replay) this.message('Replaying a recorded battle. It pauses at the moment the bug report was made.', 'good');
    $('loading').classList.add('hidden');
    $('hud').classList.remove('hidden');
    if (this.setup.benchmark) this.bench.restart();
    else if (loaded) {
      this.message(`Loaded: ${this.setup.restore.name}`, 'good');
      if (loaded.missing.length)
        this.message(`${loaded.missing.length} saved item(s) no longer exist in the game data and were left out`, 'bad');
    } else if (this.setup.attract) this.startAttract();
    else if (this.observer) this.message(`${db.t(map.textId) || map.planet} — you are spectating this battle`, 'good');
    else if (this.world.skirmish && !this.setup.starfighterMode)
      this.message(`${db.t(map.textId) || map.planet} — destroy the enemy space station`);
    else if (this.instant) {
      this.message(`${db.t(map.textId) || map.planet} — the last fleet standing wins`);
      this.instant.intro();
    } else if (this.setup.sandbox) this.message(`${db.t(map.textId) || map.planet} — sandbox`);
    else if (this.campaignBook && (this.setup.campaign?.linked?.cinematic ?? 1) === 1) campaignIntro(this);
    // a loaded sandbox save gets its tools too (the sandbox state comes back from the save)
    if (this.setup.sandbox) this.sandbox = new Sandbox(this, spaceSandboxWorld(this));
    if (this.observer) this.spectatorView = new SpectatorView(this);
    this.reportView = this.spectatorView || (this.setup.benchmark || this.setup.attract ? null : new SpectatorView(this, 'space', { quiet: true }));
    if (spaceShooter && !this.observer) this.spaceShooter = new SpaceShooter(this);
    if (this.spaceShooter && this.setup.shooterNet) {
      this.spaceNet = new SpaceNet(this, this.setup.shooterNet);
      this.spaceShooter.net = this.spaceNet;
      this.spaceShooter.director.client = this.netClient;
      await this.spaceNet.start();
      if (this.netClient) {
        this.mirror = this.spaceNet.mirror;
        this.spaceNet.attach(this.spaceShooter);
      }
    }
    this.last = performance.now();
    requestAnimationFrame(this.frame);
    window.game = this;
    this.diag = diag;
    diag.attach(this.renderer.renderer, () => ({
      units: this.world.units.length,
      shots: this.world.projectiles.length,
      particles: this.renderer.particles.length,
      time: +this.world.time.toFixed(0)
    }));
    Game.loading = null;
    await this.endLoading();
  }

  restartAttract() {
    const w = this.world;
    for (const u of w.units) if (!u.dead && (u.player.id >= 0 || u.mapIndex !== undefined)) w.removeUnit(u);
    for (const q of w.squads) q.dead = true;
    w.units = w.units.filter(u => !u.dead);
    w.unitGridN = Infinity;
    w.squads = [];
    w.projectiles = [];
    w.pendingShots.length = 0;
    for (const t of w.teams) t.station = null;
    this.placeMap(...this.placeArgs, true);
    this.startAttract();
  }

  dispose(keep = false) {
    this.loadingWorker?.terminate();
    this.loadingWorker = null;
    this.modeSuspended = true;
    this.over = true;
    clearInterval(this.attractCycle);
    this.missTicker?.stop();
    this.sfNet?.stop();
    this.sfCopy?.stop();
    this.sfThread?.stop();
    this.spaceNet?.dispose();
    if (!this.planetaryHost) this.lock?.close();
    if (this.mirror?.worker) this.mirror.stop();
    this.world?.paths?.stop?.();
    this.front?.dispose();
    this.cine?.stop();
    if (this.menus) while (this.menus.stack.length) this.menus.stack.pop().close();
    this.spaceShooter?.dispose();
    this.spaceShooter = null;
    this.ui?.destroy();
    this.spectatorView?.destroy();
    this.spectatorView = null;
    this.reportView?.destroy();
    this.reportView = null;
    this.bench?.dispose();
    this.bench = null;
    releaseTacticalSpeech(this);
    // (the craft models a Starfighter battle built ahead: sfcraftstock.js)
    if (this.craftStock) dropPrebuilt();
    diag.detach(this.renderer?.renderer);
    if (this.renderer) spareRenderer = this.renderer.dispose(keep);
    if (window.game === this) window.game = null;
  }

  // START_MOVIE from a battle story. `done` lets STORY_MOVIE_DONE fire; with the story on the battle thread there is
  // none here, and the view passes the end back to it.
  playStoryMovie(name, done) {
    const movies = (this.tacticalMovies ||= new TacticalMovies(this, { missing: new Map() }));
    // a full-screen movie over the command bar; the battle waits for it, as the original's movie mode does
    movies.canvas.style.zIndex = '70';
    movies.play(name, { skippable: true, pause: !this.setup?.net });
    movies.onFinish = typeof done === 'function' ? done : () => this.tacticalStory?.signal?.('STORY_MOVIE_DONE', name);
    return true;
  }

  playScriptMovie(name) {
    return (this.tacticalMovies ||= new TacticalMovies(this, { missing: new Map() })).play(name);
  }

  stopScriptMovie() {
    this.tacticalMovies?.stop();
  }

  scriptPlayer(name) {
    const w = this.world,
      f = this.setup.attract && w && db.faction(name);
    if (!f || f.bool('Is_Neutral')) return null;
    let p = w.players.find(q => q.factionName.toUpperCase() === f.name.toUpperCase());
    if (!p) {
      const t = w.addTeam(new Team(w.teams.length, f.name));
      p = w.addPlayer(new Player(w.players.length, t, { credits: 0, name: f.name }));
    }
    return p;
  }

  async attractAIs(world) {
    const factionOrder = [...db.factions.values()],
      out = [];
    for (const [index, playerType] of ATTRACT_AI_PLAYERS) {
      const faction = factionOrder[index],
        player = faction && world.players.find(p => p.id >= 0 && p.factionName.toUpperCase() === faction.name.toUpperCase());
      if (!player || !(await aiPlayerType(playerType))) continue;
      player.aiPlayerType = playerType;
      out.push(new SkirmishAI(world, player, player.difficulty));
    }
    return out;
  }

  startAttract() {
    const w = this.world;
    document.body.classList.add('attract');
    w.fog = false;
    this.cine.start();
  }

  async warmUp(names) {
    const R = this.renderer,
      gl = R.renderer;
    const files = await findFiles('MODELS\\\\P[A-Z]{0,2}_[^\\\\]*\\.ALO$').catch(() => []);
    const defs = await Promise.all(files.map(f => Promise.resolve(loadParticles(f.split('\\').pop())).catch(() => null)));
    for (const d of defs) if (d && d.emitters) for (const e of d.emitters) if (e.texture) loadTexture(e.texture, { repeat: false });
    progress('Preparing effects and shaders', 0.3);
    const park = new THREE.Group();
    this.artOnCard ||= new WeakSet();
    const upload = () =>
      eachTextureReady(t => {
        if (this.artOnCard.has(t) || !(t.image || t.mipmaps?.length)) return;
        this.artOnCard.add(t);
        try {
          gl.initTexture(t);
        } catch {}
      });
    // Built a batch at a time, each batch's textures sent to the GPU before the next is asked for: a story battle can
    // name over a thousand models, and asking for all their textures at once held every texture file in memory
    // together (about 2 GB on AotR's Endor), close to the page's heap limit.
    const all = [...names].map(n => getModelData(n)).filter(Boolean);
    for (let i = 0; i < all.length; i += WARM_BATCH) {
      for (const data of all.slice(i, i + WARM_BATCH))
        try {
          park.add(buildModel(data, { teamColor: this.warmColor() }).root);
        } catch {}
      await upload();
      await new Promise(r => setTimeout(r, 0));
      progress('Preparing effects and shaders', 0.3 + (0.5 * Math.min(all.length, i + WARM_BATCH)) / all.length);
    }
    await upload();
    progress('Preparing effects and shaders', 0.8);
    R.scene.add(park);
    try {
      gl.compile(R.scene, R.camera);
    } finally {
      R.scene.remove(park);
    }
  }

  async warmFrames() {
    const R = this.renderer,
      rig = R.rig,
      cam = R.camera,
      w = this.world;
    const keep = { x: rig.x, y: rig.y, dist: rig.dist, maxDist: rig.maxDist, far: cam.far, viewer: w.viewer };
    const span = Math.max(1000, w.max.x - w.min.x, w.max.y - w.min.y);
    rig.x = (w.min.x + w.max.x) / 2;
    rig.y = (w.min.y + w.max.y) / 2;
    rig.maxDist = Infinity;
    rig.dist = span * 1.1;
    cam.far = Math.max(cam.far, span * 4);
    cam.updateProjectionMatrix();
    w.viewer = null;
    try {
      dropPrebuilt();
      const need = new Map();
      for (const u of w.units) {
        if (u.dead || !u.garrison || !u.garrison.length || !u.player) continue;
        const color = u.player.id >= 0 ? u.player.color : null;
        const soon = Math.ceil(PREBUILD_SECONDS / Math.max(1, u.type.num('Spawned_Squadron_Delay_Seconds', 5)));
        for (const g of u.garrison) {
          const n = Math.min(soon, Math.max(0, (g.remaining >= 0 ? Math.min(g.want, g.remaining) : g.want) - g.live.length));
          if (!n || !g.type) continue;
          for (const name of g.type.has('Squadron_Units') ? g.type.list('Squadron_Units') : [g.type.name]) {
            const data = getModelData(db.type(name)?.str('Space_Model_Name'));
            if (!data) continue;
            let byColor = need.get(data);
            if (!byColor) need.set(data, (byColor = new Map()));
            byColor.set(color, (byColor.get(color) || 0) + n);
          }
        }
      }
      for (const [data, byColor] of need) for (const [color, n] of byColor) prebuildModel(data, color, n);
      R.fxParticles.prepare(R.renderer, cam);
      const next = async () => {
        await new Promise(r => {
          requestAnimationFrame(() => r());
          setTimeout(r, 100);
        });
        if (R.gpu) await R.gpu.settle();
      };
      for (let i = 0; i < 2; i++) {
        R.render(w, 0, null);
        await next();
      }
      R.instances?.prepare(R.renderer, cam);
      if (R.gpu) {
        await R.gpu.settle();
        R.render(w, 0, null);
        await next();
      }
    } finally {
      rig.x = keep.x;
      rig.y = keep.y;
      rig.dist = keep.dist;
      rig.maxDist = keep.maxDist;
      cam.far = keep.far;
      cam.updateProjectionMatrix();
      w.viewer = keep.viewer;
    }
  }

  loadClips(names) {
    const wanted = [];
    for (const m of names)
      for (const kind of ['IDLE', 'DIE', 'DEPLOY', 'UNDEPLOY', 'BUILD']) {
        const a = animName(m, kind);
        if (this.artClips.has(a)) wanted.push(a);
      }
    return Promise.all(wanted.map(loadALA));
  }

  async loadSuperweaponClips(types) {
    if (!types.length) return;
    this.superweaponClips ??= new Set((await findFiles('MODELS\\\\[^\\\\]*_ATTACK_\\d\\d\\.ALA$')).map(n => n.split('\\').pop()));
    await Promise.all(
      types
        .flatMap(superweaponClipNames)
        .filter(n => this.superweaponClips.has(n))
        .map(loadALA)
    );
  }

  warmColor() {
    if (this.human) return this.human.color;
    const c = (this.setup.players || []).find(p => p.color)?.color;
    return new THREE.Color(c || '#3686f2');
  }

  async fetchArt(types, gentle, gpu = true) {
    const R = this.renderer,
      gl = R.renderer,
      add = new Set();
    for (const t of types) modelsForType(t, this.artFactions, add, this.artSeen);
    const tactical = [...this.artSeen].filter(t => isTacticalSuperweapon(t) && add.has(t.str('Space_Model_Name')));
    if (tactical.length)
      for (const o of this.map.objects)
        if (isSuperweaponTarget(o.type))
          for (const tag of ['Death_Explosions', 'Death_By_TSW_Replacements'])
            for (const n of o.type.list(tag)) {
              const t = db.type(n);
              if (t) modelsForType(t, this.artFactions, add, this.artSeen);
            }
    const fresh = [...add].filter(n => n && !this.artNames.has(n));
    for (const n of fresh) this.artNames.add(n);
    await this.renderer.shotModels.prepareSpace(this.artSeen);
    if (!fresh.length) return;
    const breath = () => new Promise(r => requestAnimationFrame(() => r()));
    if (gentle)
      for (const n of fresh) {
        await preloadModels([n]);
        await breath();
      }
    else await preloadModels(fresh);
    await this.loadClips(fresh);
    await this.loadSuperweaponClips(tactical);
    if (tactical.length)
      await Promise.all(fresh.filter(n => !getModelData(n)).map(n => Promise.resolve(loadParticles(n)).catch(() => null)));
    if (!gpu) return;
    const park = new THREE.Group();
    for (const n of fresh) {
      const data = getModelData(n);
      if (!data) continue;
      try {
        park.add(buildModel(data, { teamColor: this.warmColor() }).root);
      } catch {}
      if (gentle) await breath();
    }
    park.traverse(o => {
      o.visible = true;
    });
    this.artOnCard ||= new WeakSet();
    for (const t of await texturesReady()) {
      if (this.artOnCard.has(t) || !(t.image || t.mipmaps?.length)) continue;
      this.artOnCard.add(t);
      try {
        gl.initTexture(t);
      } catch {}
      if (gentle) await breath();
    }
    if (gentle && gl.compileAsync) await gl.compileAsync(park, R.camera, R.scene).catch(() => {});
    else {
      R.scene.add(park);
      try {
        gl.compile(R.scene, R.camera);
        const rt = (this.warmTarget ||= new THREE.WebGLRenderTarget(4, 4)),
          was = gl.getRenderTarget(),
          only = [];
        park.traverse(o => {
          if (o.isMesh) {
            only.push([o, o.frustumCulled]);
            o.frustumCulled = false;
          }
        });
        const shown = R.scene.children.filter(o => o !== park && o.visible);
        for (const o of shown) o.visible = false;
        try {
          gl.setRenderTarget(rt);
          gl.render(R.scene, R.camera);
        } finally {
          gl.setRenderTarget(was);
          for (const o of shown) o.visible = true;
          for (const [o, f] of only) o.frustumCulled = f;
        }
      } finally {
        R.scene.remove(park);
      }
    }
  }

  artFor(type) {
    const st = ensureArtState(this.artState, type, { factions: this.artFactions, modelsForType });
    if (!st || st === 'here') return null;
    if (st !== 'later') return st;
    this.bring(type, true);
    if (this.stepsLockstep()) (this.artHolds ||= new Set()).add(type);
    return this.artState.get(type);
  }

  // The page steps the battle itself in lockstep. A multiplayer battle on the battle thread has a lock too, but the
  // page only draws it: the thread holds its own steps while it loads art.
  stepsLockstep() {
    return !!this.lock && !this.mirror;
  }

  // A unit made before its art was loaded (a spawn from a script callback that cannot wait) takes its models once they
  // are in. In lockstep that happens at the start of the next step: the battle does not step while the art loads.
  // A page that only draws the battle gives them as soon as they are in.
  lateArt(unit) {
    const pending = this.artFor(unit.type);
    if (!pending) return;
    (this.lateUnits ||= new Set()).add(unit);
    if (!this.stepsLockstep()) pending.then(() => this.giveLateModels());
  }

  giveLateModels() {
    if (!this.lateUnits?.size) return;
    for (const unit of this.lateUnits) {
      if (!unit.dead && this.artState.get(unit.type) !== 'here') continue;
      this.lateUnits.delete(unit);
      unit.takeLateModel();
    }
  }

  artHeld() {
    if (!this.artHolds?.size) return false;
    for (const t of this.artHolds) if (this.artState.get(t) === 'here') this.artHolds.delete(t);
    return this.artHolds.size > 0;
  }

  bring(type, held = false) {
    if ((this.lock && !held) || !this.artState || !type) return;
    if (ensureArtState(this.artState, type, { factions: this.artFactions, modelsForType }) !== 'later') return;
    const job = (this.artQueue || Promise.resolve())
      // a battle can end while its art streams: endGame lets go of everything the game holds
      .then(() => (this.ended ? null : this.fetchArt([type], true)))
      .catch(e => console.warn('art', type.name, e))
      .then(() => {
        this.artState?.set(type, 'here');
      });
    this.artState.set(type, job);
    this.artQueue = job;
  }

  placeMap(map, teams, stationType, again = false) {
    const w = this.world;
    if (!again) w.mapObjects = new Map();
    const byOwner = !expansion() && !this.setup.attract && !this.setup.campaign && !this.setup.linkedTactical && !this.setup.instant,
      factionOrder = [...db.factions.values()];
    const mapSides = new Map();
    const mapSide = o => {
      if (!w.skirmish || this.setup.linkedTactical || o.owner < 0) return null;
      const f = factionOrder[o.owner];
      if (!f || /^(yes|true)$/i.test(f.str('Is_Playable')) || f.bool('Is_Neutral') || !f.bool('Create_Player_In_Multiplayer_Games'))
        return null;
      if (teams.some(t => t.factionName.toUpperCase() === f.name.toUpperCase())) return null;
      let p = mapSides.get(f) || w.players.find(q => q.team.mapSide && q.factionName === f.name);
      if (!p) {
        const t = w.addTeam(new Team(w.teams.length, f.name));
        t.mapSide = true;
        p = w.addPlayer(new Player(w.players.length, t, { credits: 0, name: f.name }));
      }
      mapSides.set(f, p);
      return p;
    };
    // the hull fraction the map editor gave an object (ted.js health): it starts at that share of its health
    const startHealth = (u, o) => {
      const f = o.health;
      if (!u || !(f > 0 && f < 1)) return;
      for (const x of u.isSquad ? u.fighters : [u]) if (x.maxHealth > 0) x.health = x.maxHealth * f;
    };
    for (const [mapIndex, o] of map.objects.entries()) {
      const n = o.role ? `TEAM_${String(o.team).padStart(2, '0')}_${o.role}` : o.type.name.toUpperCase();
      const heading = o.rot[2] * DEG;
      if (!again && (o.type.behaviors().has('MARKER') || o.type.bool('Is_Marker')))
        w.mapObjects.set(mapIndex, [new TacticalMarker(o, () => w.neutral)]);
      const team = /^TEAM_(\d\d)_/.exec(n);
      if (this.setup.instant && (team || leftOutOfInstant(o.type))) continue;
      if (this.setup.sandbox && team) continue;
      if (team) {
        const t = teams[+team[1]];
        if (!t || !t.players.length) continue;
        if (n.endsWith('SPACE_STATION')) {
          const owner = t.players.find(p => p.human) || t.players[0];
          const st = stationType(t.factionName, o.type) || stationType(t.factionName);
          if (st) t.station = t.firstStation = w.spawn(st, owner, o.pos[0], o.pos[1], heading);
        } else if (n.endsWith('SPAWN_POINT_MARKER')) {
          if (!again) t.spawnPoints.push({ x: o.pos[0], y: o.pos[1], heading });
        } else if (o.type.has('Marker_For_Specific_Object_Type')) {
          const owner = t.players.find(p => p.human) || t.players[0];
          const st = stationType(t.factionName, o.type);
          if (st) w.spawn(st, owner, o.pos[0], o.pos[1], heading);
        }
        continue;
      }
      if (byOwner && o.owner >= 0) {
        const f = factionOrder[o.owner],
          of = f ? w.players.filter(p => p.id >= 0 && p.factionName && p.factionName.toUpperCase() === f.name.toUpperCase()) : [];
        const spawn = /^PLAYER_(\d+)_SPAWN_POINT_MARKER$/.exec(n);
        if (spawn) {
          const p = of[+spawn[1]];
          if (p && p.team) {
            p.spawn = { x: o.pos[0], y: o.pos[1], heading };
            p.team.spawnPoints.push(p.spawn);
          }
          continue;
        }
        if (f && !of.length && /^(yes|true)$/i.test(f.str('Is_Playable'))) continue;
        if (of.length && !(o.type.behaviors().has('MARKER') || o.type.bool('Is_Marker'))) {
          const u = w.spawn(o.type, of[0], o.pos[0], o.pos[1], heading);
          startHealth(u, o);
          if (u) {
            w.mapObjects.set(mapIndex, [u]);
            placeMapShip(u, o);
            // a squadron keeps its map index too, so a save and the battle thread still find it by its hint
            u.mapIndex = mapIndex;
          }
          if (u && o.type.tag.toLowerCase() === 'starbase' && of[0].team && !of[0].team.station)
            of[0].team.station = of[0].team.firstStation = u;
          continue;
        }
      }
      if (o.type.behaviors().has('MARKER') || o.type.bool('Is_Marker')) continue;
      if (isSuperweaponTarget(o.type)) {
        if (again) continue;
        if (w.tacticalSuperweapons.planet?.destroyed) this.placeDestroyedPlanetRemains(o);
        else w.tacticalSuperweapons.addTarget(this.placeScenery(o));
        continue;
      }
      // (a starfighter battle has the map's scenery, asteroids, nebulae and structures as its host's Map options say:
      // sfscenery.js)
      if (this.setup.starfighterMode && sfMapHidden(o, this.setup.sfOptions)) continue;
      const field = again ? null : w.addField(o.type, o.pos[0], o.pos[1], o.type.num('Scale_Factor', 1) * (o.scale || 1));
      if (!again) this.addRadarField(w, o);
      // a squadron has no model of its own (its fighters do), and the map's squadrons fight: Geonosis's X-wings
      if (!isSquadronType(o.type) && !getModelData(o.type.str('Space_Model_Name'))) continue;
      // In_Background only says where an object draws: a tactical superweapon placed on the map (AotR's Endor Death
      // Star, far out behind the battle) is still a unit the mission's scripts find and fire, and so is a selectable
      // one (the Eclipse in its Kuat dock, which FoC's M12 finds with Find_First_Object and hands to the Empire)
      const scenery =
        (o.type.bool('In_Background') && !isTacticalSuperweapon(o.type) && !o.type.behaviors().has('SELECTABLE')) ||
        o.type.bool('Is_Decoration') ||
        !o.type.behaviors().size;
      if (scenery) {
        // (a decoration in the battle space is solid to craft in the Starfighter modes: sim.js sfScenery)
        if (!again) {
          const placed = this.placeScenery(o, false, !o.type.bool('In_Background'));
          // (a field's cloud is as deep as it is drawn: sim.js inField)
          if (field && placed.depth > 0) {
            field.z = placed.midZ;
            field.h = placed.depth;
          }
        }
        continue;
      }
      const authored = authoredMapOwner(this.setup, o);
      const side = authored
        ? teams.find(t => t.factionName === authored)
        : this.setup.attract && o.owner < 0
          ? teams.find(t => t.players.length && new RegExp('\\b' + t.factionName + '\\b', 'i').test(o.type.str('Affiliation')))
          : null;
      const attractOwner = this.setup.attract && !authored && o.owner >= 0 && factionOrder[o.owner] ? this.scriptPlayer(factionOrder[o.owner].name) : null;
      // a mission ally is its own player on the side's team (linktactical alliedTeam): its objects are its own
      const ally = authored ? w.players.find(p => p.id >= 0 && p.factionName === authored && p.team.factionName !== authored) : null;
      const u = w.spawn(o.type, attractOwner || ally || (side ? side.players[0] : mapSide(o) || w.neutral), o.pos[0], o.pos[1], heading);
      startHealth(u, o);
      if (u) {
        w.mapObjects.set(mapIndex, [u]);
        placeMapShip(u, o, tiltAsAuthored);
        u.mapIndex = mapIndex;
      }
    }
    for (const p of teams) {
      if (!p.station) continue;
      if (!p.spawnPoints.length) p.spawnPoints.push({ x: p.station.x + 500, y: p.station.y, heading: 0 });
      for (const sp of p.spawnPoints) sp.heading = Math.atan2(-sp.y, -sp.x);
    }
    w.specialWeaponSource = specialWeaponSource(map.objects);
    if (w.skirmish) placeSpecialWeapons(w, map.objects);
    if (w.skirmish)
      w.players.forEach((pl, k) => {
        const t = pl.team,
          list = pl.id >= 0 && pl.faction ? pl.faction.list('Space_Skirmish_AI_Default_Forces') : [];
        if (!t || !t.spawnPoints.length) return;
        const nth = t.players.indexOf(pl);
        list.forEach((name, i) => {
          const ty = db.type(name),
            sp = pl.spawn || t.spawnPoints[(i + nth) % t.spawnPoints.length];
          if (ty)
            w.spawn(
              ty,
              pl,
              sp.x + Math.cos(sp.heading) * (150 + 120 * i) - Math.sin(sp.heading) * 160 * nth,
              sp.y + Math.sin(sp.heading) * (150 + 120 * i) + Math.cos(sp.heading) * 160 * nth,
              sp.heading
            );
        });
      });
    w.recountPop();
  }

  startBenchmark(n) {
    const w = this.world,
      players = w.players;
    const sides = [players.find(p => p.team === w.teams[0]), players.find(p => p.team === w.teams[1])];
    const cols = Math.ceil(Math.sqrt(n * 1.6)),
      gap = this.setup.benchSpacing || 230;
    const mx = (w.max.x - w.min.x) * 0.025,
      my = (w.max.y - w.min.y) * 0.025;
    const inX = x => Math.max(w.min.x + mx, Math.min(w.max.x - mx, x)),
      inY = y => Math.max(w.min.y + my, Math.min(w.max.y - my, y));
    sides.forEach((p, side) => {
      const fleet = (this.benchFleets && this.benchFleets.get(p.factionName)) || benchFleet(p.factionName, this.setup.benchPads);
      if (!fleet.length) return;
      const dir = side ? -1 : 1,
        spawned = [];
      for (let i = 0; i < n; i++) {
        const type = fleet[i % fleet.length];
        if (!type) continue;
        const row = Math.floor(i / cols),
          col = i % cols;
        const e = w.spawn(type, p, inX(-dir * (1100 + row * gap)), inY((col - (cols - 1) / 2) * gap), dir > 0 ? 0 : Math.PI);
        if (e) spawned.push(e);
      }
      for (const e of spawned) orderMove([e], dir > 0 ? w.max.x - mx : w.min.x + mx, e.y, true);
    });
    w.recountPop();
    const rig = this.renderer.rig;
    rig.x = 0;
    rig.y = 0;
    rig.yaw = 0;
    rig.dist = 4200;
    rig.clamp();
    this.bench = this.benchOverlay(`${n} v ${n} ships`, { ships: `${n} vs ${n}` });
  }

  benchOverlay(label, result, seconds = BENCH_SECONDS) {
    return new BenchOverlay({
      label,
      result,
      seconds,
      renderer: this.renderer.renderer,
      parent: $('hud'),
      net: this.lock ? () => this.lock.netStats(TICK) : null,
      count: () => ({ units: this.world.units.filter(u => !u.dead && u.player.id >= 0).length, shots: this.world.projectiles.length })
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

  addRadarField(w, o) {
    const t = o.type;
    if (!(t.bool('Is_Asteroid_Field') || t.bool('Is_Nebula') || t.bool('Is_Ion_Storm'))) return;
    const data = getModelData(t.str('Space_Model_Name'));
    let box = data && (this.radarBoxes ||= new WeakMap()).get(data);
    if (data && !box) {
      const root = buildModel(data).root;
      root.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(root);
      box = b.isEmpty() ? [0, 0] : [b.max.x - b.min.x, b.max.y - b.min.y];
      this.radarBoxes.set(data, box);
    }
    let rx = box ? 0.25 * box[0] : 0,
      ry = box ? 0.25 * box[1] : 0;
    if (!(rx > 0)) rx = ry = 0.5;
    (w.radarFields ||= []).push({ x: o.pos[0], y: o.pos[1], rx, ry });
  }

  placeScenery(o, effects = false, solid = false) {
    const data = getModelData(o.type.str('Space_Model_Name')),
      inst = data ? buildModel(data) : null;
    const g = new THREE.Group();
    if (inst) g.add(inst.root);
    g.position.set(o.pos[0], o.pos[1], o.pos[2] + o.type.num('Layer_Z_Adjust', 0) - sfBackdropDrop(this.setup.starfighterMode, o));
    g.quaternion.setFromEuler(new THREE.Euler(o.rot[0] * DEG, o.rot[1] * DEG, o.rot[2] * DEG, 'ZYX')).multiply(_modelTurnQ);
    g.scale.setScalar(o.type.num('Scale_Factor', 1) * (o.scale || 1));
    this.renderer.scene.add(g);
    // (whether it has an opaque surface, before the backdrop below makes every surface opaque: a decoration with one is
    // solid to craft in the Starfighter modes)
    let opaque = false;
    if (solid && inst && this.setup.starfighterMode) g.traverse(m => (opaque ||= !!(m.isMesh && !Array.isArray(m.material) && !m.material.transparent)));
    if (g.position.z < db.constants.num('SpaceFOWHeight', -80)) {
      let layer = 0;
      g.traverse(m => {
        if (!m.isMesh || Array.isArray(m.material)) return;
        if (!m.material.transparent) {
          m.renderOrder = -200;
          return;
        }
        const was = m.material,
          c = was.clone();
        if (was.uniforms) c.uniforms = was.uniforms;
        if (c.blending === THREE.NormalBlending) {
          c.blending = THREE.CustomBlending;
          c.blendSrc = c.premultipliedAlpha ? THREE.OneFactor : THREE.SrcAlphaFactor;
          c.blendDst = THREE.OneMinusSrcAlphaFactor;
        }
        c.transparent = false;
        m.material = c;
        m.renderOrder = -199 + Math.min(90, layer++);
      });
      // A planet or anything else as big below the battle is a backdrop: it is drawn in a pass of its own, with depth
      // kept for it alone (render.js BACKDROP_LAYER), or a cockpit's close near plane leaves too little depth precision
      // for its layers and they flicker through each other.
      if (inst) {
        const size = inst.box.getSize(new THREE.Vector3());
        if (this.setup.starfighterMode && (Math.max(size.x, size.y, size.z) / 2) * g.scale.x > BACKDROP_SIZE) {
          g.traverse(q => q.layers.set(BACKDROP_LAYER));
          this.renderer.backdrops++;
          // (where it reaches, so its pass draws all of it from anywhere on the map: render.js)
          g.updateMatrixWorld(true);
          this.renderer.backdropBalls.push(inst.box.getBoundingSphere(new THREE.Sphere()).applyMatrix4(g.matrixWorld));
        }
      }
    }
    if (inst) {
      this.renderer.addIdle(inst, o.type.str('Space_Model_Name'));
      if (inst.billboards.length) this.renderer.sceneryBillboards.push(inst);
    }
    // One a craft can reach (smaller than a backdrop, and not a glow such as a black hole: it has an opaque surface) is
    // filed for flight collision: its model, where it is, how far it reaches, and the inverse of how it was placed
    // (world to model space, as a unit's heading and scale give).
    if (opaque && data) {
      g.updateMatrix();
      // (from its pivot, where it is placed: the far corner of its box, which need not be centred on it)
      const b = inst.box,
        reach = b.isEmpty() ? 0 : Math.hypot(Math.max(-b.min.x, b.max.x), Math.max(-b.min.y, b.max.y), Math.max(-b.min.z, b.max.z)) * g.scale.x;
      if (reach > 0 && reach < BACKDROP_SIZE)
        (this.world.sfScenery ||= []).push({
          type: o.type,
          x: g.position.x,
          y: g.position.y,
          z: g.position.z,
          hitRadius: reach,
          rawModel: data,
          sfInv: g.matrix.clone().invert().elements.slice(),
          sfScale: g.scale.x,
          isScenery: true,
          dead: false
        });
    }
    // (kept for modes that show the map's scenery their own way, e.g. a ride down to the planet, see orbitride.js)
    const kept = { type: o.type, group: g, inst };
    (this.scenery ||= []).push(kept);
    const particles = [];
    if (inst && effects)
      for (const px of inst.proxies || []) {
        if (px.hidden) continue;
        const pos = new THREE.Vector3(),
          handle = this.renderer.fxParticles.spawn(px.name, f => {
            px.bone.getWorldPosition(pos);
            f.x = pos.x;
            f.y = pos.y;
            f.z = pos.z;
            f.rot = 0;
            f.scale = g.scale.x;
            f.vx = f.vy = 0;
          });
        if (handle) particles.push(handle);
      }
    // (how high the middle of what is drawn sits, and half its depth)
    const drawn = inst && !inst.drawBox.isEmpty() ? inst.drawBox : null;
    return {
      type: o.type,
      owner: 'Neutral',
      x: o.pos[0],
      y: o.pos[1],
      z: o.pos[2],
      midZ: drawn ? g.position.z + ((drawn.min.z + drawn.max.z) / 2) * g.scale.z : g.position.z,
      depth: drawn ? ((drawn.max.z - drawn.min.z) / 2) * g.scale.z : 0,
      rotation: o.rot.slice(),
      scale: o.scale || 1,
      dead: false,
      remove: () => {
        this.renderer.scene.remove(g);
        this.scenery = this.scenery.filter(a => a !== kept);
        for (const handle of particles) handle.stop();
        this.renderer.idlers = this.renderer.idlers.filter(a => a.inst !== inst);
        this.renderer.sceneryBillboards = this.renderer.sceneryBillboards.filter(a => a !== inst);
      }
    };
  }

  // A world already destroyed shows what its planet prop leaves behind when a Death Star fires on it.
  placeDestroyedPlanetRemains(planetProp) {
    const transform = { x: planetProp.pos[0], y: planetProp.pos[1], z: planetProp.pos[2], rotation: planetProp.rot, scale: planetProp.scale || 1 };
    for (const name of planetProp.type.list('Death_By_TSW_Replacements')) {
      const type = db.type(name);
      if (type) this.tacticalReplacement(type, transform);
    }
  }

  tacticalReplacement(type, transform) {
    const file = type.str('Space_Model_Name');
    if (getModelData(file))
      this.placeScenery({ type, pos: [transform.x, transform.y, transform.z], rot: transform.rotation, scale: 1 }, true);
    else
      this.renderer.fxParticles.spawn(
        file,
        f => {
          f.x = transform.x;
          f.y = transform.y;
          f.z = transform.z;
          f.rot = transform.rotation[2] * DEG;
          f.scale = 1;
          f.vx = f.vy = 0;
        },
        { scale: type.num('Scale_Factor', 1) }
      );
  }

  noteDeath(e) {
    if (e.player.id >= 0 && (e.isSquad || !e.squad) && !e.isPad) {
      const m = this.losses.get(e.player.team) || this.losses.set(e.player.team, new Map()).get(e.player.team);
      m.set(e.type, (m.get(e.type) || 0) + 1);
    }
  }


  scriptEffect(kind, d) {
    if (kind !== 'scriptHighlight' || !d?.unit) return;
    const u = d.unit.isSquad ? d.unit.fighters?.[0] || d.unit : d.unit.members?.[0] || d.unit,
      parent = u.holder || u.obj || u.mesh || u.inst?.root;
    if (parent) tutorialFx(this).highlight(d.unit, d.on, { parent, kind: d.small ? 'Object_Highlight_Small' : 'Object_Highlight', z: d.z || 0 });
  }

  onEvent(kind, d) {
    this.sfMusic?.onEvent(kind, d);
    if (kind === 'sbfHit') return this.ui?.onBattlefrontHit?.(d);
    if (kind === 'sbfTorp') return this.ui?.onBattlefrontTorp?.(d);
    if (kind === 'sbfGunsHot' || kind === 'sbfAlt') return; // (the pilot's page sees it in the craft: sfflightfeel.js)
    if (kind === 'sbfDamaged') return this.ui?.onBattlefrontDamaged?.(d);
    if (
      kind === 'sfPlayerSpawned' ||
      kind === 'sfSquadWiped' ||
      kind === 'sfCutscene' ||
      kind === 'sfOpening' ||
      kind === 'sfEndCutscene' ||
      kind === 'sfPhaseBanner' ||
      kind === 'sfScore' ||
      kind === 'sfKillNote' ||
      kind === 'sfVictoryNear'
    )
      return this.ui?.onStarfighterEvent?.(kind, d);
    if (kind === 'scriptHighlight') return this.scriptEffect(kind, d);
    if (kind === 'upgrade' && this.setup.campaign && d.type?.behaviors?.().has('DUMMY_UPGRADE') && d.player?.factionName)
      (this.builtUpgrades ||= []).push({ type: d.type.name, owner: d.player.factionName });
    const me = this.human;
    this.reportView?.event(kind, d);
    if (kind === 'killed' && this.ui && this.ui.radar && d.unit && (!this.world.fog || (me && d.unit.seenBy & me.bit)))
      this.ui.radar.event('Default_Unit_Die', d.unit.x, d.unit.y);
    if (kind === 'beacon' && this.mirror && d.beacon.owner) (this.world.beacons ||= new Beacons()).add(d.beacon, this.world.time);
    if (kind === 'beacon' && me && d.beacon.owner?.team === me.team) {
      const b = d.beacon;
      this.audio.play(b.type.str('SFXEvent_Beacon_Placed'));
      this.ui?.radar?.event(b.type.str('Beacon_Radar_Map_Event_Name').trim(), b.x, b.y);
    }
    if (kind === 'interdict' && this.ui?.radar) {
      if (d.on) this.ui.radar.event('Interdict_Activated', d.unit.x, d.unit.y, d.unit);
      else this.ui.radar.remove(d.unit);
    }
    if (this.observer) {
      if (kind === 'gameover') this.gameOver(d.winner, !!d.ready);
      else if (kind === 'died') this.noteDeath(d.entity);
      return;
    }
    // In space Battlefront mode your side's AI calls in reinforcements and builds, so there is nothing to drag or
    // place: those RTS notices stay quiet.
    const quiet = !!this.spaceShooter;
    if (kind === 'reinforcementReady' && d.player === me && !quiet)
      this.message(`${db.t(d.type.str('Text_ID')) || d.type.name} ready — drag it from Reinforcements onto the map`, 'good');
    else if (kind === 'built' && d.player === me && !quiet && !d.replaced && d.entity?.isStructure) this.message(`${d.entity.name} ready`, 'good');
    else if (kind === 'upgrade' && d.player === me && !quiet) this.message(`${db.t(d.type.str('Text_ID'))} complete`, 'good');
    else if (kind === 'overrun' && me && d.team === me.team) this.audio.play(me.faction?.str('SFXEvent_HUD_Tactical_Victory_Near'));
    else if (kind === 'stationLevelLost' && me) {
      const friendly = d.unit.player.team === me.team,
        hostile = !friendly && d.unit.player.id >= 0;
      if (friendly || hostile)
        this.message(
          db.t(friendly ? 'TEXT_FRIENDLY_SPACE_STATION_LEVEL_LOST' : 'TEXT_ENEMY_SPACE_STATION_LEVEL_LOST'),
          'bad',
          'rgb(255, 24, 39)'
        );
    } else if (kind === 'stationUpgraded') {
      if (d.player.team === me.team) {
        if (this.ui.selection.includes(d.old)) this.ui.select([d.station]);
        this.message('Space station upgraded', 'good');
        audio.play(me.faction.str(d.player === me ? 'SFXEvent_Starbase_Upgraded' : 'SFXEvent_Starbase_Ally_Upgraded'));
      } else {
        this.message('The enemy has upgraded their space station', 'bad');
        audio.play(me.faction.str('SFXEvent_Starbase_Enemy_Upgraded'));
      }
    } else if (kind === 'captured') {
      if (d.player === me) this.message(`${d.pad.name} under your control`, 'good');
    } else if (kind === 'died') {
      const e = d.entity;
      this.noteDeath(e);
      if (e.player === me && !e.isSquad && e.visualRadius > 60) this.message(`${e.name} lost`, 'bad');
    } else if (kind === 'baseAttacked' && me && d.unit.player.team === me.team) this.message('Our space station is under attack!', 'bad');
    else if (kind === 'gameover') this.gameOver(d.winner, !!d.ready);
    else if (kind === 'teamDefeated' && !this.spaceShooter?.orbitLink?.skirmish && me && d.team === me.team && !this.over && !this.observer) {
      if (this.setup.net) this.knockedOut();
      else this.gameOver(d.winner);
    }
    if (kind === 'built' && this.campaignBook && d.entity) {
      const m = this.campaignBook.called,
        t = d.player.team.id;
      if (!m.has(t)) m.set(t, []);
      m.get(t).push(d.entity);
    }
  }

  canRetreat() {
    return !!this.setup.campaign && !this.spectator && !this.over && !this.tacticalVictory.winner;
  }
  retreatClicked() {
    if (!this.canRetreat()) return;
    if (this.lock) {
      this.command({ c: 'retreat' });
      return;
    }
    if (this.mirror) {
      const retreat = () => this.command({ c: 'retreat' });
      if (this.retreatingHere || !this.setup.campaign.autoResolve?.allowed) retreat();
      else openRetreatDialog({ retreat, autoResolve: () => this.autoResolveNow() });
      return;
    }
    if (this.retreat.active?.player === this.human) {
      this.retreat.cancel();
      return;
    }
    const retreat = () => this.retreat.request(this.human);
    if (this.setup.campaign.autoResolve?.allowed) openRetreatDialog({ retreat, autoResolve: () => this.autoResolveNow() });
    else retreat();
  }
  spaceRetreat(cb) {
    return spaceRetreat(this, cb);
  }
  retreatCameraStart(station, flyers, dir, marker) {
    const cine = (this.retreatCamera = new TacticalCinematics(this, { at: () => null, of: () => null }));
    cine.start(false);
    if (!cine.on) {
      this.retreatCamera = null;
      return;
    }
    const d = dir || { x: -1, y: 0, z: 0 },
      M = marker || { x: station?.x ?? 0, y: station?.y ?? 0, z: 0 };
    const q = 175.034,
      xy = Math.hypot(d.x, d.y) || 1,
      perp = d.x > 0 ? { x: d.y / xy, y: -d.x / xy } : { x: -d.y / xy, y: d.x / xy };
    const stationKey = offset => ({
      position: { x: station.x, y: station.y, z: station.z || 0 },
      offset,
      entity: station,
      rotate: false,
      last: null
    });
    cine.shots = {
      first: flyers
        ? {
            from: { x: M.x - q * d.x + 150 * perp.x, y: M.y - q * d.y + 150 * perp.y, z: M.z - q * d.z + 70 },
            target: { x: M.x + q * d.x, y: M.y + q * d.y, z: M.z + q * d.z }
          }
        : null,
      station: station ? { from: stationKey({ x: 0, y: -2000, z: 2000 }), target: stationKey({ x: 0, y: 0, z: 0 }) } : null
    };
    cine.shotNow = null;
  }
  retreatCameraFrame(frame) {
    const cine = this.retreatCamera;
    if (!cine?.on) return;
    const shot = frame >= (cine.shots.first ? 150 : 0) && cine.shots.station ? 'station' : cine.shots.first ? 'first' : 'station';
    if (cine.shotNow !== shot) {
      cine.shotNow = shot;
      const s = cine.shots[shot];
      cine.position = { from: s.from, to: null, start: 0, end: 0 };
      cine.target = { from: s.target, to: null, start: 0, end: 0 };
    }
    cine.tick = frame;
    cine.paint();
  }
  retreatCameraEnd() {
    this.retreatCamera?.stop();
    this.retreatCamera = null;
  }
  superweaponCamera(unit, target) {
    if (!this.cine) return;
    // A Battlefront pilot, walker or gunner owns the camera; the shot could not run and would only hide the HUD.
    if (/^(fly|dead|foot|gun)$/.test(this.spaceShooter?.state || '')) return;
    this.cine.stop();
    this.cine.start();
    this.cine.sequence = superweaponShot(this, unit, target);
  }
  retreatLine(...a) {
    showRetreatLine(...a);
  }
  startCinematicRetreat(id, seconds) {
    startCinematicRetreat(this, id, seconds);
  }
  stepCinematicJumps(dt) {
    stepCinematicJumps(this, dt);
  }

  // Settles the battle by auto resolve for `player` (the one who asked). Returns false when it was refused.
  autoResolveNow(player = this.human) {
    if (!this.canRetreat()) return false;
    if (this.mirror) {
      if (this.paused && !this.lock) this.togglePause();
      this.command({ c: 'autoresolve' });
      return true;
    }
    if (this.paused && !this.retreat.canRetreat(player)) this.togglePause();
    return autoResolveBattle(this, player);
  }

  campaignCheck() {
    campaignCheck(this);
  }

  // Campaign battle news from the battle thread.
  campaignWinner(team, suppressNotice, flags = null, final = false) {
    if (!team) return;
    this.tacticalVictory.winner ||= { team, type: 0, frames: 0, suppressNotice };
    const view = this.tacticalStory;
    if (final && view) {
      view.flags = new StoryFlags(flags || []);
      reportLinkedVictory(this, team.factionName);
      if (linkedParent(this)) this.mirror?.worker?.postMessage({ k: 'story', flags: view.flags.snapshot() });
    }
    this.tacticalVictoryNotice(team, suppressNotice);
  }
  campaignFinished(outcome) {
    const { credits, storyFlags, ...rest } = outcome;
    this.campaignCredits = credits;
    this.campaignOutcome = rest;
    if (storyFlags && this.tacticalStory) this.tacticalStory.flags = new StoryFlags(storyFlags);
  }
  // Linked mission scripts on the battle thread: the camera, screen effects and sound play here.
  cinematicCall(op, ...args) {
    const c = (this.tacticalCinematics ||= new TacticalCinematics(this, { at: v => v, of: v => v }));
    if (op === 'point') {
      const rig = this.renderer?.rig;
      if (rig && args[0]) {
        rig.x = args[0].x;
        rig.y = args[0].y;
      }
    } else if (op === 'start') {
      const a = args[0] || [];
      c.start(a.length ? a[0] : true);
    }
    else if (op === 'stop') c.stop();
    else if (op === 'key') c.key(args[0], args[2] || [], args[1]);
    else if (op === 'zoom') c.zoom(args[0], args[1]);
    else if (op === 'tactical' && args[0] !== undefined) c.transitionToTactical(Number.isFinite(args[0]) ? args[0] : 1);
  }
  linkedPresentationCall(name, args) {
    this.presentationOps?.[name]?.(...(args || []));
  }
  missionAudioCall(name, args) {
    (this.missionAudioOps ||= missionAudio(this))[name]?.(...(args || []));
  }
  // Escape during a cutscene: the story scripts on the battle thread decide whether it skips.
  storyEscape() {
    if (!this.mirrorCampaign || !this.mirror?.worker) return false;
    this.mirror.worker.postMessage({ k: 'story', escape: true });
    return true;
  }
  lockControls(on) {
    this.controlsLocked = !!on;
  }
  pauseWeatherAudio(on) {
    this.weatherAudioPaused = !!on;
  }
  retreatActive(on) {
    this.retreatingHere = !!on;
  }
  storyGoalOpened(request, popup, sound = true) {
    const view = this.tacticalStory;
    if (!view) return;
    addStoryGoal(view, request);
    if (popup) this.showStoryDialog?.(request);
    else this.notifyStoryGoal?.(request, sound);
    this.storyDialog?.refreshSummary();
  }
  // Tactical superweapons on the battle thread: the page's button and countdown follow its state.
  superweaponState(list, eligible, disableDepth) {
    const manager = this.world.tacticalSuperweapons;
    if (!manager) return;
    for (const [unit, state, target, speed, previousDistance, speedLimit] of list) {
      if (!unit) continue;
      if (!manager.record(unit)) manager.add(unit);
      const r = manager.record(unit);
      if (!r) continue;
      Object.assign(r, { state, speed, previousDistance, speedLimit, initialized: true, target: target >= 0 ? manager.targets[target] || null : null });
    }
    manager.eligible = () => eligible;
    manager.disableDepth = disableDepth;
  }
  superweaponTargetGone(index) {
    const t = this.world.tacticalSuperweapons?.targets[index];
    if (!t || t.dead) return;
    t.dead = true;
    t.remove?.();
  }
  superweaponHUDReset() {
    this.superweaponHUD?.reset();
  }
  superweaponMusic(name) {
    superweaponMusic(this, name);
  }
  openRetryDialog() {
    openRetryDialog(this);
  }
  storyCameraAxis(axis, v) {
    if (this.renderer && (axis === 'x' || axis === 'y')) this.renderer[axis] = v;
  }
  // A story reward from the battle thread that only changes what is shown here.
  storyReward(reward, rewards, name, owner) {
    const host = { game: this, errors: new Map(), plot: owner ? { owner } : null };
    try {
      tutorialReward(host, { reward, rewards, name, plot: host.plot });
    } catch (error) {
      console.warn('story reward', reward, error);
    }
  }
  storyState(s) {
    this.reinforcementsEnabled = s.reinforcements || undefined;
    this.advisorEnabled = s.advisor || undefined;
    this.world.fog = s.fog;
    this.setup.fog = s.fog;
    if (s.market) this.world.market = s.market;
    this.world.powerOverrides = s.powers || undefined;
    if (!!this.skirmishRules !== s.skirmishRules) {
      this.skirmishRules = s.skirmishRules;
      this.world.tacticalRules = setSkirmishRules(s.skirmishRules);
    }
    this.ui?.refresh?.();
  }
  storyGoalsChanged(goals) {
    const view = this.tacticalStory;
    if (!view) return;
    mergeStoryGoals(view, goals);
    this.storyDialog?.refreshSummary();
  }

  campaignVictoryStep() {
    // Preserve the verdict and treasury while the other front finishes.
    if (this.setup.orbitalSpace) {
      if (this.orbitalWin || this.over) return;
      const was = this.world.winner,
        outcome = campaignVictoryStep(this);
      if (!outcome) return;
      if (this.world.tacticalSessions) outcome.credits = this.tacticalCredits();
      this.orbitalWin = outcome;
      this.world.winner = was;
      (window.parent.game?.orbitalRTS || window.parent.game?.shooter?.link)?.gc?.spaceDecided(outcome);
      return;
    }
    const outcome = campaignVictoryStep(this);
    if (!outcome) return;
    this.campaignOutcome = outcome;
    this.world.onEvent('gameover', { winner: this.world.winner, ready: true });
  }

  orbitalSpaceOutcome() {
    return this.orbitalWin || null;
  }

  returnToGalaxy() {
    const cb = this.setup.campaign;
    if (this.campaignOutcome && this.world.tacticalSessions)
      this.campaignOutcome.credits = this.mirrorCampaign ? this.campaignCredits : this.tacticalCredits();
    if (linkedParent(this)) {
      const result = { ...this.campaignOutcome, storyFlags: this.tacticalStory?.flags.snapshot() };
      linkedParent(this).returnLinkedTactical(result);
      return;
    }
    // (an Orbital Battlefront's space battle: its land battle takes both back to the galaxy, see orbitlink.js)
    if (this.setup.orbitalSpace) {
      window.parent.game?.shooter?.link?.spaceReturned?.(this.campaignOutcome || null);
      return;
    }
    const { galaxy, ...result } = this.campaignOutcome || {};
    result.storyDelayed = this.storyDelayed || [];
    if (this.builtUpgrades?.length) result.upgradesBuilt = this.builtUpgrades.slice();
    // a story battle hands its story flags back too (see MpBattles.finishLinked)
    if (this.setup.linkedTactical) result.storyFlags = this.tacticalStory?.flags?.snapshot?.() || [];
    if (mpBattleParent()) {
      mpBattleParent().mpBattles.returned(result);
      return;
    }
    stageStart({
      mode: 'galactic',
      players: [],
      teamFactions: [],
      campaign: cb.campaignName,
      ...(cb.difficulty ? { difficulty: cb.difficulty } : {}),
      restore: galaxy || cb.galaxy,
      result
    });
  }

  tacticalCredits() {
    return tacticalCredits(this.world);
  }

  knockedOut() {
    if (this.watching) return;
    this.watching = true;
    this.spectator = true;
    this.reveal = true;
    this.ui?.select?.([]);
    this.message('You are out of the battle. You are watching the rest of it with full vision.', 'bad');
  }

  gameOver(winner, ready = false) {
    const skirmish = this.spaceShooter?.orbitLink?.skirmish;
    if (skirmish) {
      skirmish.spaceDecided(winner);
      return;
    }
    if (this.setup.orbitalRTS && this.setup.orbitalSpace) {
      window.parent.game.orbitalRTS.decided(true, winner === this.human.team);
      return;
    }
    this.over = true;
    if (this.observer) {
      this.sfMusic?.end(winner);
      const t = this.world.time;
      $('menuTitle').textContent = this.spectatorView ? this.spectatorView.winnerTitle(winner) : 'Battle over';
      $('menuBody').innerHTML = `<p class="hint">Time ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}</p>`;
      $('resumeBtn').textContent = 'Keep watching';
      this.spectatorView?.finished(winner);
      const delayMs = ready ? 0 : this.world?.starfighterMode ? this.world.starfighterMode.endingMs() : 2500;
      setTimeout(
        () =>
          (this.world?.starfighterMode ? showStarfighterScoreboard(this, true) : showSummary(this, true, winner)).then(shown => {
            if (!shown) this.toggleMenu();
          }),
        delayMs
      );
      return;
    }
    // in a campaign battle the winning side is a faction, which a story alliance may have moved the player away from
    const won = winner === this.human.team || (!!this.setup.campaign && !!winner && winner.factionName === this.human.factionName);
    this.reportView?.finished(winner);
    const s = this.human.stats,
      t = this.world.time;
    $('menuTitle').textContent = won ? 'Victory' : 'Defeat';
    $('menuBody').innerHTML = `<p class="hint">Time ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')} ·
      Built ${s.built} · Destroyed ${s.killed} · Lost ${s.lost}</p>`;
    $('resumeBtn').textContent = 'Keep watching';
    if (!this.victoryNotified) this.tacticalVictoryNotice(winner);
    if (this.spaceShooter) {
      this.spaceShooter.ended(won, () =>
        this.showSummary(won).then(shown => {
          if (!shown) this.toggleMenu();
        })
      );
      return;
    }
    const delayMs = ready ? 0 : this.world?.starfighterMode ? this.world.starfighterMode.endingMs() : 2500;
    // (Flight Academy has no scoreboard: its own end screen offers the next part)
    if (this.setup?.starfighterMode === 'flight_academy') {
      setTimeout(() => showAcademyEnd(this), delayMs);
      return;
    }
    setTimeout(
      () =>
        this.showSummary(won).then(shown => {
          if (!shown) this.toggleMenu();
        }),
      delayMs
    );
  }

  tacticalVictoryNotice(winner, suppress = false) {
    if (this.victoryNotified) return;
    this.victoryNotified = true;
    const human = this.human,
      notice = tacticalAnnouncement(this.world, human, winner);
    // (a Starfighter battle's queued calls are over with it)
    if (this.world?.starfighterMode) audio.dropQueuedHud();
    if (!suppress && notice.sound) audio.play(this.world?.starfighterMode ? sfEndLine(human.faction, notice.sound) : human.faction.str(notice.sound));
    const ev = db.music.get(human.faction.str(notice.music).toUpperCase());
    if (this.sfMusic) this.sfMusic.end(winner);
    else if (ev) audio.setPlaylist(ev.list('Files'), true, true);
    if (!suppress && notice.text && !this.world?.starfighterMode) this.superweaponHUD?.victory(notice.text, notice.ally);
  }

  showSummary(won) {
    if (this.world?.starfighterMode) return showStarfighterScoreboard(this, won);
    return showSummary(this, won, this.human.team);
  }

  message(text, cls = '', color = '', life = 6000) {
    const d = document.createElement('div');
    d.textContent = text;
    d.className = cls;
    if (color) d.style.color = color;
    const box = $('messages');
    if (box.lastChild && box.lastChild.textContent === text) return;
    const wrap = document.createElement('p');
    wrap.style.margin = '0';
    wrap.appendChild(d);
    box.appendChild(wrap);
    while (box.childElementCount > 5) box.firstChild.remove();
    setTimeout(() => wrap.remove(), life);
  }

  resumeModeMusic() {
    const m = this.music;
    if (!m) return;
    if (this.sfMusic) return this.sfMusic.resume();
    const mode = m.mode || 'ambient';
    m.mode = '';
    this.setMusic(mode);
  }

  setMusic(mode, fade = false) {
    const m = this.music,
      list = m[mode] && m[mode].length ? m[mode] : m.battle.length ? m.battle : m.ambient;
    if (m.mode === mode || !list.length) return;
    m.mode = mode;
    audio.setPlaylist(list, fade);
  }

  updateMusic() {
    if (this.sfMusic) return this.sfMusic.update();
    const m = this.music,
      w = this.world;
    if (!m || this.over || this.victoryNotified || this.setup.attract || w.tacticalSuperweapons?.disableDepth) return;
    const fought = w.lastViewerCombat ?? -1e9;
    if (m.mode !== 'battle' && fought > (m.seen ?? -1e9)) this.setMusic('battle', true);
    else if (m.mode === 'battle' && w.time - fought >= m.peace) this.setMusic('ambient', true);
    m.seen = fought;
  }

  updateSpotted() {
    const w = this.world,
      me = this.human;
    if (this.over || this.setup.attract || this.setup.benchmark || w.time < (this.spotCheck ?? 0) || (w.starfighterMode && w.winner)) return;
    this.spotCheck = w.time + 0.5;
    if (!this.spotLines) {
      this.spotLines = new Map();
      for (const [name, ev] of me.faction.tuples('SFXEvent_Unit_Type_Spotted')) {
        const t = db.type(name);
        if (!t || !ev) continue;
        this.spotLines.set(t.name.toUpperCase(), ev);
        const ship = db.type(t.str('Unique_Space_Unit'));
        if (ship) this.spotLines.set(ship.name.toUpperCase(), ev);
      }
    }
    for (const u of w.units) {
      if (u.dead || u.hyper || u.spotLine || u.player.id < 0 || u.player.team === me.team) continue;
      const ev = this.spotLines.get(u.type.name.toUpperCase());
      if (!ev || (w.fog && !w.canSee(me, u))) continue;
      u.spotLine = true;
      // (in a Starfighter battle, once a type: craft come back again and again)
      if (w.starfighterMode) {
        const said = (this.spotSaid ||= new Set());
        if (said.has(u.type.name)) continue;
        said.add(u.type.name);
      }
      audio.playFor(me, ev);
    }
  }

  // A networked Starfighter battle never pauses, for its host or anyone else: the others are still flying. (A menu that
  // would pause a battle leaves this one running, and its view with it.)
  get paused() {
    return !!this.pauseOn && !this.sfNet;
  }
  set paused(on) {
    this.pauseOn = on;
  }

  togglePause() {
    if (this.lock) this.lock.togglePause();
    else this.userPaused = this.paused = !this.paused;
  }
  setEnvironmentIndex(n) {
    const envs = this.map?.environments || [];
    if (!envs.length) return;
    const i = Math.max(0, Math.min(envs.length - 1, n | 0));
    this.map.environment = envs[i];
    this.map.activeEnvironment = i;
    this.renderer.setEnvironment(this.setup.starfighterMode ? sfSky(this.map, envs[i]) : envs[i]);
  }
  setSpeed(s) {
    if (this.lock) {
      if (s !== this.speed) this.lock.setSpeed(s);
    } else this.speed = s;
  }

  command(cmd) {
    if (this.orbitalWin) return { why: 'The space battle is over' };
    if (this.observer) return null;
    if (this.spectator) {
      this.message('You are watching this battle.', 'bad');
      return null;
    }
    if (this.lock) {
      this.lock.command(this.planetaryHost ? { c: 'spaceOrder', order: cmd } : cmd);
      return null;
    }
    if (this.mirror) {
      this.mirror.command(cmd);
      return null;
    }
    this.tacticalStory?.command?.(this.world, cmd);
    const r = execute(this.world, this.human, cmd);
    this.commandResult(cmd, r);
    return r;
  }

  stepAIs() {
    const ais = this.ais,
      n = ais.length,
      G = this.world.goals;
    if (!n) return;
    const first = (this.aiTurn = ((this.aiTurn || 0) + 1) % n);
    if (G) {
      if (this.lock) G.budget = AI_STEP_WORK;
      else G.deadline = performance.now() + AI_STEP_MS;
    }
    try {
      for (let i = 0; i < n; i++) {
        const ai = ais[(first + i) % n];
        if (!this.sandbox?.commanderIdle(ai.player)) ai.update(TICK);
      }
    } finally {
      if (G) {
        G.deadline = undefined;
        G.budget = undefined;
      }
    }
  }

  commandResult(cmd, r) {
    if (r.why) {
      if (cmd.c === 'build' || cmd.c === 'ability' || cmd.c === 'reinforce' || cmd.c === 'special' || cmd.c === 'sfSpawn') {
        this.message(r.why, 'bad');
        this.audio.play('GUI_Bad_Sound');
      }
      if (cmd.c === 'build' && /population cap/i.test(r.why)) this.audio.play(this.human.faction.str('SFXEvent_Tactical_Pop_Cap_Reached'));
    }
  }

  beaconReady() {
    const me = this.human,
      w = this.world;
    return !!this.lock && !!me && !!beaconType(me.faction) && (!w.beacons || w.beacons.ready(me, w.time));
  }

  async openChat() {
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock?.();
      } catch {}
    }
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
    // (a starfighter battle has its bar at the top: the box goes under that, and the messages under the box)
    const messages = document.getElementById('messages'),
      bar = (this.world?.starfighterMode && this.ui?.battlefrontHud?.messagesTop) || 0,
      at = dlg.el.getBoundingClientRect();
    if (bar > at.top) {
      dlg.el.style.translate = `0 ${bar - at.top}px`;
      if (messages) messages.style.marginTop = at.height + 'px';
    }
    let team = !!this.chatTeam;
    dlg.check('IDC_TEAM_MEMBERS_ONLY', team, v => {
      team = this.chatTeam = v;
      box?.focus();
    });
    const box = dlg.edit('IDC_IME_EDITBOX');
    const close = () => {
      dlg.close();
      this.chatDlg = null;
      if (messages) messages.style.marginTop = '';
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
        (this.lock || this.sfNet)?.say(box.value, team);
        close();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });
    box.focus();
  }

  chatLine(from, text, team, mine) {
    if (!from) return;
    this.message(chatText(from, text, team), 'chat', from.color?.getHexString ? '#' + from.color.getHexString() : from.color || '');
    if (!mine) this.audio.play('GUI_Common_Chat_Receive');
  }

  switchSides(target = '') {
    if (this.setup.net || this.observer || !this.human) return false;
    const list = this.world.players,
      from = list.indexOf(this.human),
      to = switchTarget(list.length, from, i => !!list[i].faction?.bool('Is_Debug_Switchable_To', false), i => list[i].factionName, target);
    if (to === from || !list[to]) return false;
    const old = this.human,
      next = list[to];
    old.human = false;
    old.difficulty ||= 'medium';
    next.human = true;
    // With the battle on its own thread the computer players live there; it switches its sides too.
    if (this.mirror) this.mirror.command({ c: 'switchSides', to: next.id });
    else {
      this.ais = (this.ais || []).filter(a => a.player !== next);
      if (!old.team.mapSide) this.ais.push(new SkirmishAI(this.world, old, old.difficulty));
    }
    this.human = next;
    this.audio.human = next;
    this.world.viewer = next;
    this.ui?.refresh?.();
    return true;
  }
  // A faction a story script brings into the battle under a computer player type (ScriptHost.inBattle).
  addComputerPlayer(player) {
    const ai = new SkirmishAI(this.world, player, player.difficulty || 'medium');
    this.ais.push(ai);
    aiFreeStore(player.factionName, player.aiPlayerType)
      .then(fs => {
        if (this.scripts && fs.space) this.scripts.freeStore(player, fs.space, () => ai.mine().filter(e => !e.aiPlan), ai);
      })
      .catch(() => {});
    return ai;
  }
  takeOver(p) {
    if (this.world?.starfighterMode) return false;
    const pre = this.takeovers?.get(p);
    if (!pre?.brain || p.defeated) return false;
    p.human = false;
    p.difficulty = 'medium';
    const ai = new SkirmishAI(this.world, p, 'medium', pre.brain);
    this.ais.push(ai);
    if (this.scripts && pre.fs?.space) this.scripts.freeStore(p, pre.fs.space, () => ai.mine().filter(e => !e.aiPlan), ai);
    return true;
  }

  // the loading screen's word on who a multiplayer battle waits for (Lockstep.showWait); null once it begins
  loadWait(info, skip = null) {
    showLoadWait(waitText(info), skip);
  }

  async prepareLockstep() {
    progress('Preparing the battle', 1);
    const humans = this.world.players.filter(p => p.human);
    this.takeovers = this.setup.starfighterMode
      ? new Map()
      : new Map(
          await Promise.all(
            humans.map(async p => [
              p,
              {
                brain: await loadSpaceBrain(p.factionName).catch(() => null),
                fs: await aiFreeStore(p.factionName).catch(() => null)
              }
            ])
          )
        );
    await Promise.all([
      this.world.paths.deterministic(),
      this.scripts ? this.scripts.preloadAll() : null,
      ...this.ais.map(ai => ai.brainReady),
      ...(this.freeStores || [])
    ]);
    this.speed = 1;
    if (this.planetaryHost) {
      this.lock = this.planetaryHost.lock;
      return;
    }
    this.lock = new Lockstep(this, this.setup.net);
    if (this.mirror) {
      const { networkSpace } = await import('./game/spaceauthority.js');
      networkSpace(this);
    }
    progress('Waiting for the other players', 1);
    await this.lock.ready();
    if (window.autofireDefault) this.command({ c: 'autofire', on: true });
    this.missTicker = ticker(TICK * 1000, () => this.missedFrame());
  }
  wantsWorker() {
    if (this.setup.starfighterMode) return false;
    return (
      (this.setup.spaceWorker !== undefined ? !!this.setup.spaceWorker : !new URLSearchParams(location.search).has('nospaceworker')) &&
      (!this.setup.campaign || this.conquestOnBattleThread()) &&
      !this.setup.attract
    );
  }

  // Campaign space battles run on the battle thread: conquest, story plots, linked missions, tutorials and tactical
  // superweapons, alone or in multiplayer. ?nocampaignworker (here or on the page holding this frame) keeps them on the page.
  conquestOnBattleThread() {
    const off = w => {
      try {
        return new URLSearchParams(w.location.search).has('nocampaignworker');
      } catch {
        return false;
      }
    };
    // Battles in a galaxy's frame follow the switch on the page that holds them.
    return !!this.setup.campaign && !off(window) && !(window.top !== window && off(window.top));
  }

  shouldRecord() {
    const setup = this.setup;
    if (!this.wantsWorker() || setup.campaign || setup.net || setup.restore || setup.benchmark || setup.spectate) return false;
    return !!setup.replay || window.recordBattles !== false;
  }

  replayFinished(result) {
    this.paused = true;
    const checks = result.checked ? ` ${result.checked} checkpoint${result.checked === 1 ? '' : 's'} compared` : '';
    if (result.drift === null)
      this.message(`Replay reached the reported moment and is paused.${checks ? checks + ', all matched the recording.' : ''}`, 'good');
    else
      this.message(
        `Replay reached the reported moment and is paused, but it drifted from the recording at ${(result.drift / 30).toFixed(0)} s (step ${result.drift}).${checks}`,
        'bad'
      );
  }

  setLanguage(language) {
    return switchLanguage(language);
  }
  async showLoading(map) {
    if (this.setup.attract) return;
    const dlg = await showLoadScreen({ setup: this.setup, map, land: false, staged: true });
    if (dlg) hideSplash();
  }

  async endLoading() {
    window.loadLog?.push([Math.round(performance.now()), 'Loaded', diag.preloaded]);
    const direct = this.setup.benchmark || this.setup.restore || this.setup.direct || this.setup.net || this.setup.shooterNet || !!this.setup.starfighterMode;
    await endLoadScreen({
      direct,
      hold: on => {
        this.paused = on;
      },
      unlock: () => audio.unlock()
    });
  }

  touchView(dx, dy, turn) {
    this.ui?.touchView(dx, dy, turn);
  }

  toggleMenu() {
    if (this.setup.orbitalRTS && this.setup.orbitalSpace) {
      window.parent.game.orbitalRTS.goSurface();
      return window.parent.game.toggleMenu();
    }
    this.menus.toggle().then(ok => {
      if (!ok) this.plainMenu();
    });
  }

  plainMenu() {
    const m = $('menu');
    const open = m.classList.toggle('hidden') === false;
    if (!this.over) {
      this.paused = open;
      $('menuTitle').textContent = 'Paused';
      $('menuBody').innerHTML = '';
      $('resumeBtn').textContent = 'Resume';
    }
  }

  remember() {
    const w = this.world;
    (this.poses ||= new UnitPoses()).remember(w.units);
    for (const q of w.squads) {
      if (q.dead) continue;
      if (q.cx === undefined) {
        q.px = q.x;
        q.py = q.y;
      } else {
        q.px = q.cx;
        q.py = q.cy;
      }
      q.cx = q.x;
      q.cy = q.y;
    }
    // (the starfighter modes' thousands of shots keep these places in the shot store's columns: shots.js)
    if (w.starfighterMode) return rememberShots(w.shotStore(), w.projectiles);
    for (const p of w.projectiles) {
      if (p.cx === undefined) {
        p.px = p.x;
        p.py = p.y;
        p.pz = p.z;
        p.pa = p.age;
      } else {
        p.px = p.cx;
        p.py = p.cy;
        p.pz = p.cz;
        p.pa = p.ca;
      }
      p.cx = p.x;
      p.cy = p.y;
      p.cz = p.z;
      p.ca = p.age;
    }
  }

  present(k) {
    const w = this.world;
    const su = this.shownUnits || (this.shownUnits = []),
      sq = this.shownSquads || (this.shownSquads = []),
      sp = this.shownShots || (this.shownShots = []);
    su.length = 0;
    sq.length = 0;
    sp.length = 0;
    // a multiplayer Battlefront page flies its own craft itself: drawing it between the host's steps would put it back
    const own = this.mirror?.netOwn?.size ? this.mirror.netOwn : null;
    if (this.poses) {
      this.poses.present(w.units, k, su, own);
      w.shownPoses = this.poses;
    }
    for (const q of w.squads) {
      if (q.dead || q.cx === undefined || (q.px === q.cx && q.py === q.cy && q.cx === q.x && q.cy === q.y)) continue;
      if (own !== null && own.has(q)) continue;
      q.tx = q.x;
      q.ty = q.y;
      q.x = q.ix = q.px + (q.cx - q.px) * k;
      q.y = q.iy = q.py + (q.cy - q.py) * k;
      sq.push(q);
    }
    const shots = w.projectiles;
    if (w.starfighterMode) return presentShots(w.shotStore(), shots, k, sp);
    for (let i = 0; i < shots.length; i++) {
      const p = shots[i];
      if (p.dead || p.cx === undefined) continue;
      p.tx = p.x;
      p.ty = p.y;
      p.tz = p.z;
      p.ta = p.age;
      p.x = p.px + (p.cx - p.px) * k;
      p.y = p.py + (p.cy - p.py) * k;
      p.z = p.pz + (p.cz - p.pz) * k;
      if (p.ca !== undefined && p.pa !== undefined) p.age = p.pa + (p.ca - p.pa) * k;
      sp.push(p);
    }
  }

  settle() {
    const su = this.shownUnits,
      sq = this.shownSquads,
      sp = this.shownShots;
    if (!su) return;
    if (this.poses) this.poses.settle(su);
    for (const q of sq) {
      if (q.x === q.ix) q.x = q.tx;
      if (q.y === q.iy) q.y = q.ty;
    }
    if (this.world?.starfighterMode) settleShots(this.world.shotStore(), sp);
    else
      for (let i = 0; i < sp.length; i++) {
        const p = sp[i];
        p.x = p.tx;
        p.y = p.ty;
        p.z = p.tz;
        p.age = p.ta;
      }
    su.length = 0;
    sq.length = 0;
    sp.length = 0;
  }

  missedFrame() {
    if (this.over) {
      this.missTicker.stop();
      return;
    }
    const now = performance.now();
    if (!document.hidden && now - this.last < 3 * TICK * 1000) return;
    const real = Math.max(0, Math.min(0.1, (now - this.last) / 1000));
    this.last = now;
    if (this.mirror) this.mirror.frame(real);
    else if (this.lock) this.lockFrame(real);
    else if (this.sfNet) this.sfHostSteps(real);
  }

  // A hosted starfighter battle while the host's tab is hidden: the battle's steps only (each one sends its news to
  // the other pilots, sfnet.js), with no drawing.
  sfHostSteps(real) {
    const w = this.world;
    this.settle();
    this.owed = Math.min((this.owed || 0) + real, 4 * TICK);
    while (this.owed >= TICK && !this.over) {
      if (!this.midStep) w.updateBegin(TICK);
      w.updateSome(Infinity);
      w.updateEnd();
      if (!w.aiSuspended) this.stepAIs();
      this.midStep = false;
      this.owed -= TICK;
    }
  }

  stepPlanetary() {
    this.giveLateModels();
    this.world.updateBegin(TICK);
    this.finishSpaceTick();
    this.scripts?.updateStory(TICK);
  }

  finishSpaceTick() {
    const w = this.world;
    w.updateSome(Infinity);
    w.updateEnd();
    this.midStep = false;
    diag.lap('logic');
    if (!w.aiSuspended) this.stepAIs();
    if (this.scripts) this.scripts.update(TICK);
    if (this.advisor) this.advisor.update(TICK);
    this.campaignVictoryStep();
    this.instant?.step(TICK);
    this.retreat?.step(TICK);
    this.stepCinematicJumps(TICK);
    diag.lap('ai');
    this.remember();
  }

  lockFrame(real) {
    const w = this.world,
      lock = this.lock;
    this.settle();
    const behind = lock.behind();
    if (this.paused) this.owed = 0;
    this.owed = Math.min((this.owed || 0) + (this.paused ? 0 : real * this.speed), (4 + behind * TURN) * TICK);
    if (behind > 1) this.owed = Math.max(this.owed, Math.min(behind, 3) * TICK);
    const t0 = performance.now();
    for (;;) {
      if (!this.midStep) {
        if (!w.paths.ready() || this.artHeld() || !lock.step()) break;
        if (this.paused) {
          this.owed = 0;
          break;
        }
        this.giveLateModels();
        w.updateBegin(TICK);
        this.midStep = true;
      }
      if (this.owed < TICK) {
        if (!this.paused) w.updateSome(Math.ceil(w.units.length * Math.min(1, (this.owed + real * this.speed) / TICK)));
        break;
      }
      this.finishSpaceTick();
      lock.stepped();
      this.owed -= TICK;
    }
    lock.frame(
      this.owed / TICK,
      1,
      !w.paths.ready() ? 'route planning' : this.artHolds?.size ? 'loading art' : null,
      performance.now() - t0
    );
    if (lock.started && !this.paused && this.owed >= TICK) {
      if ((this.stalled = (this.stalled || 0) + real) > 2 && !this.stallSaid) {
        this.stallSaid = true;
        const who = w.paths.ready() ? lock.waitingFor() : [];
        this.message(who.length ? `Waiting for ${who.join(', ')}…` : 'Waiting…', 'bad');
      }
    } else {
      this.stalled = 0;
      this.stallSaid = false;
    }
    this.present(lock.started ? Math.min(1, this.owed / TICK) : 0);
    diag.lap('logic');
  }

  frame(now) {
    if (this.modeSuspended) return;
    // a battle draws at most the frame cap (the menu backdrop at most MENU_FPS); the benchmark measures uncapped
    // the starfighter modes draw at most 60 whatever the setting, for a steady frame rate, at a whole share of the
    // screen's refresh (steadyframes.js)
    const steady = (this.steadyFrames ||= new SteadyFrames()),
      starfighter = !!this.world?.starfighterMode && !this.setup.benchmark && !this.setup.attract;
    if (!this.frameGate) {
      const modeCap = () => (this.world?.starfighterMode ? steady.cap(Math.min(frameCap() || STARFIGHTER_FPS, STARFIGHTER_FPS)) : frameCap());
      this.frameGate = new FrameGate(this.setup.benchmark ? 0 : this.setup.attract ? menuFrameCap : modeCap);
    }
    const gate = this.frameGate;
    gate.cancel();
    steady.note(now);
    // (steady frames are measured from a callback every refresh, so a skipped one asks for the next at once)
    if (gate.skip(now)) return starfighter && !steady.unlimited ? void requestAnimationFrame(this.frame) : gate.later(this.frame, now);
    requestAnimationFrame(this.frame);
    if (starfighter) steady.frameDrawn(now, steady.cap(Math.min(frameCap() || STARFIGHTER_FPS, STARFIGHTER_FPS)));
    diag.begin(now);
    const real = Math.max(0, Math.min(0.1, (now - this.last) / 1000));
    if (this.bench) this.bench.tick(now - this.last, now);
    this.last = now;
    // (the flight camera times itself by this frame's own time, as the drawn poses are: chaseview.js)
    if (this.renderer?.chase) this.renderer.chase.frameAt = now;
    this.sfThread?.frame();
    if (this.mirror) {
      this.spaceNet?.clientFrame(real);
      this.mirror.frame(real);
      this.spaceNet?.afterMirror(real);
      diag.lap('logic');
    } else if (this.planetaryHost) {
      this.settle();
      this.present(Math.min(1, (this.planetaryHost.owed || 0) / TICK));
    } else if (this.lock) this.lockFrame(real);
    else if (!this.orbitalWin && !this.paused && !this.tacticalMovies?.pausesMode) {
      const w = this.world,
        // (a page whose battle is on its own thread slows with it when it cannot keep up)
        pace = this.speed * (this.sfThread?.rate ?? 1);
      this.settle();
      this.owed = Math.min((this.owed || 0) + real * pace, 4 * TICK);
      for (;;) {
        if (!this.midStep) {
          w.updateBegin(TICK);
          this.midStep = true;
        }
        if (this.owed >= TICK) {
          w.updateSome(Infinity);
          w.updateEnd();
          diag.lap('logic');
          if (!w.aiSuspended) this.stepAIs();
          if (this.scripts) this.scripts.update(TICK);
          if (this.advisor) this.advisor.update(TICK);
          this.campaignVictoryStep();
          this.instant?.step(TICK);
          this.retreat?.step(TICK);
          this.stepCinematicJumps(TICK);
          diag.lap('ai');
          this.remember();
          this.spaceNet?.hostStep();
          this.midStep = false;
          this.owed -= TICK;
          if (this.orbitalWin) break;
          continue;
        }
        w.updateSome(Math.ceil(w.units.length * Math.min(1, (this.owed + real * pace) / TICK)));
        break;
      }
      this.present(this.owed / TICK);
      diag.lap('logic');
    }
    const storyDelta = this.orbitalWin || this.paused || this.tacticalMovies?.pausesMode ? 0 : real * this.speed;
    if (!this.planetaryHost) this.scripts?.updateStory(storyDelta);
    this.tacticalCinematics?.update(storyDelta);
    stepCutsceneSkip(this);
    this.tacticalMovies?.update(real, !!this.paused || (!!this.menus?.open && !this.setup.attract));
    this.movies?.update(real);
    this.tacticalStory?.update();
    tacticalIntro(this);
    stepTacticalSpeech(this, real);
    if (this.tutorialFx || this.dualFlash) {
      stepDualFlash(this, real);
      this.tutorialFx?.update(real);
    }
    this.linkedPresentation?.update(real, !!this.menus?.open);
    this.linkedPresentation?.paint();
    this.ui.update(real);
    this.spaceShooter?.frame(real);
    this.superweaponHUD?.update(real);
    this.pauseShell?.update();
    diag.lap('hud');
    const rig = this.renderer.rig;
    const cine = this.cine;
    this.updateMusic();
    this.updateSpotted();
    if (cine.on && cine.lookX !== undefined) {
      audio.listener.x = cine.lookX;
      audio.listener.y = cine.lookY;
      audio.listener.dist = Math.max(300, cine.camDist);
    } else {
      audio.listener.x = rig.x;
      audio.listener.y = rig.y;
      audio.listener.dist = rig.dist;
    }
    {
      const c = this.renderer.camera.position;
      audio.listener.cx = c.x;
      audio.listener.cy = c.y;
      audio.listener.cz = c.z;
      audio.listenFrom(
        this.renderer.camera,
        this.spaceShooter?.flying ? this.spaceShooter.me : null,
        !!(this.world.starfighterMode || this.ui.ctl?.battlefront)
      );
    }
    this.ui.updateFlightFeel();
    if ((this.loopTimer = (this.loopTimer || 0) - real) <= 0) {
      this.loopTimer = 0.2;
      const em = this.paused ? [] : this.world.loopEmitters(this.emitters || (this.emitters = []));
      const star = cine.on && cine.subject && !cine.subject.dead ? cine.subject : null;
      const focus = star && star.type.str('SFXEvent_Engine_Cinematic_Focus_Loop');
      if (focus && !this.paused) em.push({ id: 'cine', event: focus, x: audio.listener.x, y: audio.listener.y });
      if (!this.paused) this.ui.flightLoops(em);
      audio.setLoops(em);
    }
    diag.lap('sound');
    // Orbital Battlefront: while the player is down on the planet this space battle runs in a hidden frame,
    // fought but not drawn (see game/orbitlink.js)
    if (window.orbitalHidden) return diag.end();
    // (the copy's shots flown on their own thread are put in place: sfcopylink.js)
    this.sfCopy?.sync();
    this.renderer.render(this.world, this.paused ? 0 : real * this.speed, g => this.spaceShooter?.overlay(g) || this.ui.drawOverlay(g));
    if (this.world.starfighterMode && !this.paused) (this.craftStock ||= new CraftStock(this.world, this.renderer)).frame(now, performance.now() - now);
    if (starfighter) steady.worked(performance.now() - now);
    diag.end();
  }
}

async function boot() {
  mark('Starting the service worker');
  await startServiceWorker();
  mark('Checking for a new build');
  const build = await ensureCurrentBuild();
  try {
    sessionStorage.removeItem('swr-relinked');
    sessionStorage.removeItem('swr-module-retry');
  } catch {}
  if (!hostMenu()) await offerDesktopApp(new URLSearchParams(location.search));
  const tag = document.createElement('div');
  tag.id = 'buildTag';
  tag.textContent = 'build ' + build;
  document.body.appendChild(tag);
  mark('Opening the game and mod folders');
  const local = await fromInstall();
  mark('Looking for the game data');
  if (!local && !(await assetsAvailable())) {
    hideSplash();
    progress('No game data found in this browser.');
    $('needData').classList.remove('hidden');
    return;
  }
  try {
    await loadGameData(progress);
    new Pointers(document.documentElement).set('POINTER_NORMAL');
    progress('Loading interface', 1);
    await loadIcons();
  } catch (e) {
    hideSplash();
    progress('Failed to load game data: ' + e.message);
    console.error(e);
    return;
  }
  FACTIONS.push(...skirmishFactions());
  if (!FACTIONS.length) {
    hideSplash();
    progress('This game data has no faction that can be played in a skirmish.');
    return;
  }
  const { space: maps, land: landMaps, custom: customMaps } = await skirmishMaps();
  setTimeout(warmDynamicMaps, 4000);
  const anyMap = m => isDynamic(m) || [maps, landMaps, customMaps.space, customMaps.land].some(l => l.includes(m));
  const launch = setup => {
    // a networked game's names came from other players' pages
    if (setup.net || setup.shooterNet) cleanSetupNames(setup);
    if (setup.mode === 'galactic' && setup.net && !galaxyFrameSetup()) {
      startGalaxyFrame(setup);
      return Promise.resolve();
    }
    autoColors(setup.players, setup.teamFactions, SLOT_COLORS);
    const game =
      setup.mode === 'land'
        ? new LandGame(setup, { audio, progress })
        : setup.mode === 'galactic'
          ? new GalacticGame(setup, { audio, progress })
          : new Game({ benchmark: 0, ...setup });
    // Entering a tactical battle can load a fresh page. Restore the mission files
    // before either the map or the battle worker requests the story plots.
    const start = async () => {
      if (setup.campaign?.galaxy?.storyBonus) await provideBonus(setup.campaign.galaxy.storyBonus);
      return game.start();
    };
    return start().catch(e => {
      // a game left while it was still loading has let go of its parts (see endGame): its loading stops on them
      if (game.ended) return;
      console.error(e);
      try {
        setup.net?.session?.close?.();
        setup.sfNet?.session?.close?.();
      } catch {}
      dropLoadScreen();
      // a multiplayer battle's loading beacon tells the others it could not start
      window.loadFailed = String(e?.message || e || 'failed');
      if (setup.orbitalSpace && (setup.orbitalRTS || window.parent.game?.shooter?.link?.spaceReady)) throw e;
      if (setup.linkedTactical && window.parent !== window) window.parent.game?.abortLinkedTactical(e.message);
      else showMessage('Failed to start: ' + e.message);
    });
  };
  const leaveFor = mode => {
    if (window.game) endGame(mode || 'space');
  };
  const relaunch = setup => {
    leaveFor(setup.mode === 'land' ? 'land' : 'space');
    return launch(setup);
  };
  const sel = $('pickMap');
  const quickSpace = maps.length ? maps : customMaps.space,
    quickLand = landMaps.length ? landMaps : customMaps.land;
  for (const m of quickSpace) {
    const o = document.createElement('option');
    o.value = m;
    o.textContent = mapTitle(m);
    sel.appendChild(o);
  }
  const params = modParams(new URLSearchParams(location.search));
  // a drop-in room's host or joiner goes by the name from the URL, else the name set in the multiplayer lobby
  const mpName = () => (params.get('name') || storedName() || 'Player').slice(0, 24);
  const pref = quickSpace.find(m => m.toUpperCase().includes((params.get('map') || 'KUAT').toUpperCase()));
  if (pref) sel.value = pref;
  const label = f => db.t(db.faction(f).str('Text_ID')) || f;
  const other = f => FACTIONS.find(x => x !== f);
  const named = n => FACTIONS.find(f => f.toUpperCase() === (n || '').toUpperCase());
  const myFaction = named(params.get('faction')) || named('Empire') || FACTIONS[0];
  const foeFaction =
    named(params.get('enemy')) || (myFaction !== named('Rebel') && named('Rebel')) || FACTIONS.find(f => f !== myFaction) || myFaction;
  const getTeam1 = choices(
    $('pickTeam1'),
    FACTIONS.map(f => [f, label(f)]),
    myFaction
  );
  const getTeam2 = choices(
    $('pickTeam2'),
    FACTIONS.map(f => [f, label(f)]),
    foeFaction
  );
  const getCredits = choices(
    $('pickCredits'),
    (() => {
      const { lo, hi } = skirmishCreditRange();
      const picks = [...new Set([lo, 2000, 4000, 6000, 8000, 15000, 25000, 50000, 100000, hi])].filter(c => c >= lo && c <= hi);
      return picks.sort((a, b) => a - b).map(c => [c, c.toLocaleString('en-US')]);
    })(),
    (() => {
      const { lo, hi } = skirmishCreditRange();
      return Math.min(hi, Math.max(lo, +(params.get('credits') || 6000)));
    })()
  );
  const getPop = choices(
    $('pickPop'),
    [
      [0, 'Default'],
      [20, '20'],
      [30, '30'],
      [50, '50'],
      [100, '100'],
      [200, '200'],
      [300, '300'],
      [500, '500'],
      [1000, '1000'],
      [2000, '2000'],
      [5000, '5000'],
      [9999, '9999']
    ],
    +(params.get('popcap') || 0)
  );
  const getFog = choices(
    $('pickFog'),
    [
      [true, 'On'],
      [false, 'Off']
    ],
    params.get('fog') !== '0'
  );

  const PALETTE = SLOT_COLORS;
  const MAX_PLAYERS = MAX_SLOTS;
  const players = [
    params.has('spectate')
      ? { human: false, team: 0, difficulty: params.get('difficulty') || 'medium', color: PALETTE[0], auto: true }
      : { human: true, team: 0, color: PALETTE[0], auto: true }
  ];
  const addBot = (team, difficulty = params.get('difficulty') || 'medium') => {
    if (players.length >= MAX_PLAYERS) return;
    const color = PALETTE.find(c => !players.some(p => p.color === c)) || PALETTE[players.length % PALETTE.length];
    players.push({ human: false, team, difficulty, color, auto: true });
  };
  addBot(1);
  for (let i = 0; i < +(params.get('allies') || 0); i++) addBot(0);
  for (let i = 1; i < +(params.get('enemies') || 1); i++) addBot(1);
  const list = $('players');
  const select = (options, value, onChange) => {
    const s = document.createElement('select');
    for (const [v, text] of options) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = text;
      s.appendChild(o);
    }
    s.value = value;
    s.onchange = () => onChange(s.value);
    return s;
  };
  const renderPlayers = () => {
    list.replaceChildren();
    let bot = 0;
    for (const p of players) {
      const row = document.createElement('div');
      row.className = 'player';
      const name = document.createElement('span');
      name.className = 'pname';
      name.textContent = p.human ? 'You' : `Bot ${++bot}`;
      const team = select(
        [
          [0, 'Team 1'],
          [1, 'Team 2']
        ],
        p.team,
        v => {
          p.team = +v;
        }
      );
      const diff = p.human
        ? document.createElement('span')
        : select(
            [
              ['easy', 'Easy'],
              ['medium', 'Medium'],
              ['hard', 'Hard']
            ],
            p.difficulty,
            v => {
              p.difficulty = v;
            }
          );
      if (p.human) {
        diff.className = 'pdiff';
        diff.textContent = 'Player';
      }
      const color = document.createElement('input');
      color.type = 'color';
      color.value = p.color;
      color.oninput = () => {
        p.color = color.value;
      };
      const del = document.createElement('button');
      del.textContent = '✕';
      del.title = 'Remove';
      del.className = 'del';
      if (p.human) del.style.visibility = 'hidden';
      del.onclick = () => {
        players.splice(players.indexOf(p), 1);
        renderPlayers();
      };
      row.append(name, team, diff, color, del);
      list.appendChild(row);
    }
    $('addBot').disabled = players.length >= MAX_PLAYERS;
    $('lobbyError').textContent = '';
  };
  $('addBot').onclick = () => {
    const n0 = players.filter(p => p.team === 0).length;
    addBot(n0 <= players.length - n0 ? 0 : 1);
    renderPlayers();
  };
  renderPlayers();

  const startFromSave = snap => {
    const why = validate(snap);
    if (why) {
      alert(why);
      return;
    }
    if (!snap.campaign && snap.mode !== 'galactic' && !anyMap(snap.setup.mapFile)) {
      alert('This save is on a map that is not in your game data.');
      return;
    }
    audio.unlock();
    leaveFor(snap.mode === 'galactic' ? 'galactic' : snap.campaign ? snap.campaign.setup.mode : snap.mode);
    if (snap.mode === 'galactic') {
      new GalacticGame({ ...snap.setup, restore: snap.galaxy }, { audio, progress }).start().catch(e => {
        console.error(e);
        showMessage('Failed to load the save: ' + e.message);
      });
      return;
    }
    if (snap.campaign) {
      launch({ ...snap.campaign.setup, restore: snap }).catch?.(e => {
        console.error(e);
        showMessage('Failed to load the save: ' + e.message);
      });
      return;
    }
    if (snap.mode === 'land') {
      launch({ ...snap.setup, mode: 'land', players: snap.setup.players.map(p => ({ ...p })), restore: snap });
      return;
    }
    new Game({ ...snap.setup, players: snap.setup.players.map(p => ({ ...p })), restore: snap }).start().catch(e => {
      console.error(e);
      showMessage('Failed to load the save: ' + e.message);
    });
  };
  const loadSave = async id => {
    if (window.game?.setup?.net) {
      try {
        sessionStorage.setItem('swr-load', id);
      } catch {}
      leaveTo(location.pathname);
      return;
    }
    const snap = await getSave(id);
    if (snap) startFromSave(snap);
    else alert('That save could not be read.');
  };
  const fmtWhen = iso => {
    try {
      return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    } catch {
      return '';
    }
  };
  const renderSaves = async () => {
    const saves = (await listSaves()).filter(s => !s.mp);
    for (const box of document.querySelectorAll('.savelist')) {
      box.replaceChildren();
      if (!saves.length) {
        const e = document.createElement('p');
        e.className = 'hint';
        e.textContent = 'No saved games yet.';
        box.appendChild(e);
        continue;
      }
      for (const sv of saves) {
        const row = document.createElement('div');
        row.className = 'saverow';
        const info = document.createElement('div');
        info.className = 'saveinfo';
        const t = document.createElement('b');
        t.textContent = sv.name;
        const d = document.createElement('span');
        d.textContent = `${(sv.summary.factions || []).join(' vs ')} · ${fmtWhen(sv.saved)}`;
        info.append(t, d);
        const btn = (label, title, fn) => {
          const b = document.createElement('button');
          b.textContent = label;
          b.title = title;
          b.onclick = fn;
          return b;
        };
        row.append(
          info,
          btn('Load', 'Load this game', () => loadSave(sv.id)),
          btn('Download', 'Save it as a file on this computer', async () => {
            const snap = await getSave(sv.id);
            if (snap) downloadSave(snap);
          }),
          btn('✕', 'Delete this save', async () => {
            if (confirm(`Delete "${sv.name}"?`)) {
              await deleteSave(sv.id);
              renderSaves();
            }
          })
        );
        box.appendChild(row);
      }
    }
  };
  const saveStatus = (text, cls = '') => {
    for (const e of document.querySelectorAll('.savestatus')) {
      e.textContent = text;
      e.className = 'savestatus hint ' + cls;
    }
  };
  $('saveNow').onclick = async () => {
    const g = window.game;
    if (!g || g.over) {
      saveStatus('There is no battle in progress to save.', 'bad');
      return;
    }
    if (g.noSave) {
      saveStatus('This battle cannot be saved.', 'bad');
      return;
    }
    try {
      const snap = await snapshotNow(g);
      await putSave(snap);
      if (snap.scriptsLost) saveStatus(SCRIPTS_LOST_WARNING, 'bad');
      else saveStatus('Game saved.', 'good');
      renderSaves();
    } catch (e) {
      console.error(e);
      saveStatus('Could not save: ' + e.message, 'bad');
    }
  };
  for (const input of document.querySelectorAll('.saveimport')) {
    input.onchange = async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      try {
        const { snap } = await importSaveFile(file);
        saveStatus(`Imported "${snap.name}".`, 'good');
        renderSaves();
      } catch (e) {
        saveStatus(e.message, 'bad');
      }
    };
  }
  renderSaves();

  const go = () => {
    if (![0, 1].every(t => players.some(p => p.team === t))) {
      $('lobbyError').textContent = 'Each team needs at least one player.';
      return;
    }
    audio.unlock();
    if (params.get('mode') === 'galactic') {
      new GalacticGame(
        {
          campaign: params.get('campaign') || 'Sandbox_Equal_Footing_Empire',
          faction: params.get('faction'),
          ...(params.get('mission') ? { storyMission: params.get('mission') } : {}),
          ...(params.get('bonus') ? { storyBonus: params.get('bonus') } : {})
        },
        { audio, progress }
      )
        .start()
        .catch(e => {
          console.error(e);
          showMessage('Failed to start: ' + e.message);
        });
      return;
    }
    if (params.has('sandbox')) {
      const land = params.get('mode') === 'land' && quickLand.length,
        list = land ? [...quickLand, ...customMaps.land] : [...quickSpace, ...customMaps.space],
        want = (params.get('map') || (land ? 'TATOOINE' : 'KUAT')).toUpperCase();
      launch(
        sandboxSetup({
          mode: land ? 'land' : 'space',
          mapFile: list.find(m => m.toUpperCase().includes(want)) || list[0],
          factions: FACTIONS,
          fog: params.get('fog') === '1'
        })
      );
      return;
    }
    if (params.get('mode') === 'land' && quickLand.length) {
      const want = (params.get('map') || 'TATOOINE').toUpperCase();
      const all = players.map(p => ({ ...p }));
      for (let i = 0, n = Math.min(6, +params.get('bots') || 0); i < n; i++)
        all.push({
          human: false,
          team: i % 2,
          difficulty: 'normal',
          color: ['#3aa0ff', '#ff8a2a', '#b46cff', '#35d0c0', '#d0d050', '#c0c0c0'][i]
        });
      const lbench = params.has('benchmark') ? Math.max(1, Math.min(200, +params.get('benchmark') || 30)) : 0;
      const lmp = params.has('mptest')
        ? { net: { session: { on: () => () => {}, send() {}, broadcast() {} }, me: 0 }, seed: +params.get('mptest') || 1 }
        : {};
      if (lmp.net)
        all.forEach(p => {
          if (p.human) Object.assign(p, { peer: 0, name: 'Test' });
        });
      launch({
        ...lmp,
        mode: 'land',
        benchmark: lbench,
        ...(params.has('orbitalrts') ? { orbitalRTS: true, orbital: true, spaceMap: pref || quickSpace[0] } : {}),
        direct: true,
        preBuilt: params.get('prebuilt') !== '0',
        mapFile: [...quickLand, ...customMaps.land].find(m => m.toUpperCase().includes(want)) || quickLand[0],
        credits: getCredits(),
        popCap: lbench ? 9999 : getPop(),
        fog: lbench ? false : getFog(),
        teamFactions: [getTeam1(), getTeam2()],
        players: all,
        ...(params.has('spectate') ? { spectate: true } : {}),
        ...(params.has('mphost') ? { shooterNet: { role: 'host', room: params.get('mphost'), name: mpName() } } : {})
      });
      return;
    }
    const bench = params.has('benchmark') ? Math.max(1, Math.min(400, +params.get('benchmark') || 100)) : 0;
    const benchSpacing = params.has('spacing') ? Math.max(20, +params.get('spacing') || 230) : 0;
    const mptest = params.has('mptest') ? { session: { on: () => () => {}, send() {}, broadcast() {} }, me: 0 } : null;
    new Game({
      ...(mptest ? { net: mptest, seed: +params.get('mptest') || 1 } : {}),
      // (?seed=N: the same battle each time, for timing runs)
      ...(params.has('seed') && !mptest ? { seed: +params.get('seed') >>> 0 } : {}),
      benchmark: bench,
      benchSpacing,
      benchPads: params.has('padfleet'),
      direct: true,
      mapFile: sel.value,
      credits: getCredits(),
      popCap: bench ? 9999 : getPop(),
      fog: bench ? false : params.has('sfmode') ? sfModeFog(params.get('sfmode')) : getFog(),
      spaceBattlefront: params.has('sfmode') ? true : params.has('battlefront') ? params.get('battlefront') !== '0' : false,
      // ?sfmode= takes a mode key or a short name (flash, bf2, deep; the earlier fleet and classic still work).
      ...(params.has('sfmode') ? { starfighterMode: sfModeKey(params.get('sfmode')) || 'flash_action' } : {}),
      // Deep Strike testing: &dsrole=defend puts you on the defending side, &dsvariant=capital|station|convoy fixes the target.
      ...(params.has('sfmode') && sfModeKey(params.get('sfmode')) === 'deep_strike'
        ? { sfOptions: { attackerTeam: params.get('dsrole') === 'defend' ? 1 : 0, ...(params.get('dsvariant') ? { variant: params.get('dsvariant') } : {}) } }
        : {}),
      // Fleet Battle testing: &fbsquads=84|32 sets the squadrons a side, &fbmore the larger fleets, &fblines Battle lines.
      ...(params.has('sfmode') && sfModeKey(params.get('sfmode')) === 'bf2_fleet_battle' && (params.has('fbsquads') || params.has('fbmore') || params.has('fblines'))
        ? { sfOptions: { ...(params.has('fbsquads') ? { squads: +params.get('fbsquads') } : {}), ...(params.has('fbmore') ? { moreShips: true } : {}), ...(params.has('fblines') ? { lines: true } : {}) } }
        : {}),
      teamFactions: params.has('sfmode') ? sfPicks([getTeam1(), getTeam2()], FACTIONS) : [getTeam1(), getTeam2()],
      players: players.map(p => ({ ...p, ...(mptest && p.human ? { peer: 0, name: 'Test' } : params.has('sfmode') && params.has('sfhost') && p.human ? { peer: 0 } : {}) })),
      // (?sfmode=academy starts Flight Academy as its menu button does: its own two sides, one pilot and one AI)
      ...(params.has('sfmode') && sfModeKey(params.get('sfmode')) === 'flight_academy' ? academySetup(params.get('part')) : {}),
      ...(params.has('spectate') ? { spectate: true } : {}),
      // ?sfhost=<room>: host the starfighter battle for pilots joining with ?sfjoin=<room>
      ...(params.has('sfmode') && params.has('sfhost') ? { sfNet: { role: 'host', me: 0, room: params.get('sfhost'), name: params.get('name') || 'Host', relaunch } } : {}),
      // a test host for space Battlefront multiplayer; others join with play.html?mpjoin=ROOM
      ...(params.has('mphost') && params.has('spaceshooter') ? { shooterNet: { role: 'host', room: params.get('mphost'), name: mpName() }, spaceShooter: true } : {})
    })
      .start()
      .catch(e => {
        console.error(e);
        showMessage('Failed to start: ' + e.message);
      });
  };
  $('startBtn').onclick = go;
  hudButtons();
  $('resumeBtn').onclick = () => window.game?.plainMenu();
  $('quitBtn').onclick = () => toMainMenu();
  $('musicVol').value = audio.musicVolume;
  $('sfxVol').value = audio.sfxVolume;
  $('musicVol').oninput = e => audio.setMusicVolume(+e.target.value);
  $('sfxVol').oninput = e => {
    audio.sfxVolume = +e.target.value;
  };
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem('swr-volume') || '{}');
    } catch {
      return {};
    }
  })();
  if (saved.music !== undefined) {
    audio.setMusicVolume(saved.music);
    $('musicVol').value = saved.music;
  }
  if (saved.sfx !== undefined) {
    audio.sfxVolume = saved.sfx;
    $('sfxVol').value = saved.sfx;
  }
  if (saved.voice !== undefined) audio.voiceVolume = saved.voice;
  try {
    const m = parseFloat(localStorage.getItem('swr-master'));
    if (Number.isFinite(m)) audio.setMasterVolume(m);
  } catch {}
  $('voiceVol').value = audio.voiceVolume;
  $('voiceVol').oninput = e => {
    audio.voiceVolume = +e.target.value;
  };
  const store = () => {
    try {
      localStorage.setItem('swr-volume', JSON.stringify({ music: audio.musicVolume, sfx: audio.sfxVolume, voice: audio.voiceVolume }));
    } catch {}
  };
  for (const id of ['musicVol', 'sfxVol', 'voiceVol']) $(id).addEventListener('change', store);
  const GFX = { Shadows: 'shadows', Bloom: 'bloom', Heat: 'heat', Flare: 'flare' };
  {
    const box = $('optCaptureBars');
    let on = false;
    try {
      on = localStorage.getItem('swr-capturebars') === '1';
    } catch {}
    box.checked = on;
    window.showCaptureBars = on;
    box.parentElement.title = 'A bar over a structure being captured shows how far along the capture is.';
    box.onchange = () => {
      window.showCaptureBars = box.checked;
      try {
        localStorage.setItem('swr-capturebars', box.checked ? '1' : '0');
      } catch {}
    };
  }
  {
    const box = $('optAllUnitIcons');
    let on = false;
    try {
      on = localStorage.getItem('swr-alluniticons') === '1';
    } catch {}
    box.checked = on;
    window.showAllUnitIcons = on;
    box.parentElement.title = 'Every unit carries its icon over it, not only squadrons and heroes.';
    box.onchange = () => {
      window.showAllUnitIcons = box.checked;
      try {
        localStorage.setItem('swr-alluniticons', box.checked ? '1' : '0');
      } catch {}
    };
  }
  {
    const box = $('optHardpointBars');
    let on = false;
    try {
      on = localStorage.getItem('swr-hardpointbars') === '1';
    } catch {}
    box.checked = on;
    window.showHardpointBars = on;
    box.parentElement.title = 'A small health bar under each hardpoint reticle, besides the reticle colour.';
    box.onchange = () => {
      window.showHardpointBars = box.checked;
      try {
        localStorage.setItem('swr-hardpointbars', box.checked ? '1' : '0');
      } catch {}
    };
  }
  {
    const box = $('optPlanetaryFlight');
    box.parentElement.title = 'Turn this off to switch instantly in Planetary RTS. Each player controls their own camera.';
    try {
      box.checked = localStorage.getItem('swr-planetary-flight') !== '0';
    } catch {}
    box.onchange = () => {
      try {
        localStorage.setItem('swr-planetary-flight', box.checked ? '1' : '0');
      } catch {}
    };
  }
  {
    const box = $('optRecordBattles');
    let on = true;
    try {
      on = localStorage.getItem('swr-record-battles') !== '0';
    } catch {}
    box.checked = on;
    window.recordBattles = on;
    box.parentElement.title =
      'Space skirmishes run the way multiplayer battles do and keep every order, so a bug report can replay the battle up to the moment it was made. Takes effect from the next battle.';
    box.onchange = () => {
      window.recordBattles = box.checked;
      try {
        localStorage.setItem('swr-record-battles', box.checked ? '1' : '0');
      } catch {}
    };
  }
  {
    const box = $('optKeyLabels');
    let on = false;
    try {
      on = localStorage.getItem('swr-keylabels') === '1';
    } catch {}
    box.checked = on;
    document.body.classList.toggle('hide-key-labels', !on);
    box.parentElement.title = 'Each command bar button shows its hotkey in its top-left corner.';
    box.onchange = () => {
      document.body.classList.toggle('hide-key-labels', !box.checked);
      try {
        localStorage.setItem('swr-keylabels', box.checked ? '1' : '0');
      } catch {}
    };
  }
  {
    const box = $('optMultiPlace');
    let on = true;
    try {
      on = localStorage.getItem('swr-multiplace') !== '0';
    } catch {}
    box.checked = on;
    window.multiPlace = on;
    box.parentElement.title =
      'A click on the reinforcement window adds the unit to a hand at the cursor, to call several in together. Off: one at a time.';
    box.onchange = () => {
      window.multiPlace = box.checked;
      try {
        localStorage.setItem('swr-multiplace', box.checked ? '1' : '0');
      } catch {}
    };
  }
  {
    const box = $('optReinforceTurn');
    let on = true;
    try {
      on = localStorage.getItem('swr-reinforce-turn') !== '0';
    } catch {}
    box.checked = on;
    window.reinforceTurn = on;
    box.parentElement.title =
      'While placing reinforcements, the mouse wheel turns them; press and drag to set the way one faces, or lay several out along a line. Off: they face the default way.';
    box.onchange = () => {
      window.reinforceTurn = box.checked;
      try {
        localStorage.setItem('swr-reinforce-turn', box.checked ? '1' : '0');
      } catch {}
    };
  }
  initCursorLock();
  initSoftCursor();
  {
    const box = $('optDiscord');
    box.checked = discordSetting();
    box.parentElement.hidden = !inApp();
    box.parentElement.title = 'Shows your current game, map or battle under your name on Discord, while the Discord app is running.';
    box.onchange = () => setDiscord(box.checked);
    initDiscord();
  }
  restoreFullscreen();
  restoreWindowSize();
  {
    const box = $('optLineMove');
    let on = true;
    try {
      on = localStorage.getItem('swr-line-move') !== '0';
    } catch {}
    box.checked = on;
    window.lineMove = on;
    box.parentElement.title =
      'With several units selected, hold the right mouse button and drag to lay them out along a line, facing across it; the wheel changes which kinds go in front.';
    box.onchange = () => {
      window.lineMove = box.checked;
      try {
        localStorage.setItem('swr-line-move', box.checked ? '1' : '0');
      } catch {}
    };
  }
  {
    const box = $('optDirectControl');
    let on = false;
    try {
      on = localStorage.getItem('swr-direct') === '1';
    } catch {}
    box.checked = on;
    window.directControl = on;
    box.parentElement.title =
      'Select one of your units and press V (Direct Control in the keyboard options) to steer it with W A S D and fire with the left mouse button at what is under the cursor; V or Escape gives it back. Not in multiplayer.';
    box.onchange = () => {
      window.directControl = box.checked;
      try {
        localStorage.setItem('swr-direct', box.checked ? '1' : '0');
      } catch {}
      if (!box.checked) {
        window.game?.releaseDirect?.();
        window.game?.ui?.releaseDirect?.();
      }
    };
  }
  {
    const box = $('optPlanetFinder');
    let on = false;
    try {
      on = localStorage.getItem('swr-planet-finder') === '1';
    } catch {}
    box.checked = on;
    window.planetFinder = on;
    box.parentElement.title =
      'In galactic conquest, a panel listing the planets with a search box and the recent events you could see. Drag it by its title, resize it from its corner, and use its cog to choose what it lists.';
    box.onchange = () => {
      window.planetFinder = box.checked;
      try {
        localStorage.setItem('swr-planet-finder', box.checked ? '1' : '0');
      } catch {}
    };
  }
  {
    const box = $('optClearShots');
    let on = false;
    try {
      on = localStorage.getItem('swr-clear-shots') === '1';
    } catch {}
    box.checked = on;
    window.clearShots = on;
    box.parentElement.title =
      'In land battles, a unit whose shot would hit a hill holds fire, picks a target it can hit or moves to a spot from which it can hit its target. Off: it fires into the hill as in the original. Not in multiplayer.';
    box.onchange = () => {
      window.clearShots = box.checked;
      try {
        localStorage.setItem('swr-clear-shots', box.checked ? '1' : '0');
      } catch {}
    };
  }
  {
    const box = $('optExtraFx');
    const on = extraFxSetting();
    box.checked = on;
    window.extraFx = on;
    box.parentElement.title = EXTRA_FX_TIP;
    box.onchange = () => setExtraFx(box.checked);
  }
  {
    const sfBox = $('optSpaceBattlefront');
    if (sfBox) {
      let on = false;
      try {
        on = localStorage.getItem('swr-space-battlefront') === '1';
      } catch {}
      sfBox.checked = on;
      window.spaceBattlefront = on;
      sfBox.parentElement.title =
        'Squadron piloting: select any of your starfighter squadrons and press V to pilot in first or third person with 6DoF flight, 3D cockpits, proton torpedoes, wingman orders, and 3D dogfight AI. Takes effect from the next space battle.';
      sfBox.onchange = () => {
        window.spaceBattlefront = sfBox.checked;
        try {
          localStorage.setItem('swr-space-battlefront', sfBox.checked ? '1' : '0');
        } catch {}
      };
    }
  }
  {
    const box = $('optShooterOverlord');
    let on = false;
    try {
      on = localStorage.getItem('swr-shooter-overlord') === '1';
    } catch {}
    box.checked = on;
    window.shooterOverlord = on;
    box.parentElement.title =
      'With Battlefront mode on: scroll out of your soldier (or press L) to the tactical view, select and order your squads as in a normal battle, then scroll in on any of your soldiers or vehicles to take it over. Squads you order finish that order before the AI gives them new ones. In multiplayer every player commands the squads of their own slot. Takes effect from the next land battle; in multiplayer the host decides.';
    box.onchange = () => {
      window.shooterOverlord = box.checked;
      try {
        localStorage.setItem('swr-shooter-overlord', box.checked ? '1' : '0');
      } catch {}
    };
  }
  for (const [id, key, scale, kind, tip] of [
    ['optSpaceSens', 'sens', 100, 'range', 'With Battlefront mode in space on: how far the craft turns for a mouse movement.'],
    ['optSpaceCentre', 'ret', 10, 'range', 'With Battlefront mode in space on: how quickly the virtual stick drifts back to centre when you stop moving the mouse.'],
    ['optSpaceCam', 'cam', 100, 'range', 'With Battlefront mode in space on: how far the chase camera sits behind a fighter.'],
    ['optSpaceSticky', 'sticky', 100, 'range', 'With Battlefront mode in space on: how strongly the aim is drawn onto the lead point of your target once it is close. All the way left is off.'],
    ['optSpaceSpeed', 'speed', 100, 'range', 'With Battlefront mode in space on: how fast every fighter flies, yours and the AI ones. 100% is the standard Battlefront pace; it changes at once, also mid-battle.'],
    ['optSpaceSize', 'size', 100, 'range', 'With Battlefront mode in space on: how large fighters and bombers are drawn, hit and collide, compared with their data size. Helps with mods that build fighters to true scale beside their capital ships. Applies from the next battle.'],
    ['optSpaceSkill', 'skill', 100, 'range', 'With Battlefront mode in space on: how many enemy pilots are veterans and aces. Rookies swing into turns slowly and weave lazily; aces turn crisply, weave hard and carry an Ace marker. Applies to fighters that launch after the change.'],
    ['optSpaceInvert', 'invert', 1, 'check', 'With Battlefront mode in space on: pushing the mouse forward pitches the nose up.'],
    ['optSpaceRoll', 'mouseRoll', 1, 'check', 'With Battlefront mode in space on: moving the mouse left and right rolls the fighter instead of turning it; A and D then turn.'],
    ['optSpaceOverlord', 'overlord', 1, 'check', 'With Battlefront mode in space on: scroll far out of your craft (or press L) to pull back into the tactical view and order your fleet; zoom all the way in on one of your ships or fighters (or select it and press L) to take its controls. Applies from the next battle.'],
    ['optSpaceAssist', 'assist', 1, 'check', 'With Battlefront mode in space on: shots near your target bend onto its lead point, the aim slows over enemies on a pad and sticky aim works.']
  ]) {
    const box = $(id);
    if (!box) continue;
    if (kind === 'check') box.checked = !!spaceCfg[key];
    else box.value = Math.round((spaceCfg[key] ?? (key === 'sticky' ? 0.25 : 1)) * scale);
    box.parentElement.title = tip;
    const save = () => {
      spaceCfg[key] = kind === 'check' ? box.checked : +box.value / scale;
      saveSpaceCfg();
    };
    box.oninput = save;
    box.onchange = save;
  }
  for (const [id, key, flag, def, min, max, scale, old, tip] of [
    ['optSpaceCap', 'swr-space-cap', 'spaceShooterCap', 50, 10, 150, 1, {}, 'Active fighters and bombers per side in Battlefront skirmishes and Galactic Conquest, including Planetary battles. Reserve and carrier fighters wait for openings.'],
    ['optSpaceShips', 'swr-space-ships', 'spaceShooterShips', 4, 0, 20, 1, {}, 'Battlefront skirmishes only. How many corvettes and frigates each side can field together. Galactic Conquest uses the fleet and faction population cap. All the way left is off.'],
    ['optSpaceCapitals', 'swr-space-capitals', 'spaceShooterCapitals', 2, 0, 10, 1, {}, 'Battlefront skirmishes only. How many capital and super capital ships each side can field together. Galactic Conquest uses the fleet and faction population cap. All the way left is off.'],
    ['optSpaceTickets', 'swr-space-tickets', 'spaceShooterTickets', 1200, 100, ticketLimit, 1, {}, 'With Battlefront mode in space on: each side starts with this many tickets. Every fighter or bomber sent in to replace a lost one costs one, a corvette 3, a frigate 6, a capital ship 12 and a super capital 25. A side out of tickets with no fighters or warships left loses; destroying a station still wins as usual.'],
    ...skySettings.map(({ input, key, flag, initial, max, label }) => [
      input, key, flag, initial, 0, max, 1, {},
      label + ' per side in the next Battlefront land skirmish. The host sets the limits. Capital ships take the first available map edges, followed by frigates and corvettes.'
    ]),
    ['optShooterVehicles', 'swr-shooter-vehicles', 'shooterVehicles', 6, 1, 31, 1, {}, 'Vehicles per side in land and Planetary Battlefront. In Galactic Conquest, extra vehicles wait in reserve for a free slot. Move fully right for Unlimited.'],
    ['optShooterCap', 'swr-shooter-cap', 'shooterCap', 50, 10, 200, 1, {}, 'Maximum active soldiers per side in land and Planetary Battlefront. Galactic Conquest uses available infantry reserves. Vehicles and their seated crews use no soldier slots in Galactic Conquest.'],
    ['optShooterTickets', 'swr-shooter-tickets', 'shooterTickets', 150, 50, ticketLimit, 1, { 0: 150, 1: 150 }, 'With Battlefront mode on: each side starts with this many reinforcement tickets. Every soldier lost costs one, every vehicle two, and a side holding more than half the points drains the others by one every 5 s. A side out of tickets loses.'],
    ['optShooterConquest', 'swr-shooter-conquest', 'shooterConquest', 20, 10, 50, 10, {}, 'With Battlefront mode on, in conquest land battles: each infantry company a side sends is worth its soldier count times this many tickets. Vehicles are worth one each and do not respawn.'],
    ['optShooterFocus', 'swr-shooter-focus', 'shooterFocus', 100, 0, 100, 100, { 0: 0, 1: 100 }, 'With Battlefront mode on: how much the edges of the view soften while you aim down the sights. All the way left is off.'],
    ['optAutosave', 'swr-autosave-minutes', 'autosaveMinutes', 0, 0, 60, 1, {}, 'In galactic conquest: saves the game after this many minutes of unpaused play on the galaxy map, and the advisor says so. In multiplayer only the host saves, with its own setting, and every player sees the notice. All the way left is off.'],
    ['optAutosaveKeep', 'swr-autosave-keep', 'autosaveKeep', 3, 1, 20, 1, {}, 'In galactic conquest: how many timed autosaves are kept. Once there are this many, the next one writes over the oldest.'],
    ['optShooterBlur', 'swr-shooter-blur', 'shooterBlur', 0, 0, 100, 100, { 0: 0, 1: 100 }, 'With Battlefront mode on: how much fast camera turns smear the view. All the way left is off.']
  ]) {
    const box = $(id);
    let v = def;
    try {
      const got = localStorage.getItem(key);
      if (got !== null) v = got in old ? old[got] : +got;
      else if (key.startsWith('swr-sky-')) {
        // Carry the single sky limit into sliders that have no individual setting yet.
        const previous = localStorage.getItem('swr-shooter-sky-ships');
        if (previous !== null && Number.isFinite(+previous)) {
          v = flag === 'skyFighters' ? +previous : Math.min(def, +previous);
        }
      }
    } catch {}
    if (!Number.isFinite(v)) v = def;
    v = Math.max(min, Math.min(max, v));
    box.value = v;
    window[flag] = v / scale;
    box.parentElement.title = tip;
    const save = () => {
      const n = Math.max(min, Math.min(max, +box.value || 0));
      window[flag] = n / scale;
      try {
        localStorage.setItem(key, String(n));
      } catch {}
    };
    box.oninput = save;
    box.onchange = save;
  }
  {
    const box = $('optAutofire');
    let on = true;
    try {
      const saved = localStorage.getItem('swr-autofire');
      if (saved !== null) on = saved === '1';
    } catch {}
    box.checked = on;
    window.autofireDefault = on;
    box.parentElement.title = 'The abilities of units will be activated automatically.';
    box.onchange = () => {
      window.autofireDefault = box.checked;
      try {
        localStorage.setItem('swr-autofire', box.checked ? '1' : '0');
      } catch {}
      if (window.game?.lock) {
        window.game.command({ c: 'autofire', on: box.checked });
        return;
      }
      const w = window.game && window.game.world;
      if (!w) return;
      if (w.autofireSides) {
        window.game.command({ c: 'autofire', on: box.checked });
        return;
      }
      w.autofire = box.checked;
      for (const u of w.units) if (u.player?.human) for (const a of u.abilities || []) if (a.def.autofire) a.auto = box.checked;
      // the battle thread only sends an ability when it changes: have it send them all again over what was just set here
      window.game.mirror?.worker.postMessage({ k: 'resendAbilities' });
    };
  }
  window.applyGraphics = renderer => {
    for (const [id, key] of Object.entries(GFX)) $('gfx' + id).checked = !!gfx[key];
    if (!renderer || !renderer.post) return;
    renderer.shadowsOn = !!gfx.shadows;
    renderer.post.bloom = !!gfx.bloom;
    renderer.post.heat = !!gfx.heat;
    renderer.post.flare = !!gfx.flare;
    renderer.fxParticles.heatOn = !!gfx.heat;
    if (renderer.ratioWas !== pixelRatio()) {
      renderer.ratioWas = pixelRatio();
      if (renderer.ctx) renderer.resize();
    }
  };
  for (const [id, key] of Object.entries(GFX)) {
    const box = $('gfx' + id);
    box.checked = !!gfx[key];
    box.onchange = () => {
      gfx[key] = box.checked;
      storeGfx();
      window.applyGraphics(window.game?.renderer);
    };
  }
  $('loading').classList.add('hidden');
  const lobby = (cancel, only = null) =>
    openLobby({
      only,
      maps: [...maps, ...dynamicMaps()],
      landMaps,
      customMaps,
      factions: FACTIONS,
      audio,
      cancel,
      init: { mapFile: sel.value, teamFactions: [getTeam1(), getTeam2()], players, credits: getCredits(), popCap: getPop(), fog: getFog() },
      start: setup => {
        audio.unlock();
        leaveFor(setup.mode);
        launch(setup);
      }
    });
  // Flight Academy: no setup. The game's lesson sides (sfacademy.js), against an easy AI side that never flies, on
  // the first of the game's own maps (the lessons clear it of rocks and storms).
  const academy = part => {
    const mapFile = maps.find(m => /CORUSCANT|KUAT|ALDERAAN|FONDOR/i.test(m)) || maps[0];
    if (!mapFile) return;
    audio.unlock();
    leaveFor('space');
    launch({ mode: 'space', mapFile, credits: getCredits(), popCap: getPop(), ...academySetup(part) });
  };
  const instant = cancel =>
    openInstantBattle({
      maps: [...maps, ...customMaps.space.filter(m => !maps.includes(m)), ...dynamicMaps()],
      factions: FACTIONS,
      audio,
      cancel,
      start: setup => {
        audio.unlock();
        leaveFor('space');
        launch(setup);
      }
    });
  const sandbox = cancel =>
    openSandbox({
      spaceMaps: [...maps, ...customMaps.space.filter(m => !maps.includes(m))],
      landMaps: [...landMaps, ...customMaps.land.filter(m => !landMaps.includes(m))],
      factions: FACTIONS,
      cancel,
      start: setup => {
        audio.unlock();
        leaveFor(setup.mode);
        launch(setup);
      }
    });
  // Starfighter Command's Multiplayer (`cancel` given) opens over the main menu, which keeps running behind it: backing
  // out returns to the menu at once, and the menu battle ends only when a battle launches.
  const multiplayer = async (kind, sf = false, cancel = null, host = false) => {
    if (!cancel) leaveFor('multiplayer');
    hideSplash();
    history.replaceState(null, '', location.pathname + '?multiplayer' + (kind === 'lan' ? '=lan' : '') + (sf ? '&sf' : ''));
    const over = cancel
      ? {
          launch: relaunch,
          back: () => {
            history.replaceState(null, '', location.pathname);
            cancel();
          }
        }
      : {};
    const ok = await openMultiplayer({
      maps,
      landMaps,
      customMaps,
      factions: FACTIONS,
      audio,
      version: BUILD,
      launch,
      relaunch,
      quit: () => leaveFor('multiplayer'),
      kind,
      sf,
      host,
      back: () => leaveTo(location.pathname),
      ...over
    }).catch(e => {
      console.warn('multiplayer', e);
      return false;
    });
    if (!ok) over.back ? over.back() : leaveTo(location.pathname);
  };
  const exits = {
    lobby,
    instant,
    sandbox,
    multiplayer,
    academy,
    load: loadSave,
    start: setup => {
      leaveFor(setup.mode);
      launch(setup);
    }
  };
  const mainMenu = async () => {
    if (!params.has('nomenu')) {
      const demo = db.constants.list('Demo_Attract_Maps')[0]?.replace(/\.rec$/i, '.ted');
      const backdrop = !lastGpuLoss() && db.constants.bool('Main_Menu_Demo_Attract_Mode') && demo;
      const front = await startFrontEnd(backdrop, exits).catch(error => {
        console.warn('main menu', error);
        return false;
      });
      if (front) return;
      if (window.game) {
        leaveTo(location.pathname + '?nomenu');
        return;
      }
    }
    hideSplash();
    const staged = await openLobby({
      maps: [...maps, ...dynamicMaps()],
      landMaps,
      customMaps,
      factions: FACTIONS,
      audio,
      init: { mapFile: sel.value, teamFactions: [getTeam1(), getTeam2()], players, credits: getCredits(), popCap: getPop(), fog: getFog() },
      start: setup => {
        audio.unlock();
        leaveFor(setup.mode);
        launch(setup);
      },
      only: hostMenu() ? 'flash_action' : null
    }).catch(e => {
      console.warn('setup screen', e);
      return false;
    });
    if (!staged) for (const id of hostMenu() ? ['loading', 'needData'] : ['lobby']) $(id).classList.remove('hidden');
  };
  setInPlace({
    start: setup =>
      setTimeout(() => {
        leaveFor(setup.mode);
        launch(setup);
      }),
    menu: () =>
      setTimeout(() => {
        endGame('menu');
        history.replaceState(null, '', location.pathname);
        showSplash();
        mainMenu();
      }),
    load: id => setTimeout(() => loadSave(id))
  });
  notePage();
  const linked = window.parent !== window && window.parent.game?.linkedMission;
  if (params.has('linked-tactical') && linked?.frame.contentWindow === window) {
    await launch(linked.setup);
    return;
  }
  const mpGalaxy = params.has('mp-galaxy') && galaxyFrameSetup();
  if (mpGalaxy) {
    hideSplash();
    await launch(mpGalaxy);
    return;
  }
  // the space battle of a galactic conquest's Orbital Battlefront, run in its land battle's frame (see orbitlink.js)
  const orbitalParent = params.has('orbital-space') && window.parent !== window && window.parent.game;
  const orbitalSpace = orbitalParent && (orbitalParent.orbitalRTS || orbitalParent.shooter?.link)?.spaceSetup;
  if (orbitalSpace) {
    // (in multiplayer on the battle's own channel for its space battle, see galacticmpbattle.js)
    const net = window.parent.game.setup.orbitalNet;
    if (orbitalSpace.orbitalRTS) window.orbitalHidden = true;
    const setup = JSON.parse(JSON.stringify(orbitalSpace));
    if (net) setup.shooterNet = net;
    if (setup.orbitalRTS && orbitalParent.setup.net) {
      const { me, spectators } = orbitalParent.setup.net;
      setup.net = { me, spectators };
    }
    const link = orbitalParent.orbitalRTS || orbitalParent.shooter.link;
    if (!orbitalSpace.orbitalRTS && !link.spaceReady) return launch(setup);
    const currentFrame = () => (link.frameEl || link.frame)?.contentWindow === window;
    try {
      await launch(setup);
      if (!window.game?.world) throw new Error('Space battle did not start');
      await import('./game/orbitspace.js');
      if (!currentFrame()) return;
      if (orbitalSpace.orbitalRTS) link.join(window.game, window.orbitalSpace);
      else if (window.game.spaceShooter) link.joined(window.game);
      else throw new Error('Space Battlefront did not start');
    } catch (error) {
      if (currentFrame()) link.fail(error);
    }
    return;
  }
  const mpParent = params.has('mp-battle') && mpBattleParent();
  if (mpParent) {
    await launch(mpParent.mpBattles.current.setup);
    return;
  }
  if (window.parent === window && !hostMenu()) watchForResume(() => window.game);
  if (window.parent === window && !params.has('benchmark') && !gpuFallbackReason()) warnSlowGpu();
  let pending = null;
  try {
    pending = sessionStorage.getItem('swr-load');
    sessionStorage.removeItem('swr-load');
  } catch {}
  if (pending) {
    const snap = await getSave(pending);
    if (pending === 'resume') forgetResume();
    if (snap) {
      startFromSave(snap);
      return;
    }
  }
  // ?sfjoin=<room>[&team=0|1]: join a starfighter battle being fought (sfnet.js), on the side asked for if it has room
  if (params.has('sfjoin')) {
    const room = params.get('sfjoin'),
      name = params.get('name') || 'Pilot',
      S = new NetSession();
    try {
      await S.connect(room, { host: false, name });
    } catch (e) {
      showMessage('Could not join: ' + e.message);
      return;
    }
    // (a refusal, a closed session or no answer ends the wait)
    const setup = await new Promise(res => {
      let offClose = null;
      const end = (v, why) => {
        clearTimeout(timer);
        off();
        offClose?.();
        if (why) {
          showMessage('Could not join: ' + why);
          S.close?.();
        }
        res(v);
      };
      const timer = setTimeout(() => end(null, 'the host did not answer.'), 15000);
      const off = S.on('message', (from, m) => {
        if (m?.k === 'sf-sides') S.send(0, { k: 'sf-side', team: +(params.get('team') ?? -1) });
        else if (m?.k === 'refuse') end(null, m.why || 'refused.');
        else if (m?.k === 'start' && m.late) end(m.setup);
      });
      offClose = S.on('closed', why => end(null, why || 'the connection closed.'));
      S.send(0, { k: 'hello', name, fmt: SF_NET_FORMAT });
    });
    if (!setup) return;
    audio.unlock?.();
    launch({ ...setup, sfNet: { role: 'client', session: S, me: S.id, name, relaunch } });
    return;
  }
  if (params.has('mpjoin')) {
    const room = params.get('mpjoin'),
      S = new NetSession();
    try {
      await S.connect(room, { host: false, name: mpName() });
    } catch (e) {
      showMessage('Could not join: ' + e.message);
      return;
    }
    const { dataFingerprint, browserMath } = await import('./game/multiplayer.js');
    const setup = await new Promise(res => {
      // asked again until the host has let this page in
      const ask = () => {
        S.send(0, { k: 'hello', name: mpName(), data: dataFingerprint(), math: browserMath() });
        S.send(0, { k: 'sh-hello' });
      };
      const again = setInterval(ask, 1000);
      const off = S.on('message', (from, m) => {
        if (m && (m.k === 'sh-setup' || m.k === 'refuse')) {
          off();
          clearInterval(again);
          res(m.k === 'sh-setup' ? m.setup : null);
          if (m.k === 'refuse') showMessage('Could not join: ' + String(m.why || 'refused'));
        }
      });
      ask();
    });
    if (!setup) return;
    audio.unlock?.();
    launch({ ...setup, direct: true, shooterNet: { role: 'client', session: S, room, me: S.id } });
    return;
  }
  if (params.has('autostart') || params.has('benchmark')) {
    go();
    return;
  }
  if (params.has('multiplayer')) {
    hideSplash();
    const ok = await openMultiplayer({
      maps,
      landMaps,
      customMaps,
      factions: FACTIONS,
      audio,
      version: BUILD,
      launch,
      relaunch,
      quit: () => leaveFor('multiplayer'),
      join: params.get('join'),
      kind: params.get('multiplayer') === 'lan' ? 'lan' : 'internet',
      sf: params.has('sf'),
      back: () => leaveTo(location.pathname)
    }).catch(e => {
      console.warn('multiplayer', e);
      return false;
    });
    if (ok) return;
  }
  let staged0 = null;
  try {
    staged0 = JSON.parse(sessionStorage.getItem('swr-start') || 'null');
    sessionStorage.removeItem('swr-start');
  } catch {}
  if (staged0) staged0 = await unstash(staged0);
  if (staged0) {
    launch(staged0);
    return;
  }
  await mainMenu();
}

async function startMenuBattle(mapFile) {
  if (!(await loadMap(mapFile).catch(() => null))) return false;
  const land = (await loadMapHeader(mapFile).catch(() => null))?.kind === 1;
  const attractSetup = {
    attract: true,
    direct: true,
    benchmark: 0,
    mapFile,
    credits: 0,
    popCap: 0,
    fog: false,
    teamFactions:
      db.faction('Rebel') && db.faction('Underworld') ? ['Rebel', 'Underworld'] : [FACTIONS[0], FACTIONS[1] || FACTIONS[0]],
    players: [
      { human: true, team: 0, color: '#e0352b' },
      { human: false, team: 1, color: '#f7c90d', difficulty: 'easy' }
    ]
  };
  const game = land ? new LandGame({ ...attractSetup, mode: 'land' }, { audio, progress }) : new Game(attractSetup);
  audio.menuOnly = true;
  try {
    await game.start();
    return game;
  } catch (error) {
    if (Game.loading === game) Game.loading = null;
    game.dispose();
    throw error;
  }
}

async function startFrontEnd(mapFile, { lobby, instant, sandbox, multiplayer, academy, load, start }) {
  // The menu dialogs work without a running battle, even when graphics initialization fails.
  let graphicsFailure = false;
  let game = mapFile && await startMenuBattle(mapFile).catch(error => {
    console.warn('main menu battle', error);
    graphicsFailure = /Error creating WebGL context/i.test(error?.message);
    resetPage();
    return null;
  });
  const playingDemo = !!game;
  if (!playingDemo) {
    game = new Game({ attract: true });
    game.menus = new Menus(game);
    audio.menuOnly = true;
    document.body.classList.add('attract', 'hud-hidden');
    window.game = game;
  }
  const unlock = () => {
    audio.unlock();
    removeEventListener('pointerdown', unlock, true);
  };
  addEventListener('pointerdown', unlock, true);
  const front = (game.front = new FrontEnd(game, {
    skirmish: cancel => lobby(cancel),
    starfighter: { battle: (mode, cancel) => lobby(cancel, mode), multiplayer: (host, cancel) => multiplayer('internet', true, cancel, host), academy },
    instant: cancel => instant(cancel),
    sandbox: cancel => sandbox(cancel),
    multiplayer,
    start,
    leave: to => leaveTo(to || hostMenu() || 'index.html')
  }));
  if (!(await front.open())) return false;
  hideSplash();
  if (graphicsFailure || (!playingDemo && gpuFallbackReason() && !webglAvailable())) showGraphicsFailure();
  if (playingDemo) {
    const cycle = db.constants.num('Demo_Attract_Map_Cycle_Delay_Seconds', 1200);
    let from = 0;
    game.attractCycle = setInterval(() => {
      if (game.restartAttract && game.world.time - from > cycle && game.menus.stack.length === 1) {
        game.restartAttract();
        from = game.world.time;
      }
    }, 5000);
  }
  const put = await pendingResume();
  if (put)
    game.menus.ask(
      'Continue your game?',
      [put.name, 'The browser closed this page while it was in the background.'],
      () => load(put.id).then(() => forgetResume()),
      () => forgetResume()
    );
  return true;
}

watchBoot(boot());
