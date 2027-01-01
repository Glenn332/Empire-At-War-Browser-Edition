// A multiplayer space battle runs on one machine. What it shows and plays is for the sides that can see it, each by
// its own view of the fog, and credits are shown to the player who got them.
import assert from 'node:assert/strict';
import { World } from '../public/js/game/sim.js';
import { Onlookers, isFor } from '../public/js/game/onlookers.js';
import { keeper } from '../public/js/game/spacebattlehooks.js';

const teams = [1, 2, 4].map((bit, id) => ({ id, bit, players: [] }));
const player = (id, team, human) => {
  const made = { id, team: teams[team], bit: teams[team].bit, human };
  teams[team].players.push(made);
  return made;
};
const host = player(0, 0, true),
  guest = player(1, 1, true),
  partner = player(2, 1, true),
  computer = player(3, 2, false);
const unit = (owner, x) => ({ player: owner, x, y: 0, seenBy: owner.bit, revealRange: 300, hitRadius: 10 });
const events = [];
const world = Object.assign(Object.create(World.prototype), {
  teams, players: [host, guest, partner, computer], viewer: host, units: [unit(host, 0), unit(guest, 5000), unit(computer, 9000)],
  reveals: [], projectiles: [], fog: true, reveal: false, fogLifted: 0, fowCell: 100, fowRegrow: 6, time: 10,
  min: { x: -500, y: -500 }, max: { x: 10000, y: 500 }, audience: null, onlookers: null
});
world.fx = keeper('fx', events, () => world.audience);
world.audio = keeper('audio', events, () => world.audience);

// One player at this machine: nothing is marked.
world.markViewCells();
assert.equal(world.audible(0, 0, computer), true);
assert.equal(world.audible(5000, 0, guest), false);
assert.equal(world.viewFogged(5000, 0), true);
assert.equal(world.showsPlayer(guest), false);
world.audio.play('Alone', 0, 0);
assert.deepEqual(events.pop(), ['audio', 'play', ['Alone', 0, 0]]);

world.onlookers = new Onlookers(world);
assert.deepEqual(world.onlookers.views.map(view => view.player), [guest], 'one view for each other side with people on it');
for (const view of world.onlookers.views) view.cells = world.markCells(view.player, view.cells, view.points);
const heardBy = (name, ...args) => {
  const heard = world.audible(...args);
  if (!heard) return [];
  world.audio.play(name);
  const [, , , audience] = events.pop();
  return [host, guest, partner].filter(who => isFor(audience, who));
};
assert.deepEqual(heardBy('Flyby', 0, 0, host), [host], 'the guest does not hear a ship in its own fog');
assert.deepEqual(heardBy('Flyby', 5000, 0, guest), [guest, partner], 'and hears its own ship where the host has fog');
assert.deepEqual(heardBy('Shot', 9000, 0, computer), [], 'a sound nobody is near is not sent');
assert.equal(world.viewFogged(5000, 0), false);
assert.equal(isFor(world.audience, host), false);

assert.equal(world.viewerSees(world.units[1]), true);
assert.equal(isFor(world.audience, host), false);
assert.equal(world.viewerSees(world.units[2]), false);

const shownTo = () => {
  world.fx.floatText(0, 0, 0, '+50');
  const [, , , audience] = events.pop();
  return [host, guest, partner].filter(who => isFor(audience, who));
};
assert.equal(world.showsPlayer(partner), true);
assert.deepEqual(shownTo(), [partner], 'the credits for a kill are for one player');
assert.equal(world.showsPlayer(computer), false);
assert.equal(world.showsSide(guest.team), true);
assert.deepEqual(shownTo(), [guest, partner], 'the income of a side is for that side');

world.forEveryone().fx.flash(1, 2, 3);
assert.equal(events.pop().length, 3, 'an effect for everyone carries no mark');
world.showsPlayer(guest);
world.audio.playFor('someone', 'Line');
world.fx.endScriptEffect(4);
assert.deepEqual(events.splice(0).map(event => event.length), [3, 3]);

// A shot the fog hides is told apart by side as well.
const shot = { def: { behaviors: () => new Set(['HIDE_WHEN_FOGGED']) }, owner: computer, x: 5000, y: 0 };
world.hideShot(shot);
assert.equal(shot.hidden, true);
assert.equal(shot.hiddenTeams, host.bit);
assert.equal(world.showsShot(shot), true);
assert.equal(isFor(world.audience, guest) && !isFor(world.audience, host), true);

guest.human = partner.human = false;
world.onlookers.refresh();
assert.equal(world.onlookers.views.length, 0, 'a side its people left is no longer shown anything');
console.log('What a battle shows and plays is told apart by side');
