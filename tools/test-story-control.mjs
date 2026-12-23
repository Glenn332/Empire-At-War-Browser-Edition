import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  if (String(input).includes('Dialog_Control_Test.xml')) {
    return new Response(`<Story><Event Name="TestDialog"><Event_Type>STORY_TRIGGER</Event_Type>
      <Story_Dialog>Test</Story_Dialog><Story_Var>Value</Story_Var>
      <Story_Tag>Old</Story_Tag><Story_Incoming>New</Story_Incoming></Event></Story>`);
  }
  if (String(input).startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(String(input).slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const key = archive.resolve(decodeURIComponent(String(input).replace(/^asset\//, '').split('?')[0]));
  return key ? new Response(new Uint8Array(archive.read(key))) : new Response(null, { status: 404 });
};
const { loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { TacticalStoryHost } = await import('../public/js/game/tacticalstory.js');
const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
const { LandGame } = await import('../public/js/game/landgame.js');
const { SkirmishAI } = await import('../public/js/game/ai.js');
const { plainGalaxyRewards } = await import('../public/js/game/battlepowers.js');

const pirates = { factionName: 'Pirates', id: 2, human: false, team: { spawnPoints: [] }, adjust: null };
const original = { player: pirates };
const world = {
  players: [pirates], units: [], teams: [pirates.team], goals: { sides: new Map([[original, {}]]) },
  min: { x: 0, y: 0 }, max: { x: 100, y: 100 }
};
const galaxy = { players: ['Pirates', 'Empire', 'Rebel'].map(faction => ({ faction, ai: 'Human' })) };
const game = {
  setup: {}, world, ais: [original], tacticalCampaign: { galaxy },
  addComputerPlayer(player) {
    const controller = new SkirmishAI(world, player);
    this.ais.push(controller);
    return controller;
  }
};
const plan = { ai: original, state: 'run' };
const store = { fs: true, player: pirates, state: 'run' };
const scripts = {
  plans: { live: [plan], stop(instance) { instance.state = 'over'; } },
  instances: [store], drop(instance) { instance.dropped = true; }
};
const story = new TacticalStoryHost(game, scripts);
await story.loadControlTypes();
const dialogPlot = await story.readPlot('Dialog_Control_Test.xml');
story.fire([...dialogPlot.events.values()][0], true);
assert.equal(story.storyGoals[0].variable, 'Value');
assert.equal(story.storyGoals[0].tag, 'New');
async function switches(file) {
  const plot = await story.readPlot(file);
  return [...plot.events.values()].filter(event => event.reward === 'SWITCH_CONTROL');
}
const [disable] = await switches('Story_Empire_ActI_M04_SPACE.XML');
assert.deepEqual(disable.rewards, ['PIRATES', 'Human']);
const roster = game.ais;
story.reward(disable);
assert.equal(roster.length, 0);
story.reward({ reward: 'SWITCH_CONTROL', rewards: ['PIRATES', ''] });
assert.equal(story.galaxyRewards.length, 1);
galaxy.players[0].ai = 'BasicEmpire';
await story.applyCampaignControl();
assert.equal(game.ais.length, 1);
galaxy.players[0].ai = 'Human';
await story.applyCampaignControl();
assert.equal(game.ais.length, 0);
assert.equal(pirates.human, false);
assert.equal(plan.state, 'over');
assert.equal(store.dropped, true);
assert.equal(world.goals.sides.size, 0);
assert.equal(plainGalaxyRewards(story.galaxyRewards)[0].reward, 'SWITCH_CONTROL');
assert.equal(story.computerFaction('Pirates'), false);
story.switchControl('Pirates', 'basicrebel');
assert.equal(game.ais.length, 0, 'a new profile has to match its registered name');
story.switchControl('Pirates', 'BasicRebel');
const first = game.ais[0];
await first.brainReady;
assert.ok(first.brain);
story.switchControl('PIRATES', 'basicrebel');
assert.equal(game.ais[0], first);
story.switchControl('Pirates', 'BasicEmpire');
assert.notEqual(game.ais[0], first);
story.switchControl('Pirates', 'MissingProfile');
assert.equal(game.ais.length, 0);
assert.ok(story.errors.size);
story.switchControl('Pirates', 'hUmAn');
assert.equal(story.errors.size, 0);
story.switchControl('NoSuchFaction', 'BasicEmpire');
assert.equal(story.controlFor('NoSuchFaction'), null);

const strategic = Object.assign(Object.create(GalacticStoryHost.prototype), { game: { galaxy } });
for (const [file, profiles] of [
  ['Story_Campaign_Empire_Act_I.xml', ['BasicRebel']],
  ['Story_Campaign_Rebel_Act_II.xml', ['BasicEmpire']],
  ['Story_Campaign_Underworld.xml', ['AI_Player_UnderworldStoryOpponent', 'AI_Player_UnderworldStoryOpponent']]
]) {
  const events = await switches(file);
  assert.deepEqual(events.map(event => event.rewards[1]), profiles);
  for (const event of events) {
    strategic.reward(event);
    const [faction, name] = event.rewards;
    assert.equal(galaxy.players.find(player => player.faction === faction).ai, name);
    assert.ok(story.controlTypes.has(name));
  }
}

const land = Object.assign(Object.create(LandGame.prototype), {
  setup: {}, landBattle: true, factions: ['Empire'], players: [{ human: false }], ai: [{}], brains: [{}],
  world: { sidePlayers: [{}], units: [], mods: [{ health: 1, shield: 1 }] }
});
const ground = new TacticalStoryHost(land, null);
land.tacticalStory = ground;
await ground.loadControlTypes();
ground.switchControl('Empire', 'Human');
assert.equal(ground.computerFaction('Empire'), false);
ground.switchControl('Empire', 'BasicRebel');
const stale = land.ai[0].ready;
ground.switchControl('Empire', 'Human');
await stale;
assert.equal(land.brains[0], null);
ground.switchControl('Empire', 'BasicEmpire');
await land.ai[0].ready;
assert.ok(land.brains[0]);
assert.equal(ground.computerFaction('Empire'), true);
const { tutorialReward } = await import('../public/js/game/tutorialrewards.js');
const planet = { type: { name: 'Test' } };
let cursor;
game.galaxy = { planets: [planet] };
game.overlayPoint = () => ({ x: 1, y: 1 });
game.tutorialFx = { pointAt(target) { cursor = target; } };
tutorialReward(story, { reward: 'FLASH_PLANET_GUI', rewards: ['Test', 'FLASH_PLANET', '', 'Target'] });
assert.deepEqual(cursor, { planet, tag: 'Target' });
console.log('Campaign and tactical control changes passed');
