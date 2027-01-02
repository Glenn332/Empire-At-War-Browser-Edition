import { scriptControls, presentCampaignEvent, showPlayers } from './campaignview.js';
import { GalacticRandom } from './galacticrandom.js';
import { simRandom } from './simrandom.js';
import { pool as slicePool } from './galacticslicer.js';
import { db, typeHasProperty, isPropertyList, isCategoryList } from '../gamedata.js';
import { diplomacy, setRelation, allied } from './galacticrelation.js';
import { activeLanguage } from '../language.js';
import { changeController, surfaceReachable } from './galacticpolitics.js';
import { planetFactionChange } from './galacticobliterate.js';
import { StoryPlots } from './storyplots.js';
import { StoryFlags } from './storyflags.js';
import { fetchText, simulationFiles } from '../vfs.js';
import { LuaVM, LuaRef, Multi, loadFengari, engineLacksMethod } from '../lua.js';
import { GalacticNeutralizePopup } from './galacticpopup.js';
import { NeutralizeShell } from './neutralizeshell.js';
import { readBrain, Reason, typeParam, catParam } from './landbrain.js';
import { level } from './galacticai.js';
import { placeStartingForce, forceKind, replaceFirstFleet } from './galaxy.js';
import { planetAllowsCompany } from './invasion.js';
import { planetIncome, playerIncome, adjustCredits } from './galacticeconomy.js';
import { groundLevel, raiseTech, engineRoll } from './galacticproduction.js';
import { advisorHints } from './galacticlogdata.js';
import { strategicStealth, setPlanetsDiscovered } from './galacticfog.js';
import { markerSpawned, markerDespawned } from './galacticviews.js';
import {
  battleStory,
  battleClassSummary,
  destroyStory,
  destroyBaseStory,
  conquerStory,
  politicalControlStory,
  captureHeroStory,
  constructStory,
  scoringCall
} from './galacticbattleevents.js';
import { strategicPower } from './galacticforces.js';
import { groundActivated } from './planetdestruction.js';
import { orderMove, pullIn, findPath } from './fleets.js';
import { scheduleHeroRespawn, forceHeroRespawn } from './galacticherorespawn.js';
import { sabotageReward } from './galacticsabotage.js';
import { galacticBounty, ownerCorruption } from './galacticbounty.js';
import { blackMarketItems } from './blackmarket.js';
import { startRemoval, clearSiphon } from './galacticcorruption.js';
import { installPersistence, saveStory, restoreStory } from './galacticstorysave.js';
import { galacticStoryReward } from './storyrewards.js';
import { playForPlayers, stopForPlayers } from './storynetmovies.js';
import { aidebug as D, who, group, nameOf } from '../aidebug.js';
import { planetCreditValue, planetMaxStarbase, planetMaxGroundSlots, planetRevealed } from './planetstats.js';
import { generatedPlotSave, restoreGeneratedPlot } from './randomstory.js';
import { changeGalacticOwner, shipOwner } from './galacticowner.js';
import { GalaxyScripts } from './galaxyscripts.js';
import { carriedOptions } from './campaignsettings.js';
import { typeFacts } from './typescripts.js';

const SIDE_LIVE = new Set([
  'Find_Player',
  'Add_Dialog_Text',
  'Clear_Dialog_Text',
  '_ScriptExit',
  'GetThreadID',
  'Set_Reward_Parameter',
  'Set_Event_Parameter',
  'Set_Reward_Type',
  'Set_Dialog',
  'Set_Story_Dialog'
]);

// Story triggers measure straight-line distance in galactic coordinates.
function storyDistance(origin, target) {
  const destination = target?.__pos ? [target.x, target.y, target.z] :
    target?.__planet?.pos || target?.__object?.pos || target?.__object?.planet?.pos;
  if (!origin || !destination) return undefined;
  const { fround } = Math;
  const x = fround(fround(origin[0]) - fround(destination[0]));
  const y = fround(fround(origin[1]) - fround(destination[1]));
  const z = fround(fround(origin[2] ?? 0) - fround(destination[2] ?? 0));
  const planarSquared = fround(fround(x * x) + fround(y * y));
  return fround(Math.sqrt(fround(planarSquared + fround(z * z))));
}

const key = s =>
  String(s || '')
    .replace(/\\/g, '/')
    .toUpperCase();
// A name with ../ parts is a path from the script folders, as the engine's require reads it: TR's Custom GC requires
// "../../CustomFactionName", which is Data\CustomFactionName.lua.
const moduleKey = s => {
  const k = key(s).replace(/\\/g, '/').replace(/\.LUA$/i, '');
  if (!/(^|\/)\.\.\//.test(k)) return k.replace(/\./g, '/');
  const out = ['DATA', 'SCRIPTS', 'LIBRARY'];
  for (const part of k.split('/'))
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  return out[0] === 'DATA' && out[1] === 'SCRIPTS' ? out.slice(2).join('/') : out.join('/');
};
const reverseString = s => {
  let out = '';
  for (let i = s.length - 1; i >= 0; i--) out += s[i];
  return out;
};
const lowerBound = (sorted, prefix) => {
  let lo = 0,
    hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] < prefix) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};
const compareStrings = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sameFiles = (a, b) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};
const buildScriptIndex = files => {
  const index = new Map(),
    prefetchModules = new Map(),
    moduleAliases = new Map();
  for (const path of files.slice().sort((a, b) => Number(!/\\LIBRARY\\/i.test(a)) - Number(!/\\LIBRARY\\/i.test(b)))) {
    const parts = key(path)
      .replace(/^.*?\/SCRIPTS\//, '')
      .replace(/\.LUA$/, '')
      .split('/');
    for (let i = 0; i < parts.length; i++) {
      const n = parts.slice(i).join('/');
      if (!index.has(n)) index.set(n, path);
      const aliases = moduleAliases.get(n) || [];
      aliases.push(parts.join('/'));
      moduleAliases.set(n, aliases);
    }
    if (parts.at(-1) === 'INIT')
      for (let i = 0; i < parts.length - 1; i++) {
        const alias = parts.slice(i, -1).join('/'),
          modules = prefetchModules.get(alias) || [];
        modules.push(parts.join('/'));
        prefetchModules.set(alias, modules);
      }
  }
  const aliasEntries = [...moduleAliases.entries()].sort((a, b) => compareStrings(a[0], b[0]));
  const moduleAliasKeys = aliasEntries.map(e => e[0]);
  const moduleAliasValues = aliasEntries.map(e => e[1]);
  const suffixEntries = [...index.keys()].map(name => [reverseString(name), name]).sort((a, b) => compareStrings(a[0], b[0]));
  const indexSuffixKeys = suffixEntries.map(e => e[0]);
  const indexSuffixNames = suffixEntries.map(e => e[1]);
  return {
    files: files.slice(),
    index,
    prefetchModules,
    moduleAliases,
    moduleAliasKeys,
    moduleAliasValues,
    indexSuffixKeys,
    indexSuffixNames,
    prefetchCache: new Map()
  };
};
const scriptIndexCache = new WeakMap();
const getScriptIndex = (cacheKey, files) => {
  if (cacheKey) {
    const cached = scriptIndexCache.get(cacheKey);
    if (cached && sameFiles(cached.files, files)) return cached;
  }
  const built = buildScriptIndex(files);
  if (cacheKey) scriptIndexCache.set(cacheKey, built);
  return built;
};
const extractPrefetchDeps = src => {
  const requires = new Set(),
    modContent = new Set(),
    quoted = new Set(),
    quotedPrefixes = new Set(),
    assigned = new Set();
  for (const m of src.matchAll(/require\s*\(?\s*["']([^"']+)["']/g)) requires.add(m[1]);
  for (const m of src.matchAll(/ModContentLoader\.get\s*\(\s*["']([^"']+)["']/g)) modContent.add('/' + moduleKey(m[1]));
  for (const m of src.matchAll(/["']([^"'\r\n]+)["']/g)) {
    const name = moduleKey(m[1]);
    quoted.add(name);
    if (/[/_]$/.test(name)) quotedPrefixes.add(name);
  }
  for (const m of src.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*=/g)) assigned.add(moduleKey(m[1]));
  return {
    requires: [...requires],
    modContent: [...modContent],
    quoted: [...quoted],
    quotedPrefixes: [...quotedPrefixes],
    assigned: [...assigned]
  };
};
const resolvePrefetchTargets = (scriptIndex, deps) => {
  const targets = new Set();
  for (const name of deps.requires) targets.add(name);
  const { indexSuffixKeys, indexSuffixNames, moduleAliases, prefetchModules, moduleAliasKeys, moduleAliasValues } = scriptIndex;
  for (const suffix of deps.modContent) {
    const rev = reverseString(suffix);
    for (let i = lowerBound(indexSuffixKeys, rev); i < indexSuffixKeys.length; i++) {
      if (!indexSuffixKeys[i].startsWith(rev)) break;
      targets.add(indexSuffixNames[i]);
    }
  }
  for (const name of deps.quoted) {
    for (const candidate of moduleAliases.get(name) || []) targets.add(candidate);
    for (const candidate of prefetchModules.get(name) || []) targets.add(candidate);
  }
  for (const prefix of deps.quotedPrefixes) {
    for (let i = lowerBound(moduleAliasKeys, prefix); i < moduleAliasKeys.length; i++) {
      if (!moduleAliasKeys[i].startsWith(prefix)) break;
      for (const candidate of moduleAliasValues[i]) targets.add(candidate);
    }
  }
  for (const name of deps.assigned) for (const candidate of moduleAliases.get(name) || []) targets.add(candidate);
  return [...targets];
};
const yes = s => /^(true|yes|1)$/i.test(String(s));
// Objects newest first, as the engine walks its object list from the back: script spawns latest first, then the
// campaign starting forces from the last one in the file to the first. Objects with no birth stamp keep their
// relative order ahead of them.
const SPAWN_BIRTH = 1e6;
const byBirth = list =>
  list.some(o => (o.record || o).born !== undefined)
    ? list
        .map((o, i) => [(o.record || o).born ?? Infinity, i, o])
        .sort((a, b) => b[0] - a[0] || a[1] - b[1])
        .map(e => e[2])
    : list;
const WARM_PASSES = 600;
// events that happen when a script or a click asks for them, not because of how the galaxy stands
const ASKED_FOR = new Set(['STORY_AI_NOTIFICATION', 'STORY_CLICK_GUI']);
// How long a production the scoring script heard keeps naming its builder in the messages it passes on.
const ACTOR_MESSAGE_SECONDS = 5;
const scriptNames = new WeakMap();
const objectScriptName = type => {
  if (!type?.str) return undefined;
  let name = scriptNames.get(type);
  if (name === undefined) {
    name = type.str('Lua_Script')?.trim() || '';
    scriptNames.set(type, name);
  }
  return name;
};
const memberNameLists = new WeakMap();
const memberNames = holder => {
  let names = memberNameLists.get(holder);
  if (!names) {
    names = [...holder.list('Company_Units'), ...holder.list('Squadron_Units')];
    names.scripted = names.some(name => objectScriptName(db.type(name)));
    memberNameLists.set(holder, names);
  }
  return names;
};
// Event parameter lists are separated by commas or spaces, as the original reads them
// (Underworld_ActII_M06_Start names its two heroes with a space between them).
const split = s =>
  String(s || '')
    .split(/[\s,]+/)
    .map(s => s.trim())
    .filter(Boolean);

const addTypes = (out, u, depth = 0) => {
  const add = type => {
    if (!type || out.has(key(type.name))) return;
    out.add(key(type.name));
    if (depth < 8)
      for (const n of [...type.list('Company_Units'), ...type.list('Squadron_Units')]) {
        const member = db.type(n);
        if (member) addTypes(out, { type: member }, depth + 1);
      }
  };
  add(u.type);
  add(u.carries);
};
const runsInGalaxy = src => /["']Galactic["']/.test(src) || !/Get_Game_Mode\s*\(\s*\)\s*~=\s*["'](Space|Land)["']/.test(src);

// A campaign can assign plots with Story_Name pairs, faction-specific tags or both.
// Human players in a shared conquest use the same assignments as their own starting variant.
export function campaignStoryPlots(game) {
  const { campaign, humans } = game.galaxy;
  const entries = campaign.list('Story_Name').slice();
  const named = new Map(['Rebel', 'Empire', 'Underworld'].map(faction => [faction, campaign.str(faction + '_Story_Name')]));
  const campaignSet = key(campaign.str('Campaign_Set'));
  if (game.setup?.net && game.setup.singlePlayerCampaign && game.data && campaignSet) {
    const variants = [...game.data.campaigns.values()].filter(candidate => key(candidate.str('Campaign_Set')) === campaignSet);
    for (const human of humans || []) {
      const faction = key(human);
      const variant = variants.find(candidate => key(candidate.str('Starting_Active_Player')) === faction);
      if (!variant || variant === campaign) continue;
      const specific = [...named.keys()].find(name => key(name) === faction);
      const file = specific && variant.str(specific + '_Story_Name');
      const pairs = variant.list('Story_Name');
      const index = pairs.findIndex((name, i) => i % 2 === 0 && key(name) === faction);
      if (!file && !(index >= 0 && pairs[index + 1])) continue;
      if (specific) named.set(specific, file);
      const existing = entries.findIndex((name, i) => i % 2 === 0 && key(name) === faction);
      if (index >= 0 && pairs[index + 1]) {
        if (existing >= 0) entries[existing + 1] = pairs[index + 1];
        else entries.push(pairs[index], pairs[index + 1]);
      } else if (existing >= 0) entries.splice(existing, 2);
    }
  }
  const plots = [];
  for (let i = 0; i + 1 < entries.length; i += 2) plots.push({ faction: entries[i], file: entries[i + 1] });
  for (const [faction, file] of named) if (file) plots.push({ faction, file });
  return plots;
}

export class GalacticStoryHost extends StoryPlots {
  static async create(game, options) {
    const host = await GalacticStoryHost.createStory(game, options);
    if (host) await GalaxyScripts.create(host, game.galaxy.storyLuaSaved?.mods, options?.modScripts);
    return host;
  }

  // A conquest made for one player lets that player's story pace every other side. When several people play it, each
  // brings such a story, and one person's would set another back to a level they have already researched past.
  holdsBackOtherPlayer(event, player, level) {
    const { game } = this,
      owner = event.plot?.owner;
    if (!game.setup?.net || !game.setup.singlePlayerCampaign || !owner || key(owner) === key(player.faction)) return false;
    return level < player.tech && game.isHuman(owner) && game.isHuman(player.faction);
  }

  static async createStory(game, { warm = true } = {}) {
    const restoring = !!game.setup?.restore;
    const files = [
      ...(await simulationFiles('SCRIPTS\\\\.*\\.LUA$')),
      // Lua files right in Data, which scripts reach with require("../../Name").
      ...(await simulationFiles('[^\\\\]+\\.LUA$'))
    ];
    if (!files.length && !restoring) return null;
    const host = new GalacticStoryHost(game, await loadFengari(), files);
    game.story = host;
    if (restoring) {
      host.brain = await readBrain(['BasicGalacticEquations'], [], []);
      const saved = game.galaxy.storyLuaSaved;
      if (saved) {
        try {
          await restoreStory(host, saved);
          await host.fetchSources();
          return host;
        } catch (error) {
          // A stopped story would leave just this player advancing through shared pauses and battles.
          if (game.setup.net) throw new Error('Cannot restore the multiplayer campaign story. ' + error.message, { cause: error });
          console.error(error);
          host.errors.set('Story restore', String(error.message || error));
          for (const inst of host.instances) host.drop(inst);
          host.instances.length = 0;
          host.plots.clear();
          host.plotHash = null;
          host.eventTypes.clear();
          host.timedEvents.clear();
          host.inactivityEvents?.clear();
          host.storyScripts.clear();
          host.scoring = undefined;
        }
      }
      await host.restoreCombatEvents(game.galaxy.storySaved || []);
      host.suspended = true;
      host.errors.set('Tactical return', 'The story scripts were not saved with this game: they stay stopped');
      if (files.length) game.message?.('The story scripts could not be saved with this game, so the story stays stopped.');
      return host;
    }
    await host.initialize(warm);
    return host;
  }

  static viewer(game) {
    // Reuse the campaign dialog and choice handlers without a script interpreter.
    return new GalacticStoryHost(game, null, [], true);
  }

  constructor(game, fengari, files, viewer = false) {
    super();
    this.game = game;
    this.galacticRandom = new GalacticRandom(game.setup?.seed);
    const scriptIndex = getScriptIndex(game?.data || files, files);
    this.scriptIndex = scriptIndex;
    this.index = scriptIndex.index;
    this.prefetchModules = scriptIndex.prefetchModules;
    this.moduleAliases = scriptIndex.moduleAliases;
    this.prefetchCache = scriptIndex.prefetchCache;
    this.sources = new Map();
    this.pending = new Map();
    this.sourceQueue = [];
    this.activeSources = 0;
    this.instances = [];
    this.plots = new Map();
    this.storyScripts = new Map();
    this.eventTypes = new Map();
    this.timedEvents = new Set();
    this.values = new Map();
    this.aiFlags = new Map();
    this.types = new WeakMap();
    this.players = new Map();
    this.planets = new WeakMap();
    this.planningTargets = new WeakMap();
    this.errors = new Map();
    this.missing = new Map();
    this.reasonCache = new Map();
    this.parameterCache = new WeakMap();
    this.objectCache = null;
    this.current = null;
    this.running = false;
    this.disposed = false;
    this.suspended = false;
    this.time = 0;
    // seconds the Lua clock runs ahead of the story clock after a pause trial (GalacticGame.runScriptPauseBypass)
    this.scriptLead = 0;
    this.serviceTime = 0;
    this.lastLogicTick = -1;
    this.resetDepth = 0;
    this.loadRequest = null;
    this.loadEvent = null;
    this.storyGoals = [];
    this.storyGoalId = 0;
    this.created = [];
    this.objectWrappers = new WeakMap();
    this.fleetWrappers = new WeakMap();
    this.objectScripts = new Map();
    // the galaxy scripts of the mods that are on
    this.mods = null;
    this.popup = game.neutralizePopup ||= NeutralizeShell.available(game) ? new NeutralizeShell(game) : new GalacticNeutralizePopup(game);
    if (viewer) return;
    game.galaxy.storySnapshot = () => this.combatSnapshot();
    this.flags = new StoryFlags(game.galaxy.storyFlagsSaved);
    game.galaxy.storyFlagSnapshot = () => this.flags.snapshot();
    game.galaxy.storyLuaSnapshot = () => {
      try {
        const saved = saveStory(this);
        if (saved.lua.dropped) {
          const note = saved.lua.dropped.length + ' value(s) saved as nil: ' + saved.lua.dropped.slice(0, 3).join('; ');
          console.warn('Story save: ' + note);
          this.errors.set('Story save', note);
        }
        return saved;
      } catch (error) {
        console.warn('The story could not be saved: ' + error.message);
        this.saveError = error.message;
        return null;
      }
    };
    this.vm = new LuaVM(fengari, { source: n => this.source(n) });
    this.vm.traceHost = () => ({ inst: this.current, t: this.game.galaxy ? this.game.galaxy.time : NaN, mode: 'G' });
    this.vm.pairsLua50();
    this.globals();
    installPersistence(this);
  }

  async fetchSources() {
    for (const inst of this.instances) if (inst.state !== 'over') this.source(inst.key);
    for (const inst of this.objectScripts?.values() || []) if (inst && inst.state !== 'over') this.source(inst.key);
    for (const [record] of this.objectScriptHolders()) this.source(moduleKey(objectScriptName(record.type)));
    while (this.pending.size) await Promise.all([...this.pending.values()]);
  }

  async initialize(warm = true) {
    this.brain = await readBrain(['BasicGalacticEquations'], [], []);
    const override = this.game.setup?.startingTechLevel;
    if (Number.isInteger(override) && override >= 0 && override < 6)
      for (const player of this.game.galaxy.players) player.tech = Math.max(0, Math.min(player.maxTech, override));
    const campaign = this.game.galaxy.campaign;
    for (const { file, faction } of campaignStoryPlots(this.game)) await this.readPlot(file, '', faction);
    if (this.index.has('GAMESCORING')) this.scoring = this.addScript('GameScoring', true);
    if (this.scoring) {
      this.scoring.initialCallbacks = [['Game_Mode_Starting_Event', ['Galactic', key(campaign.name)]]];
      await this.warmInstance(this.scoring);
    }
    for (const plot of this.plots.values()) this.startPlot(plot);
    if (!this.game.setup?.restore) this.techPending = true;
    if (warm) await this.warm();
    else this.unwarmed = true;
  }

  // What a script holds of an effect it hung on a planet.
  attachedEffect(effect) {
    const planet = this.planet(this.game.galaxy.planets[effect.planet]);
    return {
      __wrap: true,
      __name: 'GameObject',
      __effect: effect,
      Is_Valid: () => !effect.ended,
      Despawn: () => effect.end(),
      Get_Type: () => this.type(effect.type),
      Get_Owner: () => planet.Get_Owner(),
      Get_Position: () => planet.Get_Position(),
      __missing: this.absent('Effect')
    };
  }

  // The effect of a saved game hangs on its planet again; one that ends by itself is over by then.
  restoredEffect({ id, p, t, b, ended }) {
    const restored = (this.restoredEffects ||= new Map());
    if (!restored.has(id)) {
      const gone = { type: db.type(t), planet: p, ended: true, end() {} },
        effect = ended ? null : this.game.attachParticle?.(this.game.galaxy.planets[p], t, b);
      restored.set(id, this.attachedEffect(effect || gone));
    }
    return restored.get(id);
  }

  startPlot(plot) {
    for (const p of [plot, ...[...this.plots.values()].filter(q => q.parent === plot)])
      if (p?.scriptName && !p.instance) {
        const inst = (p.instance = this.addScript(p.scriptName));
        inst.plot = p;
        this.storyScripts.set(p, inst);
        for (const side of this.copySides(p)) this.linkCopy(inst, this.addScript(p.scriptName), side);
      }
  }

  copySides(plot) {
    const game = this.game;
    if (!game.setup?.net || !game.storyLocal || !game.isHuman) return [];
    if (plot.owner && game.isHuman(plot.owner)) return [];
    const main = key(game.storyLocal(plot.owner));
    return [...new Set((game.galaxy.humans || []).map(key))].filter(side => side && side !== main && game.isHuman(side));
  }

  linkCopy(main, copy, side) {
    copy.plot = main.plot;
    copy.side = side;
    copy.main = main;
    copy.ledger = new Map();
    copy.randoms = [];
    (main.copies ||= []).push(copy);
    this.vm.callHook = this.sideHook ||= (name, obj, args, f) => this.sideCall(name, obj, args, f);
    this.vm.randomHook = this.randomSideHook ||= () => this.sideRandom();
  }

  // Each copy runs the single-player story from one human faction's point of view.
  // Keep the scoring script and campaigns written for multiplayer on the full player list.
  campaignSide(instance) {
    if (!this.game.setup?.singlePlayerCampaign || !instance) return null;
    return instance.side || (instance.copies?.length ? key(this.game.storyLocal(instance.plot?.owner)) : null);
  }

  // Some persistent lines combine a shared caption and the next numeric value read by Lua.
  // Remember only adjacent reads and keep the literal parts for each faction.
  trackStoryValue(instance, name, value) {
    if (!this.campaignSide(instance)) return;
    const caption = instance.lastCaption;
    instance.lastCaption = null;
    if (typeof value === 'string' && value) {
      const reading = { name };
      (instance.valueReads ||= new Map()).set(value, reading);
      instance.lastCaption = reading;
    } else if (caption && Number.isSafeInteger(value)) {
      caption.numberName = name;
      caption.number = String(value);
    }
  }

  bindScreenValues(text) {
    const readings = this.current?.valueReads;
    if (!readings || text.duration !== -1 || text.remove || text.textId !== text.text) return;
    for (const [prefix, reading] of readings) {
      if (!text.text.startsWith(prefix + ' ')) continue;
      text.valueName = reading.name;
      text.suffix = text.text.slice(prefix.length);
      if (!reading.numberName) return;
      // Do not bind a digit inside a larger number, or guess between multiple numbers.
      const numbers = text.suffix.match(/-?[0-9]+(?:[.,][0-9]+)?/g);
      if (numbers?.length !== 1 || numbers[0] !== reading.number) return;
      const position = text.suffix.indexOf(reading.number);
      text.numberName = reading.numberName;
      text.separator = text.suffix.slice(0, position);
      text.suffix = text.suffix.slice(position + reading.number.length);
      return;
    }
  }

  sideCall(name, receiver, parameters, invoke) {
    const instance = this.current;
    if (instance?.checkedHuman && name === 'Find_Player') instance.checkedHuman = null;
    if (!instance || SIDE_LIVE.has(name)) return invoke(...parameters);
    if (receiver?.__name === 'GetCurrentTime') return invoke(...parameters);
    if (name === 'Is_Human' && this.campaignSide(instance)) {
      // The world still needs the actual roster for production and computer control.
      // A briefing following this check belongs to the player it tested.
      const human = invoke(...parameters);
      instance.checkedHuman = human ? key(receiver.__faction) : null;
      return instance.reader ? instance.reader === instance.checkedHuman : human;
    }
    if (name === 'Give_Money' && parameters[0] < 0 && !instance.actor && !this.sideContext) {
      // Upkeep scripts charge the local player, then loop over every other player as a computer.
      // Each seated faction pays its own bill, even if the other copies calculate a different amount.
      const side = this.campaignSide(instance);
      if (side && this.game.isHuman(receiver.__faction)) return key(receiver.__faction) === side ? invoke(...parameters) : undefined;
    }
    if (instance.side) return this.copyCall(instance, name, receiver, parameters, invoke);
    if (!instance.copies?.length || this.sideContext) return invoke(...parameters);
    const signature = this.callSig(name, receiver, parameters);
    if (signature === null) return invoke(...parameters);
    const entry = { sig: signature, t: this.serviceTime, displays: [], out: undefined },
      previous = this.recording,
      actorBefore = instance.actor;
    this.recording = entry;
    try {
      entry.out = invoke(...parameters);
    } finally {
      this.recording = previous;
    }
    if (instance.actor !== actorBefore) entry.actor = instance.actor ?? null;
    if (name === 'Get' && instance.reader && this.interfaceMessages?.has(String(parameters[0]))) entry.reader = instance.reader;
    for (const copy of instance.copies) {
      if (copy.state === 'over') continue;
      const list = copy.ledger.get(signature);
      if (list) list.push(entry);
      else copy.ledger.set(signature, [entry]);
    }
    return entry.out;
  }

  copyCall(instance, name, receiver, parameters, invoke) {
    const signature = this.sideContext ? null : this.callSig(name, receiver, parameters),
      list = signature === null ? null : instance.ledger.get(signature);
    if (list?.length) {
      const entry = list.shift();
      if (!list.length) instance.ledger.delete(signature);
      if (entry.actor !== undefined) instance.actor = entry.actor;
      if (entry.reader) instance.reader = entry.reader;
      if (name === 'Get' && receiver?.__name === 'GlobalValue') {
        const name = String(parameters[0]);
        this.trackStoryValue(instance, name, entry.out);
        if (!entry.out && this.scoringInboxes?.has(name) && this.values.get(name))
          (instance.busyInboxes ||= new Set()).add(name);
        else instance.busyInboxes?.delete(name);
      }
      for (const show of entry.displays) show(instance.side);
      for (const { request, event } of entry.dialogs || []) this.replayDialog(request, instance.side, event);
      return entry.out;
    }
    const previous = this.sideContext;
    this.sideContext = instance.side;
    try {
      return invoke(...parameters);
    } finally {
      this.sideContext = previous;
    }
  }

  sideRandom() {
    const inst = this.current;
    if (inst?.side && !this.sideContext && inst.randoms.length) return inst.randoms.shift();
    const r = simRandom();
    if (inst && !inst.side && inst.copies?.length && !this.sideContext)
      for (const copy of inst.copies) if (copy.state !== 'over') copy.randoms.push(r);
    return r;
  }

  // In multiplayer a player-agnostic script runs once for every human faction, each copy taking its own faction as
  // Find_Player("local"). A script's answer to one player's production (a choice popup it spawns for "local", TR's
  // fighter leader pick) belongs to the player who built it, whichever copy runs it: the scoring script passes the
  // production on to the other scripts through GlobalValue (a message naming the planet and the object type), and a
  // script that reads that message takes the builder as "local" until it clears the value again or its service ends.
  // Every copy then asks for the same player and the call is made once, for the builder.
  noteActor(owner, words) {
    if (!this.game.setup?.net || !this.game.isHuman?.(owner) || !this.scoring) return;
    const actors = (this.pendingActors ||= []);
    actors.push({ side: key(owner), words: words.map(key).filter(Boolean), until: (this.serviceTime ?? 0) + ACTOR_MESSAGE_SECONDS });
    if (actors.length > 64) actors.shift();
  }
  // A button can set a story flag whose handler posts a message through GlobalValue.
  // Remember the reader when scoring forwards that same message to the shared plot.
  noteInterfaceMessage(instance, name, value) {
    if (!instance || !this.game.setup?.singlePlayerCampaign || !this.game.setup.net) return;
    this.interfaceMessages?.delete(name);
    if (!value || typeof value !== 'string') return;
    const now = this.serviceTime;
    if (instance.scoring) {
      const pending = this.interfaceReplies?.get(value);
      if (pending && pending.until >= now) (this.interfaceMessages ||= new Map()).set(name, pending.side);
    } else if (instance.clickUntil >= now) {
      const side = this.campaignSide(instance);
      if (!side) return;
      const replies = (this.interfaceReplies ||= new Map());
      for (const [message, pending] of replies) if (pending.until < now) replies.delete(message);
      replies.set(value, { side, until: now + ACTOR_MESSAGE_SECONDS });
    }
  }

  // A faction copy can replay an empty read after another faction filled the slot.
  // Matching writes already share one call. Keep distinct messages in order until
  // scoring clears the slot, leaving ordinary campaign variables last-write-wins.
  setGlobalValue(name, value) {
    this.writeActor(name, value);
    const previous = this.values.get(name);
    if (this.game.setup?.net && typeof previous === 'string' && previous) {
      if (this.current?.scoring && value === '') {
        const inboxes = (this.scoringInboxes ||= new Map());
        if (!inboxes.has(name)) inboxes.set(name, []);
        value = inboxes.get(name).shift() ?? '';
      } else if (this.current?.busyInboxes?.delete(name) && typeof value === 'string' && value) {
        this.scoringInboxes.get(name).push(value);
        return;
      }
    }
    if (value == null) this.values.delete(name);
    else this.values.set(name, value);
  }

  writeActor(name, value) {
    this.noteInterfaceMessage(this.current, name, value);
    if (this.game.setup?.singlePlayerCampaign && this.current?.scoring && typeof value === 'string' && value)
      (this.scoringMessages ||= new Set()).add(name);
    else this.scoringMessages?.delete(name);
    const inst = this.current;
    if (inst && !inst.scoring && inst.actorKey === name) {
      inst.actor = null;
      inst.actorKey = null;
    }
    if (!this.valueActors?.size && !this.pendingActors?.length) return;
    this.valueActors?.delete(name);
    if (!inst?.scoring || typeof value !== 'string' || !this.pendingActors?.length) return;
    const now = this.serviceTime ?? 0;
    this.pendingActors = this.pendingActors.filter(actor => actor.until >= now);
    const text = key(value),
      actor = this.pendingActors.findLast(entry => entry.words.length && entry.words.every(word => text.includes(word)));
    if (actor) (this.valueActors ||= new Map()).set(name, actor.side);
  }
  readActor(name) {
    const inst = this.current,
      side = this.valueActors?.get(name);
    if (inst && this.interfaceMessages?.has(name)) inst.reader = this.interfaceMessages.get(name);
    if (!side || !inst || inst.scoring) return;
    inst.actor = side;
    inst.actorKey = name;
  }

  pruneLedger(inst) {
    const old = this.serviceTime - 1;
    for (const [sig, list] of inst.ledger) {
      while (list.length && list[0].t < old) list.shift();
      if (!list.length) inst.ledger.delete(sig);
    }
    if (inst.randoms.length > 256) inst.randoms.splice(0, inst.randoms.length - 256);
  }

  callSig(name, obj, args) {
    let s = name + '|' + this.sigOf(obj);
    for (const a of args) {
      const v = this.sigOf(a);
      if (v === null) return null;
      s += '|' + v;
    }
    if (name === 'Story_Event') {
      s += '|' + this.listenerState(args[0]);
      if (this.current?.reader) s += '|' + this.campaignSide(this.current);
    }
    return s;
  }

  sigOf(v, depth = 0) {
    if (v === undefined || v === null) return '~';
    const t = typeof v;
    if (t === 'string') return JSON.stringify(v);
    if (t === 'number' || t === 'boolean') return String(v);
    if (t === 'function' || v instanceof LuaRef) return null;
    if (v.__wrap) {
      const ids = (this.sigIds ||= new WeakMap());
      let id = ids.get(v);
      if (!id) ids.set(v, (id = this.sigSeq = (this.sigSeq || 0) + 1));
      return '#' + id;
    }
    if (depth > 4) return '?';
    const parts = [];
    for (const k of Array.isArray(v) ? v.keys() : Object.keys(v).sort()) {
      const x = this.sigOf(v[k], depth + 1);
      if (x === null) return null;
      parts.push(k + ':' + x);
    }
    return '{' + parts.join(',') + '}';
  }

  listenerState(name) {
    const want = key(name),
      out = [];
    for (const e of this.eventTypes.get('STORY_AI_NOTIFICATION') || [])
      if (e.params.some(x => key(x) === want)) out.push(JSON.stringify([e.reward, this.rewardsFor(e, this.current?.side)]));
    return out.join(';');
  }

  // The story flags (TRIGGER_AI) waiting for a faction's scripts to read with Check_Story_Flag.
  aiFlagIds(faction) {
    return [...(this.aiFlags.get(key(faction)) || [])];
  }

  // The story flag naming the mode a faction script is in now, found from the flags `ids` that choose its other modes
  // (see LuaVM.modeValue); null when the scripts keep no such mode.
  scriptModeFlag(ids) {
    if (!ids.length || !this.vm?.modeValue) return null;
    const value = this.vm.modeValue(ids.map(id => String(id).split('|')[0]));
    return value ? key(value) + '|' + String(ids[0]).split('|').slice(1).join('|') : null;
  }

  raiseAiFlags(faction, ids) {
    const id = key(faction),
      flags = this.aiFlags.get(id) || new Set();
    for (const flag of ids) flags.add(flag);
    this.aiFlags.set(id, flags);
  }

  hasSide(side) {
    if (this.instances.some(instance => instance.side === side && instance.state !== 'over')) return true;
    // A faction can have its own interactive XML plot without a Lua script.
    if (!this.game.setup?.singlePlayerCampaign) return false;
    return [...this.plots.values()].some(plot => key(plot.owner) === side && plot.events.size > 0);
  }

  asSide(side, fn) {
    if (!side || !this.instances.some(inst => inst.side)) return fn();
    const was = this.sideContext;
    this.sideContext = side;
    try {
      return fn();
    } finally {
      this.sideContext = was;
    }
  }

  show(kind, ...args) {
    this.present(() => presentCampaignEvent(this.game, kind, args), kind, args);
  }

  present(show, kind, args) {
    const game = this.game;
    const owner = this.sideContext || this.current?.side || this.firingPlot?.owner || this.current?.plot?.owner;
    const deliver = side => {
      if (kind) game.campaignEvents?.add(kind, args, { faction: game.storyLocal?.(side) || side });
      if (game.storyAudience ? game.storyAudience(side) : !side || key(side) === key(game.me)) show();
    };
    deliver(owner);
    if (this.recording && !this.sideContext) this.recording.displays.push(deliver);
  }

  newInstance(name, scoring = false) {
    return {
      name,
      key: moduleKey(name),
      scoring,
      state: 'new',
      env: null,
      thread: null,
      events: [],
      tags: [],
      history: [],
      values: new Map(),
      threads: [],
      next: 0,
      exit: false,
      initialized: false,
      starts: 0,
      needs: [],
      actor: null,
      actorKey: null
    };
  }

  addScript(name, scoring = false) {
    const inst = this.newInstance(name, scoring);
    this.instances.push(inst);
    this.source(inst.key);
    return inst;
  }

  source(name) {
    const requested = moduleKey(name),
      path = this.index.get(requested);
    const n = path ? moduleKey(key(path).replace(/^.*?\/SCRIPTS\//, '')) : requested;
    if (this.sources.has(n)) return this.sources.get(n);
    if (!path) {
      this.sources.set(n, null);
      return null;
    }
    if (!this.pending.has(n)) {
      const p = this.fetchSource(path.replace(/\\/g, '/'))
        .catch(error => {
          this.errors.set('Lua source: ' + path, String(error.message || error));
          return null;
        })
        .then(src => {
          if (src === null && !this.errors.has('Lua source: ' + path))
            this.errors.set('Lua source: ' + path, 'Indexed Lua source was not readable');
          this.sources.set(n, src);
          this.pending.delete(n);
          if (this.disposed || !src) return;
          let cached = this.prefetchCache.get(n);
          if (!cached || cached.src !== src) {
            cached = { src, targets: resolvePrefetchTargets(this.scriptIndex, extractPrefetchDeps(src)) };
            this.prefetchCache.set(n, cached);
          }
          for (const target of cached.targets) this.source(target);
        });
      this.pending.set(n, p);
    }
    return undefined;
  }

  fetchSource(path) {
    return new Promise((resolve, reject) => {
      this.sourceQueue.push({ path, resolve, reject });
      this.drainSources();
    });
  }
  drainSources() {
    while (this.activeSources < 8 && this.sourceQueue.length) {
      const job = this.sourceQueue.shift();
      this.activeSources++;
      fetchText(job.path)
        .then(job.resolve, job.reject)
        .finally(() => {
          this.activeSources--;
          this.drainSources();
        });
    }
  }

  clickFaction(name) {
    const want = key(name);
    for (const e of this.eventTypes.get('STORY_CLICK_GUI') || []) {
      if (
        !String(e.params[0] || '')
          .split(',')
          .some(n => key(n.trim()) === want)
      )
        continue;
      const inst = this.storyScripts.get(e.plot) || e.plot?.instance,
        src = (inst && this.sources.get(moduleKey(inst.key))) || (inst && this.source(inst.key));
      if (typeof src !== 'string') continue;
      const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const handler = src.match(new RegExp('\\b' + esc(e.name) + '\\s*=\\s*([A-Za-z_]\\w*)'));
      if (!handler) continue;
      const at = src.search(new RegExp('function\\s+' + esc(handler[1]) + '\\s*\\('));
      if (at < 0) continue;
      const end = src.indexOf('\nfunction ', at + 1),
        body = src.slice(at, end < 0 ? undefined : end);
      for (const m of body.matchAll(/\b[A-Za-z_]\w*\s*=\s*(?:[\w.:]+\s*\(\s*)?"([A-Za-z0-9_]+)"/g)) {
        const f = db.faction(m[1]);
        if (f) return f.name;
      }
    }
    return null;
  }

  heard() {
    const owner = this.sideContext || this.current?.side || (this.firingPlot?.owner ?? this.current?.plot?.owner);
    return this.game.storyAudience ? this.game.storyAudience(owner) : true;
  }
  speechQueued(name) {
    if (this.game.setup?.net) (this.speechDone ||= []).push(name);
    else {
      // lines still playing are saved, so STORY_SPEECH_DONE still comes after a load or a battle
      const list = (this.speaking ||= []);
      list.push(name);
      if (list.length > 16) list.shift();
    }
  }
  speechFinished(name) {
    const i = this.speaking ? this.speaking.findIndex(n => key(n) === key(name)) : -1;
    if (i >= 0) this.speaking.splice(i, 1);
  }

  absent(kind) {
    return name =>
      /^[A-Z]/.test(name) && !engineLacksMethod(kind, name) ? (...args) => this.unsupported(kind + '.' + name, args) : undefined;
  }
  unsupported(name) {
    this.missing.set(name, (this.missing.get(name) || 0) + 1);
  }

  globals() {
    const vm = this.vm,
      game = this.game,
      self = this;
    for (const n of ['_ScriptMessage', '_OuputDebug', '_MessagePopup']) vm.global(n, () => {});
    // The engine appends each line to the named file (starting it afresh on the first write of a session); we keep
    // the lines per file name, as battle scripts do.
    this.messages = new Map();
    vm.global('_CustomScriptMessage', (file, text) => {
      const k = String(file || '');
      let l = this.messages.get(k);
      if (!l) this.messages.set(k, (l = []));
      if (l.length < 20000) l.push(String(text));
    });
    vm.global('DumpCallStack', () => '');
    vm.global('GetThreadID', () => this.current?.running?.id || 0);
    vm.global('_ScriptExit', () => {
      if (this.current) this.current.exit = true;
    });
    vm.global('Get_Game_Mode', () =>
      game.modeSuspended && game.linkedMission && !game.linkedMission.popped
        ? game.linkedMission.request.mode === 'space'
          ? 'Space'
          : 'Land'
        : 'Galactic'
    );
    vm.global('Is_Multiplayer_Mode', () => !!game.setup?.net);
    vm.global(
      'WeightedTypeList',
      (this.weightedTypes = {
        __wrap: true,
        __name: 'WeightedTypeList',
        Create: () => {
          const types = [],
            add = (name, weight) => {
              const t = name?.__type || db.type(String(name));
              if (t) types.push([t, +weight || 0]);
            };
          return {
            __wrap: true,
            __name: 'WeightedTypeList',
            __weighted: types,
            Is_Valid: () => true,
            Add_Type: add,
            Parse: (names, weights) => {
              if (Array.isArray(names)) names.forEach((n, i) => add(n, Array.isArray(weights) ? weights[i] : weights));
              else {
                const parts = String(names || '')
                  .split(',')
                  .map(x => x.trim());
                if (Array.isArray(weights)) parts.forEach((n, i) => add(n, weights[i]));
                else for (let i = 0; i + 1 < parts.length; i += 2) add(parts[i], parts[i + 1]);
              }
            },
            Get_Count: () => types.length,
            Get_Weight: name => types.find(([t]) => t === (name?.__type || db.type(String(name))))?.[1] || 0,
            Get_Type_At: i => (types[+i - 1] ? self.type(types[+i - 1][0]) : undefined),
            __missing: this.absent('WeightedTypeList')
          };
        },
        __missing: this.absent('WeightedTypeList')
      })
    );
    vm.global('Is_Campaign_Game', () => true);
    vm.global('Enable_AI_Fleet_Pathfinders', on => {
      if (game.galaxy) game.galaxy.aiPathfinders = !!on;
    });
    vm.global(
      'DiscreteDistribution',
      (this.distributions = {
        __wrap: true,
        __name: 'DiscreteDistribution',
        __missing: this.absent('DiscreteDistribution'),
        Create: () => {
          const items = [];
          return {
            __wrap: true,
            __name: 'DiscreteDistribution',
            __dist: items,
            Is_Valid: () => true,
            __missing: this.absent('DiscreteDistribution'),
            Insert: (value, weight) => {
              items.push([value, Math.max(0, +weight || 0)]);
            },
            Sample: () => {
              let sum = 0;
              for (const [, x] of items) sum += x;
              let r = simRandom() * sum;
              for (const [v, x] of items) {
                r -= x;
                if (r <= 0) return v;
              }
              return items.length ? items[items.length - 1][0] : undefined;
            }
          };
        }
      })
    );
    vm.global('StringCompare', (a, b) => key(a) === key(b));
    vm.global('GetCurrentTime', {
      __wrap: true,
      __name: 'GetCurrentTime',
      __call: () => Math.fround(Math.fround(Math.floor(this.luaTime() * 30 + 1e-6)) * Math.fround(1 / 30)),
      Frame: () => Math.fround(Math.fround(Math.floor(this.luaTime() * 30 + 1e-6)) * Math.fround(1 / 30)),
      Galactic_Time: () => Math.fround(Math.fround(Math.floor(this.luaTime() * 30 + 1e-6)) * Math.fround(1 / 30))
    });
    vm.global('GlobalValue', {
      __wrap: true,
      __name: 'GlobalValue',
      Get: k => {
        this.current?.busyInboxes?.delete(String(k));
        this.readActor(String(k));
        const value = this.values.get(String(k));
        this.trackStoryValue(this.current, String(k), value);
        // A missing value must still supply an argument to tonumber(GlobalValue.Get(...)).
        return value ?? null;
      },
      Set: (name, value) => this.setGlobalValue(String(name), value)
    });
    vm.global('GameRandom', {
      __wrap: true,
      __name: 'GameRandom',
      __call: (first, second) => this.galacticRandom.integer(first, second),
      Free_Random: (a, b) => Math.floor(a + simRandom() * (b - a + 1)),
      Get_Float: (first, second) => this.galacticRandom.float(first, second)
    });
    vm.global('Find_Object_Type', name => this.type(db.type(String(name || ''))));
    // Compatibility for scripts that pass unit names to global build controls.
    for (const [command, enable] of [['Lock_Unit', false], ['Unlock_Unit', true]]) {
      vm.global(command, (player, name) => {
        if (player?.__faction && typeof name === 'string') this.tech(player.__faction, db.type(name), enable);
      });
    }
    vm.global('Find_Player', name =>
      this.player(
        key(name) === 'LOCAL'
          ? this.current?.actor ||
              this.current?.side ||
              (game.storyLocal ? game.storyLocal(this.current?.plot?.owner) : game.me || game.galaxy.active)
          : name
      )
    );
    const findPlanet = name => game.galaxy.planets.find(p => key(p.name) === key(name));
    vm.global('FindTarget', {
      __wrap: true,
      __name: 'FindTarget',
      __call: (owner, equation, flags, probability, range) =>
        game.ai?.findTarget(owner?.__faction, equation, flags, probability, null, null, range),
      Reachable_Target: (owner, equation, flags, reach, probability, target, range) =>
        game.ai?.findTarget(owner?.__faction, equation, flags, probability, target?.__planet || target?.__object?.planet, reach, range)
    });
    vm.global('FindPlanet', {
      __wrap: true,
      __name: 'FindPlanet',
      __call: name => this.planet(findPlanet(name)),
      Get_All_Planets: () => game.galaxy.planets.filter(p => !p.background).map(p => this.planet(p))
    });
    vm.global('Get_Story_Plot', name => this.plotWrapper(name));
    vm.global('Story_Event', name => this.signal('STORY_AI_NOTIFICATION', name));
    // What a script shows in answer to one player's click (a menu opening, a label, a highlight) is drawn on that
    // player's screen only. Enabling a button stays shared: it decides whether a click is carried out at all.
    const controls = scriptControls(game);
    const bindControl = (luaName, method) => vm.global(luaName, (...values) => {
      const shared = method === 'enable';
      const pid = shared ? undefined : game.uiPid;
      const faction = shared || pid != null ? undefined : this.sideContext || this.current?.side;
      game.campaignEvents?.add('control', [method, ...values], { pid, faction });
      if (!shared && (game.scriptUI?.elsewhere?.() || (faction && game.storyAudience && !game.storyAudience(faction)))) return;
      return controls[method](...values);
    });
    bindControl('GUI_Component_Visibility', 'visibility');
    bindControl('GUI_Component_Enable', 'enable');
    bindControl('GUI_Component_Text', 'text');
    bindControl('GUI_Component_Color', 'color');
    bindControl('GUI_Text_Color', 'textColor');
    bindControl('GUI_Component_Blink', 'blink');
    bindControl('GUI_Component_Flash', 'flash');
    bindControl('GUI_Component_Stop_Flash', 'stopFlash');
    bindControl('GUI_Component_Play_Anim', 'play');
    bindControl('GUI_Component_Stop_Anim', 'stopAnim');
    bindControl('GUI_Button_Icon', 'icon');
    vm.global('Check_Story_Flag', (player, name, target, clear) => {
      const flags = this.aiFlags.get(key(player?.__faction)),
        id = key(name) + '|' + key(target?.__planet?.name || target?.__object?.type.name);
      const result = !!flags?.has(id);
      if (result && clear) flags.delete(id);
      // A script can flush its outgoing messages over several updates when the cycle changes.
      if (result && this.current && this.clickFlags?.delete(key(player.__faction) + '|' + id))
        this.current.clickUntil = this.serviceTime + 1;
      return result;
    });
    vm.global('Create_Position', (x, y, z = 0) => this.position(x, y, z));
    vm.global('Add_Radar_Blip', planet => {
      if (planet?.__planet) this.show('radar', planet.__planet.index, true, -1);
    });
    vm.global('Remove_Radar_Blip', planet => {
      if (planet?.__planet) this.show('radar', planet.__planet.index, false);
    });
    vm.global('Lock_Controls', on => {
      game.controlsLocked = on !== false && on !== 0;
    });
    vm.global('GetNextStarbaseType', planet => this.nextBase(planet?.__planet, true));
    vm.global('GetNextGroundbaseType', planet => this.nextBase(planet?.__planet, false));
    vm.global('WaitForGroundbase', (planet, level) => {
      const p = planet?.__planet,
        want = Math.max(0, Math.min(5, +level || 0)),
        done = () => !!p && groundLevel(p, p.owner) >= want;
      return { __wrap: true, __name: 'BlockingStatus', Is_Valid: () => true, IsFinished: done, Result: done };
    });
    vm.global('WaitForStarbase', (planet, level) => {
      const p = planet?.__planet,
        want = Math.max(0, Math.min(5, +level || 0)),
        done = () => !!p && (p.spaceLevel || 0) >= want && (want > 0 || !!p.station);
      return { __wrap: true, __name: 'BlockingStatus', Is_Valid: () => true, IsFinished: done, Result: done };
    });
    vm.global('Find_Path', (player, from, to) => {
      const a = from?.__planet,
        b = to?.__planet;
      if (!a || !b) return undefined;
      const path = findPath(game.galaxy, a.index, b.index);
      return path ? [a, ...path.map(i => game.galaxy.planets[i])].map(p => this.planet(p)) : [];
    });
    vm.global('Add_Planet_Highlight', (planet, id) => {
      if (planet?.__planet) this.show('highlight', planet.__planet.index, true, String(id));
    });
    vm.global('Remove_Planet_Highlight', id => this.show('highlight', null, false, String(id)));
    vm.global('Game_Message', name => {
      const text = db.t(String(name));
      this.present(() => game.message?.(text), 'message', [text]);
    });
    vm.global('Play_Bink_Movie', name => {
      if (game.net) return playForPlayers(this, 'scriptMovie', String(name)).status;
      return (
        game.playScriptMovie?.(name) ?? {
          __wrap: true,
          __name: 'BinkMovieBlockStatus',
          Is_Valid: () => true,
          IsFinished: () => true,
          Result: () => true
        }
      );
    });
    vm.global('Stop_Bink_Movie', () => {
      if (game.net) stopForPlayers(this);
      else game.storyMovie?.stop();
    });
    vm.global('Play_Music', name => {
      this.show('music', String(name));
    });
    vm.global('Stop_All_Music', () => {
      this.show('stopMusic');
    });
    vm.global('Cancel_Fast_Forward', () => {
      game.setFastForward?.(false);
    });
    vm.global('Add_Objective', (id, flag) => {
      if (typeof id !== 'string' || typeof flag !== 'boolean') throw new Error('Add_Objective -- expected a text id and a boolean');
      this.objectives.add(id, flag);
    });
    vm.global('Resume_Mode_Based_Music', () => {
      this.show('modeMusic');
    });
    vm.global('Remove_All_Text', () => this.show('removeText'));
    vm.global('Stop_All_Speech', () => this.show('stopSpeech'));
    vm.global('Suspend_AI', on => {
      game.suspendAI = on !== false && on !== 0;
    });
    vm.global('Find_First_Object', name => {
      const planet = findPlanet(name);
      return planet ? this.planet(planet) : this.object(this.firstStoryObject(key(name?.__type?.name || name)));
    });
    vm.global('Find_All_Objects_Of_Type', (...filters) => this.findAll(filters));
    vm.global('Spawn_Unit', (type, where, owner) => {
      const object = this.spawn(type, where, owner);
      return object ? [this.object(object)] : undefined;
    });
    vm.global('Create_Generic_Object', (type, where, owner) => this.createGeneric(type, where, owner));
    vm.global('Assemble_Fleet', list => this.fleet(list));
    vm.global('EvaluatePerception', (name, owner, location) => {
      const p = location?.__planet || location?.__object?.planet;
      if (key(name) === 'ENEMY_PRESENT')
        return p ? (this.objects().some(o => o.planet === p && this.player(o.owner)?.Is_Enemy(owner)) ? 1 : 0) : 0;
      if (game.ai?.plans.ready && game.ai.shared?.eq.has(key(name))) return game.ai.evaluate(name, owner?.__faction, p);
      if (!this.brain?.eq.has(key(name))) return self.unsupported('EvaluatePerception:' + name);
      const ownerKey = key(owner?.__faction);
      let reason = this.reasonCache.get(ownerKey);
      if (!reason) {
        reason = new Reason(this.brain);
        reason.see = (variable, params, target) => this.perception(variable, params, owner, target);
        this.reasonCache.set(ownerKey, reason);
      }
      return reason.fn(key(name), { key: p?.index ?? '', planet: p, object: location?.__object });
    });
    for (const name of [
      'Allow_Localized_SFX',
      'Play_SFX_Event',
      'Set_Cinematic_Camera_Key',
      'Set_Cinematic_Target_Key',
      'Transition_Cinematic_Camera_Key',
      'Transition_Cinematic_Target_Key',
      'Start_Cinematic_Camera',
      'End_Cinematic_Camera',
      'Fade_Screen_In',
      'Fade_Screen_Out',
      'Letter_Box_In',
      'Letter_Box_Out',
      'Point_Camera_At',
      'Enable_Fog',
      'Force_Weather'
    ])
      vm.global(name, (...args) => self.unsupported(name, args));
  }

  type(t) {
    if (!t) return undefined;
    let wrapper = this.types.get(t);
    if (!wrapper) {
      wrapper = {
        __wrap: true,
        __type: t,
        __name: t.name,
        ...typeFacts(t),
        Is_Build_Locked: player => {
          const p = this.game.galaxy.players.find(x => key(x.faction) === key(player?.__faction));
          if (!p) return false;
          const listed = list => (list || []).some(n => key(n) === key(t.name));
          return listed(p.lockedTypes) || (t.bool('Build_Initially_Locked') && !listed(p.unlockedTypes));
        },
        __missing: this.absent('Type')
      };
      this.types.set(t, wrapper);
    }
    return wrapper;
  }

  player(name) {
    const faction = db.faction(String(name || ''));
    if (!faction) return undefined;
    const id = key(faction.name);
    if (this.players.has(id)) return this.players.get(id);
    const data = () => this.game.galaxy.players.find(p => key(p.faction) === id);
    const f = {
      __wrap: true,
      __name: faction.name,
      __faction: faction.name,
      Is_Valid: () => true,
      Get_Faction_Name: () => id,
      Get_Name: () => faction.name,
      Get_ID: () => [...db.factions.values()].indexOf(faction),
      Get_Team: () => {
        const p = data();
        return p ? (p.team ?? this.game.galaxy.players.indexOf(p)) : -1;
      },
      Get_Clan_ID: () => (data() ? (data().clan ?? -1) : -1),
      Get_GameSpy_Stats_Player_ID: () => -1,
      Is_Human: () => (this.game.isHuman ? this.game.isHuman(id) : id === key(this.game.me || this.game.galaxy.active)),
      Is_Neutral: () => faction.bool('Is_Neutral'),
      Set_Black_Market_Tutorial: on => {
        const p = data();
        if (p) p.blackMarketTutorial = !!on;
      },
      Set_Sabotage_Tutorial: on => {
        const p = data();
        if (p) p.sabotageTutorial = !!on;
      },
      Enable_Advisor_Hints: (mode, on) => {
        const p = data(),
          name = { GALACTIC: 'Galactic', SPACE: 'Space', LAND: 'Land' }[key(mode)];
        if (p && name) advisorHints(p)[name] = !!on;
      },
      Get_Credits: () => data()?.credits || 0,
      Give_Money: n => {
        const p = data();
        if (p) {
          adjustCredits(this.game.galaxy, p.faction, +n || 0, true);
          if (D.on)
            this.dbg(
              'changes',
              p.faction,
              ((+n || 0) < 0 ? 'takes ' : 'gives ') + Math.abs(+n || 0) + ' credits (now ' + Math.round(p.credits) + ')'
            );
        }
      },
      Get_Tech_Level: () => data()?.tech || 0,
      Give_Random_Sliceable_Tech: () => this.randomSliceableTech(data()),
      Set_Tech_Level: level => {
        const p = data();
        if (!p || typeof level !== 'number') return;
        raiseTech(this.game, p.faction, level);
      },
      Get_Difficulty: () => ({ easy: 'Easy', normal: 'Normal', hard: 'Hard' })[level(data()?.difficulty || this.game.setup?.difficulty)],
      Lock_Tech: type => this.tech(faction.name, type?.__type, false),
      Unlock_Tech: type => this.tech(faction.name, type?.__type, true),
      Is_Enemy: other => {
        const set = diplomacy(id, other?.__faction);
        return set !== undefined ? set === 1 : faction.list('Enemies').some(n => key(n) === key(other?.__faction));
      },
      Is_Ally: other => {
        if (id === key(other?.__faction)) return true;
        const set = diplomacy(id, other?.__faction);
        return set !== undefined ? set === 0 : faction.list('Allies').some(n => key(n) === key(other?.__faction));
      },
      Make_Ally: other => {
        if (!other?.__faction) return;
        setRelation(this.game.galaxy, id, other.__faction, 0);
        this.game.ai?.invalidate?.();
      },
      Make_Enemy: other => {
        if (!other?.__faction) return;
        setRelation(this.game.galaxy, id, other.__faction, 1);
        this.game.ai?.invalidate?.();
      },
      __missing: this.absent('Player')
    };
    this.players.set(id, f);
    return f;
  }

  randomSliceableTech(player) {
    if (!player) return null;
    const rows = [];
    let total = 0;
    for (const type of slicePool(this.game.galaxy, player, false)) {
      const weight = Math.fround(1 / type.num('Slice_Cost_Credits', 0));
      if (!(weight > 0)) continue;
      total = Math.fround(total + weight);
      rows.push([type, total]);
    }
    if (!rows.length) {
      if ((player.tech || 0) !== 0 || player.maxTech <= 0) return null;
      raiseTech(this.game, player.faction, 1);
      return this.randomSliceableTech(player);
    }
    const r = engineRoll(0, total, simRandom),
      pick = (rows.find(([, at]) => r <= at) || rows[rows.length - 1])[0];
    if (rows.length === 1) {
      if (player.tech < player.maxTech) raiseTech(this.game, player.faction, player.tech + 1);
    } else if (!(player.unlockedTypes ||= []).some(n => key(n) === key(pick.name))) player.unlockedTypes.push(pick.name);
    return this.type(pick);
  }

  position(x, y, z = 0) {
    return {
      __wrap: true,
      __name: 'Position',
      __pos: true,
      x,
      y,
      z,
      Is_Valid: () => true,
      Get_XYZ: () => new Multi(x, y, z),
      __missing: this.absent('Position')
    };
  }
  tech(owner, type, enable) {
    const player = this.game.galaxy.players.find(p => key(p.faction) === key(owner));
    if (!player || !type) return;
    const add = enable ? 'unlockedTypes' : 'lockedTypes',
      remove = enable ? 'lockedTypes' : 'unlockedTypes';
    const name = key(type.name);
    const listed = player[add].includes(name);
    if (listed && !player[remove].includes(name)) return;
    if (!listed) player[add].push(name);
    this.reasonCache.clear();
    if (D.on) this.dbg('changes', player.faction, (enable ? 'unlocks ' : 'locks ') + type.name);
    player[remove] = player[remove].filter(n => key(n) !== name);
  }
  perception(variable, params, owner, target) {
    const name = key(variable),
      type = target.object?.type || target.planet?.type,
      g = this.game.galaxy,
      p = target.planet;
    let parameters = this.parameterCache.get(params);
    if (!parameters) {
      parameters = {
        types: typeParam(params),
        categories: catParam(params),
        factions: params.filter(([n]) => /^Parameter_Faction$/i.test(n)).map(([, v]) => key(v))
      };
      this.parameterCache.set(params, parameters);
    }
    const { types, categories, factions } = parameters;
    if (name === 'VARIABLE_TARGET.TYPE.ISTYPE') return types.some(n => n === key(type?.name)) ? 1 : 0;
    if (name === 'VARIABLE_TARGET.TYPE.ISCATEGORY') return categories?.some(n => type?.categories().has(n)) ? 1 : 0;
    const at = (object, friendly = true) =>
      (!p || object.planet === p) && (friendly ? key(object.owner) === key(owner?.__faction) : owner?.Is_Enemy(this.player(object.owner)));
    const matching = object =>
      (!types.length || types.includes(key(object.type.name))) && (!categories || categories.some(c => object.type.categories().has(c)));
    if (name === 'VARIABLE_TARGET.MAXGROUNDBASELEVEL') return target.planet?.type.num('Max_Ground_Base_Level', 0) || 0;
    if (name === 'VARIABLE_TARGET.MAXSTRUCTURESLOTSUNNORMALIZED') return p ? planetMaxGroundSlots(p) : 0;
    if (name === 'VARIABLE_TARGET.MAXSTARBASELEVEL') return target.planet ? planetMaxStarbase(target.planet, 0) : 0;
    if (name === 'VARIABLE_SELF.TECHLEVEL') return owner?.Get_Tech_Level() || 0;
    if (name === 'VARIABLE_SELF.CREDITS') return owner?.Get_Credits() || 0;
    if (name === 'VARIABLE_SELF.GROSSINCOMEUNNORMALIZED') return playerIncome(g, owner?.__faction);
    if (name === 'VARIABLE_SELF.PLANETSCONTROLLEDUNNORMALIZED')
      return g.planets.filter(p => !p.background && key(p.owner) === key(owner?.__faction)).length;
    if (name === 'VARIABLE_SELF.ISFACTION')
      return params.some(([n, v]) => /Parameter_(Faction|Faction_Name)/i.test(n) && key(v) === key(owner?.__faction)) ? 1 : 0;
    if (name === 'VARIABLE_SELF.ISDIFFICULTY')
      return params.some(([, v]) =>
        key(v).includes(key(this.game.setup?.difficulty === 'medium' ? 'Normal' : this.game.setup?.difficulty || 'Normal'))
      )
        ? 1
        : 0;
    if (name === 'VARIABLE_TARGET.BASEINCOME') return planetCreditValue(p);
    if (name === 'VARIABLE_TARGET.INCOMEUNNORMALIZED') return p ? planetIncome(g, p) : 0;
    if (name === 'VARIABLE_TARGET.GROUNDBASELEVELUNNORMALIZED') return p ? groundLevel(p, p.owner) : 0;
    if (name === 'VARIABLE_TARGET.STARBASELEVELUNNORMALIZED' || name === 'VARIABLE_TARGET.STARBASELEVEL') return p?.spaceLevel || 0;
    if (name === 'VARIABLE_TARGET.MAXSTARBASELEVELUNNORMALIZED') return p ? planetMaxStarbase(p, 0) : 0;
    if (name === 'VARIABLE_TARGET.OPENSTRUCTURESLOTSUNNORMALIZED')
      return p ? Math.max(0, planetMaxGroundSlots(p, 0) - p.groundStructures.length) : 0;
    if (name === 'VARIABLE_TARGET.HASSTRUCTURE') return this.objects().some(o => at(o) && matching(o)) ? 1 : 0;
    if (name === 'VARIABLE_TARGET.ACTIVETRADEROUTES') {
      if (!p) return 0;
      const routes = g.routes.filter(r => r.a === p.index || r.b === p.index),
        source = this.player(p.owner);
      return routes.length
        ? routes.filter(r => source?.Is_Ally(this.player(g.planets[r.a === p.index ? r.b : r.a].owner))).length / routes.length
        : 0;
    }
    if (name === 'VARIABLE_TARGET.TRADEROUTES') {
      const counts = g.planets.map(() => 0);
      for (const r of g.routes) {
        counts[r.a]++;
        counts[r.b]++;
      }
      const maximum = Math.max(0, ...counts);
      return p && maximum ? counts[p.index] / maximum : 0;
    }
    if (name === 'VARIABLE_TARGET.ISCONNECTEDTO') {
      const destinations = params.filter(([n]) => /Parameter_(Type|Planet|Location)/i.test(n)).map(([, v]) => key(v));
      if (!p) return 0;
      const seen = new Set([p.index]),
        queue = [p.index];
      for (let i = 0; i < queue.length; i++) {
        const at = queue[i];
        if (destinations.includes(key(g.planets[at].name))) return 1;
        for (const link of g.links?.[at] || []) {
          const next = typeof link === 'number' ? link : link.to;
          if (next != null && !seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }
      return 0;
    }
    const presence = /^VARIABLE_TARGET\.(FRIENDLYFORCE|ENEMYFORCE)\.HAS(SPACE|GROUND)FORCE$/.exec(name);
    if (presence) {
      if (!p) return 0;
      const friendly = presence[1] === 'FRIENDLYFORCE',
        space = presence[2] === 'SPACE';
      const matches = who =>
        (friendly ? owner?.Is_Ally(this.player(who)) : owner?.Is_Enemy(this.player(who))) &&
        (!factions.length || factions.includes(key(who)));
      return space
        ? +g.fleets.some(
            f => f.planet === p.index && !f.leg && matches(f.owner) && f.units.some(u => !u.dead && !strategicStealth(u, f.owner))
          )
        : +p.garrison.some(u => !u.dead && matches(u.owner));
    }
    if (name === 'VARIABLE_TARGET.FRIENDLYFORCE.HASGROUNDUNITSBITFIELD')
      return this.objects().some(o => at(o) && forceKind(o.type) === 'company' && matching(o)) ? 1 : 0;
    if (name === 'VARIABLE_TARGET.FRIENDLYFORCE.HASSPACEUNITSBITFIELD')
      return this.objects().some(o => at(o) && ['starship', 'squadron'].includes(forceKind(o.type)) && matching(o)) ? 1 : 0;
    if (name === 'VARIABLE_TARGET.ISOWNEDBYSELF') return key(target.planet?.owner) === key(owner?.__faction) ? 1 : 0;
    const flag = /^VARIABLE_STORYFLAG\[([^\]]+)\]$/i.exec(variable);
    if (flag) return +this.flags.get(flag[1]) || 0;
    // Variable_Self asks about everything the player owns, not just the target planet; the AI's own
    // perception handles it (completion, planet counts), with a plain count across the player's worlds as fallback.
    const selfStructure = /^VARIABLE_SELF\.(STRUCTURECOUNT|HASSTRUCTURE)$/.exec(name);
    if (selfStructure) {
      const mind = !this.askingMind && owner?.__faction && this.game.ai?.perceiver?.(owner.__faction);
      if (mind) {
        this.askingMind = true;
        try {
          const value = mind.read(variable, params, target);
          if (Number.isFinite(+value)) return +value;
        } catch {
        } finally {
          this.askingMind = false;
        }
      }
      const count = this.objects().filter(o => key(o.owner) === key(owner?.__faction) && matching(o)).length;
      return selfStructure[1] === 'STRUCTURECOUNT' ? count : +(count > 0);
    }
    if (/\.STRUCTURECOUNT$/.test(name)) {
      return this.objects().filter(
        o =>
          (!target.planet || o.planet === target.planet) &&
          key(o.owner) === key(owner?.__faction) &&
          (!types.length || types.includes(key(o.type.name))) &&
          (!categories || categories.some(n => o.type.categories().has(n)))
      ).length;
    }
    const mind = !this.askingMind && owner?.__faction && this.game.ai?.perceiver?.(owner.__faction);
    if (mind) {
      this.askingMind = true;
      try {
        const value = mind.read(variable, params, target);
        if (Number.isFinite(+value)) return +value;
      } catch {
      } finally {
        this.askingMind = false;
      }
    }
    this.unsupported('Perception.' + variable);
    return 0;
  }
  // A story can restore a FindTarget result before the first plan is loaded.
  planningTarget(planet) {
    if (!planet) return undefined;
    let wrapper = this.planningTargets.get(planet);
    if (!wrapper) {
      wrapper = {
        ...this.planet(planet),
        __name: 'AITarget ' + planet.name,
        __aitarget: true,
        Get_Game_Object: () => this.planet(planet)
      };
      this.planningTargets.set(planet, wrapper);
    }
    return wrapper;
  }
  planet(p) {
    if (!p) return undefined;
    let wrapper = this.planets.get(p);
    if (!wrapper) {
      wrapper = {
        __wrap: true,
        __name: p.name,
        __planet: p,
        Force_Test_Space_Conflict: () => {
          const moved = replaceFirstFleet(this.game.galaxy, p);
          if (!moved) return undefined;
          this.game.fleetView?.(moved)?.catch?.(() => {});
          this.game.mergeFleets?.();
          const orbit = this.game.galaxy.fleets.find(f => f.units.includes(moved.units[0]));
          return orbit ? this.game.battles?.testSpace(p.index, orbit.owner) : undefined;
        },
        Is_Valid: () => true,
        Get_Type: () => this.type(p.type),
        Get_Owner: () => this.ownerPlayer(p.owner),
        Get_Position: () => this.position(...p.pos),
        Get_Distance: (...targets) => targets.length === 1 ? storyDistance(p.pos, targets[0]) : undefined,
        Get_Planet_Location: () => wrapper,
        Get_Parent_Object: () => undefined,
        Is_Category: category => p.type.categories().has(key(category)),
        Get_Next_Starbase_Type: () => this.nextBase(p, true),
        Get_Affiliated_Indigenous_Type: player => {
          const faction = key(player?.__faction),
            friend = name => allied(faction, name);
          let best,
            most = -Infinity;
          for (const [name, count] of p.type.tuples('Potential_Indigenous_Power')) {
            const t = db.type(name);
            if (t && t.list('Affiliation').some(friend) && +count > most) {
              most = +count;
              best = t;
            }
          }
          return best ? this.type(best) : undefined;
        },
        Get_Game_Object: () => wrapper,
        Get_Starbase_Level: () => p.spaceLevel || 0,
        Get_Groundbase_Level: () => p.groundLevel || 0,
        Get_Final_Blow_Player: () => this.player(p.finalBlowOwner || this.neutralOwner()),
        Is_Planet_Destroyed: () => !!p.destroyed,
        Is_Corrupted: () => (p.currentCorruption ?? -1) !== -1,
        Get_Is_Planet_AI_Usable: () =>
          !p.background && !p.destroyed && !p.restricted && (this.game.galaxy.autoReveal !== false || planetRevealed(p)),
        Change_Owner: owner => {
          if (owner?.__faction) {
            const old = planetFactionChange(this.game, p, owner.__faction);
            this.planetCaptured(p, old);
            if (D.on) this.dbg('changes', owner.__faction, nameOf(p) + ' given to ' + owner.__faction + (old ? ' (was ' + old + ')' : ''));
          }
        },
        // takes the planet's model off the map; its name and its lanes stay, as in the original game
        Hide: hidden => {
          p.modelHidden = hidden !== false;
        },
        Attach_Particle_Effect: (type, bone) => {
          const effect = this.game.attachParticle?.(p, type?.__name ?? type, typeof bone === 'string' ? bone : null);
          return effect && this.attachedEffect(effect);
        },
        __missing: this.absent('Planet')
      };
      this.planets.set(p, wrapper);
    }
    return wrapper;
  }

  // Every filter must hold: a player, an object type, or text that names properties or categories (any of those listed
  // will do) or else one object type. A player's objects include the fleets themselves and the planets.
  findAll(filters) {
    if (!filters.length || filters.some(filter => filter === undefined || filter === null)) return [];
    const { galaxy } = this.game;
    let faction,
      typeName;
    const checks = [];
    for (const filter of filters) {
      if (filter.__faction) {
        const owner = (faction = key(filter.__faction));
        checks.push((type, holder) => key(holder) === owner);
        continue;
      }
      const names = filter.__type ? [] : String(filter).split(/[|,\s]+/).filter(Boolean);
      if (isPropertyList(names)) checks.push(type => names.some(name => typeHasProperty(type, name)));
      else if (isCategoryList(names)) checks.push(type => names.some(name => type.categories().has(key(name))));
      else if (typeName === undefined) typeName = key(filter.__type?.name || filter);
      else if (typeName !== key(filter.__type?.name || filter)) return [];
    }
    const passes = (type, owner) => !!type && checks.every(check => check(type, owner)),
      index = this.objectIndex(),
      units = typeName !== undefined ? index.byType.get(typeName) || [] : faction !== undefined ? index.byOwner.get(faction) || [] : index.list,
      // a company that carries no category itself is found by the soldiers and vehicles in it
      found = units.flatMap(object => {
        if (passes(object.type, object.owner)) return [object];
        if (typeName !== undefined) return [];
        return [...new Set(object.type.list('Company_Units').map(key))]
          .map(name => db.type(name))
          .filter(type => passes(type, object.owner))
          .map(type => this.member(object, type));
      }),
      fleetType = db.type('Galactic_Fleet'),
      fleets =
        fleetType && (typeName === undefined || typeName === key(fleetType.name))
          ? galaxy.fleets.filter(fleet => fleet.units.some(unit => !unit.dead) && passes(fleetType, fleet.owner))
          : [],
      planets = galaxy.planets.filter(planet => (typeName === undefined || key(planet.name) === typeName) && passes(planet.type, planet.owner));
    return [
      ...byBirth(found).map(object => this.object(object)),
      ...fleets.map(fleet => this.galacticFleet(fleet)),
      ...planets.map(planet => this.planet(planet))
    ];
  }

  firstStoryObject(typeName) {
    const matches = this.objectIndex().byType.get(typeName);
    // Production reports can wait in a script queue while other factions finish the same item.
    // Use the planet named in the active report, even when the buyer is computer controlled.
    if (matches?.length > 1 && this.scoringMessages?.size && this.current?.valueReads) {
      for (const [message, reading] of this.current.valueReads) {
        if (!this.scoringMessages.has(reading.name) || this.values.get(reading.name) !== message) continue;
        const names = key(message).split(/[^A-Z0-9_]+/);
        if (!names.includes(typeName)) continue;
        const local = matches.find(object => names.includes(key(object.planet?.type?.name)));
        if (local) return local;
      }
    }
    return matches?.[0];
  }

  objectIndex() {
    const list = this.objects();
    if (this.indexed?.list === list) return this.indexed;
    const byType = new Map(),
      byOwner = new Map(),
      add = (m, k, o) => {
        const a = m.get(k);
        if (a) a.push(o);
        else m.set(k, [o]);
      };
    for (const o of list) {
      add(byType, key(o.type.name), o);
      add(byOwner, key(o.owner), o);
    }
    for (const o of list)
      for (const n of new Set(o.type.list('Company_Units').map(key)))
        if (n !== key(o.type.name) && db.type(n)) add(byType, n, this.member(o, db.type(n)));
    return (this.indexed = { list, byType, byOwner });
  }
  member(company, type) {
    const members = (this.members ||= new WeakMap());
    let byType = members.get(company);
    if (!byType) members.set(company, (byType = new Map()));
    let m = byType.get(type);
    if (!m) {
      const record = company.record || company;
      m = {
        type,
        record,
        company,
        get owner() {
          return company.owner;
        },
        set owner(v) {
          company.owner = v;
        },
        get planet() {
          return company.planet;
        },
        set planet(v) {
          company.planet = v;
        },
        get pos() {
          return company.pos;
        },
        get dead() {
          return !!(company.dead || record.dead);
        },
        set dead(v) {
          if (v) company.dead = true;
        }
      };
      byType.set(type, m);
    }
    return m;
  }

  generatedSave(plot) {
    return generatedPlotSave(plot);
  }
  restoreGenerated(saved) {
    return restoreGeneratedPlot(this, saved);
  }
  objects() {
    if (this.objectCache) return this.objectCache;
    const out = this.created.filter(o => !o.dead);
    for (const p of this.game.galaxy.planets) {
      for (const record of [...(p.groundStructures || []), ...(p.orbitalStructures || []), ...(p.garrison || [])]) {
        if (record.dead) continue;
        const wrapper = this.object(record, p);
        if (wrapper) out.push(wrapper.__object);
      }
    }
    for (const fleet of this.game.galaxy.fleets)
      for (const record of fleet.units) {
        if (record.dead) continue;
        const wrapper = this.object(record, this.game.galaxy.planets[fleet.planet], shipOwner(record, fleet));
        if (wrapper) out.push(wrapper.__object);
      }
    return (this.objectCache = out);
  }
  dbg(kind, faction, text) {
    const i = this.current,
      g = this.game.galaxy,
      side = g.players.find(p => key(p.faction) === key(faction)) || { faction };
    D.log(
      kind,
      'G',
      g.time,
      who(side),
      (i && i.name ? i.name + ': ' : '') + text,
      !i ? 'story' : i.plan ? 'plan' : i.freeStore ? 'freestore' : 'story'
    );
  }
  spawn(type, where, owner) {
    const t = type?.__type || db.type(String(type || '')),
      planet = where?.__planet || where?.__object?.planet;
    if (!t || !planet || !owner?.__faction) return undefined;
    this.objectCache = null;
    this.reasonCache.clear();
    this.game.ai?.dropMinds?.();
    const fleets = this.game.galaxy.fleets,
      firstNewFleet = fleets.length;
    const record = placeStartingForce(planet, owner.__faction, t, fleets);
    if (record) {
      markerSpawned(this.game, record, owner.__faction, planet);
      record.born ??= SPAWN_BIRTH + (this.births = (this.births || 0) + 1);
      this.game.victory?.heroSpawned(t, owner.__faction);
    }
    if (D.on)
      this.dbg(
        'spawn',
        owner.__faction,
        record ? 'spawned ' + nameOf(record) + ' at ' + nameOf(planet) : 'could not spawn ' + t.name + ' at ' + nameOf(planet)
      );
    for (let i = firstNewFleet; i < fleets.length; i++)
      this.game.fleetView?.(fleets[i])?.catch?.(error => this.errors.set('Spawn_Unit model', error.message));
    const spawned = record && this.object(record, planet, owner.__faction).__object;
    if (record || forceKind(t) === 'station') constructStory(this, t, owner.__faction, planet);
    return spawned;
  }
  spawnReward(p, owner) {
    const g = this.game.galaxy,
      type = db.type(String(p[0] || '').trim());
    if (!type) return false;
    const real = g.planets.filter(q => !q.background);
    let named = null;
    if (String(p[1] || '').trim()) {
      named = real.find(q => key(q.type.name) === key(p[1])) || real.find(q => key(q.owner) === key(owner)) || null;
      if (!named) return false;
    }
    if (!named) return false;
    const held = q => key(q.owner) === key(owner),
      orbitOwner = q => {
        if (q.station && (q.spaceLevel || 0) > 0) return q.stationOwner || q.owner;
        const here = g.fleets.filter(f => f.planet === q.index && f.units.length);
        return (here.find(f => !f.leg) || here[0])?.owner ?? null;
      },
      clear = q => {
        const o = orbitOwner(q);
        return !o || key(o) === key(owner);
      },
      nearest = test => {
        let best = null,
          d = Infinity;
        for (const q of real) {
          if (!test(q)) continue;
          const dd = q.pos.reduce((s, n, k) => s + (n - named.pos[k]) ** 2, 0);
          if (dd < d) [best, d] = [q, dd];
        }
        return best;
      };
    let at = held(named) ? named : nearest(held);
    if (!at) return false;
    const o = orbitOwner(at);
    if (o && key(o) !== key(owner)) {
      const alt = held(named) && clear(named) ? named : nearest(q => held(q) && clear(q));
      if (alt) at = alt;
    }
    const count = String(p[2] ?? '').trim() ? parseInt(p[2], 10) || 0 : 1;
    if (count < 1) return false;
    const fleets = g.fleets,
      first = fleets.length;
    let made = 0;
    for (let i = 0; i < count; i++) {
      const record = placeStartingForce(at, owner, type, fleets);
      if (!record) continue;
      made++;
      this.game.victory?.heroSpawned(type, owner);
      this.game.ai?.freeStores?.get(key(owner))?.add(record);
      const fleet = fleets.find(f => f.units.includes(record));
      showPlayers(this.game, owner, 'heroReturned', at.index, owner, fleet ? fleet.slot ?? 0 : null);
      showPlayers(this.game, owner, 'radar', at.index, true, 1.5);
    }
    for (let i = first; i < fleets.length; i++) this.game.fleetView?.(fleets[i])?.catch?.(() => {});
    const moved = replaceFirstFleet(g, at);
    if (moved) {
      this.game.fleetView?.(moved)?.catch?.(() => {});
      this.game.mergeFleets?.();
    }
    const orbit = moved && g.fleets.find(f => f.units.includes(moved.units[0]));
    if (orbit) {
      this.fleetEntered(orbit, at);
      for (const pulled of pullIn(g, at.index, orbit)) this.fleetEntered(pulled, at);
      this.game.battles?.arrive(orbit, at.index);
    }
    this.objectCache = null;
    this.reasonCache.clear();
    this.game.ai?.dropMinds?.();
    for (let i = 0; i < made; i++) constructStory(this, type, owner, at);
    return made > 0;
  }
  createGeneric(type, where, owner) {
    const t = type?.__type || db.type(String(type || '')),
      planet = where?.__planet || where?.__object?.planet;
    const pos = where?.__pos ? [where.x, where.y, where.z] : where?.__object?.pos || planet?.pos;
    if (!t || !owner?.__faction || !pos) return undefined;
    const object = { type: t, owner: owner.__faction, planet: planet || null, pos: pos.slice(), dead: false };
    this.created.push(object);
    this.objectCache = null;
    return this.object(object);
  }
  object(record, planet = record?.planet, owner = record?.owner) {
    if (!record) return undefined;
    let result = this.objectWrappers.get(record);
    if (result) {
      if (planet) result.__object.planet = planet;
      if (owner) result.__object.owner = owner;
      // a refit gives a ship another type
      if (result.__object.record === record) result.__object.type = record.carries || record.type;
      return result;
    }
    const object =
      record.planet || record.pos
        ? record
        : { record, type: record.carries || record.type, owner: owner || planet?.owner, planet, dead: false };
    if (record.noAI) object.noAI = true;
    result = {
      __wrap: true,
      __name: object.type.name,
      __object: object,
      Is_Valid: () => !object.dead && !record.dead,
      Get_Type: () => this.type(object.type),
      Get_Owner: () => this.ownerPlayer(object.owner),
      // changes owner where it is (galacticowner.js); a ship stays in its fleet
      Change_Owner: player => {
        if (!player?.__faction || object.dead || record.dead || !object.planet) return;
        changeGalacticOwner(this.game, record, player.__faction);
        if (record.stationPlanet) record.stationPlanet.stationOwner = player.__faction;
        object.owner = player.__faction;
        this.objectCache = null;
      },
      Get_Planet_Location: () => this.planet(object.planet),
      Get_Game_Scoring_Type: () => this.type(record.carries || object.type),
      Get_Final_Blow_Player: () => this.player(object.finalBlowOwner || this.neutralOwner()),
      Force_Test_Space_Conflict: () => (object.planet ? this.game.battles?.testSpace(object.planet.index, object.owner) : undefined),
      Get_Position: () => this.position(...(object.pos || object.planet?.pos || [0, 0, 0])),
      Get_Distance: (...targets) => !object.dead && targets.length === 1 ? storyDistance(object.pos || object.planet?.pos, targets[0]) : undefined,
      Get_Game_Object: () => result,
      Service_Wrapper: () => {},
      Is_Category: category => object.type.categories().has(key(category)),
      Has_Property: name => typeHasProperty(object.type, name),
      Contains_Hero: () => this.containedHeroes(object).length > 0,
      Get_Contained_Heroes: () => this.containedHeroes(object).map(o => this.object(o)),
      Contains_Object_Type: type => this.containsType(object.type, type),
      Has_Ability: () => false,
      Is_Ability_Ready: () => false,
      Is_Ability_Active: () => false,
      Is_Ability_Autofire: () => false,
      Get_AI_Power_Vs_Unit: () => strategicPower(object.type),
      Can_Garrison_Fire: () => false,
      Show_Emitter: () => {},
      Set_Targeting_Stickiness_Time_Threshold: () => {},
      Set_Prefer_Ground_Over_Space: () => {},
      Set_All_Abilities_Autofire: () => {},
      Cancel_Ability: () => {},
      Is_Transport: () => forceKind(object.type) === 'company',
      Can_Land_On_Planet: target => {
        const p = target?.__planet;
        return (
          !!p &&
          forceKind(object.type) === 'company' &&
          surfaceReachable(p) &&
          planetAllowsCompany(p, object.type) &&
          p.garrison.length < db.constants.num('Max_Ground_Forces_On_Planet', 10)
        );
      },
      Get_Garrisoned_Units: () => [],
      Prevent_AI_Usage: on => {
        // kept on the galaxy record too, so the save and the return from a battle keep it
        object.noAI = !!on;
        if (on) record.noAI = true;
        else delete record.noAI;
      },
      Mark_Parent_Mode_Object_For_Death: () => {
        object.deleteAfterBattle = true;
      },
      Despawn: () => this.despawn(object),
      Activate_Ability: filter => {
        this.activate(object, filter);
      },
      Set_Check_Contested_Space: on => {
        record.checkContestedSpace = !!on;
      },
      Override_Max_Speed: scale => {
        const k = +scale;
        if (Number.isFinite(k) && k > 0) record.speedScale = k;
        else delete record.speedScale;
      },
      Get_Parent_Object: () => {
        const g = this.game.galaxy,
          f = g.fleets.find(x => x.units.includes(record));
        if (f) return this.galacticFleet(f);
        return object.planet ? this.planet(object.planet) : undefined;
      },
      __missing: this.absent('Object')
    };
    this.objectWrappers.set(record, result);
    if (object !== record) this.objectWrappers.set(object, result);
    return result;
  }
  containedHeroes(object) {
    const t = object.type,
      hero = x => x.bool('Is_Named_Hero') || x.bool('Is_Generic_Hero');
    if (hero(t)) return [object];
    return [...new Set(t.list('Company_Units').map(key))]
      .map(n => db.type(n))
      .filter(x => x && hero(x))
      .map(x => this.member(object, x));
  }
  containsType(t, wanted) {
    const name = key(wanted?.__type?.name || wanted);
    if (!name) return false;
    const seen = new Set(),
      walk = x => {
        if (!x || seen.has(x)) return false;
        seen.add(x);
        if (key(x.name) === name) return true;
        return [...x.list('Company_Units'), ...x.list('Squadron_Units')].some(n => walk(db.type(n)));
      };
    return walk(t);
  }
  nextBase(p, space) {
    if (!p) return undefined;
    const owner = space ? p.stationOwner || p.owner : p.owner,
      current = space ? p.station : p.groundStructures?.find(u => !u.dead && key(u.type.tag) === 'GROUNDBASE')?.type;
    let next = current ? db.type(current.str('Next_Level_Base')) : null;
    if (!current) {
      const faction = key(db.faction(owner)?.name);
      const base = space
        ? { REBEL: 'Rebel_Star_Base_1', EMPIRE: 'Empire_Star_Base_1' }[faction]
        : { REBEL: 'Rebel_Ground_Base_1', EMPIRE: 'Empire_Ground_Base_1', PIRATES: 'Pirate_Ground_Base_1' }[faction];
      next = base ? db.type(base) : null;
    }
    if (!next) return undefined;
    const max = space ? planetMaxStarbase(p) : p.type.num('Max_Ground_Base', 5);
    return next.num('Base_Level', 0) > max ? undefined : this.type(next);
  }
  despawn(object) {
    this.objectCache = null;
    this.reasonCache.clear();
    this.game.ai?.dropMinds?.();
    object.dead = true;
    const record = object.record || object;
    record.dead = true;
    const planet = record.stationPlanet;
    if (planet) {
      if (this.scriptStations?.get(planet) !== record || planet.station !== record.type) return;
      this.stationChanged(planet, planet.station, null);
      planet.station = null;
      planet.stationOwner = null;
      planet.spaceLevel = 0;
      this.scriptStations.delete(planet);
      return;
    }
    if (record.memberOf) {
      if (this.memberCache?.get(record.memberOf)?.some(m => !m.dead)) return;
      return this.despawn(record.memberOf);
    }
    const g = this.game.galaxy;
    for (const p of g.planets)
      for (const list of ['groundStructures', 'orbitalStructures', 'garrison']) {
        const index = p[list]?.indexOf(record);
        if (index < 0) continue;
        if (list !== 'garrison') markerDespawned(this.game, record, p);
        p[list].splice(index, 1);
      }
    for (let i = g.fleets.length - 1; i >= 0; i--) {
      const fleet = g.fleets[i],
        index = fleet.units.indexOf(record);
      if (index >= 0) fleet.units.splice(index, 1);
      if (!fleet.units.length) {
        const view = this.game.fleetViews?.get(fleet);
        if (view?.inst?.root) this.game.scene?.remove(view.inst.root);
        this.game.fleetViews?.delete(fleet);
        g.fleets.splice(i, 1);
      }
    }
  }
  // The script object of a fleet on the galaxy map: always the same one for the same fleet, with the units the fleet
  // holds at the moment of the call.
  galacticFleet(fleet) {
    let wrapper = this.fleetWrappers.get(fleet);
    if (wrapper) return wrapper;
    const { galaxy } = this.game,
      fleetType = db.type('Galactic_Fleet'),
      planetOf = () => (fleet.leg ? undefined : galaxy.planets[fleet.planet]),
      units = () =>
        fleet.units.filter(unit => !unit.dead).map(unit => this.object(unit, planetOf(), shipOwner(unit, fleet)).__object),
      position = () => planetOf()?.pos || this.game.fleetViews?.get(fleet)?.pos;
    wrapper = this.fleet([], fleet, units);
    Object.assign(wrapper, {
      Is_Valid: () => galaxy.fleets.includes(fleet) && fleet.units.some(unit => !unit.dead),
      Get_Owner: () => this.ownerPlayer(fleet.owner),
      Get_Planet_Location: () => this.planet(planetOf()),
      Get_Parent_Object: () => this.planet(planetOf()),
      Is_Category: category => !!fleetType?.categories().has(key(category)),
      Get_Position: () => {
        const at = position();
        return at ? this.position(...at) : undefined;
      },
      Get_Distance: (...targets) => (targets.length === 1 && position() ? storyDistance(position(), targets[0]) : undefined),
      // Only the fleet changes hands; the ships in it stay with their owner until they are given away themselves.
      Change_Owner: player => {
        if (!player?.__faction || !wrapper.Is_Valid()) return;
        for (const unit of fleet.units) {
          const owner = shipOwner(unit, fleet);
          if (key(owner) === key(player.__faction)) delete unit.owner;
          else unit.owner = owner;
        }
        fleet.owner = player.__faction;
        this.objectCache = null;
        this.game.ai?.invalidate?.();
      },
      Despawn: () => {
        for (const unit of units()) this.despawn(unit);
      }
    });
    if (fleetType) wrapper.Get_Type = () => this.type(fleetType);
    this.fleetWrappers.set(fleet, wrapper);
    return wrapper;
  }
  fleet(list, galactic = null, contents = null) {
    const listed = (Array.isArray(list) ? list : []).map(o => o?.__object).filter(Boolean);
    const members = contents || (() => listed);
    const home = () => galactic || this.game.galaxy.fleets.find(f => members().some(o => f.units.includes(o.record || o)));
    return {
      __wrap: true,
      __name: 'Fleet',
      __force: true,
      get __objects() {
        return members();
      },
      Is_Valid: () => members().some(o => !(o.dead || o.record?.dead)),
      Get_Unit_Table: () => members().filter(o => !(o.dead || o.record?.dead)).map(o => this.object(o)),
      Get_Type: () => {
        const live = members().filter(o => !(o.dead || o.record?.dead)),
          squad = live.length === 1 && forceKind(live[0].type) === 'squadron';
        return this.type(squad ? live[0].type : db.type('Galactic_Fleet') || live[0]?.type);
      },
      Contains_Hero: () => members().some(o => !(o.dead || o.record?.dead) && this.containedHeroes(o).length),
      Get_Contained_Heroes: () => members().filter(o => !(o.dead || o.record?.dead)).flatMap(o => this.containedHeroes(o).map(h => this.object(h))),
      Contains_Object_Type: type => members().some(o => !(o.dead || o.record?.dead) && this.containsType(o.type, type)),
      Destroy_Contained_Objects: fraction => {
        const live = members().filter(o => !(o.dead || o.record?.dead)),
          keep = Math.round((1 - Math.max(0, Math.min(1, +fraction || 0))) * live.length);
        for (let n = live.length; n > keep; n--) this.despawn(live.splice(Math.floor(simRandom() * live.length), 1)[0]);
      },
      Get_Owner: () => this.player(members()[0]?.owner),
      Get_Planet_Location: () => this.planet(members()[0]?.planet),
      Activate_Ability: filter => {
        for (const o of members()) this.activate(o, filter);
      },
      Move_To: target => this.moveFleet(members(), target),
      Can_Move: () => {
        const f = home();
        return f ? !f.leg && f.planet >= 0 : undefined;
      },
      Get_Parent_Object: () => {
        const f = home();
        if (f) return f.leg ? undefined : this.planet(this.game.galaxy.planets[f.planet]);
        return this.planet(members()[0]?.planet);
      },
      Invade: () => {
        const f = home(),
          g = this.game.galaxy;
        if (!f || f.leg) return false;
        const p = g.planets[f.planet];
        if (!p || !f.units.some(u => !u.dead && forceKind(u.carries || u.type) === 'company')) return false;
        return !!this.game.land?.(f, p.index);
      },
      __missing: this.absent('Fleet')
    };
  }
  moveFleet(objects, target) {
    const g = this.game.galaxy,
      to = target?.__planet || target?.__object?.planet;
    if (!to) return undefined;
    const records = new Set(objects.filter(o => !o.dead).map(o => o.record || o));
    const held = g.fleets.filter(f => !f.leg && f.planet >= 0 && f.units.some(u => records.has(u)));
    if (!held.length) return undefined;
    const fleet = held[0];
    for (const other of held.slice(1)) {
      if (other.planet !== fleet.planet || key(other.owner) !== key(fleet.owner)) continue;
      const moving = other.units.filter(u => records.has(u));
      other.units = other.units.filter(u => !records.has(u));
      fleet.units.push(...moving);
    }
    g.fleets = g.fleets.filter(f => f.units.length);
    const from = fleet.planet;
    if (fleet.planet !== to.index && !orderMove(g, fleet, to.index)) return undefined;
    if (D.on)
      this.dbg(
        'move',
        fleet.owner,
        'fleet of ' + group([...records]) + (from !== to.index ? ' from ' + nameOf(g.planets[from]) : '') + ' to ' + nameOf(to)
      );
    return this.moveBlock(
      objects.filter(o => !o.dead),
      to.index,
      g.time || 0,
      fleet
    );
  }
  // The block a fleet's Move_To hands BlockOnCommand. It is saved with the thread that waits on it, so a game saved
  // while a scripted fleet is under way (Thrawn's attacks on Saleucami and Ryloth) waits on the same move after a load.
  moveBlock(objects, to, born, fleet = null) {
    const g = this.game.galaxy,
      records = new Set(objects.map(o => o.record || o)),
      holders = () => g.fleets.filter(f => f.units.some(u => records.has(u) && !u.dead));
    const arrived = () => holders().some(f => !f.leg && f.planet === to),
      gone = () => !holders().some(f => f.leg || f.planet === to || f === fleet);
    return {
      __wrap: true,
      __name: 'Block',
      __moveBlock: { objects, to, born },
      Is_Valid: () => true,
      IsFinished: () => (g.time || 0) > born && (arrived() || gone()),
      Result: () => arrived()
    };
  }
  presentTypes(planet) {
    const g = this.game.galaxy,
      out = new Set();
    for (const f of g.fleets) if (f.planet === planet.index && !f.leg) for (const u of f.units) if (!u.dead) addTypes(out, u);
    for (const u of [...planet.garrison, ...planet.groundStructures, ...planet.orbitalStructures]) if (!u.dead) addTypes(out, u);
    if (planet.station) out.add(key(planet.station.name));
    return out;
  }
  fleetArrival(fleet, planet) {
    const live = fleet.units.filter(u => !u.dead);
    const types = new Set();
    for (const u of live) addTypes(types, u);
    return { live, object: { owner: fleet.owner, types, count: live.length, raid: fleet.raid === planet.index } };
  }
  fleetHeroes(live) {
    const out = [];
    for (const u of live) {
      const type = u.carries || u.type;
      if (type.bool('Is_Named_Hero')) out.push(type.name);
      for (const n of [...type.list('Company_Units'), ...type.list('Squadron_Units')]) {
        const member = db.type(n);
        if (member && (member.bool('Is_Named_Hero') || member.bool('Is_Generic_Hero'))) out.push(member.name);
      }
    }
    return out;
  }
  fleetEntered(fleet, planet) {
    const { live, object } = this.fleetArrival(fleet, planet);
    this.mods?.tell('On_Fleet_Arrived', this.planet(planet), this.player(fleet.owner), fleet.units.map(record => this.object(record, planet, shipOwner(record, fleet))));
    this.signalArrival('STORY_ENTER', planet, object);
    for (const hero of this.fleetHeroes(live)) this.signalHero('STORY_MOVE', hero, planet);
  }
  entryAllowed(fleet, planet) {
    const { live, object } = this.fleetArrival(fleet, planet),
      waiting = type => (this.eventTypes.get(type) || []).filter(e => this.waiting(e));
    if (waiting('STORY_ENTER').some(e => this.arrivalMatches(e, planet, object))) return true;
    // Stealth agents can reach a restricted world for corruption before it opens to ordinary fleets.
    const player = this.game.galaxy.players?.find(player => key(player.faction) === key(fleet.owner));
    if (
      !player?.tutorial &&
      live.length &&
      live.every(unit => strategicStealth(unit, fleet.owner)) &&
      ![...object.types].some(name => db.type(name)?.bool('Is_Named_Hero'))
    ) return true;
    const heroes = this.fleetHeroes(live);
    if (heroes.length && waiting('STORY_MOVE').some(e => heroes.some(h => this.heroMatches(e, h, planet)))) return true;
    return live.some(u => u.carries) && waiting('STORY_LAND_ON').some(e => this.arrivalMatches(e, planet, object));
  }
  // Before an invasion lands, the original game asks the story whether a waiting STORY_LAND_ON or STORY_DEPLOY whose
  // reward is LINK_TACTICAL names this planet. STORY_LAND_ON is checked for each troop that is not a named hero. For
  // STORY_DEPLOY, the troop's type or a hero in its company must also be the named hero (Urai Fen at Saleucami,
  // Tyber Zann at Hypori). When one matches, there is no land battle: the landing is told to the story, whose
  // LINK_TACTICAL starts the story battle with the troops still in orbit. When none matches but such an event waits
  // for the planet itself (its hero not along), the invasion is turned back and the story hears STORY_INVASION_BOUNCED.
  invasionLinked(planet, records) {
    const at = key(planet.type?.name),
      links = type => (this.eventTypes.get(type) || []).filter(e => e.reward === 'LINK_TACTICAL' && this.waiting(e)),
      landOn = links('STORY_LAND_ON').filter(e => split(e.params[0]).some(n => key(n) === at)),
      deploy = links('STORY_DEPLOY').filter(e => split(e.params[1]).some(n => key(n) === at));
    if (!landOn.length && !deploy.length) return null;
    const heroes = rec => this.fleetHeroes([rec]),
      takes = rec =>
        (landOn.length > 0 && !(rec.carries || rec.type).bool('Is_Named_Hero')) ||
        heroes(rec).some(h => deploy.some(e => this.heroMatches(e, h, planet)));
    if (!records.some(takes)) {
      this.signalArrival('STORY_INVASION_BOUNCED', planet);
      return 'bounced';
    }
    for (const rec of records) {
      const types = new Set();
      addTypes(types, rec);
      this.signalArrival('STORY_LAND_ON', planet, { owner: rec.owner, types, count: 1, raid: false });
      for (const h of heroes(rec)) this.signalHero('STORY_DEPLOY', h, planet);
    }
    return 'linked';
  }
  invasionBounced(planet) {
    const names = new Set([key(planet.type?.name), key(planet.name)]);
    const e = (this.eventTypes.get('STORY_INVASION_BOUNCED') || []).find(
      e =>
        this.waiting(e) &&
        String(e.params[0] || '')
          .split(/[\s,]+/)
          .some(n => names.has(key(n)))
    );
    if (!e) return false;
    this.fire(e);
    return true;
  }
  fleetBounced(fleet, planet) {
    this.signalArrival('STORY_FLEET_BOUNCED', planet, this.fleetArrival(fleet, planet).object, fleet.owner);
  }
  unitLanded(planet, unit) {
    const types = new Set();
    addTypes(types, unit);
    this.signalArrival('STORY_LAND_ON', planet, { owner: unit.owner, types, count: 1, raid: false });
    const type = unit.carries || unit.type;
    if (type.bool('Is_Named_Hero')) this.signalHero('STORY_DEPLOY', type.name, planet);
  }
  abilityLanded(planet, actor) {
    const record = actor.record || actor;
    this.signalArrival('STORY_LAND_ON', planet);
    this.signalHero('STORY_DEPLOY', (record.carries || record.type)?.name, planet);
  }
  activate(object, filter) {
    return groundActivated(this.game, object, filter, (actor, ability) => this.neutralize(actor, ability));
  }
  neutralize(object, ability) {
    const g = this.game.galaxy,
      planet = g.planets[object.planet?.index ?? object.planet];
    if (!planet || !ability || object.dead || object.record?.dead) return false;
    // Scripts can activate the same unit again before the first answer arrives.
    // Keep its original offer, including its rolled prices and respawn times.
    if (this.choices?.size) {
      const record = object.record || object;
      for (const choice of this.choices.values())
        if ((choice.object.record || choice.object) === record) return true;
    }
    const rows = this.neutralizeRows(object, ability, planet),
      owner = g.players.find(p => key(p.faction) === key(object.owner));
    const human = this.game.isHuman ? this.game.isHuman(object.owner) : key(object.owner) === key(this.game.me || g.active);
    if (!rows.length || (this.game.setup?.net && !rows.some(row => row.valid))) {
      if (human) showPlayers(this.game, object.owner, 'sound', 'GUI_Bad_Sound');
      return false;
    }
    const choose = row => this.neutralizeExecute(object, ability, planet, row);
    if (!human) {
      const affordable = rows.filter(r => r.valid && owner && owner.credits >= r.cost);
      return affordable.length ? choose(affordable[Math.floor(simRandom() * affordable.length)]) : false;
    }
    if (this.game.setup?.net) {
      const id = (this.choiceId = (this.choiceId || 0) + 1);
      (this.choices ||= new Map()).set(id, { object, ability, planet, rows, owner: key(object.owner) });
      this.showNextChoice();
      return true;
    }
    this.popup.open(rows, choose);
    return true;
  }
  removeChoice(id) {
    this.choices.delete(id);
    if (this.openChoice === id) {
      this.openChoice = null;
      this.popup.close();
    }
  }
  showNextChoice() {
    // Prune on every peer before looking at the local window. Another order may
    // have consumed the activator of a queued or already displayed choice.
    for (const [id, choice] of this.choices)
      if (choice.object?.dead || choice.object?.record?.dead) this.removeChoice(id);
    if (this.openChoice != null) return;
    const owner = key(this.game.localFaction ?? this.game.me);
    for (const [id, choice] of this.choices) {
      if (choice.owner !== owner) continue;
      this.openChoice = id;
      const answer = (index, gui) => this.game.order({ c: 'choice', id, index, gui });
      this.popup.open(
        choice.rows,
        (row, gui) => {
          const index = Number.isInteger(row?.key) ? row.key : choice.rows.indexOf(row);
          if (!choice.rows[index]?.valid) return false;
          answer(index, gui);
          return true;
        },
        { cancel: gui => answer(-1, gui) }
      );
      break;
    }
  }
  neutralizeAnswer(faction, id, index, gui) {
    const choice = this.choices?.get(id);
    if (!choice || key(faction) !== choice.owner || (index >= 0 && !choice.rows[index]?.valid)) return;
    this.removeChoice(id);
    if (choice.object?.dead || choice.object?.record?.dead) return this.showNextChoice();
    if (index >= 0) this.neutralizeExecute(choice.object, choice.ability, choice.planet, choice.rows[index]);
    if (gui && NeutralizeShell.control(gui, index >= 0)) this.clickGUI(gui);
    this.showNextChoice();
  }
  heroTypes(type) {
    const members = [...type.list('Company_Units'), ...type.list('Squadron_Units')].map(n => db.type(n)).filter(Boolean);
    return (members.length ? members : [type]).filter(t => t.bool('Is_Named_Hero') || t.bool('Is_Generic_Hero'));
  }
  neutralizeRows(object, ability, planet) {
    const hunterMajor = this.heroTypes(object.type).some(t => t.bool('Is_Named_Hero')),
      yes = v => /^(yes|true|1)$/i.test(String(v || '').trim()),
      rows = [];
    for (const o of this.objects()) {
      if (o.dead || o.planet !== planet || key(o.owner) === key(object.owner) || o === object) continue;
      for (const type of this.heroTypes(o.type)) {
        const major = type.bool('Is_Named_Hero');
        const valid =
          yes(ability.val(major ? 'Can_Neutralize_Major_Heroes' : 'Can_Neutralize_Minor_Heroes', 'No')) &&
          type.bool(hunterMajor ? 'Can_Be_Neutralized_By_Major_Heroes' : 'Can_Be_Neutralized_By_Minor_Heroes', true);
        rows.push({
          object: o,
          type,
          major,
          valid,
          ownerTime: this.respawnRoll(ability, 'Owner_Respawn_Time_In_Secs'),
          targetTime: this.respawnRoll(ability, 'Target_Respawn_Time_In_Secs'),
          cost: Math.round(this.neutralizeCost(ability, planet, o, type, major))
        });
      }
    }
    const siphoner = planet.creditSiphonOwner,
      siphonType = planet.creditSiphonType && db.type(planet.creditSiphonType);
    if (
      siphoner &&
      siphoner !== -1 &&
      siphonType &&
      !allied(siphoner, object.owner)
    ) {
      const major = siphonType.bool('Is_Named_Hero'),
        valid =
          yes(ability.val(major ? 'Can_Neutralize_Major_Heroes' : 'Can_Neutralize_Minor_Heroes', 'No')) &&
          siphonType.bool(hunterMajor ? 'Can_Be_Neutralized_By_Major_Heroes' : 'Can_Be_Neutralized_By_Minor_Heroes', true),
        target = { owner: siphoner, type: siphonType };
      rows.push({
        object: target,
        siphon: true,
        type: siphonType,
        major,
        valid,
        ownerTime: this.respawnRoll(ability, 'Owner_Respawn_Time_In_Secs'),
        targetTime: this.respawnRoll(ability, 'Target_Respawn_Time_In_Secs'),
        cost: Math.round(this.neutralizeCost(ability, planet, target, siphonType, major))
      });
    }
    return rows;
  }
  respawnRoll(ability, tag) {
    const [lo, hi = lo] = String(ability.val(tag, '') || '')
      .split(/[\s,]+/)
      .map(parseFloat)
      .filter(Number.isFinite);
    if (!(lo > 0) || !(hi > 0)) return 0;
    const a = Math.min(lo, hi),
      b = Math.max(lo, hi);
    return Math.fround((b - a) * (Math.floor(simRandom() * 32768) / 32767) + a);
  }
  neutralizeCost(ability, planet, target, type, major) {
    const curve = (tag, x) => {
      const v = String(ability.val(tag, '') || '')
          .split(/[\s,]+/)
          .map(parseFloat)
          .filter(Number.isFinite),
        pts = [];
      for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]);
      if (!pts.length) return 0;
      if (x <= pts[0][0]) return pts[0][1];
      for (let i = 1; i < pts.length; i++)
        if (x <= pts[i][0]) {
          const [x0, y0] = pts[i - 1],
            [x1, y1] = pts[i];
          return x1 > x0 ? y0 + ((y1 - y0) * (x - x0)) / (x1 - x0) : y1;
        }
      return pts.at(-1)[1];
    };
    const base =
      type.num('Neutralization_Cost', 0) * (+ability.val(major ? 'General_Major_Hero_Cost_Mod' : 'General_Minor_Hero_Cost_Mod', '1') || 0);
    let protection = 1;
    for (const o of this.objects()) {
      if (o.dead || o.planet !== planet || key(o.owner) !== key(target.owner)) continue;
      for (const t of [o.type, ...this.heroTypes(o.type)])
        for (const a of t.sub('Abilities').flatMap(n => n.children))
          if (key(a.tag) === 'HERO_PROTECTION_ABILITY')
            protection = Math.max(protection, +a.val('Neutralization_Cost_Multiplier', '1') || 1);
    }
    const corrupted = (planet.currentCorruption ?? -1) !== -1 ? 1 : 0;
    return (
      base +
      curve('Cost_Mod_By_Base_Level', groundLevel(planet, planet.owner)) * base +
      (protection - 1) * base +
      (major ? curve('Cost_Mod_By_Previous_Neutralizations', this.neutralized?.get(key(type.name)) || 0) * base : 0) -
      curve('Cost_Mod_By_Planetary_Corruption_Level', corrupted) * base
    );
  }
  neutralizeExecute(object, ability, planet, row) {
    const g = this.game.galaxy,
      owner = g.players.find(p => key(p.faction) === key(object.owner));
    const gone = row?.siphon
      ? key(planet.creditSiphonOwner) !== key(row.object.owner) || planet.creditSiphonType !== row.type.name
      : row?.object.dead;
    if (!row || !row.valid || !owner || owner.credits < row.cost || gone || object.dead) {
      showPlayers(this.game, object.owner, 'sound', 'GUI_Bad_Sound');
      return false;
    }
    const mine = object.record || object;
    if (planet.type.bool('Planet_Vigilance') && this.heroTypes(object.type).some(t => t.bool('Is_Generic_Hero'))) {
      showPlayers(this.game, object.owner, 'notice', db.t('TEXT_NEUTRALIZE_HERO_FAILURE_VIGILANCE'), object.owner);
      if (key(row.object.owner) !== key(object.owner))
        showPlayers(this.game, row.object.owner, 'notice', db.t('TEXT_NEUTRALIZE_HERO_PREVENTED_VIGILANCE'), row.object.owner);
      this.despawn(object);
      return true;
    }
    if (row.siphon) clearSiphon(planet);
    else {
      const target = row.object.record || row.object;
      this.despawn(row.object);
      captureHeroStory(this, [row.type, row.object.type], object.owner);
      scheduleHeroRespawn(this.game, target, planet, row.object.owner, object.owner, row.targetTime ?? 0, true);
    }
    owner.credits -= row.cost;
    (this.neutralized ||= new Map()).set(key(row.type.name), (this.neutralized.get(key(row.type.name)) || 0) + 1);
    this.signal('STORY_GENERIC', 'hero_neutralized');
    this.callback(this.scoring, 'Galactic_Neutralized_Event', this.type(row.type), this.object(object));
    showPlayers(this.game, object.owner, 'sound', ability.val('SFXEvent_Activate', ''));
    this.neutralizeNotice(object, row, planet);
    this.abilityLanded(planet, object);
    this.despawn(object);
    // Only a hero comes back after Owner_Respawn_Time; any other user of the ability is spent (the Thrawns Revenge
    // popup activator is spawned anew for each popup, and a respawned one at another planet left the next popup empty).
    if (this.heroTypes(object.type).length) scheduleHeroRespawn(this.game, mine, planet, object.owner, null, row.ownerTime ?? 0, true);
    return true;
  }

  neutralizeNotice(object, row, planet) {
    showPlayers(this.game, object.owner, 'notice', this.neutralizeText(object, row, planet, true), object.owner);
    if (key(row.object.owner) !== key(object.owner))
      showPlayers(this.game, row.object.owner, 'notice', this.neutralizeText(object, row, planet, false), object.owner);
  }

  // The line about a neutralized hero, as its hunter's side (`mine`) or the side that lost it reads it.
  neutralizeText(object, row, planet, mine) {
    const hunter = this.heroTypes(object.type)[0] || object.type,
      hero = row.type,
      named = t => t.bool('Is_Named_Hero'),
      name = t => db.t(t.str('Text_ID')) || t.name;
    const where = db.t(planet.type.str('Text_ID')) || planet.name;
    let text;
    if (activeLanguage === 0) {
      const temporarily = named(hero) ? ' temporarily' : '';
      text = mine
        ? `${named(hunter) ? '' : 'Your '}${name(hunter)} has${temporarily} neutralized ${named(hero) ? '' : 'an enemy '}${name(hero)} on ${where}!`
        : `${named(hero) ? '' : 'Your '}${name(hero)} has been${temporarily} neutralized by ${named(hunter) ? '' : 'an enemy '}${name(hunter)} on ${where}!`;
    } else {
      const id = named(hunter)
          ? `TEXT_${key(hunter.name)}_NEUTRALIZES_${key(hero.name)}`
          : `TEXT_BOUNTY_HUNTER_NEUTRALIZES_${key(hero.name)}`,
        line = db.t(id);
      text = (line && line !== id ? line : db.t('TEXT_GENERIC_NEUTRALIZE_MESSAGE')) + ' ' + where;
    }
    return text;
  }

  callback(inst, name, ...params) {
    if (!inst || inst.state !== 'run') return;
    const fn = this.vm.ref(inst.env, name);
    if (fn) inst.events.push({ fn, params });
  }

  ownerPlayer(owner) {
    return this.player(owner || this.neutralOwner());
  }
  neutralOwner() {
    return [...db.factions.values()].find(t => t.bool('Is_Neutral'))?.name;
  }
  scoringCall(name, ...args) {
    scoringCall(this, name, ...args);
  }
  combatDeath(record, planet, owner, killer, paid = true) {
    if (!record || record.dead) return;
    if (paid) galacticBounty(this.game, record, planet, owner, killer);
    const wrapper = this.object(record, planet, owner),
      object = wrapper.__object;
    object.finalBlowOwner = killer || this.neutralOwner();
    this.scoringCall('Galactic_Unit_Destroyed_Event', wrapper, this.player(object.finalBlowOwner));
    this.mods?.tell('On_Unit_Killed', wrapper, killer ? this.player(killer) : undefined, this.planet(planet));
    const after = () => {
      destroyStory(this, record.type, record.carries || record.type, planet);
      this.game.victory?.heroKilled(record, planet, owner, object.finalBlowOwner);
    };
    if (this.deathRound) this.deathRound.push(after);
    else after();
    this.objectCache = null;
    this.reasonCache.clear();
    this.game.ai?.dropMinds?.();
  }
  deaths(fn) {
    if (this.deathRound) return fn();
    const round = (this.deathRound = []);
    try {
      return fn();
    } finally {
      this.deathRound = null;
      for (const after of round) after();
    }
  }
  battleContext(planet, owners) {
    battleClassSummary(this, planet, owners);
    return null;
  }
  battleFinished(planet, owners, sides, winner, space, context, ships) {
    battleStory(this, planet, owners, sides, winner, space);
    if (planet && owners[winner]) this.mods?.battleDecided(planet, owners[winner], owners[1 - winner], space, ships);
  }
  stationChanged(planet, oldType, newType, killer) {
    if (oldType === newType) return;
    planet.finalBlowOwner = killer || this.neutralOwner();
    if (oldType?.num('Base_Level', planet.spaceLevel || 0) > 0 && (!newType || newType.num('Base_Level', 0) === 0))
      destroyBaseStory(this, planet);
    this.scoringCall('Galactic_Starbase_Level_Change', this.planet(planet), this.type(oldType), this.type(newType));
  }
  captureBaseCleanup(planet, owner) {
    if (planet.station && key(planet.stationOwner || planet.owner) !== key(owner)) this.stationChanged(planet, planet.station, null, owner);
    for (const record of planet.orbitalStructures)
      if (key(record.owner) !== key(owner)) this.combatDeath(record, planet, record.owner, owner);
  }
  // Unowned events run for the same faction on every screen, including events
  // fired by a timer when no player is issuing an order.
  plotOwner(event) {
    const game = this.game;
    if (event.plot?.owner || !game.setup?.net) return super.plotOwner(event);
    return game.setup.players?.[game.actingPid]?.faction || this.sideContext || game.storyLocal();
  }
  storyDifficulty() {
    return level(this.game.setup?.difficulty).toUpperCase();
  }
  planetCaptured(planet, oldOwner) {
    if (oldOwner === planet.owner) return;
    ownerCorruption(planet, oldOwner, planet.owner, this.game.galaxy);
    conquerStory(this, planet);
    politicalControlStory(this, planet);
    this.scoringCall('Galactic_Planet_Faction_Change', this.planet(planet), this.player(planet.owner), this.player(oldOwner));
    this.mods?.tell('On_Planet_Captured', this.planet(planet), this.ownerPlayer(planet.owner), this.ownerPlayer(oldOwner));
    this.game.victory?.ownershipChanged();
    this.objectCache = null;
    this.reasonCache.clear();
    this.game.ai?.dropMinds?.();
  }
  reward(e) {
    if (this.commonReward(e)) return;
    const game = this.game,
      p = e.rewards;
    switch (e.reward) {
      case '':
        break;
      case 'ENABLE_VICTORY':
        game.victory?.enable(!!parseInt(p[0], 10));
        break;
      case 'ENABLE_INVASION': {
        const planet = p[0] && game.galaxy.planets.find(planet => key(planet.type.name) === key(p[0]));
        if (planet) planet.invasionEnabled = !p[1] || !!parseInt(p[1], 10);
        break;
      }
      case 'VICTORY':
        game.victory?.storyVictory(p[0], !!parseInt(p[1], 10));
        break;
      case 'FORCE_CLICK_GUI':
        game.scriptUI?.click(p[0] || '', true);
        break;
      case 'ENABLE_EVENT':
      case 'DISABLE_EVENT':
        if (key(p[0]) === 'TUTORIAL_CLICK_GUI') {
          const enable = [p[1] || '', e.reward === 'ENABLE_EVENT'];
          game.scriptUI?.enable(...enable);
          // whether a button works is the same for every player
          game.campaignEvents?.add('control', ['enable', ...enable]);
        }
        else if (/^(TUTORIAL_|STORY_)/.test(key(p[0]))) {
          const blocked = (game.blockedEvents ||= new Set());
          if (e.reward === 'ENABLE_EVENT') blocked.delete(key(p[0]));
          else blocked.add(key(p[0]));
        }
        break;
      case 'LOCK_CONTROLS':
        game.controlsLocked = +p[0] !== 0;
        break;
      case 'REVEAL_ALL_PLANETS':
        for (const planet of game.galaxy.planets) planet.revealed = true;
        setPlanetsDiscovered(game.galaxy, this.plotOwner(e), game.galaxy.planets);
        break;
      case 'SET_PLANET_RESTRICTED': {
        const planet = game.galaxy.planets.find(planet => key(planet.name) === key(p[0]));
        if (planet && p[1] !== undefined) planet.restricted = !!parseInt(p[1], 10);
        break;
      }
      case 'ENABLE_AUTORESOLVE': {
        const planet = game.galaxy.planets.find(planet => key(planet.name) === key(p[0]));
        if (planet) game.pendingBattle?.disable(planet.index, !p[1] || (parseInt(p[1], 10) || 0) !== 0);
        break;
      }
      case 'HIDE_AUTORESOLVE':
        break;
      case 'ENABLE_BOUNTY_COLLECTION':
        this.bountyOn = true;
        break;
      case 'DISABLE_BOUNTY_COLLECTION':
        this.bountyOn = false;
        break;
      case 'GIVE_BLACK_MARKET': {
        const player = game.galaxy.players.find(q => key(q.faction) === key(this.plotOwner(e))),
          item = blackMarketItems().find(i => key(i.name) === key(p[0]));
        if (player && item && !(player.blackMarket ||= []).some(n => key(n) === key(item.name))) player.blackMarket.push(item.name);
        break;
      }
      case 'RESTRICT_BLACK_MARKET': {
        const planet = game.galaxy.planets.find(planet => key(planet.name) === key(p[0]));
        if (planet) planet.marketRestricted = p[1] === undefined || !!(parseInt(p[1], 10) || 0);
        break;
      }
      case 'REMOVE_CORRUPTION': {
        const planet = game.galaxy.planets.find(planet => key(planet.name) === key(p[0]));
        if (planet) startRemoval(game, planet, p[1] === undefined ? 10 : +p[1] || 0);
        break;
      }
      case 'RESTRICT_ALL_ABILITIES':
      case 'RESTRICT_SABOTAGE': {
        const planet = game.galaxy.planets.find(planet => key(planet.name) === key(p[0]));
        if (planet)
          planet[e.reward === 'RESTRICT_SABOTAGE' ? 'sabotageRestricted' : 'abilitiesRestricted'] =
            p[1] === undefined || !!(parseInt(p[1], 10) || 0);
        break;
      }
      case 'SABOTAGE_STRUCTURE': {
        const planet = game.galaxy.planets.find(planet => key(planet.name) === key(p[0]));
        if (planet && p[1]) sabotageReward(game, planet, p[1]);
        break;
      }
      case 'ENABLE_SABOTAGE':
        game.galaxy.sabotageOff = !(p[0] === undefined || !!(parseInt(p[0], 10) || 0));
        break;
      case 'RESTRICT_CORRUPTION': {
        const planet = game.galaxy.planets.find(planet => key(planet.name) === key(p[0]));
        if (planet) planet.corruptionRestricted = p[1] === undefined || !!(parseInt(p[1], 10) || 0);
        break;
      }
      case 'ENABLE_GALACTIC_CORRUPTION_HOLOGRAM': {
        const planet = game.galaxy.planets.find(planet => key(planet.name) === key(p[0]));
        if (planet) planet.showCorruptionHologram = p[1] === undefined || !!(parseInt(p[1], 10) || 0);
        break;
      }
      case 'FORCE_RESPAWN':
        if (p[0]) forceHeroRespawn(game, p[0]);
        break;
      case 'TRIGGER_AI': {
        const faction = db.faction(p[1]),
          player = faction && game.galaxy.players.find(player => key(player.faction) === key(faction.name));
        const target = p[2] && game.galaxy.planets.find(planet => key(planet.name) === key(p[2]));
        if (player && p[0] && (!p[2] || target)) {
          const id = key(player.faction),
            flags = this.aiFlags.get(id) || new Set();
          const flag = key(p[0]) + '|' + key(target?.name);
          flags.add(flag);
          if (game.setup?.singlePlayerCampaign && game.uiPid !== undefined && e.type === 'STORY_CLICK_GUI')
            (this.clickFlags ||= new Set()).add(id + '|' + flag);
          this.aiFlags.set(id, flags);
        }
        break;
      }
      case 'SET_TECH_LEVEL': {
        const player = game.galaxy.players.find(player => key(player.faction) === key(p[0]));
        if (player) {
          const level = Math.trunc(+p[1] || 0);
          if (this.holdsBackOtherPlayer(e, player, level)) break;
          player.maxTech = Math.max(player.maxTech, level);
          raiseTech(game, player.faction, level);
        }
        break;
      }
      case 'SET_MAX_TECH_LEVEL': {
        const player = game.galaxy.players.find(player => key(player.faction) === key(p[0]));
        if (player) player.maxTech = Math.trunc(+p[1] || 0);
        break;
      }
      case 'TUTORIAL_PLAYER':
      case 'SET_TUTORIAL_PLAYER': {
        const player = game.galaxy.players.find(player => key(player.faction) === key(p[0]));
        if (player) player.tutorial = true;
        break;
      }
      case 'SWITCH_CONTROL': {
        if (!p[0] || !p[1]) break;
        const player = game.galaxy.players.find(player => key(player.faction) === key(p[0]));
        if (player) {
          const controller = game.ai?.controllers?.get(key(player.faction));
          if (controller && key(controller.name) === key(p[1]) && key(player.ai || controller.name) === key(p[1])) break;
          player.ai = p[1];
          game.ai?.reconcile().catch(error => this.errors.set('AI control', error.message));
        }
        break;
      }
      case 'SCREEN_TEXT': {
        const text = {
          id: p[0],
          textId: p[0],
          text: db.t(p[0]),
          duration: p[1] ? +p[1] : 5,
          variable: p[2] || '',
          remove: !!p[3],
          teletype: !p[4] || +p[4] !== 0,
          color: p[5] || ''
        };
        this.bindScreenValues(text);
        this.present(() => this.game.showScreenText?.(text), 'screen', [text]);
        break;
      }
      case 'MULTIMEDIA': {
        if (p[7]) this.speechQueued(p[7]);
        const q = p.slice();
        if (q[0]) {
          const text = {
            id: q[0], textId: q[0], text: db.t(q[0]), duration: q[1] ? +q[1] : 5,
            variable: q[2] || '', remove: !!q[3], teletype: !q[4] || +q[4] !== 0, color: q[5] || ''
          };
          this.present(() => game.showScreenText?.(text), 'screen', [text]);
        }
        if (q[7]) this.present(() => game.audio?.speech?.replace(q[7]), 'speech', [q[7]]);
        if (q[8]) this.present(() => game.movies?.play(q[8], !!parseInt(q[9])), 'movie', [q[8], !!parseInt(q[9])]);
        break;
      }
      case 'SPEECH':
        if (p[0]) {
          const speech = p[0];
          this.speechQueued(speech);
          this.present(() => game.audio?.speech?.replace(speech), 'speech', [speech]);
        }
        break;
      case 'COMMANDBAR_MOVIE':
        if (p[0]) {
          const movie = p[0],
            loop = !!parseInt(p[1]);
          this.present(() => game.movies?.play(movie, loop), 'movie', [movie, loop]);
        }
        break;
      case 'STOP_COMMANDBAR_MOVIE':
        this.present(() => game.movies?.stop(), 'stopMovie', []);
        break;
      case 'BUILDABLE_UNIT': {
        const player = game.galaxy.players.find(q => key(q.faction) === key(this.plotOwner(e)));
        if (player)
          for (const [names, unlock] of [
            [p[0], true],
            [p[1], false]
          ])
            for (const name of String(names ?? '').trim() ? [String(names).trim()] : []) {
              const type = db.type(name);
              if (!type) continue;
              const n = key(type.name),
                keep = list => {
                  player[list] = (player[list] || []).filter(x => key(x) !== n);
                },
                add = list => {
                  if (!(player[list] ||= []).some(x => key(x) === n)) player[list].push(n);
                };
              // a mod's build filters fire these on every click, so a type is listed once
              if (unlock) {
                keep('lockedTypes');
                add('unlockedTypes');
              } else {
                keep('unlockedTypes');
                add('lockedTypes');
              }
            }
        if (player && key(player.faction) === 'REBEL' && player.tech < player.maxTech) {
          const unlocked = new Set((player.unlockedTypes || []).map(key)),
            left = [...db.types.values()].some(
              t =>
                t.list('Affiliation').some(n => key(n) === key(player.faction)) &&
                t.num('Tech_Level', 0) <= player.tech &&
                t.bool('Build_Initially_Locked') &&
                t.bool('Build_Can_Be_Unlocked_By_Slicer') &&
                !unlocked.has(key(t.name))
            );
          if (!left) raiseTech(game, player.faction, player.tech + 1);
        }
        break;
      }
      case 'UNIQUE_UNIT':
      case 'SPAWN_HERO':
        this.spawnReward(p, this.plotOwner(e));
        break;
      case 'LOCK_UNIT':
      case 'ENABLE_BUILDABLE':
      case 'DISABLE_BUILDABLE': {
        const owner = db.faction(p[1])?.name || this.plotOwner(e);
        const player = game.galaxy.players.find(q => key(q.faction) === key(owner));
        if (player)
          for (const name of split(p[0])) {
            const type = db.type(name);
            if (!type) continue;
            const n = key(type.name),
              has = list => (player[list] ||= []).some(x => key(x) === n),
              drop = list => {
                player[list] = (player[list] || []).filter(x => key(x) !== n);
              },
              add = list => {
                if (!has(list)) player[list].push(n);
              };
            if (e.reward === 'LOCK_UNIT') add('lockedTypes');
            else if (e.reward === 'DISABLE_BUILDABLE') add('disabledTypes');
            else drop('disabledTypes');
          }
        break;
      }
      case 'PLANET_FACTION': {
        const planet = p[0] && game.galaxy.planets.find(q => key(q.type.name) === key(p[0]) || key(q.name) === key(p[0])),
          faction = db.faction(p[1])?.name;
        if (planet && faction && !planet.background) {
          const old = planetFactionChange(game, planet, faction);
          if (old !== planet.owner) {
            game.ai?.invalidate?.();
            this.planetCaptured(planet, old);
            game.galacticBattleChanged?.();
          }
        }
        break;
      }
      case 'SET_TUTORIAL_PLAYER':
        game.tutorialPlayer = +p[0] !== 0;
        break;
      case 'PAUSE_GALACTIC':
        if (game.setup?.net) game.scriptPause?.(true);
        else if (game.pauseGalactic) game.pauseGalactic(true);
        else game.paused = true;
        break;
      case 'UNPAUSE_GALACTIC':
        if (game.setup?.net) game.scriptPause?.(false);
        else if (game.pauseGalactic) game.pauseGalactic(false);
        else game.paused = false;
        break;
      case 'PAUSE_GALACTIC_GAME': {
        const on = !String(p[0] ?? '').length || (parseInt(p[0], 10) || 0) !== 0;
        if (game.setup?.net) game.scriptPause?.(on);
        else if (game.pauseGalactic) game.pauseGalactic(on);
        else game.paused = on;
        break;
      }
      case 'LINK_TACTICAL':
        if (!game.queueLinkedTactical?.(p, e.plot?.owner))
          this.errors.set(e.name, 'LINK_TACTICAL request rejected: invalid parameters or a transition is already queued');
        break;
      case 'LOAD_CAMPAIGN': {
        const factions = [...db.factions.values()],
          faction = factions[+p[1]];
        this.loadEvent = e;
        this.loadRequest = {
          mode: 'galactic',
          campaign: p[0],
          faction: faction?.name,
          difficulty: ['easy', 'medium', 'hard'][+p[2]] || 'medium',
          options: carriedOptions(game.galaxy),
          ...(p[3] != null && p[3] !== '' && +p[3] >= 0 && +p[3] < 6 ? { startingTechLevel: +p[3] } : {})
        };
        break;
      }
      default:
        if (!galacticStoryReward(this, e)) this.unsupported('Reward.' + e.reward);
    }
  }

  invokeStoryCallback(inst, name) {
    if (inst.env == null) return;
    const before = this.current;
    this.current = inst;
    try {
      const result = this.vm.call(inst.env, 'Story_Event_Trigger', name);
      if (!result.ok && !result.missing) this.errors.set(inst.name, result.error);
    } finally {
      this.current = before;
    }
  }

  environment(inst, extra) {
    const vm = this.vm,
      localValues = () => inst.running?.values || inst.values;
    const killThread = id => {
      const thread = inst.threads.find(t => t.id === id);
      if (thread && thread !== inst.running) {
        vm.free(thread.ref);
        inst.threads = inst.threads.filter(t => t !== thread);
      }
    };
    const killAll = () => {
      for (const thread of inst.threads) if (thread !== inst.running) vm.free(thread.ref);
      inst.threads = inst.threads.filter(t => t === inst.running);
    };
    const values = {
      Script: {
        __wrap: true,
        __name: inst.name,
        Get_Name: () => inst.name,
        Debug_Should_Issue_Event_Alert: () => false,
        __missing: this.absent('Script')
      },
      ThreadValue: {
        __wrap: true,
        __name: 'ThreadValue',
        __call: n => localValues().get(String(n)),
        Get: n => localValues().get(String(n)),
        Set: (n, v) => localValues().set(String(n), v),
        Reset: () => localValues().clear()
      },
      GetEvent: {
        __wrap: true,
        __name: 'GetEvent',
        Reset: () => {
          inst.events.length = 0;
        },
        __call: () => {
          const e = inst.events.shift();
          inst.params = e?.params;
          return e?.fn;
        },
        Params: () => inst.params
      },
      Create_Thread: {
        __wrap: true,
        __name: 'Create_Thread',
        __call: (name, arg) => {
          const thread = vm.thread(inst.env, String(name));
          if (!thread) return -1;
          thread.id = inst.threadIds = Math.max(inst.threadIds || 0, inst.threads.length) + 1;
          thread.arg = arg;
          thread.values = new Map();
          inst.threads.push(thread);
          return thread.id;
        },
        Is_Thread_Active: id => inst.threads.some(t => t.id === id),
        Kill: id => killThread(id),
        Kill_All: () => killAll(),
        Get_Current_ID: () => inst.running?.id ?? 0
      },
      Thread: {
        __wrap: true,
        __name: 'Thread',
        Kill: id => killThread(id),
        Kill_All: () => killAll(),
        Get_Current_ID: () => inst.running?.id ?? 0,
        Is_Thread_Active: id => inst.threads.some(t => t.id === id)
      }
    };
    Object.assign(values, extra, inst.extraValues);
    for (const k of Object.keys(values))
      if (values[k] && values[k].__wrap) {
        values[k].__inst = inst;
        values[k].__hostName = k;
      }
    inst.hostValues = values;
    const env = vm.environment(values),
      index = this.instances.indexOf(inst),
      object = this.persist.refValue(env).value,
      info = vm.envInfo.get(object);
    const owner =
      inst.mode
        ? ['menv', 'mloaded', inst.mode.id]
        : index >= 0
        ? ['env', 'loaded', index]
        : inst.plan && inst.id !== undefined
          ? ['penv', 'ploaded', inst.id]
          : inst.oid !== undefined
            ? ['oenv', 'oloaded', inst.oid]
            : null;
    if (owner) {
      this.envOwners.set(object, { kind: owner[0], i: owner[2] });
      if (info) this.envOwners.set(info.loaded, { kind: owner[1], i: owner[2] });
    }
    return env;
  }

  start(inst) {
    const src = this.source(inst.key);
    if (src === undefined) return;
    if (src === null) {
      this.errors.set(inst.name, 'Lua script was not found');
      inst.state = 'over';
      return;
    }
    const vm = this.vm;
    inst.tags = inst.history.slice();
    inst.env = this.environment(inst);
    inst.values.clear();
    inst.exit = false;
    inst.starts++;
    this.current = inst;
    try {
      const error = vm.run(src, inst.name, inst.env);
      if (error) throw new Error(error);
      const definitions = vm.call(inst.env, 'Base_Definitions');
      if (!definitions.ok && !definitions.missing) throw new Error(definitions.error);
      if (inst.objectWrapper) vm.set(inst.env, 'Object', inst.objectWrapper);
      // as in the original game the script hears of the start before its own loop runs for the first time
      for (const [name, args] of inst.initialCallbacks || []) {
        const heard = vm.call(inst.env, name, ...args);
        if (!heard.ok && !heard.missing) throw new Error(heard.error);
      }
      inst.thread = vm.thread(inst.env, 'main');
      inst.rate = Math.max(1 / 30, +vm.read(inst.env, 'ServiceRate') || 0.2);
      inst.state = 'run';
      inst.initialized = true;
    } catch (error) {
      this.drop(inst);
      if (String(error.message).includes('@@need')) {
        inst.needs.push(String(error.message).match(/@@need ([^\r\n]+)/)?.[1]);
        inst.state = 'new';
      } else {
        this.errors.set(inst.name, error.message);
        inst.state = 'over';
      }
    } finally {
      this.current = null;
    }
  }

  service(inst) {
    if (inst.state !== 'run') return;
    const vm = this.vm;
    this.current = inst;
    inst.actor = inst.actorKey = inst.reader = inst.checkedHuman = null;
    try {
      // a failing call in a story script (a mod's broken event handler) is skipped and the script goes on
      if (inst.thread) inst.thread.isolate = true;
      const r = inst.thread ? vm.resume(inst.thread) : { done: false };
      this.reportSkipped(inst, r.skipped);
      if (r.error) throw new Error(r.error);
      for (const thread of inst.threads.slice()) {
        inst.running = thread;
        thread.isolate = true;
        const result = vm.resume(thread, thread.arg);
        inst.running = null;
        this.reportSkipped(inst, result.skipped);
        if (result.error?.includes('@@need')) throw new Error(result.error);
        // An error in a thread the script made with Create_Thread ends that thread only, as in a battle: the
        // script and its other threads go on (Thrawn_Attacks_Saleucami failing must not stop Story_Mode_Service).
        if (result.error) {
          this.errors.set(inst.name + ' (thread)', result.error);
          console.error('Story script ' + inst.name + ' thread stopped: ' + result.error);
        }
        if (result.error || result.done || result.value === false) {
          vm.free(thread.ref);
          inst.threads.splice(inst.threads.indexOf(thread), 1);
        }
      }
      if (inst.exit || r.done || r.value === false) {
        this.drop(inst);
        inst.state = 'over';
      }
    } catch (error) {
      this.drop(inst);
      if (String(error.message).includes('@@need')) {
        const module = String(error.message).match(/@@need ([^\r\n]+)/)?.[1];
        inst.needs.push(module);
        this.errors.set(
          inst.name,
          'Runtime module was not prefetched: ' + module + '. Script stopped to prevent replaying campaign actions.\n' + error.message
        );
      } else this.errors.set(inst.name, error.message);
      inst.state = 'over';
      // a story script that stops here stays stopped for the rest of the campaign, so a bug report must show why
      console.error('Story script ' + inst.name + ' stopped: ' + error.message);
    } finally {
      this.current = null;
      inst.running = null;
      inst.busyInboxes?.clear();
      inst.actor = inst.actorKey = inst.reader = inst.checkedHuman = null;
      inst.lastCaption = null;
      inst.valueReads?.clear();
    }
  }

  // Each failed call once per script, so a handler that fails on every service doesn't flood the log.
  reportSkipped(inst, skipped) {
    if (!skipped) return;
    const seen = (this.skippedSeen ||= new WeakMap()).get(inst) || new Set();
    this.skippedSeen.set(inst, seen);
    for (const s of skipped) {
      const key = s.call + ' ' + s.error;
      if (seen.has(key)) continue;
      seen.add(key);
      this.errors.set(inst.name + ' (skipped ' + s.call + ')', s.text);
      console.error(
        'Story script ' + inst.name + ': the call into ' + s.call + ' from ' + s.from + ' failed and was skipped, the script goes on: ' + s.text
      );
    }
  }

  // The Lua clock (GetCurrentTime, and so Sleep) is the story clock plus a lead a pause trial gave it; XML timers read
  // the story clock alone. The lead is paid back as the galaxy runs again: the Lua clock holds until the story catches up.
  luaTime() {
    return this.time + (this.scriptLead || 0);
  }
  advanceScriptClock(dt) {
    this.scriptLead = (this.scriptLead || 0) + Math.max(0, +dt || 0);
  }

  update(dt = 0, force = false, serviceDt = dt) {
    if (this.disposed || this.running) return;
    const step = Math.max(0, +dt || 0);
    if (this.scriptLead) this.scriptLead = Math.max(0, this.scriptLead - step);
    this.time += step;
    this.serviceTime = (this.serviceTime ?? 0) + Math.max(0, +serviceDt || 0);
    const tick = Math.floor(this.serviceTime * 30 + 1e-6),
      service = force || tick !== this.lastLogicTick;
    this.lastLogicTick = tick;
    this.running = true;
    if (this.speechDone?.length) {
      const done = this.speechDone.splice(0);
      for (const n of done) this.signal('STORY_SPEECH_DONE', n);
    }
    if (service) {
      this.objectCache = null;
      this.reasonCache.clear();
    }
    // modeSuspended follows each peer's own battle window; in a net game hold on the lockstep battle state instead
    const suspended = this.game.net ? !!this.game.busy : this.game.modeSuspended;
    try {
      if (service && !this.game.paused && !suspended) this.replayDelayed();
      if (service) this.pollEvents(false, 'elapsed');
      if (service && !this.suspended)
        for (const inst of this.instances) {
          if (inst.state === 'new') {
            if (!this.pending.size) this.start(inst);
          }
          if (inst.state === 'run' && (force || this.serviceTime >= inst.next)) {
            inst.next = this.serviceTime + inst.rate;
            if (inst.side) this.pruneLedger(inst);
            this.service(inst);
          }
        }
      if (service && !this.suspended && !this.game.paused && !suspended) this.serviceObjectScripts(force);
      if (service && this.eventTypes.get('STORY_BEGIN_ERA')?.length)
        this.signalEra(Math.max(0, ...this.game.galaxy.players.map(p => p.tech || 0)));
      if (this.techPending) {
        this.techPending = false;
        for (const p of this.game.galaxy.players) this.signalTech(p.faction, p.tech);
      }
      if (this.game.galaxy) this.game.galaxy.storyCreditChange = this.creditHook ||= (owner, credits) => this.signalCredits(owner, credits);
      this.pollEvents(!service, 'late');
      if (this.choices?.size) this.showNextChoice();
    } finally {
      this.running = false;
    }
    this.mods?.update(step);
    if (this.loadRequest) {
      const request = this.loadRequest,
        event = this.loadEvent;
      this.loadRequest = this.loadEvent = null;
      // a refused campaign leaves this galaxy running: a script or a click can ask for another one through the same event
      if (this.game.onLoadCampaign?.(request) === false && ASKED_FOR.has(event.type)) {
        event.completed = false;
        event.active = true;
      }
    }
  }

  // A net game must reach the same story state on every peer before lockstep starts, so it waits for slow
  // script loads and bounds the warm-up by passes instead of wall-clock time.
  warmBudget(timeout) {
    if (this.game.setup?.net) {
      let passes = WARM_PASSES;
      return () => passes-- > 0;
    }
    const start = performance.now();
    return () => performance.now() - start < timeout;
  }
  async warmInstance(inst, timeout = 12000) {
    const more = this.warmBudget(timeout);
    while (inst.state === 'new' && more()) {
      if (this.pending.size) await Promise.all([...this.pending.values()]);
      else this.start(inst);
    }
  }
  async warm(timeout = 12000) {
    const more = this.warmBudget(timeout);
    while (!this.disposed && more()) {
      if (this.pending.size) await Promise.all([...this.pending.values()]);
      this.update(0, true);
      if (
        !this.pending.size &&
        this.instances.every(i => i.state !== 'new') &&
        this.instances.every(i => !i.tags.length && !i.events.length)
      ) {
        this.update(0, true);
        break;
      }
    }
  }
  // Planets store a starbase type directly. Give each scripted station its own
  // object identity for the lifetime of that level, including across saves.
  stationRecord(planet) {
    const stations = (this.scriptStations ||= new WeakMap());
    let record = stations.get(planet);
    if (record && record.type !== planet.station) {
      record.dead = true;
      stations.delete(planet);
      record = null;
    }
    if (!objectScriptName(planet.station)) return null;
    if (!record) {
      record = { type: planet.station, stationPlanet: planet };
      stations.set(planet, record);
    }
    record.owner = planet.stationOwner || planet.owner;
    return record;
  }

  objectScriptHolders() {
    const g = this.game.galaxy,
      out = [],
      members = [];
    if (!g?.planets) return out;
    const visit = (record, planet, owner) => {
      if (record.dead) return;
      if (objectScriptName(record.type)) out.push([record, planet, owner]);
      const holder = record.carries || record.type;
      if (holder && memberNames(holder).scripted)
        for (const member of this.membersOf(record))
          if (!member.dead && objectScriptName(member.type)) members.push([member, planet, owner]);
    };
    for (const planet of g.planets) {
      const station = this.stationRecord(planet);
      if (station) out.push([station, planet, station.owner]);
      for (const list of [planet.groundStructures, planet.orbitalStructures, planet.garrison])
        for (const record of list || []) visit(record, planet, record.owner || planet.owner);
    }
    for (const fleet of g.fleets || []) {
      const planet = fleet.leg ? null : g.planets[fleet.planet];
      for (const record of fleet.units) visit(record, planet, shipOwner(record, fleet));
    }
    for (const entry of members) out.push(entry);
    return out;
  }

  membersOf(record) {
    const holder = record.carries || record.type,
      names = holder ? memberNames(holder) : [];
    if (!names.length) return [];
    let members = (this.memberCache ||= new WeakMap()).get(record);
    if (!members || members.holder !== holder) {
      members = names
        .map(n => db.type(n))
        .filter(Boolean)
        .map(type => ({ type, memberOf: record, dead: false }));
      members.holder = holder;
      this.memberCache.set(record, members);
    }
    for (const m of members) m.owner = record.owner;
    return members;
  }

  serviceObjectScripts(force = false) {
    this.objectScripts ||= new Map();
    const live = new Set();
    for (const [record, planet, owner] of this.objectScriptHolders()) {
      const name = objectScriptName(record.type);
      live.add(record);
      const known = this.objectScripts.get(record);
      if (known !== undefined) {
        if (known) this.object(record, planet || undefined, owner);
        continue;
      }
      const src = this.source(moduleKey(name));
      if (src === undefined) continue;
      if (!src || !runsInGalaxy(src)) {
        this.objectScripts.set(record, null);
        continue;
      }
      const inst = {
        oid: (this.objectSeq = (this.objectSeq || 0) + 1),
        name,
        key: moduleKey(name),
        object: record,
        state: 'new',
        env: null,
        thread: null,
        events: [],
        tags: [],
        history: [],
        values: new Map(),
        threads: [],
        next: 0,
        exit: false,
        initialized: false,
        starts: 0,
        needs: []
      };
      inst.objectWrapper = this.object(record, planet || undefined, owner);
      this.objectScripts.set(record, inst);
    }
    for (const [record, inst] of this.objectScripts) {
      if (live.has(record)) continue;
      if (inst) this.drop(inst);
      this.objectScripts.delete(record);
    }
    for (const inst of [...this.objectScripts.values()]) {
      if (!inst) continue;
      if (inst.state === 'new' && !this.pending.size) this.start(inst);
      if (inst.state === 'run' && (force || this.serviceTime >= inst.next)) {
        inst.next = this.serviceTime + inst.rate;
        this.service(inst);
      }
      if (inst.state === 'over') this.objectScripts.set(inst.object, null);
    }
  }

  drop(inst) {
    if (inst.trigger) {
      this.vm.free(inst.trigger);
      inst.trigger = null;
    }
    if (inst.thread) {
      this.vm.free(inst.thread.ref);
      inst.thread = null;
    }
    for (const thread of inst.threads) this.vm.free(thread.ref);
    inst.threads.length = 0;
    if (inst.env != null) {
      this.vm.free(inst.env);
      inst.env = null;
    }
  }
  report() {
    return {
      instances: this.instances.map(i => ({ name: i.name, state: i.state })),
      errors: Object.fromEntries(this.errors),
      missing: Object.fromEntries(this.missing)
    };
  }
  dispose() {
    this.disposed = true;
    this.popup.close();
    this.mods?.dispose();
    for (const inst of this.instances) this.drop(inst);
    for (const inst of this.objectScripts?.values() || []) if (inst) this.drop(inst);
    this.objectScripts?.clear();
  }
}
