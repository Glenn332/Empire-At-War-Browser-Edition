// The free camera of photo mode: flown with keys, mouse, fingers or a controller, with a roll and a lens of its own.
// It is only put on the battle's camera while a frame is drawn (see photomode.js), so the battle's own view stays.
import * as THREE from 'three';

const DEGREES = Math.PI / 180;
const STEEPEST = 89 * DEGREES;
const QUICKEST = 16, // how fast the camera takes up a push, without and with all the glide
  SLOWEST = 1.2;
const STANDSTILL = 0.002; // of the camera's speed, or in radians
const KEY_TURN = 70 * DEGREES; // a second
const KEY_ROLL = 40 * DEGREES;
export const LENS = { narrowest: 5, widest: 120 };

const _basis = new THREE.Matrix4(),
  _up = new THREE.Vector3(),
  _back = new THREE.Vector3(),
  _wanted = new THREE.Vector3();
const clamp = (value, least, most) => Math.min(most, Math.max(least, value));

export class PhotoCamera {
  constructor() {
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.up = new THREE.Vector3();
    this.yaw = this.pitch = this.roll = 0;
    this.fov = 50;
    // the turns the mouse asked for that the glide still holds back
    this.owed = { yaw: 0, pitch: 0 };
  }

  start(camera) {
    this.position.copy(camera.position);
    this.velocity.set(0, 0, 0);
    this.owed.yaw = this.owed.pitch = 0;
    camera.getWorldDirection(this.forward);
    this.yaw = Math.atan2(this.forward.y, this.forward.x);
    this.pitch = clamp(Math.asin(clamp(this.forward.z, -1, 1)), -STEEPEST, STEEPEST);
    this.fov = clamp(camera.fov, LENS.narrowest, LENS.widest);
    this.roll = 0;
    this.turnAxes();
    _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    this.roll = Math.atan2(_up.dot(this.right), _up.dot(this.up));
    if (Math.abs(this.roll) < 0.01) this.roll = 0;
    this.turnAxes();
  }

  turnAxes() {
    const { forward, right, up, yaw, pitch, roll } = this,
      flat = Math.cos(pitch);
    forward.set(flat * Math.cos(yaw), flat * Math.sin(yaw), Math.sin(pitch));
    right.set(Math.sin(yaw), -Math.cos(yaw), 0);
    up.crossVectors(right, forward);
    if (!roll) return;
    _up.copy(up);
    up.multiplyScalar(Math.cos(roll)).addScaledVector(right, Math.sin(roll));
    right.multiplyScalar(Math.cos(roll)).addScaledVector(_up, -Math.sin(roll));
  }

  look(yaw, pitch) {
    this.owed.yaw += yaw;
    this.owed.pitch += pitch;
  }

  // push: { ahead, side, rise, yaw, pitch, roll }, each from -1 to 1. glide: 0 stops at once, 1 drifts to a halt.
  fly(push, seconds, speed, glide) {
    const share = 1 - Math.exp(-seconds * QUICKEST * (SLOWEST / QUICKEST) ** glide);
    this.look(-push.yaw * KEY_TURN * (this.fov / 60) * seconds, push.pitch * KEY_TURN * (this.fov / 60) * seconds);
    for (const axis of ['yaw', 'pitch']) {
      const turn = Math.abs(this.owed[axis]) < STANDSTILL * 0.1 ? this.owed[axis] : this.owed[axis] * share;
      this[axis] += turn;
      this.owed[axis] -= turn;
    }
    this.pitch = clamp(this.pitch, -STEEPEST, STEEPEST);
    if (push.roll) this.roll = clamp(this.roll + push.roll * KEY_ROLL * seconds, -Math.PI, Math.PI);
    this.turnAxes();
    _wanted.set(0, 0, 0).addScaledVector(this.forward, push.ahead).addScaledVector(this.right, push.side);
    _wanted.z += push.rise;
    if (_wanted.lengthSq() > 1) _wanted.normalize();
    this.velocity.lerp(_wanted.multiplyScalar(speed), share);
    if (!_wanted.lengthSq() && this.velocity.lengthSq() < (speed * STANDSTILL) ** 2) this.velocity.set(0, 0, 0);
    this.position.addScaledVector(this.velocity, seconds);
  }

  putOn(camera) {
    camera.position.copy(this.position);
    camera.quaternion.setFromRotationMatrix(_basis.makeBasis(this.right, this.up, _back.copy(this.forward).negate()));
  }

  // The direction of a point of the picture, x and y from -1 to 1.
  rayThrough(x, y, tangent, aspect, out) {
    return out.copy(this.forward).addScaledVector(this.right, x * tangent * aspect).addScaledVector(this.up, y * tangent).normalize();
  }
}
