// Which units fight in Battlefront: the limits from the mode's XML, and the Lua rules that choose replacements, roles and
// what a hero asks.
import assert from 'node:assert/strict';
import { serveMods } from './front-rules.mjs';

const sliders = new Map([['optShooterCap', { value: 80 }], ['optShooterVehicles', { value: 31 }]]);
const page = { getElementById: id => sliders.get(id) || null };
serveMods(new Map([
  ['DATA\\XML\\MODES\\HORDE.XML', `<Game_Modes><Game_Mode Name="Horde"><Lua_Script>Modes/Horde</Lua_Script><Direct_Control>Yes</Direct_Control>
    <Force_Limits><Limit Kind="Soldier" Amount="30" /></Force_Limits></Game_Mode></Game_Modes>`],
  ['DATA\\SCRIPTS\\MODES\\HORDE.LUA', `
function On_Battle_Start()
  local players = Battle.Get_Players()
  Reinforcements.Set_Limit("Soldier", 90, players[1])
  Reinforcements.Set_Limit("Vehicle", -1)
  Reinforcements.Set_Available("Sniper", false)
  Reinforcements.Set_Available("Tank", false, players[2])
end
function On_Choose_Unit(player, choices)
  for i, choice in ipairs(choices) do if choice.Type.Get_Name() == "CLONE" then return i end end
end
function On_Choose_Role(soldier) return "Heavy" end`]
]));
const { ScriptHost } = await import('../public/js/game/scripts.js');
const { ModeHost } = await import('../public/js/game/modehost.js');
const { ForceRules, NO_RULES } = await import('../public/js/game/forcerules.js');
const { ControlScreens } = await import('../public/js/game/controlscreens.js');
const { ControlRules } = await import('../public/js/game/controlrules.js');
const { withControlRules } = await import('../public/js/game/gamemodes.js');
globalThis.document = page;

const typeNamed = name => ({ name, str: () => '', num: () => 0, has: () => false });
async function battle({ id, campaign, land = true, fleets = [0, 0], power = [0, 0] } = {}) {
  const setup = { controlRules: id, campaign };
  setup.modes = await withControlRules(setup);
  const players = [0, 1].map(side => ({ id: side, team: { id: side + 5, players: [] }, factionName: 'SIDE' + side, faction: { name: 'SIDE' + side }, upgrades: new Set() }));
  const rules = await ForceRules.of(setup);
  const w = { sidePlayers: players, team: [5, 6], beaten: new Set(), points: [], transports: [], units: [], forceRules: rules, controlScreens: new ControlScreens(), controlRules: new ControlRules() };
  const world = { time: 0, units: [], squads: [], players, teams: players.map(player => player.team), viewer: players[0], reveals: [], projectiles: [], onEvent() {}, ...(land ? { w } : { forceRules: rules, controlScreens: new ControlScreens(), controlRules: new ControlRules() }) };
  const shooter = { world: w, tickets: [9, 9], ticketStart: 9, announceTo() {}, standing: () => 1, arriving: () => false, grantTickets() {}, spend() {}, vehiclePower: side => power[side] };
  const director = { reserve: () => 9, grant() {}, flying: () => 1, fleetValue: team => fleets[team.id - 5] };
  const game = { land, world, map: {}, setup, human: players[0], ais: [], ...(land ? { shooter } : { spaceShooter: { director } }) };
  // loading the scripts asks for a page of its own
  delete globalThis.document;
  const host = await ScriptHost.create(game);
  globalThis.document = page;
  host.modes = await ModeHost.create(host, setup);
  host.modes.update();
  const clean = () => assert.equal(host.errors.size, 0, [...host.errors].join('\n'));
  clean();
  return { rules, modes: host.modes, world, players, clean };
}

// the limits come from the settings, and follow a slider moved during the battle
{
  const { rules, modes, world } = await battle();
  assert.deepEqual(['Soldier', 'Vehicle', 'Fighter', 'Frigate', 'Capital'].map(kind => rules.limit(kind, 0)), [80, Infinity, 50, 4, 2]);
  sliders.get('optShooterVehicles').value = 3;
  world.time = 2;
  modes.update();
  assert.equal(rules.limit('Vehicle', 1), 3);
  assert.equal(modes.running[0].settings.Vehicles, 3);
  assert.deepEqual(rules.hero, { points: 1500, drain: 1 / 150, regain: 0.08 });
  assert.equal(NO_RULES.limit('Soldier', 0), 50);
}
assert.equal((await battle({ campaign: {} })).rules.hero.points, 0, 'a conquest hero is already paid for');

const share = (modes, player, choices, rounds = 6000) => {
  const counts = choices.map(() => 0);
  for (let i = 0; i < rounds; i++) counts[modes.chooseUnit(player, choices)]++;
  return counts.map(count => count / rounds);
};
const near = (found, expected, what) => found.forEach((value, i) => assert(Math.abs(value - expected[i]) < 0.03, `${what}: ${found.map(v => v.toFixed(3))}, expected ${expected}`));
const soldier = (name, Cost, Range, more) => ({ Type: typeNamed(name), Kind: 'Soldier', Cost, Range, ...more });
const vehicle = (name, Power) => ({ Type: typeNamed(name), Kind: 'Vehicle', Cost: 300, Range: 300, Power });

// land: 12% vehicles, each kind as often as the others, 20% specialists, no melee soldier while there is a ranged one
{
  const { modes, players, clean } = await battle();
  const feet = [soldier('Trooper', 20, 200), soldier('Officer', 80, 200), soldier('Wookiee', 20, 20)];
  near(share(modes, players[0], feet), [0.8, 0.2, 0], 'soldiers');
  near(share(modes, players[0], [soldier('Wookiee', 20, 20)], 50), [1], 'only melee');
  near(share(modes, players[0], [...feet, vehicle('Scout', 70), vehicle('Tank', 200), vehicle('Walker', 600)]), [0.704, 0.176, 0, 0.04, 0.04, 0.04], 'with vehicles');
  near(share(modes, players[0], [soldier('Trooper', 20, 200), vehicle('Walker', 600)]), [0.88, 0.12], 'one kind of vehicle');
  near(share(modes, players[0], [soldier('A', 0, 200, { Reserve: 30 }), soldier('B', 0, 200, { Reserve: 10 }), soldier('C', 0, 20, { Reserve: 0 })]), [0.75, 0.25, 0], 'companies');
  clean();
}

// land: the side with the weaker vehicles gets them more often, within limits, and a new kind comes before the known ones
{
  const kinds = [soldier('Trooper', 20, 200), vehicle('Tank', 200)];
  const { modes, players, clean } = await battle({ power: [0, 200] });
  near(share(modes, players[0], kinds), [0.64, 0.36], 'weaker vehicles');
  // one of the only kind, then none until the enemy has caught up
  assert.equal(Array.from({ length: 2000 }, () => modes.chooseUnit(players[1], kinds)).filter(chosen => chosen === 1).length, 1);
  const next = choices => {
    for (;;) {
      const chosen = choices[modes.chooseUnit(players[0], choices)];
      if (chosen.Kind === 'Vehicle') return chosen.Type.name;
    }
  };
  const known = [soldier('Trooper', 20, 200), vehicle('Bike', 40), vehicle('Crawler', 70)];
  next(known);
  next(known);
  assert.equal(next([...known, vehicle('Walker', 600)]), 'Walker');
  clean();
}

// space: mostly cheap ships, but the dearer half for a side that is behind
{
  const ships = [100, 800, 3200].map((Cost, i) => ({ Type: typeNamed('Ship' + i), Kind: 'Frigate', Cost }));
  const root = Math.SQRT2 * 10;
  const even = [1 / root, 1 / Math.sqrt(800), 1 / Math.sqrt(3200)], sum = even.reduce((a, b) => a + b, 0);
  near(share((await battle({ land: false, fleets: [900, 1000] })).modes, (await battle({ land: false })).players[0], ships), even.map(v => v / sum), 'level fleets');
  const { modes, players, clean } = await battle({ land: false, fleets: [800, 1000] });
  near(share(modes, players[0], ships), [0, 1 / 3, 2 / 3], 'behind');
  near(share(modes, players[1], ships), even.map(v => v / sum), 'ahead');
  clean();
}

// roles
{
  const { modes, clean } = await battle();
  const unit = (Health, Firepower, Range, Launcher = false) => ({ Type: typeNamed('U'), Health, Firepower, Range, Launcher });
  const side = [unit(100, 10, 200), unit(100, 10, 260), unit(170, 10, 200), unit(100, 19, 200), unit(100, 10, 400, true), unit(100, 10, 200)];
  assert.deepEqual(side.map(one => modes.chooseRole(one, side)), ['Trooper', 'Scout', 'Heavy', 'Heavy', 'Rocket', 'Trooper']);
  assert.equal(modes.chooseRole(side[2], [side[2]]), 'Trooper', 'alone there is nothing to stand out from');
  clean();
}

// the vehicles a team has: craft from the space battle over the ground, heroes and soldiers do not count
{
  const { Shooter } = await import('../public/js/game/shooter.js');
  const type = (power, more) => ({ ...typeNamed('T' + power), num: key => (key === 'AI_Combat_Power' ? power : 0), ...more });
  const unit = (side, power, more, typeMore) => ({ side, speed: 1, type: type(power, typeMore), ...more });
  const shooter = Object.assign(Object.create(Shooter.prototype), {
    game: { factions: ['A', 'B', 'A'] }, powerComing: [0, 50], isHeroType: one => !!one.hero,
    world: { ally: (a, b) => a % 2 === b % 2, units: [unit(0, 600), unit(2, 200), unit(0, 900, {}, { orbitSpace: true }), unit(0, 900, {}, { hero: true }), unit(0, 900, { foot: true }), unit(0, 900, { dead: true }), unit(1, 70)] }
  });
  assert.deepEqual([0, 1, 2].map(side => shooter.vehiclePower(side)), [400, 120, 400]);
}

// a card of an earlier list, as the deploy screen keeps it, still gets its role
{
  const { Shooter } = await import('../public/js/game/shooter.js');
  const { modes, clean, rules } = await battle();
  const typeOf = (name, health) => ({ ...typeNamed(name), num: key => (key === 'Tactical_Health' ? health : 0) });
  const [light, heavy] = [typeOf('Light', 100), typeOf('Heavy', 400)];
  const shooter = Object.assign(Object.create(Shooter.prototype), { roles: new Map(), world: { units: [], forceRules: rules }, game: { scripts: { host: { modes } } } });
  const list = () => [light, light, heavy].map(unit => ({ unit, foot: true }));
  const [, , card] = list();
  assert.equal(shooter.roleOf(card, list()), 'heavy');
  assert.equal(shooter.roleOf({ unit: light, foot: true }, []), 'trooper');
  clean();
}

// another mod: limits per player, units it leaves out, a choice of its own, and what the other players are told
{
  const { rules, modes, players, clean } = await battle({ id: 'HORDE' });
  assert.deepEqual([rules.limit('Soldier', 0), rules.limit('Soldier', 1), rules.limit('Vehicle', 0), rules.limit('Fighter', 5)], [90, 30, Infinity, 50]);
  assert(!rules.allows(0, typeNamed('Sniper')) && rules.allows(0, typeNamed('Tank')) && !rules.allows(1, null, typeNamed('Tank')) && rules.allows(1, typeNamed('Clone')));
  assert.equal(modes.chooseUnit(players[0], [soldier('Droid', 1, 200), soldier('Clone', 1, 200)]), 1);
  assert.equal(modes.chooseUnit(players[0], [soldier('Droid', 1, 200)]), -1);
  const client = new ForceRules();
  client.takeNet(JSON.parse(JSON.stringify(rules.netRows(new Map([[typeNamed('Clone'), 'heavy']])))));
  assert.deepEqual([client.limit('Soldier', 0), client.limit('Soldier', 1), client.limit('Vehicle', 1), client.roles.get('Clone'), client.allows(1, typeNamed('Tank'))], [90, 30, Infinity, 'heavy', false]);
  client.takeNet({ L: 'x', H: [1], R: [3], X: 4 });
  assert.equal(client.limit('Soldier', 0), 90);
  clean();
  assert.throws(() => rules.setLimit('Soldiers', 3), /no kind of unit/);
}

// what a choice costs
{
  const { modes, players } = await battle();
  const choices = [...Array(12)].map((_, i) => soldier('S' + i, 20 + i * 10, 200)).concat([...Array(8)].map((_, i) => vehicle('V' + i, 200 * i)));
  const from = performance.now();
  for (let i = 0; i < 1000; i++) modes.chooseUnit(players[0], choices);
  console.log(`battlefront units ok, ${((performance.now() - from) / 1000).toFixed(3)} ms for a choice from 20`);
}
