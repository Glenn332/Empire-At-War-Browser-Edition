// Keeps the camera of a battle over land out of hills, trees, buildings and domes: between a craft and the eye behind it
// nothing may stand, and no camera goes under the ground.
const ASIDE = [0, -7, 7]; // looked along this far to either side
const BACK_RATE = 7; // how fast it goes out again
const OVER = 3; // how far over the ground every camera stays

export class GroundCamera {
  constructor(ground) {
    this.ground = ground;
    this.share = 1; // of the way from the craft to where the camera would be
  }

  // The share of the way out to a place that is free, but always clear of the craft itself.
  freeShare({ x, y, z }, eye, size) {
    const alongX = eye.x - x,
      alongY = eye.y - y,
      long = Math.hypot(alongX, alongY, eye.z - z),
      flat = Math.hypot(alongX, alongY) || 1,
      room = Math.min(0.45, 5.5 / long),
      least = Math.min(0.95, (size * 1.15) / long);
    let share = 1;
    for (const aside of ASIDE) {
      const met = this.ground.hit(x, y, z, eye.x - (alongY / flat) * aside, eye.y + (alongX / flat) * aside, eye.z);
      if (met >= 0) share = Math.min(share, Math.max(least, met - room));
    }
    return share;
  }

  // position: of the camera, moved here. craft: the one it follows, or null
  keep(position, craft, size, seconds) {
    if (craft) this.comeIn(position, craft, size, seconds);
    else this.share = 1;
    position.z = Math.max(position.z, this.ground.surfaceAt(position.x, position.y) + OVER);
  }

  comeIn(position, craft, size, seconds) {
    const from = { x: craft.x, y: craft.y, z: craft.z || 0 },
      long = Math.hypot(position.x - from.x, position.y - from.y, position.z - from.z);
    // (in a cockpit it is in the craft)
    if (long <= size * 1.2) {
      this.share = 1;
      return;
    }
    const free = this.freeShare(from, position, size);
    this.share = free < this.share ? free : this.share + (free - this.share) * (1 - Math.exp(-BACK_RATE * seconds));
    for (const axis of ['x', 'y', 'z']) position[axis] = from[axis] + (position[axis] - from[axis]) * this.share;
  }
}
