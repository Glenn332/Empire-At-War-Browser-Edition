// Fair hits for pilots on other pages, in a host-run battle (sfnet.js). A joined pilot sees every other craft where it
// was a moment ago: the news takes time to reach them, and what they fire takes time to reach the host. Their guns are
// tested against where they saw each craft, so a bolt that hits on their screen hits. Only starfighters are put back:
// ships are big and slow. The delay made up for is limited, so a pilot under fire is never hit long after breaking
// away, and the same for everyone.
//
// Homing torpedoes and missiles are not put back: where they are is the host's to say, and every page is shown it.

export const MAX_REWIND = 0.35;
const KEEP = Math.ceil((MAX_REWIND + 0.15) * 30);

// Notes where every starfighter is now (once a step of the host's battle).
export function notePast(world) {
  for (const u of world.units) {
    if (u.dead || !u.isFighter) continue;
    // (a ring of KEEP steps, four numbers each)
    const past = (u.netPast ||= { at: new Float64Array(KEEP * 4).fill(NaN), n: 0 }),
      i = (past.n++ % KEEP) * 4;
    past.at[i] = world.time;
    past.at[i + 1] = u.x;
    past.at[i + 2] = u.y;
    past.at[i + 3] = u.z || 0;
    // (how far across the map it has been from here over the ring: no place pastPlace gives is further, so a shot
    // further than that from it now cannot strike it: sim.js shotStrike)
    let far = 0;
    for (let k = 0, at = past.at; k < Math.min(KEEP, past.n); k++) {
      const j = k * 4,
        d = (at[j + 1] - u.x) ** 2 + (at[j + 2] - u.y) ** 2;
      if (d > far) far = d;
    }
    past.spread = Math.sqrt(far);
  }
}

// Where starfighter `u` was at `time`, in `out`: between the two steps round it, or where it is now if that is not
// known (it has only just arrived).
export function pastPlace(u, time, out) {
  out.x = u.x;
  out.y = u.y;
  out.z = u.z || 0;
  const past = u.netPast;
  if (!past) return out;
  const at = past.at,
    last = past.n - 1;
  for (let k = 0, next = -1; k < Math.min(KEEP, past.n); k++) {
    const i = ((last - k) % KEEP) * 4;
    if (at[i] <= time) {
      const f = next < 0 ? 0 : (time - at[i]) / (at[next] - at[i] || 1);
      out.x = next < 0 ? at[i + 1] : at[i + 1] + (at[next + 1] - at[i + 1]) * f;
      out.y = next < 0 ? at[i + 2] : at[i + 2] + (at[next + 2] - at[i + 2]) * f;
      out.z = next < 0 ? at[i + 3] : at[i + 3] + (at[next + 3] - at[i + 3]) * f;
      return out;
    }
    next = i;
  }
  return out;
}

// How far behind the host a pilot sees the battle, from the time their page was showing when it sent `shown`: evened
// out over their messages, and limited.
export function seenDelay(was, now, shown) {
  if (!Number.isFinite(shown)) return was || 0;
  const is = Math.max(0, Math.min(MAX_REWIND, now - shown));
  return was === undefined ? is : was + (is - was) * 0.1;
}
