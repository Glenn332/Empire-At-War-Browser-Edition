import { db } from '../gamedata.js';

const STORE = 'swr-keys';
export const MAX_KEYS = 3;

export const ACTIONS = [
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => ({
    id: 'GROUP_' + n,
    page: 0,
    edit: `IDC_EDIT_GROUP_${n}_SELECT`,
    label: `TEXT_GROUP_${n}_SELECT`,
    keys: ['Digit' + n]
  })),
  { id: 'GUARD', page: 0, edit: 'IDC_EDIT_GUARD', label: 'TEXT_GUARD', keys: ['KeyG'] },
  { id: 'ATTACK', page: 0, edit: 'IDC_EDIT_ATTACK', label: 'TEXT_ATTACK', keys: ['KeyT'] },
  { id: 'STOP', page: 0, edit: 'IDC_EDIT_STOP', label: 'TEXT_STOP', keys: ['KeyX'] },
  { id: 'MOVE', page: 0, edit: 'IDC_EDIT_MOVE', label: 'TEXT_MOVE', keys: ['KeyM'] },
  { id: 'SELECT_ALL', page: 0, edit: 'IDC_EDIT_SELECT_ALL', label: 'TEXT_SELECT_ALL', keys: ['Ctrl+KeyA'] },
  { id: 'SELECT_LIKE', page: 0, edit: 'IDC_EDIT_SELECT_LIKE', label: 'TEXT_SELECT_LIKE', keys: ['Ctrl+KeyQ'] },
  { id: 'ATTACK_MOVE', page: 0, edit: 'IDC_EDIT_ATTACK_MOVE', label: 'TEXT_TOOLTIP_ATTACK_MOVE', keys: ['KeyF'] },
  { id: 'WAYPOINT', page: 0, edit: 'IDC_EDIT_WAYPOINT', label: 'TEXT_WAYPOINT', keys: [] },
  { id: 'PLACE_BEACON', page: 1, edit: 'IDC_EDIT_PLACE_BEACON', label: 'TEXT_PLACE_BEACON', keys: ['KeyC'] },
  { id: 'SUPER_WEAPON', page: 0, edit: 'IDC_EDIT_SUPER_WEAPON', label: 'TEXT_SUPER_WEAPON', keys: ['KeyZ'] },
  { id: 'SCROLL_UP', page: 3, edit: 'IDC_EDIT_SCROLL_UP', label: 'TEXT_SCROLL_UP', keys: ['KeyW', 'ArrowUp'] },
  { id: 'SCROLL_DOWN', page: 3, edit: 'IDC_EDIT_SCROLL_DOWN', label: 'TEXT_SCROLL_DOWN', keys: ['KeyS', 'ArrowDown'] },
  { id: 'SCROLL_LEFT', page: 3, edit: 'IDC_EDIT_SCROLL_LEFT', label: 'TEXT_SCROLL_LEFT', keys: ['KeyA', 'ArrowLeft'] },
  { id: 'SCROLL_RIGHT', page: 3, edit: 'IDC_EDIT_SCROLL_RIGHT', label: 'TEXT_SCROLL_RIGHT', keys: ['KeyD', 'ArrowRight'] },
  { id: 'CAMERA_RESET', page: 3, edit: 'IDC_EDIT_CAMERA_RESET', label: 'TEXT_CAMERA_RESET', keys: ['End'] },
  { id: 'CAMERA_HOME', page: 3, edit: 'IDC_EDIT_CAMERA_HOME', label: 'TEXT_CAMERA_HOME', keys: ['Home'] },
  { id: 'TACTICAL_OVERVIEW', page: 3, edit: 'IDC_EDIT_TACTICAL_OVERVIEW', label: 'TEXT_TACTICAL_OVERVIEW', keys: ['Backspace'] },
  { id: 'DROID_ADVISOR', page: 3, edit: 'IDC_EDIT_DROID_ADVISOR', label: 'TEXT_GAME_DROID_ADVISOR_KEYBOARD', keys: [] },
  { id: 'MISSION_HOLOCRON', page: 3, edit: 'IDC_EDIT_MISSION_HOLOCRON', label: 'TEXT_MISSION_HOLOCRON', keys: ['Tab'] },
  { id: 'BATTLE_CAM', page: 3, edit: 'IDC_EDIT_BATTLE_CAM', label: 'TEXT_MOVIE_MODE', keys: ['Space'] },
  { id: 'INITIATE_CHAT', page: 3, edit: 'IDC_EDIT_INITIATE_CHAT', label: 'TEXT_INITIATE_CHAT', keys: ['Enter', 'NumpadEnter'] },
  { id: 'PAUSE', page: 5, extra: { col: 0, row: 0 }, label: 'Pause', keys: ['KeyP', 'Pause'] },
  { id: 'SPEED_UP', page: 5, extra: { col: 0, row: 1 }, label: 'Increase Game Speed', keys: ['Equal', 'NumpadAdd'] },
  { id: 'SPEED_DOWN', page: 5, extra: { col: 0, row: 2 }, label: 'Decrease Game Speed', keys: ['Minus', 'NumpadSubtract'] },
  ...[1, 2, 3, 4, 5].map(n => ({
    id: 'ABILITY_' + n,
    page: 5,
    extra: { col: 0, row: 2 + n },
    label: 'Use Ability ' + n,
    keys: n === 1 ? ['KeyR'] : []
  })),
  { id: 'ROTATE_LEFT', page: 5, extra: { col: 1, row: 0 }, label: 'Rotate Camera Left', keys: ['KeyQ'] },
  { id: 'ROTATE_RIGHT', page: 5, extra: { col: 1, row: 1 }, label: 'Rotate Camera Right', keys: ['KeyE'] },
  { id: 'TILT_UP', page: 5, extra: { col: 1, row: 2 }, label: 'Tilt Camera Up', keys: ['KeyI'] },
  { id: 'TILT_DOWN', page: 5, extra: { col: 1, row: 3 }, label: 'Tilt Camera Down', keys: ['KeyK'] },
  { id: 'DIRECT_CONTROL', page: 5, extra: { col: 1, row: 4 }, label: 'Direct Control', keys: ['KeyV'] },
  { id: 'TOGGLE_HUD', page: 5, extra: { col: 1, row: 5 }, label: 'Hide / Show HUD', keys: ['KeyH'] },
  { id: 'DIRECT_VIEW', page: 5, extra: { col: 1, row: 6 }, label: 'Direct Control View', keys: ['KeyB'] },
  { id: 'SQUAD_CAM', page: 5, extra: { col: 1, row: 7 }, label: 'Follow Whole Squad', keys: ['Alt+KeyC'] },
  { id: 'REINFORCE', page: 5, extra: { col: 0, row: 8 }, label: 'Reinforcements', keys: ['KeyN'] },
  { id: 'RETREAT', page: 5, extra: { col: 1, row: 8 }, label: 'Retreat', keys: ['KeyY'] },
  { id: 'SHOOTER_ENTER', page: 5, extra: { col: 0, row: 9 }, label: 'Battlefront: Enter / Leave', keys: ['KeyE'] },
  { id: 'SHOOTER_SPRINT', page: 5, extra: { col: 1, row: 9 }, label: 'Battlefront: Sprint', keys: ['ShiftLeft', 'ShiftRight'] },
  { id: 'SHOOTER_CROUCH', page: 5, extra: { col: 0, row: 10 }, label: 'Battlefront: Crouch / Down', keys: ['KeyC'] },
  { id: 'SHOOTER_JUMP', page: 5, extra: { col: 1, row: 10 }, label: 'Battlefront: Jump / Fly Up', keys: ['Space'] },
  { id: 'SHOOTER_SCORES', page: 5, extra: { col: 0, row: 11 }, label: 'Battlefront: Scores', keys: ['Tab'] },
  { id: 'SHOOTER_ABILITY_1', page: 5, extra: { col: 1, row: 11 }, label: 'Battlefront: Ability 1', keys: ['KeyQ'] },
  { id: 'SHOOTER_ABILITY_2', page: 5, extra: { col: 0, row: 12 }, label: 'Battlefront: Ability 2', keys: ['KeyF'] },
  { id: 'SHOOTER_ABILITY_3', page: 5, extra: { col: 1, row: 12 }, label: 'Battlefront: Ability 3', keys: ['KeyG'] },
  { id: 'SHOOTER_DODGE', page: 5, extra: { col: 0, row: 13 }, label: 'Battlefront: Dodge', keys: ['AltLeft'] },
  { id: 'SHOOTER_MAP', page: 5, extra: { col: 1, row: 13 }, label: 'Battlefront: Map', keys: ['KeyM'] },
  { id: 'SHOOTER_GRENADE', page: 5, extra: { col: 0, row: 14 }, label: 'Battlefront: Detonator', keys: ['KeyT'] },
  { id: 'SHOOTER_SETTINGS', page: 5, extra: { col: 1, row: 14 }, label: 'Battlefront: Settings', keys: ['KeyO'] },
  { id: 'SHOOTER_OVERLORD', page: 5, extra: { col: 0, row: 15 }, label: 'Battlefront: Tactical View', keys: ['KeyL'] },
  { id: 'SHOOTER_RELOAD', page: 5, extra: { col: 1, row: 15 }, label: 'Battlefront: Reload', keys: ['KeyR'] },
  { id: 'SHOOTER_CONTROLS', page: 5, extra: { col: 1, row: 16 }, label: 'Battlefront: Show Controls', keys: ['KeyI'] },
  { id: 'ORBITAL_MAP', page: 5, extra: { col: 1, row: 18 }, label: 'Planetary: Map', keys: ['KeyM'] },
  { id: 'ORBITAL_SWITCH', page: 5, extra: { col: 0, row: 18 }, label: 'RTS: Switch Space / Land', keys: ['KeyO'] },
  // galactic map: step the selection through the player's own planets
  { id: 'NEXT_PLANET', page: 5, extra: { col: 0, row: 17 }, label: 'Next Own Planet', keys: ['Period'] },
  { id: 'PREV_PLANET', page: 5, extra: { col: 1, row: 17 }, label: 'Previous Own Planet', keys: ['Comma'] },
  // held while panning: the galaxy map and battle cameras scroll faster (Battlefront keeps Shift for sprinting)
  { id: 'SCROLL_FAST', page: 5, extra: { col: 0, row: 19 }, label: 'Fast Camera Scroll (hold)', keys: ['ShiftLeft', 'ShiftRight'] },
  // Held while dragging the mouse: sideways turns the camera, up and down tilts it.
  { id: 'CAMERA_ORBIT', page: 5, extra: { col: 0, row: 16 }, label: 'Turn / Tilt Camera (drag)', keys: ['Ctrl+MouseMiddle'], mouse: true },
  // Flying a starfighter (the Starfighter modes and Space Battlefront): a page of their own, as they take the keys over
  // while a pilot flies
  { id: 'FLIGHT_THROTTLE_UP', page: 6, extra: { col: 0, row: 0 }, label: 'Throttle Up', keys: ['KeyW'] },
  { id: 'FLIGHT_THROTTLE_DOWN', page: 6, extra: { col: 1, row: 0 }, label: 'Throttle Down', keys: ['KeyS'] },
  { id: 'FLIGHT_ROLL_LEFT', page: 6, extra: { col: 0, row: 1 }, label: 'Roll Left', keys: ['KeyA'] },
  { id: 'FLIGHT_ROLL_RIGHT', page: 6, extra: { col: 1, row: 1 }, label: 'Roll Right', keys: ['KeyD'] },
  { id: 'FLIGHT_BOOST', page: 6, extra: { col: 0, row: 2 }, label: 'Afterburner Boost', keys: ['ShiftLeft', 'ShiftRight'] },
  { id: 'FLIGHT_LEVEL', page: 6, extra: { col: 1, row: 2 }, label: 'Auto-Level', keys: ['KeyR'] },
  { id: 'FLIGHT_INVERT', page: 6, extra: { col: 0, row: 3 }, label: 'Invert Pitch', keys: ['KeyI'] },
  { id: 'FLIGHT_SFOILS', page: 6, extra: { col: 1, row: 3 }, label: 'Toggle S-Foils', keys: ['KeyX'] },
  { id: 'FLIGHT_CAMERA', page: 6, extra: { col: 0, row: 4 }, label: 'Camera View (Chase, Cockpit)', keys: ['KeyC'] },
  { id: 'FLIGHT_LOOK_BEHIND', page: 6, extra: { col: 1, row: 4 }, label: 'Look Behind (hold)', keys: ['KeyB'] },
  { id: 'FLIGHT_HUD', page: 6, extra: { col: 0, row: 5 }, label: 'Hide / Show HUD', keys: ['KeyH'] },
  { id: 'FLIGHT_CONTROLS', page: 6, extra: { col: 1, row: 5 }, label: 'Show Controls', keys: ['KeyK'] },
  { id: 'FLIGHT_TARGET', page: 6, extra: { col: 0, row: 6 }, label: 'Target Ahead', keys: ['KeyT'] },
  { id: 'FLIGHT_NEAREST', page: 6, extra: { col: 1, row: 6 }, label: 'Target Nearest Enemy', keys: ['KeyE'] },
  { id: 'FLIGHT_HARDPOINT', page: 6, extra: { col: 0, row: 7 }, label: 'Cycle Hardpoint', keys: ['KeyQ'] },
  { id: 'FLIGHT_WING_ATTACK', page: 6, extra: { col: 1, row: 7 }, label: 'Wing: Attack My Target', keys: ['Digit1'] },
  { id: 'FLIGHT_WING_COVER', page: 6, extra: { col: 0, row: 8 }, label: 'Wing: Cover Me', keys: ['Digit2'] },
  { id: 'FLIGHT_WING_FORM', page: 6, extra: { col: 1, row: 8 }, label: 'Wing: Form Up', keys: ['Digit3'] },
  { id: 'FLIGHT_WING_SPACING', page: 6, extra: { col: 0, row: 9 }, label: 'Wing: Cycle Spacing', keys: ['Digit4'] },
  { id: 'FLIGHT_WING_FORMATION', page: 6, extra: { col: 1, row: 9 }, label: 'Wing: Cycle Formation', keys: ['Digit5'] },
  { id: 'FLIGHT_SQUAD_PREV', page: 6, extra: { col: 0, row: 10 }, label: 'Previous Squadron', keys: ['BracketLeft'] },
  { id: 'FLIGHT_SQUAD_NEXT', page: 6, extra: { col: 1, row: 10 }, label: 'Next Squadron', keys: ['BracketRight'] },
  { id: 'FLIGHT_TARGET_ATTACKER', page: 6, extra: { col: 0, row: 11 }, label: 'Target My Attacker', keys: ['KeyG'] },
  { id: 'FLIGHT_TARGET_CYCLE', page: 6, extra: { col: 1, row: 11 }, label: 'Cycle Targets', keys: ['KeyF'] },
  { id: 'FLIGHT_HERO_ABILITY', page: 6, extra: { col: 0, row: 12 }, label: 'Hero Ability', keys: ['KeyZ'] },
  // Held with 0-9 in the Starfighter modes: the cinematic cameras (chaseview.js CINE_SHOTS)
  { id: 'FLIGHT_CINEMA', page: 6, extra: { col: 1, row: 12 }, label: 'Cinematic Cameras (hold, then 0-9)', keys: ['KeyN'] }
];
const byId = new Map(ACTIONS.map(a => [a.id, a]));

// The flight keys have a store of their own: the Browser Edition's page can share the other one, and it drops the actions
// it does not know when it saves.
const FLIGHT_STORE = 'swr-sf-keys';
const isFlight = id => id.startsWith('FLIGHT_');

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) || '{}');
    if (!v || typeof v !== 'object') return {};
    if (v.ABILITY && !v.ABILITY_1) v.ABILITY_1 = v.ABILITY;
    delete v.ABILITY;
    const flight = JSON.parse(localStorage.getItem(FLIGHT_STORE) || 'null');
    if (!flight || typeof flight !== 'object') return v;
    return { ...Object.fromEntries(Object.entries(v).filter(([id]) => !isFlight(id))), ...flight };
  } catch {
    return {};
  }
}
let custom = load();
const listeners = new Set();

export function keysOf(id) {
  return custom[id] || byId.get(id)?.keys || [];
}

export function bindings() {
  return Object.fromEntries(ACTIONS.map(a => [a.id, keysOf(a.id).slice()]));
}
export function defaultBindings() {
  return Object.fromEntries(ACTIONS.map(a => [a.id, a.keys.slice()]));
}

export function setBindings(map) {
  // (an action this build does not know is the other page's: kept)
  custom = Object.fromEntries(Object.entries(custom).filter(([id]) => !byId.has(id)));
  for (const a of ACTIONS) {
    const k = map[a.id] || a.keys;
    if (k.join() !== a.keys.join()) custom[a.id] = k.slice();
  }
  try {
    const part = flight => Object.fromEntries(Object.entries(custom).filter(([id]) => isFlight(id) === flight));
    localStorage.setItem(FLIGHT_STORE, JSON.stringify(part(true)));
    const shared = part(false);
    if (Object.keys(shared).length) localStorage.setItem(STORE, JSON.stringify(shared));
    else localStorage.removeItem(STORE);
  } catch {}
  for (const fn of listeners) fn();
}
export function onBindingsChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const MODS = [
  ['Ctrl', 'ctrlKey', /^Control(Left|Right)$/],
  ['Shift', 'shiftKey', /^Shift(Left|Right)$/],
  ['Alt', 'altKey', /^Alt(Left|Right)$/]
];
const MOD_NAMES = new Set(MODS.map(([m]) => m));
export function modifierOf(code) {
  if (/^(Meta|OS)(Left|Right)?$/.test(code)) return null;
  return MODS.find(([, , re]) => re.test(code))?.[0] || '';
}
const split = k => {
  const p = k.split('+');
  return [p.filter(x => MOD_NAMES.has(x)), p.filter(x => !MOD_NAMES.has(x))];
};

export function comboFrom(mods, codes) {
  return [...MODS.map(([m]) => m).filter(m => mods.includes(m)), ...codes].join('+');
}

export function sameCombo(a, b) {
  const x = a.split('+'),
    y = b.split('+');
  return x.length === y.length && x.every(k => y.includes(k));
}

const down = new Set();
if (globalThis.addEventListener) {
  addEventListener('keydown', e => down.add(e.code), true);
  addEventListener('keyup', e => down.delete(e.code), true);
  addEventListener('blur', () => down.clear());
}

// While Flight Academy's lessons run, a control not taught yet does nothing (sfacademyui.js): `fn(id)` says whether
// action `id` works, for the keys, the controller and the mouse alike. null: every control works.
let gate = null;
export function setActionGate(fn) {
  gate = fn || null;
}
export const actionAllowed = id => !gate || gate(id);

export function pressed(e, id) {
  if (e.metaKey || (gate && !gate(id))) return false;
  for (const k of keysOf(id)) {
    const [mods, codes] = split(k);
    if (!codes.includes(e.code) || !codes.every(c => c === e.code || down.has(c))) continue;
    const self = modifierOf(e.code);
    if (mods.length ? MODS.every(([m, prop]) => !!e[prop] === mods.includes(m)) : (!e.ctrlKey || self === 'Ctrl') && (!e.altKey || self === 'Alt')) return true;
  }
  return false;
}

export function held(keys, id) {
  if (gate && !gate(id)) return false;
  const ctrl = keys.has('ControlLeft') || keys.has('ControlRight');
  for (const k of keysOf(id)) {
    const [mods, codes] = split(k);
    if (codes.length && codes.every(c => keys.has(c)) && (!ctrl || mods.includes('Ctrl'))) return true;
  }
  return false;
}

// Mouse buttons a binding can name, by MouseEvent.button, and their MouseEvent.buttons bits.
const MOUSE_CODES = ['MouseLeft', 'MouseMiddle', 'MouseRight', 'Mouse4', 'Mouse5'];
const MOUSE_BITS = [1, 4, 2, 8, 16];
export function mouseCode(button) {
  return MOUSE_CODES[button] || null;
}
export function isMouseAction(id) {
  return !!byId.get(id)?.mouse;
}

// The mouse press starts this action's drag: its button and modifiers match one of the bindings.
// Gives the press's MouseEvent.buttons bit, so a move can tell whether that button is still held, or 0.
export function mouseBind(e, id) {
  const code = mouseCode(e.button);
  if (!code || e.metaKey) return 0;
  for (const k of keysOf(id)) {
    const [mods, codes] = split(k);
    if (codes.length === 1 && codes[0] === code && MODS.every(([m, prop]) => !!e[prop] === mods.includes(m))) return MOUSE_BITS[e.button];
  }
  return 0;
}

export function groupKey(e) {
  for (let n = 0; n <= 9; n++) {
    if (pressed(e, 'GROUP_' + n)) return { n, assign: false };
    if (e.ctrlKey && !e.altKey && keysOf('GROUP_' + n).some(k => k === e.code)) return { n, assign: true };
  }
  return null;
}

const NAMES = {
  ArrowLeft: 'TEXT_KEY_LEFT_ARROW',
  ArrowRight: 'TEXT_KEY_RIGHT_ARROW',
  ArrowUp: 'TEXT_KEY_UP_ARROW',
  ArrowDown: 'TEXT_KEY_DOWN_ARROW',
  Home: 'TEXT_KEY_HOME',
  End: 'TEXT_KEY_END',
  Tab: 'TEXT_KEY_TAB',
  Backspace: 'TEXT_KEY_BACKSPACE',
  Delete: 'TEXT_KEY_DELETE',
  PageUp: 'TEXT_KEY_PAGE_UP',
  PageDown: 'TEXT_KEY_PAGE_DOWN',
  Enter: 'TEXT_KEY_ENTER',
  NumpadEnter: 'TEXT_KEY_ENTER',
  Space: 'TEXT_KEY_SPACE',
  NumpadMultiply: 'TEXT_KEY_MULTIPLY',
  NumpadAdd: 'TEXT_KEY_ADD',
  NumpadSubtract: 'TEXT_KEY_SUBTRACT',
  NumpadDecimal: 'TEXT_KEY_DECIMAL',
  NumpadDivide: 'TEXT_KEY_DIVIDE',
  NumpadComma: 'TEXT_KEY_SEPERATOR',
  NumLock: 'TEXT_KEY_NUMLOCK',
  ScrollLock: 'TEXT_KEY_SCROLL',
  Insert: 'TEXT_KEY_INSERT',
  CapsLock: 'TEXT_KEY_CAPITAL',
  Escape: 'TEXT_KEY_ESCAPE'
};
const FALLBACK = {
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  ControlLeft: 'Ctrl',
  ControlRight: 'Ctrl',
  AltLeft: 'Left Alt',
  AltRight: 'Right Alt',
  ArrowLeft: 'Left Arrow',
  ArrowRight: 'Right Arrow',
  ArrowUp: 'Up Arrow',
  ArrowDown: 'Down Arrow',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
  NumpadEnter: 'Enter',
  NumpadMultiply: 'Num *',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num -',
  NumpadDecimal: 'Num .',
  NumpadDivide: 'Num /',
  CapsLock: 'Caps Lock',
  ScrollLock: 'Scroll Lock',
  NumLock: 'Num Lock',
  Escape: 'Esc',
  Pause: 'Pause',
  Equal: '=',
  Minus: '-',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  IntlBackslash: '\\',
  MouseLeft: 'Left Mouse',
  MouseMiddle: 'Middle Mouse',
  MouseRight: 'Right Mouse',
  Mouse4: 'Mouse 4',
  Mouse5: 'Mouse 5'
};
function codeName(code) {
  let m;
  if ((m = /^Key([A-Z])$/.exec(code)) || (m = /^Digit(\d)$/.exec(code))) return m[1];
  if ((m = /^Numpad(\d)$/.exec(code))) return db.t('TEXT_KEY_NUMPAD_' + m[1]) || 'Num ' + m[1];
  if ((m = /^F(\d+)$/.exec(code)) && +m[1] <= 24) return db.t('TEXT_KEY_F' + m[1]) || code;
  return (NAMES[code] && db.t(NAMES[code])) || FALLBACK[code] || code;
}

export function keyName(k) {
  if (!k) return db.t('TEXT_KEY_UNDEFINED') || 'Not Set!';
  const [mods, codes] = split(k);
  return mods.map(m => db.t(`TEXT_KEY_${m.toUpperCase()}_MODIFIER`) || m + ' + ').join('') + codes.map(codeName).join(' + ');
}

export function actionName(id) {
  const a = byId.get(id);
  return a ? (/^TEXT_/.test(a.label) ? db.t(a.label) || a.label : a.label) : id;
}

export function keyNames(keys) {
  return keys.length ? keys.map(keyName).join(', ') : keyName(null);
}

// The keys bound to an action, as the controls card shows them ('W', 'Q / Shift + S').
export function keysText(id) {
  const k = keysOf(id);
  // (a key with a left and a right one, both bound, is named once: 'Shift')
  return k.length ? [...new Set(k.map(keyName))].join(' / ') : '-';
}

// The Planetary overview takes plain M. Shift still reaches the tactical Move command.
export function tacticalKeys(id, setup) {
  const keys = keysOf(id);
  if (id !== 'MOVE' || !setup?.orbitalRTS || !keysOf('ORBITAL_MAP').includes('KeyM')) return keys;
  return keys.map(key => key === 'KeyM' ? 'Shift+KeyM' : key);
}

export function withKey(text, id, setup) {
  const k = tacticalKeys(id, setup);
  return k.length ? `${text} [${[...new Set(k.map(keyName))].join(' / ')}]` : text;
}

let bothRotate = null;
export function bothButtonsRotate() {
  if (bothRotate === null) {
    try {
      bothRotate = localStorage.getItem('swr-both-rotate') === '1';
    } catch {
      bothRotate = false;
    }
  }
  return bothRotate;
}
export function setBothButtonsRotate(on) {
  bothRotate = !!on;
  try {
    localStorage.setItem('swr-both-rotate', on ? '1' : '0');
  } catch {}
}

let edgeScroll = null;
export function edgePan() {
  if (edgeScroll === null) {
    try {
      edgeScroll = localStorage.getItem('swr-edge-pan') === '1';
    } catch {
      edgeScroll = false;
    }
  }
  return edgeScroll;
}
// the options' scroll speed slider, 0 to 1; the middle is the pace panning had before the slider worked
let scrollSlider = null;
export function scrollSpeed() {
  if (scrollSlider === null) {
    let v = NaN;
    try {
      v = parseFloat(localStorage.getItem('swr-scroll-speed'));
    } catch {}
    scrollSlider = v >= 0 && v <= 1 ? v : 0.5;
  }
  return scrollSlider;
}
export function setScrollSpeed(v) {
  scrollSlider = Math.max(0, Math.min(1, +v || 0));
  try {
    localStorage.setItem('swr-scroll-speed', String(scrollSlider));
  } catch {}
}
// the options' galactic zoom speed slider, 0 to 1; the middle keeps the map's old 15% per wheel notch
let zoomSlider = null;
export function galacticZoomSpeed() {
  if (zoomSlider === null) {
    let v = NaN;
    try {
      v = parseFloat(localStorage.getItem('swr-galactic-zoom-speed'));
    } catch {}
    zoomSlider = v >= 0 && v <= 1 ? v : 0.5;
  }
  return zoomSlider;
}
export function setGalacticZoomSpeed(v) {
  zoomSlider = Math.max(0, Math.min(1, +v || 0));
  try {
    localStorage.setItem('swr-galactic-zoom-speed', String(zoomSlider));
  } catch {}
}
// the galaxy map's zoom factor per wheel notch: a third of the default step at the left end, three times it at the right
export function galacticZoomStep() {
  return Math.pow(1.15, Math.pow(3, (galacticZoomSpeed() - 0.5) * 2));
}
const SCROLL_RANGE ={ Tactical: [1000, 4000], Strategic: [80, 400] };
// the slider picks a point between the game constants' <mode>_Min_Scroll_Speed and _Max_Scroll_Speed
export function scrollRate(mode) {
  const c = db.constants,
    [dlo, dhi] = SCROLL_RANGE[mode],
    lo = c ? c.num(`${mode}_Min_Scroll_Speed`, dlo) : dlo,
    hi = c ? c.num(`${mode}_Max_Scroll_Speed`, dhi) : dhi;
  return { speed: lo + (hi - lo) * scrollSpeed(), mid: (lo + hi) / 2 };
}
// how much faster the camera pans while the fast scroll key is held
const FAST_SCROLL_FACTOR = 2.6;
export function fastScrollFactor(keys) {
  return held(keys, 'SCROLL_FAST') ? FAST_SCROLL_FACTOR : 1;
}
// the factor on a battle camera's own pan pace: 1 at the slider's middle
export function scrollScale(mode = 'Tactical') {
  const { speed, mid } = scrollRate(mode);
  return mid > 0 ? speed / mid : 1;
}

const edgeWatchers = new Set();
export const onEdgePan = f => edgeWatchers.add(f);
// options set in another frame (the multiplayer galaxy and its battles run in frames)
if (typeof addEventListener === 'function')
  addEventListener('storage', e => {
    if (e.key === 'swr-scroll-speed') scrollSlider = null;
    if (e.key === 'swr-galactic-zoom-speed') zoomSlider = null;
    if (e.key !== 'swr-edge-pan') return;
    edgeScroll = null;
    for (const f of edgeWatchers) f(edgePan());
  });
export function setEdgePan(on) {
  edgeScroll = !!on;
  try {
    localStorage.setItem('swr-edge-pan', on ? '1' : '0');
  } catch {}
  for (const f of edgeWatchers) f(edgeScroll);
}
