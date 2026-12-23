// Plays the Fleet Battle cutscenes on this page: takes the beats of sfshots.js in turn, plans each one's shot as it
// starts, places the camera, and says what the HUD draws over it (sfhud.js). Also the view of the battle behind the
// Hangar between two flights.

import { lighting } from '../model.js';
import { travelOf } from './sfarrival.js';
import { displayName } from './sfnotices.js';
import { endingBeats, halfOf, hidden, lens, moveAt, openingBeats, planShot, planWide, worthWatching } from './sfshots.js';

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = x => ((x = clamp(x)), x * x * (3 - 2 * x));
const BARS_IN = 0.8; // seconds for the black bars to close
const PLACED_BY = 1.5; // how long an opening waits for the host to say where our fleet is
const FROM_BLACK = 0.7; // and for the opening to come up from black
const FLASH = 0.35; // the opening ends on a flash this long, into the pilot's own jump
const SHAKE = 1.1; // the most the camera is thrown (degrees), by a big ship breaking up close by
const WATCH = [8, 11]; // seconds on one ship behind the Hangar

// The kinds of shot shown lately, which the next cutscenes avoid.
const lately = [];
function showed(shot) {
  if (!shot?.family) return;
  lately.push(shot.family);
  if (lately.length > 5) lately.shift();
}

const there = u => !u.dead && !hidden(u);

// Shakes the camera when a ship comes out of its jump or breaks up near it.
class Shake {
  constructor(world) {
    this.world = world;
    this.was = new Map();
    this.k = 0;
    this.t = 0;
  }
  add(cam, t) {
    const dt = clamp(t - this.t, 0, 0.1),
      p = cam.position;
    this.t = t;
    this.k *= Math.exp(-dt * 1.9);
    for (const u of this.world.units) {
      if (u.isFighter || u.isSquad || !(u.hitA > 0)) continue;
      const now = u.dead ? 2 : there(u) ? 1 : 0,
        was = this.was.get(u);
      this.was.set(u, now);
      if (was === undefined || now <= was || (was === 0 && now === 2)) continue;
      if (now === 1 && travelOf(u).slow) continue; // (a portal gives no jolt)
      const near = clamp((halfOf(u) * (now === 2 ? 1.6 : 0.9)) / Math.max(1, Math.hypot(u.x - p.x, u.y - p.y, (u.z || 0) - p.z)));
      this.k = Math.max(this.k, near * (now === 2 ? 1 : 0.6));
    }
    const a = this.k * this.k * SHAKE * (Math.PI / 180);
    if (a < 1e-4) return;
    cam.rotateX(a * (Math.sin(t * 31) + 0.6 * Math.sin(t * 53 + 1)) * 0.6);
    cam.rotateY(a * (Math.sin(t * 27 + 2) + 0.6 * Math.sin(t * 47 + 4)) * 0.6);
  }
}

// The camera takes the place shot `shot` gives it `t` seconds in.
function aim(cam, shot, t) {
  const { eye, look, fov } = moveAt(shot, t);
  cam.position.set(eye[0], eye[1], eye[2]);
  cam.up.set(0, 0, 1);
  cam.lookAt(look[0], look[1], look[2]);
  const f = lens(fov, cam.aspect);
  if (Math.abs(cam.fov - f) > 0.01) {
    cam.fov = f;
    cam.updateProjectionMatrix();
  }
}

export class FleetScene {
  constructor(world, cam, beats, dur) {
    this.world = world;
    this.cam = cam;
    this.beats = beats;
    this.dur = dur;
    this.fov = cam.fov;
    this.i = -1;
    this.shake = new Shake(world);
  }

  // Null when the pilot's fleet is not there to be watched.
  static opening(world, cam, team, dur, commands) {
    const plan = left => openingBeats(world, world.starfighterMode, team, left, commands),
      beats = plan(dur);
    if (!beats) return null;
    const scene = new FleetScene(world, cam, beats, dur);
    scene.opens = true;
    // (a joined player's page makes the fleet before it hears where each ship is: the picture stays black until then)
    const unplaced = () => world.units.some(u => u.netUnseen && !u.isFighter && !u.isSquad && u.player?.team === team);
    if (unplaced()) scene.waits = t => t < PLACED_BY && unplaced();
    scene.plan = plan;
    return scene;
  }

  // `lead`: the craft the pilot was flying when the battle ended, if any.
  static ending(world, cam, team, won, acts, dur, lead = null, inCockpit = false) {
    return new FleetScene(world, cam, endingBeats(world, { won, team, acts: acts.filter(a => a?.unit), flown: lead && flownOn(cam, lead, inCockpit) }), dur);
  }

  // Which beat it is, `t` seconds in. Its shot is planned as it starts; when nothing suits, the last shot goes on.
  tick(t) {
    if (this.waits) {
      if (this.waits(t)) return;
      this.waits = null;
      this.began = t;
      const beats = this.plan(this.dur - t);
      if (beats) this.beats = beats.map(b => ({ ...b, at: b.at + t }));
    }
    let i = 0;
    this.beats.forEach((b, k) => t >= b.at && (i = k));
    if (i === this.i) return;
    this.i = i;
    const b = this.beats[i],
      left = Math.max(1, b.at + b.dur - t),
      opts = { dur: left, aspect: this.cam.aspect, avoid: new Set(lately), sun: lighting.sunDir.value.toArray() };
    let shot = b.plan(opts);
    if (!shot && !this.shot) shot = planWide(this.world, { x: 0, y: 0, z: 0 }, this.world.units.filter(u => u.hitA > 0 && !u.isFighter), { ...opts, far: 6000 });
    if (!shot) return;
    showed(shot);
    this.shot = shot;
    this.from = t;
  }

  frame(t) {
    if (!this.shot) return;
    aim(this.cam, this.shot, Math.max(0, t - this.from));
    this.shake.add(this.cam, t);
  }

  // What is drawn over the picture: how far the bars are in, black and white-blue over all of it (0 to 1), and a caption.
  over(t) {
    const b = this.beats[this.i],
      out = { bars: smooth(t / BARS_IN), black: 0, flash: 0, caption: null };
    if (!this.opens) return out;
    out.black = this.waits ? 1 : 1 - smooth((t - (this.began || 0)) / FROM_BLACK);
    const jump = clamp((t - this.dur + FLASH) / FLASH) ** 2;
    if (travelOf().flash) out.flash = jump;
    else out.black = Math.max(out.black, jump);
    if (!b) return out;
    const foe = b.whose === 'theirs',
      name = b.ship && displayName(b.ship.type, '').toUpperCase(),
      text = b.name === 'enemy' ? 'ENEMY FLEET' : b.name === 'command' ? [foe ? 'ENEMY COMMAND SHIP' : 'COMMAND SHIP', name].filter(Boolean).join(' · ') : '';
    if (text) out.caption = { text, foe, a: smooth((t - b.at - 0.3) / 0.4) * smooth((b.at + b.dur - t) / 0.3) };
    return out;
  }

  // How much of the result is shown (0 to 1): as the ending starts, and again over its last shot.
  titleAt(t) {
    const last = this.beats[this.beats.length - 1];
    return Math.max(smooth((t - 0.5) / 0.6) * (1 - smooth((t - 6) / 0.8)), smooth((t - last.at - 0.5) / 0.6));
  }

  // The lens as it was, for the view that comes next.
  end() {
    if (!this.cam || this.cam.fov === this.fov) return;
    this.cam.fov = this.fov;
    this.cam.updateProjectionMatrix();
  }
}

// The start of the shot of the pilot's own craft: the camera's place and the craft's speed. From the cockpit it starts
// behind the craft.
function flownOn(cam, u, inCockpit) {
  const e = cam.matrixWorld.elements,
    dir = [-e[8], -e[9], -e[10]],
    h = u.heading || 0,
    p = u.pitch || 0,
    v = u.speed || 0,
    back = Math.max(24, (u.hitRadius || 8) * 3.8),
    eye = inCockpit ? [u.x - Math.cos(h) * back, u.y - Math.sin(h) * back, (u.z || 0) + back * 0.25] : [cam.position.x, cam.position.y, cam.position.z];
  return { unit: u, eye0: eye, dir0: inCockpit ? [Math.cos(h), Math.sin(h), 0] : dir, v: [Math.cos(h) * Math.cos(p) * v, Math.sin(h) * Math.cos(p) * v, Math.sin(p) * v], fov0: cam.fov };
}

// The battle behind the Hangar: one ship after another (sfshots.js worthWatching).
export class BattleWatch {
  constructor(world, cam, team) {
    Object.assign(this, { world, cam, team, fov: cam.fov, shot: null, unit: null, until: 0, from: 0 });
  }

  // `t` is any clock in seconds. False when there is nothing to watch.
  frame(t) {
    const lost = this.unit && !there(this.unit) && !this.lostAt;
    if (lost) this.lostAt = t;
    if (!this.shot || t >= this.until || (this.lostAt && t > this.lostAt + 2.5)) {
      const w = t >= (this.next || 0) && worthWatching(this.world, this.team, this.unit),
        dur = WATCH[0] + Math.random() * (WATCH[1] - WATCH[0]),
        shot = w && planShot(this.world, w.unit, w.families, { to: w.to, dur, aspect: this.cam.aspect, avoid: new Set(lately), sun: lighting.sunDir.value.toArray() });
      if (shot) {
        showed(shot);
        Object.assign(this, { shot, unit: w.unit, from: t, until: t + dur, lostAt: 0 });
      } else if (w || w === null) this.next = t + 0.5; // (it looks again twice a second)
    }
    if (!this.shot) return false;
    aim(this.cam, this.shot, t - this.from);
    return true;
  }

  end() {
    if (this.cam.fov === this.fov) return;
    this.cam.fov = this.fov;
    this.cam.updateProjectionMatrix();
  }
}
