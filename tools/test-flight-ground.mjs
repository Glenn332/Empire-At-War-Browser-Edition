// A battle in space over a land map: the file with its maps, the ground and what is met there, flying in and away, places
// for buildings, their guns, and the same ground on another page.
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { FlightGround } from '../public/js/game/flightground.js';
import { ComputerCrashes } from '../public/js/game/crashes.js';
import { flyAway, flyIn, flyStep, isJumping } from '../public/js/game/groundarrival.js';
import { SpaceDirector } from '../public/js/game/spacefleet.js';
import { BuildingSite, siteOf, timesFor } from '../public/js/game/groundbuildings.js';
import { readBattleGround, readGroundFile } from '../public/js/game/groundfiles.js';
import { GroundGun } from '../public/js/game/groundguns.js';
import { crashOnGround, groundInFront, isBehindGround, meetGround } from '../public/js/game/groundhits.js';
import { findPlace, groundObject } from '../public/js/game/groundscript.js';
import { CityTowers } from '../public/js/game/groundtowers.js';
import { goRound, keepPlace, leavingOf } from '../public/js/game/wingarrival.js';

let seedOfPlace = 1234;
const STEP = 1 / 30,
  SIZE = 201; // corners of the map, 20 units apart
function landOf(heightAt, numbers, water = null) {
  const heights = new Float32Array(SIZE * SIZE);
  for (let row = 0; row < SIZE; row++) for (let column = 0; column < SIZE; column++) heights[row * SIZE + column] = heightAt((column - (SIZE - 1) / 2) * 40, (row - (SIZE - 1) / 2) * 40) / 2;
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
        water
      }
    },
    numbers
  );
}
const rolling = (x, y) => 200 * Math.sin(x / 700) * Math.cos(y / 600);
const near = (value, wanted, room, what) => assert(Math.abs(value - wanted) <= room, `${what}: ${value} is about ${wanted}`);

// ---- the file ----
assert.deepEqual(readBattleGround({ attrs: { File: 'Maps', Setting: 'Target', Value: '4' } }), { file: 'Maps', setting: 'Target', value: 4 });
assert.equal(readBattleGround({ attrs: { File: 'Maps' } }), null);
assert.equal(readBattleGround(undefined), null);
const { grounds, notWith } = readGroundFile('<Grounds Spread="2" Ceiling="900" Not_With="ONE TWO"><Ground Map="_LAND_A" /><Ground Map="_LAND_B.ted" Offered="No" Spread="99" Buildings="No" /></Grounds>');
assert.deepEqual(notWith, ['ONE', 'TWO']);
assert.deepEqual(grounds.map(({ map, isOffered }) => [map, isOffered]), [['_LAND_A.TED', true], ['_LAND_B.TED', false]]);
assert.deepEqual(grounds[1].numbers, { spread: 6, ceiling: 900, keepsBuildings: false }, 'numbers of its own, within their limits');
assert.deepEqual(readGroundFile('<Other />'), { grounds: [], notWith: [] });
assert.equal(landOf(() => 0, { half: 1500 }).halfX, 1500, 'the battle ends before the map does');

// ---- what is met ----
const ground = landOf(rolling),
  flat = landOf(() => 0);
near(ground.heightAt(1100, 0), 200 * Math.sin(1100 / 700), 4, 'the height of the land');
assert.equal(ground.hit(0, 0, 900, 900, 0, 900), -1, 'nothing up there');
near(flat.hit(0, 0, 100, 0, 0, -100), 0.5, 0.01, 'straight down');
near(groundInFront(flat, 2, 0, 0, 100, 0, 0, -100), 0.5, 0.01, 'a shot ends at the ground');
const beyondHill = { x: 2200, y: 0 };
assert(isBehindGround(ground, beyondHill, ground.heightAt(2200, 0) + 20, 0, 0, 20), 'a gun does not fire through a hill');
assert(!isBehindGround(ground, beyondHill, 900, 0, 0, 20), 'but over it');
const craft = { x: 0, y: 0, z: 40, heading: 0, pitch: 0, roll: 0, radius: 10, hitRadius: 10, visualRadius: 10 },
  met = meetGround(flat, craft, { x: 0, y: 0, z: 40 }, { x: 40, y: 0, z: -20 });
assert(met && met.z >= -0.5 && met.normal.z > 0.9, 'a craft stops on the ground');
assert(meetGround(flat, craft, { x: 0, y: 0, z: 400 }, { x: 40, y: 0, z: 400 }) === null);
assert(crashOnGround(0, { ...met, isDome: true }) >= 1, 'a dome is the end of a craft');

// a computer pilot who dives into the ground is lost, one who brushes it is not
const lossOf = (pitch, from, to) => {
  const harmed = [],
    diver = { ...craft, x: to.x, y: 0, z: to.z, l1x: from.x, l1y: 0, l1z: from.z, pitch, speed: 200, maxSpeed: 200, maxHealth: 50, maxShield: 20, isFighter: true };
  new ComputerCrashes({ world: { ground: flat, time: 1, damage: (unit, amount) => harmed.push(amount / 70) }, control: {}, lastBy: new Map() }, () => -1).step(diver);
  return harmed[0] || 0;
};
assert(lossOf(-1.3, { x: 0, z: 30 }, { x: 5, z: -5 }) > 1, 'all it has');
assert(lossOf(-0.05, { x: 0, z: 6 }, { x: 40, z: 4 }) < 0.2);

// ---- flying in and away ----
const removed = [];
const world = { ground, time: 0, units: [], players: [], recountPop() {}, removeUnit: unit => ((unit.dead = true), removed.push(unit)) };
const makeCraft = (x, y) => ({ world, x, y, z: 0, heading: 0, pitch: 0, roll: 0, speed: 0, maxSpeed: 200, isFighter: true, dead: false, hyper: null, player: { id: 0, team: 'A' }, syncObj() {} });
const squad = { isSquad: true, fighters: [makeCraft(-ground.halfX, 0), makeCraft(-ground.halfX - 40, 60)] };
flyIn(world, squad);
const [lead] = squad.fighters;
assert(lead.hyper && lead.x < -ground.halfX && !isJumping(lead), 'it starts beyond the edge and is in no jump');
const above = lead.z - ground.heightAt(-ground.halfX, 0);
let seconds = 0;
while (lead.hyper && seconds < 20) {
  flyStep(world, lead, STEP);
  seconds += STEP;
  assert(lead.z > ground.heightAt(lead.x, lead.y) + 20, 'clear of the hills');
}
assert(seconds < 5 && lead.x > -ground.halfX, 'inside and free to fly');
const higher = { isSquad: true, flightHeight: 100, fighters: [makeCraft(-ground.halfX, 0)] };
flyIn(world, higher);
near(higher.fighters[0].z - ground.heightAt(-ground.halfX, 0), above + 100, 1, 'the height a script asks for is added');
// (craft of the deploy screen and of the computer get their height once they are on their way)
const risen = { isSquad: true, fighters: [makeCraft(-ground.halfX, 0), makeCraft(-ground.halfX - 40, 60)] },
  liftTo = SpaceDirector.prototype.liftTo;
flyIn(world, risen);
liftTo.call({}, risen, 0);
near(
  risen.fighters[0].z - ground.heightAt(-ground.halfX, 0),
  above,
  1,
  'height 0 is not the height 0 of the battle, which can be inside a hill'
);
liftTo.call({}, risen, 100);
near(risen.fighters[0].z - ground.heightAt(-ground.halfX, 0), above + 100, 1, 'as one asked for before');
// (where the edge is a high plateau, a wall right behind it, or open water)
const plateau = (x, y) => (Math.hypot(x, y) > 3000 ? 700 : 0),
  wall = x => (Math.abs(x) < 3200 && Math.abs(x) > 2900 ? 800 : 0);
for (const [land, what] of [
  [landOf(plateau), 'a high edge'],
  [landOf(wall), 'a wall behind the edge'],
  [landOf(() => -200, undefined, { mode: 1, on: true, level: 100 }), 'water at the edge']
]) {
  const there = { ...world, ground: land },
    coming = { isSquad: true, fighters: [makeCraft(-land.halfX, 0), makeCraft(-land.halfX - 40, 60)] };
  for (const one of coming.fighters) one.world = there;
  flyIn(there, coming);
  liftTo.call({}, coming, 0);
  for (const one of coming.fighters)
    for (let steps = 0; one.hyper && steps < 600; steps++) {
      flyStep(there, one, STEP);
      assert(one.z > land.surfaceAt(one.x, one.y) + 20, what);
    }
}
const inSpace = makeCraft(0, 0);
liftTo.call({}, inSpace, 250);
assert.equal(inSpace.z, 250, 'in space it is the height itself');
flyAway(lead);
for (seconds = 0; !removed.includes(lead) && seconds < 20; seconds += STEP) flyStep(world, lead, STEP);
assert(removed.includes(lead) && lead.speed > 400, 'it is gone, and was fast by then');

// ---- the wingmen of a pilot ----
const pilotCraft = { x: 0, y: 0, z: 0, heading: 0 },
  wingman = { id: 1, x: 60, y: 20, z: 0, fstate: { leaving: null } },
  time = { time: 10 },
  place = { ahead: 72, aside: 36, up: 5 };
assert.equal(leavingOf(time, wingman, pilotCraft), null, 'free as all others');
keepPlace(time, wingman, { place, index: 1, heading: 0 });
time.time = 12.5;
assert(leavingOf(time, wingman, pilotCraft).isKept, 'the second keeps its place longer than the first');
time.time = 13;
const turning = leavingOf(time, wingman, pilotCraft);
assert(!turning.isKept && turning.turn < 0.5, 'then it turns away gently');
time.time = 15.3;
assert.equal(leavingOf(time, wingman, pilotCraft), null);
keepPlace(time, wingman, { place, index: 0, heading: 0 });
assert(!leavingOf(time, wingman, { ...pilotCraft, heading: 0.5 }).isKept, 'at once when the pilot turns');
const wayBack = { x: -100, y: 0, z: 0 };
goRound(wingman, pilotCraft, wayBack);
assert(wayBack.y > 50, 'it goes round the craft of the pilot');

// ---- a city ----
const cityFile = readGroundFile('<Grounds><Ground Map="_LAND_C" Spread="1.5" Height="1" Half="4000"><City Level="110" Lots="30 80" Open="600" Avenue="1900 2100" Quays="1700 1960" Canal="1760 1900" Towers="Tower Block" Lines="Wall" Wall="Low_Wall" On_Walls="Mast, Statue" /></Ground></Grounds>'),
  [{ numbers: cityNumbers }] = cityFile.grounds;
assert.deepEqual(cityNumbers.city, { level: 110, lots: [30, 80], open: 600, avenue: [1900, 2100], quays: [1700, 1960], canal: [1760, 1900], towers: ['TOWER', 'BLOCK'], lines: ['WALL'], wall: 'Low_Wall', onWalls: ['Mast', 'Statue'] });
assert.deepEqual(JSON.parse(JSON.stringify(cityNumbers)), cityNumbers, 'as it goes to other pages');
assert.equal(readGroundFile('<Grounds><Ground Map="_LAND_C"><City Level="5" /></Ground></Grounds>').grounds[0].numbers.city.avenue, null);
// (streets at 110 with a canal across the map, a sunken lot, and open country at the bottom)
const cityHeights = (x, y) => {
  const mapX = x / 2 + 2000,
    mapY = y / 2 + 2000;
  if (mapY > 1760 && mapY < 1900) return 0;
  return (mapY < 600 ? 40 : mapX > 2400 && mapX < 3000 && mapY > 2400 && mapY < 3000 ? 50 : 110) * 2;
};
const cityLand = landOf(cityHeights, cityNumbers),
  { city } = cityLand,
  onMap = (x, y) => cityLand.fromMap(x, y);
assert.equal(cityLand.halfX, 4000, 'the battle goes on past the map');
for (const [x, y, what] of [[2700, 2700, 'the lot'], [1000, 300, 'the open country'], [1000, 1400, 'the street'], [5200, 2600, 'past the map']]) near(cityLand.heightAt(onMap(x, y).x, onMap(x, y).y), 0, 0.5, `level with the streets: ${what}`);
near(cityLand.heightAt(onMap(1000, 1830).x, onMap(1000, 1830).y), -110, 0.5, 'the canal of the map');
const canalPast = Array.from({ length: 60 }, (_, i) => 3200 + i * 20).filter(x => city.kindAt(x, onMap(0, 1830).y) === 'water');
assert(canalPast.length > 5 && cityLand.heightAt(canalPast[3], onMap(0, 1830).y) < -100, 'it goes on past the map');
const kinds = new Map([['street', 0], ['block', 0], ['water', 0]]);
for (let x = -6000; x <= 6000; x += 100) for (let y = -6000; y <= 6000; y += 100) kinds.set(city.kindAt(x, y), kinds.get(city.kindAt(x, y)) + 1);
assert(kinds.get('street') > 2000 && kinds.get('block') > 4000, 'streets with blocks between them');
const piece = (name, wide, long, tall) => ({ type: { name }, name, model: name, shape: null, grows: false, scale: 1, wide, long, tall }),
  cityParts = { kinds: [piece('B_TOWER', 40, 40, 150), piece('A_TOWER', 60, 60, 120)], wall: piece('Low_Wall', 130, 130, 28), onWalls: [piece('Mast', 4, 4, 30), piece('Statue', 8, 8, 40)], isFree: () => true },
  cityPlaces = new CityTowers(cityLand, cityParts).all(),
  towers = cityPlaces.filter(({ name }) => /TOWER/.test(name)),
  nearTowers = towers.filter(({ isFar }) => !isFar);
assert(nearTowers.length > 1000 && towers.length > nearTowers.length, 'towers, and more of them only seen');
assert(nearTowers.filter(({ x, y }) => city.kindAt(x, y) === 'block').length > nearTowers.length * 0.97, 'in the blocks, but for one on a square');
for (const { x, y } of towers.filter(({ isFar }) => isFar)) assert(Math.max(Math.abs(x), Math.abs(y)) >= city.solidReach, 'nobody meets those far out');
assert(cityPlaces.some(({ name }) => name === 'Low_Wall') && cityPlaces.some(({ name, z }) => name === 'Mast' && z > 20) && cityPlaces.some(({ name }) => name === 'Statue'));
assert.deepEqual(new CityTowers(landOf(cityHeights, cityNumbers), cityParts).all().map(({ x, y, scale }) => [x, y, scale]), cityPlaces.map(({ x, y, scale }) => [x, y, scale]), 'the same city on every page');
const painted = new Set(cityLand.far.layers);
assert(painted.has(1) && cityLand.map.terrain.layers.length === 2, 'the ground of blocks has a layer of its own');
const square = findPlace(cityLand, { around: { x: 0, y: 0 }, within: 1500, room: 60 }, () => (seedOfPlace = (seedOfPlace * 16807) % 2147483647) / 2147483647);
assert.equal(city.kindAt(square.x, square.y), 'street', 'a building stands in a street or on a square');

// ---- places ----
const rough = landOf((x, y) => (x < 0 ? 150 * Math.sin(x / 60) * Math.sin(y / 60) : 0));
let turn = 0;
const chance = () => (turn = (turn * 16807 + 11) % 2147483647) / 2147483647;
for (let count = 0; count < 8; count++) assert(findPlace(rough, { around: { x: 0, y: 0 }, within: 600, room: 100 }, chance).x > 50, 'where the ground is level');
const apart = findPlace(flat, { around: { x: 0, y: 0 }, within: 800, room: 50, apart: 700, from: [{ x: 0, y: 0 }] }, chance);
assert(Math.hypot(apart.x, apart.y) > 600, 'away from the others');

// ---- how large ----
const size = { Length: 40, Width: 20, Height: 30, Reach: 25, Whole: 50 };
assert.equal(timesFor(size, { wide: 100 }), 2.5);
assert.equal(timesFor(size, { wide: 1000 }), 4, 'no more than four times');
assert.equal(timesFor(size, { wide: 10 }), 1, 'never smaller');
assert.equal(timesFor(size, { wide: 100, reach: 75 }), 1.5, 'its shield has to go over it');

// ---- guns ----
const launched = [];
const range = {
  ground: flat, time: 0, units: [], audible: () => true, hearWeapon: () => (range.heard = (range.heard || 0) + 1),
  launch: (shot, from, target, part, x, y, z, damageType, spread, options) => launched.push({ x, y, z, at: { ...target }, ...options })
};
const plainType = db.type;
db.type = name => (name === 'BOLT' ? { num: () => 40, str: () => '' } : plainType.call(db, name));
const gunUnit = { x: 0, y: 0, z: 0, heading: 0.5, scale: 1, player: { team: 'A' }, turrets: [{ hp: null }], type: { str: () => '' } },
  target = { x: 900, y: 300, z: 350, heading: 2, pitch: 0, speed: 200, isFighter: true, player: { id: 1, team: 'B' } };
const makeGun = () => {
  const gun = new GroundGun({ reach: 1500, shot: 'BOLT', sway: 0 });
  gun.parts = { yaw: 0, pitch: 0, turret: { x: 0, y: 0 }, pivot: { x: 0, y: 0, z: 12 }, tips: [{ x: 14, y: 2, z: 0 }, { x: 14, y: -2, z: 0 }] };
  gun.middle = { x: 14, y: 0, z: 0 };
  return gun;
};
const gun = makeGun();
range.units.push(gunUnit, target);
const fly = seconds => {
  for (let step = 0; step < seconds / STEP; step++) {
    range.time += STEP;
    target.x += Math.cos(target.heading) * target.speed * STEP;
    target.y += Math.sin(target.heading) * target.speed * STEP;
    gun.step(range, gunUnit, STEP, true);
  }
};
fly(3);
assert.equal(gun.target, target);
assert(launched.length >= 6 && range.heard < launched.length, 'bursts, each heard once');
const { x, y, z, at, aimed } = launched.at(-1),
  away = Math.hypot(at.x - x, at.y - y, at.z - z),
  flight = away / 1400,
  meets = { x: x + aimed.x * away, y: y + aimed.y * away, z: z + aimed.z * away };
assert(Math.hypot(meets.x - at.x - Math.cos(2) * 200 * flight, meets.y - at.y - Math.sin(2) * 200 * flight, meets.z - at.z) < 60, 'shots go where the craft will be');
near(Math.hypot(aimed.x, aimed.y, aimed.z), 1, 1e-6, 'a way');
near(launched[0].pace, 1400 / (40 * 30), 0.01, 'at the pace asked for');
assert.equal(gunUnit.turrets[0].hp, gun.held, 'the drawn turret follows');
const shotsBefore = launched.length;
target.invulnerable = true;
fly(3);
assert.equal(launched.length, shotsBefore, 'it does not shoot at what cannot be hurt');
target.player.team = 'A';
fly(1);
assert.equal(gun.target, null, 'nor follows friends');

// ---- bombers of a strike first ----
{
  const craftAt = (x, more) => ({
      x,
      y: 0,
      z: 300,
      heading: 0,
      pitch: 0,
      speed: 0,
      isFighter: true,
      player: { id: 1, team: 'B' },
      ...more
    }),
    near = craftAt(500),
    bomber = craftAt(1100, { strike: { left: 1 } }),
    chosen = (strike, units) => {
      const own = makeGun();
      own.options.strike = strike;
      own.time = 10;
      own.choose({ ground: flat, units }, gunUnit);
      return own.target;
    };
  assert.equal(chosen(1, [near, bomber]), near, 'the nearest, as ever');
  assert.equal(chosen(0.4, [near, bomber]), bomber);
  assert.equal(chosen(0.4, [craftAt(300), bomber]).x, 300, 'but not before one so much nearer');
  assert.equal(chosen(0, [near, { ...bomber, x: 5000 }]), near, 'nor out of reach');
  assert.equal(chosen(0.4, [near, { ...bomber, strike: { left: 0 } }]), near, 'nor one that has done its part');
}

// ---- the same on another page ----
const here = { ground: landOf(rolling), units: [], players: [{ id: 3 }] },
  there = { ground: landOf(rolling), units: [], players: [{ id: 3 }] },
  site = siteOf(here);
assert.equal(siteOf(here), site);
site.act('level', 300, 200, 120, null);
site.act('level', 700, 200, 100, 40);
site.act('raise', 9, 300, 200, 210, 3);
site.act('fight', { seed: 4, sides: ['ONE', 'TWO'], fights: 2, wrecks: 1, walkers: 0, places: [] });
const twin = new BuildingSite(there, { isHost: false });
for (const act of JSON.parse(JSON.stringify(site.acts))) twin.act(...act);
for (let count = 0; count < 500; count++) {
  const [x, y] = [(count * 37) % 1200, (count * 91) % 900];
  assert.equal(there.ground.heightAt(x, y), here.ground.heightAt(x, y));
}
near(here.ground.heightAt(700, 200), 40, 0.5, 'level at the height asked for');
assert.deepEqual(there.ground.fight, here.ground.fight);
assert(there.ground.domes[0].isUp && there.ground.domes[0].owner === there.players[0]);
assert(there.ground.hit(300, 200, 900, 300, 200, there.ground.heightAt(300, 200) + 20) >= 0, 'the dome stops what comes down');
site.act('weaken', 9, 0);
twin.act(...site.acts.at(-1));
assert(there.ground.domes[0].strength === 0 && there.ground.domes[0].isUp, 'it flickers, but holds');
site.act('lower', 9);
twin.act(...site.acts.at(-1));
assert.equal(there.ground.hit(300, 200, 900, 300, 200, there.ground.heightAt(300, 200) + 20), -1, 'and is gone');
site.apply(['constructor']);

// the host tells what is new, and a page that joins late everything; hearing it twice changes nothing
const { SpaceNet } = await import('../public/js/game/spacenet.js');
const late = { ground: landOf(rolling), units: [], players: [{ id: 3 }] },
  follower = Object.assign(Object.create(SpaceNet.prototype), { world: late, game: {}, mirror: { byW: new Map() } }),
  hosting = Object.assign(Object.create(SpaceNet.prototype), { world: here, peers: new Set([1]), groundSent: 0, groundAims: '', session: { send: (peer, message) => message.k === 'ss-ground' && follower.hearGround(JSON.parse(JSON.stringify(message))) } });
hosting.sendGround([1], 0);
hosting.shareGround();
site.act('raise', 10, -300, 200, 210, 3);
hosting.shareGround();
hosting.shareGround();
assert.deepEqual(late.ground.site.acts, JSON.parse(JSON.stringify(site.acts)));
assert.deepEqual(late.ground.domes.map(dome => dome.isUp), [false, true]);

// ---- without a ground ----
const scripts = { world: { ground: null }, game: {}, at: value => value, absent: () => () => undefined },
  Ground = groundObject(scripts);
assert.equal(Ground.Is_On(), false);
for (const name of Object.keys(Ground).filter(name => /^[A-Z]/.test(name) && name !== 'Is_On')) assert.equal(Ground[name](), undefined, `${name} does nothing`);
const Over = groundObject({ ...scripts, world: here });
assert.equal(Over.Is_On(), true);
near(Over.Get_Height({ x: 700, y: 200 }), 40, 0.5, 'its height for a script');
assert.throws(() => Over.Set_Guns({ __entity: {} }), /building it placed/);

console.log('flight ground ok');
