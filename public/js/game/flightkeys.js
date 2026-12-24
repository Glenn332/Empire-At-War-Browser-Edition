// The keys and buttons of a mode's own for its pilots, from <Flight_Keys> in its XML. The battle knows its actions by the
// keys it gives them itself, so a layout only says which key stands for which of those.
import { keyName, keysOf } from './keybinds.js';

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
  Change_Craft: ['Enter', 'Change craft']
};
const BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right'];
const MODIFIER = BUTTONS.indexOf('LB');
const MOUSE_NAMES = { Mouse_Middle: 'Middle button', Wheel_Up: 'Wheel up', Wheel_Down: 'Wheel down' };
// the names of the battle's own keys that the pilot can change in the key settings
const SETTINGS = { Change_View: 'DIRECT_VIEW', Hide_HUD: 'TOGGLE_HUD', Show_Controls: 'SHOOTER_CONTROLS' };

const known = (names, name) => names.find(each => each.toLowerCase() === name.toLowerCase());
const wordsOf = text => String(text || '').trim().split(/[\s,]+/).filter(Boolean);
const flat = text => String(text || '').trim().slice(0, 60);
const nameOf = code => MOUSE_NAMES[code] || (code.startsWith('Pad_') ? code.slice(4).replace(/^LB_/, 'LB + ') : keyName(code));

export function readFlightKeys(node, warn = text => console.warn(text)) {
  if (!node) return null;
  const rows = [],
    codes = new Map();
  for (const group of node.all('Group'))
    for (const key of group.all('Key')) {
      const actions = wordsOf(key.attrs.Action).map(name => known(Object.keys(FLIGHT_ACTIONS), name) || warn(`Flight_Keys: there is no action ${name}`)).filter(Boolean),
        own = wordsOf(key.attrs.Code).map(code => known(Object.keys(MOUSE_NAMES), code) || known(BUTTONS.flatMap(button => ['Pad_' + button, 'Pad_LB_' + button]), code) || code);
      // several keys for one action, or each key its own
      own.forEach((code, index) => actions.length && codes.set(code, actions[Math.min(index, actions.length - 1)]));
      const text = flat(key.attrs.Text) || actions.map(name => FLIGHT_ACTIONS[name][1]).join(' / ');
      if (text) rows.push({ group: flat(group.attrs.Name), key: flat(key.attrs.Label) || own.map(nameOf).join(' / '), text, action: actions[0] });
    }
  return codes.size ? new FlightKeys(rows, codes) : null;
}

export class FlightKeys {
  constructor(rows, codes) {
    this.rows = rows;
    this.codes = codes;
    this.hasPad = [...codes.keys()].some(code => code.startsWith('Pad_'));
    // the action each button began, so letting LB go first does not leave it held
    this.pressed = new Map();
  }

  // The battle's own key for what this key does here; undefined when the layout has nothing for it.
  of(code) {
    const action = this.codes.get(code);
    return action && FLIGHT_ACTIONS[action][0];
  }

  keyOf(action) {
    const name = known(Object.keys(FLIGHT_ACTIONS), String(action)),
      code = name && [...this.codes].find(([, own]) => own === name)?.[0];
    return code && nameOf(code);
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

// The key of an action when the mode has no layout of its own.
export function standardKeyOf(action) {
  const name = known(Object.keys(FLIGHT_ACTIONS), String(action));
  if (!name) return undefined;
  if (SETTINGS[name]) return keyName((keysOf(SETTINGS[name]) || [])[0] || '') || undefined;
  const [code] = FLIGHT_ACTIONS[name];
  return code === name ? undefined : keyName(code);
}
