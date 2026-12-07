import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { PlayerFlightInput } from '../public/js/game/playerflight.js';
import { BattlefrontHUD } from '../public/js/game/battlefronthud.js';
import { ChaseView } from '../public/js/game/chaseview.js';
import { directState } from '../public/js/game/sim.js';
import { applyDirect } from '../public/js/game/spacebattlehooks.js';

globalThis.__sbfLogs = [];
globalThis.__sbfLogLevel = 'info';

// 1. PlayerFlightInput deadzone, stick, throttle, S-foils, camera, afterburner
const fi = new PlayerFlightInput();
assert.deepEqual(fi.stickAxes(), { yaw: 0, pitch: 0 }, 'centered stick inside deadzone');

fi.onMouseMove(200, -100);
const axes = fi.stickAxes();
assert(axes.yaw > 0 && axes.pitch < 0, 'mouse move maps to virtual joystick yaw/pitch');

fi.setThrottlePreset(3);
assert.equal(fi.throttle, 1.0);
assert.equal(fi.toggleSFoils(), false);
// (C cycles chase, cockpit and hull)
assert.equal(fi.toggleCameraMode(), 'cockpit');
assert.equal(fi.toggleCameraMode(), 'hull');
assert.equal(fi.toggleCameraMode(), 'chase');

const D = directState();
fi.applyToDirect(D, 1.0, 0.5, true);
assert.equal(D.battlefront, true);
assert.equal(D.boost, true);
assert.equal(D.roll, 0.5);
assert.equal(D.sFoils, false);
assert(fi.afterburner < 1.0, 'afterburner drains while boosting');

// Recharge below 100% throttle
fi.setThrottlePreset(1);
const abBefore = fi.afterburner;
fi.applyToDirect(D, 1.0, 0, false);
assert.equal(D.boost, false);
assert(fi.afterburner > abBefore, 'afterburner recharges below 100% throttle');

// Each class of craft has its own afterburner: multirole the most, then interceptors, then bombers, all 20% more than
// before, and it comes back 10% slower.
{
  const { boostTankOf } = await import('../public/js/game/starfighterdefs.js');
  const near = (a, b, why) => assert(Math.abs(a - b) < 1e-9, `${why} (${a}, ${b})`);
  for (const n of ['X-Wing', 'Z-95_Headhunter_Rebel', 'TIE_Fighter', 'TIE_Defender', 'Pirate_Fighter']) near(boostTankOf(n), 1.38, `${n} is multirole`);
  for (const n of ['A-Wing', 'V-wing_Fighter_R', 'TIE_Interceptor', 'TIE_Phantom', 'Starviper_Fighter']) near(boostTankOf(n), 1.2, `${n} is an interceptor`);
  for (const n of ['Y-Wing', 'B-Wing', 'TIE_Bomber', 'Skipray_Blastboat']) near(boostTankOf(n), 1.02, `${n} is a bomber`);
  // Heroes have a class of their own, with the most of all.
  for (const n of ['Millennium_Falcon', 'Slave_I', 'IG-2000', 'Houndstooth', 'Red_Squadron_X-Wing', 'Darth_Vader_TIE_Advanced']) near(boostTankOf(n), 1.3 * 1.2, `${n} is a hero`);
  // Seconds of boost in a full tank, and how much of an old tank comes back in a second.
  const measure = name => {
    const f = new PlayerFlightInput();
    const d = directState();
    f.boostTank = boostTankOf(name);
    let secs = 0;
    for (; f.afterburner > 0.02; secs += 0.01) f.applyToDirect(d, 0.01, 0, true);
    const left = f.afterburner;
    f.setThrottlePreset(1);
    f.applyToDirect(d, 1, 0, false);
    return { secs, back: (f.afterburner - left) * f.boostTank };
  };
  const [multi, inter, bomber] = ['X-Wing', 'A-Wing', 'Y-Wing'].map(measure);
  assert(multi.secs > inter.secs && inter.secs > bomber.secs && bomber.secs > 3.5, 'multirole craft boost longest, then interceptors, then bombers');
  for (const m of [multi, inter, bomber]) near(m.back, 0.18 * 0.9, 'the afterburner comes back 10% slower');
  console.log(`afterburner: ${[multi, inter, bomber].map(m => m.secs.toFixed(1) + ' s').join(', ')} (multirole, interceptor, bomber)`);
}

// 2. applyDirect 6DoF + HardPoint wire round-trip
const player = { id: 0 };
const fighter = { id: 42, dead: false, player, setOrder() {} };
const hp0 = { kind: 'SHIELD_GENERATOR', alive: true };
const hp1 = { kind: 'ENGINE', alive: true };
const cap = { id: 99, dead: false, hardpoints: [hp0, hp1] };
const world = { viewer: player, units: [fighter, cap], squads: [], possessedEntityId: 0 };
applyDirect(world, 42, [0.3, 0.5, 1, 99, 0, 10, 20, 30, -0.4, 0.8, 1, 0, 1, 1]);
assert(fighter.direct, 'applyDirect attaches direct state');
assert.equal(fighter.direct.battlefront, true);
assert.equal(fighter.direct.pitch, -0.4);
assert.equal(fighter.direct.roll, 0.8);
assert.equal(fighter.direct.boost, true);
assert.equal(fighter.direct.sFoils, false);
assert.equal(fighter.direct.firing, true);
assert.equal(fighter.direct.target, cap);
assert.equal(fighter.direct.targetHp, hp1, 'applyDirect resolves HardPoint by index');

// HUD instantiates cleanly headless
const hud = new BattlefrontHUD();
assert.equal(hud.visible, false);

// ChaseView chase & cockpit frame() execute cleanly with no TDZ/NaN
globalThis.document ||= { addEventListener() {}, removeEventListener() {}, pointerLockElement: null };
const chase = new ChaseView({});
chase.showReticle = () => {};
const cam = new THREE.PerspectiveCamera();
cam.position.set(0, -500, 500);
chase.enter(100, 200, 50, 12, 0.5, 80, null);
chase.setFlightPose(100, 200, 50, 0.5, 0.2, 0.3, 'chase');
chase.k = 1;
chase.frame(cam, 0, -500, 0);
assert(Number.isFinite(cam.position.x) && Number.isFinite(cam.position.z), 'chase frame produces finite camera position');
const scene = new THREE.Scene();
chase.setFlightPose(100, 200, 50, 0.5, 0.2, 0.3, 'cockpit', 0.6, 0, 0.7, -0.4, 0.5, 'REBEL_X_WING', 220);
chase.cockpitBlend = 1;
chase.frame(cam, 0, -500, 0, null, scene);
assert(Number.isFinite(cam.position.x) && Number.isFinite(cam.position.z), 'cockpit frame produces finite camera position');
assert.equal(cam.near, 0.12, 'cockpit lowers camera near plane to prevent interior clipping');
const hullQBefore = chase.cockpit.root.quaternion.clone();
const camQBefore = cam.quaternion.clone();
chase.freeLookActive = true;
chase.freeLook(200, -80);
chase.frame(cam, 0, -500, 0, null, scene);
assert(hullQBefore.angleTo(chase.cockpit.root.quaternion) < 1e-4, 'cockpit hull stays locked to ship during free-look');
assert(camQBefore.angleTo(cam.quaternion) > 0.1, 'pilot camera rotates independently during cockpit free-look');
assert(Math.abs(chase.cockpit.swayX) > 1e-4 && Math.abs(chase.cockpit.swayRoll) > 1e-4, 'cockpit interior responds to angular rate sway');

// Xbox One Bluetooth Gamepad API mapping test
const fakePad = {
  connected: true,
  id: 'Xbox Wireless Controller',
  axes: [0.6, -0.5, 0.5, -0.4],
  buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 7 || i === 3, value: i === 7 || i === 3 ? 1 : 0 }))
};
const padAct = fi.pollGamepad(0.1, [fakePad]);
assert(padAct && padAct.firing && padAct.toggleCamera, 'Xbox gamepad maps RT fire and Y camera toggle');
assert(fi.padYaw > 0 && fi.padPitch < 0 && fi.padRoll < 0, 'Xbox sticks map yaw, pitch, and roll');

applyDirect(world, 42, null);
assert.equal(fighter.direct, null, 'applyDirect(null) releases direct state');

// 3. Structured logger captured events
assert(globalThis.__sbfLogs.length >= 4, 'structured logger recorded Battlefront events');
assert(globalThis.__sbfLogs.some(l => l.tag === 'Worker' && l.msg.includes('attached Battlefront 6DoF')), 'worker attach logged');

console.log('battlefront phase 2: ok');
