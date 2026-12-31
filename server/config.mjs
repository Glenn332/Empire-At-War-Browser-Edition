// The settings of a server: a JSON file, with anything given on the command line (--name value) over it.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { isIP } from 'node:net';
import path from 'node:path';
import { CONQUEST_BATTLES, GAME_NAMES } from './games.mjs';
import { SettingsError } from './settingserror.mjs';

const DEFAULTS = {
  channel: 'stable',
  name: 'Dedicated server',
  password: '',
  adminPassword: '',
  adminAddress: [],
  game: 'space',
  maps: [],
  mods: [],
  minimumPlayers: 1,
  hotJoin: true,
  listed: true,
  directLinks: true,
  port: 0,
  autosaveMinutes: 10,
  autosaveKeep: 3,
  resume: true,
  resultsSeconds: 20,
  emptyMinutes: 5,
  shutDownWhenEmpty: false,
  dataFolder: 'dedicated-data',
  settings: {},
  modeOptions: {}
};
const CHANNELS = ['stable', 'nightly'];
const HIGHEST_PORT = 65535,
  SHORTEST_ADMIN_PASSWORD = 8;
const NUMBERS = ['minimumPlayers', 'autosaveMinutes', 'autosaveKeep', 'resultsSeconds', 'emptyMinutes', 'port'];
const SWITCHES = ['hotJoin', 'listed', 'directLinks', 'resume', 'shutDownWhenEmpty'];
const LISTS = ['maps', 'mods', 'adminAddress'];
const RECORDS = ['settings', 'modeOptions'];
// (servers update by themselves: a setting that gets another name has to go on working under the old one)
export const KNOWN = new Set([
  ...Object.keys(DEFAULTS),
  'gameFolder',
  'lobby',
  'code',
  'version',
  'slots',
  'teamFactions',
  'welcome',
  'conquestBattles'
]);

function readRecord(name, text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new SettingsError(`Give --${name} as JSON, such as '{"battlefront":{"landTickets":300}}'.`);
  }
}

function fromCommandLine(words) {
  const given = {};
  for (let index = 0; index < words.length; index += 2) {
    const name = words[index].replace(/^--/, ''),
      value = words[index + 1];
    if (!words[index].startsWith('--') || value === undefined)
      throw new SettingsError(`Give every option as --name value (at "${words[index]}").`);
    if (LISTS.includes(name)) (given[name] ||= []).push(value);
    else if (RECORDS.includes(name)) given[name] = readRecord(name, value);
    else given[name] = NUMBERS.includes(name) ? +value : SWITCHES.includes(name) ? value !== 'false' : value;
  }
  return given;
}

// The admin password is typed into the console of a page, which takes no backquote and splits a line at its spaces.
function checkAdmins({ adminPassword, adminAddress, directLinks }) {
  const addresses = [adminAddress].flat().filter(Boolean),
    wrong = addresses.find(address => !isIP(address));
  if (adminPassword && (typeof adminPassword !== 'string' || adminPassword.length < SHORTEST_ADMIN_PASSWORD || /[\s`]/.test(adminPassword)))
    throw new SettingsError(`adminPassword needs at least ${SHORTEST_ADMIN_PASSWORD} characters, without spaces or \`.`);
  if (wrong) throw new SettingsError(`adminAddress "${wrong}" is not an IP address.`);
  if (addresses.length && !adminPassword) throw new SettingsError('adminAddress says where admins may log in from: set adminPassword too.');
  if (addresses.length && !directLinks)
    throw new SettingsError('adminAddress needs directLinks: the lobby does not tell a server the address of a player.');
}

// (a file saved by Notepad may begin with a mark of its encoding)
function readSettings(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new SettingsError(`${file} cannot be read: ${error.message}. Folders are written with / and not with \\.`);
  }
}

export function readConfig(words) {
  const { config: file, ...given } = fromCommandLine(words),
    folder = file ? path.dirname(path.resolve(file)) : process.cwd(),
    config = { ...DEFAULTS, ...(file ? readSettings(file) : {}), ...given };
  const unknown = Object.keys(config).filter(name => !KNOWN.has(name));
  if (unknown.length) throw new SettingsError(`Unknown settings: ${unknown.join(', ')}`);
  if (!config.gameFolder) throw new SettingsError('Set gameFolder to the folder the game is installed in.');
  if (!GAME_NAMES.includes(config.game)) throw new SettingsError(`Unknown game "${config.game}". Use one of: ${GAME_NAMES.join(', ')}`);
  const battles = Object.keys(CONQUEST_BATTLES);
  if (config.conquestBattles !== undefined && !battles.includes(config.conquestBattles))
    throw new SettingsError(`Unknown conquestBattles "${config.conquestBattles}". Use one of: ${battles.join(', ')}`);
  for (const name of RECORDS)
    if (!config[name] || typeof config[name] !== 'object' || Array.isArray(config[name]))
      throw new SettingsError(`${name} has to be a list of options in { }.`);
  if (!CHANNELS.includes(config.channel)) throw new SettingsError(`Unknown channel "${config.channel}". Use stable or nightly.`);
  for (const name of NUMBERS)
    if (!Number.isFinite(config[name]) || config[name] < 0) throw new SettingsError(`${name} has to be a number.`);
  if (!Number.isInteger(config.port) || config.port > HIGHEST_PORT)
    throw new SettingsError(`port has to be a port number (up to ${HIGHEST_PORT}).`);
  if (config.autosaveMinutes && (!Number.isInteger(config.autosaveKeep) || config.autosaveKeep < 1))
    throw new SettingsError('autosaveKeep has to be a whole number, 1 or more. Set autosaveMinutes to 0 for no autosaves.');
  checkAdmins(config);
  for (const name of ['gameFolder', 'dataFolder']) config[name] = path.resolve(folder, config[name]);
  config.mods = config.mods.map(mod => path.resolve(folder, mod));
  for (const needed of [config.gameFolder, ...config.mods])
    if (!existsSync(needed)) throw new SettingsError(`There is no folder ${needed}`);
  for (const mod of config.mods)
    if (!readdirSync(mod).some(name => /^data$/i.test(name)))
      throw new SettingsError(`${mod} is not the folder of a mod: it has no Data folder in it.`);
  return config;
}
