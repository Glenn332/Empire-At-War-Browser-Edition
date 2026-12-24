// The wrecks a ship steers around (wrecks.js). No imports: the route threads load this file without the rest of the battle.
const NONE = [];

// Fighters fly past wrecks. One the ship already touches is left out, so a ship caught by a new wreck can always leave.
export function wrecksInTheWay(circles, unit, reach) {
  if (!circles?.length || unit.isSquad || unit.isFighter) return NONE;
  return circles.filter(circle => (unit.x - circle.x) ** 2 + (unit.y - circle.y) ** 2 >= (circle.r + reach) ** 2);
}
