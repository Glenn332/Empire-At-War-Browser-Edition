// The orders, formations and spacings of a pilot's wingmen, for a mode whose script sets the rule Wing_Orders. Without it
// they cover the pilot or attack the target. Runs where the battle runs: on the host for the players who joined.
import * as THREE from '../../vendor/three/build/three.module.js';
import { LOGIC_FPS } from './sim.js';
import { cruisingOf } from './pilotcruise.js';
import { leavingOf } from './wingarrival.js';

export const ORDERS = { Attack: 'attack my target', Cover: 'cover me', Form_Up: 'form up', Free: 'engage at will' };
export const FORMATIONS = ['Sword', 'Daggers', 'Shield'];
export const SPACINGS = { Close: 0.45, Regular: 1.6, Loose: 3.2 };
const SPACING_NAMES = Object.keys(SPACINGS);
const REACH = { cover: 950, threat: 1200, attack: 2000, free: 3200 };
const LOOK_EVERY = 0.4;
const MORPH = 2.5; // how fast wingmen change their places, per second
const WEAVE = 4;
const KEEP_ROLL = 0.45; // of the leader's roll
const MOST_ROLL = 0.55;
const _roll = new THREE.Quaternion(),
  _turn = new THREE.Quaternion(),
  _place = new THREE.Vector3(),
  _ahead = new THREE.Vector3();
const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const distance2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + ((a.z || 0) - (b.z || 0)) ** 2;
const AXES = { across: new THREE.Vector3(0, 1, 0), up: new THREE.Vector3(0, 0, 1), along: new THREE.Vector3(1, 0, 0) };

// Where wingman `index` of `count` flies, from 0, as seen by the leader: ahead, to the side, up.
export function formationPlace(formation, index, count, out) {
  const seat = index + 1;
  if (formation === 'Sword') return out.set(-72 * seat, 0, 24 * seat);
  if (formation === 'Shield') return shieldPlace(seat, count + 1, out);
  // the first beside the leader, the others in pairs further back, each with a second craft behind it
  const pair = Math.floor(seat / 2);
  if (pair === 0) return out.set(-44, 52, -10);
  const second = seat % 2,
    side = pair % 2 ? -1 : 1;
  return out.set(-92 * pair - 40 * second, side * (86 + 44 * (pair - 1) + 44 * second), 16 * pair - 10 * second);
}

// All in one plane with the leader: five in a circle, more in rows.
function shieldPlace(seat, all, out) {
  if (all === 5) {
    const angle = (seat * Math.PI * 2) / 5;
    return out.set(0, Math.sin(angle) * 78, (Math.cos(angle) - 1) * 78);
  }
  const columns = Math.max(2, Math.ceil(Math.sqrt(all)));
  return out.set(0, (seat % columns) * 72, -Math.floor(seat / columns) * 62);
}

export class WingOrders {
  // pilot: me, world, target and, where it is known, hurtBy and hurtAt
  constructor(pilot) {
    this.pilot = pilot;
    this.order = 'Free';
    this.formation = 'Daggers';
    this.spacing = 'Regular';
    this.places = new WeakMap();
    this.enemies = [];
    this.lookedAt = -Infinity;
  }

  reset() {
    this.order = 'Free';
    this.enemies = [];
    this.lookedAt = -Infinity;
  }

  // The same order again leaves the wingmen free.
  give(order) {
    this.order = this.order === order ? 'Free' : order;
  }

  nextFormation() {
    this.formation = FORMATIONS[(FORMATIONS.indexOf(this.formation) + 1) % FORMATIONS.length];
  }

  nextSpacing() {
    this.spacing = SPACING_NAMES[(SPACING_NAMES.indexOf(this.spacing) + 1) % SPACING_NAMES.length];
  }

  rows() {
    return [this.order, this.formation, this.spacing];
  }

  take(rows) {
    const [order, formation, spacing] = Array.isArray(rows) ? rows : [];
    if (Object.hasOwn(ORDERS, order)) this.order = order;
    if (FORMATIONS.includes(formation)) this.formation = formation;
    if (Object.hasOwn(SPACINGS, spacing)) this.spacing = spacing;
  }

  // The enemy craft near the leader, the nearest first.
  look() {
    const { me, world } = this.pilot;
    if (Math.abs(world.time - this.lookedAt) < LOOK_EVERY) return this.enemies;
    this.lookedAt = world.time;
    const found = [];
    for (const unit of world.units) {
      if (!unit.isFighter || unit.dead || unit.hyper || unit.cloaked || unit.player.id < 0 || unit.player.team === me.player.team) continue;
      const far = distance2(unit, me);
      if (far < REACH.free ** 2) found.push([far, unit]);
    }
    found.sort((a, b) => a[0] - b[0]);
    this.enemies = found.slice(0, 12).map(([, unit]) => unit);
    return this.enemies;
  }

  within(reach) {
    const { me } = this.pilot;
    return this.look().filter(unit => !unit.dead && distance2(unit, me) < reach * reach);
  }

  threat() {
    const { me, hurtBy, hurtAt, world } = this.pilot;
    if (hurtBy?.isFighter && !hurtBy.dead && world.time - hurtAt < 6 && distance2(hurtBy, me) < REACH.threat ** 2) return hurtBy;
    return this.within(REACH.cover)[0] || null;
  }

  targetFor(index) {
    const { me, target } = this.pilot;
    // (a craft that was just bought has its pilot before the pilot sits in it)
    if (!me || this.order === 'Form_Up') return null;
    if (this.order === 'Attack') return target && !target.dead && target.player.team !== me.player.team ? target : this.within(REACH.attack)[0] || null;
    if (this.order === 'Cover' || index === 0) return this.threat();
    const near = this.within(REACH.free);
    return near[(index - 1) % near.length] || null;
  }

  // Where wingman `index` of `count` flies now, how fast, and at whom it fires.
  steer(unit, lead, top, low, index, count, out) {
    const leaving = leavingOf(this.pilot.world, unit, lead),
      target = leaving?.isKept ? null : this.targetFor(index);
    if (target) {
      this.chase(unit, target, top, low, out);
      if (leaving) out.k *= leaving.turn;
      return out;
    }
    const place = this.placeOf(unit, index, count, leaving),
      { heading = 0, pitch = 0, roll = 0 } = lead;
    _turn.setFromAxisAngle(AXES.up, heading);
    _turn.multiply(_roll.setFromAxisAngle(AXES.across, -pitch));
    _ahead.copy(AXES.along).applyQuaternion(_turn);
    _turn.multiply(_roll.setFromAxisAngle(AXES.along, -clamp(roll * KEEP_ROLL, -MOST_ROLL, MOST_ROLL)));
    _place.copy(place).applyQuaternion(_turn);
    const x = lead.x + _place.x,
      y = lead.y + _place.y,
      z = (lead.z || 0) + _place.z,
      far = Math.max(lead.speed || 0, unit.speed || 0, 30) / Math.max(0.1, unit.turnRate),
      behind = (x - unit.x) * _ahead.x + (y - unit.y) * _ahead.y + (z - (unit.z || 0)) * _ahead.z;
    out.x = x + _ahead.x * far;
    out.y = y + _ahead.y * far;
    out.z = z + _ahead.z * far;
    out.v = clamp((lead.speed || 0) + clamp(behind * 1.3, -top * 0.5, top * 0.9), low * 0.5, Math.max(top * 1.6, cruisingOf(unit)));
    out.k = (out.v > top && top > 0 ? out.v / top : 1) * (leaving?.turn ?? 1);
    out.fire = null;
    return out;
  }

  chase(unit, target, top, low, out) {
    const near = this.pilot.world.flight(unit).follow || 60;
    out.x = target.x;
    out.y = target.y;
    out.z = target.z || 0;
    out.v = distance2(target, unit) < near * near * 4 ? Math.max(low, target.speed || 0) : top;
    out.k = 1;
    out.fire = target;
    return out;
  }

  // Wingmen glide from one place to the next when the formation changes.
  placeOf(unit, index, count, leaving = null) {
    if (leaving?.isKept) {
      const { ahead, aside, up } = leaving.place,
        kept = this.places.get(unit) || new THREE.Vector3();
      this.places.set(unit, kept);
      return kept.set(ahead, aside, up);
    }
    const wanted = formationPlace(this.formation, index, count, _place).multiplyScalar(SPACINGS[this.spacing]);
    if (this.formation === 'Daggers' && !leaving) wanted.z += WEAVE * Math.sin(this.pilot.world.time * 0.9 + index * 1.7);
    let place = this.places.get(unit);
    if (!place) this.places.set(unit, (place = wanted.clone()));
    return place.lerp(wanted, Math.min(1, (leaving?.glide ?? MORPH) / LOGIC_FPS));
  }
}
