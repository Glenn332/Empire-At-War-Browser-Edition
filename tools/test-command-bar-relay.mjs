import assert from 'node:assert/strict';
import { ScriptUI } from '../public/js/game/scriptui.js';
import { CampaignEvents, presentCampaignEvent } from '../public/js/game/campaignview.js';

// Two players share one side. The host (player 0) runs the story and streams what belongs on the other's screen.
class Button {
  constructor(name) {
    this.dataset = { control: name };
    this.listeners = [];
    this.pressed = 0;
    this.classList = { contains: () => false, toggle() {} };
  }
  addEventListener(type, handler, capture = false) {
    this.listeners.push({ handler, capture });
  }
  click() {
    const event = { preventDefault() {}, stopImmediatePropagation() { this.stopped = true; } };
    for (const { handler, capture } of this.listeners) if (capture && !event.stopped) handler(event);
    if (!event.stopped) this.pressed++;
  }
}
globalThis.document = { createElementNS: () => ({ style: {}, setAttribute() {} }), body: { appendChild() {} } };

function makeScreen(localPid) {
  const planetTab = new Button('b_planet_tab');
  const pause = new Button('b_play_pause');
  const component = values => ({ val: name => values[name] ?? '' });
  const comps = new Map([
    ['B_PLANET_TAB', component({})],
    ['B_PLAY_PAUSE', component({})],
    ['B_FILTER_GROUND', component({ Tab: 'Yes', Group: 'filters' })],
    ['B_FILTER_SPACE', component({ Tab: 'Yes', Group: 'filters' })],
    ['B_PLAIN', component({})]
  ]);
  const game = { net: {}, localPid, paused: false, sameSide: () => true, story: { clickGUI() {} }, ui: { root: { querySelectorAll: () => [planetTab, pause] } } };
  game.scriptUI = new ScriptUI(game, { comps, shell: new Map() });
  return { game, planetTab, pause };
}
const host = makeScreen(0);
const guest = makeScreen(1);
host.game.campaignEvents = new CampaignEvents();
const players = [{ faction: 'Empire' }, { faction: 'Empire' }];
const deliver = () => {
  const sent = host.game.campaignEvents.forPlayer(players[1], 1).filter(event => event.kind === 'press');
  const own = host.game.campaignEvents.forPlayer(players[0], 0).filter(event => event.kind === 'press');
  host.game.campaignEvents.pending.length = 0;
  for (const event of sent) presentCampaignEvent(guest.game, event.kind, event.args);
  return { sent: sent.length, own: own.length };
};
const lit = (screen, name) => !!screen.game.scriptUI.state(name).selected;

// The second player's click on a mod's ground button: the script behind it presses the planet tab for them.
host.game.uiPid = 1;
host.game.scriptUI.click('B_FILTER_GROUND', false, true);
host.game.scriptUI.click('B_PLANET_TAB', true);
assert.deepEqual(deliver(), { sent: 2, own: 0 }, 'only the player who clicked is sent the presses');
assert.equal(guest.planetTab.pressed, 1, 'the ground tab opens on the second player\'s screen');
assert.equal(host.planetTab.pressed, 0, 'and not on the host\'s');
assert.equal(lit(guest, 'B_FILTER_GROUND'), true);
assert.equal(lit(host, 'B_FILTER_GROUND'), false);

host.game.scriptUI.click('B_FILTER_SPACE', false, true);
deliver();
assert.equal(lit(guest, 'B_FILTER_SPACE'), true);
assert.equal(lit(guest, 'B_FILTER_GROUND'), false, 'one tab of a group is lit at a time');

// Pausing is one state for everybody, so a script's press of that button is not sent on.
host.game.scriptUI.click('B_PLAY_PAUSE', true);
assert.equal(deliver().sent, 0);
assert.equal(guest.pause.pressed, 0);

// The host's own click stays on the host's screen.
host.game.uiPid = 0;
host.game.scriptUI.click('B_PLANET_TAB', true);
assert.equal(deliver().sent, 0);
assert.equal(host.planetTab.pressed, 1);
assert.equal(guest.planetTab.pressed, 1);
console.log('command bar presses reach the player who clicked: ok');
