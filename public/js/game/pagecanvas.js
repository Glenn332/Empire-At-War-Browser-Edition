// A Lua script of a mod that draws the whole window on every player's page and answers to the mouse, keys and
// controller: the deploy screen (deployscreen.js) and the scoreboard (scorescreen.js) of a mode's own.
import { CockpitPen } from './cockpitpen.js';
import { PageScripts } from './pagescripts.js';

const DRAW_EVERY = 50;
const MOST_AREAS = 200;
const STICK = 0.45;
const STICK_REPEAT = 220;
const MOST_RATIO = 2;
export const absent = () => undefined;
// the buttons of a controller by their number, as in <Flight_Keys>; the left stick counts as the four directions
const PAD_KEYS = ['Pad_A', 'Pad_B', 'Pad_X', 'Pad_Y', 'Pad_LB', 'Pad_RB', 'Pad_LT', 'Pad_RT', 'Pad_View', 'Pad_Menu', 'Pad_L3', 'Pad_R3', 'Pad_Up', 'Pad_Down', 'Pad_Left', 'Pad_Right'];

function stickKey(x, y) {
  if (Math.max(Math.abs(x), Math.abs(y)) < STICK) return '';
  if (Math.abs(x) >= Math.abs(y)) return x > 0 ? 'Pad_Right' : 'Pad_Left';
  return y > 0 ? 'Pad_Down' : 'Pad_Up';
}

export class PageCanvas {
  constructor(script) {
    this.script = script;
    this.areas = [];
    this.pointer = { x: -1, y: -1, area: '' };
    this.drawnAt = -Infinity;
    this.drawings = 0; // how often it was drawn, for a copy of the picture (headsetscreen.js)
    this.stick = { key: '', next: 0 };
    this.canvas = document.createElement('canvas');
    this.pen = null;
    this.surface = null;
    this.scripts = null;
    this.listen();
  }

  // what: the kind of script in warnings; objects() makes what the script gets
  start(what, fengari, sources, objects) {
    this.scripts = new PageScripts(what, [this.script], fengari, sources, objects);
  }

  get runs() {
    return this.scripts.has(this.script);
  }

  // Whether keys and buttons are for the script now.
  get listens() {
    return this.runs;
  }

  // The script had an error and has just been stopped.
  stopped() {}

  // What the pen of this screen can do besides what every pen can.
  extraPen() {
    return {};
  }

  // ---- drawing ----

  // Areas the script marks while it draws answer to the pointer; one drawn later lies over the others.
  markArea(name, x, y, width, height) {
    if (this.areas.length >= MOST_AREAS) throw new Error('Mark_Area was called too often');
    const box = this.pen.boxOnScreen(x, y, width, height);
    if (box) this.areas.push({ name: String(name).slice(0, 60), ...box });
  }

  fit() {
    const width = window.innerWidth,
      height = window.innerHeight,
      scale = Math.min(MOST_RATIO, window.devicePixelRatio || 1),
      across = Math.max(1, Math.round(width * scale)),
      down = Math.max(1, Math.round(height * scale));
    if (this.pen && this.canvas.width === across && this.canvas.height === down && this.pen.scale === scale) return;
    this.canvas.width = across;
    this.canvas.height = down;
    this.pen = new CockpitPen(this.canvas.getContext('2d'), width, height, scale);
    this.surface = {
      __wrap: true,
      __name: 'Pen',
      ...this.pen.functions(),
      Mark_Area: (name, x, y, wide, high) => this.markArea(name, x, y, wide, high),
      ...this.extraPen(),
      __missing: absent
    };
    this.drawnAt = -Infinity;
  }

  // Draws with a function of the script when something happened, else a few times a second.
  drawWith(callback, now = performance.now()) {
    this.fit();
    if (now < this.drawnAt + DRAW_EVERY) return;
    this.drawnAt = now;
    this.areas = [];
    this.pen.begin();
    this.surface.Clear();
    this.call(callback, this.surface);
    this.pen.end();
    this.drawings++;
    this.point();
  }

  call(callback, ...values) {
    const answer = this.scripts.ask(this.script, callback, ...values);
    if (!this.runs) this.stopped();
    return answer;
  }

  // ---- the player ----

  listen() {
    const { canvas } = this;
    canvas.onpointermove = event => {
      this.pointer.x = event.clientX;
      this.pointer.y = event.clientY;
      this.point();
    };
    canvas.onpointerleave = () => {
      this.pointer.x = this.pointer.y = -1;
      this.point();
    };
    canvas.onpointerdown = event => {
      if (event.button !== 0) return;
      canvas.onpointermove(event);
      if (this.pointer.area) this.told('On_Press', this.pointer.area);
    };
    canvas.onwheel = event => {
      event.preventDefault();
      this.told('On_Wheel', Math.sign(event.deltaY));
    };
  }

  // The pointer is at this share of the picture, from the left and from the top; below 0 it is not over it.
  pointAt(across, down) {
    const isOver = across >= 0 && down >= 0 && this.pen;
    this.pointer.x = isOver ? across * this.pen.width : -1;
    this.pointer.y = isOver ? down * this.pen.height : -1;
    this.point();
  }

  // What lies under the pointer.
  point() {
    const { x, y } = this.pointer,
      over = this.areas.findLast(area => x >= area.x && y >= area.y && x < area.x + area.width && y < area.y + area.height)?.name || '';
    if (over === this.pointer.area) return;
    this.pointer.area = over;
    this.canvas.style.cursor = over ? 'pointer' : '';
    this.drawnAt = -Infinity;
  }

  told(callback, value) {
    this.drawnAt = -Infinity;
    return this.call(callback, value);
  }

  // A key or button of the player; true when the script used it.
  key(code) {
    if (!this.scripts.defines(this.script, 'On_Key')) return false;
    return this.told('On_Key', code) === true;
  }

  // The buttons that went down now, and the stick, which repeats while it is held.
  padKeys(down, x, y, now = performance.now()) {
    const pressed = PAD_KEYS.filter((_, index) => down(index)),
      key = stickKey(x, y);
    if (key && (key !== this.stick.key || now >= this.stick.next)) {
      pressed.push(key);
      this.stick.next = now + STICK_REPEAT;
    }
    this.stick.key = key;
    if (!this.listens) return;
    for (const code of pressed) if (!this.key(code)) this.unused(code);
  }

  // A button the script had no use for.
  unused() {}
}
