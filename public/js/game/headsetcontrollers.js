// The two controllers in the hands of a player in a VR headset: what is pressed, where they are in the battle and where
// the right one points, the board over the left one (headsetboard.js) and the hold they have on the table. They also fill
// in a usual controller, which goes the way of every other (see padinput.js). What the buttons mean is up to where the
// player is: headsethands.js in a space battle, headsetsoldier.js in one on land.
import * as THREE from 'three';
import { headsetOption } from '../headsetsettings.js';
import { BUTTON, BUTTON_COUNT } from '../padlayouts.js';
import { GRIP, STICK, TRIGGER } from './handbuttons.js';
import { HeadsetBoard } from './headsetboard.js';
import { further, HeadsetOthers } from './headsetothers.js';
import { dragTable, overTable, placeEye, placeOnTable, tiltOf } from './headsetview.js';
import { PointerLine } from './pointershape.js';

export * from './handbuttons.js';
const PULLED = 0.5;
const TWICE_WITHIN = 350; // milliseconds between two presses that belong together
const HELD_AFTER = 600; // milliseconds a button is down before it counts as held
const STICK_RESTS = 0.15;
const STICK_OVER = 0.7;
const STICK_BACK = 0.3;
const LINE_WIDTH = 0.0025; // metres
export const LINE_LENGTH = 2.5;
const OVER_BOARD = 72;
const DOT = { size: 0.004 }; // of how far away it is
const COLORS = { hand: 0x66727f, top: 0x9fb4c8, line: 0x7fe0ff, aiming: 0xffd76a };

const _to = new THREE.Vector3(),
  _ahead = new THREE.Vector3();

// The controller in a hand, in metres: a handle, and a head that shows where it points.
function controllerModel() {
  const model = new THREE.Group(),
    handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.017, 0.1, 12), new THREE.MeshBasicMaterial({ color: COLORS.hand })),
    top = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.014, 20), new THREE.MeshBasicMaterial({ color: COLORS.top }));
  handle.rotation.x = Math.PI / 2;
  top.position.set(0, 0.012, -0.05);
  model.add(handle, top);
  return model;
}

export class Hand {
  constructor() {
    this.model = controllerModel();
    this.ray = new THREE.Object3D(); // where it points from and to, in the battle
    this.turn = new THREE.Quaternion();
    this.grip = null; // its pose in the room
    this.source = null;
    this.held = [];
    this.was = [];
    this.resting = []; // held since before the player went somewhere else: not until let go
    this.pressedAt = [];
    this.stick = [0, 0];
    this.isClosed = false; // by a press of a button that stays down until the next one
  }

  // added: buttons of a gamepad or flight stick that stand for those of this hand.
  read(source, frame, room, added = []) {
    this.source = source;
    this.was = this.held;
    const buttons = source?.gamepad?.buttons ?? [],
      axes = source?.gamepad?.axes ?? [];
    const held = Array.from(buttons, ({ pressed, value }) => pressed || value > PULLED);
    added.forEach((isHeld, button) => (held[button] ||= isHeld));
    this.resting = this.resting.map((isResting, button) => isResting && !!held[button]);
    this.held = Array.from(held, (isHeld, button) => !!isHeld && !this.resting[button]);
    this.held.forEach((isHeld, button) => {
      if (isHeld && !this.was[button]) this.pressedAt[button] = performance.now();
    });
    // (the stick comes after the axes of a touchpad; a controller with only a touchpad has that as its stick)
    this.stick = axes.length >= 4 ? [axes[2], axes[3]] : [axes[0] ?? 0, axes[1] ?? 0];
    this.aim = source ? frame.getPose(source.targetRaySpace, room)?.transform : null;
    this.grip = (source?.gripSpace && frame.getPose(source.gripSpace, room)?.transform) || this.aim;
  }

  // For a button that stays down from one press to the next.
  latch(button, isLatched) {
    const isHeld = !!this.held[button],
      isPressed = isHeld && !this.isPushed;
    this.isPushed = isHeld;
    this.isClosed = isLatched && this.isClosed !== isPressed;
    if (isLatched) this.held[button] = this.isClosed;
  }

  rest() {
    this.isClosed = false;
    this.resting = this.resting.length ? this.held.map((isHeld, button) => isHeld || this.resting[button]) : this.held;
    this.held = [];
    this.was = [];
  }

  isHeld(button) {
    return !!this.held[button];
  }

  isDown(button) {
    return !!this.held[button] && !this.was[button];
  }

  isUp(button) {
    return !this.held[button] && !!this.was[button];
  }

  pull(button) {
    return this.source?.gamepad?.buttons[button]?.value || (this.held[button] ? 1 : 0);
  }

  // strength: from 0 to 1, for so many milliseconds.
  shake(strength, duration) {
    strength *= headsetOption('vibration') / 100;
    if (!strength) return;
    const pad = this.source?.gamepad,
      motor = pad?.hapticActuators?.[0];
    if (motor?.pulse) motor.pulse(strength, duration)?.catch?.(() => {});
    else
      pad?.vibrationActuator
        ?.playEffect?.('dual-rumble', { duration, strongMagnitude: strength, weakMagnitude: strength })
        ?.catch?.(() => {});
  }
}

export class HeadsetControllers {
  constructor(battle) {
    this.battle = battle;
    this.left = new Hand();
    this.right = new Hand();
    this.both = [this.left, this.right];
    this.inHands = this.both; // the controllers themselves; `both` are others while the head points
    this.others = new HeadsetOthers();
    this.line = new PointerLine();
    this.board = new HeadsetBoard();
    this.onBoard = null; // how far along the line the board is, with the right hand pointing at it
    this.pad = null; // both as a usual controller, or null without any
    this.usual = {
      id: 'VR controllers',
      mapping: 'standard',
      isInHands: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: BUTTON_COUNT }, () => ({ pressed: false, value: 0 })),
      vibrationActuator: {
        playEffect: async (_, { duration = 0, strongMagnitude = 0, weakMagnitude = 0 }) => {
          if (this.others.isLatest) this.others.shake(duration, strongMagnitude, weakMagnitude);
          else for (const hand of this.both) hand.shake(Math.max(strongMagnitude, weakMagnitude), duration);
        }
      }
    };
  }

  begin(scene) {
    this.scene = scene;
    this.beam = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5),
      new THREE.MeshBasicMaterial({ color: COLORS.line, transparent: true, opacity: 0.7, depthWrite: false })
    );
    this.dot = new THREE.Mesh(
      new THREE.SphereGeometry(1, 12, 8),
      new THREE.MeshBasicMaterial({ color: COLORS.line, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false })
    );
    this.dot.renderOrder = OVER_BOARD;
    this.parts = [this.left.model, this.right.model, this.beam, this.dot];
    this.board.begin(scene);
    for (const part of this.parts) {
      part.visible = false;
      part.traverse(piece => (piece.frustumCulled = false));
      scene.add(part);
    }
  }

  end() {
    this.board.end();
    for (const part of this.parts) {
      this.scene.remove(part);
      part.traverse(({ geometry, material }) => {
        geometry?.dispose();
        material?.dispose();
      });
    }
    this.pad = this.onBoard = this.grabbed = this.steering = this.lastPress = null;
    this.left = new Hand();
    this.right = new Hand();
    this.both = this.inHands = [this.left, this.right];
    this.byHead = null;
    this.others = new HeadsetOthers();
  }

  // Before a frame of the battle: what the hands do. A controller that is the only one points and shoots. For a left-handed
  // player the two change places, and `right` is the left hand.
  // gamepad: as padinput.js reads it, or null.
  read(frame, room, gamepad) {
    const { others, battle } = this,
      { post } = battle,
      sources =
        headsetOption('plays') === 'others'
          ? []
          : [...battle.session.inputSources].filter(({ gamepad, targetRayMode }) => gamepad && targetRayMode === 'tracked-pointer'),
      [main, other] = headsetOption('mainHand') === 'left' ? ['left', 'right'] : ['right', 'left'],
      right = sources.find(({ handedness }) => handedness === main) ?? (sources.length === 1 ? sources[0] : undefined);
    others.read(gamepad, this.shooter, sources, post);
    this.hasHands = sources.length > 0;
    const byHead = (this.byHead ??= [new Hand(), new Hand()]),
      added = others.handButtons(post, this.table),
      none = [];
    // (all of them are read, so that a button which has the player change from one to the other counts as pressed)
    const [leftHand, rightHand] = this.inHands;
    rightHand.read(right, frame, room, others.points ? none : added.right);
    leftHand.read(
      sources.find(source => source !== right && source.handedness === other),
      frame,
      room,
      others.points ? none : added.left
    );
    byHead[1].read(null, frame, room, others.points ? added.right : none);
    byHead[0].read(null, frame, room, others.points ? added.left : none);
    others.pose(byHead[1], byHead[0], battle);
    const both = others.points ? byHead : this.inHands;
    if (both !== this.both) for (const { model } of this.both) model.visible = false;
    this.both = both;
    [this.left, this.right] = both;
    this.pad = this.hasHands || others.isThere ? this.usual : null;
    if (!this.pad) return;
    for (const button of this.usual.buttons) Object.assign(button, { pressed: false, value: 0 });
    this.usual.axes = [...this.left.stick, ...this.right.stick];
    if (this.right.isDown(STICK)) this.battle.isCentred = false;
    this.right.latch(GRIP, headsetOption('gripStays') && (post === 'fighter' || post === 'ship'));
    if (post !== this.postBefore) for (const hand of [...this.inHands, ...byHead]) hand.rest();
    this.postBefore = post;
    this.fillPad(post);
    others.addTo(this.usual, post, this.takenButtons(post));
  }

  // What the player does at the table (see headsetothers.js).
  get table() {
    return 'start';
  }

  // The buttons of a gamepad that are only those of the hand that points.
  takenButtons(post) {
    return post && post !== 'fighter' ? [BUTTON.RT] : [];
  }

  // Holds down a button of the usual controller for this frame.
  hold(button, isPressed, value = isPressed ? 1 : 0) {
    Object.assign(this.usual.buttons[button], { pressed: isPressed, value });
  }

  // How far the right stick turns the player now: a step at a time, which is easier on the stomach, or smoothly.
  stepTurn() {
    const side = further(this.right.stick[0], this.others.turning);
    const now = performance.now(),
      seconds = Math.min(0.1, (now - (this.turnedAt ?? now)) / 1000);
    this.turnedAt = now;
    if (headsetOption('turning') === 'smooth')
      return Math.abs(side) < STICK_RESTS ? 0 : -side * THREE.MathUtils.degToRad(headsetOption('turnSpeed')) * seconds;
    if (Math.abs(side) < STICK_BACK) this.isTurned = false;
    else if (!this.isTurned && Math.abs(side) > STICK_OVER) {
      this.isTurned = true;
      this.battle.comfort.blink();
      return -Math.sign(side) * THREE.MathUtils.degToRad(headsetOption('turnStep'));
    }
    return 0;
  }

  // How the closed right hand is turned, or null with it open.
  tilt() {
    const { right, battle } = this;
    if (!right.isHeld(GRIP) || !right.grip) return (this.steering = null);
    this.steering ??= new THREE.Quaternion().copy(right.grip.orientation);
    return tiltOf(this.steering, right.grip.orientation, battle.centre, headsetOption('steering') / 100);
  }

  // Before the table is placed: the hands that hold it take it along.
  dragTable() {
    const { table, centre, nearest, farthest, bounds } = this.battle,
      holding = this.both.filter(hand => hand.grip && hand.isHeld(GRIP)),
      places = holding.map(({ grip }) => overTable(grip.position, centre));
    if (!holding.length) {
      this.grabbed = null;
      return;
    }
    if (this.grabbed?.hands.length !== holding.length || this.grabbed.hands.some((hand, index) => hand !== holding[index]))
      this.grabbed = { hands: holding, places: places.map(place => placeOnTable(table, place)) };
    dragTable(table, places, this.grabbed.places, nearest, farthest);
    const { minX, minY, maxX, maxY } = bounds;
    table.x = THREE.MathUtils.clamp(table.x, minX, maxX);
    table.y = THREE.MathUtils.clamp(table.y, minY, maxY);
  }

  // Puts the controllers in the battle, once the seat of the player is known.
  putHands() {
    const { centre, seat } = this.battle;
    for (const hand of this.both) {
      hand.model.visible = !!hand.grip && !this.others.points;
      if (!hand.grip) continue;
      placeEye(hand.grip, centre, seat, hand.model);
      hand.model.scale.setScalar(seat.scale);
      if (hand.aim) placeEye(hand.aim, centre, seat, hand.ray);
    }
    this.beam.visible = this.dot.visible = false;
  }

  // Where the right hand is and points, as an object in the battle; null without one, and while the head points.
  get aim() {
    return this.right.aim && !this.others.points ? this.right.ray : null;
  }

  // Before the seat of this frame is known, from the one of the last.
  aimNow() {
    const { centre, seat } = this.battle;
    for (const { aim, ray } of this.both) if (aim) placeEye(aim, centre, seat, ray);
  }

  // The line from the right hand, and whether it ends on the board.
  drawLine() {
    const { line, right } = this;
    line.start.copy(right.ray.position);
    line.direction.copy(_ahead.set(0, 0, -1).applyQuaternion(right.ray.quaternion));
    this.onBoard = this.board.point(line);
  }

  // How far beside the line a place is, as a share of what is allowed there; Infinity behind the hand.
  besideLine({ x, y, z = 0 }, size, allowed) {
    const { start, direction } = this.line;
    _to.set(x, y, z).sub(start);
    const along = _to.dot(direction);
    if (along <= 0) return Infinity;
    return Math.sqrt(Math.max(0, _to.lengthSq() - along * along)) / Math.max(size, along * allowed);
  }

  // Whether the same press came just before.
  isSecond(what) {
    const now = performance.now(),
      isIt = this.lastPress?.what === what && now - this.lastPress.at < TWICE_WITHIN;
    this.lastPress = isIt ? null : { what, at: now };
    return isIt;
  }

  // Whether a pull of the trigger went to the board.
  pressBoard() {
    if (this.right.isDown(TRIGGER) && this.board.press(this.left.isHeld(TRIGGER))) this.right.shake(0.4, 30);
  }

  isShort(hand, button) {
    return performance.now() - hand.pressedAt[button] <= HELD_AFTER;
  }

  showBeam(length, isAiming = false) {
    const { beam, right, dot } = this,
      { scale } = this.battle.seat;
    if (this.others.points) {
      // (a line from the head cannot be seen: its end is)
      dot.visible = true;
      dot.position.copy(this.line.direction).multiplyScalar(length).add(this.line.start);
      dot.scale.setScalar(Math.max(length, 1e-3) * DOT.size);
      dot.material.color.set(isAiming ? COLORS.aiming : COLORS.line);
      return;
    }
    beam.visible = true;
    beam.position.copy(right.ray.position);
    beam.quaternion.copy(right.ray.quaternion);
    beam.scale.set(LINE_WIDTH * scale, LINE_WIDTH * scale, Math.max(length, 1e-3));
    beam.material.color.set(isAiming ? COLORS.aiming : COLORS.line);
  }
}
