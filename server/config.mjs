// The settings of a server: a JSON file, with anything given on the command line (--name value) over it.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { GAME_NAMES } from './games.mjs';

const DEFAULTS = {
  name: 'Dedicated server',
  password: '',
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
  dataFolder: 'dedicated-data',
  settings: {}
};
const HIGHEST_PORT = 65535;
const NUMBERS = ['minimumPlayers', 'autosaveMinutes', 'autosaveKeep', 'resultsSeconds', 'emptyMinutes', 'port'];
const SWITCHES = ['hotJoin', 'listed', 'directLinks', 'resume'];
const LISTS = ['maps', 'mods'];
const KNOWN = new Set([...Object.keys(DEFAULTS), 'gameFolder', 'lobby', 'code', 'version', 'slots', 'teamFactions', 'welcome']);

function fromCommandLine(words) {
  const given = {};
  for (let index = 0; index < words.length; index += 2) {
    const name = words[index].replace(/^--/, ''),
      value = words[index + 1];
    if (!words[index].startsWith('--') || value === undefined) throw new Error(`Give every option as --name value (at "${words[index]}").`);
    if (LISTS.includes(name)) (given[name] ||= []).push(value);
    else given[name] = NUMBERS.includes(name) ? +value : SWITCHES.includes(name) ? value !== 'false' : value;
  }
  return given;
}

export function readConfig(words) {
  const { config: file, ...given } = fromCommandLine(words),
    folder = file ? path.dirname(path.resolve(file)) : process.cwd(),
    config = { ...DEFAULTS, ...(file ? JSON.parse(readFileSync(file, 'utf8')) : {}), ...given };
  const unknown = Object.keys(config).filter(name => !KNOWN.has(name));
  if (unknown.length) throw new Error(`Unknown settings: ${unknown.join(', ')}`);
  if (!config.gameFolder) throw new Error('Set gameFolder to the folder the game is installed in.');
  if (!GAME_NAMES.includes(config.game)) throw new Error(`Unknown game "${config.game}". Use one of: ${GAME_NAMES.join(', ')}`);
  for (const name of NUMBERS) if (!Number.isFinite(config[name]) || config[name] < 0) throw new Error(`${name} has to be a number.`);
  if (!Number.isInteger(config.port) || config.port > HIGHEST_PORT)
    throw new Error(`port has to be a port number (up to ${HIGHEST_PORT}).`);
  for (const name of ['gameFolder', 'dataFolder']) config[name] = path.resolve(folder, config[name]);
  config.mods = config.mods.map(mod => path.resolve(folder, mod));
  for (const needed of [config.gameFolder, ...config.mods]) if (!existsSync(needed)) throw new Error(`There is no folder ${needed}`);
  return config;
}
