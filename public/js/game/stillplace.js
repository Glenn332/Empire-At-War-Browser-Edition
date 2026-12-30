// The map's scenery stands still. A piece of it keeps the places of its parts until the piece itself is moved, turned or
// made larger, instead of having them worked out again for every picture. (An idle animation works out what it moves on
// its own, see AnimState.)
export class StillPlace {
  constructor(object) {
    this.object = object;
    // position, turn and size when the places were last worked out
    this.known = new Float64Array(10).fill(NaN);
  }

  // Whether the parts are where they were. Asked once a picture: a change is taken as known from then on.
  isKept() {
    const { position, quaternion, scale } = this.object,
      { known } = this;
    if (
      known[0] === position.x &&
      known[1] === position.y &&
      known[2] === position.z &&
      known[3] === quaternion.x &&
      known[4] === quaternion.y &&
      known[5] === quaternion.z &&
      known[6] === quaternion.w &&
      known[7] === scale.x &&
      known[8] === scale.y &&
      known[9] === scale.z
    )
      return true;
    position.toArray(known, 0);
    quaternion.toArray(known, 3);
    scale.toArray(known, 7);
    return false;
  }
}
