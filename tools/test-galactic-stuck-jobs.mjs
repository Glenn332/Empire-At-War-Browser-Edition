// Computer plans whose force can no longer be gathered where it was planned. A build waiting for its planet's queue
// when that planet is captured must move to another planet or fail, and a unit the plan owns that stops away from the
// stage must be sent on again. Before this, either case held the plan forever: Build_Space_Forces runs one at a
// time, so a captured shipyard stopped all computer ship building for the rest of the campaign.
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
  { stepFleets } = await import('../public/js/game/fleets.js'),
  { pauseGalactic } = await import('../public/js/game/galacticpause.js'),
  { GalacticBattles } = await import('../public/js/game/galacticbattles.js'),
  { STATUS } = await import('../public/js/game/airoute.js'),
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
  plans = ai.plans,
  dt = 1 / 15;
game.battles = new GalacticBattles(game);
const step = async () => {
  game.story.update(dt, game.paused);
  if (game.story.pending.size) await Promise.all([...game.story.pending.values()]);
  ai.income(stepIncome(galaxy, dt));
  ai.update(dt);
  stepProduction(galaxy, dt, ai.productionHooks);
  stepFleets(galaxy, dt * 30, (f, p) => {
    ai.invalidate();
    game.battles.arrive(f, p);
  });
  game.battles.update();
};
const run = async (seconds, until = () => false) => {
  for (let i = 0; i < seconds / dt; i++) {
    await step();
    const hit = until();
    if (hit) return hit;
  }
  return null;
};
const live = job => !job.complete && job.inst.state === 'run';

// 1. a build still waiting for a queue when its planet is captured
const waiting = await run(900, () =>
  [...plans.jobs].find(
    j => live(j) && !j.inst.thing && j.entry.production && !j.entry.magic && !j.queue && !j.record && j.entry.factory?.planet
  )
);
assert(waiting, 'Fixture needs a target-less build plan (Build_*_Forces) waiting for a production queue');
const owner = waiting.inst.ai.player.faction,
  lost = waiting.entry.factory.planet,
  enemy = galaxy.players.find(p => p.faction !== owner && galaxy.players.indexOf(p) < 2)?.faction || 'Neutral';
lost.owner = enemy;
ai.invalidate();
await run(3);
assert(
  waiting.complete || (waiting.entry.factory.planet !== lost && waiting.entry.factory.planet.owner === owner),
  'A build whose planet was captured moves to another planet of its owner or fails: ' + waiting.type.name + ' at ' + lost.name
);
if (waiting.complete) assert(waiting.failed, 'A build that cannot be placed anywhere is reported as failed');
console.log(
  JSON.stringify({
    build: waiting.type.name,
    goal: waiting.inst.goal,
    captured: lost.name,
    result: waiting.complete ? 'failed' : 'moved to ' + waiting.entry.factory.planet.name
  })
);

// 2. a unit the plan owns that stops on its way to the stage
const travelling = await run(1200, () =>
  [...plans.jobs].find(j => {
    if (!live(j) || !j.record || !j.stage) return false;
    const at = plans.where(j.record);
    return at?.fleet?.leg && at.fleet.dest === j.stage.index && at.fleet.leg.a !== j.stage.index;
  })
);
assert(travelling, 'Fixture needs a plan unit travelling to its stage');
const fleet = plans.where(travelling.record).fleet,
  from = fleet.leg.a;
fleet.planet = from;
fleet.leg = null;
fleet.path = [];
fleet.dest = -1;
ai.invalidate();
plans.refreshLocations();
const resumed = await run(5, () => {
  const at = plans.where(travelling.record);
  return at?.fleet?.dest === travelling.stage.index ? 'ordered' : null;
});
assert.equal(resumed, 'ordered', 'A plan unit idle away from its stage is sent to the stage again');
console.log(JSON.stringify({ unit: travelling.record.type?.name, goal: travelling.inst.goal, stage: travelling.stage.name, resumed }));

// 3. a force left over an enemy planet when its plan ends (a won space battle whose invasion never followed). The
// scripts look up a friendly planet it can reach to send it home; without one it stayed there for good.
let strandedPlaces = 0;
for (const controller of ai.controllers.values()) {
  const faction = controller.player.faction,
    homes = galaxy.planets.filter(p => p.owner === faction);
  for (const over of galaxy.planets) {
    if (over.owner === faction || over.owner === 'Neutral' || over.restricted || over.background) continue;
    const open = homes.filter(home => plans.network.reachable(controller, over, home, STATUS.FRIENDLY_ONLY)),
      found = ai.findTarget(faction, 'One', 'Friendly', 1, over, 'Friendly_Only')?.__planet;
    if (open.length) strandedPlaces++;
    assert.equal(!!found, open.length > 0, `A ${faction} force over ${over.name} finds a way home when a route is open`);
    if (found) assert(open.includes(found), `${found.name} can be reached from ${over.name}`);
  }
}
assert(strandedPlaces > 0, 'Fixture needs an enemy planet with an open route home');
console.log(JSON.stringify({ enemyPlanetsWithARouteHome: strandedPlaces }));
assert.deepEqual(ai.report().errors, {});
ai.dispose();
game.story.dispose();
archive.close();
