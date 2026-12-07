// The planets and moons of a map's background below a starfighter battle (bf2fleet.js mapFloors) are solid to craft:
// floorAt is the height of the highest one's surface under (x, y), FLOOR_CLEAR above it, or -Infinity where there is
// none. AI craft steer above it (fotgflightai.js) and a pilot's craft is pushed up from it as from the altitude limit
// (battlefrontflight.js).
export const FLOOR_CLEAR = 150;

export function floorAt(world, x, y) {
  const floors = world?.starfighterMode?.mapFloors?.();
  if (!floors?.length) return -Infinity;
  let h = -Infinity;
  for (const f of floors) {
    const d2 = (x - f.x) ** 2 + (y - f.y) ** 2;
    if (d2 < f.r * f.r) h = Math.max(h, f.top - f.r + Math.sqrt(f.r * f.r - d2) + FLOOR_CLEAR);
  }
  return h;
}
