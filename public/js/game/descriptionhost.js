// Descriptions of units written by mods (<Description_Script> in Data/XML/ModScripts), for the cards in battles and on the
// galaxy map. They only change what this player reads, so they run on every player's own page, in a Lua machine of
// their own that can read types and nothing else (see descriptions.js).
import { fetchText, simulationFiles } from '../vfs.js';
import { loadFengari, LuaVM } from '../lua.js';
import { gameSettingValue, settingsOf, settingValue } from './gamemodes.js';
import { requiredBy, scriptIndex } from './scriptfiles.js';
import { hullOf, isShip, lostHardpoints, rankAt } from './shiprecords.js';
import { listed, typeFacts, typeReader } from './typescripts.js';

const MOST_LINES = 60;
const LONGEST_LINE = 400;
const LIVE_REFRESH_MS = 250;
const absent = () => undefined;
const typeOf = record => record.carries || record.type;

const linesFrom = value =>
  (typeof value === 'string' ? value.split('\n') : listed(value))
    .filter(line => typeof line === 'string' || typeof line === 'number')
    .slice(0, MOST_LINES)
    .map(line => String(line).slice(0, LONGEST_LINE));

export class Descriptions {
  static async create(mods) {
    const fengari = await loadFengari(),
      files = scriptIndex(await simulationFiles('SCRIPTS\\\\.*\\.LUA$')),
      sources = new Map();
    const read = async name => {
      if (sources.has(name)) return;
      const file = files.get(name);
      sources.set(name, null);
      if (!file) return;
      const text = await fetchText(file.replace(/\\/g, '/')).catch(() => null);
      sources.set(name, text);
      await Promise.all(requiredBy(text).map(read));
    };
    await Promise.all(mods.map(mod => read(mod.description)));
    return new Descriptions(mods, fengari, sources);
  }

  constructor(mods, fengari, sources) {
    this.vm = new LuaVM(fengari, { source: name => sources.get(name) ?? null });
    this.vm.pairsLua50();
    // the battle's own random numbers have to stay the same for everyone
    this.vm.randomHook = Math.random;
    this.wrapped = new WeakMap();
    this.types = { __wrap: true, __name: 'Types', ...typeReader(type => this.wrap(type)), __missing: absent };
    this.scripts = mods.map(mod => this.start(mod, sources.get(mod.description))).filter(Boolean);
    this.live = null;
  }

  start(mod, source) {
    if (typeof source !== 'string') {
      console.warn(`Description script ${mod.name}: ${mod.description} was not found`);
      return null;
    }
    const env = this.vm.environment({ Types: this.types, Descriptions: this.object(mod) }),
      error = this.vm.run(source, mod.description, env);
    if (error) console.warn(`Description script ${mod.name}: ${error}`);
    return error ? null : { mod, env };
  }

  object(mod) {
    const settings = new Map(settingsOf(mod).map(setting => [setting.name, setting]));
    return {
      __wrap: true,
      __name: 'Descriptions',
      Get_Name: () => mod.name,
      Get_Setting: name => {
        const setting = settings.get(String(name));
        return setting && (setting.input ? gameSettingValue(setting) : settingValue(setting));
      },
      __missing: absent
    };
  }

  wrap(type) {
    if (!this.wrapped.has(type))
      this.wrapped.set(type, { __wrap: true, __type: type, __name: type.name, ...typeFacts(type), __missing: absent });
    return this.wrapped.get(type);
  }

  ask(script, name, ...args) {
    const result = this.vm.call(script.env, name, ...args);
    if (result.error) console.warn(`Description script ${script.mod.name}, ${name}: ${result.error}`);
    return result.value;
  }

  // The lines in place of a type's own description: those of the first script that has any.
  type(type, tech) {
    for (const script of this.scripts) {
      const lines = this.typeLines(script, 'On_Describe_Type', type, tech);
      if (lines.length) return lines;
    }
    return null;
  }

  // The lines below the description of a type, from every script that has some.
  below(type, tech) {
    return this.scripts.flatMap(script => this.typeLines(script, 'On_Add_To_Description', type, tech));
  }

  typeLines(script, name, type, tech) {
    return linesFrom(this.ask(script, name, this.wrap(type), Number.isFinite(tech) ? tech : 1));
  }

  // The lines about units on the map, the one under the mouse first. Asked for in every frame, so they are kept for a moment.
  units(galaxy, record, levels) {
    const now = performance.now();
    if (this.live?.record !== record || now - this.live.at > LIVE_REFRESH_MS) {
      const units = alike(galaxy, record).map(unit => this.unit(unit, levels));
      this.live = { record, at: now, lines: this.scripts.flatMap(script => linesFrom(this.ask(script, 'On_Describe_Units', units))) };
    }
    return this.live.lines;
  }

  unit(record, levels) {
    const experience = record.kept?.experience || 0,
      rank = levels && isShip(record) ? rankAt(levels, experience) : null;
    return {
      Type: this.wrap(typeOf(record)),
      Name: record.unitName || undefined,
      Hull: hullOf(record),
      Lost_Hardpoints: lostHardpoints(record),
      ...(rank === null
        ? {}
        : { Experience: experience, Rank: rank, Rank_Name: levels[rank].name, Next_Rank: levels[rank + 1]?.experience })
    };
  }
}

// The unit and the others of its type in the same fleet or on the same planet.
function alike(galaxy, record) {
  const groups = [...(galaxy.fleets || []).map(fleet => fleet.units), ...(galaxy.planets || []).map(planet => planet.garrison || [])],
    group = record.pathfinder ? null : groups.find(units => units.includes(record)),
    same = unit => unit !== record && !unit.dead && !unit.pathfinder && unit.owner === record.owner && typeOf(unit) === typeOf(record);
  return [record, ...(group || []).filter(same)];
}
