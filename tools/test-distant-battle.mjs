// The battle in the distance (distantbattle.js, distantships.js) and the voices of a mode (pilotvoices.js): the same battle
// on every page, nothing on the map or in a planet, pictures that fit their sheet, and lines from recordings that exist.
import assert from 'node:assert/strict';
import { ControlScreens, distantOf } from '../public/js/game/controlscreens.js';
import { DistantLights, DistantView, planDistantBattle } from '../public/js/game/distantbattle.js';
import { DistantModels } from '../public/js/game/distantmodels.js';
import { VOLLEYS, drawVolleys } from '../public/js/game/distantvolleys.js';
import { cutOut, packPictures } from '../public/js/game/distantships.js';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { PilotVoices } from '../public/js/game/pilotvoices.js';
import { db } from '../public/js/gamedata.js';
import { Group } from 'three';

// ---- the plan ----
const bounds = { min: { x: -9000, y: -9000 }, max: { x: 9000, y: 9000 } },
  sides = [0, 1].map(() => [300, 700, 1500].map(length => ({ length, often: 1 }))),
  planet = { x: 0, y: 0, z: -15000, r: 8000 },
  make = seed => planDistantBattle({ seed, bounds, solids: [planet], sides });
const plan = make(5);
assert.deepEqual(make(5), plan);
assert.notDeepEqual(make(6).ships[0], plan.ships[0]);
assert(plan.ships.length > 3000);
for (const ship of plan.ships) {
  assert(Math.max(Math.abs(ship.x), Math.abs(ship.y), Math.abs(ship.z)) > 8800, 'outside the map');
  assert(Math.hypot(ship.x - planet.x, ship.y - planet.y, ship.z - planet.z) > planet.r, 'not in the planet');
}
assert.equal(planDistantBattle({ seed: 5, bounds, solids: [], sides, ships: 0, outerShips: 0, craft: 0 }).ships.length, 0);

// a ship fires at one of the other side in its own fight
for (const [number, { first, count }] of plan.fights.entries())
  for (let index = first; index < first + count; index++) {
    const { foe, side, fight } = plan.ships[index];
    assert.equal(fight, number);
    if (foe >= 0) assert(plan.ships[foe].side !== side && foe >= first && foe < first + count);
  }
// ships of twice the length: the same battle, twice as far away
const wide = planDistantBattle({ seed: 5, bounds, solids: [], sides, spread: 2 });
for (const ship of wide.ships) assert(Math.max(Math.abs(ship.x), Math.abs(ship.y), Math.abs(ship.z)) > 9000 + 2 * 6000 - 1 || Math.abs(ship.z) > 2 * 8800 - 1);

// ---- battle lines ----
const lines = planDistantBattle({ seed: 5, bounds, solids: [planet], sides, layout: 'Lines' }),
  formed = lines.ships.filter(ship => lines.fights[ship.fight].isFormed);
assert(lines.ships.length > 2500 && formed.length > lines.ships.length / 3);
assert(formed.every(({ x, side }) => (side ? x > 6000 : x < -6000)), 'each fleet behind its own line');
assert(formed.some(ship => ship.isLongShot));
for (const ship of formed) if (ship.isLongShot) assert.notEqual(lines.ships[ship.foe].side, ship.side);

// ---- shots, explosions and models ----
const batch = () => ({ count: 0, begin() {}, end() {}, add(...values) { this.count++; assert(values.every(Number.isFinite)); } }),
  drawWith = (battle, kinds, playBlast) => {
    const batches = { glows: batch(), bolts: batch(), smoke: batch() },
      lights = new DistantLights(battle, batches, [0, 1].map(() => ({ color: [1, 0, 0], kinds })), playBlast),
      open = new DistantView();
    open.set({ x: 0, y: 0, z: 0 }, [], 90000);
    lights.look(open);
    for (let time = 100; time < 130; time += 0.05) lights.draw(time);
    return { batches, lights };
  };
for (const kinds of Object.values(VOLLEYS)) assert(drawWith(plan, kinds).batches.bolts.count > 1000);
let blasts = 0;
drawWith(plan, VOLLEYS.Lasers, () => ++blasts > 0);
assert(blasts > 5);
// a shot out of view costs nothing
const closed = new DistantView();
closed.set({ x: 0, y: 0, z: 0 }, [{ normal: { x: 0, y: 0, z: 0 }, constant: -1e6 }], 90000);
drawVolleys({ plan, looks: [0, 1].map(() => ({ color: [1, 1, 1], kinds: VOLLEYS.Lasers })), view: closed }, plan.ships.findIndex(({ foe }) => foe >= 0), plan.ships.find(({ foe }) => foe >= 0), 100);
const models = new DistantModels({ add() {}, remove() {} }, plan, { most: 2, always: 0 }),
  kind = { scale: 1 },
  pictures = plan.ships.map((_, number) => ({ number, kind })),
  near = plan.ships[0],
  eye = new DistantView();
eye.set({ x: near.x + near.length * 3, y: near.y, z: near.z }, [], 90000);
for (const time of [100, 101, 102, 103]) models.draw(time, eye, pictures, () => new Group(), (_, matrix) => matrix);
assert.equal(models.shown.size, 2);
assert(models.shown.has(pictures[0]) && models.replaces(pictures[0], 103));

// ---- everything stays in front of the far plane ----
const view = new DistantView();
view.set({ x: 0, y: 0, z: 0 }, [], 90000);
assert.equal(view.shareOf(20000, 0, 0), 1);
for (const away of [60000, 200000, 1e6]) assert(away * view.shareOf(away, 0, 0) < 90000);

// ---- the sheet ----
const boxes = Array.from({ length: 40 }, (_, index) => ({ wide: 20 + (index % 7) * 9, high: 10 + (index % 5) * 6 }));
assert(packPictures(boxes, 200, 100, 4));
boxes.forEach((one, index) => {
  assert(one.x + one.wide <= 200 && one.y + one.high <= 100 && one.band < 4);
  for (const other of boxes.slice(index + 1))
    assert(one.band !== other.band || one.x + one.wide <= other.x || other.x + other.wide <= one.x || one.y + one.high <= other.y || other.y + other.high <= one.y);
});
assert(!packPictures(boxes, 100, 50, 1));
// a pixel of the hull is the same on black and on white, one of the sky is not
const black = [90, 60, 30, 255],
  tile = pixel => new Uint8Array(Array.from({ length: 4 }, () => [...pixel]).flat()),
  out = new Uint8Array(4);
cutOut(tile(black), tile(black), out, 0, 1, 1);
assert.deepEqual([...out], [90, 60, 30, 255]);
cutOut(tile([0, 0, 0, 255]), tile([255, 255, 255, 255]), out, 0, 1, 1);
assert.deepEqual([...out], [0, 0, 0, 0]);

// ---- what a page takes from the host ----
assert.equal(distantOf(null), null);
assert.equal(distantOf({ sides: [{}] }), null);
const taken = distantOf({ seed: 7, ships: 1e9, spread: 0, sides: [{ player: 1, ships: [{ type: 'A' }], shots: 'Nonsense' }, { player: 'x', color: [1, 2] }] });
assert.equal(taken.ships, 4000);
assert.equal(taken.spread, 0.5);
assert.deepEqual(taken.sides[0], { player: 1, ships: [{ type: 'A', often: 1 }], color: null, shots: 'Lasers' });
assert.equal(taken.sides[1].player, null);
const host = new ControlScreens(),
  guest = new ControlScreens();
assert.equal(host.distant, null);
host.set('distant', taken);
guest.takeNet(JSON.parse(JSON.stringify(host.netRows())));
assert.deepEqual(guest.distant, taken);
const kept = guest.distant;
guest.takeNet(JSON.parse(JSON.stringify(host.netRows())));
assert.equal(guest.distant, kept, 'the page does not build the same battle again');

// ---- voices ----
const [mode, plain] = readGameModes(`<Game_Modes>
  <Game_Mode Name="A"><Direct_Control>Yes</Direct_Control><Voices>
    <Officers Names="RHD EHD" Lines="My_Line" /><Speaker Craft="COPY" As="Original" />
    <Voice When="News" Officer="RHD" Lines="R2_Hint" />
    <Voice When="News" Not="R2" Lines="Hint_Tag *_News" />
    <Voice When="Lost" Lines="SFXEvent_Unit_Lost Missing" />
    <Voice When="Kill" Lines="Tick" Volume="50" Every="100" />
  </Voices></Game_Mode>
  <Game_Mode Name="B"><Direct_Control>Yes</Direct_Control></Game_Mode>
</Game_Modes>`);
assert.equal(plain.voices, null);
for (const name of ['R2_HINT', 'EHD_NEWS', 'RHD_ANY', 'LOST_SOUND', 'TICK']) db.sfx.set(name, { list: () => ['a.wav'] });
const typeOf = (name, tags) => ({ name, str: tag => tags[tag] || '' }),
  played = [],
  audio = { boostNext: 1, play: name => played.push([name, audio.boostNext]) },
  shooter = {
    me: { type: typeOf('Copy', {}) },
    sq: null,
    game: { human: { faction: typeOf('Empire', { Hint_Tag: 'R2_Hint' }) }, modeDisplay: { values: new Map([['Officer', 'EHD']]) }, audio }
  },
  voices = new PilotVoices(shooter, mode.voices),
  known = db.type;
db.type = name => (name === 'Original' ? typeOf('Original', { SFXEvent_Unit_Lost: 'Lost_Sound' }) : known.call(db, name));
for (const occasion of ['News', 'Lost', 'Kill', 'Kill', 'Unknown']) voices.say(occasion);
assert.deepEqual(played, [['EHD_News', 1], ['Lost_Sound', 1], ['Tick', 0.5]]);
shooter.game.human.faction = typeOf('Rebel', { My_Line: 'RHD_Any' });
assert.equal(voices.officer, 'RHD');
voices.say('News');
assert.equal(played.at(-1)[0], 'R2_Hint');
console.log('Distant battle and voices: all checks passed');
