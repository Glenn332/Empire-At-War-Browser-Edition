// Travelling: where a craft with nothing to fight goes, and the formation it keeps on the way.
import { between, clamp } from './geometry.js';
import { formationOffset } from './formation.js';
import { SHIP_ROLE } from './roles.js';
import { STATE, steer } from './situation.js';
import { craftByTeam, fightable } from './awareness.js';
import { avoidHulls } from './steering.js';
import { KEEP_RANGE, LEASH_TAKE } from './targets.js';

const SEEK_EVERY = 2, // seconds between looks for a fight, for a squadron with nothing to do
  GUARD_ORBIT = 320,
  WATCH_RADIUS = 500,
  FOLLOW_RANGE = 2500,
  CRUISE_FROM = 2600; // (a craft cruises to a place further off than this, and slows to its ordinary speed from here in)

// How many other squadrons of its side are on their way to each enemy squadron.
function seekClaims(B, u, squad) {
  const claimed = new Map();
  for (const q of B.squads) {
    if (q === squad || q.dead || q.team !== u.team) continue;
    const t = q.seekWas && !q.seekWas.dead && B.time < q.seekUntilWas + 1 ? q.seekWas.squad : q.order === 'attack' ? q.orderTarget : null;
    if (t) claimed.set(t, (claimed.get(t) || 0) + 1);
  }
  return claimed;
}

// The enemy craft a squadron with nothing to do goes looking for: the nearest, a little further for each friendly
// squadron already on its way to that squadron. One answer for the whole squadron, so it travels together.
function seekTarget(B, u, squad, leash) {
  // (a wingman pair with its own sector looks for its own)
  const box = leash && leash === u.sector ? leash : squad;
  if (fightable(u, box.seek) && B.time < box.seekUntil) return box.seek;
  box.seekUntil = B.time + SEEK_EVERY;
  // (how many are on their way to each, counted once there is one it may take: an escort often has none in its leash)
  let claimed = null;
  const take = leash ? leash.r * LEASH_TAKE : 0;
  let best = null,
    bs = Infinity;
  for (const [team, list] of craftByTeam(B)) {
    if (team === u.team) continue;
    for (const e of list) {
      if (e.dead || e.cloaked || (leash && (e.x - leash.x > take || leash.x - e.x > take || between(e, leash) > take))) continue;
      claimed ||= seekClaims(B, u, squad);
      const s = between(u, e) + 900 * (claimed.get(e.squad) || 0);
      if (s < bs) {
        bs = s;
        best = e;
      }
    }
  }
  return (box.seek = best);
}

// Where a craft with nothing to fight goes, in `out`: x, y, z, and `r`, how far out it circles once there (0: it flies
// at it).
function sfDestination(B, u, fg, ctx, leash, out) {
  const { squad, tgt, lead, gzBase } = ctx,
    order = squad.order,
    set = (p, r, z = p.z) => {
      out.x = p.x;
      out.y = p.y;
      out.z = z ?? gzBase;
      out.r = r;
      return out;
    };
  if (leash && fg.leashBack) return set(leash, leash.r * 0.4);
  // While squadmates fight a pilot who already has as many attackers as may go after one, the rest do not fly off: they
  // circle the fight, ready for their turn. (An escort stays with what it guards, and bombers with their target.)
  if (order !== 'guard' && u.role.role !== SHIP_ROLE.BOMBER)
    for (const f of squad.fighters) {
      const e = f !== u && !f.dead ? f.partner : null;
      if (e && e.flown && fightable(u, e) && between(u, e) < KEEP_RANGE) return set(e, WATCH_RADIUS);
    }
  // (a target outside its leash is not for it: it waits at the leash for what comes in)
  const sent =
      tgt ||
      (squad.target && !squad.target.dead ? squad.target : null) ||
      (order === 'attack' && squad.orderTarget && !squad.orderTarget.dead ? squad.orderTarget : null),
    at = sent && (sent.isSquad ? sent.fighters.find(f => !f.dead) : sent);
  if (at && (!leash || between(at, leash) < leash.r + at.hitRadius)) return set(at, at.flown ? WATCH_RADIUS : 0);
  if (order === 'guard' && squad.orderTarget && !squad.orderTarget.dead) {
    const g = squad.orderTarget.isSquad ? squad.orderTarget.fighters.find(f => !f.dead) : squad.orderTarget;
    if (g) return set(g, GUARD_ORBIT + (g.isFighter ? 0 : g.hitRadius));
  }
  if ((!order || order === 'idle' || (leash && order !== 'guard')) && u.role.role !== SHIP_ROLE.BOMBER) {
    const e = seekTarget(B, u, squad, leash);
    if (e) return set(e, e.flown ? WATCH_RADIUS : 0);
  }
  if (leash) return apart(B, fg, set(leash, Math.min(600, leash.r * 0.4)), leash.r * 0.4);
  if (squad.mode === 'move' && squad.goal) return apart(B, fg, set(squad.goal, 0), PAIR_APART);
  return apart(
    B,
    fg,
    set(squad.about || lead, 400, clamp(gzBase + Math.sin(B.time * 0.42 + squad.id * 1.3) * 48, B.zMin, B.zMax)),
    PAIR_APART
  );
}

// A squadron's wingman pairs make their own way: the second and later pairs go to a place `most` or less to one side
// of their squadron's, each its own way round and a little higher or lower, so they do not fly as one group.
const PAIR_APART = 700;

function apart(B, fg, out, most) {
  const n = fg.pairNo || 0;
  if (!n) return out;
  const a = n * 2.4,
    d = Math.min(most, PAIR_APART);
  out.x += Math.cos(a) * d;
  out.y += Math.sin(a) * d;
  out.z = clamp(out.z + (n % 2 ? 160 : -160), B.zMin, B.zMax);
  return out;
}

// Travelling: the first craft of each wingman pair with nothing to fight goes where its pair was sent (or looks for a
// fight), and the others of the pair with nothing to fight keep formation on it, so a squadron travels as its pairs.
// One far from it, or on its way back inside the leash, flies there by itself.
const _dest = { x: 0, y: 0, z: 0, r: 0 };

export function travel(B, u, fg, ctx, leash) {
  const { squad, top, low } = ctx;
  fg.state = STATE.FORMATION;
  fg.freeAt = B.time;
  let guide = null,
    slot = 0;
  const mates = fg.pair || squad.fighters;
  for (const f of mates) {
    if (f === u) break;
    if (f.dead || f.jumping || !(B.time - (f.fg?.freeAt ?? -99) < 0.05)) continue;
    if (guide) slot++;
    else if (between(u, f) < FOLLOW_RANGE && !f.fg.leashBack) guide = f;
  }
  if (guide && !fg.leashBack) {
    const off = formationOffset(slot + 1, mates.length, 1 /* DAGGERS */, 1.6),
      ch = Math.cos(guide.heading),
      sh = Math.sin(guide.heading),
      cp = Math.cos(guide.pitch),
      sp = Math.sin(guide.pitch),
      lr = clamp(guide.roll * 0.4, -0.5, 0.5),
      ry = off.y * Math.cos(lr) - off.z * Math.sin(lr),
      rz = off.y * Math.sin(lr) + off.z * Math.cos(lr),
      px = guide.x + ch * cp * off.x - sh * ry,
      py = guide.y + sh * cp * off.x + ch * ry,
      along = (px - u.x) * ch + (py - u.y) * sh,
      on = Math.max(guide.speed, u.speed) / Math.max(0.1, u.turnRate);
    const o = steer(
      fg,
      px + ch * on,
      py + sh * on,
      clamp(guide.z + sp * off.x + cp * rz * 0.6, B.zMin, B.zMax),
      clamp(
        guide.speed + clamp(along * 0.9, -0.28 * top, 0.28 * top),
        low,
        B.starfighter ? Math.max(top, B.host.cruiseSpeed(u, top)) : top
      ),
      0.75,
      null,
      true,
      'form'
    );
    o.cruise = guide.cruising; // (with its leader, and no faster than keeps its place)
    o.follow = true;
    return o;
  }
  const to = sfDestination(B, u, fg, ctx, leash, _dest),
    d = Math.hypot(u.x - to.x, u.y - to.y),
    circling = to.r > 0 && d < to.r * 1.4,
    ang = Math.atan2(u.y - to.y, u.x - to.x) + 0.45,
    // (an escort keeps to the speed of what it guards, which may be a strike's bombers)
    far = squad.order !== 'guard' && d > CRUISE_FROM + to.r;
  const o = steer(
    fg,
    circling ? to.x + Math.cos(ang) * to.r : to.x,
    circling ? to.y + Math.sin(ang) * to.r : to.y,
    clamp(to.z, B.zMin, B.zMax),
    // (a little under full speed, so the craft forming up on it can catch up)
    top * (circling ? 0.75 : far ? 1 : 0.94),
    0.75,
    null,
    false,
    'form'
  );
  o.cruise = far;
  return avoidHulls(B, u, o);
}

// PATROL: idle, in gentle undulating 3D orbits and a tight 3D wingman formation.
export function flyPatrol(B, u, fg, T) {
  const { squad, lead, idx, top, low, gzBase } = T;
  fg.state = STATE.FORMATION;
  const center = squad.about || lead;
  const patrolR = 400;
  const patrolZ = clamp(gzBase + Math.sin(B.time * 0.42 + squad.id * 1.3) * 48, B.zMin, B.zMax);
  if (u === lead) {
    const ang = Math.atan2(u.y - center.y, u.x - center.x) + 0.45;
    return steer(
      fg,
      center.x + Math.cos(ang) * patrolR,
      center.y + Math.sin(ang) * patrolR,
      patrolZ,
      Math.max(low, top * 0.68),
      0.65,
      null,
      false,
      'form'
    );
  }
  const off = formationOffset(idx, squad.fighters.length, 3 /* PATROL */, 1.6);
  const ch = Math.cos(lead.heading),
    sh = Math.sin(lead.heading);
  const cp = Math.cos(lead.pitch),
    sp = Math.sin(lead.pitch);
  const px = lead.x + ch * cp * off.x - sh * off.y;
  const py = lead.y + sh * cp * off.x + ch * off.y;
  const pz = clamp((lead.z || patrolZ) + sp * off.x + off.z * 0.5, B.zMin, B.zMax);
  const along = (px - u.x) * ch + (py - u.y) * sh;
  return steer(
    fg,
    px + ch * 140,
    py + sh * 140,
    pz,
    clamp(lead.speed + clamp(along * 0.9, -0.28 * top, 0.28 * top), low, top),
    0.75,
    null,
    false,
    'form'
  );
}

// WINGMAN FORMATION: true 3D transit formation with longitudinal catch-up speed control.
export function flyFormation(B, u, fg, T) {
  const { squad, lead, idx, top, low, gzBase } = T;
  fg.state = STATE.FORMATION;
  const off = formationOffset(Math.max(1, idx), squad.fighters.length, 1 /* DAGGERS */, 1.6);
  const ch = Math.cos(lead.heading),
    sh = Math.sin(lead.heading);
  const cp = Math.cos(lead.pitch),
    sp = Math.sin(lead.pitch);
  const lr = clamp(lead.roll * 0.4, -0.5, 0.5);
  const ry = off.y * Math.cos(lr) - off.z * Math.sin(lr);
  const rz = off.y * Math.sin(lr) + off.z * Math.cos(lr);
  const px = lead.x + ch * cp * off.x - sh * ry;
  const py = lead.y + sh * cp * off.x + ch * ry;
  const pz = clamp((lead.z || gzBase) + sp * off.x + cp * rz * 0.6, B.zMin, B.zMax);
  const along = (px - u.x) * ch + (py - u.y) * sh;
  const ahead = Math.max(lead.speed, u.speed) / Math.max(0.1, u.turnRate);
  return steer(
    fg,
    px + ch * ahead,
    py + sh * ahead,
    pz,
    clamp(lead.speed + clamp(along * 0.9, -0.28 * top, 0.28 * top), low, top),
    0.75,
    null,
    true,
    'form'
  );
}
