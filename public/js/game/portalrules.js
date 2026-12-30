// The rules of portals, from <Portals> of <Battle_Effects> (battleeffects.js): a side with a row comes and goes through a plane
// across its way in place of a jump. What is behind the plane is not in the battle: it cannot be hit, run into or aimed at, and
// its guns are silent. A jump keeps its frames (HYPER in sim.js), but those of a large ship run slower. All of it follows
// from where the jump ends and the size of the ship, so every page has the same portal. portalview.js draws it.
import { rowFor } from './effectrows.js';
import { HYPER, LOGIC_FPS } from './sim.js';

const PASSAGE = 115 / 30; // seconds a craft takes: the frames of a jump after HYPER.show
const SLOWEST = { comes: 13, leaves: 8 };
const LONGER = { more: 5, from: 2.3 }; // seconds for each ten times the length, above 10 to this power
const STEADY = { craft: 0.6, ship: 0.72 }; // the share of it at a steady pace; then a ship slows to its place
const CRAFT_PACE = 150; // units a second of a craft that is through
const ROOM = { least: 1, share: 0.03 }; // before and behind the ship at both ends, by its length

// Reads the rows for a battle that is fought as one of its units: only there are the effects of a mode drawn. The page and the
// battle's own thread both call it, as both need the rows.
export async function addPortals(world, setup) {
  if (!world.controlRules) return;
  const { modesWith } = await import('./gamemodes.js'),
    // (of the mode whose effects are drawn, or a ship would come out of a portal nobody sees)
    [mode] = await modesWith('battleEffects', setup),
    rows = mode?.battleEffects.Portals;
  if (rows?.length) world.portals = rows;
}

// The row for the side of a unit, or null.
export function portalRowOf(unit) {
  const rows = unit.world?.portals;
  return (rows && rowFor(rows, String(unit.player?.factionName || '').toUpperCase())) || null;
}

const secondsFor = (length, isOut) =>
  Math.min(isOut ? SLOWEST.leaves : SLOWEST.comes, PASSAGE + LONGER.more * Math.max(0, Math.log10(Math.max(1, length)) - LONGER.from));

// How far the bow and the stern are from the middle, half the width and height, and how high the middle of the hull is.
function sizeOf(unit) {
  const { box } = unit.model || {},
    scale = unit.scale || 1;
  if (!box) {
    const reach = Math.max(3, unit.hitA || unit.hitRadius || unit.visualRadius || 20);
    return { bow: reach, stern: reach, wide: unit.hitB || reach * 0.4, tall: unit.hitC || reach * 0.3, high: unit.hitZ || 0 };
  }
  // the shape that is hit can be longer than the hull that is seen
  const solid = unit.coll?.box;
  return {
    bow: Math.max(-box.min.y, solid ? -solid[1] : 0) * scale,
    stern: Math.max(box.max.y, solid ? solid[4] : 0) * scale,
    wide: Math.max(Math.abs(box.min.x), Math.abs(box.max.x)) * scale,
    tall: ((box.max.z - box.min.z) / 2) * scale,
    high: ((box.max.z + box.min.z) / 2) * scale
  };
}

function plan(unit, row) {
  const { hyper } = unit,
    { bow, stern, wide, tall, high } = sizeOf(unit),
    isOut = !!hyper.out,
    length = bow + stern,
    seconds = unit.isFighter ? PASSAGE : secondsFor(length, isOut),
    steady = seconds * (unit.isFighter ? STEADY.craft : STEADY.ship),
    room = ROOM.least + length * ROOM.share,
    through = length + room * 2,
    pace = through / steady,
    lastPace = unit.isFighter ? CRAFT_PACE : 0,
    far = through + ((pace + lastPace) / 2) * (seconds - steady),
    // from the end of the jump, so that all of the ship is behind it at the other end
    away = far - (isOut ? stern : bow) - room,
    toward = isOut ? 1 : -1,
    aheadX = Math.cos(hyper.h),
    aheadY = Math.sin(hyper.h);
  return {
    row,
    model: unit.model,
    seconds,
    steady,
    through,
    pace,
    lastPace,
    far,
    wide,
    tall,
    high,
    x: hyper.tx + aheadX * away * toward,
    y: hyper.ty + aheadY * away * toward,
    // the way to the side the battle is on
    outX: -toward * aheadX,
    outY: -toward * aheadY,
    rate: PASSAGE / seconds
  };
}

// The portal of a unit's jump, or null without one. It is worked out again when its model comes late.
export function portalOf(unit) {
  const { hyper, world } = unit;
  if (!hyper || !world?.portals || unit.isSquad || world.ground) return null;
  if (hyper.portal === undefined || (hyper.portal && hyper.portal.model !== unit.model)) {
    const row = portalRowOf(unit);
    hyper.portal = row ? plan(unit, row) : null;
  }
  return hyper.portal;
}

// How fast the frames of a jump run, 1 as in any.
export const portalRate = unit => (unit.hyper.f >= HYPER.show && portalOf(unit)?.rate) || 1;

// How far a unit is from the end of its jump on a frame. `usual`: the answer of a jump without a portal.
export function portalLeft(unit, frame, usual) {
  const portal = portalOf(unit);
  if (!portal) return usual;
  const { seconds, steady, through, pace, lastPace, far } = portal,
    time = Math.min(1, Math.max(0, (frame - HYPER.show) / (HYPER.frames - HYPER.show))) * seconds,
    late = time - steady;
  return late <= 0 ? far - pace * time : far - through - pace * late - ((lastPace - pace) * late * late) / (2 * (seconds - steady));
}

// It goes through level: one that climbs or leans evens out before its bow is in.
export function levelOut(unit, seconds) {
  const portal = unit.pitch || unit.roll ? portalOf(unit) : null;
  if (!portal) return;
  const left = unit.hyper.out ? (portal.seconds - portal.steady) * 0.9 - (HYPER.frames - unit.hyper.f) / (portal.rate * LOGIC_FPS) : 0,
    kept = Math.max(0, 1 - seconds / Math.max(seconds, left));
  unit.pitch *= kept;
  unit.roll *= kept;
}

// ---- leaving ----

// How fast a ship goes while it makes ready to leave, by the share of that time: it begins its way in as slow as this ends.
export const leavingPace = (ship, speed, share) => speed + ((ship.isFighter ? CRAFT_PACE : 0) - speed) * Math.min(1, share);

// Sends a unit out through a portal from where it is. False when its side has none.
export function leaveByPortal(world, unit) {
  if (!world.portals || world.ground || !portalRowOf(unit)) return false;
  unit.scriptCourse = null;
  unit.hyper = { f: HYPER.frames, tx: unit.x, ty: unit.y, h: unit.heading, shown: true, resumes: false, out: true, dark: 0 };
  return true;
}

// One step of that. True once it is gone.
export function leaveStep(unit, seconds) {
  const { hyper } = unit;
  hyper.f -= seconds * LOGIC_FPS * portalRate(unit);
  if (hyper.f <= HYPER.show) return true;
  const left = portalLeft(unit, hyper.f, 0);
  unit.x = hyper.tx + Math.cos(hyper.h) * left;
  unit.y = hyper.ty + Math.sin(hyper.h) * left;
  unit.syncObj();
  return false;
}

// ---- what is behind it ----

const sideOf = ({ x, y, outX, outY }, atX, atY) => (atX - x) * outX + (atY - y) * outY;

export function isBehindPortal(unit, x, y) {
  const portal = unit.hyper ? portalOf(unit) : null;
  return !!portal && sideOf(portal, x, y) < 0;
}

const _place = { x: 0, y: 0, z: 0 };
export function isPartBehind(part) {
  const { unit } = part;
  if (!unit?.hyper || !portalOf(unit)) return false;
  const { x, y } = part.worldPos(_place);
  return isBehindPortal(unit, x, y);
}

// Whether a unit in its jump is in the way of others: one that comes through a portal is.
export const isPartlyThrough = unit => !!unit.hyper?.shown && !!portalOf(unit);

// The step from (x0, y0, z0) to (x1, y1, z1), tested by `strike` only as far as it is on the battle's side: how far along
// it the unit is struck, 0 to 1, or -1.
export function strikeThrough(unit, x0, y0, z0, x1, y1, z1, strike) {
  const portal = portalOf(unit),
    first = sideOf(portal, x0, y0),
    last = sideOf(portal, x1, y1);
  if (first < 0 && last < 0) return -1;
  if (first >= 0 && last >= 0) return strike(x0, y0, z0, x1, y1, z1);
  const share = first / (first - last),
    x = x0 + (x1 - x0) * share,
    y = y0 + (y1 - y0) * share,
    z = z0 + (z1 - z0) * share;
  if (first < 0) {
    const met = strike(x, y, z, x1, y1, z1);
    return met < 0 ? -1 : share + met * (1 - share);
  }
  const met = strike(x0, y0, z0, x, y, z);
  return met < 0 ? -1 : met * share;
}

// ---- on a page that only draws the battle ----

// What the row of a unit says of its jump (spacerecord.js): the frame, below 0 for one that leaves. Without a portal it is
// how dark the ship is, as always.
export const jumpNumber = unit => (portalOf(unit) ? (unit.hyper.out ? -unit.hyper.f : Math.max(0, unit.hyper.f)) : (unit.hyper.dark ?? 1));

// Takes that number. The portal is in its place from the first one on, however late in the jump that comes.
export function takeJump(unit, number) {
  const { hyper } = unit;
  if (!portalRowOf(unit) || unit.world.ground) {
    hyper.dark = number;
    return;
  }
  const isOut = number < 0;
  hyper.dark = 0;
  hyper.f = Math.abs(number);
  if (hyper.isPlaced && !!hyper.out === isOut && hyper.portal?.model === unit.model) return;
  Object.assign(hyper, { out: isOut, h: unit.heading, tx: 0, ty: 0, portal: undefined });
  const left = portalLeft(unit, hyper.f, 0) * (isOut ? -1 : 1);
  Object.assign(hyper, { isPlaced: true, tx: unit.x + Math.cos(hyper.h) * left, ty: unit.y + Math.sin(hyper.h) * left, portal: undefined });
}

// ---- the pilot's own way in ----

// Seconds until the view of a pilot who arrives, so far behind the craft, is through. Below 0 it is; null without a portal.
export function secondsToOpen(unit, behind) {
  const portal = unit.hyper && !unit.hyper.out ? portalOf(unit) : null;
  if (!portal) return null;
  if (portal.opens === undefined) {
    const from = (portal.x - unit.hyper.tx) * portal.outX + (portal.y - unit.hyper.ty) * portal.outY;
    portal.opens = HYPER.show;
    while (portal.opens < HYPER.frames && -portalLeft(unit, portal.opens, 0) - behind < from) portal.opens++;
  }
  return (portal.opens - unit.hyper.f) / LOGIC_FPS;
}
