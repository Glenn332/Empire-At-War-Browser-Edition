// The kinds of game a server can host, by the name its settings give them, and the room each one opens with.
import { SettingsError } from './settingserror.mjs';
import { findNamed } from './catalog.mjs';

const GAMES = {
  space: { type: 'space', maps: 'space' },
  land: { type: 'land', maps: 'land' },
  control: { type: 'control', maps: 'land' },
  campaign: { type: 'campaign' },
  'battlefront-space': { type: 'planetary', maps: 'space', shooter: true },
  'battlefront-land': { type: 'planetary', maps: 'land', shooter: true },
  'battlefront-planetary': { type: 'planetary', maps: 'land', shooter: true, orbit: true },
  planetary: { type: 'planetaryRTS', maps: 'land', orbit: true }
};
export const GAME_NAMES = Object.keys(GAMES);

// How the battles of a conquest are fought, by the name conquestBattles gives.
export const CONQUEST_BATTLES = {
  normal: {},
  'battlefront-land': { land: true },
  'battlefront-space': { space: true },
  battlefront: { land: true, space: true },
  'battlefront-planetary': { orbital: true },
  planetary: { rts: true }
};

// What the owner of the server can choose for the room (settings).
const BATTLE_SETTINGS = ['credits', 'popCap', 'fog', 'preBuilt', 'cheats'],
  CAMPAIGN_SETTINGS = [
    'credits',
    'tech',
    'maxTech',
    'autoResolve',
    'groundAutoResolve',
    'randomEvents',
    'landPopCap',
    'spacePopCap',
    'everyFaction',
    'cheats'
  ];
export const roomSettings = game => (GAMES[game].type === 'campaign' ? CAMPAIGN_SETTINGS : BATTLE_SETTINGS);

// What to tell the owner about names in settings that the game does not have. They are no reason to stop: a server that
// updates itself has to go on with the file it has.
export function unknownSettings({ game, settings }) {
  const known = roomSettings(game),
    unknown = Object.keys(settings).filter(name => !known.includes(name));
  return unknown.length ? `Unknown in settings: ${unknown.join(', ')}. The game "${game}" has: ${known.join(', ')}` : null;
}

const DEFAULTS = {
  popCap: 0,
  fog: true,
  preBuilt: true,
  cheats: false,
  groundAutoResolve: false,
  randomEvents: true,
  landPopCap: 0,
  spacePopCap: 0,
  everyFaction: true
};

function campaignStart(catalog, wanted, battles) {
  const entry = wanted ? findNamed(catalog.campaigns, wanted, campaign => campaign.name) : catalog.campaigns[0];
  if (!entry)
    throw new SettingsError(
      `No campaign "${wanted ?? ''}" in this game data. It has: ${catalog.campaigns.map(campaign => campaign.name).join(', ')}`
    );
  const number = (key, fallback) => catalog.constants.num(key, fallback);
  return {
    mapFile: entry.name,
    credits: number('MP_Default_Credits', 6000),
    tech: number('MP_Default_Start_Tech_Level', 1),
    maxTech: number('MP_Default_Max_Tech_Level', 5),
    autoResolve: number('MP_Default_Allow_Auto_Resolve', 2) === 0 ? 0 : 2,
    battleModes: { ...CONQUEST_BATTLES[battles] }
  };
}

function battleStart(catalog, game, wanted) {
  const offered = game.orbit ? catalog.maps[game.maps].filter(catalog.orbitOf) : catalog.maps[game.maps],
    map = wanted ? findNamed(offered, wanted) : offered[0];
  if (!map) throw new SettingsError(`No ${game.maps} map "${wanted ?? ''}" for this kind of game. There are: ${offered.join(', ')}`);
  return {
    mapFile: map,
    credits: 6000,
    ...(game.shooter ? { shooter: true } : {}),
    ...(game.orbit ? { spaceMap: catalog.orbitOf(map) } : {})
  };
}

// The settings (st) of a room, as the staging screen keeps them. `round` counts the games played: the maps take turns.
export async function roomState(catalog, config, round) {
  const game = GAMES[config.game];
  if (!game) throw new SettingsError(`Unknown game "${config.game}". Use one of: ${GAME_NAMES.join(', ')}`);
  const maps = [config.maps ?? []].flat(),
    wanted = maps[round % maps.length],
    start = game.type === 'campaign' ? campaignStart(catalog, wanted, config.conquestBattles) : battleStart(catalog, game, wanted),
    rules = await catalog.rulesFor(game.type),
    teams = config.teamFactions ?? catalog.factions;
  return {
    type: game.type,
    name: config.name,
    ...DEFAULTS,
    ...start,
    ...(rules ? { rules: rules.id, rulesName: rules.name, battles: rules.battles } : {}),
    teamFactions: Array.from({ length: 10 }, (_, team) => findNamed(catalog.factions, teams[team % teams.length]) ?? catalog.factions[0]),
    hotjoin: config.hotJoin && game.type !== 'planetaryRTS',
    ...config.settings
  };
}
