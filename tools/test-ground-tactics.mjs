import assert from 'node:assert/strict';
import { Shooter } from '../public/js/game/shooter.js';
import { GroundTactics } from '../public/js/game/groundtactics.js';
import { db } from '../public/js/gamedata.js';
import { CAT } from '../public/js/game/projflight.js';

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
      type: { str: () => '', list: () => ['INFANTRY'], num: () => 1 },
      foot, speed: 80, kind: foot ? 'INFANTRY' : 'VEHICLE', hitRadius: 12, path: [],
      range: 200, baseRange: 200, holder: { visible: true }, ...properties
    };
    const squad = unit.squad = { members: [unit], side: unit.side, abilities: [] };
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
  const transport = spawn(false, { slots: 1, holds: [], accepts: new Set(['INFANTRY']), ports: 0 });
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

console.log('Land Battlefront contacts, cover, evasion, squad progress, crew control, vehicle spacing and transport passed');
