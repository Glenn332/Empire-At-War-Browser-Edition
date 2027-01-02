// A joined player sees the barrels of a tank slide back with the bolts the host sends.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { LandGame } = await import('../public/js/game/landgame.js');
const { LandWorld } = await import('../public/js/game/land.js');
const { networkLand } = await import('../public/js/game/landauthority.js');
const { loadMap } = await import('../public/js/ted.js');

const FACTIONS = ['Rebel', 'Empire'],
  map = await loadMap('_Land_Planet_Bestine_02.ted'),
  channel = [];
function machine(host) {
  const world = new LandWorld(map, new THREE.Scene(), { factions: FACTIONS, teams: [0, 1] });
  world.fixed = true;
  world.spawnsPending = 0;
  const game = Object.assign(Object.create(LandGame.prototype), {
    world,
    setup: { fog: false },
    factions: FACTIONS,
    teams: [0, 1],
    me: host ? 0 : 1,
    losses: new Map(),
    end() {}
  });
  game.lock = {
    game,
    host,
    peers: [host ? 1 : 0],
    gone: new Set(),
    started: true,
    tick: 0,
    tx: (peer, message) => channel.push([peer, JSON.parse(JSON.stringify(message))])
  };
  return game;
}
const host = machine(true),
  guest = machine(false);
await host.world.spawn('T4B_Tank', 200, 200, 0, 0);
await host.world.spawn('T2B_Tank', 330, 200, Math.PI, 1);
networkLand(host);
networkLand(guest);
const hostStream = host.lock.tacticalStream,
  guestStream = guest.lock.tacticalStream;
let now = performance.now() + 1000;
async function deliver() {
  host.lock.tick++;
  host.world.time += 0.5;
  hostStream.publish((now += 1000));
  while (hostStream.publisher.connections.get(1).sending) await new Promise(resolve => setImmediate(resolve));
  while (channel.length) {
    const [peer, message] = channel.shift();
    if (peer === 1) guestStream.receive(0, message);
    else hostStream.receive(1, message);
    await guestStream.subscriber.queue;
  }
  await guestStream.view.playUpTo(Infinity);
}
const tankOf = ({ world }) => world.units.find(unit => unit.type.name === 'T4B_Tank');
try {
  await deliver();
  const shooter = tankOf(host),
    seen = tankOf(guest);
  assert(seen && !seen.recoil);
  host.world.setAnim(shooter, 'attack');
  await deliver();
  guest.world.setAnim(seen, 'attack');
  guest.world.pose(seen, 0.07);
  const barrel = seen.weapon.muzzles[0].bone.parent,
    rest = barrel.position.clone();
  assert(!seen.recoil && !seen.anim, 'aiming alone moves nothing');
  host.world.fire(
    shooter,
    host.world.units.find(unit => unit.type.name === 'T2B_Tank')
  );
  assert(shooter.recoil);
  await deliver();
  assert(seen.recoil, 'the bolt brings its recoil along');
  guest.world.pose(seen, 0.07);
  assert(barrel.position.distanceTo(rest) > 3);
  for (let frame = 0; frame < 30; frame++) guest.world.pose(seen, 1 / 60);
  assert(!seen.recoil && barrel.position.distanceTo(rest) < 1e-6);
  console.log('A joined player sees the recoil with the bolt.');
} finally {
  archive.close();
}
process.exit(0);
