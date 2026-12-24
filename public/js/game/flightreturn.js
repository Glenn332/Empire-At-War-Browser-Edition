// A pilot who stays outside the battle for too long loses the craft, unless a script named a place to go back to
// (Pilot.Set_Return): then the craft is put there with its wingmen round it, as in training.

// The craft that fly with the pilot: the rest of the squadron, and those of the squadrons that fly as wingmen.
export const wingOf = ({ director, sq, me }) => ({ fighters: (sq?.fighters || []).filter(fighter => fighter !== me), flight: director.playerFlight()?.members || [] });

function crewOf(shooter) {
  const { fighters, flight } = wingOf(shooter);
  return [...new Set([shooter.me, ...fighters, ...flight.flatMap(mate => (mate.isSquad ? mate.fighters : [mate]))])].filter(craft => craft && !craft.dead);
}

// place: { x, y, z, heading }, the heading in radians
export function flyBack(shooter, { x, y, z, heading }) {
  const { me } = shooter,
    from = { x: me.x, y: me.y, z: me.z || 0 };
  for (const craft of crewOf(shooter)) {
    craft.x += x - from.x;
    craft.y += y - from.y;
    craft.z = (craft.z || 0) + z - from.z;
    craft.heading = heading;
    craft.pitch = craft.roll = 0;
    craft.syncObj?.();
  }
  shooter.faceTo(heading);
}
