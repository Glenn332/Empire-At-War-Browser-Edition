// A gamepad and a flight stick of a player in a VR headset, alone and beside the controllers in the hands.
import assert from 'node:assert/strict';
const kept = new Map();
globalThis.localStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: key => kept.delete(key) };
const { setHeadsetOption } = await import('../public/js/headsetsettings.js');
const { BUTTON, BUTTON_COUNT } = await import('../public/js/padlayouts.js');
const { HeadsetOthers } = await import('../public/js/game/headsetothers.js');
const { LOWER, TRIGGER, UPPER } = await import('../public/js/game/handbuttons.js');
const { HeadsetControllers } = await import('../public/js/game/headsetcontrollers.js');

const padWith = (buttons = [], axes = [0, 0, 0, 0]) => ({
  axes,
  isInUse: buttons.length > 0 || axes.some(Boolean),
  held: Array.from({ length: BUTTON_COUNT }, (_, button) => buttons.includes(button)),
  pulls: Array(BUTTON_COUNT).fill(0),
  motor: null
});
const handWith = pressed => ({ gamepad: { buttons: [{ pressed, value: 0 }], axes: [0, 0, 0, 0] } });
const usual = () => ({ axes: [0, 0, 0, 0], buttons: Array.from({ length: BUTTON_COUNT }, () => ({ pressed: false, value: 0 })) });
const stickOf = (down, roll = 0, pitch = 0) => ({ flightStick: { isActive: true, roll, pitch, yaw: 0, down: new Set(down) } });

// Who points: the head once the gamepad is used, the hand as soon as its controller is, and always the hand when wanted.
{
  const others = new HeadsetOthers(),
    still = [handWith(false)];
  others.read(padWith(), null, still, null);
  assert.ok(!others.points, 'a gamepad that lies still changes nothing');
  others.read(padWith([BUTTON.A]), null, still, null);
  assert.ok(others.points, 'the head');
  others.read(padWith(), null, still, null);
  assert.ok(others.points, 'still, with nothing pressed');
  others.read(padWith([BUTTON.A]), null, still, 'fighter');
  assert.ok(!others.points, 'the hands stay in a fighter');
  others.read(padWith([BUTTON.A]), null, [handWith(true)], null);
  assert.ok(!others.points, 'the hand');
  setHeadsetOption('points', 'hand');
  others.read(padWith([BUTTON.A]), null, still, null);
  assert.ok(others.isLatest && !others.points, 'the hand goes on pointing');
  others.read(padWith(), null, [], null);
  assert.ok(others.points, 'without one the head has to');
  setHeadsetOption('points', 'head');
  others.read(null, null, [], null);
  assert.ok(!others.isThere && !others.points, 'nothing is there');
}

// What the buttons are at the table and elsewhere.
{
  const others = new HeadsetOthers(),
    buttonsOf = (buttons, post, table) => {
      others.read(padWith(buttons), null, [], post);
      return others.handButtons(post, table);
    };
  assert.ok(buttonsOf([BUTTON.A], null, 'units').right[TRIGGER], 'A selects');
  assert.ok(!buttonsOf([BUTTON.A], null, 'start').right[TRIGGER], 'A starts the marked craft, which the battle does itself');
  assert.ok(buttonsOf([BUTTON.B], null, 'units').right[LOWER], 'B orders');
  assert.ok(buttonsOf([BUTTON.B], null, 'placing').right[UPPER], 'B cancels');
  assert.ok(buttonsOf([BUTTON.RT], 'ship').right[TRIGGER], 'RT picks a target');
  assert.ok(!buttonsOf([BUTTON.RT], 'fighter').right[TRIGGER], 'RT is that of the gamepad in a fighter');
  others.read(null, stickOf(['Fire']), [], null);
  assert.ok(others.points && others.handButtons(null, 'start').right[TRIGGER], 'the trigger of a flight stick');
}

// They are added to what the hands do, and what is pushed further counts.
{
  const others = new HeadsetOthers(),
    controller = usual();
  controller.axes = [0.2, -0.9, 0, 0];
  controller.buttons[BUTTON.B].pressed = true;
  others.read(padWith([BUTTON.RT, BUTTON.X], [0.8, 0.1, 0.5, 0]), null, [handWith(false)], 'fighter');
  others.addTo(controller, 'fighter');
  assert.deepEqual(controller.axes, [0.8, -0.9, 0.5, 0]);
  assert.deepEqual(
    controller.buttons.flatMap(({ pressed }, button) => (pressed ? [button] : [])),
    [BUTTON.B, BUTTON.X, BUTTON.RT]
  );
  const onFoot = usual();
  others.addTo(onFoot, 'foot', [BUTTON.RT]);
  assert.deepEqual([onFoot.axes[2], onFoot.buttons[BUTTON.RT].pressed], [0, false], 'the seat turns, and the hand that points fires');
  others.read(null, stickOf([], 0.6, -0.4), [], 'fighter');
  const inFighter = usual();
  others.addTo(inFighter, 'fighter');
  assert.deepEqual(inFighter.axes, [0, 0, 0, 0], 'a flight stick flies by itself');
}

// The press that has the head take over from the hand counts, and only once.
{
  const battle = { post: null, session: { inputSources: [] }, pose: null, centre: null },
    controllers = new HeadsetControllers(battle),
    frame = { getPose: () => null },
    source = { handedness: 'right', targetRayMode: 'tracked-pointer', ...handWith(false) };
  battle.session.inputSources = [source];
  controllers.fillPad = () => {};
  const read = pad => controllers.read(frame, null, pad);
  read(padWith());
  assert.ok(controllers.hasHands && !controllers.others.points);
  read(padWith([BUTTON.RT]));
  assert.ok(controllers.others.points && controllers.right.isDown(TRIGGER), 'pressed');
  read(padWith([BUTTON.RT]));
  assert.ok(controllers.right.isHeld(TRIGGER) && !controllers.right.isDown(TRIGGER), 'held');
  setHeadsetOption('plays', 'others');
  source.gamepad.buttons[0].pressed = true;
  read(padWith());
  assert.ok(!controllers.hasHands && controllers.others.points, 'the VR controllers are left out');
  read(null);
  assert.equal(controllers.pad, null);
}
console.log('VR with a gamepad or flight stick passed');
