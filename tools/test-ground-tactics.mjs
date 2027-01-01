import assert from 'node:assert/strict';
import { Shooter } from '../public/js/game/shooter.js';
import { GroundTactics } from '../public/js/game/groundtactics.js';
import { db } from '../public/js/gamedata.js';
import { CAT } from '../public/js/game/projflight.js';
import { battlefrontModes } from './battlefront-lua.mjs';

db.constants = { num: (key, fallback) => fallback };
function fixture() {
  const orders = [];
  const world = {
    squads: [], units: [], shots: [], points: [], time: 10, wild: 9,
    ally: (first, second) => first === second,
    targetEnemy: (unit, target) => unit.side !== target.side,
    enemy: (unit, target) => unit.side !== target.side,
    isOpen: () => true, clear: () => true, paceOf: () => 1,
    foesNear: () => world.units, nearestOpen: (x, y) => ({ x, y }),
    route: (fromX, fromY, x, y) => [{ x, y }],
    order(squad, x, y, facing, exact) {
      orders.push({ squad, x, y, exact });
      squad.members[0].path = [{ x, y }];
      return true;
    },
    attack(squad, enemy) { squad.foe = enemy; },
    stop(squad) { squad.members[0].path = []; }
  };
  const shooter = Object.assign(Object.create(Shooter.prototype), {
    world, game: { factions: ['first', 'second'] }, teams: [], teamOf: new Map(), bots: new Map(),
    armorKill: new Map(), crewed: new Set(), vstate: new Map(), carriers: new Map(), offsets: new Map(),
    sees: () => true, meleeOf: () => false, lineOk: () => true, fake: position => position,
    lineClear: () => true, home: () => ({ x: 50, y: 50 }), points: () => [],
    skill: () => ({ cover: 0.6 }), supp: new Map(), reloadOf: new Map(), inWall: () => false,
    aimOf: new Map(), teamN: 0, rapid() {}
  });
  const tactics = shooter.tactics = new GroundTactics(shooter);
  shooter.hook();
  function spawn(foot, properties = {}) {
    const unit = {
      x: 250, y: 250, z: 0, heading: 0, side: 0, health: 100, maxHealth: 100,
      type: { str: name => (name === 'LandBehavior' ? 'GARRISON_UNIT' : ''), list: () => ['INFANTRY'], num: () => 1, has: () => false },
      foot, speed: 80, kind: foot ? 'INFANTRY' : 'VEHICLE', hitRadius: 12, path: [],
      range: 200, baseRange: 200, holder: { visible: true }, ...properties
    };
    const squad = unit.squad = { type: unit.type, members: [unit], side: unit.side, abilities: [] };
    world.units.push(unit);
    world.squads.push(squad);
    if (!foot) {
      squad.crew = { in: {} };
      shooter.crewed.add(squad);
    }
    return unit;
  }
  return { world, shooter, tactics, orders, spawn };
}

{
  const { world, shooter, tactics, spawn } = fixture();
  const scout = spawn(true);
  const foe = spawn(false, { side: 1, x: 380 });
  const state = shooter.newBot(0);
  assert.ok(shooter.combat(scout.squad, scout, state, world.time));
  foe.x = 800;
  assert.equal(tactics.lastContact(scout).x, 380);
  assert.equal(tactics.contacts(0, 17).length, 0);
  shooter.sees = () => false;
  foe.x = 390;
  state.attacker = foe;
  state.attackedAt = world.time;
  assert.equal(shooter.combat(scout.squad, scout, state, world.time), false);
  assert.equal(tactics.contacts(0, 10).length, 0);
}

{
  const { world, shooter, spawn, orders } = fixture();
  const infantry = spawn(true);
  const enemy = spawn(true, { side: 1, x: 380 });
  shooter.lineClear = (first, second) => first !== enemy || second.y < 270;
  shooter.reloadOf.set(infantry, 13);
  shooter.think();
  const state = shooter.bots.get(infantry);
  assert.equal(state.mode, 'cover');
  assert.ok(state.opening && state.until >= 13);
  assert.ok(world.paceOf(infantry) > 1);
  world.time = 13.1;
  infantry.path = [];
  shooter.think();
  assert.ok(orders.filter(order => order.squad === infantry.squad).length >= 2);
}

{
  const { world, shooter, spawn, orders } = fixture();
  const unit = spawn(true);
  world.shots.push({ cat: CAT.GRENADE, aimX: 244, aimY: 250, w: { blastR: 45 } });
  shooter.think();
  assert.ok(orders[0].x > 290);
  unit.squad.held = {};
  world.time += 2;
  shooter.think();
  assert.equal(orders.length, 1);
  assert.equal(world.paceOf(unit), 1);
}

{
  const { world, shooter, spawn, orders } = fixture();
  const lead = spawn(true);
  const wing = spawn(true, { y: 290 });
  const rear = spawn(true, { y: 240, range: 370 });
  world.points.push({ x: 900, y: 250, side: 1, radius: 100 });
  shooter.organize();
  const team = shooter.teamOf.get(lead);
  assert.equal(shooter.tactics.role(rear, team), 'marksman');
  for (const member of team.mates) shooter.bots.set(member, shooter.newBot(0));
  Object.assign(shooter.bots.get(lead), { mode: 'fight', until: 14 });
  shooter.march();
  assert.ok(orders.some(order => order.squad === wing.squad && order.x > wing.x));
  assert.ok(!orders.some(order => order.squad === lead.squad));
  lead.dead = true;
  lead.squad.members = [];
  shooter.organize();
  assert.equal(team.lead, wing);
}

{
  const { world, shooter, spawn, orders } = fixture();
  const vehicle = spawn(false, { hitRadius: 28, range: 500, path: [{ x: 990, y: 250 }] });
  const enemy = spawn(true, { side: 1, x: 635, range: 100 });
  vehicle.guns = [{ target: enemy, range: 500 }];
  shooter.drivers();
  assert.equal(vehicle.path.length, 0);
  world.time += 2;
  shooter.drivers();
  assert.equal(orders.length, 0);
  enemy.dead = true;
  world.time += 2;
  shooter.drivers();
  assert.equal(orders[0].x, 990);
  vehicle.squad.crew.in.remote = {};
  world.time += 5;
  shooter.drivers();
  assert.equal(orders.length, 1);
  assert.ok(!shooter.vstate.has(vehicle.squad));
}

{
  const { world, shooter, spawn, orders } = fixture();
  const artillery = spawn(false, { minRange: 140, range: 500 });
  artillery.target = spawn(true, { x: 325, side: 1 });
  spawn(true, { x: 205 });
  shooter.drivers();
  assert.ok(orders[0].x < artillery.x && Math.abs(orders[0].y - artillery.y) > 10);
  world.time += 4;
  artillery.squad.held = {};
  shooter.drivers();
  assert.equal(orders.length, 1);
}

{
  const { world, shooter, spawn, orders } = fixture();
  const transport = spawn(false, { slots: 1, holds: [], ports: 0 });
  shooter.carriers.set(transport.type, true);
  const passenger = spawn(true);
  const extra = spawn(true);
  world.points.push({ side: 1, x: 850, y: 250 });
  shooter.drivers();
  assert.equal(passenger.inside, transport);
  assert.ok(!extra.inside);
  assert.equal(orders[0].x, 850);
  assert.equal(orders[0].exact, false);
  transport.x = 820;
  shooter.vstate.clear();
  world.isOpen = () => false;
  world.time += 2;
  shooter.drivers();
  assert.equal(passenger.inside, transport);
  world.isOpen = () => true;
  world.time += 5;
  shooter.drivers();
  assert.ok(!passenger.inside && passenger.holder.visible);
  assert.equal(orders.at(-1).x, 50);
}

{
  const { world, shooter, spawn, tactics, orders } = fixture();
  const walker = spawn(false, { minRange: 30, speed: 32, path: [{ x: 800, y: 200 }] });
  walker.type.str = key => key === 'MovementClass' ? 'LargeWalker' : '';
  assert.equal(tactics.vehicleRole(walker), 'walker');
  shooter.drivers();
  world.time += 5;
  shooter.drivers();
  assert.ok(orders.length && orders[0].y !== 200);
  world.time += 2;
  shooter.drivers();
  assert.equal(orders.at(-1).x, 800);
  assert.equal(orders.at(-1).y, 200);
}

{
  const { world, shooter, spawn, tactics } = fixture();
  const calls = [];
  world.useAbility = (squad, kind, target) => {
    calls.push({ squad, kind, target });
    return null;
  };
  const helper = spawn(true);
  helper.abilityKinds = new Set(['TARGETED_REPAIR', 'AREA_EFFECT_HEAL']);
  helper.squad.abilities = [...helper.abilityKinds].map(kind => ({ def: { kind, range: 120 } }));
  const damaged = spawn(false, { health: 48 });
  spawn(true, { health: 55 });
  tactics.scan();
  tactics.support(helper);
  shooter.drivers();
  assert.equal(calls[0].kind, 'AREA_EFFECT_HEAL');
  assert.equal(calls[1].target.unit, damaged);
  helper.squad.held = {};
  world.time += 3;
  shooter.drivers();
  assert.equal(calls.length, 2);
}

// Battles with the orders of the shipped Lua rules.
async function scenario(count) {
  const match = fixture();
  const { world, shooter, spawn } = match;
  const base = { x: 150, y: 210, side: 0, reinforce: true };
  const near = { x: 1050, y: 230, side: 1, reinforce: true };
  const far = { x: 1750, y: 300, side: 1, reinforce: true };
  world.points.push(base, near, far);
  shooter.points = side => world.points.filter(post => post.side === side && post.reinforce);
  shooter.ticketStart = 100;
  shooter.tickets = [100, 100];
  for (let i = 0; i < count; i++) {
    const lead = spawn(true, { x: 200 + i * 40 });
    shooter.teams.push({ n: i + 1, side: 0, lead, mates: [lead] });
  }
  const { clean, host } = await battlefrontModes({ shooter });
  const command = shooter.tactics.command;
  const plan = () => {
    command.update();
    clean();
  };
  return { ...match, base, near, far, command, plan, host };
}

{
  const { command, plan, shooter, near, base } = await scenario(6);
  plan();
  const reserve = shooter.teams.filter(team => team.role === 'defend');
  assert.equal(command.priority.get(0), near);
  assert.deepEqual(reserve.map(team => team.post), [base]);
  assert.ok(shooter.teams.filter(team => team.post === near).length >= 2);
  base.taker = 1;
  plan();
  assert.ok(shooter.teams.filter(team => team.post === base).length >= 3);
  assert.equal(reserve[0].role, 'defend');
  assert.equal(command.priority.get(0), base);
  base.taker = -1;
  shooter.tickets[0] = 15;
  plan();
  assert.ok(shooter.teams.every(team => team.post === near));
}

{
  const { command, plan, shooter, near, far, world } = await scenario(6);
  plan();
  world.time += 13;
  for (let i = 0; i < 3; i++) command.lost({ x: near.x, y: near.y, side: 0 });
  plan();
  // one squad always stays behind, a second one while the side regroups
  const defending = () => shooter.teams.filter(team => team.role === 'defend').length;
  assert.equal(command.priority.get(0), far);
  assert.equal(defending(), 2);
  assert.ok(shooter.teams.every(team => team.post !== near));
  shooter.respawns = [[24, 25, 26]];
  plan();
  assert.equal(defending(), 1);
  world.planetary = { cutOff: () => true };
  plan();
  assert.equal(defending(), 2);
  world.time += 20;
  plan();
  assert.equal(defending(), 1);
}

{
  const { command, plan, shooter, spawn, near, orders, world } = await scenario(2);
  const vehicle = spawn(false, { x: 80 });
  plan();
  const group = command.vehicleGroups.get(vehicle);
  assert.equal(group.post, near);
  assert.equal(group.teams.length, 2);
  assert.equal(command.flank(group.teams[0]), -command.flank(group.teams[1]));
  shooter.drivers();
  assert.equal(orders[0].squad, vehicle.squad);
  assert.ok(orders[0].x < near.x);
  vehicle.squad.held = {};
  plan();
  assert.equal(command.groups.size, 0);
  world.time += 3;
  shooter.drivers();
  assert.equal(orders.length, 1);
  vehicle.squad.held = null;
  plan();
  assert.equal(command.groups.size, 2);
  vehicle.squad.crew.in.remote = {};
  plan();
  assert.equal(command.groups.size, 0);
}

{
  const { command, plan, shooter, spawn, world, near, base } = await scenario(3);
  const walker = spawn(false, { x: 60, speed: 35, v: 30 });
  walker.type.str = key => key === 'MovementClass' ? 'Walker' : '';
  plan();
  const group = command.vehicleGroups.get(walker);
  const team = group.teams[0];
  const waypoint = { x: team.lead.x + 260, y: team.lead.y };
  assert.equal(command.advance(team, team.lead, waypoint).x, team.lead.x + 120);
  walker.v = 0;
  assert.equal(command.advance(team, team.lead, waypoint), waypoint);
  world.reaches = () => false;
  assert.equal(command.follow(walker, {}, world.time), false);
  assert.equal(command.vehicleGroups.size, 0);
  assert.equal(command.groups.size, 0);
  const forward = { x: 900, y: 200, side: 0 };
  assert.equal(command.spawnPoint(0, [base, forward]), forward);
  near.side = 0;
  base.taker = 1;
  plan();
  assert.equal(command.spawnPoint(0, [base, forward]), base);
  shooter.netClient = true;
  const orders = shooter.teams.map(team => team.post);
  near.side = 1;
  command.update();
  assert.deepEqual(shooter.teams.map(team => team.post), orders);
}

{
  const { shooter, world, spawn, orders } = fixture();
  const carrier = spawn(false, { slots: 1, holds: [], ports: 0 });
  shooter.carriers.set(carrier.type, true);
  const rider = spawn(true);
  world.points.push({ side: 1, x: 850, y: 250 });
  shooter.drivers();
  carrier.x += 20;
  world.time += 5;
  shooter.drivers();
  assert.equal(orders.length, 1);
  world.time += 5;
  shooter.drivers();
  assert.equal(rider.inside, carrier);
  assert.notEqual(orders.at(-1).y, 250);
  world.time += 3;
  shooter.drivers();
  assert.equal(orders.at(-1).x, 850);
  world.time += 5;
  world.isOpen = () => false;
  shooter.drivers();
  assert.equal(rider.inside, carrier);
  world.isOpen = () => true;
  world.time += 2;
  shooter.drivers();
  assert.equal(rider.inside, null);
  assert.equal(orders.at(-1).x, 50);
}

{
  const { shooter, world, command, orders } = await scenario(1);
  command.update();
  const team = shooter.teams[0];
  const leader = team.lead;
  team.sx = leader.x;
  team.sy = leader.y;
  const objective = team.post;
  team.spot = objective;
  leader.path = [objective];
  world.time += 8;
  leader.squad.held = {};
  shooter.march();
  assert.equal(orders.length, 0);
  leader.squad.held = null;
  shooter.march();
  assert.equal(orders.length, 1);
  assert.ok(Math.abs(orders[0].y - leader.y) > 30);
  world.time += 2;
  shooter.march();
  assert.ok(orders.at(-1).x > leader.x + 100);
  world.time += 6;
  shooter.march();
  assert.ok(team.avoid.has(objective));
}

{
  const { command, spawn, world } = await scenario(1);
  const vehicle = spawn(false);
  command.update();
  assert.ok(command.vehicleGroups.has(vehicle));
  world.reaches = () => false;
  assert.equal(command.follow(vehicle, {}, world.time), false);
  world.time += 2;
  command.update();
  assert.equal(command.vehicleGroups.has(vehicle), false);
  world.time += 12;
  world.reaches = () => true;
  command.update();
  assert.ok(command.vehicleGroups.has(vehicle));
}

// Galactic Conquest with a side out of reinforcements: every squad goes for the nearest post to take or the nearest foe,
// whichever is closer, and nobody knows where a cloaked foe is.
{
  const { world, shooter, spawn, plan, host, base, near, far } = await scenario(4);
  host.game.setup.campaign = {};
  shooter.game.setup = { campaign: {} };
  shooter.finalStand = true;
  for (const post of world.points) post.taker = -1;
  for (const team of shooter.teams) shooter.teamOf.set(team.lead, team);
  const raider = spawn(true, { side: 1, x: 1400, y: 230 });
  const goals = () => shooter.teams.map(team => shooter.goalOf(team));
  plan();
  assert.ok(shooter.teams.every(team => team.role === 'push'));
  assert.ok(goals().every(goal => goal === near), 'the post is closer than the raider');
  raider.x = 700;
  assert.ok(goals().every(goal => goal.x === 700), 'the raider is closer than the post');
  raider.cloaked = true;
  assert.ok(goals().every(goal => goal === near), 'a cloaked raider is left out');
  assert.equal(shooter.nearestFoe(shooter.teams[0].lead), null);
  raider.cloaked = false;
  assert.ok(goals().every(goal => goal.x === 700), 'and hunted again once it shows itself');
  raider.cloaked = true;

  // a post of its own that the raider is taking counts, a safe one does not
  base.taker = 1;
  assert.ok(goals().every(goal => goal === base));
  base.taker = -1;

  // a post a squad cannot reach is left alone for a while
  const [team] = shooter.teams;
  shooter.giveUp(team);
  plan();
  assert.equal(shooter.goalOf(team), far);

  // nothing to take and nobody in sight: the squads walk from post to post, wherever the raider is
  near.side = far.side = 0;
  const posts = goals();
  assert.ok(posts.every(post => world.points.includes(post)) && new Set(posts).size === 3);
  raider.x = 100;
  assert.deepEqual(goals(), posts);
  world.time += 40;
  assert.ok(goals().every((post, index) => post !== posts[index]));

  // where it was last seen is searched as long as the report lasts
  raider.cloaked = false;
  shooter.tactics.observe(team.lead, raider, world.time);
  raider.cloaked = true;
  raider.x = 900;
  assert.equal(shooter.goalOf(team).x, 100);

  // a skirmish still goes for the nearest foe alone
  shooter.game.setup = {};
  near.side = 1;
  raider.cloaked = false;
  raider.x = 1400;
  assert.equal(shooter.objective(team.lead).x, 1400);
}

console.log('Blocked routes, delayed exits, escort retries and player control passed');
console.log('Commander priorities, reserves, reinforcement timing and temporary groups passed');
console.log('Land Battlefront contacts, cover, evasion, squad progress, crew control, vehicle spacing and transport passed');
