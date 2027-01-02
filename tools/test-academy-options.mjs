// What a mode of a mod can use to teach a pilot: the Lua object Pilot, the controls it watches and locks, single computer
// pilots of a level of their own, a squadron of fewer craft, notes of a deploy screen, and a script that hears of a quit.
// Without a script that asks everything is as before.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const THREE_FILE = new URL('../public/vendor/three/build/three.module.js', import.meta.url).href;
registerHooks({ resolve: (name, context, next) => (name === 'three' ? { url: THREE_FILE, shortCircuit: true } : next(name, context)) });
const store = new Map();
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: key => store.delete(key) };

const { AIM, codeOf, PilotWatch } = await import('../public/js/game/pilotwatch.js');
const { pilotObject } = await import('../public/js/game/pilotscript.js');
const { isOfferedHero } = await import('../public/js/game/craftoffers.js');
const { bookOf, loadNote, saveNote } = await import('../public/js/game/pagenotes.js');
const { ControlRules } = await import('../public/js/game/controlrules.js');
const { CombatPilots } = await import('../public/js/game/combatpilots.js');
const { clearMap } = await import('../public/js/game/fleetscript.js');
const { flyBack } = await import('../public/js/game/flightreturn.js');
const { setLeastHull } = await import('../public/js/game/shipdefense.js');
const { aiUseAbilities } = await import('../public/js/game/abilities.js');
const { World } = await import('../public/js/game/sim.js');
const { seedSim, simRandom } = await import('../public/js/game/simrandom.js');

const near = (value, wanted, what) => assert(Math.abs(value - wanted) < 1e-6, `${what}: ${value} for ${wanted}`);

// ---- the controls ----
const makeShooter = () => ({
  keys: new Set(),
  mouse: { dx: 0, dy: 0 },
  stick: { x: 0, y: 0 },
  pad: { lx: 0, ly: 0, rx: 0, ry: 0 },
  ctl: { fire: false, second: false, fire2: false, boost: false, drift: false, roll: 0 },
  av: { x: 0, y: 0, p: 0, r: 0 },
  game: { speed: 1 },
  world: { units: [] },
  guns: [{ range: 1000, speed: 1000 }],
  me: { x: 0, y: 0, z: 0, heading: 0, pitch: 0, player: { id: 0, team: 1 } },
  ammo: 6,
  alternate: { wait: 0 },
  levelling: false,
  boosting: false
});
const shooter = makeShooter(),
  watch = new PilotWatch(shooter);

assert.equal(watch.takes('KeyW'), true);
assert.equal(watch.usesOf(codeOf('Throttle_Up')), 1);
watch.lock(['Boost', 'Fire', 'Second_Weapon', AIM, 'Change_Craft', 'Throttle_Up', 'Roll_Left']);
assert.equal(watch.takes('ShiftRight'), false, 'either Shift is the same control');
assert.equal(watch.takes('NumpadEnter'), false);
assert.equal(watch.usesOf('ShiftLeft'), 0, 'a locked control is not used');

const hands = () => {
  shooter.keys = new Set(['KeyW', 'KeyS', 'ShiftRight', 'Fire']);
  Object.assign(shooter.mouse, { dx: 5, dy: 5 });
  Object.assign(shooter.pad, { lx: -1, ly: -1, rx: 1, ry: 1 });
  Object.assign(shooter.ctl, { fire: true, second: true, fire2: true, boost: true });
};
hands();
watch.hold();
assert.deepEqual([...shooter.keys], ['KeyS']);
assert.deepEqual([shooter.mouse.dx, shooter.pad.rx, shooter.pad.lx, shooter.pad.ly], [0, 0, 0, 0]);
watch.look(0.1, false);
assert.deepEqual([shooter.ctl.fire, shooter.ctl.second, shooter.ctl.fire2, shooter.ctl.boost], [false, false, false, false]);
watch.unlock(['Boost', 'Fire', 'Second_Weapon', AIM, 'Change_Craft', 'Throttle_Up', 'Roll_Left']);
hands();
watch.hold();
watch.look(0.1, false);
assert.equal(shooter.keys.size, 4);
assert(shooter.mouse.dx === 5 && shooter.pad.ly === -1 && shooter.ctl.fire && shooter.ctl.second);

// ---- what the pilot did ----
const flown = makeShooter(),
  seen = new PilotWatch(flown);
flown.av.y = 0.5;
flown.av.p = -0.25;
flown.ctl.roll = 1;
flown.boosting = true;
seen.look(1, false);
near(seen.turned.Right, 0.5, 'turned right');
near(seen.turned.Down, 0.25, 'turned down');
near(seen.turned.Left + seen.turned.Up, 0, 'not the other way');
near(seen.rolled.Right, 1, 'rolled');
near(seen.boosted, 1, 'boosted');
seen.look(1, true);
seen.look(1, true);
assert.equal(seen.pauses, 1, 'one pause, however long');
near(seen.boosted, 1, 'nothing counts while paused');
flown.ammo = 4;
flown.alternate.wait = 5;
seen.look(0.1, false);
assert.equal(seen.weaponsFired, 2);
assert.equal(seen.strongShots, 1);
flown.ammo = 6;
flown.alternate.wait = 4;
seen.look(0.1, false);
assert.equal(seen.weaponsFired, 2, 'rearming fires nothing');
assert.equal(seen.strongShots, 1);
const enemy = { isFighter: true, x: 500, y: 0, z: 0, heading: Math.PI / 2, pitch: 0, speed: 100, player: { id: 1, team: 2 } };
flown.world.units = [enemy];
assert.equal(seen.isOnTarget(), false, 'the nose is on the craft, not ahead of it');
enemy.y = -50;
assert.equal(seen.isOnTarget(), true, 'shots would meet it');
enemy.player.team = 1;
assert.equal(seen.isOnTarget(), false, 'a friend');

// ---- the wingmen ----
const rest = {},
  mate = { fighters: [{}] },
  lead = { ...makeShooter(), sq: { fighters: [rest] }, director: { playerFlight: () => ({ members: [mate] }) } },
  pilot = pilotObject({ world: lead.world, game: { spaceShooter: lead }, absent: () => undefined });
lead.sq.fighters.push(lead.me);
pilot.Hold_Wing_Fire(true);
assert(rest.holdFire && mate.fighters[0].holdFire && !lead.me.holdFire, 'the wingmen hold their fire, not the pilot');
pilot.Hold_Wing_Fire(false);
assert(!rest.holdFire && !mate.fighters[0].holdFire);

// ---- a craft offered as a hero ----
const slave = {},
  offers = [{ type: slave, section: 'HERO' }, { type: rest, section: 'FIGHTER' }];
assert.equal(isOfferedHero(offers, slave), true);
assert.equal(isOfferedHero(offers, rest), false);
assert.equal(isOfferedHero(undefined, slave), false, 'nothing is offered in other battles');

// ---- notes of a deploy screen ----
assert.equal(loadNote('One', 'Done'), undefined);
assert.equal(saveNote('One', 'Done', 1), true);
assert.equal(loadNote('One', 'Done'), 1);
assert.equal(loadNote('Two', 'Done'), undefined, 'each script has its own');
saveNote('One', '__proto__', 'x');
assert.equal(loadNote('One', '__proto__'), 'x');
assert.equal(loadNote('__proto__', 'Done'), undefined);
saveNote('One', 'Done');
assert.equal(loadNote('One', 'Done'), undefined);
for (let index = 0; index < 80; index++) saveNote('Three', 'Note' + index, 1);
assert.equal(saveNote('Three', 'One more', 1), false, 'there is an end to it');
// a book two screens of a mode share
const book = bookOf({ sharedNotes: 'Pilot' }, 'ONE');
assert.deepEqual([book, bookOf({ sharedNotes: 'Pilot' }, 'TWO'), bookOf({}, 'ONE'), bookOf(undefined, 'ONE')], [book, book, 'ONE', 'ONE']);
for (let index = 0; index < 600; index++) saveNote(book, 'Note' + index, index);
assert.deepEqual(
  [loadNote(book, 'Note599'), saveNote(book, 'One more', 1), saveNote(book, 'Note3', 'new'), loadNote('ONE', 'Note3')],
  [599, false, true, undefined]
);
// long texts, for statistics
const long = 'x'.repeat(100000),
  record = bookOf({ sharedNotes: 'Record' }, 'ONE');
assert.deepEqual(
  [saveNote(record, 'All', long), loadNote(record, 'All') === long, saveNote(record, 'All', long + 'x')],
  [true, true, false]
);
assert.equal(loadNote(record, 'All'), long, 'a text that is too long leaves the one before');
for (const name of ['Second', 'Third']) assert.equal(saveNote(record, name, long), true);
assert.equal(saveNote(record, 'Fourth', long), false, 'the book is full');
saveNote('One', 'Text', long);
assert.equal(loadNote('One', 'Text').length, 200, 'only in a book that is shared');
store.set('swr-page-notes', 'broken');
assert.equal(loadNote('One', 'Done'), undefined);

// ---- one computer pilot ----
const rules = new ControlRules(),
  EASY = { Id: 'EASY', Turn: 1 },
  HARD = { Id: 'HARD', Turn: 2 },
  pilots = Object.create(CombatPilots.prototype);
Object.assign(pilots, { levels: new Map([['EASY', EASY], ['HARD', HARD]]), world: { controlRules: rules, time: 0 }, order: {} });
const squadron = { player: { id: 3 } },
  craft = { id: 2, x: 600, y: 0, player: squadron.player, squad: squadron, fstate: {} };
assert.equal(pilots.levelOf(craft), undefined);
rules.setPilots(3, 'easy');
assert.equal(pilots.levelOf(craft), EASY);
assert.equal(pilots.asChosen({ craft }, null), null, 'others fly as before');
rules.setPilot(squadron, { level: 'HARD', passive: true, around: { x: 0, y: 0 }, radius: 500, speed: 0.5 });
assert.equal(pilots.levelOf(craft), HARD);
const order = pilots.asChosen({ craft, top: 200, level: HARD }, null);
near(Math.hypot(order.x, order.y), 500, 'it circles its place');
near(order.v, 100, 'at its own pace');
assert.equal(order.fire, null);
rules.setPilot(squadron, null);
assert.equal(pilots.levelOf(craft), EASY);

// ---- an empty field ----
const cleared = keep => {
  const gone = [],
    unit = tag => ({ tag, type: { bool: name => name === tag } });
  clearMap({ units: [unit(''), unit('Is_Asteroid_Field'), unit('Is_Nebula')], removeUnit: each => gone.push(each.tag), squads: [], teams: [], recountPop() {} }, keep);
  return gone.length;
};
assert(cleared(true) < cleared(false), 'nebulas and asteroids go only when asked');
assert.equal(cleared(false), 3);

// ---- put back after leaving the battle, the wingmen by the same way ----
const flier = { x: 9000, y: 100, z: 50, heading: 0, pitch: 1, roll: 1 },
  second = { x: 8900, y: 150, z: 40, heading: 0 },
  hired = { x: 9100, y: 50, z: 60, heading: 0 },
  lost = { x: 1, y: 2, z: 3, dead: true },
  turned = [];
flyBack({ me: flier, sq: { fighters: [flier, second, lost] }, director: { playerFlight: () => ({ members: [{ isSquad: true, fighters: [hired] }] }) }, faceTo: heading => turned.push(heading) }, { x: 1000, y: 0, z: 0, heading: 2 });
assert.deepEqual([flier.x, flier.y, flier.z, flier.heading, flier.pitch], [1000, 0, 0, 2, 0]);
assert.deepEqual([second.x, second.y, second.z], [900, 50, -10]);
assert.deepEqual([hired.x, hired.y, hired.z], [1100, -50, 10]);
assert.equal(lost.x, 1);
assert.deepEqual(turned, [2]);

// ---- a craft that keeps some of its hull, and its ability ----
setLeastHull(craft, { Least_Hull: 0.5 });
setLeastHull(craft, {});
assert.equal(craft.leastHull, 0.5);
let asked = 0;
const able = { ...craft, get abilities() { asked++; return [{ def: {} }]; } };
rules.setPilot(squadron, { level: 'EASY', keeps: true });
const askedOf = () => {
  asked = 0;
  aiUseAbilities({ controlRules: rules, time: 0 }, able);
  return asked;
};
const kept = askedOf();
rules.setPilot(squadron, { level: 'EASY', keeps: false });
assert(askedOf() > kept, 'it goes on to choose one only when it may');

// ---- ships that are not mended ----
const mends = (values, unit, heal) => World.prototype.mayRepair.call({ controlRules: values && { values } }, unit, heal),
  own = { range: 0, cats: [] },
  forShips = { range: 900, cats: ['CORVETTE', 'FRIGATE'] },
  forCraft = { range: 900, cats: ['FIGHTER'] };
for (const values of [null, { Ship_Repairs: 1 }]) assert(mends(values, {}, own) && mends(values, {}, forShips));
const none = { Ship_Repairs: 0 };
assert.deepEqual([mends(none, {}, own), mends(none, { isFighter: true }, own), mends(none, {}, forShips), mends(none, {}, forCraft)], [false, true, false, true]);
assert.equal(rules.values.Ship_Repairs, 1);

// ---- the same chance every time ----
seedSim(1138);
const first = [simRandom(), simRandom()];
seedSim(1138);
assert.deepEqual([simRandom(), simRandom()], first);

console.log('academy options: ok');
