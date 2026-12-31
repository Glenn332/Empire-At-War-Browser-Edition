import * as THREE from '../../vendor/three/build/three.module.js';

const vertical = new THREE.Vector3(0, 0, 1);
const modelTurn = new THREE.Quaternion().setFromAxisAngle(vertical, Math.PI / 2);
const ease = fraction => THREE.MathUtils.smoothstep(fraction, 0, 1);
const mix = THREE.MathUtils.lerp;

// Use the same coordinates as the station walker: X down the runway,
// Y across it and Z above the floor, all measured in world units.
export class CapitalDeck {
  constructor(ship, bay) {
    this.ship = ship;
    this.model = ship.model;
    this.bay = bay;
    this.group = new THREE.Group();
    this.group.name = 'Capital flight deck';
    this.span = bay.span * ship.scale;
    this.D = (bay.depth - 0.22) * this.span;
    this.W = 1.68 * this.span;
    this.H = 0.78 * bay.entrance.scale.y * ship.scale;
    this.F = Math.min(0.32 * this.span, 0.8 * this.H);
    this.slots = bay.pads.map(pad => ({
      x: (pad.along + bay.depth / 2) * this.span,
      y: pad.across * this.span,
      rest: this.F * 0.25,
      holder: pad.occupied,
      type: null
    }));
    this.point = new THREE.Vector3();
    this.eye = new THREE.Vector3();
    this.focus = new THREE.Vector3();
    this.view = new THREE.Quaternion();
    this.up = new THREE.Vector3();
    this.axes = new THREE.Matrix4();
    this.inverse = new THREE.Quaternion();
    this.origin = new THREE.Vector3();
    this.attitude = new THREE.Quaternion();
    this.heading = new THREE.Quaternion();
    this.refresh();
  }

  get gone() {
    return !!this.ship.dead || !!this.ship.hyper || !this.bay.entrance.parent || this.ship.model !== this.model;
  }

  refresh() {
    const { ship, bay, group } = this;
    // The entrance axes in model space are +Y,+Z,+X. Leave the unequal
    // aperture scales out of the walking frame so the pilot stays upright.
    group.position.copy(bay.entrance.position).applyMatrix4(ship.obj.matrix);
    // Interpolation writes the displayed pose directly into the matrix.
    group.quaternion.setFromRotationMatrix(this.axes.extractRotation(ship.obj.matrix));
    this.up.copy(vertical).applyQuaternion(group.quaternion);
    group.position.add(this.point.set((-bay.depth * this.span) / 2, 0, -this.H / 2).applyQuaternion(group.quaternion));
    this.inverse.copy(group.quaternion).invert();
    group.updateMatrixWorld(true);
  }

  toWorld(x, y, z, out) {
    const point = this.point.set(x, y, z).applyQuaternion(this.group.quaternion).add(this.group.position);
    out.x = point.x;
    out.y = point.y;
    out.z = point.z;
    return out;
  }

  toLocal(x, y, z, out) {
    const point = this.point.set(x, y, z).sub(this.group.position).applyQuaternion(this.inverse);
    out.x = point.x;
    out.y = point.y;
    out.z = point.z;
    return out;
  }

  // The local fighter and the remote carrier interpolate on different clocks.
  // Draw the parked model at the same displayed pose as the walking surface.
  showParked(fighter) {
    const slot = this.slots[this.index];
    const position = this.toWorld(slot.x, slot.y, slot.rest, this.eye);
    const rotation = this.view.multiplyQuaternions(this.group.quaternion, this.heading).multiply(modelTurn);
    fighter.obj.matrix.compose(position, rotation, fighter.obj.scale);
    fighter.obj.matrixWorldNeedsUpdate = true;
  }

  available(fighter) {
    this.refresh();
    const position = this.toLocal(fighter.x, fighter.y, fighter.z, this.point);
    if (Math.abs(position.x) > this.D / 2 || Math.abs(position.y) > this.W / 4) return -1;
    let best = -1;
    let distance = Infinity;
    for (const [index, slot] of this.slots.entries()) {
      if (slot.holder) continue;
      const gap = Math.hypot(position.x - slot.x, position.y - slot.y);
      if (gap < distance) {
        best = index;
        distance = gap;
      }
    }
    return best;
  }

  ready(index) {
    return !this.gone && index === this.index && !!this.slots[index]?.type;
  }

  release(fighter) {
    const slot = this.slots[this.index];
    slot.holder = false;
    slot.type = null;
    this.index = undefined;
    fighter.obj.scale.setScalar(this.flightScale);
    fighter.obj.updateMatrix();
  }

  // Blend from the camera's deck-relative pose so it never trails the
  // moving hull when control changes between walking and flying.
  cameraStart(camera) {
    this.refresh();
    return {
      position: camera.position.clone().sub(this.group.position).applyQuaternion(this.inverse),
      rotation: this.inverse.clone().multiply(camera.quaternion)
    };
  }

  camera(camera, fighter, lift, duration) {
    const chase = this.toLocal(camera.position.x, camera.position.y, camera.position.z, this.point);
    chase.y = THREE.MathUtils.clamp(chase.y, -0.32 * this.span, 0.32 * this.span);
    chase.z = THREE.MathUtils.clamp(chase.z, 0.14 * this.H, 0.86 * this.H);
    const launch = lift.mode === 'launch';
    const follow = launch ? ease((lift.t - duration) / duration) : 0;
    const target = this.toLocal(fighter.x, fighter.y, fighter.z, this.focus);
    const eye = this.eye.set(target.x - this.direction * this.F * 2.15, target.y * 0.46, this.H * 0.77);
    eye.lerp(chase, follow);
    target.x += this.direction * this.F * 10 * follow;
    target.z = mix(target.z, this.H * 0.66, follow);
    camera.position.copy(eye).applyQuaternion(this.group.quaternion).add(this.group.position);
    camera.up.copy(this.up);
    camera.lookAt(target.applyQuaternion(this.group.quaternion).add(this.group.position));
    const blend = ease(lift.t / 0.85);
    if (blend < 1) {
      this.eye.copy(lift.start.position).applyQuaternion(this.group.quaternion).add(this.group.position);
      camera.position.lerp(this.eye, 1 - blend);
      this.view.multiplyQuaternions(this.group.quaternion, lift.start.rotation);
      camera.quaternion.slerp(this.view, 1 - blend);
    }
  }

  begin(fighter, orientation, index) {
    this.index = index;
    const slot = this.slots[index];
    this.toLocal(fighter.x, fighter.y, fighter.z, this.origin);
    this.attitude.multiplyQuaternions(this.inverse, orientation);
    const facing = this.point.set(1, 0, 0).applyQuaternion(this.attitude);
    this.direction = this.bay.depth > 6 ? Math.sign(slot.x) : facing.x < 0 ? -1 : 1;
    this.heading.setFromAxisAngle(vertical, this.direction < 0 ? Math.PI : 0);
    const box = fighter.model?.box;
    const size = box ? box.getSize(this.point) : this.point.setScalar(1);
    this.flightScale = fighter.obj.scale.x;
    this.parkScale = Math.min(this.flightScale, this.F / Math.max(0.01, size.x, size.y, size.z));
    slot.rest = box ? 0.012 * this.F - box.min.z * this.parkScale : fighter.height * 0.5;
    slot.holder = true;
    slot.type = fighter.type;
  }

  pose(fighter, orientation, slide, settle) {
    this.refresh();
    const slot = this.slots[this.index];
    // Travel along the runway before sliding sideways, clear of the
    // occupied pads between the landing point and the chosen berth.
    const longApproach = Math.abs(this.origin.x - slot.x) > this.span * 0.45;
    const across = longApproach ? ease((slide - 0.55) / 0.45) : slide;
    const x = mix(this.origin.x, slot.x, longApproach ? ease(slide / 0.75) : slide);
    const y = mix(this.origin.y, slot.y, across);
    const z = mix(mix(this.origin.z, this.H / 2, slide), slot.rest, settle);
    this.toWorld(x, y, z, fighter);
    orientation.slerpQuaternions(this.attitude, this.heading, slide).premultiply(this.group.quaternion);
    fighter.obj.scale.setScalar(mix(this.flightScale, this.parkScale, slide));
  }

  land(fighter, orientation, elapsed, glide, settle) {
    this.pose(fighter, orientation, ease(elapsed / glide), ease((elapsed - glide) / settle));
  }

  launch(fighter, orientation, elapsed, lift) {
    const slot = this.slots[this.index];
    this.origin.set(slot.x, 0, this.H / 2);
    this.attitude.copy(this.heading);
    this.pose(fighter, orientation, 1 - ease((elapsed - lift) / lift), 1 - ease(elapsed / lift));
  }
}
