// What craft and shots meet of the ground of a battle over land (flightground.js): the ground itself, what stands on it,
// its buildings and their shields. A shot ends there. A craft is left just off the surface and goes on along it, slower the
// more squarely it met it, and is hurt by its speed into it; a shield destroys whatever flies into it.
const ROUNDS = 3; // how often a craft that slides along one surface can meet the next in a step
const OFF = 0.15; // how far off a surface it is left
const SLIDES = 0.9; // the share of the rest of its way it still goes along the surface
const LEAST_SPEED = 24;
const BRUSH = 0.35; // a craft that meets a surface less squarely than this keeps nearly all its speed
const LEAST_HALF = 2;
const SURE_LOSS = 1.01; // more than all a craft has

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));

// Shots go through water where the mod says so (watercontact.js).
const hitByShot = (ground, ...line) =>
  ground.numbers.shotsPassWater ? ground.withoutWater(() => ground.hit(...line, null, true)) : ground.hit(...line, null, true);

// Where along its way a shot meets the ground, or -1. struck: how far along it hits a unit, or -1 for none.
export function groundInFront(ground, struck, x0, y0, z0, x1, y1, z1) {
  const share = hitByShot(ground, x0, y0, z0, x1, y1, z1);
  return struck >= 0 && struck <= share ? -1 : share;
}

// Whether a hill or something on the ground is between a gun and what it would fire at, which is at height targetZ.
const FROM_GUN = 0.04,
  TO_TARGET = 0.95;
export function isBehindGround(ground, target, targetZ, x, y, z) {
  const alongX = target.x - x,
    alongY = target.y - y,
    alongZ = targetZ - z;
  return (
    hitByShot(
      ground,
      x + alongX * FROM_GUN,
      y + alongY * FROM_GUN,
      z + alongZ * FROM_GUN,
      x + alongX * TO_TARGET,
      y + alongY * TO_TARGET,
      z + alongZ * TO_TARGET
    ) >= 0
  );
}

// The points of a hull a craft is felt out with, from its middle in its own directions: nose, tail, wing tips, top and
// bottom, as x ahead, y to the left and z up.
const hulls = new Map();
function hullOf(craft) {
  const known = hulls.get(craft.type);
  if (known) return known;
  const box = craft.model?.box,
    scale = craft.scale || 1,
    usual = Math.max(LEAST_HALF, (craft.hitRadius || 6) * 0.5);
  if (!box) return [[usual, 0, 0], [-usual, 0, 0], [0, usual, 0], [0, -usual, 0], [0, 0, usual / 2], [0, 0, -usual / 2]];
  // (a model looks along its own -y)
  const { min, max } = box,
    points = [[-min.y, 0, 0], [-max.y, 0, 0], [0, max.x, 0], [0, min.x, 0], [0, 0, max.z], [0, 0, min.z]].map(point => point.map(value => value * scale));
  hulls.set(craft.type, points);
  return points;
}

// How far its lowest point is under its middle when it lies level.
export const lowOf = craft => -hullOf(craft)[5][2];

// The same points as the craft is turned now.
const turned = Array.from({ length: 6 }, () => ({ x: 0, y: 0, z: 0 }));
function turnHull(craft, { heading, pitch = 0, roll = 0 }) {
  const cosH = Math.cos(heading),
    sinH = Math.sin(heading),
    cosP = Math.cos(pitch),
    sinP = Math.sin(pitch),
    cosR = Math.cos(roll),
    sinR = Math.sin(roll);
  let reach = 0;
  hullOf(craft).forEach(([ahead, left, up], index) => {
    const side = left * cosR + up * sinR,
      high = up * cosR - left * sinR,
      along = ahead * cosP - high * sinP,
      out = turned[index];
    out.x = along * cosH - side * sinH;
    out.y = along * sinH + side * cosH;
    out.z = ahead * sinP + high * cosP;
    reach = Math.max(reach, Math.hypot(ahead, left, up));
  });
  return reach;
}

// How far its lowest point is under its middle as it flies now.
export function lowestOf(craft) {
  turnHull(craft, craft);
  return -Math.min(...turned.map(({ z }) => z));
}

const facing = { x: 0, y: 0, z: 1 };
const dot = (one, other) => one.x * other.x + one.y * other.y + one.z * other.z;

// A craft that flies from one place to another and is then turned as `pose` has it. Null when it meets nothing, else where
// it is left: { x, y, z, normal, into, isDome } with into from 0 for a brush to 1 for straight in.
export function meetGround(ground, craft, from, to, pose = craft) {
  const long = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z),
    reach = turnHull(craft, pose);
  if (!ground.near(to.x, to.y, to.z, reach + long + 2)) return null;
  const way = { x: (to.x - from.x) / (long || 1), y: (to.y - from.y) / (long || 1), z: (to.z - from.z) / (long || 1) },
    met = { x: to.x, y: to.y, z: to.z, normal: null, into: 0, isDome: false };
  const take = share => {
    const into = clamp(-dot(way, facing), 0, 1),
      x = met.x,
      y = met.y,
      z = met.z;
    if (!met.normal || into > met.into) Object.assign(met, { normal: { ...facing }, into });
    met.isDome ||= share >= 0 && ground.isNearDome(x, y, z, 1);
  };
  slide(ground, from, met, take);
  pushOut(ground, met, take);
  return met.normal ? met : null;
}

// Its middle goes along whatever it meets.
function slide(ground, from, met, take) {
  let { x, y, z } = from;
  for (let round = 0; round < ROUNDS; round++) {
    const share = ground.hit(x, y, z, met.x, met.y, met.z, facing);
    if (share < 0) return;
    const restX = (met.x - x) * (1 - share),
      restY = (met.y - y) * (1 - share),
      restZ = (met.z - z) * (1 - share),
      inward = Math.min(0, restX * facing.x + restY * facing.y + restZ * facing.z);
    x += (met.x - x) * share;
    y += (met.y - y) * share;
    z += (met.z - z) * share;
    Object.assign(met, { x, y, z });
    take(share);
    x += facing.x * OFF;
    y += facing.y * OFF;
    z += facing.z * OFF;
    met.x = x + (restX - facing.x * inward) * SLIDES;
    met.y = y + (restY - facing.y * inward) * SLIDES;
    met.z = z + (restZ - facing.z * inward) * SLIDES;
  }
  // (in a corner it stays where it is)
  if (ground.hit(x, y, z, met.x, met.y, met.z) >= 0) Object.assign(met, { x, y, z });
}

// Then each end of its hull is brought out of what it reaches into.
function pushOut(ground, met, take) {
  for (const point of turned) {
    const share = ground.hit(met.x, met.y, met.z, met.x + point.x, met.y + point.y, met.z + point.z, facing);
    if (share < 0) continue;
    const middle = { x: met.x, y: met.y, z: met.z },
      deep = (1 - share) * Math.max(0, -dot(point, facing)) + OFF;
    Object.assign(met, { x: middle.x + point.x * share, y: middle.y + point.y * share, z: middle.z + point.z * share });
    take(share);
    Object.assign(met, middle);
    const x = met.x + facing.x * deep,
      y = met.y + facing.y * deep,
      z = met.z + facing.z * deep;
    if (ground.hit(met.x, met.y, met.z, x, y, z) < 0) Object.assign(met, { x, y, z });
  }
}

// Whether a craft is on the ground or on something that stands there, or is about to be: one that dies so breaks up on the
// spot and has no way left to fall.
const TOUCH = 3;
export function isOnGround(ground, craft) {
  const { x, y, z = 0, l1x = x, l1y = y, l1z = z } = craft,
    reach = turnHull(craft, craft) + TOUCH,
    alongX = x - l1x,
    alongY = y - l1y,
    alongZ = z - l1z,
    step = Math.hypot(alongX, alongY, alongZ),
    ahead = step > 0 ? 1 + reach / step : 0,
    meets = (toX, toY, toZ) => ground.hit(x, y, z, x + toX, y + toY, z + toZ) >= 0;
  if (!ground.near(x, y, z, reach + step)) return false;
  if (z <= ground.surfaceAt(x, y)) return true;
  return (
    meets(0, 0, -reach) ||
    meets(alongX * ahead, alongY * ahead, alongZ * ahead) ||
    turned.some(point => meets(point.x * 1.2, point.y * 1.2, point.z * 1.2))
  );
}

// How fast a craft goes on that met something so squarely.
export const speedAfter = (speed, into, top) => (into < BRUSH ? speed * (0.98 - into * 0.14) : Math.max(LEAST_SPEED, Math.min(speed, top * (0.45 - into * 0.24))));

// Which way it goes on: along the surface, and a little off it.
export function wayAfter(way, normal, off = 0.2) {
  const inward = Math.min(0, dot(way, normal)),
    x = way.x + normal.x * (off - inward),
    y = way.y + normal.y * (off - inward),
    z = way.z + normal.z * (off - inward),
    long = Math.hypot(x, y, z) || 1;
  return { x: x / long, y: y / long, z: z / long };
}

// The rules of a crash into the ground, for crashShare (crashes.js): a mode's own, but deadly at the ground's own speed, or
// at that of the water there.
export const groundRules = (control, ground, deadly = ground.numbers.deadly) => ({ Crash_Speed: deadly, Crash_Fatal: control.Crash_Fatal });
export const crashOnGround = (share, { isDome }) => (isDome ? SURE_LOSS : share);
