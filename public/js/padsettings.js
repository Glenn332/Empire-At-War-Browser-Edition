// The player's settings for controllers and the controller on the screen.
const STORE = 'swr-controller';
const DEFAULTS = { pointerSpeed: 100, deadZone: 15, vibration: true, onScreen: true, onScreenSize: 100 };

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

let settings = load();
if (typeof addEventListener === 'function')
  addEventListener('storage', event => {
    if (event.key === STORE) settings = load();
  });

export const padSetting = name => settings[name];

export function setPadSetting(name, value) {
  settings[name] = value;
  try {
    localStorage.setItem(STORE, JSON.stringify(settings));
  } catch {}
}
