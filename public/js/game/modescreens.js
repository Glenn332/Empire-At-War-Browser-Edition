// Draws the screens a game mode's Lua script shows with Screen.Show: tool rails, panels, a note at the top and menus at
// the pointer. The script describes a screen as nested tables (see modescreendata.js); this file keeps the page's
// elements for it and changes only what differs, so a text box keeps its focus and a list its place while it fills.
import { iconUrl } from '../icons.js';
import { db } from '../gamedata.js';
import { CarrierPreview } from './carrierpreview.js';
import { companySpaceUnits, isCompanyType } from './sim.js';

const SVG = 'http://www.w3.org/2000/svg';
const made = (tag, className) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (tag === 'button') node.type = 'button';
  return node;
};
const setText = (node, text = '') => {
  if (node.textContent !== text) node.textContent = text;
};
const setTip = (node, tip = '') => {
  if (node.title !== tip) node.title = tip;
};
const isNumber = text => /^\s*-?\d+(\.\d+)?\s*$/.test(text);

function showIcon(node, icon, fallback) {
  const url = icon ? iconUrl(icon) : '';
  node.style.backgroundImage = url ? `url(${url})` : '';
  setText(node, url ? '' : fallback);
}

// A text box that reports every change (typing) and the finished value (Enter or leaving it).
function textBox(record, report) {
  const input = made('input', 'ms-input');
  input.oninput = () => report(record.element.typing, input.value.trim());
  input.onchange = () => {
    const value = input.value.trim();
    if (value !== (record.element.text ?? '').trim()) report(record.element.commit, value);
    input.value = record.element.text ?? '';
  };
  input.onkeydown = event => {
    if (event.key === 'Enter') input.blur();
    if (!record.element.numeric || !isNumber(input.value) || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const step = (event.shiftKey ? 10 : 1) * (event.key === 'ArrowUp' ? 1 : -1);
    input.value = String(+(+input.value + step).toFixed(4));
  };
  return input;
}
const fillBox = (input, element) => {
  if (document.activeElement !== input) input.value = element.text ?? '';
  input.placeholder = element.placeholder || '';
};

const box = className => ({
  make: () => made('div', className),
  update: (record, element) => {
    record.node.className = className + (element.selected ? ' ms-on' : '') + (element.dashed ? ' ms-add-team' : '');
    record.node.style.maxHeight = element.height ? element.height + 'px' : '';
    record.node.style.flex = element.height ? 'none' : '';
    record.node.style.minHeight = element.height ? '0' : '';
    record.node.style.width = element.width ? element.width + 'px' : '';
    if (element.width) record.node.style.flex = 'none';
    if (element.color) record.node.style.setProperty('--team', element.color);
    setTip(record.node, element.tip);
  },
  holds: record => record.node
});

const textClass = { hint: 'ms-hint', label: 'ms-label', section: 'ms-section', empty: 'ms-empty', small: 'ms-small', title: 'ms-menu-title' };
const buttonClass = { danger: 'ms-btn ms-danger', close: 'ms-close', swatch: 'ms-swatch', link: 'ms-link', menu: 'ms-menu-item', menudanger: 'ms-menu-item ms-menu-danger' };

// How each kind of element is made and brought up to date.
const KINDS = {
  row: box('ms-row'),
  chips: box('ms-chips'),
  grid: box('ms-grid2'),
  list: box('ms-list ms-scroll'),
  card: box('ms-team-card'),
  links: box('ms-links'),
  swatches: box('ms-swatches'),
  crumbs: box('ms-crumbs'),
  heading: box('ms-team-name'),
  entry: box('ms-placed'),
  footer: box('ms-chips ms-footer'),
  line: box('ms-line'),
  columns: box('ms-columns'),
  column: box('ms-column ms-scroll'),
  text: {
    make: element => made(element.style === 'bold' ? 'b' : ['plain', 'small'].includes(element.style) ? 'span' : 'div'),
    update: ({ node }, element) => {
      node.className = textClass[element.style] || '';
      setText(node, element.text);
    }
  },
  button: {
    make(element, record, report) {
      const node = made('button');
      node.onclick = event => report(record.element.click, record.element.value, event.shiftKey);
      return node;
    },
    update({ node }, element) {
      node.className = (buttonClass[element.style] || 'ms-btn') + (element.selected ? ' ms-on' : '');
      node.disabled = !!element.disabled;
      if (element.style === 'swatch') node.style.background = element.color || '';
      else node.style.borderLeft = element.color ? `4px solid ${element.color}` : '';
      setText(node, element.text);
      setTip(node, element.tip);
    }
  },
  tool: {
    make(element, record, report) {
      const node = made('button');
      const drawing = node.appendChild(document.createElementNS(SVG, 'svg'));
      drawing.setAttribute('viewBox', '0 0 24 24');
      drawing.appendChild(document.createElementNS(SVG, 'path'));
      node.onclick = () => report(record.element.click, record.element.value);
      return node;
    },
    update({ node }, element) {
      node.className = 'ms-tool' + (element.selected ? ' ms-on' : '');
      node.dataset.tip = element.tip || '';
      node.setAttribute('aria-label', element.tip || '');
      node.querySelector('path').setAttribute('d', element.drawing || '');
    }
  },
  divider: { make: () => made('hr'), update() {} },
  strip: {
    make: () => made('div', 'ms-rail-team'),
    update({ node }, element) {
      node.style.setProperty('--team', element.color || '');
      setTip(node, element.tip);
    }
  },
  swatch: {
    make: () => made('span', 'ms-swatch ms-swatch-inline'),
    update: ({ node }, element) => (node.style.background = element.color || '')
  },
  toggle: {
    make(element, record, report) {
      const node = made('label', 'ms-toggle');
      record.input = node.appendChild(made('input'));
      record.input.type = 'checkbox';
      record.label = node.appendChild(made('span'));
      record.input.onchange = () => report(record.element.change, record.input.checked, record.element.value);
      return node;
    },
    update(record, element) {
      record.input.checked = !!element.on;
      setText(record.label, element.text);
      setTip(record.node, element.tip);
    }
  },
  choice: {
    make(element, record, report) {
      const node = made('select', 'ms-select');
      node.onchange = () => report(record.element.change, record.element.options[node.selectedIndex]?.value);
      return node;
    },
    update(record, element) {
      const { node } = record,
        key = JSON.stringify(element.options);
      if (record.options !== key) {
        record.options = key;
        node.replaceChildren(...element.options.map(option => new Option(option.text)));
      }
      node.selectedIndex = Math.max(0, element.options.findIndex(option => option.value === element.value));
      setTip(node, element.tip);
      node.setAttribute('aria-label', element.tip || '');
    }
  },
  slider: {
    make(element, record, report) {
      const node = made('label', 'ms-slider');
      record.label = node.appendChild(made('span'));
      record.input = node.appendChild(made('input'));
      record.input.type = 'range';
      record.input.onchange = () => report(record.element.change, +record.input.value);
      return node;
    },
    update(record, element) {
      const { input } = record;
      setText(record.label, element.text);
      setTip(record.node, element.tip);
      Object.assign(input, { min: element.low, max: element.high, step: element.step });
      input.value = element.value;
    }
  },
  model: {
    make(element, record, report) {
      const node = made('div', 'ms-model');
      record.canvas = node.appendChild(made('canvas'));
      record.release = () => {
        record.closed = true;
        record.view?.dispose();
      };
      import('./modelview.js').then(({ ModelView }) => {
        if (record.closed) return;
        record.view = new ModelView(record.canvas, {
          point: (value, second) => report(record.element.click, value, second),
          place: (x, y, z) => report(record.element.place, x, y, z)
        });
        record.view.show(record.element);
      });
      return node;
    },
    update(record, element) {
      record.node.style.height = element.height ? element.height + 'px' : '';
      setTip(record.node, element.tip);
      record.view?.show(element);
    }
  },
  input: {
    make: (element, record, report) => textBox(record, report),
    update: ({ node }, element) => fillBox(node, element)
  },
  field: {
    make(element, record, report) {
      const node = made('div');
      record.label = node.appendChild(made('span'));
      record.input = node.appendChild(textBox(record, report));
      record.reset = node.appendChild(made('button', 'ms-reset'));
      record.reset.textContent = '↺';
      record.reset.title = 'Back to the game value';
      record.reset.onclick = () => report(record.element.reset, record.element.value);
      return node;
    },
    update(record, element) {
      record.node.className = 'ms-stat' + (element.selected ? ' ms-changed' : '');
      setText(record.label, element.label);
      setTip(record.label, element.tip);
      record.input.style.textAlign = element.numeric ? '' : 'left';
      fillBox(record.input, element);
    }
  },
  item: {
    make(element, record, report, screens) {
      const node = made('button');
      record.icon = node.appendChild(made('div', 'ms-icon'));
      const text = node.appendChild(made('div', 'ms-item-text'));
      record.title = text.appendChild(made('b'));
      record.note = text.appendChild(made('small'));
      node.onclick = event => report(record.element.click, record.element.value, event.shiftKey);
      return node;
    },
    update(record, element) {
      record.node.className = 'ms-item' + (element.selected ? ' ms-on' : '');
      showIcon(record.icon, element.icon, element.fallback ?? (element.text || '').slice(0, 2).toUpperCase());
      setText(record.title, element.text);
      setText(record.note, element.note);
      setTip(record.node, element.tip);
    }
  }
};

const FRAMES = { rail: 'ms-rail', pane: 'ms-pane', note: 'ms-note-top', menu: 'ms-menu', window: 'ms-pane ms-window' };
const HEADED = ['pane', 'window'];

// Lets go of what elements hold beside their node, such as the drawing of a model.
function release(records) {
  for (const record of records) {
    record.release?.();
    release(record.records);
  }
}

class ModeScreens {
  constructor(game) {
    this.game = game;
    this.shown = new Map();
    this.root = made('div');
    this.root.id = 'modeScreens';
    document.body.appendChild(this.root);
    // typing in a screen must not reach the battle's hot keys
    for (const type of ['keydown', 'keyup']) this.root.addEventListener(type, event => event.stopPropagation());
    this.outside = event => {
      this.pointer = { x: event.clientX, y: event.clientY };
      for (const screen of [...this.shown.values()])
        if (screen.data.frame === 'menu' && screen.openedBy !== event && !screen.node.contains(event.target)) screen.report(screen.data.close);
    };
    window.addEventListener('mousedown', this.outside, true);
  }

  show(mode, id, data) {
    const key = mode + ':' + id;
    let screen = this.shown.get(key);
    if (!data) {
      if (screen) this.take(key, screen);
      return;
    }
    if (screen && screen.data.frame !== data.frame) {
      this.take(key, screen);
      screen = null;
    }
    if (!screen) this.shown.set(key, (screen = this.make(mode, data)));
    screen.data = data;
    const { node } = screen;
    node.classList.toggle('ms-wide-pane', !!data.wide);
    if (screen.title) setText(screen.title, data.title);
    if (screen.part !== data.part) {
      screen.part = data.part;
      this.sync(screen.body, screen.records, [], screen.report);
      node.scrollTop = 0;
    }
    this.sync(screen.body, screen.records, data.children, screen.report);
    this.noteOpen();
    if (data.frame === 'menu') {
      // the click that opens a menu is not a click beside it
      const click = window.event instanceof MouseEvent ? window.event : null;
      screen.openedBy = click;
      if (click) this.pointer = { x: click.clientX, y: click.clientY };
      this.placeAtPointer(node);
    }
  }

  noteOpen() {
    this.root.classList.toggle('ms-open', [...this.shown.values()].some(screen => HEADED.includes(screen.data.frame)));
  }

  make(mode, data) {
    const node = made('div', FRAMES[data.frame]),
      screen = { node, body: node, records: [], data, part: data.part };
    screen.report = (callback, ...values) => {
      if (callback !== undefined) this.game.modeInput(mode, callback, values);
    };
    if (HEADED.includes(data.frame)) {
      const head = node.appendChild(made('div', 'ms-pane-head'));
      screen.title = head.appendChild(made('h2', 'ms-h2'));
      const close = head.appendChild(made('button', 'ms-close'));
      close.textContent = '×';
      close.title = 'Close (Esc)';
      close.onclick = () => screen.report(screen.data.close);
      screen.body = node.appendChild(made('div', 'ms-body-column'));
    }
    // rails stay left of the panels, whichever is shown first
    if (data.frame === 'rail') this.root.prepend(node);
    else this.root.appendChild(node);
    return screen;
  }

  take(key, screen) {
    this.preview?.hide();
    release(screen.records);
    screen.node.remove();
    this.shown.delete(key);
    this.noteOpen();
  }

  sync(parent, records, children, report) {
    children.forEach((element, index) => {
      let record = records[index];
      if (record?.element.kind !== element.kind || record.element.style !== element.style) {
        const old = record?.node;
        if (record) release([record]);
        record = records[index] = { element, records: [] };
        record.node = KINDS[element.kind].make(element, record, report, this);
        if (old) old.replaceWith(record.node);
        else parent.appendChild(record.node);
        if (element.kind === 'item') this.bindPreview(record);
      }
      record.element = element;
      const kind = KINDS[element.kind];
      kind.update(record, element);
      if (kind.holds) this.sync(kind.holds(record), record.records, element.children, report);
    });
    for (const record of records.splice(children.length)) {
      if (record === this.previewed) this.preview?.hide();
      release([record]);
      record.node.remove();
    }
    if (this.previewed && records.includes(this.previewed)) this.refreshPreview();
  }

  placeAtPointer(node) {
    const { x, y } = this.pointer || { x: 0, y: 0 },
      size = node.getBoundingClientRect();
    node.style.left = Math.max(0, Math.min(x, innerWidth - size.width - 8)) + 'px';
    node.style.top = Math.max(0, Math.min(y, innerHeight - size.height - 8)) + 'px';
  }

  // An item with a Preview shows what a carrier launches while the pointer rests on it.
  bindPreview(record) {
    if (this.game.landBattle || this.game.galactic) return;
    this.preview ||= new CarrierPreview();
    this.preview.bind(record.node, () => {
      const { world } = this.game,
        { preview, text } = record.element,
        type = db.type(preview?.type);
      this.previewed = record;
      this.previewKey = JSON.stringify(preview);
      return {
        label: text,
        ships: !type ? [] : isCompanyType(type) ? companySpaceUnits(type) : [type],
        player: world.players.find(player => player.id === preview.player) ?? world.neutral,
        era: preview?.era ?? world.battleEra,
        enabled: world.carrierFighters
      };
    });
  }
  refreshPreview() {
    const key = JSON.stringify(this.previewed.element.preview);
    if (key === this.previewKey) return;
    this.previewKey = key;
    if (this.previewed.element.preview) this.preview.refresh?.();
    else this.preview.hide();
  }

  dispose() {
    window.removeEventListener('mousedown', this.outside, true);
    this.preview?.dispose();
    for (const screen of this.shown.values()) release(screen.records);
    this.root.remove();
    this.shown.clear();
  }
}

export function showModeScreen(game, mode, id, data) {
  (game.modeScreens ||= new ModeScreens(game)).show(mode, id, data);
}
