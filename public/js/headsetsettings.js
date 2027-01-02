// The player's settings for a battle in a VR headset (Options, Tweaks, VR headset). They count at once, also with the
// headset on. As they are by default nothing is added to the picture and the view goes along with the craft.
const STORE = 'swr-vr-settings';
const DEFAULTS = {
  narrowing: 0, // how far the view narrows while the player moves, in percent
  isLevel: false, // the horizon stays level in a fighter
  turnsAlong: true, // the view turns with the ship or vehicle the player steers
  blinks: false, // the view goes dark for a moment when it jumps
  turning: 'steps', // or 'smooth': what the right stick does
  turnStep: 30, // degrees
  turnSpeed: 90, // degrees a second
  walks: 'head', // or 'hand': the way a player on foot walks
  mainHand: 'right',
  plays: 'all', // or 'others': the VR controllers are left alone, for a gamepad or flight stick
  points: 'head', // or 'hand': what points while a gamepad or flight stick is used and VR controllers are there too
  steering: 100, // how soon a turned hand steers all the way, in percent
  gripStays: false, // a closed hand that steers stays closed until the grip is pressed again
  vibration: 100, // percent
  height: 0, // centimetres the player sits higher
  panels: 100, // size of the boards and screens, in percent
  sharpness: 100 // of what the headset asks for, in percent; from the next time it is put on
};

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

let settings = load();
// (a battle of a conquest has a page of its own)
if (typeof addEventListener === 'function')
  addEventListener('storage', event => {
    if (event.key === STORE) settings = load();
  });

export const headsetOption = name => settings[name];

export function setHeadsetOption(name, value) {
  settings[name] = value;
  try {
    localStorage.setItem(STORE, JSON.stringify(settings));
  } catch {}
}
