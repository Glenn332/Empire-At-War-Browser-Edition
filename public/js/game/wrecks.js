// Wrecks in space, for mods that ask for them (<Wrecks> in <Battle_Rules>): a destroyed ship leaves its hull on the field.
// Ships steer around it and shots stop on it. It follows the ship's death animation, so a hull that sinks out of the
// fighting stops being in the way. The oldest goes when there are too many.
//
// They are part of the battle's state: world.wrecks is null without the rule. The page draws them (wreckview.js).
//
// The rules and the way a hull is measured are from Admiral's Directive by hostileninja.
import * as THREE from '../../vendor/three/build/three.module.js';
import { db } from '../gamedata.js';
import { getModelData } from '../model.js';
import { animName, getALA } from '../ala.js';
import { isTacticalSuperweapon } from './tacticalsuperweapon.js';
import { sweepBox } from './projflight.js';

const SLICES = 6;
const FLASH_SIZE = 8;
const LONGEST_BONE_CHAIN = 64;
const muzzle = new THREE.Vector3();
const tenths = value => Math.round(value * 10) / 10 || 0;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

function leavesWreck(unit, rules) {
  if (unit.isSquad || unit.squad || unit.isFighter || unit.isStation || !unit.isMobile || unit.hyper || !unit.model) return false;
  return rules.classes.includes(unit.sizeClass) && !isTacticalSuperweapon(unit.type);
}

// ---- the hull ----

const span = (corners, axis) => [
  Math.min(corners[axis], corners[axis + 3], corners[axis + 6]),
  Math.max(corners[axis], corners[axis + 3], corners[axis + 6])
];

// The hull as triangles, or its box when it has no collision mesh.
function hullTriangles(unit) {
  const mesh = unit.coll?.T;
  if (!mesh) {
    const { min, max } = unit.model.box;
    return [[min.x, min.y, min.z, max.x, max.y, max.z, max.x, min.y, min.z]];
  }
  const triangles = [];
  for (let at = 0; at < mesh.length; at += 9) triangles.push(mesh.subarray(at, at + 9));
  return triangles;
}

// The hull cut into slices from bow to stern, each as wide and tall as the hull is there: [forward, left, up, half length,
// half width, half height] from the middle of the ship. In a model the bow is at -Y and port at +X.
export function hullSlices(unit) {
  const triangles = hullTriangles(unit),
    scale = unit.scale || 1;
  let bow = Infinity,
    stern = -Infinity;
  for (const triangle of triangles) {
    const [low, high] = span(triangle, 1);
    bow = Math.min(bow, low);
    stern = Math.max(stern, high);
  }
  if (!(stern > bow)) return [];
  const length = (stern - bow) / SLICES,
    boxes = Array.from({ length: SLICES }, () => ({ x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity }));
  for (const triangle of triangles) {
    const [y0, y1] = span(triangle, 1),
      [x0, x1] = span(triangle, 0),
      [z0, z1] = span(triangle, 2),
      first = clamp(Math.floor((y0 - bow) / length + 1e-6), 0, SLICES - 1),
      last = clamp(Math.ceil((y1 - bow) / length - 1e-6) - 1, first, SLICES - 1);
    for (let slice = first; slice <= last; slice++) {
      const box = boxes[slice];
      box.x0 = Math.min(box.x0, x0);
      box.x1 = Math.max(box.x1, x1);
      box.z0 = Math.min(box.z0, z0);
      box.z1 = Math.max(box.z1, z1);
    }
  }
  const slices = [];
  boxes.forEach(({ x0, x1, z0, z1 }, slice) => {
    if (x1 < x0) return;
    const middle = -(bow + length * (slice + 0.5));
    slices.push([middle, (x0 + x1) / 2, (z0 + z1) / 2, length / 2, (x1 - x0) / 2, (z1 - z0) / 2].map(value => tenths(value * scale)));
  });
  return slices;
}

// ---- where the death animation leaves it ----

// The drawn parts of a model with their size and the moving bones they hang on.
function movingParts(data, tracks) {
  const parts = [];
  for (const mesh of data.meshes) {
    const name = mesh.name || '';
    if (/shadow|shield|^collision/i.test(name) || (mesh.hidden && !/BLAST/i.test(name))) continue;
    const weight = (mesh.subs || []).reduce((total, sub) => total + (sub.geometry?.nVerts || 0), 0);
    if (!weight) continue;
    const chain = [];
    let bone = mesh.bone;
    for (let steps = 0; bone >= 0 && steps < LONGEST_BONE_CHAIN; steps++) {
      if (tracks.has(bone)) chain.push(tracks.get(bone));
      const parent = data.bones[bone]?.parent;
      if (parent === undefined || parent === bone) break;
      bone = parent;
    }
    parts.push({ weight, chain });
  }
  return parts;
}

const shownAt = (part, frame) => part.chain.every(track => !track.vis || ((track.vis[frame >> 3] >> (frame & 7)) & 1) === 1);
const heightMoved = (part, frame) =>
  part.chain.reduce((z, track) => {
    if (!track.trans) return z;
    const at = track.transAt + 2;
    return z + (track.trans[frame * track.transStride + at] - track.trans[at]) * track.scale[2];
  }, 0);

// Many death animations end by hiding the hull, so a wreck stays at the last moment that shows at least half of it.
// `hold` is that moment in seconds, `drop` how far up or down most of the hull has moved by then.
const poses = new WeakMap();
export function deathPose(data, animation) {
  if (!data?.bones || !animation) return { drop: 0, hold: 0 };
  if (poses.has(animation)) return poses.get(animation);
  const parts = movingParts(data, new Map(animation.tracks.map(track => [track.index, track]))),
    sizeShown = frame => parts.reduce((total, part) => total + (shownAt(part, frame) ? part.weight : 0), 0),
    enough = sizeShown(0) / 2,
    last = animation.frames - 1;
  let frame = last;
  while (frame > 0 && sizeShown(frame) < enough) frame--;
  const moved = parts
    .filter(part => shownAt(part, frame))
    .map(part => ({ z: heightMoved(part, frame), weight: part.weight }))
    .sort((a, b) => a.z - b.z);
  const half = moved.reduce((total, part) => total + part.weight, 0) / 2;
  let counted = 0;
  const middle = moved.find(part => (counted += part.weight) >= half),
    pose = { drop: middle ? middle.z : 0, hold: frame >= last ? animation.duration : frame / animation.fps };
  poses.set(animation, pose);
  return pose;
}

// What is left: the ship's death clone if it has a body that stays, else its own hull, since many ships only explode.
function bodyOf(ship, clone) {
  const file = clone && clone !== ship && clone.str('Space_Model_Name');
  return file && (getALA(animName(file, 'DIE')) || !clone.bool('Remove_Upon_Death')) ? clone : ship;
}

// ---- the battle ----

// A ship was destroyed. Returns whether its wreck stays, in which case it needs no other death animation.
export function leaveWreck(world, unit, clone) {
  const rules = world.battleRules.wrecks;
  if (!leavesWreck(unit, rules) || !rules.most) return false;
  const slices = hullSlices(unit);
  if (!slices.length) return false;
  const body = bodyOf(unit.type, clone),
    own = body === unit.type,
    file = own ? '' : body.str('Space_Model_Name'),
    animation = file ? getALA(animName(file, 'DIE')) : null,
    scale = own ? unit.scale : body.num('Scale_Factor', unit.scale),
    pose = deathPose(animation && getModelData(file), animation);
  world.wrecks.push({
    id: ++world.wreckSeq,
    ship: unit.type.name,
    body: body.name,
    x: tenths(unit.x),
    y: tenths(unit.y),
    z: tenths(unit.z),
    heading: unit.heading,
    scale,
    color: unit.player?.id >= 0 ? (unit.player.color?.getHex?.() ?? null) : null,
    born: world.time,
    drop: tenths(pose.drop * scale),
    sink: pose.hold,
    slices
  });
  if (world.wrecks.length > rules.most) world.wrecks.splice(0, world.wrecks.length - rules.most);
  world.wrecksChanged = true;
  stepWrecks(world);
  return true;
}

// How far it has moved up or down by now.
export const wreckOffset = (wreck, time) => (wreck.sink > 0 ? wreck.drop * clamp((time - wreck.born) / wreck.sink, 0, 1) : 0);

// It is in the way until it has moved its own height away from where the ship was.
export function blocksRoutes(wreck, time) {
  const top = Math.max(...wreck.slices.map(slice => slice[2] + slice[5])),
    bottom = Math.min(...wreck.slices.map(slice => slice[2] - slice[5]));
  return Math.abs(wreckOffset(wreck, time)) <= top - bottom;
}

// Keeps the circles that routes go around, one for each slice of a wreck still in the way. Routes are only planned again
// when a wreck comes or goes.
export function stepWrecks(world) {
  const inTheWay = world.wrecks.filter(wreck => blocksRoutes(wreck, world.time)),
    key = inTheWay.map(wreck => wreck.id).join();
  if (key === world.wreckKey) return;
  world.wreckKey = key;
  world.wreckCircles = inTheWay.flatMap(({ x, y, heading, slices }) => {
    const cos = Math.cos(heading),
      sin = Math.sin(heading);
    return slices.map(([ahead, left, , length, width]) => ({
      x: x + ahead * cos - left * sin,
      y: y + ahead * sin + left * cos,
      r: Math.max(length, width)
    }));
  });
  world.paths.version++;
}

// ---- shots ----

const reaches = new WeakMap();
function reachOf(wreck) {
  let reach = reaches.get(wreck);
  if (reach === undefined) {
    reach = Math.max(...wreck.slices.map(([ahead, left, , length, width]) => Math.hypot(Math.abs(ahead) + length, Math.abs(left) + width)));
    reaches.set(wreck, reach);
  }
  return reach;
}

// How far along its step (0 to 1) a shot runs into a wreck, or -1. One that starts inside flies on, so a ship caught in a
// wreck can still fire.
export function wreckStrike(world, x0, y0, z0, x1, y1, z1) {
  const step = Math.abs(x1 - x0) + Math.abs(y1 - y0);
  let nearest = -1;
  for (const wreck of world.wrecks) {
    const near = reachOf(wreck) + step;
    if (Math.abs(wreck.x - x1) > near || Math.abs(wreck.y - y1) > near) continue;
    const { x, y, heading } = wreck,
      z = wreck.z + wreckOffset(wreck, world.time),
      cos = Math.cos(heading),
      sin = Math.sin(heading);
    for (const [ahead, left, up, length, width, height] of wreck.slices) {
      const at = sweepBox(x0, y0, z0, x1, y1, z1, x + ahead * cos - left * sin, y + ahead * sin + left * cos, z + up, heading, length, width, height);
      if (at > 0 && (nearest < 0 || at < nearest)) nearest = at;
    }
  }
  return nearest;
}

// Whether a wreck stands between a gun and its target.
export function wreckBlocks(world, hardpoint, target) {
  hardpoint.worldPos(muzzle);
  return wreckStrike(world, muzzle.x, muzzle.y, muzzle.z, target.x, target.y, target.z + (target.hitZ || 0)) >= 0;
}

// A wreck stopped the shot: a flash, and no damage.
export function stopShot(world, shot, x0, y0, z0, along) {
  const x = x0 + (shot.x - x0) * along,
    y = y0 + (shot.y - y0) * along,
    z = z0 + (shot.z - z0) * along;
  if ((world.showsShot ? world.showsShot(shot) : !shot.hidden) && !world.viewFogged(x, y)) world.fx.hit(x, y, z, FLASH_SIZE, shot.fx?.hit || shot.end);
  shot.hitDone = true;
}

// ---- saved battles ----

export const savedWrecks = world => (world.wrecks?.length ? { last: world.wreckSeq, list: structuredClone(world.wrecks) } : undefined);

export function restoreWrecks(world, saved) {
  if (!world.wrecks || !saved?.list) return;
  world.wrecks = saved.list.filter(wreck => db.type(wreck.body));
  world.wreckSeq = saved.last;
  world.wrecksChanged = true;
  stepWrecks(world);
}
