// How the Starfighter modes draw a ship's hyperspace jump (render.js calls these; the regular battle keeps the original
// darkened arrival). Drawing only: the simulation moves the ship (updateHyper in sim.js) and decides when it shows and
// when it is gone, and everything here is worked out from that, so a joined page (sfnet.js) draws the same jump.
//
// Arriving, the ship comes out of a lance of light, its hull drawn long and glowing as it brakes, with a flash and a
// ring at its bow, and a wake of light along the way it came that drifts and fades behind it. Departing, its engines
// build to a flare, its hull glows, and at the jump it is drawn long and leaps away, leaving a flash and a streak.
// All of it scales with the ship: a fighter's jump is quick and light, a capital ship's slow and heavy, and a command
// ship's (an Executor is some 32,000 units long) takes longest of all. Sizes on screen are kept to a few pixels at
// least however far off the camera is, and the flash is kept to a small part of the view, off the hull's middle, so it
// never hides the ship.
//
// Lights and pieces of light are drawn with the sprite and beam batches render.js already has (their WGSL twins are in
// public/js/gpu), and the hull's glow is the per-instance tint (instances.js), so nothing here needs a shader of its own.

// (a source whose ships jump another way: sfslipspace.js)
import { slipOf } from './sfslip.js';
import { beginSlip, drawSlip, endSlip } from './sfslipspace.js';

// Frame of the jump (30 a second) at which a ship is first shown (HYPER.show in sim.js).
const SHOW = 35;
// Pixels at the camera's distance: one is about this many units per unit of distance (42 degree view, ~1000 px high).
const PX = 0.00075;
// The flash's core is kept below this share of the distance to it (about a sixth of the view's height).
const FLASH_MAX = 0.06;
// Light pieces left behind (wakes, flashes and streaks of ships gone): a pool, reused.
const MAX_BITS = 1600;

const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a, b, k) => a + (b - a) * k;

// How heavy a ship's jump is, 0 for a fighter to 1 for a command ship, by its length.
export function hyperWeight(u) {
  const half = Math.max(4, u.hitA || u.visualRadius || 20);
  return clamp01((Math.log10(half) - 1.2) / 3);
}

// What a ship's jump looks like, by its weight (frames of the jump, 30 a second).
function lookOf(u) {
  const w = hyperWeight(u),
    L = Math.max(3, u.hitA || (u.visualRadius || 20) * 0.8),
    W = Math.max(2, u.hitB || L * 0.35);
  return {
    w,
    L,
    W,
    // arriving: how long the hull takes to come back to its length, and how long it is drawn at first (times its own)
    brake: 10 + 35 * w,
    stretch: 5 - 3.8 * w,
    flash: 8 + 24 * w,
    trail: 18 + 30 * w,
    glow: 30 + 60 * w,
    // departing: how long before the leap the hull is drawn long, and how long at the last
    leap: 10 + 12 * w,
    reach: 7 - 4 * w,
    // wake pieces and how long they last (seconds)
    motes: Math.round(8 + 16 * w),
    life: lerp(0.9, 3.6, w)
  };
}

const looks = new WeakMap();
const look = u => {
  let k = looks.get(u);
  if (!k) looks.set(u, (k = lookOf(u)));
  return k;
};

// The pool of light pieces: kind 0 a wake mote, 1 a flash with its ring, 2 a streak left behind.
const bits = [];
let used = 0,
  poolWorld = null,
  clock = 0;
const started = new WeakSet(),
  leapt = new WeakSet();

function bit() {
  if (used >= MAX_BITS) return null;
  let b = bits[used];
  if (!b) bits.push((b = { kind: 0, x: 0, y: 0, z: 0, x1: 0, y1: 0, fx: 0, fy: 0, vx: 0, vy: 0, size: 0, w: 0, age: 0, life: 1, a: 1, u: null }));
  used++;
  b.u = null;
  b.age = 0;
  return b;
}

// A small, steady hash of a ship and a number, 0..1, so the wake is laid out the same on every page.
const hash = (id, k) => {
  const s = Math.sin(id * 12.9898 + k * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

// Once a frame, before the ships: moves on the light pieces (`dt` in seconds, 0 when the game is paused).
export function beginHyperFx(world, dt) {
  if (world !== poolWorld) {
    // a new battle: nothing of the last one is drawn
    poolWorld = world;
    used = 0;
    for (const b of bits) b.u = null;
  }
  clock += dt;
  beginSlip(world, dt);
  let n = 0;
  for (let i = 0; i < used; i++) {
    const b = bits[i];
    b.age += dt;
    if (b.age >= b.life) {
      b.u = null;
      continue;
    }
    if (b.kind === 0) {
      const drag = Math.exp(-dt * 1.2);
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vx *= drag;
      b.vy *= drag;
    } else if (b.kind === 2 && b.u) {
      // the streak of a ship still leaping runs out to it
      const u = b.u;
      if (u.dead || !u.hyper) b.u = null;
      else {
        // (to its stern, which the stretch holds where it is)
        b.x1 = u.x - Math.cos(u.hyper.h) * b.size;
        b.y1 = u.y - Math.sin(u.hyper.h) * b.size;
        b.age = 0;
      }
    }
    if (i !== n) {
      bits[i] = bits[n];
      bits[n] = b;
    }
    n++;
  }
  used = n;
}

const dist = (cam, x, y, z) => Math.max(1, Math.hypot(cam.x - x, cam.y - y, cam.z - z));

// A flash with a ring round the way the ship goes: at (x, y, z), `e` 0..1 through it, for a ship whose look is `k`.
function drawFlash(sp, lit, cam, x, y, z, fx, fy, k, e, power) {
  const d = dist(cam, x, y, z),
    px = d * PX,
    fade = (1 - e) ** 2 * power;
  if (fade <= 0.004) return;
  // The core: bright and brief, never more than a small part of the view.
  const core = Math.min(d * FLASH_MAX, Math.max(px * 4, k.W * lerp(1.6, 0.9, k.w)) * (0.55 + 1.2 * (1 - e)));
  sp.add(x, y, z, core, 0.82, 0.92, 1, 0.95 * fade);
  sp.add(x, y, z, core * 2.4, 0.3, 0.5, 1, 0.35 * fade);
  // The ring: thrown out across the way the ship goes, round its bow.
  const ringE = clamp01(e * 0.8),
    rr = Math.max(px * 6, lerp(k.W * 0.6, k.W * 1.6 + px * 12, Math.sqrt(ringE))),
    n = k.w > 0.25 ? 18 : 10,
    piece = Math.max(px * 1.6, rr * (k.w > 0.25 ? 0.16 : 0.24)),
    ra = 0.55 * (1 - ringE) ** 1.5 * power;
  if (ra > 0.01)
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2,
        c = Math.cos(a) * rr,
        s = Math.sin(a) * rr;
      sp.add(x - fy * c, y + fx * c, z + s, piece, 0.45, 0.7, 1, ra);
    }
  // It lights the hulls round it, its own most of all.
  if (lit) lit.add(x, y, z, Math.max(400, k.L * 2.4), 0.55, 0.75, 1, 2.6 * fade);
}

// A beam of light along a way, from (x0, y0) to (x1, y1) at height z.
function drawStreak(bolts, cam, x0, y0, x1, y1, z, k, a) {
  if (a <= 0.004) return;
  const d = dist(cam, x1, y1, z),
    px = d * PX,
    wide = Math.max(k.W * 0.4, px * 2.2);
  // (one shorter than it is wide would be drawn as a blot across the way)
  if (Math.hypot(x1 - x0, y1 - y0) < wide) return;
  bolts.add(x0, y0, z, x1, y1, z, wide * 2.2, 0.12 * a, 0.26 * a, 0.6 * a);
  bolts.add(x0, y0, z, x1, y1, z, Math.max(px * 0.9, wide * 0.5), 0.45 * a, 0.58 * a, 0.75 * a);
}

// Draws the hull long along its way (`k` times its length), the end `anchor` held where it is: +1 the bow (arriving:
// the stern catches up with it), -1 the stern (departing: the bow runs ahead). Forward is the model's -y, and scale is
// applied before the rotation, so stretching y stretches it along its heading.
function stretchHull(u, fx, fy, L, k, anchor) {
  const o = u.obj,
    off = (k - 1) * L * anchor;
  if (k === 1 && !u.hyperOff) {
    if (o.scale.y !== u.scale) {
      o.scale.setScalar(u.scale);
      o.updateMatrix();
    }
    return;
  }
  o.scale.set(u.scale, u.scale * k, u.scale);
  o.position.set(u.x - fx * off, u.y - fy * off, u.z || 0);
  o.updateMatrix();
  u.hyperOff = off !== 0;
}

// The hull's glow, as the instance tint: a pale blue the hull is drawn toward, `a` of the way.
function glowHull(u, a) {
  const g = (u.hyperGlow ||= [0.62, 0.8, 1, 0]);
  g[3] = a;
}

const _lance = { W: 0, w: 0, L: 0 };
// A ship in its jump, once a frame. `sp` sprites, `bolts` beams, `lit` the lights on hulls (null when they are off).
export function drawHyper(u, sp, bolts, lit, cam) {
  const h = u.hyper,
    k = look(u),
    t = h.f - SHOW,
    z = u.z || 0,
    fx = Math.cos(h.h),
    fy = Math.sin(h.h);
  if (slipOf(u)) return drawSlip(u);
  if (h.out) return drawDeparture(u, h, k, t, z, fx, fy, sp, bolts, lit, cam);
  if (!h.shown) {
    glowHull(u, 0);
    // Still in the jump: a lance of light races in along its way, a little ahead of it.
    if (t < -10) return;
    const e = clamp01((t + 10) / 10),
      d = dist(cam, u.x, u.y, z),
      len = Math.min(9000, 2500 + k.L * 30);
    _lance.W = Math.max(k.W * 0.4, d * PX);
    drawStreak(bolts, cam, u.x - fx * len, u.y - fy * len, u.x, u.y, z, _lance, 0.9 * e);
    sp.add(u.x, u.y, z, Math.max(d * PX * 3, k.W * 0.8), 0.75, 0.88, 1, 0.8 * e);
    return;
  }
  if (!started.has(h)) {
    started.add(h);
    leaveWake(u, h, k, z, fx, fy);
  }
  // Braking: the hull is drawn long, its stern catching up with its bow.
  const b = clamp01(t / k.brake);
  stretchHull(u, fx, fy, k.L, b < 1 ? 1 + k.stretch * (1 - b) ** 2.2 : 1, 1);
  glowHull(u, 0.6 * (1 - clamp01(t / k.glow)) ** 1.6);
  // The way it came, a beam from its stern back along its course, shortening and fading.
  const tr = clamp01(t / k.trail);
  if (tr < 1) {
    // (from a little inside the stern, so the beam runs out of the hull)
    const stern = k.L * ((b < 1 ? 1 + 2 * k.stretch * (1 - b) ** 2.2 : 1) - 0.25),
      len = Math.max(k.L * 6, lerp(500, 1500, Math.min(1, k.w * 3))) * (1 - tr * 0.6),
      sx = u.x - fx * stern,
      sy = u.y - fy * stern;
    drawStreak(bolts, cam, sx - fx * len, sy - fy * len, sx, sy, z, k, (1 - tr) ** 2);
  }
  // The flash at its bow.
  const e = clamp01(t / k.flash);
  if (e < 1) drawFlash(sp, lit, cam, u.x + fx * k.L * 1.05, u.y + fy * k.L * 1.05, z, fx, fy, k, e, 1);
}

// The wake: pieces of light strewn along the way the ship came, drifting after it and fading.
function leaveWake(u, h, k, z, fx, fy) {
  const id = u.id || 0,
    span = Math.max(k.L * 5, 1200);
  for (let i = 0; i < k.motes; i++) {
    const b = bit();
    if (!b) return;
    const along = k.L + span * (hash(id, i) ** 1.4),
      across = (hash(id, i + 50) - 0.5) * k.W * 1.6,
      up = (hash(id, i + 90) - 0.5) * k.W * 1.2,
      speed = (0.25 + 0.5 * hash(id, i + 130)) * Math.max(120, k.L * 0.5);
    b.kind = 0;
    b.x = u.x - fx * along - fy * across;
    b.y = u.y - fy * along + fx * across;
    b.z = z + up;
    b.vx = fx * speed;
    b.vy = fy * speed;
    b.size = Math.max(3, k.W * (0.18 + 0.25 * hash(id, i + 170)));
    b.life = k.life * (0.6 + 0.4 * hash(id, i + 210));
    b.a = 0.55;
    b.w = k.w;
  }
}

function drawDeparture(u, h, k, t, z, fx, fy, sp, bolts, lit, cam) {
  // Spooling up: the hull glows more and more toward the leap.
  const spool = clamp01((115 - t) / 105);
  glowHull(u, 0.32 * spool ** 2.5);
  // The leap: the hull drawn long, its bow running ahead of its stern; a flash where it goes, and a streak behind it.
  const p = clamp01(1 - t / k.leap);
  stretchHull(u, fx, fy, k.L, p > 0 ? 1 + k.reach * p ** 2 : 1, -1);
  if (p > 0 && !leapt.has(h)) {
    leapt.add(h);
    const fl = bit();
    if (fl) {
      fl.kind = 1;
      fl.x = u.x + fx * k.L;
      fl.y = u.y + fy * k.L;
      fl.z = z;
      fl.fx = fx;
      fl.fy = fy;
      fl.life = (k.flash * 1.3) / 30;
      fl.w = k.w;
      fl.size = k.L;
      fl.a = k.W;
    }
    const st = bit();
    if (st) {
      st.kind = 2;
      st.x = st.x1 = u.x - fx * k.L;
      st.y = st.y1 = u.y - fy * k.L;
      st.z = z;
      st.life = k.trail / 30;
      st.w = k.w;
      st.size = k.L;
      st.a = k.W;
      st.u = u;
    }
  }
}

const _k = { w: 0, L: 0, W: 0 };
// Once a frame, after the ships: the light pieces.
export function endHyperFx(sp, bolts, lit, cam, scene = null) {
  endSlip(sp, bolts, lit, scene);
  for (let i = 0; i < used; i++) {
    const b = bits[i],
      e = b.age / b.life;
    if (b.kind === 0) {
      const d = dist(cam, b.x, b.y, b.z);
      sp.add(b.x, b.y, b.z, Math.max(d * PX * 1.5, b.size * (1 + e)), 0.45, 0.68, 1, b.a * (1 - e) ** 1.6);
    } else {
      _k.w = b.w;
      _k.L = b.size;
      _k.W = b.a;
      if (b.kind === 1) drawFlash(sp, lit, cam, b.x, b.y, b.z, b.fx, b.fy, _k, e, 1);
      else drawStreak(bolts, cam, b.x, b.y, b.x1, b.y1, b.z, _k, b.u ? 1 : (1 - e) ** 1.5);
    }
  }
}

// How much brighter a departing ship's engines burn: 0 until it begins to go, rising to its leap.
export function engineFlare(u) {
  const h = u.hyper;
  if (!h || !h.out || slipOf(u)) return 0;
  return clamp01((150 - h.f) / 105) ** 1.5;
}

// For tests: how many light pieces there are.
export const hyperFxCount = () => used;
