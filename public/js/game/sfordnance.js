// Torpedoes and missiles in the Starfighter modes. They fly the same in every game, whatever its XML says, and for
// every pilot, AI or human. What is fired is the game's own: only how it flies is ours.
//
//   missiles   fast, and straight from a starfighter. (A fleet ship's home on starfighters, as a torpedo does.)
//   torpedoes  slower than a missile, but faster than any starfighter on full boost. They home, in one of two ways:
//     on a starfighter  (seek) it leads its target but turns wide, and is slow to see the target change course and
//                       slower to see it change speed. A hard turn, a jink or a burst of speed made at the right
//                       moment throws it off. It gives up for good once the target is out of its view, flies on
//                       straight, and never picks another.
//     on a ship         (chase) it turns tightly, never loses its target and has the range to catch any corvette. It
//                       goes for another of the ship's hardpoints when its own is lost, and then for the hull.
//
// All of them burst on rocks and on ships of either side, so both are cover. A rock takes no harm.

import { db } from '../gamedata.js';

const RAD = Math.PI / 180;

export const TORPEDO_SPEED = 380;
export const MISSILE_SPEED = 550;
// How fast a missile that homes on a starfighter flies.
export const SEEKER_SPEED = 460;
// On a starfighter: how fast a torpedo turns (a faster shot turns less, in as wide a circle for its speed), half the
// angle it can see, how long it takes to see a new course and a new speed, and how far ahead it aims (seconds).
export const SEEK = { turn: 38 * RAD, cone: Math.cos(60 * RAD), course: 0.8, speed: 3, lead: 2 };
// A starfighter's missile is fired straight, and fast, but tracks what comes into a very small cone ahead of it (half
// of it `cone`, a cosine), turning at most `turn` a second; it then steers at it while it stays in the cone, and
// loses it once it leaves. A torpedo is slower and sees far wider (SEEK). To stay cheap a missile looks at one craft
// or ship at a time: the one it was fired at, if it was, then whatever it finds ahead of it (within `scan`), looking
// again only every `every` seconds while it has nothing (sim.js trackStep).
export const TRACK = { cone: Math.cos(6 * RAD), turn: 24 * RAD, scan: 1400, every: 0.3 };
// How near it must pass to go off: this share of the sphere a bolt has to touch, so it is seen to hit, and at least
// this much.
export const SEEK_FUSE = 0.62,
  SEEK_FUSE_MIN = 10;
// On a ship. `fuse` is how near it must come to what it is steering for.
export const CHASE = { turn: 140 * RAD, reach: 4200, fuse: 12 };
// A starfighter's torpedo at another is fired from at least this far, so there is time to see it and break.
export const TORPEDO_MIN_RANGE = 420;

// How fast a starfighter's guns fire (a projectile's Max_Speed) in these modes. The base game's fire at up to FASTEST.
// A mod's can be several times that, too fast to see or to dodge: those fire as fast as the base game's (LASER, ION
// for ion cannons), so shots are led the same in every game, and are drawn bigger (MOD_BOLT, boltSize). Whatever aims a
// gun (sim.js, sfdogfightai.js) leads by this too.
const FASTEST = 25,
  LASER = 11,
  ION = 25,
  MOD_BOLT = 1.6;
const modGun = (u, proj) =>
  proj.num('Max_Speed', 20) > FASTEST && !!u?.isFighter && !!u.world?.starfighterMode && !/MISSILE|TORPEDO|ROCKET|BOMB/i.test(proj.str('Projectile_Category'));
export function gunSpeed(u, proj) {
  if (!modGun(u, proj)) return proj.num('Max_Speed', 20);
  return /(^|_)ION(_|$)/i.test(proj.name || '') ? ION : LASER;
}
// A fleet ship's missiles and torpedoes are drawn this much of their size (at a fleet ship's scale they would dwarf a
// starfighter), and fly this much faster at ships, up to a starfighter's missile.
const SHIP_ORDNANCE = 0.7,
  SHIP_ORDNANCE_SPEED = 1.5;
const ordnance = proj => /MISSILE|TORPEDO|ROCKET|BOMB/i.test(proj.str('Projectile_Category'));
// How much bigger than it would be drawn a shot is: a mod starfighter's bolt bigger, a fleet ship's missile smaller.
export function boltSize(u, proj) {
  if (!proj || !u?.world?.starfighterMode) return 1;
  if (modGun(u, proj)) return MOD_BOLT;
  return !u.isFighter && ordnance(proj) ? SHIP_ORDNANCE : 1;
}

// A missile's damage to a fighter, before the game's armour table (a torpedo's is torpFighterDamage, sfdifficulty.js).
export const MISSILE_FIGHTER_DAMAGE = 42;

// The missile or torpedo a craft fires when none of its own hardpoints has one: a stock one of the game's. `own` is
// whatever ordnance it does have, of the other kind. (The last names are Remake's, which has none of the base game's.)
const STOCK = {
  missile: ['Proj_Ship_Concussion_Missile', 'Proj_Ship_Concussion_Missile_Bossk', 'Proj_Ship_Proton_Torpedo_Light'],
  torpedo: ['Proj_Ship_Proton_Torpedo_Light', 'Proj_Ship_Proton_Torpedo']
};
const REMAKE = { missile: 'Proj_Missile_Concussion_SF', torpedo: 'Proj_Proton_Torpedo' };
export function stockOrdnance(kind, own) {
  for (const n of STOCK[kind]) if (db.type(n)) return db.type(n);
  return own || db.type(REMAKE[kind]);
}

// Whether a starfighter's shot of `proj` hits shields, whatever a game's data says: its torpedoes and bombs go
// through them, its missiles and rockets do not. Null for any other shot, or one not from a starfighter.
export function craftShields(from, proj) {
  if (!from?.isFighter) return null;
  const n = proj?.name || '';
  if (/TORP|BOMB/i.test(n)) return false;
  if (/MISSILE|ROCKET/i.test(n)) return true;
  return null;
}

// Sets up a shot as it is launched (sim.js launch), if it is a torpedo or missile.
export function armOrdnance(made) {
  made.shields = craftShields(made.from, made.def) ?? made.shields;
  if (!made.missile) return;
  made.cover = true;
  const torpedo = /TORP/i.test(made.def?.name || ''),
    craft = !!made.from?.isFighter,
    atCraft = made.homing && !!made.target?.isFighter;
  let speed = made.speed;
  if (atCraft) speed = torpedo ? TORPEDO_SPEED : SEEKER_SPEED;
  else if (craft) speed = torpedo ? TORPEDO_SPEED : MISSILE_SPEED;
  else if (!made.target?.isFighter) speed = Math.max(speed, Math.min(MISSILE_SPEED, speed * SHIP_ORDNANCE_SPEED));
  const k = speed / made.speed;
  made.vx *= k;
  made.vy *= k;
  made.vz *= k;
  made.speed = speed;
  guideOrdnance(made, atCraft ? 1 : made.homing && craft ? 2 : 0);
  // (a starfighter's missile fired straight tracks: TRACK)
  if (craft && !made.homing && /MISSILE/i.test(made.def?.name || ''))
    made.track = { t: made.trackAt || (made.target && !made.target.free && made.target.player ? made.target : null), next: 0 };
}

// Whether a torpedo after a ship, at (x, y, z), reaches what it is steering for in its next step. That is then a hit: a
// hardpoint's place can be off its ship's hull, and a torpedo that touched nothing there would circle it until it ran
// out.
export function chaseReaches(x, y, z, gx, gy, gz, step, p) {
  const dx = gx - x,
    dy = gy - y,
    dz = gz - z,
    along = Math.max(0, Math.min(step, (dx * p.vx + dy * p.vy + dz * p.vz) / p.speed)),
    k = along / p.speed;
  return (dx - p.vx * k) ** 2 + (dy - p.vy * k) ** 2 + (dz - p.vz * k) ** 2 < CHASE.fuse * CHASE.fuse;
}

// Which way craft `t` is going (a direction, in `out`): where its nose points, but for a pilot's craft in a Starfighter
// mode, which slides in a turn (sfflight.js slideCourse).
const _course = { x: 0, y: 0, z: 0 };
export function courseOf(t, out = _course) {
  const st = t.fstate,
    g = st?.course;
  if (g && t.world && t.world.time - st.courseAt < 0.1) {
    out.x = g.x;
    out.y = g.y;
    out.z = g.z;
  } else {
    const c = Math.cos(t.pitch || 0);
    out.x = Math.cos(t.heading || 0) * c;
    out.y = Math.sin(t.heading || 0) * c;
    out.z = Math.sin(t.pitch || 0);
  }
  return out;
}

// How a shot homes: 1 on a starfighter, 2 on a ship, 0 as the game has it. (A joined pilot's page is told which.)
export function guideOrdnance(made, how) {
  made.guide = how;
  if (!how) return;
  // neither picks a new target, or aims anywhere but at its own
  made.scan = 0;
  made.ox = made.oy = made.oz = 0;
  if (how === 1) {
    made.turn = (SEEK.turn * TORPEDO_SPEED) / made.speed;
    const t = made.target,
      to = courseOf(t);
    made.seek = { dx: to.x, dy: to.y, dz: to.z, speed: t.speed || 0 };
  } else {
    made.turn = CHASE.turn;
    made.reach = Math.max(made.reach, CHASE.reach);
  }
}

// Where shot `p`, homing on starfighter `t`, steers for (in `out`); false once it has lost sight of it.
export function seekPoint(p, t, dt, out) {
  const s = p.seek,
    to = courseOf(t),
    k = 1 - Math.exp(-dt / SEEK.course);
  s.dx += (to.x - s.dx) * k;
  s.dy += (to.y - s.dy) * k;
  s.dz += (to.z - s.dz) * k;
  s.speed += ((t.speed || 0) - s.speed) * (1 - Math.exp(-dt / SEEK.speed));
  const x = t.x - p.x,
    y = t.y - p.y,
    z = (t.z || 0) - p.z,
    d = Math.hypot(x, y, z);
  if (x * p.vx + y * p.vy + z * p.vz < SEEK.cone * d * p.speed) return false;
  const ahead = s.speed * Math.min(SEEK.lead, d / p.speed);
  out.x = t.x + s.dx * ahead;
  out.y = t.y + s.dy * ahead;
  out.z = (t.z || 0) + s.dz * ahead;
  return true;
}

// The rocks and the like that stop torpedoes and missiles: what starfighters crash into, on neither side.
export function coverIn(world) {
  if (world.sfCoverAt === world.time && world.sfCover) return world.sfCover;
  world.sfCoverAt = world.time;
  // (and the map's decorations: main.js placeScenery)
  return (world.sfCover = world.units
    .filter(
      u =>
        !u.dead &&
        !u.isFighter &&
        !u.isPad &&
        u.player.id < 0 &&
        (u.rawModel || u.coll || u.hpShapeColl || u.hpColl) &&
        !u.type.bool('Is_Nebula') &&
        !u.type.bool('Is_Ion_Storm')
    )
    .concat(world.sfScenery || []));
}

// The rocks filed by the cells of a coarse grid they reach into (with room for a step), so a shot looks only at those
// near it. Rocks never move: the grid is made again only when the list of them changes. Beside each cell's rocks,
// `nums` has each one's x, y, z and reach (coverReach), four numbers a rock, for telling which are near a shot.
const COVER_CELL = 2048,
  COVER_STEP = 512;
const coverReach = o => Math.max(o.visualRadius || 0, o.collR || 0, o.hitA || 0, o.hitB || 0, o.isScenery ? o.hitRadius : 0);
// Which of the grid's cells (x, y) is in, or -1 for none with rocks.
function coverCell(world, x, y) {
  const list = coverIn(world);
  let g = world.sfCoverGrid;
  if (!g || g.list !== list && (g.n !== list.length || g.first !== list[0] || g.last !== list[list.length - 1])) {
    // (the cells the rocks reach, as one block of w by h lists from cell (ix0, iy0))
    let ix0 = Infinity,
      ix1 = -Infinity,
      iy0 = Infinity,
      iy1 = -Infinity;
    const reach = list.map(o => coverReach(o) + COVER_STEP);
    list.forEach((o, i) => {
      const r = reach[i];
      ix0 = Math.min(ix0, Math.floor((o.x - r) / COVER_CELL));
      ix1 = Math.max(ix1, Math.floor((o.x + r) / COVER_CELL));
      iy0 = Math.min(iy0, Math.floor((o.y - r) / COVER_CELL));
      iy1 = Math.max(iy1, Math.floor((o.y + r) / COVER_CELL));
    });
    const w = list.length ? ix1 - ix0 + 1 : 0,
      h = list.length ? iy1 - iy0 + 1 : 0;
    g = world.sfCoverGrid = { n: list.length, first: list[0], last: list[list.length - 1], ix0, iy0, w, h, cells: new Array(w * h).fill(NO_COVER), nums: null };
    list.forEach((o, i) => {
      const r = reach[i];
      for (let ix = Math.floor((o.x - r) / COVER_CELL); ix <= Math.floor((o.x + r) / COVER_CELL); ix++)
        for (let iy = Math.floor((o.y - r) / COVER_CELL); iy <= Math.floor((o.y + r) / COVER_CELL); iy++) {
          const k = (ix - ix0) * h + (iy - iy0);
          if (g.cells[k] === NO_COVER) g.cells[k] = [o];
          else g.cells[k].push(o);
        }
    });
    g.nums = g.cells.map(l => {
      const a = new Float64Array(l.length * 4);
      l.forEach((o, i) => a.set([o.x, o.y, o.z || 0, coverReach(o)], i * 4));
      return a;
    });
  }
  g.list = list;
  const ix = Math.floor(x / COVER_CELL) - g.ix0,
    iy = Math.floor(y / COVER_CELL) - g.iy0;
  return ix >= 0 && ix < g.w && iy >= 0 && iy < g.h && g.cells[ix * g.h + iy].length ? ix * g.h + iy : -1;
}
function coverNear(world, x, y) {
  const k = coverCell(world, x, y);
  return k < 0 ? NO_COVER : world.sfCoverGrid.cells[k];
}
const NO_COVER = [];
// Whether a rock's reach is within `room` (well under COVER_STEP) of (x, y, z).
export function coverClose(world, x, y, z, room) {
  if (world.sfLand?.near(x, y, z, room)) return true;
  const k = coverCell(world, x, y);
  if (k < 0) return false;
  const num = world.sfCoverGrid.nums[k];
  for (let j = 0; j < num.length; j += 4) {
    const r = num[j + 3] + room;
    if ((num[j] - x) ** 2 + (num[j + 1] - y) ** 2 + (num[j + 2] - z) ** 2 <= r * r) return true;
  }
  return false;
}

// How far along the step from (x0, y0, z0) to (x1, y1, z1) a shot meets a rock (0 to 1), or -1. With `outNormal`, the
// rock's surface there faces that way (written to it).
const _coverN = { x: 0, y: 0, z: 1 };
export function coverHit(world, x0, y0, z0, x1, y1, z1, outNormal = null) {
  // (a land map's ground first)
  let best = world.sfLand ? world.sfLand.hit(x0, y0, z0, x1, y1, z1, outNormal) : -1;
  // (and its base's shield)
  if (world.sfLand?.dome?.up) {
    const t = world.sfLand.domeHit(x0, y0, z0, x1, y1, z1, outNormal && _coverN);
    if (t >= 0 && (best < 0 || t < best)) {
      best = t;
      if (outNormal) Object.assign(outNormal, _coverN);
    }
  }
  const N = outNormal ? _coverN : null;
  const dx = x1 - x0,
    dy = y1 - y0,
    dz = z1 - z0;
  // (a step well inside COVER_STEP looks only at the rocks of its cell, from the cell's numbers, and needs its length
  // only when there are some)
  if (dx * dx + dy * dy + dz * dz < COVER_STEP * COVER_STEP * 0.999) {
    const k = coverCell(world, x1, y1);
    if (k < 0) return best;
    const list = world.sfCoverGrid.cells[k],
      num = world.sfCoverGrid.nums[k],
      step = Math.hypot(dx, dy, dz);
    for (let i = 0, j = 0; i < list.length; i++, j += 4) {
      const r = num[j + 3] + step;
      if ((num[j] - x1) ** 2 + (num[j + 1] - y1) ** 2 + (num[j + 2] - z1) ** 2 > r * r) continue;
      const t = world.meshStepNormal(list[i], x0, y0, z0, x1, y1, z1, N);
      if (t >= 0 && (best < 0 || t < best)) {
        best = t;
        if (N) Object.assign(outNormal, N);
      }
    }
    return best;
  }
  const step = Math.hypot(dx, dy, dz);
  for (const o of step <= COVER_STEP ? coverNear(world, x1, y1) : coverIn(world)) {
    const r = coverReach(o) + step;
    if ((o.x - x1) ** 2 + (o.y - y1) ** 2 + ((o.z || 0) - z1) ** 2 > r * r) continue;
    const t = world.meshStepNormal(o, x0, y0, z0, x1, y1, z1, N);
    if (t >= 0 && (best < 0 || t < best)) {
      best = t;
      if (N) Object.assign(outNormal, N);
    }
  }
  return best;
}
