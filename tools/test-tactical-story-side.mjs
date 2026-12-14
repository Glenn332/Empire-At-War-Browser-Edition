// A story battle in multiplayer: every machine has to tell the story for the same side, whichever side its own player
// is on, or plot rewards (reinforcements, spawns) land for different players and the battle goes out of step.
import assert from 'node:assert/strict';
import { TacticalStoryHost, lockstepBattle } from '../public/js/game/tacticalstory.js';

const team = (id, bit) => ({ id, bit });
const rebels = team(0, 1),
  empire = team(1, 2);
const players = [
  { id: 0, factionName: 'Rebel', human: true, team: rebels, bit: 1 },
  { id: 1, factionName: 'Empire', human: true, team: empire, bit: 2 }
];
const world = {
  players,
  fog: true,
  fogLifted: 0,
  units: [
    { player: players[0], x: 0, y: 0, revealRange: 500, dead: false },
    { player: players[1], x: 5000, y: 0, revealRange: 500, dead: false }
  ],
  viewFogged: () => {
    throw new Error('a multiplayer story may not read this machine’s own fog');
  }
};

function hostOn(me, setup) {
  const game = { setup, world, human: players[me], me, factions: ['Rebel', 'Empire'] };
  const host = Object.create(TacticalStoryHost.prototype);
  Object.assign(host, { game, scripts: null });
  return host;
}

// alone: the local player's side
const alone = hostOn(1, { mode: 'space' });
assert.equal(lockstepBattle(alone.game), false);
assert.equal(alone.storySide(), 'Empire');
assert.equal(alone.hearsOrdersOf(players[1]), true);
assert.equal(alone.hearsOrdersOf(players[0]), false);

// multiplayer, on the page and on the battle thread: the side whose campaign story asked for the battle
const net = { mode: 'space', net: { me: 0 }, linkedTactical: { player: 'Rebel' } };
for (const me of [0, 1]) {
  for (const setup of [net, { ...net, net: undefined }]) {
    const host = hostOn(me, setup);
    if (!setup.net) host.game.lockstepBattle = true;
    assert.equal(lockstepBattle(host.game), true);
    assert.equal(host.storySide(), 'Rebel', `machine ${me} tells the story for the side that asked for it`);
    assert.equal(host.hearsOrdersOf(players[0]), true);
    assert.equal(host.hearsOrdersOf(players[1]), false, `machine ${me} does not hand the other side's orders to the story`);
    const fogged = host.foggedFor(world, 'REBEL');
    assert.equal(fogged(100, 100), false, 'what the story side sees is out of the fog on every machine');
    assert.equal(fogged(5000, 0), true, 'what only the other side sees stays fogged for the story side');
  }
}

// no side asked (a battle the story did not start): the first side people play
const unasked = hostOn(1, { mode: 'space', net: { me: 1 } });
assert.equal(unasked.storySide(), 'Rebel');

console.log('tactical story side ok');
