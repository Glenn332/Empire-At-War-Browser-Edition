// By the rule Lock_Needs_Sight a missile locks on over land only to what its pilot sees: the ground, buildings and solid
// things cut the line for people and computer pilots alike, trees do not, and without the rule nothing changes.
import assert from 'node:assert/strict';
import { collisionOf } from '../public/js/game/collmesh.js';
import { ControlRules } from '../public/js/game/controlrules.js';
import { FlightGround } from '../public/js/game/flightground.js';
import { LockSight, isBehindCover, isLockCut } from '../public/js/game/locksight.js';
import { lookStep } from '../public/js/game/shooterbattle.js';
import { World } from '../public/js/game/sim.js';
import { SpaceShooter } from '../public/js/game/spaceshooter.js';

const SIZE = 201; // corners of the map, 20 units apart
const heights = Float32Array.from({ length: SIZE * SIZE }, (_, at) => (at % SIZE > 140 && at % SIZE < 150 ? 100 : 0)),
  side = (SIZE - 1) * 20,
  terrain = {
    size: SIZE,
    heights,
    layerIndex: new Uint8Array(SIZE * SIZE),
    shade: new Uint8Array(SIZE * SIZE).fill(200),
    layers: [{ texture: 'grass' }]
  },
  ground = new FlightGround({ objects: [], playMin: [0, 0], playMax: [side, side], terrain });

// A box 60 wide and 200 high.
const corner = at => [at & 1 ? 30 : -30, at & 2 ? 30 : -30, at & 4 ? 200 : 0],
  faces = [0, 1, 3, 0, 3, 2, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 3, 7, 1, 7, 5],
  shape = collisionOf({
    bones: [{ parent: -1 }],
    meshes: [
      {
        name: 'Hull',
        collision: true,
        bone: 0,
        subs: [
          {
            geometry: {
              nVerts: 8,
              vertices: { pos: Float32Array.from([...Array(8).keys()].flatMap(corner)) },
              indices: Uint32Array.from(faces)
            }
          }
        ]
      }
    ]
  }),
  put = (name, y) => ground.standing.putBuilding({ type: { name }, model: 'Box', state: 0, x: 0, y, heading: 0, scale: 1, shape });
put('Tower', 0);
put('Prop_Tree_Large', 1000);

const craftAt = (x, y, z = 60) => ({ x, y, z, isFighter: true, player: { team: x < 0 ? 0 : 1 } }),
  hides = (from, to) => isBehindCover({ ground }, from, to);

// ---- what cuts the line ----
assert(hides(craftAt(-400, 0), craftAt(400, 0)) && hides(craftAt(400, 0), craftAt(-400, 0)), 'a tower hides each from the other');
assert(!hides(craftAt(-400, 0, 300), craftAt(400, 0, 300)), 'not over its roof');
assert(!hides(craftAt(-400, 1000), craftAt(400, 1000)), 'a tree hides nobody');
assert(hides(craftAt(1300, 500), craftAt(2300, 500)), 'a hill does');
assert(!hides(craftAt(1300, 500, 400), craftAt(2300, 500, 400)));
assert.equal(isBehindCover({}, craftAt(-400, 0), craftAt(400, 0)), false, 'in space there is nothing');

// a building of the battle is seen itself and hides what is behind it
const building = {
  ...craftAt(0, -1000, 0),
  id: 7,
  type: { name: 'Factory' },
  heading: 0,
  scale: 1,
  isFighter: false,
  hitRadius: 60,
  hitZ: 100,
  hitC: 100
};
ground.standing.setBuilding(building, shape);
assert(!hides(craftAt(-400, -1000), building));
assert(hides(craftAt(-400, -1000), craftAt(400, -1000)), 'also one that still stands');
// in space hulls and rocks do, of others than the two
const hull = (x, more) => ({
    x,
    y: 0,
    z: 0,
    heading: 0,
    scale: 1,
    hitRadius: 60,
    lookBox: [-50, -50, -50, 50, 50, 50],
    type: { bool: () => false, behaviors: () => new Set() },
    ...more
  }),
  space = { units: [hull(0)], lookStep: (...line) => lookStep(space, ...line) };
assert(isBehindCover(space, craftAt(-400, 0, 0), craftAt(400, 0, 0)));
assert(!isBehindCover(space, craftAt(-400, 200, 0), craftAt(400, 200, 0)), 'past it');
assert(!isBehindCover(space, craftAt(-400, 0, 0), space.units[0]), 'the target does not hide itself');
space.units = [hull(0, { dead: true }), hull(0, { hyper: {} })];
assert(!isBehindCover(space, craftAt(-400, 0, 0), craftAt(400, 0, 0)));

const low = { ...craftAt(2300, 500, 0), isFighter: false, hitRadius: 40, hitZ: 100, hitC: 300 };
assert(!hides(craftAt(1300, 500, 150), low), 'a tall one is seen by its top over a rise');

// ---- a player's lock ----
const controlRules = new ControlRules(),
  world = { time: 1, ground, controlRules },
  torpedo = { homing: true, range: 2000, proj: { name: 'Proj_Proton_Torpedo', str: () => 'TORPEDO' } },
  missile = { homing: true, range: 2000, proj: { name: 'Proj_Concussion_Missile', str: () => 'MISSILE' } },
  pilot = craftAt(-400, 0),
  said = [];
const shooter = Object.assign(Object.create(SpaceShooter.prototype), {
  world,
  target: craftAt(400, 0),
  gun2: [torpedo],
  launcherChoice: null,
  lockT: 0,
  locked: false,
  lockSight: new LockSight(),
  q: { x: 0, y: 0, z: 0, w: 1 },
  tone: name => said.push(name)
});
Object.defineProperty(shooter, 'control', { get: () => controlRules.values });
const fly = seconds => {
  for (let at = 0; at < seconds; at += 1 / 30, world.time += 1 / 30) shooter.lockStep(pilot, 1 / 30);
};
fly(2);
assert(shooter.locked && !shooter.isTargetCovered, 'without the rule it locks on through the tower');
controlRules.set('Lock_Needs_Sight', 1);
fly(0.2);
assert(shooter.locked, 'what is passed in a moment does not end a lock');
fly(1);
assert(!shooter.locked && shooter.isTargetCovered, 'behind cover it is lost');
fly(2);
assert.equal(shooter.lockT, 0, 'and none is gained');
shooter.target.y = pilot.y = 200;
fly(1.5);
assert(shooter.locked && !shooter.isTargetCovered, 'in sight again');
shooter.target = craftAt(400, 0);
shooter.locked = false;
shooter.lockT = 0;
pilot.y = 0;
shooter.lockStep(pilot, 1 / 30);
assert(shooter.isTargetCovered, 'a new target is looked at once');
shooter.gun2 = [missile];
controlRules.set('Missile_Cone', 10);
fly(0.2);
assert(!shooter.isTargetCovered, 'a missile that needs no lock has nothing to lose');

// ---- computer pilots ----
const sees = (weapon, target) => !World.prototype.isHiddenFrom.call(world, craftAt(-400, -1000), target, weapon),
  behind = craftAt(400, -1000);
assert(!sees(torpedo, behind) && sees(torpedo, building), 'a computer pilot waits as well');
assert(sees(missile, behind), 'not with a missile that needs no lock');
assert(sees({ proj: { name: 'Proj_Laser', str: () => 'LASER' } }, behind), 'guns stay as they are');
controlRules.set('Missile_Cone', 0);
assert(!sees(missile, behind));
controlRules.set('Lock_Needs_Sight', 0);
assert(sees(torpedo, behind) && !isLockCut(world, craftAt(-400, 0), torpedo, craftAt(400, 0)), 'off without the rule');
assert(!isLockCut({ ground }, craftAt(-400, 0), torpedo, craftAt(400, 0)), 'and in a battle without rules');
console.log('lock sight ok');
