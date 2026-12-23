// The planets and moons of a map's background below a starfighter battle (sffleetbattle.js mapFloors) are solid to craft:
// floorAt is the height of the highest one's surface under (x, y), FLOOR_CLEAR above it, or -Infinity where there is
// none. AI craft steer above it (sfdogfightai.js) and a pilot's craft is pushed up from it as from the altitude limit
// (sfflight.js).
export const FLOOR_CLEAR = 150;

// The lowest a craft may be put, or an AI craft aim to fly, at (x, y): over a land map, clear of all the ground near it.
export const safeFloorAt = (world, x, y) => (world?.sfLand ? world.sfLand.floorAt(x, y) : floorAt(world, x, y));

export function floorAt(world, x, y) {
  // (a land map's ground pushes nothing up: it is crashed into, sflandhit.js)
  if (world?.sfLand) return -Infinity;
  const floors = world?.starfighterMode?.mapFloors?.();
  if (!floors?.length) return -Infinity;
  let h = -Infinity;
  for (const f of floors) {
    const d2 = (x - f.x) ** 2 + (y - f.y) ** 2;
    if (d2 < f.w * f.w) h = Math.max(h, f.top - f.r + Math.sqrt(f.r * f.r - d2) + FLOOR_CLEAR);
  }
  return h;
}
