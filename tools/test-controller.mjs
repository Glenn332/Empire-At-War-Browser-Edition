// Controllers and flight sticks: what the D-pad goes to, what Battlefront sees of a controller, the player's own buttons, and how the axes, hats
// and buttons of a flight stick and throttle reach the craft.
import assert from 'node:assert/strict';

const kept = new Map();
globalThis.localStorage = { getItem: name => kept.get(name) ?? null, setItem: (name, value) => void kept.set(name, String(value)), removeItem: name => void kept.delete(name) };
let connected = [];
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => connected }, configurable: true });

const { nearestThatWay } = await import('../public/js/padinput.js');
const { gamePad } = await import('../public/js/padview.js');
const { BUTTON, PAD_LAYOUTS, assignPadButton, givePadButton, isPadButtonAwaited, listenForPadButton, padKey, padLayout, padText, resetPadLayout } = await import('../public/js/padlayouts.js');
const { FlightStick, assignControl, controlName, flightLayout, hatQuarter, invertAxis, isFlightDevice, resetFlightLayout } = await import('../public/js/flightstick.js');

const HAT_AT_REST = 3.2857;
const buttons = count => Array.from({ length: count }, () => ({ pressed: false, value: 0 }));
const device = (id, axes, buttonCount, mapping = '') => ({ id, index: 0, mapping, connected: true, axes, buttons: buttons(buttonCount) });
const press = (from, index, isDown = true) => (from.buttons[index] = { pressed: isDown, value: isDown ? 1 : 0 });

// the D-pad: the nearest control that way, one straight ahead before a nearer one off to the side
{
  const ahead = { x: 100, y: 200 },
    aside = { x: 190, y: 160 },
    behind = { x: 100, y: 40 };
  assert.equal(nearestThatWay([aside, behind, ahead], 100, 100, 0, 1), ahead);
  assert.equal(nearestThatWay([aside, behind, ahead], 100, 100, 0, -1), behind);
  assert.equal(nearestThatWay([behind], 100, 100, 1, 0), null);
}

assert.equal(gamePad(), null, 'no controller, none for Battlefront');

// the player's own buttons: two swap, each part of the game has its own, and the texts name them
{
  const isWhole = id => assert.deepEqual([...padLayout(id)].sort((a, b) => a - b), Object.values(BUTTON));
  assignPadButton('land', BUTTON.A, BUTTON.X);
  assert.equal(padKey('land', BUTTON.A), 'X');
  assert.equal(padKey('land', BUTTON.X), 'A');
  assert.equal(padKey('fighter', BUTTON.A), 'A');
  assert.equal(padText('land', 'View + A'), 'View + X');
  assert.equal(padText('land', 'L3, B, A'), 'L3, B, X');
  assignPadButton('land', BUTTON.A, BUTTON.B);
  isWhole('land');
  assert.deepEqual([BUTTON.A, BUTTON.B, BUTTON.X].map(button => padKey('land', button)), ['B', 'X', 'A']);
  assert.deepEqual(JSON.parse(kept.get('swr-controller-buttons')).land, [...padLayout('land')]);
  assignPadButton('fighter', BUTTON.UP, BUTTON.R3);
  assert.equal(padText('fighter', 'View + D-pad'), 'View + R3 / D-pad left / D-pad right / D-pad down');
  assert.equal(padText('fighter', 'Next subsystem'), 'Next subsystem');
  resetPadLayout('land');
  assert.equal(padKey('land', BUTTON.A), 'A');
  assert.equal(padKey('fighter', BUTTON.UP), 'R3', 'the other parts keep theirs');
  resetPadLayout();
  assert.equal(padKey('fighter', BUTTON.UP), 'D-pad up');
  assert.equal(kept.has('swr-controller-buttons'), false);
  for (const { id, rows } of PAD_LAYOUTS) assert.equal(new Set(rows.map(([usual]) => usual)).size, rows.length, id + ' names a button once');
  let given = null;
  const stop = listenForPadButton(button => (given = button));
  givePadButton(BUTTON.RB);
  assert.equal(given, BUTTON.RB);
  assert.equal(isPadButtonAwaited(), false);
  stop();
}

// a hat reported as an axis: eighths clockwise from up, outside -1 to 1 when let go
assert.equal(hatQuarter(-1), 0);
assert.equal(hatQuarter(-1 + 4 / 7), 1);
assert.equal(hatQuarter(-1 + 8 / 7), 2);
assert.equal(hatQuarter(-1 + 12 / 7), 3);
assert.equal(hatQuarter(HAT_AT_REST), -1);

const stick = device('T.16000M (Vendor: 044f Product: b10a)', [0, 0, 0, 0, 0, 0, 1, 0, 0, HAT_AT_REST], 16),
  throttle = device('TWCS Throttle (Vendor: 044f Product: b687)', [0, 0, 1, 0, 0, 0, 0, 0], 14),
  controller = device('Xbox Wireless Controller (STANDARD GAMEPAD)', [0, 0, 0, 0], 17, 'standard');
assert.ok(isFlightDevice(stick) && isFlightDevice(throttle));
assert.ok(!isFlightDevice(controller));

// the usual layout: the lever of a separate throttle before the one on the stick
connected = [stick, throttle, controller];
assert.equal(flightLayout().axes.Roll.device, stick.id);
assert.equal(flightLayout().axes.Throttle.device, throttle.id);
assert.equal(controlName(flightLayout().axes.Pitch, true), '1: axis 2');
assert.equal(controlName(flightLayout().axes.Pitch), 'T.16000M: axis 2');
assert.equal(controlName(flightLayout().buttons.Power_Shields, true), '1: hat right');
assert.equal(controlName(null), 'Not set');

// at rest a stick leaves the craft to the mouse; moved, it flies
{
  const flight = new FlightStick();
  flight.read();
  assert.equal(flight.isActive, false);
  assert.equal(flight.throttle, null);
  stick.axes[0] = 1;
  flight.read();
  assert.equal(flight.isActive, true);
  assert.equal(flight.roll, 1);
  stick.axes[0] = 0;
  throttle.axes[2] = -1;
  flight.read();
  assert.equal(flight.throttle, 1, 'the lever pushed forward is full throttle');
  assert.equal(flight.roll, 0);
  press(stick, 0);
  flight.read();
  assert.deepEqual(flight.pressed, ['Fire']);
  flight.read();
  assert.deepEqual(flight.pressed, [], 'a held button is pressed once');
  press(stick, 0, false);
  flight.read();
  assert.deepEqual(flight.released, ['Fire']);
  // pulled out while a button is down, it lets go of it
  press(stick, 0);
  flight.read();
  connected = [];
  flight.read();
  assert.deepEqual(flight.released, ['Fire']);
  assert.equal(flight.isActive, false);
  press(stick, 0, false);
}

// a control does one thing, and an axis can be turned round
connected = [stick, throttle];
assignControl('buttons', 'Boost', { device: stick.id, index: 0 });
assert.equal(flightLayout().buttons.Fire, undefined);
assert.equal(flightLayout().buttons.Boost.index, 0);
invertAxis('Pitch');
{
  const flight = new FlightStick();
  flight.read();
  stick.axes[1] = 1;
  flight.read();
  assert.equal(flight.pitch, -1);
  stick.axes[1] = 0;
}
resetFlightLayout();
assert.equal(flightLayout().buttons.Fire.index, 0);
assert.equal(flightLayout().axes.Pitch.isInverted, false);

console.log('controller: ok');
