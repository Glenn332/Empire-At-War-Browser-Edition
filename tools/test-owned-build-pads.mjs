// A build pad that belongs to a player from the start (a pod some mods sell at the station and deploy like a ship)
// offers what its player can build there, without being captured first.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { db, loadGameData } from '../public/js/gamedata.js';
import { loadMap } from '../public/js/ted.js';
import { preloadModels } from '../public/js/model.js';
import { World, Team, Player, modelsForType } from '../public/js/game/sim.js';
import { seedSim } from '../public/js/game/simrandom.js';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const key = archive.resolve(decodeURIComponent(String(input).replace(/^asset\//, '').split('?')[0]));
  const bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
await loadGameData();
const map = await loadMap('_MP_SPACE_KUAT.TED');
const padType = db.type('Defense_Satellite_Laser_Pad');
const models = new Set(),
  seen = new Set();
modelsForType(padType, ['Empire'], models, seen);
await preloadModels([...models].filter(Boolean));

seedSim(50);
const silent = new Proxy({}, { get: () => () => {} });
const world = new World({ scene: new THREE.Scene(), fx: silent, audio: silent, map });
world.modelOpts = { headless: true };
world.artReady = () => true;
world.onEvent = () => {};
world.fog = false;
const [empire, rebel] = ['Empire', 'Rebel'].map((name, index) =>
  world.addPlayer(new Player(index, world.addTeam(new Team(index, name)), {}))
);
empire.credits = 100000;

const neutralPad = world.spawn(padType, world.neutral, 3000, 0);
assert.equal(world.buildOptions(neutralPad, empire).length, 0, 'a neutral pad has to be captured first');

const ownPad = world.spawn(padType, empire, 0, 0);
ownPad.capture = null;
const [satellite] = world.buildOptions(ownPad, empire);
assert.ok(satellite, 'a pad deployed by a player offers its list at once');
assert.equal(world.buildOptions(ownPad, rebel).length, 0, 'but not to the enemy');
assert.equal(world.cantBuild(ownPad, satellite, empire), null);

const built = world.spawn(satellite, empire, 0, 0);
built.padOf = ownPad;
ownPad.padChild = built;
world.kill(built);
assert.equal(ownPad.padChild, null);
assert.equal(ownPad.padOwner, empire, 'a pad nobody can capture stays with its player when its building is lost');
assert.ok(world.buildOptions(ownPad, empire).length);
console.log('ok');
