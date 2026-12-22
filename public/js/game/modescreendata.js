// Turns the tables a mode's Lua script hands to Screen.Show into plain data the page can draw, and keeps the script's
// functions here: the page gets a number for each and sends that number back when the player uses the element. The page
// can so be on another thread than the script.
//
//   Screen.Show("Tools", { Frame = "Pane", Title = "Teams", On_Close = Close,
//     { Type = "Button", Text = "Add team", On_Click = Add_Team, Value = 3 } })
//
// The elements a table holds are its list part, so rows and lists nest.
import { LuaRef } from '../lua.js';

const FRAMES = ['pane', 'rail', 'note', 'menu'];
const HOLDERS = ['row', 'chips', 'grid', 'list', 'card', 'links', 'swatches', 'crumbs', 'heading', 'entry', 'footer', 'line'];
const KINDS = new Set([...HOLDERS, 'text', 'button', 'tool', 'divider', 'strip', 'swatch', 'toggle', 'choice', 'input', 'field', 'item']);
const ELEMENT_LIMIT = 5000;
const lower = value => String(value ?? '').toLowerCase();
const text = value => (value === undefined ? undefined : String(value));
const plainValue = value => (['string', 'number', 'boolean'].includes(typeof value) ? value : undefined);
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
        height: Number.isFinite(entry.Height) ? entry.Height : undefined,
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
      if (entry.Preview?.Type) element.preview = { type: String(entry.Preview.Type.__type?.name ?? entry.Preview.Type), player: (entry.Preview.Team ?? 0) - 1, era: entry.Preview.Era ?? null };
      if (HOLDERS.includes(kind)) element.children = this.elements(entry, keep);
      out.push(element);
    }
    return out;
  }

  drop(id) {
    this.functions.delete(id);
  }

  function(number) {
    for (const kept of this.functions.values()) if (kept.has(number)) return kept.get(number);
    return null;
  }
}
