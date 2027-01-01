// The light a craft is in during a pilot battle over land (render.js). The ground, trees and buildings take the shade of a
// wood, a street or a roof; each craft near the view asks how much sky and sun reach it, and model.js / gpu/programs.js
// light its hull by that and keep full sun from burning white hulls flat.
import * as THREE from 'three';
import { lighting } from '../model.js';

const NEAR = 2600, // how far from the view craft are probed (units)
  MAPPED = 900, // how far from it the shadow map is sure to reach
  ASKED = 3, // other near craft probed each frame: one ray each
  PACE = 5, // how fast the light follows (per second)
  LEAST = 0.3, // least sky light any craft gets, so it stays readable
  FAR = 14000; // how far off a hill or tower still hides the sun (units)

// Straight up, and four slanted rays up: a wall or bridge takes some sky, a roof all of it.
export const UP = [
  [0, 0, 1],
  [0.6, 0, 0.8],
  [0, 0.6, 0.8],
  [-0.6, 0, 0.8],
  [0, -0.6, 0.8]
].map(([x, y, z]) => new THREE.Vector3(x, y, z));

// What storm clouds leave of the sun and of the sky: under rain a hull is grey, in snow and sand the air stays bright.
const CLOUDED = { rain: [0.5, 0.8] },
  PALE = [0.75, 0.95];

// Alpha tag that tells the model shaders this tint is a craft's place light ([sun, sky, highlight, MARK]).
export const MARK = -3;

const smooth = (from, to, value) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

// Whether the ground, a tree or a building stands between (x, y, z) and the open sky along `direction`.
export function shut(ground, x, y, z, direction) {
  if (!ground) return false;
  if (direction.z <= 0) return true;
  const reach = Math.min(FAR, Math.max(0, ground.ceiling - z) / direction.z);
  return reach > 0 && ground.hit(x, y, z, x + direction.x * reach, y + direction.y * reach, z + direction.z * reach) >= 0;
}

// How much sky reaches the ground at (x, y) in the map's FootShade texture (groundfoot.js), 0 to 1; 1 without one.
export function underFoot(foot, x, y) {
  if (!foot?.dots || !(foot.reach > 0)) return 1;
  const size = Math.round(Math.sqrt(foot.dots.length)),
    scale = 1 / (2 * foot.reach),
    at = value => Math.min(size - 1, Math.max(0, Math.floor((value * scale + 0.5) * size)));
  return foot.dots[at(y) * size + at(x)] / 255;
}

// What share of the sun, of the sky and of the highlight gets to a place `height` over the ground at (x, y).
export function lightAt(x, y, height, open, rayed, storm, mapped, foot = null, to = [], least = LEAST) {
  const depth = foot ? Math.min(1, Math.max(0, foot.strength ?? 1)) : 0,
    sun = lighting.sunDir.value,
    low = Math.max(sun.z, 0.3),
    crowns = 1 + (Math.min(1, 0.34 + 0.8 * underFoot(foot, x, y)) * (1 - smooth(30, 300, height)) + smooth(30, 300, height) - 1) * depth,
    sky = Math.max(least, crowns * (0.2 + 0.8 * open)),
    through =
      1 +
      (Math.max(0.02, underFoot(foot, x + (sun.x / low) * 60, y + (sun.y / low) * 60)) ** ((1.4 * Math.max(0, 1 - height / 320)) / low) -
        1) *
        depth;
  to[1] = sky;
  if (storm) {
    const [sunShare, airShare] = CLOUDED[storm] || PALE;
    to[0] = sunShare * sky;
    to[1] = Math.max(least, airShare * sky);
    to[2] = 0.18 * sky;
  } else {
    // (the shadow map holds trunks and towers, not every crown: some sun still filters through)
    to[0] = mapped ? 0.22 + 0.78 * through : rayed * through;
    to[2] = to[0] * (0.25 + 0.75 * sky);
  }
  return to;
}

// Each frame over a land map: `begin`, then `of` for each drawn craft.
export class CraftShade {
  constructor() {
    this.known = new WeakMap();
    this.turn = 0;
    this.light = { shade: 1, least: LEAST }; // <Craft_Light> of the <Ground_Look>
  }

  begin(world, dt, eye, groundView = null) {
    this.world = world;
    this.ground = world?.ground || null;
    this.dt = dt;
    this.light = groundView?.look?.craftLight || this.light;
    this.eye = eye;
    this.foot = groundView?.foot || null;
    this.pilot = groundView?.pilot?.() || null;
    const weather = groundView?.weather?.now;
    this.storm = groundView?.isCovered && weather?.level > 0.2 ? (weather.name || 'rain').toLowerCase() : '';
    const [sunShare, airShare] = this.storm ? CLOUDED[this.storm] || PALE : [1, 1];
    this.afar = this.tinted((this.open ||= new THREE.Vector4()), sunShare, airShare, this.storm ? 0.18 : 1);
    const near = (this.near ||= []);
    near.length = 0;
    for (const unit of world.units)
      if (unit.isFighter && !unit.dead && unit !== this.pilot && this.far2(unit) < NEAR * NEAR) near.push(unit);
    this.asked = new Set();
    for (let i = 0; i < Math.min(ASKED, near.length); i++) this.asked.add(near[this.turn++ % near.length]);
    if (this.turn > 1e6) this.turn = 0;
  }

  // The light of a place, as strong as the mod wants it.
  tinted(tint, ...light) {
    return tint.set(...light.map(value => value * this.light.shade + (1 - this.light.shade)), MARK);
  }

  // Whether `unit` was just seen for the first time (true once, so render.js hooks its materials).
  isNew(unit) {
    const state = this.known.get(unit),
      fresh = !!state && !state.old;
    if (fresh) state.old = true;
    return fresh;
  }

  far2(unit) {
    return (unit.x - this.eye.x) ** 2 + (unit.y - this.eye.y) ** 2 + ((unit.z || 0) - this.eye.z) ** 2;
  }

  ask(unit, state, index) {
    const z = unit.z || 0;
    if (index < UP.length) state.open[index] = shut(this.ground, unit.x, unit.y, z, UP[index]) ? 0 : 1;
    else state.rayed = shut(this.ground, unit.x, unit.y, z, lighting.sunDir.value) ? 0 : 1;
  }

  // The light `unit` is in, as a tint for its hull ([sun, sky, highlight, MARK]), far off that of the open sky.
  of(unit) {
    const distance2 = this.far2(unit);
    if (distance2 > NEAR * NEAR) return this.afar;
    let state = this.known.get(unit);
    const first = !state;
    if (first) {
      this.known.set(unit, (state = { open: UP.map(() => 1), rayed: 1, index: 0, now: [1, 1, 1], tint: new THREE.Vector4(1, 1, 1, MARK) }));
      for (let i = 0; i <= UP.length; i++) this.ask(unit, state, i);
    } else if (unit === this.pilot || this.asked.has(unit)) {
      this.ask(unit, state, state.index);
      state.index = (state.index + 1) % (UP.length + 1);
    }
    const open = state.open.reduce((sum, value) => sum + value, 0) / UP.length,
      height = Math.max(0, (unit.z || 0) - (this.ground ? this.ground.surfaceAt(unit.x, unit.y) : 0)),
      wanted = lightAt(
        unit.x,
        unit.y,
        height,
        open,
        state.rayed,
        this.storm,
        lighting.shadowOn.value > 0.5 && distance2 < MAPPED * MAPPED,
        this.foot,
        (this.to ||= []),
        this.light.least
      ),
      step = first ? 1 : 1 - Math.exp(-PACE * this.dt);
    for (let i = 0; i < 3; i++) state.now[i] += (wanted[i] - state.now[i]) * step;
    return this.tinted(state.tint, ...state.now);
  }
}
