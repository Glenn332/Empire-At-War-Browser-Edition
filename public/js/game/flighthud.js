// The HUD of a mod's own while a player flies a craft, for a mode with <Flight_HUD> (scripthud.js draws it). A script can
// also have Draw_Scene(Pen), over the opening, scenes and the ending, Draw_Arrival(Pen), over the ride through
// hyperspace, and Draw_Headset(Pen), in place of the rest for a player in a VR headset (headsetglass.js).
import { flightObject } from './cockpitscreens.js';
import { FlightMap } from './flightmap.js';
import { FlightSight } from './flightview.js';
import { loadPageScripts } from './pagescripts.js';
import { moduleName } from './scriptfiles.js';
import { absent, ScriptHud } from './scripthud.js';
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
// shake, flashes: the share that is left of what shakes the view and of bright flashes
export const NO_LIKING = { stick: 0, hits: 1, shake: 1, flashes: 1 };

export class FlightHud extends ScriptHud {
  static async create(shooter, mode) {
    const script = moduleName(mode.flightHud),
      hud = new FlightHud(shooter, script, ...(await loadPageScripts([script])), settingReader(mode, shooter.game.setup));
    return hud.runs ? hud : null;
  }

  constructor(shooter, script, fengari, sources, setting = absent) {
    super('Flight HUD', FLIGHT_PARTS, shooter, script);
    this.start(fengari, sources, setting, { ...new FlightSight(shooter).functions(), ...this.handling() }, { Flight: flightObject(shooter) });
    this.map = new FlightMap(shooter);
  }

  // What a pilot likes, for settings of the mod's own: how the stick of a controller answers, how loud hits are, and how
  // much of the shaking and the flashes there is.
  handling() {
    const set = (name, most) => value => {
      this.shooter.liking[name] = Number.isFinite(value) ? Math.min(most, Math.max(0, value)) : NO_LIKING[name];
    };
    return {
      Set_Stick_Response: set('stick', 4),
      Set_Hit_Volume: set('hits', 4),
      Set_Shake: set('shake', 1),
      Set_Flashes: set('flashes', 1)
    };
  }

  // Ships with a captain and people on foot have the game's HUD.
  get isShown() {
    const { flying, kind, me } = this.shooter;
    return this.runs && flying && kind === 'fighter' && !me.dead;
  }

  draw(g, width, height) {
    if (!this.shooter.r?.headset || !this.scripts.defines(this.script, 'Draw_Headset')) return super.draw(g, width, height);
    this.fitTo(g, width, height);
    this.run('Draw_Headset', this.pen);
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
}
