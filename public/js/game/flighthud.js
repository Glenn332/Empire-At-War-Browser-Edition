// The HUD of a mod's own while a player flies a craft, for a mode with <Flight_HUD>: a Lua script that draws on every
// player's own page. Draw_HUD(Pen) runs every frame, for what moves with the view. Draw_Panels(Pen) runs a few times a
// second onto a picture of its own, for what costs more to draw and changes less. Draw_Scene(Pen) draws over the opening,
// scenes and the ending, Draw_Arrival(Pen) over the ride through hyperspace. The game's HUD makes room, but for the
// parts the script keeps (View.Keep_Part), and is back if the script has an error.
import { CockpitPen } from './cockpitpen.js';
import { flightObject } from './cockpitscreens.js';
import { FlightMap } from './flightmap.js';
import { FlightSight } from './flightview.js';
import { loadPageScripts, PageScripts } from './pagescripts.js';
import { moduleName } from './scriptfiles.js';
import { settingReader } from './settingsview.js';

export const FLIGHT_PARTS = [
  'Marks',
  'Reticle',
  'Gauges',
  'Status',
  'Weapon',
  'Power',
  'Abilities',
  'Radar',
  'Target',
  'Hurt',
  'Results',
  'Kill_Feed',
  'Warnings',
  'Reinforcements',
  'Announcements',
  'Controls',
  'Mode_Texts',
  'Mode_Markers',
  'Map'
];
// stick: 1 answers evenly, more turns harder from a small push, 0 leaves it to the mouse sensitivity
export const NO_LIKING = { stick: 0, hits: 1 };
const PANELS_EVERY = 50;
const absent = () => undefined;

export class FlightHud {
  static async create(shooter, mode) {
    const script = moduleName(mode.flightHud),
      hud = new FlightHud(shooter, script, ...(await loadPageScripts([script])), settingReader(mode, shooter.game.setup));
    return hud.runs ? hud : null;
  }

  constructor(shooter, script, fengari, sources, setting = absent) {
    this.shooter = shooter;
    this.script = script;
    this.kept = new Set();
    const sight = new FlightSight(shooter);
    this.view = { __wrap: true, __name: 'View', Keep_Part: (part, on) => this.keep(part, on !== false), ...sight.functions(), Get_Setting: name => setting(name), ...this.handling(), __missing: absent };
    this.scripts = new PageScripts('Flight HUD', [script], fengari, sources, () => ({ Flight: flightObject(shooter), View: this.view }));
    this.map = new FlightMap(shooter);
    this.pen = null;
    this.panels = null;
    this.panelsAt = -Infinity;
  }

  // What a pilot likes, for settings of the mod's own: how the stick of a controller answers and how loud hits are.
  handling() {
    const set = (name, most) => value => {
      this.shooter.liking[name] = Number.isFinite(value) ? Math.min(most, Math.max(0, value)) : NO_LIKING[name];
    };
    return { Set_Stick_Response: set('stick', 4), Set_Hit_Volume: set('hits', 4) };
  }

  keep(part, on) {
    const known = FLIGHT_PARTS.find(name => name.toLowerCase() === String(part).toLowerCase());
    if (!known) throw new Error(`${part} is no part of the HUD (${FLIGHT_PARTS.join(', ')})`);
    if (on) this.kept.add(known);
    else this.kept.delete(known);
  }

  get runs() {
    return this.scripts.has(this.script);
  }

  // Ships with a captain and people on foot have the game's HUD.
  get isShown() {
    const { flying, kind, me } = this.shooter;
    return this.runs && flying && kind === 'fighter' && !me.dead;
  }

  replaces(part) {
    return this.isShown && !this.kept.has(part);
  }

  // The battle's map in the corner, which is only there when the script asks for it.
  showMap() {
    this.map.show(this.isShown && this.kept.has('Map') && !this.shooter.scenes.hasScreen);
  }

  dispose() {
    this.map.dispose();
  }

  // Whether the script draws the opening, scenes and the ending itself.
  get drawsScenes() {
    return this.runs && this.scripts.defines(this.script, 'Draw_Scene');
  }

  drawScene(g, width, height) {
    this.fitTo(g, width, height);
    this.run('Draw_Scene', this.pen);
  }

  drawArrival(g, width, height) {
    if (!this.runs) return;
    this.fitTo(g, width, height);
    this.run('Draw_Arrival', this.pen);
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
