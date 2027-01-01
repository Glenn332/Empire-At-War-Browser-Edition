// Which button of a controller does what. Every part of the game has its own layout, a list with the button the player
// presses for each of the usual buttons, so the rest of the code only knows the usual ones. Giving a button something
// else to do swaps the two, so nothing is ever left without a button. Menus, launch screens and photo mode always use
// the usual buttons. It touches nothing of the page, so the modes can be run without one.
import { ownText } from './ownlabels.js';

export const BUTTON = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
export const BUTTON_COUNT = 16;
const STORE = 'swr-controller-buttons';
const NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right'];
const CROSS = 'D-pad';
const CROSS_BUTTONS = [BUTTON.UP, BUTTON.LEFT, BUTTON.RIGHT, BUTTON.DOWN];
const NAMED = /D-pad (?:up|down|left|right)|D-pad|\b(?:[LR][BT3]|View|Menu|[ABXY])\b/g;

// The layouts as Tweaks lists them. A row is [usual button, what it does, what it does together with another one].
export const PAD_LAYOUTS = [
  {
    id: 'battle',
    name: 'Battle',
    sticks: 'Left stick: pointer. Right stick: camera. L3 + R3: photo mode.',
    rows: [
      [BUTTON.A, 'Select, or drag a box', 'With LB: add to the selection'],
      [BUTTON.B, 'Move or attack', 'With LB: add a waypoint'],
      [BUTTON.X, 'Attack move, then B', 'With LB: stop'],
      [BUTTON.Y, 'Ability', 'With LB: guard, then B'],
      [BUTTON.LB, 'Second functions (hold)', 'Right stick: turn and tilt'],
      [BUTTON.RB, 'Select all', 'With LB: select all of a kind'],
      [BUTTON.LT, 'Zoom out'],
      [BUTTON.RT, 'Zoom in'],
      [BUTTON.UP, 'Group 1', 'With LB: make the group'],
      [BUTTON.RIGHT, 'Group 2', 'With LB: make the group'],
      [BUTTON.DOWN, 'Group 3', 'With LB: make the group'],
      [BUTTON.LEFT, 'Group 4', 'With LB: make the group'],
      [BUTTON.VIEW, 'Reinforcements', 'With LB: hide the HUD'],
      [BUTTON.MENU, 'Game menu', 'With LB: pause'],
      [BUTTON.L3, 'Camera home', 'With LB: battle camera'],
      [BUTTON.R3, 'Direct control', 'With LB: direct control view']
    ]
  },
  {
    id: 'galaxy',
    name: 'Galaxy',
    sticks: 'Left stick: pointer. Right stick: move the map.',
    rows: [
      [BUTTON.A, 'Select, or drag a fleet'],
      [BUTTON.B, 'Right mouse button'],
      [BUTTON.X, 'Pause'],
      [BUTTON.Y, 'Missions'],
      [BUTTON.LB, 'Turn and tilt (hold)', 'With the right stick'],
      [BUTTON.LT, 'Zoom out'],
      [BUTTON.RT, 'Zoom in'],
      [BUTTON.VIEW, 'Whole galaxy'],
      [BUTTON.UP, 'Fast forward'],
      [BUTTON.DOWN, 'Zoom to the planet'],
      [BUTTON.LEFT, 'Your previous planet'],
      [BUTTON.RIGHT, 'Your next planet'],
      [BUTTON.L3, 'Camera home'],
      [BUTTON.MENU, 'Game menu']
    ]
  },
  {
    id: 'land',
    name: 'Soldier',
    sticks: 'Battlefront on land. Left stick: move. Right stick: look.',
    rows: [
      [BUTTON.RT, 'Fire'],
      [BUTTON.LT, 'Aim'],
      [BUTTON.A, 'Jump'],
      [BUTTON.B, 'Crouch'],
      [BUTTON.X, 'Enter or leave'],
      [BUTTON.Y, 'First / third person'],
      [BUTTON.LB, 'Thermal detonator', 'Hold to aim, release to throw'],
      [BUTTON.RB, 'Dodge'],
      [BUTTON.L3, 'Sprint'],
      [BUTTON.UP, 'Ability 1'],
      [BUTTON.LEFT, 'Ability 2'],
      [BUTTON.RIGHT, 'Ability 3'],
      [BUTTON.DOWN, 'Map'],
      [BUTTON.VIEW, 'Scores', 'With A: tactical view'],
      [BUTTON.MENU, 'Settings', 'Hold: game menu']
    ]
  },
  {
    id: 'fighter',
    name: 'Pilot',
    sticks: 'Starfighters. Right stick: pitch and yaw. Left stick: throttle and roll.',
    rows: [
      [BUTTON.RT, 'Fire guns'],
      [BUTTON.LT, 'Missile, torpedo or bomb'],
      [BUTTON.A, 'Boost (hold)', 'In your hangar: land on a free pad'],
      [BUTTON.B, 'Drift (hold)'],
      [BUTTON.X, 'Countermeasures', 'With View: switch guns'],
      [BUTTON.Y, 'Target at the reticle', 'With View: cockpit or launcher'],
      [BUTTON.RB, 'Next enemy'],
      [BUTTON.LB, 'Your attacker', 'Hold: focus on the target'],
      [BUTTON.R3, 'Next subsystem'],
      [BUTTON.L3, 'Wingmen: cover / attack'],
      [BUTTON.LEFT, 'Power to engines', 'With View: ability 1'],
      [BUTTON.UP, 'Power to weapons', 'With View: ability 2'],
      [BUTTON.RIGHT, 'Power to shields', 'With View: ability 3'],
      [BUTTON.DOWN, 'Balance the power', 'With View: ability 4'],
      [BUTTON.VIEW, 'Show controls', 'With A: tactical view'],
      [BUTTON.MENU, 'Change ship', 'Hold: game menu']
    ]
  },
  {
    id: 'ship',
    name: 'Captain',
    sticks: 'Capital ships. Left stick: turn and throttle. With View: pitch and roll. Right stick: camera.',
    rows: [
      [BUTTON.RT, 'Target at the reticle'],
      [BUTTON.LT, 'Volley'],
      [BUTTON.A, 'Focus fire on or off'],
      [BUTTON.B, 'Helm: strongest side to bear'],
      [BUTTON.X, 'Fire at will on or off'],
      [BUTTON.Y, 'Fleet: engage my target', 'With View: back to the AI'],
      [BUTTON.RB, 'Next enemy'],
      [BUTTON.LB, 'Next subsystem', 'With View: your attacker'],
      [BUTTON.L3, 'Fleet: form up on me'],
      [BUTTON.R3, 'Camera follows the target'],
      [BUTTON.LEFT, 'Power to engines', 'With View: ability 1'],
      [BUTTON.UP, 'Power to weapons', 'With View: ability 2'],
      [BUTTON.RIGHT, 'Power to shields', 'With View: ability 3'],
      [BUTTON.DOWN, 'Balance the power', 'With View: ability 4'],
      [BUTTON.VIEW, 'Show controls', 'With A: tactical view'],
      [BUTTON.MENU, 'Change ship', 'Hold: game menu']
    ]
  },
  {
    id: 'foot',
    name: 'On foot',
    sticks: 'Inside ships. Left stick: walk. Right stick: look.',
    rows: [
      [BUTTON.RT, 'Fire'],
      [BUTTON.LT, 'Aim'],
      [BUTTON.A, 'Board a craft, use'],
      [BUTTON.Y, 'First / third person'],
      [BUTTON.LB, 'Thermal detonator', 'Hold to aim, release to throw'],
      [BUTTON.L3, 'Run'],
      [BUTTON.VIEW, 'Show controls'],
      [BUTTON.MENU, 'Ship list', 'Hold: game menu']
    ]
  }
];

const USUAL = NAMES.map((_, button) => button);
const isLayout = buttons => Array.isArray(buttons) && buttons.length === BUTTON_COUNT && USUAL.every(button => buttons.includes(button));

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
    return new Map(PAD_LAYOUTS.filter(({ id }) => isLayout(saved?.[id])).map(({ id }) => [id, saved[id]]));
  } catch {
    return new Map();
  }
}

let changed = load(),
  changes = 0;
if (typeof addEventListener === 'function')
  addEventListener('storage', event => {
    if (event.key !== STORE) return;
    changed = load();
    changes++;
  });

function save() {
  changes++;
  try {
    if (changed.size) localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(changed)));
    else localStorage.removeItem(STORE);
  } catch {}
}

// Goes up with every change, for what shows the names of the buttons.
export const padLayoutChanges = () => changes;

// The button pressed for each usual one. An id that is no layout has the usual ones.
export const padLayout = id => changed.get(id) || USUAL;

export function assignPadButton(id, usual, pressed) {
  const buttons = [...padLayout(id)];
  buttons[buttons.indexOf(pressed)] = buttons[usual];
  buttons[usual] = pressed;
  if (buttons.every((button, index) => button === index)) changed.delete(id);
  else changed.set(id, buttons);
  save();
}

// Without an id every layout goes back to the usual buttons.
export function resetPadLayout(id) {
  if (id) changed.delete(id);
  else changed.clear();
  save();
}

export const buttonName = button => ownText(NAMES[button]);

// The name of the button pressed for a usual one.
export const padKey = (id, usual) => buttonName(padLayout(id)[usual]);

export const isPadMoved = (id, buttons) => buttons.some(button => padLayout(id)[button] !== button);

function namesFor(id, name) {
  const buttons = name === CROSS ? CROSS_BUTTONS : [NAMES.indexOf(name)];
  return isPadMoved(id, buttons) ? buttons.map(button => padKey(id, button)).join(' / ') : null;
}

const literal = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A text that names the usual buttons, in the language of the game and with the player's own buttons in their place.
// translated: the text in that language, where it is not looked up as a whole.
export function padText(id, english, translated = ownText(english)) {
  if (!changed.has(id)) return translated;
  const own = new Map();
  for (const name of english.match(NAMED) || []) {
    const names = namesFor(id, name);
    if (names) own.set(ownText(name).toLowerCase(), names);
  }
  if (!own.size) return translated;
  const words = [...own.keys()].sort((a, b) => b.length - a.length).map(literal);
  // (a letter of a button is a capital; only the D-pad is written small inside a sentence)
  return translated.replace(new RegExp(`(?<![\\p{L}\\d])(?:${words.join('|')})(?![\\p{L}\\d])`, 'giu'), found =>
    found.length === 1 && found !== found.toUpperCase() ? found : own.get(found.toLowerCase())
  );
}

// ---- a button the player picks for something ----

let waiting = null;

// Gives the next button pressed to `found`; the returned function stops it.
export function listenForPadButton(found) {
  waiting = found;
  return () => {
    if (waiting === found) waiting = null;
  };
}

export const isPadButtonAwaited = () => !!waiting;

export function givePadButton(button) {
  const found = waiting;
  waiting = null;
  found?.(button);
}
