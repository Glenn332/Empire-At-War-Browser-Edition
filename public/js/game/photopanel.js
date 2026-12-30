// What photo mode shows over the picture: its settings, the controls, the picture's frame and guide lines.
import { ownText } from '../ownlabels.js';
import { inputState } from '../inputmethod.js';
import { keyName, keysOf } from './keybinds.js';
import { GROUPS } from './photosettings.js';

const REFRESH_EVERY = 200; // ms
const MESSAGE_TIME = 5000;
const CURVE_STEPS = 1000;

const make = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};
const boundKey = id => keyName(keysOf(id)[0]);

const keyboardControls = () => [
  ['W A S D', ownText('Move')],
  ['Q / E', ownText('Down / up')],
  [ownText('Drag'), ownText('Look around')],
  [ownText('Wheel'), ownText('Zoom')],
  ['Z / C', ownText('Roll')],
  ['Shift / Alt', ownText('Faster / slower')],
  [ownText('Right click'), ownText('Focus')],
  [boundKey('PAUSE'), ownText('Pause / resume the battle')],
  [boundKey('TOGGLE_HUD'), ownText('Hide / Show HUD')],
  [keyName('Enter'), ownText('Save picture')],
  [boundKey('PHOTO_MODE'), ownText('Leave')]
];
const controllerControls = () => [
  [ownText('Left stick'), ownText('Move')],
  [ownText('Right stick'), ownText('Look around')],
  ['LT / RT', ownText('Down / up')],
  ['LB / RB', ownText('Roll')],
  ['L3', ownText('Faster')],
  ['R3', ownText('Focus')],
  [ownText('D-pad'), ownText('Settings')],
  ['X', ownText('Pause / resume the battle')],
  ['Y', ownText('Hide / Show HUD')],
  ['A', ownText('Save picture')],
  ['B', ownText('Leave')]
];

// A slider whose steps grow with the value goes along the logarithm of it.
const toSlider = ({ range: [least, most], isCurved }, value) => (isCurved ? (Math.log(value / least) / Math.log(most / least)) * CURVE_STEPS : value);
const fromSlider = ({ range: [least, most], isCurved }, value) => (isCurved ? least * (most / least) ** (value / CURVE_STEPS) : value);

export class PhotoPanel {
  constructor(photo) {
    this.photo = photo;
    this.rows = GROUPS.flatMap(group => group.rows).filter(row => !row.when || row.when(photo));
    this.shown = new Map();
    this.at = 0;
    this.refreshedAt = 0;
    this.root = make('div', 'photo-ui');
    this.root.append((this.frameEl = this.buildFrame()), (this.panel = this.buildPanel()), (this.controls = make('div', 'photo-controls')), (this.message = make('div', 'photo-message')));
    this.panel.classList.toggle('closed', inputState.method === 'touch');
    document.body.append(this.root);
    this.refresh();
  }

  close() {
    clearTimeout(this.messageTimer);
    this.root.remove();
  }

  buildFrame() {
    const frame = make('div', 'photo-frame');
    for (const line of ['across', 'across', 'down', 'down']) frame.append(make('i', line));
    return frame;
  }

  buildPanel() {
    const { photo } = this,
      panel = make('div', 'photo-panel'),
      head = make('div', 'photo-head');
    head.append(make('b', '', ownText('Photo mode')), this.button(ownText('Settings'), () => panel.classList.toggle('closed'), 'photo-fold'));
    const buttons = make('div', 'photo-buttons');
    buttons.append(
      (this.pauseButton = this.button('', () => photo.togglePause())),
      (this.saveButton = this.button(ownText('Save picture'), () => photo.savePicture(), 'main')),
      this.button(ownText('Hide HUD'), () => photo.toggleClean()),
      this.button(ownText('Reset'), () => photo.reset()),
      this.button(ownText('Leave'), () => photo.leave())
    );
    const list = make('div', 'photo-rows');
    for (const group of GROUPS) {
      const rows = group.rows.filter(row => this.rows.includes(row));
      if (rows.length) list.append(make('h4', '', group.title()), ...rows.map(row => this.buildRow(row)));
    }
    panel.append(head, buttons, list);
    return panel;
  }

  button(text, action, className = '') {
    const button = make('button', className, text);
    button.type = 'button';
    button.tabIndex = -1;
    button.addEventListener('click', () => {
      button.blur();
      action();
    });
    return button;
  }

  buildRow(row) {
    const { photo } = this,
      line = make('div', 'photo-row'),
      value = make('span', 'photo-value');
    line.append(make('label', '', row.name()));
    if (row.range) {
      const slider = make('input');
      slider.type = 'range';
      slider.tabIndex = -1;
      [slider.min, slider.max, slider.step] = row.isCurved ? [0, CURVE_STEPS, 1] : row.range;
      slider.addEventListener('input', () => photo.change(row.id, fromSlider(row, +slider.value)));
      slider.addEventListener('change', () => slider.blur());
      line.append(slider, value);
      this.shown.set(row, { line, value, slider });
    } else {
      line.append(this.button('‹', () => photo.step(row, -1)), value, this.button('›', () => photo.step(row, 1)));
      line.classList.add('photo-choice');
      this.shown.set(row, { line, value });
    }
    line.addEventListener('pointerdown', () => this.go(this.rows.indexOf(row)));
    return line;
  }

  get chosen() {
    return this.rows[this.at];
  }

  choose(direction) {
    this.go((this.at + direction + this.rows.length) % this.rows.length);
    this.panel.classList.remove('closed');
    this.shown.get(this.chosen).line.scrollIntoView({ block: 'nearest' });
  }

  go(index) {
    this.at = index;
    this.markChosen();
  }

  markChosen() {
    for (const [row, { line }] of this.shown) line.classList.toggle('chosen', this.photo.usesController && row === this.chosen);
  }

  textOf(row) {
    const value = this.photo.settings.values[row.id];
    if (row.list) return row.list.find(entry => entry.id === value).name();
    return row.range ? row.show(value) : value ? ownText('On') : ownText('Off');
  }

  refresh() {
    const { photo } = this,
      { values } = photo.settings;
    for (const [row, { value, slider }] of this.shown) {
      let text = this.textOf(row);
      if (row.id === 'size') {
        const { width, height } = photo.pictureSize(photo.settings.entry('size'));
        text += ` · ${width} × ${height}`;
      }
      if (value.textContent !== text) value.textContent = text;
      if (slider && document.activeElement !== slider) slider.value = toSlider(row, values[row.id]);
    }
    this.pauseButton.textContent = photo.game.paused ? ownText('Resume the battle') : ownText('Pause the battle');
    this.showFrame();
    this.showControls();
    this.markChosen();
  }

  showFrame() {
    const { frame, settings } = this.photo;
    this.frameEl.style.width = `${frame.width * 100}%`;
    this.frameEl.style.height = `${frame.height * 100}%`;
    this.frameEl.dataset.guides = settings.values.guides;
  }

  showControls() {
    const method = this.photo.usesController ? 'controller' : 'keyboard',
      list = method === 'controller' ? controllerControls() : keyboardControls(),
      state = list.join('|');
    if (state === this.controlsState) return;
    this.controlsState = state;
    this.controls.replaceChildren(
      ...list.map(([key, text]) => {
        const item = make('span');
        item.append(make('kbd', '', key), text);
        return item;
      })
    );
  }

  frame(now) {
    const { order } = this.photo.picture;
    if (order) this.say(ownText('Taking the picture… {share}%', { share: Math.round(order.progress * 100) }));
    if (now - this.refreshedAt < REFRESH_EVERY) return;
    this.refreshedAt = now;
    this.root.classList.toggle('touch', inputState.method === 'touch');
    this.refresh();
  }

  say(text) {
    this.message.textContent = text;
    this.message.classList.add('shown');
    clearTimeout(this.messageTimer);
    this.messageTimer = setTimeout(() => this.message.classList.remove('shown'), MESSAGE_TIME);
  }

  // A ring where the camera is focused, x and y from -1 to 1.
  mark(x, y) {
    const ring = make('div', 'photo-ring');
    ring.style.left = `${(x + 1) * 50}%`;
    ring.style.top = `${(1 - y) * 50}%`;
    ring.addEventListener('animationend', () => ring.remove());
    this.root.append(ring);
  }

  flash() {
    const flash = make('div', 'photo-flash');
    flash.addEventListener('animationend', () => flash.remove());
    this.root.append(flash);
  }
}
