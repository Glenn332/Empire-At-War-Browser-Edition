// The Battlefront settings of the Tweaks and where they are kept. A page fills its inputs from here (main.js), and a
// dedicated server, which has no page, puts the choices of its owner in the same places (server/modeoptions.mjs).
import { ticketLimit } from './battlefronttickets.js';
import { skySettings } from './skysettings.js';

export const PILOT_KEY = 'swr-space-shooter-settings';
export const PILOT_DEFAULTS = {
  sens: 1,
  invert: false,
  cam: 1,
  arcs: false,
  mouseRoll: false,
  assist: true,
  ret: 1,
  sticky: 0.25,
  skill: 0.5,
  speed: 1,
  size: 1,
  overlord: false,
  v: 3
};

// Rows of what PILOT_KEY stores, by their input. An input shows `scale` times what is stored; without one it is a box.
export const pilotRows = {
  optSpaceSens: { key: 'sens', scale: 100 },
  optSpaceCentre: { key: 'ret', scale: 10 },
  optSpaceCam: { key: 'cam', scale: 100 },
  optSpaceSticky: { key: 'sticky', scale: 100 },
  optSpaceSpeed: { key: 'speed', scale: 100 },
  optSpaceSize: { key: 'size', scale: 100 },
  optSpaceSkill: { key: 'skill', scale: 100 },
  optSpaceInvert: { key: 'invert' },
  optSpaceRoll: { key: 'mouseRoll' },
  optSpaceOverlord: { key: 'overlord' },
  optSpaceAssist: { key: 'assist' }
};

// Sliders with a place of their own in the storage, by their input. The game reads them from `flag` of the window, as
// the value of the input divided by `scale`.
export const forceRows = {
  optSpaceCap: { key: 'swr-space-cap', flag: 'spaceShooterCap', initial: 50, min: 10, max: 150, scale: 1 },
  optSpaceShips: { key: 'swr-space-ships', flag: 'spaceShooterShips', initial: 4, min: 0, max: 20, scale: 1 },
  optSpaceCapitals: { key: 'swr-space-capitals', flag: 'spaceShooterCapitals', initial: 2, min: 0, max: 10, scale: 1 },
  optSpaceTickets: { key: 'swr-space-tickets', flag: 'spaceShooterTickets', initial: 1200, min: 100, max: ticketLimit, scale: 1 },
  ...Object.fromEntries(skySettings.map(({ input, key, flag, initial, min, max }) => [input, { key, flag, initial, min, max, scale: 1 }])),
  optShooterVehicles: { key: 'swr-shooter-vehicles', flag: 'shooterVehicles', initial: 6, min: 1, max: 31, scale: 1 },
  optShooterCap: { key: 'swr-shooter-cap', flag: 'shooterCap', initial: 50, min: 10, max: 200, scale: 1 },
  optShooterTickets: { key: 'swr-shooter-tickets', flag: 'shooterTickets', initial: 150, min: 50, max: ticketLimit, scale: 1 },
  optShooterConquest: { key: 'swr-shooter-conquest', flag: 'shooterConquest', initial: 20, min: 10, max: 50, scale: 10 }
};

export const landOverlordRow = { input: 'optShooterOverlord', key: 'swr-shooter-overlord', flag: 'shooterOverlord' };

export function pilotSettings() {
  try {
    return { ...PILOT_DEFAULTS, ...JSON.parse(localStorage.getItem(PILOT_KEY) || '{}') };
  } catch {
    return { ...PILOT_DEFAULTS };
  }
}

const within = (value, least, most, fallback) => (Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : fallback);

// What the host of a multiplayer game decides for the pages of the players who join. It goes with the setup, and with
// that of a battle without Battlefront for singleUnits (singleunits.js).
export function hostBattlefront() {
  const { speed, skill, overlord } = pilotSettings();
  return {
    fighterSpeed: within(speed, 0.5, 2, 1),
    pilotSkill: within(skill, 0, 1, 0.5),
    spaceOverlord: !!overlord,
    landOverlord: !!globalThis[landOverlordRow.flag],
    singleUnits: globalThis.singleUnits === true
  };
}

export const isJoined = ({ net, shooterNet } = {}) => (!!net && net.me !== 0) || shooterNet?.role === 'client';

// The host's choice on the page of a player who joined, `own` on any other. (A host of an older save sent none.)
export function decidedByHost(setup, name, own) {
  const sent = isJoined(setup) ? setup.battlefront?.[name] : undefined;
  return typeof sent === typeof own ? sent : own;
}
