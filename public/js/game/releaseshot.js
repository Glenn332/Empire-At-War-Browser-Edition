// The shot of the craft a player flew until a scene took it out of their hands (Let_Go of HUD.Show_Scene): the camera
// begins where theirs was and as fast as the craft, comes to a stop, rises, and watches the craft fly on.
const STOPS = 2; // about how many seconds the camera takes to stop
const RISES = { by: 26, within: 3, pace: 5 };
const TURNS_AT_MOST = 0.4; // radians
const TURNS_LATE = 0.5; // seconds
const BEHIND = { least: 24, sizes: 3.8, up: 0.25 }; // where it begins for a pilot who sat in the cockpit

const lengthOf = way => Math.hypot(...way) || 1;
const unitOf = way => way.map(value => value / lengthOf(way));
const mixed = (from, to, share) => from.map((value, axis) => value + (to[axis] - value) * share);
const smooth = share => share * share * (3 - 2 * share);

// eye and look: where the pilot's camera is and the way it looks; velocity: that of the craft; isInside: in the cockpit.
export function releaseFrom(craft, { eye, look, velocity, lens, isInside }) {
  const first = unitOf(look),
    back = Math.max(BEHIND.least, (craft.hitRadius || 0) * BEHIND.sizes),
    begins = isInside ? [craft.x - first[0] * back, craft.y - first[1] * back, (craft.z || 0) - first[2] * back + back * BEHIND.up] : [...eye];
  return { unit: craft, eye: begins, velocity: [...velocity], first, look: first, lens };
}

// Toward a place, but no further from where it looked at first than the most it turns.
function turnedTo(first, way) {
  const angle = Math.acos(Math.min(1, Math.max(-1, first.reduce((sum, value, axis) => sum + value * way[axis], 0))));
  return angle > TURNS_AT_MOST ? unitOf(mixed(first, way, TURNS_AT_MOST / angle)) : way;
}

// The camera so many seconds in; passed: seconds since the last picture.
export function releaseAt(release, seconds, passed) {
  const { unit, eye, velocity, first } = release,
    carried = STOPS * (1 - Math.exp(-seconds / STOPS)),
    up = RISES.by * smooth(Math.min(1, seconds / RISES.within)) + RISES.pace * seconds,
    at = eye.map((value, axis) => value + velocity[axis] * carried + (axis === 2 ? up : 0)),
    way = unitOf([unit.x - at[0], unit.y - at[1], (unit.z || 0) - at[2]]);
  release.look = unitOf(mixed(release.look, turnedTo(first, way), 1 - Math.exp(-passed / TURNS_LATE)));
  return { eye: at, look: at.map((value, axis) => value + release.look[axis] * 100), lens: release.lens };
}
