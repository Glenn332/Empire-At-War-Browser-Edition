// The hints box of the droid log is one setting for the galaxy map and the battles fought from it.
import assert from 'node:assert/strict';
import { battleAdvisorHints, saveAdvisorState } from '../public/js/game/advisorhints.js';

const on = () => ({ Galactic: true, Space: true, Land: true });
const off = { Galactic: false, Space: false, Land: false };
const galaxyOf = flags => ({ players: [{ faction: 'Rebel', advisorHints: on() }, { faction: 'Empire', advisorHints: flags }] });
const page = game => {
  const view = { game };
  view.parent = view;
  return view;
};
const human = { factionName: 'Empire' };

// a battle with the page to itself
{
  const game = { human, setup: { campaign: { galaxy: galaxyOf({ ...off }) } } };
  assert.equal(battleAdvisorHints(game, page(game)).flags.Space, false, 'off on the map is off in the battle');
  battleAdvisorHints(game, page(game)).choose(true);
  assert.deepEqual(game.setup.campaign.galaxy.players[1].advisorHints, on());
  battleAdvisorHints(game, page(game)).choose(false);
  const outcome = galaxyOf(on());
  saveAdvisorState(game.setup.campaign.galaxy.players, outcome.players, 'Empire');
  assert.deepEqual(outcome.players[1].advisorHints, off, 'the choice goes back to the map with the outcome');
  assert.deepEqual(outcome.players[0].advisorHints, on());
  saveAdvisorState(undefined, undefined, 'Empire');
}
// a multiplayer battle lies over the galaxy of this player, and the copy of the host does not count
{
  const orders = [];
  const galaxyGame = { galactic: true, me: 'Empire', galaxy: galaxyOf({ ...off }), net: { host: false }, order: command => orders.push(command) };
  const game = { human, setup: { campaign: { galaxy: galaxyOf(on()) } } };
  const view = { game, parent: page(galaxyGame) };
  assert.equal(battleAdvisorHints(game, view).flags.Space, false);
  battleAdvisorHints(game, view).choose(true);
  assert.deepEqual(galaxyGame.galaxy.players[1].advisorHints, on());
  assert.deepEqual(orders, [{ c: 'advisorHints', on: true }], 'the host is told');
}
// a space battle in a frame of a land battle: both go back to the map with the land battle
{
  const land = { setup: { campaign: { galaxy: galaxyOf(on()) } }, tacticalCampaign: { galaxy: galaxyOf(on()) } };
  const space = { human, setup: { campaign: { galaxy: galaxyOf(on()) } } };
  battleAdvisorHints(space, { game: space, parent: page(land) }).choose(false);
  assert.deepEqual(land.tacticalCampaign.galaxy.players[1].advisorHints, off);
}
const skirmish = { human, setup: {} };
assert.equal(battleAdvisorHints(skirmish, page(skirmish)), null, 'a skirmish keeps its own setting');
console.log('Droid hints in battles passed');
