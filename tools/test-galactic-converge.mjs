// Produce_Force(stage, true): the units of a force meet at a stage that may be in enemy hands by then. They have to wait
// for each other, arrive at the same time, and keep away from defended planets on the way. Before this, every ship left
// alone as soon as it was free and flew straight through the defended planets: one battle against a single corvette
// after the other for the player there.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
let seed = 0x5a01318;
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
let clock = 0;
Object.defineProperty(performance, 'now', { configurable: true, value: () => (clock += 0.002) });
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes || null, { status: bytes ? 200 : 404 });
};
const { loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy, isHumanFaction } = await import('../public/js/game/galaxy.js'),
  { GalacticStoryHost } = await import('../public/js/game/galacticstory.js'),
  { GalacticAI } = await import('../public/js/game/galacticai.js'),
  { stepIncome } = await import('../public/js/game/galacticeconomy.js'),
  { stepProduction } = await import('../public/js/game/galacticproduction.js'),
  { findPath, stepFleets } = await import('../public/js/game/fleets.js'),
  { pauseGalactic } = await import('../public/js/game/galacticpause.js'),
  { aiRoute, STATUS } = await import('../public/js/game/airoute.js'),
  { seedSim } = await import('../public/js/game/simrandom.js');
seedSim(20261212);
const data = await loadCampaignData(),
  galaxy = startingGalaxy(data, data.campaigns.get('SANDBOX_EQUAL_FOOTING_EMPIRE'));
const game = {
  galaxy,
  me: galaxy.active,
  setup: { difficulty: 'hard' },
  paused: false,
  isHuman: f => isHumanFaction(galaxy, f),
  userPaused: false,
  galacticPauseCount: 0,
  neutralizePopup: { close() {}, open() {} },
  scriptUI: { visibility() {}, enable() {}, text() {}, icon() {} }
};
game.pauseGalactic = on => pauseGalactic(game, on);
game.scriptUI.click = () => {};
game.story = await GalacticStoryHost.create(game);
for (let i = 0; i < 900; i++) {
  if (game.story.pending.size) await Promise.all([...game.story.pending.values()]);
  game.story.update(1 / 30);
}
const ai = await GalacticAI.create(game),
  plans = ai.plans;

// any plan with a force of its own, whose script then does nothing
let inst = null;
for (let i = 0; i < 9000 && !inst; i++) {
  game.story.update(1 / 15, game.paused);
  if (game.story.pending.size) await Promise.all([...game.story.pending.values()]);
  ai.income(stepIncome(galaxy, 1 / 15));
  ai.update(1 / 15);
  stepProduction(galaxy, 1 / 15, ai.productionHooks);
  stepFleets(galaxy, 0, () => ai.invalidate());
  inst = plans.live.find(live => live.state === 'run' && live.plan && live.forces.length);
}
assert(inst, 'Fixture needs a plan that starts');
for (const other of [...plans.live]) if (other !== inst) plans.stop(other);
for (const job of [...plans.jobs]) plans.jobs.delete(job);
inst.threads = [];
inst.exit = false;
const force = inst.forces[0],
  owner = inst.ai.player.faction,
  human = galaxy.active;
galaxy.autoReveal = true;

const probe = { owner, units: [] },
  route = (from, to, status) => findPath(galaxy, from, to, null, aiRoute(galaxy, probe, status)),
  own = galaxy.planets.filter(p => p.owner === owner && !p.restricted && !p.background);
// every planet outside the space of the plan's side belongs to the player, without defenders
const template = galaxy.fleets.flatMap(f => f.units).find(u => u.type && !u.carries);
assert(template, 'Fixture needs a ship');
galaxy.fleets = [];
for (const planet of galaxy.planets) {
  planet.spaceLevel = 0;
  planet.station = null;
  if (!own.includes(planet)) planet.owner = planet.politicalOwner = human;
}
// a stage with a planet before it that some of the homes pass and others do not
let scene = null;
for (const stage of galaxy.planets) {
  if (scene || own.includes(stage) || stage.restricted || stage.background) continue;
  const paths = own.map(home => ({ home, path: route(home.index, stage.index, STATUS.ANY) })).filter(x => x.path?.length);
  for (const { path } of paths) {
    const gate = galaxy.planets[path.at(-2) ?? -1];
    if (!gate || own.includes(gate)) continue;
    const near = paths.filter(x => !x.path.includes(gate.index)),
      far = paths.filter(x => x.path.includes(gate.index));
    if (near.length > 1 && far.length) scene ??= { stage, gate, near, far };
  }
}
assert(scene, 'Fixture needs a stage behind another planet');
const { stage, gate } = scene;
const ship = (planet, faction) => {
  const record = { ...template, owner: faction, dead: false },
    fleet = {
      owner: faction,
      planet: planet.index,
      units: [],
      path: [],
      dest: -1,
      leg: null,
      slot: 0
    };
  fleet.units.push(record);
  galaxy.fleets.push(fleet);
  return record;
};
ship(gate, human);
const homes = [...new Set([scene.near[0].home, scene.near.at(-1).home, scene.far[0].home])],
  records = homes.map(home => ship(home, owner));
ai.invalidate();
plans.network.cache.clear();
for (const record of records) plans.reservations.set(record, inst);
force.units = [];
force.jobs = [];
force.produced = false;
force.entries = records.map(record => ({ type: record.type, record, force: force.name }));
inst.staffed = new Map([[force.name, force.entries]]);
const visited = [],
  arrived = new Map();
const run = async (seconds, dt = 1 / 15) => {
  for (let i = 0; i < seconds / dt; i++) {
    galaxy.time += dt;
    plans.update();
    stepFleets(galaxy, dt * 30, (fleet, planet) => {
      const at = galaxy.planets[planet?.index ?? planet];
      if (fleet.owner !== owner) return;
      visited.push(at.name);
      for (const record of fleet.units) if (at === stage) arrived.set(record, galaxy.time);
    });
  }
};
const idleAtHome = () => records.every((record, i) => plans.where(record)?.planet === homes[i] && !plans.where(record).fleet?.leg);

// the order is given from Lua, as the shared SynchronizedAssemble does
plans.vm.set(inst.env, 'TestForce', force.wrapper);
plans.vm.set(inst.env, 'TestStage', plans.host.planet(stage));
// one more unit is still being built
const missing = {
  type: records[0].type,
  production: true,
  factory: { planet: homes[0], base: 0, cost: 0, time: 1, kind: 'space' },
  force: force.name
};
force.entries.push(missing);
const error = plans.withInstance(inst, () =>
  plans.vm.run(
    'function Test_Thread(force) BlockOnCommand(force.Produce_Force(TestStage, true)) Produced = true Sleep(5000) end',
    'test',
    inst.env
  )
);
assert.equal(error, null);
inst.threads.push(Object.assign(plans.vm.thread(inst.env, 'Test_Thread'), { id: ++inst.threadIds, values: new Map(), arg: force.wrapper }));
inst.requiredTime = 1e6;
const recover = plans.recoverJobs,
  dispatch = plans.dispatch;
plans.recoverJobs = () => {};
plans.dispatch = () => {};
await run(2);
const build = force.jobs.find(job => job.entry === missing);
build.queue = null;
await run(10);
assert(!plans.vm.read(inst.env, 'Produced'));
assert(idleAtHome(), 'The units wait until the last one is built');
build.record = records[0];
build.complete = true;

// the orders survive a save while the force is on its way
await run(1);
const saved = JSON.parse(JSON.stringify(plans.snapshot()))
  .plans.insts.flatMap(i => i.forces)
  .flatMap(f => f.jobs);
assert(
  saved.some(job => job.arriveTogether && job.departAt > 0),
  'A save keeps the departure times'
);

await run(400);
plans.dispatch = dispatch;
plans.recoverJobs = recover;
const blocked = records.filter(record => plans.where(record)?.planet !== stage),
  times = records.filter(record => arrived.has(record)).map(record => arrived.get(record));
assert(!visited.includes(gate.name), 'No unit flies through the defended ' + gate.name);
assert(times.length >= 1, 'The units with an open way reach ' + stage.name);
assert(Math.max(...times) - Math.min(...times) < 5, 'They arrive together: ' + times.map(t => t.toFixed(1)));
assert.equal(plans.vm.read(inst.env, 'Produced'), true, 'The script of the plan goes on');
assert(
  force.jobs.every(job => job.complete && !job.failed),
  'A unit without an open way stays with the force and does not hold it up'
);
assert.deepEqual(ai.report().errors, {});
console.log(
  JSON.stringify({ stage: stage.name, defended: gate.name, homes: homes.map(p => p.name), arrived: times.length, stayed: blocked.length })
);
ai.dispose();
game.story.dispose();
archive.close();
