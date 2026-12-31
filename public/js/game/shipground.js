// How low ships fly over the ground of a planet (flightground.js). Craft keep a set height above everything near them; a
// ship keeps clear by its own hull, so the ground is looked at under all of it. In open space none of this counts.
const ROOM = { least: 30, share: 0.5 }; // between the hull and what is under it, the share of half its height
const LOOKS = [1, 2, 4, 7, 10]; // seconds ahead a ship looks for what it has to rise over
const RISES = { early: 1.5, share: 1.5, least: 20 }; // so much sooner it is up there, and how fast at most: a share of its speed

// How far the lowest corner of a hull is below the place of the ship.
export function depthOf({ hitA = 0, hitB = 0, hitC = 0, hitZ = 0, hitF = 0, hitL = 0 }, pitch, roll) {
  const ahead = Math.sin(pitch),
    aside = -Math.sin(roll) * Math.cos(pitch),
    up = Math.cos(roll) * Math.cos(pitch);
  return Math.abs(ahead) * hitA + Math.abs(aside) * hitB + Math.abs(up) * hitC - ahead * hitF - aside * hitL - up * hitZ;
}

// The middle of a hull at a place, which is not where its model has its own.
export const middleOf = ({ hitF = 0, hitL = 0 }, x, y, heading) => ({
  x: x + Math.cos(heading) * hitF - Math.sin(heading) * hitL,
  y: y + Math.sin(heading) * hitF + Math.cos(heading) * hitL
});

// How much room a ship keeps between its hull and the ground.
const roomOf = ship => ROOM.least + (ship.hitC || 0) * ROOM.share;

// The least height of a ship at a place. back, ahead: how much farther the ground counts behind and before the hull, on
// its way, which is not that of its bow when another ship shoves it.
export function leastHeight(ground, ship, { x, y, heading, pitch = 0, roll = 0, back = 0, ahead = 0, way = heading, room = roomOf(ship) }) {
  const long = ship.hitA || 0,
    wide = ship.hitB || long * 0.45,
    cos = Math.abs(Math.cos(heading - way)),
    sin = Math.abs(Math.sin(heading - way)),
    further = (ahead - back) / 2,
    middle = middleOf(ship, x, y, heading),
    highest = ground.highestUnder(
      middle.x + Math.cos(way) * further,
      middle.y + Math.sin(way) * further,
      way,
      long * cos + wide * sin + (ahead + back) / 2,
      long * sin + wide * cos
    );
  return highest + depthOf(ship, pitch, roll) + room;
}

// How far a ship has to rise in this step so that it is above the ground on its way when it gets there. gains: how much
// faster it becomes each second; farthest: how far it goes at most.
export function riseOver(world, ship, speed, dt, { way = ship.heading, gains = 0, farthest = Infinity, pitch = ship.pitch, room } = {}) {
  if (!world.ground) return 0;
  const { x, y, heading, roll } = ship,
    most = Math.max(speed * RISES.share, RISES.least);
  let wanted = 0;
  for (const seconds of LOOKS) {
    const ahead = Math.min(farthest, (speed + (gains * seconds) / 2) * seconds),
      short = leastHeight(world.ground, ship, { x, y, heading, pitch, roll, ahead, way, room }) - ship.z;
    wanted = Math.max(wanted, (short * RISES.early) / seconds);
  }
  // (it neither begins nor ends with a jerk)
  const pace = ship.rises || 0;
  ship.rises = pace + Math.min(most * dt, Math.max(-most * dt, Math.min(wanted, most) - pace));
  return ship.rises * dt;
}
