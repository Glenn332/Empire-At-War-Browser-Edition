// Computer pilots that look where they are going over land (Foresight of their level, pilotlevels.js). Such a pilot flies the
// next seconds in its head, as its craft really turns and climbs. If the way it wants is clear it flies on. If not, it takes
// the smallest detour that is: round, between, under or over what stands there.
import { F, MoveScene, flyRow } from './fighterflight.js';
import { FighterMoves } from './fightermoves.js';
import { clamp } from './groundshape.js';

const STEP = 0.15; // seconds of flight worked out at a time
const LEG = 2; // so many steps are tried against what stands there in one go
const LOOKS = { near: 0.1, calm: 0.2 }; // seconds between two looks, while it goes round something and otherwise, or when no way is clear
const TURNS = [0, 0.22, -0.22, 0.45, -0.45, 0.75, -0.75, 1.1, -1.1, 1.6, -1.6, 2.3, -2.3];
const CLIMBS = [0, 0.3, -0.3, 0.65, 1];
const STEEPEST = 1.1;
const MOST = { room: 24, hull: 12, kept: 5 }; // of these ways it tries, those with the smallest detour first: with room to spare, with none, and while the way it has begun is clear
const FAR = 700; // the course it takes is a place this far off that way
const COST = { over: 0.3, nose: 0.25 }; // of a climb, and of a radian from where the nose points, in radians of detour
const NEARER = 0.15; // it leaves the way it has begun for one this much nearer to the way it wants
const LONGER = 0.3; // and where none is clear, for one that is so this many seconds longer
const HARD = { within: 0.6, turns: [0, 0.8, -0.8, 1.6, -1.6], climbs: [0.2, 1] }; // the last it tries, when it meets something so soon
const TURNING = { least: 0.5, most: 1.6 }; // seconds added for a craft that turns fast or slowly
const ROOM = 45; // it likes to have round it where it does not want to be low
const HULL = { times: 1.15, more: 3 };
const CLOSE = 0.3; // seconds in which it wants no more room than its hull takes, and as long again until it wants all
const TALL = 0.7; // of its room it wants under and over it
const SLOW = 0.6; // of its speed where no way is clear: slower, it turns in less room
const SHORTEST = 0.3;

const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

export class GroundForesight {
  constructor(world) {
    this.world = world;
    this.moves = new FighterMoves(world); // only packs craft for the flight in its head
    this.start = new Float64Array(F.STRIDE);
    this.row = new Float64Array(F.STRIDE);
    this.scene = new MoveScene(this.row, null, null, null, null, () => null);
    this.scene.dt = STEP;
    this.ways = TURNS.flatMap(turn => CLIMBS.map(climb => ({ turn, climb, heading: 0, pitch: 0, cost: 0 }))).filter(
      ({ turn, climb }) => turn || climb
    );
    this.hull = 0;
  }

  // Turns the way of a craft (GroundFlight.guide) where something is on it. course: what it remembers of its last look.
  guide(craft, way, course, room) {
    const { time } = this.world;
    // (craft that start together do not all look in the same step)
    if (!course.lookAt) course.lookAt = time + (LOOKS.calm * ((craft.id * 7) % 10)) / 10;
    if (time >= course.lookAt || course.lookAt > time + 1) {
      course.veers = this.look(craft, way, course, room || ROOM);
      course.lookAt = time + (course.veers && !course.isSlow ? LOOKS.near : LOOKS.calm);
    }
    if (!course.veers) return;
    this.placeAt(craft, course.heading, course.pitch, way);
    way.least = NaN;
    way.canLoop = false;
    way.turn = Math.max(way.turn, 1);
    if (course.isSlow) way.speed = Math.min(way.speed, craft.maxSpeed * SLOW);
  }

  placeAt({ x, y, z = 0 }, heading, pitch, out) {
    const flat = Math.cos(pitch) * FAR;
    out.x = x + Math.cos(heading) * flat;
    out.y = y + Math.sin(heading) * flat;
    out.z = Math.min(z + Math.sin(pitch) * FAR, this.world.ground.ceiling);
    return out;
  }

  // Whether it has to leave the way it wants, and then the heading and climb it takes.
  look(craft, way, course, room) {
    const { foresight, seesLate = 0 } = craft.fstate,
      seconds = Math.max(SHORTEST, foresight + clamp(1 / Math.max(0.1, craft.turnRate), TURNING.least, TURNING.most) - seesLate);
    this.packs(craft, way);
    let best = this.clearFor(way, seconds, room, way.turn, way.canLoop);
    if (best >= seconds) return false;
    const { x, y, z = 0, heading } = craft,
      flat = Math.hypot(way.x - x, way.y - y),
      wanted = flat > 1 ? Math.atan2(way.y - y, way.x - x) : heading,
      rise = clamp(Math.atan2(way.z - z, flat), -STEEPEST, STEEPEST),
      place = {},
      clear = (toward, pitch, space) => this.clearFor(this.placeAt(craft, toward, pitch, place), seconds, space, 1, false),
      detour = (turn, pitch) => Math.hypot(turn * Math.cos(rise), pitch - rise),
      take = (toward, pitch, time) => {
        course.heading = toward;
        course.pitch = pitch;
        best = time;
      };
    best = course.veers ? clear(course.heading, course.pitch, room) : -1;
    const isKept = best >= seconds,
      kept = isKept ? detour(wrap(course.heading - wanted), course.pitch) : 0;
    for (const option of this.ways) {
      option.heading = wrap(wanted + option.turn);
      option.pitch = clamp(rise + option.climb, -STEEPEST, STEEPEST);
      option.cost =
        detour(option.turn, option.pitch) + (option.climb > 0 ? COST.over : 0) + COST.nose * Math.abs(wrap(option.heading - heading));
    }
    this.ways.sort((one, other) => one.cost - other.cost || one.turn - other.turn || one.climb - other.climb);
    // where nothing is clear by as much as it likes, by as much as its hull needs
    for (const space of [room, 0]) {
      const most = isKept ? MOST.kept : space ? MOST.room : MOST.hull;
      for (let index = 0; index < most; index++) {
        const { turn, heading: toward, pitch } = this.ways[index];
        if (isKept && detour(turn, pitch) > kept - NEARER) continue;
        const time = clear(toward, pitch, space);
        if (time < seconds && (isKept || time <= best + (course.veers ? LONGER : 0))) continue;
        take(toward, pitch, time);
        if (time >= seconds) break;
      }
      if (best >= seconds) break;
    }
    if (best < HARD.within)
      for (const pitch of HARD.climbs)
        for (const turn of HARD.turns) {
          const time = clear(wrap(heading + turn), pitch, 0);
          if (time > best + CLOSE / 2) take(wrap(heading + turn), pitch, time);
        }
    course.isSlow = best < seconds;
    return true;
  }

  // From here on it is this craft that flies.
  packs(craft, way) {
    const { min, max } = this.world,
      { scene } = this;
    this.moves.packOne(craft, way, this.start);
    Object.assign(scene, { minX: min.x, minY: min.y, maxX: max.x, maxY: max.y });
    this.hull = (craft.hitRadius || 0) * HULL.times + HULL.more;
  }

  // For how many of these seconds it flies toward a place without coming within `room` of anything. room 0: that of its hull.
  clearFor({ x, y, z }, seconds, room, turn, canLoop) {
    const { row, scene, hull } = this;
    row.set(this.start);
    row[F.TURN_FACTOR] = turn;
    row[F.LOOP_ALLOWED] = canLoop ? 1 : 0;
    let fromX = row[F.X],
      fromY = row[F.Y],
      fromZ = row[F.Z];
    for (let time = 0; time < seconds - 1e-6; time += LEG * STEP) {
      for (let step = 0; step < LEG; step++) {
        // past the place it flies straight on
        if (Math.hypot(x - row[F.X], y - row[F.Y]) < row[F.SPEED] * 0.2) {
          x = row[F.X] + Math.cos(row[F.HEADING]) * FAR * 5;
          y = row[F.Y] + Math.sin(row[F.HEADING]) * FAR * 5;
        }
        flyRow(scene, 0, x, y, z, this.start[F.WANT]);
      }
      const wide = Math.max(hull, Math.min(room, hull + (room - hull) * Math.max(0, (time - CLOSE) / CLOSE)));
      if (this.meets(fromX, fromY, fromZ, row[F.X], row[F.Y], row[F.Z], wide)) return time;
      fromX = row[F.X];
      fromY = row[F.Y];
      fromZ = row[F.Z];
    }
    return seconds;
  }

  // Whether the ground or anything on it is within `room` of the way between two places.
  meets(x0, y0, z0, x1, y1, z1, room) {
    const { ground } = this.world,
      alongX = x1 - x0,
      alongY = y1 - y0,
      flat = Math.hypot(alongX, alongY) || 1,
      sideX = (-alongY / flat) * room,
      sideY = (alongX / flat) * room,
      isMet = (side, drop) =>
        ground.hit(x0 + sideX * side, y0 + sideY * side, z0 - drop, x1 + sideX * side, y1 + sideY * side, z1 - drop) >= 0;
    if (!ground.near((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.hypot(alongX, alongY, z1 - z0) / 2 + room)) return false;
    return isMet(0, 0) || isMet(1, 0) || isMet(-1, 0) || isMet(0, room * TALL) || isMet(0, -room * TALL);
  }
}
