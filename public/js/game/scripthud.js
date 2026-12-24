// A HUD of a mod's own over a battle a player fights as one of the units: a Lua script that draws on every player's own
// page, for a craft (flighthud.js) and for a soldier or vehicle on land (groundhud.js). Draw_HUD(Pen) runs every frame,
// for what moves with the view. Draw_Panels(Pen) runs a few times a second onto a picture of its own, for what costs
// more to draw and changes less. The game's HUD makes room, but for the parts the script keeps (View.Keep_Part), and is
// back if the script has an error.
import { CockpitPen } from './cockpitpen.js';
import { PageScripts } from './pagescripts.js';

const PANELS_EVERY = 50;
export const absent = () => undefined;
// (what has no answer is nil for the script, which can then pass it on, as in tostring(View.Get_Value("Wave")))
const answering = functions => Object.fromEntries(Object.entries(functions).map(([name, ask]) => [name, (...values) => ask(...values) ?? null]));

export class ScriptHud {
  // what: the kind of script in warnings; parts: the parts of the game's HUD it can keep
  constructor(what, parts, shooter, script) {
    this.what = what;
    this.parts = parts;
    this.shooter = shooter;
    this.script = script;
    this.kept = new Set();
    this.view = null;
    this.scripts = null;
    this.pen = null;
    this.panels = null;
    this.panelsAt = -Infinity;
  }

  // seen: the functions of View; objects: what else the script gets, by name
  start(fengari, sources, setting, seen, objects) {
    this.view = { __wrap: true, __name: 'View', Keep_Part: (part, on) => this.keep(part, on !== false), ...answering({ ...seen, Get_Setting: name => setting(name) }), __missing: absent };
    this.scripts = new PageScripts(this.what, [this.script], fengari, sources, () => ({ ...objects, View: this.view }));
  }

  keep(part, on) {
    const known = this.parts.find(name => name.toLowerCase() === String(part).toLowerCase());
    if (!known) throw new Error(`${part} is no part of the HUD (${this.parts.join(', ')})`);
    if (on) this.kept.add(known);
    else this.kept.delete(known);
  }

  get runs() {
    return this.scripts.has(this.script);
  }

  get isShown() {
    return this.runs;
  }

  replaces(part) {
    return this.isShown && !this.kept.has(part);
  }

  fitTo(g, width, height) {
    const scale = g.getTransform().a || 1;
    if (this.pen?.context !== g || this.pen.width !== width || this.pen.height !== height || this.pen.scale !== scale) this.fit(g, width, height, scale);
  }

  draw(g, width, height) {
    this.fitTo(g, width, height);
    this.drawPanels(performance.now());
    if (!this.runs) return;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.panels.context.canvas, 0, 0);
    g.restore();
    this.run('Draw_HUD', this.pen);
  }

  fit(g, width, height, scale) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(width * scale));
    canvas.height = Math.max(1, Math.ceil(height * scale));
    this.pen = new CockpitPen(g, width, height, scale);
    this.panels = new CockpitPen(canvas.getContext('2d'), width, height, scale);
    for (const pen of [this.pen, this.panels]) pen.surface = { __wrap: true, __name: 'Pen', ...pen.functions(), __missing: absent };
    this.panelsAt = -Infinity;
  }

  drawPanels(now) {
    if (now < this.panelsAt + PANELS_EVERY) return;
    this.panelsAt = now;
    this.panels.surface.Clear();
    this.run('Draw_Panels', this.panels);
  }

  // The canvas is left as it was found, whatever the script did.
  run(callback, pen) {
    pen.context.save();
    pen.begin();
    this.scripts.call(this.script, callback, pen.surface);
    pen.end();
    pen.context.restore();
  }
}
