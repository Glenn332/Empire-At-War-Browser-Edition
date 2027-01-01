// The ways of a land map (groundways.js) and computer pilots on them (pilotways.js): they follow an enemy through a covered
// canyon, hide in one, and come out unhurt. Without ways they fly as before.
import assert from 'node:assert/strict';
import { CombatPilots } from '../public/js/game/combatpilots.js';
import { ControlRules } from '../public/js/game/controlrules.js';
import { Crews } from '../public/js/game/crews.js';
import { FighterMoves } from '../public/js/game/fightermoves.js';
import { FlightGround } from '../public/js/game/flightground.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { GroundFlight } from '../public/js/game/groundflight.js';
import { loadWays, readWays } from '../public/js/game/groundways.js';
import { PILOT_VALUES, readPilotLevels } from '../public/js/game/pilotlevels.js';
import { PilotWays } from '../public/js/game/pilotways.js';
import { World } from '../public/js/game/sim.js';
import { SNIPPETS } from '../public/js/moddocsdata.js';

const STEP = 1 / 30,
  SIZE = 201,
  CRAFT = { speed: 220, turnRate: 1.3, lift: 1.4 },
  SIDES = [
    { id: 0, team: 'A' },
    { id: 1, team: 'B' }
  ];

// ---- the file ----
assert.equal(readGroundFile('<Grounds><Ground Map="_LAND_A" Ways="My_Land.xml" /></Grounds>').grounds[0].numbers.ways, 'My_Land');
assert.equal(readWays('<Other />'), null);
{
  const said = [];
  assert.equal(
    readWays('<Ways><Way Name="Short"><Point>0, 0, 0</Point></Way></Ways>', line => said.push(line)),
    null,
    'one point is no way'
  );
  assert.deepEqual(said, ['Ways: Short needs two points, 40 apart or more']);
  // what is wrong in a row is left out or gets the value it has when left out
  const wrong = [
    ['', null],
    ['no file at all', null],
    ['<Ways />', null],
    ['<Ways><Way Name="A"><Point>0, 0, 0</Point><Point>900, 0', null],
    ['<Ways><Way><Point>0, 0</Point><Point>900, x, 0</Point></Way></Ways>', null],
    ['<Ways><Way><Point>5, 5, 5</Point><Point>5, 5, 5</Point></Way></Ways>', null],
    ['<Ways><Way><Point>0, 0, 0</Point><Point>1e300, 0, 0</Point></Way></Ways>', null],
    ['<Ways><Way Width="wide" Height="" Round="x"><Point>0, 0, 0</Point><Point>900, 0, 0</Point></Way></Ways>', [100, 80]],
    ['<Ways><Way Width="-5" Height="-1e9" Round="-1"><Point>0, 0, 0</Point><Point>900, 0, 0</Point></Way></Ways>', [20, 20]],
    [
      '<Ways><Way Width="1e99" Height="1e99" Round="1e99"><Point>0, 0, 0</Point><Point>900, 0, 0</Point><Point>0, 0, 0</Point></Way></Ways>',
      [2000, 2000]
    ]
  ];
  for (const [text, size] of wrong) {
    const ways = readWays(text, () => {});
    assert.deepEqual(ways && [ways[0].width, ways[0].height], size, text);
    assert(!ways || ways[0].places.every(place => Object.values(place).every(Number.isFinite)), text);
  }
  const line = '<Way Name="Same"><Point>0, 0, 0</Point><Point>900, 0, 0</Point></Way>';
  assert.equal(readWays(`<Ways>${line}${line}</Ways>`).length, 2, 'a name may come twice');
}
{
  const { fetch } = globalThis,
    { warn } = console,
    said = [];
  globalThis.fetch = async () => new Response(null, { status: 404 });
  console.warn = text => said.push(text);
  assert.equal(await loadWays('Missing'), null);
  assert.equal(await loadWays('../Missing'), null);
  assert.equal(await loadWays(''), null);
  Object.assign(globalThis, { fetch });
  console.warn = warn;
  assert.deepEqual(said, ['Ways of a ground: Missing.xml was not found or has no ways']);
}
{
  const [canyon, tunnel] = readWays(SNIPPETS['ground-ways'].code);
  assert(canyon.joins.length && tunnel.joins.length, 'the ways of the guide meet');
  const turned = canyon.headingAt(canyon.last, 1) - tunnel.headingAt(0, 1);
  assert(Math.abs(turned) < 0.8, 'and a pilot can fly on from one into the other');
}
{
  const [main, side] = readWays(`<Ways>
    <Way Name="Main" Width="140" Covered="Yes" Round="200"><Point>0, 0, 50</Point><Point>1000, 0, 50</Point><Point>1000, 1000, 90</Point></Way>
    <Way Name="Side" Follow="Yes"><Point>500, -600, 50</Point><Point>500, -40, 50</Point></Way>
  </Ways>`);
  assert(main.isCovered && !main.isFollowed && side.isFollowed && !side.isCovered);
  assert.deepEqual([main.width, side.width, side.height], [140, 100, 80]);
  assert(!main.places.some(({ x, y }) => Math.hypot(x - 1000, y) < 40), 'its corner is cut');
  assert(Math.min(...main.places.map(place => place.radius)) > 100);
  const { x, y, z } = main.places.at(-1);
  assert.deepEqual([x, y, z], [1000, 1000, 90]);
  assert.equal(main.joins.length, 1);
  assert.equal(side.joins.length, 1, 'they meet');
  assert(Math.abs(main.places[side.joins[0].to].x - 500) <= 40);
}

// ---- the land: a canyon with two bends through high ground, with a roof over the middle of it ----
const LINE = [
    [-3400, 0],
    [-1200, 0],
    [-400, 700],
    [600, 700],
    [1300, 0],
    [3400, 0]
  ],
  WIDE = 150;
function besideLine(x, y) {
  let least = Infinity;
  for (let index = 1; index < LINE.length; index++) {
    const [[fromX, fromY], [toX, toY]] = [LINE[index - 1], LINE[index]],
      along = Math.min(
        1,
        Math.max(0, ((x - fromX) * (toX - fromX) + (y - fromY) * (toY - fromY)) / ((toX - fromX) ** 2 + (toY - fromY) ** 2))
      );
    least = Math.min(least, Math.hypot(x - fromX - (toX - fromX) * along, y - fromY - (toY - fromY) * along));
  }
  return least;
}
const isHigh = (x, y) => Math.abs(x) < 2000 && besideLine(x, y) > WIDE;
function landOf(heightAt) {
  const heights = new Float32Array(SIZE * SIZE);
  for (let row = 0; row < SIZE; row++)
    for (let column = 0; column < SIZE; column++)
      heights[row * SIZE + column] = heightAt((column - (SIZE - 1) / 2) * 40, (row - (SIZE - 1) / 2) * 40) / 2;
  const side = (SIZE - 1) * 20;
  return new FlightGround(
    {
      objects: [],
      playMin: [0, 0],
      playMax: [side, side],
      terrain: { size: SIZE, heights, layerIndex: new Uint8Array(SIZE * SIZE), layers: [{ texture: 'grass' }], water: null }
    },
    { steepest: 20 }
  );
}
const ROOF = { from: 190, to: 330, half: 1500 };
function covered(ground) {
  const { hit, clearHeightAt } = FlightGround.prototype;
  ground.hit = (x0, y0, z0, x1, y1, z1, out) => {
    const first = hit.call(ground, x0, y0, z0, x1, y1, z1, out);
    let roof = -1;
    for (const height of [ROOF.from, ROOF.to]) {
      const share = (height - z0) / (z1 - z0 || 1e-9);
      if (share >= 0 && share <= 1 && Math.abs(x0 + (x1 - x0) * share) < ROOF.half && (roof < 0 || share < roof)) roof = share;
    }
    if (roof < 0 || (first >= 0 && first <= roof)) return first;
    if (out) Object.assign(out, { x: 0, y: 0, z: z1 > z0 ? -1 : 1 });
    return roof;
  };
  ground.clearHeightAt = (x, y, room = 70) =>
    Math.max(clearHeightAt.call(ground, x, y, room), Math.abs(x) < ROOF.half + 240 ? ROOF.to + room : -Infinity);
  return ground;
}
const canyonWith = text => Object.assign(covered(landOf((x, y) => (isHigh(x, y) ? 330 : 0))), { ways: text && readWays(text) });
const CANYON = `<Ways><Way Name="Canyon" Width="240" Height="150" Round="300" Covered="Yes">${LINE.map(([x, y]) => `<Point>${Math.max(-2300, Math.min(2300, x))}, ${y}, 90</Point>`).join('')}</Way></Ways>`;

// ---- a small battle that moves as the real one does ----
const levelAtEnd = end => {
  const rows = Object.entries(PILOT_VALUES).map(([name, limits]) => `<${name}>${limits[end]}</${name}>`);
  return `<Level Name="End${end}">${rows.join('')}</Level>`;
};
const levels = readPilotLevels(`<Computer_Pilots>
  <Level Name="Keen"><Reaction>0.2</Reaction><Judgement>1</Judgement><Turn>1</Turn><Ground_Room>28</Ground_Room><Ways>1</Ways></Level>
  <Level Name="Never" Like="Keen"><Ways>0</Ways></Level>
  <Level Name="Seeing" Like="Keen"><Foresight>1</Foresight></Level>
  ${levelAtEnd(1)}
  ${levelAtEnd(2)}
</Computer_Pilots>`);
let number = 0;
function battle(ground, level = 'Keen', world = {}) {
  Object.assign(world, {
    time: 1,
    units: [],
    projectiles: [],
    obstacles: [],
    obstacleGrid: null,
    ahead: null,
    ground,
    groundFlight: null,
    controlRules: new ControlRules(),
    min: { x: -9000, y: -9000 },
    max: { x: 9000, y: 9000 },
    fighterSpin: 0,
    flight: () => ({ follow: 90, lift: CRAFT.lift, roll: 3, thrust: 300, bank: 1 })
  });
  for (const { id } of SIDES) world.controlRules.setPilots(id, level);
  const shooter = { world, me: null, lastBy: new WeakMap(), crews: new Crews(), flightLimits: { z: 3000 } };
  return {
    world,
    pilots: new CombatPilots(shooter, levels),
    moves: new FighterMoves(world),
    flight: (world.groundFlight = new GroundFlight(world)),
    hits: 0,
    under: new Map()
  };
}
function craft({ world }, side, x, y, z, heading, more = {}) {
  const unit = {
    id: ++number,
    isFighter: true,
    player: SIDES[side],
    x,
    y,
    z,
    heading,
    pitch: 0,
    roll: 0,
    speed: CRAFT.speed,
    maxSpeed: CRAFT.speed,
    accel: 300,
    turnRate: CRAFT.turnRate,
    hitRadius: 8,
    health: 100,
    maxHealth: 100,
    shield: 0,
    maxShield: 0,
    fstate: { mode: 'form', mind: null, fireDelay: 1 },
    mods: { turn: 1 },
    syncObj() {},
    ...more
  };
  unit.squad = { fighters: [unit], mode: 'idle', isBomber: false };
  world.units.push(unit);
  return unit;
}
// `flown`: craft on rails, by a function of the time
function step(scene) {
  const { world, pilots, moves, flight } = scene;
  world.time += STEP;
  for (const unit of world.units) {
    if (unit.flown) {
      Object.assign(unit, unit.flown(world.time));
      continue;
    }
    const order = pilots.steer(unit, unit.maxSpeed),
      place = order || {
        x: unit.x + Math.cos(unit.heading) * 500,
        y: unit.y + Math.sin(unit.heading) * 500,
        z: unit.z,
        v: unit.speed,
        k: 1
      },
      way = flight.guide(unit, place.x, place.y, place.z, order?.low || 0, order?.isOnWay, place.v, place.k ?? 1);
    assert([way.x, way.y, way.z, place.v].every(Number.isFinite));
    moves.request(unit, way.x, way.y, way.z, way.z, way.speed, NaN, way.turn, way.canLoop, true, way.least);
  }
  const before = world.units.map(({ x, y, z }) => [x, y, z]);
  moves.run(STEP);
  world.units.forEach((unit, index) => {
    if (unit.flown) return;
    if (Math.abs(unit.x) < ROOF.half && unit.z < ROOF.from) scene.under.set(unit, (scene.under.get(unit) || 0) + STEP);
    if (world.ground.hit(...before[index], unit.x, unit.y, unit.z) >= 0) scene.hits++;
  });
}
// flies along the canyon at an even speed, from its left end
function alongCanyon(ground, speed) {
  const { places } = ground.ways?.[0] || readWays(CANYON)[0];
  return time => {
    const at = Math.min(places.length - 1.01, ((time - 1) * speed) / 40),
      from = places[Math.floor(at)],
      to = places[Math.floor(at) + 1],
      share = at % 1;
    return {
      x: from.x + (to.x - from.x) * share,
      y: from.y + (to.y - from.y) * share,
      z: from.z + (to.z - from.z) * share,
      heading: Math.atan2(to.y - from.y, to.x - from.x),
      pitch: 0,
      speed
    };
  };
}

// ---- after an enemy ----
{
  const ground = canyonWith(CANYON);
  let through = 0;
  for (let run = 0; run < 10; run++) {
    const scene = battle(ground),
      hunter = craft(scene, 0, -3100 - run * 40, (run - 5) * 90, 90 + run * 25, 0);
    craft(scene, 1, -2300, 0, 90, 0, { flown: alongCanyon(ground, 190) });
    for (let count = 0; count < 30 * 30; count++) step(scene);
    if (scene.under.get(hunter) > 6) through++;
    assert.equal(scene.hits, 0, 'it does not touch the canyon, run ' + run);
  }
  console.log(`${through} of 10 follow an enemy through a covered canyon`);
  assert(through >= 7);
}

// ---- away from one behind it ----
for (const [level, least] of [
  ['Keen', 5],
  ['Never', 0]
]) {
  const ground = canyonWith(CANYON);
  let hidden = 0,
    hits = 0;
  for (let run = 0; run < 12; run++) {
    const scene = battle(ground, level),
      prey = craft(scene, 0, -3300, (run - 6) * 60, 110 + run * 15, 0);
    craft(scene, 1, -3700, (run - 6) * 60, 130 + run * 15, 0);
    for (let count = 0; count < 25 * 30; count++) step(scene);
    if (scene.under.get(prey) > 4) hidden++;
    hits += scene.hits;
  }
  console.log(`${level}: ${hidden} of 12 hide in it, hits ${hits}`);
  assert(level === 'Keen' ? hidden >= least : hidden <= least);
  assert(hits < 2);
}

// ---- out of a cruise (pilotcruise.js) into one that is near: no faster than any other pilot ----
{
  const top = CRAFT.speed;
  for (const level of ['Keen', 'Seeing'])
    for (const far of [1100, 800, 600, 450])
      for (const Cruise_Speed of [1, 2]) {
        const ground = canyonWith(CANYON),
          scene = battle(ground, level, Object.create(World.prototype)),
          { world, pilots, moves } = scene,
          goal = { kind: 'move', x: 8900, y: 0 };
        Object.assign(world, { fighterMoves: moves, evade: (unit, speed) => pilots.steer(unit, speed) });
        world.controlRules.set('Cruise_Speed', Cruise_Speed);
        const unit = craft(scene, 0, -7800, 0, 110, 0, {
          slot: { x: 0, y: 0, z: 0 },
          minSpeed: 60,
          statuses: [],
          abilities: [],
          bonus: { speed: 1 },
          mods: { speed: 1, turn: 1 },
          type: { name: 'Dart', num: (name, standard) => standard, bool: () => false }
        });
        Object.assign(unit.squad, { mode: 'move', order: goal, goal, speed: top, tolerance: 0, err: 0, flightHeight: 110 });
        let [fastest, inside] = [0, 0];
        for (let count = 0; count < 60 * 30; count++) {
          world.time += STEP;
          const left = -2300 - unit.x;
          // (somebody behind it, all at once)
          if (left < far && world.units.length < 2) craft(scene, 1, unit.x - 600, 0, 120, 0, { maxSpeed: top, flown: true });
          const before = { ...unit };
          world.updateFighter(unit, STEP);
          moves.run(STEP);
          const chaser = world.units[1];
          if (chaser)
            Object.assign(chaser, {
              x: unit.x - 400 * Math.cos(unit.heading),
              y: unit.y - 400 * Math.sin(unit.heading),
              z: unit.z,
              heading: unit.heading
            });
          fastest = Math.max(fastest, unit.speed);
          if (unit.fstate.mind?.ride?.isInside) inside = Math.max(inside, unit.speed);
          if (ground.hit(before.x, before.y, before.z, unit.x, unit.y, unit.z) >= 0) scene.hits++;
        }
        assert(Math.abs(fastest - top * Cruise_Speed) < 1, 'it cruised on its way');
        assert(inside > 0 && inside <= top * 1.01, `${level}, ${far} off: ${inside} inside`);
        assert.equal(scene.hits, 0);
      }
}

// ---- something in the way as it flies into one or out of one: a pilot with Foresight goes round it, others fly at it ----
for (const level of ['Seeing', 'Keen'])
  for (const part of ['in', 'along', 'out']) {
    const ground = canyonWith(CANYON),
      scene = battle(ground, level),
      unit = craft(scene, 0, part === 'along' ? -2200 : -2700, 0, 90, 0),
      ways = new PilotWays(scene.world, scene.flight),
      pilot = { craft: unit, now: 1, level: levels.get(level.toUpperCase()), target: null, behind: null, evasion: {} },
      order = { x: 0, y: 0, z: 0, v: CRAFT.speed, k: 1, low: 0, isOnWay: false };
    ways.guide(pilot, order);
    Object.assign(pilot.ride, { way: ground.ways[0], isIn: true, since: 1, reasonAt: 1 });
    ways.guide(pilot, order);
    if (part === 'out') {
      // (it climbs out ahead, and does not look for a free way again so soon)
      ways.goOut(pilot, pilot.ride, order);
      Object.assign(pilot.ride, { outUntil: 9, lookAt: 9, out: { x: unit.x + 320, y: 0, z: 200 } });
      ways.guide(pilot, order);
    }
    assert.equal(pilot.ride.isInside, part === 'along');
    // a wall 100 ahead, 120 to each side
    const { hit } = ground,
      wall = unit.x + 100;
    ground.near = () => true;
    ground.hit = (x0, y0, z0, x1, y1, z1, out) => {
      const share = (wall - x0) / (x1 - x0 || 1e-9);
      if (share < 0 || share > 1 || Math.abs(y0 + (y1 - y0) * share) > 120) return hit(x0, y0, z0, x1, y1, z1, out);
      if (out) Object.assign(out, { x: -1, y: 0, z: 0 });
      return share;
    };
    unit.fstate.foresight = pilot.level.Foresight;
    const fly = () => scene.flight.guide(unit, order.x, order.y, order.z, order.low, order.isOnWay, order.v, order.k);
    // (it does not look in its very first step)
    fly();
    scene.world.time += 0.5;
    const flown = fly(),
      isRound = Math.hypot(flown.x - order.x, flown.y - order.y, flown.z - order.z) > 1;
    assert.equal(isRound, level === 'Seeing' && part !== 'along', `${level}, ${part}`);
    assert(part === 'along' || order.low === 28 || level === 'Keen');
  }

// ---- any value a level can have, for one craft alone and for many, with ways and without ----
for (const level of ['End1', 'End2'])
  for (const text of [CANYON, null])
    for (const count of [1, 24]) {
      const scene = battle(canyonWith(text), level);
      for (let index = 0; index < count; index++)
        craft(scene, index & 1, -3300 + index * 60, (index % 5) * 90 - 180, 110 + index * 20, index);
      for (let steps = 0; steps < 300; steps++) step(scene);
      assert(
        scene.world.units.every(unit => [unit.x, unit.y, unit.z, unit.heading, unit.speed].every(Number.isFinite)),
        level
      );
    }
{
  const scene = battle(canyonWith(CANYON), 'No_Such_Level');
  assert(!scene.pilots.flies(craft(scene, 0, 0, 0, 400, 0)), 'a level nobody wrote leaves craft to their squadron');
}
console.log('ground ways ok');
