import * as THREE from '../../vendor/three/build/three.module.js';

const clamp = THREE.MathUtils.clamp;

// Follow the moving deck on final approach and between the two outer lips.
// The entrance matrix already includes the ship-specific width and height.
export class BayFlight {
  constructor(bays) {
    this.bays = bays;
    this.frame = new THREE.Matrix4();
    this.inverse = new THREE.Matrix4();
    this.previous = new THREE.Matrix4();
    this.rotation = new THREE.Quaternion();
    this.axes = new THREE.Matrix4();
    this.previousRotation = new THREE.Quaternion();
    this.motion = new THREE.Vector3();
    this.start = new THREE.Vector3();
    this.end = new THREE.Vector3();
    this.contact = new THREE.Vector3();
    this.cameraPoint = new THREE.Vector3();
    this.reset();
  }

  reset() {
    this.carrier = this.cameraCarrier = this.candidate = this.approach = null;
    this.motion.set(0, 0, 0);
  }

  passage(ship) {
    const entry = this.bays.fitted.get(ship);
    if (!entry?.bay?.depth || ship.dead || ship.model !== entry.model || !entry.bay.entrance.parent) return null;
    if (ship.obj.scale.x < ship.scale * 0.9) return null;
    return entry.bay;
  }

  locate(ship, bay) {
    this.frame.multiplyMatrices(ship.obj.matrix, bay.entrance.matrix);
    this.inverse.copy(this.frame).invert();
  }

  carry(fighter, pilot, seconds) {
    const ship = this.carrier || this.approach;
    if (!ship || !(seconds > 0)) return;
    const bay = this.passage(ship);
    if (!bay) return this.reset();
    this.locate(ship, bay);
    const position = this.start.copy(fighter).applyMatrix4(this.previous).applyMatrix4(this.frame);
    this.motion.subVectors(position, fighter);
    // Do not drag a fighter along with a jump or position correction.
    if (this.motion.length() > bay.span * ship.scale) return this.reset();
    this.motion.divideScalar(seconds);
    fighter.x = position.x;
    fighter.y = position.y;
    fighter.z = position.z;
    this.rotation.setFromRotationMatrix(this.axes.extractRotation(ship.obj.matrix)).multiply(this.previousRotation.invert());
    pilot.q.premultiply(this.rotation).normalize();
    pilot.vel.applyQuaternion(this.rotation);
    if (pilot.cam.ready) pilot.cam.q.premultiply(this.rotation);
    this.remember(ship);
  }

  remember(ship) {
    this.previous.copy(this.inverse);
    this.previousRotation.setFromRotationMatrix(this.axes.extractRotation(ship.obj.matrix));
  }

  // Clip the whole step to the passage. Testing both ends of this interval
  // catches boosts through a lip or a wall even when the endpoint is outside.
  sweep(fighter, x, y, z) {
    this.candidate = null;
    this.approach = null;
    for (const [ship, entry] of this.bays.fitted) {
      if (this.carrier && this.carrier !== ship) continue;
      if (!entry.bay?.depth) continue;
      const reach = (ship.visualRadius || Infinity) + 3 * entry.bay.span * ship.scale + 70;
      if (!this.carrier && (Math.abs(x - ship.x) > reach || Math.abs(y - ship.y) > reach || Math.abs(z - ship.z) > reach)) continue;
      const bay = this.passage(ship);
      if (!bay) continue;
      this.locate(ship, bay);
      const start = this.start.copy(fighter).applyMatrix4(this.inverse);
      const end = this.end.set(x, y, z).applyMatrix4(this.inverse);
      const span = bay.span * ship.scale;
      const height = bay.entrance.scale.y * ship.scale;
      const radius = Math.max(2, (fighter.hitRadius || 6) * 0.5);
      // Reserve the pads, floor and ceiling lights around the flight lane.
      const halfHeight = fighter.height > 0 ? fighter.height * 0.5 : radius;
      const side = 0.43 - radius / span;
      const ceiling = 0.39 - halfHeight / height;
      const front = bay.front + radius / span;
      const rear = bay.rear - radius / span;
      const travel = end.z - start.z;
      const gap = Math.max(end.z - front, rear - end.z);
      if (Math.min(start.z, end.z) > front || Math.max(start.z, end.z) < rear) {
        // Match a moving lip on final approach only when already aiming
        // down the clear lane. Turning away releases the fighter immediately.
        if (
          gap * span <= Math.min(70, 1.6 * span) &&
          (end.z > front ? travel < 0 : travel > 0) &&
          Math.abs(end.x) < side &&
          Math.abs(end.y) < ceiling &&
          Math.hypot((end.x - start.x) * span, (end.y - start.y) * height) < Math.abs(travel) * span * 0.22
        ) {
          this.approach = ship;
          this.remember(ship);
          return null;
        }
        continue;
      }
      const first = travel ? clamp(((travel > 0 ? rear : front) - start.z) / travel, 0, 1) : 0;
      const last = travel ? clamp(((travel > 0 ? front : rear) - start.z) / travel, 0, 1) : 1;
      const point = this.contact.lerpVectors(start, end, first);
      if (!this.carrier && first === 0 && Math.abs(travel) < 1e-8) continue;
      if (!this.carrier && (Math.abs(point.x) > side || Math.abs(point.y) > ceiling)) continue;
      this.candidate = ship;
      this.leaving = end.z > front || end.z < rear;
      point.lerpVectors(start, end, last);
      const across = Math.abs(point.x) > side;
      if (across || Math.abs(point.y) > ceiling) {
        const normal = across ? point.set(-Math.sign(point.x), 0, 0) : point.set(0, -Math.sign(point.y), 0);
        normal.transformDirection(this.frame);
        return { name: ship.name, normal };
      }
      return null;
    }
    return null;
  }

  finish(velocity) {
    const ship = this.candidate;
    if (this.approach) return;
    if (ship) this.cameraCarrier = ship;
    if (!ship || this.leaving) {
      if (this.carrier) velocity.add(this.motion);
      this.carrier = null;
      this.motion.set(0, 0, 0);
    } else {
      this.carrier = ship;
      this.remember(ship);
    }
  }

  // Follow the fighter out until the trailing camera also clears the hull.
  constrainCamera(fighter, position) {
    const ship = this.cameraCarrier;
    if (!ship) return;
    const bay = this.passage(ship);
    if (!bay) {
      this.cameraCarrier = null;
      return;
    }
    this.locate(ship, bay);
    const craft = this.start.copy(fighter).applyMatrix4(this.inverse);
    const eye = this.cameraPoint.copy(position).applyMatrix4(this.inverse);
    const clearance = Math.max(Math.min(eye.z, craft.z) - bay.front, bay.rear - Math.max(eye.z, craft.z));
    const blend = 1 - THREE.MathUtils.smoothstep(clearance, 0, 0.55);
    if (!blend && !this.carrier) {
      this.cameraCarrier = null;
      return;
    }
    eye.x = clamp(eye.x, -0.36, 0.36);
    eye.y = clamp(eye.y, -0.28, 0.28);
    position.lerp(eye.applyMatrix4(this.frame), blend);
  }
}
