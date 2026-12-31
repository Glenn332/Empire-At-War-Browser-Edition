// The cameras of <Pilot_Views>: which key picks which, where each one stands and what it looks at.
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { readFlightKeys } from '../public/js/game/flightkeys.js';
import { readPilotViews } from '../public/js/game/pilotviewrows.js';
import { PilotViews } from '../public/js/game/pilotviews.js';
import { parseXML } from '../public/js/xml.js';

const near = (value, wanted, what, slack = 1e-3) => assert(Math.abs(value - wanted) <= slack, `${what}: ${value} for ${wanted}`);
const read = text => readPilotViews(parseXML(`<R><Pilot_Views>${text}</Pilot_Views></R>`).child('R').child('Pilot_Views'), () => {});

assert.equal(readPilotViews(null), null);
assert.equal(read('<View Name="No key" />'), null);
const keys = readFlightKeys(
  parseXML('<R><Flight_Keys><Group><Key Code="KeyN" Action="Pick_View" /></Group></Flight_Keys></R>').child('R').child('Flight_Keys')
);
assert.equal(keys.of('KeyN'), 'Pick_View');

const views = read(`<View Key="Digit1" Show="Behind" /><View Key="Digit2" Show="Cockpit" />
  <View Key="Digit3" Name="Under" At="-1 0 -0.5" /><View Key="Digit4" Name="Above" At="0 0 6" Look="Craft" Top="Nose" Lens="50" />
  <View Key="Digit5" Name="Round" At="4 0 1" Round="40" /><View Key="Digit6" Name="Past" At="8 1 0" Wait="6" /><View Key="Digit7" At="900 x" />`);
assert.deepEqual(
  views.map(({ kind }) => kind),
  ['behind', 'cockpit', 'fixed', 'fixed', 'round', 'still', 'fixed']
);
assert.deepEqual([views[6].ahead, views[6].left], [40, 0], 'far off places and wrong numbers');

const SIZE = 10,
  told = [],
  craft = { x: 100, y: 50, z: 200, speed: 0 },
  cockpit = { wanted: true, toggle: () => (cockpit.wanted = !cockpit.wanted), stepOut: () => told.push('out') },
  // it flies to its left of the map's x, along y
  shooter = {
    me: craft,
    cockpit,
    cam: { ready: true },
    world: {},
    qShow: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)
  },
  camera = new THREE.PerspectiveCamera(68),
  own = new PilotViews(shooter, views),
  looks = () => camera.getWorldDirection(new THREE.Vector3()),
  at = (x, y, z, what) => ['x', 'y', 'z'].forEach((axis, i) => near(camera.position[axis], [x, y, z][i], `${what}, ${axis}`)),
  atCraft = what => near(looks().dot(new THREE.Vector3(craft.x, craft.y, craft.z).sub(camera.position).normalize()), 1, what);

assert.equal(own.place(camera, 0.1, SIZE), 0, 'the usual view stays');
assert.equal(own.leave(), false);
assert.equal(own.pick('Digit9'), false);
assert(own.pick('Digit3') && told.length === 1, 'the cockpit is left at once');
assert.equal(own.place(camera, 0.1, SIZE), 68);
at(100, 40, 195, 'under and behind');
near(looks().y, 1, 'it looks ahead');
assert.equal((own.pick('Digit4'), own.place(camera, 0.1, SIZE)), 50);
at(100, 50, 260, 'above');
atCraft('it looks down');
near(new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).y, 1, 'with the nose to the top');

own.pick('Digit5');
own.place(camera, 0, SIZE);
at(100, 10, 210, 'round, from behind');
own.place(camera, 10, SIZE);
at(140, 50, 210, 'a quarter on');
atCraft('it looks at the craft');

own.pick('Digit6');
own.place(camera, 0, SIZE);
const [x, y] = camera.position;
near(y, 130, 'waits ahead');
near(Math.abs(x - 100), 10, 'to one side');
craft.y += 60;
own.place(camera, 1, SIZE);
at(x, y, 200, 'stands still while the craft comes');
atCraft('and follows it');
craft.y += 80;
own.place(camera, 1, SIZE);
near(camera.position.y, craft.y + 80, 'moves on once it is past');
near(camera.position.x, 200 - x, 'to the other side');
craft.y += 1;
own.place(camera, 7, SIZE);
near(camera.position.y, craft.y + 80, 'or after its time');

// never under the ground, and back to the usual views
shooter.world.ground = { surfaceAt: () => 198 };
own.pick('Digit3');
own.place(camera, 0.1, SIZE);
near(camera.position.z, 202, 'over the ground');
shooter.me = { ...craft };
assert.equal(own.place(camera, 0.1, SIZE), 0, 'a new craft begins in the usual view');
assert(own.pick('Digit1') && !cockpit.wanted && !own.current);
assert(own.pick('Digit2') && cockpit.wanted);
own.pick('Digit3');
assert(own.leave() && !shooter.cam.ready && cockpit.wanted, 'back in the cockpit');
console.log('pilot views ok');
