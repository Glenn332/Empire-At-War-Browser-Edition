// The live screens of a cockpit: pictures on the meshes its file names, drawn by the mod's Lua scripts. They run on every
// player's own page in a Lua machine of their own, which knows the craft it is in and what its pilot can see, and which
// can only draw. Nothing of the battle can be changed from here.
import * as THREE from 'three';
import { releaseCanvas } from '../canvasrelease.js';
import { CockpitPen } from './cockpitpen.js';
import { contactsAround, flightState } from './cockpitdata.js';
import { loadPageScripts, PageScripts } from './pagescripts.js';

const absent = () => undefined;
const FARTHEST = 20000;

// The Lua object Flight: what the instruments know. A cockpit's scripts and a flight HUD have the same one.
export const flightObject = shooter => ({
  __wrap: true,
  __name: 'Flight',
  Get_State: () => flightState(shooter, shooter.cockpit?.book),
  Get_Contacts: range => contactsAround(shooter, Math.min(FARTHEST, Math.max(0, +range || 0))),
  __missing: absent
});

export class CockpitScreens {
  static async create(shooter, book) {
    const names = new Set(book.list.flatMap(cockpit => [...cockpit.screens, cockpit.light].map(({ script }) => script)).filter(Boolean));
    if (!names.size) return null;
    return new CockpitScreens(shooter, names, ...(await loadPageScripts(names)));
  }

  constructor(shooter, names, fengari, sources) {
    this.scripts = new PageScripts('Cockpit screen', names, fengari, sources, () => ({ Flight: flightObject(shooter) }));
    this.open = [];
    this.light = null;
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

  // The script that sets the lights of the cockpit from now on (cockpitlight.js).
  useLight(cockpit, light) {
    const { script, rate } = cockpit.light;
    if (!this.scripts.has(script)) return;
    this.light = {
      script,
      every: 1000 / rate,
      next: 0,
      object: { __wrap: true, __name: 'Light', Get_Cockpit: () => cockpit.name, ...light.functions(), __missing: absent }
    };
  }

  // From the first frame the cockpit is seen in, which is before its screens are.
  setLight(now) {
    if (!this.light || now < this.light.next) return;
    this.light.next = now + this.light.every;
    this.scripts.call(this.light.script, 'Set_Light', this.light.object);
  }

  draw(now) {
    for (const screen of this.open) {
      if (now < screen.next) continue;
      screen.next = now + screen.every;
      if (!this.scripts.has(screen.script)) continue;
      screen.pen.begin();
      this.scripts.call(screen.script, 'Draw_Screen', screen.surface);
      screen.texture.needsUpdate = true;
    }
  }

  close() {
    for (const screen of this.open) {
      screen.texture.dispose();
      releaseCanvas(screen.texture.image);
    }
    this.open = [];
    this.light = null;
  }
}
