// Cheat switches go from the galaxy into its battles and back, and are kept in galaxy and battle saves.
import assert from 'node:assert/strict';
import {
  CheatFlags,
  galaxyCheatRecord,
  galaxyCheatFlags,
  galacticCheat,
  galacticCreditCapLifted,
  galacticBuildsInstantly,
  galacticPopulationLifted,
  fleetsTeleport,
  greyedOut,
  spaceOwners,
  landOwners,
  startBattleCheats,
  battleCheatRecord,
  battleCheatResult,
  restoreGodUnits,
  takeBattleCheats,
  checkedBattleCheats,
  spaceCheat
} from '../public/js/game/cheats.js';
import { reveal } from '../public/js/game/reveal.js';

const json = value => JSON.parse(JSON.stringify(value));
const galaxy = { players: [{ faction: 'Rebel', credits: 0 }, { faction: 'Empire', credits: 0 }], planets: [] };
const game = { galaxy, zoomOut() {}, me: 'Rebel', setup: {} };
const order = (kind, extra = {}) => galacticCheat(game, 'Rebel', { k: kind, on: true, ...extra }, {});
for (const kind of ['unlimited', 'build', 'galacticpopulation', 'teleport', 'unlockunits', 'reveal']) assert.ok(order(kind).ok);
order('population', { me: true });
assert.equal(galaxy.observer, true, 'reveal lifts the fog of the galaxy');

// the AI log asks for the same and lets go again every second
reveal(game, false, 'log');
assert.equal(galaxy.observer, true, 'the AI log does not undo the cheat');

// a saved galaxy
const loaded = { cheatFlags: galaxyCheatFlags(json(galaxyCheatRecord(galaxy))) };
assert.ok(galacticCreditCapLifted(loaded, 'Rebel') && galacticBuildsInstantly(loaded, 'Rebel') && fleetsTeleport(loaded, 'Rebel'));
assert.ok(galacticPopulationLifted(loaded, 'Empire'));
assert.ok(!galacticBuildsInstantly(loaded, 'Empire'));
assert.equal(galaxyCheatRecord({}), null);
assert.equal(galaxyCheatFlags(undefined), null);

// units a script has greyed out can be built with the cheat on, and only by who turned it on
const short = faction => ({ faction, disabledTypes: ['MC80B'] });
assert.ok(!greyedOut(loaded, short('Rebel'), 'MC80b') && greyedOut(loaded, short('Empire'), 'MC80b'));
assert.ok(greyedOut({}, short('Rebel'), 'MC80b') && !greyedOut({}, short('Rebel'), 'CR90'));

// into a space battle
const makeWorld = () => ({
  cheats: true, cheatFlags: null, units: [], recountPop() {},
  players: [{ factionName: 'Empire' }, { factionName: 'REBEL' }]
});
const world = makeWorld(),
  setup = json({ activeCheats: galaxyCheatRecord(galaxy) }),
  [empire, rebel] = world.players;
startBattleCheats(world, setup, undefined, spaceOwners(world));
assert.ok(world.cheatFlags.unlimitedCredits.has(rebel) && world.cheatFlags.revealed.has(rebel) && world.cheatFlags.populationLifted(rebel));
assert.ok(!world.cheatFlags.instantBuild.has(empire) && !world.cheatFlags.populationLifted(empire));
const locked = { ...makeWorld(), cheats: false };
startBattleCheats(locked, setup, undefined, spaceOwners(locked));
assert.equal(locked.cheatFlags, null, 'a game without cheats takes none');

// changed in the battle, then saved and loaded: the save wins over what the galaxy had on
const ship = {};
spaceCheat(world, rebel, { k: 'build', on: false }, []);
spaceCheat(world, rebel, { k: 'godall', on: true }, []);
spaceCheat(world, rebel, { k: 'god', on: true }, [ship]);
const battle = json({ cheats: battleCheatRecord(world, spaceOwners(world), unit => (unit === ship ? 'e0' : null)) });
const again = makeWorld(),
  sameShip = {};
startBattleCheats(again, setup, battle, spaceOwners(again));
restoreGodUnits(again, battle, reference => (reference === 'e0' ? sameShip : null));
assert.ok(again.cheatFlags.godOwners.has(again.players[1]) && again.cheatFlags.godUnits.has(sameShip));
assert.equal(again.cheatFlags.instantBuild.size, 0);
const allOff = makeWorld();
startBattleCheats(allOff, setup, { cheats: null }, spaceOwners(allOff));
assert.equal(allOff.cheatFlags, null);

// and back: what the battle changed counts, what only the galaxy has stays, other factions are left alone
galaxy.cheatFlags.instantBuild.add('UNDERWORLD');
takeBattleCheats(galaxy, json(battleCheatResult(world, spaceOwners(world))));
assert.ok(galaxy.cheatFlags.unlimitedCredits.has('REBEL') && galaxy.cheatFlags.godOwners.has('REBEL'));
assert.deepEqual([...galaxy.cheatFlags.instantBuild], ['UNDERWORLD']);
assert.ok(fleetsTeleport(galaxy, 'Rebel') && galacticPopulationLifted(galaxy, 'Rebel') && !greyedOut(galaxy, short('Rebel'), 'MC80b'));
takeBattleCheats(galaxy, undefined);
assert.ok(galaxy.cheatFlags.godOwners.has('REBEL'));

// the next battle, on the ground
const land = { cheats: true, cheatFlags: null };
startBattleCheats(land, { activeCheats: json(galaxyCheatRecord(galaxy)) }, undefined, landOwners(['Rebel', 'Empire']));
assert.deepEqual([...land.cheatFlags.godOwners], [0]);

// a save from before only has the population cheat
const old = makeWorld();
startBattleCheats(old, { popFree: true }, {}, spaceOwners(old));
assert.ok(old.cheatFlags.unlimitedPopulation);

// a result from another computer
const checked = checkedBattleCheats({ owners: { godOwners: ['REBEL', 'HUTTS'], teleportFleets: ['REBEL'], instantBuild: 7 }, everySide: 'x' }, ['Rebel', 'Empire']);
assert.deepEqual(checked, { factions: ['REBEL', 'EMPIRE'], everySide: [], owners: { godOwners: ['REBEL'] } });
assert.equal(new CheatFlags().revealed.size, 0);
galacticCheat(game, 'Rebel', { k: 'unlockunits', on: false }, {});
assert.ok(greyedOut(galaxy, short('Rebel'), 'MC80b'));
console.log('cheats kept: ok');
