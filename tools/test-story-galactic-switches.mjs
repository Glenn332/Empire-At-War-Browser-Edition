import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
const mod = process.argv.indexOf('--mod');
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), mod < 0 ? [] : [process.argv[mod + 1]]);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const { loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { galacticStoryReward } = await import('../public/js/game/storyrewards.js');
const { campaignFog, campaignReinforcementsOff } = await import('../public/js/game/battlepowers.js');
const { TacticalStoryHost } = await import('../public/js/game/tacticalstory.js');

const galaxy = () => ({ players: [{ faction: 'Empire' }, { faction: 'Rebel' }, { faction: 'Underworld' }], planets: [] });
const reward = (g, name, rewards) => {
  const errors = [];
  const handled = galacticStoryReward({ game: { galaxy: g, me: 'Empire' }, unsupported: n => errors.push(n) }, { reward: name, rewards, plot: { owner: 'Empire' } });
  return { handled, errors };
};

// DISABLE_REINFORCEMENTS from a galactic plot: on the galaxy players, carried into the next battle
{
  const g = galaxy();
  assert.equal(reward(g, 'DISABLE_REINFORCEMENTS', ['', '']).handled, true);
  assert.deepEqual(campaignReinforcementsOff(g.players), [], 'no first parameter does nothing');
  reward(g, 'DISABLE_REINFORCEMENTS', ['1', '']);
  assert.deepEqual(campaignReinforcementsOff(g.players), ['EMPIRE', 'REBEL', 'UNDERWORLD'], 'all players');
  reward(g, 'DISABLE_REINFORCEMENTS', ['0', 'Rebel']);
  assert.deepEqual(campaignReinforcementsOff(g.players), ['EMPIRE', 'UNDERWORLD'], 'one faction back on');
  assert.deepEqual(reward(g, 'DISABLE_REINFORCEMENTS', ['1', 'Nobody']).errors, ['DISABLE_REINFORCEMENTS:Nobody'], 'unknown faction');
}

// ENABLE_FOW from a galactic plot: the fog of the next space battles; a land battle always starts fogged
{
  const g = galaxy();
  assert.equal(campaignFog(g, 'space'), true);
  assert.equal(reward(g, 'ENABLE_FOW', ['0']).handled, true);
  assert.equal(campaignFog(g, 'space'), false, 'off');
  assert.equal(campaignFog(g, 'land'), true, 'land battles start with fog');
  reward(g, 'ENABLE_FOW', ['1']);
  assert.equal(campaignFog(g, 'space'), true, 'on again');
  reward(g, 'ENABLE_FOW', ['']);
  assert.equal(campaignFog(g, 'space'), false, 'left out is off');
}

// in a battle both act there and go back to the galaxy
{
  const h = Object.create(TacticalStoryHost.prototype);
  h.game = { factions: ['Empire', 'Rebel'], world: { players: [] }, setup: {} };
  h.errors = new Map();
  for (const [name, rewards] of [
    ['DISABLE_REINFORCEMENTS', ['1', 'Rebel']],
    ['ENABLE_FOW', ['0']]
  ])
    h.reward({ name, reward: name, rewards, plot: { owner: 'Empire' } });
  assert.deepEqual([...h.game.world.reinforcementsOff], ['REBEL']);
  assert.equal(h.game.world.fog, false);
  assert.deepEqual(
    (h.galaxyRewards || []).map(r => r.reward),
    ['DISABLE_REINFORCEMENTS', 'ENABLE_FOW'],
    'queued for the galaxy'
  );
}
console.log('story galactic switches ok');
