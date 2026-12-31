import * as THREE from 'three';
import { AnimState } from '../ala.js';

// A vehicle or a turret plays its ATTACK clip once for each shot, from the shot on: the barrels slide back as the
// bolt leaves them. The clip's movement is laid over what the unit does otherwise (standing, driving, turning its
// head), and only on the bones that move in it.

// How fast the clip runs on a type with Attack_Animation_Is_Overlay, as in the original game.
const OVERLAY_RATE = 3;
const MOVES = { distance: 0.05, angle: 0.02 },
  AT_REST = 0.05,
  AT_FURTHEST = 0.98,
  FRAME_INSIDE = 1e-4;

const _turn = new THREE.Quaternion();

// What a clip does, measured on stand-ins for its bones: which of them move, how long it stands still before the
// first does (`lead`, in seconds), when the last one is at its furthest (`settled`) and when all are back for the first time
// (`over`): a clip that slides them back twice does so for two bolts.
const studies = new WeakMap();
function studyOf(clip) {
  let study = studies.get(clip);
  if (study) return study;
  const standIns = new Map();
  for (const track of clip.tracks)
    if (track.name)
      standIns.set(track.name.toUpperCase(), {
        name: track.name,
        position: new THREE.Vector3(),
        quaternion: new THREE.Quaternion(),
        visible: true,
        userData: {}
      });
  const player = new AnimState({ bones: [], boneByName: standIns, syncFromBones() {} }, clip);
  const poseAt = seconds => {
    player.time = Math.min(seconds, clip.duration - FRAME_INSIDE);
    player.pose();
  };
  poseAt(0);
  const measured = [...standIns].map(([name, bone]) => ({
    name,
    bone,
    from: bone.position.clone(),
    unturn: bone.quaternion.clone().invert(),
    distances: [],
    angles: []
  }));
  for (let frame = 0; frame < clip.frames; frame++) {
    poseAt((frame + FRAME_INSIDE) / clip.fps);
    for (const part of measured) {
      part.distances.push(part.bone.position.distanceTo(part.from));
      part.angles.push(2 * Math.acos(Math.min(1, Math.abs(_turn.multiplyQuaternions(part.unturn, part.bone.quaternion).w))));
    }
  }
  const parts = [],
    courses = [];
  let first = clip.frames,
    last = 0;
  for (const part of measured) {
    const furthest = Math.max(...part.distances),
      widest = Math.max(...part.angles);
    if (furthest < MOVES.distance && widest < MOVES.angle) continue;
    parts.push(part);
    const course = furthest >= MOVES.distance ? part.distances : part.angles,
      most = Math.max(...course);
    courses.push(course.map(value => value / most));
    first = Math.min(
      first,
      courses.at(-1).findIndex(share => share > AT_REST)
    );
    last = Math.max(
      last,
      courses.at(-1).findIndex(share => share > AT_FURTHEST)
    );
  }
  let over = last;
  while (over < clip.frames && courses.some(course => course[over] > AT_REST)) over++;
  study = { parts, poseAt, lead: Math.max(0, first - 1) / clip.fps, settled: last / clip.fps, over: over / clip.fps };
  studies.set(clip, study);
  return study;
}

export const recoilMoves = (clip, bone) => !!clip && studyOf(clip).parts.some(part => part.name === bone.name.toUpperCase());

export class Recoil {
  constructor(inst, clip, type) {
    const study = (this.study = studyOf(clip));
    this.rate = type.bool('Attack_Animation_Is_Overlay') ? OVERLAY_RATE : 1;
    this.time = study.lead;
    this.bones = [];
    for (const part of study.parts) {
      const bone = inst.boneByName.get(part.name);
      if (bone)
        this.bones.push({
          part,
          bone,
          position: new THREE.Vector3(),
          quaternion: new THREE.Quaternion(),
          atPosition: new THREE.Vector3(),
          atQuaternion: new THREE.Quaternion(),
          laid: false
        });
    }
  }

  // Shots that follow faster than the barrels slide back share one run of the clip: started again each time, it would
  // never get to the second barrel, or to any.
  get slidingBack() {
    return this.time < this.study.settled;
  }

  get done() {
    return this.time >= this.study.over;
  }

  advance(seconds) {
    this.time += seconds * this.rate;
  }

  // Lays the clip's movement over the pose the bones have now.
  lay() {
    this.study.poseAt(this.time);
    for (const laid of this.bones) {
      const { part, bone } = laid;
      laid.position.copy(bone.position);
      laid.quaternion.copy(bone.quaternion);
      bone.position.add(part.bone.position).sub(part.from);
      bone.quaternion.multiply(part.unturn).multiply(part.bone.quaternion);
      laid.atPosition.copy(bone.position);
      laid.atQuaternion.copy(bone.quaternion);
      laid.laid = true;
    }
  }

  // Takes it off again, except where the unit's own animation has set the bone since.
  lift() {
    for (const laid of this.bones) {
      if (!laid.laid) continue;
      laid.laid = false;
      if (laid.bone.position.equals(laid.atPosition)) laid.bone.position.copy(laid.position);
      if (laid.bone.quaternion.equals(laid.atQuaternion)) laid.bone.quaternion.copy(laid.quaternion);
    }
  }
}
