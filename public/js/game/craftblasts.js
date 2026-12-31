// How craft go, from <Craft_Blasts> of <Battle_Effects> (battleeffects.js): a short flash, fire that keeps the way the craft had
// and cools to dark smoke, sparks, and fire behind the pieces of <Broken_Craft>. Over land the wind takes the smoke, and what
// meets the ground burns there for a while. Drawn by each page for itself (flighteffects.js), as cards (effectcards.js).
import * as THREE from 'three';
import { lighting } from '../model.js';
import { PICTURE } from './effectcards.js';
import { easedBetween } from './groundshape.js';
import { FALL } from './groundfalls.js';

const MOST = { blasts: 40, burning: 24, trail: 130, pieceTrail: 70 };
const FLASH = 0.15; // seconds
const FIRE = 0.6;
const ON_GROUND = 6.5; // how long it burns where it came down
// the share of its speed the fire loses each second
const SLOWER = { space: 0.12, air: 2.2, ground: 9 };
const CARDS = { near: 26, middle: 10, far: 5, hit: 6 }; // by how large it is on the screen, in dots
const DOTS = { near: 9, middle: 3, least: 0.8 };
const DOT = 0.00075; // about the size of a dot, for each unit of the way to it
const FURTHER = { delay: 0.07, apart: 0.06, seconds: 0.16 }; // the smaller blasts after the first
const STEAM = [0.62, 0.64, 0.66];
const SPARK = [1, 0.66, 0.3];
const WIND = 27; // units a second near the ground, at a strength of 1
const TRAILS = 0.24; // the least size of a piece with a trail, for that of its craft
const COLUMN = 0.38; // how fast smoke rises off a fire on the ground: the share of its way each second

const { cos, sin, exp, sqrt, min, max, hypot, floor } = Math;
const TURN = Math.PI * 2;
const clamp01 = value => min(1, max(0, value));
const between = (from, to, share) => from + (to - from) * share;
const mixed = (one, other, share, white = 0) => one.map((value, i) => between(value, other[i], share) + white);
// The same number from 0 to 1 each frame for use `use` of part `i` of a blast.
const chance = (i, use, seed) => {
  const value = sin(i * 127.1 + use * 311.7 + (seed % 9973) * 0.7919) * 43758.5453;
  return value - floor(value);
};
const anyWay = (i, use, seed) => {
  const turn = chance(i, use, seed) * TURN,
    up = chance(i, use + 1, seed) * 2 - 1,
    level = sqrt(1 - up * up);
  return [cos(turn) * level, sin(turn) * level, up];
};
// What is right before the eye thins out, so that a pilot sees out of a blast at once.
const clearOf = (eye, x, y, z, room) => clamp01(hypot(x - eye.x, y - eye.y, z - eye.z) / room - 0.6);
const newSeed = () => (Math.random() * 1e6) | 0;

const _at = new THREE.Vector3();

export class CraftBlasts {
  constructor(lookOf) {
    this.lookOf = lookOf; // the row for a craft
    this.blasts = [];
    this.burning = [];
    this.held = null;
  }

  // The battle tells of a blast first and then which unit it was. It waits until then, or until the frame is drawn.
  hold(place, show) {
    this.letGo();
    this.held = { place, show };
  }
  letGo() {
    const { held } = this;
    this.held = null;
    held?.show();
  }

  // A craft is destroyed at a place, flying `way` ({ x, y, z } a second). isHit: only what sends it spinning or falling.
  begin(unit, way, { x, y, z }, ground = null, isHit = false) {
    // (the blast it would have had is at the place the battle has it, a little off where it is drawn)
    const held = this.held?.place,
      near = at => hypot(at.x - held.x, at.y - held.y, (at.z || 0) - (held.z || 0)) < (unit.visualRadius || 10) * 1.5;
    if (held && (near({ x, y, z }) || near(unit))) this.held = null;
    const craft = unit.visualRadius || 10,
      look = this.lookOf(unit.type),
      height = ground ? ground.surfaceAt(x, y) : -Infinity,
      isDown = !isHit && z - height < craft * 0.8,
      seconds = isHit ? 1.5 : look.seconds * (0.85 + 0.3 * Math.random()) * (isDown ? 1.3 : 1),
      isWet = isDown && ground.waterAt(x, y) > -Infinity;
    if (this.blasts.length >= MOST.blasts) this.blasts.shift();
    this.blasts.push({
      x,
      y,
      z,
      way: isDown ? { x: way.x, y: way.y, z: 0 } : way,
      size: craft * (isHit ? 0.6 : 1.1),
      look,
      seconds,
      life: isDown && !isWet ? max(ON_GROUND, seconds) : seconds,
      isHit,
      isDown,
      isWet,
      age: 0,
      seed: newSeed()
    });
    return look;
  }

  // A craft that spins away or falls burns along its way, for as long as its model is in the scene.
  follow(holder, unit) {
    if (this.burning.length >= MOST.burning) this.burning.shift();
    this.burning.push({
      holder,
      size: (unit.visualRadius || 10) * 1.1,
      look: this.lookOf(unit.type),
      age: 0,
      seed: newSeed(),
      trail: [],
      owed: 0,
      laid: 0,
      was: null
    });
  }

  // pieces: what flies of broken craft (brokencraft.js); those of a blast have its look. flashes: the share the player wants.
  step(seconds, { eye, cards, ground = null, pieces = [], flashes = 1 }) {
    this.letGo();
    Object.assign(this, { eye, cards, ground, flashes, wind: ground ? lighting.weatherWind.value : null });
    this.blasts = this.blasts.filter(blast => {
      blast.age += seconds;
      if (blast.age >= blast.life) return false;
      this.draw(blast, blast.size / (max(1, hypot(blast.x - eye.x, blast.y - eye.y, blast.z - eye.z)) * DOT));
      return true;
    });
    this.burning = this.burning.filter(craft => this.burn(craft, seconds));
    for (const piece of pieces) if (piece.look) this.piece(piece, seconds);
  }

  smoke(x, y, z, size, color, thick, seed, turn) {
    this.cards.smoke.add(x, y, z, size, color, thick, PICTURE.smoke + (seed & 3), { turn, hides: 0.9 });
  }
  fire(x, y, z, size, color, thick, seed, turn, hides = 0.8, tall = 1) {
    this.cards.fire.add(x, y, z, size, color, thick, PICTURE.fire + (seed & 3), { turn, hides, tall });
  }

  draw(blast, dots) {
    if (dots < DOTS.least) return;
    const { x, y, z, way, size, look, age, isHit, isDown, isWet } = blast,
      slower = isDown ? SLOWER.ground : this.ground ? SLOWER.air : SLOWER.space,
      went = (1 - exp(-slower * age)) / slower,
      blown = this.wind ? this.wind.strength * WIND * age : 0,
      middle = [
        x + way.x * went + (this.wind?.x || 0) * blown,
        y + way.y * went + (this.wind?.y || 0) * blown,
        z + way.z * went + (this.ground ? size * 0.16 * age : 0)
      ],
      // one far off is a spark among many: larger there, and a little longer, so that it is seen
      afar = clamp01((45 - dots) / 35);
    this.flash(blast, middle, afar);
    if (!isHit) this.further(blast, middle);
    this.ball(blast, middle, went, afar, isHit ? CARDS.hit : dots > DOTS.near ? CARDS.near : dots > DOTS.middle ? CARDS.middle : CARDS.far);
    if (isDown && !isWet && dots > DOTS.middle)
      this.smoulder(x + way.x * went, y + way.y * went, z, size * 0.85, age, blast.life, blast.seed, look);
    if (dots > DOTS.near) this.sparks(blast);
  }

  // Three pictures, each turned its own way and a little off the middle, as one alone shows where it is straight.
  flash({ size, look, age, seed, isHit }, [x, y, z], afar) {
    const time = FLASH * (1 + 1.2 * afar);
    if (age >= time) return;
    const thick = (1 - (age / time) ** 2) * this.flashes * clearOf(this.eye, x, y, z, size * 1.6),
      wide = size * (1 + 0.8 * afar),
      white = mixed(look.color, [1.6, 1.5, 1.35], 0.75);
    for (let i = 0; i < 3; i++) {
      const turn = (i + chance(i, 21, seed)) * 2.1,
        off = size * (isHit ? 0.08 : 0.16);
      this.fire(
        x + cos(turn) * off,
        y + sin(turn) * off,
        z + (chance(i, 22, seed) - 0.5) * off * 2,
        wide * (isHit ? 0.7 : 1.3) * (0.8 + 0.3 * chance(i, 23, seed)),
        white.map(value => value * 0.75),
        thick * 0.42,
        seed + i,
        seed + i * 2.3,
        0
      );
    }
    this.fire(
      x,
      y,
      z,
      wide * (isHit ? 0.42 : 0.62),
      white.map(value => value * 1.5),
      thick,
      seed + 1,
      seed + 2,
      0
    );
  }

  // Smaller ones a moment later, one after another: torpedoes on board.
  further({ size, look, age, seed }, [x, y, z]) {
    for (let i = 0; i < look.blasts; i++) {
      const share = (age - FURTHER.delay - FURTHER.apart * i) / FURTHER.seconds;
      if (share < 0 || share > 1) continue;
      const turn = chance(i, 61, seed) * TURN,
        wide = size * (0.75 + 0.35 * chance(i, 62, seed)),
        at = [x + cos(turn) * size * 0.5, y + sin(turn) * size * 0.5, z + (chance(i, 63, seed) - 0.5) * size * 0.6];
      this.fire(...at, wide, [1.3, 1.2, 1.15], (1 - share) * this.flashes * clearOf(this.eye, ...at, wide * 1.6), i, i * 2, 0);
    }
  }

  // The fire, and the smoke it becomes. The first cards are its hot heart, close together; the rest burst out of it.
  ball({ z: from, way, size, look, age, seconds, seed, isHit, isDown, isWet }, [x, y, z], went, afar, count) {
    const grown = size * (1 + 0.12 * look.blasts) * (1 + 0.5 * afar),
      swell = 1 - exp(-age * 7),
      lit = exp(-age * 4.5);
    for (let i = 0; i < count; i++) {
      const isHeart = i < count * 0.4,
        [outX, outY, outZ] = anyWay(i, 1, seed),
        out = isHeart ? 0.3 * chance(i, 4, seed) : 0.3 + 0.75 * chance(i, 4, seed),
        far = grown * out * (swell + 0.12 * age),
        // drawn out along the way it had
        lead = went * (chance(i, 3, seed) - 0.5) * (this.ground ? 0.7 : 0.16),
        atX = x + way.x * lead + outX * far,
        atY = y + way.y * lead + outY * far,
        level = z + way.z * lead + outZ * far,
        atZ = isDown ? max(level, from + Math.abs(outZ) * far * 0.9) + (isWet ? size * (0.5 + 0.9 * chance(i, 10, seed)) * age : 0) : level,
        own = (isHeart ? 0.95 : 0.6) + 0.6 * chance(i, 5, seed),
        burnt = age / (FIRE * own * (isHit ? 0.7 : isWet ? 0.5 : 1)),
        gone = min(1, age / (seconds * (0.55 + 0.45 * chance(i, 6, seed)))),
        wide =
          grown *
          (isHeart ? 0.42 + 0.2 * chance(i, 7, seed) : (0.36 + 0.16 * chance(i, 7, seed)) * (1.15 - 0.6 * out)) *
          (0.35 + 0.65 * swell + 0.75 * gone),
        turn = chance(i, 8, seed) * TURN + (chance(i, 9, seed) - 0.5) * 1.6 * age,
        clear = clearOf(this.eye, atX, atY, atZ, wide * 1.6);
      if (!clear) continue;
      // on water the fire is drowned at once, and most of what rises is steam
      const rises = isWet ? mixed(look.smoke, STEAM, 0.35 + 0.6 * chance(i, 16, seed)) : look.smoke,
        thick = (isWet ? 0.55 : 0.95) * easedBetween(0.08, 0.42, burnt) * (1 - easedBetween(0.3, 1, gone)) * clear;
      this.smoke(
        atX,
        atY,
        atZ,
        wide * 1.2,
        rises.map((value, k) => value + [0.5, 0.34, 0.2][k] * lit * look.color[k]),
        thick,
        i + seed,
        turn
      );
      if (burnt >= 1) continue;
      const white = isHeart ? 0.55 * (1 - easedBetween(0, 0.4, burnt)) : 0.2 * (1 - easedBetween(0, 0.25, burnt));
      this.fire(
        atX,
        atY,
        atZ,
        wide * (1 - 0.25 * burnt),
        mixed(look.color, look.cool, min(1, burnt * 1.25), white),
        (1 - easedBetween(0.3, 0.9, burnt)) * min(1, age * 30) * clear,
        i + seed,
        turn,
        0.82
      );
    }
  }

  sparks({ x, y, z, way, size, look, age, seed, isHit, isDown }) {
    const count = isHit ? look.sparks >> 1 : look.sparks,
      went = (1 - exp(-1.3 * age)) / 1.3;
    for (let i = 0; i < count; i++) {
      const share = age / (0.35 + 0.9 * chance(i, 11, seed));
      if (share >= 1) continue;
      const [outX, outY, outZ] = anyWay(i, 12, seed),
        fast = size * (1.4 + 4.2 * chance(i, 14, seed) ** 2),
        along = {
          x: way.x * 0.95 + outX * fast,
          y: way.y * 0.95 + outY * fast,
          z: way.z * 0.95 + (isDown ? Math.abs(outZ) : outZ) * fast - (this.ground ? FALL.pull * age * 0.5 : 0)
        },
        long = hypot(along.x, along.y, along.z) || 1,
        atX = x + along.x * went,
        atY = y + along.y * went,
        atZ = z + along.z * went;
      if (this.ground && atZ < this.ground.surfaceAt(atX, atY)) continue;
      for (const axis in along) along[axis] /= long;
      this.cards.fire.add(
        atX,
        atY,
        atZ,
        size * 0.016 * (0.7 + 0.8 * chance(i, 15, seed)),
        look.arcs && i % 3 === 0 ? look.arcs : SPARK,
        1.5 * (1 - share) * clearOf(this.eye, atX, atY, atZ, size * 0.16),
        PICTURE.spark,
        { tall: 3 + 8 * (1 - share), along }
      );
    }
  }

  // What burns on the ground: low flames that die, and a column of smoke that leans with the wind.
  smoulder(x, y, z, size, age, life, seed, look) {
    const clear = clearOf(this.eye, x, y, z, size * 3),
      kept = 1 - easedBetween(0.45, 0.8, age / life);
    for (let i = 0; i < 6 && kept > 0; i++) {
      const risen = (age * (1.1 + 0.7 * chance(i, 81, seed)) + chance(i, 82, seed)) % 1,
        turn = chance(i, 83, seed) * TURN,
        far = size * 0.55 * chance(i, 84, seed) * (1 - 0.5 * risen),
        wide = size * (0.34 + 0.22 * chance(i, 85, seed)) * (1 - 0.55 * risen) * (0.5 + 0.5 * kept);
      this.fire(
        x + cos(turn) * far,
        y + sin(turn) * far,
        z + wide * 0.25 + size * 0.75 * risen,
        wide,
        mixed(look.color, look.cool, risen),
        0.95 * kept * sin(risen * Math.PI) ** 0.6 * clear,
        i + seed,
        turn + risen,
        0.75
      );
    }
    for (let i = 0; i < 14; i++) {
      const loop = age * COLUMN + i / 14,
        risen = loop % 1,
        born = age - risen / COLUMN;
      if (born < 0 || born > life - 1 / COLUMN) continue; // none is there before it, and none is born once the fire is out
      const own = i + 14 * floor(loop),
        blown = this.wind ? (this.wind.strength * WIND * risen) / COLUMN : 0;
      this.smoke(
        x + (this.wind?.x || 0) * blown + (chance(own, 87, seed) - 0.5) * size * 0.5,
        y + (this.wind?.y || 0) * blown + (chance(own, 88, seed) - 0.5) * size * 0.5,
        z + size * (0.5 + 4 * risen),
        size * (0.5 + 1.5 * risen) * (0.8 + 0.4 * chance(own, 86, seed)),
        look.smoke,
        0.9 * min(1, risen * 6) * (1 - risen) ** 0.8 * clear,
        own,
        own * 1.7 + risen
      );
    }
  }

  // Lays the trail of what flies from where it was to a place, by the way it went, so that it is whole at any speed.
  lay(thing, { x, y, z }, gap, most, seconds) {
    const was = thing.was || { x, y, z },
      go = hypot(x - was.x, y - was.y, z - was.z);
    for (thing.owed += go; thing.owed >= gap; thing.owed -= gap) {
      const back = min(1, (thing.owed - gap) / max(go, 1e-3));
      thing.trail.push({
        x: between(x, was.x, back),
        y: between(y, was.y, back),
        z: between(z, was.z, back),
        at: thing.age - back * seconds,
        own: ++thing.laid
      });
      if (thing.trail.length > most) thing.trail.shift();
    }
    thing.was = { x, y, z };
  }

  // The fire and smoke behind it: thick here and thin there, the fire torn off soon and the smoke left behind. hot: 1 to 0 as
  // its fire dies. Returns how much of it is left.
  trail({ trail, age, seed }, look, life, size, hot = 1) {
    let left = 0;
    for (const { x, y, z, at, own } of trail) {
      const share = (age - at) / life;
      if (share >= 1) continue;
      left++;
      const lump = floor(own / 5),
        thick = between(chance(lump, 98, seed), chance(lump + 1, 98, seed), (own % 5) / 5),
        mine = chance(own, 95, seed),
        wide = size * (0.07 + 0.2 * thick * mine + (0.12 + 0.34 * mine) * share),
        clear = clearOf(this.eye, x, y, z, wide * 3),
        off = size * (0.12 + 0.55 * share),
        place = [x + (chance(own, 96, seed) - 0.5) * off, y + (chance(own, 99, seed) - 0.5) * off, z + (chance(own, 97, seed) - 0.5) * off],
        burns = (0.08 + 0.3 * thick * (0.35 + 0.65 * mine)) * hot;
      if (share < burns)
        this.fire(
          ...place,
          wide * 1.15,
          mixed(look.color, look.cool, share / burns),
          0.95 * (1 - (share / burns) ** 2) * clear,
          own,
          own * 1.7,
          0.55,
          1 + 0.5 * mine
        );
      if (mine >= 0.3)
        this.smoke(
          ...place,
          wide * 1.5,
          look.smoke.map(value => value * 1.5),
          (0.25 + 0.55 * thick) * (1 - share) * min(1, share * 7) * clear,
          own,
          own * 1.7 + share * (mine - 0.5) * 3
        );
    }
    return left;
  }

  burn(craft, seconds) {
    const { holder, size, look, seed } = craft,
      { x, y, z } = holder.position;
    craft.age += seconds;
    if (holder.parent) {
      this.lay(craft, holder.position, size * 0.12, MOST.trail, seconds);
      for (let i = 0; i < 4; i++) {
        const beat = floor(craft.age * 11 + i * 0.37),
          wide = size * (0.1 + 0.03 * i + 0.1 * chance(beat, 94 + i, seed));
        _at
          .set(0.12 * (chance(i, 91, seed) - 0.5), 0.13 * i - 0.1, 0.1 * chance(i, 93, seed))
          .multiplyScalar(size)
          .applyQuaternion(holder.quaternion);
        this.fire(x + _at.x, y + _at.y, z + _at.z, wide, look.color, 0.9 * clearOf(this.eye, x, y, z, wide * 3), beat + i, beat * 1.3, 0.6);
      }
    }
    return this.trail(craft, look, 1.3, size) > 0 || !!holder.parent;
  }

  // Fire at the broken side of a piece, that dies to a thread of smoke. Small ones leave none.
  piece(part, seconds) {
    const { piece, size, craft, look, isDown, life } = part,
      { x, y, z } = piece.position,
      burn = (part.burn ||= { seed: newSeed(), trail: [], owed: 0, laid: 0, was: null, down: 0 });
    burn.age = part.age;
    if (isDown) {
      burn.down ||= part.age;
      if (!(this.ground.waterAt(x, y) > -Infinity))
        this.smoulder(x, y, z + size * 0.2, size * 0.8, part.age - burn.down, max(3, life - burn.down), burn.seed, look);
    }
    const hot = isDown ? 0 : exp(-part.age * 1.5);
    if (hot > 0.05)
      this.fire(
        x,
        y,
        z,
        size * (0.55 + 0.25 * chance(floor(part.age * 20), 1, burn.seed)),
        [look.color[0], look.color[1] * (0.4 + 0.6 * hot), look.color[2] * hot],
        0.75 * hot * clearOf(this.eye, x, y, z, size * 3),
        burn.seed + floor(part.age * 9),
        burn.seed + part.age * 3,
        0.5
      );
    if (size < craft * TRAILS) return;
    const gap = size * 0.26,
      speed = hypot(part.way.x, part.way.y, part.way.z);
    if (!isDown) this.lay(burn, piece.position, gap, MOST.pieceTrail, seconds);
    this.trail(burn, look, min(0.9, (68 * gap) / max(speed, 1)), size * 1.5, hot);
  }
}
