// Route times are in seconds. Frame zero is the first update of this course.
const framesPerSecond = 30;
const minimumSpeed = 0.0001 * framesPerSecond;
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

function brake(last, previous, deceleration, idleSpeed) {
  const speed = last.speed;
  if (speed === idleSpeed || !speed) return;
  const distance = Math.hypot(last.x - previous.x, last.y - previous.y);
  const remaining = speed * speed - 2 * deceleration * distance;
  last.speed = remaining > 0 ? Math.min(speed, Math.sqrt(remaining)) : idleSpeed;
  const brakingDistance = Math.abs(speed * speed - last.speed * last.speed) / (2 * deceleration);
  last.t += Math.max(0, (speed - last.speed) / deceleration - brakingDistance / speed);
}

function speedChange(start, end, acceleration, deceleration, alignment) {
  if (Math.abs(end.speed - start.speed) < minimumSpeed || Math.cos(end.h - start.h) < alignment) return;
  const speedingUp = end.speed > start.speed;
  const distance = Math.hypot(end.x - start.x, end.y - start.y);
  const changing = Math.abs(end.speed ** 2 - start.speed ** 2) / (2 * (speedingUp ? acceleration : deceleration));
  if (changing + acceleration / (framesPerSecond ** 2) >= distance) return;
  const fraction = (speedingUp ? changing : distance - changing) / distance;
  const cruise = (distance - changing) / Math.max(start.speed, end.speed);
  const point = { speed: Math.max(start.speed, end.speed), t: speedingUp ? end.t - cruise : start.t + cruise };
  if (Math.abs(wrap(end.h - start.h)) < 1e-4) {
    return { ...point, x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction, h: start.h };
  }
  // In a bend the point lies on the bend, so that both parts turn as sharply as the whole. The bend is longer than the
  // straight way: each part takes its share of that. Left to a short change of speed alone, the ship all but stopped in it.
  // A bend planned at the lower speed is too sharp for the higher one: the ship slows down before it, not after.
  const duration = end.t - start.t;
  const isSlowBend = !speedingUp && end.speed > minimumSpeed && distance < duration * (start.speed + end.speed) / 2;
  const part = speedingUp || isSlowBend ? changing / distance : fraction;
  const speed = isSlowBend ? end.speed : point.speed;
  const change = changing / ((start.speed + end.speed) / 2), held = (distance - changing) / speed;
  const t = start.t + duration * (speedingUp || isSlowBend ? change : held) / (change + held);
  const on = bendCurve({ ...start, pace: { distance } }, end, 0);
  return { speed, t, x: start.x + along(on.startX, on.quadraticX, on.cubicX, part), y: start.y + along(on.startY, on.quadraticY, on.cubicY, part),
    h: Math.atan2(slope(on.startY, on.quadraticY, on.cubicY, part), slope(on.startX, on.quadraticX, on.cubicX, part)) };
}

// Whether a leg that changes its speed all along a bend begins or ends it faster than the ship can turn.
function turnsTooSharply(start, end, turnRate) {
  if (Math.abs(end.speed - start.speed) < minimumSpeed || Math.abs(wrap(end.h - start.h)) < 1e-4) return false;
  const duration = end.t - start.t, { startX, startY, cubicX, cubicY, quadraticX, quadraticY } = bendCurve(start, end, duration);
  return [0, 1].some(fraction => {
    const velocityX = slope(startX, quadraticX, cubicX, fraction), velocityY = slope(startY, quadraticY, cubicY, fraction);
    const bendX = 2 * quadraticX + 6 * cubicX * fraction, bendY = 2 * quadraticY + 6 * cubicY * fraction;
    const square = velocityX ** 2 + velocityY ** 2;
    return square > 1e-9 && Math.abs(velocityX * bendY - velocityY * bendX) > 1.5 * turnRate * duration * square;
  });
}

const along = (linear, quadratic, cubic, fraction) => fraction * (linear + fraction * (quadratic + fraction * cubic));
const slope = (linear, quadratic, cubic, fraction) => linear + fraction * (2 * quadratic + fraction * 3 * cubic);

// The curve of a leg. With a pace of its own its shape does not depend on its speeds, so the ship leaves in its own direction.
function bendCurve(start, end, duration) {
  const x = end.x - start.x, y = end.y - start.y;
  // A leg too short for its change of speed would overshoot its end and come back: beyond three times the distance a curve
  // runs backwards.
  const longest = 3 * Math.sqrt(x * x + y * y);
  const leaving = start.pace ? start.pace.distance : Math.min(longest, start.speed * duration);
  const arriving = start.pace ? start.pace.distance : Math.min(longest, end.speed * duration);
  const startX = Math.cos(start.h) * leaving, startY = Math.sin(start.h) * leaving;
  const endX = Math.cos(end.h) * arriving, endY = Math.sin(end.h) * arriving;
  const cubicX = startX + endX - 2 * x, cubicY = startY + endY - 2 * y;
  return { startX, startY, cubicX, cubicY, quadraticX: x - startX - cubicX, quadraticY: y - startY - cubicY };
}

// How a ship flies a leg it does not begin at the planned speed: it speeds up, holds the top speed the leg allows, and
// slows down in time for the end, as far as it can.
function legPace(startSpeed, wantedSpeed, distance, allowedSpeed, acceleration, deceleration) {
  const slowest = Math.sqrt(Math.max(0, startSpeed ** 2 - 2 * deceleration * distance));
  const fastest = Math.sqrt(startSpeed ** 2 + 2 * acceleration * distance);
  const endSpeed = Math.min(fastest, Math.max(slowest, wantedSpeed));
  const highest = Math.sqrt((2 * acceleration * deceleration * distance + deceleration * startSpeed ** 2 + acceleration * endSpeed ** 2) /
    (acceleration + deceleration));
  const topSpeed = Math.max(startSpeed, endSpeed, Math.min(allowedSpeed, highest));
  const gaining = (topSpeed - startSpeed) / acceleration, slowing = (topSpeed - endSpeed) / deceleration;
  const held = distance - (gaining * (startSpeed + topSpeed) + slowing * (topSpeed + endSpeed)) / 2;
  const duration = gaining + slowing + (topSpeed > 0 ? Math.max(0, held) / topSpeed : 0);
  return { startSpeed, topSpeed, endSpeed, gaining, slowing, duration, distance };
}

// How much of the leg lies behind the ship at that time, and its speed then.
function alongLeg(pace, time) {
  const { startSpeed, topSpeed, endSpeed, gaining, slowing, duration, distance } = pace;
  const left = Math.max(0, duration - time);
  let covered, speed;
  if (left < slowing) {
    speed = endSpeed + ((topSpeed - endSpeed) * left) / slowing;
    covered = distance - (left * (endSpeed + speed)) / 2;
  } else if (gaining > 0 && time < gaining) {
    speed = startSpeed + ((topSpeed - startSpeed) * time) / gaining;
    covered = (time * (startSpeed + speed)) / 2;
  } else {
    speed = topSpeed;
    covered = (gaining * (startSpeed + topSpeed)) / 2 + Math.max(0, time - gaining) * topSpeed;
  }
  return { fraction: distance > 0 ? Math.min(1, Math.max(0, covered / distance)) : 1, speed };
}

// Works out again when a ship reaches each point if it begins its route at another speed than planned, or if the legs up to
// the changed one are no longer the planned ones. From the first leg flown as planned on, only the times shift. No leg is
// flown faster than planned: bends to a facing are tight and slow. enteredAt is the planned speed at the start. Null when
// the ship cannot slow down in time for a bend.
function retimed(points, changed, start, enteredAt, now, unit, idleSpeed) {
  const deceleration = unit.deceleration || unit.accel * 1.5;
  const result = [];
  let previous = start, time = now, asPlanned = false;
  for (let i = 0; i < points.length; i++) {
    const point = { ...points[i] };
    if (!asPlanned && !point.turn && previous.speed > Math.max(points[i - 1]?.speed ?? enteredAt, i ? 0 : start.speed) + minimumSpeed && !canFly(previous, point, previous.speed, unit.turnRate)) return null;
    if (asPlanned) time += points[i].t - points[i - 1].t;
    else if (point.turn) {
      time += Math.abs(wrap(point.h - previous.h)) / unit.turnRate;
      point.speed = 0;
    } else {
      const wanted = i === points.length - 1 ? idleSpeed : point.speed;
      const distance = Math.hypot(point.x - previous.x, point.y - previous.y);
      point.pace = legPace(previous.speed, wanted, distance, Math.max(points[i - 1]?.speed ?? enteredAt, points[i].speed), unit.accel, deceleration);
      point.speed = point.pace.endSpeed;
      time += point.pace.duration;
    }
    point.t = time;
    asPlanned ||= i >= changed && point.speed === points[i].speed;
    result.push(point);
    previous = point;
  }
  return result;
}

// The course of a ship that is not quite where its route begins: the route came later than planned for, or the ship was held
// up on it and drifted on while it braked. It can have passed the first points or lie beside a bend, and it can be faster
// or slower. The course before the first leg that can make up the difference moves along with the ship (planned is the pose
// the points begin at, enteredAt the speed). Null when no leg can without a sharper turn than the ship can make.
export function joinCourse(points, planned, enteredAt, unit, now, idleSpeed, anyHeadingAtEnd) {
  const start = { x: unit.x, y: unit.y, h: unit.heading, speed: unit.speed };
  let from = start, plannedFrom = planned, turned = wrap(unit.heading - planned.heading);
  const moved = [];
  for (let i = 0; i < points.length; i++) {
    const planPoint = points[i];
    if (planPoint.turn) {
      // It turns to the planned heading wherever it stands.
      turned = 0;
      from = { ...planPoint, x: from.x, y: from.y };
    } else {
      let point = planPoint;
      if (anyHeadingAtEnd && i === points.length - 1) {
        // It takes the heading of an even bend.
        const direction = Math.atan2(point.y - from.y, point.x - from.x);
        point = { ...point, h: direction + wrap(direction - from.h) };
      }
      const speed = Math.max(points[i - 1]?.speed ?? enteredAt, point.speed, i ? 0 : unit.speed);
      const course = canFly(from, point, speed, unit.turnRate) && retimed([...moved, point, ...points.slice(i + 1)], i, start, enteredAt, now, unit, idleSpeed);
      if (course) return course;
      const cos = Math.cos(turned), sin = Math.sin(turned), x = planPoint.x - plannedFrom.x, y = planPoint.y - plannedFrom.y;
      from = { ...planPoint, x: from.x + x * cos - y * sin, y: from.y + x * sin + y * cos, h: planPoint.h + turned };
    }
    moved.push(from);
    plannedFrom = planPoint;
  }
  return null;
}

// The rest of a route for a ship that was held up on it and goes on. A goal it can no longer steer to but that is within the
// way it needs to stop counts as reached. Null when it needs a new route.
export function resumeCourse(route, unit, now, idleSpeed) {
  const points = route.pts.slice(route.i), goal = points[points.length - 1];
  const deceleration = unit.deceleration || unit.accel * 1.5, cruise = unit.cruise || unit.maxSpeed;
  const enteredAt = (route.enteredAt = route.pts[route.i - 1]?.speed ?? route.enteredAt ?? cruise);
  const course = joinCourse(points, route.heldAt || unit, enteredAt, unit, now, idleSpeed, route.face === undefined);
  if (course) return course;
  const stopping = cruise ** 2 / (2 * deceleration);
  if (Math.hypot(goal.x - unit.x, goal.y - unit.y) > stopping + 1) return null;
  const braking = unit.speed ** 2 / (2 * deceleration);
  const rest = { ...goal, x: unit.x + Math.cos(unit.heading) * braking, y: unit.y + Math.sin(unit.heading) * braking, h: unit.heading, turn: false };
  return retimed([rest], 0, { x: unit.x, y: unit.y, h: unit.heading, speed: unit.speed }, cruise, now, unit, 0);
}

// Whether a curve from one point to the next at that speed turns no faster than the ship can.
function canFly(from, to, speed, turnRate) {
  const direction = Math.atan2(to.y - from.y, to.x - from.x);
  const leaving = wrap(direction - from.h), arriving = wrap(to.h - direction);
  // A point behind the ship, or one it would have to come back to.
  if (Math.max(Math.abs(leaving), Math.abs(arriving)) > Math.PI / 2) return false;
  const sharpest = Math.max(Math.abs(4 * leaving - 2 * arriving), Math.abs(4 * arriving - 2 * leaving));
  return sharpest * speed <= turnRate * 1.1 * Math.hypot(to.x - from.x, to.y - from.y);
}

// Whether the ship is where, and as fast as, its route expects.
export function atPlannedStart(planned, unit) {
  return Math.hypot(unit.x - planned.x, unit.y - planned.y) < 0.01 && Math.abs(wrap(unit.heading - planned.heading)) < 1e-4 &&
    Math.abs(unit.speed - planned.speed) < minimumSpeed;
}

export function startFlight(unit, route, now, settings) {
  const first = { x: unit.x, y: unit.y, h: unit.heading, speed: unit.speed, t: 0 };
  const keys = [first];
  const idleSpeed = settings.idleSpeed || 0;
  const deceleration = unit.deceleration || unit.accel * 1.5;
  if (!route.pts) {
    const x = route.gx - unit.x, y = route.gy - unit.y;
    keys.push({ x: route.gx, y: route.gy, h: route.face ?? Math.atan2(y, x), speed: idleSpeed,
      t: Math.hypot(x, y) / Math.max(1, unit.cruise || unit.maxSpeed) });
  } else {
    // A worker can answer several frames later. Start at the live pose and
    // keep the durations of the returned legs, including turns at rest.
    const origin = route.plannedAt ?? now;
    const alignment = Math.cos(route.pts[0].turnStep ?? 2 * Math.PI / settings.rots);
    let later = 0;
    for (let i = 0; i < route.pts.length; i++) {
      const point = route.pts[i], previous = keys[keys.length - 1];
      const key = { x: point.x, y: point.y, h: point.h, speed: point.speed, t: point.t - origin + later };
      if (point.turn) {
        previous.speed = 0;
        key.x = previous.x;
        key.y = previous.y;
      }
      if (point.pace) previous.pace = point.pace;
      else {
        if (i === route.pts.length - 1) brake(key, previous, deceleration, idleSpeed);
        const change = speedChange(previous, key, unit.accel, deceleration, alignment);
        if (change) keys.push(change);
        else if (!point.turn && turnsTooSharply(previous, key, unit.turnRate)) {
          // It changes its speed all along a bend, which skews the curve: an even one takes its place.
          const distance = Math.hypot(key.x - previous.x, key.y - previous.y);
          const pace = legPace(previous.speed, key.speed, distance, Math.max(previous.speed, key.speed), unit.accel, deceleration);
          if (Math.abs(pace.endSpeed - key.speed) < minimumSpeed) {
            previous.pace = pace;
            later += previous.t + pace.duration - key.t;
            key.t = previous.t + pace.duration;
          }
        }
      }
      if (later) point.t = key.t + origin;
      keys.push(key);
    }
  }
  const last = keys[keys.length - 1];
  return route.flight = { keys, start: Math.round(now * framesPerSecond), index: 0,
    finish: Math.ceil(last.t * framesPerSecond - 1e-8), coast: null };
}

// Evaluate the same Hermite segment for the live ship and obstacle queries.
// The segment cursor belongs to the caller, so queries cannot advance a ship.
function sample(keys, index, frame, output, positionOnly = false) {
  const time = frame / framesPerSecond;
  while (index + 2 < keys.length && keys[index + 1].t <= time + 1e-10) index++;
  const start = keys[index], end = keys[index + 1];
  const duration = end.t - start.t;
  const paced = start.pace && alongLeg(start.pace, time - start.t);
  const fraction = paced ? paced.fraction : duration > 0 ? Math.min(1, Math.max(0, (time - start.t) / duration)) : 1;
  const x = end.x - start.x, y = end.y - start.y;
  if (!x && !y) {
    output.x = start.x;
    output.y = start.y;
    output.speed = 0;
    if (!positionOnly) output.heading = wrap(start.h + fraction * wrap(end.h - start.h));
    return index;
  }
  if (!start.curve) start.curve = bendCurve(start, end, duration);
  const { startX, startY, cubicX, cubicY, quadraticX, quadraticY } = start.curve;
  output.x = start.x + along(startX, quadraticX, cubicX, fraction);
  output.y = start.y + along(startY, quadraticY, cubicY, fraction);
  if (positionOnly) return index;
  const velocityX = slope(startX, quadraticX, cubicX, fraction), velocityY = slope(startY, quadraticY, cubicY, fraction);
  if (paced) output.speed = paced.speed;
  else output.speed = duration > 0 ? Math.sqrt(velocityX ** 2 + velocityY ** 2) / duration : 0;
  if (paced || output.speed > minimumSpeed) output.heading = Math.atan2(velocityY, velocityX);
  // too slow to have a direction: it stands at one of the two points
  else output.heading = wrap(fraction < 0.5 ? start.h : end.h);
  return index;
}

function coast(flight) {
  if (flight.coast) return flight.coast;
  const first = flight.keys[0];
  const pose = { x: first.x, y: first.y, heading: first.h, speed: first.speed };
  if (flight.finish > 0) sample(flight.keys, 0, flight.finish - 1, pose);
  pose.x += Math.cos(pose.heading) * pose.speed / framesPerSecond;
  pose.y += Math.sin(pose.heading) * pose.speed / framesPerSecond;
  return flight.coast = pose;
}

export function playFlight(flight, now, unit) {
  const frame = Math.round(now * framesPerSecond) - flight.start;
  if (frame < flight.finish) {
    flight.index = sample(flight.keys, flight.index, frame, unit);
    return true;
  }
  const end = coast(flight);
  unit.x = end.x;
  unit.y = end.y;
  unit.heading = end.heading;
  unit.speed = frame === flight.finish ? end.speed : 0;
  return false;
}

// Keeps the pose a ship has on its course after this frame.
export function noteCourse(flight, now, unit) {
  const last = (flight.last ||= { frame: 0, x: 0, y: 0, heading: 0 });
  last.frame = Math.round(now * framesPerSecond) - flight.start;
  last.x = unit.x;
  last.y = unit.y;
  last.heading = unit.heading;
}

// The last pose on its course of a ship that something else (a jump, a pilot, a script) held or moved since, or null when it
// is still on it.
export function leftCourseAt(flight, now, unit) {
  const last = flight?.last;
  if (!last) return null;
  const isOnTime = Math.round(now * framesPerSecond) - flight.start <= last.frame + 1;
  return isOnTime && unit.x === last.x && unit.y === last.y && unit.heading === last.heading ? null : last;
}

// Where the ship will be when a route that begins some frames from now takes over: the pose of the frame before.
export function poseAhead(flight, now, frames, unit) {
  const current = Math.round(now * framesPerSecond) - flight.start;
  const ahead = Math.min(frames, flight.finish - current);
  if (ahead < 1) return null;
  const pose = { x: unit.x, y: unit.y, heading: unit.heading, speed: unit.speed };
  sample(flight.keys, 0, current + ahead - 1, pose);
  pose.time = now + ahead / framesPerSecond;
  return pose;
}

export function flightPosition(flight, time) {
  const frame = Math.min(9000, Math.round(time * framesPerSecond) - flight.start - 1);
  const position = {};
  if (frame >= flight.finish) {
    const end = coast(flight);
    return { x: end.x, y: end.y };
  }
  sample(flight.keys, 0, frame, position, true);
  return { x: position.x, y: position.y };
}

export function predictFlight(unit, now, interval, horizon, times, positionsX, positionsY, directions) {
  const flight = unit.flightStop != null && unit.route?.flight;
  const current = flight ? Math.round(now * framesPerSecond) - flight.start : 0;
  const stride = Math.max(1, Math.round(interval * framesPerSecond));
  const braking = (unit.deceleration || unit.accel * 1.5) / framesPerSecond;
  // Entry zero is the current pose. Entry one plays the current frame.
  const count = flight ? flight.finish - current + 1 : Math.ceil(unit.speed / braking);
  const limit = Math.min(9001 - current, Math.round(horizon * framesPerSecond), count);
  let index = flight ? flight.index : 0;
  const previous = { x: unit.x, y: unit.y, heading: unit.heading, speed: unit.speed };
  const pose = { x: unit.x, y: unit.y, heading: unit.heading, speed: unit.speed };
  for (let offset = Math.min(stride, limit); offset > 0; offset = Math.min(limit, offset + stride)) {
    if (flight) {
      if (directions && offset > 1) index = sample(flight.keys, index, current + offset - 2, previous, true);
      if (offset === count) Object.assign(pose, coast(flight));
      else index = sample(flight.keys, index, current + offset - 1, pose, true);
    } else {
      const steps = Math.min(offset, count - 1);
      const distance = steps * (unit.speed - braking * (steps + 1) / 2) / framesPerSecond;
      pose.x = unit.x + Math.cos(unit.heading) * distance;
      pose.y = unit.y + Math.sin(unit.heading) * distance;
    }
    if (directions && flight) {
      // The direction at a tracking boundary uses only its final frame.
      const x = pose.x - previous.x, y = pose.y - previous.y;
      const distance = Math.sqrt(x * x + y * y);
      directions.push(distance ? x / distance : 0, distance ? y / distance : 0);
    }
    times.push(now + offset / framesPerSecond);
    positionsX.push(pose.x);
    positionsY.push(pose.y);
    if (offset === limit) break;
  }
}
