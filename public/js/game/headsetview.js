// Where the eyes of a player in a VR headset are in the battle. A headset tells its place in the room in metres, with x
// to the right, y up and z to the back. A seat is a place of the battle that stands for the middle of the player's head
// when the view was last centred: { origin, turn, scale }, with the scale in units of the battle for a metre.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0),
  SKY = new THREE.Vector3(0, 0, 1);
// A camera looks along its own -z with y up; a craft along x with z up.
const TO_CAMERA = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0))
);

// The pilot's eyes, as shares of the craft's size: just over the hull, which stays in view below as something
// steady to sit on. CRAFT_METRES is what that size is taken to be.
const PILOT = { ahead: -0.16, up: 0.42 };
const CRAFT_METRES = 8;
// A captain stands behind and over the ship, which looks as large as CAPTAIN.metres for its size, and stays level.
const CAPTAIN = { metres: 5, back: 1.15, up: 0.62 };
const GUNNER_METRES = 12;
const EYE_METRES = 1.65; // how high the eyes of someone on foot are
// The table in front of a seated player, in metres from the eyes, and how wide the whole battlefield is on it.
export const TABLE = { ahead: 1.15, down: 0.55, width: 1.8, nearest: 0.05 };
const WIDER = 1.12; // how much more than the eyes see is kept for drawing, for eyes apart and turned outward

const _turn = new THREE.Quaternion(),
  _ahead = new THREE.Vector3(),
  _offset = new THREE.Vector3();

export const newSeat = () => ({ origin: new THREE.Vector3(), turn: new THREE.Quaternion(), scale: 1 });

// The middle of the head when the view is centred, and the way it faces. Only the way round counts: up stays up.
export class Centre {
  constructor() {
    this.position = new THREE.Vector3();
    this.back = new THREE.Quaternion();
    this.height = 0; // of the head, before the player is raised
  }

  set({ position, orientation }) {
    this.position.copy(position);
    this.height = position.y;
    _ahead.set(0, 0, -1).applyQuaternion(_turn.copy(orientation));
    this.back.setFromAxisAngle(UP, -Math.atan2(-_ahead.x, -_ahead.z));
  }

  // Seats the player so many metres higher than the seat is.
  raise(metres) {
    this.position.y = this.height - metres;
  }
}

// A pose of the headset or of one eye (an XRRigidTransform) as a place and a turn in the battle.
export function placeEye({ position, orientation }, centre, { origin, turn, scale }, eye) {
  _turn.copy(turn).multiply(centre.back);
  eye.position.copy(position).sub(centre.position).multiplyScalar(scale).applyQuaternion(_turn).add(origin);
  eye.quaternion.copy(orientation).premultiply(_turn);
}

// turn: of the craft, along x with z up.
export function pilotSeat(seat, craft, turn, size) {
  seat.scale = size / CRAFT_METRES;
  seat.origin
    .set(PILOT.ahead * size, 0, PILOT.up * size)
    .applyQuaternion(turn)
    .add(craft);
  seat.turn.copy(turn).multiply(TO_CAMERA);
}

// In the model of a cockpit, which is built round the eye in metres.
export function cockpitSeat(seat, eye, turn, scale) {
  seat.scale = scale;
  seat.origin.copy(eye);
  seat.turn.copy(turn).multiply(TO_CAMERA);
}

// heading: the way the captain looks, along which the ship is ahead.
export function captainSeat(seat, ship, heading, size) {
  seat.scale = size / CAPTAIN.metres;
  seat.turn.setFromAxisAngle(SKY, heading).multiply(TO_CAMERA);
  seat.origin.set(
    ship.x - Math.cos(heading) * size * CAPTAIN.back,
    ship.y - Math.sin(heading) * size * CAPTAIN.back,
    (ship.z || 0) + size * CAPTAIN.up
  );
}

// place: { x, y, z } of the seat on the ship.
export function gunnerSeat(seat, place, heading, size) {
  seat.scale = size / GUNNER_METRES;
  seat.turn.setFromAxisAngle(SKY, heading).multiply(TO_CAMERA);
  seat.origin.copy(place);
}

// On foot: the eyes at a place, over a floor that may be turned, along which the heading counts. height: of the eyes.
export function standSeat(seat, place, floor, heading, height) {
  seat.scale = height / EYE_METRES;
  seat.turn.setFromAxisAngle(SKY, heading).multiply(TO_CAMERA);
  if (floor) seat.turn.premultiply(floor);
  seat.origin.copy(place);
}

// Behind and over a soldier or vehicle that is seen from outside. size: how far it reaches, metres: what that is to look like.
export function followSeat(seat, { x, y, z }, heading, { size, metres, back, up }) {
  seat.scale = size / metres;
  seat.turn.setFromAxisAngle(SKY, heading).multiply(TO_CAMERA);
  seat.origin.set(x - Math.cos(heading) * size * back, y - Math.sin(heading) * size * back, z + size * up);
}

// table: { x, y } at the middle of the table and the height z it is at, the heading the player looks along, and the scale.
export function tableSeat(seat, { x, y, z = 0, heading, scale }) {
  seat.scale = scale;
  seat.turn.setFromAxisAngle(SKY, heading).multiply(TO_CAMERA);
  _offset.set(0, -TABLE.down, -TABLE.ahead).multiplyScalar(scale).applyQuaternion(seat.turn);
  seat.origin.set(x, y, z).sub(_offset);
}

// A place over the table of a hand in the room: how far ahead and to the left of the middle it is, in metres.
const _hand = new THREE.Vector3(),
  _room = new THREE.Quaternion();
export function overTable({ x, y, z }, centre) {
  _hand.set(x, y, z).sub(centre.position).applyQuaternion(_room.copy(centre.back));
  return { ahead: -_hand.z - TABLE.ahead, left: -_hand.x };
}

// The place of the battlefield there.
export function placeOnTable(table, { ahead, left }) {
  const cos = Math.cos(table.heading),
    sin = Math.sin(table.heading);
  return {
    x: table.x + (cos * ahead - sin * left) * table.scale,
    y: table.y + (sin * ahead + cos * left) * table.scale
  };
}

// Moves the table so the places the hands took hold of stay under them: with one hand it slides, with two it turns and
// sizes as well. hands: as overTable() gives them, held: those places of the battlefield.
export function dragTable(table, hands, held, nearest, widest) {
  const [hand, other] = hands;
  let middle = hand,
    place = held[0];
  if (other) {
    const ahead = other.ahead - hand.ahead,
      left = other.left - hand.left,
      x = held[1].x - held[0].x,
      y = held[1].y - held[0].y;
    table.scale = THREE.MathUtils.clamp(Math.hypot(x, y) / Math.max(0.02, Math.hypot(ahead, left)), nearest, widest);
    table.heading = Math.atan2(y, x) - Math.atan2(left, ahead);
    middle = { ahead: (hand.ahead + other.ahead) / 2, left: (hand.left + other.left) / 2 };
    place = { x: (held[0].x + held[1].x) / 2, y: (held[0].y + held[1].y) / 2 };
  }
  table.x = table.y = 0;
  const { x, y } = placeOnTable(table, middle);
  table.x = place.x - x;
  table.y = place.y - y;
}

// A hand that is turned like a flight stick: [side, down] from -1 to 1. Turning or tilting it to the right steers to the
// right, and its front down steers down. from: how it was held when it took the stick, gain: how much sooner than usual it is
// over all the way.
const FULL_TILT = THREE.MathUtils.degToRad(28);
const _tilt = new THREE.Quaternion(),
  _now = new THREE.Quaternion(),
  _facing = new THREE.Quaternion();
export function tiltOf(from, now, centre, gain = 1) {
  _facing.copy(centre.back);
  _tilt.copy(from).invert().premultiply(_now.copy(now)).premultiply(_facing).multiply(_facing.invert());
  if (_tilt.w < 0) _tilt.set(-_tilt.x, -_tilt.y, -_tilt.z, -_tilt.w);
  const half = Math.hypot(_tilt.x, _tilt.y, _tilt.z),
    share = half > 1e-6 ? ((2 * Math.atan2(half, _tilt.w)) / half / FULL_TILT) * gain : 0,
    within = value => THREE.MathUtils.clamp(value * share, -1, 1);
  return [within(-_tilt.y - _tilt.z), within(-_tilt.x)];
}

// The projection of an eye as the headset gives it, between other distances.
export function projectEye(matrix, near, far, camera) {
  const { elements } = camera.projectionMatrix.fromArray(matrix);
  elements[10] = -(far + near) / (far - near);
  elements[14] = (-2 * far * near) / (far - near);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.near = near;
  camera.far = far;
}

// The opening, in degrees from top to bottom, of one picture from the middle of the head that has all both eyes see.
export function fovOver(matrices, aspect) {
  let most = 0;
  for (const m of matrices) {
    const across = Math.max(Math.abs(1 + m[8]), Math.abs(1 - m[8])) / m[0],
      up = Math.max(Math.abs(1 + m[9]), Math.abs(1 - m[9])) / m[5];
    most = Math.max(most, up, across / aspect);
  }
  return Math.min(170, 2 * THREE.MathUtils.radToDeg(Math.atan(most * WIDER)));
}
