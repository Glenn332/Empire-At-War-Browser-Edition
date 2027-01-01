// Draws what a script changes in the picture of a battle (scenedata.js): the light of the map gets brighter, darker or
// another colour, and effects and models of the mod stand somewhere or fly their way. The page works it out in each frame
// from the time of the battle.
import * as THREE from 'three';
import { loadALO } from '../alo.js';
import { lighting, loadModel } from '../model.js';
import { unitById } from './battleids.js';
import { EffectWay, isOver, lightAt } from './scenedata.js';

const DEGREE = Math.PI / 180;
const OF_SUN = ['sunColor', 'sunSpecular'];
const AROUND = ['fillColor', 'fillColor2', 'ambient'];
const FARTHEST_OFF = 0.5; // seconds
const CATCHES_UP = 2; // the share of what it is off by each second
const _turn = new THREE.Quaternion(),
  AXES = [new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)];

// The light of the map with that of the scripts over it. Others set the lights too, a new sky or lightning for example: what
// is not as it was left here is taken for the map's own from then on.
class SceneLight {
  constructor() {
    this.own = new Map(); // by name: { own, set }
  }

  dye(name, share) {
    const { value } = lighting[name],
      now = value.toArray(),
      kept = this.own.get(name),
      own = kept && kept.set.every((part, index) => part === now[index]) ? kept.own : now;
    value.fromArray(own.map((part, index) => part * share[index]));
    this.own.set(name, { own, set: value.toArray() });
  }

  // The lights the effects of the map take where the colours above are not the map's.
  dyeMap(sun, around) {
    const now = lighting.mapLights.value,
      kept = this.map,
      own = kept?.set === now ? kept.own : now;
    if (!own) return;
    const times = (color, share) => [...color].map((part, index) => part * (share[index] ?? 1));
    lighting.mapLights.value = {
      lights: own.lights.map((light, index) => ({
        ...light,
        color: times(light.color, index ? around : sun),
        specular: times(light.specular, index ? around : sun)
      })),
      ambient: times(own.ambient, around)
    };
    this.map = { own, set: lighting.mapLights.value };
  }

  show(light) {
    const sun = light.slice(0, 3),
      around = light.slice(3);
    for (const name of OF_SUN) this.dye(name, sun);
    for (const name of AROUND) this.dye(name, around);
    this.dyeMap(sun, around);
  }

  // The map has its own light again.
  end() {
    if (!this.own.size) return;
    this.show([1, 1, 1, 1, 1, 1]);
    this.own.clear();
    this.map = null;
  }
}

// One effect or model.
export class SceneEffect {
  constructor(scene, element) {
    Object.assign(this, { scene, element, way: new EffectWay(element.points) });
    this.key = JSON.stringify(element);
    this.particles = null;
    this.root = null;
    this.isParticle = false;
    this.isGone = false;
    this.load().catch(error => console.warn(`Scene: ${element.file}: ${error.message}`));
  }

  async load() {
    const { file } = this.element,
      data = await loadALO(file);
    if (!data) return console.warn(`Scene: ${file} was not found`);
    if (data.isParticle) return void (this.isParticle = true);
    const model = await loadModel(file, { fresh: true });
    if (this.isGone || !model) return;
    model.syncFromBones();
    this.root = new THREE.Group();
    this.root.add(model.root);
    this.root.visible = false;
    this.scene.renderScene.add(this.root);
  }

  // Where it is, how it is turned and how large it is.
  pose(time) {
    const { points, at, seconds, sizes, turns, ahead, unit } = this.element,
      share = seconds > 0 ? Math.min(1, Math.max(0, (time - at) / seconds)) : 0,
      [facing, pitch, roll, spin] = turns.map(turn => turn * DEGREE),
      { game } = this.scene,
      carrier = unit !== undefined && game.world.squads ? unitById(game, unit) : null,
      along = ahead && this.way.way(share);
    // (what goes along with a unit that is lost goes with it)
    if (unit !== undefined && (!carrier || carrier.dead)) return null;
    const [x, y, z] = carrier ? [carrier.x, carrier.y, carrier.z || 0] : points.length > 1 ? this.way.place(share) : points[0];
    return {
      x,
      y,
      z,
      rot: (along ? Math.atan2(along[1], along[0]) : facing + (carrier?.heading || 0)) + spin * (time - at),
      pitch: along ? Math.atan2(along[2], Math.hypot(along[0], along[1])) : pitch,
      roll,
      scale: sizes[0] + (sizes[1] - sizes[0]) * share
    };
  }

  frame(time) {
    const pose = time >= this.element.at && !isOver(this.element, time) ? this.pose(time) : null;
    this.now = pose;
    if (this.root) {
      this.root.visible = !!pose && pose.scale > 0;
      if (pose) this.place(pose);
    }
    if (!this.isParticle) return;
    if (!pose) return this.stop();
    // (it can only begin once its file is there)
    this.particles ||= this.scene.particles?.spawn(this.element.file, f => this.follow(f)) || null;
  }

  follow(f) {
    const { now } = this;
    if (!now) return false;
    Object.assign(f, { x: now.x, y: now.y, z: now.z, rot: now.rot + Math.PI / 2, pitch: now.pitch, roll: now.roll, scale: now.scale });
    return now.scale > 0;
  }

  place({ x, y, z, rot, pitch, roll, scale }) {
    const { root } = this;
    root.position.set(x, y, z);
    root.scale.setScalar(Math.max(scale, 1e-6));
    root.quaternion.setFromAxisAngle(AXES[0], rot + Math.PI / 2);
    root.quaternion.multiply(_turn.setFromAxisAngle(AXES[1], -pitch)).multiply(_turn.setFromAxisAngle(AXES[2], roll));
  }

  stop() {
    this.particles?.release();
    this.particles = null;
  }

  end() {
    this.isGone = true;
    this.stop();
    this.root?.removeFromParent();
    this.root?.traverse(part => part.material?.dispose?.());
  }
}

export class BattleScene {
  constructor(game) {
    this.game = game;
    this.light = new SceneLight();
    this.lights = [];
    this.effects = new Map();
    this.clock = 0;
    this.drawnAt = 0;
  }

  // (a land battle keeps these itself, a battle in space with its renderer)
  get renderScene() {
    return this.game.renderer?.bgScene ? this.game.renderer.scene : this.game.scene;
  }

  get particles() {
    return this.game.renderer?.fxParticles || this.game.fx;
  }

  show(elements) {
    this.lights = elements.filter(({ kind }) => kind === 'light');
    const wanted = new Map(elements.filter(({ kind }) => kind === 'effect').map(element => [`${element.owner}:${element.id}`, element]));
    for (const [key, effect] of this.effects)
      if (!wanted.has(key) || effect.key !== JSON.stringify(wanted.get(key))) {
        effect.end();
        this.effects.delete(key);
      }
    for (const [key, element] of wanted) if (!this.effects.has(key)) this.effects.set(key, new SceneEffect(this, element));
  }

  // The time of the battle, which goes on in steps, made even.
  timeNow(drawnAt) {
    const { world, paused, speed } = this.game,
      gone = Math.min(0.1, drawnAt - this.drawnAt),
      ahead = this.clock + (paused ? 0 : gone * (speed || 1)),
      off = world.time - ahead;
    this.drawnAt = drawnAt;
    this.clock = Math.abs(off) > FARTHEST_OFF ? world.time : ahead + off * Math.min(1, gone * CATCHES_UP);
    return this.clock;
  }

  frame() {
    if (!Number.isFinite(this.game.world?.time)) return;
    const time = this.timeNow(performance.now() / 1000);
    const light = this.lights.reduce((all, row) => lightAt(row, time).map((share, index) => share * all[index]), [1, 1, 1, 1, 1, 1]);
    if (light.some(share => share !== 1)) this.light.show(light);
    else this.light.end();
    for (const effect of this.effects.values()) effect.frame(time);
  }

  dispose() {
    this.light.end();
    for (const effect of this.effects.values()) effect.end();
    this.effects.clear();
  }
}
