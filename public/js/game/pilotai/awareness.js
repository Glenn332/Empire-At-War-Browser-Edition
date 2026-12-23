// What a pilot knows of the battle around it: who can be fought, where they are, who is behind or shooting whom, and how
// a fight stands. The lists are made once a step, on first use, so many craft can ask cheaply.
import { aheadOf, between, clamp, inCone } from './geometry.js';
import { SHIP_ROLE } from './roles.js';
import { STATE } from './situation.js';

export const LOCAL_DOGFIGHT_RANGE = 1150;

// Battle awareness: how far a craft counts friends and enemies around it, and how often those counts are redone.
const ODDS_RANGE = 1500,
  ODDS_EVERY = 0.25;

// Whether `e` is an enemy craft that can be fought now.
export const fightable = (u, e) => !!e && e.isFighter !== false && !e.dead && !e.jumping && !e.cloaked && e.team !== u.team;

function isEnemyFighter(u, e) {
  if (e.dead) return false;
  if (u.team !== undefined && e.team !== undefined) return !e.neutral && e.team !== u.team;
  return e !== u;
}

// The craft of every squadron not of `team`, in the order of the battle's squadrons, and where each was at the step's
// first look: x, y and z, three numbers a craft. One in its jump has no place (NaN), so it is always looked at. A craft
// moves less than PLACE_SLACK in a step.
const PLACE_SLACK = 250;

function enemyPlaces(B, team) {
  const all = B.lists.places;
  let P = all.get(team);
  if (!P) all.set(team, (P = { at: -1, craft: [], places: new Float64Array(3 * 256) }));
  if (P.at === B.filled) return P;
  P.at = B.filled;
  const craft = P.craft;
  craft.length = 0;
  for (const sq of B.squads) {
    if (sq.dead || sq.team === team) continue;
    for (const e of sq.fighters) if (!e.dead) craft.push(e);
  }
  if (P.places.length < craft.length * 3) P.places = new Float64Array(craft.length * 6);
  for (let i = 0, j = 0; i < craft.length; i++, j += 3) {
    const e = craft[i];
    P.places[j] = e.jumping ? NaN : e.x;
    P.places[j + 1] = e.y;
    P.places[j + 2] = e.z;
  }
  return P;
}

// Calls `cb` with each enemy craft of every squadron in the battle, not only the one a craft was sent at (that one, in
// `fallbackSquad`, when the host does not list them). By the Starfighter rules only those within `range` of `at` are
// looked at, in the same order (`cb` tests the range itself).
function forEachEnemyFighter(B, fighter, fallbackSquad, at, range, cb) {
  if (!B.listed) {
    if (fallbackSquad && !fallbackSquad.dead) for (const e of fallbackSquad.fighters) if (!e.dead) cb(e);
    return;
  }
  const team = fighter.team;
  if (B.starfighter && team !== undefined) {
    const { craft, places } = enemyPlaces(B, team),
      reach = range + PLACE_SLACK,
      r2 = reach * reach,
      { x, y, z } = at;
    for (let i = 0, j = 0; i < craft.length; i++, j += 3) {
      const dx = places[j] - x,
        dy = places[j + 1] - y,
        dz = places[j + 2] - z;
      if (dx * dx + dy * dy + dz * dz > r2) continue;
      const e = craft[i];
      if (e.squad?.dead || !isEnemyFighter(fighter, e) || e.cloaked || e.jumping || !B.host.sees(fighter, e)) continue;
      cb(e);
    }
    return;
  }
  for (const sq of B.squads) {
    if (sq.dead || (team !== undefined && sq.team === team)) continue;
    for (const e of sq.fighters) {
      if (!isEnemyFighter(fighter, e) || e.cloaked || (e.jumping && B.starfighter) || !B.host.sees(fighter, e)) continue;
      cb(e);
    }
  }
}

// Finds an enemy fighter from any squadron currently threatening `protectedUnit` (close and aimed at it).
export function findThreatFor(B, fighter, protectedUnit, maxRange = 950) {
  if (!protectedUnit || protectedUnit.dead) return null;
  const fallback = fighter.squad?.target?.isSquad ? fighter.squad.target : null;
  let best = null;
  let bestScore = Infinity;
  const r2 = maxRange * maxRange;
  forEachEnemyFighter(B, fighter, fallback, protectedUnit, maxRange, e => {
    const dx = protectedUnit.x - e.x;
    const dy = protectedUnit.y - e.y;
    const dz = protectedUnit.z - e.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > r2) return;
    if (inCone(e, protectedUnit.x, protectedUnit.y, protectedUnit.z, 0.72, 0.72, r2)) {
      if (d2 < bestScore) {
        bestScore = d2;
        best = e;
      }
    }
  });
  return best;
}

// A ship large enough to shelter under, or to guard.
const isCapital = c => c.isStation || c.hitRadius >= 65;

// Friends and enemies within ODDS_RANGE of every craft in squadrons, redone every ODDS_EVERY seconds of battle time
// (the same on every machine of a multiplayer battle). `others` leaves out the craft's own squadron, `close` counts
// only friends within mutual-support range (800); `nearShip` says whether a friendly capital ship or station is close
// enough to shelter under.
export function localOdds(B, u) {
  if (oddsDue(B)) countOdds(B);
  return u.oddsAt === B.lists.oddsNo ? u.odds : NO_ODDS;
}

// Whether those counts are due again, for a host that keeps the battle up to date only when it is asked something.
export const oddsDue = B => B.lists.oddsAt !== Math.floor(B.time / ODDS_EVERY);

const R2 = ODDS_RANGE * ODDS_RANGE,
  C2 = 800 * 800,
  S2 = 1600 * 1600;
const _all = [];
function countOdds(B) {
  const L = B.lists,
    all = _all,
    no = ++L.oddsNo;
  L.oddsAt = Math.floor(B.time / ODDS_EVERY);
  all.length = 0;
  for (const sq of B.squads) {
    if (sq.dead) continue;
    for (const f of sq.fighters) if (!f.dead && !f.jumping && f.team !== undefined) all.push(f);
  }
  // (in order of x, so each is only held against those within range of it that way, from a list of their places)
  all.sort((a, b) => a.x - b.x);
  if (L.oddsPlaces.length < all.length * 3) L.oddsPlaces = new Float64Array(all.length * 6);
  const at = L.oddsPlaces;
  for (let i = 0; i < all.length; i++) {
    const f = all[i],
      o = (f.odds ||= { friends: 0, others: 0, close: 0, foes: 0, nearShip: false });
    at[i * 3] = f.x;
    at[i * 3 + 1] = f.y;
    at[i * 3 + 2] = f.z;
    o.friends = o.others = o.close = o.foes = 0;
    o.nearShip = false;
    f.oddsAt = no;
  }
  for (let i = 0; i < all.length; i++) {
    const a = all[i],
      oa = a.odds,
      ax = at[i * 3],
      ay = at[i * 3 + 1],
      az = at[i * 3 + 2];
    for (let j = i + 1; j < all.length; j++) {
      const dx = at[j * 3] - ax;
      if (dx > ODDS_RANGE) break;
      const d2 = dx ** 2 + (at[j * 3 + 1] - ay) ** 2 + (at[j * 3 + 2] - az) ** 2;
      if (d2 > R2) continue;
      const b = all[j],
        ob = b.odds;
      if (a.team === b.team) {
        oa.friends++;
        ob.friends++;
        if (d2 <= C2) {
          oa.close++;
          ob.close++;
        }
        if (a.squad !== b.squad) {
          oa.others++;
          ob.others++;
        }
      } else {
        oa.foes++;
        ob.foes++;
      }
    }
    for (const c of B.ships)
      if (!c.dead && !c.jumping && !c.neutral && c.team === a.team && isCapital(c) && (a.x - c.x) ** 2 + (a.y - c.y) ** 2 < S2) {
        oa.nearShip = true;
        break;
      }
  }
  all.length = 0;
}

const NO_ODDS = { friends: 0, others: 0, close: 0, foes: 0, nearShip: false };

const _caps = [];

// How many others of a craft's side are on each enemy craft, by its id.
function countAttackers(B, fighter) {
  const counts = new Map(),
    team = fighter.team;
  for (const sq of B.squads) {
    if (sq.dead || (team !== undefined && sq.team !== undefined && sq.team !== team)) continue;
    for (const f of sq.fighters) {
      const id = !f.dead && f !== fighter ? f.partner?.id : 0;
      if (id) counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  return counts;
}

// Finds the best local enemy fighter within the 3D dogfight bubble:
// - Interceptors prioritize enemy bombers, above all bombers near our capital ships.
// - Higher difficulties favour enemies far from their allies, and damaged ones, so a pilot who strays gets hunted.
// - Caps how many craft pursue one human pilot: more when that pilot flies alone, fewer near other friendly squadrons
//   (in a Starfighter mode no more than that: see crowded).
// `idx` shares craft out over the best three (in a Starfighter mode, over those that are nearly as good as the best).
// `accept` can leave targets out.
export function findLocalDogfightTarget(B, fighter, preferredSquad, maxRange = LOCAL_DOGFIGHT_RANGE, idx = 0, accept = null) {
  const r2 = maxRange * maxRange;
  const myRole = fighter.role.role;
  const skill = fighter.skill;
  const sf = B.starfighter;
  const caps = _caps;
  caps.length = 0;
  if (myRole !== SHIP_ROLE.BOMBER)
    for (const c of sf ? bigShipObstacles(B) : B.ships) if (!c.dead && c.team === fighter.team && isCapital(c)) caps.push(c);
  let attackers = null;
  const candidates = [];
  forEachEnemyFighter(B, fighter, preferredSquad, fighter, maxRange, e => {
    const dx = e.x - fighter.x;
    const dy = e.y - fighter.y;
    const dz = e.z - fighter.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > r2 || (accept && !accept(e))) return;
    let score = d2;
    if (preferredSquad && e.squad === preferredSquad) score *= 0.72;
    if (inCone(e, fighter.x, fighter.y, fighter.z, 0.65, 0.65, r2)) score *= 0.6;
    if (e.role.role === SHIP_ROLE.BOMBER) {
      if (myRole === SHIP_ROLE.INTERCEPTOR) score *= 0.45;
      // Dynamic bomber interception: prioritize bombers threatening our capital ships or station.
      for (const cap of caps) {
        const cd2 = (e.x - cap.x) ** 2 + (e.y - cap.y) ** 2;
        if (cd2 < 1100 * 1100) {
          score *= 0.38;
          break;
        }
      }
    }
    if (skill.isolationBias > 0) {
      const o = localOdds(B, e);
      // Alone: up to 45% more attractive. Each ally within 800 makes it 20% less so (including e's own squadron).
      const isolation = o.close === 0 && !o.nearShip ? -0.45 : Math.min(1, (o.close + (o.nearShip ? 2 : 0)) * 0.2);
      const hurt = 1 - clamp(e.health / e.fullHealth, 0, 1);
      score *= (1 + skill.isolationBias * isolation) * (1 - skill.isolationBias * 0.3 * hurt);
    }
    if (sf) {
      if (crowded(B, fighter, e, skill)) return;
      // (a squadron fights as pairs: one another pair of its own is already on is left to them while there are others)
      const pair = fighter.fg?.pair;
      if (fighter.squad)
        for (const m of fighter.squad.fighters)
          if (m !== fighter && !m.dead && m.partner === e && !(pair && pair.includes(m))) {
            score *= 2.4;
            break;
          }
    } else if (e.flown) {
      const cap = localOdds(B, e).others > 0 ? skill.attackersWithAllies : skill.attackersAlone;
      attackers ||= countAttackers(B, fighter);
      if ((attackers.get(e.id) || 0) >= cap) score *= 9.0;
    }
    candidates.push({ e, score });
  });
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.score - b.score);
  let pickPool = Math.min(candidates.length, 3);
  if (sf) while (pickPool > 1 && candidates[pickPool - 1].score > candidates[0].score * 2.5) pickPool--;
  return candidates[Math.max(0, idx) % pickPool].e;
}

// How near a craft may come to a ship's hull box, and the size of the cells the ships are filed in.
export const HULL_MARGIN = 65,
  OBS_CELL = 1024;

// The large hulls craft steer round (capital ships, frigates, stations, and rocks without a solid mesh: avoidScenery has
// those), once a step.
export function bigShipObstacles(B) {
  const L = B.lists,
    list = L.hulls;
  if (L.hullsAt === B.filled) return list;
  L.hullsAt = B.filled;
  list.length = 0;
  for (const o of B.ships) if (!o.dead && !o.jumping) list.push(o);
  if (B.starfighter) for (const o of B.rocks) list.push(o);
  // and where each is, with how near a craft must be along each axis to be looked at (steering.js avoidHulls), in one
  // array, so the many it passes over are passed over without reading each ship
  const n = list.length,
    cells = L.cells;
  if (L.box.length < n * 4) L.box = new Float64Array(n * 8);
  const box = L.box;
  cells.clear();
  for (let i = 0; i < n; i++) {
    const o = list[i],
      near = (o.hitRadius + 65) * 1.4;
    box[i * 4] = o.x;
    box[i * 4 + 1] = o.y;
    box[i * 4 + 2] = o.z;
    const b = (box[i * 4 + 3] = B.starfighter ? Math.max(near, o.hitA + HULL_MARGIN) : near);
    // (and in the cells it is that near to, in the order of the list)
    const x1 = Math.floor((o.x + b) / OBS_CELL),
      y1 = Math.floor((o.y + b) / OBS_CELL);
    for (let x = Math.floor((o.x - b) / OBS_CELL); x <= x1; x++)
      for (let y = Math.floor((o.y - b) / OBS_CELL); y <= y1; y++) {
        const k = x * 65536 + y,
          at = cells.get(k);
        if (at) at.push(i);
        else cells.set(k, [i]);
      }
  }
  return list;
}

// Every live craft, filed once a step by the cell it is in, each with its place in the order of the battle's squads.
// A craft moves far less in a step than a cell beyond the separation reach, so the cells round one hold all it can be
// near.
export const SEP_CELL = 160;

export function craftCells(B) {
  const L = B.lists,
    cells = L.near,
    used = L.nearUsed;
  if (L.nearAt === B.filled) return cells;
  L.nearAt = B.filled;
  // (the cells craft have left are kept empty for reuse, up to a point)
  if (cells.size > 4096) cells.clear();
  for (const list of used) list.length = 0;
  used.length = 0;
  let seq = 0;
  for (const sq of B.squads) {
    if (sq.dead) continue;
    for (const o of sq.fighters) {
      o.listed = seq++;
      if (o.dead) continue;
      const k = Math.floor(o.x / SEP_CELL) * 65536 + Math.floor(o.y / SEP_CELL);
      let list = cells.get(k);
      if (!list) cells.set(k, (list = []));
      if (!list.length) used.push(list);
      list.push(o);
    }
  }
  return cells;
}

// A friendly craft close enough to drag a pursuer past: within 1000, not evading itself, and not behind us (we should
// not have to turn back through the pursuer to reach it).
export function dragPartner(B, u, threat) {
  const team = u.team;
  if (team === undefined) return null;
  // (only the Starfighter modes keep what a craft was doing before this step: beginStep)
  const evading = fg => !!fg && (B.starfighter ? fg.evadeWas : fg.evadeTimer) > 0;
  const hx = Math.cos(u.heading),
    hy = Math.sin(u.heading);
  let best = null,
    bd = 1000 * 1000;
  for (const sq of B.squads) {
    if (sq.dead || sq.team !== team) continue;
    for (const f of sq.fighters) {
      if (f === u || f.dead || f.jumping || f === threat || evading(f.fg)) continue;
      if (B.starfighter && f.role.role === SHIP_ROLE.BOMBER) continue; // (it would not take the shot)
      const dx = f.x - u.x,
        dy = f.y - u.y,
        d2 = dx * dx + dy * dy + (f.z - u.z) ** 2;
      if (d2 >= bd || d2 < 1) continue;
      if ((dx * hx + dy * hy) / Math.sqrt(d2) < -0.2) continue;
      bd = d2;
      best = f;
    }
  }
  return best;
}

// Where a craft losing a fight runs to: the nearest friendly capital ship or station within 6000, else the nearest
// friendly craft of another squadron within 3000, else straight away from the enemy it was fighting.
export function retreatPoint(B, u, from) {
  const team = u.team;
  let best = null,
    bd = 6000 * 6000;
  for (const c of bigShipObstacles(B)) {
    if (c.team !== team || !isCapital(c)) continue;
    const d2 = (c.x - u.x) ** 2 + (c.y - u.y) ** 2;
    if (d2 < bd) {
      bd = d2;
      best = c;
    }
  }
  if (best) return { x: best.x, y: best.y, z: best.z, ship: best };
  bd = 3000 * 3000;
  for (const sq of B.squads) {
    if (sq.dead || sq === u.squad || sq.team !== team) continue;
    for (const f of sq.fighters) {
      if (f.dead || f.jumping) continue;
      const d2 = (f.x - u.x) ** 2 + (f.y - u.y) ** 2;
      if (d2 < bd) {
        bd = d2;
        best = f;
      }
    }
  }
  if (best) return { x: best.x, y: best.y, z: best.z, ship: null };
  const away = from ? Math.atan2(u.y - from.y, u.x - from.x) : u.heading;
  return { x: u.x + Math.cos(away) * 2500, y: u.y + Math.sin(away) * 2500, z: u.z, ship: null };
}

// The craft in squadrons, by team, gathered once a step instead of every craft going through every squadron.
export function craftByTeam(B) {
  const L = B.lists,
    map = L.craft;
  if (L.craftAt === B.filled) return map;
  L.craftAt = B.filled;
  for (const list of map.values()) list.length = 0;
  for (const sq of B.squads) {
    if (sq.dead || sq.team === undefined || sq.neutral) continue;
    let list = map.get(sq.team);
    if (!list) {
      map.set(sq.team, (list = []));
      list.places = new Float64Array(256);
    }
    for (const f of sq.fighters) if (!f.dead && !f.jumping) list.push(f);
  }
  // (and where each was at this first look, in `places`: x, y and z, three numbers a craft)
  for (const list of map.values()) {
    if (list.places.length < list.length * 3) list.places = new Float64Array(list.length * 6);
    for (let i = 0, j = 0; i < list.length; i++, j += 3) {
      list.places[j] = list[i].x;
      list.places[j + 1] = list[i].y;
      list.places[j + 2] = list[i].z;
    }
  }
  return map;
}

// How near a pursuer must be to be noticed on a craft's tail, and how closely its nose must be on it (so a squadmate
// beside its real target does not count).
export const TAIL_RANGE = 560;
const TAIL_CONE = 0.26;

// The nearest enemy on this craft's tail: behind it, with its nose on it. (An AI pursuer is known by its target as
// well, so one that is pulling lead still counts.)
export function tailOf(B, u, range) {
  const r2 = range * range,
    far = (range + PLACE_SLACK) ** 2,
    ux = u.x,
    uy = u.y,
    uz = u.z;
  let best = null,
    bd = r2;
  for (const [team, list] of craftByTeam(B)) {
    if (team === u.team) continue;
    const places = list.places;
    for (let i = 0, j = 0; i < list.length; i++, j += 3) {
      const px = places[j] - ux,
        py = places[j + 1] - uy,
        pz = places[j + 2] - uz;
      if (px * px + py * py + pz * pz > far) continue;
      const e = list[i];
      if (e.dead || e.cloaked) continue;
      const d2 = (e.x - u.x) ** 2 + (e.y - u.y) ** 2 + (e.z - u.z) ** 2;
      if (d2 >= bd || aheadOf(u, e) > -0.1) continue;
      const cone = e.partnerWas === u && !e.flown ? 0.72 : TAIL_CONE;
      if (!inCone(e, u.x, u.y, u.z, cone, cone, r2) || !B.host.sees(u, e)) continue;
      bd = d2;
      best = e;
    }
  }
  return best;
}

// The person's craft chasing this one, if any: behind it within CHASE_RANGE, with its nose near enough on it. One that
// loses it for a moment, in a turn, is still chasing it. Only for a pilot whose difficulty flies to a chase (chaseGap).
const CHASE_RANGE = 1200,
  CHASE_CONE = 0.5,
  CHASE_MEMORY = 0.8;

export function chasedBy(B, u, fg) {
  if (!B.starfighter || !(u.skillVsHuman?.chaseGap > 0)) return null;
  let best = null,
    bd = CHASE_RANGE;
  for (const { craft: e } of B.pilots) {
    if (!e || e.team === u.team || !fightable(u, e)) continue;
    const d = between(u, e);
    if (d >= bd || aheadOf(u, e) > -0.1 || !inCone(e, u.x, u.y, u.z, CHASE_CONE, CHASE_CONE, Infinity) || !B.host.sees(u, e)) continue;
    bd = d;
    best = e;
  }
  if (best) {
    fg.chaserSeen = B.time;
    return best;
  }
  const was = fg.chaser;
  return was && fightable(u, was) && B.time - fg.chaserSeen < CHASE_MEMORY && aheadOf(u, was) < 0.3 ? was : null;
}

// The enemy craft, if any, that last hit this one within `secs`.
export function shooterOf(B, u, secs) {
  if (B.time - u.hitAt > secs) return null;
  const by = u.hitBy;
  return by?.isFighter && fightable(u, by) && B.host.sees(u, by) ? by : null;
}

// Whether a wingman pair is in a fight: one of its craft is on an enemy craft within PAIR_BUSY, or is being shot at or
// has one on its tail (a pair in a fight takes the sector the fight carries it to).
export const PAIR_BUSY = 2500;

export function pairBusy(B, pair) {
  for (const f of pair) {
    const fg = !f.dead && !f.jumping ? f.fg : null;
    if (!fg) continue;
    if ((fightable(f, fg.foe) && between(f, fg.foe) < PAIR_BUSY) || fightable(f, fg.sixThreat) || shooterOf(B, f, 3)) return true;
  }
  return false;
}

// Whether `e` is a person's craft that as many of this one's side are already attacking as its difficulty sends after
// one: attackersAlone, or attackersWithAllies when that pilot has other friendly squadrons near. Craft defending
// themselves or their wingman do not wait for a place. `held`: for a craft already attacking, which gives its place up
// only to those that come before it.
export function crowded(B, u, e, skill, held = false) {
  if (!e.flown) return false;
  let room = localOdds(B, e).others > 0 ? skill.attackersWithAllies : skill.attackersAlone;
  const own = craftByTeam(B).get(u.team);
  if (own)
    for (const f of own) {
      if (f === u || f.dead || f.partnerWas !== e || (held && f.id > u.id)) continue;
      const state = f.fg?.stateWas;
      if ((state === STATE.INTERCEPT || state === STATE.EXTEND) && --room <= 0) return true;
    }
  return false;
}
