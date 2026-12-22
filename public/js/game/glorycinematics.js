import * as THREE from 'three';
import { fetchBinary } from '../vfs.js';
import { applyCinematicLens } from './tacticalcameradata.js';
import { cameraEase } from './tacticalsuperweaponcamera.js';
import { shakeCamera } from './camerashake.js';

const files = new Map();
const framesPerSecond = 30;

function chunks(view, start, end, visit) {
  while (start + 8 <= end) {
    const tag = view.getUint32(start, true);
    const size = view.getUint32(start + 4, true) & 0x7fffffff;
    start += 8;
    if (size > end - start) throw new RangeError('Incomplete cinematic track');
    visit(tag, start, start + size);
    start += size;
  }
}

function readKey(view, start, end) {
  const values = [];
  while (start + 2 <= end) {
    const tag = view.getUint8(start++);
    const size = view.getUint8(start++);
    if (start + size > end) throw new RangeError('Incomplete cinematic key');
    if (tag === 10 && size === 12) values[tag] = new THREE.Vector3(view.getFloat32(start, true), view.getFloat32(start + 4, true), view.getFloat32(start + 8, true));
    if (size === 4) values[tag] = tag === 0 || tag === 3 || tag === 13 ? view.getInt32(start, true) : view.getFloat32(start, true);
    start += size;
  }
  return {
    frame: values[0] || 0, mode: values[3], offset: values[10], value: values[9],
    easeIn: values[11] || 0, easeOut: values[12] || 0,
    duration: values[13], frequency: values[14], horizontal: values[18], vertical: values[19]
  };
}

export function parseGloryCinematic(buffer) {
  const view = new DataView(buffer);
  const tracks = [[], [], [], [], [], [], []];
  chunks(view, 0, view.byteLength, (track, start, end) => {
    if (![0, 1, 2, 3, 6].includes(track)) return;
    chunks(view, start, end, (tag, first, last) => {
      if (tag !== (track < 2 ? 4 : track === 6 ? 7 : 5)) return;
      const key = readKey(view, first, last);
      if (track < 2 && !key.offset) return;
      tracks[track].push(key);
    });
  });
  const [eye, aim, angle, roll, , , shake] = tracks;
  if (!eye.length || !aim.length) return null;
  const duration = Math.max(eye.at(-1).frame, aim.at(-1).frame);
  return duration > 0 ? { eye, aim, angle, roll, shake, duration } : null;
}

function trackValue(track, frame, output) {
  let index = 0;
  while (index + 1 < track.length && track[index + 1].frame <= frame) index++;
  const first = track[index], last = track[index + 1];
  const weight = !last || first.mode === 2 ? 0 :
    cameraEase((frame - first.frame) / (last.frame - first.frame), first.easeIn, last.easeOut);
  if (!output) return weight ? first.value + (last.value - first.value) * weight : first.value;
  output.copy(first.offset);
  if (weight) output.lerp(last.offset, weight);
  return output;
}

export class GloryCamera {
  constructor(game) {
    this.game = game;
    this.lastCut = 0;
    this.generation = 0;
    this.eye = new THREE.Vector3();
    this.aim = new THREE.Vector3();
    this.basis = new THREE.Matrix3();
    this.position = new THREE.Vector3();
  }

  stop() {
    this.generation++;
    this.subject = null;
    this.track = null;
  }

  async begin(type, holder, interrupt = true) {
    const generation = this.generation;
    const names = type.list('Glory_Cinematics');
    const start = this.game.world.time;
    if (!names.length || !holder || (interrupt && start - this.lastCut < 5)) return;
    const name = names[Math.floor(Math.random() * names.length)];
    holder.updateWorldMatrix(true, false);
    const basis = new THREE.Matrix3().setFromMatrix4(holder.matrixWorld);
    if (!files.has(name)) files.set(name, fetchBinary('Data/Art/Cinematics/' + name)
      .then(buffer => buffer && parseGloryCinematic(buffer)).catch(() => null));
    const track = await files.get(name);
    if (!track || generation !== this.generation || !this.game.cine?.on || !holder.parent ||
        start < this.lastCut || (interrupt && start - this.lastCut < 5)) return;
    this.lastCut = this.start = start;
    this.subject = holder;
    this.basis.copy(basis);
    this.adjust = type.num('Ranged_Target_Z_Adjust', 0);
    this.track = track;
  }

  paint(camera) {
    if (!this.track) return false;
    const track = this.track;
    const frame = Math.floor((this.game.world.time - this.start) * framesPerSecond + 1e-6);
    if (frame >= track.duration || !this.subject.parent) {
      this.stop();
      return false;
    }
    const position = this.subject.getWorldPosition(this.position);
    trackValue(track.eye, frame, this.eye).applyMatrix3(this.basis).add(position);
    trackValue(track.aim, frame, this.aim).applyMatrix3(this.basis).add(position);
    this.eye.z += this.adjust;
    this.aim.z += this.adjust;
    camera.position.copy(this.eye);
    camera.up.set(0, 0, 1);
    camera.lookAt(this.aim);
    const angle = track.angle.length ? trackValue(track.angle, frame) : 55;
    applyCinematicLens(camera, this.game.tacticalCameraData || undefined, angle);
    for (const effect of track.shake) {
      const elapsed = frame - effect.frame;
      if (elapsed >= 0 && elapsed < effect.duration)
        shakeCamera(camera, this.aim, elapsed / effect.duration, effect.frequency * effect.duration / 1000,
          effect.horizontal, effect.vertical, 0, effect.easeIn, effect.easeOut);
    }
    if (track.roll.length) camera.rotateZ(trackValue(track.roll, frame) * Math.PI / 180);
    return true;
  }
}
