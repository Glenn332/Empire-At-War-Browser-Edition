// Cruising in the Starfighter modes: how a craft crosses the battle faster than it fights. Held at full throttle and
// flying fairly straight, a craft at its ordinary top speed slowly gains more, up to its cruising speed, about twice
// its top speed. A boost only brings a craft quickly up to its top speed, never past it: cruising is the one way to go
// faster. Firing, a hard turn and any damage each end it: the craft quickly drops to its ordinary speed and must wait
// to cruise again. A strike's bombers (sfEventBomber) never cruise.
// Part of the battle: pilots' craft, their wingmen and AI craft all go by it (battlefrontflight.js, fotgflightai.js).
import { ionLeft } from './ioneffect.js';
import { boostClassOf } from './starfighterdefs.js';

//   gain   how much faster than its top speed each class of craft can cruise (as a share of it)
//   cap    the fastest any craft can cruise (units a second)
//   build  how long it takes to get there from its top speed (the engines add a second or two), and `drop` back
//          again (seconds)
//   turn   how hard a turn ends it (a share of the craft's hardest)
//   after  how long a craft waits after each thing that ends it (seconds)
export const CRUISE = {
  gain: { bomber: 1.1, multirole: 1, hero: 1, interceptor: 0.9 },
  cap: 600,
  build: 4,
  drop: 1.2,
  turn: 0.6,
  after: { hit: 5, fire: 3, turn: 1.5 }
};

// The fastest `u` can cruise, its top speed being `top`: 0 when it cannot.
export function cruiseSpeed(u, top) {
  if (u.sfEventBomber || !(top > 0)) return 0;
  const most = Math.min(CRUISE.cap, top * (1 + CRUISE.gain[boostClassOf(u.type)]));
  return most > top * 1.02 ? most : 0;
}

// One step of `u`'s cruising. `from` is its speed at full throttle (with its S-foils as they are), `ready` whether it
// is held there, `load` how hard it is turning (0 to 1), and `boosting` and `firing` whether it is. Returns the speed
// cruising gives it, 0 when it is not cruising. Kept in u.fstate.cruise: `speed` as returned, and `drop`, how fast
// the craft must lose what is left of its cruising speed (units a second), until it is back at its ordinary speed.
export function stepCruise(world, u, dt, { top, from = top, ready, load = 0, boosting = false, firing = false }) {
  const st = u.fstate,
    now = world.time,
    c = (st.cruise ||= { speed: 0, drop: 0, until: 0, at: now });
  // (a craft just taken over, or out of a jump, starts afresh)
  if (now - c.at > dt * 3 + 0.05) c.speed = c.drop = 0;
  c.at = now;
  const most = cruiseSpeed(u, top),
    wait = CRUISE.after;
  c.until = Math.max(c.until, (u.lastHitTime ?? -99) + wait.hit);
  if (firing) c.until = Math.max(c.until, now + wait.fire);
  if (load > CRUISE.turn) c.until = Math.max(c.until, now + wait.turn);
  if (!ready || now < c.until || !(most > from) || ionLeft(u) > 0) {
    if (c.speed) c.drop = Math.max(1, most - top) / CRUISE.drop;
    c.speed = 0;
    return 0;
  }
  if (!c.speed && u.speed < from * 0.97) return 0;
  c.drop = 0;
  c.speed = Math.min(most, Math.max(c.speed, from, boosting ? u.speed : 0) + ((most - top) / CRUISE.build) * dt);
  return c.speed;
}

// How far `u` is into its cruising speed (0 to 1), for the view, the sound and the flight HUD.
export function cruiseShare(u, top) {
  const most = u?.fstate?.cruise?.speed > 0 ? cruiseSpeed(u, top) : 0;
  return most ? Math.max(0, Math.min(1, (Math.min(u.speed, u.fstate.cruise.speed) - top) / (most - top))) : 0;
}
