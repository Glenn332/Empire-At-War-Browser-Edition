// Menus on a controller (menupad.js): which dialogs it reaches (the main menus, and the Starfighter modes and their
// menus, never another mode's), and which way a press of the D-pad moves.
import assert from 'node:assert/strict';
import { padScopeOf, padStep } from '../public/js/game/menupad.js';

const d = (id, padScope) => ({ id, api: padScope ? { padScope } : {} });
const front = { setup: { attract: true } },
  skirmish = { setup: {}, world: {} },
  starfighter = { setup: {}, world: { starfighterMode: {} } };
const scope = (list, game = front) => padScopeOf(list, list.length - 1, game);

// in front of the game
assert.equal(scope([d('IDD_MAIN_MENU_DIALOG')]), true, 'the main menu');
assert.equal(scope([d('IDD_MAIN_MENU_DIALOG'), d('IDD_MAIN_OPTIONS_DIALOG'), d('IDD_AUDIO_OPTIONS_DIALOG')]), true, 'its options');
assert.equal(scope([d('IDD_MAIN_MENU_DIALOG'), d('IDD_MAIN_CAMPAIGN_DIALOG')]), false, 'not the campaign menu');
assert.equal(scope([d('IDD_STORY_DIALOG')]), false, 'nor any other');
assert.equal(scope([d('IDD_MAIN_CAMPAIGN_DIALOG'), d('IDD_DIALOG_BOX')]), false, "nor a box over another mode's");
// the set-up screens other modes share say what may be reached
const lobby = sf => d('IDD_SKIRMISH_STAGING_DIALOG', () => sf || new Set(['IDC_GAME_TYPE_LIST', 'IDC_CANCEL_BUTTON']));
assert.equal(scope([d('IDD_MAIN_MENU_DIALOG'), lobby(true)]), true, 'a Starfighter set-up');
assert.deepEqual([...scope([lobby(false)])], ['IDC_GAME_TYPE_LIST', 'IDC_CANCEL_BUTTON'], 'another mode: the way back to one, and out');
assert.equal(scope([lobby(false), d('IDD_DIALOG_BOX')]), false, 'and nothing over it');
assert.equal(scope([lobby(true), d('IDD_DIALOG_BOX')]), true);

// in a battle
assert.equal(scope([d('IDD_GAME_OPTIONS_DIALOG')], starfighter), true, "a Starfighter battle's pause menu");
assert.equal(scope([d('IDD_GAME_OPTIONS_DIALOG'), d('IDD_IN_GAME_OPTIONS_DIALOG')], starfighter), true);
assert.equal(scope([d('IDD_GAME_OPTIONS_DIALOG')], skirmish), false, "never another battle's");
assert.equal(scope([d('IDD_MAIN_MENU_DIALOG')], skirmish), false);

// moving: to the nearest that way, preferring one in line
const at = { a: [0, 0], b: [100, 0], c: [100, 60], e: [0, 80], f: [60, 300] };
const box = el => ({ left: at[el][0], top: at[el][1], width: 10, height: 10 });
const all = Object.keys(at);
assert.equal(padStep(all, 'a', 1, 0, box), 'b', 'right');
assert.equal(padStep(all, 'a', 0, 1, box), 'e', 'down');
assert.equal(padStep(all, 'b', 0, 1, box), 'c', 'down from the right');
assert.equal(padStep(all, 'a', -1, 0, box), 'a', 'nothing to the left: stays');
assert.equal(padStep(all, null, 1, 0, box), 'a', 'nothing chosen yet: the first');
assert.equal(padStep([], null, 1, 0, box), null);

// The mouse pointer hides when a controller is used, and only the mouse really moving brings it back.
{
  const { mouseMoved, padUsed } = await import('../public/js/game/padcursor.js');
  const pad = (buttons, axes = [0, 0, 0, 0]) => ({ connected: true, buttons: buttons.map(v => ({ pressed: v > 0.5, value: v })), axes });
  assert(!padUsed(null) && !padUsed(pad([0, 0], [0.12, -0.1, 0, 0])), 'a stick resting off centre is not use');
  assert(padUsed(pad([0, 1])) && padUsed(pad([0.46])) && padUsed(pad([0], [0, 0, -0.6, 0])), 'a button, a trigger or a stick is');
  assert(!mouseMoved({ type: 'mousemove', movementX: 0, movementY: 0 }), 'the page changing under a still mouse is not a move');
  assert(mouseMoved({ type: 'mousemove', movementX: 0, movementY: -1 }) && mouseMoved({ type: 'mousedown' }) && mouseMoved({ type: 'wheel' }));
}
// The controller played with is the one last pressed or pushed, not just the first in the browser's list.
{
  const { activePad } = await import('../public/js/game/padcursor.js');
  const pad = (index, mapping, buttons = [0, 0], axes = [0, 0, 0, 0]) => ({ index, mapping, connected: true, buttons: buttons.map(v => ({ pressed: v > 0.5, value: v })), axes });
  const stick = pad(0, '', [0, 0], [0, 0, -1, 0]),
    xbox = pad(1, 'standard');
  assert.equal(activePad([stick, xbox]), xbox, 'a flight stick ahead of a game pad: the game pad (standard layout)');
  assert.equal(activePad([stick, xbox]), xbox, 'a throttle held at full is not use');
  const stickFire = pad(0, '', [1, 0], [0, 0, -1, 0]);
  assert.equal(activePad([stickFire, xbox]), stickFire, 'a button pressed on the stick: the stick');
  assert.equal(activePad([stickFire, xbox]), stickFire, 'and it stays the one until another is used');
  const xboxA = pad(1, 'standard', [1, 0]);
  assert.equal(activePad([stickFire, xboxA]), xboxA, 'then the game pad again');
  assert.equal(activePad([null, xbox]), xbox, 'the stick unplugged: still the game pad');
  assert.equal(activePad([stick]), stick, 'the game pad unplugged: the stick, the only one left');
  assert.equal(activePad([]), null);
}
console.log('menu pad: ok');
