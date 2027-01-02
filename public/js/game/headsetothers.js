// What a player in a VR headset does with a gamepad or a flight stick instead of the two controllers in the hands, or along
// with them. In a fighter all of them fly. Elsewhere the head points in place of the right hand, unless the player wants
// that hand to go on pointing, and some buttons stand for those of the hands.
import * as THREE from 'three';
import { headsetOption } from '../headsetsettings.js';
import { BUTTON, BUTTON_COUNT } from '../padlayouts.js';
import { LOWER, STICK, TRIGGER, UPPER } from './handbuttons.js';

const TOUCHED = 0.3; // how far a stick goes before the player means it
const BOARD = { right: -0.62, up: -0.5, ahead: 0.85, size: 1.7 }; // metres from the eyes: where the board stands that is else over the left hand

const _turn = new THREE.Quaternion();
export const further = (a, b) => (Math.abs(a) > Math.abs(b) ? a : b);
const isPushed = axes => axes.some(push => Math.abs(push) > TOUCHED);

// Whether the player does something with a controller in a hand.
export const isTouched = ({ gamepad }) => [...gamepad.buttons].some(({ pressed, value }) => pressed || value > 0.5) || isPushed([...gamepad.axes]);

// A flight stick that has been moved, as the battle read it in its last step; null without one.
function flightStickOf(shooter) {
  const stick = shooter?.flightStick;
  if (!stick?.isActive) return null;
  const { roll, pitch, yaw, down } = stick;
  return { axes: [roll, pitch, yaw, 0], down, isInUse: down.size > 0 || isPushed([roll, pitch, yaw]) };
}

export class HeadsetOthers {
  constructor() {
    this.pad = this.stick = null;
    this.isLatest = false; // whether the player used one of these last, and not the controllers in the hands
    this.points = false; // whether the head points
    this.held = Array(BUTTON_COUNT).fill(false); // the buttons of the gamepad alone
    this.heldBefore = this.held;
  }

  // pad: the gamepad, or null. sources: the controllers in the hands. post: where the player is.
  read(pad, shooter, sources, post) {
    this.pad = pad;
    this.stick = flightStickOf(shooter);
    this.heldBefore = this.held;
    this.held = pad?.held ?? Array(BUTTON_COUNT).fill(false);
    const { stick } = this;
    if (!pad && !stick) this.isLatest = false;
    else if (!sources.length) this.isLatest = true;
    else if (sources.some(isTouched)) this.isLatest = false;
    else if (pad?.isInUse || stick?.isInUse) this.isLatest = true;
    this.points = this.isLatest && post !== 'fighter' && (!sources.length || headsetOption('points') === 'head');
  }

  get isThere() {
    return !!(this.pad || this.stick);
  }

  // What their buttons are of the buttons in the hands. table: 'units', 'placing' (units that are called in) or 'start' (a
  // craft or place to start from) at the table.
  handButtons(post, table) {
    const { held, stick } = this,
      fires = !!stick?.down.has('Fire'),
      right = [],
      left = [];
    if (post === 'fighter') return { right, left };
    right[TRIGGER] = held[BUTTON.RT] || fires;
    if (post) return { right, left };
    right[STICK] = held[BUTTON.R3];
    left[UPPER] = held[BUTTON.Y];
    if (table === 'start') return { right, left };
    const orders = held[BUTTON.B] || !!stick?.down.has('Second_Weapon');
    right[TRIGGER] ||= held[BUTTON.A];
    right[LOWER] = orders && table !== 'placing';
    right[UPPER] = held[BUTTON.X] || (orders && table === 'placing');
    left[TRIGGER] = held[BUTTON.LB];
    left[LOWER] = held[BUTTON.RB];
    left[STICK] = held[BUTTON.L3];
    return { right, left };
  }

  // Adds them to the usual controller the hands fill in. without: buttons that the hand that points has already.
  addTo(usual, post, without = []) {
    const { pad, stick, held } = this,
      turns = !post || post === 'fighter', // (elsewhere the head looks round, and the right stick turns the seat)
      add = (axis, push) => (usual.axes[axis] = further(usual.axes[axis], push));
    if (pad) {
      held.forEach((isHeld, button) => {
        if (!isHeld || without.includes(button)) return;
        const into = usual.buttons[button];
        into.pressed = true;
        into.value = Math.max(into.value, pad.pulls[button]);
      });
      add(0, pad.axes[0]);
      add(1, pad.axes[1]);
      if (turns) for (const axis of [2, 3]) add(axis, pad.axes[axis]);
    }
    // (a craft or ship is steered by the flight stick itself)
    if (stick && post !== 'fighter' && post !== 'ship') {
      add(0, stick.axes[0]);
      add(1, stick.axes[1]);
      if (turns) add(2, stick.axes[2]);
    }
  }

  // How large the board is that stands there.
  get boardSize() {
    return this.points ? BOARD.size : 1;
  }

  // How far they turn the seat of a player who does not steer with that stick.
  get turning() {
    return further(this.pad?.axes[2] ?? 0, this.stick?.axes[2] ?? 0);
  }

  // The head as the hand that points, and a place beside the table as the hand the board stands on.
  pose(right, left, { pose, centre }) {
    const head = pose?.transform ?? null;
    right.aim = right.grip = head;
    left.aim = null;
    if (!head) return (left.grip = null);
    const place = new THREE.Vector3(BOARD.right, BOARD.up, -BOARD.ahead).applyQuaternion(_turn.copy(centre.back).invert()).add(centre.position);
    left.grip = { position: place, orientation: head.orientation };
  }

  shake(duration, strong, weak) {
    this.pad?.motor?.playEffect?.('dual-rumble', { duration, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {});
  }
}
