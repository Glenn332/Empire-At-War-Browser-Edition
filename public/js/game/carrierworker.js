import './workeroverlay.js';
import { Scene } from '../../vendor/three/build/three.module.js';
import { db, loadGameData } from '../gamedata.js';
import { useEdition } from '../edition.js';
import { World, Player, Team } from './sim.js';
import { seedSim } from './simrandom.js';
import { ScriptHost } from './scripts.js';
import { loadSpaceBrain } from './spacebrain.js';

// Run just the carrier script in an isolated battle. Never advance the live clock,
// draw from the battle random sequence or run a mod script on the menu thread.
export async function previewScript(name, faction, era) {
  seedSim(1);
  const map = { objects: [], playMin: [-5000, -5000], playMax: [5000, 5000] };
  const world = new World({ scene: new Scene(), fx: {}, audio: { playFor() {} }, map, battleEra: era });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.onEvent = () => {};
  world.fog = false;
  const player = world.addPlayer(new Player(0, world.addTeam(new Team(0, faction)), { credits: 0 }));
  const game = { world, land: false, map, setup: { instant: {}, battleEra: era }, human: player, ais: [] };
  const host = world.scripts = await ScriptHost.create(game);
  host.brains.set(player, await loadSpaceBrain(player.factionName));
  const ship = world.spawn(db.type(name), player, 0, 0, 0, { unitEra: era });
  await host.prime();
  await host.settle();
  for (let second = 0; second < 60 && ship?.ownScript?.state === 'run'; second++) {
    while (host.fetching) await new Promise(resolve => setTimeout(resolve, 5));
    if (!ship.ownScript.loading) world.time++;
    host.service(ship.ownScript);
  }
  if (host.errors.size && !world.squads.length) throw new Error('Carrier script failed');
  return world.squads.map(squad => squad.type.name);
}

if (typeof WorkerGlobalScope !== 'undefined') {
  globalThis.SWR_NOJOBS = true;
  let ready;
  self.onmessage = async ({ data }) => {
    if (data.k !== 'preview') return;
    try {
      globalThis.SWR_BASE = data.base;
      useEdition(data.edition);
      ready ??= loadGameData(() => {}, { language: data.language });
      await ready;
      const flights = await previewScript(data.name, data.faction, data.era);
      postMessage({ flights });
    } catch (error) {
      console.warn('Carrier preview', error);
      postMessage({ flights: null });
    }
  };
}
