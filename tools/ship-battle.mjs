// A small battle in space with one mod script, for tests: the script's files are given as texts, the game data is real.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
import { serveMods } from './front-rules.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
const nothing = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
const STEP = 1 / 30;

// files: the mod by path. models: names of the types whose models are needed.
export async function shipBattles({ files, models, map: mapName = '_MP_SPACE_ALDERAAN.TED', rules = null }) {
  globalThis.fetch = async input => {
    const path = String(input);
    if (path.startsWith('api/find?q=')) {
      const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
      return new Response(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name))));
    }
    const found = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
      bytes = found && archive.read(found);
    return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
  };
  serveMods(new Map(Object.entries(files).map(([path, text]) => [path.replace(/\//g, '\\').toUpperCase(), text])));
  globalThis.localStorage ||= { getItem: () => null, setItem() {} };
  const THREE = await import('../public/vendor/three/build/three.module.js');
  const { db, loadGameData } = await import('../public/js/gamedata.js');
  await loadGameData();
  const S = await import('../public/js/game/sim.js');
  const { loadMap } = await import('../public/js/ted.js');
  const { preloadModels } = await import('../public/js/model.js');
  const { seedSim } = await import('../public/js/game/simrandom.js');
  const { ScriptHost } = await import('../public/js/game/scripts.js');
  const { modScripts, modeSetup } = await import('../public/js/game/gamemodes.js');
  const { snapshot, restore } = await import('../public/js/game/savegame.js');
  const map = await loadMap(mapName);
  const prepare = async types => {
    const names = new Set();
    for (const type of types) S.modelsForType(type, null, names, new Set());
    await preloadModels([...names].filter(Boolean));
  };
  await prepare(models.map(name => db.type(name)));
  const [script] = (await modScripts()).filter(entry => entry.script);
  assert.ok(script, 'the mod script is found');

  // Two sides, 0 the Empire and 1 the Rebels, both people. The map's own neutral objects stay out of it.
  async function battle({ settings = {}, seed = 5, humans = [true, true] } = {}) {
    S.resetEntityIds();
    seedSim(seed);
    const world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map }),
      seen = { events: [], messages: [], screens: new Map(), hud: [], named: [] };
    world.modelOpts = { headless: true };
    world.artReady = () => true;
    world.fog = false;
    if (rules) world.battleRules = rules;
    const players = ['Empire', 'Rebel'].map((name, id) => world.addPlayer(new S.Player(id, world.addTeam(new S.Team(id, name)), { credits: 0, human: humans[id] })));
    const setup = {
      mapFile: mapName, credits: 0, popCap: 0, teamFactions: ['Empire', 'Rebel'],
      players: players.map((player, team) => ({ human: humans[team], team })), modScripts: [{ ...modeSetup(script), settings: { ...modeSetup(script).settings, ...settings } }]
    };
    const game = {
      world, map, setup, human: players[0], ais: [], audio: nothing, fx: nothing, renderer: { rig: { target: { x: 0, y: 0, z: 0 }, distance: 1, yaw: 0, pitch: 0 } }, ui: { groups: new Map(), selection: [] },
      modeHud: elements => (seen.hud = elements),
      modeScreen: (mode, id, data, player) => (data ? seen.screens.set(id, { ...data, mode, player }) : seen.screens.delete(id)),
      modeMessage: (text, player, good) => seen.messages.push({ text, player, good }),
      unitNamed: (unit, name) => seen.named.push(name)
    };
    const host = (game.scripts = world.scripts = await ScriptHost.create(game));
    world.onEvent = (kind, data) => {
      seen.events.push([kind, data]);
      host.modes.onEvent(kind, data);
    };
    const check = () => assert.deepEqual([...host.errors], []);
    const run = seconds => {
      for (let step = Math.round(seconds / STEP); step > 0; step--) {
        world.update(STEP);
        host.modes.update();
      }
      check();
    };
    // a ship that neither moves nor shoots
    const ship = (typeOrName, side, x, y, heading = 0) => {
      const unit = world.spawn(typeof typeOrName === 'string' ? db.type(typeOrName) : typeOrName, players[side], x, y, heading);
      unit.setOrder({ kind: 'idle' });
      unit.holdFire = true;
      unit.noGarrison = true;
      return unit;
    };
    return { world, players, game, host, seen, run, ship, check };
  }
  const again = async (from, options) => {
    const save = JSON.parse(JSON.stringify(snapshot(from.game))),
      to = await battle(options);
    const { refs } = restore(to.game, save);
    const { restoreBattleScripts } = await import('../public/js/game/tacticalsave.js');
    if (save.battle.scripts) restoreBattleScripts(to.game, save.battle.scripts, null, reference => refs.get(reference));
    return to;
  };
  return { db, S, battle, again, prepare, map };
}
