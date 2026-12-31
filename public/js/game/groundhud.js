// The HUD of a mod's own while a player fights on land, on foot or in a vehicle, for a mode with <Ground_HUD>
// (scripthud.js draws it). The game's HUD on land is made of page elements, so the parts the script takes over are hidden
// by a class each. What the battle's own script hides (HUD.Show_Part) stays hidden, whatever this one keeps.
import { releaseCanvas } from '../canvasrelease.js';
import { GroundSight, soldierObject } from './groundsight.js';
import { loadPageScripts } from './pagescripts.js';
import { moduleName } from './scriptfiles.js';
import { absent, ScriptHud } from './scripthud.js';
import { settingReader } from './settingsview.js';

// The parts and their elements. Those without any are drawn on a shared canvas or by the mode's display (modehud.js).
const ELEMENTS = {
  Marks: '',
  Aim_Aids: '',
  Reticle: '.sh-cross, .sh-hit',
  Scope: '.sh-scope',
  Status: '.sh-me',
  Weapon: '.sh-wpn',
  Vehicle: '.sh-vhud',
  Abilities: '.sh-abil',
  Target: '.sh-tgt',
  Radar: '.sh-radar',
  Compass: '.sh-compass',
  Capture: '.sh-cap',
  Hurt: '.sh-arc, .sh-vig',
  Damage: '.sh-dmg',
  Results: '.sh-pop',
  Kill_Feed: '.sh-feed',
  Announcements: '.sh-ann',
  Reinforcements: '.sh-tickets, .sh-credit',
  Hints: '.sh-hint',
  Controls: '.sh-ctl-tip',
  Mode_Texts: '',
  Mode_Markers: ''
};
export const GROUND_PARTS = Object.keys(ELEMENTS);
const HIDDEN = GROUND_PARTS.filter(part => ELEMENTS[part]);
const SHARPEST = 2;
const classOf = part => 'no-ground-' + part.toLowerCase();
const styles = () => HIDDEN.map(part => `.${classOf(part)} :is(${ELEMENTS[part]}) { display: none !important; }`).join('\n');

export class GroundHud extends ScriptHud {
  static async create(shooter, mode) {
    const script = moduleName(mode.groundHud),
      hud = new GroundHud(shooter, script, ...(await loadPageScripts([script])), settingReader(mode, shooter.game.setup));
    if (!hud.runs) return null;
    hud.open();
    return hud;
  }

  constructor(shooter, script, fengari, sources, setting = absent) {
    super('Ground HUD', GROUND_PARTS, shooter, script);
    this.canvas = null;
    this.style = null;
    this.hidden = '';
    this.start(fengari, sources, setting, new GroundSight(shooter).functions(), { Soldier: soldierObject(shooter) });
  }

  open() {
    this.style = document.createElement('style');
    this.style.textContent = styles();
    document.head.append(this.style);
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'sh-own';
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    this.shooter.hud.append(this.canvas);
  }

  // The deploy screen, the way down and the view after a death have the game's own screens.
  get isShown() {
    const { state, body, ended } = this.shooter;
    return this.runs && state === 'alive' && !!body && !body.dead && !ended;
  }

  // Hides the parts the script draws, and shows them again when it does not.
  makeRoom() {
    const away = HIDDEN.filter(part => this.replaces(part)),
      key = away.join();
    if (key === this.hidden) return;
    this.hidden = key;
    for (const part of HIDDEN) document.body.classList.toggle(classOf(part), away.includes(part));
  }

  // After the game's own HUD, every frame.
  drawOver() {
    if (!this.isShown) return;
    const { canvas } = this,
      scale = Math.min(SHARPEST, window.devicePixelRatio || 1),
      wide = Math.round(innerWidth * scale),
      high = Math.round(innerHeight * scale),
      g = canvas.getContext('2d');
    if (canvas.width !== wide || canvas.height !== high) Object.assign(canvas, { width: wide, height: high });
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, wide, high);
    g.setTransform(scale, 0, 0, scale, 0, 0);
    this.draw(g, innerWidth, innerHeight);
    // (an error in it leaves nothing half drawn)
    if (this.runs) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, wide, high);
  }

  dispose() {
    for (const part of HIDDEN) document.body.classList.remove(classOf(part));
    this.style?.remove();
    releaseCanvas(this.canvas);
  }
}
