import * as THREE from 'three';

// The line from the camera through a point on the screen, and where it meets a ship's collision shape. As in the
// original game the pointer is on a ship only where it is on the ship itself: a drydock is a long frame, and a circle
// around it takes in a large part of the screen.
export class PointerLine {
  constructor() {
    this.start = new THREE.Vector3();
    this.direction = new THREE.Vector3();
  }

  aim(camera, x, y, width, height) {
    this.start.copy(camera.position);
    this.direction
      .set((x / width) * 2 - 1, 1 - (y / height) * 2, 0.5)
      .unproject(camera)
      .sub(this.start)
      .normalize();
    return this;
  }

  // How far along the line the unit's shape is met, Infinity when the line misses it.
  distanceTo(world, unit) {
    const { start, direction } = this,
      reach = Math.hypot(unit.x - start.x, unit.y - start.y, unit.z - start.z) + 2 * unit.visualRadius,
      share = world.meshStep(
        unit,
        start.x,
        start.y,
        start.z,
        start.x + direction.x * reach,
        start.y + direction.y * reach,
        start.z + direction.z * reach
      );
    return share >= 0 ? share * reach : Infinity;
  }
}

// Squadrons, build pads and anything small on the screen keep a circle around them, which is easier to point at.
const SMALL_ON_SCREEN = 30;
export const pointedByShape = (unit, screenRadius) =>
  !unit.isSquad && !unit.isPad && !!(unit.coll || unit.hpColl) && screenRadius > SMALL_ON_SCREEN;
