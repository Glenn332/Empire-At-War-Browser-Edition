// The keys and buttons of a mode's own for its pilots, from <Flight_Keys> in its XML. The battle knows its actions by the
// keys it gives them itself, so a layout only says which key stands for which of those.
import { ownText } from '../ownlabels.js';
import { MAX_KEYS, keyName, keysOf } from './keybinds.js';

// Every action as [the battle's own key or a name of its own, what the controls say]. A key that is held works until it
// is let go.
export const FLIGHT_ACTIONS = {
  Throttle_Up: ['KeyW', 'Throttle up'],
  Throttle_Down: ['KeyS', 'Throttle down'],
  Fine_Throttle_Up: ['Fine_Throttle_Up', 'Throttle up a little'],
  Fine_Throttle_Down: ['Fine_Throttle_Down', 'Throttle down a little'],
  Throttle_Step: ['Throttle_Step', 'Next throttle step'],
  Roll_Left: ['KeyA', 'Roll left'],
  Roll_Right: ['KeyD', 'Roll right'],
  Yaw_Left: ['KeyQ', 'Yaw left'],
  Yaw_Right: ['Yaw_Right', 'Yaw right'],
  Level: ['Level', 'Level the craft'],
  Invert_Pitch: ['Invert_Pitch', 'Invert pitch'],
  Boost: ['ShiftLeft', 'Boost'],
  Drift: ['Space', 'Drift'],
  Fire: ['Fire', 'Fire guns'],
  Second_Weapon: ['Second_Weapon', 'Second weapon'],
  Switch_Guns: ['KeyZ', 'Switch guns'],
  Switch_Launcher: ['KeyN', 'Switch launcher'],
  Countermeasures: ['KeyX', 'Countermeasures'],
  Target_Ahead: ['KeyT', 'Target at the reticle'],
  Next_Enemy: ['Tab', 'Next enemy'],
  Nearest_Enemy: ['Nearest_Enemy', 'Nearest enemy'],
  Target_Attacker: ['KeyR', 'Your attacker'],
  Next_Hardpoint: ['KeyV', 'Next hardpoint'],
  Focus: ['KeyF', 'Look at the target'],
  Look_Around: ['KeyC', 'Look around'],
  Look_Behind: ['Look_Behind', 'Look behind'],
  Change_View: ['Change_View', 'Change the view'],
  // held, with the key of one of the <Pilot_Views> (pilotviews.js)
  Pick_View: ['Pick_View', 'Choose a camera'],
  Hide_HUD: ['Hide_HUD', 'Hide or show the HUD'],
  Show_Controls: ['Show_Controls', 'Controls'],
  Scoreboard: ['Scoreboard', 'Scoreboard'],
  Wing_Switch: ['KeyG', 'Wingmen: cover me or attack'],
  Wing_Attack: ['Wing_Attack', 'Wingmen: attack my target'],
  Wing_Cover: ['Wing_Cover', 'Wingmen: cover me'],
  Wing_Form_Up: ['Wing_Form_Up', 'Wingmen: form up'],
  Wing_Formation: ['Wing_Formation', 'Wingmen: next formation'],
  Wing_Spacing: ['Wing_Spacing', 'Wingmen: next spacing'],
  Ability_1: ['Digit1', 'First ability'],
  Ability_2: ['Digit2', 'Second ability'],
  Ability_3: ['Digit3', 'Third ability'],
  Ability_4: ['Digit4', 'Fourth ability'],
  S_Foils: ['S_Foils', 'S-foils'],
  Hero_Ability: ['Hero_Ability', 'Hero ability'],
  Power_Engines: ['ArrowLeft', 'Power to the engines'],
  Power_Weapons: ['ArrowUp', 'Power to the weapons'],
  Power_Shields: ['ArrowRight', 'Power to the shields'],
  Power_Balance: ['ArrowDown', 'Balance the power'],
  Chat: ['Chat', 'Chat with the other players'],
  Land: ['Land', 'Land on a free pad'],
  Change_Craft: ['Enter', 'Change craft'],
  // what these do the battle script says (On_Flight_Key, see ownkeys.js)
  Own_1: ['Own_1', 'Own key 1'],
  Own_2: ['Own_2', 'Own key 2'],
  Own_3: ['Own_3', 'Own key 3'],
  Own_4: ['Own_4', 'Own key 4']
};
export const OWN_ACTIONS = Object.keys(FLIGHT_ACTIONS).filter(name => name.startsWith('Own_'));
const LONGEST_HOLD = 5; // seconds
const BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right'];
const MODIFIER = BUTTONS.indexOf('LB');
// the buttons of the two controllers of a VR headset; the right grip steers and the right stick pressed centres the view.
// With the left grip held the right stick is four buttons more
const HAND_BUTTONS = { A: 'A', B: 'B', X: 'X', Y: 'Y', Left_Trigger: 'Left trigger', Right_Trigger: 'Right trigger', Left_Grip: 'Left grip', Left_Stick: 'Left stick' };
const HAND_STICK = { Stick_Up: 'Right stick up', Stick_Down: 'Right stick down', Stick_Left: 'Right stick left', Stick_Right: 'Right stick right' };
const HAND_NAMES = { ...HAND_BUTTONS, ...HAND_STICK };
const HAND_CODES = Object.keys(HAND_BUTTONS).flatMap(button => (button === 'Left_Grip' ? ['VR_Left_Grip'] : ['VR_' + button, 'VR_Grip_' + button])).concat(
  Object.keys(HAND_STICK).map(way => 'VR_Grip_' + way)
);
const MOUSE_NAMES = { Mouse_Middle: 'Middle button', Wheel_Up: 'Wheel up', Wheel_Down: 'Wheel down' };
// the names of the battle's own keys that the pilot can change in the key settings
const SETTINGS = { Change_View: 'DIRECT_VIEW', Hide_HUD: 'TOGGLE_HUD', Show_Controls: 'SHOOTER_CONTROLS' };

const known = (names, name) => names.find(each => each.toLowerCase() === name.toLowerCase());
const wordsOf = text => String(text || '').trim().split(/[\s,]+/).filter(Boolean);
const flat = text => String(text || '').trim().slice(0, 60);
const isHand = code => code.startsWith('VR_');
const handName = code => {
  const [, grip, button] = code.match(/^VR_(Grip_)?(.*)$/),
    name = ownText(HAND_NAMES[button]);
  return grip ? ownText('Left grip + {button}', { button: name }) : name;
};
const nameOf = code => MOUSE_NAMES[code] || (isHand(code) ? handName(code) : '') || (code.startsWith('Pad_') ? code.slice(4).replace(/^LB_/, 'LB + ') : keyName(code));

// What players made of the layouts they may change, by the layout's name and then by action.
const STORE = 'swr-flight-keys';
function stored() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
}
const isPad = code => code.startsWith('Pad_');
// those a player cannot change in the keyboard settings
const isFixed = code => isPad(code) || isHand(code);

export function readFlightKeys(node, warn = text => console.warn(text)) {
  if (!node) return null;
  const lines = [];
  for (const group of node.all('Group'))
    for (const key of group.all('Key')) {
      // (a line without codes, such as what a stick does, is of the headset when its group says so)
      const inHeadset = /^(yes|true|1)$/i.test(group.attrs.Headset || '');
      const actions = wordsOf(key.attrs.Action).map(name => known(Object.keys(FLIGHT_ACTIONS), name) || warn(`Flight_Keys: there is no action ${name}`)).filter(Boolean),
        own = wordsOf(key.attrs.Code).map(code => known(Object.keys(MOUSE_NAMES), code) || known(BUTTONS.flatMap(button => ['Pad_' + button, 'Pad_LB_' + button]), code) || known(HAND_CODES, code) || code);
      lines.push({
        group: flat(group.attrs.Name),
        label: flat(key.attrs.Label),
        text: flat(key.attrs.Text) || actions.map(name => FLIGHT_ACTIONS[name][1]).join(' / '),
        actions,
        inHeadset,
        // how long a key of its own is held until it counts
        hold: Math.min(LONGEST_HOLD, Math.max(0, parseFloat(key.attrs.Hold) || 0)),
        // several keys for one action, or each key its own
        codes: actions.length
          ? own.map((code, index) => [code, actions[Math.min(index, actions.length - 1)]])
          : own.map(code => [code, null])
      });
    }
  return lines.some(line => line.actions.length && line.codes.length) ? new FlightKeys(lines, flat(node.attrs.Change_As)) : null;
}

export class FlightKeys {
  // `changeAs`: the name players change its keys under in the keyboard settings, or nothing when they may not.
  constructor(lines, changeAs = '') {
    this.lines = lines;
    this.changeAs = changeAs;
    this.holds = new Map(lines.flatMap(({ actions, hold }) => actions.map(action => [action, hold])));
    this.arrange(changeAs ? stored()[changeAs] : null);
    this.hasPad = lines.some(line => line.codes.some(([code, action]) => action && isPad(code)));
    this.hasHands = lines.some(line => line.codes.some(([code, action]) => action && isHand(code)));
    this.hasHandStick = [...this.codes.keys()].some(code => code.startsWith('VR_Grip_Stick_'));
    // the action each button began, so letting LB go first does not leave it held
    this.pressed = new Map();
    this.handled = new Map();
  }

  // The layout with the player's own keys in it, `changes` by action.
  arrange(changes) {
    const changeable = new Set(this.changeable().map(({ action }) => action));
    this.changes = Object.fromEntries(
      Object.entries(changes || {})
        .filter(([action, codes]) => changeable.has(action) && Array.isArray(codes))
        .map(([action, codes]) => [action, codes.filter(code => typeof code === 'string' && code && !isFixed(code)).slice(0, MAX_KEYS)])
    );
    const isChanged = action => Object.hasOwn(this.changes, action);
    this.codes = new Map();
    for (const { codes } of this.lines)
      for (const [code, action] of codes) if (action && (isFixed(code) || !isChanged(action))) this.codes.set(code, action);
    for (const [action, codes] of Object.entries(this.changes)) for (const code of codes) this.codes.set(code, action);
    const rows = this.lines
      .filter(line => line.text)
      .map(({ group, label, text, actions, codes, inHeadset }) => {
        const names = codes.map(([code]) => nameOf(code)),
          own = !codes.some(([code]) => isFixed(code)) && actions.some(isChanged);
        return {
          group,
          key: own ? actions.map(action => this.namesOf(action)).join(' / ') : label || names.join(' / '),
          text,
          action: actions[0],
          isOfHands: codes.some(([code]) => isHand(code)) || inHeadset
        };
      });
    // the controls list has those of a VR headset in one, and the others without
    this.rows = rows.filter(row => !row.isOfHands);
    this.handRows = rows.filter(row => row.isOfHands);
  }

  // The actions a player may give other keys, with those the mode gives them.
  changeable() {
    const found = new Map();
    for (const { actions, codes, text, label } of this.lines) {
      if (codes.some(([code]) => isFixed(code))) continue;
      for (const action of actions) {
        const known = found.get(action) || {
          action,
          keys: [],
          text: actions.length === 1 && text ? text : FLIGHT_ACTIONS[action][1],
          label: codes.length ? '' : label
        };
        known.keys.push(...codes.filter(([, own]) => own === action).map(([code]) => code));
        found.set(action, known);
      }
    }
    return [...found.values()];
  }

  keysOf(action) {
    return this.changes[action] || this.changeable().find(entry => entry.action === action)?.keys || [];
  }

  namesOf(action) {
    return this.keysOf(action).map(nameOf).join(', ') || keyName(null);
  }

  // The battle's own key for what this key does here; undefined when the layout has nothing for it.
  of(code) {
    const action = this.codes.get(code);
    return action && FLIGHT_ACTIONS[action][0];
  }

  // inHands: of the controllers of a VR headset, where the layout has one.
  keyOf(action, inHands = false) {
    const name = known(Object.keys(FLIGHT_ACTIONS), String(action)),
      codes = name ? [...this.codes].filter(([, own]) => own === name).map(([key]) => key) : [],
      code = (inHands && codes.find(isHand)) || codes.find(key => !isHand(key));
    return code && nameOf(code);
  }

  // The same for the controllers of a VR headset: `held` has the names of the buttons that are down.
  hands(held, press, release) {
    for (const button of Object.keys(HAND_NAMES)) {
      if (held.has(button) === this.handled.has(button)) continue;
      if (held.has(button)) {
        const code = (held.has('Left_Grip') && button !== 'Left_Grip' && this.of('VR_Grip_' + button)) || this.of('VR_' + button);
        this.handled.set(button, code);
        if (code) press(code);
      } else {
        const code = this.handled.get(button);
        this.handled.delete(button);
        if (code) release(code);
      }
    }
  }

  // Calls press and release for the buttons of a controller; held are those down now and was those before.
  pad(held, was, press, release) {
    for (let index = 0; index < BUTTONS.length; index++) {
      if (held[index] && !was[index]) {
        const code = (held[MODIFIER] && index !== MODIFIER && this.of('Pad_LB_' + BUTTONS[index])) || this.of('Pad_' + BUTTONS[index]);
        if (!code) continue;
        this.pressed.set(index, code);
        press(code);
      } else if (!held[index] && this.pressed.has(index)) {
        release(this.pressed.get(index));
        this.pressed.delete(index);
      }
    }
  }
}

// What players may change in the layouts of these modes: for each name its actions, with the keys the first mode that has
// them gives them (`keys`) and those the player has now (`now`). Modes with the same name share their keys.
export function changeableLayouts(modes) {
  const found = new Map();
  for (const { flightKeys } of modes) {
    if (!flightKeys?.changeAs) continue;
    if (!found.has(flightKeys.changeAs)) found.set(flightKeys.changeAs, new Map());
    const actions = found.get(flightKeys.changeAs);
    for (const entry of flightKeys.changeable())
      if (!actions.has(entry.action)) actions.set(entry.action, { ...entry, now: flightKeys.keysOf(entry.action).slice() });
  }
  return [...found].map(([changeAs, actions]) => ({ changeAs, actions: [...actions.values()] }));
}

// Keeps what the player chose for the layouts of one name, by action, and has them all use it at once.
export function changeFlightKeys(modes, name, keys) {
  const layout = changeableLayouts(modes).find(({ changeAs }) => changeAs === name);
  if (!layout) return;
  const changes = Object.fromEntries(
    layout.actions
      .filter(({ action, keys: own }) => keys[action] && keys[action].join() !== own.join())
      .map(({ action }) => [action, keys[action].slice()])
  );
  const saved = stored();
  if (Object.keys(changes).length) saved[name] = changes;
  else delete saved[name];
  try {
    if (Object.keys(saved).length) localStorage.setItem(STORE, JSON.stringify(saved));
    else localStorage.removeItem(STORE);
  } catch {}
  for (const { flightKeys } of modes) if (flightKeys?.changeAs === name) flightKeys.arrange(changes);
}

export const flightKeyName = nameOf;

// The key of an action when the mode has no layout of its own.
export function standardKeyOf(action) {
  const name = known(Object.keys(FLIGHT_ACTIONS), String(action));
  if (!name) return undefined;
  if (SETTINGS[name]) return keyName((keysOf(SETTINGS[name]) || [])[0] || '') || undefined;
  const [code] = FLIGHT_ACTIONS[name];
  return code === name ? undefined : keyName(code);
}
