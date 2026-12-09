// The heat of a craft's guns in the Starfighter modes. Firing heats them, and they cool soon after it stops, so short
// bursts almost never overheat them. Held for a few seconds they overheat: they cannot fire until they have cooled,
// which takes longer than letting go in time would. Torpedoes, missiles, bombs and automatic turrets make no heat.
// Every craft goes by the same rule, pilots' and AI craft alike. Its limits come from its own guns, so a mod's craft
// need nothing set up for them. AI pilots differ only in how well they avoid it (heatCare in sfdifficulty.js).
// Part of the battle (sim.js fireFighterWeapons). The host decides when a joined pilot's guns overheat, and their own
// page works it out the same way meanwhile (sfnet.js).
import { boostClassOf, starfighterProfileForType } from './sfdefs.js';

//   hold      seconds of firing that overheat the guns: from `from` for the fastest-firing to `to` for the slowest...
//   ion, hero ...but these for ion guns, and for a hero's
//   rest      how long after its last shot the guns start to cool, at least
//   cool      how long they take to cool from just short of overheating
//   lock      how long overheated guns cannot fire
//   warn      how hot they are when the pilot is warned (a share of overheating)
//   again     how cool an AI pilot resting its guns lets them get
export const HEAT = { from: 4.2, to: 5.6, ion: 4, hero: 6, rest: 0.35, cool: 1.5, lock: 2, warn: 0.72, again: 0.35 };

// How fast the fastest and slowest guns fire (seconds between shots).
const FASTEST = 0.14,
  SLOWEST = 0.4;

export const isGun = proj => !!proj && (proj._isGun ??= !/TORPEDO|MISSILE|BOMB|ROCKET/i.test(proj.name));

// How `u`'s guns heat: `every`, the seconds between shots, `hold`, the seconds of firing that overheat them, and `rest`.
export function gunHeat(u, proj) {
  const every = (starfighterProfileForType(u.type).fireCd || 0.15) * 1.25,
    slow = Math.max(0, Math.min(1, (every - FASTEST) / (SLOWEST - FASTEST)));
  return {
    every,
    hold: boostClassOf(u.type) === 'hero' ? HEAT.hero : /ION/i.test(proj?.name || '') ? HEAT.ion : HEAT.from + (HEAT.to - HEAT.from) * slow,
    // (longer than the time between its shots, or guns that fire slowly would cool as they fire)
    rest: Math.max(HEAT.rest, every * 1.4)
  };
}

// How hot `u`'s guns are now (0 to 1, where 1 is overheated). Overheated guns show how much of the wait is left.
export function heatOf(u, now) {
  const h = u?.fstate?.heat;
  if (!h) return 0;
  if (now < h.until) return (h.until - now) / HEAT.lock;
  return Math.max(0, h.v - Math.max(0, now - h.at - h.rest) / HEAT.cool);
}

export const gunsLocked = (u, now) => now < (u?.fstate?.heat?.until ?? -1);

// Overheats `u`'s guns.
export function lockGuns(u, now) {
  const h = (u.fstate.heat ||= { v: 0, at: now, rest: HEAT.rest, until: -1, resting: false });
  h.v = 0;
  h.at = now;
  h.until = now + HEAT.lock;
}

// `u` has just fired a gun shot. (The second of a linked pair is fired at the same moment, so it adds nothing.)
// Returns whether it overheated the guns.
export function heatShot(world, u, proj) {
  if (!world.starfighterMode || !u.isFighter || !isGun(proj)) return false;
  const now = world.time,
    g = gunHeat(u, proj),
    h = (u.fstate.heat ||= { v: 0, at: now - g.every, rest: g.rest, until: -1, resting: false });
  if (now < h.until) return false;
  h.v = heatOf(u, now) + Math.min(now - h.at, g.every * 1.25) / g.hold;
  h.at = now;
  h.rest = g.rest;
  if (h.v < 1) return false;
  lockGuns(u, now);
  return true;
}

// Heats `u`'s guns by a set share at once (a linked shot, sfaltfire.js). Returns whether it overheated them.
export function addHeat(u, now, share) {
  const h = (u.fstate.heat ||= { v: 0, at: now, rest: HEAT.rest, until: -1, resting: false });
  if (now < h.until) return false;
  h.v = heatOf(u, now) + share;
  h.at = now;
  if (h.v < 1) return false;
  lockGuns(u, now);
  return true;
}

// Whether `u`'s guns must hold fire now: overheated, or rested by an AI pilot before they overheat. `care` is how hot
// that pilot lets them get (1: until they overheat); pilots who are people choose for themselves (null).
export function gunsRest(u, now, care = null) {
  const h = u.fstate?.heat;
  if (!h) return false;
  if (now < h.until) return true;
  if (care === null || care >= 1) return false;
  const v = heatOf(u, now);
  if (v >= care) h.resting = true;
  else if (v <= HEAT.again) h.resting = false;
  return h.resting;
}
