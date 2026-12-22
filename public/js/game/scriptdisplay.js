// What the Lua script of a mod can put on the screen, in a battle and on the galaxy map: the objects HUD and Screen. A
// script only describes what should be there. The page draws the description (modehud.js, modescreens.js), so a frame
// costs no Lua.
import { ScreenBook } from './modescreendata.js';

const HUD_LIMIT = 200;
export const asNumber = (value, fallback = 0) => (Number.isFinite(+value) ? +value : fallback);
const rounded = value => Math.round(value * 1000) / 1000;
const between = (value, low, high) => Math.min(high, Math.max(low, value));

export class ScriptDisplay {
  // at(where) finds the place of a marker, playerId(player) the player an element is for, and absent(kind) answers for
  // functions that do not exist.
  constructor({ at, playerId, absent }) {
    this.at = at;
    this.playerId = playerId;
    this.absent = absent;
    this.hudChanged = false;
    this.screensChanged = new Map();
  }

  // What each script that shows something needs.
  static fields() {
    return { hud: new Map(), screens: new ScreenBook() };
  }

  objects(inst, more = {}) {
    return { HUD: this.hud(inst, more), Screen: this.screen(inst) };
  }

  options(options) {
    const extra = {};
    if (!options || typeof options !== 'object') return extra;
    if (typeof options.Color === 'string' && /^#[0-9a-f]{6}$/i.test(options.Color)) extra.color = options.Color;
    if (options.Size !== undefined) extra.size = between(asNumber(options.Size, 1), 0.5, 8);
    if (options.Width !== undefined) extra.width = between(asNumber(options.Width, 0.2), 0.01, 1);
    if (/^(left|center|right)$/i.test(options.Align || '')) extra.align = options.Align.toLowerCase();
    const player = this.playerId(options.Player);
    if (player !== undefined) extra.player = player;
    return extra;
  }

  hud(inst, more) {
    const placed = (x, y) => ({ x: rounded(asNumber(x)), y: rounded(asNumber(y)) });
    return {
      __wrap: true,
      __name: 'HUD',
      Text: (id, text, x, y, options) => this.put(inst, { kind: 'text', id: String(id), text: String(text ?? ''), ...placed(x, y), ...this.options(options) }),
      Bar: (id, fraction, x, y, options) => this.put(inst, { kind: 'bar', id: String(id), value: rounded(between(asNumber(fraction), 0, 1)), ...placed(x, y), ...this.options(options) }),
      Marker: (id, text, where, options) => {
        const at = this.at(where);
        if (at) this.put(inst, { kind: 'marker', id: String(id), text: String(text ?? ''), ...placed(at.x, at.y), z: rounded(at.z || 0), ...this.options(options) });
      },
      Remove: id => {
        for (const kind of ['text', 'bar', 'marker']) if (inst.hud.delete(kind + ':' + id)) this.hudChanged = true;
      },
      Clear: () => {
        if (inst.hud.size) this.hudChanged = true;
        inst.hud.clear();
      },
      ...more,
      __missing: this.absent('HUD')
    };
  }

  screen(inst) {
    return {
      __wrap: true,
      __name: 'Screen',
      Show: (id, table) => {
        if (!table || typeof table !== 'object') throw new Error('Screen.Show needs a name and a table');
        this.showScreen(inst, String(id), table);
      },
      Hide: id => this.showScreen(inst, String(id), null),
      __missing: this.absent('Screen')
    };
  }

  showScreen(inst, id, table) {
    const data = table ? inst.screens.read(id, table) : null;
    if (!table) inst.screens.drop(id);
    this.screensChanged.set(inst.mode.id + ':' + id, { mode: inst.mode.id, id, data });
  }

  // Two scripts may use the same id, so each element carries the script it belongs to.
  put(inst, described) {
    const element = { ...described, owner: inst.mode.id };
    const key = element.kind + ':' + element.id,
      before = inst.hud.get(key);
    if (!before && inst.hud.size >= HUD_LIMIT) return;
    if (before && Object.keys(element).every(field => before[field] === element[field]) && Object.keys(before).length === Object.keys(element).length) return;
    inst.hud.set(key, element);
    this.hudChanged = true;
  }

  // Puts back the HUD of a save.
  restore(inst, elements) {
    inst.hud = new Map(elements.map(element => [element.kind + ':' + element.id, element]));
    this.hudChanged = true;
  }

  // Sends the page what changed on the screen.
  flush(game, running, shown) {
    if (this.hudChanged) {
      this.hudChanged = false;
      const elements = running.flatMap(inst => [...inst.hud.values()]);
      shown?.(elements);
      game.modeHud?.(elements);
    }
    if (!this.screensChanged.size) return;
    const changed = [...this.screensChanged.values()];
    this.screensChanged.clear();
    for (const { mode, id, data } of changed) game.modeScreen?.(mode, id, data);
  }
}
