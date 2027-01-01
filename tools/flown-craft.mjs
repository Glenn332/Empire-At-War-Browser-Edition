// For tests of the flight model: a craft with a person in it that needs no game files.
import * as THREE from '../public/vendor/three/build/three.module.js';
import { ControlRules } from '../public/js/game/controlrules.js';
import { Cruise } from '../public/js/game/craftcruise.js';
import { SpaceShooter } from '../public/js/game/spaceshooter.js';

export const TICK = 1 / 30,
  TOP = 200;

// A craft with a person in it, flown by the steps of the flight model alone.
export function flownCraft(rules = {}, more = {}) {
  const control = new ControlRules(),
    unit = {
      id: 1,
      x: 0,
      y: 0,
      z: 0,
      speed: TOP,
      maxSpeed: TOP,
      minSpeed: 60,
      turnRate: 1.2,
      isFighter: true,
      bonus: { speed: 1, fireRate: 1 },
      mods: { speed: 1, turn: 1, weaponDelay: 1 },
      type: { name: 'Dart' },
      player: { id: 0, team: 1 },
      engineAlive: () => true,
      syncObj() {},
      ...more
    },
    world = {
      time: 100,
      units: [unit],
      controlRules: control,
      min: { x: -1e7, y: -1e7 },
      max: { x: 1e7, y: 1e7 },
      flight: () => ({ lift: 0, roll: 2, thrust: 0 }),
      launch: () => true
    },
    pilot = Object.assign(Object.create(SpaceShooter.prototype), {
      world,
      game: {},
      me: unit,
      ent: unit,
      kind: 'fighter',
      ctl: { pitch: 0, yaw: 0, roll: 0 },
      throttle: 1,
      boost: 1,
      boosting: false,
      cruise: new Cruise(),
      energy: 1,
      energyWait: 0,
      sa: 0,
      pow: [2, 2, 2],
      sys: 3,
      av: { p: 0, y: 0, r: 0 },
      q: new THREE.Quaternion(),
      qPrev: new THREE.Quaternion(),
      vel: new THREE.Vector3(TOP, 0, 0),
      feel: { turning: 0 },
      warnings: { crash: 0 },
      director: { pilotTurn: () => 1.2, hangarOf: () => null },
      bayFlight: { carry() {}, sweep: () => null, finish() {} },
      stats: { shots: 0 },
      cam: { shake: 0 }
    });
  for (const [name, value] of Object.entries(rules)) control.set(name, value);
  // (what does not belong to the flight)
  for (const name of ['gunsStep', 'lockStep', 'refit', 'fighterGuns', 'sticky']) pilot[name] = () => {};
  const fly = (seconds, input = {}) => {
    const { throttle = 1, ...keys } = input,
      speeds = [];
    Object.assign(pilot, { throttle, ctl: { pitch: 0, yaw: 0, roll: 0, ...keys } });
    for (let i = 0; i < Math.round(seconds / TICK); i++) {
      world.time += TICK;
      pilot.fighterStep(unit, TICK);
      speeds.push(unit.speed);
    }
    return speeds;
  };
  return { unit, world, control, pilot, fly };
}
