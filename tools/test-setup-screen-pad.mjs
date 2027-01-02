// A set-up screen of a mod that reads the controller itself (<Setup_Screen Reads_Controller="Yes">): one press gives its
// script one button and does nothing else, whichever of the two frame loops runs first. Any other screen stays as it was.
import assert from 'node:assert/strict';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { loadFengari } from '../public/js/lua.js';

const fengari = await loadFengari(); // before there is a document: it loads as in a page then

// ---- a page with a screen over the whole window ----
class Thing {
  constructor(tagName = 'DIV') {
    Object.assign(this, {
      tagName,
      style: {},
      dataset: {},
      children: [],
      value: '',
      isConnected: true,
      parentElement: null,
      nodeType: 1,
      heard: new Map()
    });
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  }
  append(...things) {
    for (const thing of things) if (thing instanceof Thing) (thing.parentElement = this), this.children.push(thing);
  }
  appendChild(thing) {
    this.append(thing);
    return thing;
  }
  remove() {
    this.isConnected = false;
  }
  addEventListener(type, call) {
    this.heard.set(type, call);
  }
  removeEventListener() {}
  setAttribute() {}
  closest() {
    return null;
  }
  matches() {
    return false;
  }
  contains(other) {
    return other === this;
  }
  querySelector() {
    return new Thing();
  }
  querySelectorAll() {
    return [];
  }
  getClientRects() {
    return [{}];
  }
  // (the window hears everything first, as the game and the screen listen there)
  dispatchEvent(event) {
    sent.push(event.type + (event.code ? ' ' + event.code : ''));
    let isStopped = false;
    event.stopImmediatePropagation = () => (isStopped = true);
    for (const call of heard.get(event.type) || []) if (!isStopped) call(event);
    if (!isStopped) this['on' + event.type]?.(event);
    return true;
  }
}
class Event {
  constructor(type, more) {
    Object.assign(this, { type, preventDefault() {} }, more);
  }
}
const sent = [],
  heard = new Map(),
  context = new Proxy(
    { measureText: text => ({ width: text.length }), getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) },
    { get: (own, name) => own[name] ?? (() => ({ addColorStop() {} })) }
  );
let inFront = null,
  pads = [];
const root = new Thing('HTML'),
  body = new Thing('BODY');
Object.assign(globalThis, {
  window: globalThis,
  Element: Thing,
  innerWidth: 1600,
  innerHeight: 900,
  screenX: 0,
  screenY: 0,
  devicePixelRatio: 1,
  Event,
  KeyboardEvent: Event,
  PointerEvent: Event,
  MouseEvent: Event,
  WheelEvent: Event,
  addEventListener: (type, call) => heard.set(type, [...(heard.get(type) || []), call]),
  removeEventListener: (type, call) =>
    heard.set(
      type,
      (heard.get(type) || []).filter(other => other !== call)
    ),
  dispatchEvent: () => true,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame() {},
  getComputedStyle: () => ({ visibility: 'visible', cursor: 'auto' }),
  matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {} },
  document: {
    visibilityState: 'visible',
    documentElement: root,
    head: new Thing('HEAD'),
    body,
    activeElement: body,
    styleSheets: [],
    addEventListener() {},
    createElement: name => Object.assign(new Thing(name.toUpperCase()), { getContext: () => context }),
    getElementsByClassName: () => [],
    getElementsByTagName: name => (inFront?.tagName === name.toUpperCase() ? [inFront] : []),
    querySelector: () => null,
    querySelectorAll: () => [],
    elementFromPoint: () => inFront || root
  }
});
globalThis.parent = globalThis.top = globalThis;
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });

const { SetupScreen } = await import('../public/js/game/setupscreen.js');
const { padTest } = await import('../public/js/padinput.js');
const { inputState } = await import('../public/js/inputmethod.js');
const { openPadKeyboard, closePadKeyboard } = await import('../public/js/padkeyboard.js');
const { default: trap } = await import('../public/js/pointertrap.js');

const [A, B, LT, MENU, DOWN] = [0, 1, 6, 9, 13];
const SCRIPT =
  'function Draw_Setup(Pen) Pen.Mark_Area("All", 0, 0, 1600, 900) end function On_Press(name) end function On_Wheel(steps) end ';
const WITH_KEYS = SCRIPT + 'function On_Key(code) return code ~= "Pad_B" and code ~= "Escape" end';
const padOf = (index, id = 'Xbox pad') => ({
  id,
  index,
  mapping: 'standard',
  connected: true,
  axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
});
const hold = (pad, button, isDown) => (pad.buttons[button] = { pressed: isDown, value: isDown ? 1 : 0 });
let now = 1000;
Object.defineProperty(performance, 'now', { value: () => now, configurable: true });

function open({ attribute = ' Reads_Controller="Yes"', code = WITH_KEYS, isPadFirst = true, pad = padOf(0) } = {}) {
  const [mode] = readGameModes(
      `<Game_Modes><Game_Mode Name="A"><Direct_Control>Yes</Direct_Control><Main_Menu>Mine</Main_Menu><Setup_Screen${attribute}>Setup_Screen/Mine</Setup_Screen></Game_Mode></Game_Modes>`
    ),
    gets = [],
    room = {
      dialog: { veil: { isConnected: true, style: {} } },
      isHost: true,
      factions: [],
      maps: () => [],
      map: () => null,
      seats: () => [],
      isReady: () => false,
      problem: () => '',
      leave: () => (gets.push('leave'), close())
    },
    close = () => (screen.dispose(), (inFront = null));
  pads = [pad];
  const frame = (seconds = 1 / 60) => {
    now += seconds * 1000;
    const loops = [() => padTest.step(now), () => screen.step()];
    for (const loop of isPadFirst ? loops : loops.reverse()) loop();
  };
  // (the page is there before the screen)
  for (let i = 0; i < 2; i++) padTest.step((now += 16));
  const screen = new SetupScreen(mode, 'MINE', room, fengari, new Map([['MINE', code]])),
    { told } = screen;
  assert(screen.runs);
  screen.told = function (callback, value) {
    gets.push(`${callback} ${value}`);
    return told.call(this, callback, value);
  };
  inFront = screen.canvas;
  Object.assign(trap, { x: 800, y: 450 });
  const press = button => {
    hold(pad, button, true);
    for (let i = 0; i < 4; i++) frame();
    hold(pad, button, false);
    for (let i = 0; i < 4; i++) frame();
  };
  const hasPad = () =>
    screen.scripts.vm.run('assert(Setup_Screen.Get_State().Has_Pad)', 'check', screen.scripts.running.get('MINE')) === null;
  return { screen, hasPad, gets, frame, press, pad, close, start: () => (frame(), (gets.length = sent.length = 0)) };
}

for (const isPadFirst of [true, false]) {
  const order = isPadFirst ? 'the controller first' : 'the screen first';
  // ---- one press, one button ----
  const one = open({ isPadFirst });
  one.start();
  one.press(A);
  one.press(MENU);
  one.press(DOWN);
  assert.deepEqual(
    [one.gets, sent],
    [['On_Key Pad_A', 'On_Key Pad_Menu', 'On_Key Pad_Down'], []],
    `one press, one button, no click and no key: ${order}`
  );
  assert(one.hasPad(), `the script knows there is a controller: ${order}`);
  inputState.method = 'touch';
  inputState.virtual = padOf(-1, 'On-screen controller');
  one.frame();
  assert(!one.hasPad(), 'the one drawn for touch is none');
  inputState.method = 'pad';
  pads = [];
  one.frame();
  assert(!one.hasPad(), 'and none when it is pulled out');
  pads = [one.pad];
  one.frame();
  one.gets.length = 0;
  one.pad.axes[1] = 1;
  for (let i = 0; i < 20; i++) one.frame();
  one.pad.axes[1] = 0;
  one.frame();
  assert.deepEqual(
    one.gets,
    ['On_Key Pad_Down', 'On_Key Pad_Down'],
    `the left stick goes the way it is pushed, and again while it is held: ${order}`
  );
  assert.deepEqual([trap.x, trap.y, trap.driven], [800, 450, false], 'the pointer stays');
  one.gets.length = 0;
  one.pad.axes[3] = 1;
  one.frame();
  one.pad.axes[3] = 0;
  one.pad.buttons[LT] = { pressed: false, value: 0.5 };
  one.frame();
  assert.deepEqual(one.gets, ['On_Wheel 1', 'On_Key Pad_LT'], 'the right stick scrolls, and a trigger half pulled counts');
  one.pad.buttons[LT] = { pressed: false, value: 0 };
  one.frame();

  // ---- B leaves once, and does nothing in what comes next ----
  one.gets.length = sent.length = 0;
  one.press(B);
  for (let i = 0; i < 4; i++) one.frame();
  assert.deepEqual([one.gets, sent, padTest.state.mode], [['On_Key Pad_B', 'leave'], [], 'menu'], `one page back, not two: ${order}`);

  // ---- a button that is down while the screen opens ----
  const pad = padOf(0);
  hold(pad, A, true);
  const late = open({ isPadFirst, pad });
  late.gets.length = 0;
  late.frame(); // (the pointer lets go of what it pressed before)
  sent.length = 0;
  for (let i = 0; i < 4; i++) late.frame();
  assert.deepEqual([late.gets, sent], [[], []], `a button still held does nothing: ${order}`);
  hold(pad, A, false);
  late.frame();
  late.press(A);
  assert.deepEqual([late.gets, sent], [['On_Key Pad_A'], []], `and counts once it was let go: ${order}`);

  // ---- two controllers: the one in use ----
  const second = padOf(1, 'Other pad');
  pads.push(second);
  late.gets.length = 0;
  hold(second, A, true);
  late.frame();
  assert.deepEqual(late.gets, ['On_Key Pad_A']);
  hold(second, A, false);
  late.frame();

  // ---- the keyboard on the screen, and something of the game over the screen, go first ----
  const field = new Thing('INPUT');
  for (const [what, cover, uncover] of [
    ['the keyboard', () => openPadKeyboard(field), closePadKeyboard],
    ['a question', () => (inFront = new Thing()), () => (inFront = late.screen.canvas)]
  ]) {
    late.gets.length = sent.length = 0;
    cover();
    late.press(A);
    assert.equal(padTest.state.mode, 'menu');
    assert(sent.includes('pointerdown') && !late.gets.some(line => line.startsWith('On_Key')), `${what} has the controller: ${order}`);
    uncover();
    late.gets.length = 0;
    late.frame();
    late.press(A);
    assert.deepEqual(late.gets, ['On_Key Pad_A'], `and the screen after it: ${order}`);
  }
  late.close();

  // ---- a script without On_Key, and one that fails, have the controls of a menu ----
  const silent = open({ isPadFirst, code: SCRIPT });
  silent.start();
  silent.press(A);
  assert.deepEqual([silent.gets, padTest.state.mode], [['On_Press All'], 'menu'], `the pointer presses: ${order}`);
  silent.press(B);
  assert(sent.includes('keydown Escape') && silent.gets.includes('leave'));
  const warn = console.warn;
  console.warn = () => {};
  const broken = open({ isPadFirst, code: SCRIPT + 'function On_Key(code) error("no") end' });
  broken.start();
  broken.press(A);
  console.warn = warn;
  assert(broken.screen.disposed);
  broken.frame();
  assert.equal(padTest.state.mode, 'menu', 'the screen of the game is back with its controls');

  // ---- a mode that does not ask for it ----
  const plain = open({ isPadFirst, attribute: '' });
  plain.start();
  plain.press(A);
  assert(plain.hasPad());
  assert.deepEqual([plain.gets.toSorted(), padTest.state.mode], [['On_Key Pad_A', 'On_Press All'], 'menu'], `as it was: ${order}`);
  plain.close();
}
console.log('setup screen and controller ok');
