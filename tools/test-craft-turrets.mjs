// The turrets of a craft the player flies in space Battlefront: every bolt starts at the end of the drawn barrel and
// leaves along it, at any size of the craft, only once the barrel points at the target, and never at a target the
// turret cannot turn to. The picture's own code (Renderer.aimTurrets) poses the turrets here.
import assert from 'node:assert/strict';
const THREE = await import('three');
const { SelfAimedGuns } = await import('../public/js/game/fighterguns.js');
const { Unit, World } = await import('../public/js/game/sim.js');
const { Renderer } = await import('../public/js/game/render.js');

const DEG = Math.PI / 180,
  STEP = 1 / 30;

const record = tags => ({
  name: 'Test',
  str: name => String(tags[name] ?? ''),
  num: (name, standard = 0) => (tags[name] === undefined ? standard : Number(tags[name])),
  bool: (name, standard = false) => tags[name] ?? standard,
  list: () => [],
  categories: () => new Set(['FIGHTER'])
});

// A model of bones: name, the bone it hangs on, its place, and which way its X and Y axes point there.
function modelOf(rows) {
  const root = new THREE.Group(),
    byName = new Map();
  for (const [name, parent, place, x = [1, 0, 0], y = [0, 1, 0]] of rows) {
    const bone = new THREE.Object3D(),
      across = new THREE.Vector3(...x),
      along = new THREE.Vector3(...y);
    bone.name = name;
    bone.position.set(...place);
    bone.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, along, across.clone().cross(along)));
    bone.userData.rest = { p: bone.position.clone(), q: bone.quaternion.clone(), s: bone.scale.clone() };
    (byName.get(parent) || root).add(bone);
    byName.set(name, bone);
  }
  root.updateMatrixWorld(true);
  return { root, bone: name => (name ? byName.get(name) : undefined), mesh: () => undefined, proxies: [], syncFromBones() {} };
}

// Models look along -Y: a bone with this X axis points forward.
const AHEAD = [0, -1, 0],
  LEFT = [1, 0, 0];

function craftOf({ scale, tags = {}, hull, guns }) {
  const model = modelOf(hull),
    unit = Object.assign(Object.create(Unit.prototype), {
      x: 500, y: -300, z: 40, heading: 0.7, pitch: 0.2, roll: -0.35,
      scale, model, isFighter: true, cloaked: false, hitRadius: 5,
      type: record(tags), player: { id: 0, team: 1 }, world: { modelOpts: {} },
      hardpoints: [], turrets: [], abilities: [], parts: [], engineGlows: [],
      mods: { weaponDelay: 1 }, bonus: { fireRate: 1 }, statuses: []
    });
  model.root.quaternion.identity();
  for (const { def, attach } of guns) {
    const hardpoint = {
      unit, def: record(def), kind: 'HARD_POINT_WEAPON_LASER', proj: record({ Max_Speed: 60 }), isWeapon: true, alive: true, modes: 31, delays: null,
      turret: def.Is_Turret ? def.Turret_Rotate_Extent_Degrees * DEG : -1,
      coneHalf: ((def.Fire_Cone_Width || 0) / 2) * DEG, coneUp: ((def.Fire_Cone_Height || 0) / 2) * DEG,
      range: 900, minRange: 0, restrict: new Set(), rechargeMin: 0.2, rechargeMax: 0.2, pulses: 1, pulseDelay: 0, pulsesLeft: 0, pulseTimer: 0, cooldown: 0,
      fireIndex: 0, fireLocal: [], local: { x: 0, y: 0, z: 0 }, facing: 0, fireYaw: 0, frame: null, attach: null, turretPivot: null, heldAim: null, onTurret: false,
      randomBetweenBones: false, projDamage: 3, damageType: 'Damage_Default', inaccuracy: new Map(), target: null, model: null,
      worldPos: out => Object.assign(out, { x: unit.x, y: unit.y, z: unit.z })
    };
    unit.hardpoints.push(hardpoint);
    unit.attachHardpoint(hardpoint);
    if (attach) hardpoint.model = modelOf(attach);
  }
  unit.setupAnimation();
  unit.obj = new THREE.Group();
  return unit;
}

// Where the picture has the end of a barrel, and which way the barrel points: along the X axis of its bone in these models.
function drawnBarrel(unit, hardpoint, fireBone) {
  unit.obj.scale.setScalar(unit.scale);
  unit.syncObj();
  const inst = hardpoint.model || unit.model,
    place = new THREE.Matrix4().copy(unit.obj.matrix);
  if (hardpoint.model) place.multiply(unit.model.bone(hardpoint.def.str('Attachment_Bone')).matrixWorld);
  inst.root.updateMatrixWorld(true);
  const bone = inst.bone(fireBone),
    end = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).applyMatrix4(place);
  return { end, way: new THREE.Vector3().setFromMatrixColumn(bone.parent.matrixWorld, 0).transformDirection(place) };
}

const renderer = Object.create(Renderer.prototype);

// Flies the craft for a while with one enemy, in its own frame at (ahead, left, up), and measures every shot.
function fly(unit, seconds, [ahead, left, up]) {
  const shots = [];
  const enemy = { isFighter: true, dead: false, hitRadius: 6, heading: 0, speed: 0, type: { tag: 'SpaceUnit', categories: () => new Set() }, player: { team: 2 } };
  const spot = new THREE.Vector3(left, -ahead, up).applyQuaternion((unit.syncObj(), unit.obj.quaternion));
  Object.assign(enemy, { x: unit.x + spot.x, y: unit.y + spot.y, z: unit.z + spot.z, l1x: undefined });
  const world = Object.assign(Object.create(World.prototype), {
    time: 0,
    leadPoint: (projectile, shooter, target) => ({ x: target.x, y: target.y, z: target.z }),
    launch(projectile, shooter, target, part, x, y, z, damageType, inaccuracy, options) {
      const start = new THREE.Vector3(x, y, z),
        way = new THREE.Vector3(target.x - x, target.y - y, target.z - z).normalize(),
        [gun] = shooter.hardpoints,
        barrels = [...new Set([gun.def.str('Fire_Bone_A'), gun.def.str('Fire_Bone_B')])].map(name => drawnBarrel(shooter, gun, name)),
        nearest = barrels.sort((one, other) => one.end.distanceTo(start) - other.end.distanceTo(start))[0];
      shots.push({ away: nearest.end.distanceTo(start), angle: nearest.way.angleTo(way) / DEG, time: this.time, options });
      return true;
    }
  });
  const guns = new SelfAimedGuns(world, unit, [unit.hardpoints[0]], () => {});
  for (let time = 0; time < seconds; time += STEP) {
    // the picture poses the turrets as the battle holds them, so the shots of this step are measured after it
    const { launch } = world,
      waiting = [];
    world.launch = (...shot) => waiting.push(shot) && true;
    guns.step(STEP, null, () => [enemy], []);
    renderer.aimTurrets(unit, STEP);
    world.launch = launch;
    for (const shot of waiting) world.launch(...shot);
    world.time += STEP;
  }
  guns.release();
  renderer.aimTurrets(unit, 10);
  return shots;
}

const TURRET = { Is_Turret: true, Turret_Bone_Name: 'Turret', Barrel_Bone_Name: 'Barrel', Turret_Rotate_Speed: 5, Turret_Elevate_Extent_Degrees: 80, Fire_Bone_A: 'Muzzle', Fire_Bone_B: 'Muzzle' };
const attachedModel = muzzleWay => [
  ['Turret', null, [0, 0, 0], AHEAD, LEFT],
  ['Barrel', 'Turret', [0.1, 0, 0.2]],
  ['Muzzle', 'Barrel', [1.2, 0.1, 0], ...muzzleWay]
];
// The hull has a gun of its own at the nose whose bone has the name of the turret's.
const hull = [
  ['Muzzle', null, [-3.4, -4, 0.2], AHEAD, LEFT],
  ['Top', null, [0.1, -0.7, 1.9]],
  // (hung upside down under the craft)
  ['Belly', null, [0.1, -5, -0.9], [-1, 0, 0], [0, 1, 0]]
];
const crafts = {
  'a turret on top': scale => craftOf({ scale, hull, guns: [{ def: { ...TURRET, Attachment_Bone: 'Top', Turret_Rotate_Extent_Degrees: 180, Fire_Cone_Width: 179, Fire_Cone_Height: 80 }, attach: attachedModel([]) }] }),
  'one whose fire bone points aside': scale =>
    craftOf({ scale, hull, guns: [{ def: { ...TURRET, Attachment_Bone: 'Top', Turret_Rotate_Extent_Degrees: 180, Fire_Cone_Width: 179, Fire_Cone_Height: 80 }, attach: attachedModel([[0, 1, 0], [0, 0, 1]]) }] }),
  'a turret under the craft': scale => craftOf({ scale, hull, guns: [{ def: { ...TURRET, Attachment_Bone: 'Belly', Turret_Rotate_Extent_Degrees: 180, Fire_Cone_Width: 179, Fire_Cone_Height: 80 }, attach: attachedModel([]) }] }),
  "the craft's own turret": scale =>
    craftOf({
      scale,
      tags: { Turret_Bone_Name: 'Turret', Barrel_Bone_Name: 'Barrel', Turret_Rotate_Extent_Degrees: 180, Turret_Elevate_Extent_Degrees: 80, Turret_Rotate_Speed: 5 },
      hull: [
        ['Turret', null, [0, 1, 0.8], AHEAD, LEFT],
        ['Barrel', 'Turret', [0.1, 0, 0.2]],
        ['Muzzle', 'Barrel', [1.2, 0, 0]]
      ],
      guns: [{ def: { Fire_Bone_A: 'Muzzle', Fire_Bone_B: 'Muzzle', Fire_Cone_Width: 45, Fire_Cone_Height: 80 } }]
    })
};
const reached = [[300, 0, 0], [250, 180, 40], [120, -240, 60], [200, 90, 90]],
  below = ([ahead, left, up]) => [ahead, left, -up];

for (const [name, make] of Object.entries(crafts))
  for (const scale of [1, 2, 4])
    for (const place of reached.map(name.includes('under') ? below : one => one)) {
      const shots = fly(make(scale), 2, place),
        what = `${name}, size ${scale}, enemy at ${place}`;
      assert(shots.length >= 3, `${what}: it fires, ${shots.length} shots`);
      for (const { away, angle } of shots) {
        assert(away < 0.02 * scale, `${what}: a shot starts ${away.toFixed(2)} from the end of the drawn barrel`);
        assert(angle < 1.6, `${what}: a shot leaves ${angle.toFixed(1)} degrees off the drawn barrel`);
      }
    }

// Not at what lies past the turret's turn or the lift of its barrels.
for (const [name, make] of Object.entries(crafts))
  for (const place of [[-300, 40, 0], [-150, -200, 0], [60, 20, 300], [60, 20, -300]])
    assert.equal(fly(make(1), 2, place).length, 0, `${name}: no shot at an enemy at ${place}`);

// The turret has to turn a quarter round first: 5 degrees a step takes 18 steps.
{
  const shots = fly(crafts['a turret on top'](1), 2, [0, 300, 0]);
  assert(shots.length > 0 && shots[0].time > 0.5, 'no shot before the barrels are there: ' + shots[0]?.time);
}

// Two barrels fire in turn, each from its own end.
{
  const twin = craftOf({
    scale: 4, hull,
    guns: [{ def: { ...TURRET, Fire_Bone_B: 'Other', Attachment_Bone: 'Top', Turret_Rotate_Extent_Degrees: 180, Fire_Cone_Width: 179, Fire_Cone_Height: 80 }, attach: [...attachedModel([]), ['Other', 'Barrel', [1.2, -0.1, 0]]] }]
  });
  const shots = fly(twin, 2, [250, 180, 40]);
  assert(shots.length >= 3 && shots.every(({ away, angle }) => away < 0.08 && angle < 1.6), 'both barrels');
}
// Multiplayer: the pilot's page tells how the turrets are held, the host starts the shot at the end of that barrel, and
// the other pages hold the turrets the same way.
for (const [name, make] of Object.entries(crafts)) {
  const { craftTurrets, heldTurrets, holdTurrets, takeHeldAim, heldAimOf, letTurretsGo, HELD_TURRET } = await import('../public/js/game/craftturrets.js'),
    { RemotePilot } = await import('../public/js/game/remotepilot.js'),
    [own, host, other] = [make(2), make(2), make(2)],
    turrets = craftTurrets(own, own.hardpoints),
    turret = turrets.get(own.hardpoints[0]);
  turret.held.yaw = 0.6;
  turret.held.pitch = 0.3;
  // (a shot can come before the first word of the turrets)
  const pilot = Object.assign(Object.create(RemotePilot.prototype), { me: host, turretModel: null, turrets: null });
  pilot.turretMuzzle([0, 0]);
  holdTurrets(host, JSON.parse(JSON.stringify(heldTurrets(turrets))));
  const start = pilot.turretMuzzle([0, 0]);
  renderer.aimTurrets(host, STEP);
  assert(start && drawnBarrel(host, host.hardpoints[0], 'Muzzle').end.distanceTo(new THREE.Vector3(start.x, start.y, start.z)) < 0.01, `${name}: the host's shot starts at its barrel`);

  const told = heldAimOf(host, host.hardpoints[0]);
  takeHeldAim(other, other.hardpoints[0], HELD_TURRET, told.yaw, told.pitch);
  renderer.aimTurrets(other, STEP);
  assert(drawnBarrel(other, other.hardpoints[0], 'Muzzle').end.distanceTo(new THREE.Vector3(start.x, start.y, start.z)) < 0.01, `${name}: another page draws it there`);
  takeHeldAim(other, other.hardpoints[0], 0, 0, 0);
  letTurretsGo(host);
  for (const unit of [host, other]) assert.equal(heldAimOf(unit, unit.hardpoints[0]), null, `${name}: let go`);

  // what a page sends is checked
  for (const wrong of [null, 'x', [0, NaN, 0], [99, 1, 1], new Array(300).fill(0)]) holdTurrets(host, wrong);
  assert.equal(heldAimOf(host, host.hardpoints[0]), null, `${name}: nothing from a wrong message`);
  assert.equal(pilot.turretMuzzle([99, 0]), null);
  assert.equal(pilot.turretMuzzle([0, -1]), null);
}
// The pilot's own page draws its shot at once: from the end of the barrel, the way the barrel points, and not a frame ahead.
{
  const { SpaceNet } = await import('../public/js/game/spacenet.js'),
    { placeOnUnit } = await import('../public/js/game/sim.js'),
    unit = crafts['a turret on top'](4),
    target = { x: 900, y: 0, z: 60, dead: false },
    point = { x: 940, y: 30, z: 80 },
    muzzle = placeOnUnit(unit, 6, 1, 9, { x: 0, y: 0, z: 0 }),
    sent = [],
    net = Object.assign(Object.create(SpaceNet.prototype), {
      game: { spaceShooter: { me: unit } }, world: { projectiles: [], units: [], time: 0 },
      own: 1, bolts: [], looks: new Map([['Laser', { speed: 2000, length: 5, width: 1 }]]), battle: { revision: 1 },
      session: { send: (to, message) => sent.push(message) }, hostId: () => 7
    }),
    fire = turret => net.launch({ name: 'Laser' }, unit, target, null, muzzle.x, muzzle.y, muzzle.z, 'Damage_Default', null, { range: 900, turret });
  fire({ index: 2, barrel: 1, point });
  const [bolt] = net.bolts,
    barrelWay = new THREE.Vector3(point.x - muzzle.x, point.y - muzzle.y, point.z - muzzle.z);
  assert.deepEqual(sent[0].g, [2, 1]);
  assert(new THREE.Vector3(bolt.vx, bolt.vy, bolt.vz).angleTo(barrelWay) < 1e-6, 'along the barrel');
  // (the craft has flown on by the frame that draws it)
  unit.x += 30;
  net.afterMirror(1 / 60);
  assert(Math.hypot(bolt.x - muzzle.x - 30, bolt.y - muzzle.y, bolt.z - muzzle.z) < 1e-6, 'first drawn at the muzzle');
  fire(null);
  assert.equal(sent[1].g, undefined);
  assert.equal(net.bolts[1].leaves, null, 'other guns as before');
}
console.log('craft turrets ok');
