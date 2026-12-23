// The rules of a slipspace portal (ours), for a source whose ships jump that way (`slipspace` in sffactions.js). The
// portal is a plane across the ship's way. A ship comes slowly out through it, bow first, and leaves through one the same
// way in reverse. What is behind the plane is not in the battle: it is not drawn, cannot be hit, run into or aimed at,
// and its guns are silent. The jump keeps hyperspace's own frames (HYPER in sim.js), so everything that times a jump
// still reads them, but the frames of a big ship's passage run slower, and where the ship is on each is worked out here.
// All of it comes from the jump's end and the ship's own size, so every page has the same portal in the same place.
// The drawing is in sfslipspace.js.
import { HYPER, LOGIC_FPS } from './sim.js';
import { SF_SOURCES, sfSource } from './sffactions.js';

export const slipspace = () => SF_SOURCES[sfSource()]?.slipspace || null;

// How long (s) the passage takes, from the bow at the portal to the ship at its place: a craft's is hyperspace's own, so
// pilots get control when they always did; a ship's grows with its length, up to SLOWEST.
const PASSAGE = 115 / 30, // (HYPER.frames - HYPER.show)
  SLOWEST = 13,
  // the longest a ship takes to leave (the endings give a departure little time)
  SLOWEST_OUT = 8,
  // the share of it spent passing through at a steady pace, before the ship slows to its place (a craft speeds up)
  STEADY = 0.72,
  STEADY_CRAFT = 0.6,
  CRAFT_SPEED = 150;

// The ship's bow, stern, half beam and half height from its middle, and how high that middle is.
function sizeOf(u) {
  const b = u.model?.box || u.rawModel?.box,
    s = u.scale || 1;
  if (!b) {
    const r = Math.max(3, u.hitA || u.hitRadius || u.visualRadius || 20);
    return { bow: r, stern: r, B: u.hitB || r * 0.4, C: u.hitC || r * 0.3, z: u.hitZ || 0 };
  }
  // (a model points along its own -y; the shape a mod gives shots to hit can be longer than the hull that is seen)
  const c = u.coll?.box;
  return {
    bow: Math.max(-b.min.y, c ? -c[1] : 0) * s,
    stern: Math.max(b.max.y, c ? c[4] : 0) * s,
    B: Math.max(Math.abs(b.min.x), Math.abs(b.max.x)) * s,
    C: ((b.max.z - b.min.z) / 2) * s,
    z: ((b.max.z + b.min.z) / 2) * s
  };
}

// How long (s) a ship `long` units from bow to stern takes to come through.
export function slipSeconds(long, out = false) {
  const t = PASSAGE + 5 * Math.max(0, Math.log10(Math.max(1, long)) - 2.3);
  return Math.min(out ? SLOWEST_OUT : SLOWEST, t);
}

function plan(u, h) {
  const k = sizeOf(u),
    out = !!h.out,
    long = k.bow + k.stern,
    T = u.isFighter ? PASSAGE : slipSeconds(long, out),
    ta = T * (u.isFighter ? STEADY_CRAFT : STEADY),
    gap = 1 + long * 0.03,
    through = long + gap * 2,
    // the steady pace, the pace at the far end, and how far the whole way is
    va = through / ta,
    v1 = u.isFighter ? CRAFT_SPEED : 0,
    far = through + ((va + v1) / 2) * (T - ta),
    // the portal's distance from the jump's end: the ship is wholly behind it at the other end of the way
    back = far - (out ? k.stern : k.bow) - gap,
    fx = Math.cos(h.h),
    fy = Math.sin(h.h),
    way = out ? 1 : -1;
  return {
    model: u.model,
    T,
    ta,
    va,
    v1,
    far,
    through,
    long,
    B: k.B,
    C: k.C,
    dz: k.z,
    x: h.tx + fx * back * way,
    y: h.ty + fy * back * way,
    // the side of the plane the battle is on
    nx: -way * fx,
    ny: -way * fy,
    rate: PASSAGE / T
  };
}

// The portal of a ship's jump, or null when it has none.
export function slipOf(u) {
  const h = u.hyper;
  if (!h || u.isSquad || u.world?.sfLand) return null;
  // (worked out again if its model comes late: the size is the model's)
  if (h.slip === undefined || (h.slip && h.slip.model !== u.model)) h.slip = (u.world?.starfighterMode || u.world?.sfModeAside) && slipspace() ? plan(u, h) : null;
  return h.slip;
}

// How fast the jump's frames run, 1 as in hyperspace.
export const slipRate = u => (u.hyper.f >= HYPER.show && slipOf(u)?.rate) || 1;

// How far the ship is from the jump's end on frame f (`far` hyperspace's own answer).
export function slipLeft(u, f, far) {
  const S = slipOf(u);
  if (!S) return far;
  const t = Math.max(0, Math.min(1, (f - HYPER.show) / (HYPER.frames - HYPER.show))) * S.T;
  if (t <= S.ta) return S.far - S.va * t;
  const q = t - S.ta;
  return S.far - S.through - S.va * q - ((S.v1 - S.va) * q * q) / (2 * (S.T - S.ta));
}

// A ship goes through level: one that was climbing or banked evens out before its bow is in.
export function slipLevel(u, dt) {
  const S = u.pitch || u.roll ? slipOf(u) : null;
  if (!S) return;
  const left = u.hyper.out ? (S.T - S.ta) * 0.9 - (HYPER.frames - u.hyper.f) / (S.rate * LOGIC_FPS) : 0,
    k = Math.max(0, 1 - dt / Math.max(dt, left));
  u.pitch *= k;
  u.roll *= k;
}

// How long (s) a ship's whole jump takes, the wait before it shows included.
export const jumpSeconds = u => (slipOf(u) ? HYPER.show / LOGIC_FPS + slipOf(u).T : HYPER.frames / LOGIC_FPS);

// The frame of a pilot's own arrival on which their view, behind the craft, comes out through its portal.
function outAt(u) {
  const S = slipOf(u);
  if (S.outAt === undefined) {
    const back = Math.max(24, (u.hitRadius || 8) * 3.8) + 6,
      h = u.hyper,
      from = (S.x - h.tx) * S.nx + (S.y - h.ty) * S.ny;
    S.outAt = HYPER.show;
    while (S.outAt < HYPER.frames && -slipLeft(u, S.outAt, 0) - back < from) S.outAt++;
  }
  return S.outAt;
}
export const slipOut = u => !!u.hyper && !u.hyper.out && !!slipOf(u) && u.hyper.f >= outAt(u);
// How far into the tunnel a pilot arriving in craft u is (chaseview.js hyperFrac), or null when it has no portal: all of
// it, then the opening ahead coming up, and out of it once it is behind them.
export function slipRide(u) {
  if (!u.hyper || u.hyper.out || !slipOf(u)) return null;
  const left = outAt(u) - u.hyper.f;
  return left > 0 ? 0.72 + 0.28 * Math.min(1, left / 50) : 0.64 * Math.max(0, 1 + left / 22);
}

// Whether a place on (or at) ship u is behind its portal, or less than `near` in front of it.
export function slipHides(u, x, y, near = 0) {
  const S = u.hyper ? slipOf(u) : null;
  return !!S && (x - S.x) * S.nx + (y - S.y) * S.ny < near;
}
const _at = { x: 0, y: 0, z: 0 };
export const slipHidesPart = hp => !!hp.unit?.hyper && !!slipOf(hp.unit) && slipHides(hp.unit, hp.worldPos(_at).x, _at.y);

// Whether a jumping ship is in the way of what flies into it: one coming through a portal, as much of it as is through.
export const slipSolid = u => !!u.hyper && u.hyper.shown && !!slipOf(u);

// The step from (x0, y0, z0) to (x1, y1, z1) tested by `hit` against ship u, only as far as it is on the battle's side of
// the portal: how far along it the ship is struck, 0 to 1, or -1.
export function throughSlip(u, x0, y0, z0, x1, y1, z1, hit) {
  const S = slipOf(u),
    a = (x0 - S.x) * S.nx + (y0 - S.y) * S.ny,
    b = (x1 - S.x) * S.nx + (y1 - S.y) * S.ny;
  if (a < 0 && b < 0) return -1;
  if (a >= 0 && b >= 0) return hit(x0, y0, z0, x1, y1, z1);
  const k = a / (a - b),
    x = x0 + (x1 - x0) * k,
    y = y0 + (y1 - y0) * k,
    z = z0 + (z1 - z0) * k;
  if (a < 0) {
    const t = hit(x, y, z, x1, y1, z1);
    return t < 0 ? -1 : k + t * (1 - k);
  }
  const t = hit(x0, y0, z0, x, y, z);
  return t < 0 ? -1 : t * k;
}
