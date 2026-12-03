// Orbital Battlefront: a craft leaving the space battle for the surface (a squadron its side sends down, see
// orbitair.js; a drop ship, see orbitdrops.js) noses over and flies down out of the battle, gathering speed, as a
// craft flies. Never a drop straight down, which reads as a wreck falling out of the sky.
// DIVE: how far down (space units) over how long (seconds), the steepest it gets (radians below level), how soon
// it is that steep (seconds), and how far ahead it goes for each unit down
export const DIVE = { depth: 700, time: 2.5, steep: 1.0, nose: 0.8, ahead: 0.55 };

const ease = k => k * k * (3 - 2 * k);

// The dive's start for a craft where it is now (kept on it: the space battle's own flying leaves it be, see sim.js).
export function diveStart(u) {
  const s = { t: 0, x: u.x, y: u.y, z: u.z || 0, heading: u.heading || 0, pitch: u.pitch || 0 };
  u.diving = s;
  u.speed = 0;
  return s;
}

// The craft at `dt` seconds further into its dive (its place and pose); true once it is out of the battle.
export function diveStep(u, dt) {
  const s = u.diving;
  if (!s) return true;
  s.t += dt;
  const k = Math.min(1, s.t / DIVE.time),
    down = DIVE.depth * (0.25 * k + 0.75 * k * k),
    ahead = down * DIVE.ahead;
  u.x = s.x + Math.cos(s.heading) * ahead;
  u.y = s.y + Math.sin(s.heading) * ahead;
  u.z = s.z - down;
  u.heading = s.heading;
  u.pitch = s.pitch + (-DIVE.steep - s.pitch) * ease(Math.min(1, s.t / DIVE.nose));
  u.roll = 0;
  u.speed = 0;
  u.syncObj?.();
  return k >= 1;
}
