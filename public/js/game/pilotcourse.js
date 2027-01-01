// Computer pilots who fly a course that a mode's script draws (the Lua call Control.Set_Course): a patrol past some places,
// a run through a canyon, a race. They fly a rounded line through its points, brake for its bends, come round again for a
// point they missed and go past others without touching them. How well is said by their level (pilotlevels.js). Asked in
// every step (combatpilots.js), only for craft that have a course.
import { clamp } from './groundshape.js';
import { ahead, canFight, distance } from './pilotsenses.js';
import { simRandom } from './simrandom.js';

export const MOST_COURSE_POINTS = 256;
const PIECES = 12; // of the line between two points
const AHEAD = { seconds: 0.55, least: 50 }; // the place it steers for
const LOOKS = 5; // pieces of the line in which it looks for where it is
const INSIDE = 0.75; // of the room at a point that the best line uses
const SMOOTHER = 24; // rounds of drawing it
const LEAST_SPEED = 0.35; // of its top speed
const PAUSE = 0.3; // seconds without being asked, after which its way since then does not count
const RUN_IN = 2.6; // times the circle it turns in: how far before a point it missed it comes back to its line
const LOST = 6; // times that circle: so far off the line it comes back to it as well
const OTHERS = { reach: 260, seconds: 1.1, room: 2.2, least: 26 }; // whom it goes round: how far off, how soon it would meet them, how wide
const PREY = { reach: 1400, cone: Math.cos(0.5), every: 0.4 };

const DIMENSIONS = ['x', 'y', 'z'];
const wrapIndex = (index, length) => ((index % length) + length) % length;
const turnCircle = craft => craft.maxSpeed / Math.max(0.2, craft.turnRate);

// The corner of three places: the radius of the circle through them.
function radiusOf(before, here, after) {
  const [one, two, three] = [distance(before, here), distance(here, after), distance(before, after)],
    half = (one + two + three) / 2,
    area = Math.sqrt(Math.max(0, half * (half - one) * (half - two) * (half - three)));
  return area > 1e-6 ? (one * two * three) / (4 * area) : Infinity;
}

// A smooth curve through b and c, share from 0 to 1 between them.
function between(a, b, c, d, share) {
  const two = share * share,
    three = two * share,
    place = {};
  for (const axis of DIMENSIONS)
    place[axis] =
      0.5 *
      (2 * b[axis] +
        (c[axis] - a[axis]) * share +
        (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * two +
        (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * three);
  return place;
}

// The line of one pilot. points: { x, y, z, room, speed }; cut: how far it goes to the inside of the bends, from 0 to 1;
// errors: how far it is off at each point, as [x, y, z] in shares of the room there
export function lineThrough(points, isRound, cut, errors = null) {
  const { length } = points,
    spots = points.map(({ x, y, z }) => ({ x, y, z })),
    besideOf = index => (isRound ? wrapIndex(index, length) : clamp(index, 0, length - 1));
  for (let round = 0; round < SMOOTHER; round++)
    points.forEach((point, index) => {
      if (!isRound && (index === 0 || index === length - 1)) return;
      const spot = spots[index],
        [before, after] = [spots[besideOf(index - 1)], spots[besideOf(index + 1)]],
        way = DIMENSIONS.map(axis => (spot[axis] + (before[axis] + after[axis]) / 2) / 2 - point[axis]),
        far = Math.hypot(...way),
        share = Math.min(1, (point.room * INSIDE * cut) / (far || 1));
      DIMENSIONS.forEach((axis, i) => (spot[axis] = point[axis] + way[i] * share));
    });
  errors?.forEach((error, index) => DIMENSIONS.forEach((axis, i) => (spots[index][axis] += error[i] * points[index].room)));
  const places = [];
  for (let index = 0; index < (isRound ? length : length - 1); index++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map(step => spots[besideOf(index + step)]),
      [from, to] = [points[index], points[besideOf(index + 1)]];
    for (let piece = 0; piece < PIECES; piece++)
      places.push({ ...between(a, b, c, d, piece / PIECES), speed: Math.min(from.speed, to.speed), radius: Infinity });
  }
  if (!isRound) places.push({ ...spots.at(-1), speed: points.at(-1).speed, radius: Infinity });
  places.forEach((place, index) => {
    const [before, after] = [-2, 2].map(
      step => places[isRound ? wrapIndex(index + step, places.length) : clamp(index + step, 0, places.length - 1)]
    );
    place.radius = radiusOf(before, place, after);
  });
  return places;
}

// How near a craft came to a place on its way from one place to another.
function nearestOnWay(place, from, to) {
  const way = DIMENSIONS.map(axis => (to[axis] || 0) - (from[axis] || 0)),
    off = DIMENSIONS.map(axis => place[axis] - (from[axis] || 0)),
    long = way.reduce((sum, part) => sum + part * part, 0),
    share = long ? clamp(way.reduce((sum, part, i) => sum + part * off[i], 0) / long, 0, 1) : 0;
  return Math.hypot(...way.map((part, i) => off[i] - part * share));
}

// One craft on a course.
class Ride {
  constructor(course, craft, number) {
    this.course = course;
    this.line = null;
    this.errors = [];
    this.cut = 0;
    this.at = 0; // the place of the line it is at
    this.next = 0; // the point it has to come to now
    this.lap = 1;
    this.isBack = false; // it flies back to its line
    this.before = { x: craft.x, y: craft.y, z: craft.z || 0 };
    this.askedAt = -1;
    this.lane = ((number % 5) - 2) / 3; // craft of a squadron fly beside each other
    this.passed = null; // whom it goes by, and on which side
    this.way = 0;
    this.prey = null;
    this.preyAt = 0;
  }
}

export class PilotCourses {
  constructor() {
    this.rides = new Map(); // by craft
    this.finished = []; // since the last step: { craft, course }
  }

  // course: { points, laps (0: without end), speed, fights, told }, or null to let them go
  set(craft, course) {
    craft.forEach((one, number) => {
      if (course) this.rides.set(one, new Ride(course, one, number));
      else this.rides.delete(one);
    });
  }

  // A craft that was put somewhere else came past nothing on the way.
  forget(craft) {
    const ride = this.rides.get(craft);
    if (ride) ride.askedAt = -1;
  }

  // The point it has to come to next, from 1, the lap it is in and how far that point is.
  stateOf(craft) {
    const ride = this.rides.get(craft);
    return ride && { Point: ride.next + 1, Lap: ride.lap, Distance: distance(craft, ride.course.points[ride.next]) };
  }

  // Lets go of craft that are lost, and tells of those that have done their course, for a squadron the first of its craft.
  step(tell) {
    if (this.rides.size) for (const craft of this.rides.keys()) if (craft.dead) this.rides.delete(craft);
    if (!this.finished.length) return;
    const { finished } = this;
    this.finished = [];
    for (const { craft, course } of finished) {
      const who = craft.squad || craft;
      if (course.told.has(who)) continue;
      course.told.add(who);
      tell(craft);
    }
  }

  // The order of a pilot for this step, or null when it has no course.
  guide(pilots, pilot) {
    const { craft } = pilot,
      ride = this.rides.get(craft);
    if (!ride) return null;
    if (!ride.line) this.start(pilot, ride);
    if (!this.pass(ride, craft, pilot.now)) return this.end(ride, craft);
    this.follow(ride, craft);
    const { order } = pilots,
      place = ride.isBack ? ride.line[ride.at] : this.placeAhead(ride, craft);
    Object.assign(order, { k: 1, fire: null, low: 0, isOnWay: false, isHiding: false });
    for (const axis of DIMENSIONS) order[axis] = place[axis];
    order.v = this.speedFor(pilots, pilot, ride);
    this.goRound(pilots, ride, craft, order);
    craft.fstate.mode = 'break';
    if (ride.course.fights) this.shoot(pilots, pilot, ride, order);
    return order;
  }

  start(pilot, ride) {
    const { level } = pilot;
    pilot.evasion.stop();
    pilot.take(null);
    ride.cut = level.Course_Line;
    ride.errors = ride.course.points.map(() => {
      const way = DIMENSIONS.map(() => simRandom() * 2 - 1),
        far = (level.Course_Error * simRandom()) / (Math.hypot(...way) || 1);
      return way.map(part => part * far);
    });
    this.draw(ride);
    ride.isBack = true;
  }

  draw(ride) {
    ride.line = lineThrough(ride.course.points, this.isRound(ride), ride.cut, ride.errors);
  }

  // Counts the points it came to on its way since the last step. False once it has done the course.
  pass(ride, craft, time) {
    const { points, laps } = ride.course,
      now = { x: craft.x, y: craft.y, z: craft.z || 0 },
      point = points[ride.next];
    if (time - ride.askedAt > PAUSE) ride.before = now;
    ride.askedAt = time;
    if (nearestOnWay(point, ride.before, now) <= point.room) {
      ride.next++;
      if (ride.next === points.length) {
        if (laps && ride.lap === laps) return false;
        ride.next = 0;
        ride.lap++;
      }
      // (it was on its way back to its line for this one)
      if (ride.isBack) {
        ride.isBack = false;
        ride.at = this.indexOf(ride, ride.next) - PIECES + 1;
        ride.at = this.isRound(ride) ? wrapIndex(ride.at, ride.line.length) : Math.max(0, ride.at);
      }
    }
    ride.before = now;
    return true;
  }

  end(ride, craft) {
    this.rides.delete(craft);
    this.finished.push({ craft, course: ride.course });
    return null;
  }

  isRound({ course }) {
    return course.laps !== 1;
  }

  // Where the line comes to a point.
  indexOf({ line, course }, point) {
    return Math.min(line.length - 1, (point % course.points.length) * PIECES);
  }

  along(ride, index) {
    const { length } = ride.line;
    return this.isRound(ride) ? wrapIndex(index, length) : clamp(index, 0, length - 1);
  }

  // Goes on along the line with the craft, and back to it for a point it missed or when it is far off.
  follow(ride, craft) {
    const { line } = ride,
      circle = turnCircle(craft);
    if (ride.isBack) {
      if (distance(craft, line[ride.at]) < Math.max(circle, craft.speed * 0.4)) ride.isBack = false;
      return;
    }
    const goal = this.indexOf(ride, ride.next),
      left = this.isRound(ride) ? wrapIndex(goal - ride.at, line.length) : goal - ride.at;
    let least = distance(craft, line[ride.at]);
    // (never on past the point it has to come to: beyond it, it is missed)
    for (let step = 1; step <= Math.min(LOOKS, Math.max(0, left)); step++) {
      const index = this.along(ride, ride.at + step),
        far = distance(craft, line[index]);
      if (far <= least) [least, ride.at] = [far, index];
    }
    const isPast = ride.at === goal && this.isBeyond(ride, craft, goal);
    if (!isPast && least < circle * LOST) return;
    // (the next time it aims better)
    if (isPast) {
      ride.errors[ride.next] = [0, 0, 0];
      this.draw(ride);
    }
    let back = goal;
    for (let far = 0, step = 0; far < circle * RUN_IN && step < line.length / 2; step++) {
      const before = this.along(ride, back - 1);
      if (before === back) break;
      far += distance(line[back], line[before]);
      back = before;
    }
    ride.at = back;
    ride.isBack = true;
  }

  // Whether a craft is on the far side of a place of the line.
  isBeyond({ line, course, next }, craft, index) {
    const here = line[index],
      before = line[this.isRound({ course }) ? wrapIndex(index - 1, line.length) : Math.max(0, index - 1)],
      over = DIMENSIONS.reduce((sum, axis) => sum + ((craft[axis] || 0) - here[axis]) * (here[axis] - before[axis]), 0);
    return over > 0 && distance(craft, course.points[next]) > course.points[next].room;
  }

  placeAhead(ride, craft) {
    const { line } = ride,
      far = Math.max(AHEAD.least, craft.speed * AHEAD.seconds);
    let index = ride.at;
    for (let step = 0; step < line.length && distance(craft, line[index]) < far; step++) {
      const next = this.along(ride, index + 1);
      if (next === index) return this.straightOn(line, craft, far);
      index = next;
    }
    return line[index];
  }

  // Past the last place it flies on as the line came in.
  straightOn(line, craft, far) {
    const [before, last] = line.slice(-2),
      long = distance(before, last) || 1;
    return Object.fromEntries(DIMENSIONS.map(axis => [axis, last[axis] + ((last[axis] - before[axis]) / long) * far]));
  }

  // As fast as every bend ahead lets it be by the time it is there.
  speedFor({ world }, { craft, top, level }, ride) {
    const { line, course } = ride,
      brakes = world.flight(craft).thrust || craft.accel || top,
      grip = craft.turnRate * level.Course_Pace,
      most = top * course.speed,
      least = top * LEAST_SPEED;
    if (ride.isBack) return Math.max(least, Math.min(most, top));
    let fastest = most;
    for (let far = 0, step = 0, index = ride.at; step < line.length; step++) {
      const { radius, speed } = line[index],
        there = Math.max(least, Math.min(radius * grip, most * speed));
      fastest = Math.min(fastest, Math.sqrt(there * there + 2 * brakes * far));
      const next = this.along(ride, index + 1);
      if (next === index) break;
      far += distance(line[index], line[next]);
      if (2 * brakes * far > most * most) break;
      index = next;
    }
    return Math.max(least, fastest);
  }

  // Past slower craft on the side it is on already, and beside those of its squadron.
  goRound({ senses }, ride, craft, order) {
    const cos = Math.cos(craft.heading),
      sin = Math.sin(craft.heading),
      { room } = ride.course.points[ride.next],
      most = room * INSIDE,
      wanted = (order.y - craft.y) * cos - (order.x - craft.x) * sin; // how far to its left the line is
    let left = wanted + ride.lane * Math.min(room * 0.5, 60),
      passed = null,
      up = 0;
    senses.near(craft, OTHERS.reach, (other, far) => {
      const wide = Math.max(OTHERS.least, ((craft.hitRadius || 0) + (other.hitRadius || 0)) * OTHERS.room),
        x = other.x - craft.x,
        y = other.y - craft.y,
        front = x * cos + y * sin,
        side = y * cos - x * sin,
        faster = craft.speed - other.speed * Math.cos(other.heading - craft.heading);
      if (front < -wide || front > Math.max(0, faster) * OTHERS.seconds + wide * 2) return;
      if (Math.abs(side) > wide * 1.5 || Math.abs((other.z || 0) - (craft.z || 0)) > wide * 1.5) return;
      const way = ride.passed === other ? ride.way : side > 0 || (side === 0 && craft.id < other.id) ? -1 : 1,
        beside = side + way * wide * 1.3;
      // (where there is no room beside it, it stays behind)
      if (front > 0 && Math.abs(beside - wanted) > most + wide)
        order.v = Math.min(order.v, Math.max(craft.maxSpeed * LEAST_SPEED, other.speed * 0.95));
      left = way > 0 ? Math.max(left, beside) : Math.min(left, beside);
      // (in a bend the lines of both meet: over or under it as well)
      if (Math.abs(front) < wide * 2)
        up += ((craft.z || 0) - (other.z || 0) || (craft.id < other.id ? -1 : 1)) >= 0 ? wide * 0.7 : -wide * 0.7;
      if (!passed || far < passed.far) passed = { other, far, way };
    });
    ride.passed = passed?.other || null;
    ride.way = passed?.way || 0;
    const aside = clamp(left - wanted, -most, most);
    order.x -= sin * aside;
    order.y += cos * aside;
    order.z += clamp(up, -most, most);
  }

  // Fires at an enemy ahead without leaving the course.
  shoot({ senses }, { craft, level, now }, ride, order) {
    if (now >= ride.preyAt) {
      ride.preyAt = now + PREY.every;
      ride.prey = null;
      let least = PREY.reach;
      senses.near(craft, PREY.reach, (enemy, far) => {
        if (far < least && canFight(craft, enemy) && ahead(craft, enemy) > PREY.cone) [ride.prey, least] = [enemy, far];
      });
    }
    const { prey } = ride;
    if (!prey || !canFight(craft, prey)) return;
    order.fire = prey;
    if (ahead(craft, prey) > Math.cos((level.Sights * Math.PI) / 180)) craft.fstate.mode = 'attack';
  }
}
