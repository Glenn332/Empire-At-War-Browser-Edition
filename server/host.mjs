// One run of the server: opens the game's data, connects to the lobby and keeps a room. Started by dedicated.mjs, which
// starts it again when it ends.
import path from 'node:path';
import { BanList } from './bans.mjs';
import { readConfig } from './config.mjs';
import { SettingsError } from './settingserror.mjs';
import { unknownSettings } from './games.mjs';
import { GameClock } from './gameclock.mjs';
import { addressOf, openDirectLinks } from './directlinks.mjs';
import { startRuntime } from './runtime.mjs';
import { fileStorage } from './storage.mjs';
import { watchForUpdates } from './updates.mjs';

const AGAIN = 0,
  FAILED = 1,
  SHUT_DOWN = 3,
  WRONG_SETTINGS = 4,
  UPDATE = 5,
  HELD_TRIES = 20,
  HELD_WAIT = 5000;
const log = (...words) => console.log(new Date().toISOString().slice(0, 19).replace('T', ' '), ...words);
const CODE_KEY = 'dedicated.code',
  LAST_KEY = 'dedicated.campaign';

function joinCode(config, newGameId) {
  const code = config.code || localStorage.getItem(CODE_KEY) || newGameId();
  localStorage.setItem(CODE_KEY, code);
  return code;
}

// The campaign this server is in the middle of: since when, and for which maps of its settings. None once it was played
// to its end.
function runningCampaign(config) {
  const last = JSON.parse(localStorage.getItem(LAST_KEY) || 'null');
  return config.resume && last?.maps === String(config.maps) ? last : null;
}

// The newest autosave of the campaign that was running.
async function savedCampaign(config) {
  const running = config.game === 'campaign' && runningCampaign(config);
  if (!running) return null;
  const { getSave, listSaves, validate } = await import('../public/js/game/savegame.js');
  for (const { id, saved } of await listSaves()) {
    if (new Date(saved).getTime() < running.since) continue;
    const save = await getSave(id);
    if (save?.mode === 'galactic' && save.multiplayer && !validate(save)) return save;
  }
  return null;
}

// The lobby keeps a host that vanished for a while, so its connection can come back. A server started again after a
// crash waits for that to pass.
async function openRoom(net, code) {
  for (let left = HELD_TRIES; ; left--)
    try {
      return await net.connect(code, { host: true, name: 'Dedicated server', gated: true });
    } catch (error) {
      if (!left || !/already has a host/.test(error.message)) throw error;
      if (left === HELD_TRIES) log('The lobby still holds the last run of this server, waiting for it');
      await new Promise(resolve => setTimeout(resolve, HELD_WAIT));
    }
}

async function main() {
  const config = readConfig(process.argv.slice(2)),
    end = code => setTimeout(() => process.exit(code), 500),
    warning = unknownSettings(config);
  if (warning) log(warning);
  log(`Reading ${config.gameFolder}${config.mods.length ? ` with ${config.mods.length} mod(s)` : ''}`);
  await startRuntime({ gameFolder: config.gameFolder, mods: config.mods }, { storage: fileStorage(config.dataFolder) });
  if (config.lobby) localStorage.setItem('swr.lobby', config.lobby);
  else localStorage.removeItem('swr.lobby');
  Object.assign(window, {
    autosaveMinutes: config.autosaveMinutes,
    autosaveKeep: config.autosaveKeep,
    resultsSeconds: config.resultsSeconds
  });
  const [{ NetSession, newGameId }, { BUILD }, { LOBBY }, { openCatalog }, { Room }, { openAdminDesk }] = await Promise.all([
    import('../public/js/net.js'),
    import('../public/js/build.js'),
    import('../public/js/deploy.js'),
    import('./catalog.mjs'),
    import('./room.mjs'),
    import('./admins.mjs')
  ]);
  await (await import('./modeoptions.mjs')).applyModeOptions(config.modeOptions);
  if (!config.lobby) localStorage.setItem('swr.lobby', LOBBY);
  const net = new NetSession(),
    code = joinCode(config, newGameId),
    save = await savedCampaign(config);
  window.gameFailed = error => {
    log('The game failed', error);
    net.close();
    end(FAILED);
  };
  const relayOnly = config.directLinks ? await openDirectLinks(config) : 'directLinks is off';
  if (relayOnly) log(`Players connect through the lobby only: ${relayOnly}`);
  await net.protect(code, config.password);
  await openRoom(net, code);
  net.on('away', () => log('Connection to the lobby lost, trying again'));
  net.on('back', () => log('Connected to the lobby again'));
  net.on('link', (peer, mode) =>
    log(`Player ${peer} is connected ${mode === 'direct' ? `directly from ${addressOf(net.links.get(peer))}` : 'through the lobby'}`)
  );
  net.on('closed', why => {
    log(`The room was closed: ${why}`);
    end(FAILED);
  });
  let isUpdating = false;
  const room = new Room({
    net,
    config,
    catalog: await openCatalog(),
    version: config.version || BUILD,
    content: {
      edition: 'foc',
      mods: config.mods.map(folder => ({
        name: path.basename(folder),
        workshop: /^\d+$/.test(path.basename(folder)) ? path.basename(folder) : null
      }))
    },
    save,
    log,
    hadPlayers: !!process.env.DEDICATED_HAD_PLAYERS,
    playerCame: () => process.send?.('player'),
    finished({ over, error, shutDown }) {
      if (error) log('The room could not be opened again', error);
      if (over) localStorage.removeItem(LAST_KEY);
      room.close();
      end(error ? FAILED : isUpdating ? UPDATE : shutDown ? SHUT_DOWN : AGAIN);
    }
  });
  await openAdminDesk({ net, room, clock: new GameClock(room), bans: new BanList(localStorage), config, code, log });
  await room.open();
  if (config.game === 'campaign' && !save) localStorage.setItem(LAST_KEY, JSON.stringify({ since: Date.now(), maps: String(config.maps) }));
  log(`Join code: ${code}`);
  const { DEDICATED_FEED: feed, DEDICATED_LOOK_SECONDS: lookSeconds } = process.env;
  if (feed)
    watchForUpdates({
      feed,
      build: BUILD,
      isFree: () => room.isFree,
      update(build) {
        isUpdating = true;
        room.shutDown(`Changing to build ${build}`);
      },
      log,
      ...(lookSeconds ? { every: lookSeconds * 1000 } : {})
    });
  // ('disconnect': dedicated.mjs is gone)
  for (const signal of ['SIGINT', 'SIGTERM', 'disconnect'])
    process.once(signal, () => {
      room.close();
      end(AGAIN);
    });
}

main().catch(error => {
  const isSetting = error instanceof SettingsError;
  console.error(isSetting ? error.message : error);
  process.exit(isSetting ? WRONG_SETTINGS : FAILED);
});
