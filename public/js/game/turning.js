// The shortest way round from one direction to another, in radians.
export const angleBetween = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

// The heading a unit has after turning towards the wanted one for one step, no faster than it can.
export function turnedTowards(heading, wanted, unit, dt) {
  const away = angleBetween(heading, wanted),
    step = (unit.stopTurn || unit.turn || 3) * dt;
  return heading + (Math.abs(away) <= step ? away : Math.sign(away) * step);
}

// Whether a place is only a few steps away for a soldier and not in front of him: turning there and back would take longer
// than walking there, so he goes without turning.
export const FEW_STEPS = 15;
export const shortStep = (dx, dy, heading, most = FEW_STEPS) =>
  dx * dx + dy * dy < most * most && Math.abs(angleBetween(heading, Math.atan2(dy, dx))) > Math.PI / 4;
