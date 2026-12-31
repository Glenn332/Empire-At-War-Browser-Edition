// Draws the shots a mod describes in its rows (shotreader.js) in place of their own model or particles: a streak with a
// glow at its head, or the rounds of a gun as thin tracers, with a flash at the gun, a trail that stays behind, the line
// a shell leaves from the gun to where it landed, and a flash where it hits. It is all drawing, with the glows and lines
// the battle has anyway. The shots themselves stay as they are.
import { db } from '../gamedata.js';
import { isFor } from './effectrows.js';

const MOST_TRACKS = 220; // trails and lit paths at once; a shot past that flies without one
const MOST_BURSTS = 900; // shots with more rounds than one at once
const MOST_FLASHES = 400;
const TRAIL_POINTS = 22;
const TRAIL_FAR = 5000; // from so far off, a trail is drawn from every other point
const TRAIL_LAP = 0.16; // how far a piece of a trail reaches over the ones beside it
const FRESH = 0.2; // seconds after which a shot first seen no longer flashes at its gun
const SPARKS = 5;
// a tracer's light, and its least half width and length for each unit it is away
const TRACER = { light: 1.45, wide: 0.0026, long: 0.013 };
// any line thinner than this for each unit it is away is drawn as wide, but dimmer
const LEAST_WIDE = 0.0014;
const CLOSE = 200; // nearer to the eye than this, glows and trails get fainter, so that they do not blind a pilot
const WARM = [1, 0.98, 0.94];
const CORE = [1, 0.96, 1];
const FLASH_CORE = [1, 0.97, 0.95];
const NO_TRACK = {};

// The glow in the picture of the mode's shots grows with its distance; this takes that out again.
function widthShare(batch, away) {
  const { depthSpan, zScale } = batch.mesh.material.uniforms;
  return 1 / (1 + Math.max(0, away * depthSpan.value.x - depthSpan.value.y) * zScale.value);
}

export class ShotStyles {
  // `effects` draws the lines and knows the eye (flighteffects.js), `shots` are the rows
  constructor(effects, shots) {
    this.effects = effects;
    this.shots = shots;
    this.byShot = new Map();
    this.world = null;
    this.clock = 1;
    this.frame = 0;
    this.inside = null;
    this.tracks = [];
    this.bursts = [];
    this.flashes = [];
    this.spare = [];
    this.hot = new Map(shots.styles.filter(style => style.tracer).map(style => [style, style.color.map(value => value * TRACER.light)]));
  }

  // Whether these rows ask for anything beyond colours.
  static wanted(shots) {
    return !!shots && shots.styles.length + shots.borrowed.length + shots.flashes.length > 0;
  }

  // `inside`: the craft whose cockpit the player sits in, or null.
  begin(world, seconds, inside) {
    if (this.world !== world) {
      this.world = world;
      this.tracks.length = this.bursts.length = this.flashes.length = 0;
    }
    this.clock += seconds;
    this.frame++;
    this.inside = inside;
  }

  // ---- which look a shot has ----

  rowsOf(def) {
    let rows = this.byShot.get(def);
    if (rows === undefined) {
      const name = def.name.toUpperCase(),
        styles = this.shots.styles.filter(style => isFor(style, name)),
        borrowed = this.shots.borrowed.filter(row => isFor(row, name) && db.type(row.as));
      rows = styles.length || borrowed.length ? { styles, borrowed } : null;
      this.byShot.set(def, rows);
    }
    return rows;
  }

  // Who fired a shot, or null. For a player who joined a battle, a shot only knows the number of its craft, or that it is
  // the player's own.
  shooterOf(shot) {
    if (shot.local) return this.effects.flown;
    return typeof shot.from === 'number' ? this.world?.units.find(unit => unit.id === shot.from) || null : shot.from || null;
  }

  // The style of a shot, or null for one that keeps the look of the game.
  styleOf(shot) {
    if (shot.style) return shot.style;
    const styles = this.rowsOf(shot.def)?.styles;
    if (!styles?.length) return null;
    const side = styles.some(style => style.sides.length) ? this.shooterOf(shot)?.player?.factionName?.toUpperCase() : '';
    return (shot.style = styles.find(style => !style.sides.length || style.sides.includes(side)) || null);
  }

  // The kind of shot whose look a shot has: its own, or the one a row has its craft borrow.
  lookOf(shot) {
    if (shot.look) return shot.look;
    const borrowed = this.rowsOf(shot.def)?.borrowed;
    if (!borrowed?.length) return shot.def;
    const craft = this.shooterOf(shot)?.type?.name.toUpperCase(),
      row = borrowed.find(row => !row.craft.length || row.craft.includes(craft));
    return (shot.look = row ? db.type(row.as) : shot.def);
  }

  // ---- a shot in flight ----

  draw(shot, style, inverse, sprites, bolts) {
    const dx = shot.vx * inverse,
      dy = shot.vy * inverse,
      dz = shot.vz * inverse,
      flown = shot.sx === undefined ? shot.speed * shot.age : Math.hypot(shot.x - shot.sx, shot.y - shot.sy, shot.z - shot.sz);
    if (!shot.track) this.firstSeen(shot, style, dx, dy, dz, flown);
    if (shot.track !== NO_TRACK) this.follow(shot.track, shot, dx, dy, dz, flown);
    if (style.tracer) {
      const long = Math.min(style.tracer.long, flown);
      if (long > 1) this.tracer(style, shot.x, shot.y, shot.z, dx, dy, dz, long, flown);
      return;
    }
    const long = Math.min(style.length, flown),
      [r, g, b] = style.color;
    if (long > 1) bolts.add(shot.x - dx * long, shot.y - dy * long, shot.z - dz * long, shot.x, shot.y, shot.z, style.width, r, g, b);
    if (!style.glow) return;
    const glow = style.glowColor,
      seen = this.closeShare(shot.x, shot.y, shot.z);
    sprites.add(shot.x, shot.y, shot.z, style.glow, glow[0], glow[1], glow[2], seen);
    if (style.core) sprites.add(shot.x, shot.y, shot.z, style.core, CORE[0], CORE[1], CORE[2], 1.2 * seen);
  }

  firstSeen(shot, style, dx, dy, dz, flown) {
    shot.track = NO_TRACK;
    const isNew = style.muzzle && shot.age < FRESH,
      shooter = isNew ? this.shooterOf(shot) : null;
    if (isNew && !(shooter && shooter === this.inside)) {
      const flash = this.flash(shot.x - dx * flown, shot.y - dy * flown, shot.z - dz * flown, style.muzzle);
      if (flash && style.tracer) {
        flash.way = [dx, dy, dz];
        flash.craft = shooter?.isFighter ? shooter : null;
      }
    }
    if (style.trail || style.wake) {
      if (this.tracks.length < MOST_TRACKS) this.tracks.push((shot.track = this.newTrack(shot, style, dx, dy, dz, flown)));
    } else if (style.tracer?.rounds > 1 && this.bursts.length < MOST_BURSTS) this.bursts.push((shot.track = this.newTrack(shot, style, dx, dy, dz, flown)));
  }

  // What is still drawn of a shot after it has landed.
  newTrack(shot, style, dx, dy, dz, flown) {
    return {
      style, frame: 0, landed: 0, seed: Math.random() * 1000,
      gunX: shot.x - dx * flown, gunY: shot.y - dy * flown, gunZ: shot.z - dz * flown,
      x: shot.x, y: shot.y, z: shot.z, dx, dy, dz, flown, speed: shot.speed,
      // the points of its trail as x, y, z and the time it was there, the oldest overwritten first
      points: style.trail ? this.spare.pop() || new Float64Array(TRAIL_POINTS * 4) : null, count: 0, next: 0, due: 0
    };
  }

  follow(track, shot, dx, dy, dz, flown) {
    track.frame = this.frame;
    track.x = shot.x;
    track.y = shot.y;
    track.z = shot.z;
    track.dx = dx;
    track.dy = dy;
    track.dz = dz;
    track.flown = flown;
    if (!track.points || this.clock < track.due) return;
    const at = track.next * 4,
      { points } = track;
    points[at] = shot.x;
    points[at + 1] = shot.y;
    points[at + 2] = shot.z;
    points[at + 3] = this.clock;
    track.next = (track.next + 1) % TRAIL_POINTS;
    if (track.count < TRAIL_POINTS) track.count++;
    track.due = this.clock + track.style.trail.seconds / (TRAIL_POINTS - 2);
  }

  // ---- lines ----

  away(x, y, z) {
    const { eye } = this.effects;
    return Math.hypot(x - eye.x, y - eye.y, z - eye.z);
  }

  closeShare(x, y, z) {
    return Math.min(1, this.away(x, y, z) / CLOSE);
  }

  // One round with its front at (x, y, z), `flown` units from its gun. Far off it keeps a least size, so it stays in view.
  tracer(style, x, y, z, dx, dy, dz, long, flown) {
    const { wide, apart } = style.tracer,
      away = this.away(x, y, z);
    this.thread(x, y, z, dx, dy, dz, Math.max(wide, away * TRACER.wide), Math.max(long, Math.min(flown, away * TRACER.long, apart * 0.6)), this.hot.get(style), away);
  }

  // A white-hot line in the picture of the mode's shots, or a plain one without that picture.
  thread(x, y, z, dx, dy, dz, wide, long, tint, away = this.away(x, y, z)) {
    const { effects } = this;
    if (!effects.batch) {
      effects.renderer.bolts.add(x - dx * long, y - dy * long, z - dz * long, x, y, z, wide, tint[0], tint[1], tint[2]);
      return;
    }
    const seen = Math.max(wide, away * LEAST_WIDE),
      drawn = seen * widthShare(effects.batch, away),
      strength = 0.35 + (0.65 * wide) / seen;
    effects.line(0, x, y, z, dx, dy, dz, long, drawn, tint, 1.15 * strength);
    effects.line(1, x, y, z, dx, dy, dz, long, drawn, WARM, strength);
  }

  // ---- what stays behind ----

  // A flash at a gun or where a shot of a kind with this effect lands.
  flash(x, y, z, look) {
    if (x === undefined || this.flashes.length >= MOST_FLASHES) return null;
    const flash = { x, y, z: z || 0, look, since: this.clock, seed: Math.random() * 1000, way: null, craft: null };
    this.flashes.push(flash);
    return flash;
  }

  hit(effect, x, y, z) {
    if (!effect || !this.shots.flashes.length) return;
    const name = effect.toUpperCase(),
      look = this.shots.flashes.find(row => isFor(row, name));
    if (look) this.flash(x, y, z, look);
  }

  end(sprites, bolts) {
    this.keep(this.tracks, track => (track.style.trail ? this.drawTrail(track, bolts) : this.drawWake(track, bolts)));
    this.keep(this.bursts, burst => this.drawRounds(burst) || !burst.landed);
    this.keep(this.flashes, flash => this.drawFlash(flash, sprites));
  }

  // Draws each of a list and keeps those that are not over.
  keep(list, draw) {
    let kept = 0;
    for (const one of list) {
      // its shot was not drawn this time: it has landed or run out
      if (one.landed === 0 && one.frame !== this.frame) one.landed = this.clock;
      if (draw(one)) list[kept++] = one;
      else if (one.points) this.spare.push(one.points);
    }
    list.length = kept;
  }

  // The line from the gun to the shell, lit until a while after it lands.
  drawWake(track, bolts) {
    const { style } = track,
      left = track.landed ? 1 - (this.clock - track.landed) / style.wake : 1;
    if (left <= 0) return false;
    const [r, g, b] = style.color;
    bolts.add(track.gunX, track.gunY, track.gunZ, track.x, track.y, track.z, style.width * 0.6 * left * left, r * left, g * left, b * left);
    return true;
  }

  drawTrail(track, bolts) {
    const { points } = track,
      { seconds, width, wave, color } = track.style.trail,
      step = this.away(track.x, track.y, track.z) > TRAIL_FAR ? 2 : 1;
    if (track.landed && this.clock - track.landed > seconds) return false;
    let lastX = track.x,
      lastY = track.y,
      lastZ = track.z;
    for (let i = 0; i < track.count; i += step) {
      const at = ((track.next - 1 - i + TRAIL_POINTS * 2) % TRAIL_POINTS) * 4,
        made = points[at + 3],
        old = (this.clock - made) / seconds;
      if (old >= 1) break;
      const drift = wave * old,
        turn = made * 23 + track.seed,
        x = points[at] + (drift && Math.sin(turn) * drift),
        y = points[at + 1] + (drift && Math.sin(turn * 1.7) * drift),
        z = points[at + 2] + (drift && Math.cos(turn * 1.3) * drift),
        lapX = (lastX - x) * TRAIL_LAP,
        lapY = (lastY - y) * TRAIL_LAP,
        lapZ = (lastZ - z) * TRAIL_LAP,
        fresh = 1 - old,
        light = fresh * this.closeShare(x, y, z);
      bolts.add(x - lapX, y - lapY, z - lapZ, lastX + lapX, lastY + lapY, lastZ + lapZ, width * (0.35 + 0.65 * fresh), color[0] * light, color[1] * light, color[2] * light);
      lastX = x;
      lastY = y;
      lastZ = z;
    }
    return true;
  }

  // The rounds behind the first. When that has landed the others fly on to the same place. False when all are there.
  drawRounds(burst) {
    const { style, seed, dx, dy, dz } = burst,
      { long, rounds, apart, stray } = style.tracer,
      flownOn = burst.landed ? (this.clock - burst.landed) * burst.speed : 0,
      level = Math.hypot(dx, dy) || 1;
    let flying = false;
    for (let round = 1; round < rounds; round++) {
      const behind = (round + 0.3 * Math.sin(seed + round * 5.3)) * apart - flownOn;
      if (behind <= 0) continue;
      flying = true;
      const flown = burst.flown - behind;
      if (flown <= 1) continue;
      const aside = (Math.sin(seed * 1.7 + round * 2.4) * stray) / level,
        above = Math.cos(seed * 2.3 + round * 3.1) * stray;
      this.tracer(style, burst.x - dx * behind - dy * aside, burst.y - dy * behind + dx * aside, burst.z - dz * behind + above, dx, dy, dz, Math.min(long, flown), flown);
    }
    return flying;
  }

  drawFlash(flash, sprites) {
    const { look, way, craft } = flash,
      { size, sparks } = look,
      [r, g, b] = look.color,
      age = this.clock - flash.since,
      part = age / look.seconds;
    if (part >= 1) return false;
    const fade = (1 - part) ** 2 * this.effects.shooter.liking.flashes,
      open = Math.sqrt(part);
    let { x, y, z } = flash;
    if (craft) {
      // it goes along with the craft that fired
      const along = age * (craft.speed || 0),
        level = Math.cos(craft.pitch || 0) * along;
      x += Math.cos(craft.heading) * level;
      y += Math.sin(craft.heading) * level;
      z += Math.sin(craft.pitch || 0) * along;
    }
    if (way) {
      const front = size * 1.6;
      this.thread(x + way[0] * front, y + way[1] * front, z + way[2] * front, way[0], way[1], way[2], size * 0.4 * fade, size * 1.7, look.color);
    }
    sprites.add(x, y, z, size * (0.55 + 0.45 * open), r, g, b, fade * 1.2);
    if (sparks) this.drawSparks(x, y, z, flash.seed, sparks, part, open, look.color);
    sprites.add(x, y, z, size * look.core * (1 - part * 0.5), FLASH_CORE[0], FLASH_CORE[1], FLASH_CORE[2], fade * 1.4);
    return true;
  }

  drawSparks(x, y, z, seed, reach, part, open, tint) {
    for (let i = 0; i < SPARKS; i++) {
      const turn = seed + i * 2.4,
        dz = Math.sin(seed * 3 + i * 1.9),
        level = Math.sqrt(1 - dz * dz),
        dx = Math.cos(turn) * level,
        dy = Math.sin(turn) * level,
        out = reach * (0.25 + 0.75 * open) * (0.6 + 0.4 * Math.sin(turn * 7));
      this.thread(x + dx * out, y + dy * out, z + dz * out, dx, dy, dz, reach * 0.022 * (1 - part), reach * 0.45 * (1 - part), tint);
    }
  }
}
