// Puts the battle a script asks for with HUD.Show_Distant_Battle on the screen: finds what the ships of both sides look
// like, plans the battle (distantbattle.js) and draws it. All of it is drawing on each player's own page.
import * as THREE from 'three';
import { db } from '../gamedata.js';
import { buildModel, getModelData, preloadModels } from '../model.js';
import { rowFor } from './battleeffects.js';
import { DistantLights, DistantView, planDistantBattle } from './distantbattle.js';
import { DistantShips } from './distantships.js';
import { VOLLEYS } from './distantvolleys.js';
import { boltTint } from './extrafx.js';
import { BoltBatch, SpriteBatch, boltTex, glowTex } from './render.js';
import { scaleIn } from './sim.js';
import { unitTeamColor } from './teamcolor.js';

const MOST_GLOWS = 12000;
const MOST_BOLTS = 7000;
const MOST_SMOKE = 10000;
const LARGE_THING = 400; // smaller things on the map are in nobody's way
const TINTS = [[0.35, 1, 0.4], [1, 0.3, 0.2]];

const modelFiles = type => [type.str('Space_Model_Name'), ...type.list('HardPoints').map(name => db.hardpoint(name)?.str('Model_To_Attach'))].filter(Boolean);

export class DistantBattle {
  static async create(renderer, world, scenery, request, shots = []) {
    const types = request.sides.map(side => side.ships.map(({ type, often }) => ({ type: db.type(type), often })).filter(({ type }) => type));
    await preloadModels(types.flat().flatMap(({ type }) => modelFiles(type)));
    return new DistantBattle(renderer, world, scenery, request, types, shots);
  }

  constructor(renderer, world, scenery, request, types, shots) {
    this.renderer = renderer;
    this.world = world;
    this.kinds = request.sides.map((side, index) => kindsOf(world, types[index], world.players.find(player => player.id === side.player)));
    const plan = planDistantBattle({
      seed: request.seed,
      bounds: world,
      solids: solidsOf(scenery),
      sides: this.kinds,
      ships: request.ships,
      outerShips: request.outerShips,
      craft: request.craft,
      spread: request.spread,
      layout: request.layout
    });
    const colors = colorsOf(request, types, shots),
      looks = request.sides.map((side, index) => ({ color: colors[index], kinds: VOLLEYS[side.shots] || VOLLEYS.Lasers })),
      playBlast = request.explosions ? (x, y, z, size) => !!renderer.flightEffects?.explosion(x, y, z, size, true) : undefined;
    this.batches = { glows: new SpriteBatch(MOST_GLOWS, glowTex()), bolts: new BoltBatch(MOST_BOLTS, boltTex()), smoke: new SpriteBatch(MOST_SMOKE, glowTex()) };
    this.dressBatches();
    this.lights = new DistantLights(plan, this.batches, looks, playBlast);
    this.ships = new DistantShips(renderer.scene, plan, this.kinds, world, { most: request.nearShips, always: request.nearAlways });
    this.view = new DistantView();
    this.frustum = new THREE.Frustum();
    this.matrix = new THREE.Matrix4();
    this.time = world.time;
  }

  dressBatches() {
    const { glows, bolts, smoke } = this.batches;
    // smoke takes light away from what is behind it
    smoke.mesh.material.blendSrc = THREE.ZeroFactor;
    smoke.mesh.material.blendDst = THREE.OneMinusSrcColorFactor;
    for (const [order, batch] of [smoke, glows, bolts].entries()) {
      batch.mesh.renderOrder = -45 + order;
      batch.mesh.visible = false;
      this.renderer.scene.add(batch.mesh);
    }
  }

  // Once a frame, before the scene is drawn.
  step(dt) {
    const { renderer, world, view, ships, lights } = this,
      { camera } = renderer;
    ships.step(renderer.renderer);
    if (!ships.isReady) return;
    const isInside = !!camera.userData.shipInterior;
    ships.setVisible(!isInside);
    for (const { mesh } of Object.values(this.batches)) mesh.visible = !isInside;
    if (isInside) return;
    // the time of the battle goes on in steps, this between them as well
    this.time = Math.max(world.time - 0.1, Math.min(world.time + 1 / 30, this.time + dt));
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    view.set(camera.position, this.frustum.planes.slice(0, 4), camera.far);
    lights.look(view);
    lights.draw(this.time);
    ships.draw(this.time, dt, view, lights.seen);
  }

  dispose() {
    this.ships.dispose();
    for (const { mesh } of Object.values(this.batches)) {
      this.renderer.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.uniforms.map.value.dispose();
      mesh.material.dispose();
    }
  }
}

// What a side's ships look like, shortest first.
function kindsOf(world, types, player) {
  const kinds = [];
  for (const { type, often } of types) {
    const data = getModelData(type.str('Space_Model_Name'));
    if (!data) continue;
    const { box } = buildModel(data, { headless: true }),
      scale = scaleIn(world, type),
      color = player ? unitTeamColor(world.colorize !== false, type, player.factionName, player.color) : null;
    kinds.push({ type, data, box, scale, color, often, length: (box.max.y - box.min.y) * scale });
  }
  return kinds.sort((one, other) => one.length - other.length || (one.type.name < other.type.name ? -1 : 1));
}

// The planets and other large things about the map, as balls.
function solidsOf(scenery) {
  const balls = [],
    box = new THREE.Box3();
  for (const { group, inst } of scenery || []) {
    if (!inst) continue;
    group.updateMatrixWorld(true);
    const { center, radius } = box.copy(inst.box).applyMatrix4(inst.root.matrixWorld).getBoundingSphere(new THREE.Sphere());
    // (half the corner of the box round a ball is outside the ball)
    if (radius > LARGE_THING) balls.push({ x: center.x, y: center.y, z: center.z, r: radius / Math.sqrt(3) });
  }
  return balls;
}

// What the shots of both sides are drawn in. When both fire the same, the second takes its next most common color.
function colorsOf({ sides }, types, shots) {
  const [first, second] = types.map(ships => gunColors(ships, shots)),
    isSame = first[0] && second[0]?.join() === first[0].join();
  return sides.map((side, index) => side.color || (index ? (isSame && second[1]) || second[0] : first[0]) || TINTS[index]);
}

// The colors its guns fire, the most common first: by the mode's own list, else by the name of the shot.
function gunColors(types, shots) {
  const votes = new Map();
  for (const { type } of types)
    for (const name of type.list('HardPoints')) {
      const shot = db.type(db.hardpoint(name)?.str('Fire_Projectile_Type'));
      if (!shot || !/LASER/i.test(shot.name) || /ION/i.test(shot.name)) continue;
      const color = rowFor(shots, shot.name.toUpperCase())?.color || boltTint(shot),
        id = color.join();
      votes.set(id, { color, count: (votes.get(id)?.count || 0) + 1 });
    }
  return [...votes.values()].sort((one, other) => other.count - one.count).map(({ color }) => color);
}
