// The shots of the Fleet Battle cutscenes. openingBeats and endingBeats list what a pilot is shown, by side and result.
// Each beat picks a ship and some kinds of shot (F, below) when it starts, and planShot chooses between them.
//
// planShot tries every camera place those kinds offer, works out where the ships will be during the shot, and keeps the
// best one. A place inside or next to a hull is never used. A ship in front of the subject counts against a place, and so
// does a subject too small to see. This only moves the page's own camera, so each player of a multiplayer battle has
// their own shots, and the battle is not changed.
//
// A shot made here is { style: 'move', unit or at0, ride, r, a, b, la, lb, to, mix, fov, curve, dur }: the camera goes from
// `a` to `b`, places in the subject's own frame ([forward, to its left, up], in lengths of `r`, half its hull), riding with
// it (`ride`) or standing by the place it had as the shot began, and looks at `la` to `lb` in the same frame, `mix` of the
// way toward `to` (a ship or a place). `fov` is the lens, from and to, in degrees of height.

import { travelOf } from './sfarrival.js';
import { floorAt } from './sffloor.js';

const DEG = Math.PI / 180;
const FRAMES = 30; // a jump's frames a second (sim.js HYPER)
const BRAKED = 45; // the frame of a jump in at which the ship has braked;
const COAST = 731; // it still glides this far from there,
const GLIDE = 8.125; // at this much a frame, easing off from
const EASE_FROM = 120,
  LAST = 150;
export const FLEET_ENDING = 18; // how long the Fleet Battle ending runs (s)
const BARS = 0.78; // the share of the picture's height between the two black bars
const WIDE = 2.2; // the lenses are chosen for a picture this wide; a narrower one gets a wider lens
const CLEAR = 45; // the camera keeps at least this far from any hull,
const CLEAR_SHARE = 0.05; // and this share of the hull's half length

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
export const halfOf = u => Math.max(u?.isFighter ? 5 : 14, u?.hitA || u?.visualRadius || 90);

// How far along a move is, `x` (0 to 1) through its time: it moves from the first frame to the last, a little
// faster in the middle. `settle` starts fast and slows down. Past the end each goes on at its last speed.
export function along(x, curve) {
  if (curve === 'settle') return x < 1 ? 1 - 0.85 * (1 - x) ** 2.2 - 0.15 * (1 - x) : 1 + (x - 1) * 0.15;
  return x < 1 ? 0.6 * x + 0.4 * smooth(x) : 1 + (x - 1) * 0.6;
}

// How far short of its place a ship still is at frame `f` of its jump in.
function short(f) {
  if (f >= LAST) return 0;
  if (f >= EASE_FROM) return (GLIDE * (LAST - f) ** 2) / (2 * (LAST - EASE_FROM));
  if (f >= BRAKED) return GLIDE * (EASE_FROM - f) + (GLIDE * (LAST - EASE_FROM)) / 2;
  return COAST + (BRAKED - f) * 420;
}

const arriving = u => u.hyper && !u.hyper.out;
export const hidden = u => u.hyper && (u.hyper.out ? u.hyper.f < BRAKED + 1 && !travelOf(u).slow : !u.hyper.shown);

// When a ship is first seen coming out of its jump, in seconds from now (0: it is in the battle).
export function shownIn(u, now) {
  const h = u.hyper;
  if (!h || h.out || h.shown) return 0;
  return Math.max(0, (h.holdUntil || now) - now) + Math.max(0, travelOf(u).shown - h.f / FRAMES);
}

// Where ship `u` will be `t` seconds from now: { x, y, z, h }. One coming in or leaving is taken where it glides, never on
// the streak itself.
export function placeIn(u, t, now, out = {}) {
  const H = u.hyper,
    way = H && travelOf(u);
  out.z = u.z || 0;
  if (way?.slow) {
    const p = way.place(u, t);
    out.h = H.h;
    out.x = p.x;
    out.y = p.y;
    return out;
  }
  if (H) {
    const f = H.out ? H.f - t * FRAMES : H.f + Math.max(0, t - Math.max(0, (H.holdUntil || now) - now)) * FRAMES,
      d = Math.min(COAST, short(f)) * (H.out ? 1 : -1);
    out.h = H.h;
    out.x = H.tx + Math.cos(H.h) * d;
    out.y = H.ty + Math.sin(H.h) * d;
    return out;
  }
  out.h = u.heading || 0;
  const v = u.speed || 0;
  out.x = u.x + Math.cos(out.h) * v * t;
  out.y = u.y + Math.sin(out.h) * v * t;
  return out;
}

// A ship's box about its middle: half length, half width, half height, and the height of its middle.
export function boxOf(u, mode) {
  const A = halfOf(u),
    B = u.hitB || A * 0.45,
    H = mode?.hullHeight && u.hitA ? mode.hullHeight(u) : null;
  return { A, B, H: H ? Math.max(4, H.h) : B * 0.6, z0: H ? H.z0 : 0 };
}

// Where the shot's subject is, for the camera. One on the streak of its jump is taken where the glide begins, so the
// camera is not dragged after it; one that has leapt or been lost, where it was. Its heading is followed gently, so a
// craft's own turns do not swing the camera.
function follow(shot, t) {
  const u = shot.unit,
    p = shot.at0 || { x: u.x, y: u.y, z: u.z || 0, h: u.heading || 0 };
  let was = shot._at;
  if (!was) was = shot._at = { x: p.x, y: p.y, z: p.z || 0, h: p.h || 0, t };
  if (!u || u.dead) return was;
  const H = u.hyper && !travelOf(u).slow ? u.hyper : null;
  if (H?.out && H.f < BRAKED + 1) return was;
  const dt = clamp(t - was.t, 0, 0.1);
  was.t = t;
  was.z = u.z || 0;
  if (H && !H.out && H.f < BRAKED) {
    was.h = H.h;
    was.x = H.tx - Math.cos(H.h) * COAST;
    was.y = H.ty - Math.sin(H.h) * COAST;
    return was;
  }
  was.x = u.x;
  was.y = u.y;
  was.h = wrap(was.h + wrap((u.heading || 0) - was.h) * (1 - Math.exp(-dt / (u.isFighter ? 0.9 : 0.4))));
  return was;
}

const spot = (p, h, o, r) => {
  const c = Math.cos(h),
    s = Math.sin(h);
  return [p.x + (c * o[0] - s * o[1]) * r, p.y + (s * o[0] + c * o[1]) * r, p.z + o[2] * r];
};

// The lens for a picture `aspect` wide to its height.
export const lens = (fov, aspect) => (2 * Math.atan(Math.tan((fov * DEG) / 2) * clamp(Math.sqrt(WIDE / (aspect || WIDE)), 0.9, 1.3))) / DEG;

// The camera for a planned shot, `t` seconds into it: { eye, look, fov }. `subject` and `target` give its places when the
// shot is only being planned.
export function moveAt(shot, t, subject = null, target = null) {
  if (shot.style === 'release') return releaseAt(shot, t);
  const r = shot.r,
    q = along(t / Math.max(0.5, shot.dur || 4), shot.curve),
    now = subject || follow(shot, t),
    base = shot.ride ? now : (shot.base ||= { x: now.x, y: now.y, z: now.z, h: now.h });
  const eye = spot(base, base.h, mix3(shot.a, shot.b, Math.min(1.35, q)), r),
    look = spot(now, now.h, mix3(shot.la, shot.lb, clamp(q, 0, 1)), r),
    to = shot.to && (target || lastOf(shot, shot.to));
  if (to) {
    const m = shot.mix[0] + (shot.mix[1] - shot.mix[0]) * smooth(q);
    look[0] += (to.x - look[0]) * m;
    look[1] += (to.y - look[1]) * m;
    look[2] += ((to.z || 0) - look[2]) * m;
  }
  return { eye, look, fov: shot.fov[0] + (shot.fov[1] - shot.fov[0]) * clamp(q, 0, 1) };
}

// Where the other ship of a shot is, or was when it was last there.
function lastOf(shot, o) {
  const H = o.hyper,
    // (one still on the streak of its jump is taken where its glide begins)
    streak = H && !H.out && H.f < BRAKED && !travelOf(o).slow,
    at = streak ? { x: H.tx - Math.cos(H.h) * COAST, y: H.ty - Math.sin(H.h) * COAST } : arriving(o) && !H.shown ? { x: H.tx, y: H.ty } : o,
    was = (shot._to ||= { x: at.x, y: at.y, z: o.z || 0 });
  if (!o.dead && (streak || !hidden(o))) Object.assign(was, { x: at.x, y: at.y, z: o.z || 0 });
  return was;
}

// The pilot's own craft at the end of a battle: the camera starts where it was (`eye0`, looking along `dir0`, at speed
// `v`), slows down, rises a little and watches the craft fly on.
const TURN = 0.4; // the most the camera turns after it (radians)
const CARRY = 2.0; // about how long (s) the camera takes to stop
function releaseAt(shot, t) {
  const u = shot.unit,
    was = (shot._at ||= { x: u.x, y: u.y, z: u.z || 0 }),
    k = CARRY * (1 - Math.exp(-t / CARRY)),
    up = 26 * smooth(t / 3) + 5 * t,
    eye = [shot.eye0[0] + shot.v[0] * k, shot.eye0[1] + shot.v[1] * k, shot.eye0[2] + shot.v[2] * k + up];
  // (its turns are followed late, or a craft that turns hard near the camera swings the view round)
  const dt = clamp(t - (shot._t || 0), 0, 0.1),
    f = 1 - Math.exp(-dt / 0.5);
  shot._t = t;
  if (!u.dead && !hidden(u) && dt > 0) {
    const go = [Math.cos(u.heading || 0) * Math.cos(u.pitch || 0), Math.sin(u.heading || 0) * Math.cos(u.pitch || 0), Math.sin(u.pitch || 0)],
      way = (shot._v ||= [...shot.v]);
    ['x', 'y', 'z'].forEach((k, i) => {
      way[i] += (go[i] * (u.speed || 0) - way[i]) * f;
      was[k] += way[i] * dt + ((u[k] || 0) - was[k]) * f;
    });
  }
  // (it turns after the craft, but only so far: one that breaks away hard is let out of the picture)
  const to = [was.x - eye[0], was.y - eye[1], was.z - eye[2]],
    far = Math.hypot(...to) || 1,
    off = Math.acos(clamp((to[0] * shot.dir0[0] + to[1] * shot.dir0[1] + to[2] * shot.dir0[2]) / far, -1, 1)),
    m = smooth(t / 2.2) * Math.min(1, TURN / Math.max(0.01, off)),
    way = mix3(shot.dir0, to.map(q => q / far), m);
  return { eye, look: eye.map((q, i) => q + way[i] * 500), fov: shot.fov0 + (30 - shot.fov0) * smooth(t / 2.6) };
}

// --- The kinds of shot. Each gives camera places round a subject w half lengths wide and h high (both halves), on either
// side of it (s).
const F = {
  // It comes out of its jump straight at the camera, and glides past it.
  headon: (w, h, s) => [
    { a: [1.75, s * (w + 0.28), -0.1 - h * 0.4], b: [1.6, s * (w + 0.4), 0.02], la: [0.35, 0, 0], lb: [0.1, 0, 0], fov: [46, 40] },
    { a: [2.2, s * (w + 0.55), h + 0.18], b: [2.0, s * (w + 0.7), h + 0.1], la: [0.3, 0, 0], lb: [0, 0, 0], fov: [42, 36] }
  ],
  // It comes past the camera from behind and brakes ahead of it.
  past: (w, h, s) => [
    { a: [-2.0, s * (w + 0.4), h + 0.15], b: [-1.8, s * (w + 0.55), h + 0.35], la: [0.6, 0, 0], lb: [0.3, 0, 0], fov: [48, 42] },
    { a: [-1.5, s * (w + 0.35), -h - 0.2], b: [-1.6, s * (w + 0.6), -h - 0.05], la: [0.7, 0, 0], lb: [0.3, 0, 0], fov: [52, 44] }
  ],
  // From under where it comes out.
  over: (w, h, s) => [
    { a: [0.35, s * w * 0.6, -h - 0.4], b: [0.15, s * w * 0.8, -h - 0.5], la: [0.9, 0, -0.1], lb: [0.9, 0, 0.05], fov: [58, 50] },
    { a: [1.2, s * w * 0.5, -h - 0.5], b: [1.0, s * w * 0.9, -h - 0.55], la: [0.2, 0, 0], lb: [0.4, 0, 0], fov: [55, 46] }
  ],
  // Off its bow.
  bow: (w, h, s) => [
    { ride: true, a: [1.9, s * (w + 0.55), -0.12], b: [1.5, s * (w + 0.75), 0.02], la: [0.2, 0, 0], lb: [0.1, 0, 0], fov: [34, 31] },
    { ride: true, a: [2.6, s * (w + 0.3), 0.3], b: [2.1, s * (w + 0.55), 0.18], la: [0.1, 0, 0], lb: [0.1, 0, 0], fov: [30, 27] }
  ],
  // Close along its side.
  flank: (w, h, s) => [
    { ride: true, a: [-1.0, s * (w + 0.4), h * 0.5 + 0.05], b: [0.45, s * (w + 0.55), h * 0.5 + 0.12], la: [0.25, 0, 0], lb: [0.95, 0, 0], fov: [48, 42] },
    { ride: true, a: [0.9, s * (w + 0.45), h + 0.1], b: [-0.5, s * (w + 0.6), h + 0.16], la: [0.1, 0, 0], lb: [-0.45, 0, 0], fov: [48, 42] }
  ],
  // Rising from beside it until all of it is in view.
  rise: (w, h, s) => [
    { ride: true, a: [-1.0, s * (w + 0.5), -0.1], b: [-1.7, s * (w + 1.0), 0.75], la: [0.2, 0, 0], lb: [0.15, 0, 0], fov: [44, 40] },
    { ride: true, a: [0.9, s * (w + 0.7), -0.15], b: [1.3, s * (w + 1.5), 0.7], la: [0, 0, 0], lb: [0, 0, 0], fov: [42, 40] }
  ],
  // From far off through a long lens, which makes the battle behind it look near.
  tele: (w, h, s) => [
    { ride: true, a: [3.6, s * 5.6, 0.5], b: [2.6, s * 6.0, 0.7], la: [0, 0, 0], lb: [0, 0, 0], fov: [19, 18] },
    { ride: true, a: [-3.2, s * 5.4, 0.9], b: [-4.0, s * 5.0, 0.7], la: [0, 0, 0], lb: [0, 0, 0], fov: [19, 18] },
    { ride: true, a: [5.6, s * 2.6, 0.2], b: [5.2, s * 3.4, 0.35], la: [0, 0, 0], lb: [0, 0, 0], fov: [19, 18] }
  ],
  // Over its hull at another ship beyond.
  shoulder: (w, h, s) => [
    { ride: true, a: [-1.5, s * (w + 0.12), h + 0.4], b: [-1.2, s * (w + 0.3), h + 0.36], la: [1, 0, 0], lb: [1, 0, 0], mix: [0.75, 0.9], fov: [38, 34], cut: true },
    { ride: true, a: [-0.4, s * (w + 0.75), h + 0.3], b: [-0.2, s * (w + 0.6), h + 0.34], la: [1, 0, 0], lb: [1, 0, 0], mix: [0.75, 0.9], fov: [38, 34], cut: true }
  ],
  // Beside a ship about to leave. The camera stays where it is.
  left: (w, h, s) => [
    { a: [-1.35, s * (w + 0.45), h + 0.2], b: [-1.1, s * (w + 0.8), h + 0.45], la: [0.6, 0, 0], lb: [1.2, 0, 0], fov: [46, 44] },
    { a: [-0.7, s * (w + 0.7), 0], b: [-0.5, s * (w + 1.1), h + 0.15], la: [0.5, 0, 0], lb: [1.4, 0, 0], fov: [48, 46] }
  ],
  // Beside a starfighter, near enough to see the pilot's craft: ahead of it looking back, or behind it looking on.
  wing: (w, h, s) => [
    { ride: true, a: [3.5, s * 2.7, 0.7], b: [2.0, s * 3.5, 1.0], la: [0, 0, 0], lb: [-0.4, 0, 0], fov: [40, 38], craft: true },
    { ride: true, a: [-5.0, s * 2.5, 1.5], b: [-3.6, s * 3.0, 1.2], la: [2.5, 0, 0], lb: [3, 0, 0], fov: [46, 44], craft: true }
  ]
};
export const FAMILIES = Object.keys(F);

// Every candidate of `families` for subject `u`; `to` is the ship or place beyond, for those that look at one.
export function candidates(u, mode, families, { to = null, dur = 4, curve, leaves = false } = {}) {
  const b = boxOf(u, mode),
    out = [];
  for (const f of families)
    for (const s of [1, -1])
      for (const c of F[f](b.B / b.A, b.H / b.A, s)) {
        if (c.mix && !to) continue;
        out.push({ style: 'move', family: f, mode, unit: u, r: b.A, dur, ...c, leaves, side: s, to: c.mix ? to : null, curve });
      }
  return out;
}

// A camera at `eye` looking at `look`: gives how far ahead of it a place is (d), and how far across (x) and up (y) the
// picture, -1 to 1 between its edges and the black bars.
export function view(eye, look, fov, aspect) {
  let fx = look[0] - eye[0],
    fy = look[1] - eye[1],
    fz = look[2] - eye[2];
  const l = Math.hypot(fx, fy, fz) || 1;
  fx /= l;
  fy /= l;
  fz /= l;
  const g = Math.hypot(fx, fy) || 1e-6,
    rx = fy / g,
    ry = -fx / g,
    // (up: right crossed with forward)
    ux = ry * fz,
    uy = -rx * fz,
    uz = rx * fy - ry * fx,
    tan = Math.tan((fov * DEG) / 2);
  return (x, y, z, out = {}) => {
    const dx = x - eye[0],
      dy = y - eye[1],
      dz = z - eye[2];
    out.d = dx * fx + dy * fy + dz * fz;
    const n = Math.max(1, out.d) * tan;
    out.x = (dx * rx + dy * ry) / (n * aspect);
    out.y = (dx * ux + dy * uy + dz * uz) / (n * BARS);
    return out;
  };
}

// How far a place is outside a ship's box, at p (0: inside it).
export function outside(x, y, z, p, b) {
  const c = Math.cos(p.h),
    s = Math.sin(p.h),
    dx = x - p.x,
    dy = y - p.y;
  return Math.hypot(Math.max(0, Math.abs(dx * c + dy * s) - b.A), Math.max(0, Math.abs(dy * c - dx * s) - b.B), Math.max(0, Math.abs(z - p.z - b.z0) - b.H));
}

// Whether the line from e to q passes through a ship's box at p (a smaller one: a hull fills little of its corners).
function hides(e, q, p, b) {
  const c = Math.cos(p.h),
    s = Math.sin(p.h);
  let lo = 0,
    hi = 1;
  for (const [o, d, r] of [
    [(e[0] - p.x) * c + (e[1] - p.y) * s, (q[0] - e[0]) * c + (q[1] - e[1]) * s, b.A * 0.85],
    [(e[1] - p.y) * c - (e[0] - p.x) * s, (q[1] - e[1]) * c - (q[0] - e[0]) * s, b.B * 0.7],
    [e[2] - p.z - b.z0, q[2] - e[2], b.H * 0.7]
  ]) {
    if (Math.abs(d) < 1e-6) {
      if (Math.abs(o) > r) return false;
      continue;
    }
    const t0 = (-r - o) / d,
      t1 = (r - o) / d;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
    if (lo > hi) return false;
  }
  return true;
}

const STEPS = [0, 0.3, 0.65, 1];
const SWING = 0.26; // the fastest the camera may turn without losing favour (radians a second)
const _q = {},
  _v = {};

// What the camera must keep clear of: every ship, station and rock that is there or will be.
// `at` is where each will be at STEPS of the next `dur` seconds, worked out once for all the places a shot tries.
export function solids(world, dur, mode = world.starfighterMode) {
  const out = [],
    now = world.time;
  for (const o of world.units) {
    if (o.dead || o.isFighter || o.isSquad || o.isPad || !((o.hitA || o.visualRadius || 0) > 12)) continue;
    if (o.type?.bool?.('Is_Nebula') || o.type?.bool?.('Is_Ion_Storm')) continue;
    out.push({ u: o, b: boxOf(o, mode), in: shownIn(o, now), at: STEPS.map(k => placeIn(o, k * dur, now)) });
  }
  return out;
}

// Whether ship `o`, coming in between `t0` and `t1`, streaks through (x, y, z) on its way to p.
function inItsWay(o, p, e, t0, t1) {
  if (!arriving(o.u) || o.in < t0 || o.in > t1) return false;
  const c = Math.cos(p.h),
    s = Math.sin(p.h),
    dx = e[0] - p.x,
    dy = e[1] - p.y,
    back = -(dx * c + dy * s);
  return back > 0 && back < 6000 && Math.abs(dy * c - dx * s) < o.b.B + 60 && Math.abs(e[2] - p.z - o.b.z0) < o.b.H + 60;
}

// How good a candidate is for the `dur` seconds from now (higher is better; -Infinity: it cannot be used).
// `sun` is the way to the light: a ship seen from its dark side is hard to make out.
export function judge(world, shot, all, aspect = 16 / 9, sun = null) {
  const u = shot.unit,
    now = world.time,
    mode = world.starfighterMode,
    b = boxOf(u, mode),
    from = shownIn(u, now);
  let score = 0,
    n = 0,
    was = null;
  // (at a portal the camera stands still by where the ship will rest, and the ship comes through to it)
  const way = travelOf(u),
    gate = way.gate && (arriving(u) || u.hyper?.out || shot.leaves) ? way.gate : null;
  if (gate && arriving(u) && !shot.craft) shot.ride = false;
  // (a ship leaving through one is looked at, not the empty space beyond the portal)
  if (gate && !arriving(u) && shot.family === 'left') shot.la = shot.lb = [0, 0, 0];
  if (!shot.ride) shot.base = placeIn(u, gate ? (arriving(u) ? 99 : 0) : from + 0.4, now);
  for (let i = 0; i < STEPS.length; i++) {
    const t = shot.dur * STEPS[i],
      p = placeIn(u, t, now),
      to = shot.to && placeIn(shot.to, t, now, _q),
      cam = moveAt(shot, t, p, to),
      e = cam.eye,
      there = t >= from - 0.05,
      d0 = Math.hypot(e[0] - p.x, e[1] - p.y, e[2] - p.z),
      see = view(e, cam.look, lens(cam.fov, aspect), aspect),
      parts = [0, 0.7, -0.7].map(f => spot(p, p.h, [f, 0, b.z0 / b.A], b.A));
    if (e[2] < floorAt(world, e[0], e[1])) return -Infinity;
    // (a view that swings round fast, as when a ship goes by close overhead, is hard to follow)
    const aim = cam.look.map((q, k) => q - e[k]),
      far = Math.hypot(...aim) || 1;
    if (was) score -= Math.max(0, Math.acos(clamp((aim[0] * was[0] + aim[1] * was[1] + aim[2] * was[2]) / far, -1, 1)) / ((STEPS[i] - STEPS[i - 1]) * shot.dur) - SWING) * 10;
    was = aim.map(q => q / far);
    if (gate && (e[0] - gate.x) * gate.nx + (e[1] - gate.y) * gate.ny < b.A * (arriving(u) ? 0.2 : 0.7)) return -Infinity;
    for (const o of all) {
      const at = o.at[i];
      if (outside(e[0], e[1], e[2], at, o.b) < (u.isFighter ? 60 : CLEAR + o.b.A * CLEAR_SHARE)) return -Infinity;
      if (o.u === u) continue;
      if (inItsWay(o, at, e, -0.5, shot.dur + 0.2)) return -Infinity;
      if (there && o.in <= t) for (const q of parts) if (hides(e, q, at, o.b)) score -= 1.6;
      if (to && o.u !== shot.to && hides(e, [to.x, to.y, to.z], at, o.b)) score -= 1;
      const D = Math.hypot(e[0] - at.x, e[1] - at.y, e[2] - at.z);
      see(at.x, at.y, at.z + o.b.z0, _v);
      const inView = _v.d > 0 && Math.abs(_v.x) < 1.05 && Math.abs(_v.y) < 1.05,
        big = o.b.A / Math.max(1, D);
      // (a hull nearer than the subject, large in the picture, takes the eye from it; the battle beyond it is good)
      if (inView && D < d0 && big > 0.12 && o.u !== shot.to) score -= (0.8 + big) * (Math.abs(_v.x) < 0.45 && Math.abs(_v.y) < 0.6 ? 2 : 1);
      else if (inView && D > d0 && big > 0.03) score += !shot.craft ? 0.04 : big > 0.3 ? -0.5 : 0.1 + big * 0.6; // (nor may a hull behind a starfighter fill the picture)
    }
    if (!there) continue;
    // the subject's size and place in the picture
    let x0 = 9,
      x1 = -9,
      y0 = 9,
      y1 = -9,
      ahead = 0;
    for (const e of [-1, 1])
      for (const j of [-1, 1])
        for (const m of [-1, 1]) {
          const q = spot(p, p.h, [e, (j * b.B) / b.A, (b.z0 + m * b.H) / b.A], b.A);
          see(q[0], q[1], q[2], _v);
          if (_v.d <= b.A * 0.02) continue;
          ahead++;
          x0 = Math.min(x0, _v.x);
          x1 = Math.max(x1, _v.x);
          y0 = Math.min(y0, _v.y);
          y1 = Math.max(y1, _v.y);
        }
    n++;
    if (sun) score -= Math.max(0, 0.15 - ((e[0] - p.x) * sun[0] + (e[1] - p.y) * sun[1] + (e[2] - p.z) * sun[2]) / (d0 || 1)) * 1.1;
    if (ahead < 3) {
      score -= 4;
      continue;
    }
    const cx = clamp(x0, -1, 1),
      cX = clamp(x1, -1, 1),
      cy = clamp(y0, -1, 1),
      cY = clamp(y1, -1, 1);
    if (shot.cut) {
      // (a shot past it at another ship: it takes up a third of the picture at most, and does not cover the other)
      score -= Math.max(0, ((cX - cx) * (cY - cy)) / 4 - 0.3) * 5;
      if (to && hides(e, [to.x, to.y, to.z], p, b)) score -= 2.5;
      // (and the other is large enough to be what the shot is about)
      if (to) score -= Math.max(0, 0.18 - halfOf(shot.to) / (Math.hypot(e[0] - to.x, e[1] - to.y, e[2] - to.z) * Math.tan((lens(cam.fov, aspect) * DEG) / 2) * aspect)) * 9;
      continue;
    }
    const size = Math.max((cX - cx) / 2, (cY - cy) / 2),
      want = shot.craft ? 0.24 : 0.5;
    score -= Math.max(0, want - size) * 4 + Math.max(0, Math.hypot((cx + cX) / 2, (cy + cY) / 2) - 0.35) * 2;
    if (ahead === 8 && x1 - x0 < 2.2) score += 0.3; // (all of it in the picture)
  }
  return n ? score : -1;
}

// The best shot those `families` give of `u` for the `dur` seconds from now, or null when none will do (`least`). `avoid`:
// families shown lately, less liked. `rand` is any number maker: the page's own.
export function planShot(world, u, families, { to = null, dur = 4, aspect, avoid = null, rand = Math.random, curve, leaves = false, sun = null, least = -6 } = {}) {
  const all = solids(world, dur);
  let best = null,
    top = least;
  for (const c of candidates(u, world.starfighterMode, families, { to, dur, curve, leaves })) {
    const s = judge(world, c, all, aspect, sun) + rand() * 0.7 - (avoid?.has(c.family) ? 0.9 : 0);
    if (s > top) {
      top = s;
      best = c;
    }
  }
  return best;
}

// A wide shot of a place: on a slow slide round it, `far` off, from whichever way shows the most of `want` (ships) with
// the least in the way. `close`: how much of the way it closes in (less than 0: draws back).
export function planWide(world, at, want, { far = 4500, dur = 4, aspect = 16 / 9, fov = [32, 29], rand = Math.random, slide = 0.16, close = 0, curve } = {}) {
  const all = solids(world, dur);
  let best = null,
    top = -Infinity;
  for (let i = 0; i < 14; i++)
    for (const q of [0.08, 0.24, 0.42])
      for (const s of [1, -1]) {
        const ang = ((i + rand() * 0.6) / 14) * 2 * Math.PI,
          n = 1 - close,
          shot = {
            style: 'move',
            family: 'wide',
            ride: true,
            at0: { x: at.x, y: at.y, z: at.z || 0, h: 0 },
            r: far,
            a: [Math.cos(ang), Math.sin(ang), q],
            b: [Math.cos(ang + s * slide) * n, Math.sin(ang + s * slide) * n, q * 1.15 * n],
            la: [0, 0, 0],
            lb: [0, 0, 0],
            fov,
            dur,
            curve
          };
        let score = rand() * 0.4;
        for (let j = 0; j < STEPS.length; j++) {
          const t = STEPS[j] * dur,
            cam = moveAt(shot, t, shot.at0),
            e = cam.eye,
            see = view(e, cam.look, lens(cam.fov, aspect), aspect);
          if (e[2] < floorAt(world, e[0], e[1])) score -= 50;
          for (const o of all) {
            const p = o.at[j],
              size = o.b.A / Math.max(1, Math.hypot(e[0] - p.x, e[1] - p.y, e[2] - p.z));
            if (outside(e[0], e[1], e[2], p, o.b) < CLEAR + o.b.A * CLEAR_SHARE || inItsWay(o, p, e, -0.5, dur + 0.2)) score -= 50;
            see(p.x, p.y, p.z + o.b.z0, _v);
            if (_v.d < 0 || Math.abs(_v.x) > 0.95 || Math.abs(_v.y) > 0.95) continue;
            if (want.includes(o.u)) score += o.in <= t ? 0.35 * Math.min(1, size * 6) : 0;
            else if (size > 0.35) score -= 0.9;
          }
        }
        if (score > top) {
          top = score;
          best = shot;
        }
      }
  return best;
}

// --- What the cutscenes tell.

const isShip = u => u && !u.dead && !u.isFighter && !u.isSquad && u.hitA > 0;
const here = u => isShip(u) && !hidden(u);
const bySize = (a, b) => halfOf(b) - halfOf(a);
// Where a ship is, or will be once it is in.
const rest = u => (arriving(u) ? { x: u.hyper.tx, y: u.hyper.ty, z: u.z || 0 } : { x: u.x, y: u.y, z: u.z || 0 });
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
// Whether one is not far above the other: a shot from one over the other would look straight down.
const level = (a, b) => Math.abs((a.z || 0) - (b.z || 0)) < 0.6 * Math.hypot(a.x - b.x, a.y - b.y);
function middle(list) {
  const m = { x: 0, y: 0, z: 0 },
    n = list.length || 1;
  for (const p of list.map(rest)) for (const k of ['x', 'y', 'z']) m[k] += p[k] / n;
  return m;
}

// The ships of one side's fleet, biggest first. (On a joined page a ship is known by its marks, not by its lane.)
export const fleetOf = (world, team) => world.units.filter(u => isShip(u) && u.player?.team === team && (u.sfSlot || u.sfSetPiece)).sort(bySize);

// Pairs to look from one to the other: a ship of `ours` with one of `theirs` well in view beyond it, best first.
function facing(ours, theirs) {
  const out = [];
  for (const u of ours)
    for (const o of theirs) {
      const d = gap(u, o);
      if (d < halfOf(u) * 1.8 + halfOf(o) || d > 14000 || !level(u, o)) continue;
      const ahead = Math.cos(wrap(Math.atan2(o.y - u.y, o.x - u.x) - (u.heading || 0)));
      out.push({ u, o, s: Math.min(0.3, halfOf(o) / d) * 4 + ahead + halfOf(u) / 3000 });
    }
  return out.sort((a, b) => b.s - a.s);
}

// A starfighter of `team` flying near a ship, as level and straight as there is; one just out of its jump is preferred.
function craftOf(world, team) {
  let best = null,
    top = -Infinity;
  const ships = world.units.filter(here);
  for (const u of world.units) {
    if (!u.isFighter || u.dead || hidden(u) || u.hyper?.out || u.player?.team !== team) continue;
    let near = 9000;
    for (const s of ships) near = Math.min(near, gap(s, u) - halfOf(s));
    if (near < 120) continue;
    const s = -Math.abs(near - 900) / 1500 + (u.hyper ? 2 : 0) - Math.abs(u.pitch || 0) * 2 - Math.abs(u.roll || 0);
    if (s > top) {
      top = s;
      best = u;
    }
  }
  return best;
}

// The first of these tries that gives a shot.
function firstOf(tries) {
  for (const f of tries) {
    const s = f();
    if (s) return s;
  }
  return null;
}

// A shot of one of these kinds, tried in any order, those shown lately last: whichever is first to give a good one.
function anyOf(world, u, kinds, o) {
  const rand = o.rand || Math.random,
    order = kinds.map(k => ({ k, n: rand() + (o.avoid?.has(k) ? 1 : 0) })).sort((a, b) => a.n - b.n);
  return firstOf(order.map(q => () => planShot(world, u, [q.k], { ...o, least: -0.8 })));
}

// Each beat's length, from its start to the next one's (the last to `end`).
function timed(beats, end) {
  beats.sort((a, b) => a.at - b.at);
  beats.forEach((b, i) => (b.dur = (beats[i + 1]?.at ?? end) - b.at));
  return beats;
}

// The opening for the pilots of `team`, `dur` seconds from now (sfmode.js beginLiveBattle): our first ship, more of our
// fleet, the enemy, each command ship as it comes, and our starfighters. Each beat is { name, at, dur, plan(opts), whose,
// ship }: `whose` is 'ours' or 'theirs', and `ship` a command ship to be named. `commands` is the command ships' ids,
// because a copy of the battle on a page does not have a ship's class. Null when our fleet is not on this page.
export function openingBeats(world, mode, team, dur, commands = []) {
  const sides = [...mode.teamState.values()],
    mine = sides.find(s => s.team === team) || sides[0],
    theirs = sides.find(s => s !== mine),
    now = world.time,
    seenIn = (u, at = now) => shownIn(u, at),
    soon = (a, b) => seenIn(a) - seenIn(b),
    own = fleetOf(world, mine?.team).sort(soon),
    foe = fleetOf(world, theirs?.team).sort(soon);
  if (!own.length) return null;
  const isCommand = u => commands.includes(u.id);
  const line = own.filter(u => !isCommand(u)),
    first = line[0] || own[0],
    out = [];
  const add = (name, at, whose, plan, ship) => out.push({ name, at, whose, plan, ship });
  // (a ship that comes in slowly is watched until most of it is through)
  const way = travelOf(first),
    t1 = way.slow ? clamp(seenIn(first) + (way.done - way.shown) * 0.8, 3.4, 8) : clamp(seenIn(first) + 3.1, 3.4, 5.4);
  add('first', 0, 'ours', o => firstOf([() => anyOf(world, first, ['headon', 'past', 'over'], o), () => planShot(world, first, ['headon', 'past', 'over'], o), () => planShot(world, first, ['rise', 'tele'], o)]));
  // (the command ships' beats, and the starfighters', are worked back from the end)
  const last = Math.max(t1 + 2.6, dur - 2.8),
    beats = [own.find(isCommand), foe.find(isCommand)].filter(Boolean).map(u => ({ u, in: seenIn(u) })).sort((a, b) => a.in - b.in),
    cmdAt = beats.length ? clamp(beats[0].in - 0.9, t1 + 2.5, last - 1.5) : null,
    until = cmdAt ?? last,
    t2 = until - t1 > 5.4 ? t1 + clamp((until - t1) * 0.48, 2.7, 4.2) : null;
  add('build', t1, 'ours', o => {
    const due = line.filter(u => u !== first && !u.dead && seenIn(u, world.time) > 0 && seenIn(u, world.time) < o.dur - 0.4),
      list = due.length > 1 ? due : line.filter(here);
    if (!list.length) return null;
    // the biggest about to come in, close, with the others beyond it
    const next = due.filter(u => seenIn(u, world.time) > 0.25 && seenIn(u, world.time) < 1.7).sort(bySize).slice(0, 3);
    const one = firstOf(next.map(u => () => anyOf(world, u, ['past', 'headon', 'rise', 'tele'], o)));
    if (one) return one;
    // the ships coming in nearest to one another
    const near = list.map(u => list.filter(q => gap(rest(q), rest(u)) < 5500)).sort((a, b) => b.length - a.length)[0].slice(0, 5),
      at = middle(near);
    return planWide(world, at, near, { ...o, far: clamp(Math.max(...near.map(u => gap(rest(u), at) + halfOf(u))) * 1.5, 2200, 6000), fov: [36, 32], close: 0.06 });
  });
  if (t2 !== null)
    add('enemy', t2, 'theirs', o => {
      const A = own.filter(here),
        B = foe.filter(here).sort(bySize),
        alone = B.slice(0, 3).map(u => () => anyOf(world, u, ['bow', 'tele', 'headon'], o));
      return firstOf([
        ...((o.rand || Math.random)() < 0.5 ? alone : []),
        ...facing(A, B.slice(0, 6)).slice(0, 4).map(q => () => planShot(world, q.u, ['shoulder'], { ...o, to: q.o, least: -1.2 })),
        ...B.slice(0, 3).map(u => () => planShot(world, u, ['bow', 'tele'], o))
      ]);
    });
  // (with no command ships there is time for one more: one of our big ships, close)
  if (cmdAt === null && t2 !== null && last - t2 > 5.6)
    add('line', t2 + (last - t2) * 0.52, 'ours', o => firstOf(own.filter(here).sort(bySize).slice(0, 4).map(u => () => planShot(world, u, ['flank', 'bow', 'rise'], o))));
  beats.forEach((b, i) => {
    const at = i ? clamp(b.in - 0.9, cmdAt + 1.8, last - 1) : cmdAt,
      ours = b.u.player?.team === mine.team;
    if (at >= last - 0.9) return;
    add('command', at, ours ? 'ours' : 'theirs', o =>
      firstOf([
        ...(ours ? [] : facing(own.filter(here), [{ ...rest(b.u), hitA: b.u.hitA, is: b.u }]).slice(0, 3).map(q => () => planShot(world, q.u, ['shoulder'], { ...o, to: q.o.is, least: -1.2 }))),
        () => anyOf(world, b.u, ours ? ['over', 'headon', 'past'] : ['headon', 'tele', 'past'], o),
        () => planShot(world, b.u, ours ? ['over', 'headon'] : ['headon', 'tele', 'past'], o),
        () => planShot(world, b.u, ['past', 'rise', 'tele'], o)
      ]), b.u);
  });
  add('fighters', last, 'ours', o => {
    const u = craftOf(world, mine.team);
    return firstOf([() => u && planShot(world, u, ['wing'], o), ...own.filter(here).sort(bySize).slice(0, 3).map(s => () => planShot(world, s, ['flank', 'rise'], o))]);
  });
  return timed(out, dur);
}

// The ending, for a pilot who won or lost. `acts` is what the battle does over it (sfending.js fleetEnding), each { unit,
// at, kind }: a ship breaking up at `at` ('lost', and the last and biggest 'last'), or leaping away at `at` ('gone'; 'runner'
// is the one the winners watch go, 'final' the last to leave). `flown` is the pilot's craft and camera as the battle ended
// (a release shot), or null.
//   won   their craft, an enemy ship breaking up, one jumping out, the biggest one lost, their own fleet
//   lost  their craft, one of their ships breaking up, an enemy ship, their biggest lost, their last ship jumping out
export function endingBeats(world, { won, team, acts, flown = null }) {
  const of = kind => acts.filter(a => a.kind === kind),
    big = of('last')[0],
    fin = of('final')[0],
    leaving = [...of('runner'), ...of('gone')],
    out = [];
  const add = (name, at, plan) => out.push({ name, at, plan });
  const fleet = own => world.units.filter(u => here(u) && (u.sfSlot || u.sfSetPiece) && (u.player?.team === team) === own).sort(bySize);
  const any = o => firstOf([...fleet(won), ...fleet(!won)].slice(0, 5).map(u => () => planShot(world, u, ['tele', 'rise', 'bow'], o)));
  const from = flown ? 2.2 : 0;
  if (flown) add('flown', 0, () => ({ ...flown, style: 'release' }));
  // a ship of the losing side breaking up (none lost early: one of them leaving)
  const early = of('lost').filter(a => a.at > from + 1.2 && a.at < 7).sort((a, b) => halfOf(b.unit) - halfOf(a.unit));
  add('breaking', from, o =>
    firstOf([
      ...early.map(a => () => here(a.unit) && planShot(world, a.unit, won ? ['tele', 'bow', 'rise'] : ['flank', 'rise', 'bow'], o)),
      ...leaving.filter(a => a.at > from + 1 && a.at < 7).map(a => () => here(a.unit) && planShot(world, a.unit, won ? ['headon', 'tele'] : ['left', 'past'], { ...o, leaves: true })),
      () => any(o)
    ]));
  if (won)
    add('running', 7, o => firstOf([...leaving.filter(a => a.at > 7.6 && a.at < 10.5).map(a => () => here(a.unit) && planShot(world, a.unit, ['left', 'headon', 'tele'], { ...o, leaves: true })), () => any(o)]));
  else
    add('enemy', 7, o =>
      firstOf([
        ...fleet(false).slice(0, 3).map(u => () => planShot(world, u, ['bow'], { ...o, least: -1.5 })),
        ...facing(fleet(true), fleet(false).slice(0, 6)).slice(0, 3).map(q => () => planShot(world, q.u, ['shoulder'], { ...o, to: q.o })),
        () => any(o)
      ]));
  // the biggest loss
  const major = big || of('late')[0] || (won ? fin : null);
  add('last', 10.2, o =>
    firstOf([
      () => !won && big && fin && here(fin.unit) && here(big.unit) && gap(fin.unit, big.unit) < 5000 && level(fin.unit, big.unit) && planShot(world, fin.unit, ['shoulder'], { ...o, to: big.unit, least: -1 }),
      () => major && here(major.unit) && planShot(world, major.unit, big ? ['rise', 'tele'] : ['tele', 'left'], { ...o, leaves: !big }),
      () => any(o)
    ]));
  // the winners' fleet over what is left; the losers' last ship leaving. (Each goes on behind the scoreboard.)
  if (won)
    add('field', 14.2, o => {
      const s = fleet(true),
        lead = s[0];
      return firstOf([() => lead && planShot(world, lead, ['rise'], { ...o, dur: 7, curve: 'settle' }), () => s.length && planWide(world, middle(s.slice(0, 6)), s, { ...o, dur: 8, far: 6000, close: -0.12 })]);
    });
  else
    add('leaving', 13.4, o => {
      const s = fleet(false);
      return firstOf([
        () => fin && here(fin.unit) && planShot(world, fin.unit, ['left'], { ...o, leaves: true, dur: 5.2, curve: 'settle' }),
        () => s.length && planWide(world, middle(s.slice(0, 6)), s, { ...o, dur: 8, far: 6000, close: -0.12 })
      ]);
    });
  return timed(out, FLEET_ENDING);
}

// What to watch from the Hangar between two flights: { unit, families, to } for what is most worth it now, or null. `shown`
// is what was watched last.
export function worthWatching(world, team, shown = null) {
  const mode = world.starfighterMode;
  let best = null,
    top = -Infinity;
  for (const u of world.units) {
    if (!here(u) || !(u.sfSlot || u.sfSetPiece) || u === shown) continue;
    const foe = u.sfFocusFoe && here(u.sfFocusFoe) ? u.sfFocusFoe : null,
      doomed = u.sfDoom && u.sfDoom.at - (mode?.time || 0) > 1.5,
      s = (doomed ? 6 : 0) + (u.hyper ? 2.5 : 0) + (foe ? 3 : 0) + (u.sfCrippled ? 4 : 0) + (u.player?.team === team ? 0.8 : 0) + halfOf(u) / 1500 + ((u.id * 7 + Math.floor(world.time / 8) * 3) % 10) * 0.15;
    if (s > top) {
      top = s;
      best = { unit: u, to: foe, families: doomed ? ['tele', 'rise', 'bow'] : foe ? ['shoulder', 'tele', 'flank'] : ['tele', 'flank', 'bow', 'rise'] };
    }
  }
  return best;
}
