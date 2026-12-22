// Draws the wrecks of a space battle (wrecks.js). A wreck is a death animation that stops before the hull is hidden and is not
// taken away. A ship that only explodes leaves its own hull, tilted. One in the fog appears when its place is seen.
import * as THREE from 'three';
import { db } from '../gamedata.js';
import { buildModel, getModelData, preloadModels } from '../model.js';
import { animName, AnimState, loadALA } from '../ala.js';

const ROLL = 0.28,
  PITCH = 0.12;
const JUST_DIED = 0.5;

// The animation, stopped at the moment where the wreck comes to rest.
function playUntil(animation, end) {
  let left = end;
  return {
    step(dt) {
      const part = Math.min(dt, left);
      if (part <= 0) return;
      left -= part;
      animation.step(part);
    }
  };
}

function place(holder, wreck, tilted) {
  holder.position.set(wreck.x, wreck.y, wreck.z);
  holder.rotation.order = 'ZYX';
  holder.rotation.z = wreck.heading + Math.PI / 2;
  if (tilted) {
    holder.rotation.y = wreck.id % 2 ? ROLL : -ROLL;
    holder.rotation.x = wreck.id % 3 ? PITCH : -PITCH;
  }
  holder.scale.setScalar(wreck.scale);
}

export class WreckView {
  constructor(renderer) {
    this.renderer = renderer;
    // by id: null while its model loads, then what is drawn
    this.shown = new Map();
  }

  get drawn() {
    let count = 0;
    for (const clone of this.shown.values()) if (clone) count++;
    return count;
  }

  update(world) {
    const { wrecks, time } = world;
    for (const wreck of wrecks) if (!this.shown.has(wreck.id) && !world.viewFogged(wreck.x, wreck.y)) this.add(wreck, () => world.time - wreck.born);
    if (this.shown.size > 0) for (const id of [...this.shown.keys()]) if (!wrecks.some(wreck => wreck.id === id && wreck.born <= time)) this.remove(id);
  }

  async add(wreck, age) {
    this.shown.set(wreck.id, null);
    const body = db.type(wreck.body),
      file = body?.str('Space_Model_Name');
    if (!file) return;
    if (!getModelData(file)) await preloadModels([file]).catch(() => null);
    const own = wreck.body === wreck.ship,
      animation = own ? null : await Promise.resolve(loadALA(animName(file, 'DIE'))).catch(() => null),
      data = getModelData(file);
    // it may have gone while its model was loading
    if (data && this.shown.get(wreck.id) === null) this.shown.set(wreck.id, this.build(wreck, body, data, animation, own, Math.max(0, age())));
  }

  build(wreck, body, data, animation, own, age) {
    const { renderer } = this,
      inst = buildModel(data, { teamColor: wreck.color === null ? null : new THREE.Color(wreck.color) }),
      holder = new THREE.Group(),
      state = animation ? playUntil(new AnimState(inst, animation, {}), wreck.sink) : null,
      burning = own ? [] : inst.proxies.filter(proxy => !/engine/i.test(proxy.name));
    place(holder, wreck, own);
    holder.add(inst.root);
    for (const [name, mesh] of inst.meshByName) if (/BLAST/.test(name)) mesh.visible = true;
    if (state && age > 0) state.step(age);
    renderer.scene.add(holder);
    const clone = {
      holder,
      inst,
      state,
      proxies: burning.map(proxy => ({ name: proxy.name, bone: proxy.bone, on: false })),
      age,
      limit: Infinity,
      path: null,
      wreck: null,
      end: '',
      size: 40
    };
    renderer.clones.push(clone);
    if (age < JUST_DIED && renderer.gloryCamera && body.str('Glory_Cinematics')) renderer.gloryCamera.begin(body, holder);
    return clone;
  }

  remove(id) {
    const clone = this.shown.get(id),
      { clones, scene } = this.renderer;
    this.shown.delete(id);
    if (!clone) return;
    for (const proxy of clone.proxies) if (proxy.sys) proxy.sys.release();
    scene.remove(clone.holder);
    const at = clones.indexOf(clone);
    if (at >= 0) clones.splice(at, 1);
  }
}
