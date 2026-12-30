// What the script of a mode knows about the hands of its pilot (the Lua object Pilot, see pilotscript.js): which controls
// were used and how far the craft was turned, and which controls do nothing for now. A battle whose script never asks
// has none of it.
import { FLIGHT_ACTIONS } from './flightkeys.js';

export const AIM = 'Aim'; // the mouse and the stick that steers
const SAME_KEY = { ShiftRight: 'ShiftLeft', NumpadEnter: 'Enter' };
const ON_TARGET = 0.075; // radians between the nose and where shots meet a craft
const ROLLS = 0.2;

export const codeOf = action => (action === AIM ? AIM : FLIGHT_ACTIONS[action][0]);
const keyOf = code => SAME_KEY[code] || code;

export class PilotWatch {
  constructor(shooter) {
    this.shooter = shooter;
    this.locked = new Set();
    this.uses = new Map();
    // radians and seconds since the battle began
    this.turned = { Left: 0, Right: 0, Up: 0, Down: 0 };
    this.rolled = { Left: 0, Right: 0 };
    this.boosted = 0;
    this.onTarget = 0;
    this.pauses = 0;
    this.wasPaused = false;
    this.weaponsFired = 0;
    this.strongShots = 0;
    this.last = { me: null, ammo: 0, wait: 0 };
  }

  lock(actions) {
    for (const action of actions) this.locked.add(codeOf(action));
  }

  unlock(actions) {
    for (const action of actions) this.locked.delete(codeOf(action));
  }

  usesOf(code) {
    return this.uses.get(code) || 0;
  }

  // A key or button goes down; false when it does nothing now.
  takes(code) {
    const key = keyOf(code);
    if (this.locked.has(key)) return false;
    this.uses.set(key, this.usesOf(key) + 1);
    return true;
  }

  isLocked(action) {
    return this.locked.has(codeOf(action));
  }

  // Before the craft reads the controls: what is locked is let go.
  hold() {
    if (!this.locked.size) return;
    const { keys, mouse, stick, pad, flightStick } = this.shooter;
    for (const code of keys) if (this.locked.has(keyOf(code))) keys.delete(code);
    if (this.isLocked(AIM)) mouse.dx = mouse.dy = stick.x = stick.y = pad.rx = pad.ry = 0;
    if (this.isLocked(pad.ly < 0 ? 'Throttle_Up' : 'Throttle_Down')) pad.ly = 0;
    if (this.isLocked(pad.lx < 0 ? 'Roll_Left' : 'Roll_Right')) pad.lx = 0;
    if (!flightStick?.isActive) return;
    if (this.isLocked(AIM)) flightStick.pitch = flightStick.yaw = 0;
    if (this.isLocked('Throttle_Up') || this.isLocked('Throttle_Down')) flightStick.throttle = null;
    if (this.isLocked(flightStick.roll < 0 ? 'Roll_Left' : 'Roll_Right')) flightStick.roll = 0;
  }

  // After it did: the mouse buttons and triggers, and what the pilot did in this frame.
  look(seconds, paused) {
    const { ctl } = this.shooter;
    if (this.isLocked('Fire')) ctl.fire = false;
    if (this.isLocked('Second_Weapon')) ctl.second = ctl.fire2 = false;
    if (this.isLocked('Boost')) ctl.boost = false;
    if (this.isLocked('Drift')) ctl.drift = false;
    if (paused && !this.wasPaused) this.pauses++;
    this.wasPaused = paused;
    if (!paused) this.measure(seconds * (this.shooter.game.speed || 1));
  }

  measure(seconds) {
    const { av, ctl, levelling, boosting } = this.shooter;
    this.turned[av.y > 0 ? 'Right' : 'Left'] += Math.abs(av.y) * seconds;
    this.turned[av.p > 0 ? 'Up' : 'Down'] += Math.abs(av.p) * seconds;
    if (!levelling && Math.abs(ctl.roll) > ROLLS) this.rolled[ctl.roll > 0 ? 'Right' : 'Left'] += seconds;
    if (boosting) this.boosted += seconds;
    if (this.isOnTarget()) this.onTarget += seconds;
    this.countShots();
  }

  // Missiles go down by one when one is fired, and the strong shot has to wait after it.
  countShots() {
    const { me, ammo, alternate } = this.shooter,
      { last } = this;
    if (last.me === me) {
      if (ammo < last.ammo) this.weaponsFired += last.ammo - ammo;
      if (alternate.wait > last.wait) this.strongShots++;
    }
    this.last = { me, ammo, wait: alternate.wait };
  }

  // Whether the nose points at where shots would meet an enemy craft in reach.
  isOnTarget() {
    const { me, guns, world } = this.shooter,
      [gun] = guns;
    if (!gun) return false;
    return world.units.some(unit => unit.isFighter && !unit.dead && !unit.hyper && unit.player.id >= 0 && unit.player.team !== me.player.team && this.pointsAt(unit, gun));
  }

  pointsAt(unit, { range, speed }) {
    const { me } = this.shooter,
      far = Math.hypot(unit.x - me.x, unit.y - me.y, (unit.z || 0) - (me.z || 0));
    if (far > range || far < 1) return false;
    const time = far / Math.max(1, speed),
      flat = unit.speed * Math.cos(unit.pitch || 0) * time,
      x = unit.x + Math.cos(unit.heading) * flat - me.x,
      y = unit.y + Math.sin(unit.heading) * flat - me.y,
      z = (unit.z || 0) + Math.sin(unit.pitch || 0) * unit.speed * time - (me.z || 0),
      level = Math.cos(me.pitch || 0),
      ahead = (x * Math.cos(me.heading) * level + y * Math.sin(me.heading) * level + z * Math.sin(me.pitch || 0)) / Math.max(1, Math.hypot(x, y, z));
    return ahead > Math.cos(ON_TARGET);
  }
}
