// Ships of three sizes that a script brings into a battle over a hilly land: the way in, round hills, shoved along and
// falling. The hulls are those of the game's own models (shipground.js).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const archive = openGame(gameDir);
globalThis.fetch = async input => {
  const key = archive.resolve(
      decodeURIComponent(
        String(input)
          .replace(/^asset\//, '')
          .split('?')[0]
      )
    ),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { Player, Team, World, modelsForType } = await import('../public/js/game/sim.js');
const { FlightGround } = await import('../public/js/game/flightground.js');
const { jumpOut, setCourse } = await import('../public/js/game/shipcourse.js');
const { cutPower, ramState, startFall, startRam } = await import('../public/js/game/shipram.js');
const { leastHeight } = await import('../public/js/game/shipground.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');

const STEP = 1 / 30,
  SIZE = 201; // corners of the land map, 20 units apart
const KINDS = ['Corellian_Corvette', 'Nebulon_B_Frigate', 'Star_Destroyer'];
{
  const names = new Set(),
    seen = new Set();
  for (const name of KINDS) modelsForType(db.type(name), null, names, seen);
  await preloadModels([...names].filter(Boolean));
}
const space = await loadMap('_MP_SPACE_CORUSCANT.TED');
const nothing = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });

// hills up to 450 high, and one of 900 in the middle
const hills = (x, y) => 450 * Math.max(0, Math.sin(x / 650) * Math.cos(y / 520)) + 900 * Math.exp(-(x * x + y * y) / 500000);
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
      terrain: {
        size: SIZE,
        heights,
        layerIndex: new Uint8Array(SIZE * SIZE),
        shade: new Uint8Array(SIZE * SIZE).fill(200),
        layers: [{ texture: 'grass' }],
        water: null
      }
    },
    { floor: 0 }
  );
}
function battle(heightAt = hills) {
  seedSim(7);
  const world = new World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map: space });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.onEvent = () => {};
  world.fog = false;
  world.ground = heightAt && landOf(heightAt);
  world.min = { x: -4000, y: -4000 };
  world.max = { x: 4000, y: 4000 };
  const player = world.addPlayer(new Player(0, world.addTeam(new Team(0, 'Empire')), { credits: 0 }));
  const bring = (name, x, y, { heading = 0, height = 0, flies = true } = {}) => {
    const ship = world.spawn(db.type(name), player, x, y, heading, { scriptOrders: true });
    ship.noAI = true;
    ship.flightHeight = height; // as Fleet.Bring_In has it
    ship.z += height;
    if (flies) world.startHyperspace(ship);
    return ship;
  };
  return { world, bring };
}

// How far the lowest point of the hull is above the ground under it.
function roomUnder({ ground }, ship) {
  const { T: places } = ship.coll,
    turn = ship.heading,
    { roll = 0, pitch = 0, scale = 1 } = ship;
  let least = Infinity;
  for (let i = 0; i < places.length; i += 3) {
    const side = (places[i] * Math.cos(roll) + places[i + 2] * Math.sin(roll)) * scale,
      up = (places[i + 2] * Math.cos(roll) - places[i] * Math.sin(roll)) * scale,
      ahead = -places[i + 1] * scale * Math.cos(pitch) - up * Math.sin(pitch),
      x = ship.x + Math.cos(turn) * ahead - Math.sin(turn) * side,
      y = ship.y + Math.sin(turn) * ahead + Math.cos(turn) * side;
    least = Math.min(least, ship.z + up * Math.cos(pitch) - places[i + 1] * scale * Math.sin(pitch) - ground.surfaceAt(x, y));
  }
  return least;
}
// Runs a battle and gives the least room a ship had under it on the way.
function watch(world, ship, seconds, isDone = () => false) {
  let least = Infinity;
  for (let i = 0; i < seconds * 30 && !isDone(); i++) {
    world.update(STEP);
    if (!ship.dead) least = Math.min(least, roomUnder(world, ship));
  }
  return least;
}

const told = [];
for (const name of KINDS) {
  // ---- the way in ----
  const { world, bring } = battle();
  const ship = bring(name, -3000, 850),
    higher = bring(name, -3000, 850, { height: 400 });
  assert(ship.x < -world.ground.halfX, `${name} comes from outside`);
  assert(Math.abs(higher.z - ship.z - 400) < 1, `${name}: Height counts over the ground as well`);
  higher.dead = true;
  world.units.splice(world.units.indexOf(higher), 1);
  const wayIn = watch(world, ship, 90, () => !ship.hyper);
  assert(!ship.hyper && wayIn > 20, `${name} comes in clear of the hills (${wayIn})`);

  // (a page may load the model when the ship is on its way already)
  const late = battle(),
    unknown = late.bring(name, -3000, 850, { flies: false }),
    { hitA } = unknown;
  unknown.hitA = undefined;
  unknown.flightHeight = 50;
  late.world.startHyperspace(unknown);
  late.world.update(STEP);
  unknown.hitA = hitA;
  late.world.update(STEP);
  const from = battle().bring(name, -3000, 850, { height: 50 });
  assert(Math.abs(unknown.z - from.z) < 0.01, `${name} flies as high when its model comes late (${unknown.z}, ${from.z})`);

  // ---- round hills, to a place inside one ----
  setCourse(ship, { x: 0, y: 0, z: 0, speed: 70, steers: true, bank: 0.3 });
  let nearest = Infinity;
  const steered = watch(world, ship, 150, () => {
    nearest = Math.min(nearest, Math.hypot(ship.x, ship.y));
    return nearest < 300;
  });
  assert(steered > 0, `${name} steers clear of the ground (${steered})`);
  assert(nearest < 900, `${name} gets to its place (${nearest})`);

  // ---- and down into a valley ----
  setCourse(ship, { x: 3000, y: -1700, z: -500, speed: 70, steers: true });
  let lowest = Infinity;
  const dived = watch(world, ship, 60, () => {
    lowest = Math.min(lowest, ship.z);
    return Math.hypot(ship.x - 3000, ship.y + 1700) < 400;
  });
  assert(dived > 0, `${name} does not dive into the ground (${dived})`);
  const low = leastHeight(world.ground, ship, { x: 3000, y: -1700, heading: ship.heading });
  assert(lowest < low + 200, `${name} flies as low as it can (${lowest}, ${low})`);

  // ---- shoved along ----
  const push = battle(),
    target = push.bring(name, -1700, 0, { flies: false }),
    rammer = push.bring('Corellian_Corvette', -2500, 0, { flies: false });
  for (const one of [target, rammer]) one.z = leastHeight(push.world.ground, one, one);
  cutPower(target);
  startRam(push.world, rammer, target, { speed: 80, push: 40 });
  const shoved = watch(push.world, target, 45);
  assert(target.x > -1500, `${name} was shoved`);
  assert(shoved > 0, `${name} is not shoved into a hill (${shoved})`);

  // ---- rammed by a large ship, however low it is itself ----
  const flat = battle(() => 0),
    small = flat.bring(name, 0, 0, { flies: false }),
    large = flat.bring('Star_Destroyer', -1700, 0, { flies: false });
  for (const one of [small, large]) one.z = leastHeight(flat.world.ground, one, one);
  cutPower(small);
  startRam(flat.world, large, small, { speed: 80, push: 40 });
  const under = watch(flat.world, large, 40);
  assert(small.x > 100, `${name} was hit by the Star Destroyer`);
  assert(under > 0, `the Star Destroyer stays above the ground (${under})`);

  // (also from high up, at one before a hill: it comes down to it and does not climb away over the hill)
  const slope = battle(x => (x > 500 && x < 1600 ? 700 : 0)),
    before = slope.bring(name, 0, 0, { flies: false }),
    high = slope.bring('Star_Destroyer', -2600, 0, { flies: false });
  before.z = leastHeight(slope.world.ground, before, before);
  high.z = 500;
  cutPower(before);
  startRam(slope.world, high, before, { speed: 130, push: 40 });
  let highest = 0;
  const down = watch(slope.world, high, 60, () => {
    highest = Math.max(highest, high.z);
    return ramState(high) !== 'Coming';
  });
  assert.equal(ramState(high), 'Pushing', `${name} is hit from above`);
  assert(highest < 520 && down > 0, `the Star Destroyer comes down to it (${highest}, ${down})`);

  // ---- a fall ----
  const drop = battle(),
    falls = drop.bring(name, 1100, 900, { flies: false });
  falls.z = 1500;
  // (a building beside the place it falls to is a unit of the battle too)
  const building = drop.bring('Corellian_Corvette', 1300, 1100, { flies: false });
  building.isMobile = false;
  building.z = drop.world.ground.surfaceAt(1300, 1100);
  startFall(falls, { depth: 100, floor: -Infinity });
  let last = Infinity,
    broke = false;
  drop.world.kill = unit => {
    broke = unit === falls;
    unit.dead = true;
  };
  for (let i = 0; i < 90 * 30 && !falls.dead; i++) {
    drop.world.update(STEP);
    last = roomUnder(drop.world, falls);
  }
  assert(broke, `${name} breaks up and does not vanish`);
  assert(last > -30 && last < 60, `${name} breaks up on the ground (${last})`);

  // one whose model is not there yet falls no farther than the ground
  const early = battle(),
    bare = early.bring(name, 1100, 900, { flies: false });
  Object.assign(bare, { z: 1500, hitA: undefined, hitB: undefined, coll: null });
  startFall(bare, { depth: 100, floor: -Infinity });
  early.world.kill = unit => (unit.dead = true);
  for (let i = 0; i < 90 * 30 && !bare.dead; i++) early.world.update(STEP);
  assert(bare.dead && bare.z > -200, `${name} without its model breaks up on the ground (${bare.z})`);

  // ---- away again ----
  jumpOut(ship);
  const wayOut = watch(world, ship, 60, () => ship.dead);
  assert(ship.dead && wayOut > 0, `${name} leaves over the hills (${wayOut})`);
  // (from low down, with a steep hill right ahead)
  const steep = battle(x => (x > 600 && x < 1500 ? 500 : 0)),
    leaver = steep.bring(name, 0, 0, { flies: false });
  leaver.z = leastHeight(steep.world.ground, leaver, leaver);
  leaver.speed = 30;
  jumpOut(leaver);
  const over = watch(steep.world, leaver, 60, () => leaver.dead);
  assert(leaver.dead && over > 0, `${name} rises in time (${over})`);
  told.push(
    `${name}: in ${wayIn.toFixed()}, steers ${steered.toFixed()}, dives ${dived.toFixed()} (${lowest.toFixed()}), shoved ${shoved.toFixed()}, broke up at ${last.toFixed()}, out ${wayOut.toFixed()}`
  );
}

// ---- something tall that craft fly round ----
const city = landOf(() => 0),
  tower = { x: 500, y: 0, reach: 60, top: 700, floor: 0 };
city.standing.raise = (raise, tallest = city.numbers.flyOver) => tower.top <= tallest && raise(tower.x, tower.y, tower.reach, tower.top);
assert(city.clearHeightAt(500, 0) < 100 && city.highestUnder(200, 0, 0, 400, 100) === 700, 'a ship stays above it');
assert(city.highestUnder(200, 0, Math.PI / 2, 400, 100) < 1, 'or beside it');

// ---- in open space nothing of it counts ----
const open = battle(null),
  diver = open.bring('Star_Destroyer', 0, 0, { flies: false });
setCourse(diver, { x: 3000, y: 0, z: -900, speed: 80, steers: true });
for (let i = 0; i < 60 * 30; i++) open.world.update(STEP);
assert(diver.z < -200, 'it dives as deep as it is told');
console.log(told.join('\n'));
console.log('ships over land ok');
