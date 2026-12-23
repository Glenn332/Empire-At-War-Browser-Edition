// Geometry the pilot AI works with, and its random numbers. Angles are in radians. A craft (or anything else with a
// place) has x, y and z, and a heading, pitch and speed.

export const DEG = Math.PI / 180;
export const TAU = Math.PI * 2;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const wrapAngle = a => {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a < -Math.PI) a += TAU;
  return a;
};

// Deterministic pseudo-random in [0, 1) from unit id and world time tick.
export function detUnitRand(u, time, salt = 0) {
  let x = ((u.id | 0) * 73856093) ^ ((Math.round(time * 30) | 0) * 19349663) ^ ((salt | 0) * 83492791);
  x = ((x >>> 16) ^ x) * 0x45d9f3b;
  x = ((x >>> 16) ^ x) * 0x45d9f3b;
  x = (x >>> 16) ^ x;
  return (x >>> 0) / 4294967296;
}

export const between = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

// How far round a craft's nose another is: 1 dead ahead, 0 abeam, -1 dead astern.
export function aheadOf(u, e) {
  const dx = e.x - u.x,
    dy = e.y - u.y,
    dz = (e.z || 0) - (u.z || 0),
    p = u.pitch || 0,
    d = Math.hypot(dx, dy, dz) || 1;
  return ((dx * Math.cos(u.heading) + dy * Math.sin(u.heading)) * Math.cos(p) + dz * Math.sin(p)) / d;
}

// Whether a point is within `yaw` and `pitch` (half angles) of where craft `u` points, and within a range (squared).
export function inCone(u, x, y, z, yaw, pitch, rangeSquared) {
  const dx = x - u.x,
    dy = y - u.y,
    dz = z - u.z;
  if (dx * dx + dy * dy + dz * dz > rangeSquared) return false;
  const c = Math.cos(u.heading),
    s = Math.sin(u.heading),
    cp = Math.cos(u.pitch || 0),
    sp = Math.sin(u.pitch || 0),
    along = c * dx + s * dy,
    forward = along * cp + dz * sp,
    left = c * dy - s * dx,
    up = dz * cp - along * sp;
  return Math.abs(Math.atan2(left, forward)) <= yaw && Math.abs(Math.atan2(up, Math.hypot(forward, left))) <= pitch;
}

// Where craft `u` points (a direction), in `out`.
export function noseOf(u, out) {
  const c = Math.cos(u.pitch || 0);
  out.x = Math.cos(u.heading || 0) * c;
  out.y = Math.sin(u.heading || 0) * c;
  out.z = Math.sin(u.pitch || 0);
  return out;
}

// Where shots that fly at `speed` from `from` meet something at `at` going `way` (a direction) at its own speed: at most
// `most` seconds ahead, and between the altitude limits. In `out`.
export function leadPoint(from, at, way, speed, out, most, zMin, zMax) {
  const dist = Math.hypot(at.x - from.x, at.y - from.y, (at.z || 0) - (from.z || 0));
  if (dist < 1e-3 || !(speed > 1)) {
    out.x = at.x;
    out.y = at.y;
    out.z = at.z || 0;
    return out;
  }
  const v = at.speed || 0,
    t = clamp(dist / speed, 0, most);
  out.x = at.x + way.x * v * t;
  out.y = at.y + way.y * v * t;
  out.z = clamp((at.z || 0) + way.z * v * t, zMin, zMax);
  return out;
}
