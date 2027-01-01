// Computer pilots over the land of a battle (groundflight.js, pilotcover.js): they keep clear of hills, climb in time, go
// round what stands in their way, follow an enemy down and hide from one behind them. With "bench" it also times them.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { isExposed } from '../public/js/game/battleevents.js';
import { CombatPilots } from '../public/js/game/combatpilots.js';
import { ControlRules } from '../public/js/game/controlrules.js';
import { Crews } from '../public/js/game/crews.js';
import { FighterMoves } from '../public/js/game/fightermoves.js';
import { FlightGround } from '../public/js/game/flightground.js';
import { GroundFlight } from '../public/js/game/groundflight.js';
import { PilotCover } from '../public/js/game/pilotcover.js';
import { ShipRun } from '../public/js/game/pilotruns.js';
import { readPilotLevels } from '../public/js/game/pilotlevels.js';
import { seedSim } from '../public/js/game/simrandom.js';

const STEP = 1 / 30,
  SIZE = 201, // corners of the map, 20 units apart
  CRAFT = { speed: 220, turnRate: 1.3, lift: 1.4 },
  SIDES = [{ id: 0, team: 'A' }, { id: 1, team: 'B' }];

// ---- the land ----
function landOf(heightAt) {
  const heights = new Float32Array(SIZE * SIZE);
  for (let row = 0; row < SIZE; row++) for (let column = 0; column < SIZE; column++) heights[row * SIZE + column] = heightAt((column - (SIZE - 1) / 2) * 40, (row - (SIZE - 1) / 2) * 40) / 2;
  const side = (SIZE - 1) * 20;
  return new FlightGround({ objects: [], playMin: [0, 0], playMax: [side, side], terrain: { size: SIZE, heights, layerIndex: new Uint8Array(SIZE * SIZE), layers: [{ texture: 'grass' }], water: null } });
}
const hills = landOf((x, y) => 260 * (Math.sin(x / 420) * Math.cos(y / 380) + 0.5 * Math.sin((x + y) / 210)));
const plain = landOf(() => 0);
// a flat land with something on it that craft cannot fly over, as FlightGround answers for those
const withTower = (x, y, wide, height) => withTowers([[x, y]], wide, height);
function withTowers(places, wide, height) {
  const { hit } = FlightGround.prototype;
  const ground = Object.create(plain);
  // (by columns of the land, so that hundreds of them cost no more than one)
  const COLUMN = 500,
    columns = new Map();
  for (const place of places) {
    const [from, to] = [place[0] - wide, place[0] + wide].map(x => Math.floor(x / COLUMN));
    for (let column = from; column <= to; column++) columns.set(column, [...(columns.get(column) || []), place]);
  }
  const between = (x0, x1) => {
    const found = new Set();
    for (let column = Math.floor(Math.min(x0, x1) / COLUMN); column <= Math.floor(Math.max(x0, x1) / COLUMN); column++)
      for (const place of columns.get(column) || []) found.add(place);
    return found;
  };
  ground.near = (x, y, z, room) =>
    z - room < 1 ||
    (z - room < height &&
      [...between(x - room, x + room)].some(([atX, atY]) => Math.max(Math.abs(x - atX), Math.abs(y - atY)) < wide + room));
  ground.hit = (x0, y0, z0, x1, y1, z1, out) => {
    let first = hit.call(ground, x0, y0, z0, x1, y1, z1, out);
    const normal = {};
    for (const [x, y] of between(x0, x1)) {
      if (Math.min(x0, x1) > x + wide || Math.max(x0, x1) < x - wide || Math.min(y0, y1) > y + wide || Math.max(y0, y1) < y - wide)
        continue;
      const share = boxHit([x - wide, y - wide, 0], [x + wide, y + wide, height], [x0, y0, z0], [x1, y1, z1], normal);
      if (share < 0 || (first >= 0 && first <= share)) continue;
      first = share;
      if (out) Object.assign(out, normal);
    }
    return first;
  };
  return ground;
}
function boxHit(least, most, from, to, out) {
  let first = 0,
    last = 1,
    side = -1;
  for (let axis = 0; axis < 3; axis++) {
    const along = to[axis] - from[axis];
    if (Math.abs(along) < 1e-9) {
      if (from[axis] < least[axis] || from[axis] > most[axis]) return -1;
      continue;
    }
    const [near, far] = [(least[axis] - from[axis]) / along, (most[axis] - from[axis]) / along].sort((one, other) => one - other);
    if (near > first) [first, side] = [near, axis];
    last = Math.min(last, far);
    if (first > last) return -1;
  }
  if (out && side >= 0) ['x', 'y', 'z'].forEach((name, axis) => (out[name] = axis === side ? Math.sign(from[axis] - to[axis]) : 0));
  return first;
}

// ---- a small battle that moves as the real one does ----
let number = 0;
const levels = readPilotLevels(`<Computer_Pilots>
  <Level Name="Bold"><Reaction>0.2</Reaction><Judgement>1</Judgement><Turn>1</Turn><Ground_Room>28</Ground_Room><Cover>1</Cover></Level>
  <Level Name="Blind" Like="Bold"><Chase_Blindness>1.3</Chase_Blindness></Level>
  <Level Name="Seeing" Like="Bold"><Foresight>1</Foresight></Level>
  <Level Name="Plain"><Reaction>0.2</Reaction><Judgement>1</Judgement><Turn>1</Turn></Level>
</Computer_Pilots>`);
assert.equal(levels.get('PLAIN').Cover, 0);
assert.equal(levels.get('PLAIN').Foresight, 0);
function battle(ground, level = 'Bold') {
  const world = {
    time: 1, units: [], projectiles: [], obstacles: [], obstacleGrid: null, ahead: null, ground, groundFlight: null, controlRules: new ControlRules(),
    min: { x: -9000, y: -9000 }, max: { x: 9000, y: 9000 }, fighterSpin: 0,
    flight: () => ({ follow: 90, lift: CRAFT.lift, roll: 3, thrust: 300, bank: 1 })
  };
  for (const { id } of SIDES) world.controlRules.setPilots(id, level);
  const shooter = { world, me: null, lastBy: new WeakMap(), crews: new Crews(), flightLimits: { z: 3000 } };
  return { world, pilots: new CombatPilots(shooter, levels), moves: new FighterMoves(world), flight: ground && (world.groundFlight = new GroundFlight(world)), hits: 0, lowest: Infinity };
}
function craft({ world }, side, x, y, z, heading, more = {}) {
  const unit = {
    id: ++number, isFighter: true, player: SIDES[side], x, y, z, heading, pitch: 0, roll: 0, speed: CRAFT.speed, maxSpeed: CRAFT.speed, accel: 300, turnRate: CRAFT.turnRate, hitRadius: 8,
    health: 100, maxHealth: 100, shield: 0, maxShield: 0, fstate: { mode: 'form', mind: null, fireDelay: 1 }, mods: { turn: 1 }, syncObj() {}, ...more
  };
  unit.squad = { fighters: [unit], mode: 'idle', isBomber: false };
  world.units.push(unit);
  return unit;
}
// goal: where craft with nothing to do fly
function step(scene, goal) {
  const { world, pilots, moves, flight } = scene;
  world.time += STEP;
  for (const unit of world.units) {
    const order = unit.straight ? null : pilots.steer(unit, unit.maxSpeed),
      place = order || goal || { x: unit.x + Math.cos(unit.heading) * 500, y: unit.y + Math.sin(unit.heading) * 500, z: unit.z, v: unit.speed, k: 1 };
    const way = flight && !unit.straight ? flight.guide(unit, place.x, place.y, place.z, order?.low || 0, false, place.v ?? unit.maxSpeed, place.k ?? 1) : { ...place, speed: place.v ?? unit.maxSpeed, turn: place.k ?? 1, least: NaN, canLoop: false };
    assert([way.x, way.y, way.z].every(Number.isFinite));
    moves.request(unit, way.x, way.y, way.z, way.z, way.speed, NaN, way.turn, way.canLoop, true, way.least);
  }
  const before = world.units.map(({ x, y, z }) => [x, y, z]);
  moves.run(STEP);
  world.units.forEach((unit, index) => {
    if (!world.ground || unit.straight) return;
    scene.lowest = Math.min(scene.lowest, unit.z - world.ground.heightAt(unit.x, unit.y));
    if (world.ground.hit(...before[index], unit.x, unit.y, unit.z) < 0) return;
    scene.hits++;
    scene.crashed?.add(unit);
  });
}

// ---- a course of the mode's script through streets whose corners stand in its line ----
{
  const blocks = [];
  for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) blocks.push([x * 400, y * 400]);
  seedSim(1);
  const scene = battle(withTowers(blocks, 70, 500), 'Seeing'),
    points = [
      [-1000, -1000],
      [1000, -1000],
      [1000, 1400],
      [-1000, 1400]
    ].map(([x, y]) => ({ x, y, z: 140, room: 110, speed: 1 })),
    { courses } = scene.world.controlRules,
    done = new Set(),
    touched = new Set();
  courses.set(
    Array.from({ length: 8 }, (_, i) => craft(scene, i & 1, -1100 - i * 70, -1000, 180, 0)),
    { points, laps: 2, speed: 1, fights: false, told: new WeakSet() }
  );
  // (whoever has come round is free and hunts the others, which costs some crashes of its own)
  for (let time = 0; time < 170 && done.size < 8; time += STEP) {
    scene.crashed = new Set();
    step(scene);
    for (const unit of scene.crashed) if (!done.has(unit)) touched.add(unit);
    courses.step(unit => done.add(unit));
  }
  assert.deepEqual([done.size, touched.size], [8, 0], 'with Foresight all of them come round without touching a wall');
}

// ---- over hills ----
{
  const scene = battle(hills),
    unit = craft(scene, 0, -3500, -3000, 500, 0.6);
  for (let count = 0; count < 900; count++) step(scene, { x: 3600, y: 3300, z: 0 });
  assert.equal(scene.hits, 0, 'it never flies into a hill');
  assert(scene.lowest > 25, 'and stays clear of them: ' + scene.lowest);
  assert(unit.z < hills.ceiling);
  const way = scene.flight.guide(unit, unit.x, unit.y, 1e6);
  assert(way.z <= hills.ceiling, 'nor out of the battle');
}

// ---- round what it cannot fly over ----
for (const [x, wide] of [[0, 60], [30, 160]]) {
  const scene = battle(withTower(x, 0, wide, 1200)),
    unit = craft(scene, 0, -1500, 0, 200, 0);
  for (let count = 0; count < 500 && Math.hypot(unit.x - 1500, unit.y) > 200; count++) step(scene, { x: 1500, y: 0, z: 200 });
  assert.equal(scene.hits, 0, 'round the tower');
  assert(Math.hypot(unit.x - 1500, unit.y) < 250, 'and on to where it wanted to go');
}

// ---- low flight ----
{
  const scene = battle(plain),
    hunter = craft(scene, 0, 0, 0, 40, 0),
    prey = craft(scene, 1, 500, 0, 30, 0, { straight: true });
  const mind = scene.pilots.pilotOf(hunter);
  Object.assign(mind, { level: levels.get('BOLD'), target: prey, now: 1 });
  const cover = new PilotCover(scene.world, scene.flight),
    order = { x: 500, y: 0, z: 30, k: 1, low: 0 };
  cover.guide(mind, order);
  assert.equal(order.low, 28, 'it follows an enemy down');
  assert.equal(scene.flight.guide(hunter, 500, 0, 35, order.low).z, 35);
  assert(scene.flight.guide(hunter, 500, 0, 35, 0).z >= 70, 'others stay up');
  prey.z = 400;
  cover.guide(mind, order);
  assert.equal(order.low, 0, 'and up again');
  hunter.pitch = -0.6;
  assert(scene.flight.guide(hunter, 500, 0, 35, 28).z >= 70, 'not with its nose at the ground');
}

// ---- close behind an enemy who flies round something ----
{
  const crashes = level => {
    let count = 0;
    for (let run = 0; run < 24; run++) {
      const scene = battle(withTower(0, 0, 60, 1200), level),
        side = run & 1 ? 1 : -1;
      craft(scene, 1, -700, side * (70 + run), 60, 0, { straight: true, speed: 200, maxSpeed: 200 });
      const hunter = craft(scene, 0, -1100, -side * (40 + run * 6), 60, 0);
      for (let steps = 0; steps < 240 && !scene.hits; steps++) step(scene);
      count += scene.hits > 0 ? 1 : 0;
      assert(scene.world.time < 20 && hunter.fstate.mind);
    }
    return count;
  };
  const [bold, blind] = [crashes('Bold'), crashes('Blind')];
  console.log(`crashes behind an enemy who flies close round a tower: ${bold} of 24, and ${blind} with eyes only for it`);
  assert(bold <= 1 && blind >= 4 && blind < 24);
}

// ---- bombers and buildings ----
{
  const scene = battle(plain),
    bomber = craft(scene, 0, 0, 0, 75, 0),
    building = { x: 700, y: 0, z: 10, hitRadius: 60, isFighter: false },
    mind = scene.pilots.pilotOf(bomber),
    order = { x: 700, y: 0, z: 10, k: 1, low: 0, fire: building };
  let isHidden = true;
  scene.world.isHiddenFrom = () => isHidden;
  bomber.squad = { isBomber: true, target: building };
  Object.assign(mind, { level: levels.get('BOLD'), target: null, now: 1 });
  const cover = new PilotCover(scene.world, scene.flight);
  cover.guide(mind, order);
  assert.equal(order.low, 0, 'it stays up while a hill hides the building');
  isHidden = false;
  cover.guide(mind, order);
  assert.equal(order.low, 28, 'and dives at it once it sees it');
  bomber.squad.isBomber = false;
  cover.guide(mind, order);
  assert.equal(order.low, 0, 'others do not');

  // high above the building it still knows that it has passed
  const isPastAt = isOverLand => {
    const run = new ShipRun(),
      over = { id: 1, x: 690, y: 0, z: 400, heading: 0, speed: 120, fstate: {}, squad: null };
    run.fly(over, building, { seconds: 1 / 30, time: 1, top: 120, place: 0, follower: null, strafe: 0, turnRoom: 100, breakTime: 2.9, swing: 0, isOverLand }, { ...order });
    return run.isPast;
  };
  assert(isPastAt(true) && !isPastAt(false));
}

// ---- cover ----
{
  const scene = battle(hills),
    { flight } = scene;
  const cover = new PilotCover(scene.world, flight);
  let found = 0;
  for (let index = 0; index < 60; index++) {
    const x = ((index * 797) % 5000) - 2500,
      y = ((index * 1213) % 5000) - 2500,
      z = hills.heightAt(x, y) + 60,
      heading = index,
      unit = craft(scene, 0, x, y, z, heading),
      threat = craft(scene, 1, x - Math.cos(heading) * 700, y - Math.sin(heading) * 700, z + 60, heading),
      places = cover.findCover(unit, threat, levels.get('BOLD'), 230);
    if (!places.length) continue;
    found++;
    assert.equal(places.length, 2);
    assert(flight.isOpen(unit, places[0], 28) && flight.isOpen(places[0], places[1], 28), 'the way is open');
    assert(flight.isHidden(unit, places[1]), 'and hidden');
  }
  assert(found > 10, 'there is cover among hills: ' + found);
  const flat = battle(plain),
    unit = craft(flat, 0, 0, 0, 60, 0);
  assert.deepEqual(new PilotCover(flat.world, flat.flight).findCover(unit, unit, levels.get('BOLD'), 230), [], 'none on a plain');
}

// ---- after somebody who flies along the ground ----
for (const level of ['Bold', 'Plain']) {
  const scene = battle(hills, level),
    seconds = 40;
  let low = 0,
    steps = 0;
  for (let run = 0; run < 12; run++) {
    scene.world.units.length = 0;
    const heading = run * 0.7,
      x = ((run * 1777) % 3000) - 1500,
      y = ((run * 1213) % 3000) - 1500,
      prey = craft(scene, 1, x, y, 0, heading, { straight: true, speed: 190 }),
      hunter = craft(scene, 0, x - Math.cos(heading) * 500, y - Math.sin(heading) * 500, 0, heading);
    hunter.z = hills.heightAt(hunter.x, hunter.y) + 250;
    for (let count = 0; count < seconds * 30; count++) {
      prey.heading += 0.35 * Math.sin(count / 70) * STEP;
      prey.z = hills.heightAt(prey.x, prey.y) + 45;
      step(scene);
      steps++;
      if (scene.flight.isLow(hunter)) low++;
    }
  }
  console.log(`${level}: low ${((100 * low) / steps).toFixed(0)}% of the time, lowest ${scene.lowest.toFixed(0)}, hits ${scene.hits} in ${12 * seconds} seconds`);
  assert(low / steps > 0.1, 'it goes down after it');
  assert(scene.lowest < 90);
  assert(scene.hits < 3, 'and seldom flies into a hill');
}

// ---- a whole fight ----
function fight(ground, level, pairs, steps) {
  const scene = battle(ground, level);
  for (let index = 0; index < pairs; index++) {
    const x = ((index * 797) % 6000) - 3000,
      y = ((index * 1213) % 6000) - 3000,
      z = (ground ? ground.heightAt(x, y) : 0) + (index % 2 ? 90 : 350);
    craft(scene, 0, x, y, z, index);
    craft(scene, 1, x - Math.cos(index) * 600, y - Math.sin(index) * 600, z + 260, index);
  }
  const from = performance.now();
  let low = 0;
  for (let count = 0; count < steps; count++) {
    step(scene);
    for (const unit of scene.world.units) if (scene.pilots.order && unit.fstate.mind.cover?.seeks) low++;
  }
  return { scene, low, time: (performance.now() - from) / steps, craftSeconds: (pairs * 2 * steps) / 30 };
}
{
  const { scene, low, craftSeconds } = fight(hills, 'Bold', 20, 900);
  // (the pilots draw their own chances, so a single fight may have nobody who needs to)
  let hidden = low;
  for (let more = 0; more < 20 && !hidden; more++) hidden = fight(hills, 'Bold', 20, 900).low;
  assert(hidden > 0, 'some hide');
  console.log(`hits ${scene.hits} in ${craftSeconds} craft seconds, lowest ${scene.lowest.toFixed(0)}`);
  assert(scene.hits / craftSeconds < 0.004, 'hardly any craft flies into the hills in a fight');
}
// ---- a fight between towers ----
{
  const places = [];
  for (let x = -3750; x <= 3750; x += 500) for (let y = -3750; y <= 3750; y += 500) places.push([x, y]);
  const city = withTowers(places, 90, 900),
    hits = level => {
      const scene = battle(city, level);
      // (between the rows, each behind an enemy)
      for (let index = 0; index < 24; index++) {
        const x = (index % 6) * 1000 - 2500,
          y = Math.floor(index / 6) * 1500 - 2500;
        craft(scene, 0, x, y, 260, 0);
        craft(scene, 1, x + 450, y, 300, 0);
      }
      // (one that flew into a tower is out of the battle)
      scene.crashed = new Set();
      for (let count = 0; count < 900; count++) {
        step(scene);
        for (const unit of scene.crashed) unit.dead = true;
        scene.world.units = scene.world.units.filter(unit => !unit.dead);
      }
      return scene.crashed.size;
    },
    // (the same chances each time, and three fights)
    three = level => [1, 2, 3].reduce((sum, seed) => (seedSim(seed), sum + hits(level)), 0),
    [bold, seeing] = [three('Bold'), three('Seeing')];
  console.log(`between towers: ${bold} of 144 crash, and ${seeing} with foresight`);
  assert(seeing <= bold / 3, 'one that looks ahead seldom flies into a tower');
}
// told to take cover from a low sun they fly behind the hills, and hit none
{
  const sun = { Facing: 0, Height: 8 },
    hiddenShare = isTold => {
      seedSim(4);
      const scene = battle(hills);
      for (let index = 0; index < 12; index++) craft(scene, 0, (index % 4) * 900 - 1500, Math.floor(index / 4) * 900 - 900, 420, index);
      if (isTold) scene.world.controlRules.refuge.takeCover('All', sun, Infinity);
      let hidden = 0;
      for (let count = 0; count < 900; count++) {
        step(scene);
        if (count >= 450) hidden += scene.world.units.filter(unit => !isExposed(scene.world, unit, sun)).length;
      }
      return { hidden: hidden / 450 / 12, hits: scene.hits };
    },
    [free, told] = [hiddenShare(false), hiddenShare(true)];
  console.log(`in cover: ${Math.round(free.hidden * 100)}% of the time, ${Math.round(told.hidden * 100)}% when told to`);
  assert(told.hidden > 0.6 && told.hidden > free.hidden + 0.3);
  assert.equal(told.hits, 0);
}
if (process.argv[2] === 'bench')
  for (const ground of [null, hills]) {
    fight(ground, 'Bold', 100, 100);
    console.log(ground ? 'land ' : 'space', '200 craft:', fight(ground, 'Bold', 100, 600).time.toFixed(3), 'ms a step');
  }
console.log('ground pilots ok');
