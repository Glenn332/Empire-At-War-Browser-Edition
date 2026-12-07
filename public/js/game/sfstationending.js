// The end of a Deep Strike against a Starbase that the defenders won: their warships jump in beside it, the raiders'
// squadrons break off, form up on a way out and jump away a squadron at a time, then the ship that brought them, and
// the last shot is of the Starbase, still standing.
// Called from starfighterending.js with `this` the mode. What happens is decided in the simulation (simRandom only),
// so every page of a multiplayer battle sees the same. The battle's result, scores and counts are settled before it
// starts (the mode scores nothing once there is a winner), and the Starbase takes no harm meanwhile.

import { simRandom } from './simrandom.js';
import { HYPER } from './sim.js';

// How long the scene runs (seconds), and when its parts come.
export const STATION_TIME = 18;
// When each warship's jump starts (they show some 1.2 s later), the biggest last.
const ARRIVE_AT = [0.3, 1.2, 2.4];
// The raiders: when the first squadron may jump, the last one at the latest, and the time between craft of one.
const FIRST_OUT = 3.6,
  LAST_OUT = 9,
  CRAFT_GAP = 0.1,
  // (and never two squadrons within this of each other)
  SQUAD_GAP = 0.45;
// How far a squadron makes for its way out before it jumps, and how near its heading must be to that.
const RALLY = 4000,
  RALLY_ARC = 0.6;
// Room kept between a warship and anything else where it comes out, and along the way it comes in.
const GAP = 300,
  PATH_GAP = 160;
// The warships that come, by their side's slots, in the order they arrive.
const SLOTS = ['cruiser', 'cruiser', 'capital'];

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const sizeOf = u => Math.max(90, u.hitA || u.visualRadius || 90);

export function stationEnding(E, out, winSt, loseSt) {
  const w = this.world,
    station = winSt.target;
  if (!station || station.dead) return false;
  E.duration = STATION_TIME;
  out.winText = 'RAID DEFEATED';
  out.loseText = 'ALL SQUADRONS WITHDRAWING';
  station.sfInvincible = true;
  const sR = Math.max(station.hitA || 0, station.hitB || 0, (station.visualRadius || 600) * 0.8);
  // The way the raiders go: from the Starbase toward where they came from.
  const home = loseSt.stageAnchor || loseSt.anchor || { x: 0, y: 0 };
  let ax = home.x - station.x,
    ay = home.y - station.y;
  const al = Math.hypot(ax, ay) || 1;
  ax /= al;
  ay /= al;
  const S = (E.station = { squads: [], arrivals: [], next: 0 });

  // The warships: each where it has room, and comes in clear of everything.
  const taken = [];
  SLOTS.forEach((slot, k) => {
    const name = this.slotFallbackName(winSt, slot) ? this.pickFor(winSt, slot) : null,
      hull = name && this.hullOf(name);
    if (!hull) return;
    const p = arrivalPlace.call(this, station, sR, ax, ay, hull, taken);
    if (!p) return;
    const u = this.spawnCapital(winSt.owner, name, p.x, p.y, p.heading, 1.0, slot === 'capital' ? 'capital' : 'frigate', false, { exact: true });
    if (!u) return;
    u.sfReinforcement = true;
    const r = Math.max(hull.hx, u.hitA || 0),
      fx = Math.cos(p.heading),
      fy = Math.sin(p.heading);
    taken.push({ x: p.x, y: p.y, r, heading: p.heading, B: Math.max(hull.hy, u.hitB || 0), x0: p.x - fx * HYPER.far, y0: p.y - fy * HYPER.far, x1: p.x + fx * r, y1: p.y + fy * r });
    w.startHyperspace(u);
    u.hyper.holdUntil = w.time + ARRIVE_AT[k];
    S.arrivals.push(u);
  });

  // The raid is fought under fog: the raiders' sight round the Starbase (deepstrike.js dsReveal, which a joined page
  // copies) is widened to take in the warships and the last of the way they come in, so they see them arrive.
  const R = this.dsReveal;
  if (R) {
    const seenIn = HYPER.far - HYPER.gone[HYPER.show] + 600;
    for (const t of taken) R.r = Math.max(R.r, Math.hypot(t.x - R.x, t.y - R.y) + t.r + seenIn);
  }
  // and the defenders see the raiders go, all the way to where they came from
  this.dsEndReveal = { team: winSt.team.id, x: station.x, y: station.y, r: Math.hypot(home.x - station.x, home.y - station.y) + RALLY + 3000 };
  this.syncReveal?.();

  // The raiders' squadrons break off: each makes for a way out, away from the Starbase and toward home.
  const squads = w.squads.filter(q => !q.dead && q.player?.team === loseSt.team);
  for (const q of squads) for (const f of [...q.fighters]) if (!f.dead && f.hyper && !f.hyper.shown) w.leaveMap(f);
  const going = squads.filter(q => !q.dead && q.fighters.some(f => !f.dead && !f.hyper?.out));
  going.forEach((q, k) => {
    for (const f of q.fighters) if (!f.dead) w.clearPossessedEntity(f.id);
    q.direct = null;
    const lead = q.fighters.find(f => !f.dead && !f.hyper) || q.fighters.find(f => !f.dead);
    let dx = lead.x - station.x,
      dy = lead.y - station.y;
    const dl = Math.hypot(dx, dy) || 1;
    dx = dx / dl + ax;
    dy = dy / dl + ay;
    const d = Math.hypot(dx, dy) || 1;
    dx /= d;
    dy /= d;
    const r = this.clearPoint(lead.x + dx * RALLY, lead.y + dy * RALLY, Math.atan2(dy, dx), 400);
    q.sfLeash = { x: r.x, y: r.y, z: lead.z || 0, r: 700 };
    const n = going.length;
    S.squads.push({ q, x: r.x, y: r.y, from: FIRST_OUT + (k / n) * 2.5, by: FIRST_OUT + 1.5 + ((k + 1) / n) * (LAST_OUT - FIRST_OUT - 1.5), gone: false });
  });
  // The defenders' squadrons stay by the Starbase rather than chase them.
  for (const q of w.squads)
    if (!q.dead && q.player?.team === winSt.team) q.sfLeash = { x: station.x, y: station.y, z: station.z || 0, r: sR + 1500 };

  // The cameras: the first warship coming in, the biggest, a squadron leaving, and the Starbase.
  const first = S.arrivals[0],
    big = S.arrivals[S.arrivals.length - 1];
  if (first) {
    const t = taken[0];
    out.shots.push({ at: 0, style: 'arrive', unit: first, x: t.x, y: t.y, z: first.z || 0, heading: t.heading, radius: sizeOf(first) });
  }
  if (big && big !== first) out.shots.push({ at: 3.6, unit: big, radius: sizeOf(big), side: 0.7 });
  const sq = S.squads[Math.floor(S.squads.length / 2)];
  const craft = sq?.q.fighters.find(f => !f.dead && !f.hyper);
  if (craft) out.shots.push({ at: out.shots.length ? 6.4 : 0, unit: craft, radius: 45, side: -0.75, follow: true });
  // (from far enough off to see all of it)
  out.shots.push({ at: out.shots.length ? STATION_TIME - 4.6 : 0, style: 'orbit', unit: station, radius: sR * 1.6, side: -0.65 });
  return true;
}

// Once a step of the ending: a squadron jumps once it is on its way out (or when its time is up).
export function stationTick(E) {
  const S = E.station;
  if (!S) return;
  for (const s of S.squads) {
    if (s.gone || E.time < s.from || E.time < S.next) continue;
    const q = s.q,
      lead = q.dead ? null : q.fighters.find(f => !f.dead && !f.hyper);
    if (!lead) {
      s.gone = true;
      continue;
    }
    const off = Math.abs(wrap(Math.atan2(s.y - lead.y, s.x - lead.x) - lead.heading)),
      near = Math.hypot(s.x - lead.x, s.y - lead.y) < RALLY * 0.75;
    if (E.time < s.by && !(off < RALLY_ARC && !near) && !(near && off < Math.PI / 2)) continue;
    s.gone = true;
    S.next = E.time + SQUAD_GAP;
    let at = E.time;
    for (const f of q.fighters)
      if (!f.dead && !f.hyper) {
        E.cues.push({ at, unit: f, jump: true });
        at += CRAFT_GAP;
      }
    E.cues.sort((a, b) => a.at - b.at);
  }
}

// Where a warship of half length hull.hx and half width hull.hy comes out beside the Starbase, on the raiders' side of
// it, broadside to them: room round it, and a clear way in along its heading (the whole jump, as it is seen). Null
// when there is nowhere.
function arrivalPlace(station, sR, ax, ay, hull, taken) {
  const w = this.world,
    base = Math.atan2(ay, ax),
    A = hull.hx,
    B = hull.hy;
  const others = w.units.filter(o => !o.dead && !o.isFighter && !o.isPad && (o.hitA || o.visualRadius));
  for (const ring of [900, 1800, 3000, 4500, 6500])
    for (const da of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2]) {
      const a = base + da + (simRandom() - 0.5) * 0.15,
        r = sR + A + ring,
        x = station.x + Math.cos(a) * r,
        y = station.y + Math.sin(a) * r;
      if (x < w.min.x + A + 300 || x > w.max.x - A - 300 || y < w.min.y + A + 300 || y > w.max.y - A - 300) continue;
      // broadside to the raiders, coming in from one side or the other (and not quite in line)
      const side = simRandom() < 0.5 ? 1 : -1;
      for (const s of [side, -side]) {
        const heading = a + (s * Math.PI) / 2 + (simRandom() - 0.5) * 0.3;
        if (arrivalClear.call(this, x, y, heading, A, B, others, taken)) return { x, y, heading };
      }
    }
  return null;
}

// How far a point is from the segment (x0, y0) to (x1, y1).
function toSegment(px, py, x0, y0, x1, y1) {
  const k = Math.max(0, Math.min(1, ((px - x0) * (x1 - x0) + (py - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2 || 1)));
  return Math.hypot(x0 + (x1 - x0) * k - px, y0 + (y1 - y0) * k - py);
}

// Whether a ship coming out at (x, y) along `heading` has room there, and a clear way in.
function arrivalClear(x, y, heading, A, B, others, taken) {
  const fx = Math.cos(heading),
    fy = Math.sin(heading),
    far = HYPER.far,
    x0 = x - fx * far,
    y0 = y - fy * far,
    x1 = x + fx * A,
    y1 = y + fy * A;
  // how far a point is from the way in
  const fromWay = (px, py) => toSegment(px, py, x0, y0, x1, y1);
  for (const o of others) {
    const r = Math.max(o.hitA || 0, o.hitB || 0, (o.visualRadius || 0) * 0.8),
      at = o.hyper && !o.hyper.out ? { x: o.hyper.tx, y: o.hyper.ty } : o;
    if (Math.hypot(at.x - x, at.y - y) < r + A + GAP) return false;
    if (fromWay(at.x, at.y) < r + B + PATH_GAP) return false;
  }
  for (const t of taken) {
    if (Math.hypot(t.x - x, t.y - y) < t.r + A + GAP) return false;
    if (fromWay(t.x, t.y) < t.r + B + PATH_GAP) return false;
    // (nor where it comes out in the way of one that came before it)
    if (toSegment(x, y, t.x0, t.y0, t.x1, t.y1) < A + t.B + PATH_GAP) return false;
  }
  for (const b of this.mapBlocks?.() || []) if (Math.hypot(b.x - x, b.y - y) < b.r + A + GAP) return false;
  if (this.blocksAlong && this.blocksAlong(x0, y0, x1, y1, B + PATH_GAP).length) return false;
  return true;
}
