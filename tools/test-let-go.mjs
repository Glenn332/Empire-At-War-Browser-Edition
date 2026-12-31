// The ending of a battle in which nobody flies any more: a scene that takes the craft out of the players' hands
// (Let_Go), the shot of the craft they flew, craft that leave one after another, and what a page that only draws the
// battle gets to know about a ship that leaves.
import assert from 'node:assert/strict';
import { readBattleEffects } from '../public/js/game/battleeffects.js';
import { departureFlags, departureOf, GONE_FLAG, hasLeapt, LEAVING_FLAG, secondsToLeap, takeDeparture } from '../public/js/game/departure.js';
import { CraftBuyer } from '../public/js/game/craftoffers.js';
import { CraftDesk } from '../public/js/game/craftsales.js';
import { sceneOf } from '../public/js/game/controlscreens.js';
import { FlightScenes } from '../public/js/game/flightscene.js';
import { besidePilot, flyIn, flyStep } from '../public/js/game/groundarrival.js';
import { burnOf, isLeaving } from '../public/js/game/jumpinghull.js';
import { releaseAt, releaseFrom } from '../public/js/game/releaseshot.js';
import { shotOf } from '../public/js/game/sceneshots.js';
import { flyCourse, jumpOut, takeAway } from '../public/js/game/shipcourse.js';
import { SpaceNet } from '../public/js/game/spacenet.js';
import { SpaceRecorder } from '../public/js/game/spacerecord.js';
import { SpaceShooter } from '../public/js/game/spaceshooter.js';
import { parseXML } from '../public/js/xml.js';

const STEP = 1 / 30;
const near = (value, wanted, slack, what) => assert(Math.abs(value - wanted) <= slack, `${what}: ${value} for ${wanted}`);
const craft = (id, more) => ({ id, x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, speed: 100, maxSpeed: 100, accel: 10, deceleration: 10, isFighter: true, hitRadius: 10, scriptCourse: null, departs: null, player: { id: 0, team: 'ours' }, syncObj() {}, ...more });
const battle = units => ({ time: 0, units, squads: [], players: [], teams: [], projectiles: [], min: { x: -9e4, y: -9e4 }, max: { x: 9e4, y: 9e4 }, recountPop() {}, removeUnit(unit) { unit.dead = true; } });

// ---- craft that leave one after another, after as long as the script says ----
const wing = [craft(1), craft(2), craft(3)],
  sky = battle(wing),
  leapt = [];
wing.forEach((one, index) => jumpOut(one, { time: 3.5, wait: index * 0.5 }));
for (let time = 0; time < 7; time += STEP) for (const one of wing) {
  if (one.dead) continue;
  flyCourse(sky, one, STEP);
  if (one.scriptCourse.gone && !leapt[one.id]) leapt[one.id] = time;
}
near(leapt[1], 3.5, 0.1, 'the first');
near(leapt[3], 4.5, 0.1, 'the third');
assert(wing.every(one => one.dead));
const usual = craft(4);
jumpOut(usual);
assert.equal(usual.scriptCourse.spool, 1.2, 'as always without the options');

const squad = { fighters: [craft(5), craft(6)] };
for (const one of squad.fighters) one.squad = squad;
for (const one of [...squad.fighters]) takeAway(sky, one);
assert(squad.dead);

// ---- in Lua ----
const { fleetObject } = await import('../public/js/game/fleetscript.js');
const { db } = await import('../public/js/gamedata.js');
const { SpaceDirector } = await import('../public/js/game/spacefleet.js');
db.type = name => ({ name });
const group = (...pilots) => ({ isSquad: true, fighters: pilots.map((flownBy, index) => craft(20 + index, { pilot: flownBy })) }),
  handle = entity => ({ __entity: entity });
const field = battle([]);
field.spawn = () => {
  const squadron = group(null, null);
  field.units.push(...squadron.fighters);
  return squadron;
};
const fleet = fleetObject({ world: field, wrap: handle, absent: () => () => undefined, at: () => ({ x: 0, y: 0 }), game: { spaceShooter: { director: Object.create(SpaceDirector.prototype) } } });
assert.deepEqual([group(null, null), group({}, null), group(null, { isRemote: true, peer: 3 })].map(squadron => fleet.Get_Person(handle(squadron))), [undefined, 0, 3]);
const pair = group(null, null, {});
fleet.Jump_Out(handle(pair), { Time: 3, Apart: 0.12 });
assert.deepEqual(pair.fighters.map(one => one.scriptCourse && [one.scriptCourse.spool, one.scriptCourse.wait]), [[3, 0], [3, 0.12], null], 'one a person flies stays');
const inJump = group(null, null);
inJump.fighters[0].hyper = { shown: true };
fleet.Jump_Out(handle(inJump), { Time: 2 });
assert(
  inJump.fighters.every(one => one.scriptCourse?.spool === 2),
  'one still in its jump leaves after it'
);
const landing = group(null, null);
for (const one of landing.fighters) {
  one.world = { ground: {} };
  one.hyper = { f: 20, shown: true, speed: 90 };
}
fleet.Jump_Out(handle(landing));
const [ways] = landing.fighters.map(one => one.hyper);
assert(
  landing.fighters.every(one => one.hyper.isLeaving),
  'over the ground it turns its way in into the way out'
);
fleet.Jump_Out(handle(landing));
assert(landing.fighters[0].hyper === ways, 'once is enough');

// ---- wingmen sent home while they arrive over land with the craft a person flies ----
for (const person of [{}, { isRemote: true, peer: 3 }]) {
  const squadron = group(person, null, null),
    [mine, ...others] = squadron.fighters,
    land = battle(squadron.fighters.slice()),
    drawn = new SpaceRecorder(land);
  land.ground = { halfX: 1500, halfY: 1500, clearHeightAt: () => 40, hit: () => -1 };
  for (const one of squadron.fighters) Object.assign(one, { squad: squadron, world: land });
  flyIn(land, squadron);
  besidePilot(squadron);
  const step = () => {
    const from = mine.x;
    for (const one of land.units.filter(unit => !unit.dead)) {
      if (one.hyper) flyStep(land, one, STEP);
      else one.x += one.speed * STEP;
    }
    assert(mine.x > from, 'it flies on all the while');
  };
  for (let time = 0; time < 1; time += STEP) step();
  assert(mine.hyper && others.every(one => one.hyper), 'all are on their way in');
  fleet.Jump_Out(handle(squadron));
  assert(others.every(one => one.hyper.isLeaving) && !mine.hyper.isLeaving);
  const height = mine.z;
  for (let time = 0; time < 40; time += STEP) step();
  assert(
    others.every(one => one.dead),
    'the others are gone'
  );
  assert(!mine.dead && !mine.hyper && !squadron.dead && mine.z === height, 'the one a person flies arrives and stays');
  assert.deepEqual(squadron.fighters, [mine]);
  drawn.write();
  assert.equal(drawn.units[1] & (LEAVING_FLAG | GONE_FLAG), 0, 'other pages keep it as well');
}
const coming = group(null, null);
coming.fighters[0].hyper = { shown: true };
coming.fighters[1].hyper = { shown: false };
fleet.Call_Off(handle(coming));
assert.deepEqual(coming.fighters.map(one => !!one.dead), [false, true], 'only what nobody has seen yet');
const high = fleet.Bring_In('Dart', { __player: craft(0).player }, {}, { Height: 150, Height_Spread: 20, Jump: false }).__entity;
assert(high.flightHeight === 150 && high.fighters.every(one => Math.abs(one.z - 150) <= 20));

// ---- what a page that only draws the battle is told ----
const going = craft(7),
  far = battle([going]),
  recorder = new SpaceRecorder(far),
  seen = craft(7);
const tell = () => {
  recorder.write();
  takeDeparture(seen, recorder.units[1], recorder.units[12]);
};
tell();
assert.equal(departureOf(seen), null);
assert.equal(recorder.units[1] & (LEAVING_FLAG | GONE_FLAG), 0);
jumpOut(going, { time: 2 });
tell();
near(seen.departs.spool, 2, 0.01, 'how long it takes');
for (let time = 0; time < 1; time += STEP) flyCourse(far, going, STEP);
tell();
near(secondsToLeap(seen.departs), 1, 0.05, 'the seconds left');
assert.equal(isLeaving(seen), false);
for (let time = 0; time < 1.1; time += STEP) flyCourse(far, going, STEP);
tell();
assert(hasLeapt(seen) && isLeaving(seen) && departureFlags(going) === (LEAVING_FLAG | GONE_FLAG), 'also for craft');

// ---- the engines before it ----
const streaks = text => readBattleEffects(parseXML(`<Battle_Effects><Hyperspace_Streaks ${text} /></Battle_Effects>`).child('Battle_Effects')).Hyperspace_Streaks.burnUp;
assert.deepEqual([streaks(''), streaks('Burn_Up="3"'), streaks('Burn_Up="whole"')], [1.5, 3, 'Whole']);
assert.deepEqual([burnOf({ leaving: 3, spool: 5 }, 1.5), burnOf({ leaving: 4.25, spool: 5 }, 1.5), burnOf({ leaving: 5, spool: 5 }, 'Whole')], [0, 0.5, 1]);
near(burnOf({ leaving: 2.5, spool: 5 }, 'Whole'), 0.35, 0.01, 'little at first');

// ---- the shot of the craft that was flown ----
const flown = craft(8, { x: 100, z: 10 }),
  release = releaseFrom(flown, { eye: [40, 0, 25], look: [1, 0, 0], velocity: [100, 0, 0], lens: 70, isInside: false });
assert.deepEqual(releaseAt(release, 0, 0).eye, [40, 0, 25], 'where the camera was');
flown.x = 300;
flown.y = 900;
let camera;
for (let time = 0; time < 2.2; time += STEP) camera = releaseAt(release, time, STEP);
assert(camera.eye[0] > 100 && camera.eye[0] < 40 + 100 * 2.2 && camera.eye[2] > 30 && camera.lens === 70);
const turned = Math.atan2(camera.look[1] - camera.eye[1], camera.look[0] - camera.eye[0]);
assert(turned > 0.2 && turned <= 0.41, `it turns after the craft, but not far (${turned})`);
assert(releaseFrom(flown, { eye: [0, 0, 0], look: [1, 0, 0], velocity: [0, 0, 0], lens: 70, isInside: true }).eye[0] < flown.x - 24, 'from behind it for a pilot in the cockpit');

// ---- a scene that lets go ----
assert.equal(sceneOf({ title: 'End', letsGo: true }).letsGo, true);
assert.equal(shotOf({ craft: 'Flown' }).craft, 'Flown');
globalThis.document = { body: { classList: { add() {}, remove() {} } } };
let clock = 1000;
performance.now = () => clock;
const shots = [{ craft: 'Flown', length: 2.2 }, { units: [9], length: 4.8 }].map(shotOf);
const ship = craft(9, { isFighter: false, hitA: 300, hitB: 80, hitC: 60 });
const shooterWith = state => ({
  state, me: null, screens: { views: {} }, setNear() {}, deploy: { classList: { add() {} } }, r: { width: 1600, height: 900 }, world: battle([ship, flown]),
  game: { human: flown.player, world: battle([ship, flown]) }
});
for (const [released, wanted] of [[release, 2.2], [null, 7]]) {
  const scenes = new FlightScenes(shooterWith('deploy'));
  scenes.showAfter(released, sceneOf({ title: 'End', length: 18, shots, isWon: true, letsGo: true }));
  scenes.stepShots();
  scenes.stepShots();
  near(scenes.shot.until - clock / 1000, wanted, 0.01, 'a first shot of the craft, or its time for the next one');
  assert.equal(scenes.craft('Mine'), released ? flown : scenes.craft('Own'));
  assert.equal(!!scenes.shot.plan?.release, !!released);
}

// ---- who lets go ----
const order = [],
  buyer = { letGo: () => order.push('arriving') };
const pilot = {
  state: 'fly', me: flown, vel: { toArray: () => [1, 0, 0] }, cockpit: null, offers: { buyer }, r: { camera: { fov: 60, position: { toArray: () => [0, 0, 0] }, getWorldDirection: () => ({ toArray: () => [1, 0, 0] }) } },
  leave: () => order.push('left'), leaveGun: () => order.push('gun')
};
assert.equal(SpaceShooter.prototype.letGo.call(pilot).unit, flown);
assert.equal(SpaceShooter.prototype.letGo.call({ ...pilot, state: 'gun' }), null);
assert.equal(SpaceShooter.prototype.letGo.call({ ...pilot, state: 'deploy', me: null }), null);
assert.deepEqual(order, ['arriving', 'left', 'arriving', 'gun', 'arriving'], 'nobody dies of it');

const arriving = { pilot: {}, fighters: [] },
  bought = new CraftBuyer({}, {});
bought.arriving = arriving;
bought.letGo();
assert(bought.arriving === null && arriving.pilot === null);
const desk = new CraftDesk({}, {});
desk.ride = 4;
desk.letGo();
assert.equal(desk.ride, null);

// on the host: only the players who see it
const freed = [],
  teams = ['ours', 'theirs'].map((team, id) => ({ id, team }));
const host = { world: { players: teams }, peers: new Set([1, 2]), playerOf: peer => teams[peer - 1], sales: { letGo() {} }, free: peer => freed.push(peer) };
SpaceNet.prototype.letGo.call(host, 1);
assert.deepEqual(freed, [2]);
SpaceNet.prototype.letGo.call(host, null);
assert.deepEqual(freed, [2, 1, 2]);
console.log('letting go ok');
process.exit(0);
