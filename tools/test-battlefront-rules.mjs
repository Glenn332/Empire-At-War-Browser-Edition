// The Lua rules of Battlefront on the game's own ticket counts: what a loss or a replacement costs, how posts drain the
// other teams, and when a team is beaten.
import assert from 'node:assert/strict';
import { serveMods } from './front-rules.mjs';

const own = `
function On_Battle_Start() Reinforcements.Set(Battle.Get_Players()[1], 7) end
function On_Casualty(player, kind, type) Reinforcements.Take(player, 3) end`;
serveMods(new Map([
  ['DATA\\XML\\MODES\\DUEL.XML', '<Game_Modes><Game_Mode Name="Duel"><Lua_Script>Modes/Duel</Lua_Script><Direct_Control>Yes</Direct_Control></Game_Mode></Game_Modes>'],
  ['DATA\\SCRIPTS\\MODES\\DUEL.LUA', own]
]));
const { ScriptHost } = await import('../public/js/game/scripts.js');
const { ModeHost } = await import('../public/js/game/modehost.js');
const { controlModes, withControlRules } = await import('../public/js/game/gamemodes.js');
const { Shooter } = await import('../public/js/game/shooter.js');
const { ForceRules } = await import('../public/js/game/forcerules.js');
const { ControlScreens } = await import('../public/js/game/controlscreens.js');
const { ControlRules } = await import('../public/js/game/controlrules.js');
const { SpaceDirector } = await import('../public/js/game/spacefleet.js');

const type = { name: 'Trooper', str: () => '', has: () => false };
const playersOf = teams => {
  const shared = new Map(teams.map(id => [id, { id, players: [], defeated: false }]));
  return teams.map((id, side) => ({ id: side, team: shared.get(id), factionName: 'SIDE' + side, faction: { name: 'SIDE' + side }, upgrades: new Set() }));
};
async function start(game, id, settings) {
  const host = await ScriptHost.create(game);
  host.modes = await ModeHost.create(host, { modes: [{ id, settings }] });
  assert(host.modes, [...host.errors].join('\n'));
  const step = time => {
    host.world.time = time;
    if (host.world.w) host.world.w.time = time;
    host.modes.update();
    assert.equal(host.errors.size, 0, [...host.errors].join('\n'));
  };
  return { host, step };
}

async function land({ teams = [0, 1], settings, id = 'BATTLEFRONT', campaign, cutOff = () => false } = {}) {
  const sidePlayers = playersOf(teams);
  const w = { time: 0, team: teams, units: [], transports: [], points: [], beaten: new Set(), sidePlayers, ally: (a, b) => teams[a] === teams[b], planetary: { cutOff }, forceRules: new ForceRules(), controlScreens: new ControlScreens(), controlRules: new ControlRules() };
  const shooter = Object.assign(Object.create(Shooter.prototype), {
    world: w, tickets: null, ticketStart: 1, casualty: null, companyLives: 0, finalStand: false, spawningN: [], conquest: null, ticketBar() {}, announce() {}
  });
  const world = { time: 0, w, units: [], squads: [], players: sidePlayers, viewer: sidePlayers[0], reveals: [], projectiles: [], onEvent() {} };
  const game = { land: true, world, map: {}, setup: { campaign }, human: sidePlayers[0], ais: [], shooter };
  const { host, step } = await start(game, id, settings);
  shooter.game = { setup: { campaign }, factions: teams.map(team => 'SIDE' + team), scripts: { host } };
  host.modes.open();
  const soldier = (side, more) => {
    const unit = { side, speed: 5, foot: true, type, ...more };
    w.units.push(unit);
    return unit;
  };
  const fall = unit => {
    unit.dead = true;
    shooter.reportCasualty(unit);
  };
  return { w, shooter, step, soldier, fall };
}

// the tickets are there before anyone can deploy, and a loss costs its team
{
  const { shooter, soldier, fall } = await land({ teams: [0, 1, 1], settings: { Land_Tickets: 150 } });
  assert.deepEqual(shooter.tickets, [150, 150, 150]);
  assert.equal(shooter.ticketStart, 150);
  fall(soldier(0));
  fall(soldier(2, { foot: false }));
  shooter.reportCasualty({ side: 0, foot: false, structure: true, type });
  shooter.reportCasualty({ side: -1, foot: true, type });
  assert.deepEqual(shooter.tickets, [149, 148, 148], 'allies share their tickets, structures and natives cost nothing');
}

// more than half the posts drain the other teams every 5 s, but not a force cut off from orbit
{
  let closed = false;
  const { w, shooter, step, soldier } = await land({ settings: { Land_Tickets: 100 }, cutOff: side => closed && side === 0 });
  soldier(0);
  soldier(1);
  w.points = [{ side: 0 }, { side: 1 }, { side: -1 }];
  step(0);
  assert.deepEqual(shooter.tickets, [100, 100]);
  w.points = [{ side: 1 }, { side: 1 }, { side: 0 }, { side: 0, locked: true }];
  for (let time = 1; time <= 10; time++) step(time);
  assert.deepEqual(shooter.tickets, [98, 100]);
  closed = true;
  for (let time = 11; time <= 20; time++) step(time);
  assert.deepEqual(shooter.tickets, [98, 100]);
}

// out of tickets: a team falls with its last unit, unless another is on its way down
{
  const { w, shooter, step, soldier, fall } = await land({ settings: { Land_Tickets: 1 } });
  const last = soldier(0);
  soldier(1);
  step(0);
  assert(!shooter.finalStand);
  fall(last);
  w.transports.push({ side: 0, stage: 'land' });
  step(1);
  assert(shooter.finalStand && !w.beaten.size);
  w.transports.length = 0;
  shooter.spawningN[0] = 1;
  step(2);
  assert(!w.beaten.size);
  shooter.spawningN[0] = 0;
  step(3);
  assert.deepEqual([w.winner, w.loser], [1, 0]);
}

// after 90 s the team with fewer units falls; one cut off from orbit fights to the last
for (const closed of [false, true]) {
  const { w, shooter, step, soldier } = await land({ settings: { Land_Tickets: 5 }, cutOff: side => closed && side === 1 });
  soldier(0);
  soldier(0);
  soldier(1);
  shooter.setTickets(0, 0);
  shooter.setTickets(1, 0);
  for (let time = 0; time < 90; time++) step(time);
  assert(!w.beaten.size);
  step(90);
  assert.equal(w.winner, closed ? 1 : 0);
}

// new reinforcements stop the clock, and three teams go one at a time
{
  const { w, shooter, step, soldier, fall } = await land({ teams: [0, 1, 2], settings: { Land_Tickets: 5 } });
  const units = [soldier(0), soldier(1), soldier(2)];
  shooter.setTickets(0, 0);
  for (let time = 0; time < 80; time++) step(time);
  shooter.setTickets(0, 4);
  step(80);
  assert(!shooter.finalStand);
  shooter.setTickets(0, 0);
  for (let time = 81; time < 170; time++) step(time);
  assert(!w.beaten.size);
  step(171);
  assert.deepEqual([[...w.beaten], w.winner], [[0], undefined]);
  shooter.setTickets(1, 0);
  fall(units[1]);
  step(172);
  assert.equal(w.winner, 2);
}

// Galactic Conquest: the company of the fallen soldier pays, and the setting says what a soldier is worth
{
  const { w, shooter, soldier, fall } = await land({ settings: { Land_Tickets: 150, Conquest_Tickets: 35 }, campaign: { attacker: { side: 0 }, defender: { side: 1 } } });
  assert.equal(shooter.conquestMult(), 3.5);
  const fallen = soldier(0);
  shooter.crewed = new Set();
  shooter.incomingVehicles = () => 0;
  shooter.conquest = { ready: true, byUnit: new WeakMap([[fallen, 'b']]), pools: new Map([['a', { side: 0, lives: 40 }], ['b', { side: 0, lives: 10 }], ['c', { side: 1, lives: 20 }]]) };
  w.planetary = null;
  shooter.conquestTally();
  assert.deepEqual(shooter.tickets, [50, 20]);
  fall(fallen);
  assert.equal(shooter.conquest.pools.get('b').lives, 9);
  shooter.spend(0, 1);
  assert.equal(shooter.conquest.pools.get('a').lives, 39);
  assert.deepEqual(shooter.tickets, [48, 20]);
}

// Galactic Conquest: a side whose only unit is a hero has no reinforcements from the start. It is beaten when the hero
// falls, not when a clock runs out, whether it attacks or defends.
for (const lone of [0, 1]) {
  const { w, shooter, step, soldier, fall } = await land({ settings: { Land_Tickets: 150, Conquest_Tickets: 20 }, campaign: { attacker: { side: 0 }, defender: { side: 1 } } });
  const hero = soldier(lone);
  soldier(1 - lone);
  shooter.setTickets(lone, 0);
  shooter.setTickets(1 - lone, 43);
  for (let time = 0; time <= 600; time++) step(time);
  assert(!w.beaten.size && w.winner === undefined);
  fall(hero);
  step(601);
  assert.deepEqual([w.winner, w.loser], [1 - lone, lone]);
}

// space: craft that fill the ranks are free, replacements and warships are not
async function space(campaign) {
  const players = playersOf([0, 1]);
  const world = {
    time: 0, units: [], squads: [], players, teams: players.map(player => player.team), viewer: players[0], reveals: [], projectiles: [], forceRules: new ForceRules(), controlScreens: new ControlScreens(), controlRules: new ControlRules(), onEvent() {},
    checkVictory(team) { team.defeated = true; this.winner = this.teams.find(other => !other.defeated); }
  };
  const game = { world, map: {}, setup: { campaign }, human: players[0], ais: [] };
  const director = Object.assign(Object.create(SpaceDirector.prototype), { w: world, game, granted: new Map(), started: new Map(), sides: null, conquest: !!campaign });
  game.spaceShooter = { director };
  const { host, step } = await start(game, 'BATTLEFRONT', { Space_Tickets: 200 });
  game.scripts = host;
  step(0);
  director.sides = new Map(players.map(player => [player.team, { team: player.team, players: [player], tickets: director.granted.get(player.team) ?? 0, full: false }]));
  const craft = player => {
    const unit = { player, isMobile: true, isFighter: true, type: { behaviors: () => new Set() } };
    world.units.push(unit);
    return unit;
  };
  return { world, director, step, craft, players, sides: [...director.sides.values()] };
}
{
  const { world, director, step, craft, players, sides } = await space();
  assert.deepEqual(sides.map(side => side.tickets), [200, 200]);
  director.reportReinforced(sides[0], 'FIGHTER', 3);
  assert.equal(sides[0].tickets, 200);
  sides[0].full = true;
  director.reportReinforced(sides[0], 'FIGHTER', 3);
  for (const size of ['CORVETTE', 'FRIGATE', 'CAPITAL', 'SUPER']) director.reportReinforced(sides[1], size, 1);
  assert.deepEqual(sides.map(side => side.tickets), [197, 200 - 3 - 6 - 12 - 25]);
  director.grant(players[1].team, 0);
  const last = craft(players[1]);
  step(1);
  assert(!world.winner);
  last.dead = true;
  step(2);
  assert(!world.winner, 'with nothing flying on either side the stations decide');
  craft(players[0]);
  step(3);
  assert.equal(world.winner, players[0].team);
}
{
  const { world, step, craft, players, sides } = await space({});
  assert.deepEqual(sides.map(side => side.tickets), [0, 0], 'a conquest counts its fleets');
  craft(players[0]);
  step(1);
  assert(!world.winner);
}

// any mod can bring rules of its own
{
  assert.deepEqual((await controlModes()).map(mode => mode.id).sort(), ['BATTLEFRONT', 'DUEL']);
  assert.deepEqual((await withControlRules({ controlRules: 'DUEL' })).map(mode => mode.id), ['DUEL']);
  const [rules] = await withControlRules({});
  assert.deepEqual([rules.id, rules.settings.Land_Tickets, rules.settings.Space_Tickets, rules.settings.Conquest_Tickets], ['BATTLEFRONT', 150, 1200, 20]);
  const { shooter, soldier, fall } = await land({ id: 'DUEL' });
  assert.deepEqual(shooter.tickets, [7, 0]);
  fall(soldier(0));
  assert.deepEqual(shooter.tickets, [4, 0]);
}
console.log('battlefront rules ok');
