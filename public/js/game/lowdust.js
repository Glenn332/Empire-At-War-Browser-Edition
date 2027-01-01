// Finer dust and spray under low craft, from <Low_Dust> of <Ground_Look>: water in sheets of drops with thin mist, earth over
// grass, thrown up behind the craft where its engines blow and by how large they are, and thin where it would hide the
// pilot's own craft. From its cockpit the pilot sees a few bits go by on both sides. groundview.js makes it in place of the
// plain GroundDust.
import { Group } from 'three';
import { GroundDust, KICK, KINDS, PICTURE } from './grounddust.js';
import { clamp } from './groundshape.js';
import { lighting } from '../model.js';
import { findNozzles } from './flighteffects.js';
import { WaterWake, washBy } from './waterwake.js';

// Water: the share of it in sheets, how thick those are, half their width and how much more at most (in sizes of a puff),
// how they rise, fall (units a second, each second) and last, and how thick the mist between them is.
const SPLASH = { share: 0.6, thick: 0.6, size: 0.34, more: 0.44, up: 1.02, fall: 62, life: 0.55, mist: 0.36, mistFall: 26 };
const WATER = [0.98, 1.05, 1.09];
// What rises off green ground is the earth between the blades: of the ground's own brightness, with this much of its green.
const EARTH = [1.16, 0.98, 0.74],
  GREEN = 0.14;
const WHITEST = 0.84; // dust in full sun; only powder snow is whiter
const BLOWN = { lean: 0.35, dragged: 95, more: 55, share: 0.6 }; // how far back the engines blow for the height, and how fast it falls behind, with its most as a share of the craft's speed
const ENGINE = { usual: 11, half: 0.16 }; // the radius of a craft whose engines count as 1, and half a nozzle's width for the radius
const WING = 0.3; // the share of the puffs that the air off its wing tips stirs up
// Grains of the ground itself, dark and soon down: how many for each puff, by the kind of ground, and what they are.
const GRAINS = { dust: 1.4, grit: 1.6, grass: 0.5 };
const GRAIN = { light: [0.42, 0.62], rise: [5, 13], size: [0.35, 0.55], life: 0.9 };
const SNOW = 0.52; // how thick powder snow is, against the plain dust's
const DARK = 0.5; // how bright dust is where no sun shines
const SUNNY = 1.22; // and in full sun: the folds of a puff darken it, and it would look dirty over bright sand
const PALES = 0.7; // how much of the plain dust's paling in the air is left, or it would be gray over orange sand
// What goes past the cockpit: bits a second, over water and else; how far aside they come into view, and how many times that
// ahead (never less than 23 degrees off the nose); half their width for the way to them; seconds
const PAST = { water: 26, else: 18, aside: [12, 26], ahead: [1.5, 2.3], size: 0.015, life: 0.55 };
const WAKES = 1600; // no wake is drawn further off than this
const FLECK = 0.009; // half the width of any bit seen from a cockpit, for the way to it

const between = ([least, most]) => least + (most - least) * Math.random();
const aside = () => Math.random() - 0.5;
// All three together, or bright dust would lose its color.
const dimmed = color => color.map(value => (value * WHITEST) / Math.max(WHITEST, ...color));

export class LowDust extends GroundDust {
  // camera: what it does not see of the wakes is left out
  constructor(ground, colors, light, camera = null) {
    super(ground, colors, light);
    this.washes = new WeakMap(); // by kind of craft
    this.root = new Group().add(this.batch.mesh);
    this.wake = new WaterWake(this.root);
    this.wake.tint.setRGB(...this.water.color);
    const { waves } = this.ground;
    if (waves) this.wake.heightAt = (x, y) => waves.surfaceAt(x, y);
    this.wake.camera = camera;
  }

  // It is never greener than the middle of its red and blue, or a yellow sun would make green smoke of it, and less blue
  // than a blue light. Over dark ground it pales less, or it would stand there like a lit cloud.
  kindOf(layer, own, light) {
    const { kind, color } = super.kindOf(layer, own, light);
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

  kindOfWater(mode) {
    const water = super.kindOfWater(mode);
    return water.kind === 'water'
      ? { kind: 'water', color: WATER.map(value => value * (0.55 + 0.45 * Math.min(1, this.brightest))) }
      : water;
  }

  puff(ground, x, y, z, alongX, alongY, rise, size, strength) {
    if (ground.kind !== 'water') {
      super.puff(ground, x, y, z, alongX, alongY, rise, size, strength * (ground.kind === 'snow' ? SNOW : 1));
      return;
    }
    const isSheet = Math.random() < SPLASH.share,
      { grow, life } = KINDS.water,
      common = { ground, x, y, z, alongX, alongY, turning: 0, light: 0.95 + 0.2 * Math.random() },
      varied = 0.7 + 0.6 * Math.random();
    if (isSheet)
      this.add({
        ...common,
        rise: rise * SPLASH.up,
        size: size * (SPLASH.size + SPLASH.more * Math.random()),
        grow: size * 0.6,
        thick: SPLASH.thick * strength,
        life: SPLASH.life * varied,
        picture: PICTURE.splash + ((Math.random() * 2) | 0),
        spin: 0,
        tall: 0.7 + 0.7 * Math.random()
      });
    else
      this.add({
        ...common,
        rise: rise * 0.68,
        size: size * 0.9,
        grow: grow * 0.85 * varied,
        thick: SPLASH.mist * strength,
        life: life * 0.77 * varied,
        picture: PICTURE.mist + ((Math.random() * 2) | 0)
      });
  }

  bit(ground, ...rest) {
    super.bit(ground.blade ? { ...ground, color: ground.blade } : ground, ...rest);
    const bit = this.puffs.at(-1);
    if (ground.kind === 'water' && bit?.isBit) bit.size *= 0.55;
  }

  followCraft(units, pilot, seconds, eye) {
    this.own = null;
    this.isInside = false;
    if (pilot?.obj && !pilot.dead) {
      const { position, visible } = pilot.obj;
      this.isInside = !visible && position.distanceTo(eye) < 60;
      if (visible) this.own = { position, size: clamp(pilot.visualRadius || 10, 5, 24) };
      this.way = [Math.cos(pilot.heading), Math.sin(pilot.heading), Math.sin(pilot.pitch || 0)];
    }
    super.followCraft(units, pilot, seconds, eye);
    if (this.isInside && this.under) this.past(this.under, seconds, eye);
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
  // behind it (`back`), each nozzle, and how strong they are, by the size of the craft (waterwake.js washBy).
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

  // Over water a craft draws a wake (waterwake.js) in place of puffs. False where it is not over water.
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

  step(seconds, eye) {
    super.step(seconds, eye);
    const { sunDir, sunColor } = lighting,
      { r, g, b } = sunColor.value;
    if (this.own) this.wake.own.set(...this.own.position, this.own.size);
    else this.wake.own.w = 0;
    this.wake.sun.set(...sunDir.value, 0.3 * Math.min(1, Math.max(r, g, b)));
    this.wake.step(seconds, eye);
  }

  // Whether the water shows no mirror image of a craft, for the white water behind it.
  hides(unit, eye) {
    return this.wake.hides(unit, eye);
  }

  dispose() {
    super.dispose();
    this.wake.dispose();
  }

  // (they go by with the canopy, `by` ahead, aside and up from the eye: left to fly on their own they would cross the nose
  // whenever the craft turns)
  past({ kind, share }, seconds, eye) {
    this.passing = (this.passing || 0) + seconds * share * (kind === 'water' ? PAST.water : PAST.else);
    const [cos, sin] = this.way;
    for (; this.passing >= 1; this.passing--) {
      const side = Math.random() < 0.5 ? -1 : 1,
        off = between(PAST.aside),
        ahead = off * between(PAST.ahead),
        ground = this.kindAt(eye.x + cos * ahead - sin * off * side, eye.y + sin * ahead + cos * off * side),
        lowest = this.ground.surfaceAt(eye.x, eye.y) + 1 - eye.z;
      this.add({
        ground,
        x: eye.x,
        y: eye.y,
        z: eye.z,
        by: [ahead, off * side, Math.max(lowest, 5 * Math.random() - 4)],
        alongX: -(40 + 35 * Math.random()),
        alongY: side * (6 + 8 * Math.random()),
        rise: 6 + 8 * Math.random(),
        size: 0.2 + 0.2 * Math.random(),
        thick: 0.95,
        grow: 0,
        life: PAST.life,
        turning: 0,
        picture: PICTURE.drop,
        light: 0.95 + 0.25 * Math.random(),
        isBit: true
      });
    }
  }

  move(puff, seconds) {
    if (puff.by) {
      puff.by = [puff.by[0] + puff.alongX * seconds, puff.by[1] + puff.alongY * seconds, puff.by[2] + puff.rise * seconds];
      if (!this.isInside) puff.age = puff.life;
      return;
    }
    super.move(puff, seconds);
    // (the plain dust makes water fall as its bits do)
    if (puff.ground.kind === 'water' && !puff.isBit && !puff.isFoam && puff.rise)
      puff.rise -= ((puff.tall ? SPLASH.fall : SPLASH.mistFall) - 34) * seconds;
  }

  show(puff, eye) {
    if (puff.by) {
      const [cos, sin, climb] = this.way,
        [ahead, off, up] = puff.by;
      Object.assign(puff, { x: eye.x + cos * ahead - sin * off, y: eye.y + sin * ahead + cos * off, z: eye.z + up + climb * ahead });
    }
    super.show(puff, eye);
  }

  // How much of a puff shows: little where it lies between the eye and the pilot's own craft.
  shareSeen({ x, y, z, isBit }, size, eye) {
    if (!this.own || isBit) return 1;
    const { position, size: craft } = this.own,
      [toX, toY, toZ] = [position.x - eye.x, position.y - eye.y, position.z - eye.z],
      [offX, offY, offZ] = [x - eye.x, y - eye.y, z + size * 0.35 - eye.z],
      along = (offX * toX + offY * toY + offZ * toZ) / (toX * toX + toY * toY + toZ * toZ || 1);
    if (along <= 0 || along > 1.05) return 1;
    const off = Math.hypot(offX - toX * along, offY - toY * along, offZ - toZ * along);
    return 0.05 + 0.95 * clamp((off - craft * along * 0.6) / (size * 0.85 + 2), 0, 1) ** 1.5;
  }

  sizeOfBit({ size, by }, away) {
    return this.isInside ? Math.min(size, away * (by ? PAST.size : FLECK)) : size;
  }
}
