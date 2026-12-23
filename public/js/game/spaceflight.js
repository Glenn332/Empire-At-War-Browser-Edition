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
      if (i === route.pts.length - 1) brake(key, previous, deceleration, idleSpeed);
      const change = speedChange(previous, key, unit.accel, deceleration, alignment);
      if (change) keys.push(change);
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
  const fraction = duration > 0 ? Math.min(1, Math.max(0, (time - start.t) / duration)) : 1;
  const x = end.x - start.x, y = end.y - start.y;
  if (!x && !y) {
    output.x = start.x;
    output.y = start.y;
    output.speed = 0;
    if (!positionOnly) output.heading = wrap(start.h + fraction * wrap(end.h - start.h));
    return index;
  }
  if (!start.curve) {
    const startX = Math.cos(start.h) * start.speed * duration, startY = Math.sin(start.h) * start.speed * duration;
    const endX = Math.cos(end.h) * end.speed * duration, endY = Math.sin(end.h) * end.speed * duration;
    const cubicX = startX + endX - 2 * x, cubicY = startY + endY - 2 * y;
    start.curve = { startX, startY, cubicX, cubicY, quadraticX: x - startX - cubicX, quadraticY: y - startY - cubicY };
  }
  const { startX, startY, cubicX, cubicY, quadraticX, quadraticY } = start.curve;
  output.x = start.x + fraction * (startX + fraction * (quadraticX + fraction * cubicX));
  output.y = start.y + fraction * (startY + fraction * (quadraticY + fraction * cubicY));
  if (positionOnly) return index;
  const velocityX = startX + fraction * (2 * quadraticX + fraction * 3 * cubicX);
  const velocityY = startY + fraction * (2 * quadraticY + fraction * 3 * cubicY);
  output.speed = duration > 0 ? Math.sqrt(velocityX ** 2 + velocityY ** 2) / duration : 0;
  if (output.speed > minimumSpeed) output.heading = Math.atan2(velocityY, velocityX);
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
