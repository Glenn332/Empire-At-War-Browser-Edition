import { restoreMissionCounters, startAtMission } from './storymissions.js';
import { useMadeTypes } from './madetypes.js';
import { foughtBattle } from './battlereport.js';
import { provideBonus } from './bonusmissions.js';
import { expansion } from '../edition.js';
import { topUpGalacticCredits, galaxyCheatRecord, cheatsAllowed, takeBattleCheats } from './cheats.js';
import { followRevealCheat } from './reveal.js';
import { refreshModEffects } from '../d3d9/material.js';
import { ridesFlagship } from './campaignbattle.js';
import { readLinkedTactical, tacticalMapLoad, takeStoryMap } from './linktactical.js';
import { switchTarget } from './switchsides.js';
import { applyCampaignSettings, applyGroundAutoResolve } from './campaignsettings.js';
import { loadBlackMarket, completePurchase } from './blackmarket.js';
import { launchLinkedMission, returnLinkedMission, linkedMissionVictory, abortLinkedMission } from './linkedmission.js';
import { preloadLinkedPlots, resolveNetLinked } from './linkednet.js';
import { galacticLight } from './galacticlighting.js';
import { pauseGalactic, userPauseGalactic } from './galacticpause.js';
import {
  prepareComponentFonts,
  componentFont,
  loadComponentFont,
  nativeTextMask,
  nativeTextPixels,
  settleNativeFonts
} from '../nativefont.js';
import { onLanguageChange } from '../language.js';
import { dialogFontPixels, textPixelRatio, uiTextHeight } from './dialogtext.js';
import { roundAway } from './bounty.js';
import { showSplash, hideSplash } from '../splash.js';

import * as THREE from 'three';
import { BenchOverlay } from '../benchoverlay.js';
import { db, switchLanguage, categoryMask } from '../gamedata.js';
import {
  loadModel,
  planetLighting,
  lighting,
  updateBillboards,
  planetClock,
  programSources,
  setPlanetTextureCap,
  PLANET_TEXTURE_CAP
} from '../model.js';
import { env as gpuEnv, wantGPU } from '../gpu/env.js';
import { loadTexture, capTexture } from '../dds.js';
import { RouteBatches } from './routebatch.js';
import { loadALA, animName, AnimState } from '../ala.js';
import { fontFamily, loadGameFonts } from '../fonts.js';
import { fontPixels } from '../fontpolicy.js';
import { gfx, pixelRatio, gammaOn, frameCap, FrameGate } from '../gfx.js';
import { loadCampaignData, findCampaign, missingCampaignText, MissingCampaignError, startingGalaxy, snapshotGalaxy, applyGalaxy, stampIds, PLANET_RADIUS, isHumanFaction, onOrbit, placeStartingForce, nameGalacticUnits } from './galaxy.js';
import { CampaignEvents, showPlayers, watchingSides } from './campaignview.js';
import { GalacticNet, orders, runCommand, galaxyHash, recordRef, fromRecordRef } from './galacticnet.js';
import { MpBattles } from './galacticmpbattle.js';
import { seedSim, simSeed, simRandomState, setSimRandomState } from './simrandom.js';
import { startUnitNames, unitNameField } from './unitnames.js';
import { describeUnits } from './descriptions.js';
import { battleRulesFor } from './gamemodes.js';
import { TerritoryBorders } from './territoryborders.js';
import { joinCaptured } from './capturedships.js';
import { lateFleetRules, lateFleets, takeLateFleets } from './latefleets.js';
import { dropUnusedRecords, keptField, takeKept } from './shiprecords.js';
import { openDialog } from './dialogs.js';
import { STRATEGIC_FRAMES } from './galacticspeed.js';
import { embarkGround, canLand, landFriendly, invasionForces, applyInvasionResult, spaceBattleType, carriedCompany, companySpaceForm, onLanded } from './invasion.js';
import { battleUnits, battleGid } from './battleunits.js';
import { orderMove, stepFleets, LOGIC_FPS, baseSpeed, blocks, bribeQuote, pullIn } from './fleets.js';
import { canBribe } from './galacticbribe.js';
import { reachableFleetPlanets, transferFleetUnits, dropOverviewUnits, aiPathfinder } from './fleetmanagement.js';
import { humanReach } from './humanroute.js';
import { iconCanvasRect, iconAtlas, drawIcon, atlasLayer, tintedPiece } from '../icons.js';
import { loadHudAssets } from './hud.js';
import { GalacticBar, loadGalacticHudAssets } from './galactichud.js';
import { PlanetOverview, loadOverviewAssets } from './planetoverview.js';
import { BaseLayout, loadBaseLayoutAssets } from './baselayout.js';
import { MarketPanel, loadMarketAssets } from './blackmarketpanel.js';
import { stepCorruption, executeCorruption, choicesOf } from './galacticcorruption.js';
import { CorruptionVisuals } from './corruptionvisuals.js';
import { slotFor, activateSlot, isHero, SLOTS } from './abilityslots.js';
import { isRaidForce, raidCapable, RAID_SLOT } from './raid.js';
import { relation, hidden, allied } from './galacticrelation.js';
import { orbitPanes } from './orbitpanes.js';
import { TooltipGate } from './tooltipgate.js';
import { Pointers } from './pointers.js';
import { sellRecord } from './galacticsell.js';
import { executeSlice } from './galacticslicer.js';
import { battleUpgrades } from './planetabilities.js';
import { CorruptionPanel, loadCorruptionAssets } from './corruptionpanel.js';
import { SlicePanel, loadSliceAssets } from './slicepanel.js';
import { HackPanel, loadHackAssets } from './hackpanel.js';
import { snapshot, putSave } from './savegame.js';
import { GalacticAutosave } from './galacticautosave.js';
import { galacticBenchmark, aiActivity, activityText, commandCount, unitCount } from './galacticbenchmark.js';
import { executeHack } from './galactichack.js';
import { SabotagePanel, loadSabotageAssets } from './sabotagepanel.js';
import { sabotageStructure } from './galacticsabotage.js';
import { tintableMaterial, tintMaterial } from './markertint.js';
import { GalacticRadar, loadGalacticRadarAssets } from './galacticradar.js';
import { CHAT_MAX, chatText } from './netgame.js';
import { PlanetInfo } from './planetinfo.js';
import { ScriptUI } from './scriptui.js';
import { openPauseShell } from './pauseshell.js';
import { GalacticStoryHost } from './galacticstory.js';
import { modePage } from './modepage.js';
import { storyMoviesDone } from './storyrewards.js';
import { constructStory } from './galacticbattleevents.js';
import { GalacticScreenText } from './galacticscreentext.js';
import { GalacticStoryDialog } from './galacticstorydialog.js';
import { GalacticMovies } from './galacticmovies.js';
import { GalacticLog } from './galacticlog.js';
import { GalacticSearch } from './galacticsearch.js';
import { Menus } from './menus.js';
import { stepIncome, orbitFleets, cycleNumber, creditCap } from './galacticeconomy.js';
import { GalacticAI } from './galacticai.js';
import { GalacticBattles } from './galacticbattles.js';
import { packContrast, orbitBombingRun } from './galacticautoresolve.js';
import { PendingBattle, PENDING_SHELLS, battleLine } from './galacticpending.js';
import { GalacticVictory } from './galacticvictory.js';
import { destroyedPlanetModel, destroyPlanet, hasPlanetDestruction } from './planetdestruction.js';
import { campaignScore } from './campaignscore.js';
import { ParticleManager, loadParticles } from '../particles.js';
import { stepProduction, populationUsed, populationCap, queueUnit, cancelProduction, ownedTypes, onProductionEvent } from './galacticproduction.js';
import {
  stepVisibility,
  stepOtherVisibility,
  intelligence,
  displayOwner,
  displayIncome,
  connectionOwner,
  visibleTransit,
  strategicStealth,
  unitVisible,
  VIS
} from './galacticfog.js';
import { noteInterfaceAction, noteInterfaceClick, playerLeaving, rememberSelection, restoreMode, restoreSelection } from './galacticviews.js';
import { routeStyle, routeSettings, routeAxes } from './galacticroutes.js';
import { placeGalacticEmitter, placeGalacticModel, ModelProxyEffect, renderGalacticScenes } from './galacticscenes.js';
import { GalacticModelFade } from './galacticfade.js';
import { strategicIndex, strategicMultiplier } from './galacticspeed.js';
import { FleetLines } from './fleetlines.js';
import { stepPolitics, onControllerChange, politicalGroups, surfaceReachable } from './galacticpolitics.js';
import { stepDetection } from './galacticdetect.js';
import { stageStart } from './transit.js';
import { playScriptMusic, startStrategicMusic } from './galacticmusic.js';
import { flashSpawned, tutorialFx, stepDualFlash, stepPlanetControlFlashes, drawPlanetFlash } from './tutorialrewards.js';
import { TacticalMovies } from './tacticalmovies.js';
import { pressed, held, edgePan, mouseBind, scrollRate, galacticZoomStep, fastScrollFactor } from './keybinds.js';
import { DoubleClick } from './doubleclick.js';
import { planetMaxStarbase, planetMaxGroundSlots } from './planetstats.js';
import { releaseRenderer } from '../rendererrelease.js';
import { releaseCanvas } from '../canvasrelease.js';
import { plainGlobalValues, takeBattleGlobalValues } from './globalvalues.js';
import { campaignPowers, campaignFog, campaignReinforcementsOff, replayGalaxyRewards, takeBattlePowers } from './battlepowers.js';
import { shipOwner } from './galacticowner.js';
import { ownLine, ownText } from '../ownlabels.js';

// the planet labels on the galaxy map show income with its sign, "+12" or "-3", as in the original game
const signedIncome = income => {
  const credits = roundAway(income);
  return (credits < 0 ? '' : '+') + credits;
};

const $ = id => document.getElementById(id);
const SILENT = new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : SILENT),
  apply: () => undefined
});
const DEG = Math.PI / 180;
const ROUTE_LIFT = 2;
const STORY_SAVE_WAIT_SECONDS = 5;
const STORY_SAVE_RETRY_SECONDS = 0.25;
const _pickRay = new THREE.Raycaster(),
  _pickAt = new THREE.Vector2(),
  _pickC = new THREE.Vector3(),
  _pickHit = new THREE.Vector3(),
  _pickBall = new THREE.Sphere(),
  _overlayAt = new THREE.Vector3();
let typeRanks = null,
  typeRankSize = -1;
// Position of a type in the game object list, the order fleet tooltips sort their rows by.
const typeRank = t => {
  if (!typeRanks || typeRankSize !== db.types.size) {
    typeRanks = new Map();
    typeRankSize = db.types.size;
    let i = 0;
    for (const x of db.types.values()) {
      if (!typeRanks.has(x)) typeRanks.set(x, i);
      i++;
    }
  }
  return typeRanks.get(t) ?? -1;
};
const smooth = t => t * t * (3 - 2 * t);

const rgb = s => {
  const v = String(s || '')
    .split(/[\s,]+/)
    .map(parseFloat)
    .filter(Number.isFinite);
  return v.length >= 3 ? [v[0] / 255, v[1] / 255, v[2] / 255] : [0.5, 0.5, 0.5];
};

function scrollVelocity(v, tx, ty, accel, decel) {
  if (tx || ty) {
    for (const [key, t] of [
      ['x', tx],
      ['y', ty]
    ]) {
      if (!t) {
        v[key] = Math.abs(v[key] / decel) < 0.1 ? 0 : v[key] / decel;
        continue;
      }
      const n = (Math.sign(v[key]) === -Math.sign(t) ? 0 : v[key]) + accel * t;
      v[key] = t >= 0 ? Math.min(n, t) : Math.max(n, t);
    }
    return;
  }
  v.x /= decel;
  v.y /= decel;
  if (Math.abs(v.x) < 0.1 && Math.abs(v.y) < 0.1) v.x = v.y = 0;
}

// The game's EvaluateInGalacticContext script reads galactic perceptions from inside a battle fought for a campaign
// and works nowhere else, so an equation that reaches it (itself or through another equation) has no galactic value.
const TACTICAL_CONTEXT_SCRIPT = 'SCRIPT_EVALUATEINGALACTICCONTEXT';
function needsTacticalContext(equations, name, memo) {
  if (memo.has(name)) return memo.get(name);
  memo.set(name, false);
  const reaches = node => {
    if (!Array.isArray(node)) return false;
    if (node[0] === 'see') {
      const seen = String(node[1]).toUpperCase(),
        script = seen.split('.')[0];
      if (script === TACTICAL_CONTEXT_SCRIPT) return true;
      return equations.has(seen) && needsTacticalContext(equations, seen, memo);
    }
    return node.slice(1).some(reaches);
  };
  const result = reaches(equations.get(name));
  memo.set(name, result);
  return result;
}

// the screen height map labels are sized for, in real pixels
const nameTextHeight = () => Math.round(uiTextHeight() * textPixelRatio());

const GOOD_NEWS = [0, 193, 91],
  BAD_NEWS = [255, 80, 60];

const PLANET_UPLOAD_WAIT_MS = 20000;

const TINT_CACHE_LIMIT = 512;
let tintAtlas = null;
const tintCache = new Map();

function cachedTint(name, col) {
  const atlas = iconAtlas();
  if (!atlas) return null;
  if (atlas !== tintAtlas) {
    tintCache.clear();
    tintAtlas = atlas;
  }
  const key = name + '|' + col.join(',');
  if (tintCache.has(key)) {
    const hit = tintCache.get(key);
    tintCache.delete(key);
    tintCache.set(key, hit);
    return hit;
  }
  const cv = tintedPiece(
    iconCanvasRect(name),
    col.map(v => v * 255)
  );
  if (tintCache.size >= TINT_CACHE_LIMIT) tintCache.delete(tintCache.keys().next().value);
  tintCache.set(key, cv);
  return cv;
}

export class GalacticGame {
  constructor(setup, { audio, progress }) {
    this.setup = setup;
    this.audio = audio;
    this.progress = progress;
    this.paused = false;
    this.galacticPauseCount = 0;
    this.userPaused = false;
    this.scriptPauseBypass = false;
    this.scriptPauseBypassTime = 0;
    this.scriptPauseCommit = null;
    this.scriptClickAt = 0;
    this.scriptClickSilent = false;
    this.fastForward = false;
    this.over = false;
    this.disposed = false;
    this.galactic = true;
    this.speed = strategicMultiplier(strategicIndex());
    this.uiPauseReasons = new Set();
    this.controlsLocked = false;
    this.pendingLinkedTactical = null;
    this.linkedMission = null;
    this.modeSuspended = false;
    try {
      this.simplifiedFactionColors = !expansion() || localStorage.getItem('swr-simplified-faction-colors') === '1';
    } catch {
      this.simplifiedFactionColors = !expansion();
    }
    // the galaxy modules call one listener each; a galaxy that ends takes its own away, or the battle after it would
    // keep it in memory and call it about its own campaign
    this.offGalaxyEvents = [
      onProductionEvent((kind, p, type) =>
        this.story?.scoringCall(
          kind === 'begin' ? 'Galactic_Production_Begin_Event' : 'Galactic_Production_Canceled_Event',
          this.story.planet(p),
          this.story.type(type)
        )
      )
    ];
    try {
      this.autoResolveOption = localStorage.getItem('swr-auto-resolve') === '1';
    } catch {
      this.autoResolveOption = false;
    }
    this.idlers = [];
    this.planetViews = [];
    this.fleetLoading = new WeakSet();
    this.selected = -1;
    this.hover = -1;
    this.planetInfo = new PlanetInfo(this);
    this.hudTimer = 0;
    this.keys = new Set();
    this.dragFleet = null;
    this.dragGround = undefined;
    this.dragReach = null;
    this.stackDown = null;
    this.frame = this.frame.bind(this);
    this.life = new AbortController();
  }

  listen(ev, fn, opts) {
    addEventListener(ev, fn, { ...(typeof opts === 'boolean' ? { capture: opts } : opts), signal: this.life.signal });
  }

  dispose() {
    this.disposed = true;
    this.modeSuspended = true;
    this.over = true;
    this.countdownBox?.remove();
    this.life.abort();
    this.overview?.cancelDrag();
    this.unsubscribeLanguage?.();
    this.speechStoryDone?.();
    for (const off of this.offGalaxyEvents || []) off();
    for (const part of [
      this.story,
      this.ai,
      this.storyDialog,
      this.galacticLog,
      this.locationUI,
      this.movies,
      this.storyMovie,
      this.scriptUI,
      this.screenText,
      this.modeDisplay,
      this.modeScreens,
      this.overview,
      this.baseLayout,
      this.marketPanel,
      this.corruptionPanel,
      this.slicePanel,
      this.hackPanel,
      this.sabotagePanel,
      this.planetInfo,
      this.pendingBattle,
      this.radar
    ]) {
      try {
        part?.dispose?.();
      } catch (e) {
        console.warn('galaxy dispose', e);
      }
    }
    this.ui?.destroy?.();
    if (this.menus) while (this.menus.stack.length) this.menus.stack.pop().close();
    this.disposeParticles();
    releaseCanvas(this.names);
    this.names = null;
    if (this.labelRasterCache) {
      for (const cv of this.labelRasterCache.values()) releaseCanvas(cv);
      this.labelRasterCache.clear();
    }
    const R = this.renderer;
    if (R?.isWebGLRenderer) {
      releaseRenderer(R);
      R.dispose();
      R.forceContextLoss();
    } else R?.dispose?.();
    releaseCanvas(R?.domElement);
    this.renderer = null;
    if (window.game === this) window.game = null;
  }

  async start() {
    const replica = this.setup.net && this.setup.net.me !== 0;
    if (this.setup.net && !replica) this.campaignEvents = new CampaignEvents();
    const P = this.progress,
      C = db.constants;
    $('lobby').classList.add('hidden');
    showSplash();
    P('Reading the campaigns', 0);
    const data = (this.data = await loadCampaignData());
    await loadBlackMarket();
    if (this.setup.net) seedSim(this.setup.seed >>> 0);
    let camp = findCampaign(data, this.setup.campaign);
    // never another campaign in its place: the first one in a mod's files can be an empty menu page
    if (!camp && this.setup.campaign) throw new MissingCampaignError(this.setup.campaign);
    const side = db.faction(this.setup.faction);
    if (camp && side && !this.setup.net) {
      const set = camp.str('Campaign_Set').toUpperCase();
      camp =
        [...data.campaigns.values()].find(
          c => c.str('Campaign_Set').toUpperCase() === set && c.str('Starting_Active_Player').toUpperCase() === side.name.toUpperCase()
        ) || camp;
    }
    if (!camp) throw new Error('this game data has no campaign');
    // what mods change about space battles that also counts on the map (battlerules.js). In multiplayer the host's rules
    // count for everyone: a guest gets them with the galaxy (campaignreplica.js).
    this.shipRules = this.setup.net && this.setup.net.me !== 0 ? null : await battleRulesFor('space');
    useMadeTypes(this.setup.restore?.madeTypes);
    const g = (this.galaxy = startingGalaxy(data, camp));
    if (this.setup.restore) applyGalaxy(g, this.setup.restore);
    else if (this.setup.campaignSettings) applyCampaignSettings(g, this.setup.campaignSettings, camp.str('Starting_Active_Player'));
    // a multiplayer game started without cheats drops the ones its save had on
    if (!cheatsAllowed(this.setup, !!this.setup.net)) g.cheatFlags = null;
    if (!this.setup.restore && this.setup.storyBonus) g.storyBonus = this.setup.storyBonus;
    // a bonus mission's own plots and scripts, in place before the story loads
    await provideBonus(g.storyBonus);
    // the lobby's "auto-resolve all ground battles" choice; a save from before it existed keeps the old prompt
    applyGroundAutoResolve(g, this.setup);
    // a save goes on with the names it was dealing; a new galactic game starts a new deal
    if (!this.setup.restore?.unitNames) startUnitNames(this.setup.seed ?? simSeed());
    nameGalacticUnits(g);
    if (this.setup.net) {
      this.multiplayerGalaxy(g);
      stampIds(g);
    }
    g.budgetCreditChange = (owner, amount) => this.ai?.creditChange?.(owner, amount);
    g.storyEntry = (fleet, planet) => !!this.story?.entryAllowed?.(fleet, planet);
    g.onBounce = (fleet, to) => this.story?.fleetBounced?.(fleet, g.planets[to]);
    g.onDepart = f => {
      showPlayers(this, null, 'depart', f.owner, f.leg.a, f.leg.b);
    };
    this.victory = new GalacticVictory(this);
    this.me = this.setup.net ? this.localFaction : db.faction(g.active)?.name || g.players[0]?.faction;
    followRevealCheat(this);
    stepVisibility(g, this.me);
    this.filters = g.displayFilters || 0;

    const num = (k, d) => C.num(k, d),
      vec = (k, d) => {
        const v = C.vec(k, d);
        return [v[0] ?? d[0], v[1] ?? d[1], v[2] ?? d[2]];
      };
    this.cam = {
      pitch: num('GMC_InitialPitchAngleDegrees', -30),
      zoomPitch: num('GMC_ZoomedPitchAngleDegrees', -35),
      pull: num('GMC_InitialPullbackDistance', 700),
      zoomPull: num('GMC_ZoomedPullbackPlanetRadiusFraction', 3),
      zoomOffset: vec('GMC_ZoomedPositionOffsetPlanetRadiusFractions', [0, 0, 1.05]),
      zoomTime: num('GMC_ZoomTime', 0.65),
      plane: num('Galactic_Scroll_Plane', 10),
      dragFactor: num('Galactic_Right_Button_Scroll_Speed_Factor', 0.25),
      light: num('Galactic_Zoom_Light_Level', 0.5),
      lightOut: C.vec('Galactic_Zoom_Out_Light_Angle', [0, 160, 58]),
      lightIn: C.vec('Galactic_Zoom_In_Light_Angle', [0, 235, 18])
    };
    const home = g.players.find(p => p.faction === this.me)?.home ?? -1,
      hp = g.planets[home];
    this.view = {
      x: hp ? hp.pos[0] : 0,
      y: hp ? hp.pos[1] : 0,
      z: this.cam.plane,
      zoom: 0,
      dir: 0,
      planet: -1,
      yaw: 0,
      pull: this.cam.pull,
      pullTo: this.cam.pull
    };
    const mySlot = this.setup.net
      ? (this.setup.players || []).findIndex(p => p.human && (p.peer === this.setup.net.me || p.peers?.includes(this.setup.net.me)))
      : -1;
    if (this.setup.restore && this.setup.restore.view && (!this.setup.net || this.setup.restoreSlot === mySlot))
      Object.assign(this.view, this.setup.restore.view, { zoom: 0, dir: 0, planet: -1 });
    this.view.pullTo = this.view.pull;
    this.bounds = this.planetBounds();

    let renderer = null;
    if (globalThis.headlessHost) renderer = globalThis.headlessHost.renderer();
    else if (wantGPU()) {
      gpuEnv.programSources = programSources;
      gpuEnv.lighting = lighting;
      const { GPURenderer } = await import('../gpu/renderer.js');
      renderer = await GPURenderer.create().catch(e => {
        console.warn('webgpu', e);
        return null;
      });
    }
    if (renderer) renderer.sceneName = 'galactic conquest';
    renderer ||= new THREE.WebGLRenderer({ antialias: gfx.aa !== false, powerPreference: 'high-performance' });
    this.renderer = renderer;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.setPixelRatio(pixelRatio());
    $('view').appendChild(renderer.domElement);
    gammaOn(renderer.domElement);
    this.scene = new THREE.Scene();
    this.backgroundScene = new THREE.Scene();
    this.midgroundScene = new THREE.Scene();
    this.midforegroundScene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 1, 1, 20000);
    this.camera.up.set(0, 0, 1);
    lighting.sunColor.value.setRGB(0.5, 0.5, 0.5);
    lighting.mapLights.value = null;
    lighting.sunSpecular.value.setRGB(1, 1, 1);
    lighting.ambient.value.setRGB(0.05, 0.05, 0.05);
    lighting.fillColor.value.setRGB(0, 0, 0);
    lighting.fillColor2.value.setRGB(0, 0, 0);
    lighting.shadowTint.value.setRGB(-1, -1, -1);
    for (const key of Object.keys(planetLighting)) planetLighting[key].value.copy(lighting[key].value);

    P('Placing the planets', 0.1);
    await loadGameFonts().catch(() => null);
    let done = 0;
    setPlanetTextureCap(PLANET_TEXTURE_CAP);
    await Promise.all(
      g.planets.map(async (p, i) => {
        const file = destroyedPlanetModel(p);
        const inst = file ? await loadModel(file, { alts: p.background ? false : [0, 1, 2] }).catch(() => null) : null;
        if (inst) {
          placeGalacticModel(inst.root, p);
          new GalacticModelFade(inst, p.type, p.type.bool('In_Background'));
          const scene = p.type.bool('In_Background')
            ? this.backgroundScene
            : p.type.bool('In_Midground')
              ? this.midgroundScene
              : p.type.bool('In_Midforeground')
                ? this.midforegroundScene
                : this.scene;
          scene.add(inst.root);
          if (scene === this.scene) inst.root.userData.cull = true;
          this.startModelProxies(inst, scene);
          if (p.type.bool('Loop_Idle_Anim_00')) {
            const a = await Promise.resolve(loadALA(animName(file, 'IDLE'))).catch(() => null);
            if (a) this.idlers.push(new AnimState(inst, a, { loop: true, speed: p.type.num('Idle_Anim_00_Rate_Mod', 1) }));
          }
        }
        this.planetViews[i] = { inst, name: db.t(p.type.str('Text_ID')) || p.name, show: !p.background };
        P(`Placing the planets (${++done}/${g.planets.length})`, 0.1 + (0.8 * done) / g.planets.length);
      })
    ).finally(() => setPlanetTextureCap(0));
    const planetUploads = this.uploadPlanetTextures().catch(e => console.warn('planet textures', e));
    this.bounds = this.planetBounds();
    this.clampPan();
    this.marker = await loadModel('w_planet_select_neutral.alo').catch(() => null);
    if (this.marker) {
      this.marker.root.visible = false;
      this.scene.add(this.marker.root);
      this.marker.root.traverse(o => {
        if (o.isMesh) o.material = tintableMaterial(o.material);
      });
      const idle = await Promise.resolve(loadALA(animName('w_planet_select_neutral.alo', 'IDLE'))).catch(() => null);
      if (idle) {
        this.markerIdle = new AnimState(this.marker, idle, { loop: true });
        this.idlers.push(this.markerIdle);
      }
    }
    this.buildRoutes();
    this.borders = await TerritoryBorders.for(this);
    await this.buildNames();
    P('Fleets', 0.95);
    this.fleetViews = new Map();
    this.mergeFleets();
    await Promise.all(g.fleets.map(f => this.fleetView(f)));

    P('Galactic command bar', 0.98);
    const hud = await loadGalacticHudAssets(this.me),
      headless = globalThis.headlessHost;
    if (headless) headless.galaxyScreen(this, hud, ScriptUI);
    else if (hud) {
      this.human = { factionName: this.me };
      $('hud').classList.remove('hidden');
      document.body.classList.add('original-hud');
      await prepareComponentFonts(hud.comps, Math.round(uiTextHeight() * textPixelRatio()));
      this.ui = new GalacticBar(this, hud);
      this.scriptUI = new ScriptUI(this, hud);
      this.screenText = new GalacticScreenText(this, hud.comps);
      g.screenTextSnapshot = () => this.screenText.snapshot();
      this.movies = new GalacticMovies(this, hud);
      this.radar = new GalacticRadar(this, await loadGalacticRadarAssets(hud));
      $('minimap').hidden = true;
    }
    // an open battle prompt is not saved as a dead shell: the battle is asked again after the load
    if (this.scriptUI)
      g.scriptUISnapshot = () => this.scriptUI.snapshot().map(s => (PENDING_SHELLS.includes(s.name) ? { ...s, visible: false } : s));
    const overview = headless ? null : await loadOverviewAssets();
    if (overview) this.overview = new PlanetOverview(this, overview);

    P('Campaign story', 0.99);
    if (!headless) this.menus = new Menus(this);
    await this.audio?.speech?.load();
    this.speechStoryDone = this.audio?.speech?.on('storydone', record => {
      this.screenText?.show({ id: 'TEXT_SPEECH_' + record.name, remove: true });
      if (!this.setup.net) {
        this.story?.speechFinished?.(record.name);
        this.story?.signal('STORY_SPEECH_DONE', record.name);
      }
    });
    if (!headless) {
      this.storyDialog = new GalacticStoryDialog(this);
      this.galacticLog = new GalacticLog(this, hud);
      this.locationUI = new GalacticSearch(this);
    }
    this.offGalaxyEvents.push(
      onOrbit((planet, owner, units, raid) => {
        if (this.galaxy.planets.includes(planet)) this.story?.fleetEntered?.({ owner, units, raid: raid ? planet.index : undefined }, planet);
      }),
      onLanded((g, planet, unit) => {
        if (g === this.galaxy) this.story?.unitLanded?.(planet, unit);
      }),
      onControllerChange((planet, old, now, bonus) => {
        if (!this.over) showPlayers(this, null, 'capture', planet.index, old, now, bonus);
      })
    );
    g.hostSnapshot = () => ({
      controlsLocked: !!this.controlsLocked,
      suspendAI: !!this.suspendAI,
      tutorialPlayer: !!this.tutorialPlayer,
      scrollLocked: !!this.scrollLocked,
      planetSelectionLocked: !!this.planetSelectionLocked,
      ...(this.fleetCombine === false ? { fleetCombine: false } : {}),
      moviesDisabled: !!this.moviesDisabled,
      cinematicMode: !!this.cinematicMode,
      blockedEvents: [...(this.blockedEvents || [])],
      ...(this.storyMaps ? { storyMaps: { ...this.storyMaps } } : {}),
      autoresolveLocked: this.pendingBattle ? [...this.pendingBattle.disabled] : g.hostSaved?.autoresolveLocked || [],
      battles: this.battles ? this.battles.snapshot() : g.hostSaved?.battles || null
    });
    const hs = g.hostSaved;
    if (hs) {
      this.controlsLocked = hs.controlsLocked;
      this.suspendAI = hs.suspendAI;
      this.tutorialPlayer = hs.tutorialPlayer;
      this.scrollLocked = !!hs.scrollLocked;
      this.planetSelectionLocked = !!hs.planetSelectionLocked;
      if (hs.fleetCombine === false) this.fleetCombine = false;
      this.moviesDisabled = !!hs.moviesDisabled;
      if (hs.blockedEvents?.length) this.blockedEvents = new Set(hs.blockedEvents);
      if (hs.storyMaps) this.storyMaps = { ...hs.storyMaps };
      if (hs.cinematicMode) {
        this.cinematicMode = true;
        document.body.classList.add('letterboxed');
      }
    }
    if (!replica) dropUnusedRecords(this.galaxy, this.shipRules);
    this.story = replica ? GalacticStoryHost.viewer(this) : await GalacticStoryHost.create(this, { warm: false });
    if (g.scriptUISaved && this.scriptUI) this.scriptUI.restore(g.scriptUISaved);
    if (g.screenTextSaved && this.screenText) this.screenText.restore(g.screenTextSaved);
    if (!replica) this.ai = await GalacticAI.create(this);
    if (this.story?.unwarmed) {
      this.story.unwarmed = false;
      await this.story.warm();
    }
    this.battles = new GalacticBattles(this);
    this.pendingBattle = new PendingBattle(this);
    this.autosave = new GalacticAutosave(this);
    for (const p of hs?.autoresolveLocked || []) this.pendingBattle.disable(p, true);
    this.story?.mods?.begin();
    // a campaign started from the mission list begins at that mission's own way in
    if (!replica && !this.setup.restore && this.setup.storyMission) await startAtMission(this, this.setup.storyMission);
    if (!replica && this.setup.restore) restoreMissionCounters(this.story);
    if (!replica && hs?.battles) this.battles.restore(hs.battles);
    if (!replica && this.setup.result) {
      this.applyResult(this.setup.result);
      this.galacticBattleChanged();
      this.ai?.invalidate();
      this.battleEndClosed();
    }
    await this.scriptUI?.ready();
    // Load in parallel with the campaign scripts. Drawing early would send all
    // visible textures at once, bypassing the upload batches.
    if (renderer.uploadTextureBatches) await this.waitForPlanetUploads(planetUploads);

    hideSplash();
    if (this.setup.restore && !this.setup.result && !this.setup.net) this.setUserPaused?.(true);
    this.bindInput();
    this.fit();
    this.unsubscribeLanguage = onLanguageChange(() => this.refreshLanguage(), 2);
    this.listen('resize', () => this.fit());
    window.game = this;
    startStrategicMusic(this);
    if (this.setup.net) {
      if (!replica) await preloadLinkedPlots(this);
      // Loading the map and its scripts can draw numbers. Resume the saved stream at the first shared turn.
      const random = this.setup.restore?.simulationRandom;
      if (Array.isArray(random) && random.length === 4 && random.every(value => Number.isInteger(value) && value === (value >>> 0)))
        setSimRandomState(random);
      await this.startNet();
    }
    this.begun = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  get noSave() {
    return (
      this.over ||
      !this.story ||
      !!this.battle ||
      !!(this.net && this.pendingBattle?.busy) ||
      !!this.pendingLinkedTactical ||
      this.modeSuspended ||
      !!this.linkedMission
    );
  }

  saveName() {
    const g = this.galaxy;
    return `${db.t(g.campaign.str('Text_ID')) || g.campaign.name} - ${db.t('TEXT_CYCLES') || ownText('Cycle')} ${cycleNumber(g)}`;
  }

  galacticSnapshot(name, { version, build }) {
    const g = this.galaxy,
      snap = snapshotGalaxy(g);
    if (this.setup.net) snap.simulationRandom = simRandomState();
    snap.view = this.viewSnap(this.view.x, this.view.y);
    if (this.story && !snap.storyLua)
      throw new Error(
        'The story scripts cannot be saved just now' +
          (this.story.saveError ? ' (' + this.story.saveError + ')' : '') +
          '. Try again in a moment.'
      );
    const { restore, result, ...setup } = this.setup;
    return {
      format: 'sw-revival-save',
      version,
      build,
      saved: new Date().toISOString(),
      name: name || this.saveName(),
      mode: 'galactic',
      setup: { ...setup, campaign: g.campaign.name, faction: g.active },
      summary: {
        mode: 'galactic',
        campaign: g.campaign.name,
        factions: [this.me],
        cycle: cycleNumber(g),
        time: Math.round(g.time || 0)
      },
      galaxy: snap
    };
  }

  // Returns false when the campaign is not in the game data: this galaxy then goes on.
  onLoadCampaign(setup) {
    if (!setup.campaign || !findCampaign(this.data, setup.campaign)) {
      const text = ownLine(missingCampaignText(setup.campaign || 'without a name'));
      console.warn(text);
      if (this.menus) this.menus.inform(text);
      else this.message(text);
      return false;
    }
    if (this.setup.net) {
      this.mpLoad(setup);
      return true;
    }
    this.overview?.cancelDrag();
    this.unsubscribeLanguage?.();
    this.speechStoryDone?.();
    this.story?.dispose();
    this.ai?.dispose();
    this.storyDialog?.dispose();
    this.galacticLog?.dispose();
    this.modeDisplay?.dispose();
    this.modeScreens?.dispose();
    this.modShare?.dispose();
    this.pointers?.set(null);
    this.audio?.speech?.clear(false);
    this.movies?.dispose();
    this.storyMovie?.dispose();
    stageStart({ ...setup, players: [], teamFactions: [] });
    return true;
  }

  mpLoad(request) {
    const key = x => String(x || '').toUpperCase(),
      data = this.data,
      camp = findCampaign(data, request.campaign);
    const set = key(camp.str('Campaign_Set')),
      variants = [...data.campaigns.values()].filter(c => key(c.str('Campaign_Set')) === set);
    const variant = f => variants.find(c => key(c.str('Starting_Active_Player')) === key(f));
    const sides = db.faction(request.faction)?.name;
    const lead = this.leadPlayer,
      hostWas = key(this.setup.players?.[lead]?.faction);
    const players = (this.setup.players || []).map((p, i) =>
      !p.human || p.left
        ? p
        : { ...p, faction: (i !== lead && (this.menuFactions?.[i] || (key(p.faction) !== hostWas && p.faction))) || sides || p.faction }
    );
    const humanTypes = Object.fromEntries(
      players
        .filter(p => p.human)
        .map(p => [
          key(p.faction),
          variant(p.faction)
            ?.tuples('AI_Player_Control')
            .find(t => key(t[0]) === key(p.faction))?.[1] || 'Human'
        ])
    );
    const { net, restore, result, ...rest } = this.setup;
    const next = {
      ...rest,
      campaign: camp.name,
      players,
      humanTypes,
      singlePlayerCampaign: true,
      options: { ...rest.options, ...request.options },
      difficulty: request.difficulty || rest.difficulty,
      ...(request.startingTechLevel !== undefined ? { startingTechLevel: request.startingTechLevel } : {}),
      seed: (Math.imul((rest.seed >>> 0) ^ 0x27d4eb2d, 33) + 0x165667b1) >>> 0
    };
    if (this.net?.host) this.net.lock.bc({ k: 'campaignLoad', setup: next });
    this.loadNextCampaign(next);
  }

  loadNextCampaign(next) {
    this.over = true;
    this.net?.stop();
    window.parent?.mpGalaxy?.next(next);
  }

  queueLinkedTactical(params, owner) {
    if (this.pendingLinkedTactical) return false;
    const request = readLinkedTactical(this, params);
    if (!request) return false;
    if (this.setup.net) request.player = owner || request.attacker;
    this.pendingLinkedTactical = request;
    return true;
  }
  linkedMissionVictory(winner, flags) {
    return linkedMissionVictory(this, winner, flags);
  }
  returnLinkedTactical(result) {
    return returnLinkedMission(this, result);
  }
  // Closing a tactical battle's end dialog tells the galactic story too, as the original does: Act I plots wait on
  // this generic event before their between-mission dialogue (the Empire's Fondor and Geonosis briefings). Their
  // prerequisite is often the win flag the battle just set, which the original's story has already read while the
  // dialog was up, so the flags are read first.
  battleEndClosed() {
    const story = this.story;
    if (!story) return;
    story.pollEvents?.(true);
    // The story of a mode that is not running queues what it is told, in order. A lost story battle has queued
    // STORY_MISSION_LOST, so the closed dialog waits behind it: a failed mission's plots hear of the loss first and
    // then of the closed dialog (FoC's Saleucami failure brings Urai Fen back that way).
    if (story.delayed?.length) story.queueDelayed({ type: 'STORY_GENERIC', name: 'battle_end_closed' });
    else story.generic('battle_end_closed');
  }
  abortLinkedTactical(error) {
    abortLinkedMission(this, error);
  }

  setDifficulty(level) {
    this.setup.difficulty = level;
    this.ai?.setDifficulty?.(level);
  }
  setSpeed(speed) {
    if (this.net) {
      if (speed !== this.speed) this.net.lock.setSpeed(speed);
      return;
    }
    this.speed = speed;
  }
  disposeParticles() {
    this.abilityParticles?.dispose();
    this.abilityParticles = null;
    this.modelProxyEffects = null;
    for (const m of this.attachedParticles?.values() || []) m.dispose();
    this.attachedParticles?.clear();
    this.corruptionVisuals?.dispose();
  }

  async endCampaign(result) {
    if (this.net?.host) this.net.lock.bc({ k: 'campaignEnd', result });
    this.over = true;
    this.controlsLocked = true;
    this.planetInfo?.close?.();
    this.storyDialog?.close();
    this.galacticLog?.close();
    this.baseLayout?.close?.();
    this.marketPanel?.close();
    this.corruptionPanel?.close();
    this.slicePanel?.close();
    this.hackPanel?.close();
    this.sabotagePanel?.close();
    this.overview?.hide?.();
    this.scriptUI?.dispose();
    this.audio?.speech?.clear(false);
    this.movies?.stop();
    this.storyMovie?.stop();
    this.screenText?.dispose();
    this.keys.clear();
    this.mouse.in = false;
    this.drag = this.dragFleet = null;
    this.dragGround = undefined;
    this.dragReach = null;
    this.disposeParticles();
    $('hud')?.classList.add('hidden');
    this.renderer.domElement.hidden = true;
    this.names.hidden = true;
    this.paused = true;
    await campaignScore(this, result);
    this.victoryMovieChain(result);
  }
  victoryMovieChain(result) {
    if (this.net) return;
    const faction = db.faction(result.player),
      pick = name => (this.galaxy.victoryMovies && faction ? faction.str(name, '').trim() : ''),
      win = pick([3, 6, 7].includes(result.type) ? 'Superweapon_Win_Movie' : 'Generic_Win_Movie'),
      finale = pick('Finale_Movie'),
      second = pick('Finale_Movie_2'),
      post = pick('Post_Credits_Movie');
    const m = (this.storyMovie ||= new TacticalMovies(this, { missing: new Map() }));
    m.canvas.style.zIndex = '70';
    const play = (name, next) => {
      if (!name) return next();
      m.play(name, { skippable: true });
      m.onFinish = next;
    };
    const credits = () => {
      m.play('Credits', { loop: true, skippable: true });
      m.afterCredits = post ? () => m.play(post, { skippable: true }) : null;
    };
    play(win, () => play(finale, () => play(second, credits)));
  }
  async planetDestroyed(p) {
    const pv = this.planetViews[p.index];
    if (!pv) return;
    const old = pv.inst;
    old?.root.removeFromParent();
    this.idlers = this.idlers.filter(a => a.inst !== old);
    pv.inst = null;
    pv.alt = undefined;
    const file = destroyedPlanetModel(p);
    pv.destroyedLoad = file ? loadModel(file, { alts: [0, 1, 2] }).catch(() => null) : Promise.resolve(null);
    const inst = await pv.destroyedLoad;
    if (inst) {
      placeGalacticModel(inst.root, p);
      new GalacticModelFade(inst, p.type, p.background);
      this.scene.add(inst.root);
      inst.root.userData.cull = true;
      pv.inst = inst;
      if (p.type.bool('Loop_Idle_Anim_00')) {
        const anim = await Promise.resolve(loadALA(animName(file, 'IDLE'))).catch(() => null);
        if (anim && pv.inst === inst) this.idlers.push(new AnimState(inst, anim, { loop: true, speed: p.type.num('Idle_Anim_00_Rate_Mod', 1) }));
      }
    }
    this.overview?.refresh();
    this.ui?.refresh();
  }
  async planetAbilityEffect(planetIndex, name, bone) {
    const p = this.galaxy.planets[planetIndex],
      type = db.type(name),
      file = type?.str('Space_Model_Name') || type?.str('Land_Model_Name') || name;
    if (!file) return;
    const [, definition] = await Promise.all([this.planetViews[p.index]?.destroyedLoad, loadParticles(file)]);
    if (!definition || this.over) return;
    this.abilityParticles ||= new ParticleManager(this.scene);
    const root = this.planetViews[p.index]?.inst,
      b = root?.boneByName.get(String(bone || '').toUpperCase());
    const at = b?.getWorldPosition(new THREE.Vector3()) || new THREE.Vector3(...p.pos);
    this.abilityParticles.burst(file, at.x, at.y, at.z, type?.num('Scale_Factor', 1) || 1, Infinity);
  }
  // The particle effects a galaxy model carries on its proxy bones run for as long as their bone is shown: the galaxy
  // art's p_galaxycore gives the swirl its own twinkling stars and the comet that now and then crosses it. Mods' models
  // get theirs the same way.
  async startModelProxies(inst, scene) {
    const live = inst.proxies.filter(px => !px.hidden && px.bone);
    if (!live.length) return;
    const files = await Promise.all(live.map(px => Promise.resolve(loadParticles(px.name)).then(d => d && px.name, () => null)));
    if (this.over) return;
    const managers = (this.attachedParticles ||= new Map());
    let manager = managers.get(scene);
    if (!manager) {
      manager = new ParticleManager(scene);
      managers.set(scene, manager);
    }
    live.forEach((proxy, i) => {
      if (files[i]) (this.modelProxyEffects ||= []).push(new ModelProxyEffect(manager, files[i], inst, proxy));
    });
  }
  // Gives the effect as an object at once, { ended, end() }; one without Particle_Lifetime_Frames stays until it is ended.
  attachParticle(p, name, bone) {
    const type = db.type(String(name || '')),
      file = type?.str('Galactic_Model_Name');
    if (!file || this.over) return null;
    const shown = (this.attachedEffects ||= new Map()),
      id = (this.lastAttachedEffect = (this.lastAttachedEffect || 0) + 1);
    const effect = {
      id,
      type,
      planet: p.index,
      bone,
      ended: false,
      handle: null,
      end() {
        this.ended = true;
        this.handle?.stop();
        shown.delete(id);
      }
    };
    shown.set(id, effect);
    this.playAttached(effect, file, p, bone).catch(error => console.warn('Attached effect', name, error));
    return effect;
  }
  async playAttached(effect, file, p, bone) {
    const { type } = effect;
    if (!(await loadParticles(file)) || this.over || effect.ended) return;
    const scene = type.bool('In_Background')
      ? this.backgroundScene
      : type.bool('In_Midground')
        ? this.midgroundScene
        : type.bool('In_Midforeground')
          ? this.midforegroundScene
          : this.scene;
    const managers = (this.attachedParticles ||= new Map());
    let manager = managers.get(scene);
    if (!manager) {
      manager = new ParticleManager(scene);
      managers.set(scene, manager);
    }
    const frames = type.num('Particle_Lifetime_Frames', 0),
      end = frames > 0 ? (this.galaxy.time || 0) + frames / LOGIC_FPS : Infinity,
      at = new THREE.Vector3();
    effect.handle = manager.spawn(file, frame => {
      if (!effect.ended && (this.galaxy.time || 0) >= end) effect.end();
      const root = this.planetViews[p.index]?.inst?.root,
        b = bone && this.planetViews[p.index]?.inst?.boneByName.get(String(bone).toUpperCase());
      if (b) b.getWorldPosition(at);
      else at.set(...p.pos);
      placeGalacticEmitter(frame, root, at);
    });
  }

  setLanguage(language) {
    return switchLanguage(language);
  }
  async refreshLanguage() {
    if (this.scriptUI) await prepareComponentFonts(this.scriptUI.comps, Math.round(uiTextHeight() * textPixelRatio()));
    for (const p of this.galaxy.planets)
      if (this.planetViews[p.index]) this.planetViews[p.index].name = db.t(p.type.str('Text_ID')) || p.name;
    await this.warmNameFonts();
    this.ui?.refreshLanguage();
    for (const panel of [
      this.overview,
      this.baseLayout,
      this.marketPanel,
      this.corruptionPanel,
      this.slicePanel,
      this.hackPanel,
      this.sabotagePanel
    ]) {
      panel?.reflowText();
      panel?.refresh();
    }
    if (this.baseLayout?.paletteArea) this.baseLayout.paletteArea.setAttribute('aria-label', db.t('TEXT_GROUND_FORCES'));
    this.scriptUI?.refreshLanguage();
    this.pendingBattle?.refreshLanguage();
    this.radar?.refreshLanguage();
    await this.screenText?.refreshLanguage();
    await this.galacticLog?.encyclopedia?.refreshLanguage();
    await settleNativeFonts();
  }
  get rate() {
    return this.fastForward ? 4 : this.speed;
  }
  setFastForward(on) {
    on = !!on && !this.net && !this.paused && !this.over;
    if (this.fastForward !== on) this.fastForward = on;
    const ui = this.scriptUI,
      s = ui?.states?.get('B_FAST_FORWARD');
    if (s && s.selected !== on) {
      s.selected = on;
      ui.apply('B_FAST_FORWARD');
    }
  }
  setUIPause(reason, on) {
    if (this.uiPauseReasons.has(reason) === on) return;
    if (on) this.setFastForward(false);
    if (on) {
      this.uiPauseReasons.add(reason);
      this.audio?.speech?.suspend();
    } else {
      this.uiPauseReasons.delete(reason);
      this.audio?.speech?.resume();
    }
    this.movies?.setPaused(this.uiPauseReasons.size > 0);
  }
  pauseGalactic(on) {
    if (this.setup.net) return;
    this.setFastForward(false);
    pauseGalactic(this, on);
  }
  setUserPaused(on) {
    if (this.net) {
      if (on !== this.userPaused) this.net.lock.togglePause();
      return;
    }
    this.setFastForward(false);
    userPauseGalactic(this, on);
  }
  networkPauseChanged(paused) {
    this.setUIPause('player', paused);
    this.showPauseShell(paused);
    this.ui?.refresh?.();
  }
  // A UI script that has to let its own threads run may force the pause button while the galaxy is paused (Age of
  // Legends' build filters do: it presses pause, lets its filter thread sleep a moment, then presses pause again). A
  // forced press soon after a paused UI click starts a trial instead of unpausing: only the story's Lua clock runs
  // (runScriptPauseBypass). If the script presses pause again within that second the two presses cancel and the galaxy
  // never left its pause; if it does not, the script meant to unpause and commit() carries out the real press.
  scriptPauseToggle(commit) {
    if (this.net || !this.paused) return false;
    if (this.scriptPauseBypass) {
      this.scriptPauseBypass = false;
      this.scriptPauseBypassTime = 0;
      this.scriptPauseCommit = null;
      return true;
    }
    if (!this.scriptClickAt || performance.now() - this.scriptClickAt >= 2000) return false;
    this.scriptPauseBypass = true;
    this.scriptPauseBypassTime = 0;
    this.scriptPauseCommit = commit || null;
    return true;
  }
  endScriptPauseBypass() {
    this.scriptPauseBypass = false;
    this.scriptPauseBypassTime = 0;
    this.scriptPauseCommit = null;
    this.scriptClickAt = 0;
  }
  // Settles a pause trial within the frame: the Lua clock runs alone in logic ticks until the script presses pause again
  // or a second has gone by. XML timers (STORY_ELAPSED, objective timeouts) and the galaxy see none of it, and the Lua
  // clock gives the time back once the galaxy runs again (GalacticStory.advanceScriptClock).
  runScriptPauseBypass() {
    const story = this.story;
    while (story && this.scriptPauseBypass && this.paused && !this.storyMovie?.pausesMode && this.scriptPauseBypassTime < 1 - 1e-6) {
      story.advanceScriptClock?.(1 / 30);
      story.update(0, true, 1 / 30);
      this.scriptPauseBypassTime += 1 / 30;
    }
    if (!this.scriptPauseBypass || !this.paused) return;
    const commit = this.scriptPauseCommit;
    this.endScriptPauseBypass();
    commit?.();
  }
  toggleMenu() {
    this.setFastForward(false);
    this.menus?.toggle();
  }
  benchmark(options) {
    return galacticBenchmark(this, options);
  }

  toggleBenchmark() {
    if (this.bench) {
      this.bench.dispose();
      this.bench = null;
      return;
    }
    const since = aiActivity(this);
    this.bench = new BenchOverlay({
      label: 'galaxy',
      result: { galaxy: 'live' },
      renderer: this.renderer,
      parent: $('hud') || document.body,
      shotsLabel: 'dec/cmd',
      count: () => ({ units: unitCount(this.galaxy), shots: activityText(since()) }),
      more: () => {
        const d = since();
        return { aiDecisions: d.plans, aiCommands: commandCount(d) };
      }
    });
  }
  message(text, options) {
    if (this.galacticLog) this.galacticLog.message(ownLine(text), options);
    else console.info('[galaxy]', text);
  }
  // What a galaxy script does with a click on its screen (galaxyscripts.js). The rest is in modshare.js.
  runModeInput(mode, number, values, faction, person) {
    this.story?.mods?.input(mode, number, values, faction, person);
  }
  showModeLine(text, good) {
    this.message(text, good === undefined ? undefined : { color: good ? GOOD_NEWS : BAD_NEWS });
  }
  showScreenText(request) {
    this.screenText?.show(request);
  }
  removeScreenText() {
    this.screenText?.removeAll();
  }
  showStoryDialog(request) {
    // A popup that arrives while the story window is already up joins it: in multiplayer the galaxy waits until each
    // reader closes the window holding it, so it must not be dropped for the one already showing.
    if (this.storyDialog?.opened) return this.storyDialog.addPopup(request);
    this.storyDialog?.show(request);
  }
  // In multiplayer a story popup is kept for each of its readers until they close it (holdForDialog); the story hears
  // close_story_dialog once all of them have. Each frame this checks the popups still have a reason to be on: a popup
  // this player has to read is kept on screen, and a popup nobody can show any more is closed here.
  watchHolds(now = performance.now()) {
    if (!this.setup.net || !this.storyDialog) return;
    const me = this.localPid;
    if ((this.holdCheckAt ?? -Infinity) > now) return;
    this.holdCheckAt = now + 1000;
    const sent = (this.dialogSent ||= new Set()),
      dialog = this.storyDialog;
    for (const [id, waiting] of this.holds || []) {
      if (!waiting.has(me)) continue;
      if (sent.has(id) || dialog.holding?.(id)) continue;
      const request = this.story?.storyGoals?.find(g => g.id === id);
      if (!request) {
        // the goal is gone (a script removed it): there is nothing left to read
        sent.add(id);
        this.order?.({ c: 'dialog', id });
      } else if (dialog.opened) dialog.addPopup(request);
      else dialog.show(request);
    }
    for (const id of sent) if (!this.holds?.has(id)) sent.delete(id);
    const owner = this.held && (this.story?.waitingFor || this.story?.choices?.values().next().value?.owner);
    const waiting = owner && owner !== String(this.me).toUpperCase() ? this.playerName(owner) : '';
    if (waiting !== this.pauseReader) {
      if (waiting || this.pauseReader) this.showScreenText({
        id: 'campaign-choice-wait',
        text: waiting ? ownText('Campaign paused while {waiting} makes a choice.', { waiting }) : '',
        duration: -1,
        teletype: false,
        remove: !waiting
      });
      this.pauseReader = waiting;
    }
    if (this.scriptPauses > 0 && !owner && (this.scriptPauseToldAt ?? -Infinity) <= now) {
      this.scriptPauseToldAt = now + 15000;
      this.message(ownText('The campaign script has paused the galaxy.'));
    } else if (!(this.scriptPauses > 0)) this.scriptPauseToldAt = -Infinity;
  }
  notifyStoryGoal(request, sound = true) {
    if (this.storyDialog?.opened) return this.storyDialog.refreshSummary();
    this.storyButtonFlash(true);
    const faction = db.faction(this.me);
    this.galacticLog?.message(db.t(faction?.str('Default_Transmission_Message')), { urgent: true });
    if (sound) this.audio?.play(faction?.str('SFXEvent_Mission_Added'));
  }
  storyButtonFlash(on) {
    const el = this.scriptUI?.controls?.get('B_STORY_ARC_G')?.b;
    if (!el) return;
    el.querySelector(':scope > .story-flash')?.remove();
    if (!on) return;
    const f = this.scriptUI.flashMark(el);
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.appendChild(f);
  }
  updateStoryButton() {
    const ui = this.scriptUI;
    if (!ui?.controls?.has('B_STORY_ARC_G')) return;
    const m = this.movies,
      movie = !!m?.active && m.canvas?.dataset.movie !== 'Light_Loop',
      on = !!this.story?.storyGoals?.length && !movie;
    if (this.storyButtonOn === on) return;
    this.storyButtonOn = on;
    ui.enable('B_STORY_ARC_G', on);
  }

  planetBounds() {
    const ps = this.galaxy.planets.filter(p => !p.background);
    if (!ps.length) return { x0: 0, x1: 0, y0: 0, y1: 0 };
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    const box = new THREE.Box3(),
      part = new THREE.Box3();
    for (const p of ps) {
      const root = this.planetViews?.[p.index]?.inst?.root;
      box.makeEmpty();
      if (root) {
        root.updateWorldMatrix(true, true);
        root.traverseVisible(o => {
          if (!o.isMesh || !o.geometry) return;
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          box.union(part.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
        });
      }
      if (box.isEmpty()) box.min.set(p.pos[0], p.pos[1], 0), box.max.set(p.pos[0], p.pos[1], 0);
      x0 = Math.min(x0, box.min.x);
      x1 = Math.max(x1, box.max.x);
      y0 = Math.min(y0, box.min.y);
      y1 = Math.max(y1, box.max.y);
    }
    const mx = ((x1 - x0) / 2) * 0.15,
      my = ((y1 - y0) / 2) * 0.15;
    return { x0: x0 - mx, x1: x1 + mx, y0: y0 - my, y1: y1 + my };
  }

  routeLook(r) {
    const g = this.galaxy,
      a = connectionOwner(g, g.planets[r.a]),
      b = connectionOwner(g, g.planets[r.b]),
      f = a && db.faction(a);
    const line = this.data.lines.get(String(r.type.str('Visible_Line_Name') || 'Default').toUpperCase()) || this.data.lines.get('DEFAULT');
    const simplified = this.simplifiedFactionColors ?? this.setup.simplifiedFactionColors ?? false;
    let style = routeStyle(a, b, f, db.constants, this.me, simplified, allied);
    if (!line?.sub('Settings_For_Faction').some(n => n.attrs.Name?.toUpperCase() === style.toUpperCase()))
      style = routeStyle(a, b, f, db.constants, this.me, true, allied);
    return routeSettings(line, style);
  }

  buildRoutes() {
    const g = this.galaxy,
      blendOf = L =>
        /ADDITIVE$/.test(L.mode)
          ? THREE.AdditiveBlending
          : /MODULATE$/.test(L.mode)
            ? THREE.MultiplyBlending
            : L.mode === 'OPAQUE'
              ? THREE.NoBlending
              : THREE.NormalBlending;
    this.routes = [];
    for (const r of g.routes) {
      // The engine draws each lane 2 units above the planets it joins; seen from the low planet close-up camera
      // that lift moves the lanes a long way on screen.
      const look = this.routeLook(r),
        A = [g.planets[r.a].pos[0], g.planets[r.a].pos[1], g.planets[r.a].pos[2] + ROUTE_LIFT],
        B = [g.planets[r.b].pos[0], g.planets[r.b].pos[1], g.planets[r.b].pos[2] + ROUTE_LIFT];
      this.routes.push({ r, look, A, B, axes: routeAxes(A, B), ticks: 0, clock: 0, lastZoom: -1, owners: null, ownerChanged: false });
    }
    this.routeBatches = new RouteBatches(this.scene, name => loadTexture(name, { repeat: false }), blendOf);
    this.routeBatches.build(this.routes);
  }

  updateRoutes(real, zoom) {
    const simplified = this.simplifiedFactionColors ?? this.setup.simplifiedFactionColors ?? false,
      B = this.routeBatches,
      g = this.galaxy;
    let rebuild = false;
    for (const rt of this.routes) {
      const a = g.planets[rt.r.a],
        b = g.planets[rt.r.b],
        owners = `${connectionOwner(g, a)}|${connectionOwner(g, b)}|${simplified}`;
      if (owners === rt.owners) continue;
      const was = B.key(rt.look);
      rt.owners = owners;
      rt.look = this.routeLook(rt.r);
      rt.ownerChanged = true;
      if (B.key(rt.look) !== was) rebuild = true;
    }
    if (rebuild) B.build(this.routes);
    for (const rt of this.routes) {
      const a = g.planets[rt.r.a],
        b = g.planets[rt.r.b];
      const visible = !!(intelligence(g, a)?.discovered && intelligence(g, b)?.discovered);
      const changed = rt.ownerChanged || zoom !== rt.lastZoom;
      rt.ownerChanged = false;
      const L = rt.look,
        map = rt.quad.group.mesh.material.uniforms.map.value;
      const width = L.width > 0 ? L.width : map.image?.height || 1;
      const r = L.out[0] + (L.in[0] - L.out[0]) * zoom,
        gr = L.out[1] + (L.in[1] - L.out[1]) * zoom,
        bl = L.out[2] + (L.in[2] - L.out[2]) * zoom,
        opacity = L.out[3] + (L.in[3] - L.out[3]) * zoom;
      B.setQuad(rt, visible ? width : 0, r, gr, bl, opacity);
      const sparks = visible && !L.neutral && zoom < 1;
      rt.lastZoom = zoom;
      if (changed) {
        rt.ticks = 0;
        rt.clock = 0;
      }
      if (!sparks) {
        B.setSparkColor(rt, 0, 0, 0, 0);
        continue;
      }
      B.setSparkColor(
        rt,
        Math.floor(r * 0.7 * 255) / 255,
        Math.floor(gr * 0.7 * 255) / 255,
        Math.floor(bl * 0.7 * 255) / 255,
        Math.floor(opacity * 0.7 * 255) / 255
      );
      if (!this.paused) {
        rt.clock += real * this.rate * LOGIC_FPS;
        const n = Math.floor(rt.clock);
        rt.clock -= n;
        rt.ticks = (rt.ticks + n) % 50;
      }
      B.moveSparks(rt, rt.ticks);
    }
    B.flush();
  }

  async buildNames() {
    const cv = (this.names = document.createElement('canvas'));
    cv.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:2';
    document.body.appendChild(cv);
    const assets = await loadHudAssets(),
      comps = assets?.comps;
    const pair = (c, key, fallback) => {
      const v = c
        ?.val(key)
        .split(/[\s,]+/)
        .map(parseFloat);
      return v?.length >= 2 && v.every(Number.isFinite) ? v : fallback;
    };
    const component = name => {
      const c = comps?.get(name),
        textures = c?.val('Blank_Texture_Name').trim().split(/\s+/).filter(Boolean) || [];
      return {
        textures,
        flash: c?.val('Flash_Texture_Name').trim().split(/\s+/)[0],
        icon: c?.val('Icon_Texture_Name').trim().split(/\s+/)[0],
        over: c?.val('Mouse_Over_Texture_Name').trim().split(/\s+/).filter(Boolean)[0] || '',
        offset: pair(c, 'Offset', [3, 5]),
        size: pair(c, 'Size', [0.75, 0]),
        scale: c?.num('Scale', 1) ?? 1
      };
    };
    const fleet = comps?.get('G_PLANET_FLEET'),
      name = comps?.get('G_PLANET_NAME'),
      ring = comps?.get('G_PLANET_RING');
    const labelFlash = control => ({
      textOnly: control?.val('Type').trim().toUpperCase() === 'TEXT',
      flash: control?.val('Flash_Texture_Name').trim().split(/\s+/)[0],
      icon: control?.val('Icon_Texture_Name').trim().split(/\s+/)[0]
    });
    this.nameStyle = {
      ...labelFlash(name),
      font: name?.val('Font_Name') || 'EmpireAtWar-Bold',
      fonts:
        name
          ?.val('Alternate_Font_Name')
          .split(/[,\s]+/)
          .filter(Boolean) || [],
      pt: name?.num('Font_Point_Size', 7) ?? 7,
      // only the x of the name's Offset moves it: the name stays level with the planet (a mod giving the name and the
      // income the same Offset still shows the income below the name, as in the original game)
      offset: [pair(name, 'Offset', [30, 0])[0], 0],
      text: pair(name, 'Text_Offset', [0, 0]),
      center: /^(false|no|0)$/i.test((name?.val('Left_Justified') || '').trim()),
      scale: name?.num('Scale', 1) ?? 1,
      outline: !/^(false|no|0)$/i.test(name?.val('Text_Outline') || '')
    };
    this.fleetComp = {
      ...component('G_PLANET_FLEET'),
      side: pair(fleet, 'Default_Offset', [36, 42]),
      wide: pair(fleet, 'Default_Offset_Widescreen', null)
    };
    this.groundComp = component('G_PLANET_LAND_FORCES');
    this.specialComp = {
      ...component('G_SPECIAL_ABILITY'),
      offset: pair(comps?.get('G_SPECIAL_ABILITY'), 'Offset', [-48, -20]),
      text: pair(comps?.get('G_SPECIAL_ABILITY'), 'Text_Offset', [-18, 0]),
      color: (comps?.get('G_SPECIAL_ABILITY')?.val('Text_Color') || '247 170 70 255').split(/[\s,]+/).map(Number)
    };
    this.graphComp = component('GRAPH_LEFT');
    this.ringComp = {
      texture: ring ? ring.val('Icon_Texture_Name').trim() : 'planet_ring.tga',
      scale: ring?.num('Scale', 1) ?? 1,
      alpha:
        (ring
          ?.val('Color')
          .split(/[\s,]+/)
          .map(Number)[3] ?? 255) / 255
    };
    const value = comps?.get('G_PLANET_VALUE');
    this.valueStyle = {
      ...labelFlash(value),
      font: value?.val('Font_Name') || 'EmpireAtWar-Medium',
      pt: value?.num('Font_Point_Size', 6) ?? 6,
      offset: pair(value, 'Offset', [30, -11]),
      outline: !/^(false|no|0)$/i.test(value?.val('Text_Outline') || ''),
      scale: value?.num('Scale', 1) ?? 1
    };
    this.statusStyles = [
      // the weather icon keeps its own colours, the ability icon takes the owner's; their tooltips show the planet
      // fields named here as header and text
      ['G_WEATHER', 'Encyclopedia_Weather_Icon', [-20, -31], 'Encyclopedia_Weather_Name', 'Encyclopedia_Weather_Info', false],
      ['G_PLANET_ABILITY', 'Planet_Ability_Icon', [0, -34], 'Describe_Advantage', 'Encyclopedia_Text', true]
    ].map(([n, tag, fallback, title, body, ownerTint]) => ({
      tag,
      title,
      body,
      ownerTint,
      offset: pair(comps?.get(n), 'Offset', fallback),
      scale: comps?.get(n)?.num('Scale', 1) ?? 1
    }));
    const last = (c, key, fallback) => {
      const v = c
        ?.all(key)
        .map(n => n.text.trim())
        .filter(Boolean)
        .pop()
        ?.split(/[\s,]+/)
        .map(parseFloat);
      return v?.length >= 2 && v.every(Number.isFinite) ? v : fallback;
    };
    const icon = n => {
      const c = comps?.get(n);
      return {
        flash: c?.val('Flash_Texture_Name').trim().split(/\s+/)[0],
        textures: [
          ...(c?.val('Icon_Texture_Name').trim().split(/\s+/).filter(Boolean) || []),
          ...(c
            ?.all('Icon_Alternate_Texture_Name')
            .map(x => x.text)
            .join(' ')
            .trim()
            .split(/\s+/)
            .filter(Boolean) || [])
        ],
        scale: c?.num('Scale', 1) ?? 1
      };
    };
    this.statusRow = {
      start: last(comps?.get('G_CONFLICT'), 'Offset', [30, -16]),
      value: last(value, 'Offset', [30, -11])[1],
      ground: last(comps?.get('G_GROUND_ICON'), 'Default_Offset', [34, -26])[1],
      hero: icon('G_HERO'),
      build: icon('G_BUILD'),
      smuggler: icon('G_SMUGGLER'),
      smuggled: icon('G_SMUGGLED'),
      hunter: icon('G_BOUNTY_HUNTER'),
      corruption: icon('G_CORRUPTION_ICON')
    };

    this.planetControlPositions = new Map();
    this.pipStyles = ['G_SPACE_LEVEL_PIPS', 'G_GROUND_LEVEL_PIPS'].map(n => {
      const c = comps?.get(n);
      return {
        textures: c?.val('Icon_Alternate_Texture_Name').trim().split(/\s+/).filter(Boolean) || [],
        offset: pair(c, 'Default_Offset', [34, n.includes('SPACE') ? -13 : -26]),
        scale: c?.num('Scale', 1) ?? 1
      };
    });
    this.iconPrefix = db.faction(this.me)?.str('Alternate_Icon_Prefix') || '';
    this.representativeIcons = new Map();
    this.typePortraits = new WeakMap();
    this.stackPictures = new Map();
    this.labelRasterCache = new Map();
    await this.warmNameFonts();
  }

  overlayScale() {
    return Math.min(innerWidth / 1024, innerHeight / 768);
  }

  overlayPoint(pos, dx = 0, dy = 0, scale = this.overlayScale()) {
    const v = _overlayAt.set(pos[0] ?? 0, pos[1] ?? 0, pos[2] ?? 0).project(this.camera);
    if (v.z < -1 || v.z > 1 || Math.abs(v.x) > 1.3 || Math.abs(v.y) > 1.3) return null;
    return { x: Math.trunc((v.x * 0.5 + 0.5) * innerWidth) + dx * scale, y: Math.trunc((-v.y * 0.5 + 0.5) * innerHeight) - dy * scale };
  }

  representative(units, owner = null) {
    const iconCache = (this.representativeIcons ||= new Map());
    const icon = t => {
      if (iconCache.has(t)) return iconCache.get(t);
      const name = t?.str('Icon_Name');
      const prefixed = name ? this.iconPrefix + name : '';
      const found = !name ? '' : iconCanvasRect(prefixed) ? prefixed : iconCanvasRect(name) ? name : '';
      if (!name || found) iconCache.set(t, found);
      return found;
    };
    const health = (t, who) => t.num('Tactical_Health', 0) * (this.ai?.controllers?.get(String(who || '').toUpperCase())?.adjustment?.health ?? 1);
    const heroCache = (this.namedHeroOfType ||= new Map());
    const findNamedHero = (t, depth) => {
      if (!t || depth > 4) return null;
      if (t.bool('Is_Named_Hero')) return t;
      for (const n of [...t.list('Company_Units'), ...t.list('Squadron_Units')]) {
        const h = findNamedHero(db.type(n), depth + 1);
        if (h) return h;
      }
      return null;
    };
    const namedHero = t => {
      if (!t) return null;
      if (!heroCache.has(t)) heroCache.set(t, findNamedHero(t, 0));
      return heroCache.get(t);
    };
    let best = null,
      bestScore = -Infinity,
      hero = null;
    for (const u of units) {
      if (u.dead || !u.type) continue;
      const own = u.type,
        who = u.owner ?? owner;
      let present = u.carries || own,
        isHero = false;
      const named = namedHero(own) || (u.carries && namedHero(u.carries));
      if (named) {
        present = named;
        isHero = true;
      } else if (own.bool('Is_Generic_Hero') && own.str('Icon_Name')) {
        present = own;
        isHero = true;
      }
      if (isHero) {
        if ((!hero || present.num('Ranking_In_Category') < hero.num('Ranking_In_Category'))) hero = present;
        const s = health(present, who);
        if (s >= bestScore) {
          best = present;
          bestScore = s;
        }
      } else if (u.carries) {
        const s = health(u.carries, who);
        if (s > bestScore) {
          best = u.carries;
          bestScore = s;
        }
      } else {
        const s = health(own, who);
        if (s > bestScore) {
          best = own;
          bestScore = s;
        }
      }
    }
    const pick = this.filters & 8 ? hero || best : best || hero;
    return pick ? icon(pick) : '';
  }

  relativeColors() {
    return !!(
      (this.simplifiedFactionColors ?? this.setup.simplifiedFactionColors ?? false) ||
      this.galaxy?.players?.find(p => p.faction === this.me)?.tutorial
    );
  }

  // the owner colour a planet's name and income are written in, on the map and in the command bar
  planetLabelColors(p) {
    const owner = displayOwner(this.galaxy, p),
      faction = db.faction(owner),
      relative = this.relativeColors(),
      ring = relative && faction ? this.factionColor(owner) : rgb(faction?.str('Color')),
      ink = !relative && faction?.str('Display_Font_Color') ? rgb(faction.str('Display_Font_Color')) : ring;
    return { ring, ink };
  }

  factionColor(owner) {
    const f = db.faction(owner);
    if (this.relativeColors() && f) {
      if (String(owner).toUpperCase() === String(this.me).toUpperCase()) return rgb(db.constants.str('Player_Color'));
      if (f.bool('Is_Playable') && !f.bool('Is_Neutral')) return rgb(db.constants.str('Enemy_Color'));
    }
    return rgb(f?.str('Color'));
  }

  // `zoom` builds the picture at the size it is drawn on screen, so every part is resampled once from the full-size
  // atlas. Composing at atlas size and scaling the result up afterwards resampled the portraits twice and blurred them.
  stackPicture(units, owner, comp, empty = false, count = units.length, iconName = null, overlay = null, zoom = 1) {
    const index = Math.min(comp.textures.length - 1, Math.ceil(count / Math.max(1, db.constants.num('Ships_Per_Stack', 5))));
    const name = comp.textures[Math.max(0, index)],
      icon = iconName ?? this.representative(units, owner);
    const col = empty && comp === this.fleetComp ? [25 / 255, 85 / 255, 151 / 255] : this.factionColor(owner);
    zoom = Math.round(zoom * 100) / 100 || 1;
    const key = [name, index, icon, col, comp.size[0], comp.offset[0], comp.scale, overlay, zoom].join('|');
    if (this.stackPictures.has(key)) return this.stackPictures.get(key);
    const bg = this.tinted(name, col),
      portrait = icon && this.tinted(icon, [1, 1, 1]);
    if (!bg) return null;
    const own = comp.size[0] / (comp.scale || 1),
      shift = comp.offset[0] / (comp.scale || 1);
    const w = portrait ? portrait.width * own : 0,
      h = portrait ? portrait.height * own : 0;
    const dy = (bg.height - h) / 2 - index * shift;
    const halfW = Math.ceil(Math.max(bg.width / 2, w / 2)),
      halfH = Math.ceil(Math.max(bg.height / 2, h / 2 + Math.abs(dy)));
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(halfW * zoom) * 2;
    cv.height = Math.ceil(halfH * zoom) * 2;
    const ctx = cv.getContext('2d');
    ctx.translate(cv.width / 2, cv.height / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-halfW, -halfH);
    // each layer is drawn the engine's way (atlasLayer): straight-alpha filtering lets the dark colour under the
    // art's transparent surround into its edges, which is why the original's stack icons read darker than a plain
    // canvas scale of the same art
    const put = (img, art, tint, x, y, iw, ih) => {
      const t = ctx.getTransform(),
        layer = atlasLayer(art, t.a * x + t.e, t.d * y + t.f, t.a * iw, t.d * ih, tint);
      if (!layer) return drawIcon(ctx, img, 0, 0, img.width, img.height, x, y, iw, ih);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(layer.canvas, layer.x, layer.y);
      ctx.restore();
    };
    put(bg, name, col, halfW - bg.width / 2, halfH - bg.height / 2, bg.width, bg.height);
    if (portrait) put(portrait, icon, null, halfW - w / 2, halfH - h / 2 + dy, w, h);
    cv.foreground = { portrait, shift: dy * zoom, scale: own * zoom };
    const badge = overlay && this.tinted(overlay, [1, 1, 1]);
    if (badge) {
      const bw = badge.width * own,
        bh = badge.height * own;
      put(badge, overlay, null, halfW - bw / 2, halfH - bh / 2 + (bg.height - bh) / 2 - index * shift, bw, bh);
    }
    this.stackPictures.set(key, cv);
    return cv;
  }

  sweepEmptyFleets() {
    const g = this.galaxy;
    if (!g.fleets.some(f => !f.leg && f.planet >= 0 && !f.units.length)) return;
    g.fleets = g.fleets.filter(f => {
      if (f.leg || f.planet < 0 || f.units.length) return true;
      const v = this.fleetViews.get(f);
      if (v) {
        this.scene.remove(v.inst.root);
        this.fleetViews.delete(f);
      }
      return false;
    });
  }
  mergeFleets() {
    const g = this.galaxy,
      keep = [],
      first = new Map();
    for (const f of g.fleets) {
      const id = f.planet >= 0 && !f.leg ? f.planet + '|' + f.owner + '|' + (f.slot ?? 0) : null,
        into = id !== null && first.get(id);
      if (into) {
        into.units.push(...f.units);
        const v = this.fleetViews.get(f);
        if (v) {
          this.scene.remove(v.inst.root);
          this.fleetViews.delete(f);
        }
      } else {
        keep.push(f);
        if (id !== null) first.set(id, f);
      }
    }
    g.fleets = keep;
  }

  // A fleet of `owner` has left planet `from` for planet `to`.
  fleetDeparted(owner, from, to) {
    const seen = this.galaxy.fleets.some(
      fleet => fleet.owner === owner && fleet.leg?.a === from && fleet.leg.b === to && visibleTransit(this.galaxy, fleet, this.me)
    );
    if (seen) this.audio?.play?.('Galactic_Fleet_Hyperspace');
  }

  warnApproaching() {
    const seen = (this.legsSeen ||= new WeakMap()),
      first = !this.legsPrimed;
    this.legsPrimed = true;
    for (const f of this.galaxy.fleets) {
      if (!f.leg) {
        seen.delete(f);
        continue;
      }
      // named by its ends: a player who gets the map from the host gets a new record of the same leg each time
      const leg = f.leg.a + '>' + f.leg.b;
      if (seen.get(f) === leg) continue;
      seen.set(f, leg);
      const p = this.galaxy.planets[f.leg.b];
      if (first || !p || p.owner !== this.me || relation(f.owner, this.me) !== 1 || hidden(f)) continue;
      if (!this.galaxy.fleets.some(x => x.planet === p.index && !x.leg && x.owner === this.me && x.units.length)) continue;
      const now = performance.now();
      if (now - (this.approachWarnedAt ?? -Infinity) < 5000) continue;
      this.approachWarnedAt = now;
      const name = db.t(p.type.str('Text_ID')) || p.name;
      this.galacticLog?.message(String(db.t('TEXT_ENEMY_FLEET_APPROACHING_LOCATION')).replace('##0', name), {
        urgent: true,
        color: [0, 193, 91],
        planet: p.index,
        kind: 'approach'
      });
      this.audio?.play(db.faction(this.me)?.str('SFXEvent_Enemy_Fleet_Approaching_Planet'));
    }
  }

  planetChangedHands(planetIndex, old, now, bonus) {
    const planet = this.galaxy.planets[planetIndex],
      mine = now === this.me,
      name = f => db.t(db.faction(f)?.str('Text_ID')) || f || '';
    const text = String(db.t(mine && bonus ? 'TEXT_PLANET_CHANGED_HANDS_BONUS' : 'TEXT_PLANET_CHANGED_HANDS'));
    const args = [db.t(planet.type.str('Text_ID')) || planet.name, name(old), name(now), bonus];
    this.galacticLog?.message(
      text.replace(/%l?[sd]/g, () => String(args.shift() ?? '')),
      { urgent: false, color: [255, 24, 39], planet: planet.index, kind: 'capture' }
    );
    if (mine && bonus) this.audio?.playAudioEvent('SFXEvent_Planet_Capture_Bonus_Reward');
    const faction = db.faction(this.me);
    if (mine) this.audio?.play(faction?.str('SFXEvent_Planet_Gained_Control'));
    else if (old === this.me && now && db.faction(now)?.bool('Is_Playable')) this.audio?.play(faction?.str('SFXEvent_Planet_Lost_Control'));
  }

  popCapWarning() {
    const now = performance.now();
    if (now - (this.popCheckedAt || 0) < 250) return;
    this.popCheckedAt = now;
    const used = populationUsed(this.galaxy, this.me),
      was = this.popUsed || 0;
    if (was > 0 && was < used && populationCap(this.galaxy, this.me) <= used)
      this.audio?.play(db.faction(this.me)?.str('SFXEvent_Strategic_Pop_Cap_Reached'));
    this.popUsed = used;
  }

  notify(text, faction) {
    if (text) this.galacticLog?.message(String(text), { urgent: true, color: this.factionColor(faction).map(c => Math.round(c * 255)) });
  }

  showPauseShell(on) {
    if (!this.scriptUI) return;
    this.pauseShellOpen = !!on;
    openPauseShell(this.scriptUI, on, () => this.overlayScale());
  }

  galacticBattleChanged() {
    this.mergeFleets();
    const live = new Set(this.galaxy.fleets);
    for (const [f, v] of this.fleetViews)
      if (!live.has(f)) {
        this.scene.remove(v.inst.root);
        this.fleetViews.delete(f);
      }
    for (const f of this.galaxy.fleets) if (!this.fleetViews.has(f)) this.fleetView(f);
    this.hudTimer = 0;
  }

  // `slot` is the orbital slot the hero came back in, null for one on the ground.
  heroRespawned(planetIndex, owner, slot) {
    const fleet =
      slot === null ? null : this.galaxy.fleets.find(f => f.planet === planetIndex && !f.leg && f.owner === owner && (f.slot ?? 0) === slot);
    flashSpawned(this, this.galaxy.planets[planetIndex], fleet || null);
  }

  highlightPlanet(planetIndex, on, id) {
    const p = this.galaxy.planets[planetIndex],
      name = 'planet:' + id;
    if (!on) tutorialFx(this).highlight(name, false);
    else if (this.scene) tutorialFx(this).highlight(name, true, { scene: this.scene, position: { x: p.pos[0], y: p.pos[1], z: p.pos[2] || 0 } });
  }

  scriptMusic(name) {
    playScriptMusic(this, name);
  }

  resumeStrategicMusic() {
    startStrategicMusic(this, true);
  }

  async fleetView(f) {
    if (this.fleetViews.has(f) || this.fleetLoading.has(f)) return;
    this.fleetLoading.add(f);
    try {
      const box = db.type('Galactic_Fleet');
      const override = f.units.map(u => u.type.str('Galactic_Fleet_Override_Model_Name')).find(Boolean);
      const file = override || (box && box.str('Galactic_Model_Name')) || 'w_planet_fleet.alo';
      const fac = db.faction(f.owner),
        col = fac ? this.factionColor(f.owner) : [1, 1, 1];
      const inst = await loadModel(file, { teamColor: new THREE.Color(...col) }).catch(() => null);
      if (!inst || !this.galaxy.fleets.includes(f)) return;
      inst.root.scale.setScalar(box ? box.num('Scale_Factor', 1) : 1);
      this.scene.add(inst.root);
      this.fleetViews.set(f, { inst });
      this.placeFleet(f);
    } finally {
      this.fleetLoading.delete(f);
    }
  }

  placeFleet(f) {
    const v = this.fleetViews.get(f);
    if (!v) return;
    const r = v.inst.root;
    r.visible = visibleTransit(this.galaxy, f, this.me);
    if (f.leg) {
      const [x, y, z] = f.leg.dir;
      r.position.set(...f.pos);
      r.rotation.set(Math.atan2(z, Math.hypot(x, y)), 0, Math.atan2(y, x) - Math.PI / 2, 'ZYX');
      v.orbit = undefined;
    } else if (f.planet >= 0 && v.orbit !== f.planet) {
      const p = this.galaxy.planets[f.planet].pos;
      r.position.set(p[0] + 18, p[1] + 10, p[2]);
      r.rotation.set(0, 0, 90 * DEG, 'ZYX');
      v.orbit = f.planet;
    }
  }

  tinted(name, col) {
    return cachedTint(name, col);
  }

  fleetPoint(planet, slot, scale = this.overlayScale()) {
    const side = (innerWidth / innerHeight >= 1.75 && this.fleetComp.wide) || this.fleetComp.side;
    return this.overlayPoint(planet.pos, slot === 0 ? -side[0] : slot === 2 ? side[0] : 0, slot === 1 ? this.fleetComp.offset[1] : side[1], scale);
  }

  stackSpots(ui = this.overlayScale()) {
    const out = [], g = this.galaxy;
    const { spots: placed } = orbitPanes(g, this.me);
    for (const spot of placed) {
      const point = this.fleetPoint(g.planets[spot.p], spot.displaySlot, ui);
      if (point) out.push({ ...spot, ...point });
    }
    const occupiedByPlanet = new Map();
    if (this.dragReach && this.dragFleet && this.dragGround === undefined && !this.dragFleet.leg && baseSpeed(this.dragFleet) > 0)
      this.dragReach = humanReach(this.galaxy, this.dragFleet);
    if (this.dragReach)
      for (const s of out) {
        let slots = occupiedByPlanet.get(s.p);
        if (!slots) occupiedByPlanet.set(s.p, (slots = new Set()));
        slots.add(s.displaySlot);
      }
    if (this.dragReach)
      for (const p of g.planets) {
        if (p.background || !this.dragReach.has(p.index) || !intelligence(g, p)?.discovered) continue;
        const occupied = occupiedByPlanet.get(p.index) || new Set();
        for (let slot = 0; slot < 3; slot++)
          if (!occupied.has(slot)) {
            const point = this.fleetPoint(p, slot, ui);
            if (point) out.push({ f: null, p: p.index, slot, displaySlot: slot, ...point });
          }
      }
    return out;
  }

  surfaceSpots(ui = this.overlayScale()) {
    const out = [];
    for (const p of this.galaxy.planets) {
      const v = intelligence(this.galaxy, p);
      if (p.background || p.destroyed || !v?.discovered || !p.type.bool('Planet_Surface_Accessible', true)) continue;
      const units = v.groundCount ? p.garrison.filter(u => allied(u.owner, p.owner)) : p.garrison.filter(u => u.owner === this.me);
      const target = this.dragFleet?.planet === p.index && canLand(this.galaxy, this.dragFleet, p.index);
      if (!units.length && !target) continue;
      const point = this.overlayPoint(p.pos, 0, this.groundComp.offset[1], ui);
      if (point) out.push({ p: p.index, units, empty: !units.length, ...point });
    }
    return out;
  }

  pickStack(spots, x, y) {
    const ui = this.overlayScale();
    let best = null,
      distance = Infinity;
    for (const s of spots || []) {
      const ground = !('f' in s),
        comp = ground ? this.groundComp : this.fleetComp,
        rect = iconCanvasRect(comp.textures[0]);
      const hw = ((rect?.w ?? 36) / 2) * comp.scale * ui,
        hh = ((rect?.h ?? 45) / 2) * comp.scale * ui;
      const dx = s.x - x,
        dy = s.y - y,
        d = s.p * 8 + (ground ? 4 : (s.displaySlot ?? s.slot ?? 0));
      if (Math.abs(dx) <= hw && Math.abs(dy) <= hh && d < distance) {
        best = s;
        distance = d;
      }
    }
    return best;
  }

  pickFleet(sx, sy) {
    return this.pickStack(this.lastSpots, sx, sy)?.f || null;
  }

  tutorialInput(name) {
    if (!this.net) return this.story?.generic(name);
    if (this.story?.eventTypes?.get('STORY_GENERIC')?.some(event => !event.singleOnly))
      this.order({ c: 'tutorialInput', name });
  }

  bindInput() {
    const el = this.renderer.domElement;
    // the canvas outlives the galaxy (three keeps the renderer that drew shared textures): its handlers go with the galaxy
    const elListen = (ev, fn, opts) => el.addEventListener(ev, fn, { ...(typeof opts === 'boolean' ? { capture: opts } : opts), signal: this.life.signal });
    const addEventListener = (ev, fn, opts) => this.listen(ev, fn, opts);
    const unlock = () => {
      this.audio?.unlock();
      removeEventListener('pointerdown', unlock, true);
      removeEventListener('keydown', unlock, true);
    };
    addEventListener('pointerdown', unlock, true);
    addEventListener('keydown', unlock, true);
    addEventListener('keydown', e => {
      if (this.over || this.modeSuspended || this.locationUI?.typing) return;
      if (e.code === 'F2') {
        e.preventDefault();
        this.toggleBenchmark();
        return;
      }
      if (this.planetInfo.open) {
        if (e.code === 'Escape') this.planetInfo.close();
        e.preventDefault();
        return;
      }
      if (this.neutralizePopup?.opened) {
        if (e.code === 'Escape') this.neutralizePopup.dismiss();
        e.preventDefault();
        return;
      }
      if (this.storyDialog?.opened) {
        if (e.code === 'Escape') this.storyDialog.close();
        e.preventDefault();
        return;
      }
      if (this.galacticLog?.opened) {
        if (e.code === 'Escape') this.galacticLog.close();
        e.preventDefault();
        return;
      }
      if (this.menus?.open) {
        if (e.code === 'Escape') this.menus.pop();
        e.preventDefault();
        return;
      }
      if (e.code === 'Escape') {
        this.keys.clear();
        this.mouse.in = false;
        this.toggleMenu();
        e.preventDefault();
        return;
      }
      if (this.net && pressed(e, 'INITIATE_CHAT')) {
        e.preventDefault();
        this.openChat();
        return;
      }
      if (this.controlsLocked || this.scriptUI?.modal) {
        e.preventDefault();
        return;
      }
      if (this.locationUI?.handleFindShortcut(e)) return;
      this.keys.add(e.code);
      if (pressed(e, 'DROID_ADVISOR')) {
        e.preventDefault();
        this.galacticLog?.toggle();
      }
      if (pressed(e, 'MISSION_HOLOCRON')) {
        e.preventDefault();
        this.storyButtonFlash?.(false);
        if (this.storyDialog?.opened) this.storyDialog.close();
        else this.storyDialog?.showSummary();
      }
      if (pressed(e, 'TACTICAL_OVERVIEW')) this.zoomOut();
      if (pressed(e, 'CAMERA_HOME')) {
        e.preventDefault();
        this.cameraHome();
      }
      const step = pressed(e, 'NEXT_PLANET') ? 1 : pressed(e, 'PREV_PLANET') ? -1 : 0;
      if (step) {
        e.preventDefault();
        this.cycleOwnPlanet(step);
      }
      if (pressed(e, 'PAUSE') && !e.repeat) {
        e.preventDefault();
        this.setUserPaused(!this.userPaused);
        if (this.net) return;
        this.ui?.refresh?.();
        // story scripts hear the key as a press of the pause button, as long as that button would take a press (Age of
        // Legends tracks its own pause state from these clicks); the key itself works and stays silent as before
        const b = this.ui?.pauseButton;
        if (
          b &&
          !b.classList.contains('dis') &&
          this.scriptUI?.states?.get('B_PLAY_PAUSE')?.enabled !== false &&
          !this.storyButtonsOff?.has('B_PLAY_PAUSE')
        )
          this.story?.clickGUI?.('B_PLAY_PAUSE');
      }
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    this.mouse = { x: innerWidth / 2, y: innerHeight / 2, in: false };
    elListen('pointermove', e => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.mouse.in = true;
      if (this.stackDown && !this.stackMoved && Math.hypot(e.clientX - this.stackDown.x, e.clientY - this.stackDown.y) > 12) {
        this.stackMoved = true;
        if (this.dragFleet) this.tutorialInput('start_fleet_drag');
        else if (this.dragGround !== undefined) this.tutorialInput('start_land_drag');
        if (this.dragFleet) this.mergeDraggedStack();
      }
      if (!this.dragFleet && this.dragGround === undefined) this.tips?.moved();
      const o = this.orbitDrag;
      if (o && e.buttons & o.bit) {
        if (!o.on && !this.dragFleet && this.dragGround === undefined && Math.hypot(e.clientX - o.x0, e.clientY - o.y0) > 5) {
          o.on = true;
          this.drag = null;
        }
        if (o.on) this.orbitBy(e.clientX - o.x, e.clientY - o.y);
        o.x = e.clientX;
        o.y = e.clientY;
      }
      if (this.drag && this.panFree()) {
        // a middle drag moves the camera the way the mouse goes; the right drag holds the map under the cursor
        const d = this.drag.mid ? -1 : 1;
        this.dragPan(d * (e.clientX - this.drag.x), d * (e.clientY - this.drag.y));
        this.drag.x = e.clientX;
        this.drag.y = e.clientY;
      }
    });
    elListen('pointerleave', () => {
      this.mouse.in = false;
    });
    elListen('pointercancel', () => {
      this.drag = this.dragFleet = this.orbitDrag = null;
      this.dragGround = undefined;
      this.dragReach = null;
      this.stackDown = null;
    });
    elListen('contextmenu', e => e.preventDefault());
    // no middle button autoscroll over the galaxy, the middle button drags the camera
    elListen('mousedown', e => e.button === 1 && e.preventDefault());
    elListen('pointerdown', e => {
      if (this.battle || this.controlsLocked || this.scriptUI?.modal) return;
      if (e.button === 0 || e.button === 2) this.tutorialInput('click');
      // The camera turn / tilt drag (Ctrl + middle by default) only takes over once the mouse moves,
      // so a click on its button still does what that button does.
      const orbit = mouseBind(e, 'CAMERA_ORBIT');
      this.orbitDrag = orbit ? { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, bit: orbit, button: e.button, on: false } : null;
      if (orbit) {
        el.setPointerCapture(e.pointerId);
        if (e.button === 1) e.preventDefault();
      }
      // a plain middle drag pans the map
      if (e.button === 1) {
        // A double tap of the middle button puts the camera back to its starting angle, as in the original game.
        if ((this.midTwice ||= new DoubleClick()).hit(e.clientX, e.clientY)) {
          this.orbitDrag = this.drag = null;
          this.view.yaw = 0;
          this.view.pitch = undefined;
          return;
        }
        if (!orbit) {
          this.drag = { x: e.clientX, y: e.clientY, mid: true };
          el.setPointerCapture(e.pointerId);
        }
        return;
      }
      if (e.button === 2) {
        this.drag = { x: e.clientX, y: e.clientY };
        el.setPointerCapture(e.pointerId);
        return;
      }
      if (e.button !== 0 || this.busy) return;
      const ground = this.pickStack(this.lastSurfaceSpots, e.clientX, e.clientY);
      if (ground && !allied(this.galaxy.planets[ground.p].owner, this.me)) this.audio?.play('GUI_Bad_Sound');
      else if (ground) {
        this.dragGround = ground.p;
        this.dragReach = reachableFleetPlanets(this.galaxy, ground.p);
        this.stackDown = { x: e.clientX, y: e.clientY };
        this.stackMoved = false;
        el.setPointerCapture(e.pointerId);
        return;
      }
      const spot = this.pickStack(this.lastSpots, e.clientX, e.clientY);
      const f = spot?.fleets ? spot.fleets.find(x => x.owner === this.me && !x.leg && x.units.length) || spot.f : spot?.f || null;
      if (f && f.owner === this.me && !f.leg && !this.inputBlocked('TUTORIAL_DRAG_FLEET')) {
        this.dragFleet = f;
        this.dragReach = baseSpeed(f) > 0 ? humanReach(this.galaxy, f) : null;
        this.stackDown = { x: e.clientX, y: e.clientY };
        this.stackMoved = false;
        el.setPointerCapture(e.pointerId);
        return;
      }
      if (!this.planetSelectionLocked && !this.inputBlocked('TUTORIAL_CLICK_PLANET')) this.select(this.pick(e.clientX, e.clientY));
    });
    elListen('pointerup', e => {
      if (e.button === 2 || e.button === 1) this.drag = null;
      if (this.orbitDrag && e.button === this.orbitDrag.button) {
        const was = this.orbitDrag.on;
        this.orbitDrag = null;
        if (was) {
          this.stackDown = null;
          return;
        }
      }
      if (e.button === 0 && !this.dragFleet && this.dragGround === undefined && !this.controlsLocked) {
        const icon = this.pickCorruptionIcon(e.clientX, e.clientY),
          planet = icon && this.galaxy.planets[icon.p];
        if (planet && icon.type === -1) {
          this.stackDown = null;
          this.openCorruptionDialog({ actor: null, planet, choices: choicesOf(planet.type), info: true });
          return;
        }
      }
      if (e.button === 0 && this.dragGround !== undefined) {
        const p = this.dragGround,
          target = !this.radar?.contains(e.clientX, e.clientY) && this.pickStack(this.lastSpots, e.clientX, e.clientY);
        this.dragGround = undefined;
        this.dragReach = null;
        const click = !!this.stackDown && !this.stackMoved && Math.hypot(e.clientX - this.stackDown.x, e.clientY - this.stackDown.y) <= 12;
        this.stackDown = null;
        const surfaceTo = !target && !this.radar?.contains(e.clientX, e.clientY) && this.pickStack(this.lastSurfaceSpots, e.clientX, e.clientY);
        const combine = this.fleetCombine !== false;
        if (click && !this.inputBlocked('TUTORIAL_CLICK_PLANET')) this.select(p);
        else if (surfaceTo && surfaceTo.p !== p) {
          if (this.net) this.order({ ...orders.embark(this.galaxy, p, { fresh: true, to: surfaceTo.p }), landOn: true });
          else {
            this.groundVoice(p);
            const f = embarkGround(this.galaxy, p, this.me, { fresh: true });
            if (f) {
              this.fleetView(f);
              if (this.moveFleet(f, surfaceTo.p)) f.landOn = surfaceTo.p;
            }
          }
        } else if (target && target.p === p && !combine) this.audio?.play('GUI_Bad_Sound');
        else if (this.net) {
          if (target && (!target.f || target.f.owner === this.me))
            this.order(
              target.p === p
                ? orders.embark(this.galaxy, p, { fleet: target.f, slot: target.slot })
                : orders.embark(this.galaxy, p, { fresh: true, slot: target.slot, to: target.p })
            );
        } else if (target && (!target.f || target.f.owner === this.me)) {
          this.groundVoice(p);
          if (target.p === p) {
            this.story?.generic('drag_land_to_space');
            this.embark(p, { fleet: target.f, slot: target.slot });
            this.story?.generic('land_to_space');
          } else {
            const f = embarkGround(this.galaxy, p, this.me, { fresh: true, slot: target.slot });
            if (f) {
              this.fleetView(f);
              this.moveFleet(f, target.p, target.slot);
            }
          }
        }
        return;
      }
      if (e.button === 0 && this.dragFleet) {
        const overRadar = this.radar?.contains(e.clientX, e.clientY);
        const f = this.dragFleet,
          to = overRadar ? this.radar.pick(e.clientX, e.clientY) : -1;
        const orbit = !overRadar && this.pickStack(this.lastSpots, e.clientX, e.clientY);
        const surface = this.pickStack(this.lastSurfaceSpots, e.clientX, e.clientY),
          special = !overRadar && this.pickSpecial(e.clientX, e.clientY);
        this.dragFleet = null;
        this.dragReach = null;
        const click = !!this.stackDown && !this.stackMoved && Math.hypot(e.clientX - this.stackDown.x, e.clientY - this.stackDown.y) <= 12;
        this.stackDown = null;
        const combine = this.fleetCombine !== false,
          ownSurface = !overRadar && surface && f.planet === surface.p && allied(this.galaxy.planets[surface.p].owner, f.owner),
          sameOrbit = !overRadar && orbit && f.planet === orbit.p && !!orbit.f && orbit.f !== f;
        if (click && !this.inputBlocked('TUTORIAL_CLICK_PLANET')) this.select(f.planet);
        else if (!combine && !special && (ownSurface || sameOrbit)) this.audio?.play('GUI_Bad_Sound');
        else if (this.net) {
          const g = this.galaxy;
          if (special)
            this.order(
              special.raid
                ? f.planet === special.p
                  ? orders.land(g, f, special.p, null, true)
                  : orders.move(g, f, special.p, null, { raid: true })
                : f.planet === special.p
                  ? orders.slot(g, special.record, special.p)
                  : orders.move(g, f, special.p, null, { ability: special.record })
            );
          else if (!overRadar && surface)
            this.order(
              f.planet === surface.p ? orders.land(g, f, surface.p) : orders.move(g, f, surface.p, null, { raid: this.surfaceRaid(f, surface.p) })
            );
          else if (orbit)
            this.order(f.planet === orbit.p ? orders.transfer(g, f, orbit.slot, null, orbit.f) : orders.move(g, f, orbit.p, orbit.slot));
          else if (to >= 0) this.order(orders.move(g, f, to));
        } else if (special) {
          if (special.raid) {
            if (f.planet === special.p) this.land(f, special.p, { raid: true });
            else if (this.moveFleet(f, special.p)) f.raid = special.p;
          } else this.dropHeroOnSlot(f, special);
        } else if (!overRadar && surface) {
          if (f.planet === surface.p) this.land(f, surface.p);
          else if (this.moveFleet(f, surface.p) && this.surfaceRaid(f, surface.p)) f.raid = surface.p;
        } else if (orbit) {
          if (f.planet === orbit.p) {
            if (transferFleetUnits(this.galaxy, f, this.me, orbit.slot, null, orbit.f)) this.galacticBattleChanged();
          } else this.moveFleet(f, orbit.p, orbit.slot);
        } else if (to >= 0) this.moveFleet(f, to);
      }
    });
    elListen('dblclick', e => {
      if (this.controlsLocked || this.scriptUI?.modal) return;
      const i = this.pick(e.clientX, e.clientY);
      if (i >= 0) this.zoomIn(i);
    });
    elListen('wheel', e => this.mapWheel(e), { passive: false });
  }

  // The galaxy camera's wheel: the canvas calls it, and so do overlays over it (the planet view's unit slots),
  // so a notch over a unit still zooms.
  mapWheel(e) {
    e.preventDefault();
    if (this.controlsLocked || this.scriptUI?.modal || this.inputBlocked('TUTORIAL_ZOOM')) return;
    if (this.dragFleet || this.drag) return;
    // One scroll gesture (notches with no pause of a quarter second) crosses at most one level: galaxy, planet, base layout.
    // A fast wheel or a trackpad swipe sends dozens of events, so without this the swipe that entered a planet
    // went on straight into the base layout, which on mods with a plain backdrop looks like a loading screen.
    const now = performance.now(),
      gesture = (this.wheelGesture = now - (this.wheelLast ?? -Infinity) > 250 ? (this.wheelGesture ?? 0) + 1 : this.wheelGesture);
    this.wheelLast = now;
    const step = () => this.wheelStepped !== gesture,
      stepped = () => (this.wheelStepped = gesture);
    const v = this.view,
      out = v.zoom === 0 && v.dir === 0,
      zoomed = v.zoom === 1 && v.dir === 0;
    if (!out && !zoomed) {
      if (e.deltaY < 0 && v.dir < 0 && v.planet >= 0) this.zoomIn(v.planet);
      else if (e.deltaY > 0 && v.dir > 0) this.zoomOut();
      return;
    }
    if (e.deltaY < 0) {
      if (zoomed) {
        if (step() && !this.baseLayout?.open) {
          stepped();
          this.openBaseLayout();
        }
        return;
      }
      // Use the wheel position even when the pointer moved since the last frame.
      const planet = this.pick(e.clientX, e.clientY);
      if (planet < 0) {
        if (this.zoomMap(-1)) this.anchorZoom(e.clientX, e.clientY);
      } else if (step()) {
        stepped();
        this.zoomIn(planet);
      }
    } else if (zoomed) {
      if (step()) {
        stepped();
        this.zoomOut();
      }
    } else if (out && this.zoomMap(1)) this.anchorZoom(e.clientX, e.clientY);
  }

  pick(sx, sy) {
    const label = this.view.zoom === 0 && (this.nameHits || []).find(n => sx >= n.x && sx <= n.x + n.w && sy >= n.y && sy <= n.y + n.h);
    if (label && this.galaxy.planets[label.i]?.selectable && !this.galaxy.planets[label.i].background) return label.i;
    const ray = _pickRay;
    ray.setFromCamera(_pickAt.set((sx / innerWidth) * 2 - 1, -(sy / innerHeight) * 2 + 1), this.camera);
    let best = -1,
      bestD = Infinity;
    const c = _pickC,
      hit = _pickHit;
    this.galaxy.planets.forEach((p, i) => {
      if (p.background || !p.selectable) return;
      const r = p.type.num('Mouse_Collide_Override_Sphere_Radius', 0) || p.type.num('Scale_Factor', 1) * PLANET_RADIUS;
      c.set(...p.pos);
      if (ray.ray.intersectSphere(_pickBall.set(c, r), hit)) {
        const d = hit.distanceTo(ray.ray.origin);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    });
    return best;
  }

  lightLoop() {
    const m = this.movies;
    if (!m || m.noLight) return;
    const log = this.galacticLog,
      enc = log?.encyclopedia,
      tip = enc && !enc.root.hidden ? (this.tips?.popup && enc.shown === this.tips.key ? this.tips.alpha : 1) : 0,
      help = log?.showing ? log.helpAlpha : 0,
      want = tip > 0 || !!log?.showing,
      mine = m.active && m.canvas.dataset.movie === 'Light_Loop';
    if (want && !m.active && !m.loading) {
      const playback = m.play('Light_Loop', true),
        generation = m.generation;
      playback.then(started => {
        if (!started && generation === m.generation) m.noLight = true;
      });
    } else if (!want && mine) m.stop();
    if (mine) m.canvas.style.opacity = String(Math.trunc(Math.max(tip, help) * 255) / 255);
  }

  leaderPlanet() {
    if (this.leaderAt >= 0) return this.leaderAt;
    const up = x => String(x || '').toUpperCase(),
      leader = up(db.faction(this.me)?.str('Faction_Leader'));
    if (!leader) return -1;
    const is = r => r && [r.type, r.carries].some(t => t && (up(t.name) === leader || t.list('Company_Units').some(n => up(n) === leader)));
    const g = this.galaxy;
    for (const p of g.planets)
      if (['garrison', 'groundStructures', 'orbitalStructures'].some(l => (p[l] || []).some(is))) return (this.leaderAt = p.index);
    for (const f of g.fleets) if (f.planet >= 0 && f.units.some(is)) return (this.leaderAt = f.planet);
    return -1;
  }

  // the search box and the location log: bring a planet into view and select it, as clicking it would. This is the
  // local player's view only; in multiplayer the selection goes out the way a click on the planet does.
  focusPlanet(i) {
    const p = this.galaxy.planets[i],
      v = this.view;
    if (!p || p.background || this.over || this.battle || this.controlsLocked || this.scriptUI?.modal || this.storyMovie?.active) return false;
    if (this.baseLayout?.open) return false;
    if (v.zoom > 0 || v.dir > 0) {
      this.zoomIn(i);
      return true;
    }
    v.x = p.pos[0];
    v.y = p.pos[1];
    v.z = this.cam.plane;
    this.select(i);
    return true;
  }

  // next / previous own planet: the selection moves on through the planets the player holds, in galaxy order, and
  // the view goes there; zoomed in on a planet it moves the zoom along
  cycleOwnPlanet(step) {
    const ps = this.galaxy.planets.filter(p => !p.background && p.owner === this.me);
    if (!ps.length) return false;
    const at = ps.findIndex(p => p.index === this.selected),
      next = at < 0 ? (step > 0 ? 0 : ps.length - 1) : (at + step + ps.length) % ps.length;
    return this.focusPlanet(ps[next].index);
  }

  cameraHome() {
    if (this.view.zoom || this.view.planet >= 0) return;
    const i = this.leaderPlanet(),
      p = this.galaxy.planets[i];
    if (!p) return;
    this.view.x = p.pos[0];
    this.view.y = p.pos[1];
    this.view.z = this.cam.plane;
    this.select(i);
  }

  inputBlocked(kind) {
    return !!this.blockedEvents && (this.blockedEvents.has(kind) || this.blockedEvents.has('TUTORIAL_ALL'));
  }
  select(i) {
    if (i >= 0 && this.galaxy.planets[i] && !this.scriptUI?.modal) {
      if (i !== this.selected) this.audio?.play('Planet_Dialog_Appears');
      if (this.net) this.order({ c: 'select', p: i });
      else this.story?.signal('STORY_SELECT_PLANET', this.galaxy.planets[i].type.name);
    }
    this.selected = i;
    this.ui?.refresh();
    this.overview?.refresh();
    const m = this.marker;
    if (!m) return;
    m.root.visible = i >= 0;
    if (i >= 0) m.root.position.set(...this.galaxy.planets[i].pos);
    this.tintMarker();
  }

  orientMarker() {
    const m = this.marker,
      p = this.galaxy.planets[this.selected];
    if (!m || !p) return;
    const f = (this.markerF ||= new THREE.Vector3()).copy(this.camera.position).sub(m.root.position).normalize();
    const r = (this.markerR ||= new THREE.Vector3()).set(-f.y, f.x, 0);
    if (r.lengthSq() < 1e-12) return;
    r.normalize();
    const u = (this.markerU ||= new THREE.Vector3()).crossVectors(f, r).normalize();
    m.root.quaternion.setFromRotationMatrix((this.markerBasis ||= new THREE.Matrix4()).makeBasis(r, u, f));
  }

  tintMarker() {
    const m = this.marker,
      p = this.galaxy.planets[this.selected];
    if (!m || !p) {
      this.markerKey = null;
      return;
    }
    const owner = intelligence(this.galaxy, p)?.discovered ? displayOwner(this.galaxy, p) : 'Neutral';
    const col = this.factionColor(owner),
      key = this.selected + '|' + col.join(',');
    if (key === this.markerKey) return;
    if (this.markerIdle && String(this.markerKey).split('|')[0] !== String(this.selected)) this.markerIdle.time = 0;
    this.markerKey = key;
    m.root.traverse(o => {
      if (o.isMesh) tintMaterial(o.material, col);
    });
  }

  checkConflict(f, p) {
    if (f.planet === p) this.battles.arrive(f, p);
  }

  fireArrival(fleet, p) {
    for (const u of [...fleet.units]) {
      if (u.pendingAbility !== p) continue;
      const by = u.pendingAbilityBy;
      delete u.pendingAbility;
      delete u.pendingAbilityBy;
      if (this.busy || this.over || !this.isHuman(fleet.owner) || blocks(this.galaxy, p, fleet.owner, fleet)) continue;
      // the player who sent the hero gets its panel
      this.panelPid = by;
      let fired;
      try {
        fired = this.asFaction(fleet.owner, () => activateSlot(this, u, this.galaxy.planets[p], fleet.owner));
      } finally {
        this.panelPid = undefined;
      }
      if (fired) {
        this.galacticBattleChanged();
        this.ui?.refresh();
      }
    }
  }

  pickCorruptionIcon(x, y) {
    return (this.corruptionIcons || []).find(i => Math.abs(i.x - x) <= i.w / 2 && Math.abs(i.y - y) <= i.h / 2) || null;
  }

  corruptionTip() {
    const encyclopedia = this.galacticLog?.encyclopedia;
    if (!encyclopedia) return;
    const tips = (this.tips ||= new TooltipGate(this, encyclopedia));
    tips.update();
    const hero = this.heroTip;
    if (hero) {
      tips.hover({ id: 'hero:' + hero.id, key: 'hero:' + hero.type.name, show: () => encyclopedia.showType(hero.type, false) });
      return;
    }
    const build = this.buildTip,
      b = build?.b;
    if (b && b._type && b.style.display !== 'none') {
      const type = b._type,
        price = b._price;
      tips.hover({
        id: 'build:' + build.slot,
        key: 'build:' + type.name + ':' + price,
        show: () => {
          encyclopedia.showType(type, false, price);
          if (b._status) encyclopedia.linked(db.t(b._status), build.x, build.y);
        }
      });
      if (tips.popup) encyclopedia.moveLinked(build.x, build.y);
      return;
    }
    const view = this.overviewTip,
      shown = view?.slot.record;
    if (shown && !view.slot.el.hidden && this.overview && !this.overview.root.hidden) {
      const type = shown.carries || shown.type,
        about = describeUnits(this.galaxy, shown, this.shipRules?.ranks?.levels);
      tips.hover({ id: 'overview:' + view.slot.name, key: ['overview:' + type.name, ...about].join('\n'), show: () => encyclopedia.showType(type, false, undefined, about) });
      return;
    }
    const idle = this.mouse.in !== false && !this.dragFleet && this.dragGround === undefined,
      at = idle ? this.pickCorruptionIcon(this.mouse.x, this.mouse.y) : null,
      feature = idle && !at && !this.radar?.contains(this.mouse.x, this.mouse.y) ? this.pickFeatureIcon(this.mouse.x, this.mouse.y) : null;
    if (feature) {
      const type = this.galaxy.planets[feature.p].type,
        style = feature.style;
      tips.hover({
        id: 'feature:' + feature.p + ':' + style.tag,
        key: 'feature:' + feature.p + ':' + style.tag,
        show: () => encyclopedia.showInfo(feature.icon, db.t(type.str(style.title).trim()), db.t(type.list(style.body)[0] || ''))
      });
      return;
    }
    const free = idle && !at && !this.radar?.contains(this.mouse.x, this.mouse.y),
      orbit = free ? this.pickStack(this.lastSpots, this.mouse.x, this.mouse.y) : null,
      ground = free && !orbit?.f ? this.pickStack(this.lastSurfaceSpots, this.mouse.x, this.mouse.y) : null,
      stack = orbit?.f ? orbit : ground && !ground.empty ? ground : null,
      fleet = stack ? this.fleetTip(stack) : null;
    if (at) {
      const C = db.constants,
        split = n =>
          C.str(n)
            .split(/[\s,]+/)
            .filter(Boolean),
        marks = split('Corruption_Mission_Requirement_Icon_Name');
      tips.hover({
        id: 'mark:' + at.p + ':' + at.type,
        key: 'mark:' + at.p + ':' + at.type,
        show: () => {
          if (at.type === -1) {
            encyclopedia.showInfo(marks[9] || '', db.t('TEXT_CORRUPTION_ENCYCLOPEDIA_TITLE'), '');
            encyclopedia.linked(db.t('TEXT_TOOLTIP_CLICK_FOR_INFO'), this.mouse.x, this.mouse.y);
          } else
            encyclopedia.showInfo(
              marks[at.type] || '',
              db.t(split('Corruption_Planet_Icon_Encyclopedia_Name')[at.type]),
              db.t(split('Corruption_Planet_Icon_Encyclopedia_Desc')[at.type])
            );
        }
      });
      if (at.type === -1 && tips.popup) encyclopedia.moveLinked(this.mouse.x, this.mouse.y);
    } else if (fleet)
      tips.hover({
        id: stack.f ? 'fleet:' + stack.p + ':' + stack.displaySlot + ':' + stack.f.owner : 'army:' + stack.p,
        key: 'fleet:' + fleet.key,
        show: () => {
          encyclopedia.showFleet(fleet);
          this.tutorialInput(stack.f ? 'fleet_tooltip' : 'land_tooltip');
        }
      });
    else {
      const planet =
        idle &&
        !orbit &&
        !ground &&
        this.hover >= 0 &&
        !this.radar?.contains(this.mouse.x, this.mouse.y) &&
        !this.overview?.covers(this.mouse.x, this.mouse.y)
          ? this.planetTip(this.hover)
          : null;
      tips.hover(
        planet ? { id: 'planet:' + planet.key, key: 'planet:' + planet.state, show: () => encyclopedia.showPlanet(planet) } : null
      );
    }
  }

  updatePointer() {
    const dragging = !!this.dragFleet || this.dragGround !== undefined,
      x = this.mouse.x,
      y = this.mouse.y;
    let grab = false;
    if (!dragging && this.mouse.in !== false && !this.battle && !this.controlsLocked && !this.radar?.contains(x, y)) {
      const spot = this.pickStack(this.lastSpots, x, y),
        fleets = spot?.fleets || (spot?.f ? [spot.f] : []);
      grab = fleets.some(f => f.owner === this.me && !f.leg && f.units.length);
      if (!grab && !spot?.f) {
        const ground = this.pickStack(this.lastSurfaceSpots, x, y);
        grab = !!ground && this.galaxy.planets[ground.p].garrison.some(u => u.owner === this.me);
      }
    }
    (this.pointers ||= new Pointers(this.renderer.domElement)).set(
      this.drag?.mid ? 'POINTER_MAP_SCROLLING_MODE' : dragging ? 'POINTER_GRABBING' : grab ? 'POINTER_CAN_GRAB' : null
    );
  }

  refreshZoomedInfo() {
    const panel = this.galacticLog?.zoomed,
      button = this.overview?.infoButton;
    if (!panel) return;
    const tutorial = this.galaxy.players.find(p => p.faction === this.me)?.tutorial,
      i = this.view.planet,
      open =
        !!button &&
        !button.hidden &&
        !this.overview.root.hidden &&
        this.view.zoom === 1 &&
        !this.battle &&
        !tutorial &&
        !document.body.classList.contains('commandbar-hidden');
    const data = open && i >= 0 ? this.planetTip(i) : null;
    if (!data) {
      if (panel.shown) panel.hide();
      return;
    }
    panel.anchorFn = () => {
      const r = button.getBoundingClientRect(),
        k = this.overlayScale(),
        back = panel.component('ENCYCLOPEDIA_BACK'),
        size = parseFloat(back?.val('Size')) || 262,
        shift = parseFloat(back?.val('Default_Offset')) || 0,
        x = (r.left + r.width / 2) / k;
      return [Math.min(x, innerWidth / k - size - shift - 12 / k), (innerHeight - (r.top + r.height / 2)) / k];
    };
    if (panel.shown !== 'planet:' + data.state) panel.showPlanet(data);
  }

  planetTip(i) {
    const g = this.galaxy,
      p = g.planets[i],
      v = p && !p.background && intelligence(g, p);
    if (!v?.discovered) return null;
    const C = db.constants,
      owner = displayOwner(g, p),
      type = p.currentCorruption ?? -1,
      corruptSide = C.str('Corrupt_Side_Name');
    const corrupted = type >= 0 && !db.faction(p.owner)?.bool('Benefits_From_Corruption');
    const corruption = corrupted
      ? {
          text:
            db.t(
              C.str('Corruption_Planet_Icon_Encyclopedia_Name')
                .split(/[\s,]+/)
                .filter(Boolean)[type]
            ) || db.t('TEXT_ENCYCLOPEDIA_PLANET_CORRUPTED'),
          color: this.factionColor(corruptSide)
        }
      : null;
    const space = [v.spaceLevel ? p.spaceLevel || 0 : 0, Math.min(5, planetMaxStarbase(p))];
    const land = [v.groundLevel ? p.groundStructures.length : 0, Math.min(9, planetMaxGroundSlots(p))];
    const data = {
      key: i,
      type: p.type,
      name: this.planetViews[i]?.name || db.t(p.type.str('Text_ID')) || p.name,
      color: this.factionColor(owner),
      corruption,
      destroyed: !!p.destroyed,
      space,
      land
    };
    const marks = this.galacticLog?.encyclopedia?.comps?.get('G_PLANET_FLEET')?.val('Icon_Alternate_Texture_Name').trim().split(/\s+/).filter(Boolean) || [],
      side = n => String(C.str(n) || '').toUpperCase(),
      held = String(p.owner || '').toUpperCase();
    data.emblem = marks[held === side('Good_Side_Name') ? 0 : held === side('Evil_Side_Name') ? 1 : 2] || '';
    data.state = [i, owner, type, data.destroyed, space, land, data.emblem].join('|');
    return data;
  }

  fleetTip(spot) {
    const g = this.galaxy,
      planet = g.planets[spot.p],
      v = intelligence(g, planet),
      friendly = f => relation(this.me, f.owner) === 0,
      army = !spot.f,
      lead = army ? { owner: planet.owner, units: spot.units } : spot.f;
    const here = army ? [lead] : g.fleets.filter(f => f.planet === spot.p && !f.leg && f.units.length);
    const hostile = !friendly(lead),
      listed = army ? here : hostile ? here.filter(f => !friendly(f)) : here.filter(f => friendly(f) && (f.slot ?? 0) === (lead.slot ?? 0));
    const stealthy = f => f.units.every(u => strategicStealth(u, f.owner)),
      nodes = new Map();
    let reveal = !hostile,
      countOnly = false;
    for (const f of listed) {
      if (hostile) {
        if (stealthy(f)) continue;
        if (army ? v?.groundContents : v?.fleetContents) reveal = true;
        else if (army ? v?.groundCount : v?.fleetOverlay) countOnly = true;
        else continue;
      }
      for (const u of f.units) {
        const type = u.carries || u.type;
        let n = nodes.get(type);
        if (!n) nodes.set(type, (n = { type, count: 0, unit: u, fleet: f }));
        n.count++;
      }
    }
    if (!nodes.size) return null;
    const list = [...nodes.values()].sort((a, b) => typeRank(a.type) - typeRank(b.type));
    const first = list[0],
      faction = key => String(key || '').toUpperCase(),
      owner = faction(first.fleet.owner),
      C = db.constants;
    const titleKey =
      (owner === faction(C.str('Good_Side_Name'))
        ? 'TEXT_GOOD_'
        : owner === faction(C.str('Evil_Side_Name'))
          ? 'TEXT_EVIL_'
          : owner === faction(C.str('Corrupt_Side_Name'))
            ? 'TEXT_CORRUPT_'
            : 'TEXT_PIRATE_') + (army ? 'LAND_GARRISON' : 'SPACE_FLEET');
    const stealth = listed.every(stealthy),
      raid = !army && listed.every(f => isRaidForce(f));
    const strongest =
      countOnly && !reveal && v && v.mask & VIS.MOST_POWERFUL
        ? list.reduce((b, n) => (!b || n.type.num('Damage', 0) > b.type.num('Damage', 0) ? n : b), null)
        : null;
    const known = n =>
      reveal ||
      n === strongest ||
      n.type.list('CategoryMask').some(m => /^super$/i.test(m)) ||
      unitVisible(g, n.unit, this.me, planet, { ground: army, owner: n.fleet.owner });
    const cells = list.map(n => ({
      icon: known(n) ? n.type.str('Icon_Name') || 'i_button_temporary.tga' : 'i_button_unknown.tga',
      label: n.count >= 2 ? 'x' + n.count : '',
      badge: known(n) && strategicStealth(n.unit, n.fleet.owner)
    }));
    // built at the size the info panel shows it on screen, like the stacks beside the planets
    const zoom = this.overlayScale() * Math.min(devicePixelRatio || 1, 2),
      shown = spot.units || spot.f.units,
      picture = this.stackPicture(shown, lead.owner, army ? this.groundComp : this.fleetComp, false, shown.length, null, null, zoom);
    if (!picture) return null;
    const pop = list.reduce((s, n) => s + n.type.num('Population_Value', 0) * n.count, 0),
      body = raid
        ? db.t('TEXT_RAID_FLEET') + (stealth ? ', ' + db.t('TEXT_STEALTH_FLEET') : '')
        : stealth
          ? db.t('TEXT_STEALTH_FLEET')
          : '';
    const key = [
      spot.p,
      army ? 'army' : spot.displaySlot,
      owner,
      pop,
      stealth,
      raid,
      reveal,
      countOnly,
      cells.map(c => c.icon + c.label + c.badge).join(',')
    ].join('|');
    return { key, picture, zoom: Math.round(zoom * 100) / 100 || 1, title: db.t(titleKey), pop, stealth, raid, body, cells };
  }

  pickSpecial(x, y) {
    const ui = this.overlayScale(),
      rect = iconCanvasRect(this.specialComp.textures[0]);
    const hw = ((rect?.w ?? 36) / 2) * this.specialComp.scale * ui,
      hh = ((rect?.h ?? 45) / 2) * this.specialComp.scale * ui;
    return (this.lastSpecialSpots || []).find(s => Math.abs(s.x - x) <= hw && Math.abs(s.y - y) <= hh) || null;
  }

  mergeDraggedStack() {
    const f = this.dragFleet,
      planet = this.galaxy.planets[f.planet];
    // a pointer drag runs on one machine only: in a network game it must not reshape the shared fleet list
    if (!planet || f.leg || this.fleetCombine === false || this.net) return;
    const slot = f.slot ?? 0,
      own = this.galaxy.fleets.filter(x => x.owner === this.me && x.planet === f.planet && !x.leg && x.units.length),
      group =
        slot === 0
          ? own.filter(x => (x.slot ?? 0) === 0)
          : slot === 2 && planet.owner !== this.me
            ? own.filter(x => [0, 2].includes(x.slot ?? 0))
            : [];
    if (group.length < 2) return;
    const target = (slot === 2 && group.find(x => x.slot === 2)) || group[0];
    for (const o of group) {
      if (o === target) continue;
      target.units.push(...o.units);
      o.units = [];
    }
    this.galaxy.fleets = this.galaxy.fleets.filter(x => x.units.length || x.leg);
    this.dragFleet = target;
    this.galacticBattleChanged();
    this.story?.generic('merge_fleets');
  }

  specialSpots(ui) {
    const f = this.dragFleet,
      out = [];
    if (!f || f.owner !== this.me) return out;
    const record = f.units[0] || null;
    const hero = record && isHero(record);
    for (const p of this.galaxy.planets) {
      if (p.background || !(p.index === f.planet || this.dragReach?.has(p.index)) || !intelligence(this.galaxy, p)?.discovered) continue;
      const raid = raidCapable(this.galaxy, f, p.index);
      let slot = raid ? RAID_SLOT() : null;
      if (!slot && this.forcedSlots)
        for (const [kind, at] of Object.entries(this.forcedSlots))
          if (at === p.index) {
            slot =
              kind === 'raid'
                ? RAID_SLOT()
                : SLOTS.find(s => s.code === { steal: 1, smuggle: 5, blackmarket: 9, sabotage: 2, corrupt: 7 }[kind]) || null;
            if (slot) break;
          }
      let slotRecord = record;
      if (!slot) {
        const destroyer = this.planetDestroyerSlot(f, p);
        if (destroyer) ({ slot, record: slotRecord } = destroyer);
      }
      if (!slot && hero && f.units.length === 1) slot = slotFor(this, record, p, f.owner);
      if (!slot) continue;
      const point = this.overlayPoint(p.pos, this.specialComp.offset[0], 0, ui);
      if (point) out.push({ p: p.index, slot, record: raid ? null : slotRecord, raid, ...point });
    }
    return out;
  }

  // The destroy-planet slot is offered for any fleet that carries a planet destroyer, whatever else it holds.
  planetDestroyerSlot(fleet, planet) {
    for (const record of fleet.units) {
      if (!hasPlanetDestruction(record.carries || record.type)) continue;
      const slot = slotFor(this, record, planet, fleet.owner);
      if (slot?.code === 6) return { slot, record };
    }
    return null;
  }

  get busy() {
    return !!(this.battle || this.pendingBattle?.busy);
  }

  isHuman(faction) {
    return this.galaxy ? isHumanFaction(this.galaxy, faction) : String(faction || '').toUpperCase() === String(this.me || '').toUpperCase();
  }
  playable(humans) {
    if (humans.length >= 2) return true;
    if (!humans.length) return false;
    if (this.setup.singlePlayerCampaign) return true;
    // one human side against the AI is fought too; the other players watch
    const k = x => String(x || '').toUpperCase();
    return humans.some(f => (this.setup.players || []).some(p => p.human && !p.left && k(p.faction) === k(f)));
  }
  humanFor(faction) {
    const g = this.galaxy,
      humans = g?.humans;
    if (!humans || humans.length < 2) return this.me;
    const players = g.players.filter(p => humans.includes(String(p.faction).toUpperCase()));
    return (players.find(p => relation(faction, p.faction) === 1) || players[0])?.faction || this.me;
  }
  storyLocal(plotOwner) {
    if (!this.net && !this.setup.net) return this.me || this.galaxy?.active;
    if (plotOwner && this.isHuman(plotOwner)) return plotOwner;
    return this.setup.players?.find(p => p.human && this.isHuman(p.faction))?.faction || this.me;
  }
  storyAudience(owner) {
    return !this.setup.net || String(this.storyLocal(owner) || '').toUpperCase() === String(this.me || '').toUpperCase();
  }
  playerName(faction) {
    const ps = (this.setup.players || []).filter(
      q => q.human && !q.left && String(q.faction).toUpperCase() === String(faction).toUpperCase()
    );
    return ps.length ? ps.map(p => p.name || 'Player').join(' & ') : db.t(db.faction(faction)?.str('Text_ID')) || faction;
  }
  get speeds() {
    return STRATEGIC_FRAMES.map(f => f / 30);
  }
  get anyoneSetsSpeed() {
    return true;
  }
  speedChanged(player, pid) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    (this.speedChanges ||= []).push(now);
    if (this.setup.net) this.setup.net.sessionSpeed = this.speed;
    this.message(`${player?.name ? `${player.name}: ` : ''}${db.t('TEXT_GAME_SPEED_CHANGED') || ownText('Game speed changed')}`);
    if (pid !== this.localPid) this.audio?.play('GUI_Common_Chat_Receive');
  }
  speedLocked() {
    if (!this.net) return false;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.speedChanges = (this.speedChanges || []).filter(t => now - t < 45000);
    return this.speedChanges.length > 1;
  }

  multiplayerGalaxy(g) {
    const key = x => String(x || '').toUpperCase(),
      slots = this.setup.players || [],
      humans = slots.filter(p => p.human),
      opt = this.setup.options || {},
      restore = this.setup.restore;
    // A loaded game keeps every side of the saved galaxy, and a side its humans played that nobody plays now goes to
    // the computer. Read before g.humans is set from the seats below.
    const savedSides = new Set((restore?.players || []).map(p => key(p.faction))),
      savedHumans = new Set(restore ? g.humans || [] : []);
    g.humans = [...new Set(humans.map(p => key(db.faction(p.faction)?.name || p.faction)))];
    const chosen = new Set(slots.map(p => key(db.faction(p.faction)?.name || p.faction)));
    const neutral = [...db.factions.values()].find(f => f.bool('Is_Neutral'))?.name || null;
    // Lobby option "Every faction plays": a playable faction nobody took stays in as a computer player, as in a
    // single-player conquest, instead of leaving the galaxy (Create_Player_In_Multiplayer_Games is not asked). It plays
    // its Basic_AI, as a computer slot does, so a faction with none has nothing to run it and keeps the old rule.
    const everyFaction = !!opt.everyFaction && !this.setup.singlePlayerCampaign,
      unseated = f => {
        const t = db.faction(f);
        return !!t && !chosen.has(key(t.name)) && t.bool('Is_Playable') && !t.bool('Is_Neutral') && !!t.str('Basic_AI');
      },
      fill = { human: false, difficulty: slots.find(s => !s.human && s.difficulty)?.difficulty || 'medium' };
    const absent = f => {
      const t = db.faction(f);
      if (everyFaction && unseated(f)) return false;
      if (savedSides.has(key(t?.name || f))) return false;
      return !!t && !chosen.has(key(t.name)) && !t.bool('Create_Player_In_Multiplayer_Games', !t.bool('Is_Playable'));
    };
    const gone = new Set(this.setup.singlePlayerCampaign ? [] : g.players.filter(p => absent(p.faction)).map(p => key(p.faction)));
    if (gone.size) {
      const theirs = u => gone.has(key(u.owner));
      g.players = g.players.filter(p => !gone.has(key(p.faction)));
      g.fleets = g.fleets.filter(f => !gone.has(key(f.owner)));
      for (const p of g.planets) {
        p.garrison = p.garrison.filter(u => !theirs(u));
        p.groundStructures = p.groundStructures.filter(u => !theirs(u));
        p.orbitalStructures = p.orbitalStructures.filter(u => !theirs(u));
        if (p.station && gone.has(key(p.stationOwner || p.owner))) {
          p.station = null;
          p.stationOwner = null;
          p.spaceLevel = 0;
        }
        if (gone.has(key(p.owner))) p.owner = neutral;
      }
    }
    if (!this.setup.restore && !this.setup.singlePlayerCampaign)
      for (const p of g.players) {
        const home = g.planets[p.home];
        if (!home) continue;
        for (const name of db.faction(p.faction)?.list('Multiplayer_Campaign_Heroes') || []) {
          const type = db.type(name);
          if (type && !ownedTypes(g, p.faction).some(t => key(t.name) === key(type.name))) placeStartingForce(home, p.faction, type, g.fleets);
        }
      }
    const custom = g.campaign.bool('Supports_Custom_Settings') && !this.setup.singlePlayerCampaign && !this.setup.restore,
      multiplayerCampaign = g.campaign.bool('Is_Multiplayer');
    for (const p of g.players) {
      // a human slot wins over an AI slot on the same faction (that faction is in g.humans either way)
      const mine = s => key(db.faction(s.faction)?.name || s.faction) === key(p.faction),
        abandoned = savedHumans.has(key(p.faction)) && !g.humans.includes(key(p.faction)),
        slot =
          slots.find(s => s.human && mine(s)) ||
          slots.find(mine) ||
          (abandoned ? { human: false, difficulty: p.difficulty || fill.difficulty } : null) ||
          (everyFaction && unseated(p.faction) ? fill : null);
      if (!slot) continue;
      if (!slot.human && slot.difficulty) p.difficulty = slot.difficulty; // each AI slot keeps its own difficulty
      p.humanType = slot.human ? this.setup.humanTypes?.[key(p.faction)] || 'Human' : undefined;
      // A computer slot plays the AI player type a single-player campaign gives its faction (none there: the
      // faction's Basic_AI). A multiplayer campaign names types for empty seats only (AI_Player_Control ..., None, an
      // AI with no galactic template), so there a computer slot plays the faction's Basic_AI.
      // (a side the humans left plays its Basic_AI too: its saved type is the human one)
      p.ai = slot.human ? p.humanType : p.ai && !/human/i.test(p.ai) && !multiplayerCampaign && !abandoned ? p.ai : null;
      if (custom && Number.isFinite(+opt.credits)) p.credits = +opt.credits;
      if (custom && Number.isFinite(+opt.maxTech)) p.maxTech = +opt.maxTech;
      if (custom && Number.isFinite(+opt.tech)) p.tech = Math.min(p.maxTech || +opt.tech, +opt.tech);
    }
    const sideOf = s => key(db.faction(s.faction)?.name || s.faction);
    slots.forEach((s, i) => {
      if (!s.human && slots.some((o, j) => sideOf(o) === sideOf(s) && (o.human || j < i)))
        console.warn(`multiplayer: computer slot ${i} (${s.faction}) is ignored, that faction already has a player`);
    });
    const mine = humans.find(p => p.peer === this.setup.net.me || p.peers?.includes(this.setup.net.me));
    this.localFaction = db.faction(mine?.faction)?.name || g.players.find(p => key(p.faction) === g.humans[0])?.faction;
    const ai = slots.find(p => !p.human && p.difficulty);
    if (ai && !this.setup.difficulty) this.setup.difficulty = ai.difficulty;
  }

  async startNet() {
    this.mpBattles = new MpBattles(this);
    this.speed = this.setup.net.sessionSpeed ?? 1;
    this.net = new GalacticNet(this, this.setup.net);
    this.message(ownText('Waiting for the other players...'));
    await this.net.ready();
    if (typeof window !== 'undefined') window.stallLog = this.net.lock.stalls;
  }

  storyPartner(pid) {
    const cfg = this.setup.players?.[pid];
    if (!cfg || !cfg.human || cfg.left) return false;
    const side = String(db.faction(cfg.faction)?.name || cfg.faction || '').toUpperCase();
    return side === String(this.storyLocal() || '').toUpperCase() || !!this.story?.hasSide?.(side);
  }
  asStorySide(pid, fn) {
    const side = String(db.faction(this.setup.players?.[pid]?.faction)?.name || '').toUpperCase();
    return this.story?.asSide ? this.story.asSide(side, fn) : fn();
  }
  storyZoom(pid, i, out) {
    const p = this.galaxy.planets[i];
    if (!p || !this.storyPartner(pid)) return;
    const faction = this.setup.players[pid].faction;
    rememberSelection(this, pid, faction, 'zoom', out ? null : i);
    noteInterfaceAction(this, pid, faction);
    restoreMode(this, pid, faction, flags => this.story?.raiseAiFlags(faction, flags));
    this.asStorySide(pid, () => this.story?.signal(out ? 'STORY_ZOOM_OUT_PLANET' : 'STORY_ZOOM_INTO_PLANET', p.type.name));
  }
  storySelect(pid, i) {
    const p = this.galaxy.planets[i];
    if (!p || !this.storyPartner(pid)) return;
    const faction = this.setup.players[pid].faction;
    rememberSelection(this, pid, faction, 'select', i);
    noteInterfaceAction(this, pid, faction);
    restoreMode(this, pid, faction, flags => this.story?.raiseAiFlags(faction, flags));
    this.asStorySide(pid, () => this.story?.signal('STORY_SELECT_PLANET', p.type.name));
  }
  // Co-op on one faction: a scripted button acts on the planet the faction's scripts last heard about, so they hear
  // this player's own selection again first when the other player selected since (galacticviews.js).
  restoreStorySelection(pid) {
    const faction = this.setup.players?.[pid]?.faction;
    restoreSelection(this, pid, faction, (kind, i) => {
      const p = this.galaxy.planets[i];
      if (p)
        this.asStorySide(pid, () => this.story?.signal(kind === 'zoom' ? 'STORY_ZOOM_INTO_PLANET' : 'STORY_SELECT_PLANET', p.type.name));
    });
    noteInterfaceAction(this, pid, faction);
  }
  scriptClick(pid, name, native) {
    const cfg = this.setup.players?.[pid];
    if (!cfg) return;
    // a native click must name one of the galaxy screen's own buttons
    if (native && this.scriptUI?.nativeControls && !this.scriptUI.nativeControls.has(name)) return;
    const run = () => {
      this.uiPid = pid;
      this.restoreStorySelection(pid);
      const faction = cfg.faction,
        before = new Set(this.story?.aiFlagIds(faction) || []);
      try {
        if (native) this.asStorySide(pid, () => this.story?.clickGUI(name));
        else this.asStorySide(pid, () => this.scriptUI?.click(name, false, true));
      } finally {
        this.uiPid = undefined;
      }
      // the story flags this click raised for the faction's scripts (a build-list filter choice, for one)
      const raised = (this.story?.aiFlagIds(faction) || []).filter(flag => !before.has(flag));
      noteInterfaceClick(this, pid, faction, raised, flags => this.story?.raiseAiFlags(faction, flags), () =>
        this.story?.scriptModeFlag(raised)
      );
    };
    if (pid === this.leadPlayer) return run();
    const faction = this.story?.clickFaction(name);
    if (faction) {
      (this.menuFactions ||= {})[pid] = faction;
      if (pid === this.localPid)
        this.message(ownText('{name}: your side when the host starts the game.', { name: db.t(db.faction(faction)?.str('Text_ID')) || faction }));
    } else if (this.storyPartner(pid)) {
      // A player sharing the story's side (co-op on one faction) uses its scripted buttons as the host does:
      // build filters, planet displays and the like.
      run();
    } else if (pid === this.localPid && !this.toldHostOnly) {
      this.toldHostOnly = true;
      this.message(ownText('Only the host sets this up; the faction buttons choose your own side.'));
    }
  }

  // Whether player `pid` plays the same faction as this machine's player (co-op on one side).
  sameSide(pid) {
    const side = i => String(db.faction(this.setup.players?.[i]?.faction)?.name || this.setup.players?.[i]?.faction || '').toUpperCase();
    return pid === this.localPid || (!!side(pid) && side(pid) === side(this.localPid));
  }

  // A campaign script can also hold the galaxy while shared turns continue. A story popup is a window over one player's own screen,
  // as the pause menu, encyclopedia and event log are in multiplayer: the galaxy runs on while it is read, so
  // a player who has closed theirs can play while another still reads.
  get held() {
    return (this.scriptPauses || 0) > 0;
  }
  scriptPause(on) {
    this.scriptPauses = Math.max(0, (this.scriptPauses || 0) + (on ? 1 : -1));
  }
  // Notes which players still have to read a story popup, so it stays up for each of them (watchHolds) and the story
  // hears close_story_dialog once the last of them has closed it (dialogDone).
  holdForDialog(request, owner) {
    if (!this.setup.net || !request?.id) return;
    const audience = String(this.storyLocal(owner) || '').toUpperCase();
    const pids = (this.setup.players || [])
      .map((p, i) => (p.human && !p.left && String(p.faction).toUpperCase() === audience ? i : -1))
      .filter(i => i >= 0);
    if (!pids.length) return;
    (this.holds ||= new Map()).set(request.id, new Set(pids));
  }
  dialogDone(pid, id) {
    const waiting = this.holds?.get(id);
    if (!waiting) return;
    waiting.delete(pid);
    if (waiting.size) return;
    this.holds.delete(id);
    this.story?.generic?.('close_story_dialog');
  }

  execute(pid, cmd) {
    const faction = this.setup.players?.[pid]?.faction;
    if (!faction) return {};
    this.actingPid = pid;
    let r;
    try {
      r = this.asFaction(faction, () => runCommand(this, faction, cmd)) || {};
    } finally {
      this.actingPid = undefined;
    }
    if (r.layout) this.mergeFleets();
    this.syncFleetViews();
    if ((r.layout || cmd.c === 'marker') && this.baseLayout?.open) this.baseLayout.refresh();
    return r;
  }
  hashState(keep = null) {
    return galaxyHash(this, keep);
  }
  // Who sets up what only the host may: the hosting player, or on a dedicated server the first player still there.
  get leadPlayer() {
    const players = this.setup.players || [],
      host = players.findIndex(p => p.human && p.peer === 0);
    return host >= 0 ? host : players.findIndex(p => p.human && !p.left);
  }
  get localPid() {
    return (this.setup.players || []).findIndex(p => p.human && (p.peer === this.setup.net?.me || p.peers?.includes(this.setup.net?.me)));
  }
  netPlayer(pid) {
    const cfg = this.setup.players?.[pid];
    return cfg
      ? { name: cfg.name || this.playerName(cfg.faction), team: String(cfg.faction).toUpperCase(), faction: cfg.faction, left: !!cfg.left }
      : null;
  }
  takeOver(player, pid) {
    const cfg = this.setup.players?.[pid],
      g = this.galaxy,
      id = String(cfg?.faction || '').toUpperCase();
    if (!cfg || !id) return false;
    // co-op on one faction: the staying player's own build view comes back to the faction's scripts
    playerLeaving(
      this,
      pid,
      cfg.faction,
      (kind, i) => {
        const p = this.galaxy.planets[i];
        if (p) this.asStorySide(pid, () => this.story?.signal(kind === 'zoom' ? 'STORY_ZOOM_INTO_PLANET' : 'STORY_SELECT_PLANET', p.type.name));
      },
      flags => this.story?.raiseAiFlags(cfg.faction, flags)
    );
    cfg.left = true;
    for (const [id, waiting] of this.holds || []) if (waiting.has(pid)) this.dialogDone(pid, id);
    if ((this.setup.players || []).some(p => p.human && !p.left && String(p.faction).toUpperCase() === id)) {
      this.mpBattles?.left(cfg.faction, pid, false);
      return false;
    }
    if (g.humans) g.humans = g.humans.filter(f => f !== id);
    const p = g.players.find(q => String(q.faction).toUpperCase() === id);
    if (p) p.ai = db.faction(p.faction)?.str('Basic_AI') || null;
    this.mpBattles?.left(cfg.faction, pid, true);
    this.ai?.reconcile?.().catch(e => console.warn('takeover', e));
    return !!p?.ai;
  }
  commandResult(cmd, r) {
    if (!r) return;
    if (r.why) {
      this.audio?.play('GUI_Bad_Sound');
      return;
    }
    if (r.ok && cmd.c === 'build') this.audio?.play(r.type.str('SFXEvent_Build_Started'));
    if (r.ok && cmd.c === 'cancel') this.audio?.play(r.type.str('SFXEvent_Build_Cancelled'));
    this.ui?.refresh();
    this.overview?.refresh();
  }
  chatLine(from, text, team, mine) {
    if (!from) return;
    this.message(chatText(from, text, team));
    if (!mine) this.audio?.play('GUI_Common_Chat_Receive');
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
    let team = !!this.chatTeam;
    dlg.check('IDC_TEAM_MEMBERS_ONLY', team, v => {
      team = this.chatTeam = v;
      box?.focus();
    });
    const box = dlg.edit('IDC_IME_EDITBOX');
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
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        if (box.value.trim()) this.audio?.play('GUI_Common_Chat_Send');
        this.net?.lock.say(box.value, team);
        close();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });
    box.focus();
  }

  order(cmd) {
    if (!cmd) return null;
    const g = this.galaxy;
    if (cmd.c === 'move') this.fleetVoice(g.fleets[cmd.f]?.units);
    else if (cmd.c === 'embark') this.groundVoice(cmd.p);
    if (this.net) {
      this.net.lock.command(cmd);
      return null;
    }
    const r = runCommand(this, this.me, cmd);
    this.syncFleetViews();
    return r;
  }
  // Sending ground units up to orbit (or on to another planet) is a move order, so it gets the same acknowledgement
  // as moving a fleet; it used to be silent.
  groundVoice(p) {
    this.fleetVoice(this.galaxy.planets[p]?.garrison.filter(u => !u.dead && String(u.owner).toUpperCase() === String(this.me).toUpperCase()));
  }
  fleetVoice(units) {
    if (this.paused) return;
    const ranks = (this.commandRanks ||= db.constants
        .str('Unit_Command_Rankings_By_Category')
        .split(',')
        .map(n => categoryMask(n))),
      none = { t: null, cat: -1, rank: -1 };
    const scored = t => {
      const m = t ? t.list('CategoryMask').reduce((a, n) => a | categoryMask(n), 0n) : 0n,
        cat = m ? ranks.findIndex(r => (r & m) !== 0n) : -1;
      return cat < 0 ? none : { t, cat, rank: t.num('Ranking_In_Category', 0) };
    };
    const better = (best, c) => {
      if (!c.t) return best;
      const lower = best.cat === -1 || c.cat < best.cat;
      if (!lower && !(best.rank === -1 || c.rank < best.rank)) return best;
      return { t: c.t, cat: lower ? c.cat : best.cat, rank: c.rank };
    };
    let best = none;
    for (const u of units || []) {
      if (u.dead) continue;
      const own = carriedCompany(u) || u.type;
      best = better(best, scored(own));
      best = better(
        best,
        own.list('Company_Units').reduce((b, n) => better(b, scored(db.type(n))), none)
      );
    }
    const t = best.t,
      line = t && (t.str('SFXEvent_Fleet_Move').trim() || t.str('SFXEvent_Move').trim());
    if (line) this.audio?.play(line);
  }
  switchSides(target = '') {
    if (this.setup.net) return false;
    const g = this.galaxy,
      list = g.players,
      from = list.findIndex(p => String(p.faction).toUpperCase() === String(this.me).toUpperCase()),
      to = switchTarget(list.length, from, i => !!db.faction(list[i].faction)?.bool('Is_Debug_Switchable_To', false), i => list[i].faction, target);
    if (to === from || !list[to]) return false;
    const faction = db.faction(list[to].faction)?.name || list[to].faction;
    g.active = faction;
    if (g.humans) g.humans = [String(faction).toUpperCase()];
    this.me = faction;
    if (this.localFaction) this.localFaction = faction;
    this.ai?.reconcile().catch(() => {});
    this.ui?.refresh();
    return true;
  }
  asFaction(faction, fn) {
    const me = this.me,
      audio = this.audio;
    if (String(faction).toUpperCase() === String(me).toUpperCase()) return fn();
    const localAudio = this.localAudio;
    this.localAudio ||= audio;
    this.me = faction;
    this.audio = SILENT;
    try {
      return fn();
    } finally {
      this.me = me;
      this.audio = audio;
      this.localAudio = localAudio;
    }
  }
  syncFleetViews() {
    if (!this.fleetViews) return;
    if (!this.net?.lock?.campaignStream || this.net.host) this.mergeFleets?.();
    for (const f of this.galaxy.fleets) if (!this.fleetViews.has(f)) this.fleetView(f);
    const live = new Set(this.galaxy.fleets);
    for (const [f, v] of this.fleetViews)
      if (!live.has(f)) {
        if (v?.inst) this.scene.remove(v.inst.root);
        this.fleetViews.delete(f);
      }
  }
  transferUnits(f, slot, recs, tf) {
    return transferFleetUnits(this.galaxy, f, this.me, slot, recs, tf);
  }
  embarkFresh(p, slot) {
    return embarkGround(this.galaxy, p, this.me, { fresh: true, slot });
  }
  dropUnits(s, t) {
    return dropOverviewUnits(this, s, t);
  }
  queueBuild(p, type) {
    return queueUnit(this.galaxy, p, this.me, type, this.actingPid);
  }
  cancelBuild(p, item) {
    return cancelProduction(this.galaxy, p, this.me, item);
  }
  dropHeroOnSlot(fleet, { record, slot, p: destination }) {
    this.story?.generic(slot.code === 1 ? 'slice_slot' : 'ability_slot');
    if (fleet.planet !== destination) {
      if (this.moveFleet(fleet, destination)) record.pendingAbility = destination;
    } else if (this.activateHeroSlot(record, this.galaxy.planets[destination], fleet.owner)) {
      this.galacticBattleChanged();
      this.ui?.refresh();
    }
  }
  activateHeroSlot(rec, p, owner) {
    return activateSlot(this, rec, p, owner);
  }
  sellRecord(rec, faction = this.me) {
    if (!sellRecord(this.galaxy, rec, faction)) return false;
    const object = this.story?.objectWrappers?.get(rec)?.__object;
    if (object) object.dead = true;
    this.galacticBattleChanged();
    this.ui?.refresh();
    this.overview?.refresh();
    return true;
  }

  startBattle(p, attacker, defender, mode = 'space', options = {}) {
    this.setFastForward(false);
    const C = db.constants;
    const planet = this.galaxy.planets[p],
      player = this.galaxy.players.find(p => p.faction === defender),
      attackingPlayer = this.galaxy.players.find(p => p.faction === attacker);
    if (mode === 'space') {
      planet.lastSpaceConflict = this.galaxy.time;
      if (player) player.lastSpaceDefense = this.galaxy.time;
      if (attackingPlayer) attackingPlayer.lastSpaceAttack = this.galaxy.time;
    } else {
      planet.lastGroundConflict = this.galaxy.time;
      if (player) player.lastGroundDefense = this.galaxy.time;
      if (attackingPlayer) attackingPlayer.lastGroundAttack = this.galaxy.time;
    }
    this.ai?.plans?.conflict?.(planet, [attacker, defender], mode === 'space', true);
    this.planetInfo.close();
    this.galacticLog?.close();
    this.radar?.flash(p);
    this.battleFlash = p;
    if (!this.noSave && !this.net) {
      // the autosave remembers who attacks, so loading it asks for the same battle again
      this.launchingBattle = { p, attacker, defender, mode, options };
      try {
        putSave(snapshot(this, db.t('TEXT_GUI_AUTO_SAVE')), 'autosave').catch(e => console.warn('autosave', e));
      } catch (e) {
        console.warn('autosave', e);
      } finally {
        this.launchingBattle = null;
      }
    }
    if (mode === 'land') showPlayers(this, attacker, 'sound', db.faction(attacker)?.str('SFXEvent_Land_Invasion_Commencing'));
    this.battle = {
      p,
      attacker,
      defender,
      mode,
      ...options,
      t: 0,
      zoom: C.num('GMC_Battle_Zoom_Time', 1),
      fade: C.num('GMC_Battle_Fade_Time', 0.75)
    };
    if (this.orbitalWanted(this.battle)) this.orbitalForces(this.battle);
    else if (mode === 'land' && !options.linked) this.battle.allies = this.garrisonAllies(planet, attacker, defender);
    this.select(-1);
    if (this.mpBattles) this.mpBattles.begin(this.battle);
    if (!this.fadeEl) {
      this.fadeEl = document.createElement('div');
      this.fadeEl.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:5';
      document.body.appendChild(this.fadeEl);
    }
  }

  autoResolveFor(b) {
    return { allowed: this.pendingBattle.allowed(b), contrast: packContrast(this.ai?.plans?.autoContrast) };
  }

  blackMarketOwned() {
    return Object.fromEntries(this.galaxy.players.map(p => [p.faction, (p.blackMarket || []).slice()]));
  }

  // What the galaxy's scripts set in GlobalValue (EaW-X stores its MOD_ID there from GameScoring) is there for the
  // battle's scripts too.
  globalValues() {
    return plainGlobalValues(this.story?.values);
  }

  techLevels() {
    return Object.fromEntries(this.galaxy.players.map(p => [p.faction, p.tech || 0]));
  }

  galacticPerceptions(b) {
    const out = {},
      planet = this.galaxy.planets[b.p];
    if (!this.ai) return out;
    for (const player of this.galaxy.players) {
      const brain = this.ai.controllers.get(String(player.faction || '').toUpperCase())?.brain || this.ai.shared;
      if (!brain) continue;
      const values = {},
        tacticalOnly = new Map();
      for (const name of brain.eq.keys()) {
        if (needsTacticalContext(brain.eq, name, tacticalOnly)) continue;
        try {
          const v = this.ai.evaluate(name, player.faction, planet);
          if (Number.isFinite(v)) values[name] = v;
        } catch (error) {}
      }
      out[String(player.faction).toUpperCase()] = values;
    }
    return out;
  }

  tacticalTreasury(b) {
    const out = {};
    for (const side of [b.attacker, b.defender, ...(b.allies || [])]) {
      const player = this.galaxy.players.find(p => p.faction === side);
      if (!player) continue;
      const id = String(side).toUpperCase(),
        c = !this.isHuman(side) ? this.ai?.controllers.get(id) : null,
        parts = [];
      if (c) {
        const allowance = this.ai.goals.sides.get(id)?.on?.tactical || new Map();
        for (const [name, share] of allowance) {
          const cat = c.budget.category(name);
          if (!cat || !(share > 0) || !(cat.total > 0)) continue;
          parts.push([name, Math.min(cat.total, Math.max(0, share * cat.total))]);
        }
      }
      out[id] = {
        credits: player.credits || 0,
        ai: !!c,
        share: parts.reduce((n, [, v]) => n + v, 0),
        parts,
        adjust: c?.adjustment?.credit ?? 1,
        cap: creditCap(this.galaxy, side)
      };
    }
    return out;
  }

  // before its credits: the cheat that lifts the credit cap may have been turned on there
  takeBattleCheats(result) {
    takeBattleCheats(this.galaxy, result.cheats);
    followRevealCheat(this);
  }

  applyTacticalCredits(r) {
    for (const [id, t] of Object.entries(r.credits || {})) {
      const player = this.galaxy.players.find(p => String(p.faction).toUpperCase() === id);
      if (!player) continue;
      player.credits = Math.max(0, t.credits);
      const budget = this.ai?.controllers.get(id)?.budget;
      if (!budget || !t.ai) continue;
      for (const [name, part] of t.parts || []) {
        const cat = budget.category(name);
        if (cat) cat.total -= part;
      }
      for (const cat of budget.categories.values()) cat.total += (t.delta || 0) * cat.weight;
      budget.service();
    }
  }

  // The AI player type a computer-run faction plays a battle with: the one the campaign gives it on the galaxy
  // (AI_Player_Control), whose goal sets can differ from the faction's skirmish Basic_AI (EaW Remake's campaign types
  // carry the space and land combat goals, its skirmish type does not). Null falls back to the faction's Basic_AI.
  battleAIPlayerType(faction) {
    const playerType = this.galaxy.players.find(p => String(p.faction).toUpperCase() === String(faction).toUpperCase())?.ai;
    return playerType && !/human/i.test(playerType) ? playerType : null;
  }

  battlePlayers(b, myTeam) {
    const human = { human: true, team: myTeam, auto: true, color: '#3686f2' },
      computerFaction = b.attacker === this.me ? b.defender : b.attacker,
      cpu = {
        human: false,
        team: 1 - myTeam,
        auto: true,
        color: '#e0352b',
        difficulty: this.setup.difficulty || 'medium',
        aiPlayerType: this.battleAIPlayerType(computerFaction)
      };
    // an ally's troops on the planet fight on the defender's team, led by their own player
    const allies = b.allies || [];
    if (!this.net || !(b.humans || []).length)
      return [
        human,
        cpu,
        ...allies.map(faction => ({ ...cpu, team: 1, faction, aiPlayerType: this.battleAIPlayerType(faction) }))
      ];
    const side = (f, team) =>
      this.isHuman(f)
        ? { human: true, team, auto: true, color: team ? '#e0352b' : '#3686f2', faction: f }
        : {
            human: false,
            team,
            auto: true,
            color: team ? '#e0352b' : '#3686f2',
            difficulty: this.galaxy.players.find(p => String(p.faction).toUpperCase() === String(f).toUpperCase())?.difficulty || this.setup.difficulty || 'medium',
            aiPlayerType: this.battleAIPlayerType(f),
            faction: f
          };
    return [side(b.attacker, 0), side(b.defender, 1), ...allies.map(faction => side(faction, 1))];
  }

  // Combine an incoming fleet battle with an invasion only when the two sides
  // are also opponents on the ground. A relief fleet fights for orbit alone.
  orbitalWanted(battle) {
    const galaxy = this.galaxy;
    const modes = galaxy.battleModes;
    if (!(modes?.orbital || modes?.rts) || battle.linked || battle.raid || battle.mode !== 'space') return false;
    const planet = galaxy.planets[battle.p];
    return !!planet && planet.owner === battle.defender && planet.invasionEnabled !== false &&
      !planet.background && surfaceReachable(planet) && !!planet.type.str('Land_Tactical_Map').trim() &&
      !!planet.type.str('Space_Tactical_Map').trim() &&
      [planet.garrison, planet.groundStructures].some(records => records.some(record => !record.dead && record.owner === battle.defender));
  }

  orbitalForces(battle) {
    const troops = invasionForces(this.galaxy, battle.p, battle.attacker);
    const records = this.battles.landRecords(troops.map(unit => unit.gid)).filter(record => record && !record.dead && !record.raiding);
    if (!records.length) return;
    // Without an escort the transports themselves fight in space and can retreat.
    // Moving them to the surface here would leave the attacking orbit empty.
    const escorted = this.galaxy.fleets.some(fleet =>
      fleet.planet === battle.p && !fleet.leg && fleet.units.some(unit =>
        !unit.dead && !unit.raiding && shipOwner(unit, fleet) === battle.attacker && !carriedCompany(unit)
      )
    );
    if (!escorted) return;
    battle.orbital = true;
    battle.records = records;
    battle.leads = [records.find(record => record.pathfinder) || records[0]];
  }

  // Both battles' setups in one: the land battle's, the page's own, carrying the space battle's for the space game
  // run beside it. Both battles use the same controls, either Battlefront or RTS.
  orbitalBattleSetup() {
    const b = this.battle,
      mode = b.mode;
    let space, land;
    b.orbital = false;
    try {
      b.mode = 'space';
      space = this.battleSetup();
      b.mode = 'land';
      land = this.landBattleSetup();
    } finally {
      b.mode = mode;
      b.orbital = true;
    }
    // (the troops' transports are not in the space battle: their companies fight on the surface, brought down by
    // drop ship, see orbitride.js)
    const troops = new Set(land.campaign.attacker.units.map(u => u.gid));
    const fleet = space.campaign.attacker.units;
    space.campaign.attacker.units = fleet.filter(unit => !troops.has(unit.gid));
    const rts = !!this.galaxy.battleModes?.rts;
    space.spaceShooter = !rts;
    space.orbitalRTS = rts;
    space.orbitalSpace = true;
    // (started at once in its frame: the land battle's own briefing is the one the player sees)
    space.direct = true;
    land.shooter = !rts;
    land.orbitalRTS = rts;
    land.orbital = true;
    land.campaign.orbital = { space, from: mode };
    // A standalone space battle needs the complete roster if the paired load fails.
    if (!this.net) land.campaign.orbital.fleet = fleet;
    return land;
  }

  // One of the galaxy's units as a space battle has it.
  battleUnit(u, gid, pathfinder) {
    const type = spaceBattleType(u),
      company = carriedCompany(u);
    return {
      gid,
      nid: u.nid,
      type: type.name,
      ...unitNameField(u),
      ...(type === u.type ? keptField(u) : {}),
      ...(company && (companySpaceForm(company) === type || ridesFlagship(company)) ? { company: company.name } : {}),
      pathfinder
    };
  }

  // The units one side has in a space battle: `unit` is what goes into the setup and `record` the galaxy's own.
  battleRoster(b, owner) {
    const g = this.galaxy;
    stampIds(g);
    // each ship fights for its own owner, which a script may have made other than its fleet's (galacticowner.js)
    const here = g.fleets.filter(f => f.planet === b.p && !f.leg),
      mine = (u, f) => shipOwner(u, f) === owner,
      lead = aiPathfinder(
        g,
        owner,
        here.flatMap(f => f.units.filter(u => mine(u, f)))
      );
    return g.fleets.flatMap((f, fi) =>
      here.includes(f)
        ? f.units.flatMap((u, ui) => {
            if (!mine(u, f)) return [];
            return { record: u, unit: this.battleUnit(u, fi + ':' + ui, !!u.pathfinder || u === lead) };
          })
        : []
    );
  }

  battleSetup() {
    const g = this.galaxy,
      b = this.battle,
      pl = g.planets[b.p];
    if (b.orbital) return this.orbitalBattleSetup();
    if (b.mode === 'land') return this.landBattleSetup();
    // every unit has its id before the galaxy is kept for the way back (battleunits.js)
    stampIds(g);
    const units = owner => this.battleRoster(b, owner).map(({ record, unit }) => ({ ...unit, ...b.preparing?.choiceFor(record) }));
    const myTeam = this.net && (b.humans || []).length ? 0 : b.attacker === this.me ? 0 : 1;
    const storyPlots = this.battleStoryPlots(b, pl);
    tacticalMapLoad(this.story, pl, 'space');
    const storyMap = takeStoryMap(this, 'space');
    const fog = campaignFog(g, 'space');
    const snap = snapshotGalaxy(g);
    snap.view = this.viewSnap(pl.pos[0], pl.pos[1]);
    return {
      mode: 'space',
      spaceShooter: !!(g.battleModes?.space || g.battleModes?.orbital) && !g.battleModes?.rts,
      mapFile: storyMap || pl.type.str('Space_Tactical_Map').trim(),
      credits: 0,
      popCap: g.spacePopCap || 0,
      activeCheats: galaxyCheatRecord(g),
      fog,
      teamFactions: [b.attacker, b.defender],
      players: this.battlePlayers(b, myTeam),
      campaign: {
        planet: b.p,
        planetType: pl.type.name,
        campaignName: g.campaign.name,
        // the galaxy is rebuilt from this record after the battle, so it keeps the chosen difficulty
        difficulty: this.setup.difficulty,
        galaxy: snap,
        storyPlots,
        autoResolve: this.autoResolveFor(b),
        galacticPerceptions: this.galacticPerceptions(b),
        globalValues: this.globalValues(),
        abilityOverrides: campaignPowers(this.galaxy.players),
        reinforcementsOff: campaignReinforcementsOff(this.galaxy.players),
        treasury: this.tacticalTreasury(b),
        tech: this.techLevels(),
        blackMarket: this.blackMarketOwned(),
        corruption: pl.currentCorruption ?? -1,
        skirmishRules: !!this.skirmishRules,
        spawn: pl.spawnOverrides ? { ...pl.spawnOverrides } : null,
        upgrades: battleUpgrades(this.galaxy, pl),
        sides: [b.attacker, b.defender],
        planetOwner: pl.owner,
        planetWeapons: (pl.groundStructures || [])
          .filter(u => !u.dead && u.type.bool('Is_Special_Weapon_In_Space') && u.type.num('Special_Weapon_Index', -1) >= 0)
          .map(u => u.type.name),
        attacker: { team: 0, units: units(b.attacker) },
        defender: {
          team: 1,
          units: units(b.defender),
          station: pl.station && (pl.stationOwner || pl.owner) === b.defender ? pl.station.name : null,
          orbital: pl.orbitalStructures.flatMap((s, i) => (s.owner === b.defender ? [{ gid: 'o:' + i, nid: s.nid, type: s.type.name, ...unitNameField(s) }] : []))
        },
        ...lateFleets(this, b, (f, fi) => f.units.flatMap((u, ui) => (shipOwner(u, f) === f.owner ? this.battleUnit(u, fi + ':' + ui, false) : [])))
      }
    };
  }

  // The space result removes ships and changes fleet indices. Keep company
  // identities until the ground casualties and garrison have been settled.
  applyOrbitalResult(result) {
    const { space, land, mode, ...common } = result;
    if (!land) return space && this.applyResult(space);
    const galaxy = this.galaxy;
    // A roster with persistent ids already follows companies through fleet changes.
    // Only older results need their fleet positions translated after combat.
    const companies = new Map();
    for (const id of land.unitIds?.length ? [] : land.participants || []) {
      const [fleetIndex, unitIndex] = id.split(':').map(Number);
      const record = galaxy.fleets[fleetIndex]?.units[unitIndex];
      if (record) companies.set(id, record);
    }
    if (space) {
      this.applyResult({ ...space, deferRetreat: true, alive: [...(space.alive || []), ...companies.keys()] });
    }
    const currentIds = new Map();
    if (companies.size) galaxy.fleets.forEach((fleet, fleetIndex) => {
      if (fleet.planet !== land.planet || fleet.leg) return;
      fleet.units.forEach((record, unitIndex) => currentIds.set(record, fleetIndex + ':' + unitIndex));
    });
    const remap = (ids = []) => ids.map(id => companies.has(id) ? currentIds.get(companies.get(id)) : id).filter(Boolean);
    this.applyResult({
      ...land, ...common, orbitWinner: space?.winner,
      alive: remap(land.alive), participants: remap(land.participants), reserves: remap(land.reserves)
    });
    if (space) this.battles.retreat(space.planet, space.sides[space.winner === 'attacker' ? 1 : 0]);
  }

  applyResult(r) {
    if (r.mode === 'orbital') return this.applyOrbitalResult(r);
    takeBattleGlobalValues(this.story, r.globalValues);
    takeBattlePowers(this.galaxy.players, r.powers);
    replayGalaxyRewards(this.story, r.galaxyRewards);
    for (const record of r.storyDelayed || []) this.story?.queueDelayed(record);
    const host = this.galaxy.planets[r.planet];
    if (host)
      for (const u of r.upgradesBuilt || []) {
        const list = (host.upgrades ||= []);
        if (!list.some(x => (x.type ?? x) === u.type && x.owner === u.owner)) list.push({ type: u.type, owner: u.owner });
      }
    this.takeBattleCheats(r);
    if (r.credits) this.applyTacticalCredits(r);
    if (r.mode !== 'land') this.victory.superweaponBattle(r);
    this.victory.tacticalDeaths(r);
    // the units the battle fought with, found by id: their places in the lists may have moved since it began
    const gids = battleUnits(this.galaxy, r.unitIds);
    takeLateFleets(this, r, gids);
    const story = this.story,
      context = story && this.galaxy.planets[r.planet] ? story.battleContext(this.galaxy.planets[r.planet], r.sides) : null,
      tallies = this.battleTallies(r, gids);
    const told = (planet, dead, winnerIndex, space, ships) => {
      if (r.sides && planet) this.ai?.plans?.conflict?.(planet, r.sides, space, false);
      if (!story) return;
      try {
        story.deaths(() => {
          for (const [record, owner, killer] of dead) story.combatDeath(record, planet, owner, killer, false);
        });
        story.objectCache = null;
        story.reasonCache.clear();
        if (r.sides) story.battleFinished(planet, r.sides, [], winnerIndex, space, context, ships);
      } catch (error) {
        console.error(error);
        story.errors.set('Battle result', String(error.message || error));
      }
    };
    if (r.mode === 'land') {
      const g = this.galaxy,
        pl = g.planets[r.planet],
        old = pl?.owner,
        alive = new Set(r.alive || []),
        involved = new Set(r.participants || []),
        dead = [];
      if (pl && story && r.sides) {
        const [attacker, defender] = r.sides;
        g.fleets.forEach((f, fi) =>
          f.units.forEach((u, ui) => {
            const gid = battleGid(gids, u, fi + ':' + ui);
            if (involved.has(gid) && !alive.has(gid)) dead.push([u, attacker, defender]);
          })
        );
        const lost = gid => gid !== undefined && !alive.has(gid);
        pl.garrison.forEach((u, i) => {
          if ((gids ? u.owner !== attacker : u.owner === defender) && lost(battleGid(gids, u, 'g:' + i))) dead.push([u, u.owner, attacker]);
        });
        pl.groundStructures.forEach((u, i) => {
          if (u.owner === defender && lost(battleGid(gids, u, 's:' + i))) dead.push([u, defender, attacker]);
        });
      }
      applyInvasionResult(this.galaxy, r, gids);
      if (old !== pl?.owner) {
        this.victory.ownershipChanged();
        story?.planetCaptured(pl, old);
      }
      if (pl) told(pl, dead, r.winner === 'attacker' ? 0 : 1, false);
      this.logBattle(r, tallies);
      this.lastResult = r;
      return;
    }
    const g = this.galaxy,
      alive = new Set(r.alive),
      pl = g.planets[r.planet];
    if (!pl) return;
    // a ship is lost when it fought and is not among the survivors; one that was not in the battle stays
    const shipLost = (u, f, fi, ui) => {
      const gid = battleGid(gids, u, fi + ':' + ui);
      return gid !== undefined && !alive.has(gid) && this.shipInBattle(u, f, r);
    };
    const lost = [],
      ships = story?.mods && r.sides ? foughtBattle(g, r, (u, fi, ui) => battleGid(gids, u, fi + ':' + ui)) : undefined;
    if (story && r.sides)
      g.fleets.forEach((f, fi) => {
        if (f.planet === r.planet && !f.leg && this.inBattle(f, r))
          f.units.forEach((u, ui) => {
            const owner = shipOwner(u, f);
            if (shipLost(u, f, fi, ui)) lost.push([u, owner, r.sides.find(o => o !== owner) ?? r.sides[1]]);
          });
      });
    this.shipsPromoted(takeKept(g, r, gids, this.shipRules));
    const sunk = [];
    g.fleets.forEach((f, fi) => {
      if (f.planet === r.planet && !f.leg)
        f.units = f.units.filter((u, ui) => {
          const kept = !shipLost(u, f, fi, ui);
          if (!kept) sunk.push(u);
          return kept;
        });
    });
    g.fleets = g.fleets.filter(f => f.units.length);
    joinCaptured(g, pl, r, this.shipRules);
    // A victory a story script hands out (16) costs the loser the ships it still had on the field; what it had
    // waiting leaves the planet like the reserves of a destroyed side, and a defending station does not outlive the
    // attacker's win.
    const storyWin = r.victoryType === 16;
    if (!r.deferRetreat && (r.victoryType === 11 || r.victoryType === 12 || storyWin) && r.sides)
      this.battles.retreat(r.planet, r.winner === 'attacker' ? r.sides[1] : r.sides[0]);
    const stationOwner = pl.stationOwner || pl.owner,
      killer = r.sides?.find(o => o !== stationOwner) ?? null,
      // only the station that was actually in the battle (the defender's) can be lost
      fought =
        !!pl.station && (!r.sides || stationOwner === r.sides[1]) && (r.stationFought === undefined || pl.station.name === r.stationFought);
    let next = pl.station,
      level = pl.spaceLevel || 0;
    if (fought && (!r.station || r.stationLevel <= 0 || (storyWin && r.winner === 'attacker'))) next = null;
    else if (fought && r.stationLevel !== undefined && r.stationLevel < level) {
      const seen = new Set();
      level = r.stationLevel;
      while (next.num('Base_Level', 0) > level && !seen.has(next)) {
        seen.add(next);
        const prev = db.type(next.str('Prev_Level_Base').trim());
        if (!prev) break;
        next = prev;
      }
    }
    if (next !== pl.station) {
      story?.stationChanged(pl, pl.station, next, killer);
      pl.station = next;
    }
    const baseLost = fought && !next;
    if (fought) pl.spaceLevel = next ? level : 0;
    if (baseLost) pl.stationOwner = null;
    // orbital structures go down with the starbase, as in autoresolve
    const orbitalIds = new Set(r.orbitalFought || []),
      wrecked = pl.orbitalStructures.filter((u, i) => {
        const gid = battleGid(gids, u, 'o:' + i);
        return baseLost || (orbitalIds.has(gid) && !alive.has(gid));
      });
    pl.orbitalStructures = pl.orbitalStructures.filter(u => !wrecked.includes(u));
    for (const u of wrecked) lost.push([u, u.owner, r.sides?.find(o => o !== u.owner) ?? killer]);
    if (r.planetDestroyed) destroyPlanet(this, pl, false);
    told(pl, lost, r.winner === 'attacker' ? 0 : 1, true, ships);
    for (const u of wrecked) u.dead = true;
    // Ships lost in the battle are gone for good: story scripts holding them (a fleet from Assemble_Fleet) see them
    // as no longer valid, as after auto resolve.
    for (const u of sunk) {
      u.dead = true;
      const object = story?.objectWrappers?.get(u)?.__object;
      if (object) object.dead = true;
    }
    this.logBattle(r, tallies);
    this.lastResult = r;
  }

  battleTallies(r, gids) {
    return watchingSides(this).map(viewer => [viewer, this.battleTally(r, gids, viewer)]);
  }

  // Losses on each side of a fought battle, counted before the result is applied, from the side of `local`
  // (or the attacker when they only watched). A landing on a planet nobody defends is no battle.
  battleTally(r, gids = null, local = this.localFaction ?? this.me) {
    const g = this.galaxy,
      pl = g.planets[r.planet];
    if (!pl || !r.sides || !r.winner) return null;
    const up = s => String(s ?? '').toUpperCase(),
      side = r.sides.find(s => up(s) === up(local)) ?? r.sides[0],
      alive = new Set(r.alive || []),
      tally = { side, mine: 0, theirs: 0, defenders: 0 };
    const count = (owner, gid) => {
      if (gid === undefined || alive.has(gid)) return;
      if (up(owner) === up(side)) tally.mine++;
      else tally.theirs++;
    };
    if (r.mode === 'land') {
      const involved = new Set(r.participants || []);
      g.fleets.forEach((f, fi) =>
        f.units.forEach((u, ui) => {
          const gid = battleGid(gids, u, fi + ':' + ui);
          if (involved.has(gid)) count(f.owner, gid);
        })
      );
      const defender = up(r.sides[1]);
      pl.garrison.forEach((u, i) => up(u.owner) === defender && (tally.defenders++, count(u.owner, battleGid(gids, u, 'g:' + i))));
      pl.groundStructures.forEach((u, i) => up(u.owner) === defender && (tally.defenders++, count(u.owner, battleGid(gids, u, 's:' + i))));
    } else {
      g.fleets.forEach((f, fi) => {
        if (f.planet === r.planet && !f.leg)
          f.units.forEach((u, ui) => this.shipInBattle(u, f, r) && count(shipOwner(u, f), battleGid(gids, u, fi + ':' + ui)));
      });
      tally.defenders = 1;
    }
    const winner = r.winner === 'attacker' ? r.sides[0] : r.sides[1];
    tally.won = up(winner) === up(side) || relation(winner, side) === 0;
    return tally;
  }

  // a fought battle goes into recent events with the same line an auto-resolved one gets
  logBattle(r, tallies) {
    const pl = this.galaxy.planets[r.planet];
    if (!pl) return;
    const name = db.t(pl.type.str('Text_ID')) || pl.name;
    for (const [viewer, t] of tallies)
      if (t?.defenders)
        showPlayers(this, viewer, 'locate', r.planet, battleLine(t.side, t.won, r.mode !== 'land', name, t.mine, t.theirs), 'battle');
  }
  inBattle(f, r) {
    return r.sides ? r.sides.includes(f.owner) : true;
  }
  shipInBattle(ship, fleet, r) {
    return r.sides ? r.sides.includes(shipOwner(ship, fleet)) : true;
  }

  async embark(p, options = {}) {
    if (this.busy) return false;
    const fleet = embarkGround(this.galaxy, p, this.me, options);
    if (!fleet) return false;
    if (!this.fleetViews.has(fleet)) await this.fleetView(fleet);
    return true;
  }

  // The Raid slot remains an explicit way to bypass orbit. A normal surface
  // order in Planetary mode must face a defending fleet or station first.
  surfaceRaid(fleet, planet) {
    if (!isRaidForce(fleet)) return false;
    const modes = this.galaxy.battleModes;
    return !(modes?.rts || modes?.orbital) || !blocks(this.galaxy, planet, fleet.owner, fleet);
  }

  raidLanding(units, p) {
    const fleet = this.galaxy.fleets.find(f => f.planet === p && !f.leg && f.units.some(u => units.includes(u)));
    if (
      !fleet ||
      !(this.isHuman(fleet.owner)
        ? this.asFaction(fleet.owner, () => this.land(fleet, p, { records: units, raid: true }))
        : this.computerRaid(fleet, units, p))
    )
      for (const u of units) delete u.raiding;
  }

  computerRaid(fleet, units, p) {
    const g = this.galaxy,
      pl = g.planets[p],
      owner = fleet.owner,
      former = pl.owner;
    if (this.over || !canLand(g, fleet, p, { raid: true })) return false;
    if (allied(owner, former)) return landFriendly(g, fleet, p, { records: units, raid: true });
    if (!pl.garrison.length && !pl.groundStructures.length) {
      const ids = invasionForces(g, p, owner)
        .filter(({ gid }) => {
          const [fi, ui] = gid.split(':').map(Number);
          return units.includes(g.fleets[fi].units[ui]);
        })
        .map(u => u.gid);
      this.story?.captureBaseCleanup(pl, owner);
      applyInvasionResult(g, { mode: 'land', planet: p, sides: [owner, former], participants: ids, alive: ids, winner: 'attacker' });
      this.ai?.invalidate();
      this.story?.planetCaptured(pl, former);
      this.galacticBattleChanged();
      return true;
    }
    if (this.isHuman(former)) return !this.busy && !!this.battles.engage(p, owner, former, 'land', { records: units, raid: true });
    return !!this.battles.invade(p, owner, former, units);
  }

  land(fleet, p, { records = null, raid = false, story = false } = {}) {
    const chosen = records ? fleet.units.filter(u => records.includes(u)) : fleet.units;
    if (this.busy || fleet.owner !== this.me || !canLand(this.galaxy, fleet, p, { raid, story })) return false;
    const pl = this.galaxy.planets[p],
      troops = invasionForces(this.galaxy, p, fleet.owner).filter(({ gid }) => {
        const [fi, ui] = gid.split(':').map(Number);
        return chosen.includes(this.galaxy.fleets[fi].units[ui]);
      });
    if (!troops.length) return false;
    const friendly = allied(fleet.owner, pl.owner);
    if (!friendly) {
      const records = troops.map(({ gid }) => {
          const [fi, ui] = gid.split(':').map(Number);
          return this.galaxy.fleets[fi].units[ui];
        }),
        linked = this.story?.invasionLinked?.(pl, records);
      if (linked) {
        const mission = this.pendingLinkedTactical;
        if (linked === 'linked' && mission?.mode === 'land' && mission.planet === p)
          mission.invasionIds = troops.map(troop => troop.gid);
        return linked === 'linked';
      }
    }
    if (!friendly && this.story?.invasionBounced?.(pl)) return false;
    if (!friendly) {
      if (!pl.garrison.length && !pl.groundStructures.length) {
        // An undefended planet changes hands at once, as in the original game: no battle to load and no reload of the
        // galaxy, which would show the loading screen for every capture.
        const ids = troops.map(u => u.gid),
          former = pl.owner;
        this.story?.captureBaseCleanup(pl, fleet.owner);
        this.applyResult({ mode: 'land', planet: p, sides: [fleet.owner, former], participants: ids, alive: ids, winner: 'attacker' });
        this.galacticBattleChanged();
        this.ai?.invalidate();
        this.syncFleetViews();
      } else {
        if (!pl.type.str('Land_Tactical_Map').trim()) return false;
        this.battles.engage(p, fleet.owner, pl.owner, 'land', { invasionIds: troops.map(u => u.gid), raid });
      }
      return true;
    }
    const changed = landFriendly(this.galaxy, fleet, p, { records: chosen, raid });
    const live = new Set(this.galaxy.fleets);
    for (const [f, v] of this.fleetViews)
      if (!live.has(f)) {
        this.scene.remove(v.inst.root);
        this.fleetViews.delete(f);
      }
    return changed;
  }

  // Everyone else with troops on an invaded planet: they defend it beside its owner.
  garrisonAllies(planet, attacker, defender) {
    const owners = new Set(planet.garrison.filter(u => !u.dead).map(u => u.owner));
    return this.galaxy.players.map(p => p.faction).filter(faction => owners.has(faction) && faction !== attacker && faction !== defender);
  }

  landBattleSetup() {
    const g = this.galaxy,
      b = this.battle,
      pl = g.planets[b.p],
      myTeam = this.net && (b.humans || []).length ? 0 : b.attacker === this.me ? 0 : 1;
    // every unit has its id before the roster names it (battleunits.js)
    stampIds(g);
    const storyPlots = this.battleStoryPlots(b, pl);
    tacticalMapLoad(this.story, pl, 'land');
    const storyMap = takeStoryMap(this, 'land');
    const fog = campaignFog(g, 'land');
    // a land battle switches the story fog back on for the battles after it
    delete g.storyFogOff;
    const snap = snapshotGalaxy(g);
    snap.view = this.viewSnap(pl.pos[0], pl.pos[1]);
    const garrisonOf = owner =>
      pl.garrison.flatMap((u, i) =>
        u.owner === owner ? [{ gid: 'g:' + i, nid: u.nid, type: u.type.name, markerId: u.markerId ?? -1, ...unitNameField(u) }] : []
      );
    return {
      mode: 'land',
      shooter: !!(g.battleModes?.land || g.battleModes?.orbital) && !g.battleModes?.rts,
      mapFile: storyMap || pl.type.str('Land_Tactical_Map').trim(),
      credits: 0,
      popCap: g.landPopCap || 0,
      activeCheats: galaxyCheatRecord(g),
      fog,
      teamFactions: [b.attacker, b.defender],
      players: this.battlePlayers(b, myTeam),
      campaign: {
        planet: b.p,
        planetType: pl.type.name,
        campaignName: g.campaign.name,
        // the galaxy is rebuilt from this record after the battle, so it keeps the chosen difficulty
        difficulty: this.setup.difficulty,
        galaxy: snap,
        storyPlots,
        galacticPerceptions: this.galacticPerceptions(b),
        globalValues: this.globalValues(),
        abilityOverrides: campaignPowers(this.galaxy.players),
        reinforcementsOff: campaignReinforcementsOff(this.galaxy.players),
        treasury: this.tacticalTreasury(b),
        orbitOwners: [...new Set(g.fleets.filter(f => f.planet === b.p && !f.leg && f.units.length).map(f => f.owner))],
        bombingRun: orbitBombingRun(g, b.p, b.attacker),
        sides: [b.attacker, b.defender],
        autoResolve: this.autoResolveFor(b),
        tech: this.techLevels(),
        blackMarket: this.blackMarketOwned(),
        corruption: pl.currentCorruption ?? -1,
        skirmishRules: !!this.skirmishRules,
        spawn: pl.spawnOverrides ? { ...pl.spawnOverrides } : null,
        upgrades: battleUpgrades(this.galaxy, pl),
        attacker: {
          side: myTeam === 0 ? 0 : 1,
          raid: !!b.raid,
          units: invasionForces(g, b.p, b.attacker).flatMap(u => {
            const record = this.battles.landRecords([u.gid])[0];
            if (b.records ? !b.records.includes(record) : b.invasionIds && !b.invasionIds.includes(u.gid)) return [];
            return [b.leads?.includes(record) ? { ...u, lead: true } : u];
          })
        },
        defender: {
          side: myTeam === 0 ? 1 : 0,
          units: garrisonOf(b.defender),
          ...(b.allies?.length ? { allies: b.allies.map((faction, index) => ({ faction, side: index + 2, units: garrisonOf(faction) })) } : {}),
          tacticalStructures: (pl.tacticalStructures || []).map(u => ({
            type: u.type.name,
            owner: u.owner,
            position: u.position.slice()
          })),
          tech: g.players.find(p => p.faction === b.defender)?.tech || 0,
          structures: pl.groundStructures.flatMap((u, i) =>
            u.owner === b.defender ? [{ gid: 's:' + i, nid: u.nid, type: u.type.name, markerId: u.markerId ?? -1, ...unitNameField(u) }] : []
          )
        }
      }
    };
  }

  // Ships of a mod with ranks rose in rank: its galaxy scripts hear of it.
  shipsPromoted(ships) {
    for (const [record, rank] of ships) this.story?.mods?.promoted(record, rank);
  }

  moveFleet(f, to, slot = null, path = null) {
    if (this.busy) return false;
    for (const u of f.units) {
      delete u.pendingAbility;
      delete u.pendingAbilityBy;
    }
    delete f.raid;
    if (
      !orderMove(this.galaxy, f, to, null, slot, {
        human: f.owner === this.me,
        path,
        denied: () => {
          if (f.owner === this.me) this.audio?.play?.('GUI_Bad_Sound');
        }
      })
    )
      return false;
    // In lockstep every machine runs this for the ordering player, so the story hears it on all of them alike.
    const acting = this.actingPid !== undefined ? this.setup.players?.[this.actingPid] : null;
    if (acting) {
      if (String(acting.faction).toUpperCase() === String(f.owner).toUpperCase())
        this.asStorySide(this.actingPid, () => this.story?.generic('start_hyperspace'));
    } else if (!this.setup.net && f.owner === this.me) this.story?.generic('start_hyperspace');
    return true;
  }

  toggleZoom() {
    if (this.selected < 0 || this.battle || this.view.dir) return;
    if (this.view.zoom === 0) this.zoomIn(this.selected);
    else this.zoomOut();
  }

  viewSnap(x, y) {
    const snap = { x, y, yaw: +(this.view.yaw || 0).toFixed(4), pull: Math.round(this.view.pullTo ?? this.view.pull ?? this.cam.pull) };
    if (this.view.pitch !== undefined) snap.pitch = +this.view.pitch.toFixed(2);
    return snap;
  }

  advanceCameraZoom(real) {
    const view = this.view;
    if (view.dir) {
      view.zoom = Math.max(0, Math.min(1, view.zoom + (view.dir * real) / this.cam.zoomTime));
      if (view.zoom === 0 || view.zoom === 1) {
        if (view.zoom === 0) view.planet = -1;
        view.dir = 0;
      }
    }
    if (view.pullTo !== undefined && view.pull !== view.pullTo) {
      view.pull += (view.pullTo - view.pull) * Math.min(1, real * 10);
      if (Math.abs(view.pullTo - view.pull) < 0.5) view.pull = view.pullTo;
    }
  }

  zoomMap(steps) {
    const overview = this.cam.pull;
    const distance = (this.view.pullTo ?? overview) * Math.pow(galacticZoomStep(), steps);
    const target = Math.min(overview * 2.5, Math.max(overview * 0.4, distance));
    if (target === this.view.pullTo) return false;
    this.view.pullTo = target;
    return true;
  }

  planeAt(sx, sy, out = new THREE.Vector3()) {
    const ray = (this.planeRay ||= new THREE.Raycaster());
    ray.setFromCamera(new THREE.Vector2((sx / innerWidth) * 2 - 1, -(sy / innerHeight) * 2 + 1), this.camera);
    const plane = (this.plane ||= new THREE.Plane(new THREE.Vector3(0, 0, 1), 0));
    plane.constant = -(this.view.z ?? this.cam.plane);
    return ray.ray.intersectPlane(plane, out);
  }

  anchorZoom(sx, sy) {
    const at = this.planeAt(sx, sy);
    this.view.anchor = at ? { sx, sy, x: at.x, y: at.y } : null;
  }

  dragPan(dx, dy) {
    if (!dx && !dy) return;
    const k = (1000 * this.cam.dragFactor * (this.view.pull ?? this.cam.pull)) / this.cam.pull;
    const sx = (dx / innerWidth) * k,
      sy = (dy / innerHeight) * k,
      c = Math.cos(this.view.yaw || 0),
      s = Math.sin(this.view.yaw || 0);
    this.panBy(-(sx * c + sy * s), sy * c - sx * s);
  }

  // Turns the galaxy camera with a sideways drag and tilts it with an up and down one.
  orbitBy(dx, dy) {
    if (this.controlsLocked || this.scriptUI?.modal || this.menus?.open || this.planetInfo.open || this.battle) return;
    const v = this.view;
    v.yaw = ((v.yaw || 0) - dx * 0.005) % (Math.PI * 2);
    v.pitch = Math.min(-5, Math.max(-89, (v.pitch ?? this.cam.pitch) - (dy * 0.005) / DEG));
  }

  touchView(dx, dy, turn) {
    if (this.controlsLocked || this.scrollLocked || this.scriptUI?.modal || this.menus?.open || this.planetInfo.open || this.battle) return;
    if (this.panFree()) this.dragPan(dx, dy);
    if (turn) this.view.yaw = ((this.view.yaw || 0) + turn) % (Math.PI * 2);
  }

  get touchZoomStep() {
    return 0.4;
  }

  panFree() {
    const v = this.view;
    return v.dir < 0 || (v.zoom === 0 && v.dir === 0);
  }

  panBy(dx, dy) {
    const v = this.view,
      x = v.x,
      y = v.y;
    v.x += dx;
    v.y += dy;
    this.clampPan();
    if (v.anchor) {
      v.anchor.x += v.x - x;
      v.anchor.y += v.y - y;
    }
  }

  clampPan() {
    const v = this.view,
      b = this.bounds;
    v.x = Math.min(b.x1, Math.max(b.x0, v.x));
    v.y = Math.min(b.y1, Math.max(b.y0, v.y));
  }

  zoomIn(i) {
    const v = this.view;
    if (v.zoom > 0 && v.planet === i) {
      if (v.dir < 0) v.dir = 1;
      return;
    }
    if (v.zoom > 0 && v.planet !== i) {
      v.planet = i;
      v.zoom = Math.min(v.zoom, 0.999);
      v.dir = 1;
      this.select(i);
      return;
    }
    v.planet = i;
    v.dir = 1;
    this.select(i);
    if (this.net) this.order({ c: 'zoom', p: i, out: false });
    else this.story?.signal('STORY_ZOOM_INTO_PLANET', this.galaxy.planets[i]?.type.name);
    this.radar?.animate('move');
    this.audio && this.audio.play && this.audio.play('GUI_Zoom');
  }

  openPlanetInfo() {
    return this.planetInfo.show(this.galaxy.planets[this.selected]);
  }

  openRemotePanel(offer) {
    const planet = this.galaxy.planets[offer.planet];
    const record = fromRecordRef(this.galaxy, ['n', offer.record]);
    if (!planet || !record) return;
    const actor = { owner: this.me, record, type: record.carries || record.type };
    const request = { ...offer, actor, planet };
    switch (offer.kind) {
      case 'market': return this.openBlackMarket(request);
      case 'corruption': return this.openCorruptionDialog({ actor, planet, choices: choicesOf(planet.type) });
      case 'hack': return this.openHackDialog(request);
      case 'slice':
        request.rows = offer.rows.map(row => ({ ...row, type: db.type(row.type) }));
        return this.openSliceDialog(request);
      case 'sabotage':
        request.rows = offer.rows.map(row => ({ ...row, structure: fromRecordRef(this.galaxy, ['n', row.structure]) }))
          .filter(row => row.structure);
        return this.openSabotageMenu(request);
    }
  }

  async openBlackMarket(request) {
    if (this.marketPanel?.open) return false;
    if (!this.marketPanel) {
      this.marketLoading ||= loadMarketAssets().then(data => (data ? new MarketPanel(this, data) : null));
      const panel = await this.marketLoading;
      if (this.disposed) {
        panel?.dispose?.();
        return false;
      }
      this.marketPanel = panel;
    }
    return !!this.marketPanel && this.marketPanel.show(request);
  }

  async openCorruptionDialog(request) {
    if (this.corruptionPanel?.open) return false;
    if (!this.corruptionPanel) {
      this.corruptionLoading ||= loadCorruptionAssets().then(data => (data ? new CorruptionPanel(this, data) : null));
      const panel = await this.corruptionLoading;
      if (this.disposed) {
        panel?.dispose?.();
        return false;
      }
      this.corruptionPanel = panel;
    }
    return !!this.corruptionPanel && this.corruptionPanel.show(request);
  }
  panelOrder(kind, actor, planet, data = {}) {
    const record = actor?.record || actor;
    this.order({ c: 'panel', kind, rec: recordRef(this.galaxy, record), p: planet.index, ...data });
    return true;
  }
  executeCorruptionChoice(actor, planet, choice) {
    if (this.net) return this.panelOrder('corruption', actor, planet, { slot: choice.slot });
    return executeCorruption(this, actor, planet, choice);
  }

  async openSliceDialog(request) {
    if (this.slicePanel?.open) return false;
    if (!this.slicePanel) {
      this.sliceLoading ||= loadSliceAssets().then(data => (data ? new SlicePanel(this, data) : null));
      const panel = await this.sliceLoading;
      if (this.disposed) {
        panel?.dispose?.();
        return false;
      }
      this.slicePanel = panel;
    }
    return !!this.slicePanel && this.slicePanel.show(request);
  }
  executeSliceChoice(actor, planet, row, only, respawn) {
    if (this.net)
      return this.panelOrder('slice', actor, planet, { type: row.type.name, cost: row.cost, chance: row.chance ?? null, only: !!only, respawn });
    return executeSlice(this, actor, planet, row, only, respawn);
  }

  async openHackDialog(request) {
    if (this.hackPanel?.open) return false;
    if (!this.hackPanel) {
      this.hackLoading ||= loadHackAssets().then(data => (data ? new HackPanel(this, data) : null));
      const panel = await this.hackLoading;
      if (this.disposed) {
        panel?.dispose?.();
        return false;
      }
      this.hackPanel = panel;
    }
    return !!this.hackPanel && this.hackPanel.show(request);
  }
  executeHackChoice(actor, planet) {
    if (this.net) return this.panelOrder('hack', actor, planet);
    return executeHack(this, actor, planet);
  }

  async openSabotageMenu(request) {
    if (this.sabotagePanel?.open) return false;
    if (!this.sabotagePanel) {
      this.sabotageLoading ||= loadSabotageAssets().then(data => (data ? new SabotagePanel(this, data) : null));
      const panel = await this.sabotageLoading;
      if (this.disposed) {
        panel?.dispose?.();
        return false;
      }
      this.sabotagePanel = panel;
    }
    return !!this.sabotagePanel && this.sabotagePanel.show(request);
  }
  executeSabotageChoice(actor, planet, ability, row) {
    if (this.net) return this.panelOrder('sabotage', actor, planet, { s: recordRef(this.galaxy, row.structure), price: row.price });
    return sabotageStructure(this, actor, planet, row.structure, row.price);
  }
  executeMarketChoice(actor, planet, row, respawn) {
    if (this.net) return this.panelOrder('market', actor, planet, { item: row.item.name, price: row.price, respawn });
    this.story?.signal('STORY_BUY_BLACK_MARKET', row.item.name);
    return completePurchase(this, actor, planet, row, respawn);
  }

  async openBaseLayout() {
    const i = this.view.planet;
    if (i < 0 || this.view.zoom < 1 || this.battle || this.baseLayout?.open) return false;
    if (
      [this.marketPanel, this.sabotagePanel, this.slicePanel, this.hackPanel, this.corruptionPanel].some(panel => panel?.open) ||
      this.neutralizePopup?.opened
    )
      return false;
    if (!this.baseLayout) {
      this.baseLayoutLoading ||= loadBaseLayoutAssets().then(data => (data ? new BaseLayout(this, data) : null));
      const panel = await this.baseLayoutLoading;
      if (this.disposed) {
        panel?.dispose?.();
        return false;
      }
      this.baseLayout = panel;
    }
    return (
      !!this.baseLayout && this.view.planet === i && this.view.zoom === 1 && !this.battle && this.baseLayout.show(this.galaxy.planets[i])
    );
  }

  zoomOut() {
    if (this.baseLayout?.open) {
      this.baseLayout.close();
      return;
    }
    const v = this.view;
    if (v.zoom === 0 && v.dir === 0) return;
    if (v.planet >= 0) {
      if (this.net) this.order({ c: 'zoom', p: v.planet, out: true });
      else this.story?.signal('STORY_ZOOM_OUT_PLANET', this.galaxy.planets[v.planet]?.type.name);
    }
    v.dir = -1;
    this.radar?.animate('attack');
    this.audio && this.audio.play && this.audio.play('GUI_Zoom');
  }

  fit() {
    const w = innerWidth,
      h = innerHeight;
    this.renderer.setPixelRatio(pixelRatio());
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.fov = (2 * Math.atan(Math.tan(Math.atan(0.5) / 2) / this.camera.aspect)) / DEG;
    this.camera.updateProjectionMatrix();
    const r = Math.min(devicePixelRatio, 2);
    this.names.width = w * r;
    this.names.height = h * r;
    this.warmNameFonts();
    this.names.style.width = w + 'px';
    this.names.style.height = h + 'px';
    this.stackPictures?.clear();
    this.overview?.resize();
    this.baseLayout?.resize();
    this.marketPanel?.resize();
    this.corruptionPanel?.resize();
    this.slicePanel?.resize();
    this.hackPanel?.resize();
    this.sabotagePanel?.resize();
    this.scriptUI?.resize();
    this.pendingBattle?.resize();
    this.screenText?.resize();
    this.movies?.resize();
  }

  placeCamera() {
    const v = this.view,
      cm = this.cam,
      g = this.galaxy;
    const k = smooth(v.zoom),
      p = g.planets[v.planet];
    let tx = v.x,
      ty = v.y,
      tz = v.z ?? cm.plane,
      pull = v.pull ?? cm.pull,
      pitch = v.pitch ?? cm.pitch;
    if (p && k > 0) {
      const r = p.type.num('Scale_Factor', 1) * PLANET_RADIUS,
        o = cm.zoomOffset;
      const oc = Math.cos(v.yaw || 0),
        os = Math.sin(v.yaw || 0),
        ox = o[0] * oc - o[1] * os,
        oy = o[0] * os + o[1] * oc;
      tx += (p.pos[0] + ox * r - tx) * k;
      ty += (p.pos[1] + oy * r - ty) * k;
      tz += (p.pos[2] + o[2] * r - tz) * k;
      pull += (r * cm.zoomPull - pull) * k;
      pitch += (cm.zoomPitch - pitch) * k;
    }
    if (this.battle) {
      const b = this.battle,
        q = smooth(Math.min(1, b.t / b.zoom)),
        P = g.planets[b.p].pos;
      tx += (P[0] - tx) * q;
      ty += (P[1] - ty) * q;
      tz += (P[2] - tz) * q;
      pull += (175 - pull) * q;
      pitch += (-7.5 - pitch) * q;
    }
    const a = -pitch * DEG,
      yc = Math.cos(v.yaw || 0),
      ys = Math.sin(v.yaw || 0),
      back = Math.cos(a) * pull;
    this.camera.position.set(tx + ys * back, ty - yc * back, tz + Math.sin(a) * pull);
    this.camera.lookAt(tx, ty, tz);
    const light = galacticLight(cm.lightOut, cm.lightIn, cm.light, v.zoom);
    const d = light.direction,
      lc = Math.cos(v.yaw || 0),
      ls = Math.sin(v.yaw || 0);
    lighting.sunDir.value.set(d[0] * lc - d[1] * ls, d[0] * ls + d[1] * lc, d[2]);
    lighting.sunColor.value.setRGB(light.intensity, light.intensity, light.intensity);
    lighting.mapLights.value = null;
    lighting.sunSpecular.value.setRGB(2 * light.intensity, 2 * light.intensity, 2 * light.intensity);
    for (const key of ['sunDir', 'sunColor', 'sunSpecular']) planetLighting[key].value.copy(lighting[key].value);
    return k;
  }

  get scroll() {
    return (this._scroll ||= { x: 0, y: 0 });
  }

  // The scripts run on game time, so their waits and timers stop with the galaxy, but they are still serviced:
  // an XML click can run a mod's handler while paused, and a paused click services them at once.
  updateStory(real) {
    if (!this.paused && (this.scriptPauseBypass || this.scriptClickAt)) this.endScriptPauseBypass();
    const recentClick = this.paused && !!this.scriptClickAt && performance.now() - this.scriptClickAt < 500,
      // The galaxy stops during the battle zoom. Keep servicing scripts so arrival events can register before tactical play.
      storyTime = !this.paused && !this.battle && !this.storyMovie?.pausesMode ? real * this.rate : 0;
    this.story?.update(storyTime, recentClick, real);
    const trial = this.paused && this.scriptPauseBypass;
    if (trial) this.runScriptPauseBypass();
    // The build bar otherwise refreshes every quarter second, which would put back the delay this just removed.
    if (recentClick || trial) this.hudTimer = 0;
  }

  frame(now) {
    if (this.modeSuspended) return;
    if (this.capped(now)) return this.frameGate.later(this.frame, now);
    requestAnimationFrame(this.frame);
    const elapsed = Math.max(0, (now - this.last) / 1000),
      real = Math.min(0.1, elapsed);
    if (this.bench) this.bench.tick(now - this.last, now);
    this.last = now;
    this.storyMovie?.update(elapsed, !!this.menus?.open);
    if (this.over) return;
    this.screenText?.update(elapsed);
    this.audio?.speech?.update(this.story ? elapsed : 0);
    this.movies?.update(elapsed);
    this.updateStoryButton();
    if (this.net && !this.battle) this.watchHolds(now);
    if (this.tutorialFx || this.dualFlash) {
      stepPlanetControlFlashes(this, real);
      stepDualFlash(this, real);
      this.tutorialFx?.update(real);
    }
    const v = this.view,
      k = this.keys;
    this.advanceCameraZoom(real);
    if (
      this.panFree() &&
      !this.controlsLocked &&
      !this.scrollLocked &&
      !this.scriptUI?.modal &&
      !this.menus?.open &&
      !this.planetInfo.open &&
      !this.neutralizePopup?.opened &&
      !this.storyDialog?.opened &&
      !this.galacticLog?.opened
    ) {
      const c = db.constants,
        region = c.num('Strategic_Edge_Scroll_Region', 2),
        m = this.mouse,
        speed = scrollRate('Strategic').speed * fastScrollFactor(k),
        side = (key, depth) => (held(k, key) || (m.in && edge && depth > 0) ? speed : 0),
        dt = Math.min(1, elapsed),
        edge = edgePan();
      const r = side('SCROLL_RIGHT', m.x - (innerWidth - region - 1)) - side('SCROLL_LEFT', region - m.x),
        f = (side('SCROLL_UP', region - m.y) - side('SCROLL_DOWN', m.y - (innerHeight - region - 1))) * 1.2;
      scrollVelocity(this.scroll, r * dt, f * dt, c.num('Scroll_Acceleration_Factor', 0.08), c.num('Scroll_Deceleration_Factor', 1.5));
    } else scrollVelocity(this.scroll, 0, 0, 0, db.constants.num('Scroll_Deceleration_Factor', 1.5));
    {
      const c = Math.cos(v.yaw || 0),
        s = Math.sin(v.yaw || 0),
        { x, y } = this.scroll;
      if ((x || y) && this.panFree() && !this.scrollLocked) this.panBy(x * c - y * s, x * s + y * c);
    }
    if (!this.controlsLocked && !this.scriptUI?.modal && !this.menus?.open && !this.planetInfo.open && !this.battle) {
      const t = (held(k, 'ROTATE_RIGHT') ? 1 : 0) - (held(k, 'ROTATE_LEFT') ? 1 : 0);
      if (t) v.yaw = ((v.yaw || 0) + t * 1.2 * real) % (Math.PI * 2);
      const p = (held(k, 'TILT_DOWN') ? 1 : 0) - (held(k, 'TILT_UP') ? 1 : 0);
      if (p) v.pitch = Math.min(-5, Math.max(-89, (v.pitch ?? this.cam.pitch) - (p * 0.9 * real) / DEG));
    }
    let zoom = this.placeCamera();
    const A = v.anchor;
    if (A) {
      const at = v.zoom === 0 ? this.planeAt(A.sx, A.sy, (this.anchorHit ||= new THREE.Vector3())) : null;
      if (at) {
        v.x += A.x - at.x;
        v.y += A.y - at.y;
        this.clampPan();
        zoom = this.placeCamera();
      }
      if (!at || v.pull === v.pullTo) v.anchor = null;
    }
    this.modeDisplay?.frame();
    if (this.pendingLinkedTactical && !this.battle?.linked && !this.setup.net) {
      const request = this.pendingLinkedTactical;
      this.pendingBattle?.replaceConflict(request);
      if (request.pending) {
        if (!this.pendingBattle) {
          this.startBattle(request.planet, request.attacker, request.defender, request.mode);
          this.battle.linked = request;
        } else if (!request.presented && !this.pendingBattle.busy) {
          request.presented = true;
          this.pendingBattle
            .show({ p: request.planet, attacker: request.attacker, defender: request.defender, mode: request.mode, options: {}, linked: request })
            .catch(error => console.error(error));
        }
      } else {
        launchLinkedMission(this, request).catch(error => {
          this.story.errors.set('LINK_TACTICAL', error.message);
          console.error(error);
        });
        return;
      }
    }
    if (this.battle && !this.net && this.advanceBattle(real)) return;
    if (this.net) this.net.pump();
    else if (!this.over) {
      this.updateStory(real);
      storyMoviesDone(this.story);
      this.pendingBattle?.tick?.();
    }
    // Shader time (scrolling backdrops, planet clouds, UV scroll) stops with the galaxy on pause, as model
    // animation does, unless the game constants ask for animation during the pause.
    if (!this.paused || db.constants.bool('Animate_During_Galactic_Mode_Pause', false))
      planetClock.value = (planetClock.value + real) % 28800;
    if (this.pendingLinkedTactical && !this.battle?.linked) return;
    this.cullPlanets();
    const running = !this.paused && !this.over && !this.storyMovie?.pausesMode;
    if (running || (this.paused && !this.over && db.constants.bool('Animate_During_Galactic_Mode_Pause', false)))
      for (const a of this.idlers) {
        const t = running ? real * this.rate : real;
        if (a.inst.root.userData.culled && !a.onFrame) a.advance(t);
        else a.step(t);
      }
    if (running) {
      if (!this.battle && !this.net) {
        this.simulate(real * this.rate);
        this.story?.mods?.deliver();
        if (this.over) return;
        this.autosave?.step(real);
      }
    }
    if (this.battleFlash !== undefined && !this.battle) this.endBattleFlash();
    this.stepPlanetFlashes(real);
    this.present(real, elapsed, zoom);
  }

  // The galaxy map draws at most frameCap() times a second: a fast screen asks for a frame up to 144+ times a second,
  // and each one redraws every planet. A skipped frame does nothing, so the next one catches up the time it missed.
  capped(now) {
    (this.frameGate ||= new FrameGate(frameCap)).cancel();
    return this.frameGate.skip(now);
  }

  planetTextures(n) {
    const out = new Set();
    this.planetViews[n]?.inst?.root.traverse(o => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material])
        for (const u of Object.values(m.uniforms || {})) if (u?.value?.isTexture && u.value.userData.ready) out.add(u.value);
    });
    return out;
  }

  // The galaxy opens without the planet textures that are not in by then: they appear when they arrive.
  async waitForPlanetUploads(uploads) {
    let timer = 0;
    const late = new Promise(resolve => {
      timer = setTimeout(() => resolve('late'), PLANET_UPLOAD_WAIT_MS);
    });
    const result = await Promise.race([uploads, late]);
    clearTimeout(timer);
    if (result !== 'late') return;
    const batch = this.renderer?.textureBatch;
    const step = batch ? `${batch.completed} of ${batch.total} sent to the graphics card` : 'still reading or decoding pictures';
    console.warn(`galaxy load: planet textures not ready after ${PLANET_UPLOAD_WAIT_MS} ms (${step}), starting anyway`);
  }

  // Send every planet's textures to the GPU once they are in, so their pictures leave the page's memory. A planet off
  // screen (or a view of it not shown yet) is never drawn, and would otherwise hold its file data all game.
  async uploadPlanetTextures() {
    const all = new Set();
    for (let i = 0; i < this.planetViews.length; i++) for (const t of this.planetTextures(i)) all.add(t);
    await Promise.all([...all].map(t => Promise.resolve(t.userData.ready).catch(() => null)));
    // A copy made after its cached texture let its pictures go reads the file again (see FileTexture.copy).
    await Promise.all([...all].map(t => Promise.resolve(t.userData.pictures).catch(() => null)));
    if (this.over || !this.renderer?.initTexture) return;
    const textures = [...all].filter(texture => !texture.userData.missing && (texture.mipmaps?.[0]?.data || texture.image?.data));
    if (this.renderer.uploadTextureBatches) return this.renderer.uploadTextureBatches(textures);
    for (const texture of textures) this.renderer.initTexture(texture);
  }

  // The galaxy map loads planet textures at most PLANET_TEXTURE_CAP texels: zoomed out, a planet is a few hundred
  // pixels across. The planet zoomed into gets its whole textures, and keeps them until another planet is zoomed into.
  planetDetail(i) {
    if (this.fullPlanet === i) return;
    const textures = n => new Set([...this.planetTextures(n)].filter(t => 'cap' in t.userData));
    const now = textures(i);
    if (this.fullPlanet !== undefined) for (const t of textures(this.fullPlanet)) if (!now.has(t)) capTexture(t, PLANET_TEXTURE_CAP);
    for (const t of now) capTexture(t, 0);
    this.fullPlanet = i;
  }

  // The radar ping a battle starts has no timeout, so turn it off once the battle is over, however it ended
  // (tactical, multiplayer or linked). A new battle choice at the same planet keeps its own ping.
  endBattleFlash() {
    const p = this.battleFlash;
    delete this.battleFlash;
    if (this.pendingBattle?.request?.p !== p) this.radar?.flash(p, false);
  }

  cullPlanets() {
    const cam = this.camera,
      frustum = (this.cullFrustum ||= new THREE.Frustum());
    cam.updateMatrixWorld();
    frustum.setFromProjectionMatrix((this.cullMatrix ||= new THREE.Matrix4()).multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const o of this.scene.children) {
      const d = o.userData;
      if (!d.cull) continue;
      if (!d.cullSphere || d.cullChildren !== o.children.length || !d.cullAt?.equals(o.position)) {
        o.updateMatrixWorld(true);
        d.cullSphere = new THREE.Box3().setFromObject(o).getBoundingSphere(new THREE.Sphere());
        d.cullSphere.radius *= 1.5;
        d.cullChildren = o.children.length;
        d.cullAt = o.position.clone();
      }
      d.culled = d.cullSphere.radius > 0 && !frustum.intersectsSphere(d.cullSphere);
    }
  }

  updateSceneMatrices() {
    const s = this.scene;
    if (s.matrixAutoUpdate) s.updateMatrix();
    s.matrixWorld.copy(s.matrix);
    for (const o of s.children) if (!o.userData.culled) o.updateMatrixWorld(true);
  }

  planetFlash(p, on) {
    const fade = this.planetViews[p]?.inst?.fade;
    this.planetFlashes ||= new Map();
    if (on) {
      if (!this.planetFlashes.has(p)) this.planetFlashes.set(p, { phase: 0 });
    } else {
      this.planetFlashes.delete(p);
      fade?.tint.set(1, 1, 1);
    }
  }

  stepPlanetFlashes(real) {
    if (!this.planetFlashes?.size) return;
    const C = db.constants,
      speed = C.num('GUI_Cycle_Speed', 5),
      darken = C.num('GUI_Darken_Level', 0.5),
      color = [6, 0, 0];
    for (const [p, f] of this.planetFlashes) {
      const fade = this.planetViews[p]?.inst?.fade;
      f.phase += real * speed;
      const level = darken * (1 + Math.sin(f.phase));
      fade?.tint.set(1 + color[0] * level, 1 + color[1] * level, 1 + color[2] * level);
    }
  }

  advanceBattle(real) {
    const b = this.battle;
    if (b) this.countdownBox?.remove();
    if (!b || !this.fadeEl) return false;
    b.t += real;
    this.fadeEl.style.opacity = Math.max(0, Math.min(1, (b.t - b.zoom) / b.fade));
    if (b.t >= b.zoom + b.fade && !b.gone) {
      if (!this.battlePrepared(b)) return false;
      if (!b.linked && !this.mpBattles) {
        this.battleStoryPlots(b, this.galaxy.planets[b.p]);
        if (!this.storySavedForBattle(b, real)) return false;
      }
      b.gone = true;
      if (b.linked && !this.mpBattles) {
        launchLinkedMission(this, b.linked).catch(error => {
          this.story.errors.set('LINK_TACTICAL', error.message);
          console.error(error);
        });
        return true;
      }
      if (this.mpBattles) {
        this.mpBattles.launch(b);
        return !!b.frame;
      }
      this.galaxy.storyLuaReady = b.storySave;
      try {
        stageStart(this.battleSetup());
      } finally {
        this.galaxy.storyLuaReady = null;
        b.storySave = null;
      }
    }
    return false;
  }

  // The scripts of mods may place the ships of a space battle first (deployment.js). Battlefront battles, story missions
  // and multiplayer battles begin as always.
  battlePrepared(b) {
    const mods = this.story?.mods,
      modes = this.galaxy.battleModes;
    if (!mods || this.net || this.mpBattles || b.mode !== 'space' || b.linked || b.orbital || ((modes?.space || modes?.orbital) && !modes.rts)) return true;
    return mods.battleReady(b, owner => this.battleRoster(b, owner), this.storyMaps?.space || this.galaxy.planets[b.p].type.str('Space_Tactical_Map').trim());
  }

  // A battle starts the story missions waiting for one at its planet once. They fire before the story is saved for
  // the battle, so the galaxy that comes back from the battle out of that save still knows the battle began.
  battleStoryPlots(b, pl) {
    return (b.storyPlots ??= this.story?.startTactical(pl, b.mode !== 'land') || []);
  }

  // The galaxy comes back from a battle out of its snapshot, and story scripts that could not be saved stay stopped
  // for the rest of the campaign. A save can fail for a moment (a script mid-call), so the battle waits for one
  // that works, for a few seconds at most, while the scripts keep running.
  storySavedForBattle(b, real) {
    if (!this.galaxy.storyLuaSnapshot || !this.story?.persist) return true;
    b.storyWait = (b.storyWait || 0) + real;
    if (b.storyWait < (b.storyRetryAt || 0)) return false;
    b.storySave = this.galaxy.storyLuaSnapshot();
    if (b.storySave) return true;
    b.storyRetryAt = b.storyWait + STORY_SAVE_RETRY_SECONDS;
    return b.storyWait >= STORY_SAVE_WAIT_SECONDS;
  }

  playScriptMovie(name, skippable = false) {
    this.storyMovie ||= new TacticalMovies(this, { missing: new Map() });
    this.storyMovie.canvas.style.zIndex = '70';
    // one START_MOVIE over another: the story waits for the one that is now on screen
    this.storyMovie.onFinish = null;
    return this.storyMovie.play(name, { skippable, holdsGame: !this.net });
  }
  playStoryMovie(name, done) {
    this.playScriptMovie(name, true);
    this.storyMovie.onFinish = () => {
      done?.();
      if (!this.over) startStrategicMusic(this);
    };
    return true;
  }

  // The host keeps servicing each faction's scripts during a scripted pause
  // so a player's reply can release it. A tactical battle stops that service.
  updateStoryNet(dt, held) {
    this.story?.update(held ? 0 : dt, false, this.busy ? 0 : 1 / LOGIC_FPS);
    this.screenText?.refreshValues();
  }

  netStep(dt) {
    if (this.over || (this.net?.lock?.campaignStream && !this.net.host)) return;
    const started = performance.now();
    const held = this.paused || this.busy || this.held;
    this.updateStoryNet(dt, held);
    storyMoviesDone(this.story);
    const storyDone = performance.now();
    this.storyStepMs = storyDone - started;
    if (!held && !this.paused && !this.busy && !this.held && !this.over) this.simulate(dt);
    this.story?.mods?.deliver();
    this.simulationStepMs = performance.now() - storyDone;
    if (this.pendingLinkedTactical) this.startNetLinked();
    this.pendingBattle?.tick?.();
    this.mpBattles?.tick();
    stampIds(this.galaxy, true);
  }
  // A story battle with people on a side is played as a multiplayer battle (MpBattles); one between computer players,
  // or one the people cannot fight, is resolved for the side whose story asked for it.
  startNetLinked() {
    const request = this.pendingLinkedTactical,
      humans = [request.attacker, request.defender].filter(f => this.isHuman(f));
    if (request.corruption || !this.mpBattles || !humans.length || !this.playable(humans)) return this.resolveNetLinked();
    if (this.battle || this.mpBattles.current) return; // after the battle in hand
    this.pendingLinkedTactical = null;
    this.startBattle(request.planet, request.attacker, request.defender, request.mode, { linked: request });
  }
  resolveNetLinked() {
    resolveNetLinked(this);
    this.mergeFleets();
    for (const fleet of this.galaxy.fleets) if (!this.fleetViews.has(fleet)) this.fleetView(fleet);
    this.ui?.refresh();
    this.overview?.refresh();
    this.radar?.refresh();
  }

  simulate(dt) {
    nameGalacticUnits(this.galaxy);
    {
      {
        const payments = stepIncome(this.galaxy, dt);
        if (this.galaxy.cheatFlags) topUpGalacticCredits(this.galaxy);
        this.ai?.income(payments);
        stepCorruption(this);
        stepPolitics(this.galaxy, dt, (planet, old) => {
          if (this.story) this.story.planetCaptured(planet, old);
          else this.victory?.ownershipChanged();
          this.ai?.invalidate();
          this.galacticBattleChanged?.();
        });
        stepDetection(this);
        this.ai?.update(dt);
        const completed = stepProduction(
          this.galaxy,
          dt,
          this.ai?.productionHooks,
          i => this.battle?.p === i || this.pendingBattle?.request?.p === i
        );
        for (const item of completed.interrupted || []) {
          const text = String(db.t('TEXT_TOOLTIP_INTERRUPTED_PRODUCTION')).replace('%s', db.t(item.planet.type.str('Text_ID')) || item.planet.name);
          const options = { urgent: true, color: [0, 193, 91], planet: item.planet.index, kind: 'production' };
          showPlayers(this, item.owner, 'log', text, options);
        }
        if (completed.length) {
          this.mergeFleets();
          for (const f of this.galaxy.fleets) if (!this.fleetViews.has(f)) this.fleetView(f);
          for (const done of completed) {
            if (done.refit && !done.done) continue;
            const sound = done.type.str('SFXEvent_Build_Complete');
            const nameOf = type => db.t(type.str('Text_ID')) || type.name;
            const text = done.refit ? ownText('{name} refitted as {name2}', { name: nameOf(done.from), name2: nameOf(done.type) }) : nameOf(done.type) + ' produced';
            showPlayers(this, done.owner, 'sound', sound);
            showPlayers(this, done.owner, 'locate', done.planet, text, 'production');
          }
          for (const done of completed)
            if (done.tech !== undefined) {
              this.story?.signalTech(done.owner, done.tech);
              const p = this.galaxy.players.find(q => q.faction === done.owner);
              if (p?.techUnlocked?.length)
                showPlayers(this, done.owner, 'sound', db.faction(done.owner)?.str('SFXEvent_New_Construction_Options_Available'));
            }
          if (this.story)
            for (const done of completed) {
              const planet = this.galaxy.planets[done.planet];
              if (done.refit) {
                const unit = done.record && this.story.object(done.record, planet, done.owner);
                this.story.mods?.tell('On_Refit_Finished', done.done, this.story.type(done.type), this.story.player(done.owner), this.story.planet(planet), unit);
                continue;
              }
              this.story.noteActor?.(done.owner, [planet.type.name, done.type.name]);
              this.story.scoringCall(
                'Galactic_Production_End_Event',
                this.story.planet(planet),
                done.record ? this.story.object(done.record, planet, done.owner) : this.story.type(done.type)
              );
              constructStory(this.story, done.type, done.owner, planet);
              this.story.mods?.tell(
                'On_Unit_Built',
                done.record ? this.story.object(done.record, planet, done.owner) : this.story.type(done.type),
                this.story.player(done.owner),
                this.story.planet(planet)
              );
            }
          for (const done of completed) this.battles.dirty.add(done.planet);
        }
        this.sweepEmptyFleets();
        stepFleets(this.galaxy, dt * LOGIC_FPS, (f, p) => {
          const raid = f.raid === p && isRaidForce(f) ? [...f.units] : null;
          this.story?.fleetEntered?.({ ...f, raid: raid ? p : undefined }, this.galaxy.planets[p]);
          delete f.raid;
          if (raid) for (const u of raid) u.raiding = true;
          if (!raid && !lateFleetRules(this) && blocks(this.galaxy, p, f.owner, f))
            for (const o of pullIn(this.galaxy, p, f)) this.story?.fleetEntered?.(o, this.galaxy.planets[p]);
          this.mergeFleets();
          // the fleet it merged into in its own orbital slot, not just any of the owner's fleets here
          const there =
            this.galaxy.fleets.find(x => x.planet === p && x.owner === f.owner && !x.leg && (x.slot ?? 0) === (f.slot ?? 0)) || f;
          this.checkConflict(there, p);
          this.fireArrival(there, p);
          if (f.landOn === p) {
            delete f.landOn;
            const planet = this.galaxy.planets[p];
            if (!this.busy && planet && allied(planet.owner, f.owner) && !blocks(this.galaxy, p, f.owner, f) && there.units.length)
              this.asFaction(f.owner, () => this.land(there, p)); // every machine lands it, not just the owner's
          }
          if (raid) this.raidLanding(raid, p);
        });
        this.warnApproaching();
        this.battles.update();
        stepVisibility(this.galaxy, this.me, dt * LOGIC_FPS);
        if (this.net) stepOtherVisibility(this.galaxy, dt * LOGIC_FPS);
        for (const state of [this.galaxy.visibility, ...Object.values(this.galaxy.visibilityByFaction || {})])
          if (state?.revealed) showPlayers(this, state.viewer, 'audioEvent', 'SFXEvent_Planet_Revealed');
        this.popCapWarning();
        this.victory.update();
      }
    }
  }

  zoomStation(pv, i, real) {
    const p = this.galaxy.planets[i],
      owner = p.stationOwner || p.owner,
      seen = owner === this.me || !!intelligence(this.galaxy, p)?.spaceLevel,
      level = Math.min(5, p.spaceLevel || 0),
      faction = db.faction(owner)?.name || '',
      zoomed = pv.alt !== 2 && (this.view.zoom > 0 || this.view.dir > 0),
      want =
        zoomed && p.station && level > 0 && seen
          ? /^(Empire|Rebel|Underworld)$/i.test(faction)
            ? `${faction}_Star_Base_${level}`
            : 'Pirate_Asteroid_Base'
          : null;
    if (pv.stationView && pv.stationView.name !== want) {
      pv.stationView.inst?.root.parent?.remove(pv.stationView.inst.root);
      pv.stationView = null;
    }
    if (!want) return;
    if (!pv.stationView) {
      const bone = pv.inst.bone('station_ALT1'),
        file = db.type(want)?.str('Galactic_Model_Name');
      const view = (pv.stationView = { name: want, yaw: 0, inst: null });
      if (bone && file)
        loadModel(file)
          .then(inst => {
            if (pv.stationView !== view || !inst) return;
            const holder = pv.inst.root.parent || this.scene;
            pv.inst.root.updateWorldMatrix(true, true);
            inst.root.position.copy(holder.worldToLocal(bone.getWorldPosition(new THREE.Vector3())));
            holder.add(inst.root);
            view.inst = inst;
          })
          .catch(() => {});
    }
    const view = pv.stationView;
    if (view.inst) {
      if (!this.paused) view.yaw += (db.constants.num('Galactic_Zoom_In_Station_Rotation', 0.04) * real * LOGIC_FPS * LOGIC_FPS) / 1000;
      view.inst.root.rotation.z = view.yaw;
    }
  }

  present(real, elapsed, zoom) {
    this.abilityParticles?.update(this.paused ? 0 : real * this.rate);
    if (this.modelProxyEffects) for (const effect of this.modelProxyEffects) effect.update();
    if (this.attachedParticles) for (const m of this.attachedParticles.values()) m.update(this.paused ? 0 : real * this.rate);
    (this.corruptionVisuals ||= new CorruptionVisuals(this)).update(this.paused ? 0 : real * this.rate);
    this.galacticLog?.update(elapsed);
    this.locationUI?.update();
    this.lightLoop();
    if ((this.hudTimer -= real) <= 0) {
      this.hudTimer = 0.25;
      this.ui?.refresh();
      this.overview?.refresh();
      this.refreshZoomedInfo();
      this.baseLayout?.refresh();
      this.marketPanel?.refresh();
      this.corruptionPanel?.refresh();
      this.slicePanel?.refresh();
      this.sabotagePanel?.refresh();
    }
    const replica = this.net?.lock?.campaignStream;
    if (replica?.glide && !this.paused && !this.busy && !this.held) replica.glide(real * this.rate * LOGIC_FPS);
    for (const f of this.galaxy.fleets) {
      this.placeFleet(f);
      const inst = this.fleetViews.get(f)?.inst;
      if (f.leg && inst?.billboards.length) updateBillboards(inst, this.camera);
    }
    (this.fleetLines ||= new FleetLines(this.scene)).update(this.galaxy, this.me, o => this.factionColor(o));
    refreshModEffects();
    for (let i = 0; i < this.planetViews.length; i++) {
      const pv = this.planetViews[i];
      if (!pv?.inst) continue;
      let state = !intelligence(this.galaxy, this.galaxy.planets[i])?.discovered ? 2 : this.view.zoom > 0 || this.view.dir > 0 ? 1 : 0;
      pv.inst.root.visible = !this.galaxy.planets[i].modelHidden;
      if (state && !pv.inst.alts?.[state]?.length) state = 0;
      if (pv.alt !== state) {
        pv.alt = state;
        for (const [n, meshes] of (pv.inst.alts || []).entries())
          if (meshes) for (const m of meshes) m.visible = n === state && !m.userData.hiddenByDefault;
      }
      this.zoomStation(pv, i, real);
      if (this.view.planet === i && (this.view.zoom > 0 || this.view.dir > 0)) this.planetDetail(i);
      if (pv.inst.billboards.length && !pv.inst.root.userData.culled) updateBillboards(pv.inst, this.camera);
    }
    if (this.marker) this.marker.root.visible = this.selected >= 0 && this.view.zoom === 0 && this.view.dir <= 0;
    if (this.marker && this.marker.billboards.length) updateBillboards(this.marker, this.camera);
    if (this.marker?.root.visible) {
      this.tintMarker();
      this.orientMarker();
    }
    this.updateRoutes(real, zoom);
    this.borders?.update(real);
    this.hover = this.mouse.in ? this.pick(this.mouse.x, this.mouse.y) : -1;
    this.updateSceneMatrices();
    this.scene.matrixWorldAutoUpdate = false;
    try {
      if ('antialias' in this.renderer) this.renderer.antialias = gfx.aa !== false;
      renderGalacticScenes(this.renderer, this.camera, this.scene, this.backgroundScene, this.midgroundScene, this.midforegroundScene);
    } finally {
      this.scene.matrixWorldAutoUpdate = true;
    }
    if (this.renderer.endFrame) this.renderer.endFrame();
    if (this.namesDue(real, zoom)) this.drawNames(zoom);
    this.drawCountdowns();
    this.overview?.update();
    this.corruptionTip();
    this.updatePointer();
    this.radar?.drawFrame(real);
    this.radar?.tick(real);
  }

  drawCountdowns() {
    const lines = [];
    for (const p of this.galaxy.planets)
      for (const queue of [p.production?.space, p.production?.ground]) {
        const q = queue?.[0];
        if (!q || !q.type.bool('Build_Countdown_Timer')) continue;
        const left = Math.max(0, Math.floor(q.left ?? 0)) + 1,
          rgba = q.type.str('Build_Countdown_Text_RGBA')
            .split(/[\s,]+/)
            .map(parseFloat)
            .filter(Number.isFinite);
        lines.push({
          text: db.t(q.type.str('Build_Countdown_Text_ID')) + ' ' + String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0'),
          color: rgba.length >= 3 ? `rgba(${rgba[0]},${rgba[1]},${rgba[2]},${(rgba[3] ?? 255) / 255})` : '#fff'
        });
      }
    const box = (this.countdownBox ||= Object.assign(document.createElement('div'), { id: 'galactic-countdowns' }));
    if (!lines.length) {
      if (box.isConnected) box.remove();
      return;
    }
    if (!box.isConnected) {
      const c = db.constants,
        point = c.num('Game_Play_UI_Countdown_Font_Size', 0),
        size = point > 0 ? fontPixels(innerHeight, point) : 16;
      box.style.cssText = `position:fixed;left:${c.num('GUI_Strategic_Countdown_Timers_Screen_X', 0.005) * 100}%;top:${
        c.num('GUI_Strategic_Countdown_Timers_Screen_Y', 0.02) * 100
      }%;pointer-events:none;z-index:6;white-space:pre;font:${size}px ${fontFamily(
        c.str('Game_Play_UI_Countdown_Font_Name', '').trim() || 'Arial'
      )};text-shadow:1px 1px 0 #000`;
      document.body.appendChild(box);
    }
    const signature = lines.map(l => l.text + l.color).join('|');
    if (box.dataset.sig === signature) return;
    box.dataset.sig = signature;
    const spacing = db.constants.num('GUI_Strategic_Countdown_Timers_Screen_Spacing', 0.05) * innerHeight;
    box.replaceChildren(
      ...lines.map((l, i) => {
        const row = document.createElement('div');
        row.textContent = l.text;
        row.style.cssText = `position:absolute;left:0;top:${i * spacing}px;color:${l.color}`;
        return row;
      })
    );
  }

  drawPlanetStatus(ctx, p, point, scale, ratio) {
    for (const s of this.statusStyles || []) {
      const name = p.type.str(s.tag).trim();
      const img = name && this.tinted(name, s.ownerTint ? this.factionColor(displayOwner(this.galaxy, p)) : [1, 1, 1]);
      if (!img) continue;
      const z = scale * ratio * s.scale,
        cx = (point.x + s.offset[0] * scale) * ratio,
        cy = (point.y - s.offset[1] * scale) * ratio;
      ctx.drawImage(img, cx - (img.width * z) / 2, cy - (img.height * z) / 2, img.width * z, img.height * z);
      (this.nextFeatureIcons ||= []).push({
        p: p.index,
        icon: name,
        style: s,
        x: cx / ratio,
        y: cy / ratio,
        w: (img.width * z) / ratio,
        h: (img.height * z) / ratio
      });
    }
  }

  pickFeatureIcon(x, y) {
    return (this.featureIcons || []).find(i => Math.abs(i.x - x) <= i.w / 2 && Math.abs(i.y - y) <= i.h / 2) || null;
  }

  statusIcons(p, v) {
    const s = this.statusRow,
      out = [],
      me = String(this.me).toUpperCase(),
      up = x => String(x || '').toUpperCase();
    const named = t => !!t && (t.bool('Is_Named_Hero') || t.list('Company_Units').some(n => db.type(n)?.bool('Is_Named_Hero')));
    const owners = new Set(),
      here = this.orbitIndex ? this.orbitIndex.get(p.index) || [] : this.galaxy.fleets.filter(f => f.planet === p.index && !f.leg);
    for (const f of here)
      for (const u of f.units)
        if (!u.dead && named(u.carries || u.type) && (up(f.owner) === me || !strategicStealth(u, f.owner))) owners.add(up(f.owner));
    for (const u of p.garrison) if (named(u.carries || u.type) && (up(u.owner) === me || v?.groundCount)) owners.add(up(u.owner));
    if (this.simplifiedFactionColors ?? this.setup.simplifiedFactionColors ?? false) {
      if (owners.has(me)) out.push({ name: s.hero.textures[0], scale: s.hero.scale });
      if ([...owners].some(o => o !== me)) out.push({ name: s.hero.textures[1], scale: s.hero.scale });
    } else
      ['Good_Side_Name', 'Evil_Side_Name', 'Corrupt_Side_Name'].forEach((k, i) => {
        if (owners.has(up(db.constants.str(k)))) out.push({ name: s.hero.textures[2 + i], scale: s.hero.scale });
      });
    if (up(p.owner) === me && (p.production?.space?.some(q => up(q.owner) === me) || p.production?.ground?.some(q => up(q.owner) === me)))
      out.push({ name: s.build.textures[0], scale: s.build.scale, kind: 'PRODUCTION', flash: s.build.flash });
    const siphon = p.creditSiphonOwner;
    if (siphon && siphon !== -1) {
      const style = up(siphon) === me ? s.smuggler : s.smuggled;
      if (style?.textures[0]) out.push({ name: style.textures[0], scale: style.scale, kind: style === s.smuggler ? 'SMUGGLER' : 'SMUGGLED', flash: style.flash });
    }
    if (s.hunter?.textures[0] && up(p.owner) !== me) {
      const orbit = here.filter(f => f.units.length);
      if (politicalGroups(this.galaxy, p, orbit).has(14)) out.push({ name: s.hunter.textures[0], scale: s.hunter.scale });
    }
    const type = p.currentCorruption ?? -1,
      icons = db.constants.str('Corruption_Planet_Icon').split(/\s+/).filter(Boolean);
    const corrupt = type === -1 ? db.faction(this.me)?.bool('Benefits_From_Corruption') && icons[8] : this.filters & 4 && icons[type];
    if (corrupt) out.push({ name: corrupt, scale: s.corruption.scale, corruption: type });
    return out;
  }

  drawCorruption(ctx, p, point, scale, ratio, v) {
    const s = this.statusRow;
    let x = (point.x + s.start[0] * scale) * ratio;
    const y = (point.y - (s.start[1] + (this.filters & 1 ? s.value : 0) + (this.filters & 2 ? s.ground : 0)) * scale) * ratio;
    for (const item of this.statusIcons(p, v)) {
      const img = item.name && this.tinted(item.name, [1, 1, 1]),
        z = scale * ratio * item.scale;
      if (!img || !(z > 0)) continue;
      const cx = x + (img.width * z) / 2;
      x += img.width * z;
      ctx.drawImage(img, cx - (img.width * z) / 2, y - (img.height * z) / 2, img.width * z, img.height * z);
      if (item.kind) {
        this.rememberControl(p.index, item.kind, cx / ratio, y / ratio);
        const pulse = this.planetControlFlashes?.get(p.index)?.get(item.kind);
        if (pulse) this.flashIcon(ctx, pulse, img, item.flash, cx, y, z, scale * ratio);
      }
      if (item.corruption !== undefined)
        (this.nextIcons ||= []).push({
          p: p.index,
          type: item.corruption,
          x: cx / ratio,
          y: y / ratio,
          w: (img.width * z) / ratio,
          h: (img.height * z) / ratio
        });
    }
    if (p.corruptionKind) {
      const percent = Math.trunc(
        Math.max(
          0,
          Math.min(
            1,
            ((this.galaxy.time || 0) - (p.corruptionStart || 0)) / Math.max(1e-6, (p.corruptionEnd || 0) - (p.corruptionStart || 0))
          )
        ) * 100
      );
      const text = String(db.t(p.corruptionKind === 'remove' ? 'TEXT_CORRUPTION_REMOVE_PERCENT' : 'TEXT_CORRUPTION_PERCENT'))
        .replace('%d%%', percent + '%')
        .replace('%d', percent);
      ctx.font = `${6 * 1.6 * scale}px ${fontFamily('EmpireAtWar-Medium')}`;
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2 * scale;
      ctx.fillStyle = 'rgb(255,242,0)';
      const tx = (point.x + 30 * scale) * ratio,
        ty = (point.y - 15 * scale) * ratio;
      ctx.textAlign = 'left';
      ctx.strokeStyle = '#000';
      ctx.strokeText(text, tx, ty);
      ctx.fillText(text, tx, ty);
    }
  }

  drawPips(ctx, p, v, col, point, scale, ratio) {
    const counts = [v.spaceLevel ? p.spaceLevel || 0 : 0, v.groundLevel ? p.groundStructures.length : 0];
    const caps = [Math.min(5, planetMaxStarbase(p)), Math.min(9, planetMaxGroundSlots(p))];
    for (let row = 0; row < 2; row++) {
      const s = this.pipStyles[row],
        z = scale * ratio * s.scale;
      let dx = 0;
      for (let i = 0; i < caps[row]; i++) {
        const full = i < counts[row],
          tint = full ? col : col.map(c => Math.floor(c * 255) >> 1).map(c => c / 255);
        const img = this.tinted(s.textures[full ? 0 : 1], tint);
        if (!img) continue;
        const px = (point.x + s.offset[0] * scale) * ratio + dx,
          py = (point.y - (s.offset[1] - (this.filters & 1 ? 11 : 0)) * scale) * ratio;
        ctx.drawImage(img, px - (img.width * z) / 2, py - (img.height * z) / 2, img.width * z, img.height * z);
        dx += img.width * z;
      }
    }
  }

  async warmNameFonts() {
    if (!this.nameStyle) return;
    this.labelRasterCache.clear();
    const s = this.nameStyle,
      v = this.valueStyle;
    const fonts = await Promise.all(
      [...new Set([s.font, ...s.fonts])]
        .map(face => loadComponentFont(face, dialogFontPixels(nameTextHeight(), s.pt)))
        .concat([loadComponentFont(v.font, dialogFontPixels(nameTextHeight(), v.pt))])
    );
    const text = this.planetViews.map(p => p.name.toUpperCase()).join('');
    await Promise.all(fonts.filter(Boolean).map(font => font.ensure(text)));
  }

  // A map label is rasterized for the screen's real pixels and drawn one texel to one pixel, as the engine draws its
  // label textures; under display scaling, text made for the CSS size and stretched came out soft and too bright. The
  // engine's 2D quads land on whole pixels across but half a pixel low, so each texel row is shared between two screen
  // rows; drawing half a pixel down with smoothing gives the same softer, dimmer text.
  drawNameGlyphs(ctx, text, face, style, col, px, py, ratio) {
    const height = nameTextHeight(),
      font = componentFont(face, dialogFontPixels(height, style.pt));
    if (!font) return false;
    const key = JSON.stringify([text, face, height, col, style.outline]);
    let canvas = this.labelRasterCache.get(key);
    if (!canvas) {
      const image = nativeTextPixels(nativeTextMask(font, text), {
        top: col.map(c => Math.round(c * 255)).concat(255),
        outline: style.outline
      });
      canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext('2d').putImageData(new ImageData(image.pixels, image.width, image.height), 0, 0);
      if (this.labelRasterCache.size >= 512) this.labelRasterCache.delete(this.labelRasterCache.keys().next().value);
      this.labelRasterCache.set(key, canvas);
    }
    const scale = (style.scale * ratio) / textPixelRatio(),
      w = canvas.width * scale,
      h = canvas.height * scale;
    if (style.center) px -= w / 2;
    // whole pixels counted from the screen centre, as the engine snaps its text: half a pixel off the grid on an axis
    // with an odd number of pixels
    ctx.drawImage(
      canvas,
      Math.floor(px + 0.5) + (ctx.canvas.width % 2) / 2,
      Math.floor(py - h / 2 + 0.5) + (ctx.canvas.height % 2) / 2,
      w,
      h
    );
    return true;
  }

  flashStack(key, cycles = 3) {
    const speed = db.constants.num('GUI_Cycle_Speed', 5) || 5;
    (this.stackFlashes ||= new Map()).set(key, { start: performance.now(), end: performance.now() + (cycles * 2 * Math.PI * 1000) / speed, speed });
  }

  stackFade(key) {
    const f = this.stackFlashes?.get(key);
    if (!f) return 1;
    const now = performance.now();
    if (now >= f.end) {
      this.stackFlashes.delete(key);
      return 1;
    }
    return 0.5 + 0.5 * Math.cos(((now - f.start) / 1000) * f.speed);
  }

  // The label overlay repaints when the camera, pointer, selection, drag or filters change, while a stack flashes, and every 0.1 s otherwise.
  namesDue(dt, zoom) {
    const c = this.camera,
      M = this.mouse,
      k = (this.namesKey ||= []);
    let i = 0,
      same = true;
    const put = v => {
      if (!Object.is(k[i], v)) {
        k[i] = v;
        same = false;
      }
      i++;
    };
    for (const e of c.matrixWorld.elements) put(e);
    for (const e of c.projectionMatrix.elements) put(e);
    put(zoom);
    put(this.view.zoom);
    put(this.names.width);
    put(this.names.height);
    put(innerWidth);
    put(innerHeight);
    put(this.selected);
    put(this.hover);
    put(this.filters);
    put(M.x);
    put(M.y);
    put(M.in);
    put(this.dragFleet);
    put(this.dragGround);
    put(this.galaxy.fleets.length);
    if ((this.namesIn = (this.namesIn || 0) - dt) <= 0 || !same || this.stackFlashes?.size) {
      this.namesIn = 0.1;
      return true;
    }
    return false;
  }

  rememberControl(index, kind, x, y) {
    const positions = (this.planetControlPositions ||= new Map());
    if (!positions.has(index)) positions.set(index, {});
    const point = (positions.get(index)[kind] ||= [0, 0]);
    point[0] = Math.trunc(x);
    point[1] = Math.trunc(y);
  }

  flashIcon(context, pulse, image, texture, x, y, scale, textureScale) {
    const overlay = texture ? this.tinted(texture, [1, 1, 1]) : image;
    if (!overlay) return;
    if (texture) scale = textureScale;
    drawPlanetFlash(context, pulse, () => {
      const width = overlay.width * scale;
      const height = overlay.height * scale;
      context.drawImage(overlay, x - width / 2, y - height / 2, width, height);
    });
  }

  flashPlanetLabel(context, pulse, text, face, style, ink, x, y, ratio, scale) {
    // A TextButton flashes the icon only. A Text control repeats its normal glyphs additively.
    if (!style.textOnly) {
      this.flashIcon(context, pulse, style.icon && this.tinted(style.icon, [1, 1, 1]), style.flash, x, y, scale * style.scale, scale);
    } else if (pulse.remaining) {
      context.save();
      context.globalCompositeOperation = 'lighter';
      if (!this.drawNameGlyphs(context, text, face, style, ink, x, y, ratio)) context.fillText(text, x, y);
      context.restore();
    }
  }

  drawNames(zoom) {
    const cv = this.names,
      x = cv.getContext('2d'),
      r = cv.width / innerWidth,
      s = this.nameStyle;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, cv.width, cv.height);
    const alpha = Math.max(0, 1 - this.view.zoom * 10);
    this.lastSpots = [];
    this.lastSurfaceSpots = [];
    this.nameHits = [];
    if (!alpha) return;
    const scale = this.overlayScale(),
      ui = scale * r;
    let orbit = null;
    x.globalAlpha = alpha;
    const index = (this.orbitIndex = new Map());
    for (const f of this.galaxy.fleets)
      if (!f.leg) {
        const list = index.get(f.planet);
        if (list) list.push(f);
        else index.set(f.planet, [f]);
      }
    this.galaxy.planets.forEach((p, i) => {
      const pv = this.planetViews[i],
        point = pv?.show && this.overlayPoint(p.pos);
      if (!point) return;
      const v = intelligence(this.galaxy, p),
        { ring: col, ink } = this.planetLabelColors(p);
      const ring = i !== this.selected && !!this.ringComp.texture && this.tinted(this.ringComp.texture, col);
      if (ring) {
        const z = ui * this.ringComp.scale;
        x.globalAlpha = alpha * this.ringComp.alpha;
        x.drawImage(ring, point.x * r - (ring.width * z) / 2, point.y * r - (ring.height * z) / 2, ring.width * z, ring.height * z);
        x.globalAlpha = alpha;
      }
      const px = point.x * r + (s.offset[0] + s.text[0]) * ui,
        py = point.y * r - (s.offset[1] + s.text[1]) * ui;
      const count = v?.groundLevel ? p.groundStructures.length : 0;
      const level =
        count < db.constants.num('Num_Structures_For_Medium_Planet_Name', 3)
          ? 0
          : count < db.constants.num('Num_Structures_For_Large_Planet_Name', 5)
            ? 1
            : 2;
      x.font = `${s.pt * 1.6 * ui * s.scale}px ${fontFamily(s.fonts[level] || s.font)}`;
      x.textBaseline = 'middle';
      x.lineJoin = 'round';
      x.lineWidth = 2 * ui * s.scale;
      x.fillStyle = `rgb(${ink.map(c => Math.round(c * 255)).join(',')})`;
      x.textAlign = s.center ? 'center' : 'left';
      if (!this.drawNameGlyphs(x, pv.name.toUpperCase(), s.fonts[level] || s.font, s, ink, px, py, r)) {
        if (s.outline) {
          x.strokeStyle = '#000';
          x.strokeText(pv.name.toUpperCase(), px, py);
        }
        x.fillText(pv.name.toUpperCase(), px, py);
      }
      const flashes = this.planetControlFlashes?.get(i);
      if (flashes?.has('PLANET_NAME'))
        this.flashPlanetLabel(x, flashes.get('PLANET_NAME'), pv.name.toUpperCase(), s.fonts[level] || s.font, s, ink, px, py, r, ui);
      x.textAlign = 'left';
      {
        const h = s.pt * 1.6 * ui * s.scale,
          w = x.measureText(pv.name.toUpperCase()).width / r;
        this.nameHits.push({ i, x: px / r - (s.center ? w / 2 : 0), y: (py - h / 2) / r, w, h: h / r });
      }
      if (this.filters & 1) {
        const s = this.valueStyle,
          text = signedIncome(displayIncome(this.galaxy, p, (orbit ||= orbitFleets(this.galaxy))));
        x.font = `${s.pt * 1.6 * ui * s.scale}px ${fontFamily(s.font)}`;
        const vx = (point.x + s.offset[0] * scale) * r,
          vy = (point.y - s.offset[1] * scale) * r;
        if (!this.drawNameGlyphs(x, text, s.font, s, ink, vx, vy, r)) {
          if (s.outline) {
            x.strokeStyle = '#000';
            x.strokeText(text, vx, vy);
          }
          x.fillText(text, vx, vy);
        }
        if (flashes?.has('PLANET_VALUE'))
          this.flashPlanetLabel(x, flashes.get('PLANET_VALUE'), text, s.font, s, ink, vx, vy, r, ui);
        this.rememberControl(i, 'PLANET_VALUE', vx / r, vy / r);
      }
      if (v?.discovered && this.filters & 2) this.drawPips(x, p, v, col, point, scale, r);
      if (v?.discovered) this.drawCorruption(x, p, point, scale, r, v);
      if (v?.discovered && this.filters & 4) this.drawPlanetStatus(x, p, point, scale, r);
    });
    this.orbitIndex = null;
    const put = (units, owner, comp, sx, sy, empty = false, fleet = null, flashKey = fleet, pulse = undefined) => {
      const badge =
        comp === this.fleetComp && units.length
          ? units.every(u => strategicStealth(u, owner))
            ? 'i_icon_stealth.tga'
            : fleet && isRaidForce(fleet)
              ? 'i_icon_raid.tga'
              : null
          : null;
      const img = this.stackPicture(units, owner, comp, empty, units.length, null, badge, ui * comp.scale);
      if (!img) return;
      const fade = flashKey ? this.stackFade(flashKey) : 1,
        before = x.globalAlpha;
      x.globalAlpha = before * fade;
      x.drawImage(img, Math.round(sx * r - img.width / 2), Math.round(sy * r - img.height / 2));
      if (pulse) {
        const { portrait, shift, scale } = img.foreground;
        this.flashIcon(x, pulse, portrait, comp.flash, sx * r, sy * r + shift, scale, ui);
      }
      x.globalAlpha = before;
    };
    this.lastSpots = this.stackSpots(scale);
    for (const s of this.lastSpots)
      if (!s.f || s.f !== this.dragFleet)
        put(s.units || s.f?.units || [], s.f?.owner || this.me, this.fleetComp, s.x, s.y, !s.f, s.f, s.f && 'slot:' + s.p + ':' + (s.f.slot ?? 0),
          this.planetControlFlashes?.get(s.p)?.get(s.displaySlot));
    this.corruptionIcons = this.nextIcons || [];
    this.nextIcons = [];
    this.featureIcons = this.nextFeatureIcons || [];
    this.nextFeatureIcons = [];
    this.lastSpecialSpots = this.specialSpots(scale);
    this.lastSurfaceSpots = this.surfaceSpots(scale);
    for (const s of this.lastSurfaceSpots)
      if (this.dragGround !== s.p) {
        x.globalAlpha = alpha * (s.empty ? 0.5 : 1);
        put(s.units, s.empty ? this.me : this.galaxy.planets[s.p].owner, this.groundComp, s.x, s.y, s.empty, null, 'army:' + s.p, this.planetControlFlashes?.get(s.p)?.get('TROOPS'));
      }
    x.globalAlpha = alpha;
    if (this.dragGround !== undefined) {
      const p = this.galaxy.planets[this.dragGround];
      put(
        p.garrison.filter(u => u.owner === this.me),
        this.me,
        this.groundComp,
        this.mouse.x,
        this.mouse.y
      );
    }
    for (const s of this.lastSpecialSpots) {
      const hover = this.pickSpecial(this.mouse.x, this.mouse.y) === s,
        c = this.specialComp,
        frame = this.tinted(hover && c.over ? c.over : c.textures[0], [1, 1, 1]),
        z = ui * c.scale;
      if (frame) x.drawImage(frame, s.x * r - (frame.width * z) / 2, s.y * r - (frame.height * z) / 2, frame.width * z, frame.height * z);
      this.rememberControl(s.p, 'ABILITY_SLOT', s.x, s.y);
      const pulse = this.planetControlFlashes?.get(s.p)?.get('ABILITY_SLOT');
      if (pulse && (c.icon || c.flash))
        this.flashIcon(x, pulse, c.icon && this.tinted(c.icon, [1, 1, 1]), c.flash, s.x * r, s.y * r, z, ui);
      x.font = `${6 * 1.6 * ui}px ${fontFamily('EmpireAtWar-Medium')}`;
      x.textBaseline = 'middle';
      x.textAlign = 'right';
      x.fillStyle = `rgb(${c.color.slice(0, 3).join(',')})`;
      x.fillText(s.slot.label, (s.x + c.text[0] * ui) * r, (s.y + c.text[1] * ui) * r);
      x.textAlign = 'left';
    }
    if (this.dragFleet) put(this.dragFleet.units, this.dragFleet.owner, this.fleetComp, this.mouse.x, this.mouse.y);
    if ((this.dragFleet || this.dragGround !== undefined) && this.mouse.in !== false) {
      const orbit = this.pickStack(this.lastSpots, this.mouse.x, this.mouse.y),
        surface = this.dragFleet && !orbit ? this.pickStack(this.lastSurfaceSpots, this.mouse.x, this.mouse.y) : null;
      const takes = orbit && (this.dragFleet ? orbit.f !== this.dragFleet : !orbit.f || orbit.f.owner === this.me);
      const spot = takes ? orbit : surface;
      if (spot) {
        const comp = spot === surface ? this.groundComp : this.fleetComp,
          frame = comp.over && this.tinted(comp.over, [1, 1, 1]),
          z = ui * comp.scale;
        if (frame)
          x.drawImage(frame, spot.x * r - (frame.width * z) / 2, spot.y * r - (frame.height * z) / 2, frame.width * z, frame.height * z);
      }
    }
    if (this.dragFleet && this.mouse.in !== false && canBribe(this.dragFleet.owner)) {
      const f = this.dragFleet,
        overRadar = this.radar?.contains(this.mouse.x, this.mouse.y);
      const to = overRadar
        ? this.radar.pick(this.mouse.x, this.mouse.y)
        : (this.pickStack(this.lastSpots, this.mouse.x, this.mouse.y)?.p ??
          this.pickStack(this.lastSurfaceSpots, this.mouse.x, this.mouse.y)?.p ??
          this.pickSpecial(this.mouse.x, this.mouse.y)?.p ??
          this.hover);
      const memo = this.bribeMemo,
        id = f.planet + '>' + to + '@' + Math.floor(this.galaxy.time);
      if (!memo || memo.f !== f || memo.id !== id) this.bribeMemo = { f, id, total: to >= 0 ? bribeQuote(this.galaxy, f, to, this.me) : 0 };
      if (this.bribeMemo.total > 0) {
        const plate = this.tinted('I_bribe.tga', [1, 1, 1]),
          pw = plate?.width ?? 182,
          ph = plate?.height ?? 31;
        const cx = this.mouse.x * r + (pw / 2 + 20) * ui,
          py = this.mouse.y * r + (ph / 2 + 20 - 7) * ui,
          px = cx;
        if (plate) x.drawImage(plate, cx - (pw * ui) / 2, this.mouse.y * r + 20 * ui, pw * ui, ph * ui);
        const pay = (this.galaxy.players.find(p => p.faction === this.me)?.credits ?? 0) >= this.bribeMemo.total;
        x.font = `${7 * 1.6 * ui}px ${fontFamily('EmpireAtWar-Medium')}`;
        x.textBaseline = 'middle';
        x.textAlign = 'left';
        const put = (text, dx, color) => {
          x.fillStyle = 'rgba(0,0,0,0.8)';
          x.fillText(text, px + (dx + 1) * ui, py + ui);
          x.fillStyle = color;
          x.fillText(text, px + dx * ui, py);
        };
        put(db.t('TEXT_BRIBE_DISPLAY_TEXT'), -78, 'rgb(64,255,64)');
        put(String(this.bribeMemo.total), 47, pay ? 'rgb(255,255,255)' : 'rgb(255,0,0)');
      }
    }
    x.globalAlpha = 1;
  }
}
Object.assign(GalacticGame.prototype, modePage);
