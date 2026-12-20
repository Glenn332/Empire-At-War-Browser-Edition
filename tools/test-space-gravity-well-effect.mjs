// A ship's model carries one effect per ability: the Interdictor has PGW_ for its gravity well and PRS_ for its
// missile jammer. Each shows only while its own ability is on.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('file:')) return new Response(readFileSync(fileURLToPath(path.split('?')[0])));
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
globalThis.postMessage = () => {};

const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { World, Team, Player, modelsForType } = await import('../public/js/game/sim.js');
const { useAbility } = await import('../public/js/game/abilities.js');

const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
const world = new World({
  scene: new THREE.Scene(),
  fx: nothing,
  audio: nothing,
  map: await loadMap('_SPACE_PLANET_BESPIN_PIRACY.TED', { teams: 2 })
});
world.artReady = () => true;
world.onEvent = () => {};
const player = world.addPlayer(new Player(0, world.addTeam(new Team(0, 'Empire')), { human: true, color: new THREE.Color(0xffffff) }));
world.viewer = player;

const type = db.type('Interdictor_Cruiser');
await preloadModels([...modelsForType(type, null, new Set(), new Set())].filter(Boolean));
const ship = world.spawn(type, player, 0, 0, 0),
  shown = () => ship.modeProxies.filter(px => ship.modeOn(px.mode)).map(px => px.name.toLowerCase());

assert.deepEqual(shown(), [], 'no ability effect shows at rest');
useAbility(world, ship, 'INTERDICT', true);
assert.deepEqual(shown(), ['pgw_grav_well'], 'the gravity well shows its own effect');
useAbility(world, ship, 'INTERDICT', false);
useAbility(world, ship, 'MISSILE_SHIELD', true);
assert.deepEqual(shown(), ['prs_interdict_fx'], 'the missile jammer shows its own effect');
console.log('PASS: the gravity well and the missile jammer each show their own effect');
process.exit(0);
