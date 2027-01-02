// Computer pilots on a course of the mode's script: they come to every point in turn, brake for bends, come round again for one
// they missed, go past slower craft without touching them, and are free once it is done.
//   node tools/test-pilot-course.mjs
import assert from 'node:assert/strict';
import { CombatPilots } from '../public/js/game/combatpilots.js';
import { ControlRules, controlObject } from '../public/js/game/controlrules.js';
import { Crews } from '../public/js/game/crews.js';
import { FighterMoves } from '../public/js/game/fightermoves.js';
import { readPilotLevels } from '../public/js/game/pilotlevels.js';
import { lineThrough } from '../public/js/game/pilotcourse.js';

const STEP = 1 / 30,
  levels = readPilotLevels(`<Computer_Pilots><Level Name="Plain"></Level>
    <Level Name="Good"><Course_Line>1</Course_Line><Course_Pace>1</Course_Pace></Level>
    <Level Name="Careful"><Course_Line>1</Course_Line><Course_Pace>0.2</Course_Pace></Level>
    <Level Name="Poor"><Course_Line>0</Course_Line><Course_Pace>1.4</Course_Pace><Course_Error>1.5</Course_Error></Level></Computer_Pilots>`),
  SIDES = [
    { id: 0, team: 'A' },
    { id: 1, team: 'B' }
  ];
let number = 0;

// A battle whose craft fly as those of the game do (fighterflight.js).
function battle(level = 'Plain') {
  const world = {
    time: 1,
    units: [],
    projectiles: [],
    obstacles: [],
    obstacleGrid: null,
    ahead: null,
    min: { x: -20000, y: -20000 },
    max: { x: 20000, y: 20000 },
    controlRules: new ControlRules(),
    flight: () => ({ follow: 90, lift: 1.4, roll: 3, thrust: 260, bank: 1 })
  };
  for (const { id } of SIDES) world.controlRules.setPilots(id, level);
  const shooter = { world, me: null, lastBy: new WeakMap(), crews: new Crews(), flightLimits: { z: 3000 } },
    scripts = {
      world,
      game: {},
      of: value => value?.__entity || null,
      at: value => value?.__entity || (value?.__pos ? value : null),
      absent: () => undefined
    };
  return { world, pilots: new CombatPilots(shooter, levels), Control: controlObject(scripts), moves: new FighterMoves(world), done: [] };
}
function craft({ world }, side, x, y, heading, speed = 200) {
  const unit = {
    id: ++number,
    isFighter: true,
    player: SIDES[side],
    x,
    y,
    z: 0,
    heading,
    speed,
    maxSpeed: speed,
    turnRate: 1.6,
    hitRadius: 8
  };
  Object.assign(unit, {
    pitch: 0,
    roll: 0,
    health: 100,
    maxHealth: 100,
    shield: 0,
    maxShield: 0,
    accel: 100,
    mods: { speed: 1, turn: 1 },
    syncObj() {}
  });
  unit.fstate = { mode: 'form', mind: null, fireDelay: 1 };
  unit.squad = { id: ++number, isSquad: true, fighters: [unit], mode: 'idle', isBomber: false };
  world.units.push(unit);
  return unit;
}
const wrapped = entity => ({ __entity: entity });
const point = ([x, y, z = 0], radius = 120) => ({ Position: { __pos: true, x, y, z }, Radius: radius });

function run(battle, seconds, each = () => {}) {
  const { world, pilots, moves } = battle;
  for (let left = seconds; left > 0; left -= STEP) {
    world.time += STEP;
    for (const unit of world.units) {
      if (unit.standing) continue;
      const order = pilots.steer(unit, unit.maxSpeed) || {
        x: unit.x + Math.cos(unit.heading) * 900,
        y: unit.y + Math.sin(unit.heading) * 900,
        z: unit.z,
        v: unit.maxSpeed
      };
      moves.request(unit, order.x, order.y, order.z, order.z, order.v, NaN, order.k || 1, false, true, NaN);
    }
    moves.run(STEP);
    world.controlRules.courses.step(unit => battle.done.push([unit, world.time]));
    each(world.time);
    if (each.ends) break;
  }
}
const SQUARE = [
  [0, 0],
  [1500, 0, 200],
  [1500, 1500, -100],
  [0, 1500]
].map(place => point(place));

// ---- the line ----
{
  const points = [
      [0, 0],
      [1000, 0],
      [1000, 1000],
      [0, 1000]
    ].map(([x, y]) => ({ x, y, z: 0, room: 200, speed: 1 })),
    plain = lineThrough(points, true, 0),
    best = lineThrough(points, true, 1),
    lengthOf = line => line.reduce((sum, { x, y }, at) => sum + Math.hypot(x - line.at(at - 1).x, y - line.at(at - 1).y), 0);
  assert.equal(plain.length, 48);
  assert.deepEqual([plain[12].x, plain[12].y], [1000, 0], 'through the points');
  assert(lengthOf(best) < lengthOf(plain) * 0.9, 'a shorter way on the inside');
  assert(
    best.filter((_, index) => index % 12 === 0).every(({ x, y }, index) => Math.hypot(x - points[index].x, y - points[index].y) <= 151)
  );
  assert.equal(lineThrough(points, false, 0).length, 37);
}

// ---- laps ----
const timeOf = level => {
  const scene = battle(level),
    pilot = craft(scene, 0, -600, 0, 0),
    missed = [];
  scene.Control.Set_Course(wrapped(pilot), SQUARE, { Laps: 3 });
  let state = null;
  run(scene, 200, () => {
    const now = scene.Control.Get_Course(wrapped(pilot));
    if (now && state && now.Point !== state.Point) missed.push([state.Lap, state.Point, scene.world.time]);
    state = now;
  });
  assert.equal(scene.done.length, 1, `${level} comes to the end`);
  assert.equal(state, undefined);
  assert.equal(missed.length, 11, 'every point in every lap');
  return scene.done[0][1];
};
const [good, careful, plain, poor] = ['Good', 'Careful', 'Plain', 'Poor'].map(timeOf);
console.log('three laps in seconds', good.toFixed(1), careful.toFixed(1), plain.toFixed(1), poor.toFixed(1));
assert(good < careful - 1, 'one that brakes more for bends is slower');
assert(good < plain && plain < poor, 'a better pilot is faster');

// ---- a point it cannot reach at once ----
{
  const scene = battle('Good'),
    pilot = craft(scene, 0, -300, 0, 0);
  // right behind the one before
  scene.Control.Set_Course(
    wrapped(pilot),
    [
      [0, 0],
      [300, 0],
      [300, 60],
      [0, 60],
      [-900, 0]
    ].map(place => point(place, 25))
  );
  run(scene, 90);
  assert.equal(scene.done.length, 1, 'it comes round again until it was there');
}

// ---- others on it ----
{
  const scene = battle('Good'),
    slow = [0, 1, 2].map(place => craft(scene, place & 1, 200 * place, 0, 0, 110)),
    fast = craft(scene, 1, -700, 5, 0, 220);
  let nearest = Infinity;
  for (const unit of [...slow, fast]) scene.Control.Set_Course(wrapped(unit), SQUARE, { Laps: 0 });
  let most = 0;
  run(scene, 120, () => {
    for (const unit of slow) nearest = Math.min(nearest, Math.hypot(unit.x - fast.x, unit.y - fast.y, unit.z - fast.z));
    most = scene.Control.Get_Course(wrapped(fast)).Lap;
  });
  const other = scene.Control.Get_Course(wrapped(slow[0])).Lap;
  console.log('nearest to another', nearest.toFixed(0), 'laps', most, other);
  assert(nearest > 16, `it touched one (${nearest | 0})`);
  assert(most > other, 'and is ahead by a lap');
}

// ---- it may fire at what is ahead, and ends when the script says so ----
{
  const scene = battle(),
    pilot = craft(scene, 0, -600, 0, 0),
    enemy = Object.assign(craft(scene, 1, 300, 0, 0), { standing: true, speed: 0 }),
    fire = () => scene.pilots.steer(pilot, 200)?.fire;
  scene.Control.Set_Course(wrapped(pilot), SQUARE);
  run(scene, 0.2);
  assert.equal(fire(), null);
  scene.Control.Set_Course([wrapped(pilot.squad)], SQUARE, { Fight: true });
  run(scene, 0.2);
  assert.equal(fire(), enemy);
  scene.Control.Set_Course(wrapped(pilot), false);
  assert.equal(scene.Control.Get_Course(wrapped(pilot)), undefined);
  pilot.dead = true;
  assert.throws(() => scene.Control.Set_Course(wrapped(enemy), [SQUARE[0]]), /2 to 256/);
  assert.throws(() => scene.Control.Set_Course(wrapped(enemy), [1, 2]), /positions/);
}
console.log('pilot course ok');
