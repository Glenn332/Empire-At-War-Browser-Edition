// What moves or burns on the ground of a battle over land: props with an animation of their own, the smoke, steam and
// lights of others, the map's animals, and the marks shots and wrecks leave.
import * as THREE from 'three';
import { AnimState, animName, loadALA } from '../ala.js';
import { db } from '../gamedata.js';
import { gfx } from '../gfx.js';
import { loadModel } from '../model.js';
import { kindKey, takePose } from './groundprops.js';
import { basisOf } from '../particlesim.js';
import { DecalBatch, Decals } from './landdecals.js';
import { Wildlife, isAmbient } from './landlife.js';

const MOVES_TO = 2600; // how far off what moves is drawn
const SMOKE_FROM = 2600, // a thing smokes from this near, and stops further off
  SMOKE_TO = 3000,
  MOST_SMOKE = 36,
  SMOKE_DETAIL = 0.3, // no more particles than this in the settings: none of it
  LOOK_EVERY = 0.4; // seconds
const HIDDEN = /SHADOW|COLLISION|STEALTH/i,
  DAMAGE_ONLY = /_ALT[1-9]/i;
const MARK_OVER = 0.9,
  MOST_OVER = 2.2; // a mark is flat, the ground is not: it is made smaller until the ground under it rises no more than this

const awayFrom = (eye, place) => Math.hypot(place.x - eye.x, place.y - eye.y);

// ---- marks ----

const facing = { x: 0, y: 0, z: 1 };
// The place of a mark on this ground, in place of a land map's own.
function seatOn(ground) {
  return function seat(index, x, y, wide, deep, angle) {
    const height = ground.heightAt(x, y);
    ground.normalAt(x, y, facing);
    const riseWithin = reach => {
      let most = 0;
      for (let across = -2; across <= 2; across++)
        for (let along = -2; along <= 2; along++) most = Math.max(most, ground.heightAt(x + across * reach, y + along * reach) - height + (facing.x * across * reach + facing.y * along * reach) / facing.z);
      return most;
    };
    let size = 1,
      rise = riseWithin(Math.max(wide, deep) / 4);
    while (rise >= MOST_OVER && size >= 0.3) {
      size *= 0.7;
      rise = riseWithin((Math.max(wide, deep) * size) / 4);
    }
    this.up.set(facing.x, facing.y, facing.z);
    this.q.setFromUnitVectors(this.Z, this.up).multiply(this.qz.setFromAxisAngle(this.Z, angle));
    this.mesh.setMatrixAt(index, this.m.compose(this.p.set(x, y, height + Math.min(rise, MOST_OVER) + MARK_OVER), this.q, this.s.set(wide * size, deep * size, 1)));
  };
}

export class GroundMarks {
  constructor(ground, tables, root) {
    this.ground = ground;
    this.world = { terrain: null, tables, time: 0 };
    this.decals = new Decals(this.world, root);
    this.decals.colors = new DecalBatch(this.world, root, true);
    this.decals.seat = this.decals.colors.seat = seatOn(ground);
  }

  // What a shot (without a size) or a blast so large leaves on the ground.
  burn(x, y, size = 0) {
    if (this.ground.waterAt(x, y) > -Infinity) return;
    const blast = size < 45 ? 'Small_Explosion_Land' : size < 130 ? 'Large_Explosion_Land' : 'Huge_Explosion_Land',
      mark = size ? db.type(blast)?.str('Explosion_Scorch_Mark') : 'EXPLOSION_SCORCH_MARK_TINY';
    if (mark) this.decals.surface(mark, x, y, 0, 'default');
  }

  step(time) {
    this.world.time = time;
    this.decals.update();
  }

  dispose() {
    for (const { mesh } of [this.decals, this.decals.colors]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
  }
}

// ---- what moves ----

const placed = new THREE.Matrix4();

export class GroundLife {
  constructor(ground, particles) {
    this.ground = ground;
    this.particles = particles;
    this.root = new THREE.Group();
    this.root.name = 'BattleLife';
    this.idles = new Map(); // by model: its animation, for those that move
    this.kinds = new Map(); // by model and state: the effects it has
    this.coming = new Set();
    this.moving = [];
    this.smoking = [];
    this.wild = null;
    this.wait = 0;
    this.version = -1;
    this.isGone = false;
  }

  moves(model) {
    return this.idles.has(model);
  }

  async load() {
    await this.loadKinds();
    await Promise.all([this.follow(), this.loadAnimals()]);
    return this;
  }

  // What smokes: what stands on the ground, and the buildings of the battle once they are damaged.
  burning() {
    const { things, standing, site } = this.ground,
      damaged = (site?.buildings || []).filter(({ state }) => state > 0).map(({ unit, state }) => ({ unit, state, model: unit.type.str('Space_Model_Name') }));
    return [
      ...things,
      ...damaged.flatMap(building => {
        const thing = [...standing.solids].find(solid => solid.unit === building.unit);
        return thing ? [{ ...building, type: thing.type, matrix: thing.matrix, scale: thing.scale }] : [];
      })
    ];
  }

  // What was put on the ground since may have a model of its own.
  async loadKinds() {
    const keyOf = ({ model, state, look }) => kindKey(model, state, look),
      fresh = new Map(
        this.burning()
          .filter(thing => !this.coming.has(keyOf(thing)))
          .map(thing => [keyOf(thing), thing])
      );
    for (const key of fresh.keys()) this.coming.add(key);
    await Promise.all([...fresh].map(([key, { model, type, state, look }]) => this.loadKind(key, model, type, state || 0, look)));
    return fresh.size > 0;
  }

  // (a thing with a look of its own stands still)
  async loadKind(key, name, type, state, look = null) {
    const model = await loadModel(name).catch(() => null),
      idle =
        model && !state && !look && type.behaviors?.().has('IDLE')
          ? await Promise.resolve(loadALA(animName(name, 'IDLE'))).catch(() => null)
          : null;
    if (idle) this.idles.set(name, idle);
    if (!model) return;
    takePose(model, look);
    model.root.updateMatrixWorld(true);
    const own = new RegExp(`_ALT${state}(?!\\d)`, 'i'),
      isHere = ({ name: effect, bone, hidden }) => {
        const isDamage = DAMAGE_ONLY.test(effect) || DAMAGE_ONLY.test(bone.name);
        return isDamage ? own.test(effect) || own.test(bone.name) : !hidden && !/engine/i.test(effect);
      },
      // (a building of the battle has its other effects as every unit has)
      effects = model.proxies.filter(isHere);
    for (const effect of effects) this.particles.state(effect.name);
    if (effects.length) this.kinds.set(key, effects.map(({ name: effect, bone }) => ({ name: effect, matrix: bone.matrixWorld.clone(), isDamage: DAMAGE_ONLY.test(effect) || DAMAGE_ONLY.test(bone.name) })));
  }

  // After things were put on the ground, taken off it or moved with it.
  async follow() {
    if (this.version === this.ground.version) return;
    this.version = this.ground.version;
    this.loadKinds().then(isNew => isNew && !this.isGone && (this.version = -1));
    for (const smoke of this.smoking) smoke.effect?.release();
    this.smoking = [];
    const before = new Map(this.moving.map(mover => [mover.thing, mover]));
    this.moving = [];
    const coming = [];
    for (const thing of this.burning()) {
      for (const effect of this.kinds.get(kindKey(thing.model, thing.state, thing.look)) || []) {
        if (thing.unit && !effect.isDamage) continue;
        placed.fromArray(thing.matrix).multiply(effect.matrix);
        const [x, y, z] = placed.elements.slice(12, 15);
        this.smoking.push({ name: effect.name, x, y, z, scale: thing.scale, basis: basisOf(placed.elements), away: 0, effect: null });
      }
      if (thing.unit || thing.state || thing.look || !this.moves(thing.model)) continue;
      const mover = before.get(thing);
      before.delete(thing);
      if (mover) {
        mover.holder.matrix.fromArray(thing.matrix);
        mover.holder.matrixWorldNeedsUpdate = true;
        this.moving.push(mover);
      } else coming.push(this.addMover(thing));
    }
    for (const mover of before.values()) this.root.remove(mover.holder);
    await Promise.all(coming);
  }

  async addMover(thing) {
    const model = await loadModel(thing.model),
      idle = this.idles.get(thing.model),
      holder = new THREE.Group();
    if (this.isGone) return;
    holder.add(model.root);
    holder.matrixAutoUpdate = false;
    holder.matrix.fromArray(thing.matrix);
    for (const [name, mesh] of model.meshByName) if (HIDDEN.test(name)) mesh.visible = false;
    const animation = new AnimState(model, idle, { loop: true, speed: thing.type.num('Idle_Anim_00_Rate_Mod', 1), time: Math.random() * idle.duration });
    this.moving.push({ thing, x: thing.x, y: thing.y, holder, animation });
    this.root.add(holder);
  }

  // The land game's animals, which keep to dry ground.
  async loadAnimals() {
    const { ground } = this,
      isOpen = (x, y) => ground.pastBattle(x, y) < 400 && (ground.water === null || ground.heightAt(x, y) > ground.water + 2);
    this.wild = new Wildlife({ terrain: { size: 3, heights: new Float32Array(9) }, units: [], isOpen, clear: () => true }, this.root, false);
    for (const { type, pos, rot, scale } of ground.map.objects) {
      const { x, y } = ground.fromMap(pos[0], pos[1]);
      if (isAmbient(type)) await this.wild.add(type, x, y, (rot[2] * Math.PI) / 180, scale || 1);
      else await this.addHerd(type, x, y);
    }
  }

  async addHerd(type, x, y) {
    const kinds = type.list('Spawned_Indigenous_Units_Type').map(name => db.type(name));
    if (!kinds.length || !kinds.every(kind => kind && isAmbient(kind))) return;
    const wide = type.num('Spawn_Indigenous_Units_Radius', 80),
      count = Math.min(12, type.num('Spawned_Indigenous_Units_Quantity', 6)),
      aside = () => (Math.random() - 0.5) * wide;
    for (let i = 0; i < count; i++) await this.wild.add(kinds[i % kinds.length], x + aside(), y + aside(), Math.random() * Math.PI * 2);
  }

  step(seconds, eye) {
    this.follow();
    for (const mover of this.moving) {
      mover.holder.visible = awayFrom(eye, mover) < MOVES_TO;
      if (mover.holder.visible) mover.animation.step(seconds);
    }
    if (seconds > 0) this.stepAnimals(seconds, eye);
    this.wait -= seconds;
    if (this.wait > 0) return;
    this.wait = LOOK_EVERY;
    this.lightSmoke(eye);
  }

  stepAnimals(seconds, eye) {
    this.wild.update(seconds, { x: eye.x, y: eye.y, r: MOVES_TO });
    for (const animal of this.wild.list) {
      animal.holder.visible = awayFrom(eye, animal) < MOVES_TO;
      if (animal.holder.visible) animal.holder.position.z = this.ground.heightAt(animal.x, animal.y) + (animal.lift || 0);
    }
  }

  // Only the nearest smoke.
  lightSmoke(eye) {
    let lit = 0;
    for (const smoke of this.smoking) smoke.away = awayFrom(eye, smoke);
    this.smoking.sort((one, other) => one.away - other.away);
    for (const smoke of this.smoking) {
      const { name, x, y, z, scale, basis } = smoke,
        isSeen = gfx.particle > SMOKE_DETAIL && lit < MOST_SMOKE && smoke.away < (smoke.effect ? SMOKE_TO : SMOKE_FROM);
      if (isSeen) {
        lit++;
        smoke.effect ||= this.particles.spawn(name, frame => Object.assign(frame, { x, y, z }), { scale, basis });
      } else if (smoke.effect) {
        smoke.effect.release();
        smoke.effect = null;
      }
    }
  }

  dispose() {
    this.isGone = true;
    for (const smoke of this.smoking) smoke.effect?.release();
  }
}
