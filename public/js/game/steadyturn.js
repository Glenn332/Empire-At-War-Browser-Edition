// Lets a looping clip turn its parts on without end, for the rocks of asteroid fields (fieldrocks.js). The clips of the game
// run 20 to 120 seconds, and some end elsewhere than they began: such a rock leaps back each time. Here it goes on turning
// as its clip turns it. Only the drawing: what a craft hits stays where it is.
import * as THREE from 'three';
import { AnimState } from '../ala.js';

const LEAP = 2; // a step this many times larger than most is a leap
const SPARE = 0.01; // radians a step may be more than that, for clips that hardly move

const _now = new THREE.Quaternion();

const turnAt = ({ rot, rotStride, rotAt }, frame, out) => {
  const i = frame * rotStride + rotAt;
  return out.set(rot[i], rot[i + 1], rot[i + 2], rot[i + 3]).normalize();
};

// The turn from one frame of `track` to another: as an axis as long as its angle in radians.
function stepOf(track, from, to) {
  const step = turnAt(track, to, new THREE.Quaternion()).multiply(turnAt(track, from, _now).invert());
  if (step.w < 0) step.set(-step.x, -step.y, -step.z, -step.w);
  const axis = new THREE.Vector3(step.x, step.y, step.z),
    sine = axis.length();
  return sine > 1e-9 ? axis.multiplyScalar((2 * Math.atan2(sine, step.w)) / sine) : axis.set(0, 0, 0);
}

// How `track` of clip `anim` turns on, as { axis, rate } in radians a second. Null for one whose end meets its start.
export function turnOf(anim, track) {
  const last = anim.frames - 1;
  if (!track.rot || last < 3) return null;
  const steps = Array.from({ length: last }, (_, frame) => stepOf(track, frame, (frame + 1) % last)),
    angles = steps.map(step => step.length()),
    most = [...angles].sort((a, b) => a - b)[last >> 1] * LEAP + SPARE,
    usual = steps.filter((step, i) => angles[i] <= most);
  if (usual.length === steps.length) return null;
  const axis = usual.reduce((sum, step) => sum.add(step), new THREE.Vector3()).divideScalar(usual.length),
    rate = axis.length() * anim.fps;
  return { axis: axis.normalize(), rate };
}

const known = new WeakMap(); // by track, as many rocks share a clip

// From now on the looping clip `state` never leaps.
export function turnOn(state) {
  if (state.isSteady || !state.loop) return state;
  state.isSteady = true;
  const parts = [];
  state.bound = state.bound.map(({ t: track, bone }) => {
    if (!known.has(track)) known.set(track, turnOf(state.anim, track));
    const turn = known.get(track);
    if (!turn) return { t: track, bone };
    // (its own track stands still, at the turn worked out below)
    const still = { ...track, rot: null, defRot: [0, 0, 0, 1] };
    parts.push({ turn, first: turnAt(track, 0, new THREE.Quaternion()), now: still.defRot });
    return { t: still, bone };
  });
  if (!parts.length) return state;
  let run = state.time;
  state.advance = function (seconds) {
    run += seconds * this.speed;
    return AnimState.prototype.advance.call(this, seconds);
  };
  state.pose = function () {
    for (const { turn, first, now } of parts)
      _now
        .setFromAxisAngle(turn.axis, (turn.rate * run) % (2 * Math.PI))
        .multiply(first)
        .toArray(now);
    AnimState.prototype.pose.call(this);
  };
  return state;
}
