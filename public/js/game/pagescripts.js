// Lua scripts of a mod that only show things, on every player's own page: the screens of cockpits (cockpitscreens.js) and
// a flight HUD (flighthud.js). They run in a Lua machine of their own that has nothing of the battle but the objects it
// is given, so they cannot change it. A script with an error is stopped with one warning.
import { fetchText, simulationFiles } from '../vfs.js';
import { loadFengari, LuaVM } from '../lua.js';
import { requiredBy, scriptIndex } from './scriptfiles.js';

// The scripts and what they require, by name.
async function readScripts(names) {
  const files = scriptIndex(await simulationFiles('SCRIPTS\\\\.*\\.LUA$')),
    sources = new Map();
  const read = async name => {
    if (sources.has(name)) return;
    sources.set(name, null);
    const file = files.get(name),
      text = file && (await fetchText(file.replace(/\\/g, '/')).catch(() => null));
    if (!text) return;
    sources.set(name, text);
    await Promise.all(requiredBy(text).map(read));
  };
  await Promise.all([...names].map(read));
  return sources;
}

export const loadPageScripts = names => Promise.all([loadFengari(), readScripts(names)]);

export class PageScripts {
  // what: the kind of script in warnings; objects() makes the Lua objects a script gets
  constructor(what, names, fengari, sources, objects) {
    this.what = what;
    this.vm = new LuaVM(fengari, { source: name => sources.get(name) ?? null });
    this.vm.pairsLua50();
    // the battle's own random numbers have to stay the same for everyone
    this.vm.randomHook = Math.random;
    this.running = new Map();
    for (const name of names) this.start(name, sources.get(name), objects());
  }

  start(name, source, objects) {
    if (typeof source !== 'string') return console.warn(`${this.what}: ${name} was not found`);
    const env = this.vm.environment(objects);
    this.running.set(name, env);
    const error = this.vm.run(source, name, env);
    if (error) this.stop(name, error);
  }

  stop(name, error) {
    console.warn(`${this.what} ${name}: ${error}`);
    this.running.delete(name);
  }

  has(name) {
    return this.running.has(name);
  }

  defines(name, callback) {
    const env = this.running.get(name);
    return env !== undefined && this.vm.defines(env, callback);
  }

  // Whether the script still runs afterwards.
  call(name, callback, ...values) {
    this.ask(name, callback, ...values);
    return this.has(name);
  }

  // What the callback returns.
  ask(name, callback, ...values) {
    const env = this.running.get(name);
    if (!env) return undefined;
    const { error, value } = this.vm.call(env, callback, ...values);
    if (error) this.stop(name, error);
    return value;
  }
}
