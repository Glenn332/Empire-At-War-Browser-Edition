// A campaign that is asked for by name and is not in the game data is refused: no other campaign starts in its place, the
// running galaxy goes on, and the event that asked for it can ask again. A campaign that is there starts with the options
// the player chose for this one.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, ''))),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy, findCampaign, campaignFromAddress, missingCampaignText } = await import('../public/js/game/galaxy.js');
const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
const { applyGroundAutoResolve } = await import('../public/js/game/campaignsettings.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const data = await loadCampaignData(),
  MISSING = 'Sandbox_Equal_Footing_Missing';

assert.equal(findCampaign(data, 'sandbox_equal_footing_rebel').name, 'Sandbox_Equal_Footing_Rebel');
assert.equal(findCampaign(data, MISSING), null);
assert.equal(findCampaign(data, 'Sandbox_Equal'), null, 'a part of a name is another name');
for (const name of [undefined, null, '']) assert.equal(findCampaign(data, name).name, 'Sandbox_Equal_Footing_Empire', 'no name: the default');
const modData = { campaigns: new Map([...data.campaigns].filter(([name]) => name !== 'SANDBOX_EQUAL_FOOTING_EMPIRE')) };
assert.equal(findCampaign(modData, ''), [...modData.campaigns.values()][0], 'no name, no usual default: the first campaign');

assert(campaignFromAddress(data, 'equal_footing').toUpperCase().includes('EQUAL_FOOTING'), 'a part of a name is enough in the address');
assert.equal(campaignFromAddress(data, MISSING), MISSING);
assert.equal(campaignFromAddress(data, null), null);

const text = missingCampaignText(MISSING);
assert(text.includes(MISSING));

const warnings = [];
console.warn = line => warnings.push(String(line));
const campaign = data.campaigns.get('SANDBOX_EQUAL_FOOTING_EMPIRE'),
  galaxy = startingGalaxy(data, campaign);
const notices = [],
  started = [];
const game = {
  data,
  galaxy,
  me: galaxy.active,
  setup: {},
  menus: { inform: line => notices.push(line) },
  onLoadCampaign: GalacticGame.prototype.onLoadCampaign
};
const story = (game.story = await GalacticStoryHost.create(game));
const disposed = [];
const dispose = story.dispose;
story.dispose = () => disposed.push('story');

const request = (name, type) => {
  const event = {
    name: 'Load_Another_GC',
    type,
    params: [],
    prereqs: [],
    reward: 'LOAD_CAMPAIGN',
    rewards: [name, String([...db.factions.values()].findIndex(faction => faction.name === 'Rebel')), '1'],
    plot: { events: new Map() },
    active: true,
    completed: true
  };
  story.reward(event);
  story.update(1 / 30);
  return event;
};

for (const net of [null, { me: 0 }]) {
  notices.length = warnings.length = 0;
  game.setup = net ? { net } : {};
  const event = request(MISSING, 'STORY_AI_NOTIFICATION');
  assert.deepEqual(notices, [text]);
  assert(warnings.includes(text), 'a bug report shows the name');
  assert.equal(event.completed, false, 'the script can ask again');
  assert.equal(event.active, true);
  assert.equal(story.loadRequest, null);
  story.update(1 / 30);
  assert.equal(notices.length, 1, 'the message comes once');
}
game.setup = {};
assert.equal(request(MISSING, 'STORY_ELAPSED').completed, true, 'an event that fires by itself does not repeat the message');
request('', 'STORY_AI_NOTIFICATION');
assert.equal(notices.length, 3, 'an empty name does not start the default campaign');
assert.deepEqual(disposed, [], 'the galaxy goes on');

// a mod's menu conquest loads the chosen one: what the player set in the options screen goes along
applyGroundAutoResolve(galaxy, { options: { groundAutoResolve: true, landPopCap: 40, spacePopCap: 500, battleModes: { space: true } } });
game.onLoadCampaign = setup => started.push(setup);
const accepted = request('Sandbox_Equal_Footing_Rebel', 'STORY_AI_NOTIFICATION');
assert.equal(started[0].campaign, 'Sandbox_Equal_Footing_Rebel');
assert.equal(started[0].faction, 'Rebel');
assert.equal(accepted.completed, true);
const next = startingGalaxy(data, findCampaign(data, started[0].campaign));
applyGroundAutoResolve(next, started[0]);
assert.equal(next.spacePopCap, 500, 'the space cap');
assert.equal(next.landPopCap, 40, 'the land cap');
assert.equal(next.groundAutoResolve, true);
assert.equal(next.battleModes.space, true, 'Battlefront');

// the same in multiplayer, where caps changed during play replace those the game was started with
let nextTogether = null;
const together = Object.assign(Object.create(GalacticGame.prototype), {
  data,
  setup: { net: { me: 0 }, players: [], seed: 1, options: { spacePopCap: 300, hotjoin: true } },
  loadNextCampaign: setup => (nextTogether = setup)
});
together.onLoadCampaign(started[0]);
assert.equal(nextTogether.options.spacePopCap, 500);
assert.equal(nextTogether.options.hotjoin, true, 'the other options stay');

const direct = Object.assign(Object.create(GalacticGame.prototype), { setup: { campaign: MISSING }, progress() {} });
globalThis.document ??= { getElementById: () => ({ classList: { add() {}, remove() {} }, style: {} }), querySelector: () => null };
await assert.rejects(direct.start(), error => error.message === text && error.constructor.name === 'MissingCampaignError');

dispose.call(story);
console.log('missing campaign: ok');
process.exit(0);
