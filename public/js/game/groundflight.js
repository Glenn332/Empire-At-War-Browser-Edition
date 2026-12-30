// How craft without a person fly over the land of a battle (flightground.js): high enough for all that is near, up in time
// for what lies ahead, and round what still stands in their way. Those that want to be low (pilotcover.js) may be, as long
// as the way is open. Only used in a battle that has ground.
import { GroundForesight } from './groundforesight.js';

const LOOK_AHEAD = { least: 500, seconds: 3 }; // how far ahead it climbs for
const LOOK_FOR_WALLS = { least: 200, seconds: 1.65 };
const SHORTEST = 0.15; // seconds ahead that even the most careless pilot looks
const LOOK_EVERY = 0.07; // seconds between two looks for walls
const HOLD_TURN = 0.6; // seconds it goes on along a wall after it last saw it
const FLAT = 0.7; // a surface that faces up more than this is flown over, any other round
const WING = 1.6; // how far beside its middle it looks, in its own radius
const WAY = { goalSeconds: 1.8, noseSeconds: 1.1, leastSpeed: 120, side: 0.7 };
const PULL_OUT = 60;

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));

// What one craft remembers of what is in its way.
class Course {
  constructor() {
    this.lookAt = 0;
    this.until = 0; // it follows a wall until then
    this.side = 0; // 1: to the left of it, -1: to the right
    this.wayX = 0;
    this.wayY = 0;
    this.climb = 0; // how steeply it goes on meanwhile
    // of one with Foresight: whether it goes round something, which way, and whether it slows down for it
    this.veers = false;
    this.heading = 0;
    this.pitch = 0;
    this.isSlow = false;
  }
}

export class GroundFlight {
  constructor(world) {
    this.world = world;
    this.normal = { x: 0, y: 0, z: 1 };
    this.foresight = new GroundForesight(world);
    // the answer of guide: where to fly, how fast, how hard it turns, the least height on the way there, and whether there is
    // room for a loop
    this.way = { x: 0, y: 0, z: 0, speed: 0, turn: 1, least: NaN, canLoop: true };
  }

  // Where a craft flies that wants to go to a place. room: how near the ground and what stands on it may be for one that
  // wants to be low, 0 for all others. isOnWay: it follows a way of the land (pilotways.js), which is free as it is
  guide(craft, x, y, z, room = 0, isOnWay = false, speed = craft.speed, turn = 1) {
    const { ground } = this.world,
      { way } = this,
      here = ground.clearHeightAt(craft.x, craft.y),
      height = craft.z || 0;
    way.x = x;
    way.y = y;
    way.z = Math.min(z, ground.ceiling);
    way.speed = speed;
    way.turn = turn;
    if (isOnWay) {
      way.canLoop = false;
      way.least = NaN;
      return way;
    }
    way.canLoop = height - here > (2 * craft.speed) / Math.max(0.2, this.world.flight(craft).lift || 0) + PULL_OUT;
    if (craft.fstate.foresight > 0) return this.lookAhead(craft, way, room, here);
    const isAround = this.goRound(craft, way);
    if (room > 0 && !isAround && height < here + room && this.isWayOpen(craft, way, room)) {
      way.canLoop = false;
      way.least = ground.surfaceAt(craft.x, craft.y) + room;
      return way;
    }
    way.z = Math.max(way.z, here, this.heightToward(craft, way));
    way.least = Math.min(way.z, Math.max(here, height));
    return way;
  }

  // The same for a craft whose pilot has Foresight.
  lookAhead(craft, way, room, here) {
    const height = craft.z || 0;
    if (room > 0 && height < here + room) {
      way.canLoop = false;
      way.least = NaN;
    } else {
      way.z = Math.max(way.z, here, this.heightToward(craft, way));
      way.least = Math.min(way.z, Math.max(here, height));
    }
    this.foresight.guide(craft, way, (craft.fstate.course ||= new Course()), room);
    return way;
  }

  // The height to steer for so that the craft is up in time for everything on the way.
  heightToward({ x, y, z = 0, speed, turnRate }, way) {
    const { ground } = this.world,
      distance = Math.hypot(way.x - x, way.y - y),
      height = ground.clearHeightAhead(x, y, z, way.x, way.y, Math.max(LOOK_AHEAD.least, speed * LOOK_AHEAD.seconds)),
      turning = speed / Math.max(0.1, turnRate);
    // (steering for a place nearer than it can turn, a craft climbs as if that were as far off)
    return distance >= turning || height <= z ? height : z + ((height - z) * turning) / Math.max(1, distance);
  }

  // Turns along a wall in front of the craft, or climbs over what it can. Returns whether it does either.
  goRound(craft, way) {
    const course = (craft.fstate.course ||= new Course()),
      now = this.world.time;
    if (now >= course.lookAt || course.lookAt > now + 1) {
      course.lookAt = now + LOOK_EVERY;
      this.lookForWalls(craft, way, course, now);
    }
    if (now >= course.until) {
      course.side = 0;
      return false;
    }
    const reach = this.reachOf(craft);
    way.canLoop = false;
    way.x = craft.x + course.wayX * reach;
    way.y = craft.y + course.wayY * reach;
    way.z = Math.max(way.z, (craft.z || 0) + course.climb * reach);
    return true;
  }

  // (a pilot with eyes only for an enemy close ahead sees everything later: pilotcover.js)
  reachOf(craft) {
    const late = craft.fstate.seesLate || 0,
      reach = Math.max(LOOK_FOR_WALLS.least, craft.speed * LOOK_FOR_WALLS.seconds);
    return late ? Math.max(craft.speed * SHORTEST, reach - craft.speed * late) : reach;
  }

  lookForWalls(craft, way, course, now) {
    const { normal } = this;
    if (!this.meetsWall(craft, way, this.reachOf(craft))) return;
    course.until = now + HOLD_TURN;
    const flat = Math.hypot(normal.x, normal.y);
    if (normal.z > FLAT || flat < 1e-3) {
      course.wayX = Math.cos(craft.heading);
      course.wayY = Math.sin(craft.heading);
      course.climb = 1;
      return;
    }
    // along the wall and a little away from it, to the side its nose is on, or the one it took before
    const outX = normal.x / flat,
      outY = normal.y / flat,
      nose = Math.sin(craft.heading) * outX - Math.cos(craft.heading) * outY;
    course.side ||= nose >= 0 ? 1 : -1;
    course.wayX = -outY * course.side * 0.94 + outX * 0.34;
    course.wayY = outX * course.side * 0.94 + outY * 0.34;
    course.climb = Math.max(0, normal.z * 0.5);
  }

  // Whether something is ahead of the nose, of either wing, or on the way to the goal; normal is how it faces.
  meetsWall(craft, way, reach) {
    const pitch = craft.pitch || 0,
      flat = Math.cos(pitch),
      headX = Math.cos(craft.heading),
      headY = Math.sin(craft.heading),
      aheadX = headX * flat * reach,
      aheadY = headY * flat * reach,
      aheadZ = Math.sin(pitch) * reach,
      wing = Math.max(8, (craft.hitRadius || 0) * WING),
      height = craft.z || 0;
    if (this.meets(craft.x, craft.y, height, aheadX, aheadY, aheadZ)) return true;
    if (this.meets(craft.x - headY * wing, craft.y + headX * wing, height, aheadX, aheadY, aheadZ)) return true;
    if (this.meets(craft.x + headY * wing, craft.y - headX * wing, height, aheadX, aheadY, aheadZ)) return true;
    const toX = way.x - craft.x,
      toY = way.y - craft.y,
      toZ = way.z - height,
      share = Math.min(1, reach / Math.max(1, Math.hypot(toX, toY, toZ)));
    // (behind it there is time to turn first)
    if (toX * headX + toY * headY < 0) return false;
    return this.meets(craft.x, craft.y, height, toX * share, toY * share, toZ * share);
  }

  meets(x, y, z, alongX, alongY, alongZ) {
    return this.world.ground.hit(x, y, z, x + alongX, y + alongY, z + alongZ, this.normal) >= 0;
  }

  // ---- low flight ----

  // Whether a craft is lower than craft keep to by themselves.
  isLow({ x, y, z = 0 }) {
    return z < this.world.ground.clearHeightAt(x, y);
  }

  // Whether nothing is near the first part of the way to a place, and of where the nose points.
  isWayOpen(craft, goal, room) {
    const speed = Math.max(WAY.leastSpeed, craft.speed || 0),
      pitch = craft.pitch || 0,
      flat = Math.cos(pitch),
      late = craft.fstate?.seesLate || 0,
      farOf = seconds => speed * Math.max(SHORTEST, seconds - late);
    return (
      this.isOpen(craft, goal, room, farOf(WAY.goalSeconds)) &&
      this.isOpenAlong(craft, Math.cos(craft.heading) * flat, Math.sin(craft.heading) * flat, Math.sin(pitch), farOf(WAY.noseSeconds), room)
    );
  }

  // Whether nothing is within `room` of the straight way between two places, or of the first `most` of it.
  isOpen(from, to, room, most = Infinity) {
    const alongX = to.x - from.x,
      alongY = to.y - from.y,
      alongZ = (to.z || 0) - (from.z || 0),
      distance = Math.hypot(alongX, alongY, alongZ) || 1;
    return this.isOpenAlong(from, alongX / distance, alongY / distance, alongZ / distance, Math.min(distance, most), room);
  }

  isOpenAlong({ x, y, z = 0 }, wayX, wayY, wayZ, far, room) {
    const { ground } = this.world,
      flat = Math.hypot(wayX, wayY) || 1,
      sideX = (-wayY / flat) * room * WAY.side,
      sideY = (wayX / flat) * room * WAY.side,
      isFree = (side, drop) => ground.hit(x + sideX * side, y + sideY * side, z, x + sideX * side + wayX * far, y + sideY * side + wayY * far, z + wayZ * far - drop) < 0;
    return isFree(0, room) && isFree(1, 0) && isFree(-1, 0);
  }

  isInside(x, y) {
    const { halfX, halfY } = this.world.ground;
    return Math.abs(x) < halfX && Math.abs(y) < halfY;
  }

  // Whether the ground or what stands on it is between two places.
  isHidden(from, to) {
    return this.world.ground.hit(from.x, from.y, from.z || 0, to.x, to.y, to.z || 0) >= 0;
  }

  // How far below the height craft keep to a place is.
  depthOf(place) {
    return clamp(this.world.ground.clearHeightAt(place.x, place.y) - place.z, 0, Infinity);
  }
}
