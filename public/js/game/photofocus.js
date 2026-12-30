// What a point of the picture shows: the nearest unit there, or the ground. For the focus of photo mode.
import { heightAt } from './terrain.js';

const FARTHEST = 60000;
const GROUND_STEPS = 400;

const isShown = unit => !unit.dead && !unit.inside && (unit.holder || unit.obj)?.visible !== false;

// The ball around a unit of a space or a land battle.
export function ballOf(unit) {
  if (unit.holder) {
    const radius = unit.inst?.radius ? unit.inst.radius * unit.holder.scale.x : unit.hitRadius || 8;
    return { x: unit.x, y: unit.y, z: (unit.z || 0) + radius * 0.6, radius };
  }
  return { x: unit.x, y: unit.y, z: unit.z || 0, radius: unit.visualRadius || 20 };
}

function unitAlong(units, from, along) {
  let nearest = FARTHEST,
    found = null;
  for (const unit of units) {
    if (!isShown(unit)) continue;
    const ball = ballOf(unit),
      x = ball.x - from.x,
      y = ball.y - from.y,
      z = ball.z - from.z,
      ahead = x * along.x + y * along.y + z * along.z;
    if (ahead <= 0 || ahead >= nearest) continue;
    if (x * x + y * y + z * z - ahead * ahead > ball.radius ** 2) continue;
    nearest = ahead;
    found = unit;
  }
  return found && { unit: found, distance: nearest };
}

function groundAlong(terrain, from, along) {
  if (!terrain) return along.z < 0 && from.z > 0 ? -from.z / along.z : null;
  for (let step = 1, last = 0; step <= GROUND_STEPS; step++) {
    const distance = 2 * step + 0.12 * step * step;
    if (from.z + along.z * distance <= heightAt(terrain, from.x + along.x * distance, from.y + along.y * distance)) return (last + distance) / 2;
    last = distance;
  }
  return null;
}

// from, along: a ray, along of length 1. terrain: null in space. Returns { unit, distance } or null.
export function focusAlong(units, terrain, from, along) {
  const unit = unitAlong(units, from, along),
    ground = groundAlong(terrain, from, along);
  if (unit && (ground === null || !terrain || unit.distance < ground + ballOf(unit.unit).radius)) return unit;
  return ground === null || ground > FARTHEST ? null : { unit: null, distance: ground };
}

// The middle of the ground the camera sees, for the shadows, and how much of it is in view.
export function groundInView(terrain, position, forward) {
  const distance = Math.min(6000, Math.max(200, groundAlong(terrain, position, forward) ?? 2000)),
    flat = Math.min(distance, 3000);
  return { x: position.x + forward.x * flat, y: position.y + forward.y * flat, dist: distance };
}
