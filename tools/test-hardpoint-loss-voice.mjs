import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';

// A destroyed hardpoint of the player's ship asks the audio for its SFXEvent_Hardpoint_Destroyed line and says
// the hardpoint's kind, which "Limit repeated hardpoint-loss announcements" (Tweaks) goes by.
let gameDir = process.env.SWR_GAME || fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const archive = openGame(gameDir);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const S = await import('../public/js/game/sim.js');
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { seedSim } = await import('../public/js/game/simrandom.js');

const maps = [...archive.index.keys()].filter(n => /\\MAPS\\[^\\]*\.TED$/.test(n));
const map = await loadMap(
  maps
    .find(n => /_SPACE_PLANET_/.test(n) && /KUAT/.test(n))
    .split('\\')
    .pop()
);
const T = n => {
  const t = db.type(n);
  assert(t, n);
  return t;
};
{
  const names = new Set();
  for (const n of ['Star_Destroyer', 'Calamari_Cruiser']) S.modelsForType(T(n), null, names, new Set());
  await preloadModels([...names].filter(Boolean));
}
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
const heard = [];
const audio = new Proxy(
  { hardpointLost: (player, name, from, kind) => heard.push({ player, name, from, kind }) },
  { get: (t, k) => t[k] || nothing[k] }
);

S.resetEntityIds();
seedSim(1);
const w = new S.World({ scene: new THREE.Scene(), fx: nothing, audio, map });
w.modelOpts = { headless: true };
w.artReady = () => true;
w.onEvent = () => {};
w.fog = false;
const [empire, rebel] = ['Empire', 'Rebel'].map((f, i) =>
  w.addPlayer(new S.Player(i, w.addTeam(new S.Team(i, f)), { credits: 1e6, human: i === 0 }))
);
const sd = w.spawn(T('Star_Destroyer'), empire, 0, 0),
  mc = w.spawn(T('Calamari_Cruiser'), rebel, 5000, 0);
const line = (u, kind) => u.type.tuples('SFXEvent_Hardpoint_Destroyed').find(t => t[0].toUpperCase() === kind)?.[1];
const first = (u, kind) => u.hardpoints.find(h => h.kind === kind && h.destroyable && h.alive);

const laser = first(sd, 'HARD_POINT_WEAPON_LASER'),
  engine = first(sd, 'HARD_POINT_ENGINE');
assert(laser && engine, 'the Star Destroyer has a turbolaser and an engine hardpoint');
assert(line(sd, 'HARD_POINT_WEAPON_LASER') && line(sd, 'HARD_POINT_ENGINE'), 'and a line for losing each');
w.destroyHardpoint(sd, laser, null);
w.destroyHardpoint(sd, engine, null);
w.destroyHardpoint(mc, first(mc, 'HARD_POINT_WEAPON_LASER'), null);
// Plain values only: a failed deepEqual prints both sides in full (Node inspects them with no array limit), and a
// player or unit reaches the whole world, its scene and every loaded model.
assert.deepEqual(
  heard.map(h => [h.player === empire, h.name, h.from === sd, h.kind]),
  [
    [true, line(sd, 'HARD_POINT_WEAPON_LASER'), true, 'HARD_POINT_WEAPON_LASER'],
    [true, line(sd, 'HARD_POINT_ENGINE'), true, 'HARD_POINT_ENGINE']
  ],
  "the player's own ship names each lost hardpoint's kind, and the computer's ship says nothing"
);

console.log('hardpoint loss: the line, the ship and the hardpoint kind go to the audio');
