import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { openGame } from './megfs.mjs';
import { db } from '../public/js/gamedata.js';

const MATCHUPS = ['Rebel,Empire', 'Empire,Rebel', 'Rebel,Rebel', 'Empire,Empire'],
  BATTLES_AT_ONCE = 6,
  LEAST_DISTANCE = 1000;
const runFile = promisify(execFile);

// The land harness opens the Star Wars Empire at War install with the expansion disabled.
function runBattle(...options) {
  const harness = fileURLToPath(new URL('./test-lockstep-land.mjs', import.meta.url));
  return runFile(process.execPath, [harness, '--child', '--battlefront-start', ...options], { maxBuffer: 16 << 20 });
}

// Both sides need a base, a reinforcement point and an army on the map, away from the enemy's.
function checkStart(report) {
  const battle = `${report.map} ${report.sides.join(' against ')}`;
  assert.ok(report.distance > LEAST_DISTANCE, `${battle}: the armies start ${Math.round(report.distance)} apart`);
  for (const [side, start] of report.starts.entries()) {
    const who = `${battle}, side ${side}`;
    assert.ok(start.commandCenter, `${who} has no command center`);
    assert.ok(start.reinforcementPoints > 0, `${who} has no reinforcement point`);
    assert.ok(start.troops > 0, `${who} has no troops`);
    assert.equal(start.troopsOutside, 0, `${who} has troops outside the playable area`);
    assert.ok(start.buildings.length > 1, `${who} has no base buildings`);
    assert.ok(start.sites > start.buildings.length, `${who} has no free build sites`);
    assert.deepEqual(start.foreignBuildings, [], `${who} has buildings of another faction`);
  }
}

// In a same-faction match each area has as many base buildings and build sites as with its own faction.
function checkSameFaction(report, normal) {
  const bases = battle => battle.starts.map(start => `${start.buildings.length} of ${start.sites}`).sort();
  assert.deepEqual(bases(report), bases(normal), `${report.map}: ${report.sides.join(' against ')} has other bases than ${normal.sides.join(' against ')}`);
}

async function checkAllStarts() {
  const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), [], { expansion: false });
  const maps = [...archive.index.keys()].map(name => /(_MP_LAND_[^\\]*)\.TED$/i.exec(name)?.[1]).filter(Boolean).sort();
  assert.equal(maps.length, 15);
  const waiting = maps.flatMap(map => MATCHUPS.map(sides => ({ map, sides }))),
    reports = new Map();
  const work = async () => {
    for (let battle; (battle = waiting.shift()); ) {
      const { stdout } = await runBattle('--start-report', '--map', battle.map, '--sides', battle.sides);
      const line = stdout.split('\n').find(text => text.startsWith('{"result"'));
      assert.ok(line, `${battle.map} ${battle.sides} gave no result`);
      reports.set(`${battle.map} ${battle.sides}`, JSON.parse(line).result);
    }
  };
  await Promise.all(Array.from({ length: BATTLES_AT_ONCE }, work));
  for (const map of maps) {
    const [normal, reversed, ...sameFaction] = MATCHUPS.map(sides => reports.get(`${map} ${sides}`));
    for (const report of [normal, reversed, ...sameFaction]) checkStart(report);
    assert.deepEqual(reversed.starts, [...normal.starts].reverse(), `${map} starts differ when the sides are swapped`);
    for (const report of sameFaction) checkSameFaction(report, normal);
  }
  console.log(`Both sides start with a base, a reinforcement point and an army on ${maps.length} Empire at War land maps, also with the same faction`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runBattle('--map', '_MP_LAND_BOTHAWUI');
  console.log('Bothawui armies start apart and both receive shuttle reinforcements');
  await checkAllStarts();
}

// What each side of a battle starts with, for the checks above.
export function startReport(game) {
  const { world, shooter } = game;
  const armies = [0, 1].map(side => world.units.filter(unit => unit.side === side && !unit.structure && !unit.dead));
  const starts = armies.map((troops, side) => {
    const sites = world.sites.filter(site => site.base && site.side === side),
      buildings = sites.filter(site => site.structure).map(site => site.structure.type);
    const own = type => type.list('Affiliation').some(name => name.toUpperCase() === world.factions[side].toUpperCase());
    return {
      commandCenter: !!shooter.hq(side),
      reinforcementPoints: world.points.filter(point => point.reinforce && point.side === side).length,
      sites: sites.length,
      buildings: buildings.map(type => type.name).sort(),
      foreignBuildings: buildings.filter(type => !own(type)).map(type => type.name),
      troops: troops.length,
      troopsOutside: troops.filter(unit => !world.inPlay(unit.x, unit.y)).length
    };
  });
  let distance = Infinity;
  for (const unit of armies[0]) for (const enemy of armies[1]) distance = Math.min(distance, Math.hypot(unit.x - enemy.x, unit.y - enemy.y));
  return { map: game.map.file, sides: world.factions.slice(0, 2), distance, starts };
}

export async function checkBattlefrontStart(game) {
  const { world, shooter } = game;
  assert.equal(game.map.file.toUpperCase(), '_MP_LAND_BOTHAWUI.TED');
  const sides = [0, 1];
  const points = sides.map(side => world.points.find(point => point.reinforce && point.side === side));
  assert.equal(world.points.filter(point => point.reinforce && point.side < 0).length, 2);
  const troops = side => world.units.filter(unit => unit.side === side && !unit.structure && !unit.dead);
  const initial = sides.map(side => troops(side).length);
  for (const side of sides) {
    assert.ok(shooter.hq(side));
    assert.ok(points[side]);
    assert.ok(initial[side] > 0);
    for (const unit of troops(side)) {
      const distance = point => Math.hypot(unit.x - point.x, unit.y - point.y);
      assert.ok(distance(points[side]) < distance(points[1 - side]));
    }
    assert.ok(shooter.respawnOne(side));
  }
  for (let i = 0; i < 1200; i++) {
    world.time += 1 / 30;
    shooter.waves.step();
    world.updateTransports(1 / 30);
    if (i % 15 === 0) await new Promise(resolve => setTimeout(resolve, 5));
  }
  for (const side of sides) assert.ok(troops(side).length > initial[side]);

  // Both sides research through the normal production queue before stronger units can respawn: the computer's with
  // scripted command active and no mining goals, and the player's by itself.
  assert.ok(game.players[0].human && !game.players[1].human);
  game.ai[1].led = true;
  for (const side of sides) checkResearch(game, side);
  await checkVehicles(game);
}

function checkResearch(game, enemy) {
  const { world, shooter } = game,
    think = () => game.stepBattlefrontTech(3);
  const initialCompanies = new Set(shooter.classes(enemy, true).map(card => card.company.name));
  const credits = world.credits[enemy];
  world.credits[enemy] = 0;
  think();
  const queue = world.queues[enemy].upgrades;
  assert.equal(queue.length, 0);
  world.credits[enemy] = credits;
  think();
  think();
  assert.equal(queue.length, 1);
  const research = queue[0];
  assert.ok(research.type.bool('Tactical_Build_Increments_Tech_Level'));
  assert.ok(world.credits[enemy] < credits);
  assert.ok(!world.owned[enemy].has(research.type.name));
  world.updateEconomy(research.left);
  assert.ok(world.owned[enemy].has(research.type.name));
  assert.ok(shooter.classes(enemy, true).some(card => !initialCompanies.has(card.company.name)));
}

// With every tech level each side sends all its vehicles in turn, the AT-AT too, and none again before the others came.
async function checkVehicles(game) {
  const { world, shooter } = game;
  for (const type of db.types.values()) if (type.bool('Tactical_Build_Increments_Tech_Level')) for (const owned of world.owned) owned.add(type.name);
  for (const side of [0, 1]) {
    const cars = shooter.classes(side, true).filter(card => !card.foot && !card.hero && !card.heroSpawn),
      feet = shooter.classes(side, true).filter(card => card.foot && !card.hero && !card.heroSpawn);
    // neither side is ahead
    shooter.vehiclePower = () => 0;
    const names = new Set(cars.map(card => card.unit.name)),
      sent = [];
    for (let i = 0; sent.length < names.size * 4 && i < 5000; i++) {
      const card = shooter.chooseUnit(side, feet, cars);
      if (!card.foot) sent.push(card.unit.name);
    }
    assert.ok(names.size > 3, `${world.factions[side]} has ${names.size} kinds of vehicles`);
    // the first round may have begun before
    for (const name of names) {
      const times = sent.filter(other => other === name).length;
      assert.ok(times >= 3 && times <= 5, `${world.factions[side]} sent ${name} ${times} times in 4 rounds`);
    }
    if (/empire/i.test(world.factions[side])) assert.ok(names.has('AT_AT_Walker'));
  }
}
