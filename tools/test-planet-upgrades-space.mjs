// Upgrades bought in a battle stay with the planet: bought in space, handed back by the battle, kept by the galaxy
// (and its saves), held again when the next battle there starts, and gone once the planet changes hands.
import assert from 'node:assert/strict';
import { db, ObjType } from '../public/js/gamedata.js';
import { World, Team, Player } from '../public/js/game/sim.js';
import { placeCampaignBattle } from '../public/js/game/campaignbattle.js';
import { campaignOutcome } from '../public/js/game/spacecampaign.js';
import { battleUpgrades, giveBattleUpgrades } from '../public/js/game/planetabilities.js';
import { snapshot, restore } from '../public/js/game/savegame.js';
import { snapshotGalaxy, applyGalaxy } from '../public/js/game/galaxy.js';
import { GalacticGame } from '../public/js/game/galactic.js';
import { checkedResult } from '../public/js/game/galacticmpbattle.js';
import { Fronts } from '../public/js/game/fronts.js';
import { applyInvasionResult } from '../public/js/game/invasion.js';
import { changeController } from '../public/js/game/galacticpolitics.js';
import { LandWorld } from '../public/js/game/land.js';

const make = (tag, name, props = {}) => {
  const type = new ObjType(tag, name);
  for (const [k, v] of Object.entries(props)) type.props.set(k.toLowerCase(), [v]);
  return type;
};
const define = (tag, name, props, abilities = []) => {
  const type = make(tag, name, props);
  if (abilities.length)
    type.subs.set('abilities', [
      {
        children: abilities.map(([kind, fields]) => ({
          tag: kind,
          attrs: {},
          children: [],
          val: (k, d = '') => fields[k] ?? d,
          num: (k, d = 0) => +(fields[k] ?? d)
        })),
        all: () => []
      }
    ]);
  db.types.set(name.toUpperCase(), type);
  return type;
};
for (const name of ['Rebel', 'Empire', 'Neutral'])
  db.factions.set(name.toUpperCase(), make('Faction', name, name === 'Neutral' ? { Is_Neutral: 'Yes' } : { Is_Playable: 'Yes' }));

db.constants = make('GameConstants', 'GameConstants');

const upgrade = (name, props = {}, abilities = []) =>
  define('UpgradeObject', name, { Behavior: 'DUMMY_UPGRADE', Affiliation: 'Rebel', ...props }, abilities);
const supplies = ['Income_Stream_Mod_Ability', { Income_Multiplier: '1.25' }];
const l1 = upgrade('Supplies_L1', { Next_Upgrade_Level_Type: 'Supplies_L2' }, [supplies]);
const l2 = upgrade('Supplies_L2', { Previous_Upgrade_Level_Type: 'Supplies_L1', Tactical_Build_Prerequisites: 'Supplies_L1' }, [supplies]);
const ground = upgrade('Ground_Armor');
const ionShot = upgrade('Ion_Shot', { Behavior: 'DUMMY_UPGRADE, DUMMY_DESTROY_AFTER_SPECIAL_WEAPON_FIRED' });
const cannon = upgrade('Plasma_Shot', {}, [['Battlefield_Modifier_Ability', { Enable_Special_Weapons: 'Yes' }]]);
const raise = upgrade('Raise_Station', {}, [['Starbase_Upgrade_Ability', {}]]);
const garrison = upgrade('More_Garrisons', {}, [['Garrison_Upgrade_Ability', {}]]);
const scripted = upgrade('Scripted_Drop', { Lua_Script: 'Drop' });
const planetType = define('Planet', 'Testworld', {});

const silent = new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : silent), apply: () => undefined });
const builder = { type: { name: 'Station' }, buildList: [l1, l2] };
function battle(planet, { restored = null, attacker = 'Empire', defender = 'Rebel' } = {}) {
  const map = { playMin: [-5000, -5000], playMax: [5000, 5000], objects: [], planet: 'Testworld', activeEnvironment: 0 };
  const w = new World({ scene: silent, fx: silent, audio: silent, map });
  w.campaign = true;
  w.upgradeStation = () => {};
  const teams = [attacker, defender].map((f, i) => w.addTeam(new Team(i, f)));
  const players = teams.map((t, i) => w.addPlayer(new Player(i, t, { human: i === 1 })));
  const cb = {
    planet: 0,
    sides: [attacker, defender],
    upgrades: JSON.parse(JSON.stringify(battleUpgrades(galaxy, planet))),
    attacker: { team: 0, units: [] },
    defender: { team: 1, units: [], station: null, orbital: [] }
  };
  if (restored) cb.upgrades = null; // as main.js does: the save holds what each side has
  const game = {
    world: w,
    map,
    human: players[1],
    speed: 1,
    setup: {
      mode: 'space',
      mapFile: 'x',
      players: [{ team: 0 }, { team: 1, human: true }],
      teamFactions: [attacker, defender],
      campaign: cb
    },
    renderer: { rig: { x: 0, y: 0, dist: 1, yaw: 0, pitch: 0 } },
    ui: { groups: new Map(), selection: [] },
    campaignBook: placeCampaignBattle(w, map, teams, cb)
  };
  if (restored) restore(game, restored);
  return { game, w, cb, attacker: players[0], defender: players[1] };
}
// What crosses from the battle thread to the page, and from the page to the galaxy, is plain data.
const outcome = (b, winner) => JSON.parse(JSON.stringify(campaignOutcome(b.game, b.w.teams[winner], 11)));

const planet = {
  index: 0,
  name: 'Testworld',
  type: planetType,
  owner: 'Rebel',
  currentCorruption: -1,
  garrison: [],
  groundStructures: [],
  orbitalStructures: [],
  tacticalStructures: [],
  production: { space: [], ground: [] }
};
const galaxy = {
  campaign: { name: 'Test' },
  planets: [planet],
  routes: [],
  links: [[]],
  fleets: [],
  players: [{ faction: 'Rebel' }, { faction: 'Empire' }]
};
const map = Object.assign(Object.create(GalacticGame.prototype), {
  galaxy,
  me: 'Rebel',
  setup: {},
  battles: { retreat() {} },
  victory: { superweaponBattle() {}, tacticalDeaths() {}, ownershipChanged() {} }
});
const bought = p => (p.upgrades || []).map(u => [u.type, u.owner, u.mode].join(' '));
const held = p => [...p.upgrades].sort();

// Bought in space, handed back and stored.
const first = battle(planet);
assert.deepEqual(held(first.defender), []);
for (const type of [l1, l2, ionShot, cannon, raise, garrison, scripted]) first.w.completeBuild(builder, type, first.defender);
const result = outcome(first, 1);
assert.deepEqual(result.upgradesBuilt, [
  { type: 'Supplies_L1', owner: 'Rebel', mode: 'space' },
  { type: 'Supplies_L2', owner: 'Rebel', mode: 'space' }
]);
map.applyResult(result);
assert.deepEqual(bought(planet), ['Supplies_L1 Rebel space', 'Supplies_L2 Rebel space']);
map.applyResult(result);
assert.equal(planet.upgrades.length, 2, 'the same purchase is kept once');

// A multiplayer galaxy checks the report and keeps the purchases.
const reported = checkedResult(galaxy, { p: 0, attacker: 'Empire', defender: 'Rebel', setup: { campaign: first.cb } }, result, {
  mode: 'space',
  cb: first.cb
});
assert.deepEqual(reported.upgradesBuilt, result.upgradesBuilt);

// The galaxy's own save.
const saved = JSON.parse(JSON.stringify(snapshotGalaxy(galaxy)));
planet.upgrades = [];
applyGalaxy(galaxy, saved);
assert.deepEqual(bought(planet), ['Supplies_L1 Rebel space', 'Supplies_L2 Rebel space']);

// The next battle starts with every level, each counted once and not for sale again.
const second = battle(planet);
assert.deepEqual(held(second.defender), ['SUPPLIES_L1', 'SUPPLIES_L2']);
assert.deepEqual(held(second.attacker), []);
assert.equal(second.defender.incomeMods.length, 2);
giveBattleUpgrades(second.cb.upgrades, 'space', 'Rebel', t => second.defender.upgrades.has(t.name.toUpperCase()), assert.fail);
second.w.buildOptions = () => [l1, l2];
assert.equal(second.w.cantBuild(builder, l1, second.defender), 'Already researched');
assert.equal(outcome(second, 1).upgradesBuilt, undefined, 'what the planet already had is not reported as bought');

// Saved in the middle of a battle: held once after loading, and still handed back.
{
  planet.upgrades = [{ type: 'Supplies_L1', owner: 'Rebel', mode: 'space' }];
  const before = battle(planet);
  before.w.completeBuild(builder, l2, before.defender);
  const save = JSON.parse(JSON.stringify(snapshot(before.game, 'test')));
  const after = battle(planet, { restored: save });
  assert.deepEqual(held(after.defender), ['SUPPLIES_L1', 'SUPPLIES_L2']);
  assert.equal(after.defender.incomeMods.length, 2);
  assert.deepEqual(outcome(after, 1).upgradesBuilt, [{ type: 'Supplies_L2', owner: 'Rebel', mode: 'space' }]);
  const again = battle(planet, { restored: JSON.parse(JSON.stringify(snapshot(after.game, 'test'))) });
  assert.equal(outcome(again, 1).upgradesBuilt.length, 1);
  const old = structuredClone(save);
  delete old.battle.builtUpgrades;
  assert.equal(outcome(battle(planet, { restored: old }), 1).upgradesBuilt, undefined, 'a save from before loads');
}

// Land and space purchases stay in their own battles.
{
  const land = Object.assign(Object.create(LandWorld.prototype), {
    campaign: true,
    units: [],
    sites: [],
    factions: ['Rebel', 'Empire'],
    owned: [new Set(), new Set()],
    queues: [0, 1].map(() => ({ units: [], upgrades: [] })),
    bonusTimer: 1
  });
  land.queues[0].upgrades.push({ type: ground, left: 0 });
  land.updateEconomy(1);
  assert.deepEqual(land.builtUpgrades, [{ type: 'Ground_Armor', owner: 'Rebel', mode: 'land' }]);
  map.applyResult({ mode: 'land', planet: 0, upgradesBuilt: land.builtUpgrades });
  assert.deepEqual(held(battle(planet).defender), ['SUPPLIES_L1']);
  const names = [];
  giveBattleUpgrades(
    battleUpgrades(galaxy, planet),
    'land',
    'Rebel',
    () => false,
    t => names.push(t.name)
  );
  assert.deepEqual(names, ['Ground_Armor']);
}

// A lost space battle leaves the planet with its owner, and an invader's purchases do not stay.
map.applyResult({ ...outcome(first, 0), upgradesBuilt: [{ type: 'Supplies_L2', owner: 'Empire', mode: 'space' }] });
assert.deepEqual(bought(planet), ['Supplies_L1 Rebel space', 'Ground_Armor Rebel land']);

// An Orbital Battlefront hands both battles' purchases back with its land part, the space battle decided or not.
{
  const space = { world: { builtUpgrades: [{ type: 'Supplies_L2', owner: 'Rebel', mode: 'space' }] }, orbitalSpaceOutcome: () => null };
  const combined = Fronts.prototype.combine.call(
    { conquest: {}, link: { space } },
    { planet: 0, sides: ['Empire', 'Rebel'], winner: 'defender', upgradesBuilt: [{ type: 'Ground_Armor', owner: 'Rebel', mode: 'land' }] }
  );
  assert.deepEqual(
    combined.land.upgradesBuilt.map(u => u.mode),
    ['land', 'space']
  );
}

// A failed invasion keeps the owner's upgrades and drops the invader's; a conquest does the opposite.
const invasion = winner => ({ mode: 'land', planet: 0, sides: ['Empire', 'Rebel'], winner, alive: [], participants: [] });
planet.upgrades.push({ type: 'Ground_Armor', owner: 'Empire', mode: 'land' });
applyInvasionResult(galaxy, invasion('defender'));
assert.deepEqual(bought(planet), ['Supplies_L1 Rebel space', 'Ground_Armor Rebel land']);
planet.upgrades.push({ type: 'Ground_Armor', owner: 'Empire', mode: 'land' });
applyInvasionResult(galaxy, invasion('attacker'));
assert.equal(planet.owner, 'Empire');
assert.deepEqual(bought(planet), ['Ground_Armor Empire land']);
const taken = battle(planet, { attacker: 'Rebel', defender: 'Empire' });
assert.deepEqual([held(taken.attacker), held(taken.defender)], [[], []], 'neither side gets the former owner’s upgrades');
changeController(planet, 'Rebel', galaxy);
assert.deepEqual(bought(planet), [], 'taking it back does not bring them back');

console.log('Planet upgrades: bought in space, kept, held again once, saved, and lost with the planet.');
