// Crashing in the Starfighter modes: a craft that flies into a rock, a ship or a station is hurt by how fast it hits
// it, measured against its own cruising speed. A brush does nothing; flown straight in at its cruising speed, it is
// destroyed, however healthy (on Hardcore already at HARDCORE.crashKill of that: sfhardcore.js). After a crash it cannot be hurt by another for a moment, long enough to break away
// (shots still hurt). The pilot who had just hit it, chased it into it or led it into it gets the kill.
import { db } from '../gamedata.js';
import { coverClose, coverHit } from './sfordnance.js';
import { cruiseSpeed } from './sfcruise.js';
import { sfCraftFlight } from './sfdefs.js';
import { HARDCORE, hardcoreOn } from './sfhardcore.js';
import { landStep } from './sflandhit.js';
import { slipSolid } from './sfslip.js';

// Speed is the speed into the surface, not along it: `from` is the least that hurts, taking `least` of the craft's
// full hull and shields, rising evenly to all of them at its deadly speed (deadlySpeed). `safe` is how long the craft
// then has.
export const CRASH = { from: 45, least: 0.06, safe: 1.75 };
// Who gets the kill: the enemy starfighter that hit the craft last, this lately (seconds), else the nearest this close
// that was chasing it, or that it was chasing (so leading an enemy through rocks can be a kill).
const HIT_WITHIN = 8,
  CHASE_WITHIN = 1200;
// How nearly a craft's nose must point at another to be chasing it (cosines): a chaser's, and the crashed craft's own,
// looser as it may have just swerved.
const CHASING = 0.85,
  CHASED = 0.7;

// How nearly starfighter `a`'s nose points at `b`, `d` away (the cosine).
function noseOn(a, b, d) {
  const c = Math.cos(a.pitch || 0);
  return ((b.x - a.x) * Math.cos(a.heading) * c + (b.y - a.y) * Math.sin(a.heading) * c + ((b.z || 0) - (a.z || 0)) * Math.sin(a.pitch || 0)) / d;
}

// The speed into a surface that destroys `u`: its cruising speed (sfcruise.js), or twice its top speed for a craft that
// never cruises.
export function deadlySpeed(u) {
  const top = (u.maxSpeed || 0) * sfCraftFlight(u.type).pace;
  return Math.max(CRASH.from * 2, cruiseSpeed(u, top) || top * 2);
}

// The share of a craft's full hull and shields a crash at this speed takes, `deadly` being its deadly speed.
export function crashShare(speed, deadly) {
  if (!(speed >= CRASH.from)) return 0;
  return Math.min(1, CRASH.least + ((1 - CRASH.least) * (speed - CRASH.from)) / (deadly - CRASH.from));
}

// The share a crash at `speed` takes in `world`, `deadly` being the craft's deadly speed: on Hardcore all of it from
// HARDCORE.crashKill of that speed on.
export const crashTakes = (world, speed, deadly) => (hardcoreOn(world) && speed >= deadly * HARDCORE.crashKill ? 1 : crashShare(speed, deadly));

// Who forced `u` to crash, if anyone.
export function crashedBy(world, u) {
  let best = null,
    at = world.time - HIT_WITHIN;
  for (const [from, hit] of u.hurtBy || [])
    if (from && !from.dead && from.isFighter && from.player && from.player.team !== u.player.team && hit.at >= at) {
      best = from;
      at = hit.at;
    }
  if (best) return best;
  let near = CHASE_WITHIN;
  for (const o of world.units) {
    if (o.dead || !o.isFighter || o.hyper || !o.player || o.player.id < 0 || o.player.team === u.player.team) continue;
    const d = Math.hypot(u.x - o.x, u.y - o.y, (u.z || 0) - (o.z || 0));
    if (d >= near || d < 1) continue;
    // (two craft head-on are not chasing each other)
    const its = noseOn(o, u, d),
      own = noseOn(u, o, d);
    if (!(its > CHASING && own < 0) && !(own > CHASED && its < 0)) continue;
    near = d;
    best = o;
  }
  return best;
}

// Pilot's craft `u` has flown into something at `speed`. Their own page says so (sfnet.js), and the host decides what
// it does: `slack` is how much sooner than `safe` it takes another, as news of crashes does not come evenly.
// Returns whether it hurt.
export function crash(world, u, speed, slack = 0) {
  const share = crashTakes(world, speed, deadlySpeed(u)),
    st = u.fstate;
  // (sfInvincible: Flight Academy's pilots, who come away from a crash unhurt)
  if (!share || !st || u.dead || u.hyper || u.invulnerable || u.sfInvincible || u.limbo || world.time < (st.crashSafeUntil || 0) - slack) return false;
  if ((u.spawnProtectUntil || 0) > world.time) return false;
  st.crashSafeUntil = world.time + CRASH.safe;
  if (world.netCopy) {
    world.onCrash?.(u, speed);
    return true;
  }
  const by = crashedBy(world, u),
    full = u.maxHealth + (u.maxShield || 0),
    dmg = full * share,
    onShield = Math.min(u.shield || 0, dmg);
  if (onShield > 0) {
    u.shield -= onShield;
    if (u.shield <= 0) u.shieldDownTimer = db.constants.num('Depleted_Shield_Disable_Time', 5);
  }
  u.health -= dmg - onShield;
  u.lastHitTime = world.time;
  // (dead ahead, where what they hit is)
  world.pilotNote(u, 'sbfDamaged', {
    x: u.x + Math.cos(u.heading) * 50,
    y: u.y + Math.sin(u.heading) * 50,
    z: u.z || 0,
    shield: onShield > 0,
    dmg: Math.max(1, Math.round(dmg))
  });
  if (u.health <= 0) {
    u.health = 0;
    u.hitFrom = by;
    world.kill(u, by ? by.player : null);
  }
  return true;
}

// An AI starfighter flies into ships, stations and rocks as a pilot's craft does (sfflight.js): its path this
// step, out to its nose, is traced against the hull of what is near it (meshStepNormal; the ships, stations and rocks of
// its cell, then the map's other rocks: coverHit). Where it meets one it stops just off the surface, turned along it,
// slowed as a pilot is (a glancing brush hardly at all), and hurt by crash() as a pilot is.
const _n = { x: 0, y: 0, z: 1 },
  _best = { x: 0, y: 0, z: 1 };
const NOSE_MOST = 7.2;
const hullReach = o => Math.max(o.hitRadius || 0, o.collR || 0, o.visualRadius || 0, o.hitA || 0, o.hitB || 0);
function nearHull(list, u, room) {
  for (let i = 0; i < list.length; i++) {
    const o = list[i],
      r = hullReach(o) + room;
    if ((o.x - u.x) ** 2 + (o.y - u.y) ** 2 + ((o.z || 0) - (u.z || 0)) ** 2 <= r * r) return true;
  }
  return false;
}
export function crashAI(world, u) {
  if (world.netCopy || u.l1x === undefined || u.dead || u.hyper) return;
  // (over a land map the ground, and all that stands on it, comes first)
  if (world.sfLand && landStep(world, u)) return;
  const x0 = u.l1x,
    y0 = u.l1y,
    z0 = u.l1z || 0,
    near = world.obstaclesNear(u.x, u.y);
  // (most craft are near nothing this step, which their place alone shows: how far they came, and their nose each way)
  const room = Math.hypot(u.x - x0, u.y - y0, (u.z || 0) - z0) + NOSE_MOST * 2 + 1;
  if (room < 400 && !nearHull(near, u, room) && !coverClose(world, u.x, u.y, u.z || 0, room)) return;
  const cp = Math.cos(u.pitch || 0),
    fx = Math.cos(u.heading) * cp,
    fy = Math.sin(u.heading) * cp,
    fz = Math.sin(u.pitch || 0),
    b = u.model?.box,
    // (as far ahead of its middle as the pilot's nose probe: sfflight.js noseFwd)
    nose = b ? Math.max(3.2, Math.min(NOSE_MOST, (b.max.y - b.min.y) * 0.5 * (u.scale || 1) * 0.54)) : 5,
    x1 = u.x + fx * nose,
    y1 = u.y + fy * nose,
    z1 = (u.z || 0) + fz * nose,
    step = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  if (step < 1e-3) return;
  let best = -1;
  for (const o of near) {
    // (how far off it is first: most are not near enough)
    const r = hullReach(o) + step;
    if ((o.x - x1) ** 2 + (o.y - y1) ** 2 + ((o.z || 0) - z1) ** 2 > r * r) continue;
    if (o.dead || (o.hyper && !slipSolid(o)) || o.isFighter || !(o.rawModel || o.coll || o.hpShapeColl || o.hpColl)) continue;
    if (o.type && (o.type.bool('Is_Nebula') || o.type.bool('Is_Ion_Storm'))) continue;
    const t = world.meshStepNormal(o, x0, y0, z0, x1, y1, z1, _n);
    if (t >= 0 && (best < 0 || t < best)) {
      best = t;
      Object.assign(_best, _n);
    }
  }
  const rock = coverHit(world, x0, y0, z0, x1, y1, z1, _n);
  if (rock >= 0 && (best < 0 || rock < best)) {
    best = rock;
    Object.assign(_best, _n);
  }
  if (best < 0) return;
  const { x: nx, y: ny, z: nz } = _best,
    into = Math.max(0, Math.min(1, -(fx * nx + fy * ny + fz * nz))),
    speed = u.speed || 0;
  // (just off the surface, its middle back from the nose)
  u.x = x0 + (x1 - x0) * best - fx * nose + nx * 1.6;
  u.y = y0 + (y1 - y0) * best - fy * nose + ny * 1.6;
  u.z = z0 + (z1 - z0) * best - fz * nose + nz * 1.6;
  // (turned along the surface)
  const inward = Math.min(0, fx * nx + fy * ny + fz * nz),
    gx = fx - nx * inward + nx * 0.25,
    gy = fy - ny * inward + ny * 0.25,
    gz = fz - nz * inward + nz * 0.25,
    gl = Math.hypot(gx, gy, gz);
  if (gl > 1e-4) {
    u.heading = Math.atan2(gy, gx);
    u.pitch = Math.asin(Math.max(-1, Math.min(1, gz / gl)));
  }
  u.speed = into < 0.35 ? speed * (0.98 - into * 0.14) : Math.max(24, Math.min(speed, (u.maxSpeed || speed) * (0.45 - into * 0.24)));
  // (counted for the battle checks: tools/sf-battles)
  if (crash(world, u, speed * into)) world.aiCrashes = (world.aiCrashes || 0) + 1;
}
