// What the Lua script of a mod can put on the screen, in a battle and on the galaxy map: the objects HUD and Screen. A
// script only describes what should be there. The page draws the description (modehud.js, modescreens.js), so a frame
// costs no Lua.
import { ScreenBook, TEXT_LIMIT } from './modescreendata.js';

const SCREEN_DEPTH = 20;
const HUD_LIMIT = 200;
const HUD_KINDS = ['text', 'bar', 'marker', 'unitbar', 'value'];
const MOST_PARTS = 40;
const FOR_PLAYER = '\n';
export const asNumber = (value, fallback = 0) => (Number.isFinite(+value) ? +value : fallback);
// a value has one name for all players, though each can have another
const valueId = (id, player) => [id, player].filter(part => part !== undefined).join(FOR_PLAYER);
export const valueName = id => id.split(FOR_PLAYER)[0];
const rounded = value => Math.round(value * 1000) / 1000;
const personOf = value => (Number.isInteger(value) ? value : undefined);
const between = (value, low, high) => Math.min(high, Math.max(low, value));

export class ScriptDisplay {
  // at(where) finds the place of a marker, playerId(player) the player an element is for, and absent(kind) answers for
  // functions that do not exist.
  // user() is the player whose click a function of a screen answers, and person() which of the people who play that side
  // together it was, a number, or undefined where a side has no more than one.
  constructor({ at, playerId, absent, user, person = () => undefined }) {
    this.at = at;
    this.playerId = playerId;
    this.absent = absent;
    this.user = user;
    this.person = person;
    this.hudChanged = false;
    this.screensChanged = new Map();
    this.toldLong = new Set(); // elements whose text was too long for players who joined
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
    if (options.Edge) extra.edge = true;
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
        const at = this.at(where),
          number = where?.__entity?.id;
        // (a mark on a unit goes along with it)
        if (at) this.put(inst, { ...(Number.isInteger(number) ? { unit: number } : {}), kind: 'marker', id: String(id), text: String(text ?? ''), ...placed(at.x, at.y), z: rounded(at.z || 0), ...this.options(options) });
      },
      // under a ship of a battle in space: so many parts of a bar are filled, with a text below
      Unit_Bar: (id, unit, text, filled, parts, options) => {
        const number = unit?.__entity?.id;
        if (!Number.isInteger(number)) return;
        const count = Math.round(between(asNumber(parts, 1), 1, MOST_PARTS));
        this.put(inst, { kind: 'unitbar', id: String(id), unit: number, text: String(text ?? ''), value: between(asNumber(filled), 0, count), parts: count, x: 0, y: 0, ...this.options(options) });
      },
      // a text or number for the flight HUD of a mod (flighthud.js), which decides what to do with it
      Set_Value: (id, value, options) => {
        const more = this.options(options),
          own = valueId(id, more.player),
          number = typeof value === 'number' && Number.isFinite(value);
        if (value === undefined || value === null) return this.drop(inst, 'value:' + own);
        this.put(inst, { kind: 'value', id: own, text: number ? '' : String(value), x: 0, y: 0, ...(number ? { value: rounded(value) } : {}), ...more });
      },
      Remove: id => {
        for (const kind of HUD_KINDS) this.drop(inst, kind + ':' + id);
      },
      Clear: () => {
        for (const [key, { kind }] of inst.hud) if (HUD_KINDS.includes(kind)) this.drop(inst, key);
      },
      ...more,
      __missing: this.absent('HUD')
    };
  }

  screen(inst) {
    return {
      __wrap: true,
      __name: 'Screen',
      // lists in rows in cards in columns: screens nest deeper than other tables
      Show: Object.assign(
        (id, table) => {
          if (!table || typeof table !== 'object') throw new Error('Screen.Show needs a name and a table');
          this.showScreen(inst, String(id), table, this.playerId(table.Player), personOf(table.Person));
        },
        { __deepestTable: SCREEN_DEPTH }
      ),
      // for everyone it is shown to, or only for one player or person
      Hide: (id, player, person) => this.hideScreens(inst, String(id), this.playerId(player), personOf(person)),
      Get_Player: () => this.user(),
      Get_Person: () => this.person(),
      __missing: this.absent('Screen')
    };
  }

  // Each player, and each person, can have a screen of the same name with something else in it.
  showScreen(inst, id, table, player, person) {
    const own = [id, player, person].filter(part => part !== undefined).join(FOR_PLAYER);
    this.screenChanged(inst, own, inst.screens.read(own, table), player, person);
  }

  hideScreens(inst, id, player, person) {
    const from = [id, player, person].filter(part => part !== undefined).join(FOR_PLAYER),
      hidden = inst.screens.names().filter(own => own === from || own.startsWith(from + FOR_PLAYER));
    for (const own of hidden) {
      inst.screens.drop(own);
      this.screenChanged(inst, own, null);
    }
  }

  screenChanged(inst, id, data, player, person) {
    this.screensChanged.set(inst.mode.id + ':' + id, { mode: inst.mode.id, id, data, player, person });
  }

  drop(inst, key) {
    if (inst.hud.delete(key)) this.hudChanged = true;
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
    if (element.text?.length > TEXT_LIMIT) this.tellLong(key, element);
  }

  // Once for each: this page shows all of it, but that of another player only the beginning.
  tellLong(key, { id, text }) {
    if (this.toldLong.has(key)) return;
    this.toldLong.add(key);
    console.warn(`HUD: the text of ${valueName(id)} has ${text.length} letters. Players who joined get the first ${TEXT_LIMIT}.`);
  }

  // Puts back the HUD of a save.
  restore(inst, elements) {
    inst.hud = new Map(elements.map(element => [element.kind + ':' + element.id, element]));
    this.hudChanged = true;
  }

  // Sends the page what changed on the screen.
  flush(game, running) {
    if (this.hudChanged) {
      this.hudChanged = false;
      game.modeHud?.(running.flatMap(inst => [...inst.hud.values()]));
    }
    if (!this.screensChanged.size) return;
    const changed = [...this.screensChanged.values()];
    this.screensChanged.clear();
    for (const { mode, id, data, player, person } of changed) game.modeScreen?.(mode, id, data, player, person);
  }
}
