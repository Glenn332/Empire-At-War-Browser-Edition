// Draws the screens a game mode's Lua script shows with Screen.Show: tool rails, panels, a note at the top and menus at
// the pointer. The script describes a screen as nested tables (see modescreendata.js); this file keeps the page's
// elements for it and changes only what differs, so a text box keeps its focus and a list its place while it fills.
import { iconUrl } from '../icons.js';
import { OrderButton } from './orderbutton.js';
import { db } from '../gamedata.js';
import { CarrierPreview } from './carrierpreview.js';
import { companySpaceUnits, isCompanyType } from './sim.js';
import { ownLine, ownText } from '../ownlabels.js';

const SVG = 'http://www.w3.org/2000/svg';
const made = (tag, className) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (tag === 'button') node.type = 'button';
  return node;
};
const setText = (node, line = '') => {
  const text = ownLine(line);
  if (node.textContent !== text) node.textContent = text;
};
const setTip = (node, line = '') => {
  const tip = ownLine(line);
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
  input.placeholder = ownLine(element.placeholder || '');
};

// What stands in a scene while it loads, or when there is nothing to show.
function sceneText({ wait, state, element }) {
  const words = element[state] || '';
  setText(wait, words);
  wait.hidden = !words;
}

// Something drawn on a canvas, with a hint under it and other elements over it. The code for it loads when it is needed.
const scene = (className, load) => ({
  make(element, record, report) {
    const node = made('div', 'ms-scene ' + className);
    record.canvas = node.appendChild(made('canvas'));
    record.over = node.appendChild(made('div', 'ms-over'));
    record.hint = node.appendChild(made('div', 'ms-hint ms-under'));
    record.wait = node.appendChild(made('div', 'ms-hint ms-wait'));
    record.state = 'loading';
    const tell = state => {
      record.state = state;
      sceneText(record);
    };
    record.release = () => {
      record.closed = true;
      record.view?.dispose();
    };
    load().then(View => {
      if (record.closed) return;
      record.view = new View(record.canvas, (call, ...values) => report(record.element[call], ...values), tell);
      record.view.show(record.element);
    });
    return node;
  },
  update(record, element) {
    record.node.style.height = element.height ? element.height + 'px' : '';
    record.node.style.flex = element.height ? 'none' : '';
    setText(record.hint, element.note);
    sceneText(record);
    setTip(record.node, element.tip);
    record.view?.show(element);
  },
  holds: record => record.over
});

// Boxes with lines between them. A line leaves a box on the right and enters the next on the left.
const NODE_WIDTH = 190,
  NODE_HEIGHT = 66,
  LINE_TURN = 25,
  LINE_GAP = 7;
const sizeOfNode = node => ({ width: node.width || NODE_WIDTH, height: node.height || NODE_HEIGHT });
function drawLines(record, element) {
  const nodes = (element.children || []).filter(child => child.kind === 'node'),
    named = new Map(nodes.map(node => [node.name, node]));
  let width = 0,
    height = 0;
  const paths = [];
  for (const node of nodes) {
    const size = sizeOfNode(node),
      from = named.get(node.from);
    width = Math.max(width, node.x + size.width);
    height = Math.max(height, node.y + size.height);
    if (!from || from === node) continue;
    const start = sizeOfNode(from),
      right = from.x + start.width,
      turn = right + Math.min(LINE_TURN, Math.max(0, node.x - right) / 2),
      path = document.createElementNS(SVG, 'path');
    const side = `V ${node.y + size.height / 2} H ${node.x}`,
      top = `V ${node.y - LINE_GAP} H ${node.x + size.width / 2} V ${node.y}`;
    path.setAttribute('d', `M ${right} ${from.y + start.height / 2} H ${turn} ${node.above ? top : side}`);
    path.setAttribute('class', node.state === 'done' ? 'ms-done' : '');
    paths.push(path);
  }
  // finished lines lie over the others
  paths.sort((a, b) => a.classList.length - b.classList.length);
  record.lines.replaceChildren(...paths);
  for (const part of [record.lines, record.over]) {
    part.style.width = width + 'px';
    part.style.height = height + 'px';
  }
}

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
const buttonClass = { danger: 'ms-btn ms-danger', close: 'ms-close', swatch: 'ms-swatch', link: 'ms-link', menu: 'ms-menu-item', menudanger: 'ms-menu-item ms-menu-danger', primary: 'ms-btn ms-primary', good: 'ms-btn ms-good', option: 'ms-btn ms-option', small: 'ms-btn ms-square' };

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
  table: {
    ...box('ms-table'),
    update(record, element) {
      record.node.classList.toggle('ms-lined', element.style === 'lined');
      record.node.style.gridTemplateColumns = (element.widths?.length ? element.widths : [0]).map(width => (width > 0 ? width + 'px' : 'minmax(0, 1fr)')).join(' ');
    }
  },
  text: {
    make: element => made(element.style === 'bold' ? 'b' : ['plain', 'small'].includes(element.style) ? 'span' : 'div'),
    update: ({ node }, element) => {
      node.className = (textClass[element.style] || '') + (element.hints ? ' ms-hints' : '');
      setText(node, element.text);
      setTip(node, element.tip);
      node.style.color = element.color || '';
    }
  },
  button: {
    make(element, record, report) {
      const node = made('button');
      node.onclick = event => {
        if (record.element.copy !== undefined) navigator.clipboard?.writeText(record.element.copy).catch(() => {});
        report(record.element.click, record.element.value, event.shiftKey);
      };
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
      node.dataset.tip = ownLine(element.tip || '');
      node.setAttribute('aria-label', ownLine(element.tip || ''));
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
        node.replaceChildren(...element.options.map(option => Object.assign(new Option(ownLine(option.text)), { title: ownLine(option.tip ?? '') })));
      }
      node.selectedIndex = Math.max(0, element.options.findIndex(option => option.value === element.value));
      setTip(node, element.tip);
      node.setAttribute('aria-label', ownLine(element.tip || ''));
    }
  },
  slider: {
    make(element, record, report, screens) {
      const node = made('label', 'ms-slider');
      record.label = node.appendChild(made('span'));
      record.input = node.appendChild(made('input'));
      record.input.type = 'range';
      const { input } = record,
        send = () => {
          clearTimeout(record.waiting);
          record.waiting = 0;
          report(record.element.change, +input.value);
        },
        pause = screens.game.setup?.net ? LIVE_PAUSE.shared : LIVE_PAUSE.alone;
      input.onpointerdown = () => (record.held = true);
      input.oninput = () => {
        if (record.element.live) record.waiting ||= setTimeout(send, pause);
      };
      input.onchange = () => {
        record.held = false;
        send();
      };
      input.onpointerup = input.onpointercancel = () => (record.held = false);
      record.release = () => clearTimeout(record.waiting);
      return node;
    },
    update(record, element) {
      const { input } = record;
      setText(record.label, element.text);
      setTip(record.node, element.tip);
      Object.assign(input, { min: element.low, max: element.high, step: element.step });
      // the script's answer can be older than where the player holds it now
      if (!record.held) input.value = element.value;
    }
  },
  model: scene('ms-model', () => import('./modelview.js').then(module => module.ModelView)),
  plan: scene('ms-plan', () => import('./planview.js').then(module => module.PlanView)),
  diagram: {
    make(element, record) {
      const node = made('div', 'ms-diagram');
      record.lines = node.appendChild(document.createElementNS(SVG, 'svg'));
      record.over = node.appendChild(made('div', 'ms-nodes'));
      return node;
    },
    update(record, element) {
      record.node.classList.toggle('ms-off', !!element.disabled);
      drawLines(record, element);
    },
    holds: record => record.over
  },
  node: {
    make(element, record, report) {
      const node = made('button');
      record.title = node.appendChild(made('span'));
      record.note = node.appendChild(made('small'));
      record.bar = node.appendChild(made('i'));
      node.onclick = () => report(record.element.click, record.element.value);
      return node;
    },
    update(record, element) {
      const { node } = record,
        { width, height } = sizeOfNode(element);
      node.className = 'ms-node ms-' + element.state;
      node.disabled = !!element.disabled || element.state === 'heading' || (element.state === 'locked' && element.click === undefined);
      Object.assign(node.style, { left: element.x + 'px', top: element.y + 'px', width: width + 'px', height: height + 'px' });
      setText(record.title, element.text);
      setText(record.note, element.note);
      setTip(node, element.tip);
      record.bar.style.width = 100 * Math.min(1, Math.max(0, element.progress || 0)) + '%';
    }
  },
  stepper: {
    make(element, record, report) {
      const node = made('div', 'ms-stepper'),
        button = (sign, by) => {
          const control = node.appendChild(made('button', 'ms-btn ms-square'));
          control.textContent = sign;
          control.onclick = () => {
            const { low, high, step, value } = record.element,
              next = Math.min(high, Math.max(low, (value || 0) + by * step));
            if (next !== value) report(record.element.change, next);
          };
          return control;
        };
      record.label = node.appendChild(made('span'));
      record.less = button('−', -1);
      record.number = node.appendChild(made('b'));
      record.more = button('+', 1);
      record.note = node.appendChild(made('small'));
      return node;
    },
    update(record, element) {
      setText(record.label, element.text);
      setText(record.number, (element.value > 0 && element.low < 0 ? '+' : '') + (element.value ?? 0));
      record.number.style.color = element.color || '';
      setText(record.note, element.note);
      record.less.disabled = element.disabled || element.value <= element.low;
      record.more.disabled = element.disabled || element.value >= element.high;
      setTip(record.node, element.tip);
    }
  },
  stat: {
    make(element, record) {
      const node = made('div', 'ms-number');
      record.label = node.appendChild(made('span'));
      record.text = node.appendChild(made('b'));
      return node;
    },
    update(record, element) {
      setText(record.label, element.label);
      setText(record.text, element.text);
      record.text.style.color = element.color || '';
      setTip(record.node, element.tip);
    }
  },
  bar: {
    make(element, record) {
      const node = made('div', 'ms-bar');
      record.fill = node.appendChild(made('div'));
      return node;
    },
    update(record, element) {
      record.fill.style.width = 100 * Math.min(1, Math.max(0, element.value || 0)) + '%';
      record.fill.style.background = element.color || '';
      setTip(record.node, element.tip);
    }
  },
  dot: {
    make(element, record) {
      const node = made('span', 'ms-dot');
      record.mark = node.appendChild(made('i'));
      record.text = node.appendChild(made('span'));
      return node;
    },
    update(record, element) {
      record.mark.style.background = element.color || '';
      setText(record.text, element.text);
      setTip(record.node, element.tip);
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
      record.reset.title = ownText('Back to the game value');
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
      record.node.className = 'ms-item' + (element.selected ? ' ms-on' : '') + (element.style === 'wrapped' ? ' ms-wrapped' : '');
      const plain = !element.icon && element.fallback === '';
      record.icon.hidden = plain;
      record.node.classList.toggle('ms-plain', plain);
      record.node.classList.toggle('ms-marked', plain && !!element.color && element.style !== 'wrapped');
      record.node.style.setProperty('--mark', element.color || '');
      if (!plain) showIcon(record.icon, element.icon, element.fallback ?? (element.text || '').slice(0, 2).toUpperCase());
      setText(record.title, element.text);
      setText(record.note, element.note);
      setTip(record.node, element.tip);
    }
  }
};

// How long a live slider waits between two reports. In multiplayer each goes to the host.
const LIVE_PAUSE = { alone: 16, shared: 150 };
const WIDE = new Set(['input', 'button', 'choice', 'text', 'bar']);
const FRAMES = { rail: 'ms-rail', pane: 'ms-pane', note: 'ms-note-top', menu: 'ms-menu', window: 'ms-pane ms-window', bar: 'ms-top-bar' };
const LOOK_VARS = { Accent: '--gold', Title: '--title', Highlight: '--high', Text: '--ink', Dim: '--dim', Line: '--line', Background: '--panel', Good: '--good', Bad: '--bad' };
const partsOf = screen => [
  ['header', screen.head, screen.headRecords],
  ['children', screen.body, screen.records],
  ['footer', screen.foot, screen.footRecords]
];
const HEADED = ['pane', 'window'];

const planIn = records => {
  for (const record of records) {
    const found = record.element.kind === 'plan' ? record.view : planIn(record.records);
    if (found) return found;
  }
  return null;
};
const fontsOf = names =>
  names
    .split(',')
    .map(name => name.trim())
    .filter(Boolean)
    .map(name => `"${name}"`)
    .join(', ');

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
    this.orders = new Map();
    this.dragged = new WeakMap();
    this.targets = new WeakMap();
    this.hinted = new WeakMap();
    this.hintLine = null;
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
    // under a window lies a sheet that takes the mouse, and the keys go to the window alone
    this.sheet = this.root.appendChild(made('div', 'ms-sheet'));
    this.sheet.hidden = true;
    this.sheet.onclick = () => {
      const open = this.topWindow();
      if (open && !open.data.stay) open.report(open.data.close);
    };
    this.keys = event => this.keyOverWindow(event);
    window.addEventListener('keydown', this.keys, true);
    this.root.addEventListener('pointerdown', event => this.startDrag(event));
    this.root.addEventListener('pointerover', event => this.showHint(event.target));
  }

  // The hint of the element under the mouse, in the line of its column that shows hints.
  showHint(target) {
    if (this.hintLine) setText(this.hintLine.node, this.hintLine.element.text);
    const button = target.closest?.('.ms-hinting'),
      node = button?.closest('.ms-column, .ms-body-column')?.querySelector('.ms-hints');
    this.hintLine = (node && this.hinted.get(node)) || null;
    if (this.hintLine) setText(node, this.hinted.get(button).element.hint);
  }

  topWindow() {
    return [...this.shown.values()].findLast(screen => screen.data.frame === 'window');
  }
  keyOverWindow(event) {
    const { game } = this,
      open = this.topWindow(),
      typing = event.target.matches?.('#modeScreens input'),
      choosing = event.target.matches?.('#modeScreens select');
    // the game's own dialogs can lie over the window
    if (!open || game.storyDialog?.opened || game.menus?.open || game.planetInfo?.open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (typing) event.target.blur();
      else open.report(open.data.escape ?? open.data.close);
    } else if (!typing && ['Delete', 'Backspace'].includes(event.key)) open.report(open.data.erase);
    // a plan has the keys of the whole window
    const planned = !typing && !choosing && planIn(open.records)?.key(event);
    if (planned || event.key === 'Escape' || !this.root.contains(event.target)) event.stopImmediatePropagation();
  }

  // ---- dragging an element with Drag onto a scene or another element that takes it ----

  startDrag(event) {
    const node = event.button === 0 && event.target.closest?.('.ms-drag'),
      dragged = node && this.dragged.get(node);
    if (!dragged) return;
    const start = { x: event.clientX, y: event.clientY };
    let ghost = null,
      over = null;
    const mark = target => {
      if (target === over) return;
      over?.node.classList.remove('ms-dropping');
      over = target;
      over?.node.classList.add('ms-dropping');
    };
    const move = at => {
      if (!ghost) {
        if (Math.hypot(at.clientX - start.x, at.clientY - start.y) < 5) return;
        ghost = made('div', 'ms-ghost');
        ghost.textContent = dragged.element.text;
        node.closest('.ms-pane, .ms-rail, .ms-menu')?.appendChild(ghost);
      }
      ghost.style.left = at.clientX + 12 + 'px';
      ghost.style.top = at.clientY + 8 + 'px';
      const target = document.elementFromPoint(at.clientX, at.clientY)?.closest?.('.ms-scene, .ms-takes');
      mark((target && target !== node && this.targets.get(target)) || null);
    };
    const end = at => {
      for (const [type, listener] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) window.removeEventListener(type, listener, true);
      if (!ghost) return;
      ghost.remove();
      const target = over;
      mark(null);
      // letting go is no click on what was dragged
      window.addEventListener('click', stopClick, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', stopClick, true));
      if (at.type !== 'pointerup' || !target) return;
      if (target.view) target.view.dropped?.(at, dragged.element.drag);
      else target.report(target.element.drop, dragged.element.drag, target.element.value);
    };
    const stopClick = click => click.stopImmediatePropagation();
    for (const [type, listener] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) window.addEventListener(type, listener, true);
  }

  // Colours, font and size a mod gave its screen.
  dress(node, look = {}) {
    for (const [name, variable] of Object.entries(LOOK_VARS)) {
      if (look[name]) node.style.setProperty(variable, look[name]);
      else node.style.removeProperty(variable);
    }
    if (look.Accent) node.style.setProperty('--gold-hi', look.Accent);
    else node.style.removeProperty('--gold-hi');
    node.style.fontFamily = look.Font ? `${fontsOf(look.Font)}, "Segoe UI", Arial, sans-serif` : '';
    node.style.fontSize = look.Size ? look.Size + 'px' : '';
    node.classList.toggle('ms-flat', !!look.Flat);
  }

  show(mode, id, data) {
    const key = mode + ':' + id;
    if (data?.order || this.orders.has(key)) return this.showOrder(mode, key, data?.order);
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
    this.dress(node, data.look);
    if (screen.title) {
      setText(screen.title, data.title);
      setText(screen.note, data.note);
      screen.foot.hidden = !data.footer?.length;
    }
    if (screen.part !== data.part) {
      screen.part = data.part;
      this.sync(screen.body, screen.records, [], screen.report);
      node.scrollTop = 0;
    }
    for (const [part, parent, records] of partsOf(screen)) if (parent) this.sync(parent, records, data[part] || [], screen.report);
    this.noteOpen();
    if (data.frame === 'menu') {
      // the click that opens a menu is not a click beside it
      const click = window.event instanceof MouseEvent ? window.event : null;
      screen.openedBy = click;
      if (click) this.pointer = { x: click.clientX, y: click.clientY };
      this.placeAtPointer(node);
    }
  }

  showOrder(mode, key, order) {
    if (!order) {
      this.orders.get(key).remove();
      this.orders.delete(key);
      return;
    }
    if (!this.orders.has(key)) this.orders.set(key, new OrderButton(this.game, this.root));
    this.orders.get(key).show(order, (number, ...values) => this.game.modeInput(mode, number, values));
  }

  frame() {
    for (const button of this.orders.values()) button.frame();
  }

  noteOpen() {
    const frames = [...this.shown.values()].map(screen => screen.data.frame);
    this.root.classList.toggle('ms-open', frames.some(frame => HEADED.includes(frame)));
    this.game.screenCovers = frames.includes('window');
    this.sheet.hidden = !this.game.screenCovers;
    this.root.classList.toggle('ms-covers', this.game.screenCovers);
  }

  make(mode, data) {
    const node = made('div', FRAMES[data.frame]),
      screen = { node, body: node, records: [], headRecords: [], footRecords: [], data, part: data.part };
    screen.report = (callback, ...values) => {
      if (callback !== undefined) this.game.modeInput(mode, callback, values);
    };
    if (HEADED.includes(data.frame)) {
      const head = node.appendChild(made('div', 'ms-pane-head'));
      screen.title = head.appendChild(made('h2', 'ms-h2'));
      screen.note = head.appendChild(made('span', 'ms-head-note'));
      screen.head = head.appendChild(made('div', 'ms-head-parts'));
      const close = head.appendChild(made('button', 'ms-close'));
      close.textContent = '×';
      close.title = ownText('Close (Esc)');
      close.onclick = () => screen.report(screen.data.close);
      screen.body = node.appendChild(made('div', 'ms-body-column'));
      screen.foot = node.appendChild(made('div', 'ms-foot'));
    }
    // rails stay left of the panels, whichever is shown first
    if (data.frame === 'rail') this.root.prepend(node);
    else this.root.appendChild(node);
    return screen;
  }

  take(key, screen) {
    this.preview?.hide();
    for (const [, , records] of partsOf(screen)) release(records);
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
        record = records[index] = { element, records: [], report };
        record.node = KINDS[element.kind].make(element, record, report, this);
        if (old) old.replaceWith(record.node);
        else parent.appendChild(record.node);
        if (element.kind === 'item') this.bindPreview(record);
        this.bindRightClick(record);
      }
      record.element = element;
      const kind = KINDS[element.kind];
      kind.update(record, element);
      if (WIDE.has(element.kind)) record.node.style.width = element.width ? element.width + 'px' : '';
      const takes = element.drop !== undefined && element.kind !== 'model';
      if (takes || element.kind === 'model' || element.kind === 'plan') this.targets.set(record.node, record);
      record.node.classList.toggle('ms-takes', takes);
      record.node.classList.toggle('ms-drag', element.drag !== undefined);
      if (element.drag !== undefined) this.dragged.set(record.node, record);
      record.node.classList.toggle('ms-hinting', element.hint !== undefined);
      if (element.hint !== undefined || element.hints) this.hinted.set(record.node, record);
      if (kind.holds) this.sync(kind.holds(record), record.records, element.children, report);
    });
    for (const record of records.splice(children.length)) {
      if (record === this.previewed) this.preview?.hide();
      release([record]);
      record.node.remove();
    }
    if (this.previewed && records.includes(this.previewed)) this.refreshPreview();
  }

  // On_Right_Click of an element. Without it the click goes on to what is around the element.
  bindRightClick(record) {
    if (['model', 'plan'].includes(record.element.kind)) return;
    record.node.addEventListener('contextmenu', event => {
      const { rightClick, value, disabled } = record.element;
      if (rightClick === undefined || disabled) return;
      event.preventDefault();
      event.stopPropagation();
      record.report(rightClick, value);
    });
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
    window.removeEventListener('keydown', this.keys, true);
    this.game.screenCovers = false;
    this.preview?.dispose();
    for (const button of this.orders.values()) button.remove();
    for (const screen of this.shown.values()) for (const [, , records] of partsOf(screen)) release(records);
    this.root.remove();
    this.shown.clear();
  }
}

export function showModeScreen(game, mode, id, data) {
  (game.modeScreens ||= new ModeScreens(game)).show(mode, id, data);
}
