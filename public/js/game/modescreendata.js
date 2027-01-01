// Turns the tables a mode's Lua script hands to Screen.Show into plain data the page can draw, and keeps the script's
// functions here: the page gets a number for each and sends that number back when the player uses the element. The page
// can so be on another thread than the script.
//
//   Screen.Show("Tools", { Frame = "Pane", Title = "Teams", On_Close = Close,
//     { Type = "Button", Text = "Add team", On_Click = Add_Team, Value = 3 } })
//
// The elements a table holds are its list part, so rows and lists nest.
import { LuaRef } from '../lua.js';
import { RUN_KINDS, cleanRun } from './keptruns.js';
import { SCENE_KINDS, cleanScene } from './scenedata.js';

const FRAMES = ['pane', 'rail', 'note', 'menu', 'window', 'bar', 'order'];
const HOLDERS = ['row', 'chips', 'grid', 'list', 'card', 'links', 'swatches', 'crumbs', 'heading', 'entry', 'footer', 'line', 'columns', 'column', 'table'];
const KINDS = new Set([...HOLDERS, 'text', 'button', 'tool', 'divider', 'strip', 'swatch', 'toggle', 'choice', 'input', 'field', 'item', 'slider', 'stepper', 'stat', 'bar', 'dot', 'model', 'plan', 'diagram', 'node']);
// Elements that draw something and can hold others on top of it.
const SCENES = ['model', 'plan', 'diagram'];
const holds = kind => HOLDERS.includes(kind) || SCENES.includes(kind);
const LOOK_COLORS = ['Accent', 'Title', 'Highlight', 'Text', 'Dim', 'Line', 'Background', 'Good', 'Bad'];
const NODE_STATES = ['ready', 'done', 'active', 'locked', 'heading'];
const COLUMN_LIMIT = 20;
const DROP_VALUES = 5;
const POINT_LIMIT = 300;
const UNIT_LIMIT = 200;
const ELEMENT_LIMIT = 5000;
const OPTION_LIMIT = 100000; // those of every list of a screen together
const lower = value => String(value ?? '').toLowerCase();
const text = value => (value === undefined ? undefined : String(value));
const plainValue = value => (['string', 'number', 'boolean'].includes(typeof value) ? value : undefined);
const colorOf = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? value : undefined);
const finite = value => (Number.isFinite(value) ? value : undefined);
const lookColor = value => (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value || '') ? value : undefined);
// How a screen looks: only colours, a font by its name and a size, so nothing of it can reach outside the screen.
function lookOf(wanted) {
  if (!wanted || typeof wanted !== 'object') return undefined;
  const look = {};
  for (const name of LOOK_COLORS) if (lookColor(wanted[name])) look[name] = wanted[name];
  // several fonts, with commas between them: the first one the player has is used
  if (/^[\w ,'-]{1,120}$/.test(typeof wanted.Font === 'string' ? wanted.Font : '')) look.Font = wanted.Font;
  if (Number.isFinite(wanted.Size)) look.Size = Math.min(20, Math.max(9, wanted.Size));
  look.Flat = wanted.Flat === true;
  return look;
}
const childrenOf = table =>
  Array.isArray(table)
    ? table
    : Object.keys(table)
        .filter(key => /^\d+$/.test(key))
        .sort((a, b) => a - b)
        .map(key => table[key]);

// Frame = "Order": a button for some units, whose click asks for a target.
const ORDER_UNITS = 500;
const pieceFrom = piece => ({
  object: text(piece.Object?.__type?.name ?? piece.Object),
  text: text(piece.Text),
  x: finite(piece.X) ?? 0,
  y: finite(piece.Y) ?? 0,
  facing: finite(piece.Facing) ?? 0,
  color: colorOf(piece.Color),
  selected: piece.Selected === true,
  value: plainValue(piece.Value)
});
const orderRow = row => ({ id: row.id, count: finite(row.count) ?? 0, ready: finite(row.ready) ?? 0 });

export class ScreenBook {
  constructor() {
    this.functions = new Map();
    this.next = 1;
    this.orders = new Set();
  }

  // Whether a number stands for the function an order button calls with a target.
  isOrder(number) {
    return this.orders.has(number);
  }

  // The plain data of one screen; the functions of what it showed before are let go.
  read(id, table) {
    const kept = new Map();
    this.functions.set(id, kept);
    this.left = ELEMENT_LIMIT;
    const keep = value => {
      if (!(value instanceof LuaRef)) return undefined;
      kept.set(this.next, value);
      return this.next++;
    };
    const frame = lower(table.Frame);
    const order = frame === 'order' ? this.order(table, keep) : undefined;
    return {
      frame: FRAMES.includes(frame) ? frame : 'pane',
      title: text(table.Title),
      wide: table.Wide === true,
      stay: table.Stay_Open === true,
      // a panel that changes to another page starts at its top again
      part: text(table.Page ?? table.Title),
      close: keep(table.On_Close),
      escape: keep(table.On_Escape),
      erase: keep(table.On_Delete),
      look: lookOf(table.Look),
      note: text(table.Note),
      header: this.elements(table.Header || [], keep),
      footer: this.elements(table.Footer || [], keep),
      children: this.elements(table, keep),
      ...(order ? { order } : {})
    };
  }

  order(table, keep) {
    const target = keep(table.On_Target);
    // functions of earlier versions of this screen are gone
    for (const number of this.orders) if (!this.function(number)) this.orders.delete(number);
    if (target) this.orders.add(target);
    const units = childrenOf(table.Units || []).slice(0, ORDER_UNITS);
    return {
      text: text(table.Text) ?? '',
      prompt: text(table.Prompt) ?? '',
      target,
      units: units.map(row => orderRow({ id: row?.Unit?.__entity?.id, count: row?.Count, ready: row?.Ready_At })).filter(row => Number.isInteger(row.id))
    };
  }

  elements(table, keep) {
    const out = [];
    for (const entry of childrenOf(table)) {
      if (!entry || typeof entry !== 'object') continue;
      const kind = lower(entry.Type);
      if (!KINDS.has(kind)) throw new Error('Screen.Show: there is no element of the type ' + entry.Type);
      if (this.left-- <= 0) throw new Error(`Screen.Show: more than ${ELEMENT_LIMIT} elements`);
      const element = {
        kind,
        style: entry.Style === undefined ? undefined : lower(entry.Style),
        text: text(entry.Text),
        label: text(entry.Label),
        note: text(entry.Note),
        tip: text(entry.Tip),
        placeholder: text(entry.Placeholder),
        icon: text(entry.Icon),
        fallback: text(entry.Icon_Text),
        drawing: text(entry.Drawing),
        color: /^#[0-9a-f]{6}$/i.test(entry.Color || '') ? entry.Color : undefined,
        height: finite(entry.Height),
        width: finite(entry.Width),
        value: plainValue(entry.Value),
        on: entry.On === true,
        selected: entry.Selected === true,
        disabled: entry.Disabled === true,
        dashed: entry.Dashed === true,
        numeric: entry.Numeric === true,
        click: keep(entry.On_Click),
        rightClick: keep(entry.On_Right_Click),
        change: keep(entry.On_Change),
        typing: kind === 'input' ? keep(entry.On_Change) : undefined,
        commit: keep(entry.On_Commit),
        reset: keep(entry.On_Reset),
        drop: keep(entry.On_Drop)
      };
      if (kind === 'choice')
        element.options = childrenOf(entry.Options || []).map(option => ({
          text: String(option?.Text ?? option),
          value: plainValue(option?.Value ?? option?.Text ?? option),
          ...(option?.Tip === undefined ? {} : { tip: String(option.Tip) })
        }));
      if (entry.Hint !== undefined) element.hint = text(entry.Hint);
      if (entry.Hints === true) element.hints = true;
      if (entry.Live === true) element.live = true;
      if (entry.Loading !== undefined) element.loading = text(entry.Loading);
      if (entry.Missing !== undefined) element.missing = text(entry.Missing);
      if (entry.Drag !== undefined) element.drag = plainValue(entry.Drag);
      if (entry.Copy !== undefined) element.copy = text(entry.Copy);
      if (kind === 'slider' || kind === 'stepper') Object.assign(element, { low: finite(entry.Low) ?? 0, high: finite(entry.High) ?? 100, step: finite(entry.Step) ?? 1 });
      if (kind === 'model') {
        element.object = text(entry.Object?.__type?.name ?? entry.Object);
        element.arrow = entry.Arrow === true;
        element.place = keep(entry.On_Place);
        element.units = childrenOf(entry.Units || []).slice(0, UNIT_LIMIT).map(pieceFrom);
        element.points = childrenOf(entry.Points || [])
          .slice(0, POINT_LIMIT)
          .map(point => ({
            part: text(point.Hardpoint?.__type?.name ?? point.Hardpoint),
            x: finite(point.X) ?? 0,
            y: finite(point.Y) ?? 0,
            z: finite(point.Z) ?? 0,
            yaw: finite(point.Yaw),
            arc: finite(point.Arc),
            color: colorOf(point.Color),
            small: point.Small === true,
            selected: point.Selected === true,
            value: plainValue(point.Value)
          }));
      }
      if (kind === 'table') element.widths = childrenOf(entry.Widths || []).slice(0, COLUMN_LIMIT).map(width => finite(width) ?? 0);
      if (kind === 'plan')
        Object.assign(element, {
          range: finite(entry.Range),
          grid: finite(entry.Grid),
          top: text(entry.Top),
          bottom: text(entry.Bottom),
          move: keep(entry.On_Move),
          turn: keep(entry.On_Turn),
          area: keep(entry.On_Area),
          pieces: childrenOf(entry.Pieces || []).slice(0, POINT_LIMIT).map(pieceFrom)
        });
      if (kind === 'node')
        Object.assign(element, {
          name: text(entry.Name),
          from: text(entry.From),
          above: lower(entry.Enter) === 'top',
          x: finite(entry.X) ?? 0,
          y: finite(entry.Y) ?? 0,
          state: NODE_STATES.includes(lower(entry.State)) ? lower(entry.State) : 'ready',
          progress: finite(entry.Progress)
        });
      if (entry.Preview?.Type) element.preview = { type: String(entry.Preview.Type.__type?.name ?? entry.Preview.Type), player: (entry.Preview.Team ?? 0) - 1, era: entry.Preview.Era ?? null };
      if (holds(kind)) element.children = this.elements(entry, keep);
      out.push(element);
    }
    return out;
  }

  names() {
    return [...this.functions.keys()];
  }

  drop(id) {
    this.functions.delete(id);
  }

  function(number) {
    for (const kept of this.functions.values()) if (kept.has(number)) return kept.get(number);
    return null;
  }
}

// ---- screens that come from another machine, and what comes back for them ----

const TEXTS = ['style', 'text', 'label', 'note', 'tip', 'placeholder', 'icon', 'fallback', 'drawing', 'copy', 'hint', 'loading', 'missing'];
const FLAGS = ['on', 'selected', 'disabled', 'dashed', 'numeric', 'hints', 'live'];
const CALLS = ['click', 'rightClick', 'change', 'typing', 'commit', 'reset', 'place', 'drop', 'move', 'turn', 'area'];
const HUD_KINDS = ['text', 'bar', 'marker', 'unitbar', 'value'];
export const TEXT_LIMIT = 4000;
const NEST_LIMIT = 20;
const textOf = value => (typeof value === 'string' ? value.slice(0, TEXT_LIMIT) : undefined);
const callOf = value => (Number.isSafeInteger(value) ? value : undefined);
const pointOf = point => ({
  part: textOf(point?.part),
  x: finite(point?.x) ?? 0,
  y: finite(point?.y) ?? 0,
  z: finite(point?.z) ?? 0,
  yaw: finite(point?.yaw),
  arc: finite(point?.arc),
  color: colorOf(point?.color),
  small: point?.small === true,
  selected: point?.selected === true,
  value: plainValue(point?.value)
});
const pieceOf = piece => ({
  object: textOf(piece?.object),
  text: textOf(piece?.text),
  x: finite(piece?.x) ?? 0,
  y: finite(piece?.y) ?? 0,
  facing: finite(piece?.facing) ?? 0,
  color: colorOf(piece?.color),
  selected: piece?.selected === true,
  value: plainValue(piece?.value)
});
const listOf = value => (Array.isArray(value) ? value : []);
const optionOf = option => ({ text: textOf(option?.text) ?? '', value: plainValue(option?.value), ...(option?.tip === undefined ? {} : { tip: textOf(option.tip) }) });

function cleanChild(element, left, depth) {
  if (!KINDS.has(element?.kind) || depth > NEST_LIMIT || left.count-- <= 0) return null;
  const clean = { kind: element.kind, color: colorOf(element.color), value: plainValue(element.value), height: Number.isFinite(element.height) ? element.height : undefined };
  for (const name of TEXTS) clean[name] = textOf(element[name]);
  for (const name of FLAGS) clean[name] = element[name] === true;
  for (const name of CALLS) clean[name] = callOf(element[name]);
  clean.width = finite(element.width);
  if (element.drag !== undefined) clean.drag = plainValue(element.drag);
  if (element.kind === 'slider' || element.kind === 'stepper') Object.assign(clean, { low: finite(element.low) ?? 0, high: finite(element.high) ?? 100, step: finite(element.step) ?? 1 });
  if (element.kind === 'model') Object.assign(clean, { object: textOf(element.object), arrow: element.arrow === true, points: listOf(element.points).slice(0, POINT_LIMIT).map(pointOf), units: listOf(element.units).slice(0, UNIT_LIMIT).map(pieceOf) });
  if (element.kind === 'table') clean.widths = listOf(element.widths).slice(0, COLUMN_LIMIT).map(width => finite(width) ?? 0);
  if (element.kind === 'plan')
    Object.assign(clean, {
      range: finite(element.range),
      grid: finite(element.grid),
      top: textOf(element.top),
      bottom: textOf(element.bottom),
      pieces: listOf(element.pieces).slice(0, POINT_LIMIT).map(pieceOf)
    });
  if (element.kind === 'node')
    Object.assign(clean, {
      name: textOf(element.name),
      from: textOf(element.from),
      above: element.above === true,
      x: finite(element.x) ?? 0,
      y: finite(element.y) ?? 0,
      state: NODE_STATES.includes(element.state) ? element.state : 'ready',
      progress: finite(element.progress)
    });
  if (element.kind === 'choice') {
    clean.options = listOf(element.options)
      .slice(0, ELEMENT_LIMIT)
      .map(option => (typeof option === 'number' ? left.shared[option] : optionOf(option)))
      .filter(Boolean);
    if ((left.options -= clean.options.length) < 0) return null;
  }
  if (holds(element.kind)) clean.children = cleanChildren(element.children, left, depth + 1);
  return clean;
}
const cleanChildren = (children, left, depth) => listOf(children).map(child => cleanChild(child, left, depth)).filter(Boolean);
// A screen as it is sent to another machine: an option that several choices offer goes along once, and those choices have
// its number in its place.
export function packScreen(data) {
  const options = [],
    numbers = new Map(),
    numberOf = option => {
      const text = JSON.stringify(option);
      if (!numbers.has(text)) numbers.set(text, options.push(option) - 1);
      return numbers.get(text);
    },
    pack = element => {
      const children = element.children && { children: element.children.map(pack) };
      if (element.kind !== 'choice') return children ? { ...element, ...children } : element;
      return { ...element, options: element.options.map(numberOf) };
    },
    part = children => children && { children: children.map(pack) };
  const packed = { ...data, ...part(data.children) };
  for (const name of ['header', 'footer']) if (data[name]) packed[name] = data[name].map(pack);
  return options.length ? { ...packed, options } : packed;
}

const cleanOrder = order => ({
  text: textOf(order?.text) ?? '',
  prompt: textOf(order?.prompt) ?? '',
  target: callOf(order?.target),
  units: listOf(order?.units)
    .slice(0, ORDER_UNITS)
    .filter(row => Number.isInteger(row?.id))
    .map(orderRow)
});

export function cleanScreen(data) {
  const left = {
    count: ELEMENT_LIMIT,
    options: OPTION_LIMIT,
    shared: listOf(data.options).slice(0, OPTION_LIMIT).map(optionOf)
  };
  return {
    frame: FRAMES.includes(data.frame) ? data.frame : 'pane',
    title: textOf(data.title),
    note: textOf(data.note),
    wide: data.wide === true,
    stay: data.stay === true,
    part: textOf(data.part),
    close: callOf(data.close),
    escape: callOf(data.escape),
    erase: callOf(data.erase),
    look: lookOf(data.look),
    ...(data.frame === 'order' ? { order: cleanOrder(data.order) } : {}),
    header: cleanChildren(data.header, left, 0),
    footer: cleanChildren(data.footer, left, 0),
    children: cleanChildren(data.children, left, 0)
  };
}

// A HUD element, a part of the scene or a run, or null for something that is neither.
export function cleanElement(element) {
  if (SCENE_KINDS.includes(element?.kind)) return cleanScene(element);
  if (RUN_KINDS.includes(element?.kind)) return cleanRun(element);
  if (!HUD_KINDS.includes(element?.kind) || ![element.x, element.y].every(Number.isFinite)) return null;
  const number = name => (Number.isFinite(element[name]) ? { [name]: element[name] } : {});
  return {
    kind: element.kind,
    id: String(element.id),
    owner: String(element.owner),
    text: textOf(element.text),
    x: element.x,
    y: element.y,
    z: 0,
    ...number('z'),
    ...number('value'),
    ...number('size'),
    ...number('width'),
    ...number('unit'),
    ...number('parts'),
    color: colorOf(element.color),
    align: ['left', 'center', 'right'].includes(element.align) ? element.align : undefined
  };
}

// The functions a screen can call, by number, each with what the element can send along.
export function inputsOf(data) {
  const inputs = new Map();
  const note = (number, first) => {
    if (number !== undefined) inputs.set(number, first);
  };
  const all = [...(data.header || []), ...data.children, ...(data.footer || [])],
    dragged = new Set();
  const findDragged = element => {
    if (element.drag !== undefined) dragged.add(element.drag);
    element.children?.forEach(findDragged);
  };
  all.forEach(findDragged);
  const numbers = count => (first, values) => values.length === count && values.every(Number.isFinite);
  const visit = element => {
    const own = value => value === element.value,
      shown = value => [...element.points, ...(element.units || [])].some(entry => entry.value === value);
    // a button that cannot be used sends nothing
    if (element.kind === 'model') note(element.click, shown);
    else if (element.kind === 'plan') note(element.click, value => element.pieces.some(piece => piece.value === value));
    else if (!element.disabled && element.state !== 'heading') note(element.click, own);
    note(element.place, (first, values) => values.length === 4 && values.slice(0, 3).every(Number.isFinite) && typeof values[3] === 'boolean');
    note(element.move, numbers(2));
    note(element.turn, numbers(1));
    note(element.area, (first, values) => values.length === 5 && values.slice(0, 4).every(Number.isFinite) && typeof values[4] === 'boolean');
    if (element.kind !== 'model') note(element.drop, (value, values) => !element.disabled && dragged.has(value) && values.length <= 2 && values[1] === element.value);
    else note(element.drop, (value, [, point, ...place]) => dragged.has(value) && (point !== undefined ? shown(point) : place.length === 3 && place.every(Number.isFinite) || !place.length));
    if (!element.disabled) note(element.rightClick, own);
    note(element.reset, own);
    if (element.kind === 'choice') note(element.change, value => element.options.some(option => option.value === value));
    else if (element.kind === 'slider' || element.kind === 'stepper') note(element.change, value => Number.isFinite(value) && value >= element.low && value <= element.high);
    else if (element.kind === 'toggle') note(element.change, value => typeof value === 'boolean');
    else note(element.change, value => typeof value === 'string');
    note(element.typing, value => typeof value === 'string');
    note(element.commit, value => typeof value === 'string');
    element.children?.forEach(visit);
  };
  for (const call of [data.close, data.escape, data.erase]) note(call, value => value === undefined);
  note(data.order?.target, (first, values) => values.length === 2 && Number.isSafeInteger(first) && /^\d+(,\d+)*$/.test(values[1]));
  all.forEach(visit);
  return inputs;
}

// Whether another machine may call a function with these values. JSON turns a missing value into null.
export function acceptedInput(first, values) {
  if (!Array.isArray(values) || values.length > DROP_VALUES) return false;
  values.forEach((value, index) => {
    if (value === null) values[index] = undefined;
  });
  if (!values.every(value => value === undefined || (plainValue(value) !== undefined && !(typeof value === 'string' && value.length > TEXT_LIMIT)))) return false;
  return first(values[0], values);
}
