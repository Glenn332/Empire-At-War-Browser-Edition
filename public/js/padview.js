// The controller as Battlefront reads it, filled every frame by padinput.js: the player's own dead zone and layout applied, and
// without the buttons the pointer took. It touches nothing of the page, so the modes can be run without one.
const BUTTON_COUNT = 16;

const view = {
  id: '',
  mapping: 'standard',
  connected: true,
  axes: [0, 0, 0, 0],
  buttons: Array.from({ length: BUTTON_COUNT }, () => ({ pressed: false, value: 0 })),
  vibrationActuator: null
};

let isConnected = false;

// connected: whether there is a controller and this page is the one in front.
export function connectPadView(connected) {
  isConnected = connected;
}

export const padView = view;

// A screen that has the controller to itself, which padinput.js then gives the buttons (setupscreen.js), or null.
export const padScreen = { shown: null };

// The controller, or null without one or while another page is in front.
export const gamePad = () => (isConnected ? view : null);
