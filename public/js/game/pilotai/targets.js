// What a craft fights, and with whom: wingman pairs, the leash its squadron fights inside, and its choice of target.
import { aheadOf, between, detUnitRand } from './geometry.js';
import { SHIP_ROLE } from './roles.js';
import { STATE, pilotOf } from './situation.js';
import {
  LOCAL_DOGFIGHT_RANGE,
  PAIR_BUSY,
  TAIL_RANGE,
  crowded,
  fightable,
  findLocalDogfightTarget,
  findThreatFor,
  shooterOf,
  tailOf
} from './awareness.js';

// How far a craft goes for its wingman (a little further than a pilot's guns reach); a target is taken within
// LOCAL_DOGFIGHT_RANGE and kept until KEEP_RANGE; and a live one is kept TARGET_HOLD seconds before a nearer one can
// replace it.
const PAIR_RANGE = 2300,
  TARGET_HOLD = 2;
export const KEEP_RANGE = 1700;

// A craft goes back inside its leash once it is past it, until it is LEASH_IN of the way out or nearer. It takes on
// targets up to LEASH_TAKE of the way out, so one that sits on the edge does not pull it back and forth.
const LEASH_IN = 0.8;
export const LEASH_TAKE = 0.9;

// The ship (or station) a squadron is ordered to attack, or null.
export function shipOrder(squad) {
  const at = squad.order === 'attack' ? squad.orderTarget : null;
  return at && !at.dead && !at.isSquad ? at : null;
}

// Splits a squadron's craft into pairs. Pairs stay together; only craft whose wingman is gone are paired again, and an
// odd one out joins the last pair. A craft flown by a person is in none (its squadmates take its orders instead).
export function pairUp(B, squad) {
  let key = 1;
  for (const f of squad.fighters) if (!f.dead && !f.flown) key = (Math.imul(key, 31) + f.id) | 0;
  if (squad.pairKey === key) return;
  squad.pairKey = key;
  const live = squad.fighters.filter(f => !f.dead && f.pilotable && !f.flown),
    pairs = [],
    loose = [];
  for (const old of squad.pairs || []) {
    const left = old.filter(f => live.includes(f));
    if (left.length >= 2) pairs.push(left.splice(0, 2));
    loose.push(...left);
  }
  for (const f of live) if (!loose.includes(f) && !pairs.some(p => p.includes(f))) loose.push(f);
  loose.sort((a, b) => a.member - b.member || a.id - b.id);
  while (loose.length >= 2) pairs.push(loose.splice(0, 2));
  if (loose.length && pairs.length) pairs[pairs.length - 1].push(loose[0]);
  else if (loose.length) pairs.push(loose);
  squad.pairs = pairs;
  squad.pairsNew = true;
  pairs.forEach((pair, n) => {
    for (const f of pair) {
      const fg = pilotOf(B, f);
      fg.pair = pair;
      fg.pairNo = n;
    }
  });
}

// Whoever is attacking a craft's wingman: shooting it, or known to be on its tail.
// In a squadron a person leads, its first pair are that pilot's wingmen too: they turn on whoever is shooting the pilot
// or is on the pilot's tail, as on their own wingman's.
function pairAttacker(B, u, fg) {
  if (fg.pair)
    for (const m of fg.pair) {
      if (m === u || m.dead || m.jumping) continue;
      const six = m.fg?.sixThreat,
        by = shooterOf(B, m, 2.5) || (fightable(u, six) ? six : null);
      if (by && between(u, by) < PAIR_RANGE) return by;
    }
  const sq = u.squad;
  if (sq?.direct && !(fg.pairNo > 0))
    for (const m of sq.fighters) {
      if (m === u || m.dead || m.jumping || !m.flown) continue;
      const by = shooterOf(B, m, 2.5) || tailOf(B, m, TAIL_RANGE * 1.5);
      if (by && fightable(u, by) && between(u, by) < PAIR_RANGE) return by;
    }
  return null;
}

export function takeTarget(B, u, fg, e) {
  if (u.partner !== e) {
    u.partner = e;
    fg.targetAt = fg.chaseAt = B.time;
    fg.chaseGap = between(u, e);
  }
  fg.engageTimer = Math.max(fg.engageTimer, 4);
  return e;
}

// The leash this craft's squadron fights inside, if its director set one (or its wingman pair's own sector: u.sector, none
// while the craft is in a fight); keeps `fg.leashBack`, whether the craft is on its way back inside it. (A squadron a
// person leads has none.)
export function leashOf(u, fg, squad) {
  const P = u.sector,
    L = P || (squad && !squad.direct ? squad.leash : null);
  // (a pair with a sector of its own is not held back while it fights or goes after the enemy its commander gave it: its
  // sector follows the fight)
  if (
    !L ||
    !(L.r > 0) ||
    (P && (fightable(u, P.foe) || (fightable(u, fg.foe) && between(u, fg.foe) < PAIR_BUSY) || fightable(u, fg.sixThreat)))
  ) {
    fg.leashBack = false;
    return null;
  }
  const d = between(u, L);
  if (d > L.r) fg.leashBack = true;
  else if (d < L.r * LEASH_IN) fg.leashBack = false;
  return L;
}

// The enemy craft this one fights, or null. `doScan`: whether it looks round for a new one this step.
export function sfTarget(B, u, fg, ctx, profile, skill, doScan, leash) {
  const { squad, tgt, protectUnit = null, exactTarget = null } = ctx;
  const now = B.time,
    order = squad ? squad.order : null,
    bomber = profile.role === SHIP_ROLE.BOMBER;
  // A bomber sent at a ship keeps to it; any other fights back, but only goes looking for craft when sent at them.
  const busy =
      bomber &&
      ((tgt && !tgt.isSquad) ||
        (order === 'attack' && squad.orderTarget && !squad.orderTarget.dead && !squad.orderTarget.isSquad && !squad.direct)),
    hunts = !bomber || !!tgt?.isSquad;
  if (exactTarget && !exactTarget.dead && exactTarget.isFighter) return takeTarget(B, u, fg, exactTarget);
  if (u.withdrawing) return null;

  const call = fg.dragCall;
  if (call) {
    if (call.until <= now || !fightable(u, call.threat)) fg.dragCall = null;
    else if (!busy) return takeTarget(B, u, fg, call.threat);
  }
  // The wingman's attacker, after the time it takes to notice, and for a while once it has broken off.
  if (doScan && !protectUnit && !busy) {
    const by = pairAttacker(B, u, fg);
    if (by) {
      if (fg.mateBy !== by) {
        fg.mateBy = by;
        fg.mateAt = now;
      }
      fg.mateSeen = now;
      if (now - fg.mateAt >= skill.mateReaction) {
        fg.assist = by;
        fg.assistUntil = now + 4;
      }
    } else if (fg.mateBy && now - fg.mateSeen > 2) fg.mateBy = null;
  }
  if (fg.assist) {
    if (now < fg.assistUntil && !protectUnit && fightable(u, fg.assist) && between(u, fg.assist) < PAIR_RANGE * 1.2)
      return takeTarget(B, u, fg, fg.assist);
    fg.assist = null;
  }
  if (protectUnit) {
    if (doScan) {
      const th = findThreatFor(B, u, protectUnit, 1100);
      if (th) return takeTarget(B, u, fg, th);
      if (bomber) u.partner = null;
    } else if (fightable(u, u.partner) && Math.hypot(u.partner.x - protectUnit.x, u.partner.y - protectUnit.y) <= 1250) return u.partner;
  }

  const prefer = tgt
    ? tgt.isSquad
      ? tgt
      : null
    : !squad?.direct && order === 'attack' && squad.orderTarget?.isSquad && !squad.orderTarget.dead
      ? squad.orderTarget
      : null;
  const within = e => !leash || between(e, leash) < leash.r * (fg.leashBack ? LEASH_IN : LEASH_TAKE);
  const shooter = busy ? null : shooterOf(B, u, 2.5);
  let p = fightable(u, u.partner) ? u.partner : null,
    d = p ? between(u, p) : 0;
  if (p) {
    const far = d > (prefer && p.squad === prefer ? KEEP_RANGE * 2 : KEEP_RANGE),
      out = leash && !(p === shooter && d < 1000) && (fg.leashBack ? !within(p) : between(p, leash) > leash.r * 1.1);
    if (far || out || busy || (!hunts && p !== shooter && !(p === fg.sixThreat) && d > 900) || (doScan && !B.host.sees(u, p))) p = null;
    else if (doScan && p !== shooter && p !== fg.sixThreat && now - fg.targetAt > 4 && crowded(B, u, p, skill, true)) p = null;
  }
  if (!doScan) return (u.partner = p);

  // Whoever is shooting it, unless it is already in a closer fight.
  if (shooter && shooter !== p && (!p || (now - (fg.targetAt ?? -99) > TARGET_HOLD && between(u, shooter) < d * 1.3)))
    return takeTarget(B, u, fg, shooter);
  if (p && hunts) {
    let other = null;
    if (now - fg.targetAt > TARGET_HOLD && d > 700) other = findLocalDogfightTarget(B, u, null, 480, 0, within);
    // A chase that is not closing, and has no shot, is given up for a target nearer by.
    if (!other && now - fg.chaseAt > skill.adaptTime * 2.5) {
      if (d > 500 && d > fg.chaseGap - 60 && aheadOf(u, p) < 0.97)
        other = findLocalDogfightTarget(B, u, null, Math.min(d * 0.9, LOCAL_DOGFIGHT_RANGE), 0, e => e !== p && within(e));
      fg.chaseAt = now;
      fg.chaseGap = d;
    }
    if (other && other !== p) return takeTarget(B, u, fg, other);
  }
  if (p || !hunts) return (u.partner = p);

  // Nothing to fight: its pair's target, the best one near, the squadron it was sent at, or a squadmate's attacker.
  const head = fg.pair?.[0];
  const its = head && head !== u && !head.dead ? head.partner : null;
  if (fightable(u, its) && between(u, its) < KEEP_RANGE * 0.9 && within(its) && !crowded(B, u, its, skill))
    return takeTarget(B, u, fg, its);
  const near = findLocalDogfightTarget(
    B,
    u,
    prefer,
    tgt && !tgt.isSquad && !(fg.engageTimer > 0) ? 900 : LOCAL_DOGFIGHT_RANGE,
    fg.pairNo || 0,
    within
  );
  if (near) return takeTarget(B, u, fg, near);
  if (prefer) {
    const reach = tgt === prefer && squad?.direct ? Infinity : KEEP_RANGE;
    let best = null,
      bd = reach;
    for (const e of prefer.fighters) {
      if (!fightable(u, e) || !within(e) || crowded(B, u, e, skill)) continue;
      const ed = between(u, e);
      if (ed < bd) {
        bd = ed;
        best = e;
      }
    }
    if (best) return takeTarget(B, u, fg, best);
  }
  if (squad && !protectUnit) {
    for (const m of squad.fighters) {
      if (m === u || m.dead) continue;
      const by = shooterOf(B, m, 2.4);
      if (!by || between(u, by) > PAIR_RANGE || !within(by) || crowded(B, u, by, skill)) continue;
      // (rolled for each pair, so the two of them go together)
      if (detUnitRand(fg.pair?.[0] || u, Math.floor(now / 4), 33) < 0.4 + 0.6 * skill.teamwork) return takeTarget(B, u, fg, by);
      break;
    }
  }
  return (u.partner = null);
}

// The enemy craft this one fights in an RTS battle with flight on, or null:
// - Non-bombers break RTS tunnel vision if an enemy fighter is threatening them or close in the dogfight bubble.
// - Idle friendly/enemy squadrons scramble to intercept nearby enemy fighters instead of passively orbiting.
export function rtsTarget(B, u, fg, T) {
  const { squad, lead, tgt, idx, skill, bomber, doScan, protectUnit, exactTarget } = T;
  let dogfightTarget = null;
  if (exactTarget && !exactTarget.dead && exactTarget.isFighter) {
    dogfightTarget = exactTarget;
    u.partner = exactTarget;
  }
  const call = fg.dragCall;
  if (!dogfightTarget && call && call.until > B.time && call.threat && !call.threat.dead && !bomber) {
    dogfightTarget = call.threat;
    u.partner = call.threat;
    fg.engageTimer = Math.max(fg.engageTimer, 4);
  } else if (call && call.until <= B.time) fg.dragCall = null;
  if (!dogfightTarget && protectUnit) {
    if (doScan) {
      dogfightTarget = findThreatFor(B, u, protectUnit, 1100);
      if (dogfightTarget) u.partner = dogfightTarget;
      else if (bomber) u.partner = null;
    } else if (u.partner && !u.partner.dead && Math.hypot(u.partner.x - protectUnit.x, u.partner.y - protectUnit.y) <= 1250) {
      dogfightTarget = u.partner;
    }
  }
  if (!dogfightTarget && tgt && tgt.isSquad) {
    // Wingman pair screen across all enemy squadrons.
    if (doScan && squad && idx > 0 && (idx & 1) === 1) {
      const pairLeader = squad.fighters[idx - 1] || lead;
      dogfightTarget = findThreatFor(B, u, pairLeader, 750);
    }
    if (!dogfightTarget) {
      let partner = u.partner;
      const partnerDist = partner && !partner.dead ? Math.hypot(partner.x - u.x, partner.y - u.y) : Infinity;
      // Dynamically break RTS squad-lock if a much closer enemy fighter or immediate threat enters our bubble.
      if (doScan && !bomber && partnerDist > 560) {
        const closeThreat = findThreatFor(B, u, u, 680) || findLocalDogfightTarget(B, u, null, 540, idx);
        if (closeThreat && closeThreat !== partner) {
          partner = closeThreat;
          u.partner = partner;
        }
      }
      if (!partner || partner.dead || (partner.squad && partner.squad !== tgt && partnerDist > LOCAL_DOGFIGHT_RANGE)) {
        partner = findLocalDogfightTarget(B, u, tgt, LOCAL_DOGFIGHT_RANGE * 1.6, idx);
        if (!partner) {
          const enemies = tgt.fighters.filter(f => !f.dead);
          if (enemies.length) {
            enemies.sort((a, b) => (a.x - u.x) ** 2 + (a.y - u.y) ** 2 - ((b.x - u.x) ** 2 + (b.y - u.y) ** 2));
            partner = enemies[idx % enemies.length];
          }
        }
        u.partner = partner;
      }
      dogfightTarget = partner;
    }
  } else if (!dogfightTarget && !bomber && !u.withdrawing) {
    let partner = u.partner;
    if (partner && !partner.dead && Math.hypot(partner.x - u.x, partner.y - u.y) <= LOCAL_DOGFIGHT_RANGE) {
      dogfightTarget = partner;
    } else if (doScan) {
      const scrambleRange = fg.engageTimer > 0 || !tgt ? LOCAL_DOGFIGHT_RANGE : 900;
      const localEnemy = findThreatFor(B, u, u, scrambleRange) || findLocalDogfightTarget(B, u, null, scrambleRange, idx);
      if (localEnemy) {
        dogfightTarget = localEnemy;
        u.partner = localEnemy;
        fg.engageTimer = Math.max(fg.engageTimer, 4.0);
      } else {
        u.partner = null;
      }
    }
  }

  // Wingman teamwork ("clear my six"): a craft with nothing to fight goes after whoever is shooting a squadmate. With
  // its difficulty's teamwork chance (rolled every 2 seconds, not every scan) it also drops its own target for one
  // sitting on a squadmate's tail, so chasing one craft of a pair brings the other onto yours.
  const helping = doScan && squad && squad.fighters && squad.fighters.length > 1 && !bomber && !u.withdrawing;
  const teamPlay = helping && !!dogfightTarget && detUnitRand(u, Math.floor(B.time / 2), 33) < skill.teamwork;
  if (helping && (!dogfightTarget || teamPlay)) {
    const pairMate = squad.fighters[idx ^ 1] || lead;
    const mates = pairMate && pairMate !== u && !pairMate.dead ? [pairMate, ...squad.fighters] : squad.fighters;
    const curD = dogfightTarget ? Math.hypot(dogfightTarget.x - u.x, dogfightTarget.y - u.y) : Infinity;
    for (const mate of mates) {
      if (!mate || mate === u || mate.dead) continue;
      if (!dogfightTarget && B.time - mate.hitAt >= 2.4) continue;
      const sixThreat = findThreatFor(B, u, mate, skill.clearSixRange || 750);
      if (sixThreat && sixThreat !== dogfightTarget && Math.hypot(sixThreat.x - u.x, sixThreat.y - u.y) < curD * 1.3) {
        dogfightTarget = sixThreat;
        u.partner = sixThreat;
        fg.engageTimer = Math.max(fg.engageTimer, 4.5);
        break;
      }
    }
  }
  return dogfightTarget;
}

// The ship (or squadron) a craft goes for with no craft to fight: a squadron's craft attack the ship they were sent at even
// while its leader is off in a fight, but not one outside their leash, or on their way back inside it.
export function shipOfSquad(u, fg, T) {
  const { squad, lead, leash } = T;
  const ship = !T.tgt && u !== lead && lead.partner && squad.order === 'attack' ? squad.orderTarget : null;
  const near = ship && !ship.dead && !ship.isSquad && between(u, ship) < ship.hitRadius + (fg.state === STATE.ATTACK_RUN ? 2200 : 900);
  const tgt = near ? ship : T.tgt;
  return tgt && !tgt.isSquad && leash && (fg.leashBack || between(tgt, leash) > leash.r + tgt.hitRadius) ? null : tgt;
}
