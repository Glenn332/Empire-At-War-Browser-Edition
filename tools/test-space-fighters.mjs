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
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const S = await import('../public/js/game/sim.js');
const { leadCircle } = await import('../public/js/game/projflight.js');
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { seedSim } = await import('../public/js/game/simrandom.js');

const DT = 1 / 30;
const T = n => {
  const t = db.type(n);
  assert(t, n);
  return t;
};
const near = (a, b, eps, why) => assert(Math.abs(a - b) <= eps, why + ': ' + a + ' vs ' + b);

{
  const R = 200,
    a = 0.15,
    O = { x: 100, y: -50, z: 20 },
    on = k => ({ x: O.x + R * Math.cos(k * a), y: O.y + R * Math.sin(k * a), z: O.z });
  const B = on(0),
    A = on(1),
    C = on(2);
  const tgt = { x: C.x, y: C.y, z: C.z, l1x: A.x, l1y: A.y, l1z: A.z, l2x: B.x, l2y: B.y, l2z: B.z };
  const S0 = { x: 700, y: -400, z: 60 },
    speed = 600;
  const out = { x: 0, y: 0, z: 0 };
  const P = leadCircle(out, S0.x, S0.y, S0.z, tgt, 0, 0, 0, speed);
  assert(P, 'a turning target is led');
  const gentle = k => ({ x: R * Math.cos(k * 0.02), y: R * Math.sin(k * 0.02), z: 0 }),
    g1 = gentle(1),
    g2 = gentle(2);
  const G = leadCircle({ x: 0, y: 0, z: 0 }, 0, 600, 0, { x: g2.x, y: g2.y, z: 0, l1x: g1.x, l1y: g1.y, l1z: 0, l2x: R, l2y: 0, l2z: 0 }, 0, 0, 0, speed);
  near(G.x, g2.x + (g2.x - g1.x) * 30 * (Math.hypot(G.x, G.y - 600) / speed), 1e-6, 'chords within the collinear tolerance lead straight');
  near(Math.hypot(P.x - O.x, P.y - O.y, P.z - O.z), R, 1e-6, 'the lead point lies on the circle through the last three positions');
  const W = (Math.hypot(C.x - A.x, C.y - A.y) * 30) / R,
    t = Math.hypot(P.x - S0.x, P.y - S0.y, P.z - S0.z) / speed,
    E = { x: O.x + R * Math.cos(2 * a + W * t), y: O.y + R * Math.sin(2 * a + W * t) };
  near(Math.hypot(E.x - P.x, E.y - P.y), 0, 0.5, 'the target reaches it along the circle at its last chord speed as the shot does');
  const off = leadCircle({ x: 0, y: 0, z: 0 }, S0.x, S0.y, S0.z, tgt, 10, -4, 7, speed);
  near(off.x - P.x, 10, 1e-9, 'a hardpoint aim adds its offset unrotated');
  near(off.y - P.y, -4, 1e-9, 'a hardpoint aim adds its offset unrotated');
  near(off.z - P.z, 7, 1e-9, 'a hardpoint aim adds its offset unrotated');

  const line = { x: 2, y: 0, z: 0, l1x: 1, l1y: 0, l1z: 0, l2x: 0, l2y: 0, l2z: 0 };
  const L = leadCircle({ x: 0, y: 0, z: 0 }, 0, 500, 0, line, 0, 0, 0, speed);
  const tl = (L.x - 2) / 30;
  near(Math.hypot(L.x, L.y - 500, L.z), speed * tl, 1e-6, 'a straight mover is led along its last displacement');
  near(L.y, 0, 1e-9, 'a straight mover is led along its last displacement');

  const still = { x: 5, y: 6, z: 7, l1x: 5, l1y: 6, l1z: 7, l2x: 5, l2y: 6, l2z: 7 };
  const H = leadCircle({ x: 0, y: 0, z: 0 }, 0, 0, 0, still, 1, 0, 0, speed);
  assert(H.x === 6 && H.y === 6 && H.z === 7, 'a still target is aimed at directly');

  const big = 5000,
    wide = k => ({ x: big * Math.cos(k * 0.001), y: big * Math.sin(k * 0.001), z: 0 });
  const b0 = wide(0),
    b1 = wide(1),
    b2 = wide(2);
  const far = { x: b2.x, y: b2.y, z: 0, l1x: b1.x, l1y: b1.y, l1z: 0, l2x: b0.x, l2y: b0.y, l2z: 0 };
  const F = leadCircle({ x: 0, y: 0, z: 0 }, 0, 0, 0, far, 0, 0, 0, speed);
  const tf = Math.hypot(F.x, F.y, F.z) / speed;
  near(F.x, b2.x + (b2.x - b1.x) * 30 * tf, 1e-6, 'a circle wider than 1000 falls back to the straight lead');
}

const maps = [...archive.index.keys()].filter(n => /\\MAPS\\[^\\]*\.TED$/.test(n));
const map = await loadMap(
  maps
    .find(n => /_SPACE_PLANET_/.test(n) && /KUAT/.test(n))
    .split('\\')
    .pop()
);
const field = [...db.types.values()].find(t => t.bool('Is_Asteroid_Field') && /STATICOBJECT/i.test(t.str('Space_Layer')) && t.str('Space_Model_Name'));
const station = [...db.types.values()].find(
  t => t.str('Space_Model_Name') && t.sub('Abilities').some(a => a.all('Income_Stream_Ability').length) && /^Skirmish_Empire_Star_Base/i.test(t.name)
);
const used = ['TIE_Fighter_Squadron', 'TIE_Defender', 'TIE_Bomber', 'Corellian_Corvette', 'Star_Destroyer', ...(field ? [field.name] : []), ...(station ? [station.name] : [])];
{
  const names = new Set(),
    seen = new Set();
  for (const n of used) S.modelsForType(T(n), null, names, seen);
  await preloadModels([...names].filter(Boolean));
}
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });

function battle(seed, fx = nothing) {
  S.resetEntityIds();
  seedSim(seed);
  const w = new S.World({ scene: new THREE.Scene(), fx, audio: nothing, map });
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  w.onEvent = () => {};
  w.fog = false;
  const [empire, rebel] = ['Empire', 'Rebel'].map((f, i) => w.addPlayer(new S.Player(i, w.addTeam(new S.Team(i, f)), { credits: 1000 })));
  const run = secs => {
    for (let n = Math.round(secs / DT); n > 0; n--) w.update(DT);
  };
  return { w, empire, rebel, run };
}

// A single fighter and a ship can both receive movement orders from their own scripts while neutral.
{
  const { ScriptHost } = await import('../public/js/game/scripts.js');
  const { UI, unitIcon } = await import('../public/js/game/ui.js');
  const { ObjType } = await import('../public/js/gamedata.js');
  const { w: world, run, empire } = battle(41);
  const scripts = await ScriptHost.create({ world, map, setup: {}, ais: [] });
  const ship = world.spawn(T('Corellian_Corvette'), world.neutral, 0, 0);
  const flight = world.spawn(T('TIE_Bomber'), world.neutral, 0, 800);
  const squadron = world.spawn(T('TIE_Fighter_Squadron'), empire, -3000, 0);
  assert.equal(unitIcon(flight), false);
  assert.equal(unitIcon(squadron), true);
  const overlay = Object.create(UI.prototype);
  assert.equal(overlay.iconAt(flight), flight.fighters[0]);
  const freighter = new ObjType('Freighter', 'Transport');
  freighter.props.set('is_generic_hero', ['Yes']);
  freighter.props.set('show_hero_head', ['No']);
  assert.equal(unitIcon({ type: freighter }), false);
  for (const flag of ['is_named_hero', 'show_hero_head']) {
    const hero = new ObjType('SpaceUnit', 'Hero');
    hero.props.set(flag, ['Yes']);
    assert.equal(unitIcon({ type: hero }), true);
  }
  run(1);
  for (const entity of [ship, flight]) {
    assert.equal(entity.x, 0);
    scripts.wrap(entity).Move_To(scripts.pos(1500, entity.y));
  }
  run(5);
  for (const entity of [ship, flight]) {
    assert.ok(entity.x > 50, entity.type.name + ' follows Move_To');
    assert.equal(entity.player, world.neutral);
    assert.ok(!entity.target);
  }
}

function firingPass(name) {
  const { w: world, empire, rebel } = battle(31);
  const fighter = world.spawn(T(name), empire, 0, 0).fighters[0];
  const target = world.spawn(T('Corellian_Corvette'), rebel, 275, 0);
  target.z = fighter.z;
  for (const hardpoint of fighter.hardpoints) hardpoint.cooldown = 0;
  if (fighter.weapon) fighter.weapon.cooldown = 0;
  const fire = () => {
    fighter.fstate.fireAt = target;
    world.fireFighterWeapons(fighter, DT);
  };
  return { world, fighter, target, fire };
}

{
  const { world, fighter, fire } = firingPass('TIE_Defender');
  fighter.holdFire = true;
  fire();
  fighter.holdFire = false;
  fighter.cloaked = true;
  fire();
  assert.equal(world.projectiles.length, 0, 'holding fire and cloaking suppress both weapon groups');
  fighter.cloaked = false;
  fire();
  const shots = world.projectiles.map(projectile => projectile.def.name);
  assert.equal(shots.filter(name => name === 'Proj_Ship_Proton_Torpedo').length, 2);
  assert.equal(shots.filter(name => name === 'Proj_Ship_Ion_Cannon_Small').length, 2);
  assert(shots.includes('Proj_Ship_Small_Laser_Cannon_Green'), 'the fighter also fires its own laser');
}

{
  const { world, fighter, target, fire } = firingPass('TIE_Bomber');
  const launcher = fighter.hardpoints.find(hardpoint => hardpoint.def.name === 'HP_BOMBER_02');
  const spot = S.directState().spot;
  spot.x = target.x;
  spot.z = target.z;
  spot.type.categories = () => null;
  assert(world.directBears(fighter, spot), 'a free aim point needs no target categories');
  target.y = 100;
  fire();
  assert.equal(world.directBears(fighter, target), false, 'a target 20 degrees off the nose exceeds the 15 degree half cone');
  target.y = 0;
  target.z = fighter.z + 140;
  fire();
  assert.equal(world.directBears(fighter, target), false, 'the vertical half cone also limits the launcher');
  target.z = fighter.z;
  target.heading = Math.PI / 2;
  target.speed = launcher.proj.num('Max_Speed') * 30 * 0.6;
  assert(world.canBear(fighter, launcher, target), 'the target itself is straight ahead');
  fire();
  assert.equal(world.projectiles.length, 0, 'the predicted point is outside the cone');
  target.speed = 0;
  fire();
  assert.equal(world.projectiles.length, 1, 'a blocked shot does not start the recharge');
  target.z = fighter.z + 140;
  for (let i = 0; i < 10; i++) fire();
  assert.equal(world.projectiles.length, 1, 'the next pulse also checks the firing arc');
  target.z = fighter.z;
  fire();
  assert.equal(world.projectiles.length, 2, 'the launcher finishes the salvo when the target returns');
}

// Bombers ordered to attack one hardpoint of a ship fire every weapon at it, not at whichever is nearest.
{
  const { execute } = await import('../public/js/game/commands.js');
  const { w: world, empire, rebel, run } = battle(32);
  const bombers = world.spawn(T('TIE_Bomber_Squadron'), empire, -2500, 0);
  const ship = world.spawn(T('Star_Destroyer'), rebel, 0, 0, Math.PI / 2);
  ship.holdFire = true;
  for (const hardpoint of ship.hardpoints) hardpoint.health = hardpoint.maxHealth = 1e9;
  const nearest = world.nearestHp(ship, bombers.fighters[0]);
  const ordered = ship.hardpoints.find(hardpoint => hardpoint.targetable && hardpoint.def.str('Type').trim() === 'HARD_POINT_SHIELD_GENERATOR');
  assert(ordered && ordered !== nearest, 'the ordered shield generator is not the nearest hardpoint');
  const aimedAt = new Map();
  const launch = world.launch;
  world.launch = function (projectile, shooter, target, hardpoint, ...rest) {
    const launched = launch.call(this, projectile, shooter, target, hardpoint, ...rest);
    if (launched && shooter.squad === bombers) aimedAt.set(hardpoint, (aimedAt.get(hardpoint) || 0) + 1);
    return launched;
  };
  // The order as it reaches the battle of every player: by unit number and hardpoint place, through JSON.
  const order = { c: 'attack', u: [bombers.id], t: ship.id, hp: ship.hardpoints.indexOf(ordered) };
  execute(world, empire, JSON.parse(JSON.stringify(order)));
  run(40);
  assert(aimedAt.get(ordered) >= 6, 'the bombers fire at the ordered hardpoint');
  assert.equal(aimedAt.size, 1, 'and at no other one');
}

{
  const { world, fighter, target } = firingPass('TIE_Defender');
  const weapon = fighter.weapon;
  weapon.proj = T('Proj_Ground_Proton_Torpedo_Fast');
  weapon.muzzles = [{ x: 2, y: 8, z: 0, ax: 0, ay: 1, az: 0 }];
  fighter.roll = Math.PI / 2;
  fighter.fireCone = { yaw: Math.PI / 2, pitch: 0.1 };
  target.y = 100;
  assert(!world.canFire(fighter, target), 'banking rotates the narrow elevation limit into the horizontal plane');
  target.y = 0;
  assert(world.fireFighter(fighter, weapon, target, true));
  const rocket = world.projectiles[0];
  near(rocket.z, fighter.z - 8, 1e-6, 'the rolled muzzle is below the hull');
  near(rocket.vz, -rocket.speed, 1e-6, 'the rocket launches along the rolled muzzle axis');
  assert(rocket.path && rocket.aim.x > rocket.x, 'the curve still leads toward the target');
}

if (field) {
  const { w, empire, run } = battle(1);
  const f = w.spawn(field, w.neutral, 3000, 3000),
    sd = w.spawn(T('Star_Destroyer'), empire, -3000, -3000);
  run(DT);
  assert(!w.obstacles.includes(f), 'fields stay out of the look-ahead tree');
  assert(w.obstacles.includes(sd), 'ships are in it');
}

{
  const { w, empire, rebel, run } = battle(2);
  const sq = w.spawn(T('TIE_Fighter_Squadron'), empire, 0, 0);
  const calls = [];
  const was = w.collectBounty.bind(w);
  w.collectBounty = (e, at, k) => {
    calls.push(e);
    was(e, at, k);
  };
  const n = sq.fighters.length;
  for (const f of [...sq.fighters]) w.kill(f, rebel);
  assert(sq.dead, 'the squadron is gone with its last fighter');
  assert.equal(calls.length, n, 'a bounty for each fighter');
  assert(!calls.some(e => e.isSquad), 'and none for the squadron container');
  run(DT);
}

{
  const told = [];
  const fx = new Proxy({}, { get: (t, k) => (k === 'floatText' ? (...a) => told.push(a) : () => undefined) });
  const { w, empire, rebel } = battle(3, fx);
  const ally = w.addPlayer(new S.Player(2, empire.team, { credits: 1000, human: true }));
  empire.human = true;
  w.viewer = empire;
  w.bounty.payouts = () => [
    [empire, 40],
    [ally, 40]
  ];
  empire.creditCap = 1010;
  const foe = w.spawn(T('Corellian_Corvette'), rebel, 500, 0);
  w.kill(foe, empire);
  assert.equal(told.length, 1, 'only the local player sees its "+N"');
  assert.equal(told[0][3], '+40');
  assert.equal(empire.credits, 1010, 'tactical credits stop at the player cap');
  assert.equal(ally.credits, 1040, 'a player without a cap is paid in full');
}

if (station) {
  const { w, empire } = battle(4);
  const st = w.spawn(station, empire, 0, 0);
  assert(st.income, station.name + ' has an income stream');
  st.income.skirmish = false;
  const dock = st.type
    .sub('Abilities')
    .flatMap(a => a.all('Income_Stream_Mod_Ability'))
    .filter(
      m =>
        m.val('Target_Stream_Source').trim().toUpperCase() === station.name.toUpperCase() &&
        st.hardpoints.some(h => h.alive && h.def.str('Special_Ability_Name').trim().toUpperCase() === String(m.attrs.Name).toUpperCase())
    )
    .reduce((a, m) => a + m.num('Income_Additive_Value', 0), 0);
  assert(dock > 0, 'the station supply dock hardpoint adds to its income');
  const rate = (st.income.value + dock) / st.income.interval,
    c0 = empire.credits;
  w.update(DT);
  near(empire.credits - c0, rate * DT, 1e-6, 'income is paid a little every frame');
  for (let i = 0; i < 299; i++) w.update(DT);
  near(empire.credits - c0, rate * 10, 1e-6, 'adding up to the same total over ten seconds');
}

{
  const { w, empire } = battle(5);
  const sq = w.spawn(T('TIE_Fighter_Squadron'), empire, 0, 0);
  const lead = sq.fighters[0];
  const lo = db.constants.num('FormationMinimumSideError', 0.1),
    hi = db.constants.num('FormationMaximumSideError', 30);
  near(w.sideError({ x: 500, y: 200 }, { dx: 1, dy: 0, sx: 0, sy: 0 }), -(200 - lo) / hi, 1e-9, 'the side error past the minimum over the maximum');
  assert.equal(w.sideError({ x: 500, y: 0.05 }, { dx: 1, dy: 0, sx: 0, sy: 0 }), 0, 'none inside the minimum');
  near(w.sideCruise(lead, 0, 100, 150), 100, 1e-9, 'on the line the cruise is the group speed');
  assert(w.sideCruise(lead, -3, 100, 150) > 100, 'a sideways correction flies faster');
  assert(w.sideCruise(lead, -3, 100, 150) <= 150, 'no faster than the top speed');
}

{
  const { w, empire, run } = battle(6);
  const sq = w.spawn(T('TIE_Fighter_Squadron'), empire, -3000, 0);
  for (const f of sq.fighters) f.heading = 0;
  sq.setOrder({ kind: 'move', x: 3000, y: 0 });
  run(0.5);
  assert(sq.route, 'a moving squadron has a route');
  for (const f of sq.fighters) f.y += 300;
  run(6);
  const y = sq.fighters[0].y;
  assert(Math.abs(y) < 240, 'the leader is steered back onto its route line: ' + y);
}

{
  const { w, empire, rebel, run } = battle(7);
  const sq = w.spawn(T('TIE_Fighter_Squadron'), empire, 0, 0);
  const foe = w.spawn(T('Star_Destroyer'), rebel, 900, 0);
  foe.setOrder({ kind: 'idle' });
  const lead = sq.fighters[0],
    slow = lead.maxSpeed;
  lead.maxSpeed = slow * 1.4;
  sq.setOrder({ kind: 'attack', target: foe });
  let fast = 0;
  for (let i = 0; i < 120; i++) {
    run(DT);
    if (sq.mode === 'combat') fast = Math.max(fast, lead.speed);
  }
  assert(fast > slow * 1.2, 'a fighter closes in at its own top speed, not the slowest one: ' + fast + ' vs ' + slow);
}

{
  const { w, empire } = battle(8);
  const sq = w.spawn(T('TIE_Fighter_Squadron'), empire, 0, 0);
  const u = sq.fighters[0],
    F = w.flight(u);
  assert(F.lift > 0, 'a TIE climbs');
  u.fstate.loop = 1;
  u.heading = 0;
  u.roll = 0;
  u.pitch = Math.PI / 2 - F.lift * DT * 0.5;
  w.fighterMoves.flyOne(u, -1000, 0, u.z, u.speed, DT);
  const p = Math.PI / 2 + F.lift * DT * 0.5;
  near(u.pitch, Math.PI - p - F.lift / 30, F.lift / 30 + 1e-9, 'the loop ends one frame of lift past the top, then steers level');
  assert(u.pitch < Math.PI - p, 'below the plain mirror of the top');
  near(Math.abs(u.heading), Math.PI, 1e-9, 'facing back');
}

{
  const { SpaceShooter } = await import('../public/js/game/spaceshooter.js');
  const { Cruise } = await import('../public/js/game/craftcruise.js');
  const { w: world, empire } = battle(2);
  const fighter = world.spawn(T('TIE_Fighter_Squadron'), empire, 0, 0).fighters[0];
  fighter.z = 2400;
  const shots = [];
  world.audio = { playPilotShot(name, muzzle) { shots.push({ name, height: muzzle.z }); } };
  world.launch = () => true;
  const pilot = Object.assign(Object.create(SpaceShooter.prototype), {
    world, me: fighter, ctl: { fire: true }, energy: 1, stats: { shots: 0 }, cam: { shake: 0 },
    q: new THREE.Quaternion(), r: {}, alternate: { step() {}, leavesOut: () => false }, cruise: new Cruise()
  });
  pilot.buildGuns();
  pilot.fighterGuns(fighter, DT);
  assert.ok(shots.length, 'a piloted fighter plays its laser sound');
  assert.equal(shots[0].name, fighter.type.str('SFXEvent_Fire'));
  assert.ok(Math.abs(shots[0].height - fighter.z) < 100, 'the sound starts at flight altitude');
}

{
  // Two squadrons, each led by a craft on the tail of an enemy wingman: neither side may drive the other faster and faster.
  const { w, empire, rebel } = battle(2);
  const pair = [w.spawn(T('TIE_Interceptor_Squadron'), empire, 0, 0), w.spawn(T('A_Wing_Squadron'), rebel, 300, 0)];
  w.dogfight = (u, squad, target, lead) => (u === lead ? { x: 0, y: 0, z: NaN, v: target.fighters[1].speed } : null);
  for (let step = 0; step < 60; step++) {
    for (const [i, squad] of pair.entries()) {
      const [lead, wing] = squad.fighters;
      squad.mode = 'combat';
      squad.target = pair[1 - i];
      squad.err = 1e4; // the wing is far behind its place
      wing.x = lead.x - Math.cos(lead.heading) * 2000;
      wing.y = lead.y - Math.sin(lead.heading) * 2000;
      for (const f of [lead, wing]) {
        w.updateFighter(f, DT);
        f.speed = f.fstate.move.want;
      }
    }
  }
  const fastest = Math.max(...pair.map(squad => squad.fighters[0].maxSpeed));
  for (const squad of pair)
    for (const f of squad.fighters.slice(0, 2)) assert(f.speed <= 1.51 * fastest, `a chase stays within the craft's speeds: ${f.speed} for ${fastest}`);
}

console.log('space fighters: ok');
