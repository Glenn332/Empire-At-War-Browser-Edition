// The live screens of a cockpit: pictures on the meshes its file names, drawn by the mod's Lua scripts. They run on every
// player's own page in a Lua machine of their own, which knows the craft it is in and what its pilot can see, and which
// can only draw. Nothing of the battle can be changed from here.
import * as THREE from 'three';
import { fetchText, simulationFiles } from '../vfs.js';
import { loadFengari, LuaVM } from '../lua.js';
import { CockpitPen } from './cockpitpen.js';
import { contactsAround, flightState } from './cockpitdata.js';
import { requiredBy, scriptIndex } from './scriptfiles.js';

const absent = () => undefined;
const FARTHEST = 20000;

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

export class CockpitScreens {
  static async create(shooter, book) {
    const names = new Set(book.list.flatMap(cockpit => cockpit.screens.map(screen => screen.script)));
    if (!names.size) return null;
    const [fengari, sources] = await Promise.all([loadFengari(), readScripts(names)]);
    return new CockpitScreens(shooter, book, names, fengari, sources);
  }

  constructor(shooter, book, names, fengari, sources) {
    this.shooter = shooter;
    this.book = book;
    this.vm = new LuaVM(fengari, { source: name => sources.get(name) ?? null });
    this.vm.pairsLua50();
    // the battle's own random numbers have to stay the same for everyone
    this.vm.randomHook = Math.random;
    this.scripts = new Map();
    for (const name of names) this.start(name, sources.get(name));
    this.open = [];
  }

  start(name, source) {
    if (typeof source !== 'string') return console.warn(`Cockpit screen: ${name} was not found`);
    const env = this.vm.environment({ Flight: this.flight() }),
      error = this.vm.run(source, name, env);
    if (error) console.warn(`Cockpit screen ${name}: ${error}`);
    else this.scripts.set(name, env);
  }

  flight() {
    return {
      __wrap: true,
      __name: 'Flight',
      Get_State: () => flightState(this.shooter, this.book),
      Get_Contacts: range => contactsAround(this.shooter, Math.min(FARTHEST, Math.max(0, +range || 0))),
      __missing: absent
    };
  }

  // The screens of one cockpit, as [mesh name, picture]; those open before are closed.
  use(cockpit) {
    this.close();
    this.open = cockpit.screens.filter(screen => this.scripts.has(screen.script)).map(screen => this.make(cockpit, screen));
    return new Map(this.open.map(screen => [screen.mesh, screen.texture]));
  }

  make(cockpit, { mesh, script, width, height, rate }) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const pen = new CockpitPen(canvas.getContext('2d'), width, height),
      texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    // a model's own pictures start at the top, so this one does too
    texture.flipY = false;
    const surface = { __wrap: true, __name: 'Pen', Get_Cockpit: () => cockpit.name, Get_Mesh: () => mesh, ...pen.functions(), __missing: absent };
    return { mesh, script, pen, texture, surface, every: 1000 / rate, next: 0 };
  }

  draw(now) {
    for (const screen of this.open) {
      if (now < screen.next) continue;
      screen.next = now + screen.every;
      const env = this.scripts.get(screen.script);
      if (!env) continue;
      screen.pen.begin();
      const { error } = this.vm.call(env, 'Draw_Screen', screen.surface);
      if (error) {
        console.warn(`Cockpit screen ${screen.script}: ${error}`);
        this.scripts.delete(screen.script);
      }
      screen.texture.needsUpdate = true;
    }
  }

  close() {
    for (const screen of this.open) screen.texture.dispose();
    this.open = [];
  }
}
