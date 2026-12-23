// How the Starfighter modes draw a ship's hyperspace jump (render.js calls these; the regular battle keeps the original
// darkened arrival). Drawing only: the simulation moves the ship (updateHyper in sim.js) and decides when it shows and
// when it is gone, and everything here is worked out from that, so a joined page (sfnet.js) draws the same jump.
//
// As in the films, what is seen is the ship itself, moving far too fast: smeared along its way into lines of its own
// lit hull and its engines, and sharp again as it slows. There is no flash. Arriving, its light comes first, for the
// last moments before the hull shows, then the ship at full speed, and it all but stops within a few frames and settles.
// Departing, its engines burn up white, and it is gone in a few frames, a point of engine light ahead that goes out.
// Thin blue threads hang along the way it went and fade.
//
// One set of rules by the ship's length (jumpOf) covers a fighter and an Executor, some 32,000 units long. The jump
// moves every ship the same 4,400 units while it is seen (HYPER.far), 200 lengths for a fighter and a seventh of one for
// an Executor, so a large ship is drawn further back along its way than it is, and closes that up as it brakes. It is
// drawn where it is within a second, and it can be hit where it is throughout.
//
// All the lines are one draw (sfhyperstreaks.js), a few for a ship that is small on screen.

// (a source whose ships jump another way: sfslipspace.js)
import { HYPER } from './sim.js';
import { slipOf } from './sfslip.js';
import { beginSlip, drawSlip, endSlip } from './sfslipspace.js';
import { PLACES, Streaks, enginePlaces, hullPlaces } from './sfhyperstreaks.js';
import { lighting } from '../model.js';

// Frame of the jump (30 a second) at which a ship is first shown.
const SHOW = HYPER.show;
// How far the simulation still moves a ship once it shows.
const SEEN = HYPER.far - HYPER.gone[SHOW];
// Pixels at the camera's distance: one is about this many units per unit of distance (42 degree view, ~1000 px high).
const PX = 0.00075;
// The part of a frame the picture is smeared over, and a speed (units a frame) that is plain flight and not smeared.
const SHUTTER = 0.8,
  FLIGHT = 10;
// How many frames before the hull shows its light does.
const LEAD = 5;
// Things left behind (threads, engine lights of ships gone): a pool, reused.
const MAX_BITS = 400;

const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);

// A ship's jump by its length alone (units, and frames of the jump, 30 a second).
//   way    how far it is seen to come: fewer lengths the longer the ship, 60 for a fighter, 18 for a Star Destroyer
//   extra  how much of that the drawing adds to what the simulation moves it
//   brake  how long it takes to stop, or to go: a third of a second for a fighter, a second for an Executor
//   life   how long its threads last, in seconds
const CRAFT = 22;
export function jumpOf(length) {
  const len = Math.max(6, length),
    k = len / CRAFT,
    way = Math.min(200000, len * 60 * k ** -0.25);
  return { len, way, extra: Math.max(0, way - SEEN), brake: 10 * k ** 0.15, life: 0.7 * k ** 0.2 };
}

// The simulation's speed (units a frame) at frame f, and the frame a ship is drawn at.
function paceAt(f) {
  const i = Math.max(0, Math.min(HYPER.frames - 1, Math.floor(f)));
  return HYPER.gone[i + 1] - HYPER.gone[i];
}
// (a ship is drawn part way between two steps, but its frame counts whole ones: taken from where it is drawn instead)
function frameOf(u, h) {
  const at = Math.hypot(u.x - h.tx, u.y - h.ty),
    gone = HYPER.far - at,
    lo = Math.max(0, h.out ? h.f : h.f - 1.5),
    hi = Math.min(HYPER.frames, h.out ? h.f + 1.5 : h.f);
  let i = Math.floor(lo);
  while (i < hi && HYPER.gone[i + 1] < gone) i++;
  const step = HYPER.gone[i + 1] - HYPER.gone[i];
  return Math.max(lo, Math.min(hi, step > 0 ? i + (gone - HYPER.gone[i]) / step : h.f));
}

// How far (units) a ship is drawn from where it is `t` frames from the moment it shows (or, departing, from the moment
// it is gone), and how fast it is drawn moving there (units a frame). Arriving, it comes in at close to its full speed
// and stops dead over the last of STOP of its brake, all but the last SETTLE of the way, which it eases through.
// Before it shows (t below 0) it is on its way at its full speed. Departing, it gathers speed all the way.
const STOP = 0.42,
  SETTLE = 0.035;
export function drawnAt(J, t, out = false) {
  const { extra, brake } = J;
  if (out) {
    const e = 1 - clamp01(t / brake);
    return { off: extra * e ** 4.5, speed: paceAt(SHOW + Math.max(0, t)) + ((extra * 4.5) / brake) * e ** 3.5 };
  }
  const m = STOP * brake,
    a = extra * (1 - SETTLE),
    s = extra * SETTLE,
    e = 1 - clamp01(t / m),
    q = 1 - clamp01(t / brake),
    v = ((a * 1.45) / m) * e ** 0.45 + ((s * 3) / brake) * q * q;
  return { off: a * e ** 1.45 + s * q ** 3 + (t < 0 ? -t * v : 0), speed: paceAt(SHOW + t) + v };
}

const jumps = new WeakMap();
function jumpFor(u, h, cam) {
  let J = jumps.get(h);
  if (J) return J;
  const L = Math.max(3, u.hitA || (u.visualRadius || 20) * 0.95),
    W = Math.max(2, u.hitB || L * 0.6),
    H = Math.max(1, u.hitC || L * 0.25);
  J = Object.assign(jumpOf(L * 2), { L, W, H, id: u.id || 0, fx: Math.cos(h.h), fy: Math.sin(h.h), left: false, x: u.x, y: u.y, z: u.z || 0, speed: 0 });
  // (a camera standing in its way beyond what the simulation moves it: the ship is not drawn through it)
  const dx = cam.x - h.tx,
    dy = cam.y - h.ty,
    on = (dx * J.fx + dy * J.fy) * (h.out ? 1 : -1);
  if (on > 0 && Math.abs(dy * J.fx - dx * J.fy) < W * 1.15 && Math.abs(cam.z - J.z) < H * 1.5) J.extra = Math.min(J.extra, Math.max(0, on - (h.out ? HYPER.far : SEEN) - L * 1.4));
  jumps.set(h, J);
  return J;
}
const hullOf = (J, u) => (J.hull ||= hullPlaces(u, J.L, J.W, J.H));
const enginesOf = (J, u) => (J.engines ||= enginePlaces(u, J.L, J.W));

// The pool: `gone` false for threads along a ship's way, true for a ship that has just gone.
const bits = [];
let used = 0,
  poolWorld = null,
  streaks = null;

function bit() {
  if (used >= MAX_BITS) return null;
  let b = bits[used];
  if (!b) bits.push((b = { gone: false, J: null, u: null, out: false, x: 0, y: 0, z: 0, x1: 0, y1: 0, age: 0, life: 1 }));
  used++;
  b.age = 0;
  b.u = null;
  return b;
}

// Once a frame, before the ships: moves on what is left behind (`dt` in seconds, 0 when the game is paused).
export function beginHyperFx(world, dt) {
  if (world !== poolWorld) {
    // a new battle: nothing of the last one is drawn
    poolWorld = world;
    used = 0;
    for (const b of bits) b.u = b.J = null;
  }
  streaks?.begin();
  beginSlip(world, dt);
  // (a swap keeps every pooled piece; those added on the way are looked at in the same pass)
  let n = 0;
  for (let i = 0; i < used; i++) {
    const b = bits[i],
      J = b.J;
    if (b.u) {
      // threads run out to the ship: an arriving one until it has slowed, a departing one until it is gone
      const u = b.u;
      if (u.hyper && !u.dead && (b.out || J.speed > FLIGHT * 2)) {
        b.x1 = J.x - J.fx * J.L * 0.8;
        b.y1 = J.y - J.fy * J.L * 0.8;
      } else {
        // (a ship that left has no jump any more; one shot down in its jump still has it)
        if (b.out && !u.hyper) {
          b.x1 = J.x;
          b.y1 = J.y;
          const g = bit();
          if (g) Object.assign(g, { gone: true, J, x: J.x, y: J.y, z: J.z, life: 0.3 + J.life * 0.25 });
        }
        b.u = null;
      }
    } else b.age += dt;
    if (b.age >= b.life) {
      b.J = null;
      continue;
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

// The hull smeared: `n` lines, each through a place on it, `long` units long and centred on it, `k` times its length.
const SKY = [0.42, 0.5, 0.66];
function smearHull(J, hull, x, y, z, long, k, a, cam) {
  const px = J.len / (dist(cam, x, y, z) * PX),
    n = Math.max(6, Math.min(PLACES, Math.round(px / 5))),
    sun = lighting?.sunDir?.value,
    P = hull.at,
    s = hull.scale,
    { fx, fy } = J,
    size = Math.max(0.15, ((J.W + J.H) * 0.62) / Math.sqrt(n)),
    vx = fx * long,
    vy = fy * long;
  for (let i = 0; i < n; i++) {
    const q = i * 6,
      lx = P[q] * s * k,
      ly = P[q + 1] * s,
      nx = fx * P[q + 3] - fy * P[q + 4],
      ny = fy * P[q + 3] + fx * P[q + 4],
      day = sun ? Math.max(0, nx * sun.x + ny * sun.y + P[q + 5] * sun.z) : 0.5,
      // (plating is not even: some places catch the light)
      c = (0.2 + 0.8 * day) * (0.65 + 0.6 * ((i * 0.7548776662) % 1));
    streaks.add(x + fx * lx - fy * ly - vx / 2, y + fy * lx + fx * ly - vy / 2, z + P[q + 2] * s, vx, vy, 0, size, SKY[0] + 0.5 * c, SKY[1] + 0.46 * c, SKY[2] + 0.38 * c, a * (0.35 + 0.65 * c), 0.85);
  }
}

// Its engines, each a line `long` units back from it, and a white heart (`burn` 0 to 1).
function smearEngines(J, E, sp, x, y, z, long, k, a, burn, cam) {
  const { fx, fy } = J,
    px = dist(cam, x, y, z) * PX,
    [r, g, b] = E.tint;
  for (const p of E.list) {
    const ex = x + fx * p.x * k - fy * p.y,
      ey = y + fy * p.x * k + fx * p.y,
      ez = z + p.z;
    if (long > 0) {
      streaks.add(ex - fx * long, ey - fy * long, ez, fx * long, fy * long, 0, E.size, r, g, b, 0.8 * a, 0, 0.5);
      streaks.add(ex - fx * long, ey - fy * long, ez, fx * long, fy * long, 0, E.size * 0.4, 1, 1, 1, 0.7 * a, 0, 0.5);
    }
    if (burn > 0) {
      sp.add(ex, ey, ez, Math.max(px * 2, E.size * (1.1 + 0.9 * burn)), r * 0.7 + 0.3, g * 0.7 + 0.3, b * 0.7 + 0.3, 0.8 * burn);
      sp.add(ex, ey, ez, Math.max(px, E.size * 0.8), 1, 1, 1, burn);
    }
  }
}

// Draws the hull `off` units along its way from where it is, `k` times its length. Forward is the model's -y, and scale
// is applied before the rotation, so stretching y stretches it along its heading.
function placeHull(u, J, off, k) {
  const o = u.obj;
  if (k === 1 && off === 0 && !u.hyperOff) {
    if (o.scale.y !== u.scale) {
      o.scale.setScalar(u.scale);
      o.updateMatrix();
    }
    return;
  }
  o.scale.set(u.scale, u.scale * k, u.scale);
  o.position.set(u.x + J.fx * off, u.y + J.fy * off, u.z || 0);
  o.updateMatrix();
  // (render.js moves the effects on it, its engines' glow, as far)
  u.hyperOff = off;
}

// The hull's own light, as the instance tint: a pale blue it is drawn toward, `a` of the way.
function glowHull(u, a) {
  const g = (u.hyperGlow ||= [0.6, 0.7, 0.86, 0]);
  g[3] = a;
}

// A ship in its jump, once a frame. `sp` sprites, `bolts` beams, `lit` the lights on hulls (null when they are off).
export function drawHyper(u, sp, bolts, lit, cam) {
  const h = u.hyper;
  if (slipOf(u)) return drawSlip(u);
  streaks ||= new Streaks();
  if (!h.shown) {
    glowHull(u, 0);
    if (h.f < SHOW - LEAD) return;
  }
  const J = jumpFor(u, h, cam),
    t = frameOf(u, h) - SHOW,
    { off, speed } = drawnAt(J, t, h.out),
    way = h.out ? off : -off;
  J.x = u.x + J.fx * way;
  J.y = u.y + J.fy * way;
  J.z = u.z || 0;
  J.speed = speed;
  const long = Math.max(0, speed - FLIGHT) * SHUTTER,
    rel = long / J.len,
    k = 1 + Math.min(1.1, 0.45 * rel);
  if (h.shown) {
    placeHull(u, J, way, k);
    // (the light it came in goes off the hull a little after it has stopped)
    glowHull(u, Math.max(Math.min(0.5, 0.35 * rel), h.out ? 0 : 0.3 * (1 - clamp01(t / (J.brake * 2))) ** 2));
  }
  if (!J.left && t < J.brake) {
    J.left = true;
    const b = bit(),
      from = h.out ? J.L : long;
    if (b) Object.assign(b, { gone: false, J, u, out: !!h.out, x: J.x - J.fx * from, y: J.y - J.fy * from, z: J.z, x1: J.x, y1: J.y, life: J.life });
  }
  const lead = clamp01(1 + t / LEAD);
  if (rel > 0.02) smearHull(J, hullOf(J, u), J.x, J.y, J.z, long, k, lead * Math.min(1, rel * 1.6) * 0.8 * (1 + rel) ** -0.35, cam);
  // Departing, the engines burn up white for a second and a half before it goes.
  const burn = h.out ? clamp01(1 - t / 50) ** 1.5 : 0;
  if (burn > 0 || rel > 0.02) smearEngines(J, enginesOf(J, u), sp, J.x, J.y, J.z, rel > 0.02 ? long * 2.2 : 0, k, lead * Math.min(1, rel * 2), burn, cam);
}

// Once a frame, after the ships: what is left behind, and every line drawn this frame.
export function endHyperFx(sp, bolts, lit, cam, scene = null) {
  endSlip(sp, bolts, lit, scene);
  if (!streaks) return;
  if (scene && streaks.mesh.parent !== scene) scene.add(streaks.mesh);
  for (let i = 0; i < used; i++) {
    const b = bits[i],
      J = b.J,
      e = b.age / b.life;
    if (!J) continue;
    if (b.gone) {
      // It goes on out of sight: its lines for a moment, and its engines' light until that is a point and goes out.
      const run = J.speed * 30 * b.age,
        x = b.x + J.fx * run,
        y = b.y + J.fy * run,
        long = J.speed * SHUTTER,
        d = dist(cam, x, y, b.z),
        [r, g, bl] = J.engines?.tint || [0.5, 0.72, 1];
      if (e < 0.4 && J.hull) smearHull(J, J.hull, x, y, b.z, long, 1.5, 0.5 * (1 - e / 0.4), cam);
      if (J.engines) smearEngines(J, J.engines, sp, x, y, b.z, long, 1.5, (1 - e) ** 2, 0, cam);
      sp.add(x, y, b.z, Math.max(d * PX * 3, J.W * 0.35), r, g, bl, 0.9 * (1 - e));
      continue;
    }
    // The threads: thin, along the way it went, brightest where the ship was last.
    const wx = b.x1 - b.x,
      wy = b.y1 - b.y,
      P = J.hull;
    if (!P || Math.hypot(wx, wy) < J.L) continue;
    const a = 0.75 * (1 - e) ** 1.7,
      n = Math.min(16, Math.round(J.brake / 2));
    for (let j = 0; j < n; j++) {
      const q = j * 6,
        ly = P.at[q + 1] * P.scale;
      streaks.add(b.x - J.fy * ly, b.y + J.fx * ly, b.z + P.at[q + 2] * P.scale, wx, wy, 0, J.W * 0.012, 0.3, 0.6, 1, a * (0.5 + 0.5 * ((j * 0.618) % 1)), 0, 0.7, 0.0009);
    }
  }
  streaks.end();
}

// How much brighter a departing ship's engines burn: 0 until it begins to go, rising to its leap (whose own light is
// drawn here, with the hull).
export function engineFlare(u) {
  const h = u.hyper;
  if (!h || !h.out || slipOf(u) || h.f - SHOW < (jumps.get(h)?.brake || 0)) return 0;
  return clamp01((150 - h.f) / 105) ** 1.5;
}

// For tests: how many things are left behind, and how many lines were drawn last.
export const hyperFxCount = () => used;
export const hyperLineCount = () => streaks?.count || 0;
