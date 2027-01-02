// Controllers in the whole game. In menus, on the galaxy map and in battles seen from above, the left stick moves the
// pointer and the buttons are the mouse buttons and the keys of the commands. Battlefront reads the controller itself
// through padview.js. The controller drawn on the screen for touch goes the same way. All of it knows only the usual
// buttons: the player's own layout is applied where the controller is read (see padlayouts.js).
import trap, { drivePointer, drivenEvent } from './pointertrap.js';
import touch from './touch.js';
import { inputState, setInputMethod, sharePointerPlace, shareWantedMode, watchInputMethod } from './inputmethod.js';
import { padSetting } from './padsettings.js';
import { connectPadView, padScreen, padView as view } from './padview.js';
import { BUTTON, BUTTON_COUNT, givePadButton, isPadButtonAwaited, padLayout } from './padlayouts.js';
import { keysOf, scrollScale } from './game/keybinds.js';
import { fastForwardToggle } from './game/galacticspeed.js';
import { isFlightDevice } from './flightstick.js';
import { photoMode } from './game/photomode.js';
import { startVirtualPad } from './virtualpad.js';
import { closePadKeyboard, openPadKeyboard, padKeyboardOpen } from './padkeyboard.js';

const TRIGGER = 0.35; // how far a trigger goes before it counts as pressed
const AWAKE = 0.3; // how far a stick goes before the controller counts as in use
const POINTER_SPEED = 1.15; // screen heights a second at a full push
const PAN_SPEED = 1; // screen heights a second
const TURN_SPEED = 1.6; // radians a second
const LOOK_SPEED = 620; // mouse pixels a second for the unit cameras
const ZOOM_EVERY = 0.07; // seconds between wheel notches at a full pull
const SCROLL_EVERY = 0.11;
const LONG_PRESS_MS = 450;
const TAP_MS = 90; // how long a short press of Menu stays down for Battlefront, which may draw fewer frames
const DOUBLE_PRESS_MS = 350;
const DOUBLE_PRESS_REACH = 24;
const EDGE = 2; // pixels from the edge of the screen where the pointer pushes the camera
const KEY_PUSH = 0.5; // how far a stick goes before it holds down a key

const BATTLE_KEYS = {
  [BUTTON.X]: 'ATTACK_MOVE',
  [BUTTON.Y]: 'ABILITY_1',
  [BUTTON.RB]: 'SELECT_ALL',
  [BUTTON.VIEW]: 'REINFORCE',
  [BUTTON.L3]: 'CAMERA_HOME',
  [BUTTON.R3]: 'DIRECT_CONTROL',
  [BUTTON.UP]: 'GROUP_1',
  [BUTTON.RIGHT]: 'GROUP_2',
  [BUTTON.DOWN]: 'GROUP_3',
  [BUTTON.LEFT]: 'GROUP_4'
};
const BATTLE_KEYS_WITH_LB = {
  [BUTTON.X]: 'STOP',
  [BUTTON.Y]: 'GUARD',
  [BUTTON.RB]: 'SELECT_LIKE',
  [BUTTON.VIEW]: 'TOGGLE_HUD',
  [BUTTON.MENU]: 'PAUSE',
  [BUTTON.L3]: 'BATTLE_CAM',
  [BUTTON.R3]: 'DIRECT_VIEW'
};
const GALAXY_KEYS = {
  [BUTTON.X]: 'PAUSE',
  [BUTTON.Y]: 'MISSION_HOLOCRON',
  [BUTTON.VIEW]: 'TACTICAL_OVERVIEW',
  [BUTTON.L3]: 'CAMERA_HOME',
  [BUTTON.RIGHT]: 'NEXT_PLANET',
  [BUTTON.LEFT]: 'PREV_PLANET'
};
const GROUP_BUTTONS = [BUTTON.UP, BUTTON.RIGHT, BUTTON.DOWN, BUTTON.LEFT];

const CLICKABLE =
  'button, a[href], input, select, summary, textarea, [role=button], [tabindex="0"], .dlg-btn, .dlg-check, .dlg-radio, .dlg-edit, .dlg-row, .dlg-native-row, .dlg-combo, .dlg-opt, .dlg-slider';
const DIRECTIONS = [
  [BUTTON.UP, 0, -1],
  [BUTTON.DOWN, 0, 1],
  [BUTTON.LEFT, -1, 0],
  [BUTTON.RIGHT, 1, 0]
];

const clampUnit = value => Math.max(-1, Math.min(1, value));

const state = {
  held: new Array(BUTTON_COUNT).fill(false),
  taken: new Set(), // buttons Battlefront does not see until they are let go
  keys: new Set(), // keys the controller holds down
  mouseButton: -1,
  lastPress: { at: 0, x: 0, y: 0, count: 0 },
  wheelWait: 0,
  menuAt: 0,
  menuTapUntil: 0,
  pointsInDeploy: false,
  pad: null,
  steppedAt: -1,
  layout: padLayout(null),
  mode: 'pointer'
};

// ---- which controller, and whether this page is the one the player sees ----

const looksLikePad = device => /pad|controller|joy-?con|dual|xbox|playstation/i.test(device.id);

function connectedPads() {
  return navigator.getGamepads ? [...navigator.getGamepads()].filter(device => device && device.connected) : [];
}

const isPushed = device => device.buttons.some(button => button.pressed || button.value > TRIGGER) || device.axes.slice(0, 4).some(value => Math.abs(value) > AWAKE);

let current = null;
function physicalPad() {
  const pads = connectedPads().filter(device => device.mapping === 'standard' || (looksLikePad(device) && !isFlightDevice(device)));
  const pushed = pads.find(device => device.index !== current && isPushed(device));
  const kept = pads.find(device => device.index === current);
  // with two controllers connected the one in use is the one the player touches
  const chosen = pushed && !(kept && isPushed(kept)) ? pushed : kept || pads[0] || null;
  current = chosen ? chosen.index : null;
  return chosen;
}

function activePad() {
  // (with a headset on, the hands and the gamepad are one: see game/headsetcontrollers.js)
  const inHeadset = isInHeadset() && window.game.headset.hands.pad;
  if (inHeadset) return inHeadset;
  const physical = physicalPad();
  if (physical && isPushed(physical)) setInputMethod('pad');
  if (inputState.method === 'touch') return inputState.virtual;
  return physical;
}

// The gamepad of a player in a VR headset, with their own layout and dead zone; null without one.
export function gamepadInHeadset() {
  const pad = physicalPad();
  if (!pad) return null;
  const isInUse = isPushed(pad),
    { game } = window,
    shooter = game.shooter || game.spaceShooter,
    layout = layoutNow(game, shooter?.padMode?.() === 'own' ? 'own' : 'menu');
  if (isInUse) setInputMethod('pad');
  return {
    isInUse,
    axes: readAxes(pad),
    held: layout.map(button => isPressed(pad, button)),
    pulls: layout.map(button => pad.buttons[button]?.value || 0),
    motor: padSetting('vibration') ? pad.vibrationActuator : null
  };
}

function isFrameShown() {
  if (globalThis.orbitalHidden) return false;
  for (let page = window; page !== page.parent; page = page.parent) {
    try {
      const frame = page.frameElement;
      if (!frame) return true;
      if (!frame.getClientRects().length || page.parent.getComputedStyle(frame).visibility === 'hidden') return false;
      if (page.parent.document.elementFromPoint(trap.x, trap.y) !== frame) return false;
    } catch {
      return true;
    }
  }
  return true;
}

function isPageInFront() {
  if (document.visibilityState !== 'visible' || !isFrameShown()) return false;
  // (asking what lies at a point makes the browser lay out the page, so it is only asked when there is a frame)
  return !document.getElementsByTagName('iframe').length || document.elementFromPoint(trap.x, trap.y)?.tagName !== 'IFRAME';
}

// The battle is seen in a VR headset (game/headsetbattle.js), which then has the controller read before its frames.
const isInHeadset = () => !!window.game?.headset?.isOn;

// ---- what the controller does now ----

const isShown = element => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';

function dialogOpen(game) {
  if (game.menus?.open) return true;
  for (const veil of document.getElementsByClassName('dlg-veil')) if (isShown(veil)) return true;
  return false;
}

// 'own': Battlefront reads the controller itself. 'deploy': so does its launch screen, but the right stick moves the
// pointer. 'map': the galaxy or a battle from above. 'photo': photo mode. 'screen': a screen that has the controller to
// itself. 'menu': everything else.
function modeNow(game) {
  if (isInHeadset()) return 'own'; // (menus and the pointer are on a screen the player does not see)
  if (padKeyboardOpen()) return 'menu';
  if (photoMode.isOn) return photoMode.isClean ? 'photo-clean' : 'photo';
  if (padScreen.shown?.isInFront) return 'screen';
  if (!game?.setup || game.setup.attract || dialogOpen(game)) return 'menu';
  if (document.querySelector('#loading:not(.hidden), #splash:not(.hidden)')) return 'menu';
  const shooter = game.shooter || game.spaceShooter;
  if (shooter) return shooter.padMode?.() || 'map';
  return 'map';
}

// The player's own buttons for what the controller does now.
function layoutNow(game, mode) {
  if (mode === 'map') return padLayout(game.orbitBy ? 'galaxy' : 'battle');
  return padLayout(mode === 'own' ? (game.shooter || game.spaceShooter)?.padLayoutId?.() : null);
}

// ---- keys ----

const parts = combo => combo.split('+');
function sendKey(type, combo) {
  const names = parts(combo),
    code = names.pop();
  const event = new KeyboardEvent(type, {
    code,
    key: code === 'Escape' ? 'Escape' : code === 'Enter' ? 'Enter' : code.replace(/^(Key|Digit)/, ''),
    ctrlKey: names.includes('Ctrl'),
    shiftKey: names.includes('Shift'),
    altKey: names.includes('Alt'),
    bubbles: true,
    cancelable: true,
    composed: true
  });
  (document.activeElement || document.body).dispatchEvent(event);
}

function tapKey(combo) {
  sendKey('keydown', combo);
  sendKey('keyup', combo);
}

function tapCommand(id) {
  const [combo] = keysOf(id);
  if (combo) tapKey(combo);
}

function holdCommand(id, isHeld) {
  const [combo] = keysOf(id);
  if (!combo || state.keys.has(combo) === isHeld) return;
  if (isHeld) state.keys.add(combo);
  else state.keys.delete(combo);
  sendKey(isHeld ? 'keydown' : 'keyup', combo);
}

const STEERING = ['SCROLL_UP', 'SCROLL_DOWN', 'SCROLL_LEFT', 'SCROLL_RIGHT', 'TILT_UP', 'TILT_DOWN'];
function letGoOfKeys() {
  if (state.keys.size) for (const id of STEERING) holdCommand(id, false);
}

function assignGroup(id) {
  const [combo] = keysOf(id);
  if (combo) tapKey('Ctrl+' + parts(combo).pop());
}

// ---- the pointer ----

const mouseBits = button => (button === 0 ? 1 : button === 2 ? 2 : 0);
const heldModifiers = held => ({ shiftKey: held[BUTTON.LB] });

function movePointer(x, y, real, held) {
  if (!x && !y) return false;
  drivePointer(true);
  const speed = POINTER_SPEED * innerHeight * (padSetting('pointerSpeed') / 100) * real;
  // a small push moves the pointer finely
  const push = Math.hypot(x, y),
    step = speed * Math.min(1, push) ** 1.4;
  const movementX = (x / push) * step,
    movementY = (y / push) * step,
    buttons = state.mouseButton < 0 ? 0 : mouseBits(state.mouseButton);
  const event = { movementX, movementY, buttons, button: -1, ...heldModifiers(held) };
  drivenEvent('pointermove', event);
  drivenEvent('mousemove', { ...event, button: 0 });
  sharePointerPlace(trap.x, trap.y);
  return true;
}

function putPointer(x, y) {
  drivePointer(true);
  const event = { movementX: x - trap.x, movementY: y - trap.y, button: -1 };
  drivenEvent('pointermove', event);
  drivenEvent('mousemove', { ...event, button: 0 });
  sharePointerPlace(trap.x, trap.y);
}

const elementAtPointer = () => document.elementFromPoint(trap.x, trap.y);

function pressMouse(button, held) {
  if (state.mouseButton >= 0) return;
  drivePointer(true);
  const now = performance.now(),
    last = state.lastPress,
    isRepeat = last.button === button && now - last.at < DOUBLE_PRESS_MS && Math.hypot(trap.x - last.x, trap.y - last.y) < DOUBLE_PRESS_REACH;
  state.lastPress = { button, at: now, x: trap.x, y: trap.y, count: isRepeat ? last.count + 1 : 1 };
  state.mouseButton = button;
  state.pressedOn = elementAtPointer();
  const event = { button, buttons: mouseBits(button), detail: state.lastPress.count, ...heldModifiers(held) };
  drivenEvent('pointerdown', event);
  drivenEvent('mousedown', event);
}

function releaseMouse(held) {
  const button = state.mouseButton;
  if (button < 0) return;
  state.mouseButton = -1;
  const event = { button, buttons: 0, detail: state.lastPress.count, ...heldModifiers(held) },
    pressedOn = state.pressedOn,
    over = elementAtPointer();
  drivenEvent('pointerup', event);
  drivenEvent('mouseup', event);
  state.pressedOn = null;
  if (button !== 0 || !pressedOn || !over || !(pressedOn === over || pressedOn.contains(over) || over.contains(pressedOn))) return;
  drivenEvent('click', event);
  if (state.lastPress.count === 2) drivenEvent('dblclick', event);
  useControl(over.closest?.('select, input, textarea') || over.closest?.('label')?.control);
}

// Controls whose own popup or keyboard a page may not open.
function useControl(control) {
  if (!control || control.disabled) return;
  if (control.matches('select')) return stepControl(control, 1, true);
  if (control.readOnly || control.matches('[type=checkbox], [type=radio], [type=range], [type=file], [type=button], [type=submit], [type=color]')) return;
  if (inputState.method === 'pad') openPadKeyboard(control);
}

function changeControl(control) {
  control.dispatchEvent(new Event('input', { bubbles: true }));
  control.dispatchEvent(new Event('change', { bubbles: true }));
}

function stepControl(control, direction, wraps = false) {
  if (control.matches('select')) {
    const count = control.options.length;
    if (!count) return;
    const next = control.selectedIndex + direction;
    control.selectedIndex = wraps ? (next + count) % count : Math.max(0, Math.min(count - 1, next));
  } else if (direction > 0) control.stepUp?.();
  else control.stepDown?.();
  changeControl(control);
}

// The buttons, boxes and rows the D-pad can go to: those on screen and not under something else.
function reachable() {
  const found = [];
  for (const element of document.querySelectorAll(CLICKABLE)) {
    if (element.disabled || element.classList.contains('disabled')) continue;
    const box = element.getBoundingClientRect();
    if (box.width < 4 || box.height < 4) continue;
    const x = box.left + box.width / 2,
      y = box.top + box.height / 2;
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
    const top = document.elementFromPoint(x, y);
    if (top && (top === element || element.contains(top) || top.contains(element))) found.push({ element, x, y, box });
  }
  return found;
}

// The place to go to from (x, y): the nearest one that way, where being off to the side counts more than being far.
export function nearestThatWay(places, x, y, directionX, directionY) {
  let best = null,
    bestCost = Infinity;
  for (const place of places) {
    const alongIt = (place.x - x) * directionX + (place.y - y) * directionY,
      acrossIt = Math.abs((place.x - x) * directionY) + Math.abs((place.y - y) * directionX);
    if (alongIt < 6) continue;
    const cost = alongIt + acrossIt * 2.5;
    if (cost < bestCost) {
      best = place;
      bestCost = cost;
    }
  }
  return best;
}

function stepFocus(directionX, directionY) {
  const under = elementAtPointer();
  if (directionX && under) {
    const control = under.closest('input[type=range], select');
    if (control) return stepControl(control, directionX);
    // a slider of the game's own dialogs has a button at each end
    const ends = under.closest('.dlg-slider')?.querySelectorAll('.dlg-sb');
    if (ends?.length) return ends[directionX < 0 ? 0 : ends.length - 1].click();
  }
  const target = nearestThatWay(reachable(), trap.x, trap.y, directionX, directionY);
  if (target) putPointer(target.x, target.y);
}

// ---- wheel ----

function turnWheel(direction, held, onMap) {
  const over = elementAtPointer();
  const event = { deltaY: direction * 100, ...heldModifiers(held) };
  const canvas = onMap && over?.tagName !== 'CANVAS' && document.querySelector('#view canvas');
  if (canvas) canvas.dispatchEvent(new WheelEvent('wheel', { ...event, clientX: trap.x, clientY: trap.y, bubbles: true, cancelable: true }));
  else {
    drivePointer(true);
    drivenEvent('wheel', event);
  }
}

// Whether a stick or trigger held this far turns the wheel one notch now.
function isNotchDue(push, real, every) {
  if (Math.abs(push) < 0.1) {
    state.wheelWait = 0;
    return false;
  }
  state.wheelWait -= real * Math.abs(push);
  if (state.wheelWait > 0) return false;
  state.wheelWait = every;
  return true;
}

function wheelStep(push, real, every, held, onMap) {
  if (isNotchDue(push, real, every)) turnWheel(Math.sign(push), held, onMap);
}

// ---- the modes ----

const pullOf = (pad, button) => pad.buttons[state.layout[button]]?.value || 0;
const triggerPull = pad => pullOf(pad, BUTTON.LT) - pullOf(pad, BUTTON.RT);

function menuStep(pad, axes, real, held, isDown, isUp) {
  movePointer(axes[0], axes[1], real, held);
  wheelStep(Math.abs(axes[3]) > 0.1 ? axes[3] : triggerPull(pad), real, SCROLL_EVERY, held, false);
  if (isDown(BUTTON.A)) pressMouse(0, held);
  if (isUp(BUTTON.A)) releaseMouse(held);
  for (const [button, directionX, directionY] of DIRECTIONS) if (isDown(button)) stepFocus(directionX, directionY);
  if (isDown(BUTTON.B) || isDown(BUTTON.MENU)) {
    if (padKeyboardOpen()) closePadKeyboard();
    else tapKey('Escape');
  }
}

// The pointer stays where it is: the script goes from one thing to the next by the buttons. The right stick scrolls.
function screenStep(screen, axes, real, isDown) {
  screen.padKeys(isDown, axes[0], axes[1]);
  if (padScreen.shown === screen && isNotchDue(axes[3], real, SCROLL_EVERY)) screen.told('On_Wheel', Math.sign(axes[3]));
}

function openGameMenu(game) {
  const isBusy = game.controlsLocked || game.cine?.on || game.track?.on || game.ui?.track?.on || game.direct || game.ui?.direct || game.ui?.placing;
  if (isBusy || !game.toggleMenu) tapKey('Escape');
  else game.toggleMenu();
}

// The camera that follows a unit turns as with the mouse.
function lookAround(axes, real) {
  const movementX = axes[2] * LOOK_SPEED * real,
    movementY = axes[3] * LOOK_SPEED * real;
  if (movementX || movementY) dispatchEvent(new MouseEvent('mousemove', { movementX, movementY, clientX: trap.x, clientY: trap.y, bubbles: true }));
}

function moveCamera(game, axes, real, held) {
  if (held[BUTTON.LB]) {
    if (axes[2]) game.touchView?.(0, 0, axes[2] * TURN_SPEED * real);
    if (game.orbitBy) {
      if (axes[3]) game.orbitBy(0, axes[3] * innerHeight * PAN_SPEED * real);
    } else {
      holdCommand('TILT_UP', axes[3] < -KEY_PUSH);
      holdCommand('TILT_DOWN', axes[3] > KEY_PUSH);
    }
    return;
  }
  holdCommand('TILT_UP', false);
  holdCommand('TILT_DOWN', false);
  let panX = axes[2],
    panY = axes[3];
  // the pointer pushed against the edge of the screen takes the camera along
  if (state.mouseButton < 0) {
    if (trap.x <= EDGE && axes[0] < 0) panX += axes[0];
    if (trap.x >= innerWidth - 1 - EDGE && axes[0] > 0) panX += axes[0];
    if (trap.y <= EDGE && axes[1] < 0) panY += axes[1];
    if (trap.y >= innerHeight - 1 - EDGE && axes[1] > 0) panY += axes[1];
  }
  panX = clampUnit(panX);
  panY = clampUnit(panY);
  if ((!panX && !panY) || game.scrollLocked) return;
  if (game.following) game.following = null;
  if (game.ui?.following) game.ui.following = null;
  const reach = innerHeight * PAN_SPEED * real * scrollScale(game.orbitBy ? 'Strategic' : 'Tactical');
  game.touchView?.(-panX * reach, -panY * reach, 0);
}

function commandButtons(game, held, isDown) {
  const isGalaxy = !!game.orbitBy,
    shooter = game.shooter || game.spaceShooter,
    hasModifier = held[BUTTON.LB];
  for (let button = 0; button < BUTTON_COUNT; button++) {
    if (!isDown(button)) continue;
    if (shooter?.padCommand?.(button, hasModifier)) continue;
    if (isGalaxy) {
      if (GALAXY_KEYS[button]) tapCommand(GALAXY_KEYS[button]);
      else if (button === BUTTON.UP) game.setSpeed(fastForwardToggle(game.speed));
      else if (button === BUTTON.DOWN) game.toggleZoom();
    } else if (hasModifier && GROUP_BUTTONS.includes(button)) assignGroup(BATTLE_KEYS[button]);
    else {
      const id = (hasModifier ? BATTLE_KEYS_WITH_LB : BATTLE_KEYS)[button];
      if (id) tapCommand(id);
    }
  }
  if (isDown(BUTTON.MENU) && (isGalaxy || !hasModifier)) openGameMenu(game);
}

function mapStep(game, pad, axes, real, held, isDown, isUp) {
  const isDirect = !!(game.direct || game.ui?.direct),
    chase = game.chase || game.renderer?.chase,
    isLooking = !!(chase?.on || game.track?.on || game.ui?.track?.on);
  if (isDirect) {
    holdCommand('SCROLL_UP', axes[1] < -KEY_PUSH);
    holdCommand('SCROLL_DOWN', axes[1] > KEY_PUSH);
    holdCommand('SCROLL_LEFT', axes[0] < -KEY_PUSH);
    holdCommand('SCROLL_RIGHT', axes[0] > KEY_PUSH);
    if (isLooking) lookAround(axes, real);
    else movePointer(axes[2], axes[3], real, held);
    if (isDown(BUTTON.RT)) pressMouse(0, held);
    if (isUp(BUTTON.RT)) releaseMouse(held);
  } else {
    letGoOfSteering();
    if (isLooking) lookAround(axes, real);
    else {
      movePointer(axes[0], axes[1], real, held);
      moveCamera(game, axes, real, held);
    }
    wheelStep(triggerPull(pad), real, ZOOM_EVERY, held, true);
  }
  if (isDown(BUTTON.A)) pressMouse(0, held);
  if (isUp(BUTTON.A)) releaseMouse(held);
  if (isDown(BUTTON.B)) pressMouse(2, held);
  if (isUp(BUTTON.B)) releaseMouse(held);
  commandButtons(game, held, isDown);
}

function letGoOfSteering() {
  for (const id of ['SCROLL_UP', 'SCROLL_DOWN', 'SCROLL_LEFT', 'SCROLL_RIGHT']) holdCommand(id, false);
}

// The launch screens of Battlefront have their own keys for the controller; the right stick and A reach the rest.
function deployStep(axes, real, held, isDown, isUp) {
  if (movePointer(axes[2], axes[3], real, held)) state.pointsInDeploy = true;
  else if (axes[0] || axes[1] || GROUP_BUTTONS.some(isDown)) {
    state.pointsInDeploy = false;
    drivePointer(false);
  }
  if (state.pointsInDeploy && isDown(BUTTON.A)) {
    state.taken.add(BUTTON.A);
    pressMouse(0, held);
  }
  if (isUp(BUTTON.A)) releaseMouse(held);
}

// In Battlefront a short press of Menu is for the mode; held, it opens the game's own menu.
function menuButtonStep(game, held, isDown, isUp) {
  if (isDown(BUTTON.MENU)) state.menuAt = performance.now();
  if (held[BUTTON.MENU]) {
    state.taken.add(BUTTON.MENU);
    if (state.menuAt && !isInHeadset() && performance.now() - state.menuAt > LONG_PRESS_MS) {
      state.menuAt = 0;
      game.toggleMenu?.();
    }
  } else if (isUp(BUTTON.MENU) && state.menuAt) {
    state.menuAt = 0;
    state.menuTapUntil = performance.now() + TAP_MS;
  }
}

// ---- every frame ----

function readAxes(pad) {
  const zone = padSetting('deadZone') / 100;
  const read = index => {
    const value = pad.axes[index] || 0;
    return Math.abs(value) < zone ? 0 : value;
  };
  return [read(0), read(1), read(2), read(3)];
}

const isPressed = (pad, button) => !!pad.buttons[button] && (pad.buttons[button].pressed || pad.buttons[button].value > TRIGGER);

// A button that is down while the layout changes does nothing in the new one until it is let go.
function changeLayout(layout, pad) {
  const before = state.layout;
  if (layout === before) return;
  state.layout = layout;
  for (let button = 0; button < BUTTON_COUNT; button++) {
    if (layout[button] === before[button]) continue;
    state.held[button] = isPressed(pad, layout[button]);
    if (state.held[button]) state.taken.add(button);
  }
}

function letGo() {
  const { held } = state;
  releaseMouse(held);
  letGoOfKeys();
  held.fill(false);
  state.taken.clear();
  state.menuTapUntil = 0;
  state.menuAt = 0;
}

const isPhoto = mode => mode === 'photo' || mode === 'photo-clean';

function changeMode(mode) {
  if (mode === state.mode) return;
  releaseMouse(state.held);
  letGoOfKeys();
  state.mode = mode;
  state.pointsInDeploy = false;
  // a button still down from the last screen does nothing in the next
  for (let button = 0; button < BUTTON_COUNT; button++) if (state.held[button]) state.taken.add(button);
  if (mode === 'own' || mode === 'deploy' || mode === 'screen' || isPhoto(mode)) drivePointer(false);
}

// The pointer keeps its place when the player goes from one page of a multiplayer game to the next.
function sharePointer() {
  const shared = inputState.pointer;
  if (shared && inputState.method === 'pad' && !trap.driven) {
    trap.x = shared.x;
    trap.y = shared.y;
  } else sharePointerPlace(trap.x, trap.y);
}

function usePad(pad) {
  state.pad = pad;
  connectPadView(!!pad);
}

function step(now) {
  const real = state.steppedAt < 0 ? 0 : Math.min(0.1, (now - state.steppedAt) / 1000);
  state.steppedAt = now;
  if (!isInHeadset() && !isPageInFront()) {
    if (state.pad) letGo();
    usePad(null);
    return;
  }
  const game = window.game,
    mode = modeNow(game);
  changeMode(mode);
  touch.isLeftOut = mode === 'own' || isPhoto(mode);
  shareWantedMode(mode, now);
  const pad = activePad();
  if (!pad) {
    if (state.pad) {
      letGo();
      drivePointer(false);
    }
    usePad(null);
    return;
  }
  usePad(pad);
  changeLayout(pad.isInHands ? padLayout(null) : layoutNow(game, mode), pad);
  const axes = readAxes(pad),
    was = state.held.slice(),
    { held } = state;
  for (let button = 0; button < BUTTON_COUNT; button++) {
    held[button] = isPressed(pad, state.layout[button]);
    if (!held[button]) state.taken.delete(button);
  }
  // (in menus and on the map a button taken over from the last screen is left alone until it is let go)
  const isDown = button => held[button] && !was[button],
    isUp = button => !held[button] && was[button];
  sharePointer();
  if (isPadButtonAwaited()) {
    const pressed = held.findIndex((_, button) => isDown(button));
    if (pressed >= 0) givePadButton(state.layout[pressed]);
    else movePointer(axes[0], axes[1], real, held);
    return;
  }
  // both sticks pressed in: into photo mode and out of it
  const leftStick = state.layout.indexOf(BUTTON.L3),
    rightStick = state.layout.indexOf(BUTTON.R3);
  if (mode !== 'menu' && !isInHeadset() && held[leftStick] && held[rightStick] && (isDown(leftStick) || isDown(rightStick)) && photoMode.toggle()) {
    state.taken.add(leftStick).add(rightStick);
    return;
  }
  if (isPhoto(mode)) photoMode.pad(axes, held, button => pad.buttons[button]?.value || 0, isDown, real);
  else if (mode === 'screen') screenStep(padScreen.shown, axes, real, isDown);
  else if (mode === 'menu') menuStep(pad, axes, real, held, isDown, isUp);
  else if (mode === 'map') mapStep(game, pad, axes, real, held, isDown, isUp);
  else {
    if (mode === 'deploy') deployStep(axes, real, held, isDown, isUp);
    menuButtonStep(game, held, isDown, isUp);
  }
  fillView(pad, axes);
}

function fillView(pad, axes) {
  view.id = pad.id;
  view.vibrationActuator = padSetting('vibration') || pad.isInHands ? pad.vibrationActuator || null : null;
  for (let index = 0; index < 4; index++) view.axes[index] = axes[index];
  const isPointing = state.mode === 'deploy',
    isElsewhere = state.mode === 'menu' || state.mode === 'screen' || isPhoto(state.mode);
  if (isPointing) view.axes[2] = view.axes[3] = 0;
  if (isPhoto(state.mode)) view.axes.fill(0);
  for (let button = 0; button < BUTTON_COUNT; button++) {
    const isTaken = state.taken.has(button) || isElsewhere,
      isTap = button === BUTTON.MENU && performance.now() < state.menuTapUntil;
    view.buttons[button].pressed = isTap || (!isTaken && state.held[button]);
    view.buttons[button].value = isTap ? 1 : isTaken ? 0 : pullOf(pad, button);
  }
}

export function readController(now) {
  try {
    step(now);
  } catch (error) {
    console.warn('controller:', error);
  }
}

export function startPadInput() {
  watchInputMethod();
  startVirtualPad();
  const frame = now => {
    requestAnimationFrame(frame);
    if (!isInHeadset()) readController(now);
  };
  requestAnimationFrame(frame);
}

export const padTest = { step, state };
