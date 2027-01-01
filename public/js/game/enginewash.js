// Dust and spray under low craft by what their engines are, from <Low_Dust Engines="Yes"> of <Ground_Look>: thrown up where
// each nozzle blows and by how strong it is, with grains of the ground in it, bright by day and dark by night, and over water
// the wake of enginewake.js. Also where water has <Waves>, as that wake goes up and down with them. All else is as in
// lowdust.js.
import { EARTH, BLOWN, LowDust, WAKES, aside, between } from './lowdust.js';
import { EngineWake, washBy } from './enginewake.js';
import { findNozzles } from './flighteffects.js';
import { GroundDust, KICK, KINDS, PICTURE } from './grounddust.js';
import { clamp } from './groundshape.js';
import { lighting } from '../model.js';

const GREEN = 0.14; // how much of its green what rises off grass has
const WHITEST = 0.84; // dust in full sun; only powder snow is whiter
const ENGINE = { usual: 11, half: 0.16 }; // the radius of a craft whose engines count as 1, and half a nozzle's width for the radius
const WING = 0.3; // the share of the puffs that the air off its wing tips stirs up
// Grains of the ground itself, dark and soon down: how many for each puff, by the kind of ground, and what they are.
const GRAINS = { dust: 1.4, grit: 1.6, grass: 0.5 };
const GRAIN = { light: [0.42, 0.62], rise: [5, 13], size: [0.35, 0.55], life: 0.9 };
const SNOW = 0.52; // how thick powder snow is, against the plain dust's
const DARK = 0.5; // how bright dust is where no sun shines
const SUNNY = 1.22; // and in full sun: the folds of a puff darken it, and it would look dirty over bright sand
const PALES = 0.7; // how much of the plain dust's paling in the air is left, or it would be gray over orange sand

// All three together, or bright dust would lose its color.
const dimmed = color => color.map(value => (value * WHITEST) / Math.max(WHITEST, ...color));

export class EngineWash extends LowDust {
  // camera: what it does not see of the wakes is left out
  constructor(ground, colors, light, camera = null) {
    super(ground, colors, light);
    this.washes = new WeakMap(); // by kind of craft
    const { waves } = this.ground;
    if (waves) this.wake.heightAt = (x, y) => waves.surfaceAt(x, y);
    this.wake.camera = camera;
  }

  makeWake() {
    return new EngineWake(this.root);
  }

  // It is never greener than the middle of its red and blue, or a yellow sun would make green smoke of it, and less blue
  // than a blue light. Over dark ground it pales less, or it would stand there like a lit cloud.
  kindOf(layer, own, light) {
    const { kind, color } = GroundDust.prototype.kindOf.call(this, layer, own, light);
    // (whiter in the air than on the ground, with half of the light's color, or it would glow at dusk)
    if (kind === 'snow') {
      const most = Math.max(...light, 1e-3);
      return { kind, color: color.map((value, i) => value * (0.5 + (0.5 * light[i]) / most)) };
    }
    const bright = 0.3 * own[0] + 0.59 * own[1] + 0.11 * own[2],
      isGreen = kind === 'grass' || (own[1] > own[0] * 1.04 && own[1] > own[2] * 1.04),
      lit = dimmed(own.map((value, i) => (isGreen ? EARTH[i] * bright * (1 - GREEN) + value * GREEN : value) * 1.7 * light[i])),
      pale = KINDS[kind].pale * PALES * Math.min(1, 0.4 + 1.2 * Math.max(...lit)),
      air = dimmed(light),
      dust = lit.map((value, i) => value + (air[i] - value) * pale);
    if (dust[2] > Math.max(dust[0], dust[1])) {
      const gray = 0.3 * dust[0] + 0.59 * dust[1] + 0.11 * dust[2];
      for (let i = 0; i < 3; i++) dust[i] += (gray - dust[i]) * 0.35;
    }
    dust[2] = Math.max(dust[2], Math.min(dust[0], dust[1]) * 0.62);
    dust[1] = Math.min(dust[1], (dust[0] + dust[2]) / 2 + 0.03);
    const { r, g, b } = lighting.sunColor.value,
      day = DARK + (SUNNY - DARK) * Math.min(1, Math.max(r, g, b) / 0.8);
    return { kind, color: dust.map(value => value * day), blade: kind === 'grass' ? color : null };
  }

  puff(ground, x, y, z, alongX, alongY, rise, size, strength) {
    super.puff(ground, x, y, z, alongX, alongY, rise, size, strength * (ground.kind === 'snow' ? SNOW : 1));
  }

  trail(unit, { speed, strength: known, seconds, away, isPilot }) {
    // (a slow kind of craft at its full pace throws up as much as a fast one)
    const strength = Math.max(known, Math.min(1, known * clamp((unit.maxSpeed ? KICK.fast / unit.maxSpeed : 1) * 0.9, 1, 2)));
    const wash = this.washOf(unit);
    if (away < WAKES && this.splash(unit, speed, strength, isPilot, wash)) return;
    const count = this.puffsOwed(unit, { speed: speed * Math.sqrt(wash.power), strength, seconds, away, isPilot }),
      [cos, sin] = [Math.cos(unit.heading), Math.sin(unit.heading)],
      { x: middleX, y: middleY, z: height } = unit.obj.position,
      high = Math.max(0, height - this.ground.surfaceAt(middleX, middleY));
    for (let i = 0; i < count; i++) {
      const { behind, beside, isWing } = this.blown(unit, high, wash),
        side = beside < 0 ? -1 : 1,
        back = behind + (speed * seconds * (i + Math.random())) / count,
        x = middleX - cos * back - sin * beside,
        y = middleY - sin * back + cos * beside,
        ground = this.kindAt(x, y),
        { up, out, bits } = KINDS[ground.kind],
        // (the higher the craft, the taller the column stirred up under it)
        surface = this.ground.surfaceAt(x, y),
        z = surface + 1 + Math.random() * Math.max(0, high - 9) * 0.75,
        outward = side * out * (0.5 + 0.8 * Math.random()) * (0.6 + 0.6 * strength) * (isPilot ? 1.7 : 1) * wash.out,
        onward = speed - Math.min(speed * BLOWN.share, BLOWN.dragged + BLOWN.more * Math.random()),
        alongX = cos * onward - sin * outward,
        alongY = sin * onward + cos * outward,
        rise = up * (0.35 + 0.9 * Math.random()) * (0.5 + 0.7 * strength) * (isPilot ? 0.65 : 1) * (isWing ? 1.35 : 1) * wash.high;
      this.puff(ground, x, y, z, alongX, alongY, rise, (5 + 4 * strength) * wash.power ** 0.9 * (isWing ? 0.7 : 1), strength);
      // (it curls inward over the wing tip)
      if (isWing && ground.kind !== 'water' && this.puffs.length) this.puffs.at(-1).turning = -side * (1.6 + Math.random());
      if (away < 700) {
        for (let owed = (GRAINS[ground.kind] || 0) * strength; Math.random() < owed; owed--)
          this.grain(
            ground,
            x + aside() * 8,
            y + aside() * 8,
            surface + 0.4,
            cos * onward * 0.8 - sin * outward * 0.6,
            sin * onward * 0.8 + cos * outward * 0.6
          );
        if (Math.random() < bits * strength) this.bit(ground, x, y, z, alongX, alongY, 10 + 16 * Math.random());
      }
      if (ground.kind === 'water' && away < 1500 && i === 0) this.foam(x, y, 4, strength, -sin * side * 13, cos * side * 13);
    }
  }

  // What the engines of a craft blow with: `half` the width of their row, its middle beside the craft's (`mid`) and how far
  // behind it (`back`), each nozzle, and how strong they are, by the size of the craft (enginewake.js washBy).
  washOf(unit) {
    const known = this.washes.get(unit.type);
    if (known) return known;
    const radius = unit.visualRadius || 10,
      nozzles = unit.model ? findNozzles(unit) : [{ x: -radius * 0.8, y: 0 }],
      beside = nozzles.map(({ y }) => y),
      [least, most] = [Math.min(...beside), Math.max(...beside)],
      wide = Math.min(6, radius * ENGINE.half),
      wash = { half: Math.min(24, (most - least) / 2 + wide), mid: (least + most) / 2, wide, nozzles, ...washBy(radius / ENGINE.usual) };
    wash.back = Math.min(0, nozzles.reduce((sum, { x }) => sum + x, 0) / nozzles.length + wash.ahead);
    if (unit.model) this.washes.set(unit.type, wash);
    return wash;
  }

  // Where a craft `high` above the ground stirs up one puff: how far behind its middle and beside it. Its engines blow
  // back and down, so the higher it is, the farther behind it that lands.
  blown(unit, high, { nozzles, half, wide, power }) {
    const size = clamp(unit.visualRadius || 10, 5, 24),
      level = Math.cos(unit.roll || 0),
      later = high * BLOWN.lean;
    if (Math.random() < WING)
      return {
        behind: size * (0.6 + 0.5 * Math.random()) + later * 0.7,
        beside: (Math.random() < 0.5 ? -1 : 1) * Math.max(size * 0.85, half) * level,
        isWing: true
      };
    const { x, y } = nozzles[(Math.random() * nozzles.length) | 0];
    return { behind: Math.max(0, -x) + size * 0.5 + later, beside: (y + 2 * aside() * wide) * level + aside() * 5 * power, isWing: false };
  }

  grain(ground, x, y, z, alongX, alongY) {
    this.add({
      ground,
      x,
      y,
      z,
      alongX,
      alongY,
      rise: between(GRAIN.rise),
      size: between(GRAIN.size),
      thick: 0.95,
      grow: 0,
      life: GRAIN.life,
      turning: aside() * 14,
      picture: PICTURE.shard,
      light: between(GRAIN.light),
      isBit: true
    });
  }

  // Over water a craft draws a wake (enginewake.js) in place of puffs. False where it is not over water.
  splash(unit, speed, strength, isOwn, wash) {
    const { x, y, z } = unit.obj.position;
    if (this.kindAt(x, y).kind !== 'water') return false;
    const surface = (this.ground.waves || this.ground).surfaceAt(x, y),
      { heading, pitch = 0, roll = 0 } = unit;
    this.wake.follow(
      unit,
      { x, y, z: surface },
      {
        heading,
        speed,
        high: z - surface,
        lean: Math.sin(roll) * Math.cos(pitch),
        share: Math.min(1, strength),
        wash,
        isOwn
      }
    );
    return true;
  }

  // Whether the water shows no mirror image of a craft, for the white water behind it.
  hides(unit, eye) {
    return this.wake.hides(unit, eye);
  }
}
