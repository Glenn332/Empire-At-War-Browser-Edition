// Control.Set_Chase_Camera: how the view from behind a craft follows it, in frames of any length, and that it stays as it is
// for a mode that sets nothing.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { ChaseCamera } from '../public/js/game/chasecamera.js';
import { chaseValuesFrom } from '../public/js/game/chasevalues.js';
import { controlObject, ControlRules } from '../public/js/game/controlrules.js';
import { SpaceShooter } from '../public/js/game/spaceshooter.js';

const DEGREE = Math.PI / 180,
  near = (value, wanted, room, what) => assert.ok(Math.abs(value - wanted) <= room, `${what}: ${value}, not ${wanted}`),
  MOVES = {
    Follow: 8,
    Follow_Boost: 6,
    Trail_Turn: 7,
    Trail_Climb: 4.5,
    Trail_Speed: 0.4,
    Trail_From: 60,
    Trail_To: 280,
    Lean: 8,
    Slide: 0.15,
    Slide_Climb: -0.04,
    Bank: 0.55,
    Bank_Most: 45,
    Look_Ahead: 600
  };

// ---- what a script sets, and what a joined page gets ----
const rules = new ControlRules(),
  Control = controlObject({ world: { controlRules: rules, time: 0 }, game: {}, absent: () => () => undefined }),
  fighter = { type: { name: 'My_Fighter' }, squad: { type: { name: 'My_Squadron' } } },
  other = { type: { name: 'My_Bomber' } };
assert.equal(rules.chase.of(fighter), null, 'nothing is set by itself');
Control.Set_Chase_Camera({ Follow: 8, Lean: 400 });
assert.deepEqual(rules.chase.of(fighter), { Follow: 8, Lean: 45 }, 'within its limits');
assert.throws(() => Control.Set_Chase_Camera({ Folow: 8 }), /Folow is no value of the camera/);
assert.throws(() => Control.Set_Chase_Camera({ Follow: 'fast' }), /needs a number/);
rules.setChaseCamera('My_Squadron', { Lean: 3 });
rules.setChaseCamera('My_Fighter', { Lean: 5 });
assert.deepEqual(rules.chase.of(fighter), { Follow: 8, Lean: 3 }, 'the squadron goes before the craft, and both before all');
assert.deepEqual(rules.chase.of({ type: fighter.type }), { Follow: 8, Lean: 5 });
assert.deepEqual(rules.chase.of(other), { Follow: 8, Lean: 45 });
const page = new ControlRules();
page.takeNet(JSON.parse(JSON.stringify(rules.netRows())));
assert.deepEqual(
  [page.chase.of(fighter), page.chase.of(other)],
  [rules.chase.of(fighter), rules.chase.of(other)],
  'the same for who joined'
);
page.takeNet({ C: [{ Lean: 'x', Follow: 1e9 }, [['A', null], 'B', [3, {}]]] });
assert.deepEqual([page.chase.of(other), page.chase.byType.size], [{ Follow: 60 }, 0], 'bad rows are left out');
Control.Set_Chase_Camera(false);
assert.deepEqual(rules.chase.of(other), null);
rules.setChaseCamera('My_Squadron', null);
rules.setChaseCamera('My_Fighter', null);
assert.equal(chaseValuesFrom({}), null);

// ---- a craft as its page flies it, without a picture ----
function flying(values, type = 'My_Fighter') {
  const control = new ControlRules(),
    camera = new THREE.PerspectiveCamera(70, 2, 1, 1e5),
    craft = {
      x: 0,
      y: 0,
      z: 0,
      speed: 200,
      maxSpeed: 200,
      visualRadius: 11,
      dead: false,
      type: { name: type },
      scale: 1,
      model: { box: new THREE.Box3(new THREE.Vector3(-16, -8, -4), new THREE.Vector3(16, 8, 4)) }
    };
  if (values) control.setChaseCamera('', values);
  const shooter = Object.assign(Object.create(SpaceShooter.prototype), {
    world: { controlRules: control, time: 0, units: [craft] },
    me: craft,
    r: { camera },
    kind: 'fighter',
    liking: { shake: 1 },
    cam: {
      q: new THREE.Quaternion(),
      pos: new THREE.Vector3(),
      yaw: 0,
      pitch: 0,
      dist: 1,
      lookYaw: 0,
      lookPitch: 0,
      shake: 0,
      behind: false,
      fov: 70,
      ready: false
    },
    chase: new ChaseCamera(),
    qShow: new THREE.Quaternion(),
    av: { p: 0, y: 0, r: 0 },
    ctl: { pitch: 0, yaw: 0, roll: 0 },
    keys: new Set(),
    pad: {},
    focusK: 0,
    pull: 0,
    bayFlight: { constrainCamera() {} }
  });
  return { shooter, craft, camera };
}
const _step = new THREE.Quaternion(),
  turned = (flight, seconds, yaw, pitch = 0) => {
    flight.shooter.qShow.multiply(_step.setFromEuler(new THREE.Euler(0, -pitch * seconds, -yaw * seconds))).normalize();
    flight.shooter.camera(seconds);
  },
  noseOf = ({ shooter }) => new THREE.Vector3(1, 0, 0).applyQuaternion(shooter.qShow),
  behindBy = ({ shooter }) =>
    new THREE.Vector3(1, 0, 0).applyQuaternion(shooter.cam.q).angleTo(new THREE.Vector3(1, 0, 0).applyQuaternion(shooter.qShow)) / DEGREE,
  poseOf = ({ camera }) => [...camera.position.toArray(), ...camera.quaternion.toArray(), camera.fov];

// ---- a steady turn is trailed by the same angle at every frame rate, and in uneven frames ----
{
  const slow = { Follow: 8 },
    at = [30, 60, 144].map(rate => {
      const flight = flying(slow);
      flight.shooter.camera(1 / rate);
      for (let i = 0; i < rate * 3; i++) turned(flight, 1 / rate, 0.5);
      return behindBy(flight);
    });
  for (const angle of at) near(angle, 0.5 / 8 / DEGREE, 0.02, 'trailed by how far it turns in an eighth of a second');
  const flight = flying(slow),
    seen = [];
  flight.shooter.camera(0.01);
  for (let i = 0; i < 400; i++) {
    turned(flight, i % 3 ? 0.008 : 0.025, 0.5);
    if (i > 250) seen.push(behindBy(flight));
  }
  assert.ok(Math.max(...seen) - Math.min(...seen) < 0.01, 'and does not shake in the view when the frames are uneven');
  turned(flight, 0, 0);
  assert.ok(poseOf(flight).every(Number.isFinite), 'a frame without length is no trouble');
}

// ---- nor when the steps of the battle and the frames do not fall together: the craft drawn turns now more, now less than the frame is long ----
for (const frames of [[1000 / 144], [1000 / 60], [11, 23, 16, 9, 31, 14], [70, 12]]) {
  const flight = flying({ Follow: 8 }),
    { shooter } = flight,
    step = 1 / 30,
    clock = performance.now,
    seen = [];
  Object.assign(shooter, { q: new THREE.Quaternion(), qPrev: new THREE.Quaternion(), flown: 0, stepFor: 0, shownTo: 0, stepAt: 0 });
  let now = 1000,
    owed = 0;
  performance.now = () => now;
  try {
    shooter.camera(0);
    for (let i = 0; i < 900; i++) {
      const seconds = frames[i % frames.length] / 1000;
      now += seconds * 1000;
      for (owed += seconds; owed >= step; owed -= step) {
        shooter.beginStep(step);
        shooter.q.multiply(_step.setFromEuler(new THREE.Euler(0, 0, -0.9 * step))).normalize();
      }
      shooter.showTurn(now, 1);
      shooter.camera(seconds);
      if (i > 500) seen.push(behindBy(flight));
    }
  } finally {
    performance.now = clock;
  }
  near(Math.max(...seen), 0.9 / 8 / DEGREE, 0.02, `frames of ${frames.map(Math.round)} ms: trailed by as much`);
  assert.ok(
    Math.max(...seen) - Math.min(...seen) < 0.01,
    `and it does not shake (${(Math.max(...seen) - Math.min(...seen)).toFixed(3)} degrees)`
  );
}

// ---- never further behind than it may be, more at speed, and less quickly in a boost ----
{
  const flight = flying({ ...MOVES, Lean: 0, Slide: 0, Slide_Climb: 0 });
  flight.shooter.camera(1 / 60);
  for (let i = 0; i < 120; i++) turned(flight, 1 / 60, 3);
  const harder = 1 + (0.4 * (200 - 60)) / 220;
  near(behindBy(flight), 7 * harder, 0.05, 'sideways');
  flight.craft.speed = 50;
  for (let i = 0; i < 120; i++) turned(flight, 1 / 60, 0, 3);
  near(behindBy(flight), 4.5, 0.05, 'up and down, slowly flown');
  const trail = boosting => {
    const one = flying(MOVES);
    one.craft.speed = 50;
    one.shooter.boosting = boosting;
    one.shooter.camera(1 / 60);
    for (let i = 0; i < 240; i++) turned(one, 1 / 60, 0.4);
    return behindBy(one);
  };
  near(trail(false), 0.4 / 8 / DEGREE, 0.02, 'without a boost');
  near(trail(true), 0.4 / 6 / DEGREE, 0.02, 'in a boost');
}

// ---- it looks at the place ahead of the nose, and leans and slides into the turn ----
{
  const flight = flying(MOVES),
    { shooter, camera, craft } = flight;
  shooter.camera(1 / 60);
  const ahead = () =>
    noseOf(flight)
      .multiplyScalar(600)
      .add(new THREE.Vector3(craft.x, craft.y, craft.z))
      .project(camera);
  shooter.ctl.yaw = 1;
  let most = 0;
  for (let i = 0; i < 180; i++) {
    turned(flight, 1 / 60, 0.6);
    camera.updateMatrixWorld();
    const { x, y } = ahead();
    assert.ok(Math.hypot(x, y) < 1e-6, 'the place its guns point at stays in the middle');
    most = Math.min(most, shooter.chase.lean);
  }
  near(shooter.chase.lean / DEGREE, -8, 0.1, 'leans to the right with the stick to the right');
  assert.ok(most / DEGREE < -8.3, 'and swings a little past first');
  const right = new THREE.Vector3(0, -1, 0).applyQuaternion(shooter.qShow),
    straight = flying({ ...MOVES, Slide: 0 });
  straight.shooter.camera(1 / 60);
  straight.shooter.ctl.yaw = 1;
  for (let i = 0; i < 180; i++) turned(straight, 1 / 60, 0.6);
  const aside = camera.position.clone().sub(straight.camera.position);
  near(aside.dot(right) / (11 * 4.3), 0.15, 0.002, 'slides to the inside of it');
  // looking back: no slide, and the lean the other way round
  shooter.keys.add('Look_Behind');
  shooter.camera(1 / 60);
  near(camera.getWorldDirection(new THREE.Vector3()).dot(noseOf(flight)), -1, 0.02, 'looks back');

  // turning round for a look and back leaves lean, slide and the distance of a boost as they are; only the trailing ends
  const boosting = flying({ ...MOVES, Distance_Boost: 0.15 });
  boosting.shooter.boosting = true;
  boosting.shooter.ctl.yaw = 1;
  for (let i = 0; i < 180; i++) turned(boosting, 1 / 60, 0.6);
  const { chase } = boosting.shooter,
    { lean, slideSide, boosted } = chase;
  assert.ok(boosted > 0.95 && lean < -0.1, 'boosts through a turn');
  for (const change of ['add', 'delete']) {
    boosting.shooter.keys[change]('Look_Behind');
    boosting.shooter.cam.ready = false; // as the key does it
    boosting.shooter.camera(1 / 60);
    near(chase.lean, lean, 0.002, `lean, ${change}`);
    near(chase.slideSide, slideSide, 0.01, `slide, ${change}`);
    near(chase.boosted, boosted, 0.01, `distance, ${change}`);
    near(boosting.shooter.cam.q.angleTo(chase.was), 0, 1e-6, `trailing, ${change}`);
  }
}

// ---- the craft is drawn banked further, but not while it rolls by hand ----
{
  const chase = new ChaseCamera();
  let bank = 0;
  for (let i = 0; i < 120; i++) bank = chase.bankFrom(bank, 1, false, 1 / 60, MOVES);
  near(bank, 0.55, 0.001, 'by how fast it turns');
  for (let i = 0; i < 120; i++) bank = chase.bankFrom(bank, 9, false, 1 / 60, MOVES);
  near(bank / DEGREE, 45, 0.1, 'so far at most');
  for (let i = 0; i < 240; i++) bank = chase.bankFrom(bank, 9, true, 1 / 60, MOVES);
  near(bank, 0, 0.001, 'rolled by hand');
}

// ---- lean and slide rest while the craft is held, and while the pilot looks round or at a target ----
{
  const resting = {
    held: shooter => shooter.controlRules.orders.rows.set(5, { held: true }),
    looking: shooter => (shooter.cam.lookYaw = 0.8),
    focus: shooter => {
      shooter.target = { x: 9000, y: 0, z: 0, dead: false };
      shooter.pad.focus = true;
    }
  };
  for (const [what, begin] of Object.entries(resting)) {
    const { shooter } = flying(MOVES);
    shooter.me.id = 5;
    shooter.game = {};
    shooter.ctl.yaw = shooter.ctl.pitch = 1;
    for (let i = 0; i < 120; i++) shooter.camera(1 / 60);
    assert.ok(shooter.chase.lean < -0.1 && shooter.chase.slideSide > 0.9, 'in a turn');
    begin(shooter);
    for (let i = 0; i < 180; i++) shooter.camera(1 / 60);
    for (const value of ['lean', 'slideSide', 'slideUp']) near(shooter.chase[value], 0, 0.002, `${what}, ${value}`);
  }
}

// ---- the lens and the place behind the craft ----
{
  const PLACE = {
      Lens: 40,
      Lens_Throttle: 5,
      Lens_Boost: 3,
      Lens_Cruise: 6,
      Lens_Pace: 11,
      Distance: 2,
      Distance_Least: 50,
      Distance_Boost: 0.15,
      Height: 0.2
    },
    after = (flight, seconds, speed = 200) => {
      flight.craft.speed = speed;
      for (let i = 0; i < seconds * 60; i++) flight.shooter.camera(1 / 60);
      return [flight.camera.fov, -flight.camera.position.x, flight.camera.position.z];
    },
    are = (values, wanted, what) => values.forEach((value, i) => near(value, wanted[i], 0.05, `${what} (${i})`));
  const flight = flying(PLACE);
  are(after(flight, 3), [45, 64, 12.8], 'at top speed: 2 times its 32 units');
  are(after(flight, 3, 100), [42.5, 64, 12.8], 'at half of it');
  flight.shooter.boosting = true;
  are(after(flight, 5), [48, 64 * 1.15, 12.8 * 1.15], 'in a boost');
  flight.shooter.boosting = false;
  are(after(flight, 5), [45, 64, 12.8], 'and back');
  flight.shooter.cam.dist = 1.5;
  are(after(flight, 1), [45, 96, 19.2], 'the distance the player chose counts on top');
  are(after(flying({ ...PLACE, Distance_Least: 130 }), 3), [45, 130, 26], 'never nearer than that');
  const tall = flying(PLACE);
  tall.craft.model.box.max.z = 36;
  are(after(tall, 3), [45, 2 * 40 * 1.45, 0.4 * 40 * 1.45], 'a tall craft by its height');

  // the boost draws the camera back by the same way at every frame rate
  const backAt = rate => {
    const one = flying(PLACE);
    one.shooter.camera(1 / rate);
    one.shooter.boosting = true;
    for (let i = 0; i < rate / 2; i++) one.shooter.camera(1 / rate);
    return -one.camera.position.x;
  };
  near(backAt(30), backAt(150), 0.001, 'half a second into a boost');

  // gaining speed widens it, and a speed that only changes with every other frame makes no steps in it
  const gaining = flying({ Lens: 40, Lens_Throttle: 0, Lens_Boost: 0, Lens_Gain: 10, Lens_Pace: 60 }),
    seen = [];
  gaining.craft.speed = 0;
  gaining.shooter.camera(1 / 60);
  for (let i = 0; i < 90; i++) {
    if (i % 2) gaining.craft.speed += 4;
    gaining.shooter.camera(1 / 60);
    if (i > 60) seen.push(gaining.camera.fov);
  }
  for (const angle of seen) near(angle, 45, 0.1, 'half as hard as it counts');
  for (let i = 0; i < 90; i++) gaining.shooter.camera(1 / 60);
  near(gaining.camera.fov, 40, 0.1, 'and no longer with an even speed');

  // one value alone leaves the rest as it is
  const plain = flying(null),
    lens = flying({ Lens: 58 });
  after(plain, 3);
  after(lens, 3);
  near(plain.camera.fov - lens.camera.fov, 10, 0.05, 'ten degrees less');
  assert.deepEqual(lens.camera.position.toArray(), plain.camera.position.toArray(), 'from the same place');

  // the cockpit sees as wide as without values
  for (const one of [plain, lens]) one.shooter.cockpit = { place: () => 1 };
  after(plain, 5);
  after(lens, 5);
  near(lens.camera.fov, plain.camera.fov, 0.02, 'from the cockpit');

  // values that are each within their limits do not turn the lens inside out together
  near(after(flying({ Lens: 15, Lens_Throttle: -40 }), 3)[0], 15, 0.05, 'never narrower than Lens can be');
  near(after(flying({ Lens: 110, Lens_Throttle: 40 }), 3)[0], 110, 0.05, 'nor wider');

  // how quickly the lens gets there counts behind the craft, not in the cockpit or from a place of Pilot_Views
  const inside = {
    cockpit: shooter => (shooter.cockpit = { place: () => 1 }),
    views: shooter => (shooter.views = { place: () => 50 })
  };
  for (const [what, enter] of Object.entries(inside)) {
    const seenBy = [flying(null), flying({ Lens_Pace: 60 })].map(one => {
      after(one, 3);
      enter(one.shooter);
      one.shooter.boosting = true;
      return Array.from({ length: 20 }, () => after(one, 0.05)[0]);
    });
    seenBy[1].forEach((angle, i) => near(angle, seenBy[0][i], 0.02, `${what}, ${i}`));
  }

  // in the bay of a ship it is the usual lens, and out of it the script's comes back without a jump
  const bay = [flying(null), flying(PLACE)];
  for (const one of bay) {
    one.shooter.lift = { H: { ship: {}, camera: () => {} }, t: 0 };
    after(one, 4);
  }
  near(bay[1].camera.fov, bay[0].camera.fov, 0.05, 'in the bay');
  const [, leaving] = bay;
  leaving.shooter.lift = null;
  let was = leaving.camera.fov,
    pace = 0;
  for (let i = 0; i < 180; i++) {
    const [now] = after(leaving, 1 / 60);
    assert.ok(now <= was && was - now < 0.9, `no jump: ${was} to ${now}`);
    assert.ok(Math.abs(was - now - pace) < 0.25, 'and no sudden start');
    pace = was - now;
    was = now;
  }
  near(was, 45, 0.1, 'out of it');
}

// ---- without values, and with them taken away again, every frame is as it was ----
{
  const plain = flying(null),
    given = flying(null);
  given.shooter.controlRules?.setChaseCamera('', MOVES);
  given.shooter.world.controlRules.setChaseCamera('', null);
  for (let i = 0; i < 300; i++) {
    const seconds = 0.008 + (i % 5) * 0.004;
    for (const flight of [plain, given]) {
      flight.shooter.boosting = i > 100 && i < 180;
      flight.shooter.ctl.yaw = Math.sin(i / 30);
      turned(flight, seconds, Math.sin(i / 30), Math.cos(i / 50));
    }
    assert.deepEqual(poseOf(given), poseOf(plain));
  }
  assert.ok(plain.camera.position.length() > 30, 'flown');
}

console.log('chase camera ok');
