// How far craft can fly: to the edge of the battle, or so many units past it with the rule Past_Edge of a mode's script.
// Who flies one is told to turn back a little before. The same for people, on every page, and for computer pilots.

// into: { minX, minY, maxX, maxY }
export function craftLimits(world, into = {}) {
  const { min, max, controlRules } = world,
    past = controlRules?.values.Past_Edge || 0;
  into.minX = min.x - past;
  into.minY = min.y - past;
  into.maxX = max.x + past;
  into.maxY = max.y + past;
  return into;
}

// Whether a place is less than `room` units inside of them.
export const isNearLimits = ({ x, y }, { minX, minY, maxX, maxY }, room) =>
  x - minX < room || maxX - x < room || y - minY < room || maxY - y < room;
