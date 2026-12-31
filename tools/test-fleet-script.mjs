// The Lua object Fleet and the craft a script offers on the deploy screen: a mode that clears the map, brings its own
// ships in, says which craft fly and where they arrive, and lets the player buy a craft with points.
import assert from 'node:assert/strict';
import { serveMods } from './front-rules.mjs';

serveMods(new Map([
  ['DATA\\XML\\MODES\\DUEL.XML', '<Game_Modes><Game_Mode Name="Duel"><Lua_Script>Modes/Duel</Lua_Script><Direct_Control>Yes</Direct_Control></Game_Mode></Game_Modes>'],
  ['DATA\\SCRIPTS\\MODES\\DUEL.LUA', `
function On_Battle_Start()
  local one = Battle.Get_Players()[1]
  Fleet.Clear_Map()
  Fleet.Set_Craft(one, { "Dart" })
  Fleet.Set_Arrival(one, Create_Position(-500, 0, 0), 90, 0, 700)
  Fleet.Bring_In("Cutter", one, Create_Position(100, 50, 0), { Facing = 180, Health = 900, Shield = 300, Speed = 0.5, Turning = 0.5, Height = 40, Launches = false, Targetable = false })
  local walker = Fleet.Bring_In("Cutter", one, Create_Position(0, 0, 0), { Least_Hull = 0.2, Damage_To_Ships = 0.05, Damage_To_Craft = 0.4, Jump = false })
  Fleet.Fly(walker, Create_Position(0, 300, 0), 90, 10)
  Leaver = Fleet.Bring_In("Cutter", one, Create_Position(0, 0, 0), { Jump = false })
  Fleet.Jump_Out(Leaver)
  Roamer = Fleet.Bring_In("Cutter", one, Create_Position(0, 0, 0), { Jump = false })
  Fleet.Fly(Roamer, Create_Position(0, 300, 0), 90, 10, { Steer = true, Lean = 30, Duels = { Reach = 500, Pace = 0.5 } })
  Fleet.Duel(Roamer, walker, 5)
  Fleet.Set_Fires(Roamer, 0.7)
  Rammer = Fleet.Bring_In("Cutter", one, Create_Position(0, 0, 0), { Jump = false })
  Target = Fleet.Bring_In("Cutter", one, Create_Position(0, 0, 0), { Jump = false })
  Fleet.Ram(Rammer, Roamer, { Into = Target, Speed = 20, Push_Speed = 5 })
  Ram_State, No_State = Fleet.Get_Ram(Rammer), Fleet.Get_Ram(walker)
  Drifter = Fleet.Bring_In("Cutter", one, Create_Position(0, 0, 0), { Jump = false })
  Fleet.Cut_Power(Drifter)
  Fleet.Fall(Drifter, { Away_From = walker, Depth = 100 })
  assert(Ram_State == "Coming" and No_State == nil)
  Deploy.Set_Craft(one, { { Type = "Dart", Name = "Dart", Role = "Fighter", Price = 100, Section = "Fighter", Most = 1, Wait = 60 }, { Type = "Unknown" } })
end`]
]));
const { db } = await import('../public/js/gamedata.js');
const { ScriptHost } = await import('../public/js/game/scripts.js');
const { ModeHost } = await import('../public/js/game/modehost.js');
const { ForceRules } = await import('../public/js/game/forcerules.js');
const { ControlScreens } = await import('../public/js/game/controlscreens.js');
const { ControlRules } = await import('../public/js/game/controlrules.js');
const { SpaceDirector } = await import('../public/js/game/spacefleet.js');
const { CraftOffers } = await import('../public/js/game/craftoffers.js');
const { flyCourse, onLastHardpoint } = await import('../public/js/game/shipcourse.js');
const { mapFits } = await import('../public/js/game/mapsizes.js');
const { CLOSED_FLAG, closedFlag } = await import('../public/js/game/closedtargets.js');
const { setDefense } = await import('../public/js/game/shipdefense.js');

const typeNamed = (name, scenery = '') => ({ name, bool: tag => tag === scenery, str: () => '', num: (tag, usual) => usual, list: () => [], sub: () => [], has: () => false, behaviors: () => new Set(), categories: () => new Set() });
const types = new Map(['Dart', 'Cutter'].map(name => [name, typeNamed(name)]));
db.type = name => types.get(name);

const teams = [0, 1].map(id => ({ id, players: [], defeated: false, station: {} }));
const players = teams.map((team, id) => ({ id, team, factionName: 'SIDE' + id, faction: { name: 'SIDE' + id }, upgrades: new Set() }));
const removed = [];
const makeUnit = (type, player, x, y, heading) => ({
  type, player, x, y, z: 0, heading, id: 9, isMobile: true, hardpoints: [], maxHealth: 100, health: 100, maxShield: 50, shield: 50, maxSpeed: 10, accel: 4, deceleration: 6, speed: 0, turnRate: 2, targetableUnit: true, sizeClass: 'FRIGATE',
  rescaleHealth(factor) { this.maxHealth *= factor; }, syncObj() {}
});
const station = makeUnit(typeNamed('Station'), players[0], 0, 0, 0),
  nebula = makeUnit(typeNamed('Cloud', 'Is_Nebula'), players[0], 0, 0, 0);
const world = {
  time: 0, units: [station, nebula], squads: [], players, teams, viewer: players[0], reveals: [], projectiles: [], min: { x: -1000, y: -1000 }, max: { x: 1000, y: 1000 }, jumps: [],
  onEvent() {}, recountPop() {}, forceRules: new ForceRules(), controlScreens: new ControlScreens(), controlRules: new ControlRules(),
  removeUnit(unit) { unit.dead = true; removed.push(unit.type.name); },
  spawn(type, player, x, y, heading, options) {
    const unit = { ...makeUnit(type, player, x, y, heading), scriptOrders: !!options?.scriptOrders };
    if (options?.hyperspace) this.startHyperspace(unit);
    this.units.push(unit);
    return unit;
  },
  startHyperspace(unit) { unit.hyper = {}; this.jumps.push(unit); }
};
const director = Object.assign(Object.create(SpaceDirector.prototype), { w: world, granted: new Map(), started: new Map(), ordered: new Map(), arrivals: new Map(), sides: null });
const spaceShooter = { director, world, state: 'deploy', score: { points: 0 }, control: { Arrival_Protection: 4 }, taken: [], take(craft) { this.taken.push(craft); this.state = 'fly'; } };
const game = { land: false, world, map: {}, setup: {}, human: players[0], ais: [], spaceShooter };
spaceShooter.game = game;
const offers = (spaceShooter.offers = new CraftOffers(spaceShooter));
const host = await ScriptHost.create(game);
host.modes = await ModeHost.create(host, { modes: [{ id: 'DUEL' }] });
host.modes.open();
assert.equal(host.errors.size, 0, [...host.errors].join('\n'));

// the map is empty but for its scenery, and nobody lost the battle by it
assert.deepEqual(removed.splice(0), ['Station']);
assert(!nebula.dead && teams.every(team => !team.defeated && team.station === null));

// a ship as strong, slow and high as the script says
const [cutter, walker, leaver, roamer, rammer, , drifter] = world.units.slice(-7);
assert.equal(world.controlScreens.fires[roamer.id], 0.7);
assert(rammer.scriptCourse.ram.target === roamer && roamer.scriptCourse.powerless && !roamer.holdFire);
assert(drifter.holdFire && drifter.scriptCourse.falling.depth === 100);
assert.deepEqual([cutter.x, cutter.y, cutter.z, cutter.maxHealth, cutter.health, cutter.maxShield, cutter.maxSpeed, cutter.turnRate], [100, 50, 40, 900, 900, 300, 5, 1]);
assert(Math.abs(cutter.heading - Math.PI) < 1e-9 && cutter.hyper && cutter.noAI && cutter.scriptOrders && cutter.noGarrison && cutter.targetableUnit === false);
assert.equal(closedFlag(cutter), CLOSED_FLAG, 'a page that only draws the battle is told that nobody can target it');
setDefense(cutter, { Targetable: true });
assert(cutter.targetableUnit && !closedFlag(cutter), 'and the script can open it later');

// a ship on a course goes straight there, reaches its height and stops
assert.deepEqual([walker.leastHull, walker.harm.ships, walker.harm.craft, cutter.leastHull, cutter.harm], [0.2, 0.05, 0.4, 0, undefined]);
for (let step = 0; step < 1500; step++) flyCourse(world, walker, 1 / 30);
assert(Math.abs(walker.x) < 30 && Math.abs(walker.y - 300) < 12 && Math.abs(walker.z - 90) < 5, [walker.x, walker.y, walker.z].join());
assert.equal(walker.speed, 0);

// a ship sent away leaves the battle by itself, and cannot be hit once it jumps
for (let step = 0; step < 165; step++) flyCourse(world, leaver, 1 / 30);
assert(leaver.invulnerable && !leaver.dead);
for (let step = 0; step < 30 && !leaver.dead; step++) flyCourse(world, leaver, 1 / 30);
assert(leaver.dead);

// only the last hardpoint of a ship that dies with them all is kept
const parts = [{ destroyable: true, alive: true }, { destroyable: true, alive: false }];
assert.equal(onLastHardpoint({ hpDies: true, hardpoints: parts }, { route: parts[0] }), true);
assert.equal(onLastHardpoint({ hpDies: false, hardpoints: parts }, { route: parts[0] }), false);
parts[1].alive = true;
assert.equal(onLastHardpoint({ hpDies: true, hardpoints: parts }, { route: parts[0] }), false);

// a map too small for a mode is not offered; one of unknown size is
assert.equal(mapFits('@dynamic/small/1', { smallestMap: 12000 }), false);
assert.equal(mapFits('@dynamic/medium/1', { smallestMap: 12000 }), true);
assert.equal(mapFits('@dynamic/medium/1', { smallestMap: 0, largestMap: 12000 }), false);
assert.equal(mapFits('@dynamic/small/1', { smallestMap: 0, largestMap: 12000 }), true);
assert.equal(mapFits('unknown.ted', { smallestMap: 12000 }), true);
assert.equal(mapFits('@dynamic/small/1', { smallestMap: 0, largestMap: 0 }), true);

// the craft and the place a side was given; the other side keeps the usual ones
const [mine, other] = teams.map(team => ({ team, own: [], players: [] }));
assert.deepEqual(director.craftTypes(mine).map(type => type.name), ['Dart']);
assert.deepEqual(director.craftTypes(other), []);
const place = director.arrivalOf(teams[0]);
assert(place.z === 700 && Math.abs(place.x + 500) < 1e-9 && Math.abs(place.h - Math.PI / 2) < 1e-9);
assert.equal(director.arrivalOf(teams[1]), null);

// a craft is bought with points, flown when it has arrived, and safe until the pilot fires
assert.equal(offers.mine.length, 1);
const [dart] = offers.mine;
assert.equal(offers.buy(dart), false);
spaceShooter.score.points = 150;
assert.equal(offers.buy(dart), true);
assert.equal(offers.points, 50);
offers.step();
assert.equal(spaceShooter.taken.length, 0);
const craft = world.units.at(-1);
assert.equal(craft.z, 700);
craft.hyper = null;
offers.step();
assert.deepEqual(spaceShooter.taken, [craft]);
assert(craft.invulnerable);
offers.fired();
offers.step();
assert(!craft.invulnerable);

// a limited one waits after its loss
spaceShooter.score.points = 1000;
assert.equal(offers.refusal(dart), 'Already in the battle');
craft.dead = true;
assert.equal(offers.refusal(dart), 'Ready in 60 s');
world.time = 61;
assert.equal(offers.refusal(dart), '');

// a battle without offers has none
assert.equal(new CraftOffers(spaceShooter).mine, null);
console.log('fleet script ok');
