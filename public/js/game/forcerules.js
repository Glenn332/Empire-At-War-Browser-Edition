// How many units a side may have in a battle fought as one of the units, which ones it may send, what a hero asks and
// which role a soldier has. The mode's XML gives the limits (<Force_Limits>), so they hold from the first unit placed;
// its script can change them during the battle (the Lua object Reinforcements).
import { gameModes, gameSettingValue, settingsOf } from './gamemodes.js';

// What holds when a mode says nothing about a kind of unit.
const LIMITS = { Soldier: 50, Vehicle: 6, Fighter: 50, Frigate: 4, Capital: 2 };
const isLimit = value => typeof value === 'number' && value >= 0;

export class ForceRules {
  // The rules of the mode this battle was set up with.
  static async of(setup) {
    const known = await gameModes(),
      entry = setup.modes?.find(candidate => known.some(mode => mode.id === candidate.id && mode.control));
    return new ForceRules(entry && known.find(mode => mode.id === entry.id), entry?.settings);
  }

  constructor(mode = null, settings = {}) {
    const all = settingsOf(mode);
    this.declared = mode?.limits || {};
    this.settings = { ...Object.fromEntries(all.map(setting => [setting.name, setting.initial])), ...settings };
    // the rows of the Tweaks that can still be moved during the battle
    this.live = all.filter(setting => setting.input && !setting.personal);
    this.seen = new Map(this.live.map(setting => [setting.name, gameSettingValue(setting)]));
    this.changed = new Map();
    this.closed = new Set();
    // moved on the page of the player, where the battle runs without one
    this.moved = {};
    this.roles = new Map();
    this.hero = { points: 0, drain: 0, regain: 0 };
    this.version = 0;
  }

  // The units of a kind an owner may have: a player's side on land, a team in space.
  limit(kind, owner) {
    const own = this.changed.get(kind + ':' + owner) ?? this.changed.get(kind);
    if (own !== undefined) return own;
    const declared = this.declared[kind];
    if (!declared) return LIMITS[kind];
    const amount = declared.setting ? +this.settings[declared.setting] || 0 : declared.amount;
    return amount >= declared.unlimitedAt ? Infinity : Math.max(0, Math.round(amount));
  }

  setLimit(kind, amount, owner) {
    if (!(kind in LIMITS)) throw new Error(`${kind} is no kind of unit with a limit (${Object.keys(LIMITS).join(', ')})`);
    this.changed.set(owner === undefined ? kind : kind + ':' + owner, amount < 0 ? Infinity : Math.round(amount));
  }

  // Whether an owner may send a unit, by the name of its company or of the unit itself.
  allows(owner, ...types) {
    if (!this.closed.size) return true;
    return !types.some(type => type && (this.closed.has(type.name.toUpperCase()) || this.closed.has(type.name.toUpperCase() + ':' + owner)));
  }

  setAvailable(name, on, owner) {
    const key = name.toUpperCase() + (owner === undefined ? '' : ':' + owner);
    if (this.closed.has(key) !== on) return;
    if (on) this.closed.delete(key);
    else this.closed.add(key);
    this.version++;
  }

  // The settings moved since the last look, by name.
  refresh() {
    const { moved } = this;
    this.moved = {};
    for (const setting of this.live) {
      const value = gameSettingValue(setting);
      if (value === this.seen.get(setting.name)) continue;
      this.seen.set(setting.name, value);
      moved[setting.name] = value;
    }
    return Object.assign(this.settings, moved) && moved;
  }

  move(values) {
    Object.assign(this.moved, values);
  }

  // What the host of a multiplayer battle tells the others, whose pages run no scripts.
  netRows(roles) {
    const limits = new Map([...['Soldier', 'Vehicle'].map(kind => [kind, this.limit(kind)]), ...this.changed]);
    return {
      L: [...limits].map(([key, amount]) => [key, amount === Infinity ? -1 : amount]),
      H: [this.hero.points, this.hero.drain, this.hero.regain],
      R: [...roles].map(([type, role]) => [type.name, role]),
      X: [...this.closed]
    };
  }

  takeNet(rows) {
    if (!rows || typeof rows !== 'object') return;
    if (Array.isArray(rows.L)) this.changed = new Map(rows.L.filter(row => Array.isArray(row) && Number.isFinite(row[1])).map(([key, amount]) => [String(key), amount < 0 ? Infinity : amount]));
    if (Array.isArray(rows.H) && rows.H.length === 3 && rows.H.every(isLimit)) [this.hero.points, this.hero.drain, this.hero.regain] = rows.H;
    if (Array.isArray(rows.R)) this.roles = new Map(rows.R.filter(Array.isArray).map(([name, role]) => [String(name), String(role)]));
    if (Array.isArray(rows.X)) this.closed = new Set(rows.X.map(String));
  }
}

export const NO_RULES = new ForceRules();
