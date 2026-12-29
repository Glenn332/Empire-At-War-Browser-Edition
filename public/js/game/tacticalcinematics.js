import { cameraEase } from './tacticalsuperweaponcamera.js';
import { applyCinematicLens } from './tacticalcameradata.js';

const RATE = 30;
import { SPACE_LAYER, promoteToCinematicLayer } from './cinematiclayer.js';
export { SPACE_LAYER };
const finite = n => typeof n === 'number' && Number.isFinite(n);
const lead = entity => entity?.fighters?.[0] || entity?.members?.[0] || entity;
const copy = p => ({ x: p.x, y: p.y, z: p.z || 0 });
export function cinematicOffset(a, b, c, polar) {
  if (!polar) return { x: a, y: b, z: c };
  const pitch = (b * Math.PI) / 180,
    yaw = (c * Math.PI) / 180;
  return { x: a * Math.cos(pitch) * Math.sin(yaw), y: -a * Math.cos(pitch) * Math.cos(yaw), z: a * Math.sin(pitch) };
}
// Where a bone stands in the battle. The bones of a space unit whose meshes were merged hang under a model root that is
// not part of the scene, so their matrices are measured from the model and are carried over by the unit's own.
function boneMatrix(bone, entity, object) {
  if (!bone?.matrixWorld) return null;
  bone.updateWorldMatrix?.(true, false);
  const root = entity.model?.root;
  if (!root || root.parent || !object?.matrixWorld) return bone.matrixWorld.elements;
  return root.matrixWorld.clone().invert().premultiply(object.matrixWorld).multiply(bone.matrixWorld).elements;
}
// Keep the last transform independently for the eye and the aim point. A later
// key can use a different offset even after its subject has disappeared.
export function cinematicKeyPosition(key, transform = (key.transform ||= {})) {
  if (!key.entity) return key.position;
  const entity = lead(key.entity);
  if (entity && !entity.dead) {
    const object = entity.obj || entity.holder || entity.grp;
    object?.updateWorldMatrix?.(true, false);
    let matrix = object?.matrixWorld?.elements;
    if (key.muzzle) {
      const bones = entity.inst?.bones || entity.model?.bones || [];
      const bone = bones.find(bone => bone.name?.toUpperCase() === 'MUZZLEA_00') ||
        bones.find(bone => bone.name?.toUpperCase() === 'MUZZLEA_01');
      matrix = boneMatrix(bone, entity, object) || matrix;
    }
    transform.x = matrix?.[12] ?? entity.x;
    transform.y = matrix?.[13] ?? entity.y;
    transform.z = (matrix?.[14] ?? entity.z ?? 0) + (key.muzzle ? 0 : entity.type?.num('Ranged_Target_Z_Adjust', 0) || 0);
    transform.rotate = key.rotate && !key.muzzle && !!matrix;
    if (transform.rotate) (transform.basis ||= new Float64Array(16)).set(matrix);
  }
  if (transform.x === undefined) return key.position;
  const { x, y, z } = key.offset;
  if (!transform.rotate) return { x: transform.x + x, y: transform.y + y, z: transform.z + z };
  const basis = transform.basis;
  return {
    x: transform.x + basis[0] * x + basis[4] * y + basis[8] * z,
    y: transform.y + basis[1] * x + basis[5] * y + basis[9] * z,
    z: transform.z + basis[2] * x + basis[6] * y + basis[10] * z
  };
}

export class TacticalCinematics {
  constructor(game, scripts) {
    this.game = game;
    this.scripts = scripts;
    this.on = false;
    this.tick = 0;
    this.elapsed = 0;
    this.position = null;
    this.target = null;
    this.returning = false;
  }
  start(music = true) {
    if (typeof music !== 'boolean') return;
    if (this.on) this.stop();
    const g = this.game,
      c = g.landBattle ? g.camera : g.renderer?.camera;
    if (!c) return;
    g.cine?.stop?.();
    this.camera = c;
    this.saved = c.clone(false);
    this.savedOverride = g.landBattle ? null : g.renderer.cameraOverride;
    this.tick = 0;
    this.elapsed = 0;
    this.on = true;
    this.transforms = { position: {}, target: {} };
    this.returning = false;
    const rig = g.landBattle ? g.view : g.renderer.rig;
    const look = { x: rig?.x ?? 0, y: rig?.y ?? 0, z: 0 };
    this.savedTarget = look;
    this.position = { from: copy(c.position), to: null, start: 0, end: 0 };
    this.target = { from: look, to: null, start: 0, end: 0 };
    c.near = 1;
    c.far = 10000;
    c.up.set(0, 0, 1);
    c.updateProjectionMatrix();
    if (typeof document !== 'undefined') document.body.classList.add('cinematic');
    if (g.landBattle) g.hudTimer = 0;
    if (!g.landBattle) {
      g.renderer.scriptedCamera = true;
      g.renderer.cinematicLens = g.tacticalCameraData;
      g.renderer.cameraOverride = () => this.paint();
    }
    if (music) g.resumeModeMusic?.();
  }
  endMode() {
    this.stop();
    const fx = this.game.linkedPresentation;
    if (fx) {
      fx.slide = null;
      fx.bar = 0;
      fx.paint?.();
    }
    if (typeof document !== 'undefined') document.body.classList.remove('letterboxed');
  }
  stop() {
    if (!this.on) return;
    this.on = false;
    this.returning = false;
    const aspect = this.camera.aspect;
    this.camera.copy(this.saved, false);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    if (!this.game.landBattle) {
      this.game.renderer.scriptedCamera = false;
      this.game.renderer.cinematicLens = null;
      this.game.renderer.cameraOverride = this.savedOverride;
    } else this.game.hudTimer = 0;
    if (typeof document !== 'undefined') document.body.classList.remove('cinematic');
  }
  key(channel, args, transition = false) {
    if (!this.on || args.length < (transition ? 9 : 8)) return;
    const p = this.scripts.at(args[0]);
    if (!p) return;
    const i = transition ? 2 : 1,
      seconds = transition ? (finite(args[1]) ? args[1] : 0) : 0;
    const [a, b, c] = args.slice(i, i + 3).map(n => (finite(n) ? n : 0)),
      offset = cinematicOffset(a, b, c, finite(args[i + 3]) && args[i + 3] > 0);
    const entity = args[i + 4]?.__soldier || this.scripts.of(args[i + 4]),
      key = {
        position: { x: p.x + offset.x, y: p.y + offset.y, z: (p.z || 0) + offset.z },
        offset,
        entity,
        rotate: finite(args[i + 5]) && args[i + 5] > 0,
        muzzle: !!entity && finite(args[i + 6]) && args[i + 6] > 0
      };
    const duration = Math.trunc(RATE * seconds);
    const from = this.evaluate(channel);
    this[channel] =
      seconds > 1 / RATE
        ? { from, to: key, start: this.tick, end: this.tick + duration }
        : { from: key, to: null, start: this.tick, end: this.tick };
    this.returning = false;
    this.paint();
  }
  evaluate(channel) {
    const k = this[channel],
      read = v => (v?.position ? cinematicKeyPosition(v, this.transforms[channel]) : v);
    if (!k) return { x: 0, y: 0, z: 0 };
    const a = read(k.from);
    if (!k.to) return a;
    const ease = this.returning ? 0.25 : 0.5;
    const b = read(k.to),
      t = cameraEase((this.tick - k.start) / (k.end - k.start), ease, ease);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
  }
  zoom(seconds, factor) {
    if (!this.on || !finite(seconds) || !finite(factor)) return;
    // Cinematic_Zoom fixes the current aim and scales the eye distance from it.
    const eye = copy(this.evaluate('position'));
    const aim = copy(this.evaluate('target'));
    const end = this.tick + Math.trunc(seconds * RATE);
    const destination = {
      x: aim.x + (eye.x - aim.x) * factor,
      y: aim.y + (eye.y - aim.y) * factor,
      z: aim.z + (eye.z - aim.z) * factor
    };
    this.returning = false;
    this.target = { from: aim, to: null, start: this.tick, end: this.tick };
    this.position = end > this.tick
      ? { from: eye, to: destination, start: this.tick, end }
      : { from: destination, to: null, start: this.tick, end: this.tick };
    this.paint();
  }
  transitionToTactical(seconds) {
    if (!this.on || !finite(seconds)) return;
    // Point_Camera_At can move the tactical view while the shot is playing.
    const view = this.game.landBattle ? this.game : this.game.renderer.rig;
    if (view?.tacticalReturn) this.savedTarget = view.tacticalReturn(this.saved);
    const duration = Math.max(1, Math.trunc(RATE * seconds));
    this.position = { from: copy(this.evaluate('position')), to: copy(this.saved.position), start: this.tick, end: this.tick + duration };
    this.target = { from: copy(this.evaluate('target')), to: this.savedTarget, start: this.tick, end: this.tick + duration };
    this.returning = true;
  }
  update(dt) {
    if (this.on) {
      this.elapsed += Math.max(0, dt);
      this.tick = Math.floor(this.elapsed * RATE + 1e-6);
    }
  }
  paint() {
    if (!this.on) return;
    const p = this.evaluate('position'),
      t = this.evaluate('target'),
      c = this.camera;
    c.position.set(p.x, p.y, p.z);
    c.up.set(0, 0, 1);
    c.lookAt(t.x, t.y, t.z);
    c.updateMatrixWorld();
    applyCinematicLens(c, this.game.tacticalCameraData || undefined, this.game.renderer?.rig?.fovH || this.game.cam?.horizontalFov || 55);
  }
  promote(value) {
    const e = this.scripts.of(value);
    if (!e) return;
    if (this.game.landBattle && this.scripts.cmd?.teleport) {
      this.scripts.cmd.teleport(e, e.x, e.y, (e.z || 0) + SPACE_LAYER);
      return;
    }
    promoteToCinematicLayer(e);
  }
}

export function installTacticalCinematics(game, scripts) {
  const camera = (game.tacticalCinematics = new TacticalCinematics(game, scripts)),
    vm = scripts.vm;
  vm.global('Point_Camera_At', value => {
    const at = scripts.at(value),
      rig = game.landBattle ? game.view : game.renderer?.rig;
    if (at && rig) {
      rig.x = at.x;
      rig.y = at.y;
    }
  });
  vm.global('Start_Cinematic_Camera', (...args) => camera.start(args.length ? args[0] : true));
  vm.global('End_Cinematic_Camera', () => camera.stop());
  vm.global('Set_Cinematic_Camera_Key', (...args) => camera.key('position', args));
  vm.global('Set_Cinematic_Target_Key', (...args) => camera.key('target', args));
  vm.global('Transition_Cinematic_Camera_Key', (...args) => camera.key('position', args, true));
  vm.global('Transition_Cinematic_Target_Key', (...args) => camera.key('target', args, true));
  vm.global('Cinematic_Zoom', (seconds, factor) => camera.zoom(seconds, factor));
  vm.global('Transition_To_Tactical_Camera', seconds => {
    if (seconds !== undefined) camera.transitionToTactical(finite(seconds) ? seconds : 1);
  });
  vm.global('Promote_To_Space_Cinematic_Layer', value => camera.promote(value));
  return camera;
}
