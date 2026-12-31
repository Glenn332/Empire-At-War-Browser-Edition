import * as THREE from 'three';
import { basisOf } from '../particlesim.js';
import { emitterPoints } from './emitterpoints.js';
import { engineList } from './skywar.js';

// Planetary Battlefront: the craft that came down from the space battle keep their engines lit over the battlefield.
// The land battle shows no engine effects of its own, so the glow would go out where the space battle hands over.

const NEAR = 1200; // the farthest from the camera (world units) an engine is lit
const MOST = 280; // no more engines are lit with this many effects running
const _forward = new THREE.Vector3(),
  _up = new THREE.Vector3(),
  _matrix = new THREE.Matrix4();

// The way a craft is drawn, as an effect has it: the model's nose is along its -y.
function pointAlong(frame, craft) {
  const { quaternion } = craft.holder;
  _forward.set(0, -1, 0).applyQuaternion(quaternion);
  _up.set(0, 0, 1).applyQuaternion(quaternion);
  const heading = Math.atan2(_forward.y, _forward.x);
  frame.rot = heading + Math.PI / 2;
  frame.pitch = Math.asin(Math.max(-1, Math.min(1, _forward.z)));
  // (how far its upright leans to its left, about the nose)
  const side = _up.y * Math.cos(heading) - _up.x * Math.sin(heading);
  frame.roll = Math.atan2(side, _up.z / Math.max(1e-4, Math.cos(frame.pitch)));
}

export class CraftEngines {
  constructor(effects) {
    this.effects = effects;
    this.lit = new Map(); // craft -> its engines
  }

  // Has the effects of a model loaded before the craft gets there.
  prepare(model) {
    for (const proxy of model?.proxies || []) if (/engine/i.test(proxy.name)) this.effects.state(proxy.name);
  }

  // Each frame: `units` of the land battle, seen from `eye`.
  frame(units, eye) {
    for (const craft of units) if (craft.type.orbitSpace && this.isNear(craft, eye)) this.light(craft);
    for (const [craft, engines] of this.lit) if (this.isOut(craft)) this.douse(craft, engines);
  }

  isOut(craft) {
    return craft.dead || craft.gone;
  }

  isNear(craft, eye) {
    return !this.isOut(craft) && !!craft.inst && Math.hypot(craft.x - eye.x, craft.y - eye.y, craft.z - eye.z) < NEAR;
  }

  light(craft) {
    let engines = this.lit.get(craft);
    if (!engines) this.lit.set(craft, (engines = engineList(craft.inst)));
    for (const engine of engines)
      if (!engine.sys && this.effects.systems.length < MOST && this.effects.state(engine.proxy.name) === 'ready') engine.sys = this.start(craft, engine.proxy);
  }

  start(craft, { name, bone }) {
    const at = new THREE.Vector3(),
      { holder, inst } = craft;
    holder.updateWorldMatrix(true, true);
    const onModel = _matrix.copy(inst.root.matrixWorld).invert().multiply(bone.matrixWorld);
    return this.effects.spawn(
      name,
      frame => {
        bone.updateWorldMatrix(true, false);
        at.setFromMatrixPosition(bone.matrixWorld);
        frame.x = at.x;
        frame.y = at.y;
        frame.z = at.z;
        pointAlong(frame, craft);
        const speed = craft.handling?.v ?? craft.speed ?? 0;
        frame.vx = _forward.x * speed;
        frame.vy = _forward.y * speed;
        frame.vz = _forward.z * speed;
        frame.scale = holder.scale.x;
        return holder.visible !== false;
      },
      { points: emitterPoints(inst, bone, holder.scale.x), basis: basisOf(onModel.elements) }
    );
  }

  // Whether the engines of a craft can be seen burning, as far as they are lit.
  isBurning(craft) {
    return !this.lit.get(craft)?.some(({ sys }) => sys && !this.effects.hasStarted(sys));
  }

  douse(craft, engines) {
    for (const engine of engines) engine.sys?.release();
    this.lit.delete(craft);
  }

  dispose() {
    for (const [craft, engines] of this.lit) this.douse(craft, engines);
  }
}
