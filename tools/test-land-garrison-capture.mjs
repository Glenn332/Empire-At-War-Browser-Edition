// A capturable structure with infantry inside stays with the garrison: it does not decay to neutral and
// enemy infantry around it cannot take it. Once the garrison leaves, the point behaves as before.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const path = String(input);
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes || null, { status: bytes ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { LandWorld, LandSquad, landUnit } = await import('../public/js/game/land.js');
const { putInside, canGarrison, hostOf, usedOf } = await import('../public/js/game/landbase.js');

const world = Object.assign(Object.create(LandWorld.prototype), {
  team: [0, 1],
  wild: 2,
  time: 100,
  units: [],
  sites: [],
  captureWait: 0,
  showOwner() {},
  paintPoint() {}
});
const make = (type, side, x, extra = {}) => {
  const squad = new LandSquad(world, type, side);
  const unit = landUnit({ type, side, squad, x, y: 0, z: 0, health: 100, maxHealth: 100, dead: false, inside: null, path: [], ...extra });
  squad.members = [unit];
  world.units.push(unit);
  return unit;
};
const trooper = db.type('Stormtrooper'),
  rebel = db.type('Rebel_Infantry') || db.type('Rebel_Trooper');
assert(trooper && rebel);
const bunker = make(trooper, 0, 0, { structure: true, captures: false, holds: [] });
const pt = { x: 0, y: 0, radius: 150, seconds: 5, side: 0, taker: -1, progress: 0, type: { bool: () => false }, bunker };
world.points = [pt];
const inside = make(trooper, 0, 0, { captures: true, inside: bunker });
bunker.holds.push(inside.squad);
const run = seconds => {
  for (let t = 0; t < seconds; t += 0.25) {
    world.time += 0.25;
    world.updatePoints(0.25);
  }
};

run(20);
assert.equal(pt.side, 0, 'a garrisoned point with nobody outside does not decay to neutral');
const attacker = make(rebel, 1, 40, { captures: true });
run(20);
assert.equal(pt.side, 0, 'enemy infantry cannot take a point while its structure is garrisoned');
assert.equal(pt.taker, -1);

inside.dead = true;
run(20);
assert.equal(pt.side, 1, 'with the garrison gone the enemy captures the point');

pt.side = 1;
attacker.dead = true;
const second = make(rebel, 1, 0, { captures: true, inside: bunker });
bunker.holds = [second.squad];
make(trooper, 0, 30, { captures: true });
run(20);
assert.equal(pt.side, 1, 'the new owner garrisoning it holds it the same way');

// A squad usually goes in before its formation reaches the door. The path it had left must go, or the
// garrison counts as moving and its gunners never pick a target.
const host = make(trooper, 0, 1000, { structure: true, captures: false, slots: 5, ports: 2, holds: [] });
const walker = make(trooper, 0, 1050, { captures: true, baseRange: 100, holder: { visible: true }, guns: [{ baseRange: 200 }] });
walker.squad.box = { path: [{ x: 1020, y: 0 }, { x: 1010, y: 0 }], speed: 40 };
assert(putInside(world, walker.squad, host));
assert.equal(walker.inside, host);
assert(walker.gunner, 'the first unit in takes a gun port');
const mult = db.constants.num('Garrisoned_Max_Attack_Distance_Multiplier', 1.5);
assert.equal(walker.guns[0].baseRange, 200 * mult, 'hardpoint guns get the garrison range bonus like the main weapon');
assert.equal(walker.squad.box.path.length, 0, 'the formation path is cleared once the whole squad is inside');

// The garrison settings of infantry are on its team: no rebel soldier has a Garrison_Category of its own.
const holder = name => {
  const type = db.type(name);
  const unit = make(type, 0, 3000, { structure: true, hitRadius: 30 });
  hostOf(unit, type);
  return unit;
};
const company = name => {
  const type = db.type(name),
    soldier = db.type(type.list('Company_Units')[0]);
  const squad = new LandSquad(world, type, 0);
  for (let n = 0; n < 5; n++)
    squad.members.push(
      landUnit({ type: soldier, side: 0, squad, x: 3000, y: 0, z: 0, health: 10, maxHealth: 10, dead: false, inside: null, path: [], baseRange: 100, holder: { visible: true }, guns: [] })
    );
  return squad;
};
const rebelBunker = holder('Garrison_Bunker_Rebel'),
  transport = holder('Gallofree_HTT_Transport');
assert.equal(db.type('Rebel_Trooper').str('Garrison_Category'), '');
for (const name of ['Rebel_Infantry_Squad', 'Rebel_Tank_Buster_Squad', 'Imperial_Stormtrooper_Squad']) {
  assert(canGarrison(world, company(name), rebelBunker), name + ' fits in a bunker');
  assert(canGarrison(world, company(name), transport), name + ' fits in a transport');
}
const tank = make(db.type('T2B_Tank'), 0, 3000);
assert(!canGarrison(world, tank.squad, rebelBunker), 'a bunker takes no vehicles');
assert(canGarrison(world, tank.squad, transport), 'the transport takes light vehicles');
for (let n = 1; n <= rebelBunker.slots; n++) {
  const squad = company('Rebel_Infantry_Squad');
  assert(putInside(world, squad, rebelBunker));
  assert(squad.members.every(unit => unit.inside === rebelBunker), 'the whole squad goes in');
  assert.equal(usedOf(rebelBunker), n, 'a squad takes one slot');
}
assert(!canGarrison(world, company('Rebel_Infantry_Squad'), rebelBunker), 'a full bunker takes no more');
assert.equal(holder('Gargantuan_Battle_Platform').slots, 4, 'the garrison behavior makes a holder, not the property');
const alone = make(db.type('Squad_Rebel_Trooper'), 0, 3000);
assert(canGarrison(world, alone.squad, transport), 'a soldier on his own can still go in');
console.log('land garrison capture ok');
