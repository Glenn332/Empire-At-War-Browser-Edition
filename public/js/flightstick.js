// Flight sticks, throttles and pedals (HOTAS) for the craft of space Battlefront. The browser gives each device its own
// axes and buttons in no fixed order, so every control can be assigned; until then a guess from the usual layout is used:
// axis 0 roll, axis 1 pitch, axis 5 twist, axis 6 the throttle lever of a stick, axis 2 that of a separate throttle.
import { ownText } from './ownlabels.js';
const STORE = 'swr-flight-sticks';
const AWAKE = 0.12; // how far an axis goes from where it lay before the stick counts as in use
const PUSHED = 0.55; // how far an axis goes while the player assigns it
const DEAD = 0.05;
const HAT_REST = 1.05; // a hat reported as an axis lies outside -1 to 1 when it is let go
const HAT_AXIS = 9;
const STICK_WORDS = /stick|hotas|throttle|t\.?16000|t\.?flight|twcs|warthog|x-?5[256]|x-?45|saitek|vkb|virpil|vpc|gladiator|quadrant|pedal|rudder|tfrp|winwing|thrustmaster|ch products/i;
const THROTTLE_WORDS = /throttle|twcs|quadrant/i;
const PEDAL_WORDS = /pedal|rudder|tfrp/i;

export const FLIGHT_AXES = [
  ['Roll', 'Roll'],
  ['Pitch', 'Pitch'],
  ['Yaw', 'Yaw'],
  ['Throttle', 'Throttle']
];

const isPedals = device => PEDAL_WORDS.test(device.id),
  isThrottle = device => !isPedals(device) && THROTTLE_WORDS.test(device.id);

export function isFlightDevice(device) {
  return device.mapping !== 'standard' && STICK_WORDS.test(device.id);
}

function connectedDevices() {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
  return [...navigator.getGamepads()].filter(device => device && device.connected && device.mapping !== 'standard');
}

export const flightDevices = () => connectedDevices().filter(isFlightDevice);

// Two devices of one kind have the same id; the number tells them apart.
function deviceNames(devices) {
  const counts = new Map(),
    names = new Map();
  for (const device of devices) {
    const count = (counts.get(device.id) || 0) + 1;
    counts.set(device.id, count);
    names.set(count > 1 ? `${device.id} #${count}` : device.id, device);
  }
  return names;
}

export function usualLayout(names) {
  const layout = { axes: {}, buttons: {} },
    all = [...names],
    stick = all.find(([, device]) => !isThrottle(device) && !isPedals(device)),
    throttle = all.find(([, device]) => isThrottle(device)),
    pedals = all.find(([, device]) => isPedals(device));
  const setAxis = (action, found, index, isInverted = false) => {
    if (found && found[1].axes.length > index) layout.axes[action] = { device: found[0], index, isInverted };
  };
  const setButton = (action, found, index) => {
    if (found && found[1].buttons.length > index) layout.buttons[action] = { device: found[0], index };
  };
  setAxis('Roll', stick, 0);
  setAxis('Pitch', stick, 1);
  setAxis('Yaw', stick, 5);
  setAxis('Yaw', pedals, 5);
  setAxis('Throttle', stick, 6);
  setAxis('Throttle', throttle, 2);
  ['Fire', 'Second_Weapon', 'Target_Ahead', 'Next_Enemy', 'Boost', 'Countermeasures', 'Next_Hardpoint', 'Change_View'].forEach((action, index) => setButton(action, stick, index));
  ['Boost', 'Countermeasures', 'Drift', 'Target_Attacker', 'Wing_Switch'].forEach((action, index) => setButton(action, throttle, index));
  if (stick && stick[1].axes.length > HAT_AXIS)
    ['Power_Weapons', 'Power_Shields', 'Power_Balance', 'Power_Engines'].forEach((action, quarter) => {
      layout.buttons[action] = { device: stick[0], hat: HAT_AXIS, quarter };
    });
  return layout;
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
    return saved && saved.axes && saved.buttons ? saved : null;
  } catch {
    return null;
  }
}

let assigned = load();
if (typeof addEventListener === 'function')
  addEventListener('storage', event => {
    if (event.key === STORE) assigned = load();
  });

export const flightLayout = () => assigned || usualLayout(deviceNames(flightDevices()));

function save(layout) {
  assigned = layout;
  try {
    if (layout) localStorage.setItem(STORE, JSON.stringify(layout));
    else localStorage.removeItem(STORE);
  } catch {}
}

export const resetFlightLayout = () => save(null);

const sameControl = (a, b) => a && b && a.device === b.device && a.index === b.index && a.hat === b.hat && a.quarter === b.quarter;

// kind: 'axes' or 'buttons'. A control does one thing: what it did before is cleared.
export function assignControl(kind, action, control) {
  const layout = structuredClone(flightLayout());
  for (const [other, own] of Object.entries(layout[kind])) if (sameControl(own, control)) delete layout[kind][other];
  if (control) layout[kind][action] = control;
  else delete layout[kind][action];
  save(layout);
}

export function invertAxis(action) {
  const layout = structuredClone(flightLayout()),
    axis = layout.axes[action];
  if (!axis) return;
  axis.isInverted = !axis.isInverted;
  save(layout);
}

const QUARTERS = ['hat up', 'hat right', 'hat down', 'hat left'];
const readable = name => name.replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '').replace(/\s*\((?:Vendor|STANDARD)[^)]*\)?/i, '').trim();

// The connected devices as the player reads them; their order gives the numbers controlName uses.
export const flightDeviceNames = () => [...deviceNames(flightDevices()).keys()].map(readable);

function partName(control) {
  if (control.hat !== undefined) return ownText(QUARTERS[control.quarter]);
  return ownText('isInverted' in control ? 'axis {number}' : 'button {number}', { number: control.index + 1 });
}

// isShort: the number of the device in place of its name.
export function controlName(control, isShort = false) {
  if (!control) return ownText('Not set');
  const device = readable(control.device),
    number = flightDeviceNames().indexOf(device) + 1;
  return `${isShort && number ? number : device}: ${partName(control)}`;
}

// The quarter a hat points at, 0 up to 3 left, or -1. As an axis it goes from -1 (up) clockwise in eighths to 1.
export function hatQuarter(value) {
  if (!Number.isFinite(value) || Math.abs(value) > HAT_REST) return -1;
  return Math.round((value + 1) / (2 / 7) / 2) % 4;
}

const isButtonDown = button => !!button && (button.pressed || button.value > 0.5);

// Watches every device until the player moves an axis or presses a button; the returned function stops it.
export function listenForControl(kind, found) {
  const rest = new Map();
  let request = 0;
  const look = () => {
    request = requestAnimationFrame(look);
    for (const [name, device] of deviceNames(connectedDevices())) {
      const known = rest.get(name);
      if (!known) {
        rest.set(name, { axes: [...device.axes], buttons: device.buttons.map(isButtonDown) });
        continue;
      }
      const control = kind === 'axes' ? movedAxis(name, device, known) : pressedButton(name, device, known);
      if (!control) continue;
      cancelAnimationFrame(request);
      found(control);
      return;
    }
  };
  request = requestAnimationFrame(look);
  return () => cancelAnimationFrame(request);
}

function movedAxis(name, device, rest) {
  const index = device.axes.findIndex((value, axis) => Math.abs(value) <= 1.001 && Math.abs(value - (rest.axes[axis] ?? 0)) > PUSHED && Math.abs(rest.axes[axis] ?? 0) <= 1.001);
  return index < 0 ? null : { device: name, index, isInverted: false };
}

function pressedButton(name, device, rest) {
  const index = device.buttons.findIndex((button, each) => isButtonDown(button) && !rest.buttons[each]);
  if (index >= 0) return { device: name, index };
  const quarter = device.axes.length > HAT_AXIS && Math.abs(rest.axes[HAT_AXIS]) > HAT_REST ? hatQuarter(device.axes[HAT_AXIS]) : -1;
  return quarter < 0 ? null : { device: name, hat: HAT_AXIS, quarter };
}

const bend = value => (Math.abs(value) < DEAD ? 0 : (Math.sign(value) * (Math.abs(value) - DEAD)) / (1 - DEAD));

// What the assigned controls say each frame.
export class FlightStick {
  constructor() {
    this.isActive = false;
    this.roll = this.pitch = this.yaw = 0;
    this.throttle = null; // 0 to 1, or null until the lever has moved
    this.down = new Set();
    this.pressed = [];
    this.released = [];
    this.rest = new Map();
  }

  // The mouse or another controller took over.
  sleep() {
    this.isActive = false;
    this.rest.clear();
    this.roll = this.pitch = this.yaw = 0;
    this.throttle = null;
  }

  letGoOfButtons() {
    this.pressed = [];
    this.released = [...this.down];
    this.down.clear();
  }

  read(devices = connectedDevices(), layout = null) {
    if (!devices.length) {
      if (this.isActive || this.down.size) this.letGoOfButtons();
      else this.pressed = this.released = [];
      if (this.isActive) this.sleep();
      return;
    }
    const names = deviceNames(devices),
      { axes, buttons } = layout || assigned || usualLayout(deviceNames(devices.filter(isFlightDevice)));
    const valueOf = action => {
      const axis = axes[action],
        value = axis && names.get(axis.device)?.axes[axis.index];
      return Number.isFinite(value) ? Math.max(-1, Math.min(1, axis.isInverted ? -value : value)) : null;
    };
    this.roll = this.valueSince('Roll', valueOf('Roll'));
    this.pitch = this.valueSince('Pitch', valueOf('Pitch'));
    this.yaw = this.valueSince('Yaw', valueOf('Yaw'));
    this.readThrottle(valueOf('Throttle'));
    this.readButtons(names, buttons);
  }

  // An axis the driver leaves out lies still at some value; only one that has moved counts.
  hasMoved(action, value) {
    if (value === null) return false;
    if (!this.rest.has(action)) this.rest.set(action, value);
    const rest = this.rest.get(action);
    if (rest !== true && Math.abs(value - rest) > AWAKE) {
      this.rest.set(action, true);
      this.isActive = true;
    }
    return this.rest.get(action) === true;
  }

  valueSince(action, value) {
    return this.hasMoved(action, value) ? bend(value) : 0;
  }

  // A lever pushed forward gives -1.
  readThrottle(value) {
    this.throttle = this.hasMoved('Throttle', value) ? (1 - value) / 2 : null;
  }

  readButtons(names, buttons) {
    this.pressed = [];
    this.released = [];
    for (const [action, control] of Object.entries(buttons)) {
      const device = names.get(control.device),
        isDown = !!device && (control.hat !== undefined ? hatQuarter(device.axes[control.hat]) === control.quarter : isButtonDown(device.buttons[control.index]));
      if (isDown === this.down.has(action)) continue;
      if (isDown) {
        this.down.add(action);
        this.pressed.push(action);
        this.isActive = true;
      } else {
        this.down.delete(action);
        this.released.push(action);
      }
    }
  }
}
