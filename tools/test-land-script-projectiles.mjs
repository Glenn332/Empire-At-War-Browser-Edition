import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';
let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const archive = openGame(gameDir);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData, ObjType } = await import('../public/js/gamedata.js');
await loadGameData();
const { LandWorld, LandSquad, landUnit } = await import('../public/js/game/land.js');
const { loadMap } = await import('../public/js/ted.js');

const map = await loadMap('_Land_Planet_Bestine_02.ted');
const { LandScripts } = await import('../public/js/game/landscripts.js');
const { LandGame } = await import('../public/js/game/landgame.js');
const world = new LandWorld(map, new THREE.Scene());
world.fixed = true;
world.time = 1;
const scripts = Object.assign(Object.create(LandScripts.prototype), { game: { world } });

function register(tag, name, properties) {
  const type = new ObjType(tag, name);
  for (const [key, value] of Object.entries(properties)) type.props.set(key.toLowerCase(), [String(value)]);
  db.types.set(name.toUpperCase(), type);
  return type;
}

const helper = register('UniqueUnit', 'Test_Sight_Source', {
  Land_Model_Name: db.type('AT_AT_Walker').str('Land_Model_Name'),
  LandBehavior: 'IDLE, REVEAL',
  Land_FOW_Reveal_Range: 8000,
  Is_Valid_Target: 'No',
  Collidable_By_Projectile_Living: 'No',
  Is_Visible_On_Radar: 'No',
  Victory_Relevant: 'No',
  Influences_Capture_Point: 'No'
});
const squad = await world.spawn(helper.name, 600, 600, 0, 1);
const source = squad.members[0];
assert.equal(squad.selectable, false);
assert.equal(source.holder.visible, true);
assert.equal(world.sightEyes(1).eyes.some(eye => eye[2] === 8000 ** 2), true);
const view = Object.assign(Object.create(LandGame.prototype), { world, groundAt: () => null, standHit: () => 0 });
globalThis.innerWidth = 800;
globalThis.innerHeight = 600;
view.camera = new THREE.PerspectiveCamera();
assert.equal(view.unitAt(400, 300), null);

const soldiers = await world.spawn('Imperial_Stormtrooper_Squad', 700, 700, 0, 0);
const soldier = soldiers.members[0];
assert.equal(world.targetEnemy(soldier, source), false);
assert.equal(world.targetEnemy(source, soldier), true);
const projectile = register('Projectile', 'Test_Effect', {
  Projectile_Category: 'DEFAULT',
  Max_Speed: 15,
  Projectile_Max_Lifetime: 5,
  Projectile_Max_Flight_Distance: 10,
  Projectile_Stun_On_Detonation: 'Yes',
  Projectile_Stun_Victims_Category_Mask: 'Infantry',
  Projectile_Stun_Radius: 5,
  Projectile_Stun_Duration_Frames: 180,
  Projectile_Blast_Area_Range: 5,
  Projectile_Combat_Mod: 'COMBAT_MOD_FIRE_RATE',
  Projectile_Combat_Mod_Value: -0.5,
  Projectile_Combat_Mod_Duration: 10,
  Projectile_Combat_Mod_Category_Mask: 'Infantry'
});
const count = world.units.length;
scripts.host = {
  update() {
    assert.equal(scripts.spawnNow(projectile, { id: 1 }, soldier), world.shots[0]);
    assert.equal(world.shots.length, 1);
    assert.equal(soldier.stunUntil, undefined);
    assert.equal(world.projectileMods.live.length, 0);
  }
};
scripts.update(1 / 30);
assert.equal(world.shots.length, 0);
const deadline = world.time + 6;
assert.equal(soldier.stunUntil, deadline);
// The adjacent model overlaps the area even though its center is outside the radius.
assert.equal(world.projectileMods.live.length, 2);
const neighbor = world.projectileMods.live[1].u;
assert.ok(Math.hypot(neighbor.x - soldier.x, neighbor.y - soldier.y) > 5);
assert.equal(world.projectileMods.live[0].u, soldier);
assert.equal(world.projectileMods.live[0].pm.value, -0.5);
// Direct collision is separate from eligibility for area effects.
const recipient = register('GroundVehicle', 'Test_Area_Recipient', {
  LandBehavior: 'WEAPON',
  CategoryMask: 'Infantry',
  Collidable_By_Projectile_Living: 'No'
});
const sample = { type: recipient, side: 0, x: 2000, y: 2000, z: 0 };
world.units.push(sample);
world.scriptDetonation(projectile, 0, sample);
assert.equal(sample.cmods, undefined);
world.scriptDetonation(projectile, 1, sample);
assert.ok(sample.cmods);
assert.equal(sample.stunUntil, undefined);
world.units.pop();
world.time = 12;
world.projectileMods.tick(world.time, (unit, modifier) => world.dropCombatMod(unit, modifier));
assert.equal(await world.spawn(projectile.name, soldier.x, soldier.y, 0, 1, [{ type: projectile.name }]), null);
assert.equal(world.projectileMods.live.length, 0);
assert.equal(soldier.stunUntil, deadline);
assert.equal(world.units.length, count);
assert.equal(world.squads.length, soldiers.mates.length + 1);
// An unarmed shot misses in the air. Crossing its XML flight distance does not end it.
world.time = 5;
const point = { x: 1000, y: 1000, z: 5000 };
scripts.host.update = () => scripts.spawnNow(projectile, { id: 1 }, point);
scripts.update(1 / 30);
assert.equal(world.shots.length, 1);
const shot = world.shots[0];
assert.equal(shot.x, point.x + 15);
world.update(1 / 60);
assert.equal(shot.x, point.x + 15);
world.update(1 / 60);
assert.equal(shot.done, true);
assert.equal(shot.x, point.x + 30);
// A horizontal shot crosses a slope but can skim a flat triangle at its starting height.
const terrain = { size: 2, heights: [0, 20, 0, 20] };
const flight = Object.assign(Object.create(LandWorld.prototype), {
  terrain, units: [], time: 6, shots: [], groundZ: () => 0,
  scriptDetonation(type, side, center) {
    this.effectX = center.x;
  }
});
function effectPosition(z) {
  flight.placeProjectile(projectile, { x: 1, y: 5, z }, 1);
  assert.equal(flight.flyShot(flight.shots.pop(), 1 / 30), false);
  return flight.effectX;
}
assert.equal(effectPosition(10), 1);
terrain.heights.fill(0);
assert.equal(effectPosition(0), 16);

// Use actual Lua handles for shots that stay around until their script removes them.
world.sidePlayers = world.factions.map((factionName, id) => ({ id, factionName, team: { id } }));
const bridge = await LandScripts.create({ world, factions: world.factions, map, setup: {} });
assert.ok(bridge);
const host = bridge.host;
const environment = host.vm.environment({ owner: host.player(world.sidePlayers[1]), point: host.pos(400, 400, 5000) });
function runLua(source) {
  assert.equal(host.vm.run(source, 'projectile-test', environment), null);
}
// Dathomir assigns its Rancors to a map side named Hostile.
{
  const fallback = { id: -2, factionName: 'Hostile' };
  const previous = world.hostilePlayer;
  world.hostilePlayer = fallback;
  assert.equal(host.findPlayer('Hostile').__player, fallback);
  const owner = world.sidePlayers[1];
  const faction = owner.factionName;
  owner.factionName = 'Hostile';
  runLua('assert(Find_Player("Hostile") == owner, "use the side that owns the Rancors")');
  owner.factionName = faction;
  world.hostilePlayer = previous;
}
// The first crate destroys itself after releasing a droid.
{
  const { TacticalMarker } = await import('../public/js/game/tacticalobjects.js');
  const hypori = await loadMap('UM04_Visions_Of_The_Past.ted');
  const crate = hypori.objects.find(object => object.hint === 'firstdroid');
  const marker = new TacticalMarker(crate, () => world.sidePlayers[1]);
  const group = new THREE.Group();
  world.scene.add(group);
  marker.members = [{ grp: group, type: crate.type }];
  marker.prop = { grp: group };
  host.vm.set(environment, 'crate', host.wrap(marker));
  runLua('crate.Take_Damage(1) assert(crate.Is_Valid()) crate.Take_Damage(10000) assert(not crate.Is_Valid())');
  assert.equal(group.parent, null);

  const factory = new LandWorld(hypori, new THREE.Scene());
  const { loadALO } = await import('../public/js/alo.js');
  const walls = hypori.objects.filter(object => object.type.name === 'Prop_Urban_Wall_A');
  assert(walls.length);
  const model = await loadALO(walls[0].type.str('Land_Model_Name'));
  assert(model);
  for (const wall of walls) assert.equal(factory.blockObstacle(wall, model), 0);
  const entrance = hypori.objects.find(object => object.hint === 'droidworksloc');
  assert(factory.route(3600, 1420, ...entrance.pos.slice(0, 2), 1)?.length, 'the raised walkway leads to the Droid Works');
}
// A solo hero with a personal script must match the object the mission found at startup.
{
  const company = db.type('Urai_Fen_Team');
  const team = new LandSquad(world, company, 1);
  const hero = landUnit({ squad: team, type: db.type('Urai_Fen'), side: 1, x: 600, y: 600 });
  team.members.push(hero);
  world.squads.push(team);
  bridge.view.refresh();
  const hit = host.proximityHits({ of: squad, range: 100 }).find(target => target === hero || target === team);
  assert(hit);
  host.vm.set(environment, 'trigger', host.wrap(hit));
  runLua('assert(Find_First_Object("Urai_Fen") == trigger, "the arrival must be recognized as the hero")');
  world.squads.pop();
}
// A proximity callback receives the individual soldier. Its owner follows the squad.
{
  const company = db.type('Rebel_Infantry_Squad');
  const infantry = new LandSquad(world, company, 1);
  const soldier = landUnit({ squad: infantry, type: db.type(company.list('Company_Units')[0]), side: 1, x: 600, y: 600 });
  soldier.health = 40;
  soldier.maxHealth = 100;
  infantry.members.push(soldier);
  world.squads.push(infantry);
  bridge.view.refresh();
  const hits = host.proximityHits({ of: squad, range: 100 });
  assert(hits.includes(soldier));
  host.vm.set(environment, 'soldier', host.wrap(soldier));
  runLua('assert(Find_First_Object(soldier.Get_Type().Get_Name()) == soldier, "proximity and named lookups agree")');
  runLua('assert(soldier.Get_Owner() == owner and soldier.Get_Parent_Object().Get_Owner() == owner)');
  runLua('local team = soldier.Get_Parent_Object() assert(team.Hull() < 0.5 and team.Hull() == team.Get_Hull())');
  soldier.health = 80;
  runLua('assert(soldier.Hull() == 0.8 and soldier.Get_Parent_Object().Hull() == 0.8)');
  infantry.side = 0;
  runLua('assert(soldier.Get_Owner().Is_Enemy(owner))');
  world.squads.pop();
  bridge.view.refresh();
}
// Hidden helpers cannot take orders. Script damage still sees shields and damage reductions.
assert(!bridge.commanders[1].mine().includes(squad));
assert(bridge.commanders[0].mine().includes(soldiers));
host.vm.set(environment, 'helper', host.wrap(squad));
source.health = 100;
source.shield = 10;
source.mod = { ...source.mod, taken: 0.5 };
source.invulnUntil = Infinity;
runLua('helper.Take_Damage(120)');
assert.equal(source.health, 50);
assert.equal(source.shield, 0);
assert.equal(source.invulnUntil, Infinity);
runLua('helper.Take_Damage(10000)');
assert.equal(source.dead, true);

function shotType(category, properties = {}) {
  return register('Projectile', 'Test_' + category + '_' + db.types.size, {
    Projectile_Category: category,
    Max_Speed: 4,
    Projectile_Max_Lifetime: 1,
    ...properties
  });
}
for (const category of ['STATIC_BOMB', 'ROCKET', 'MPTL_ROCKET', 'LIGHT_SABER']) {
  const type = shotType(category, { Projectile_Stun_Radius: 5000, Projectile_Damage: 1000 });
  runLua(`
    shot = Create_Generic_Object("${type.name}", point, owner)
    assert(shot.Is_Valid())
    assert(shot.Get_Owner() == owner)
    assert(shot.Get_Type().Get_Name() == "${type.name.toUpperCase()}")
  `);
  assert.equal(world.shots.length, 1);
  const placed = world.shots[0];
  world.stepNewScriptShots(0);
  world.update(1 / 30);
  assert.deepEqual([placed.x, placed.y, placed.z], [400, 400, 5000]);
  assert.equal(placed.done, false);
  assert.equal(world.units.length, count);
  host.vm.set(environment, 'destination', host.pos(420, 400, 4900));
  runLua('shot.Teleport(destination); shot.Hide(true)');
  assert.deepEqual([placed.x, placed.y, placed.z], [420, 400, 4900]);
  assert.equal(placed.hidden, true);
  runLua('shot.Hide(false); shot.Despawn(); assert(not shot.Is_Valid())');
  world.update(1 / 30);
  assert.equal(world.shots.length, 0);
}

const flat = { size: 10, heights: new Float32Array(100) };
const range = Object.assign(Object.create(LandWorld.prototype), {
  terrain: flat, units: [], shots: [], time: 0, fixed: true, team: [0, 1], hitMax: 10,
  detonations: [],
  scriptDetonation(type, side, center, impact) {
    this.detonations.push({ center: [center.x, center.y, center.z], at: [impact.x, impact.y, impact.z] });
  }
});
function launch(category, properties, z = 20) {
  range.time = 0;
  range.shots.length = 0;
  range.detonations.length = 0;
  return range.placeProjectile(shotType(category, properties), { x: 10, y: 10, z }, 1);
}
function tick(projectile, frame) {
  range.time = frame / 30;
  return range.flyShot(projectile, 1 / 30);
}
for (const category of ['DEFAULT', 'LASER']) {
  const straight = launch(category);
  assert.ok(tick(straight, 1));
  assert.deepEqual([straight.x, straight.y, straight.z], [14, 10, 20]);
  assert.equal(tick(straight, 31), false);
  assert.equal(straight.dead, true);
}
for (const category of ['BOMB', 'CLUSTER_BOMB']) {
  const bomb = launch(category, { Projectile_Bomb_Fall_Accel_Rate: 2 }, 4);
  assert.ok(tick(bomb, 1));
  assert.deepEqual([bomb.x, bomb.z], [14, 4]);
  assert.ok(tick(bomb, 2));
  assert.deepEqual([bomb.x, bomb.z], [18, 2]);
  assert.equal(tick(bomb, 3), false);
  assert.deepEqual(range.detonations, [{ center: [18, 10, 2], at: [20, 10, 0] }]);
}

const gravity = { Projectile_Grenade_Gravity: 2, Projectile_Grenade_Gravity_Lob_Mod: 0.5 };
const grenade = launch('GRENADE', gravity);
assert.ok(tick(grenade, 2));
assert.deepEqual([grenade.x, grenade.z], [18, 18]);
assert.ok(tick(grenade, 3));
assert.deepEqual([grenade.x, grenade.z], [22, 15.5]);
const adhesive = { ...gravity, Projectile_Grenade_Sticks_On_Collision: 'Yes' };
const stuck = launch('GRENADE', adhesive, 1);
assert.ok(tick(stuck, 1));
assert.ok(tick(stuck, 2));
assert.equal(stuck.z, 0);
assert.ok(Math.abs(stuck.x - (14 + 4 / 3)) < 1e-8);
assert.ok(tick(stuck, 90));
assert.equal(range.detonations.length, 0);

const target = {
  x: 14, y: 20, z: 20, heading: 0, side: 0, hitRadius: 2, aimZ: 0,
  type: register('GroundVehicle', 'Test_Impact', { Collidable_By_Projectile_Living: 'Yes' })
};
range.units.push(target);
const missile = launch('MISSILE', { Projectile_Max_Scan_Range: 100, Max_Rate_Of_Turn: 90 });
assert.ok(tick(missile, 1));
assert.ok(tick(missile, 2));
assert.deepEqual([missile.x, missile.y, missile.z], [18, 10, 20]);
assert.equal(tick(missile, 31), false);
assert.deepEqual(range.detonations[0].at, [22, 10, 20]);
target.y = 10;
const attached = launch('GRENADE', adhesive);
assert.ok(tick(attached, 1));
assert.equal(attached.struck, target);
const before = attached.x;
target.x += 8;
assert.ok(tick(attached, 2));
assert.equal(attached.x, before + 8);
assert.equal(range.detonations.length, 0);
// The contact follows the bone of the intersected mesh even when the unit stays in place.
target.x = 14;
target.heading = -Math.PI / 2;
target.holder = new THREE.Group();
target.holder.position.set(target.x, target.y, target.z);
const joint = new THREE.Group();
target.holder.add(joint);
target.inst = {
  root: target.holder,
  bones: [joint],
  model: { bones: [{ parent: -1 }], meshes: [{ name: 'COLLISIONBOX', bbox: [-2, -2, -2, 2, 2, 2], bone: 0 }] }
};
const jointShot = launch('GRENADE', adhesive);
assert.ok(tick(jointShot, 1));
assert.equal(jointShot.attachment.bone, joint);
assert.equal(jointShot.x, 12);
joint.position.x = 3;
assert.ok(tick(jointShot, 2));
assert.equal(jointShot.x, 15);
// A company wrapper around a helper does not turn it into a combat team.
const helperCompany = register('GroundCompany', 'Test_Helper_Company', { Company_Units: helper.name });
const hiddenCompany = await world.spawn(helperCompany.name, 600, 600, 0, 1);
assert(!bridge.commanders[1].mine().includes(hiddenCompany));
{
  const { tickAbilities } = await import('../public/js/game/landabilities.js');
  const yard = new LandWorld(map, new THREE.Scene());
  yard.fixed = true;
  yard.factions = ['Empire', 'Underworld'];
  yard.time = 1;
  const barrels = [];
  for (const [x, side] of [[600, 0], [660, 0], [720, 0], [610, 1]]) {
    const squad = await yard.spawn('Exploding_Container', x, 600, 0, side);
    barrels.push(squad.members[0]);
  }
  yard.hurt(barrels[0], 10000);
  assert.ok(barrels[0].dead && !barrels[1].dead, 'the first barrel explodes before its neighbour');
  for (let i = 0; i < 32; i++) {
    yard.time += 1 / 30;
    tickAbilities(yard, 1 / 30);
  }
  assert.ok(barrels[1].dead && barrels[2].dead, 'the blast propagates beyond the original radius');
  assert.equal(barrels[3].health, barrels[3].maxHealth, 'the immune faction is spared');
}
// Dathomir reveals the quarters before the governor appears. Destroying
// the building leaves the reveal at its original position.
{
  const dathomir = await loadMap('UM06_Dark_Ally.ted');
  const battle = new LandWorld(dathomir, new THREE.Scene(), { factions: ['Underworld', 'Empire'] });
  battle.fixed = true;
  battle.time = 1;
  battle.fowOn = true;
  battle.sidePlayers = battle.factions.map((factionName, id) => ({ id, factionName, team: { id } }));
  const mission = await LandScripts.create({ world: battle, factions: battle.factions, map: dathomir, setup: {} });
  const marker = hint => dathomir.objects.find(object => object.hint === hint).pos;
  const [houseX, houseY] = marker('governorquarters');
  const [spawnX, spawnY] = marker('finale-governor-spawn');
  const [silriX, silriY] = marker('finale-silrispot');
  const house = await battle.spawn('UM06_Governors_Quarters', houseX, houseY, 0, 1);
  const script = mission.host;
  const scene = script.vm.environment({ owner: script.player(battle.sidePlayers[0]), house: script.wrap(house) });
  assert.equal(script.vm.run('area = FogOfWar.Reveal(owner, house, 500, 500)', 'quarters', scene), null);
  battle.hurt(house.members[0], 1000000);
  assert.ok(!house.members.length || house.members[0].dead);
  battle.teamSight();
  const governor = await battle.spawn('Generic_Field_Commander_Empire', spawnX, spawnY, 0, 1);
  const hidden = await battle.spawn('Generic_Field_Commander_Empire', spawnX - 1200, spawnY, 0, 1);
  assert.equal(battle.sightOf(0, governor.members[0]), true, 'visible before any attack order');
  assert.equal(battle.sightOf(0, hidden.members[0]), false, 'outside the reveal');
  const silri = await battle.spawn('Silri_Team', silriX, silriY, 0, 0);
  const [exitX, exitY] = marker('finale-governor-goto');
  const officer = governor.members[0];
  script.vm.set(scene, 'governor', script.wrap(governor));
  script.vm.set(scene, 'silri', script.wrap(silri));
  script.vm.set(scene, 'exit', script.pos(exitX, exitY, 0));
  assert.equal(script.vm.run(`
    governor.Prevent_All_Fire(true)
    governor.Make_Invulnerable(true)
    governor.Prevent_Opportunity_Fire(true)
    silri.Attack_Target(governor)
    governor.Move_To(exit)
  `, 'governor', scene), null);
  battle.fight(silri.members[0], 1 / 30);
  assert.ok(silri.foe === governor, 'Silri keeps her target');
  for (let i = 0; i < 300 && Math.hypot(officer.x - exitX, officer.y - exitY) > 20; i++) battle.update(1 / 30);
  assert.ok(Math.hypot(officer.x - exitX, officer.y - exitY) <= 20 && !officer.dead);
  assert.equal(script.vm.run('governor.Make_Invulnerable(false)', 'governor', scene), null);
  for (let i = 0; i < 900 && !officer.dead; i++) battle.update(1 / 30);
  assert.ok(officer.dead, 'Silri finishes the encounter without a second order');
  mission.cmd().attack([silri], hidden);
  const destination = hidden.x;
  hidden.members[0].x -= 300;
  battle.fight(silri.members[0], 1 / 30);
  assert.ok(silri.foe === hidden && !silri.members[0].target, 'pursuit without firing through fog');
  assert.equal(silri.pursuit.x, destination);
  silri.members[0].x = destination + 40;
  silri.members[0].y = hidden.y;
  battle.fight(silri.members[0], 1 / 30);
  assert.ok(silri.foe === hidden);
  silri.members[0].x -= 1;
  battle.fight(silri.members[0], 1 / 30);
  assert.ok(!silri.foe, 'give up within 40 of the last known position');
}
console.log('All ten land projectile categories, Lua lifetime, collision and sticky contacts passed.');
