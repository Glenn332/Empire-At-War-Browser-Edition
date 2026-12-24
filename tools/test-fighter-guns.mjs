// The guns of a fighter the player flies in a Battlefront battle: which aim themselves, how a turret turns and
// fires at its own rate, and how the pilot switches between kinds of weapon.
import assert from 'node:assert/strict';
const { SelfAimedGuns, gunKind, isIonCannon, launcherKind, nextKind, selfAimedHardpoints } = await import('../public/js/game/fighterguns.js');
const { OrbitSelfAimedGuns, selfAimedGuns } = await import('../public/js/game/orbitguns.js');
const { Quaternion, Vector3 } = await import('three');

const DEG = Math.PI / 180,
  STEP = 1 / 30;
const makeHardpoint = extra => ({
  kind: 'HARD_POINT_WEAPON_LASER',
  proj: { name: 'Proj_Laser' },
  alive: true,
  modes: 31,
  delays: null,
  turret: -1,
  onTurret: false,
  coneHalf: 22.5 * DEG,
  coneUp: 22.5 * DEG,
  fireYaw: 0,
  range: 500,
  minRange: 0,
  rechargeMin: 0.6,
  rechargeMax: 0.6,
  pulses: 2,
  pulseDelay: 0.2,
  pulsesLeft: 0,
  pulseTimer: 0,
  cooldown: 0,
  fireIndex: 0,
  fireLocal: [{ x: 5, y: 0, z: 1 }],
  projDamage: 3,
  damageType: 'Damage_Default',
  inaccuracy: new Map(),
  fireSfx: 'Fire',
  target: null,
  ...extra
});

const nose = makeHardpoint(),
  turret = makeHardpoint({ onTurret: true }),
  tail = makeHardpoint({ fireYaw: Math.PI }),
  ownTurret = makeHardpoint({ turret: 90 * DEG }),
  allRound = makeHardpoint({ coneHalf: Math.PI });
assert.deepEqual(selfAimedHardpoints({}, [nose, turret, tail, ownTurret, allRound], false), [turret, tail, ownTurret, allRound]);
assert.deepEqual(selfAimedHardpoints({}, [turret], false), [], 'a craft whose only gun is a turret keeps it on the trigger');
assert.deepEqual(selfAimedHardpoints({}, [turret], true), [turret], 'a craft with a gun of its own does not');

assert(isIonCannon({ kind: 'HARD_POINT_WEAPON_ION_CANNON' }, { name: 'Proj_Blue' }));
assert(!isIonCannon(null, { name: 'Proj_Station_Laser' }), '"ion" inside another word is no ion cannon');
assert.equal(gunKind({ ion: true, proj: { name: 'Proj_Blue' } }), 'Ion cannons');
assert.equal(gunKind({ ion: false, proj: { name: 'Proj_Blue' } }), 'Lasers');
assert.equal(launcherKind({ proj: { name: 'Proj_Ship_Proton_Torpedo' }, homing: true }), 'Torpedoes');
const kinds = ['Lasers', 'Ion cannons', 'Lasers'];
assert.equal(nextKind(kinds, null), 'Lasers');
assert.equal(nextKind(kinds, 'Lasers'), 'Ion cannons');
assert.equal(nextKind(kinds, 'Ion cannons'), null, 'and round to every kind again');

const unit = {
  x: 0,
  y: 0,
  z: 0,
  heading: 0,
  pitch: 0,
  roll: 0,
  scale: 1,
  mods: { weaponDelay: 1 },
  bonus: { fireRate: 1 },
  turretAim: { yaw: 0, rate: 90 * DEG, limit: Math.PI, held: false, ref: turret },
  type: { str: () => 'Turret' },
  model: { bone: () => ({}) },
  localOf: () => ({ x: 0, y: 0, z: 1 })
};
const shots = [];
const world = {
  restricted: () => false,
  canBear: () => false,
  launch: (projectile, shooter, target, part, x, y, z) => shots.push({ target, x, y, z })
};
const enemyAt = (x, y, extra) => ({ x, y, z: 0, dead: false, hitRadius: 5, type: { tag: 'SpaceUnit' }, ...extra });
const behind = enemyAt(-200, 0),
  nearer = enemyAt(-50, 0),
  far = enemyAt(-900, 0),
  carrier = enemyAt(-20, 0, { type: { tag: 'Projectile' } });
const guns = new SelfAimedGuns(world, unit, [turret], () => {});
const run = (seconds, chosen, enemies) => {
  for (let step = Math.round(seconds / STEP); step > 0; step--) guns.step(STEP, chosen, () => enemies, []);
};

run(1, null, [behind, far, carrier]);
assert.equal(shots.length, 0, 'no shot before the turret has turned to its target');
run(1, null, [behind, far, carrier]);
assert(shots.length > 0 && shots.every(shot => shot.target === behind), 'then it fires at the enemy it can reach');
assert(shots[0].x < 0, 'from the turned barrel');
shots.length = 0;
run(8, null, [behind]);
assert(shots.length >= 18 && shots.length <= 22, 'two shots each 0.8 s, as its hardpoint says: ' + shots.length);
shots.length = 0;
run(1, nearer, [behind]);
assert(shots.length > 0 && shots.every(shot => shot.target === nearer), 'the target the player chose goes first');
behind.dead = nearer.dead = true;
shots.length = 0;
run(3, far, []);
assert.equal(shots.length, 0, 'nothing in reach: no shots');
assert(Math.abs(unit.turretAim.yaw) < 1e-6, 'and the turret turns back to rest');
guns.release();
assert.equal(unit.turretAim.held, false);

// The same over the battlefield of a Planetary Battlefront battle, where the land battle keeps each gun's turret.
{
  const landGun = extra => ({
    hp: 'NO_SUCH_HARDPOINT',
    range: 300,
    minRange: 0,
    modes: 31,
    facing: 0,
    cone: 40 * DEG,
    muzzles: [],
    pulses: 2,
    pulseDelay: 0.2,
    recharge: 0.6,
    cooldown: 0,
    left: 0,
    timer: 0,
    target: null,
    turret: null,
    ...extra
  });
  const forward = landGun(),
    tail = landGun({ facing: Math.PI }),
    turretGun = landGun({ turret: { yaw: 0, extent: 2 * Math.PI } });
  const craft = { x: 0, y: 0, z: 100, squad: { abilities: [] } };
  assert.deepEqual(selfAimedGuns(craft, [forward, tail, turretGun], false), [tail, turretGun]);
  assert.deepEqual(selfAimedGuns(craft, [turretGun], false), [], 'a craft with nothing but turrets fires them on the trigger');
  assert.deepEqual(selfAimedGuns(craft, [turretGun], true), [turretGun]);

  const fired = [];
  const land = {
    targetEnemy: (unit, target) => !target.friend,
    gunExcludes: () => false,
    turnGunTurret: (state, yaw) => (state.yaw = yaw)
  };
  const level = new Quaternion(),
    about = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI);
  const foe = (x, extra) => ({ x, y: 0, z: 100, aimZ: 0, hitRadius: 5, ...extra });
  const aft = foe(-200),
    ahead = foe(150),
    friend = foe(-30, { friend: true });
  const own = new OrbitSelfAimedGuns(land, craft, [tail], (gun, target) => fired.push(target));
  const fly = (seconds, attitude, enemies) => {
    for (let step = Math.round(seconds / STEP); step > 0; step--) own.step(STEP, attitude, null, () => enemies, 1);
  };
  fly(8, level, [ahead, aft, friend]);
  assert(fired.length >= 18 && fired.length <= 22, 'two shots each 0.8 s: ' + fired.length);
  assert(fired.every(target => target === aft), 'the tail gun fires only behind, never at a friend');
  fired.length = 0;
  fly(2, about, [ahead, aft]);
  assert(fired.length > 0 && fired.every(target => target === ahead), 'turned about, what was ahead is behind');
  fired.length = 0;
  aft.dead = true;
  fly(1, level, [ahead]);
  assert.equal(fired.length, 0);
  assert(!own.engaged);
}
console.log('fighter guns ok');
