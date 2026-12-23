// The deploy screen of a mod's own, for a mode with <Deploy_Screen>: a Lua script that draws it on every player's page
// and says what was chosen. What is offered, what it costs and who gets it stay with the battle, so a script cannot take
// what the player may not have. The game's own deploy screen makes room, and is back if the script has an error.
import { iconUrl } from '../icons.js';
import { CockpitPen } from './cockpitpen.js';
import { craftFacts } from './craftfacts.js';
import { unitTypeOf } from './hangar.js';
import { loadPageScripts, PageScripts } from './pagescripts.js';
import { moduleName } from './scriptfiles.js';
import { openSettings } from './spacemenus.js';

const DRAW_EVERY = 50;
const MOST_AREAS = 200;
const STICK = 0.45;
const STICK_REPEAT = 220;
const MOST_RATIO = 2;
const absent = () => undefined;
// the buttons of a controller by their number, as in <Flight_Keys>; the left stick counts as the four directions
const PAD_KEYS = ['Pad_A', 'Pad_B', 'Pad_X', 'Pad_Y', 'Pad_LB', 'Pad_RB', 'Pad_LT', 'Pad_RT', 'Pad_View', 'Pad_Menu', 'Pad_L3', 'Pad_R3', 'Pad_Up', 'Pad_Down', 'Pad_Left', 'Pad_Right'];

function stickKey(x, y) {
  if (Math.max(Math.abs(x), Math.abs(y)) < STICK) return '';
  if (Math.abs(x) >= Math.abs(y)) return x > 0 ? 'Pad_Right' : 'Pad_Left';
  return y > 0 ? 'Pad_Down' : 'Pad_Up';
}

export class DeployScreen {
  static async create(shooter, mode) {
    const script = moduleName(mode.deployScreen),
      screen = new DeployScreen(shooter, script, ...(await loadPageScripts([script])));
    return screen.runs ? screen : null;
  }

  constructor(shooter, script, fengari, sources) {
    this.shooter = shooter;
    this.script = script;
    this.areas = [];
    this.pointer = { x: -1, y: -1, area: '' };
    this.drawnAt = -Infinity;
    this.stick = { key: '', next: 0 };
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'ss-own';
    this.pen = null;
    this.surface = null;
    this.scripts = new PageScripts('Deploy screen', [script], fengari, sources, () => ({ Deploy_Screen: this.object() }));
    this.listen();
    shooter.deploy.append(this.canvas);
    this.makeRoom();
  }

  get runs() {
    return this.scripts.has(this.script);
  }

  get isShown() {
    return this.runs && this.shooter.state === 'deploy' && !this.shooter.deploy.classList.contains('hidden');
  }

  // Keys are for the settings while those lie over it.
  get listens() {
    const settings = this.shooter.setEl;
    return this.isShown && (!settings || settings.classList.contains('hidden'));
  }

  // The frame of the game's own screen gives way while the script runs.
  makeRoom() {
    this.shooter.deploy.classList.toggle('ss-replaced', this.runs);
  }

  dispose() {
    this.canvas.remove();
  }

  // ---- what the script knows and can do ----

  object() {
    const { shooter } = this;
    return {
      __wrap: true,
      __name: 'Deploy_Screen',
      Get_State: () => this.state(),
      Get_Craft: () => shooter.cands.map((craft, index) => this.craft(craft, index)),
      Get_Value: name => shooter.game.modeDisplay?.values.get(String(name)),
      Select: number => this.select(number),
      Launch: () => shooter.launch(),
      Open_Settings: () => openSettings(shooter),
      Retreat: () => shooter.game.setup?.campaign && shooter.game.retreatClicked?.(),
      __missing: absent
    };
  }

  select(number) {
    const { shooter } = this,
      craft = shooter.cands[Math.round(number) - 1] || null;
    if (craft !== shooter.pick) shooter.choose(craft);
  }

  state() {
    const { shooter } = this,
      { score, offers, cands, pick, pad } = shooter,
      { buyer } = offers,
      chosen = cands.indexOf(pick);
    return {
      Time: performance.now() / 1000,
      Side: shooter.sides().ours.join(' + '),
      Selected: chosen < 0 ? undefined : chosen + 1,
      Points: offers.mine ? offers.points : score.points,
      Score: score.points,
      Kills: score.kills,
      Assists: score.assists,
      Deaths: score.deaths,
      Reinforcements: shooter.tickets()?.ours,
      Is_Coming: buyer.isComing,
      Can_Retreat: !!shooter.game.setup?.campaign,
      Has_Pad: pad.active,
      Pointer: this.pointer.area || undefined
    };
  }

  craft(craft, index) {
    const { shooter } = this,
      { control, offers } = shooter,
      type = craft.type,
      facts = type && craftFacts(type),
      { why, left } = craft.isOffer ? offers.check(craft) : {},
      strong = facts?.guns && !facts.weapon && (control.Ion_Shot > 0 && facts.ion ? 'Ion' : control.Linked_Shot > 0 ? 'Linked' : undefined);
    return {
      Number: index + 1,
      Type: type?.name,
      Name: craft.name,
      Role: craft.kind,
      Text: craft.text,
      Section: shooter.groupOf(craft),
      Icon: [type, type && unitTypeOf(type)].map(each => each?.str('Icon_Name').trim()).find(name => name && iconUrl(name)),
      Price: craft.price || 0,
      Health: shooter.healthOf(craft),
      Is_Ready: !why,
      Refusal: why || undefined,
      Wait: left || 0,
      Size: facts?.size,
      Speed: facts?.speed,
      Hull: facts?.hull,
      Shield: facts?.shield,
      Weapon: facts?.weapon && { ...facts.weapon, Most: craft.missiles || facts.weapon.Most },
      Strong_Shot: strong || undefined,
      Abilities: facts?.abilities || []
    };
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
      __missing: absent
    };
    this.drawnAt = -Infinity;
  }

  // Every frame the screen is up; it draws when something happened, else a few times a second.
  draw(now = performance.now()) {
    if (!this.isShown) return;
    this.fit();
    if (now < this.drawnAt + DRAW_EVERY) return;
    this.drawnAt = now;
    this.areas = [];
    this.pen.begin();
    this.surface.Clear();
    this.call('Draw_Deploy', this.surface);
    this.pen.end();
    this.point();
  }

  call(callback, ...values) {
    const answer = this.scripts.ask(this.script, callback, ...values);
    if (!this.runs) this.makeRoom();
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

  // A key or button of the player; true when the script used it. Without On_Key, Enter and A launch.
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
    for (const code of pressed) if (!this.key(code) && code === 'Pad_A' && !this.scripts.defines(this.script, 'On_Key')) this.shooter.launch();
  }
}
