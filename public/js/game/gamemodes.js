// What mods add to battles: game modes in Data/XML/Modes/*.xml, which the player chooses, and mod scripts in
// Data/XML/ModScripts/*.xml, which run in every battle and on the galaxy map while the mod is on. Both can have Tweaks pages. Every file in the
// folders is read, so two mods need no shared list. The rules are Lua scripts (see modehost.js).
import { fetchText, shippedWith, simulationFiles } from '../vfs.js';
import { embeddedOn } from '../embedded.js';
import { parseXML } from '../xml.js';
import { readFlightKeys } from './flightkeys.js';
import { readHeadset } from './headsetoptions.js';
import { readPilotViews } from './pilotviewrows.js';
import { readBattleEffects, readBattleSounds, readStandIns, readVoices } from './battleeffects.js';
import { combinedRules, readBattleRules, readMapRules } from './battlerules.js';
import { readBriefings } from './briefings.js';
import { readMapObjects } from './mapobjects.js';
import { readSkies, readSpaceSky } from './mapskies.js';
import { readSpaceFields } from './spacefields.js';
import { readBattleGround, withKnownGrounds } from './groundfiles.js';
import { ownText } from '../ownlabels.js';
import { isJoined } from './battlefrontsettings.js';

const STORE = 'swr-mode-settings';
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = text => text.replace(/&(amp|lt|gt|quot|apos);/g, (all, name) => entities[name]);
const words = text => text.toLowerCase().split(/[\s,|]+/).filter(Boolean);

const numberOf = (node, name, fallback) => {
  const value = parseFloat(node.attrs[name]);
  return Number.isFinite(value) ? value : fallback;
};

// "50 500:10 2000:50": starts at 50, by tens to 500, then by fifties to 2000.
function readSteps(text) {
  const [first, ...ranges] = text.trim().split(/\s+/),
    values = [parseFloat(first)];
  for (const range of ranges) {
    const [limit, increment] = range.split(':').map(parseFloat);
    while (increment > 0 && values.at(-1) < limit && values.length < 1000) values.push(values.at(-1) + increment);
  }
  return values.length > 1 && values.every(Number.isFinite) ? values : null;
}

const listed = text => (text || '').split(',').map(word => plain(word.trim())).filter(Boolean);
// The number of a choice, given as that number or as its words.
const choiceOf = (choices, text) => Math.max(1, choices.findIndex(word => word.toLowerCase() === (text || '').trim().toLowerCase()) + 1 || parseInt(text, 10) || 1);

function readSetting(node, modeId) {
  const name = node.attrs.Name;
  if (!name) return null;
  // a line the script of the battle fills in with HUD.Set_Value: there is nothing to set
  if (/^info$/i.test(node.attrs.Type || '')) return { name, mode: modeId, label: plain(node.attrs.Label || name), info: true, text: plain(node.attrs.Text || ''), extraWidth: numberOf(node, 'Extra_Width', 0) };
  const choices = /^choice$/i.test(node.attrs.Type || '') ? listed(node.attrs.Choices) : [];
  const toggle = /^toggle$/i.test(node.attrs.Type || '');
  const minimum = choices.length ? 1 : numberOf(node, 'Min', 0),
    maximum = choices.length || Math.max(minimum + 1e-6, numberOf(node, 'Max', 100)),
    step = choices.length ? 1 : Math.max(1e-6, numberOf(node, 'Step', 1));
  return {
    name,
    mode: modeId,
    label: plain(node.attrs.Label || name),
    // what it does, shown while the mouse is on the row
    tip: plain(node.attrs.Tip || ''),
    toggle,
    choices,
    personal: /^personal$/i.test(node.attrs.Scope || ''),
    // an existing setting of this edition the row changes, by the id of its input
    input: node.attrs.Game_Setting || null,
    minimum,
    maximum,
    step,
    values: node.attrs.Steps ? readSteps(node.attrs.Steps) : null,
    format: node.attrs.Format || '',
    zeroText: node.attrs.Zero_Text || '',
    // the values one is picked from for each battle while the setting is 0
    random: (node.attrs.Random || '').split(/[\s,]+/).map(parseFloat).filter(Number.isFinite),
    maximumText: node.attrs.Max_Text || '',
    extraWidth: numberOf(node, 'Extra_Width', 0),
    initial: toggle ? /^(true|yes|1)$/i.test(node.attrs.Default || '') : choices.length ? Math.min(maximum, choiceOf(choices, node.attrs.Default)) : numberOf(node, 'Default', minimum)
  };
}

const yes = text => /^\s*(yes|true|1)\s*$/i.test(text || '');
// Pages with the same Shared name, in the modes of one mod, are one page with one set of values.
function readPage(node, modeId) {
  const shared = (node.attrs.Shared || '').trim().toUpperCase(),
    owner = shared ? 'SHARED-' + shared : modeId;
  return {
    name: plain(node.attrs.Name || modeId),
    section: plain(node.attrs.Section || ''),
    shared,
    inPause: yes(node.attrs.Pause_Menu),
    groups: node.all('Group').map(group => ({
      title: plain(group.attrs.Name || ''),
      settings: group.all('Setting').map(setting => readSetting(setting, owner)).filter(Boolean)
    })),
    notes: node.all('Note').map(note => plain(note.text.trim())).filter(Boolean)
  };
}

const amount = (node, name, fallback, most) => Math.min(most, Math.max(1, Math.floor(numberOf(node, name, fallback))));

// How many units of a kind a side may have: a number, or the value of one of the mode's settings.
function readLimits(node) {
  const limits = {};
  for (const limit of node?.all('Limit') || [])
    if (limit.attrs.Kind)
      limits[limit.attrs.Kind] = {
        setting: limit.attrs.Setting || null,
        amount: numberOf(limit, 'Amount', 0),
        unlimitedAt: numberOf(limit, 'Unlimited_At', Infinity)
      };
  return limits;
}

// A mode with an entry of its own under Single Player: the setup screen it opens (modesetup.js) and the battle without
// bases and starting forces it begins with.
function readOwnMenu(node) {
  if (!node) return null;
  const teams = amount(node, 'Team_Slots', 2, 8);
  return {
    teams,
    active: Math.min(teams, amount(node, 'Start_Teams', 2, 8)),
    credits: numberOf(node, 'Credits', 10000),
    lines: node.all('Line').map(line => plain(line.text.trim())).filter(Boolean)
  };
}

// What a game mode and a mod script have in common.
const scriptPath = text => (text || '').replace(/\\/g, '/').replace(/\.lua$/i, '').toUpperCase();
const readScripted = (node, id) => ({
  id,
  name: plain(node.val('Text')) || node.attrs.Name.replace(/_/g, ' '),
  script: scriptPath(node.val('Lua_Script')),
  battles: words(node.val('Battles', 'Space Land')),
  pages: node.all('Tweaks_Page').map(page => readPage(page, id))
});

// Vary: the setting each map on offer has another value of.
const COUNTDOWN = 20,
  LONGEST_COUNTDOWN = 300;
function readScoreScreen(node) {
  const { attrs = {} } = node.child('Score_Screen') || {},
    script = node.val('Score_Screen').trim();
  if (!script) return null;
  const countdown = parseFloat(attrs.Countdown),
    vary = attrs.Vary || '',
    groups = node.all('Tweaks_Page').flatMap(page => readPage(page, node.attrs.Name.toUpperCase()).groups);
  return {
    script,
    vary,
    settings: groups.flatMap(group => group.settings).filter(setting => setting.name === vary),
    countdown: countdown > 0 ? Math.min(LONGEST_COUNTDOWN, Math.round(countdown)) : COUNTDOWN
  };
}

export function readGameModes(text) {
  const root = parseXML(text).child('Game_Modes');
  if (!root) return [];
  return root.all('Game_Mode').filter(node => node.attrs.Name).map(node => {
    return {
      ...readScripted(node, node.attrs.Name.toUpperCase()),
      description: plain(node.val('Description')),
      // land and space at once: the script decides what a won front means (fronts.js)
      fronts: ['space', 'land'].every(front => words(node.val('Fronts')).includes(front)),
      // fought as one of the units: the script decides what reinforcements cost and who is beaten (reinforcements.js)
      control: yes(node.val('Direct_Control')),
      limits: readLimits(node.child('Force_Limits')),
      // the file with the cockpits of its craft (cockpitfiles.js)
      cockpits: node.val('Cockpits').trim(),
      // the file with the sizes of its ships and craft (truesizes.js)
      trueSizes: node.val('True_Sizes').trim(),
      // the file with the types it copies for its battles (typecopies.js)
      typeCopies: node.val('Type_Copies').trim(),
      // the file with how well the computer pilots fly (pilotlevels.js)
      computerPilots: node.val('Computer_Pilots').trim(),
      // the file with the abilities of its Heroes (abilityfile.js)
      pilotAbilities: node.val('Pilot_Abilities').trim(),
      // the file with the sounds it makes from tones (madesounds.js)
      madeSounds: node.val('Made_Sounds').trim(),
      // the script that draws the HUD while a player flies one of its craft (flighthud.js)
      flightHud: node.val('Flight_HUD').trim(),
      // the script that draws the HUD while a player fights on land (groundhud.js)
      groundHud: node.val('Ground_HUD').trim(),
      // the script that draws the screen where a player chooses a craft (deployscreen.js)
      deployScreen: node.val('Deploy_Screen').trim(),
      // the script that draws the screen where a battle is set up (setupscreen.js)
      setupScreen: node.val('Setup_Screen').trim(),
      // and whether that script has the controller to itself, which moves no pointer there then
      setupReadsPad: yes(node.child('Setup_Screen')?.attrs.Reads_Controller),
      // the script that draws the scoreboard and the choice of the next map, or null (scorescreen.js)
      scoreScreen: readScoreScreen(node),
      // the notes its deploy screen and its scoreboard share, by name (pagenotes.js)
      sharedNotes: plain(node.val('Shared_Notes')),
      // what the loading screen says about its battles (briefings.js)
      briefings: readBriefings(node.child('Briefings'), plain),
      // the keys of its own for its pilots (flightkeys.js)
      flightKeys: readFlightKeys(node.child('Flight_Keys')),
      // how it is seen in a VR headset (headsetoptions.js)
      headset: readHeadset(node.child('Headset')),
      // more cameras for its pilots (pilotviewrows.js, pilotviews.js)
      pilotViews: readPilotViews(node.child('Pilot_Views')),
      // how shots, blasts, engines and jumps look up close (flighteffects.js)
      battleEffects: readBattleEffects(node.child('Battle_Effects')),
      // the script that chooses the music (battlemusic.js)
      battleMusic: node.val('Battle_Music').trim(),
      // sounds for events the game or the mods beside it do not have (standinsounds.js)
      standIns: readStandIns(node.child('Stand_In_Sounds')),
      // how guns, jumps and the end of the battle sound (battlesounds.js)
      battleSounds: readBattleSounds(node.child('Battle_Sounds')),
      // what pilots and officers say (pilotvoices.js)
      voices: readVoices(node.child('Voices')),
      // the shortest side a space map needs for it; smaller ones are not offered
      smallestMap: parseFloat(node.val('Smallest_Map')) || 0,
      // the longest side one may have, or 0
      largestMap: parseFloat(node.val('Largest_Map')) || 0,
      // which objects of the map it shows, and how low its planets are (mapobjects.js)
      mapObjects: readMapObjects(node.child('Map_Objects')),
      // the skies its space battles have in place of those of the maps (mapskies.js), or null
      skies: readSkies(node.child('Skies')),
      // how the sky of its space battles is drawn (spacesky.js), or null
      spaceSky: readSpaceSky(node.child('Space_Sky')),
      // how the nebulae, ion storms and asteroid fields of its maps work (spacefields.js), or null
      spaceFields: readSpaceFields(node.child('Space_Fields')),
      // the land maps it can be fought over (groundfiles.js), or null
      ground: readBattleGround(node.child('Battle_Ground')),
      // changes units, teams and the map while the battle runs, so the battle runs on the page (see battleeditor.js)
      edits: yes(node.val('Edits_Battle')),
      // its battles in space may run on the battle thread (pilotthread.js)
      battleThread: yes(node.val('Battle_Thread')),
      ownMenu: readOwnMenu(node.child('Own_Menu')),
      // the button on the main menu it is found behind, and what its own button there says (frontend.js)
      mainMenu: yes(node.val('Direct_Control')) ? plain(node.val('Main_Menu')) : '',
      menuLabel: plain(node.child('Main_Menu')?.attrs.Label || ''),
      // that button starts its battle at once, without the setup screen
      startsAtOnce: yes(node.child('Main_Menu')?.attrs.At_Once)
    };
  });
}

// A mod script's id cannot be that of a game mode, as their settings and screens are kept side by side.
const SCRIPT_ID = 'SCRIPT-';
export function readModScripts(text) {
  const root = parseXML(text).child('Mod_Scripts');
  if (!root) return [];
  return root.all('Mod_Script').filter(node => node.attrs.Name).map(node => ({
    ...readScripted(node, SCRIPT_ID + node.attrs.Name.toUpperCase()),
    // the script for the galaxy map (galaxyscripts.js)
    galaxy: scriptPath(node.val('Galaxy_Script')),
    // the script that writes descriptions of units (descriptions.js)
    description: scriptPath(node.val('Description_Script')),
    // what the mod changes about how battles work
    rules: readBattleRules(node.child('Battle_Rules')),
    // and about the galaxy map
    mapRules: readMapRules(node.child('Map_Rules')),
    always: true
  }));
}

// Everything the files of one folder under Data/XML describe, by id: a later file replaces an earlier one's entry.
async function readFolder(folder, read) {
  const entries = new Map();
  for (const file of await simulationFiles(`XML\\\\${folder}\\\\[^\\\\]*\\.XML$`)) {
    const text = await fetchText(file.replace(/\\/g, '/')).catch(() => null);
    const embeddedMod = text && (await shippedWith(file));
    if (text) for (const entry of read(text)) entries.set(entry.id, { ...entry, embeddedMod });
  }
  return [...entries.values()];
}

let modes = null,
  scripts = null;
export const gameModes = () => (modes ||= readFolder('MODES', readGameModes).then(withKnownGrounds));
export const modScripts = () => (scripts ||= readFolder('MODSCRIPTS', readModScripts));

// What is on: all but the entries of an embedded mod switched off on the start page.
const switchedOn = entry => !entry.embeddedMod || embeddedOn(entry.embeddedMod);

// The modes the player can choose.
export const offeredModes = async () => (await gameModes()).filter(switchedOn);

// Scripts of a page read settings every frame, so what is stored is only parsed again when it has changed.
let storedText = null,
  storedValues = {};
function stored() {
  try {
    const text = localStorage.getItem(STORE) || '{}';
    if (text !== storedText) {
      storedValues = JSON.parse(text) || {};
      storedText = text;
    }
    return storedValues;
  } catch {
    return {};
  }
}

export function settingValue(setting, saved = stored()) {
  const value = saved[setting.mode]?.[setting.name];
  if (setting.toggle) return typeof value === 'boolean' ? value : setting.initial;
  return Number.isFinite(value) ? Math.min(setting.maximum, Math.max(setting.minimum, value)) : setting.initial;
}

export function storeSetting(setting, value) {
  const saved = stored();
  (saved[setting.mode] ||= {})[setting.name] = value;
  try {
    localStorage.setItem(STORE, JSON.stringify(saved));
  } catch {}
}

export const settingsOf = mode => (mode?.pages || []).flatMap(page => page.groups.flatMap(group => group.settings)).filter(setting => !setting.info);

// The value of a setting this edition already has, as its row in the Tweaks shows it.
export function gameSettingValue(setting) {
  const box = globalThis.document?.getElementById(setting.input);
  if (!box) return setting.initial;
  return setting.toggle ? box.checked : +box.value;
}

// The entry a battle setup carries for a mode. The battle-wide settings go with it, so every player, a saved game and a
// replay fight by the same rules; the personal ones stay on this machine.
export function modeSetup(mode) {
  const saved = stored(),
    settings = {};
  for (const setting of settingsOf(mode))
    if (!setting.personal) settings[setting.name] = setting.input ? gameSettingValue(setting) : settingValue(setting, saved);
  return { id: mode.id, settings, ...(mode.edits ? { edits: true } : {}) };
}

// The entries of a battle with every setting that is left to chance (Random) decided: a number at 0, or a choice at its
// first word. isOffered(mode, name, value): whether chance may choose this value in this battle.
export async function withChoices(entries, random = Math.random, isOffered = () => true) {
  const known = await gameModes();
  return entries.map(entry => {
    const mode = known.find(({ id }) => id === entry.id),
      open = settingsOf(mode).filter(
        setting => setting.random.length && entry.settings?.[setting.name] === (setting.choices.length ? 1 : 0)
      );
    if (!open.length) return entry;
    const choose = ({ name, random: all }) => {
      const some = all.filter(value => isOffered(mode, name, value)),
        values = some.length ? some : all;
      return [name, values[Math.floor(random() * values.length)]];
    };
    return { ...entry, settings: { ...entry.settings, ...Object.fromEntries(open.map(choose)) } };
  });
}

// The modes fought on land and in space at once that can be chosen.
export const frontModes = async () => (await offeredModes()).filter(mode => mode.fronts && mode.script);

// The modes fought as one of the units that can be chosen: those with an entry among the battle types, or those behind the
// button `menu` of the main menu, or all with null.
export const controlModes = async (menu = '') =>
  (await offeredModes()).filter(mode => mode.control && mode.script && (menu === null || mode.mainMenu === menu));

// The buttons the modes add to the main menu, in the order of their files.
export const mainMenus = async () => [
  ...new Set((await offeredModes()).filter(mode => mode.control && mode.script && mode.mainMenu).map(mode => mode.mainMenu))
];

// The modes of a battle, with the mode that rules this kind of battle added when none of them does.
async function withRules(setup, kind, id) {
  const known = await gameModes(),
    chosen = setup.modes || [];
  if (chosen.some(entry => known.some(mode => mode.id === entry.id && mode[kind]))) return chosen;
  const rules = known.find(mode => mode.id === id && mode[kind]);
  return rules ? [...chosen, modeSetup(rules)] : chosen;
}

// A battle on two fronts always has a mode that rules it: the one it was set up with, else Planetary. A battle fought as
// one of the units likewise, else Battlefront.
export const DEFAULT_FRONTS = 'PLANETARY';
export const DEFAULT_CONTROL = 'BATTLEFRONT';
export const withFrontRules = setup => withRules(setup, 'fronts', setup.frontRules || DEFAULT_FRONTS);
export const withControlRules = setup => withRules(setup, 'control', setup.controlRules || DEFAULT_CONTROL);

// The modes of a battle with something of their own for its players: `groundHud` on land, and in space `cockpits`,
// `flightHud`, `deployScreen`, `flightKeys`, `battleEffects`, `battleMusic`, `trueSizes`, `mapObjects`, `skies`, `spaceSky`,
// `spaceFields`, `typeCopies`, `computerPilots`, `pilotAbilities`, `madeSounds`, `headset` or `voices`.
export async function modesWith(part, setup) {
  const chosen = new Set((await withControlRules(setup || {})).map(entry => entry.id));
  return (await gameModes()).filter(mode => mode.control && mode[part] && chosen.has(mode.id));
}

// What the mods that are on change about the battles of this kind, 'space' or 'land'; null when they change nothing.
export async function battleRulesFor(battle) {
  const here = (await modScripts()).filter(entry => entry.battles.includes(battle) && switchedOn(entry));
  return combinedRules(here.map(entry => ({ rules: entry.rules, settings: modeSetup(entry).settings })));
}

// What the mods that are on change about the galaxy map, by the settings of now; null when they change nothing. They only
// change what this player sees, so in multiplayer each player has those of their own mods.
const mapMods = async () => (await modScripts()).filter(entry => entry.mapRules.length && switchedOn(entry));
export const modsChangeMap = async () => (await mapMods()).length > 0;
export const mapRules = async () => combinedRules((await mapMods()).map(entry => ({ rules: entry.mapRules, settings: modeSetup(entry).settings })));

// Puts the mod scripts that run in a battle of this kind ("space" or "land") into its setup. They are no part of a save:
// a loaded battle runs the scripts that are on now, with the settings of now. A replay keeps those it was recorded with.
// In multiplayer the host's mods run, with the host's settings, on the host's machine alone (modshare.js).
export async function addModScripts(setup, battle) {
  if (setup.replay) return;
  delete setup.modScripts;
  delete setup.battleRules;
  if (setup.attract || isJoined(setup)) return;
  const running = (await modScripts()).filter(entry => entry.script && entry.battles.includes(battle) && switchedOn(entry)),
    rules = await battleRulesFor(battle);
  if (running.length) setup.modScripts = running.map(modeSetup);
  if (rules) setup.battleRules = rules;
}

// The mod scripts for the galaxy map.
export const galaxyScripts = async () => (await modScripts()).filter(entry => entry.galaxy && switchedOn(entry));

// The mod scripts that write descriptions of units: each player has those of their own mods.
export const descriptionScripts = async () => (await modScripts()).filter(entry => entry.description && switchedOn(entry));

// The names of the mods whose scripts run by themselves in a multiplayer game: battles alone, or a conquest with its map.
export const runningMods = async conquest => (await modScripts()).filter(entry => (entry.script || (conquest && entry.galaxy)) && switchedOn(entry)).map(entry => entry.name);

// The Tweaks pages of the modes and mod scripts that are on, as the Tweaks screen lays them out.
export async function modeTweakPages() {
  const shared = new Map();
  const pages = [...(await offeredModes()), ...(await modScripts()).filter(switchedOn)].flatMap(mode =>
    mode.pages.filter(page => isFirst(shared, page, mode)).map((page, at) => ({
      ...page,
      modes: page.shared ? shared.get(page.shared) : [mode.id],
      groups: page.groups.map((group, row) => ({
        title: group.title,
        settings: group.settings.map((setting, column) => tweakRow(setting, [mode.id, at, row, column].join('_')))
      }))
    }))
  );
  // the pages without a heading of their own go under the game's
  pages.sort((a, b) => !!a.section - !!b.section);
  return pages.map((page, at) => ({ ...page, section: page.section === (pages[at - 1]?.section || '') ? undefined : page.section }));
}

// Whether a page is listed: of those that are shared only the first is. Notes the modes each of them belongs to.
function isFirst(shared, page, mode) {
  if (!page.shared) return true;
  const known = shared.get(page.shared);
  if (known) known.push(mode.id);
  else shared.set(page.shared, [mode.id]);
  return !known;
}

// The page the pause menu of a battle has a button for: that of a mode or mod script that runs in it.
export async function pausePage(setup) {
  const running = new Set([...(await withControlRules(setup)), ...(setup.modes || []), ...(setup.modScripts || [])].map(entry => entry.id));
  return (await modeTweakPages()).find(page => page.inPause && page.modes.some(id => running.has(id))) || null;
}

function tweakRow(setting, key) {
  if (setting.info) return { id: 'IDC_TWEAK_MODE_' + key, label: setting.label, info: setting, extraWidth: setting.extraWidth };
  const row = { id: 'IDC_TWEAK_MODE_' + key, label: setting.label, ...(setting.tip ? { tip: setting.tip } : {}), ...(setting.input ? { input: setting.input } : { setting }) };
  if (setting.toggle) return row;
  return {
    ...row,
    ...(setting.values ? { values: setting.values } : { min: setting.minimum, max: setting.maximum, step: setting.step }),
    extraWidth: setting.extraWidth,
    show: value => settingText(setting, value)
  };
}

const trimmed = number => String(Math.round(number * 100) / 100);
export function settingText(setting, value) {
  if (setting.choices?.length) return ownText(setting.choices[value - 1] || '');
  if (setting.zeroText && value === 0) return ownText(setting.zeroText);
  if (setting.maximumText && value === setting.maximum) return ownText(setting.maximumText);
  switch (setting.format.toLowerCase()) {
    case 'percent':
      return trimmed(value) + '%';
    case 'percent_multiplier':
      return (value / 100).toFixed(2) + 'x';
    case 'tenths':
      return (value / 10).toFixed(1);
    case 'tenths_multiplier':
      return (value / 10).toFixed(1) + 'x';
    case 'seconds':
      return trimmed(value) + ' s';
    default:
      return Math.abs(value) >= 1000 ? value.toLocaleString('en-US') : trimmed(value);
  }
}
