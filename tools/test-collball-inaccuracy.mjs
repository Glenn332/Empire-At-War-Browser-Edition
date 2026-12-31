// Fighters and bombers carry Collision_Box_Modifier 2.0. As in the original game that lets a shot which misses the
// collision mesh still hit, but only when its step crosses the box around the mesh. Without that box the modifier is a
// free sphere as wide as twice the craft, and the Fire_Inaccuracy_Distance of a capital ship's guns no longer makes
// them miss (issue #44).
import assert from 'node:assert/strict';
const { World, Unit } = await import('../public/js/game/sim.js');
const { LandWorld } = await import('../public/js/game/land.js');
const { seedSim, simRandom } = await import('../public/js/game/simrandom.js');
const THREE = await import('../public/vendor/three/build/three.module.js');

const DT = 1 / 30;
// The craft: a visible hull 40 long inside a COLLISIONBOX of 26 x 60 x 12, about the proportions of a Skipray Blastboat.
const HULL = [20, 40, 10],
  BOX = [26, 60, 12];

const boxMesh = (name, [w, l, h], collision) => {
  const pos = [];
  for (const z of [-h / 2, h / 2]) for (const y of [-l / 2, l / 2]) for (const x of [-w / 2, w / 2]) pos.push(x, y, z);
  const indices = new Uint16Array([
    0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3
  ]);
  return {
    name,
    bone: 0,
    collision,
    hidden: collision,
    bbox: [-w / 2, -l / 2, -h / 2, w / 2, l / 2, h / 2],
    subs: [
      {
        material: { shader: collision ? 'meshcollision.fx' : 'meshgloss.fx', params: {} },
        geometry: { nVerts: 8, nPrims: 12, stride: 12, format: 'alD3dVertN', indices, vertices: { pos: new Float32Array(pos) } }
      }
    ]
  };
};
const modelOf = (hull, box) => ({
  bones: [{ name: 'Root', parent: -1, visible: true, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] }],
  meshes: [boxMesh('Hull', hull, false), boxMesh('COLLISIONBOX', box, true)],
  proxies: []
});
const typeOf = (category, tags = {}) => ({
  collidable: true,
  categories: () => new Set([category]),
  num: (key, fallback) => tags[key] ?? fallback,
  bool: () => true
});

function shipOf(category, modifier, hull = HULL, box = BOX, trueSizes = null) {
  const unit = Object.assign(Object.create(Unit.prototype), {
    type: typeOf(category, { Collision_Box_Modifier: modifier }),
    world: { modelOpts: { headless: true }, trueSizes },
    obj: new THREE.Object3D(),
    scale: 1,
    fxReach: 0,
    isFighter: category === 'FIGHTER',
    targetableUnit: true,
    player: { id: 1, team: 1 },
    ...{ x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, dead: false }
  });
  unit.takeModelShape(modelOf(hull, box));
  return unit;
}
const worldOf = unit =>
  Object.assign(Object.create(World.prototype), {
    units: [unit],
    projectiles: [],
    min: { x: -4000, y: -4000 },
    max: { x: 4000, y: 4000 },
    jammers: [],
    fx: {},
    pickHardpoint: () => null
  });

// Whether a shot along the line through (x, y, z) from -y to +y hits, flown in steps as the battle does.
function lineHits(world, x, z) {
  const step = 25;
  world.makeHitGrid();
  for (let y = -300; y < 300; y += step) if (world.shotStrike(0, x, y, z, x, y + step, z, step) >= 0) return true;
  return false;
}

// Real shots of World.launch, with the scatter it gives them, at a craft on a random heading.
function hitRate(unit, inaccuracy, range, distance, shots = 3000) {
  const world = worldOf(unit),
    category = [...unit.type.categories()][0],
    shot = {
      str: key => (key === 'Projectile_Category' ? 'LASER' : ''),
      num: (key, fallback) => ({ Max_Speed: 30, Projectile_Damage: 1, Projectile_Max_Flight_Distance: 3000 })[key] ?? fallback,
      vec: (key, fallback) => fallback,
      list: () => [],
      bool: (key, fallback = false) => fallback
    },
    shooter = { type: typeOf('CAPITAL'), player: { team: 0 }, bonus: { damage: 1 }, mods: { damageDealt: 1 }, abilities: [] };
  let made = null,
    hits = 0;
  world.showProjectile = projectile => (made = projectile);
  for (let i = 0; i < shots; i++) {
    const angle = simRandom() * Math.PI * 2;
    unit.heading = simRandom() * Math.PI * 2;
    world.launch(
      shot,
      shooter,
      unit,
      null,
      Math.cos(angle) * distance,
      Math.sin(angle) * distance,
      0,
      '',
      new Map([[category, inaccuracy]]),
      {
        range
      }
    );
    world.makeHitGrid();
    const step = made.speed * DT;
    let { x, y, z } = made;
    for (let flown = 0; flown < distance + 200; flown += step) {
      const x1 = x + made.vx * DT,
        y1 = y + made.vy * DT,
        z1 = z + made.vz * DT;
      if (world.shotStrike(0, x, y, z, x1, y1, z1, step) >= 0) {
        hits++;
        break;
      }
      [x, y, z] = [x1, y1, z1];
    }
  }
  return hits / shots;
}

seedSim(44);
{
  // Heading 0 puts the model's length along x: the craft is 60 by 26 by 12 in the world.
  const world = worldOf(shipOf('BOMBER', 2));
  assert(lineHits(world, 0, 0), 'a shot at the centre hits');
  assert(lineHits(world, 29, 5), 'a shot through the edge of the collision box hits');
  assert(!lineHits(world, 0, 20), 'a shot 14 above the collision box misses');
  assert(!lineHits(world, 38, 0), 'a shot 8 past the nose misses');
}
{
  // Turned by 45 degrees, the box round the mesh is wider than the mesh: that rim is what the modifier adds.
  const line = [27, 0],
    turned = modifier => Object.assign(shipOf('BOMBER', modifier), { heading: Math.PI / 4 });
  const through = unit => {
    const world = worldOf(unit);
    world.makeHitGrid();
    return world.shotStrike(0, line[0] - 1, -27, line[1], line[0], -26, line[1], 1.5) >= 0;
  };
  assert(through(turned(2)), 'with the modifier the corner of the box round the mesh is hit');
  assert(!through(turned(1)), 'without it only the mesh is');
}
{
  // However the craft is turned, a shot that hits its mesh crosses the box first.
  const unit = shipOf('BOMBER', 2),
    world = worldOf(unit);
  for (let i = 0; i < 2000; i++) {
    unit.heading = simRandom() * 6;
    unit.pitch = simRandom() * 2 - 1;
    unit.roll = simRandom() * 2 - 1;
    const at = () => (simRandom() * 2 - 1) * 45,
      line = [at(), at(), at(), at(), at(), at()];
    const mesh = world.meshStep(unit, ...line),
      box = world.boundsStep(unit, 100, ...line);
    if (mesh >= 0) assert(box >= 0 && box <= mesh + 1e-6, 'the box holds the mesh');
  }
}
{
  // A mode with true sizes gives its craft a ball to hit, whatever their modifier (truesizes.js).
  const world = worldOf(shipOf('FIGHTER', 2, HULL, BOX, { scaleOf: () => 1, craftBall: () => 35 }));
  assert(lineHits(world, 0, 30) && lineHits(world, 33, 0), 'a shot inside the ball hits');
  assert(!lineHits(world, 0, 40), 'a shot past it misses');
}

const percent = rate => (rate * 100).toFixed(1) + '%';
const capital = hitRate(shipOf('BOMBER', 2), 70, 1800, 700),
  laser = hitRate(shipOf('BOMBER', 2), 5, 800, 400),
  still = hitRate(shipOf('BOMBER', 2), 0, 800, 400);
assert(capital < 0.2, `a capital ship's gun (inaccuracy 70) mostly misses a bomber at 700: hit ${percent(capital)}`);
assert(laser > 0.9, `an anti-fighter laser (inaccuracy 5) still hits it at 400: ${percent(laser)}`);
assert.equal(still, 1, 'a gun without scatter always hits');

const cruiser = hitRate(shipOf('CAPITAL', 1, [300, 900, 200], [300, 900, 200]), 70, 1800, 1200);
assert(cruiser > 0.95, `the same gun hits a capital ship: ${percent(cruiser)}`);

{
  // A hardpoint's own collision mesh, outside the hull, is still what a shot strikes.
  const unit = shipOf('CAPITAL', 1, [300, 900, 200], [300, 900, 200]),
    turret = shipOf('CAPITAL', 1, [40, 40, 40], [40, 40, 40]).coll,
    hp = { alive: true, destroyable: true };
  unit.hpColl = [{ hp, coll: turret, r: 220, inv: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -130, 1] }];
  unit.hardpoints = [];
  unit.finishHardpoints();
  const world = worldOf(unit);
  assert(lineHits(world, 0, 140), 'a shot at the turret above the hull hits');
  assert.equal(world.strikePart, hp, 'and names its hardpoint');
}
{
  // Land battles test shots the same way.
  const world = Object.create(LandWorld.prototype),
    holder = new THREE.Object3D(),
    root = new THREE.Object3D();
  holder.add(root);
  const unit = {
    type: typeOf('AIR', { Collision_Box_Modifier: 2 }),
    holder,
    inst: { model: modelOf(HULL, BOX), root, box: new THREE.Box3(new THREE.Vector3(-10, -20, -5), new THREE.Vector3(10, 20, 5)) },
    ...{ x: 0, y: 0, z: 0 }
  };
  world.time = 0;
  world.meshOf(unit);
  world.meshStrike(unit, 0, -50, 0, 0, 50, 0);
  const strikes = (x, z) => world.boundsStrike(unit, x, -50, z, x, 50, z) >= 0;
  assert(strikes(0, 0) && strikes(12, 5), 'on land the box round the mesh is hit');
  assert(!strikes(0, 15) && !strikes(20, 0), 'and nothing outside it, however near the centre');
}

console.log(
  `PASS: a bomber with Collision_Box_Modifier 2 is hit by ${percent(capital)} of capital shots, ${percent(laser)} of anti-fighter shots; a capital ship by ${percent(cruiser)}`
);
