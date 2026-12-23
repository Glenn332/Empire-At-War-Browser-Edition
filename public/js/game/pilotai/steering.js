// Where a craft steers, once it has decided: eased from one decision to the next, clear of hulls, scenery, arriving ships
// and its neighbours, and how fast it asks to go.
import { between, clamp, detUnitRand, wrapAngle } from './geometry.js';
import { HULL_MARGIN, OBS_CELL, SEP_CELL, bigShipObstacles, craftCells } from './awareness.js';

// Boost: AI craft fly at their ship's top speed at most, faster only on a boost like the player's (visible trail).
const BOOST_SPEED = 1.3,
  BOOST_TIME = 1.6,
  BOOST_COOLDOWN = 6.5;
// Asking for more than top speed: a boost when one is ready.
export const FLAT_OUT = 1.45;

// Craft u's order `o`, clear of hulls (but a ship it is on a run at, `strike`) and with `apart` of its neighbours, eased
// from its last one.
export function settle(B, u, fg, o, dt, rate, apart, strike = null) {
  avoidHulls(B, u, o, strike);
  if (apart) keepApart(B, u, o);
  return ease(B, fg, u, o, dt, rate);
}

// Smooths AI steering waypoints so fighters fly graceful, predictable arcs instead of janky tick-to-tick snaps.
function ease(B, fg, u, dir, dt, rate) {
  // A new state starts from its own goal, not from wherever the last smoothed state was steering (possibly long ago).
  if (fg.smoothFor !== fg.state) {
    fg.smoothFor = fg.state;
    fg.smoothGx = null;
  }
  if (!Number.isFinite(dir.gx) || !Number.isFinite(dir.gy)) {
    dir.gx = u.x + Math.cos(u.heading) * 300;
    dir.gy = u.y + Math.sin(u.heading) * 300;
  }
  if (!Number.isFinite(dir.gz)) dir.gz = u.z;
  const k = Math.min(1, 1 - Math.exp(-rate * dt));
  if (fg.smoothGx === null || !Number.isFinite(fg.smoothGx) || !Number.isFinite(fg.smoothGy) || !Number.isFinite(fg.smoothGz)) {
    fg.smoothGx = dir.gx;
    fg.smoothGy = dir.gy;
    fg.smoothGz = dir.gz;
  } else {
    fg.smoothGx += (dir.gx - fg.smoothGx) * k;
    fg.smoothGy += (dir.gy - fg.smoothGy) * k;
    fg.smoothGz += (dir.gz - fg.smoothGz) * k;
  }
  dir.gx = fg.smoothGx;
  dir.gy = fg.smoothGy;
  dir.gz = clamp(fg.smoothGz, B.zMin, B.zMax);
  return dir;
}

// Look-ahead along a craft's path against scenery props' solid meshes (docks, stations, asteroids) so craft steer off
// solid struts while flying cleanly through open hollow bays. Runs after directive smoothing so formation wingmen,
// intercepting craft, and high-speed cruisers all react immediately without smoothing lag.
const DOCK_LOOKAHEAD = 420,
  DOCK_WING_OFF = 24,
  DOCK_HOLD_SECS = 0.35;
// The rays asked for (host.solidAhead): from the craft along its nose (v), the same from each wing (r off its middle, and
// `wing` of the length), and with `goal` one toward where it is going (g). `reach` is how far they go. The way the solid
// faces comes back in n.
const _probe = {
  x: 0,
  y: 0,
  z: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  rx: 0,
  ry: 0,
  wing: 0.85,
  goal: false,
  gx: 0,
  gy: 0,
  gz: 0,
  reach: 0,
  nx: 0,
  ny: 0,
  nz: 0
};

export function avoidScenery(B, u, fg, dir) {
  if (!B.solids) return;
  const ux = u.x,
    uy = u.y,
    uz = u.z;
  const hx = Math.cos(u.heading),
    hy = Math.sin(u.heading),
    cp = Math.cos(u.pitch),
    sp = Math.sin(u.pitch);
  const look = Math.max(DOCK_LOOKAHEAD, u.speed * 1.65);
  const gx = dir.gx - ux,
    gy = dir.gy - uy,
    gz = dir.gz - uz,
    gl = Math.hypot(gx, gy, gz);
  const P = _probe;
  P.x = ux;
  P.y = uy;
  P.z = uz;
  P.vx = hx * cp * look;
  P.vy = hy * cp * look;
  P.vz = sp * look;
  P.rx = -hy * DOCK_WING_OFF;
  P.ry = hx * DOCK_WING_OFF;
  P.goal = gl > 1;
  P.gx = P.goal ? (gx / gl) * look * 0.85 : 0;
  P.gy = P.goal ? (gy / gl) * look * 0.85 : 0;
  P.gz = P.goal ? (gz / gl) * look * 0.85 : 0;
  P.reach = look;
  const hit = B.host.solidAhead(u, P);

  if (hit <= 1) {
    const nx = P.nx,
      ny = P.ny,
      nz = P.nz;
    const holding = fg.strutUntil > B.time;
    const horiz = Math.hypot(nx, ny);
    let sx, sy, sz;
    if (horiz < 0.25) {
      const zDir = holding && fg.strutZDir ? fg.strutZDir : nz >= 0 ? 1 : -1;
      fg.strutZDir = zDir;
      sx = hx;
      sy = hy;
      sz = zDir;
    } else {
      const hnx = nx / horiz,
        hny = ny / horiz;
      const cross = hx * hny - hy * hnx;
      const keepSide = holding && fg.strutSide && cross * fg.strutSide >= -0.75;
      const side = keepSide ? fg.strutSide : cross >= 0 ? 1 : -1;
      fg.strutSide = side;
      // Turn consistently 90° to the locked side of current heading (never crossing 180° when adjacent strut faces differ).
      sx = -hy * side;
      sy = hx * side;
      sz = nz * 0.5;
    }
    const push = clamp(1.35 - hit, 0.5, 1.35) * look;
    dir.gx = ux + sx * push;
    dir.gy = uy + sy * push;
    dir.gz = clamp(uz + sz * push, B.zMin, B.zMax);
    dir.cruise = false;
    dir.follow = false;
    dir.loopAllowed = false;
    dir.turnFactor = Math.max(dir.turnFactor, 1.0);
    fg.smoothGx = null;
    fg.strutUntil = B.time + DOCK_HOLD_SECS;
    fg.strutSx = sx;
    fg.strutSy = sy;
    fg.strutSz = sz;
    return;
  }

  if (fg.strutUntil > B.time) {
    const push = look * 0.75;
    dir.gx = ux + fg.strutSx * push;
    dir.gy = uy + fg.strutSy * push;
    dir.gz = clamp(uz + fg.strutSz * push, B.zMin, B.zMax);
    dir.cruise = false;
    dir.follow = false;
    dir.loopAllowed = false;
    dir.turnFactor = Math.max(dir.turnFactor, 0.9);
    fg.smoothGx = null;
  } else {
    fg.strutSide = 0;
    fg.strutZDir = 0;
  }
}

// Smoothly steers a fighter's goal around nearby capital ships / stations (tangential hull-skim, never radial bounce.)
// When `strikeTarget` is set (an attacking bomber still on its torpedo run), hold the run against `strikeTarget`
// until real hull collision distance (BOMBER_COLL_MARGIN) while avoiding all other ships normally.
const BOMBER_COLL_MARGIN = 35;

export function avoidHulls(B, u, dir, strikeTarget = null) {
  const obsList = bigShipObstacles(B);
  if (!obsList.length) return dir;
  const hx = Math.cos(u.heading),
    hy = Math.sin(u.heading),
    ux = u.x,
    uy = u.y,
    uz = u.z,
    at = B.lists.box,
    here = B.lists.cells.get(Math.floor(ux / OBS_CELL) * 65536 + Math.floor(uy / OBS_CELL));
  if (!here) return dir;
  for (let n = 0; n < here.length; n++) {
    const i = here[n],
      b = at[i * 4 + 3],
      ex = ux - at[i * 4],
      ey = uy - at[i * 4 + 1],
      ez = uz - at[i * 4 + 2];
    if (ex > b || ex < -b || ey > b || ey < -b || ez > b || ez < -b) continue;
    const obs = obsList[i];
    if (obs === u) continue;
    const isStrikeTgt = strikeTarget && obs === strikeTarget;
    const safeR = obs.hitRadius + (isStrikeTgt ? BOMBER_COLL_MARGIN : 65);
    const dx = u.x - obs.x;
    const dy = u.y - obs.y;
    const dz = u.z - obs.z;
    // (most are too far off along one axis alone, which is cheaper to see than how far off they are)
    const near = isStrikeTgt ? safeR : safeR * 1.4,
      box = B.starfighter ? Math.max(near, obs.hitA + (isStrikeTgt ? BOMBER_COLL_MARGIN : HULL_MARGIN)) : near;
    if (dx > box || dx < -box || dy > box || dy < -box || dz > box || dz < -box) continue;
    if (B.starfighter && avoidHullBox(B, u, obs, dir, dx, dy, dz - obs.hitZ, isStrikeTgt ? BOMBER_COLL_MARGIN : HULL_MARGIN)) break;
    if (dx > near || dx < -near || dy > near || dy < -near || dz > near || dz < -near) continue;
    const d = Math.hypot(dx, dy, dz);
    if (d > near || d < 1e-3) continue;
    const gx = dir.gx - u.x,
      gy = dir.gy - u.y;
    const toward = -(gx * dx + gy * dy);
    if (toward > 0 || d < safeR) {
      const push = clamp((safeR * 1.45 - d) / safeR, 0.15, 1.35);
      const nx = dx / d,
        ny = dy / d,
        nz = dz / d;
      // Tangential skim around the hull along current velocity side + gentle dorsal/ventral clearance
      const crossZ = hx * ny - hy * nx;
      const side = crossZ >= 0 ? 1 : -1;
      const tx = -ny * side,
        ty = nx * side;
      dir.gx += (tx * 0.8 + nx * 0.45) * safeR * push;
      dir.gy += (ty * 0.8 + ny * 0.45) * safeR * push;
      dir.gz = clamp(dir.gz + (nz >= 0 ? 55 : -55) * Math.min(1, push), B.zMin, B.zMax);
      break;
    }
  }
  return dir;
}

// By the Starfighter rules a craft within `margin` of a ship's hull box (its half length, beam and height) steers out of it
// by the nearest face, and along it the way it is already turning, as it does round the sphere. Returns whether it was
// that near.
function avoidHullBox(B, u, obs, dir, dx, dy, dz, margin) {
  const long = obs.hitA,
    wide = obs.hitB,
    high = obs.hitC;
  if (!(long > obs.hitRadius && wide > 0 && high > 0)) return false;
  const c = Math.cos(obs.heading),
    s = Math.sin(obs.heading),
    lx = dx * c + dy * s,
    ly = -dx * s + dy * c,
    bx = long + margin,
    by = wide + margin,
    bz = high + margin;
  if (Math.abs(lx) >= bx || Math.abs(ly) >= by || Math.abs(dz) >= bz) return false;
  // out by the face it is nearest (in the plane, by the side or an end; over or under when that is nearer)
  const px = bx - Math.abs(lx),
    py = by - Math.abs(ly),
    pz = bz - Math.abs(dz);
  let nx = 0,
    ny = 0,
    nz = 0,
    push;
  // (over or under only where the altitude limits leave room)
  const up = dz >= 0 ? 1 : -1,
    room = Math.abs(obs.z + obs.hitZ + up * bz) < B.zMax;
  if (room && pz < px && pz < py) {
    nz = up;
    push = pz / bz;
  } else if (px < py) {
    nx = lx >= 0 ? c : -c;
    ny = lx >= 0 ? s : -s;
    push = px / bx;
  } else {
    nx = ly >= 0 ? -s : s;
    ny = ly >= 0 ? c : -c;
    push = py / by;
  }
  const reach = Math.max(by, HULL_MARGIN * 4),
    k = clamp(0.4 + push * 2, 0.4, 1.35),
    hx = Math.cos(u.heading),
    hy = Math.sin(u.heading);
  if (nz) {
    dir.gz = clamp(u.z + nz * reach * k, B.zMin, B.zMax);
    return true;
  }
  // along the face the way the craft is heading, and out of it
  const along = hx * -ny + hy * nx >= 0 ? 1 : -1,
    tx = -ny * along,
    ty = nx * along;
  dir.gx = u.x + (tx * 0.8 + nx * 0.9) * reach * k;
  dir.gy = u.y + (ty * 0.8 + ny * 0.9) * reach * k;
  return true;
}

// Takes a craft straight out of the space an arriving ship is about to fill, whatever else it was doing.
const ARRIVAL_MARGIN = 130;
export function clearArrivals(B, u, dir, top) {
  for (const o of B.ships) {
    if (!o.arriving || o.dead) continue;
    const long = Math.max(o.hitA, o.hitRadius) + ARRIVAL_MARGIN,
      wide = (o.hitB || o.hitRadius * 0.5) + ARRIVAL_MARGIN,
      high = (o.hitC || o.hitRadius * 0.4) + ARRIVAL_MARGIN,
      dx = u.x - o.arriveX,
      dy = u.y - o.arriveY,
      dz = u.z - o.z - o.hitZ,
      c = Math.cos(o.arriveH),
      s = Math.sin(o.arriveH),
      side = dy * c - dx * s;
    if (Math.abs(dx * c + dy * s) > long || Math.abs(side) > wide || Math.abs(dz) > high) continue;
    // out by the side, or over or under it when that is nearer and inside the altitude limits
    const out = side >= 0 ? 1 : -1,
      up = dz >= 0 ? 1 : -1,
      over = high - Math.abs(dz) < (wide - Math.abs(side)) * 0.5 && Math.abs(o.z + up * high) < B.zMax;
    dir.gx = u.x + (over ? Math.cos(u.heading) * 250 : -s * out * 600);
    dir.gy = u.y + (over ? Math.sin(u.heading) * 250 : c * out * 600);
    dir.gz = clamp(u.z + up * (over ? 500 : 60), B.zMin, B.zMax);
    dir.want = top * FLAT_OUT;
    dir.turnFactor = Math.max(dir.turnFactor, 0.9);
    dir.loopAllowed = false;
    return;
  }
}

// Short-range 3D Boids micro-separation so furballs stay clean and legible without clipping through hulls.
const _near = [];
const inOrder = (a, b) => a.listed - b.listed;
function keepApart(B, u, dir) {
  const sepR = 58;
  const sepR2 = sepR * sepR;
  let sx = 0,
    sy = 0,
    sz = 0,
    hits = 0;
  // The four nearest in the order of the battle's squads, from the craft filed near this one.
  const near = _near;
  near.length = 0;
  const cells = craftCells(B),
    ix = Math.floor(u.x / SEP_CELL),
    iy = Math.floor(u.y / SEP_CELL);
  for (let x = ix - 1; x <= ix + 1; x++)
    for (let y = iy - 1; y <= iy + 1; y++) {
      const list = cells.get(x * 65536 + y);
      if (!list) continue;
      for (const o of list) {
        if (o === u || o.dead) continue;
        const dx = u.x - o.x,
          dy = u.y - o.y,
          dz = u.z - o.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < sepR2 && d2 >= 1e-3) near.push(o);
      }
    }
  if (near.length > 1) near.sort(inOrder);
  for (const o of near) {
    const dx = u.x - o.x,
      dy = u.y - o.y,
      dz = u.z - o.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const w = (sepR - d) / sepR;
    sx += (dx / d) * w;
    sy += (dy / d) * w;
    sz += (dz / d) * w;
    if (++hits >= 4) break;
  }
  if (hits > 0) {
    dir.gx += sx * 85;
    dir.gy += sy * 85;
    dir.gz = clamp(dir.gz + sz * 55, B.zMin, B.zMax);
  }
  return dir;
}

const HUMAN_SHOT_MEMORY = 1; // seconds after a hit that it counts as under fire

// Chased by a pilot (fg.chaser), the speed that keeps it its difficulty's chaseGap in front of them: theirs at that gap,
// slower while they are further back, faster as they come up on it. It looks CHASE_AHEAD seconds on, so it speeds up before
// a fast pilot is past it. It goes over its own top speed only as anyone may, by cruising (so not when it has just been hit),
// and slowest at chaseSlow of the slower craft's top speed: it flies on, whatever the pilot does.
const CHASE_GAIN = 0.45, // speed for each unit of the gap that is wrong
  CHASE_AHEAD = 0.8;

function chaseSpeed(u, by, skill, top) {
  const gap = between(u, by) - CHASE_AHEAD * (by.speed - u.speed);
  return Math.max(by.speed + (skill.chaseGap - gap) * CHASE_GAIN, Math.min(top, by.maxSpeed * by.pace) * skill.chaseSlow);
}

// Speed and boost: no craft flies faster than its ship's top speed except on a boost, which lasts BOOST_TIME, needs
// BOOST_COOLDOWN to come back (both scaled by its class's afterburner, as a pilot's are), and shows as the glow. A craft
// that wants more than top speed (closing on a target, escaping, surging out of a break) boosts if it is ready, as often as
// its difficulty's boostUse allows. By the Starfighter rules a boost is a player's: it brings the craft quickly up to its
// top speed and no further (the host's flight model gives it the quicker pick-up), so a craft well below its top speed that
// wants it boosts too; only cruising goes faster (and a boost in a cruise, up to the cruising speed: host.cruise).
export function governSpeed(B, u, fg, skill, dir, top, dt, foe = null) {
  fg.boostLeft = Math.max(0, (fg.boostLeft || 0) - dt);
  fg.boostCd = Math.max(0, (fg.boostCd || 0) - dt);
  const short = B.starfighter && dir && dir.want >= top * 0.98 && u.speed < top * 0.8;
  if (
    dir &&
    (dir.want > top * 1.02 || short) &&
    fg.boostLeft <= 0 &&
    fg.boostCd <= 0 &&
    detUnitRand(u, Math.floor(B.time), 31) < skill.boostUse
  ) {
    const tank = u.tank;
    fg.boostLeft = BOOST_TIME * tank;
    fg.boostCd = fg.boostLeft + (BOOST_COOLDOWN * tank) / B.boostRegen;
  }
  const boosting = fg.boostLeft > 0;
  u.boostBlend += ((boosting ? 1 : 0) - u.boostBlend) * Math.min(1, dt * (boosting ? 2.5 : 1.2));
  const asked = dir ? dir.want : 0;
  if (dir) dir.want = Math.min(dir.want, top * (boosting && !B.starfighter ? BOOST_SPEED : 1));
  // On a long flight it cruises as a pilot does.
  if (dir && B.starfighter) {
    const chase = fg.chaser ? chaseSpeed(u, fg.chaser, skill, top) : 0,
      load = Math.min(1, Math.abs(wrapAngle(Math.atan2(dir.gy - u.y, dir.gx - u.x) - u.heading)) / 1.15),
      cruising = B.host.cruise(u, dt, top, dir.cruise || chase > top, load, boosting, !!dir.fireAt);
    u.cruising = cruising > 0;
    // (a leader a little slower than it could, so the craft forming up on it can catch up)
    if (cruising) dir.want = Math.max(dir.want, dir.follow ? Math.min(cruising, asked) : cruising * 0.94);
    // Dealing with a human pilot, it flies no faster than its difficulty's humanPace, or humanPaceHit just after a hit
    // (its skill row), so a pilot at full throttle closes. A missile dodge is as fast as it likes.
    // It turns at its difficulty's humanTurn share as well (turnScale, which the host's flight model applies).
    // (and gains speed at its humanAccel share; and on Easy and Medium never flies faster than humanPilotPace of the
    // pilot's own craft's top speed, so a fast craft's runs stay within the pilot's reach)
    fg.turnScale = skill.vsHuman ? (skill.humanTurn ?? 1) : 1;
    fg.accelScale = skill.vsHuman ? (skill.humanAccel ?? 1) : 1;
    if (skill.vsHuman && !(fg.evadeTimer > 0 && fg.evadeMode === 'missile')) {
      dir.want = Math.min(dir.want, top * (B.time - u.hitAt > HUMAN_SHOT_MEMORY ? skill.humanPace : skill.humanPaceHit));
      if (foe && skill.humanPilotPace && foe.maxSpeed > 0) dir.want = Math.min(dir.want, foe.maxSpeed * foe.pace * skill.humanPilotPace);
      // (a brake turn slows as it means to)
      if (fg.chaser && !(fg.evadeTimer > 0 && fg.evadeMode === 'brake_trap'))
        dir.want += (Math.min(chase, Math.max(top, cruising)) - dir.want) * skill.chaseMatch;
    }
  }
  return dir;
}
