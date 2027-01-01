// How computer pilots use the ways of a land map (groundways.js): they fly into one to get away from whoever is behind them, or
// after an enemy who is in one. They line up with it before they go in, slow down for its bends, and climb out of it at its
// end, or anywhere when nothing is over it. How often they think of it is Ways of their level (pilotlevels.js).
import { clamp } from './groundshape.js';
import { BEND, STEP, radiusOf } from './groundways.js';
import { canFight, distance } from './pilotsenses.js';
import { simRandom } from './simrandom.js';

const THINKS_EVERY = 0.4;
const REST = 6; // seconds until it thinks of a way again
const ENTRY = { least: 160, most: 1600, side: 1.2, cost: 500 }; // how far off a way in may be, and how far to its side
const RUN_IN = { seconds: 1.5, least: 240, climbs: [0, 0.25, 0.5] }; // it lines up on a line this long before a way, level or from above
const STEERS_AHEAD = 1.5; // times the circle it turns in
const LINED_UP = 0.45; // radians
const NARROWER = 0.7; // of the room it likes, for the way in itself
const LONGEST = 9; // seconds to line up in
const FOLLOW_WITHIN = 1500;
const HIDE_FROM = 1400;
const AHEAD = { seconds: 0.42, least: 60 }; // the place it steers for
const BRAKES = 0.8; // seconds ahead that it looks for bends, or longer where its engines take longer to slow it down
const GRIP = 0.75; // the share of its turning it plans a bend with
const LEAST_SPEED = 0.45; // of its top speed
const DANGER = 0.15; // seconds between two looks at whether the way is as free as it should be
const CALM = 3; // seconds without a reason until it leaves
// the way out: how far it looks for free air, for how long it keeps to it, how fast, and which turns and climbs it tries
const OUT = { far: 320, clear: 700, seconds: 6, speed: 0.7, climbs: [0.7, 0.35, 0.1], turns: [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3] };
const FORK = 1.3; // the sharpest turn into another way

const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

// One pilot on a way.
class Ride {
  constructor() {
    this.way = null;
    this.at = 0; // the place of the line it is at, or goes in at
    this.turn = 1; // 1: along the line, -1: back
    this.isIn = false; // it is lined up and flies in
    this.isInside = false;
    this.gate = { x: 0, y: 0, z: 0 }; // where it lines up
    this.since = 0;
    this.reasonAt = 0; // when it last had a reason to be there
    this.thinkAt = 0;
    this.lookAt = 0;
    this.passed = null; // the last join it went by
    this.outUntil = 0; // it still climbs out of a way it left
    this.out = { x: 0, y: 0, z: 0 };
  }
}

export class PilotWays {
  constructor(world, flight) {
    this.world = world;
    this.flight = flight;
  }

  get ways() {
    return this.world.ground.ways;
  }

  // Turns the order of a pilot who is on a way, goes to one or comes out of one.
  guide(pilot, order) {
    const ride = (pilot.ride ||= new Ride());
    order.isOnWay = false;
    if (pilot.now < ride.outUntil) return this.flyOut(pilot, ride, order);
    if (!ride.way && !this.think(pilot, ride)) return;
    if (!ride.isIn) this.lineUp(pilot, ride, order);
    if (ride.isIn) this.fly(pilot, ride, order);
  }

  // ---- whether to take one ----

  // Whether it takes one now.
  think(pilot, ride) {
    const { now, level } = pilot;
    if (now < ride.thinkAt) return false;
    ride.thinkAt = now + THINKS_EVERY;
    const wanted = this.wanted(pilot);
    if (!wanted) return false;
    if (simRandom() >= level.Ways) {
      ride.thinkAt = now + REST;
      return false;
    }
    return this.take(pilot, ride, wanted);
  }

  // Whom it gets away from, or the enemy it follows with the way that one is on.
  wanted(pilot) {
    const { craft, target } = pilot,
      threat = this.threatOf(pilot);
    if (threat) return distance(craft, threat) < HIDE_FROM ? { threat } : null;
    const on = canFight(craft, target) && distance(craft, target) < FOLLOW_WITHIN && this.wayOf(target);
    return on ? { on } : null;
  }

  threatOf({ craft, evasion, behind }) {
    const threat = evasion.flying && evasion.threat ? evasion.threat : behind;
    return canFight(craft, threat) ? threat : null;
  }

  // The way a craft is on, at which place and in which direction, or null.
  wayOf(craft) {
    const ride = craft.fstate?.mind?.ride;
    if (ride?.isInside) return ride;
    for (const way of this.ways) {
      const at = way.nearest(craft);
      if (way.holds(craft, at)) return { way, at, turn: Math.cos(way.headingAt(at, 1) - craft.heading) >= 0 ? 1 : -1 };
    }
    return null;
  }

  // The nearest way in that it can line up with.
  take(pilot, ride, { on }) {
    const { craft } = pilot;
    let least = Infinity;
    for (const way of on ? [on.way] : this.ways) {
      if (way.isFollowed && !on) continue;
      for (const turn of on ? [on.turn] : [1, -1]) {
        const at = turn > 0 ? 0 : way.last,
          cost = this.costOf(craft, way, at, turn);
        if (cost >= least || !this.findGate(craft, way, at, turn, pilot.level.Ground_Room, ride.gate)) continue;
        least = cost;
        Object.assign(ride, { way, at, turn, isIn: false, isInside: false, since: pilot.now, reasonAt: pilot.now, passed: null });
      }
    }
    // (looking for a gate wrote over that of a nearer one)
    return !!ride.way && this.findGate(craft, ride.way, ride.at, ride.turn, pilot.level.Ground_Room, ride.gate);
  }

  // How far off a way in is, and how much it has to turn for it; Infinity for one it cannot take.
  costOf(craft, way, at, turn) {
    const place = way.places[at],
      far = distance(craft, place),
      heading = Math.atan2(place.y - craft.y, place.x - craft.x),
      toward = Math.abs(wrap(heading - craft.heading)),
      along = Math.abs(wrap(way.headingAt(at, turn) - heading));
    return far < ENTRY.least || far > ENTRY.most || toward > ENTRY.side || along > ENTRY.side
      ? Infinity
      : far + (toward + along) * ENTRY.cost;
  }

  // The place it lines up at, with a free line from there into the way.
  findGate(craft, way, at, turn, room, gate) {
    const place = way.places[at],
      heading = way.headingAt(at, turn),
      far = Math.min(distance(craft, place), Math.max(RUN_IN.least, craft.maxSpeed * RUN_IN.seconds)),
      free = Math.min(room, way.width / 2, way.height / 2);
    gate.x = place.x - Math.cos(heading) * far;
    gate.y = place.y - Math.sin(heading) * far;
    return RUN_IN.climbs.some(climb => {
      gate.z = place.z + far * climb;
      return this.isFree(gate, place, free);
    });
  }

  // How far it likes to stay from the sides of a way.
  roomIn({ level }, way) {
    return Math.min(level.Ground_Room, way.width / 2, way.height / 2);
  }

  // Whether nothing is near the straight way between two places, over it either: rails and bridges are thin.
  isFree(from, to, room) {
    const above = place => ({ x: place.x, y: place.y, z: (place.z || 0) + room });
    return this.flight.isOpen(from, to, room) && !this.flight.isHidden(from, above(to)) && !this.flight.isHidden(above(from), above(to));
  }

  // ---- into it ----

  // Flies to the gate until the nose and the craft are in line with the way in.
  lineUp(pilot, ride, order) {
    const { craft, now } = pilot,
      { way, at, turn, gate } = ride,
      place = way.places[at],
      far = distance(craft, place);
    if (now - ride.since > LONGEST || far < ENTRY.least * 0.6) return this.goOut(pilot, ride, order);
    const heading = Math.atan2(place.y - craft.y, place.x - craft.x),
      climb = Math.atan2(place.z - (craft.z || 0), Math.hypot(place.x - craft.x, place.y - craft.y)),
      isAhead = Math.abs(wrap(heading - craft.heading)) < LINED_UP && Math.abs(climb - (craft.pitch || 0)) < LINED_UP * 1.5;
    if (
      isAhead &&
      Math.abs(wrap(way.headingAt(at, turn) - heading)) < LINED_UP &&
      this.isFree(craft, place, this.roomIn(pilot, way) * NARROWER)
    ) {
      ride.isIn = true;
      ride.lookAt = 0;
      return;
    }
    const before = this.placeBefore(craft, ride, (craft.speed / craft.turnRate) * STEERS_AHEAD);
    if (!this.isFree(craft, before, pilot.level.Ground_Room * NARROWER)) return this.goOut(pilot, ride, order);
    this.steerFor(order, before);
    order.k = Math.max(order.k, pilot.level.Turn);
    order.low = pilot.level.Ground_Room;
  }

  // The place `ahead` of a craft on the line that runs into the way, no farther than where the way begins.
  placeBefore(craft, { way, at, gate }, ahead) {
    const place = way.places[at],
      run = distance(gate, place),
      left = ((place.x - craft.x) * (place.x - gate.x) + (place.y - craft.y) * (place.y - gate.y)) / run,
      share = Math.max(0, left - ahead) / run;
    return {
      x: place.x + (gate.x - place.x) * share,
      y: place.y + (gate.y - place.y) * share,
      z: place.z + (gate.z - place.z) * share,
      left
    };
  }

  steerFor(order, { x, y, z }) {
    order.x = x;
    order.y = y;
    order.z = z;
  }

  // ---- along it ----

  fly(pilot, ride, order) {
    const { craft, now, level } = pilot;
    if (!ride.isInside) ride.isInside = ride.way.holds(craft, ride.at);
    else this.goAlong(craft, ride);
    this.takeJoin(pilot, ride);
    if (this.isDone(pilot, ride)) return this.goOut(pilot, ride, order);
    const { way } = ride,
      ahead = Math.max(AHEAD.least, craft.speed * AHEAD.seconds),
      before = ride.isInside ? null : this.placeBefore(craft, ride, ahead),
      place = before && before.left > ahead ? before : this.placeAhead(pilot, ride, ahead);
    if (now >= ride.lookAt) {
      ride.lookAt = now + DANGER;
      if (ride.isInside ? this.flight.isHidden(craft, place) : !this.isFree(craft, place, this.roomIn(pilot, way) * NARROWER)) {
        if (ride.isInside) return this.goOut(pilot, ride, order);
        // (on its way down to one it can still line up better)
        ride.isIn = false;
        return this.lineUp(pilot, ride, order);
      }
    }
    this.steerFor(order, place);
    order.k = Math.max(order.k, level.Turn);
    order.v = Math.min(order.v, this.speedFor(pilot, ride, order.k));
    order.low = level.Ground_Room;
    // (one with Foresight sees for itself what is on its way down to it)
    order.isOnWay = ride.isInside || !level.Foresight;
  }

  goAlong(craft, ride) {
    const { way, at, turn } = ride,
      on = turn > 0 ? way.nearest(craft, at, at + 6) : way.nearest(craft, at - 6, at);
    if (on >= 0) ride.at = on;
  }

  // The place of the line so far ahead of a craft, also in the way it goes on into. Past the end the line goes straight on.
  placeAhead(pilot, ride, ahead) {
    const { craft } = pilot;
    let { way, at, turn } = ride;
    while (distance(craft, way.places[at]) < ahead) {
      const next = way === ride.way && this.joinAt(pilot, ride, at, 0);
      if (next) ({ way, at, turn } = next);
      if (at === (turn > 0 ? way.last : 0)) break;
      at += turn;
    }
    const place = way.places[at],
      far = distance(craft, place);
    if (far >= ahead) return place;
    const before = way.places[clamp(at - turn, 0, way.last)],
      share = (ahead - far) / Math.max(1, distance(before, place));
    return {
      x: place.x + (place.x - before.x) * share,
      y: place.y + (place.y - before.y) * share,
      z: place.z + (place.z - before.z) * share
    };
  }

  // As fast as the tightest bend ahead lets it turn, and the corner into the way it goes on into.
  speedFor(pilot, ride, k) {
    const { craft } = pilot,
      top = craft.maxSpeed,
      braking = (top * (1 - LEAST_SPEED)) / (this.world.flight(craft).thrust || craft.accel || Infinity),
      many = Math.ceil((top * Math.max(BRAKES, braking)) / STEP);
    let { way, at, turn } = ride,
      radius = Infinity;
    for (let step = 0; step <= many && at >= 0 && at <= way.last; step++, at += turn) {
      radius = Math.min(radius, way.places[at].radius);
      const next = way === ride.way && this.joinAt(pilot, ride, at, 0);
      if (!next) continue;
      const before = way.places[clamp(at - BEND * turn, 0, way.last)],
        after = next.way.places[clamp(next.at + BEND * next.turn, 0, next.way.last)];
      radius = Math.min(radius, radiusOf(before, way.places[at], after));
      ({ way, at, turn } = next);
    }
    return Math.max(top * LEAST_SPEED, radius * craft.turnRate * k * GRIP);
  }

  // Goes on from the end of a way into one that meets it, and turns off after an enemy who did.
  takeJoin(pilot, ride) {
    const next = this.joinAt(pilot, ride, ride.at, 1);
    if (!next) return;
    ride.passed = next.way.joins.find(other => other.way === ride.way && other.at === next.at) || null;
    Object.assign(ride, next);
  }

  // The way it takes at a place of its own, or up to `near` places from there: { way, at, turn }, or null.
  joinAt({ craft, target }, { way, turn, passed }, at, near) {
    const isAtEnd = at === (turn > 0 ? way.last : 0);
    for (const join of way.joins) {
      if (join === passed || Math.abs(join.at - at) > near) continue;
      if (!isAtEnd && !(canFight(craft, target) && this.wayOf(target)?.way === join.way)) continue;
      const heading = way.headingAt(at, turn),
        [forward, back] = [1, -1].map(other => Math.abs(wrap(join.way.headingAt(join.to, other) - heading))),
        next = forward <= back ? 1 : -1;
      if (Math.min(forward, back) > FORK || join.to === (next > 0 ? join.way.last : 0)) continue;
      return { way: join.way, at: join.to, turn: next };
    }
    return null;
  }

  isDone(pilot, ride) {
    const { craft, now, target } = pilot,
      { way, at, turn } = ride;
    if (at === (turn > 0 ? way.last : 0)) return true;
    if (ride.isInside ? !way.holds(craft, at) : now - ride.since > LONGEST) return true;
    if (this.threatOf(pilot) || (canFight(craft, target) && this.wayOf(target))) ride.reasonAt = now;
    return !way.isCovered && now - ride.reasonAt > CALM && this.findOut(pilot, ride.out, OUT.climbs[0]);
  }

  // ---- out of it ----

  goOut(pilot, ride, order) {
    ride.way = ride.passed = null;
    ride.isIn = ride.isInside = false;
    ride.thinkAt = pilot.now + REST;
    ride.outUntil = pilot.now + OUT.seconds;
    ride.lookAt = 0;
    this.flyOut(pilot, ride, order);
  }

  // Climbs where the air is free until it is high enough to fly as it does without a way.
  flyOut(pilot, ride, order) {
    const { craft, now } = pilot;
    if (now >= ride.lookAt) {
      ride.lookAt = now + DANGER;
      if (this.isClear(pilot) || !this.findOut(pilot, ride.out)) {
        ride.outUntil = 0;
        return;
      }
    }
    this.steerFor(order, ride.out);
    order.k = Math.max(order.k, pilot.level.Turn);
    order.v = Math.min(order.v, craft.maxSpeed * OUT.speed);
    order.low = pilot.level.Ground_Room;
    order.isOnWay = !pilot.level.Foresight;
  }

  // Whether it is high enough here and where its nose points.
  isClear({ craft, level }) {
    const ahead = { x: craft.x + Math.cos(craft.heading) * OUT.clear, y: craft.y + Math.sin(craft.heading) * OUT.clear, z: craft.z || 0 };
    return !this.flight.isLow(craft) && this.isFree(craft, ahead, level.Ground_Room);
  }

  // The steepest free way up, with the smallest turn to it. Returns whether there is one.
  findOut({ craft, level }, out, least = 0) {
    for (const climb of OUT.climbs)
      for (const turn of climb < least ? [] : OUT.turns) {
        out.x = craft.x + Math.cos(craft.heading + turn) * OUT.far;
        out.y = craft.y + Math.sin(craft.heading + turn) * OUT.far;
        out.z = (craft.z || 0) + OUT.far * climb;
        if (this.isFree(craft, out, level.Ground_Room * NARROWER)) return true;
      }
    return false;
  }
}
