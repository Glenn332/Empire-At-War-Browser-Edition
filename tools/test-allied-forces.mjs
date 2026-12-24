import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

// Two factions that a campaign script allied: what the galaxy treats as friendly, fleets and planets as script
// objects, landing on an ally's planet, and a planet both factions defend together.
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy, stampIds } = await import('../public/js/game/galaxy.js');
const { allied, hostileTo, setRelation, setDiplomacy } = await import('../public/js/game/galacticrelation.js');
const { canLand, landFriendly, embarkGround, invasionForces, applyInvasionResult } = await import('../public/js/game/invasion.js');
const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { GalacticBattles } = await import('../public/js/game/galacticbattles.js');
const { checkedResult } = await import('../public/js/game/galacticmpbattle.js');
const { battleUnits } = await import('../public/js/game/battleunits.js');
const { placeLandInvasion, invasionWinner, landInvasionResult } = await import('../public/js/game/campaignland.js');
const { LandWorld } = await import('../public/js/game/land.js');
const { loadMap } = await import('../public/js/ted.js');

const DEFENDER = 'Empire',
  ALLY = 'Pirates',
  ATTACKER = 'Rebel';
const data = await loadCampaignData(),
  campaign = [...data.campaigns.values()].find(entry => entry.list('Locations').length > 20);
const galaxy = startingGalaxy(data, campaign);
const befriend = () => {
  setRelation(galaxy, DEFENDER, ALLY, 0);
  setRelation(galaxy, ALLY, DEFENDER, 0);
};

// What a script declares replaces the lists in the faction data, and is gone with the campaign.
assert(!allied(DEFENDER, ALLY) && hostileTo(DEFENDER, ATTACKER));
befriend();
assert(allied(DEFENDER, ALLY) && allied(ALLY, DEFENDER) && !hostileTo(ALLY, DEFENDER));
setRelation(galaxy, ALLY, DEFENDER, 1);
assert(hostileTo(ALLY, DEFENDER) && allied(DEFENDER, ALLY), 'each faction keeps its own view');
setDiplomacy(null);
assert(!allied(DEFENDER, ALLY));
befriend();

const planet = galaxy.planets.find(entry => entry.owner === DEFENDER && entry.type.str('Land_Tactical_Map').trim());
const company = name => db.type(name),
  fleetOf = (owner, names) => ({
    owner,
    planet: planet.index,
    slot: 0,
    leg: null,
    path: [],
    dest: -1,
    pos: null,
    units: names.map(name => {
      const carries = company(name);
      return { type: db.type(carries.list('Company_Transport_Unit')[0]), carries };
    })
  });
galaxy.fleets = galaxy.fleets.filter(fleet => fleet.planet !== planet.index);
planet.garrison = [{ type: company('Imperial_Stormtrooper_Squad'), owner: DEFENDER }];
planet.station = null;
const allyFleet = fleetOf(ALLY, ['Pirate_Soldier_Squad', 'Pirate_Skiff_Team'].filter(company));
const allyTroops = allyFleet.units.length;
assert(allyTroops > 0);
galaxy.fleets.push(allyFleet);

// Fleets, categories and planets as script objects.
const game = Object.setPrototypeOf(
  {
    galaxy,
    me: DEFENDER,
    setup: {},
    fleetViews: new Map(),
    view: { x: 0, y: 0 },
    cam: { pull: 0 },
    victory: { superweaponBattle() {}, tacticalDeaths() {}, ownershipChanged() {} },
    autoResolveFor: () => ({ allowed: true }),
    techLevels: () => ({}),
    blackMarketOwned: () => ({}),
    battles: { landRecords: ids => ids.map(id => galaxy.fleets[+id.split(':')[0]].units[+id.split(':')[1]]) }
  },
  GalacticGame.prototype
);
const story = await GalacticStoryHost.create(game, { warm: false });
const find = (...filters) => story.findAll(filters),
  player = story.player(ALLY),
  allyObjects = find(player);
const fleetObject = find('Galactic_Fleet').find(object => object === story.galacticFleet(allyFleet));
assert(fleetObject && allyObjects.includes(fleetObject), 'a fleet is found by type and among the objects of its player');
assert.equal(fleetObject.Get_Type().Get_Name().toUpperCase(), 'GALACTIC_FLEET');
assert.equal(fleetObject.Get_Planet_Location(), story.planet(planet));
assert.equal(fleetObject.Get_Unit_Table()[0].Get_Parent_Object(), fleetObject, 'a unit and the list name the same fleet');
assert(find(story.player(DEFENDER)).includes(story.planet(planet)));
assert.equal(find('Galactic_Fleet', player).length, 1);
const infantry = find('Infantry | Vehicle');
assert(infantry.length && infantry.every(object => object.Is_Category('Infantry') || object.Is_Category('Vehicle')));
assert.equal(find('Pirate_Soldier_Squad', story.player(ATTACKER)).length, 0);
assert.equal(find('No_Such_Type').length, 0);
const given = fleetOf(ALLY, ['Pirate_Soldier_Squad']);
galaxy.fleets.push(given);
story.galacticFleet(given).Change_Owner(story.player(DEFENDER));
assert.equal(given.owner, DEFENDER);
assert.equal(given.units[0].owner, ALLY, 'the units of a fleet given away stay with their owner');
story.galacticFleet(given).Despawn();
assert(!galaxy.fleets.includes(given) && !story.galacticFleet(given).Is_Valid());

// Landing beside an ally: the troops stay their owner's, share the planet's room and can leave again.
const attackers = fleetOf(ATTACKER, ['Rebel_Infantry_Squad']);
assert(canLand(galaxy, allyFleet, planet.index));
assert(landFriendly(galaxy, allyFleet, planet.index));
const landed = planet.garrison.filter(unit => unit.owner === ALLY);
assert.equal(landed.length, allyTroops);
assert.equal(planet.owner, DEFENDER);
const lifted = embarkGround(galaxy, planet.index, ALLY, { records: [landed[0]], fresh: true });
assert(lifted.owner === ALLY && lifted.units.length === 1);
assert(landFriendly(galaxy, lifted, planet.index));
setRelation(galaxy, ALLY, DEFENDER, 1);
assert(!landFriendly(galaxy, fleetOf(ALLY, ['Pirate_Soldier_Squad']), planet.index), 'no friendly landing after the alliance ends');
befriend();

// The invasion: allied troops defend with a side of their own on the defender's team.
galaxy.fleets.push(attackers);
stampIds(galaxy);
const battle = {
  p: planet.index,
  attacker: ATTACKER,
  defender: DEFENDER,
  mode: 'land',
  invasionIds: invasionForces(galaxy, planet.index, ATTACKER).map(unit => unit.gid),
  allies: game.garrisonAllies(planet, ATTACKER, DEFENDER)
};
assert.deepEqual(battle.allies, [ALLY]);
game.battle = battle;
const setup = (battle.setup = game.landBattleSetup()),
  { campaign: record } = setup;
assert.equal(setup.players.length, 3);
assert.deepEqual([setup.players[2].team, setup.players[2].faction], [1, ALLY]);
assert.equal(setup.players[record.defender.side].team, 1);
assert.equal(record.defender.allies[0].units.length, allyTroops);
assert(record.treasury[ALLY.toUpperCase()]);

const map = await loadMap('_Land_Planet_Bestine_02.ted'),
  factions = [];
factions[record.attacker.side] = ATTACKER;
factions[record.defender.side] = DEFENDER;
factions[2] = ALLY;
const teams = factions.map(faction => (faction === ATTACKER ? 0 : 1)),
  world = new LandWorld(map, new THREE.Scene(), { factions, teams });
world.fixed = true;
record.defender.structures = [];
const book = await placeLandInvasion(world, map, record);
const squadsOf = side => world.squads.filter(squad => squad.side === side && squad.members.length);
assert(squadsOf(2).length >= 1, 'the ally has troops on the field');
assert(world.ally(2, record.defender.side) && !world.ally(2, record.attacker.side));
world.spawnsPending = 0;
assert.equal(invasionWinner(world, book, record), null);
const kill = side => squadsOf(side).forEach(squad => squad.members.forEach(unit => (unit.dead = true)));
kill(record.defender.side);
assert.equal(invasionWinner(world, book, record), null, 'the ally keeps defending after the owner lost its troops');
const survivors = landInvasionResult(world, book, record, record.defender.side);
assert(record.defender.allies[0].units.every(unit => survivors.alive.includes(unit.gid)));
assert(!survivors.alive.includes('g:0'));
const checked = checkedResult(galaxy, battle, survivors);
assert.deepEqual(checked.alive, survivors.alive.slice().sort());
kill(2);
assert.equal(invasionWinner(world, book, record), record.attacker.side);

// The galaxy afterwards: each side loses its own dead; an ally whose troops were not in the battle keeps them.
const oneLost = { ...checked, winner: 'defender', alive: checked.alive.filter(id => id !== record.defender.allies[0].units[0].gid) };
const garrison = planet.garrison.slice();
applyInvasionResult(galaxy, { ...oneLost, alive: checked.alive }, null);
assert.equal(planet.garrison.filter(unit => unit.owner === ALLY).length, allyTroops);
planet.garrison = garrison;
applyInvasionResult(galaxy, oneLost, battleUnits(galaxy, oneLost.unitIds));
assert.equal(planet.garrison.filter(unit => unit.owner === ALLY).length, allyTroops - 1);
assert.equal(planet.garrison.filter(unit => unit.owner === DEFENDER).length, 0);
assert.equal(planet.owner, DEFENDER);
// Fleets of three factions in one orbit: the ally fights the attacker in a battle of its own, once the first is over.
const orbit = [ATTACKER, DEFENDER, ALLY].map(owner => ({
  owner,
  planet: planet.index,
  leg: null,
  path: [],
  dest: -1,
  units: [{ type: db.type('Tartan_Patrol_Cruiser') }]
}));
const [attackingFleet, defendingFleet, helpingFleet] = orbit;
galaxy.fleets = [defendingFleet, attackingFleet, helpingFleet];
setRelation(galaxy, ALLY, ATTACKER, 1);
setRelation(galaxy, ATTACKER, ALLY, 1);
const started = [],
  pendingBattle = { busy: false, begin: ({ attacker, defender }) => (pendingBattle.busy = started.push([attacker, defender]) > 0) };
const orbitGame = {
  galaxy,
  pendingBattle,
  isHuman: () => true,
  get busy() {
    return pendingBattle.busy;
  }
};
const battles = new GalacticBattles(orbitGame);
battles.dirty.clear();
battles.arrive(attackingFleet, planet.index);
battles.update();
battles.update();
assert.deepEqual(started, [[ATTACKER, DEFENDER]], 'one battle at a time');
galaxy.fleets = [attackingFleet, helpingFleet];
pendingBattle.busy = false;
battles.update();
assert.equal(started.length, 2);
assert.deepEqual(started[1].slice().sort(), [ALLY, ATTACKER].sort());
pendingBattle.busy = false;
battles.update();
assert.equal(started.length, 2, 'a pair fights once');
console.log(
  'Alliances made by scripts, fleets as script objects, landing on an ally, joint land defence and battles of three factions in one orbit passed'
);
process.exit(0);
