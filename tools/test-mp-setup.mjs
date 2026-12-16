import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const key = archive.resolve(decodeURIComponent(String(input).replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
Object.assign(globalThis, { innerWidth: 1024, innerHeight: 768 });
const { loadCampaignData, startingGalaxy } = await import('../public/js/game/galaxy.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { galacticControllerName } = await import('../public/js/game/galacticai.js');

const data = await loadCampaignData();
const campaign = [...data.campaigns.values()].find(c => /^MULTIPLAYER_SANDBOX/i.test(c.name));
assert(campaign, 'a multiplayer sandbox campaign');
const P = GalacticGame.prototype;

const galaxyFor = (players, { from = campaign, extra = {}, before = () => {} } = {}) => {
  const game = { setup: { net: { me: 0 }, options: {}, players, ...extra } },
    g = startingGalaxy(data, from),
    warned = [],
    warn = console.warn;
  console.warn = (...a) => warned.push(a.join(' '));
  before(g);
  try {
    P.multiplayerGalaxy.call(game, g);
  } finally {
    console.warn = warn;
  }
  return { game, g, warned };
};
const factions = startingGalaxy(data, campaign).players.map(p => p.faction);
assert(factions.length >= 2, 'the sandbox has two factions');
const [a, b] = factions;
{
  const { g, warned } = galaxyFor([
    { human: true, peer: 0, faction: a },
    { human: true, peer: 1, faction: b }
  ]);
  assert.equal(warned.length, 0);
  assert.deepEqual(g.humans.sort(), [a, b].map(f => f.toUpperCase()).sort());
}
{
  const { g, warned } = galaxyFor([
    { human: true, peer: 0, faction: a },
    { human: false, faction: a, difficulty: 'hard' },
    { human: true, peer: 1, faction: b }
  ]);
  assert.equal(warned.length, 1, 'a computer slot on a human side is reported');
  assert.equal(g.players.find(p => p.faction.toUpperCase() === a.toUpperCase()).ai, 'Human', 'the human keeps the side');
}

// A computer slot plays the galaxy. Multiplayer campaigns give every faction the AI player type None (no galactic
// template), which left computer slots idle; there a slot plays its faction's Basic_AI.
const sameFaction = (x, y) => x.toUpperCase() === y.toUpperCase();
const controllerOf = (game, g, faction) => {
  game.isHuman = f => g.humans.includes(String(f).toUpperCase());
  return galacticControllerName(game, g.players.find(p => sameFaction(p.faction, faction)));
};
const basicAI = faction => db.faction(faction).str('Basic_AI');
const humanAndComputer = [
  { human: true, peer: 0, faction: a },
  { human: false, faction: b, difficulty: 'hard' }
];
const campaignTypeNone = g => {
  for (const p of g.players) if (!/human/i.test(p.ai || '')) p.ai = 'None';
};
assert(campaign.bool('Is_Multiplayer'), 'the sandbox is a multiplayer campaign');
{
  const { game, g } = galaxyFor(humanAndComputer, { before: campaignTypeNone });
  assert(basicAI(b), 'the computer faction has a Basic_AI');
  assert.equal(controllerOf(game, g, b), basicAI(b), 'a computer slot in a multiplayer campaign plays its Basic_AI, not None');
}
{
  // a save made while computer slots took None loads back onto the Basic_AI
  const { game, g } = galaxyFor(humanAndComputer, { before: campaignTypeNone, extra: { restore: {} } });
  assert.equal(controllerOf(game, g, b), basicAI(b), 'a loaded save brings the computer slot back on its Basic_AI');
}
{
  // a single-player campaign played in multiplayer keeps the AI player type it gives the computer's faction
  const single = [...data.campaigns.values()].find(c => {
    if (c.bool('Is_Multiplayer')) return false;
    const factions = startingGalaxy(data, c).players.map(p => p.faction);
    return factions.some(f => sameFaction(f, a)) && factions.some(f => sameFaction(f, b));
  });
  assert(single, 'a single-player campaign with both factions');
  const campaignType = 'Campaign_Type_For_Test';
  const { game, g } = galaxyFor(humanAndComputer, {
    from: single,
    extra: { singlePlayerCampaign: true },
    before: galaxy => (galaxy.players.find(p => sameFaction(p.faction, b)).ai = campaignType)
  });
  assert.equal(controllerOf(game, g, b), campaignType, 'a single-player campaign keeps its own AI player type');
}

// a lone human side against the AI is a battle that can be fought; nobody left is not
const playable = (players, humans, extra = {}) => P.playable.call({ setup: { players, ...extra } }, humans);
const lone = [
  { human: true, peer: 0, faction: a },
  { human: true, peer: 1, faction: b }
];
assert.equal(playable(lone, [a]), true);
assert.equal(playable(lone, []), false);
assert.equal(playable([{ ...lone[0], left: true }, lone[1]], [a]), false);
assert.equal(playable(lone, [a, b]), true);
console.log('ok');
