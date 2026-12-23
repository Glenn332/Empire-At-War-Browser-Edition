// How a ship comes into a Starfighter battle and leaves it, for whatever has to be timed by it: the start of a Fleet Battle
// (sffleetbattle.js), its ending (sfending.js) and the cutscenes (sfshots.js).
//
//   shown    seconds from the start of an arrival until any of the ship is seen
//   done     seconds until all of it is in the battle
//   leaves   seconds from the start of a departure until it is gone
//   slow     true for a ship that comes through a slipspace portal (sfslip.js) and has no streak: a camera stays on the
//            battle's side of the portal and watches until the ship is through
//   flash    whether a pilot's own arrival starts with the flash of a jump
//   place    (u, t): { x, y } of a slow ship t seconds from now, while it is coming in or leaving
//   gate     its portal: a place on it (x, y) and the way it faces (nx, ny), towards the battle
import { HYPER, LOGIC_FPS } from './sim.js';
import { slipLeft, slipOf, slipspace } from './sfslip.js';

export const HYPERSPACE = { shown: 35 / 30, done: 5, leaves: 3.5, slow: false, flash: true, place: null, gate: null };

const SHOWN = HYPER.show / LOGIC_FPS;

function place(u, t) {
  const h = u.hyper,
    S = h && slipOf(u);
  if (!S) return u;
  let f = h.f,
    s = t;
  if (h.out) f = Math.max(HYPER.show, f - s * LOGIC_FPS * S.rate);
  else {
    s = Math.max(0, s - Math.max(0, (h.holdUntil || 0) - u.world.time));
    // (the wait before the portal opens runs at hyperspace's own pace)
    const wait = Math.min(s, Math.max(0, HYPER.show - f) / LOGIC_FPS);
    f = Math.min(HYPER.frames, f + (wait + (s - wait) * S.rate) * LOGIC_FPS);
  }
  const d = slipLeft(u, f, 0) * (h.out ? 1 : -1);
  return { x: h.tx + Math.cos(h.h) * d, y: h.ty + Math.sin(h.h) * d };
}

// The jump of ship `u`, or the one it would make if it left now from where it is; with no ship, the usual one here.
export function travelOf(u = null) {
  if (!slipspace()) return HYPERSPACE;
  if (!u) return { ...HYPERSPACE, slow: true, flash: false };
  const S = slipOf(u.hyper ? u : Object.create(u, { hyper: { value: { out: true, tx: u.x, ty: u.y, h: u.heading || 0 } } }));
  // (it is through a little before its arrival is over: the rest is slowing to its place)
  return S ? { shown: SHOWN, done: SHOWN + S.ta + 0.6, leaves: S.T, slow: true, flash: false, place, gate: S } : HYPERSPACE;
}
