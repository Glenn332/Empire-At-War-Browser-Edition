// The barrels of a vehicle or a turret slide back as its bolts leave them: the ATTACK clip runs once for each shot, from
// the shot on, and never on its own while the gun is only aimed or reloading.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { db, ObjType } from '../public/js/gamedata.js';
import { LandWorld } from '../public/js/game/land.js';

const FRAME = 1 / 60,
  STEP = 1 / 30;
db.constants = new ObjType('GameConstants', 'GameConstants');

// A clip of 30 frames a second in which bones slide back by so much in each frame.
const clipOf = courses => ({
  frames: Object.values(courses)[0].length,
  fps: 30,
  duration: Object.values(courses)[0].length / 30,
  tracks: Object.entries(courses).map(([name, course], index) => ({
    name,
    index,
    offset: [0, 0, 0],
    scale: [0, -0.01, 0],
    trans: Uint16Array.from(course.flatMap(back => [0, Math.round(back * 100), 0])),
    transStride: 3,
    transAt: 0,
    rot: null,
    defRot: null,
    vis: null
  }))
});
// (as the T4B tank has it: one barrel, then the other)
const TWO_BARRELS = clipOf({ LEFT: [0, 2.4, 3.7, 3.3, 2.4, 1.3, 0.4, 0, 0, 0, 0], RIGHT: [0, 0, 0, 2, 2.2, 2.1, 1.6, 1.1, 0.6, 0.2, 0] }),
  // (as the MZ-8: it stands still for a second first)
  LATE = clipOf({ LEFT: [...Array(31).fill(0), 2, 6, 10, 8, 6, 4, 2, 0, 0], RIGHT: Array(40).fill(0) }),
  // (as the rapid fire laser turret: twice in one clip)
  TWICE = clipOf({ LEFT: [0, 1, 2.7, 3.7, 2.7, 1, 0, 1, 2.7, 3.7, 2.7, 1, 0], RIGHT: Array(13).fill(0) }),
  STILL = clipOf({ LEFT: Array(11).fill(0), RIGHT: Array(11).fill(0) });

function tank(clip, { overlay = false, pulses = 2, pulseDelay = 0.2, recharge = 1.5, structure = false } = {}) {
  const type = new ObjType('GroundVehicle', 'Tank');
  type.props.set('attack_animation_is_overlay', [overlay ? 'yes' : 'no']);
  const bones = ['ROOT', 'TURRET', 'LEFT', 'RIGHT', 'MUZZLEA_00', 'MUZZLEA_01'].map(name => Object.assign(new THREE.Object3D(), { name }));
  const [root, turretBone, left, right, muzzleLeft, muzzleRight] = bones;
  root.add(turretBone);
  turretBone.add(left, right);
  left.add(muzzleLeft);
  right.add(muzzleRight);
  muzzleLeft.position.y = muzzleRight.position.y = 20;
  const kickOf = bone => ({ bone, dir: new THREE.Vector3(0, 1, 0), len: 3, at: -99, base: new THREE.Vector3(), out: null });
  const weapon = {
    muzzles: [muzzleLeft, muzzleRight].map(bone => ({ bone, flash: [] })),
    proj: new ObjType('Projectile', 'Bolt'),
    speed: 100,
    damage: 10,
    range: 300,
    reach: 300,
    pulses,
    pulseDelay,
    recharge,
    left: 0,
    timer: 0,
    cooldown: 0.5
  };
  const holder = new THREE.Group();
  holder.add(root);
  return {
    type,
    holder,
    inst: { bones, boneByName: new Map(bones.map(bone => [bone.name, bone])), syncFromBones() {} },
    x: 0,
    y: 0,
    z: 0,
    aimZ: 0,
    heading: 0,
    side: 0,
    speed: 0,
    anims: { attack: clip },
    anim: null,
    animKind: '',
    askedIdle: true,
    recoil: null,
    recoils: 0,
    looksOf: false,
    foot: false,
    structure,
    squad: { abilities: [] },
    weapon,
    weapons: [weapon],
    turret: { bone: turretBone, barrel: null, axis: 2, yaw: 0, pitch: 0, kicks: [kickOf(left), kickOf(right)] },
    left,
    right,
    turretBone
  };
}

// The tank aims at a target for some seconds: when its bolts left, and how far back each barrel was in every picture.
function fight(unit, seconds, { turning = 0 } = {}) {
  const target = { type: null, x: 200, y: 0, z: 0, aimZ: 0, hitRadius: 5, heading: 0, dead: false },
    world = Object.assign(Object.create(LandWorld.prototype), {
      time: 0,
      shots: [],
      flashes: [],
      shields: [],
      mods: [],
      units: [],
      team: [0, 1],
      shooter: null,
      fixed: true,
      map: {},
      wxSpread: () => 1,
      combatFactor: () => 1,
      fireDelay: () => 1,
      meshOf: () => null,
      shotHidden: () => false,
      firedOn() {}
    });
  const bolts = [],
    pictures = [];
  world.onShot = () => bolts.push(world.time);
  for (let step = 0; step < seconds / STEP; step++) {
    world.time += STEP;
    unit.weapon.cooldown -= STEP;
    unit.turret.yaw += turning * STEP;
    world.burst(unit, target, unit.weapon, STEP);
    world.setAnim(unit, 'attack');
    for (let part = 0; part < 2; part++) {
      world.pose(unit, FRAME);
      pictures.push({
        time: world.time + part * FRAME,
        left: -unit.left.position.y,
        right: -unit.right.position.y,
        yaw: 2 * Math.asin(unit.turretBone.quaternion.z)
      });
    }
  }
  return { bolts, pictures, world };
}
const volleysOf = bolts => bolts.filter((time, i) => !i || time - bolts[i - 1] > 0.5);
const between = (pictures, from, to) => pictures.filter(({ time }) => time > from - 1e-6 && time < to - 1e-6);

for (const overlay of [false, true]) {
  const unit = tank(TWO_BARRELS, { overlay }),
    { bolts, pictures } = fight(unit, 9),
    volleys = volleysOf(bolts);
  assert(bolts.length >= 8 && volleys.length >= 4);
  assert(
    between(pictures, 0, bolts[0]).every(({ left, right }) => left === 0 && right === 0),
    'nothing moves before the first bolt'
  );
  for (const [i, volley] of volleys.entries()) {
    const quiet = between(pictures, volley + 0.9, volleys[i + 1] ?? Infinity);
    assert(
      quiet.every(({ left, right }) => Math.abs(left) < 0.02 && Math.abs(right) < 0.02),
      'the barrels rest while the gun reloads'
    );
  }
  for (const bolt of bolts) {
    const back = between(pictures, bolt, bolt + 0.1);
    assert(back[0].left > 0.5 || back[1].left > 0.5, 'a barrel goes back as the bolt leaves');
    assert(Math.max(...back.map(({ left }) => left)) > 3, 'and is back within a tenth of a second');
  }
  assert(Math.max(...pictures.map(({ right }) => right)) > 1.5, 'the second barrel gets its turn');
}

{
  const { bolts, pictures } = fight(tank(LATE, { pulses: 1, recharge: 5 }), 6);
  const back = between(pictures, bolts[0], bolts[0] + 0.12);
  assert(back[0].left < 5 && Math.max(...back.map(({ left }) => left)) > 7, 'a clip that stands still first starts where it moves');
}
{
  const { bolts, pictures } = fight(tank(TWO_BARRELS, { pulses: 10, pulseDelay: 0.02, recharge: 2 }), 3),
    volley = between(pictures, bolts[0], bolts[0] + 10 * STEP);
  assert(
    Math.max(...volley.map(({ left }) => left)) > 3 && Math.max(...volley.map(({ right }) => right)) > 1.5,
    'fast shots do not hold the recoil at its start'
  );
}
{
  const { bolts, pictures } = fight(tank(TWICE, { pulses: 4, pulseDelay: 0.3, recharge: 0.2 }), 4),
    slides = pictures.filter(({ left }, i) => i && left > 0.2 && pictures[i - 1].left <= 0.2);
  assert(
    slides.length > 6 && slides.every(({ time }) => bolts.some(bolt => time - bolt > -1e-6 && time - bolt < 0.05)),
    'no slide without its bolt'
  );
}
{
  const { bolts, pictures } = fight(tank(STILL), 3);
  const [first, second] = bolts.map(bolt => between(pictures, bolt + 0.04, bolt + 0.08)[0]);
  assert(first.left > 1 && first.right === 0, 'without a recoil in its clip the barrel that fired is kicked');
  assert(second.right > 1, 'and the other one with its own bolt');
}
{
  const unit = tank(TWO_BARRELS),
    { pictures, world } = fight(unit, 6, { turning: 0.2 });
  const last = pictures.at(-1);
  assert(Math.abs(last.yaw - unit.turret.yaw) < 1e-6, 'the turret keeps its aim under the recoil');
  world.recoilFrom(unit, unit.weapon);
  world.pose(unit, 0.05);
  assert(unit.left.position.y < -1);
  world.endRecoil(unit);
  assert.equal(unit.left.position.y, 0, 'the barrel is put back');
}
{
  const { bolts, pictures } = fight(tank(TWO_BARRELS, { structure: true }), 3);
  assert(
    between(pictures, bolts[0], bolts[0] + 0.1).some(({ left }) => left > 3),
    'a turret on a build pad recoils too'
  );
}
{
  const unit = tank(TWO_BARRELS),
    { world } = fight(unit, 0.1);
  world.recoilFrom(unit, { ...unit.weapon });
  assert.equal(unit.recoil, null, 'a missile or another added gun leaves the barrels alone');
}
console.log('Shots and recoil go together.');
process.exit(0);
