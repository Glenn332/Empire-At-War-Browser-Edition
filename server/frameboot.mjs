// Runs inside a frame's realm: loads the game there and starts what the game around it asked for.
import { launch } from './launch.mjs';

export async function boot() {
  const { headlessHost } = await import('./headlesshost.mjs');
  globalThis.headlessHost = headlessHost;
  const { loadGameData } = await import('../public/js/gamedata.js');
  await loadGameData();
  const { launchInFrame } = await import('../public/js/main.js');
  const query = new URLSearchParams(location.search);
  if (!(await launchInFrame(query, launch)) && window.parent.matchSetup) await launch(window.parent.matchSetup);
}
