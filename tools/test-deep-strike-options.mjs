// What a raid on a few strong ships needs: ships that only a part of the damage counts for, bomber strikes that do a set
// share of the work, a loading screen that says what the battle is about, and settings left to chance.
import assert from 'node:assert/strict';
import { serveMods } from './front-rules.mjs';

serveMods(new Map([
  ['DATA\\XML\\MODES\\RAID.XML', `<Game_Modes><Game_Mode Name="Raid"><Lua_Script>Modes/Raid</Lua_Script><Direct_Control>Yes</Direct_Control>
    <Briefings>
      <Title When="Goal=1">Raid at {place}</Title>
      <Side Factions="REBEL" Word="Allied" Marker="No_Such_Type" />
      <Side Factions="REBEL" Word="Rebel" />
      <Side Factions="EMPIRE, OTHERS" Word="Imperial" />
      <Briefing When="Goal=1 Holds=No Team=1 | Goal=1 Holds=Yes Team=2">{An enemy} ship is {near}. Leave the {own} base.</Briefing>
      <Briefing When="Goal=1 Holds=No Team=2">{Enemy} craft have found us.</Briefing>
    </Briefings>
    <Tweaks_Page Name="Raid"><Group Name="Battle">
      <Setting Name="Goal" Label="Goal" Type="Slider" Default="0" Min="0" Max="3" Step="1" Random="1 2 3" />
      <Setting Name="Hour" Type="Choice" Choices="Random, Day, Night" Random="2 3" />
      <Setting Name="Holds" Label="Holds" Type="Toggle" Default="No" />
    </Group></Tweaks_Page></Game_Mode></Game_Modes>`]
]));
const { defended, harmTo, setDefense, setStrike, sparesHull, strengthenHardpoint, strikeSpent } = await import('../public/js/game/shipdefense.js');
const { CLOSED_FLAG, closedFlag, closeShip, stateOf, takeHardpointState, worksIn } = await import('../public/js/game/closedtargets.js');
const { briefingFor } = await import('../public/js/game/briefings.js');
const { gameModes, modeSetup, withChoices } = await import('../public/js/game/gamemodes.js');
const { db } = await import('../public/js/gamedata.js');
db.type = () => null;

const near = (value, wanted, what) => assert(Math.abs(value - wanted) < 1e-6, `${what}: ${value} is not ${wanted}`);

// ---- ships ----
const player = { adjust: null };
const hardpoint = x => ({ health: 100, maxHealth: 100, alive: true, destroyable: true, worldPos(out) { Object.assign(out, { x, y: 0, z: 0 }); return out; } });
const makeShip = () => ({ player, health: 1000, maxHealth: 1000, shield: 0, maxShield: 200, leastHull: 0, hpDies: true, x: 0, y: 0, z: 0, armor: 'A', shieldArmor: 'S', mods: { damageTaken: 1 }, hardpoints: [hardpoint(-300), hardpoint(300)], defense: null });
const world = { defenseOf: () => 1 },
  mods = { damageMod: (type, armor) => (armor === 'S' ? 1 : 0.5) },
  torpedo = { str: () => 'MISSILE', name: 'Torpedo' },
  laser = { str: () => 'LASER', name: 'Laser' };
const hit = (ship, from, options, amount = 10) => defended(world, ship, amount, options, from, mods);
const pilot = { isFighter: true, x: 0, y: 0, z: 0, squad: { isBomber: false } },
  bomber = { ...pilot, squad: { isBomber: true } };

const plain = makeShip();
assert.equal(hit(plain, pilot, { proj: laser }).amount, 10, 'a ship nobody asked about takes every hit');
const ship = makeShip();
setDefense(ship, { Least_Hull: 0.5, From_Craft: 0.6, From_Bombers: 0.9, Damage_To_Craft: 0.4, Craft_Range: [900, 2000, 0.15] });
near(hit(ship, pilot, { proj: laser }).amount, 6, 'fighters');
near(hit(ship, bomber, { proj: laser }).amount, 9, 'bombers');
near(hit(ship, { isFighter: false }, { proj: laser }).amount, 10, 'warships');
assert.equal(ship.leastHull, 0.5);
near(harmTo({ isFighter: true, x: 500, y: 0 }, ship), 0.4, 'guns on near craft');
near(harmTo({ isFighter: true, x: 1450, y: 0 }, ship), 0.4 * 0.575, 'guns halfway');
near(harmTo({ isFighter: true, x: 5000, y: 0 }, ship), 0.4 * 0.15, 'guns on far craft');
near(harmTo({ isFighter: false }, ship), 1, 'guns on ships');

// ---- hardpoints a script opens that their files protect ----
const shut = Object.assign(makeShip(), { targetableUnit: true }),
  page = Object.assign(makeShip(), { targetableUnit: true });
for (const one of [shut, page])
  for (const part of one.hardpoints) Object.assign(part, { destroyable: false, canBeAimedAt: false, unit: one });
const rules = ({ hardpoints }) => hardpoints.map(part => [part.destroyable, part.canBeAimedAt]),
  tellPage = () => {
    page.hardpoints.forEach((part, index) => takeHardpointState(part, stateOf(shut.hardpoints[index])));
    assert.deepEqual([rules(page), page.hpDriven], [rules(shut), shut.hpDriven], 'the same on every page');
  };
setDefense(shut, { Strike_Hardpoints: [2] });
assert.equal(shut.defense.goals.length, 0, 'protected');
setDefense(shut, { Open_Hardpoints: [{ Number: 2, Health: 1500 }], Strike_Hardpoints: [2] });
assert.deepEqual(rules(shut), [
  [false, false],
  [true, true]
]);
assert.deepEqual(
  [shut.hardpoints[1].health, shut.hardpoints[1].maxHealth, shut.defense.goals.length, shut.hpDriven],
  [1500, 1500, 1, true]
);
tellPage();
setDefense(shut, { Targets: [1] });
assert.equal(shut.hardpoints[1].canBeAimedAt, false, 'an open one can be closed for a while');
tellPage();
setDefense(shut, { Targets: true, Open_Hardpoints: { 1: 1, 2: 2 } });
assert.deepEqual(
  [rules(shut), shut.hardpoints[1].health],
  [
    [
      [true, true],
      [true, true]
    ],
    1500
  ]
);
tellPage();
setDefense(shut, { Targets: [1] });
tellPage();
setDefense(shut, { Open_Hardpoints: false });
setDefense(shut, { Targets: true });
assert.deepEqual(
  rules(shut),
  [
    [false, false],
    [false, false]
  ],
  'as its file says'
);
tellPage();

// ---- targets a script closes for a while ----
const closing = Object.assign(makeShip(), { targetableUnit: true });
closing.hardpoints.push(hardpoint(0));
closing.hardpoints.forEach((part, index) => (part.canBeAimedAt = index !== 2)); // (the last one never is, by its file)
const drawn = Object.assign(makeShip(), { targetableUnit: true });
drawn.hardpoints.push(hardpoint(0));
drawn.hardpoints.forEach((part, index) => (part.canBeAimedAt = index !== 2));
const open = ({ hardpoints }) => hardpoints.map(({ canBeAimedAt }) => canBeAimedAt);
// (what the row of the unit tells a page that only draws the battle)
const tell = () => {
  closeShip(drawn, !!(closedFlag(closing) & CLOSED_FLAG));
  drawn.hardpoints.forEach((part, index) => takeHardpointState(part, stateOf(closing.hardpoints[index])));
  assert.deepEqual([drawn.targetableUnit, open(drawn)], [closing.targetableUnit, open(closing)], 'the same on every page');
};
tell();
assert.deepEqual([closedFlag(closing), closing.hardpoints.map(stateOf)], [0, [1, 1, 1]], 'a plain battle is told as before');
setDefense(closing, { Targets: [2, 3, 9] });
assert.deepEqual(open(closing), [false, true, false]);
tell();
setDefense(closing, { Targets: [1] });
assert.deepEqual(open(closing), [true, false, false]);
near(hit(closing, pilot, { proj: laser, hp: { unit: closing, route: closing.hardpoints[1] } }).amount, 10, 'what hits a closed one counts');
closing.hardpoints[1].alive = false;
assert(!worksIn(stateOf(closing.hardpoints[1])) && worksIn(stateOf(closing.hardpoints[0])));
tell();
setDefense(closing, { Targetable: false, Targets: true });
assert.deepEqual([closing.targetableUnit, open(closing)], [false, [true, true, false]]);
tell();
setDefense(closing, { Targetable: false });
setDefense(closing, { Least_Hull: 0.2 });
assert.equal(closing.targetableUnit, false, 'only what the table names changes');
setDefense(closing, { Targetable: true });
assert.equal(closing.targetableUnit, true);
tell();

// ---- hardpoints ----
const [front, back] = ship.hardpoints;
strengthenHardpoint(ship, 1, 6);
assert.deepEqual([front.health, front.maxHealth, back.health], [600, 600, 100]);
assert.equal(hit(ship, pilot, { proj: laser, hp: { unit: ship, route: back } }).options.hp.route, back);
setDefense(ship, { Hull_Only: true });
assert(!hit(ship, pilot, { proj: laser, hp: { unit: ship, route: back } }).options.hp, 'the hull takes it all');
setDefense(ship, { Hull_Only: false, Strike_Hardpoints: [1, 2], Own_Hull: true });
assert.equal(hit(ship, pilot, { proj: laser, x: 290, y: 0, z: 0 }).options.hp.route, back, 'a hit near a goal counts for it');
assert(!hit(ship, pilot, { proj: laser, x: 0, y: 0, z: 0 }).options.hp);
assert(sparesHull(ship, { hp: { unit: ship, route: back } }) && !sparesHull(ship, {}) && !sparesHull(plain, { hp: { unit: plain, route: back } }));

// ---- a strike ----
const strikers = [0, 1, 2, 3].map(() => ({ ...bomber, strike: null, dead: false })),
  squadron = { isSquad: true, fighters: strikers };
setStrike([squadron], { Hits: 2, Other_Damage: 0.1, Damage_Taken: 1.5 });
assert(squadron.isBomber, 'they fly as bombers');
const goal = makeShip();
setDefense(goal, { Least_Hull: 0, Strike_Share: 0.8 });
let done = 0;
for (const craft of strikers) {
  for (let each = 0; each < 2; each++) {
    const { amount } = hit(goal, craft, { proj: torpedo });
    done += amount * 0.5; // the armour halves it
    goal.health -= amount * 0.5;
  }
}
near(done, 800, 'the whole strike does its share of the hull, whatever its missiles are');
assert(strikeSpent(squadron), 'and is done');
near(hit(goal, strikers[0], { proj: laser }).amount, 1, 'its other hits');
near(hit({ isFighter: true, strike: { taken: 1.5 } }, pilot, { proj: laser }).amount, 15, 'its bombers are easier to shoot down');

setStrike([squadron], { Hits: 2 });
const held = makeShip();
setDefense(held, { Least_Hull: 0.95, Strike_Share: 0.8 });
near(hit(held, strikers[0], { proj: torpedo }).amount * 0.5, 50, 'no more than the hull can lose');
assert(strikers[0].strike.left > 0.125, 'the rest is kept');
const parts = makeShip();
setDefense(parts, { Strike_Share: 1, Strike_Hardpoints: [1, 2] });
parts.hardpoints[0].alive = false;
const aimed = hit(parts, strikers[1], { proj: torpedo });
assert.equal(aimed.options.hp.route, parts.hardpoints[1], 'a strike goes on to the next hardpoint');
near(aimed.amount * 0.5, 25, 'an eighth of both');
setDefense(parts, { Strike_Share: 0.5, Strike_Hardpoints: [], Person_Hit: 0.1 });
near(hit(parts, { ...bomber, pilot: { person: true } }, { proj: torpedo }).amount * 0.5, 50, 'a missile of a person');

// ---- settings left to chance ----
const mode = (await gameModes()).find(({ id }) => id === 'RAID');
const [entry] = await withChoices([modeSetup(mode)], () => 0.5);
assert.equal(entry.settings.Goal, 2);
assert.equal((await withChoices([{ id: mode.id, settings: { Goal: 3 } }]))[0].settings.Goal, 3, 'a choice of the player stays');
assert.equal(entry.settings.Hour, 3, 'a choice on its first word is left to chance');
assert.equal((await withChoices([{ id: mode.id, settings: { Hour: 2 } }]))[0].settings.Hour, 2, 'on another it stays');

// ---- the loading screen ----
const about = (settings, humanTeam, where = { planet: 'The Maw', map: 'Map' }) => briefingFor(
  { modes: [{ id: mode.id, settings }], teamFactions: ['REBEL', 'EMPIRE'], players: [{ human: true, team: humanTeam }] }, [mode], where, () => 0);
assert.deepEqual(about({ Goal: 1, Holds: false }, 0), { title: 'Raid at the Maw', text: 'An Imperial ship is near the Maw. Leave the Rebel base.' });
assert.deepEqual(about({ Goal: 1, Holds: true }, 1, { map: 'Map' }), { title: 'Raid at Map', text: 'A Rebel ship is in deep space. Leave the Imperial base.' });
assert.equal(about({ Goal: 1, Holds: false }, 1).text, 'Rebel craft have found us.');
assert.equal(about({ Goal: 2, Holds: false }, 0), null, 'nothing to say leaves the screen as it is');
// more than two sides
const several = {
  id: 'Several',
  pages: [],
  briefings: {
    sides: [
      { factions: ['REBEL'], word: 'Rebel' },
      { factions: ['EMPIRE'], word: 'Imperial' }
    ],
    titles: [],
    texts: [{ text: 'With {own} craft against {an enemy} fleet.', when: [[['Team', '3']]] }]
  }
};
const amongMany = (...teamFactions) =>
  briefingFor(
    { modes: [{ id: 'Several', settings: {} }], teamFactions, players: [{ human: true, team: 2 }] },
    [several],
    { map: 'Map' },
    () => 0
  ).text;
assert.equal(amongMany('REBEL', 'REBEL', 'EMPIRE'), 'With Imperial craft against a Rebel fleet.');
assert.equal(amongMany('REBEL', 'EMPIRE', 'EMPIRE'), 'With Imperial craft against an enemy fleet.');
const words = where => briefingFor({ modes: [{ id: 'Words', settings: {} }], teamFactions: ['REBEL', 'EMPIRE'], players: [{ human: true, team: 0 }] }, [{ id: 'Words', pages: [], briefings: { sides: [], titles: [], texts: [{ text: 'A base {on}.', when: [] }] } }], where, () => 0)?.text;
assert.equal(words({ planet: 'The Maw' }), 'A base on the Maw.');
assert.equal(words({ map: 'Map' }), 'A base on the planet below.');
console.log('deep strike options ok');
