// The moving shots of a scene (flightscene.js). A mod says where a camera may stand round a ship (HUD.Set_View) and which
// of those places suit a shot (Shots of HUD.Show_Scene, HUD.Cut_To, HUD.Set_Backdrop). Every page works out for itself
// where the ships will be during the shot and takes the best place: never in a hull or close to one, with nothing in
// front of the ship and the ship large enough to see. Only the camera of the page moves; the battle knows nothing of it.
//
// Places are in the ship's own frame and in halves of its length: Ahead of its middle, Beside its hull (Across: from its
// middle line), and Above or Below its hull (Up: from its middle).
import { hasLeapt } from './departure.js';
import { isJumping } from './groundarrival.js';
import { HYPER, LOGIC_FPS } from './sim.js';

const MOST_VIEWS = 48,
  MOST_PLACES = 8,
  MOST_SHOTS = 16,
  MOST_SHIPS = 24,
  MOST_NAMES = 12;
const FARTHEST = 40; // halves of a length
const TEXT = 200;
const DEGREES = Math.PI / 180;
const STEPS = [0, 0.35, 0.7, 1]; // the moments of a shot that are looked at before it
const WIDE_PICTURE = 2.2; // lenses are meant for a picture this wide to its height; a narrower one gets a wider lens
const BETWEEN_BARS = 0.78;
const CLEAR = 45,
  CLEAR_SHARE = 0.05; // room between the camera and a hull, and the share of its half length on top
const CRAFT_CLEAR = 60;
const SWING = 0.26; // the camera turns no faster than this (radians a second) without losing favour
const WORST = -6;
const AROUND = 14,
  RAISED = [0.08, 0.24, 0.42],
  SLIDE = 0.16;
// of the player's side, of the other, the one the player flies, and the one a scene took out of their hands
export const CRAFT = ['Own', 'Enemy', 'Mine', 'Flown'];
const CRAFT_NEAR = 900,
  CRAFT_LEAST = 120; // how far from a ship a fighter makes the best picture, and the least
const LEAP_SPEED = 3000,
  LEAP_LEAST = 400; // a ship that moves faster, and at least so far at once, has jumped
const BRAKED = HYPER.show + 10; // the frame of a jump in at which a ship has lost its great speed and glides on

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const numberOf = (value, usual = 0) => (Number.isFinite(value) ? clamp(value, -FARTHEST, FARTHEST) : usual);
const mix = (from, to, share) => from + (to - from) * share;
const smooth = share => share * share * (3 - 2 * share);
const rowsOf = table => (Array.isArray(table) ? table : table && typeof table === 'object' ? Object.values(table) : []);
const textOf = value => String(value ?? '').slice(0, TEXT);

// --- What a script says, within limits. The host sends the results to the other pages, which read them the same way.

const PLACE_KEYS = ['Ahead', 'Beside', 'Across', 'Above', 'Below', 'Up'];
const placeOf = place => Object.fromEntries(PLACE_KEYS.filter(key => Number.isFinite(place?.[key])).map(key => [key, numberOf(place[key])]));
const pairOf = (pair, usual, least, most) => {
  const [from = usual, to = from] = rowsOf(pair).filter(Number.isFinite);
  return [clamp(from, least, most), clamp(to, least, most)];
};

export const viewOf = places =>
  rowsOf(places)
    .filter(row => row && typeof row === 'object')
    .slice(0, MOST_PLACES)
    .map(row => ({
      From: placeOf(row.From),
      To: placeOf(row.To || row.From),
      Look: placeOf(row.Look),
      Look_To: placeOf(row.Look_To || row.Look),
      Lens: pairOf(row.Lens, 45, 8, 90),
      Follows: row.Follows === true,
      Beyond: row.Beyond ? pairOf(row.Beyond, 0.8, 0, 1) : null
    }));

export function viewsOf(views) {
  if (!views || typeof views !== 'object') return {};
  return Object.fromEntries(Object.entries(views).slice(0, MOST_VIEWS).map(([name, places]) => [textOf(name), viewOf(places)]));
}

const unitNumbers = list => rowsOf(list).filter(Number.isInteger).slice(0, MOST_SHIPS);

// units: the ships it may be about, the best first. all: every one of them at once. craft: a fighter of the player's side
// ('Own') or of the other ('Enemy') instead. beyond: the ones to look at past it.
export function shotOf(shot) {
  if (!shot || typeof shot !== 'object') return null;
  return {
    units: unitNumbers(shot.units),
    all: shot.all === true,
    craft: CRAFT.includes(shot.craft) ? shot.craft : null,
    beyond: unitNumbers(shot.beyond),
    views: rowsOf(shot.views).slice(0, MOST_NAMES).map(textOf),
    length: Number.isFinite(shot.length) ? clamp(shot.length, 0.5, 60) : null,
    title: shot.title === undefined || shot.title === null ? null : textOf(shot.title),
    detail: shot.detail === undefined || shot.detail === null ? null : textOf(shot.detail)
  };
}

export const shotsOf = shots => rowsOf(shots).slice(0, MOST_SHOTS).map(shotOf).filter(Boolean);

export function backdropOf(backdrop) {
  const views = rowsOf(backdrop?.views).slice(0, MOST_NAMES).map(textOf);
  return views.length ? { views, length: Number.isFinite(backdrop.length) ? clamp(backdrop.length, 2, 60) : 9 } : null;
}

// --- Where ships are and will be.

export const halfOf = unit => Math.max(unit?.isFighter ? 5 : 14, unit?.hitA || unit?.visualRadius || 90);

export function hullOf(unit) {
  const long = halfOf(unit),
    wide = unit.hitB || long * 0.45;
  return { long, wide, high: Math.max(4, unit.hitC || wide * 0.6), middle: unit.hitC ? unit.hitZ || 0 : 0 };
}

export const isHidden = unit => !!unit.hyper && !unit.hyper.shown;

// How far short of its place a ship is at a frame of its jump. Until it has braked it is taken where it will glide from, or
// the camera would be dragged along the streak.
function shortAt(frame) {
  if (frame >= HYPER.frames) return 0;
  const at = Math.max(BRAKED, frame),
    whole = Math.floor(at);
  return HYPER.far - mix(HYPER.gone[whole], HYPER.gone[Math.min(HYPER.gone.length - 1, whole + 1)], at - whole);
}

// Where a ship is so many seconds from now, as { x, y, z, h }.
export function placeIn(unit, seconds = 0) {
  const { hyper } = unit;
  if (isJumping(unit)) {
    const short = shortAt(hyper.f + seconds * LOGIC_FPS);
    return { x: hyper.tx - Math.cos(hyper.h) * short, y: hyper.ty - Math.sin(hyper.h) * short, z: unit.z || 0, h: hyper.h };
  }
  const h = unit.heading || 0,
    way = hasLeapt(unit) ? 0 : (unit.speed || 0) * seconds;
  return { x: unit.x + Math.cos(h) * way, y: unit.y + Math.sin(h) * way, z: unit.z || 0, h };
}

const shownIn = unit => (isHidden(unit) ? Math.max(0, (HYPER.show - unit.hyper.f) / LOGIC_FPS) : 0);

// Every ship, station and rock the camera has to keep clear of, with where each is at the moments of the shot.
export function hullsDuring(world, length) {
  return world.units
    .filter(unit => !unit.dead && !unit.isFighter && !unit.isPad && (unit.hitA || unit.visualRadius || 0) > 12)
    .filter(unit => !unit.type?.bool?.('Is_Nebula') && !unit.type?.bool?.('Is_Ion_Storm'))
    .map(unit => ({ unit, hull: hullOf(unit), in: shownIn(unit), at: STEPS.map(share => placeIn(unit, share * length)) }));
}

// How far a point is outside a hull at a place; 0 inside it.
export function outside(x, y, z, place, { long, wide, high, middle }) {
  const ahead = Math.cos(place.h),
    aside = Math.sin(place.h),
    farX = x - place.x,
    farY = y - place.y;
  return Math.hypot(
    Math.max(0, Math.abs(farX * ahead + farY * aside) - long),
    Math.max(0, Math.abs(farY * ahead - farX * aside) - wide),
    Math.max(0, Math.abs(z - place.z - middle) - high)
  );
}

// Whether a hull is in the way between two points. It fills little of the corners of its box, so the box is a smaller one.
export function hides(from, to, place, { long, wide, high, middle }) {
  const ahead = Math.cos(place.h),
    aside = Math.sin(place.h),
    [x, y, z] = [from[0] - place.x, from[1] - place.y, from[2] - place.z - middle],
    [wayX, wayY, wayZ] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  let enters = 0,
    leaves = 1;
  for (const [start, way, half] of [
    [x * ahead + y * aside, wayX * ahead + wayY * aside, long * 0.85],
    [y * ahead - x * aside, wayY * ahead - wayX * aside, wide * 0.7],
    [z, wayZ, high * 0.7]
  ]) {
    if (Math.abs(way) < 1e-6) {
      if (Math.abs(start) > half) return false;
      continue;
    }
    const one = (-half - start) / way,
      other = (half - start) / way;
    enters = Math.max(enters, Math.min(one, other));
    leaves = Math.min(leaves, Math.max(one, other));
    if (enters > leaves) return false;
  }
  return true;
}

// --- A shot: from one place to another, looking at the ship or part of the way to the one beyond.

// A place of a view in halves of the ship's length: ahead, to one side, up.
function resolve(place, hull, side) {
  const wide = hull.wide / hull.long,
    high = hull.high / hull.long,
    middle = hull.middle / hull.long,
    { Ahead = 0, Beside, Across = 0, Above, Below, Up = 0 } = place;
  return [Ahead, side * (Beside === undefined ? Across : wide + Beside), middle + (Above !== undefined ? high + Above : Below !== undefined ? -high - Below : Up)];
}

const spotAt = (place, [ahead, aside, up], size) => {
  const cos = Math.cos(place.h),
    sin = Math.sin(place.h);
  return [place.x + (cos * ahead - sin * aside) * size, place.y + (sin * ahead + cos * aside) * size, place.z + up * size];
};
const mixed = (from, to, share) => from.map((value, index) => mix(value, to[index], share));

// How far along its way the camera is: a little faster in the middle, and on at the same pace after the end.
export const progressOf = share => (share < 1 ? 0.6 * share + 0.4 * smooth(share) : 1 + (share - 1) * 0.6);

export function cameraAt(shot, seconds, place, beyond) {
  const share = progressOf(seconds / shot.length),
    base = shot.follows ? place : shot.base,
    eye = spotAt(base, mixed(shot.from, shot.to, Math.min(1.35, share)), shot.size),
    look = spotAt(place, mixed(shot.look, shot.lookTo, Math.min(1, share)), shot.size);
  if (shot.toward && beyond) {
    const much = mix(shot.toward[0], shot.toward[1], smooth(Math.min(1, share)));
    [beyond.x, beyond.y, beyond.z].forEach((value, axis) => (look[axis] = mix(look[axis], value, much)));
  }
  return { eye, look, lens: mix(shot.lens[0], shot.lens[1], Math.min(1, share)) };
}

export const lensFor = (lens, aspect) => (2 * Math.atan(Math.tan((lens * DEGREES) / 2) * clamp(Math.sqrt(WIDE_PICTURE / aspect), 0.9, 1.3))) / DEGREES;

// Where a point is in the picture: how far ahead, and across and up from -1 to 1.
export function pictureOf({ eye, look, lens }, aspect) {
  const way = look.map((value, axis) => value - eye[axis]),
    far = Math.hypot(...way) || 1,
    [x, y, z] = way.map(value => value / far),
    flat = Math.hypot(x, y) || 1e-6,
    right = [y / flat, -x / flat],
    up = [right[1] * z, -right[0] * z, right[0] * y - right[1] * x],
    tan = Math.tan((lensFor(lens, aspect) * DEGREES) / 2);
  return point => {
    const to = point.map((value, axis) => value - eye[axis]),
      ahead = to[0] * x + to[1] * y + to[2] * z,
      half = Math.max(1, ahead) * tan;
    return { ahead, across: (to[0] * right[0] + to[1] * right[1]) / (half * aspect), up: (to[0] * up[0] + to[1] * up[1] + to[2] * up[2]) / (half * BETWEEN_BARS) };
  };
}

// The part of the picture a hull takes up, or null when most of it is behind the camera.
function frameOf(see, place, hull) {
  const box = { left: 1, right: -1, bottom: 1, top: -1, whole: true };
  let ahead = 0;
  for (const along of [-1, 1])
    for (const aside of [-1, 1])
      for (const above of [-1, 1]) {
        const seen = see(spotAt(place, [along * hull.long, aside * hull.wide, hull.middle + above * hull.high], 1));
        if (seen.ahead <= hull.long * 0.02) continue;
        ahead++;
        if (Math.abs(seen.across) > 1 || Math.abs(seen.up) > 1) box.whole = false;
        const across = clamp(seen.across, -1, 1),
          up = clamp(seen.up, -1, 1);
        box.left = Math.min(box.left, across);
        box.right = Math.max(box.right, across);
        box.bottom = Math.min(box.bottom, up);
        box.top = Math.max(box.top, up);
      }
  if (ahead < 3) return null;
  box.whole &&= ahead === 8;
  return box;
}

// How well the ship of a shot is seen at one moment.
function scoreSubject(shot, camera, see, place, beyond) {
  const box = frameOf(see, place, shot.hull);
  if (!box) return -4;
  const wide = (box.right - box.left) / 2,
    high = (box.top - box.bottom) / 2;
  if (shot.toward) {
    // past it at another: it takes up a third of the picture at most, and the other is seen and not tiny
    const away = Math.hypot(...camera.eye.map((value, axis) => value - [beyond.x, beyond.y, beyond.z][axis])),
      large = halfOf(shot.beyond) / (away * Math.tan((camera.lens * DEGREES) / 2) * 1.6);
    return -Math.max(0, wide * high - 0.3) * 5 - (hides(camera.eye, [beyond.x, beyond.y, beyond.z], place, shot.hull) ? 2.5 : 0) - Math.max(0, 0.18 - large) * 9;
  }
  const wanted = shot.unit.isFighter ? 0.24 : 0.5,
    off = Math.hypot((box.left + box.right) / 2, (box.bottom + box.top) / 2);
  return -Math.max(0, wanted - Math.max(wide, high)) * 4 - Math.max(0, off - 0.35) * 2 + (box.whole ? 0.3 : 0);
}

// What the other ships do to the picture: one in front is bad, the battle behind it is good.
function scoreOthers(shot, camera, see, place, step, seconds, hulls) {
  const near = Math.hypot(camera.eye[0] - place.x, camera.eye[1] - place.y, camera.eye[2] - place.z),
    parts = [0, 0.7, -0.7].map(along => spotAt(place, [along * shot.hull.long, 0, shot.hull.middle], 1));
  let score = 0;
  for (const other of hulls) {
    const at = other.at[step];
    if (outside(...camera.eye, at, other.hull) < (shot.unit.isFighter ? CRAFT_CLEAR : CLEAR + other.hull.long * CLEAR_SHARE)) return -Infinity;
    if (other.unit === shot.unit || other.in > seconds) continue;
    for (const part of parts) if (hides(camera.eye, part, at, other.hull)) score -= 1.6;
    if (other.unit === shot.beyond) continue;
    const seen = see([at.x, at.y, at.z + other.hull.middle]);
    if (seen.ahead <= 0 || Math.abs(seen.across) > 1.05 || Math.abs(seen.up) > 1.05) continue;
    const away = Math.hypot(camera.eye[0] - at.x, camera.eye[1] - at.y, camera.eye[2] - at.z),
      large = other.hull.long / Math.max(1, away);
    if (away < near && large > 0.12) score -= (0.8 + large) * (Math.abs(seen.across) < 0.45 && Math.abs(seen.up) < 0.6 ? 2 : 1);
    else if (away > near && large > 0.03) score += shot.unit.isFighter ? (large > 0.3 ? -0.5 : 0.1 + large * 0.6) : 0.04;
  }
  return score;
}

// How good a shot is; -Infinity when it cannot be used. sun is the way to the light: a dark side is hard to make out.
export function judge(shot, hulls, aspect, sun) {
  let score = 0,
    last = null;
  for (let step = 0; step < STEPS.length; step++) {
    const seconds = STEPS[step] * shot.length,
      place = placeIn(shot.unit, seconds),
      beyond = shot.beyond && placeIn(shot.beyond, seconds),
      camera = cameraAt(shot, seconds, place, beyond),
      see = pictureOf(camera, aspect);
    score += scoreOthers(shot, camera, see, place, step, seconds, hulls);
    if (score === -Infinity) return score;
    const way = camera.look.map((value, axis) => value - camera.eye[axis]),
      far = Math.hypot(...way) || 1,
      facing = way.map(value => value / far);
    if (last) {
      const turned = Math.acos(clamp(facing[0] * last[0] + facing[1] * last[1] + facing[2] * last[2], -1, 1));
      score -= Math.max(0, turned / ((STEPS[step] - STEPS[step - 1]) * shot.length) - SWING) * 10;
    }
    last = facing;
    if (seconds + 0.05 < shownIn(shot.unit)) continue;
    score += scoreSubject(shot, camera, see, place, beyond);
    if (sun) score -= Math.max(0, 0.15 + facing[0] * sun.x + facing[1] * sun.y + facing[2] * sun.z) * 1.1;
  }
  return score;
}

// Every shot some views offer of a ship, on either side of it.
export function shotsFrom(views, unit, beyond, length) {
  const hull = hullOf(unit),
    base = placeIn(unit, shownIn(unit) + 0.4),
    found = [];
  for (const [name, places] of views)
    for (const side of [1, -1])
      for (const place of places) {
        if (place.Beyond && !beyond) continue;
        const point = where => resolve(where, hull, side);
        found.push({
          name, unit, hull, length, base, size: hull.long, follows: place.Follows, lens: place.Lens,
          from: point(place.From), to: point(place.To), look: point(place.Look), lookTo: point(place.Look_To),
          toward: place.Beyond, beyond: place.Beyond ? beyond : null
        });
      }
  return found;
}

// A fighter near a ship, flying as level as there is; one just out of its jump is best.
export function craftOf(world, isWanted) {
  const ships = world.units.filter(unit => !unit.dead && !unit.isFighter && unit.hitA > 0 && !isHidden(unit));
  let best = null,
    most = -Infinity;
  for (const unit of world.units) {
    if (!unit.isFighter || unit.dead || isHidden(unit) || !(unit.player?.id >= 0) || !isWanted(unit)) continue;
    const near = Math.min(...ships.map(ship => Math.hypot(ship.x - unit.x, ship.y - unit.y, (ship.z || 0) - (unit.z || 0)) - halfOf(ship)), 9000);
    if (near < CRAFT_LEAST) continue;
    const score = (unit.hyper ? 2 : 0) - Math.abs(near - CRAFT_NEAR) / 1500 - Math.abs(unit.pitch || 0) * 2 - Math.abs(unit.roll || 0);
    if (score > most) {
      most = score;
      best = unit;
    }
  }
  return best;
}

// The best shot of one of the ships, or null when none will do. A view shown just before is liked less.
export function planShot(world, units, beyond, views, { length, aspect, sun = null, avoid = null, random = Math.random }) {
  const hulls = hullsDuring(world, length);
  for (const unit of units) {
    let best = null,
      most = WORST;
    for (const other of beyond.length ? beyond : [null])
      for (const shot of shotsFrom(views, unit, other, length)) {
        const score = judge(shot, hulls, aspect, sun) + random() * 0.7 - (shot.name === avoid ? 0.9 : 0);
        if (score > most) {
          most = score;
          best = shot;
        }
      }
    if (best) return best;
  }
  return null;
}

// A shot of many ships at once: a slow slide round their middle, from wherever most of them are seen.
export function planWide(world, units, { length, aspect, random = Math.random }) {
  const places = units.map(unit => ({ ...placeIn(unit, length), half: halfOf(unit) })),
    middle = { x: 0, y: 0, z: 0, h: 0 };
  for (const place of places) for (const axis of ['x', 'y', 'z']) middle[axis] += place[axis] / places.length;
  const reach = Math.max(...places.map(place => Math.hypot(place.x - middle.x, place.y - middle.y, place.z - middle.z) + place.half)),
    size = clamp(reach * 1.5, 1200, 9000),
    hulls = hullsDuring(world, length);
  let best = null,
    most = -Infinity;
  for (let turn = 0; turn < AROUND; turn++)
    for (const raised of RAISED)
      for (const side of [1, -1]) {
        const angle = ((turn + random() * 0.6) / AROUND) * Math.PI * 2,
          shot = {
            name: 'All', size, length, follows: false, base: middle, middle, lens: [36, 32], look: [0, 0, 0], lookTo: [0, 0, 0],
            from: [Math.cos(angle), Math.sin(angle), raised], to: [Math.cos(angle + side * SLIDE) * 0.94, Math.sin(angle + side * SLIDE) * 0.94, raised * 1.1]
          },
          score = random() * 0.4 + scoreWide(shot, units, hulls, aspect);
        if (score > most) {
          most = score;
          best = shot;
        }
      }
  return best;
}

function scoreWide(shot, units, hulls, aspect) {
  let score = 0;
  STEPS.forEach((share, step) => {
    const camera = cameraAt(shot, share * shot.length, shot.middle),
      see = pictureOf(camera, aspect);
    for (const { unit, hull, at } of hulls) {
      const place = at[step],
        large = hull.long / Math.max(1, Math.hypot(camera.eye[0] - place.x, camera.eye[1] - place.y, camera.eye[2] - place.z));
      if (outside(...camera.eye, place, hull) < CLEAR + hull.long * CLEAR_SHARE) score -= 50;
      const seen = see([place.x, place.y, place.z + hull.middle]);
      if (seen.ahead < 0 || Math.abs(seen.across) > 0.95 || Math.abs(seen.up) > 0.95) continue;
      if (units.includes(unit)) score += 0.35 * Math.min(1, large * 6);
      else if (large > 0.35) score -= 0.9;
    }
  });
  return score;
}

// Follows a ship during a shot. Its turns are followed gently, and one that has leapt or is lost stays where it was.
export class Follower {
  constructor(unit) {
    this.unit = unit;
    this.place = placeIn(unit);
    this.hasLeapt = false;
  }

  step(seconds) {
    const { unit, place } = this;
    if (unit.dead || this.hasLeapt || hasLeapt(unit)) return place;
    const now = placeIn(unit);
    if (!unit.hyper && Math.hypot(now.x - place.x, now.y - place.y) > Math.max(LEAP_LEAST, LEAP_SPEED * seconds)) {
      this.hasLeapt = true;
      return place;
    }
    const turn = Math.atan2(Math.sin(now.h - place.h), Math.cos(now.h - place.h));
    place.h += turn * (1 - Math.exp(-seconds / (unit.isFighter ? 0.9 : 0.4)));
    place.x = now.x;
    place.y = now.y;
    place.z = now.z;
    return place;
  }
}
