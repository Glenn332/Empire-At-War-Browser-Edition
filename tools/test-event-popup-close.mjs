import assert from 'node:assert/strict';
import { ScriptUI } from '../public/js/game/scriptui.js';
import { CampaignEvents, presentCampaignEvent } from '../public/js/game/campaignview.js';

// A mod's script opens the hack window as an event pop-up. The host (player 0) runs the story; player 1 shares its side
// and player 2 plays another one. Whoever answers, the window closes for their whole side and for nobody else.
globalThis.document = { createElementNS: () => ({ style: {}, setAttribute() {} }), body: { appendChild() {} } };

const players = [{ faction: 'Empire' }, { faction: 'Empire' }, { faction: 'Rebel' }];
const component = values => ({ val: name => values[name] ?? '' });
const comps = new Map([
  ['HACK_SHELL', component({ Hidden: 'Yes' })],
  ['HACK_CLOSE', component({ Type: 'TextButton' })],
  ['HACK_HACK', component({ Type: 'TextButton' })]
]);

function makeScreen(localPid) {
  const game = {
    net: {},
    localPid,
    setup: { players },
    orders: [],
    order(order) {
      this.orders.push(order);
    },
    sameSide: pid => players[pid].faction === players[localPid].faction,
    ui: { root: { querySelectorAll: () => [] } }
  };
  game.scriptUI = new ScriptUI(game, { comps, shell: new Map() });
  return game;
}

const screens = players.map((player, pid) => makeScreen(pid));
const host = screens[0];
host.campaignEvents = new CampaignEvents();
const heard = [];
host.story = { clickGUI: name => heard.push(name) };

const deliver = () => {
  for (const pid of [1, 2])
    for (const event of host.campaignEvents.forPlayer(players[pid], pid)) presentCampaignEvent(screens[pid], event.kind, event.args);
  host.campaignEvents.pending.length = 0;
};
const isOpen = pid => screens[pid].scriptUI.state('hack_shell').visible;
const openEverywhere = () => screens.forEach(screen => screen.scriptUI.visibility('hack_shell', true));
const press = (pid, name) => screens[pid].scriptUI.click(name);
const carryOut = pid => {
  const order = screens[pid].orders.shift();
  host.uiPid = pid;
  host.scriptUI.click(order.name, false, true);
  host.uiPid = undefined;
};

for (const button of ['HACK_CLOSE', 'HACK_HACK']) {
  // the second player of the host's side
  openEverywhere();
  press(1, button);
  assert.equal(isOpen(1), false, 'the window closes at once for the player who pressed the button');
  assert.equal(isOpen(0), true, 'the host still has it until the press arrives');
  carryOut(1);
  deliver();
  assert.deepEqual([0, 1, 2].map(isOpen), [false, false, true], 'closed for the side that answered');
  assert.deepEqual(heard.splice(0), [button], 'the story hears the answer once');

  // the host itself: the window goes away for the other player of the side too
  openEverywhere();
  press(0, button);
  carryOut(0);
  deliver();
  assert.deepEqual([0, 1, 2].map(isOpen), [false, false, true]);
  assert.deepEqual(heard.splice(0), [button]);

  // a player of another side
  openEverywhere();
  press(2, button);
  carryOut(2);
  deliver();
  assert.deepEqual([0, 1, 2].map(isOpen), [true, true, false], 'another side\'s window stays');
  assert.deepEqual(heard.splice(0), [button]);
}

// The script answers with a second pop-up (the outcome of the choice): it opens after the first one closed.
openEverywhere();
host.story.clickGUI = () => {
  host.campaignEvents.add('control', ['visibility', 'hack_shell', true], { pid: host.uiPid });
};
press(1, 'HACK_HACK');
carryOut(1);
deliver();
assert.deepEqual([0, 1].map(isOpen), [false, true], 'the outcome shows to the player who chose');
console.log('event pop-ups close for the side that answered: ok');
