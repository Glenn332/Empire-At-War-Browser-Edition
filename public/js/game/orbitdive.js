// Orbital Battlefront: a craft leaving the space battle for the surface (a squadron its side sends down, see
// orbitair.js; a drop ship, see orbitdrops.js) noses over and flies down out of the battle, gathering speed, as a
// craft flies. Never a drop straight down, which reads as a wreck falling out of the sky.
// DIVE: how far down (space units) over how long (seconds), the steepest it gets (radians below level), how soon
// it is that steep (seconds), and how far ahead it goes for each unit down
export const DIVE = { depth: 3200, time: 9, steep: 1.0, nose: 1.6, ahead: 0.55 };

const ease = k => k * k * (3 - 2 * k);

// The dive's start for a craft where it is now (kept on it: the space battle's own flying leaves it be, see sim.js).
export function diveStart(craft) {
  const dive = {
    t: 0,
    x: craft.x,
    y: craft.y,
    z: craft.z || 0,
    heading: craft.heading || 0,
    pitch: craft.pitch || 0,
    speed: Math.max(0, craft.speed || 0)
  };
  craft.diving = dive;
  craft.speed = 0;
  return dive;
}

// A cubic path keeps the incoming forward motion and reaches the cloud at
// the approach speed. Both battles keep their own distances and flight times.
export const APPROACH_SPEED = 320;

export function approachProgress(progress, distance, duration) {
  if (distance <= 0) return ease(progress);
  const tangent = Math.min(3, (APPROACH_SPEED * duration) / distance);
  return ease(progress) + tangent * progress * (1 - progress) ** 2;
}

export function diveStep(craft, elapsed) {
  const dive = craft.diving;
  if (!dive) return true;
  dive.t += elapsed;
  const progress = Math.min(1, dive.t / DIVE.time),
    finalDescent = APPROACH_SPEED / Math.hypot(1, DIVE.ahead),
    down = DIVE.depth * ease(progress) - finalDescent * DIVE.time * progress ** 2 * (1 - progress),
    forward = Math.min(dive.speed * DIVE.time, 2 * DIVE.depth * DIVE.ahead),
    ahead = down * DIVE.ahead + forward * progress * (1 - progress) ** 2;
  craft.x = dive.x + Math.cos(dive.heading) * ahead;
  craft.y = dive.y + Math.sin(dive.heading) * ahead;
  craft.z = dive.z - down;
  craft.heading = dive.heading;
  craft.pitch = dive.pitch + (-DIVE.steep - dive.pitch) * ease(Math.min(1, dive.t / DIVE.nose));
  craft.roll = 0;
  craft.speed = 0;
  craft.syncObj?.();
  return progress >= 1;
}
