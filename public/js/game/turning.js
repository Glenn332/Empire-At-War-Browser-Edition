// The shortest way round from one direction to another, in radians.
export const angleBetween = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

// The heading a unit has after turning towards the wanted one for one step, no faster than it can.
export function turnedTowards(heading, wanted, unit, dt) {
  const away = angleBetween(heading, wanted),
    step = (unit.stopTurn || unit.turn || 3) * dt;
  return heading + (Math.abs(away) <= step ? away : Math.sign(away) * step);
}
