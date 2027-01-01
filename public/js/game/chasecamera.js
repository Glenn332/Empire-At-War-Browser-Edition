// Moves the view from behind a fighter by the values of a mode's script (chasevalues.js): it comes round after the craft,
// leans and slides into a turn. Only the picture moves: craft and guns go by the real turn.
import * as THREE from 'three';

const DEGREE = Math.PI / 180;
const LEAN = { stiff: 60, damp: 9.5, step: 0.02 }, // on a spring, so it swings a little past
  SLIDE_PACE = 7,
  BANK_IN = 5,
  BANK_OUT = 3.5;
const DRIFT_FOLLOW = 5 / 9; // it comes round so much slower while the craft drifts, as without a script

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const eased = (pace, seconds) => 1 - Math.exp(-pace * seconds);

const _turn = new THREE.Quaternion(),
  _behind = new THREE.Quaternion(),
  _turned = new THREE.Vector3(),
  _axis = new THREE.Vector3();

// The turn of a quaternion as an axis as long as its angle.
function angleOf(turn, out) {
  const way = turn.w < 0 ? -1 : 1,
    half = Math.hypot(turn.x, turn.y, turn.z);
  if (half < 1e-9) return out.set(0, 0, 0);
  return out.set(turn.x, turn.y, turn.z).multiplyScalar((way * 2 * Math.atan2(half, way * turn.w)) / half);
}

export class ChaseCamera {
  constructor() {
    this.was = new THREE.Quaternion(); // where the view was to look in the last frame
    this.trail = new THREE.Vector3(); // how far it is behind that, about the craft's own axes
    this.reset(this.was);
  }

  reset(target) {
    this.was.copy(target);
    this.lean = this.leanPace = this.slideSide = this.slideUp = 0;
  }

  // Turns the view after `target`. A craft that turns steadily is trailed by the same angle whatever the length of the
  // frames: following only from where a frame ended trails by more after a short one, and the craft would shake.
  follow(view, target, seconds, values, { speed, isBoosting, isDrifting }) {
    const from = values.Trail_From ?? 60,
      harder = 1 + (values.Trail_Speed ?? 0) * clamp((speed - from) / Math.max(1, (values.Trail_To ?? 280) - from), 0, 1),
      pace = ((isBoosting ? values.Follow_Boost : undefined) ?? values.Follow) * (isDrifting ? DRIFT_FOLLOW : 1),
      gone = (pace / harder) * seconds,
      share = eased(1, gone),
      most = { y: (values.Trail_Climb ?? 180) * DEGREE * harder, z: (values.Trail_Turn ?? 180) * DEGREE * harder };
    angleOf(_behind.copy(this.was).invert().multiply(view), this.trail);
    angleOf(_turn.copy(this.was).invert().multiply(target), _turned);
    this.trail.multiplyScalar(1 - share).addScaledVector(_turned, gone > 1e-6 ? -share / gone : -1);
    this.trail.y = clamp(this.trail.y, -most.y, most.y);
    this.trail.z = clamp(this.trail.z, -most.z, most.z);
    const angle = this.trail.length();
    view.copy(target);
    if (angle > 1e-9) view.multiply(_turn.setFromAxisAngle(_axis.copy(this.trail).divideScalar(angle), angle)).normalize();
    this.was.copy(target);
  }

  // Slides the camera aside and up by its distance; yaw and pitch: the stick, -1 to 1, right and nose up above 0.
  slide(eye, target, far, seconds, values, { yaw, pitch }, isBehind) {
    const share = eased(SLIDE_PACE, seconds);
    this.slideSide += (clamp(yaw, -1, 1) - this.slideSide) * share;
    this.slideUp += (clamp(pitch, -1, 1) - this.slideUp) * share;
    if (isBehind) return;
    eye.addScaledVector(_axis.set(0, -1, 0).applyQuaternion(target), this.slideSide * (values.Slide ?? 0) * far);
    eye.addScaledVector(_axis.set(0, 0, 1).applyQuaternion(target), this.slideUp * (values.Slide_Climb ?? 0) * far);
  }

  // How far the view leans, in radians, over to the left above 0.
  leanInto(yaw, seconds, values, isBehind) {
    const to = -clamp(yaw, -1, 1) * (values.Lean ?? 0) * DEGREE,
      steps = Math.max(1, Math.ceil(seconds / LEAN.step)),
      step = seconds / steps;
    for (let i = 0; i < steps; i++) {
      this.leanPace += ((to - this.lean) * LEAN.stiff - this.leanPace * LEAN.damp) * step;
      this.lean += this.leanPace * step;
    }
    return isBehind ? -this.lean : this.lean;
  }

  // How far the craft is drawn banked, from how far it was; turning: radians a second, to the right above 0.
  bankFrom(was, turning, isRolling, seconds, values) {
    const most = (values.Bank_Most ?? 45) * DEGREE,
      to = isRolling ? 0 : clamp(turning * values.Bank, -most, most);
    return was + (to - was) * eased(Math.abs(to) > Math.abs(was) ? BANK_IN : BANK_OUT, seconds);
  }
}
