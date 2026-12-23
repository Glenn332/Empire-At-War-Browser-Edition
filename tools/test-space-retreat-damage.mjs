// A fleet on its retreat countdown stays a target and keeps taking damage, as in the original game: only the flight
// out of the battle takes it off the enemy's target list. A cancelled retreat leaves it a target as before.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const path = String(input);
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
const { spaceRetreat, startCinematicRetreat, stepCinematicJumps } = await import('../public/js/game/spacecampaign.js');

const DT = 1 / 30;
const typeNamed = name => {
  const type = db.type(name);
  assert(type, name);
  return type;
};
const maps = [...archive.index.keys()].filter(name => /\\MAPS\\[^\\]*\.TED$/.test(name));
const map = await loadMap(
  maps
    .find(name => /_SPACE_PLANET_/.test(name) && /KUAT/.test(name))
    .split('\\')
    .pop()
);
{
  const names = new Set(),
    seen = new Set();
  for (const name of ['Star_Destroyer', 'Calamari_Cruiser']) S.modelsForType(typeNamed(name), null, names, seen);
  await preloadModels([...names].filter(Boolean));
}
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });

function battle() {
  S.resetEntityIds();
  seedSim(7);
  const world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.onEvent = () => {};
  world.fog = false;
  const [empire, rebel] = ['Empire', 'Rebel'].map((faction, i) =>
    world.addPlayer(new S.Player(i, world.addTeam(new S.Team(i, faction)), { credits: 1e6 }))
  );
  const attacker = world.spawn(typeNamed('Star_Destroyer'), empire, 0, 0);
  const leaving = world.spawn(typeNamed('Calamari_Cruiser'), rebel, 1200, 0);
  leaving.maxHealth = leaving.health = 1e9;
  const game = { world, setup: {}, human: empire, audio: nothing };
  const retreat = spaceRetreat(game, { attacker: { team: 1 }, defender: { team: 0 } });
  world.time = retreat.start + retreat.allowedAfter() + 1;
  const run = seconds => {
    for (let n = Math.round(seconds / DT); n > 0; n--) {
      world.update(DT);
      retreat.step(DT);
    }
  };
  const hullAndShields = () => leaving.health + (leaving.shield || 0);
  return { world, empire, rebel, attacker, leaving, retreat, run, hullAndShields };
}

{
  const { rebel, leaving, retreat, run, hullAndShields } = battle();
  run(5);
  assert.equal(retreat.request(rebel), 0, 'the rebel fleet may retreat');
  assert.equal(retreat.state.phase, 'countdown');
  assert(leaving.targetableUnit, 'a ship on the retreat countdown is still a target');
  const before = hullAndShields();
  run(4);
  assert(retreat.active && retreat.state.phase === 'countdown', 'still counting down');
  assert(hullAndShields() < before, 'a ship on the retreat countdown keeps taking damage');
  retreat.request(rebel);
  assert(!retreat.active, 'asking again cancels the retreat');
  assert(leaving.targetableUnit && !leaving.holdFire, 'a cancelled retreat leaves the ship a target that fires again');
}

{
  const { rebel, leaving, retreat, run } = battle();
  run(1);
  retreat.request(rebel);
  for (let n = 0; n < 30 * 30 && !leaving.retreatFlight; n++) run(DT);
  assert(leaving.retreatFlight, 'the countdown ends in the flight out');
  assert(!leaving.targetableUnit, 'a ship flying out is no longer a target');
}

{
  const { world, rebel, leaving, attacker } = battle();
  const game = { world, audio: nothing };
  const squadron = { player: rebel, type: leaving.type, isSquad: true, fighters: [] };
  world.squads.push(squadron);
  startCinematicRetreat(game, rebel.id, 1);
  assert(!leaving.retreated, 'scheduling a jump does not save a ship before it escapes');
  for (let frame = 0; frame < 300; frame++) {
    world.time += DT;
    stepCinematicJumps(game, DT);
  }
  assert(leaving.dead && leaving.retreated, 'a cinematic jump removes a ship from battle but keeps it in the campaign');
  assert(squadron.dead && squadron.retreated, 'a squadron also returns to the galaxy');
  assert(!attacker.dead && !attacker.retreated, 'the other fleet stays in the battle');
}

console.log(JSON.stringify({ checks: 'space retreat countdown damage and cinematic jumps', ok: true }));
