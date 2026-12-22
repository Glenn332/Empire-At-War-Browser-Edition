// Turns the tables a mode's Lua script hands to Screen.Show into plain data the page can draw, and keeps the script's
// functions here: the page gets a number for each and sends that number back when the player uses the element. The page
// can so be on another thread than the script.
//
//   Screen.Show("Tools", { Frame = "Pane", Title = "Teams", On_Close = Close,
//     { Type = "Button", Text = "Add team", On_Click = Add_Team, Value = 3 } })
//
// The elements a table holds are its list part, so rows and lists nest.
import { LuaRef } from '../lua.js';

const FRAMES = ['pane', 'rail', 'note', 'menu', 'window'];
const HOLDERS = ['row', 'chips', 'grid', 'list', 'card', 'links', 'swatches', 'crumbs', 'heading', 'entry', 'footer', 'line', 'columns', 'column'];
const KINDS = new Set([...HOLDERS, 'text', 'button', 'tool', 'divider', 'strip', 'swatch', 'toggle', 'choice', 'input', 'field', 'item', 'slider', 'model']);
const POINT_LIMIT = 300;
const ELEMENT_LIMIT = 5000;
const lower = value => String(value ?? '').toLowerCase();
const text = value => (value === undefined ? undefined : String(value));
const plainValue = value => (['string', 'number', 'boolean'].includes(typeof value) ? value : undefined);
const colorOf = value => (/^#[0-9a-f]{6}$/i.test(value || '') ? value : undefined);
const finite = value => (Number.isFinite(value) ? value : undefined);
const childrenOf = table =>
  Array.isArray(table)
    ? table
    : Object.keys(table)
        .filter(key => /^\d+$/.test(key))
        .sort((a, b) => a - b)
        .map(key => table[key]);

export class ScreenBook {
  constructor() {
    this.functions = new Map();
    this.next = 1;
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
    return {
      frame: FRAMES.includes(frame) ? frame : 'pane',
      title: text(table.Title),
      wide: table.Wide === true,
      // a panel that changes to another page starts at its top again
      part: text(table.Page ?? table.Title),
      close: keep(table.On_Close),
      children: this.elements(table, keep)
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
        change: keep(entry.On_Change),
        typing: kind === 'input' ? keep(entry.On_Change) : undefined,
        commit: keep(entry.On_Commit),
        reset: keep(entry.On_Reset)
      };
      if (kind === 'choice')
        element.options = childrenOf(entry.Options || []).map(option => ({ text: String(option?.Text ?? option), value: plainValue(option?.Value ?? option?.Text ?? option) }));
      if (kind === 'slider') Object.assign(element, { low: finite(entry.Low) ?? 0, high: finite(entry.High) ?? 100, step: finite(entry.Step) ?? 1 });
      if (kind === 'model') {
        element.object = text(entry.Object?.__type?.name ?? entry.Object);
        element.place = keep(entry.On_Place);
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
            selected: point.Selected === true,
            value: plainValue(point.Value)
          }));
      }
      if (entry.Preview?.Type) element.preview = { type: String(entry.Preview.Type.__type?.name ?? entry.Preview.Type), player: (entry.Preview.Team ?? 0) - 1, era: entry.Preview.Era ?? null };
      if (HOLDERS.includes(kind)) element.children = this.elements(entry, keep);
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

const TEXTS = ['style', 'text', 'label', 'note', 'tip', 'placeholder', 'icon', 'fallback', 'drawing'];
const FLAGS = ['on', 'selected', 'disabled', 'dashed', 'numeric'];
const CALLS = ['click', 'change', 'typing', 'commit', 'reset', 'place'];
const HUD_KINDS = ['text', 'bar', 'marker'];
const TEXT_LIMIT = 4000;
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
  selected: point?.selected === true,
  value: plainValue(point?.value)
});
const optionOf = option => ({ text: textOf(option?.text) ?? '', value: plainValue(option?.value) });

function cleanChild(element, left, depth) {
  if (!KINDS.has(element?.kind) || depth > NEST_LIMIT || left.count-- <= 0) return null;
  const clean = { kind: element.kind, color: colorOf(element.color), value: plainValue(element.value), height: Number.isFinite(element.height) ? element.height : undefined };
  for (const name of TEXTS) clean[name] = textOf(element[name]);
  for (const name of FLAGS) clean[name] = element[name] === true;
  for (const name of CALLS) clean[name] = callOf(element[name]);
  clean.width = finite(element.width);
  if (element.kind === 'slider') Object.assign(clean, { low: finite(element.low) ?? 0, high: finite(element.high) ?? 100, step: finite(element.step) ?? 1 });
  if (element.kind === 'model') Object.assign(clean, { object: textOf(element.object), points: (Array.isArray(element.points) ? element.points : []).slice(0, POINT_LIMIT).map(pointOf) });
  if (element.kind === 'choice') clean.options = (Array.isArray(element.options) ? element.options : []).slice(0, ELEMENT_LIMIT).map(optionOf);
  if (HOLDERS.includes(element.kind)) clean.children = cleanChildren(element.children, left, depth + 1);
  return clean;
}
const cleanChildren = (children, left, depth) => (Array.isArray(children) ? children : []).map(child => cleanChild(child, left, depth)).filter(Boolean);

export const cleanScreen = data => ({
  frame: FRAMES.includes(data.frame) ? data.frame : 'pane',
  title: textOf(data.title),
  wide: data.wide === true,
  part: textOf(data.part),
  close: callOf(data.close),
  children: cleanChildren(data.children, { count: ELEMENT_LIMIT }, 0)
});

// A HUD element, or null for something that is none.
export function cleanElement(element) {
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
  const visit = element => {
    const own = value => value === element.value;
    // a button that cannot be used sends nothing
    if (element.kind === 'model') note(element.click, value => element.points.some(point => point.value === value));
    else if (!element.disabled) note(element.click, own);
    note(element.place, (x, place) => place.length === 3 && place.every(Number.isFinite));
    note(element.reset, own);
    if (element.kind === 'choice') note(element.change, value => element.options.some(option => option.value === value));
    else if (element.kind === 'slider') note(element.change, value => Number.isFinite(value) && value >= element.low && value <= element.high);
    else if (element.kind === 'toggle') note(element.change, value => typeof value === 'boolean');
    else note(element.change, value => typeof value === 'string');
    note(element.typing, value => typeof value === 'string');
    note(element.commit, value => typeof value === 'string');
    element.children?.forEach(visit);
  };
  note(data.close, value => value === undefined);
  data.children.forEach(visit);
  return inputs;
}

// Whether another machine may call a function with these values. JSON turns a missing value into null.
export function acceptedInput(first, values) {
  if (!Array.isArray(values) || values.length > 3) return false;
  values.forEach((value, index) => {
    if (value === null) values[index] = undefined;
  });
  if (!values.every(value => value === undefined || (plainValue(value) !== undefined && !(typeof value === 'string' && value.length > TEXT_LIMIT)))) return false;
  return first(values[0], values);
}
