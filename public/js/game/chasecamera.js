// Moves the view from behind a fighter by the values of a mode's script (chasevalues.js): it comes round after the craft,
// leans and slides into a turn, and widens and draws back with speed. Only the picture moves: craft and guns go by the
// real turn.
import * as THREE from 'three';
import { CHASE_VALUES } from './chasevalues.js';

const DEGREE = Math.PI / 180;
const LEAN = { stiff: 60, damp: 9.5, step: 0.02 }, // on a spring, so it swings a little past
  SLIDE_PACE = 7,
  BANK_IN = 5,
  BANK_OUT = 3.5,
  BOOST_PACE = 3.6;
const HARD_GAIN = 240, // units a second more each second: as hard as it counts
  GAIN_PACE = 5.5,
  GAIN_OVER = 0.12; // seconds at one speed until that counts as even
const TALL = 1.45; // so much more the height of a craft counts than its length and width: the picture is wider than high
const BAY_LEFT = 3; // how fast the lens comes back after a bay of a ship, a second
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
    this.boosted = this.boostPace = this.gain = this.gaining = this.since = 0;
    this.speed = null;
    this.ownLens = 1; // how much of the lens is that of the script, 0 in a bay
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

  // How far off the camera is without a boost; usual: what it is when the script says nothing.
  distanceFor({ model, scale }, values, usual) {
    const least = values.Distance_Least ?? 0,
      box = model?.box;
    if (values.Distance === undefined || !box) return Math.max(usual, least);
    const long = Math.max(box.max.x - box.min.x, box.max.y - box.min.y, (box.max.z - box.min.z) * TALL) * (scale || 1);
    return Math.max(long * values.Distance, least);
  }

  // How much further off it is in a boost, as a share; asked: how much of a boost there is. It eases out and back without
  // going past, exactly for a frame of any length.
  boostedBy(asked, seconds, { Distance_Boost }) {
    const off = this.boosted - asked,
      push = (this.boostPace + BOOST_PACE * off) * seconds,
      left = Math.exp(-BOOST_PACE * seconds);
    this.boosted = asked + (off + push) * left;
    this.boostPace = (this.boostPace - BOOST_PACE * push) * left;
    return this.boosted * Distance_Boost;
  }

  // How wide it sees, in degrees; usual: what it is when the script says nothing, as { rest, speed, boost }.
  lensFor({ speed, top, boost, cruise, isInBay }, seconds, values, usual) {
    this.feelGain(speed, seconds);
    this.ownLens = isInBay ? 0 : this.ownLens + (1 - this.ownLens) * eased(BAY_LEFT, seconds);
    const angle =
      (values.Lens ?? usual.rest) +
      (values.Lens_Throttle === undefined ? usual.speed : values.Lens_Throttle * clamp(speed / top, 0, 1)) +
      (values.Lens_Boost === undefined ? usual.boost : values.Lens_Boost * boost) +
      (values.Lens_Cruise ?? 0) * cruise +
      (values.Lens_Gain ?? 0) * this.gain;
    const own = clamp(angle, ...CHASE_VALUES.Lens),
      without = usual.rest + usual.speed + usual.boost;
    return own + (without - own) * (1 - this.ownLens);
  }

  // How hard the craft gains speed, -1 to 1. (Its speed changes with the steps of the battle, not with every frame.)
  feelGain(speed, seconds) {
    this.since += seconds;
    if (this.speed === null || (speed !== this.speed && this.since > 0)) {
      this.gaining = this.speed === null ? 0 : clamp((speed - this.speed) / (Math.max(1 / 35, this.since) * HARD_GAIN), -1, 1);
      this.speed = speed;
      this.since = 0;
    } else if (this.since > GAIN_OVER) this.gaining = 0;
    this.gain += (this.gaining - this.gain) * eased(GAIN_PACE, seconds);
  }

  // How far the craft is drawn banked, from how far it was; turning: radians a second, to the right above 0.
  bankFrom(was, turning, isRolling, seconds, values) {
    const most = (values.Bank_Most ?? 45) * DEGREE,
      to = isRolling ? 0 : clamp(turning * values.Bank, -most, most);
    return was + (to - was) * eased(Math.abs(to) > Math.abs(was) ? BANK_IN : BANK_OUT, seconds);
  }
}
