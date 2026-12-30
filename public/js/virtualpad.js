// The controller on the screen for players on touch: two sticks and every button of a controller. It shows in battles
// and on the galaxy map while the player uses touch, and goes as soon as a controller, mouse or keyboard is used.
// Menus have none: a finger presses their buttons itself.
import { topFrame } from './platform.js';
import { inputState } from './inputmethod.js';
import { padSetting } from './padsettings.js';

const STICK_REACH = 46; // pixels from the middle to a full push, at full size
const STALE_MS = 400; // no page has asked for the controller this long
const PLACE_EVERY_MS = 500;
const MOST_RAISED = 0.45; // of the screen's height, over the command bar

const BUTTONS = [
  // [button, name, side, x, y, kind]: middle of the button from the bottom corner of its side
  [4, 'LB', 'left', 60, 262, 'shoulder'],
  [6, 'LT', 'left', 150, 262, 'shoulder'],
  [10, 'L3', 'left', 178, 40, 'small'],
  [12, '▲', 'left', 196, 176, 'cross'],
  [13, '▼', 'left', 196, 104, 'cross'],
  [14, '◀', 'left', 160, 140, 'cross'],
  [15, '▶', 'left', 232, 140, 'cross'],
  [5, 'RB', 'right', 60, 262, 'shoulder'],
  [7, 'RT', 'right', 150, 262, 'shoulder'],
  [11, 'R3', 'right', 178, 40, 'small'],
  [0, 'A', 'right', 196, 98, 'face'],
  [1, 'B', 'right', 154, 140, 'face'],
  [2, 'X', 'right', 238, 140, 'face'],
  [3, 'Y', 'right', 196, 182, 'face'],
  [8, 'View', 'left', 262, 40, 'small wide'],
  [9, 'Menu', 'right', 262, 40, 'small wide']
];
const STICKS = [
  ['left', 0],
  ['right', 2]
];
// Menus and launch screens are tapped themselves.
const PLAYED_MODES = new Set(['own', 'map', 'photo']);
const STICK_AT = { x: 78, y: 150 };

const CSS = `
.vpad { position: fixed; inset: 0; z-index: 2147482000; pointer-events: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; font: 600 13px system-ui, sans-serif; color: #dcebfa; }
.vpad[hidden] { display: none; }
.vpad-side { position: absolute; bottom: calc(var(--raise, 0px) + env(safe-area-inset-bottom)); width: 0; height: 0; scale: var(--size, 1); }
.vpad-side.left { left: env(safe-area-inset-left); }
.vpad-side.right { right: env(safe-area-inset-right); }
.vpad-key, .vpad-stick { position: absolute; display: grid; place-items: center; box-sizing: border-box; pointer-events: auto; touch-action: none; translate: -50% -50%;
  border: 1.5px solid rgba(170, 205, 235, .5); background: rgba(8, 14, 22, .38); border-radius: 50%; }
.vpad-key.face { width: 48px; height: 48px; font-size: 17px; }
.vpad-key.cross { width: 38px; height: 38px; border-radius: 9px; font-size: 13px; }
.vpad-key.shoulder { width: 78px; height: 42px; border-radius: 12px; }
.vpad-key.small { width: 38px; height: 38px; font-size: 11px; opacity: .85; }
.vpad-key.wide { width: 54px; border-radius: 19px; }
.vpad-key.down { background: rgba(110, 170, 225, .6); color: #fff; }
.vpad-stick { width: 118px; height: 118px; }
.vpad-knob { width: 54px; height: 54px; border-radius: 50%; border: 1.5px solid rgba(200, 225, 245, .7); background: rgba(130, 175, 215, .4); pointer-events: none; }
`;

const pad = {
  id: 'On-screen controller',
  index: -1,
  mapping: 'standard',
  connected: true,
  axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
  // a phone's own buzz stands in for the rumble
  vibrationActuator: {
    playEffect(kind, { duration = 100, strongMagnitude = 0, weakMagnitude = 0 } = {}) {
      if (Math.max(strongMagnitude, weakMagnitude) > 0.25) navigator.vibrate?.(Math.min(200, duration));
      return Promise.resolve('complete');
    }
  }
};

let root = null;
const sides = {};
const fingers = new Map(); // pointerId -> what to do when that finger moves or leaves

function setButton(button, element, isDown) {
  pad.buttons[button].pressed = isDown;
  pad.buttons[button].value = isDown ? 1 : 0;
  element.classList.toggle('down', isDown);
}

const isFinger = event => event.isTrusted === false || event.pointerType !== 'mouse';

function take(event, move, leave) {
  event.preventDefault();
  event.stopPropagation();
  try {
    event.currentTarget.setPointerCapture(event.pointerId);
  } catch {}
  fingers.set(event.pointerId, { move, leave });
}

function makeButton([button, name, side, x, y, kind]) {
  const element = document.createElement('div');
  element.className = `vpad-key ${kind}`;
  element.textContent = name;
  element.style.bottom = `${y}px`;
  element.style[side] = `${x}px`;
  // the corner a side is measured from is on its own side, so the middle of the button is put there
  element.style.translate = side === 'left' ? '-50% 50%' : '50% 50%';
  element.addEventListener('pointerdown', event => {
    if (!isFinger(event)) return;
    take(event, null, () => setButton(button, element, false));
    setButton(button, element, true);
  });
  sides[side].append(element);
}

function makeStick([side, axis]) {
  const stick = document.createElement('div'),
    knob = document.createElement('div');
  stick.className = 'vpad-stick';
  knob.className = 'vpad-knob';
  stick.style.bottom = `${STICK_AT.y}px`;
  stick.style[side] = `${STICK_AT.x}px`;
  stick.style.translate = side === 'left' ? '-50% 50%' : '50% 50%';
  stick.append(knob);
  const push = (x, y) => {
    pad.axes[axis] = x;
    pad.axes[axis + 1] = y;
    knob.style.translate = `${x * STICK_REACH}px ${y * STICK_REACH}px`;
  };
  stick.addEventListener('pointerdown', event => {
    if (!isFinger(event)) return;
    const box = stick.getBoundingClientRect(),
      middleX = box.left + box.width / 2,
      middleY = box.top + box.height / 2,
      reach = STICK_REACH * (box.width / stick.offsetWidth);
    const follow = moved => {
      const x = (moved.clientX - middleX) / reach,
        y = (moved.clientY - middleY) / reach,
        far = Math.max(1, Math.hypot(x, y));
      push(x / far, y / far);
    };
    take(event, follow, () => push(0, 0));
    follow(event);
  });
  sides[side].append(stick);
}

function letGoOfAll() {
  for (const finger of fingers.values()) finger.leave();
  fingers.clear();
}

function build() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  root = document.createElement('div');
  root.className = 'vpad';
  root.dataset.page = '';
  root.hidden = true;
  root.setAttribute('aria-hidden', 'true');
  for (const side of ['left', 'right']) {
    sides[side] = document.createElement('div');
    sides[side].className = `vpad-side ${side}`;
    sides[side].style.transformOrigin = `${side} bottom`;
    root.append(sides[side]);
  }
  BUTTONS.forEach(makeButton);
  STICKS.forEach(makeStick);
  document.body.append(root);
  addEventListener('pointermove', event => fingers.get(event.pointerId)?.move?.(event));
  for (const type of ['pointerup', 'pointercancel'])
    addEventListener(type, event => {
      const finger = fingers.get(event.pointerId);
      if (!finger) return;
      fingers.delete(event.pointerId);
      finger.leave();
    });
  addEventListener('blur', letGoOfAll);
}

// How far the controller goes up so that it stays clear of the command bar at the bottom of the screen.
function heightOfBar(shownDocument) {
  const isPicture = (x, y) => {
    const top = shownDocument.elementsFromPoint(x, y).find(element => !element.closest('.vpad'));
    return !top || (top.tagName === 'CANVAS' && !!top.closest('#view'));
  };
  const highest = innerHeight * MOST_RAISED;
  let raise = 0;
  for (const x of [innerWidth * 0.08, innerWidth * 0.92])
    for (let height = highest; height > raise; height -= 12)
      if (!isPicture(x, innerHeight - height)) {
        raise = height;
        break;
      }
  return raise;
}

// The page the player sees: the innermost frame that fills the screen.
function shownDocument() {
  let shown = document;
  for (;;) {
    const frame = shown.elementsFromPoint(innerWidth / 2, innerHeight / 2).find(element => element.tagName === 'IFRAME');
    if (!frame?.contentDocument) return shown;
    shown = frame.contentDocument;
  }
}

let placedAt = -Infinity;
function place(now, mode) {
  if (now - placedAt < PLACE_EVERY_MS) return;
  placedAt = now;
  const fits = Math.min(1, innerHeight / 420, innerWidth / 700);
  const raise = mode === 'map' ? heightOfBar(shownDocument()) : 0,
    room = (innerHeight - raise) / 300;
  root.style.setProperty('--raise', `${raise}px`);
  root.style.setProperty('--size', String(Math.min(room, fits * (mode === 'map' ? 0.85 : 1) * (padSetting('onScreenSize') / 100))));
}

function frame(now) {
  requestAnimationFrame(frame);
  const { wanted, method } = inputState;
  const isShown = method === 'touch' && padSetting('onScreen') && !!wanted && now - wanted.at < STALE_MS && PLAYED_MODES.has(wanted.mode);
  if (isShown && !root) build();
  if (!root) return;
  if (root.hidden === isShown) {
    root.hidden = !isShown;
    placedAt = -Infinity;
    if (!isShown) letGoOfAll();
  }
  inputState.virtual = isShown ? pad : null;
  if (isShown) place(now, wanted.mode);
}

export function startVirtualPad() {
  if (topFrame()) requestAnimationFrame(frame);
}

export const virtualPadTest = { pad, frame };
