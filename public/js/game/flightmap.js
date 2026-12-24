// The battle's map in the corner while a player flies a craft, for a mod's HUD that keeps the part Map (flighthud.js). It
// has a canvas of its own, so it looks the same whichever command bar the player's side has, and takes no clicks.
import { Radar } from './radar.js';

const DRAW_EVERY = 50;
const LOOK =
  'position:fixed;left:10px;bottom:10px;width:min(222px,20.6vh);height:min(222px,20.6vh);box-sizing:border-box;z-index:15;pointer-events:none;background:rgba(2,6,12,.85);border:1px solid var(--line)';

export class FlightMap {
  constructor(shooter) {
    this.shooter = shooter;
    this.radar = null;
    this.canvas = null;
    this.drawnAt = -Infinity;
  }

  // Every frame: whether it is on the screen now.
  show(isOn) {
    if (!isOn) {
      if (this.canvas) this.canvas.style.display = 'none';
      return;
    }
    if (!this.canvas) this.create();
    this.canvas.style.display = '';
    const now = performance.now(),
      passed = Math.min(0.5, (now - this.drawnAt) / 1000);
    if (now < this.drawnAt + DRAW_EVERY) return;
    this.drawnAt = now;
    this.draw(passed);
  }

  create() {
    this.radar = new Radar();
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'ss-map';
    this.canvas.style.cssText = LOOK;
    document.body.appendChild(this.canvas);
  }

  // The events are those of the game's own map.
  draw(passed) {
    const { game } = this.shooter,
      { ui } = game;
    this.radar.events = ui.radar.events;
    this.radar.seeAll = ui.radar.seeAll;
    this.radar.draw(this.canvas, ui, passed * (game.paused ? 0 : game.speed || 1), this.shooter.r.groundView?.picture);
  }

  dispose() {
    this.canvas?.remove();
    this.canvas = null;
  }
}
