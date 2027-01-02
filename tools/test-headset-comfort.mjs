// The settings of a battle in a VR headset: how much a movement narrows the view, a level horizon through a loop, the
// main hand, a grip that stays closed and both ways to turn.
import assert from 'node:assert/strict';
import * as THREE from 'three';

const kept = new Map();
globalThis.localStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
const { headsetOption, setHeadsetOption } = await import('../public/js/headsetsettings.js');
const { HeadsetComfort, LevelTurn, narrowingFor } = await import('../public/js/game/headsetcomfort.js');
const { Hand, HeadsetControllers } = await import('../public/js/game/headsetcontrollers.js');
const { Centre, tiltOf } = await import('../public/js/game/headsetview.js');

const near = (actual, expected, what, within = 1e-6) => assert.ok(Math.abs(actual - expected) < within, `${what}: ${actual} is not ${expected}`);
const turnOf = (axis, degrees) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis), THREE.MathUtils.degToRad(degrees));
const upOf = turn => new THREE.Vector3(0, 0, 1).applyQuaternion(turn),
  noseOf = turn => new THREE.Vector3(1, 0, 0).applyQuaternion(turn);

setHeadsetOption('turnStep', 45);
assert.equal(JSON.parse(kept.get('swr-vr-settings')).turnStep, 45);

// ---- the narrowed view ----
assert.equal(narrowingFor(0.05, 0), 0, 'a slow turn is no matter');
assert.equal(narrowingFor(2, 0), 1);
assert.equal(narrowingFor(0, 0.5), 0.5, 'half the stick is half of it');
{
  const comfort = new HeadsetComfort(),
    seat = { turn: new THREE.Quaternion() };
  let now = 1000;
  const run = (frames, isMoved, pushed) => {
    for (let i = 0; i < frames; i++) comfort.step(seat, isMoved, pushed, (now += 10));
  };
  run(50, true, 1);
  assert.ok(!comfort.isDrawn, 'nothing is drawn with the setting off');
  comfort.blink();
  run(1, true, 0);
  assert.ok(!comfort.isDrawn);
  setHeadsetOption('narrowing', 100);
  run(50, true, 1);
  near(comfort.material.uniforms.from.value, 0.55, 'all of it');
  run(100, true, 0);
  assert.ok(!comfort.isDrawn, 'open again at rest');
  run(50, false, 1);
  assert.ok(!comfort.isDrawn, 'not at the table');
  seat.turn.copy(turnOf([0, 0, 1], 45));
  run(1, true, 0);
  assert.ok(!comfort.isDrawn, 'a step is no movement');
  setHeadsetOption('blinks', true);
  comfort.blink();
  run(1, true, 0);
  assert.equal(comfort.material.uniforms.dark.value, 1);
  run(40, true, 0);
  assert.ok(!comfort.isDrawn, 'the blink is over');
}

// ---- the level horizon ----
{
  const level = new LevelTurn(),
    rolled = turnOf([0, 0, 1], 70).multiply(turnOf([1, 0, 0], 80)),
    flat = level.of(rolled, 0.01);
  near(noseOf(flat).dot(noseOf(rolled)), 1, 'it looks where the craft does');
  near(upOf(flat).z, 1, 'and is upright');
  // a whole loop: the nose goes all the way round, and the view never jumps
  let before = null;
  for (let angle = 0; angle <= 540; angle++) {
    const craft = turnOf([0, 1, 0], -angle),
      turn = level.of(craft, 0.02).clone();
    near(noseOf(turn).dot(noseOf(craft)), 1, 'the nose in a loop');
    if (before) assert.ok(THREE.MathUtils.radToDeg(before.angleTo(turn)) < 4.5, `a jump at ${angle}`);
    before = turn;
  }
  let turn;
  for (let i = 0; i < 200; i++) turn = level.of(turnOf([0, 1, 0], -540), 0.02);
  near(upOf(turn).z, 1, 'upright again after it');
}

// ---- the hands ----
const source = handedness => ({
  handedness,
  targetRayMode: 'tracked-pointer',
  targetRaySpace: {},
  gamepad: { buttons: Array.from({ length: 6 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
});
const sources = [source('left'), source('right')],
  battle = { post: 'fighter', session: { inputSources: sources }, comfort: { blink() {} }, isCentred: true },
  frame = { getPose: () => ({ transform: { position: new THREE.Vector3(), orientation: new THREE.Quaternion() } }) };
{
  const hands = Object.assign(Object.create(HeadsetControllers.prototype), { battle, left: new Hand(), right: new Hand(), fillPad() {} });
  hands.both = [hands.left, hands.right];
  hands.usual = { axes: [], buttons: [] };
  const read = () => hands.read(frame, null);
  read();
  assert.equal(hands.right.source.handedness, 'right');
  setHeadsetOption('mainHand', 'left');
  read();
  assert.deepEqual([hands.right.source.handedness, hands.left.source.handedness], ['left', 'right']);
  setHeadsetOption('mainHand', 'right');
  // the grip stays closed from one press to the next, in a craft
  const grip = sources[1].gamepad.buttons[1],
    press = pressed => {
      grip.pressed = pressed;
      read();
      return hands.right.isHeld(1);
    };
  assert.deepEqual([press(true), press(false)], [true, false]);
  setHeadsetOption('gripStays', true);
  assert.deepEqual([true, true, false, false, true, false].map(press), [true, true, true, true, false, false]);
  battle.post = 'foot';
  read();
  assert.deepEqual([press(true), press(false)], [true, false], 'not on foot');
  // turning
  const stick = sources[1].gamepad.axes;
  stick[2] = 1;
  read();
  near(hands.stepTurn(), -Math.PI / 4, 'a step of 45 degrees');
  assert.equal(hands.stepTurn(), 0, 'one at a time');
  setHeadsetOption('turning', 'smooth');
  hands.turnedAt = performance.now() - 50;
  const turned = THREE.MathUtils.radToDeg(hands.stepTurn());
  assert.ok(turned < -4 && turned > -9.1, `90 degrees a second: ${turned}`);
  // vibration
  let felt = null;
  sources[1].gamepad.hapticActuators = [{ pulse: async strength => (felt = strength) }];
  setHeadsetOption('vibration', 50);
  hands.right.shake(0.8, 10);
  assert.equal(felt, 0.4);
  setHeadsetOption('vibration', 0);
  felt = null;
  hands.right.shake(0.8, 10);
  assert.equal(felt, null);
}

// ---- the seat ----
{
  const centre = new Centre();
  centre.set({ position: new THREE.Vector3(0, 1.2, 0), orientation: new THREE.Quaternion() });
  centre.raise(0.2);
  centre.raise(0.2);
  near(centre.position.y, 1, 'the head is 20 cm over the seat');
  const over = turnOf([0, 0, 1], -7);
  near(tiltOf(new THREE.Quaternion(), over, centre)[0], 0.25, 'a quarter of the way');
  near(tiltOf(new THREE.Quaternion(), over, centre, 2)[0], 0.5, 'twice as soon');
}
assert.equal(headsetOption('height'), 0);
console.log('headset comfort ok');
