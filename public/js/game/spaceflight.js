import { speedTime } from './pathcore.js';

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
  return {
    x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction,
    h: start.h, speed: Math.max(start.speed, end.speed), t: speedingUp ? end.t - cruise : start.t + cruise
  };
}

// When a route comes later than the moment it was planned for, the ship has flown on, and its first points can lie beside or
// behind it. The bends before the first straight leg move along with the ship, and that
// leg makes up the difference. Null when the route is too short for that.
export function continueFrom(points, asked, unit) {
  const x = unit.x - asked.x, y = unit.y - asked.y;
  const flown = Math.hypot(x, y);
  if (flown < 0.01) return points;
  const turned = wrap(unit.heading - asked.heading);
  const cos = Math.cos(turned), sin = Math.sin(turned);
  const lengths = points.map((point, i) => Math.hypot(point.x - (points[i - 1] || asked).x, point.y - (points[i - 1] || asked).y));
  const straight = (point, i) => Math.abs(wrap(point.h - (points[i - 1]?.h ?? asked.heading))) < 0.01;
  const longEnough = (point, i) => !point.turn && lengths[i] > 2 * flown;
  let leg = points.findIndex((point, i) => longEnough(point, i) && straight(point, i));
  if (leg < 0) leg = points.findIndex(longEnough);
  if (leg < 0) return null;
  const moved = points.slice(0, leg).map(point => {
    const aheadX = point.x - asked.x, aheadY = point.y - asked.y;
    return { ...point, x: unit.x + aheadX * cos - aheadY * sin, y: unit.y + aheadX * sin + aheadY * cos, h: point.h + turned };
  });
  const from = moved[leg - 1] || unit, end = points[leg];
  const duration = end.t - (points[leg - 1]?.t ?? asked.time);
  const later = duration * (Math.hypot(end.x - from.x, end.y - from.y) / lengths[leg] - 1);
  const result = [...moved, ...points.slice(leg).map(point => ({ ...point, t: point.t + later }))];
  result[0].turnStep = points[0].turnStep;
  return result;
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
  } else if (time < gaining) {
    speed = startSpeed + ((topSpeed - startSpeed) * time) / gaining;
    covered = (time * (startSpeed + speed)) / 2;
  } else {
    speed = topSpeed;
    covered = (gaining * (startSpeed + topSpeed)) / 2 + (time - gaining) * topSpeed;
  }
  return { fraction: distance > 0 ? Math.min(1, Math.max(0, covered / distance)) : 1, speed };
}

// Works out again when a ship reaches each point if it begins its route at another speed than planned, or if the legs up to
// the changed one are no longer the planned ones. From the first leg flown as planned on, only the times shift. No leg is
// flown faster than planned: bends to a facing are tight and slow. enteredAt is the planned speed at the start.
function retimed(points, changed, start, enteredAt, now, unit, idleSpeed) {
  const deceleration = unit.deceleration || unit.accel * 1.5;
  const result = [];
  let previous = start, time = now, asPlanned = false;
  for (let i = 0; i < points.length; i++) {
    const point = { ...points[i] };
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

// The rest of a route for a ship that was held up on it and goes on. While it braked it drifted straight ahead, so it can
// have passed the next points or lie beside a bend it had begun. The course before the first leg that can make up the
// difference moves along with it. A goal it can no longer steer to but that is within the way it needs to stop counts as
// reached. Null when neither will do: it then needs a new route.
export function resumeCourse(route, unit, now, idleSpeed) {
  const points = route.pts.slice(route.i), goal = points[points.length - 1];
  const deceleration = unit.deceleration || unit.accel * 1.5, cruise = unit.cruise || unit.maxSpeed;
  const start = { x: unit.x, y: unit.y, h: unit.heading, speed: unit.speed };
  const enteredAt = (route.enteredAt = route.pts[route.i - 1]?.speed ?? route.enteredAt ?? cruise);
  const driftX = route.heldAt ? unit.x - route.heldAt.x : 0, driftY = route.heldAt ? unit.y - route.heldAt.y : 0;
  const moved = [];
  for (let i = 0; i < points.length; i++) {
    const from = moved[i - 1] || start;
    let point = points[i];
    if (point === goal && !point.turn && route.face === undefined) {
      // Any heading will do at the end, so it takes the one of an even bend.
      const direction = Math.atan2(point.y - from.y, point.x - from.x);
      point = { ...point, h: direction + wrap(direction - from.h) };
    }
    if (!point.turn && canFly(from, point, Math.max(points[i - 1]?.speed ?? enteredAt, point.speed), unit.turnRate))
      return retimed([...moved, point, ...points.slice(i + 1)], i, start, enteredAt, now, unit, idleSpeed);
    moved.push({ ...point, x: point.x + driftX, y: point.y + driftY });
  }
  const stopping = cruise ** 2 / (2 * deceleration);
  if (Math.hypot(goal.x - unit.x, goal.y - unit.y) > stopping + 1) return null;
  const braking = unit.speed ** 2 / (2 * deceleration);
  const rest = { ...goal, x: unit.x + Math.cos(unit.heading) * braking, y: unit.y + Math.sin(unit.heading) * braking, h: unit.heading, turn: false };
  return retimed([rest], 0, start, cruise, now, unit, 0);
}

// Whether a curve from one point to the next at that speed turns no faster than the ship can.
function canFly(from, to, speed, turnRate) {
  const direction = Math.atan2(to.y - from.y, to.x - from.x);
  const leaving = wrap(direction - from.h), arriving = wrap(to.h - direction);
  const sharpest = Math.max(Math.abs(4 * leaving - 2 * arriving), Math.abs(4 * arriving - 2 * leaving));
  return sharpest * speed <= turnRate * 1.1 * Math.hypot(to.x - from.x, to.y - from.y);
}

// The ship can have slowed down or stopped while it waited for its route. It first gets up to speed again, and everything
// after that comes as much later as this takes.
export function regainSpeed(points, asked, unit, idleSpeed) {
  const first = points[0];
  if (first.turn || asked.speed - unit.speed < minimumSpeed) return points;
  const { accel, deceleration } = unit;
  const cruise = Math.max(unit.speed, Math.min(asked.speed, unit.cruise || unit.maxSpeed));
  const endSpeed = first.speed || cruise;
  const x = first.x - unit.x, y = first.y - unit.y;
  const distance = Math.hypot(x, y);
  const gaining = (cruise ** 2 - unit.speed ** 2) / (2 * accel);
  const delayed = arrival => points.map(point => ({ ...point, t: point.t + arrival - first.t }));
  if (gaining >= distance) return retimed(points, 0, { x: unit.x, y: unit.y, h: unit.heading, speed: unit.speed }, cruise, asked.time, unit, idleSpeed);
  if (gaining < 0.01) return delayed(asked.time + speedTime(unit.speed, endSpeed, distance, accel, deceleration));
  const upToSpeed = {
    x: unit.x + (x * gaining) / distance, y: unit.y + (y * gaining) / distance, h: unit.heading,
    speed: cruise, t: asked.time + (cruise - unit.speed) / accel, turn: false, turnStep: first.turnStep
  };
  return [upToSpeed, ...delayed(upToSpeed.t + speedTime(cruise, endSpeed, distance - gaining, accel, deceleration))];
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
    for (let i = 0; i < route.pts.length; i++) {
      const point = route.pts[i], previous = keys[keys.length - 1];
      const key = { x: point.x, y: point.y, h: point.h, speed: point.speed, t: point.t - origin };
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
      }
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
  if (!start.curve) {
    // The shape of a leg with a pace of its own does not depend on its speeds, so the ship leaves in its own direction.
    const leaving = start.pace ? start.pace.distance : start.speed * duration, arriving = start.pace ? start.pace.distance : end.speed * duration;
    const startX = Math.cos(start.h) * leaving, startY = Math.sin(start.h) * leaving;
    const endX = Math.cos(end.h) * arriving, endY = Math.sin(end.h) * arriving;
    const cubicX = startX + endX - 2 * x, cubicY = startY + endY - 2 * y;
    start.curve = { startX, startY, cubicX, cubicY, quadraticX: x - startX - cubicX, quadraticY: y - startY - cubicY };
  }
  const { startX, startY, cubicX, cubicY, quadraticX, quadraticY } = start.curve;
  output.x = start.x + fraction * (startX + fraction * (quadraticX + fraction * cubicX));
  output.y = start.y + fraction * (startY + fraction * (quadraticY + fraction * cubicY));
  if (positionOnly) return index;
  const velocityX = startX + fraction * (2 * quadraticX + fraction * 3 * cubicX);
  const velocityY = startY + fraction * (2 * quadraticY + fraction * 3 * cubicY);
  if (paced) output.speed = paced.speed;
  else output.speed = duration > 0 ? Math.sqrt(velocityX ** 2 + velocityY ** 2) / duration : 0;
  if (paced || output.speed > minimumSpeed) output.heading = Math.atan2(velocityY, velocityX);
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
