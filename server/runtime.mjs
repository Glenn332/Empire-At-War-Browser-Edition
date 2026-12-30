// Makes this process able to run the game's own classes without a page.
import { installFrames } from './frames.mjs';
import { installGameFiles } from './gamefiles.mjs';
import { installLibraries } from './libraries.mjs';
import { installPageStandIns } from './standins.mjs';
import { installThreads } from './threads.mjs';

export async function startRuntime(files, { storage } = {}) {
  installLibraries();
  installGameFiles(files);
  installPageStandIns(globalThis, { storage });
  installThreads(files);
  installFrames(globalThis);
  globalThis.headlessHost = (await import('./headlesshost.mjs')).headlessHost;
  const { loadGameData } = await import('../public/js/gamedata.js');
  await loadGameData();
}
