// Cruising, a craft's own pickup and Control.Set_Chase_Camera together: a flight at full throttle, in a boost, into a
// cruise, boosted in it and out of it with a shot, and what the view behind the craft does on the way.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { ChaseCamera } from '../public/js/game/chasecamera.js';
import { flownCraft, TICK, TOP } from './flown-craft.mjs';

const VIEW = {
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
  FAR = 64 * Math.hypot(1, 0.2), // twice the length of the craft, and a fifth of that above it
  near = (value, wanted, room, what) => assert.ok(Math.abs(value - wanted) <= room, `${what}: ${value}, not ${wanted}`);

const flight = flownCraft(
    { Cruise_Speed: 2, Cruise_Build: 4, Cruise_Drop: 1.6, Boost_Speed: 1.5, Boost_Drain: 0, Cruise_Boost: 1.1 },
    {
      visualRadius: 11,
      scale: 1,
      dead: false,
      model: { box: new THREE.Box3(new THREE.Vector3(-16, -8, -4), new THREE.Vector3(16, 8, 4)) }
    }
  ),
  { pilot, unit, control, world } = flight,
  camera = new THREE.PerspectiveCamera(70, 2, 1, 1e5);
control.setCraft('Dart', { Pickup: 2.6 });
control.setChaseCamera('', VIEW);
Object.assign(pilot, {
  r: { camera },
  liking: { shake: 0 },
  chase: new ChaseCamera(),
  qShow: pilot.q,
  keys: new Set(),
  pad: {},
  focusK: 0,
  pull: 0,
  cam: { q: new THREE.Quaternion(), yaw: 0, pitch: 0, dist: 1, lookYaw: 0, lookPitch: 0, shake: 0, behind: false, fov: 45, ready: false }
});
pilot.bayFlight.constrainCamera = () => {};

let angle = null,
  far = null;
const most = { angle: 0, far: 0 };
// One state of the flight: what the view is after so many seconds, seen in two frames for every step of the battle.
function fly(seconds, input) {
  for (let i = 0; i < Math.round(seconds / TICK); i++) {
    flight.fly(TICK, input);
    for (let frame = 0; frame < 2; frame++) {
      pilot.camera(TICK / 2);
      const away = camera.position.distanceTo(new THREE.Vector3(unit.x, unit.y, unit.z));
      if (angle !== null) {
        most.angle = Math.max(most.angle, Math.abs(camera.fov - angle));
        most.far = Math.max(most.far, Math.abs(away - far));
      }
      [angle, far] = [camera.fov, away];
    }
  }
}

// (fast enough to cruise, but told not to yet)
const { Cruise_Speed } = control.values;
control.set('Cruise_Speed', 1);
fly(3);
near(angle, 45, 0.1, 'full throttle');
near(far, FAR, 0.1, 'and its distance');

fly(5, { boost: true });
near(unit.speed, TOP * 1.5, 1, 'the boost, by the pickup of the craft');
near(angle, 48, 0.1, 'a boost widens the view');
near(far, FAR * 1.15, 0.2, 'and draws it back');

fly(6);
near(unit.speed, TOP, 0.5, 'slower again');
near(angle, 45, 0.1, 'as before the boost');
near(far, FAR, 0.2, 'both');

control.set('Cruise_Speed', Cruise_Speed);
fly(8);
near(pilot.cruising, 1, 0.001, 'cruises');
near(unit.speed, TOP * 2, 1, 'at twice its speed');
near(angle, 51, 0.1, 'a cruise widens it further');
near(far, FAR, 0.2, 'without drawing it back');

fly(3, { boost: true });
assert.ok(unit.speed > TOP * 2.1, 'boosts in the cruise');
near(angle, 54, 0.1, 'both widen it together');
near(far, FAR, 0.2, 'and a cruise keeps its distance in a boost');

fly(3);
pilot.cruise.fired(control.values, world.time);
fly(2.8);
near(pilot.cruising, 0, 0.001, 'a shot ends it');
near(angle, 45, 0.1, 'and the view is as it was');
near(far, FAR, 0.2, 'from as far off');

// (a boost begun widens it by 3 degrees at the pace of 11 a second: half a degree in the first frame)
assert.ok(
  most.angle < 0.6 && most.far < 0.5,
  `no jump on the way: ${most.angle.toFixed(3)} degrees and ${most.far.toFixed(3)} in one frame`
);

console.log('cruise and camera ok');
