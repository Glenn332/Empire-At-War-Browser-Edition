// The Starfighter modes' cutscene camera: a small set of framed shots, and a director that picks one for each moment.
// Only this page's camera: what happens is decided by the battle (sfending.js, sffleet.js), and the
// shots only choose where to look from, so each player of a multiplayer battle may see it from a different seat.
//
// A shot is { style, unit, other, radius, side, at, dur } (unit: what it is about; other: what lies beyond it). Styles:
//   orbit   a slow turn round the subject, pushing out a little (the old cutscene camera)
//   flyby   the camera waits ahead of the subject and to one side, low, and turns to watch it go past
//   belly   under the hull, looking forward along it as it slides overhead (for a big ship)
//   crane   from close on the hull, rising and drawing back until all of it is in view
//   track   behind the subject, following, looking past it at `other` (a fighter against the burning ship)
//   pair    over the subject's shoulder to `other`: it in the foreground, `other` filling the back
//   arrive  beside the way a ship comes out of hyperspace (x, y, z, heading: where it comes out), looking down it: it
//           streaks in past the camera and slows ahead of it
//   under   below where a big ship comes out of hyperspace (x, y, z, heading), looking up along its way: it comes in
//           over the camera and slides away across the frame
//   push    a slow straight move from `from` to `to`, looking at `look` (places), easing in and out
//   dolly   a steady slide along a line of ships (`a` to `b`, places), off to one side of it and looking across it
//   shoulder over the subject's bridge, looking past it at `other` (a ship, or `look`, a place), easing a little closer
// Places are z-up, as the battle's are.

const ease = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const sizeOf = u => Math.max(14, u?.hitA || u?.visualRadius || 90);
// Seen: still on the map (a ship that has jumped out, or is not yet in, is not).
export const seen = u => u && !u.dead && !(u.hyper && (u.hyper.out ? u.hyper.f >= 40 : !u.hyper.shown));

// Where the subject is now, or, when it is gone, where it was last (kept on the shot).
function place(shot, u, key) {
  const was = (shot[key] ||= u ? { x: u.x, y: u.y, z: u.z || 0, h: u.heading || 0 } : { x: shot.x || 0, y: shot.y || 0, z: shot.z || 0, h: shot.heading || 0 });
  if (u && !u.dead && !(u.hyper && u.hyper.out && u.hyper.f >= 40)) Object.assign(was, { x: u.x, y: u.y, z: u.z || 0, h: u.heading || 0 });
  return was;
}

// A slow drift, as of a camera held rather than fixed: a few units, unhurried.
function sway(t, r) {
  const k = Math.min(18, r * 0.02);
  return { x: Math.sin(t * 0.7) * k, y: Math.sin(t * 0.53 + 1.3) * k, z: Math.sin(t * 0.61 + 2.1) * k * 0.6 };
}

// Places the camera for `shot`, `t` seconds into it.
export function frameShot(cam, shot, t) {
  const u = shot.style === 'arrive' || shot.style === 'under' || shot.style === 'push' || shot.style === 'dolly' ? null : shot.unit,
    p = place(shot, u, '_at'),
    r = shot.radius || sizeOf(u),
    side = shot.side || 0.65,
    s = Math.sign(side) || 1,
    dur = Math.max(0.5, shot.dur || 4),
    k = ease(t / dur),
    fx = Math.cos(p.h),
    fy = Math.sin(p.h),
    lx = -fy * s,
    ly = fx * s,
    w = sway(t, r);
  let cx, cy, cz, tx, ty, tz;
  switch (shot.style) {
    case 'flyby': {
      // Waits where the subject will pass (ahead along its course when the shot began) and turns to follow it by.
      const a = (shot._from ||= { x: p.x, y: p.y, z: p.z, h: p.h }),
        speed = Math.max(u?.speed || 0, r * 0.15),
        ahead = speed * dur * 0.55 + r * 0.8,
        ax = Math.cos(a.h),
        ay = Math.sin(a.h);
      cx = a.x + ax * ahead - ay * s * r * 1.15;
      cy = a.y + ay * ahead + ax * s * r * 1.15;
      cz = a.z - r * 0.18;
      tx = p.x + fx * r * 0.3;
      ty = p.y + fy * r * 0.3;
      tz = p.z;
      break;
    }
    case 'arrive': {
      const back = r * 2.4 + 80;
      cx = p.x - fx * back + lx * (r * 0.95 + 40);
      cy = p.y - fy * back + ly * (r * 0.95 + 40);
      cz = p.z + r * 0.3 + 15;
      tx = p.x + fx * r * 0.8;
      ty = p.y + fy * r * 0.8;
      tz = p.z;
      break;
    }
    case 'under': {
      // (the ship's middle passes a little above the camera's height plus its own hull's)
      cx = p.x - fx * r * 0.35 + lx * r * 0.3;
      cy = p.y - fy * r * 0.35 + ly * r * 0.3;
      cz = p.z - r * 0.55 - 30;
      tx = p.x + fx * r * (1.1 + 0.3 * k);
      ty = p.y + fy * r * (1.1 + 0.3 * k);
      tz = p.z + r * 0.05;
      break;
    }
    case 'push': {
      const a = shot.from,
        b = shot.to,
        l = shot.look;
      cx = a.x + (b.x - a.x) * k;
      cy = a.y + (b.y - a.y) * k;
      cz = a.z + (b.z - a.z) * k;
      tx = l.x;
      ty = l.y;
      tz = l.z;
      break;
    }
    case 'dolly': {
      // A steady pace from end to end (eased only at the very ends), the camera off the line by `off` and above it.
      const a = shot.a,
        b = shot.b,
        q = 0.08 + 0.84 * (0.15 * k + 0.85 * Math.min(1, t / dur)),
        dx = b.x - a.x,
        dy = b.y - a.y,
        dl = Math.hypot(dx, dy) || 1,
        nx = (-dy / dl) * s,
        ny = (dx / dl) * s,
        off = shot.off || 3000,
        mx = a.x + dx * q,
        my = a.y + dy * q,
        mz = a.z + (b.z - a.z) * q;
      cx = mx + nx * off;
      cy = my + ny * off;
      cz = mz + off * 0.28;
      tx = mx + (dx / dl) * off * 0.25;
      ty = my + (dy / dl) * off * 0.25;
      tz = mz;
      break;
    }
    case 'shoulder': {
      const o = shot.look || (seen(shot.other) || shot._o ? place(shot, shot.other, '_o') : { x: p.x + fx * 6000, y: p.y + fy * 6000, z: p.z }),
        dx = o.x - p.x,
        dy = o.y - p.y,
        dl = Math.hypot(dx, dy) || 1,
        back = r * (1.45 - 0.45 * k),
        slide = r * (0.2 + 0.3 * k);
      // (closing on the hull and sliding along it as it goes)
      cx = p.x - (dx / dl) * back + (-dy / dl) * s * slide;
      cy = p.y - (dy / dl) * back + (dx / dl) * s * slide;
      cz = p.z + r * 0.42 + 20;
      tx = o.x;
      ty = o.y;
      tz = (o.z || 0) + r * 0.1;
      break;
    }
    case 'belly': {
      // Below the hull and off to one side, sliding aft as the ship goes over, looking up at its middle and bow.
      const along = r * (0.9 - 1.3 * k);
      cx = p.x + fx * along + lx * r * 0.85;
      cy = p.y + fy * along + ly * r * 0.85;
      cz = p.z - r * 0.5;
      tx = p.x + fx * r * 0.35;
      ty = p.y + fy * r * 0.35;
      tz = p.z + r * 0.08;
      break;
    }
    case 'crane': {
      const d = r * (1.05 + 1.4 * k) + 60,
        ang = p.h + Math.PI * side + t * 0.03;
      cx = p.x + Math.cos(ang) * d;
      cy = p.y + Math.sin(ang) * d;
      cz = p.z + r * (0.05 + 0.55 * k);
      tx = p.x;
      ty = p.y;
      tz = p.z;
      break;
    }
    case 'track': {
      // Behind and above the subject, looking past it at `other` (or on along its course).
      const o = seen(shot.other) || shot._o ? place(shot, shot.other, '_o') : null,
        back = r * 7 + 40;
      cx = p.x - fx * back + lx * r * 1.6;
      cy = p.y - fy * back + ly * r * 1.6;
      cz = p.z + r * 1.8 + 8;
      tx = o ? p.x + (o.x - p.x) * 0.35 : p.x + fx * r * 12;
      ty = o ? p.y + (o.y - p.y) * 0.35 : p.y + fy * r * 12;
      tz = o ? p.z + ((o.z || 0) - p.z) * 0.35 : p.z;
      break;
    }
    case 'pair': {
      // From beyond the subject, on the far side from `other`: the subject large in front, `other` behind it.
      const o = seen(shot.other) || shot._o ? place(shot, shot.other, '_o') : { x: p.x + fx * 2000, y: p.y + fy * 2000, z: p.z },
        dx = p.x - o.x,
        dy = p.y - o.y,
        dl = Math.hypot(dx, dy) || 1,
        back = r * 3.2 + 30 + t * r * 0.05;
      cx = p.x + (dx / dl) * back + (-dy / dl) * s * r * 1.2;
      cy = p.y + (dy / dl) * back + (dx / dl) * s * r * 1.2;
      cz = p.z + r * 0.7;
      tx = p.x + (o.x - p.x) * 0.25;
      ty = p.y + (o.y - p.y) * 0.25;
      tz = p.z + ((o.z || 0) - p.z) * 0.25;
      break;
    }
    default: {
      // orbit
      const ang = p.h + Math.PI * side + t * 0.06,
        d = r * 1.55 + 160 + t * r * 0.02;
      cx = p.x + Math.cos(ang) * d;
      cy = p.y + Math.sin(ang) * d;
      cz = p.z + r * 0.42 + 40;
      tx = p.x;
      ty = p.y;
      tz = p.z;
    }
  }
  cam.position.set(cx + w.x, cy + w.y, cz + w.z);
  cam.up.set(0, 0, 1);
  cam.lookAt(tx, ty, tz);
}

// The styles that suit a subject: a big ship is best from under it or rising from its hull, a small one from its path
// or following it.
export function stylesFor(u) {
  const r = sizeOf(u);
  if (u?.isFighter) return ['flyby', 'track', 'pair'];
  if (r > 900) return ['belly', 'crane', 'orbit', 'pair'];
  return ['crane', 'flyby', 'orbit', 'pair', 'belly'];
}

// Something happening worth a cut, near `at` (a place) or anywhere: a starfighter in a fight (with an enemy close on
// it), else one flying. Returns [it, what it is fighting] or null. `skip` is what the cutscene already shows.
export function actionNear(world, at, skip = null, within = 6000) {
  let best = null,
    score = -Infinity;
  for (const u of world.units) {
    if (!u.isFighter || !seen(u) || skip?.has(u) || !u.player || u.player.id < 0) continue;
    const d = at ? Math.hypot(u.x - at.x, u.y - at.y) : 0;
    if (d > within) continue;
    let foe = null,
      fd = 900;
    for (const o of world.units) {
      if (!o.isFighter || !seen(o) || o.player?.team === u.player.team) continue;
      const e = Math.hypot(o.x - u.x, o.y - u.y, (o.z || 0) - (u.z || 0));
      if (e < fd) {
        fd = e;
        foe = o;
      }
    }
    const s = (foe ? 2000 - fd : 0) - d * 0.2;
    if (s > score) {
      score = s;
      best = [u, foe];
    }
  }
  return best;
}

// What to cut to once a shot's subject has gone (jumped out, or been destroyed and its wreck burned out) with time
// still left: a fight near where it was, flown past; else nothing (the shot holds on the place). `left` is the time
// the shot had left.
export function followUp(world, shot, left) {
  const at = shot._at;
  const near = actionNear(world, at, null, 6000);
  if (!near) return null;
  return { at: 0, unit: near[0], other: near[1], radius: sizeOf(near[0]), side: -(shot.side || 0.65), style: near[1] ? 'track' : 'flyby', dur: left, insert: true };
}

// Fills out a cutscene's shots: each gets a style (one not used just before, so no two cuts in a row look alike) and a
// length; a long shot of one subject is cut in two, the second half from another angle; and where a shot is long
// enough, a starfighter fight nearby is cut in before it ends, with the subject behind (`track` or `pair`).
// `end` is when the cutscene ends. Returns the new list.
export function directShots(world, shots, end) {
  const out = [];
  let last = null,
    n = 0;
  const pick = (u, avoid) => {
    const list = stylesFor(u).filter(s => s !== avoid);
    return list[n++ % list.length];
  };
  const skip = new Set(shots.map(s => s.unit).filter(Boolean));
  shots.forEach((s, i) => {
    const until = i + 1 < shots.length ? shots[i + 1].at : end,
      len = until - s.at;
    const first = { ...s, style: s.style || pick(s.unit, last), dur: len };
    last = first.style;
    out.push(first);
    if (len >= 5.5 && s.unit) {
      // the middle of a long shot: a fight nearby, with the subject beyond it
      const near = actionNear(world, s.unit, skip, 5000);
      const cut = s.at + len * 0.42;
      first.dur = cut - s.at;
      if (near) {
        out.push({ at: cut, unit: near[0], other: s.unit, radius: sizeOf(near[0]), side: -first.side || 0.6, style: n++ % 2 ? 'pair' : 'track', dur: Math.min(2.6, len * 0.3), insert: true });
        const back = cut + Math.min(2.6, len * 0.3);
        const again = { ...s, at: back, style: pick(s.unit, first.style), side: -(s.side || 0.65), dur: until - back, _at: null };
        last = again.style;
        out.push(again);
      } else {
        const again = { ...s, at: cut, style: pick(s.unit, first.style), side: -(s.side || 0.65), dur: until - cut, _at: null };
        last = again.style;
        out.push(again);
      }
    }
  });
  return out;
}

// The opening of a battle, as the pilots of `team` see it, `dur` seconds long (sfmode.js MODE_RULES). Each side
// sees its own fleet first. Fleet Battle: the place their first ship comes out, wide; the other side's fleet arriving;
// then each command ship coming in. Flash Action: the same, but ending on their squadrons coming in with the enemy
// beyond. Deep Strike: the raiders see the target far off, their squadrons drop in, and one of them heads for
// it; the defenders see their target close, its escort, and the raiders dropping in with the target behind. A shot
// with `pick` chooses its subject when it starts (what has arrived by then).
export function openingShots(world, mode, team, dur) {
  const sides = [...mode.teamState.values()],
    mine = sides.find(s => s.team === team) || sides[0],
    theirs = sides.find(s => s !== mine);
  const arriving = st =>
    world.units
      .filter(u => !u.dead && !u.isFighter && u.player?.team === st?.team && u.hyper && !u.hyper.out)
      .sort((a, b) => (a.hyper.holdUntil || 0) - (b.hyper.holdUntil || 0));
  const where = u => ({ x: u.hyper?.tx ?? u.x, y: u.hyper?.ty ?? u.y, z: u.z || 0, heading: u.hyper?.h ?? u.heading });
  // a starfighter of a side that is in view (just out of its jump, or flying), the nearest to `near`
  const craftOf = (st, near) => {
    let best = null,
      d = Infinity;
    for (const u of world.units) {
      if (!u.isFighter || u.player?.team !== st?.team || !seen(u)) continue;
      const e = near ? Math.hypot(u.x - near.x, u.y - near.y) : 0;
      if (e < d) {
        d = e;
        best = u;
      }
    }
    return best;
  };
  const wideOn = (u, side) => ({ ...where(u), radius: sizeOf(u), side, style: 'arrive' });
  // the next of a side's squadrons to come out of its jump (or the last that has), to watch it come in
  const nextIn = st => {
    let best = null,
      soon = Infinity;
    for (const u of world.units) {
      if (!u.isFighter || u.dead || u.player?.team !== st?.team || !u.hyper || u.hyper.out || u.hyper.shown) continue;
      const t = Math.max(0, (u.hyper.holdUntil || 0) - world.time) - u.hyper.f / 30;
      if (t < soon) {
        soon = t;
        best = u;
      }
    }
    return best ? { ...where(best), radius: 70, style: 'arrive' } : null;
  };
  const closeOn = (u, side) => ({ unit: u, side, style: sizeOf(u) > 900 ? 'belly' : 'crane' });
  const s = mine?.index ? -1 : 1;
  // When a ship comes out of its jump, from now (seconds).
  const outAt = u => (u?.hyper ? Math.max(0, (u.hyper.holdUntil || world.time) - world.time) + (35 - u.hyper.f) / 30 : 0);
  // (the first cut waits for the side's first ship to have come out of its jump)
  const ownFirst = mode.kind === 'deep_strike' ? null : arriving(mine)[0];
  const at = [0, Math.min(dur * 0.45, Math.max(dur * 0.3, outAt(ownFirst) + 1.4)), dur * 0.62];
  const timed = list => list.map((q, i) => ({ ...q, at: at[i], dur: (at[i + 1] ?? dur) - at[i] }));

  if (mode.kind === 'deep_strike') {
    const def = mine?.attacking ? theirs : mine,
      target = def?.target || def?.transports?.find(u => u && !u.dead),
      guard = def?.frigates?.find(u => u && !u.dead);
    if (!target) return timed([{ x: 0, y: 0, z: 0, heading: 0, radius: 900, style: 'orbit' }]);
    if (mine?.attacking)
      return timed([
        { unit: target, radius: sizeOf(target) * 2.6, side: 0.75 * s, style: 'orbit' },
        { pick: () => nextIn(mine) || { unit: craftOf(mine, mine.stageAnchor), side: 0.6 * s, style: 'flyby' } },
        { pick: () => ({ unit: craftOf(mine, target), other: target, side: -0.6 * s, style: 'track' }) }
      ]);
    return timed([
      closeOn(target, 0.6 * s),
      guard ? { unit: guard, side: -0.7 * s, style: 'flyby' } : { unit: target, side: -0.7 * s, style: 'orbit' },
      { pick: () => nextIn(theirs) || { unit: craftOf(theirs, target), other: target, side: 0.6 * s, style: 'pair' } }
    ]);
  }
  const own = arriving(mine),
    foe = arriving(theirs);
  if (mode.kind === 'bf2_fleet_battle' && own.length) return fleetOpening(world, mode, mine, theirs, own, foe, dur, s, { where, outAt, craftOf });
  const first = own[0],
    other = foe[0];
  const list = [];
  list.push(first ? wideOn(first, 0.3 * s) : { x: mine?.anchor?.x || 0, y: mine?.anchor?.y || 0, z: 0, heading: mine?.anchor?.heading || 0, radius: 900, side: 0.3 * s, style: 'orbit' });
  list.push(other ? { unit: other, side: -0.65 * s, style: sizeOf(other) > 900 ? 'crane' : 'flyby' } : { pick: () => ({ unit: craftOf(theirs), side: -0.6 * s, style: 'flyby' }) });
  list.push({ pick: () => ({ ...(nextIn(mine) || { unit: craftOf(mine, mine?.stageAnchor), style: 'flyby' }), side: 0.6 * s }) });
  return timed(list);
}

// Fleet Battle's opening (sffleetbattle.js bf2Launch: the fleets come in over about 8 s, biggest first, then the
// command ships one side's after the other's): a slow push in over the middle of the battle space with the battle
// beyond already burning; a slide along our ships as they come in; over the bridge of one of ours at the enemy coming
// in; from under our command ship as it comes in over the camera (the enemy's seen over our shoulder); then our
// fighters going past, into the pilots' own jump. Each beat falls back on what there is.
function fleetOpening(world, mode, mine, theirs, own, foe, dur, s, { where, outAt, craftOf }) {
  const w = world,
    cx = (w.min.x + w.max.x) / 2,
    cy = (w.min.y + w.max.y) / 2,
    home = mine?.stageAnchor || { x: cx - s * (w.max.x - w.min.x) * 0.4, y: cy },
    hx = cx - home.x,
    hy = cy - home.y,
    shots = [];
  // 1. the sector, before: from our side of it towards the middle, the far side's battle beyond
  shots.push({ style: 'push', at: 0, from: { x: home.x + hx * 0.2, y: home.y + hy * 0.2, z: 900 }, to: { x: home.x + hx * 0.42, y: home.y + hy * 0.42, z: 650 }, look: { x: cx + hx * 0.5, y: cy + hy * 0.5, z: 0 }, radius: 1 });
  // 2. roll call: a slide along the line of the ships of ours that come in while it lasts
  const t2 = Math.min(2.6, dur * 0.18),
    t3 = Math.min(t2 + 4, dur * 0.45),
    rolling = own.filter(u => u.sfSlot?.cls !== 'command' && outAt(u) >= t2 - 0.5 && outAt(u) <= t3 + 0.5).map(where);
  if (rolling.length) {
    const a = rolling[0],
      b = rolling.reduce((f, q) => (Math.hypot(q.x - a.x, q.y - a.y) < 12000 && Math.hypot(q.x - a.x, q.y - a.y) > Math.hypot(f.x - a.x, f.y - a.y) ? q : f), a),
      len = Math.hypot(b.x - a.x, b.y - a.y);
    const end = len > 1500 ? b : { x: a.x - Math.sin(a.heading) * 4000, y: a.y + Math.cos(a.heading) * 4000, z: a.z };
    shots.push({ style: 'dolly', at: t2, a, b: end, off: Math.max(2200, Math.min(5000, Math.hypot(end.x - a.x, end.y - a.y) * 0.55)), side: s, radius: 1 });
  } else shots.push({ ...where(own[0]), style: 'arrive', at: t2, radius: sizeOf(own[0]), side: 0.3 * s });
  // our command ship, and theirs, in the order they come
  const cmdOf = list => list.find(u => u.sfSlot?.cls === 'command');
  const ours = cmdOf(own),
    their = cmdOf(foe),
    big = u => u && !u.isFighter && !u.dead && u.sfSlot?.cls !== 'command',
    bridge = () => own.filter(big).filter(u => outAt(u) < 0.5).sort((a, b) => sizeOf(b) - sizeOf(a))[0] || own.find(big),
    enemyBig = () => foe.filter(big).filter(u => outAt(u) < 0.5).sort((a, b) => sizeOf(b) - sizeOf(a))[0] || foe.find(big);
  const beats = [ours && { u: ours, mine: true }, their && { u: their, mine: false }].filter(Boolean).sort((a, b) => outAt(a.u) - outAt(b.u));
  // 3. the enemy, over our shoulder (until the first command ship's beat)
  let at = t3;
  const passFrom = Math.max(at + 2, dur - 2.2);
  const firstBeat = beats.length ? Math.min(passFrom - 1, Math.max(at + 2, outAt(beats[0].u) - 1)) : passFrom;
  if (firstBeat - at >= 1.5) {
    shots.push({ style: 'shoulder', at, pick: () => { const u = bridge(), o = enemyBig(); return u ? { unit: u, other: o, side: s } : null; } });
    // (and when there is long to wait, the enemy's biggest ship from below as it comes on)
    if (firstBeat - at > 6.5) shots.push({ style: 'belly', at: at + 3.8, pick: () => { const u = enemyBig(); return u ? { unit: u, style: 'belly', side: -s } : null; } });
  }
  at = firstBeat;
  // 4. the command ships: ours from under it, theirs over the shoulder of ours (or of another big ship)
  for (const b of beats) {
    if (at >= passFrom - 1) break;
    const from = Math.max(at, Math.min(passFrom - 1, outAt(b.u) - 1));
    if (b.mine) shots.push({ ...where(b.u), style: 'under', at: from, radius: sizeOf(b.u), side: 0.6 * s });
    else {
      const look = where(b.u);
      shots.push({ style: 'shoulder', at: from, look, pick: () => { const u = (ours && !ours.dead && !(ours.hyper && !ours.hyper.shown) ? ours : null) || bridge(); return u ? { unit: u, look, side: -s } : null; } });
    }
    at = from + 2.2;
  }
  // 5. our fighters going in
  shots.push({ at: passFrom, pick: () => { const u = craftOf(mine, theirs?.stageAnchor || { x: cx, y: cy }); return u ? { unit: u, style: 'track', other: enemyBig(), side: 0.5 * s } : null; } });
  shots.sort((a, b) => a.at - b.at);
  return shots.map((q, i) => ({ ...q, dur: (shots[i + 1]?.at ?? dur) - q.at }));
}
