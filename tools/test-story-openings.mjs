import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
import * as THREE from '../public/vendor/three/build/three.module.js';

const archive = openGame(process.env.SWR_GAME || fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), [], { expansion: false });
globalThis.fetch = async input => {
  if (String(input).startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(String(input).slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const key = archive.resolve(decodeURIComponent(String(input).replace(/^asset\//, '').split('?')[0]));
  return key ? new Response(new Uint8Array(archive.read(key))) : new Response(null, { status: 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { applyMapAI, loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { World, Team, Player, placeMapShip, modelsForType } = await import('../public/js/game/sim.js');
const { orderMove } = await import('../public/js/game/orders.js');
const { useAbility } = await import('../public/js/game/abilities.js');
const { ScriptHost } = await import('../public/js/game/scripts.js');
const { LandScripts } = await import('../public/js/game/landscripts.js');
const { LandWorld, landSpeedFactor } = await import('../public/js/game/land.js');

function scriptHost(world, land = false) {
  return Object.assign(Object.create(ScriptHost.prototype), {
    world, land, game: {}, wrapped: new WeakMap(), missing: new Map(),
    cmd: land ? LandScripts.prototype.cmd.call({ game: { world } }) : {},
    plans: { block: until => ({ until }) }
  });
}

{
  const carida = await loadMap('RM09_Lost_and_Found.ted');
  const guards = carida.objects.filter(placement => placement.hint === 'guards');
  assert(guards.length && guards.every(placement => placement.allowAI === false));
  const guard = {};
  applyMapAI(guard, guards[0]);
  assert.equal(guard.noAI, true);
  const { scriptFlags, applyScriptFlags } = await import('../public/js/game/tacticalsave.js');
  const restored = {};
  applyScriptFlags(restored, scriptFlags(guard));
  assert.equal(restored.noAI, true);
  guard.noAI = guard.scriptNoAI = false;
  applyScriptFlags(restored, scriptFlags(guard));
  applyMapAI(restored, guards[0]);
  assert.equal(restored.noAI, false, 'A saved script override takes precedence over the map');
}

const corellia = await loadMap('RM07A_RESCUE_FALCON.TED');
const geonosis = await loadMap('EM04_SPACE_PLANET_GEONOSIS.TED');
const destroyer = corellia.objects.find(object => object.hint === 'main-destroyer');
const falcon = corellia.objects.find(object => object.type.name === 'Millenium_Falcon_Backwards');
const acclamator = geonosis.objects.find(object => object.hint === 'storyacclamator');
const corvette = geonosis.objects.find(object => object.hint === 'storytantive4');
const models = new Set();
for (const placement of [destroyer, falcon, acclamator, corvette]) modelsForType(placement.type, null, models, new Set());
await preloadModels([...models].filter(Boolean));

function battle(map) {
  const world = new World({ scene: new THREE.Scene(), fx: {}, audio: { playAt() {} }, map });
  world.modelOpts = {};
  world.artReady = () => true;
  world.onEvent = () => {};
  const players = ['Empire', 'Rebel'].map((name, index) => world.addPlayer(new Player(index, world.addTeam(new Team(index, name)))));
  function place(placement, side) {
    const entity = world.spawn(placement.type, players[side], placement.pos[0], placement.pos[1], placement.rot[2] * Math.PI / 180);
    placeMapShip(entity, placement);
    return entity;
  }
  return { world, place, scripts: scriptHost(world) };
}

{
  const { place, scripts } = battle(corellia);
  const capital = place(destroyer, 0);
  const freighter = place(falcon, 1);
  assert.equal(capital.z, -330);
  assert.equal(freighter.flightHeight, -20);
  assert.equal(freighter.fighters[0].obj.position.z, -20);

  const world = scripts.world;
  const ship = freighter.fighters[0];
  const destination = hint => corellia.objects.find(object => object.hint === hint).pos;
  capital.noOpportunity = ship.noOpportunity = true;
  assert.equal(useAbility(world, capital, 'TRACTOR_BEAM', true, freighter), null);
  for (const [entity, hint] of [[capital, 'destroyer-goto'], [freighter, 'falcon-goto']]) {
    const [x, y] = destination(hint);
    orderMove([entity], x, y, false, false, true);
  }
  for (let frame = 0; frame < 90; frame++) world.update(1 / 30);
  assert.ok(ship.statuses.some(status => status.kind === 'TRACTOR'));
  assert.ok(Math.hypot(ship.x - falcon.pos[0], ship.y - falcon.pos[1]) > 1);
  assert.equal(scripts.wrap(freighter).Get_Position().z, ship.z);
  assert.equal(scripts.at(scripts.wrap(freighter)).z - capital.z, 310);
}

// The height a map gave a lone craft holds when it is not steered by the flight kernel too (as when it dogfights).
{
  const { FighterDecisions } = await import('../public/js/game/fighterdecisions.js');
  const fits = FighterDecisions.prototype.fitsKernel;
  FighterDecisions.prototype.fitsKernel = () => false;
  const { world, place } = battle(corellia);
  const freighter = place(falcon, 1),
    [x, y] = corellia.objects.find(object => object.hint === 'falcon-goto').pos;
  orderMove([freighter], x, y, false, false, true);
  for (let frame = 0; frame < 150; frame++) world.update(1 / 30);
  FighterDecisions.prototype.fitsKernel = fits;
  assert.ok(Math.abs(freighter.fighters[0].z + 20) < 5, `the craft keeps its height: ${freighter.fighters[0].z}`);
}

{
  const { world, place, scripts } = battle(geonosis);
  const arrival = place(acclamator, 0);
  const fleet = place(acclamator, 0);
  const target = place(corvette, 1);
  world.viewer = arrival.player;
  arrival.noOpportunity = target.noOpportunity = true;
  world.holdHyperspace = true;
  world.startHyperspace(fleet);
  const actor = scripts.wrap(arrival);
  const { TacticalCinematics } = await import('../public/js/game/tacticalcinematics.js');
  const { loadTacticalCameraData } = await import('../public/js/game/tacticalcameradata.js');
  const { spaceModelVisible } = await import('../public/js/game/render.js');
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 1, 60000);
  const renderer = { camera };
  const cinematic = new TacticalCinematics({ renderer, tacticalCameraData: await loadTacticalCameraData() }, scripts);
  const corvetteActor = scripts.wrap(target);
  const shown = unit => spaceModelVisible(unit, world.viewer, renderer.scriptedCamera);
  cinematic.start(false);
  cinematic.key('position', [actor, 300, 5, 100, 1, 0, 0, 0]);
  cinematic.key('target', [actor, 0, 0, 0, 0, 0, 0, 0]);
  actor.Suspend_Locomotor(true);
  actor.Cinematic_Hyperspace_In(60);
  for (let frame = 1; frame <= 185; frame++) {
    world.update(1 / 30);
    cinematic.update(1 / 30);
    renderer.cameraOverride();
    assert.ok(Number.isFinite(arrival.x));
    if (frame === 90) {
      cinematic.key('position', [actor, 10, 500, -15, 320, 1, actor, 0, 0], true);
      cinematic.key('target', [actor, 10, 700, 0, 135, 1, actor, 0, 0], true);
      for (const [entity, hint] of [[arrival, 'acclamatormove'], [target, 'corvettemove']]) {
        const [x, y] = geonosis.objects.find(object => object.hint === hint).pos;
        orderMove([entity], x, y, false, false, true);
      }
    }
    if (frame === 60) assert.equal(arrival.hyper.shown, false);
    if (frame === 70) assert.equal(arrival.obj.scale.x, arrival.scale);
  }
  assert.equal(fleet.hyper.f, 0);
  assert.ok(arrival.seenBy & arrival.player.bit);
  assert.equal(arrival.scriptHidden, false);
  assert.equal(arrival.hyper, null);
  assert.equal(arrival.suspended, false);
  assert.equal(arrival.x, acclamator.pos[0]);
  // Cut to the corvette while it is still outside Imperial sight. Speech timing varies.
  for (let frame = 186; frame <= 420; frame++) {
    world.update(1 / 30);
    cinematic.update(1 / 30);
    if (frame === 360) {
      cinematic.key('position', [corvetteActor, 200, -10, 250, 1, 0, 0, 0]);
      cinematic.key('target', [corvetteActor, 0, 0, 0, 0, corvetteActor, 0, 0]);
    }
    renderer.cameraOverride();
    if (frame === 360 || frame === 420) {
      const center = new THREE.Vector3(target.x, target.y, target.z).project(camera);
      assert.ok(Math.hypot(center.x, center.y) < 0.01 && Math.abs(center.z) < 1);
      assert.equal(target.seenBy & world.viewer.bit, 0);
      assert.ok(shown(target), 'the camera tracks a visible model without granting sight');
    }
    if (frame === 420) {
      target.cloaked = true;
      assert.ok(!shown(target));
      target.cloaked = false;
      target.scriptHidden = true;
      assert.ok(!shown(target));
      target.scriptHidden = false;
      cinematic.stop();
      assert.ok(!shown(target), 'gameplay fog resumes immediately');
    }
  }
  for (let frame = 421; frame <= 450; frame++) world.update(1 / 30);
  assert.ok(target.seenBy & arrival.player.bit, 'the corvette enters sight during the opening');
  assert.equal(fleet.hyper.f, 0);
}

{
  const map = await loadMap('RM02_INTERPRETING_THE_NETWORK.TED');
  const marker = hint => map.objects.find(object => object.hint === hint).pos;
  const [x, y] = marker('3poteleport');
  const [goalX, goalY] = marker('3pomoveto');
  const heading = Math.atan2(goalY - y, goalX - x);
  const { loadALA } = await import('../public/js/ala.js');
  const animations = [];
  const world = new LandWorld(map, new THREE.Scene());
  world.nextSlice = async () => {};
  world.playOnce = (...args) => animations.push(LandWorld.prototype.playOnce.call(world, ...args));
  const team = await world.spawn('Droids_Team', x, y, heading, 1);
  const speed = 0.8 * 30 * landSpeedFactor();
  const scripts = scriptHost(world, true);
  const droids = scripts.wrap(team.members[0]).Get_Parent_Object();
  scripts.wrap(team.members[1]).Play_Animation('Idle', false, 2);
  await Promise.all(animations);
  assert.equal(animations.length, 1);
  assert.equal(team.members[1].anim.anim, await loadALA('RI_C3PO_IDLE_02.ALA'));
  droids.Teleport_And_Face(scripts.pos(x, y));
  droids.Face_Immediate(scripts.pos(goalX, goalY));
  droids.Override_Max_Speed(0.4);
  assert.equal(team.box.max, speed / 2);
  assert.equal(team.members[1].speed, speed);
  assert.equal(scripts.at(droids).x, x);
  droids.Move_To(scripts.pos(goalX, goalY));
  for (let frame = 1; frame <= 240; frame++) {
    world.update(1 / 30);
    for (const member of team.members) assert.ok(Math.cos(member.heading - heading) > 0, 'both droids face along the route');
    if (frame === 150) assert.ok(team.box.path.length, 'the slow walk continues through the camera pan');
  }
  for (const member of team.members) {
    assert.equal(member.v, 0);
    assert.ok(Math.hypot(member.x - goalX, member.y - goalY) < team.box.slack);
  }
  droids.Override_Max_Speed(false);
  assert.equal(team.box.max, speed);
}
console.log('Story opening movement, heights and hyperspace passed');
{
  const { loadCampaignData, startingGalaxy } = await import('../public/js/game/galaxy.js');
  const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
  const { restoreMissionCounters, startAtMission } = await import('../public/js/game/storymissions.js');
  const data = await loadCampaignData();
  const galaxy = startingGalaxy(data, data.campaigns.get('FULL_STORY_CAMPAIGN_REBEL'));
  const game = { galaxy, me: galaxy.active, setup: { difficulty: 'medium' }, scriptUI: { visibility() {}, enable() {}, text() {}, icon() {} } };
  game.story = await GalacticStoryHost.create(game);
  assert(await startAtMission(game, 'Mission_7'));
  const heroes = game.story.objectIndex().byType;
  assert.equal(heroes.get('DROIDS_TEAM')?.length, 1);
  assert.equal(heroes.get('MON_MOTHMA_TEAM')?.length, 1);
  assert(!heroes.has('HAN_SOLO_TEAM'));
  assert.equal(game.story.flags.get('Rebel_Act_Counter'), 3);
  game.story.flags.set('Rebel_A03M10_Win', 1);
  for (let i = 0; i < 30; i++) game.story.update(1 / 30);
  assert.equal(game.story.flags.get('Rebel_Act_Counter'), 4);
  game.story.flags.set('Rebel_Act_Counter', 2);
  restoreMissionCounters(game.story);
  assert.equal(game.story.flags.get('Rebel_Act_Counter'), 4);
}
