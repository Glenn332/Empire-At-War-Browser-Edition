// The hands of a player in a VR headset in the cockpit of a mod: a grip closed at its stick or throttle takes hold of it,
// and a finger presses its buttons (cockpitcontrols.js). Away from them the hands do what they do in any craft.
import * as THREE from 'three';
import { headsetOption } from '../headsetsettings.js';
import { FLIGHT_ACTIONS } from './flightkeys.js';
import { GRIP } from './handbuttons.js';
import { further } from './headsetothers.js';
import { placeEye, tiltOf } from './headsetview.js';

const FINGER = { length: 0.09, width: 0.0035, color: 0xcfe9f7 }; // metres ahead of the middle of the hand
const SHOWN_WITHIN = 0.2;
const NOTCHES = 4; // of a throttle, felt in the hand

const _place = new THREE.Object3D(),
  _model = new THREE.Matrix4(),
  _inverse = new THREE.Matrix4(),
  _tip = new THREE.Vector3();

export class HeadsetCockpit {
  constructor(hands) {
    this.hands = hands;
    this.held = new Map(); // what each hand holds
    this.stick = null; // how the stick in a hand is held over, or null
    this.controls = null;
    this.keys = new Set(); // of the battle, held down by buttons
    this.fingers = [];
  }

  get shooter() {
    return this.hands.shooter;
  }

  begin(scene) {
    this.scene = scene;
    this.fingers = this.hands.both.map(() => {
      const finger = new THREE.Mesh(
        new THREE.CylinderGeometry(FINGER.width * 0.5, FINGER.width, FINGER.length, 10).rotateX(-Math.PI / 2).translate(0, 0, -FINGER.length / 2),
        new THREE.MeshBasicMaterial({ color: FINGER.color })
      );
      finger.visible = false;
      finger.frustumCulled = false;
      finger.renderOrder = 14;
      scene.add(finger);
      return finger;
    });
  }

  end() {
    this.letGo();
    this.controls?.showLabels(false);
    this.controls = null;
    for (const finger of this.fingers) {
      this.scene.remove(finger);
      finger.geometry.dispose();
      finger.material.dispose();
    }
    this.fingers = [];
  }

  isHolding(hand) {
    return this.held.has(hand);
  }

  letGo() {
    this.held.clear();
    this.stick = null;
    this.controls?.press([], () => {}, control => this.release(control));
    for (const key of this.keys) this.shooter?.keys.delete(key);
    this.keys.clear();
  }

  // A place in the cockpit, in the metres of its model, of a pose in the room. The seat and the cockpit are those of the last
  // frame, which were at one place.
  placeOf(pose, ahead = 0) {
    const { centre, seat } = this.hands.battle;
    placeEye(pose, centre, seat, _place);
    return new THREE.Vector3(0, 0, -ahead * seat.scale).applyQuaternion(_place.quaternion).add(_place.position).applyMatrix4(_inverse);
  }

  // Before the battle hears of the controllers: what the hands do here.
  use(isFlying) {
    const { cockpit } = this.shooter || {},
      controls = isFlying && cockpit?.isInside && !this.shooter.scenes?.isOn ? cockpit.controls : null;
    if (controls !== this.controls) {
      this.letGo();
      this.controls?.showLabels(false);
      this.controls = controls;
      controls?.showLabels(true);
    }
    if (!controls || this.shooter.game.paused) return;
    const { group } = cockpit;
    _inverse.copy(_model.compose(group.position, group.quaternion, group.scale)).invert();
    this.stick = null;
    for (const hand of this.hands.both) this.hold(hand);
    const free = this.hands.both.filter(hand => hand.aim && hand.grip && !this.held.has(hand)).map(hand => [hand, this.fingerOf(hand)]);
    controls.press(free, (control, hand) => this.push(control, hand), control => this.release(control));
  }

  // It points as the hand does, from the middle of the hand.
  fingerOf({ grip, aim }) {
    return this.placeOf({ position: grip.position, orientation: aim.orientation }, FINGER.length);
  }

  hold(hand) {
    const { shooter, controls } = this;
    if (!hand.grip || !hand.isHeld(GRIP)) return this.held.delete(hand);
    const palm = this.placeOf(hand.grip);
    if (hand.isDown(GRIP)) {
      const taken = controls.grab(palm);
      if (!taken || [...this.held.values()].some(({ control }) => control === taken.control)) return;
      const { orientation } = hand.grip,
        rest = _model.copy(taken.control.part.group.matrix).invert();
      this.held.set(hand, {
        ...taken,
        orientation: new THREE.Quaternion().copy(orientation),
        throttle: shooter.throttle,
        // the hand in the part, which it is seen to go along with
        place: palm.clone().applyMatrix4(rest)
      });
      hand.shake(0.5, 35);
    }
    const held = this.held.get(hand);
    if (!held) return;
    if (held.control.use === 'Throttle') return this.setThrottle(hand, held, palm);
    // a hand can push the stick over or turn with it: what goes further counts
    const gain = headsetOption('steering') / 100,
      [side, down] = controls.lean(held, palm).map(share => THREE.MathUtils.clamp(share * gain, -1, 1)),
      [sideTurn, downTurn] = tiltOf(held.orientation, hand.grip.orientation, this.hands.battle.centre, gain);
    this.stick = [further(side, sideTurn), further(down, downTurn)];
  }

  setThrottle(hand, { control, from, throttle }, palm) {
    const { shooter } = this;
    if (shooter.pilotWatch?.locked.has('KeyW')) return;
    const notch = Math.round(shooter.throttle * NOTCHES);
    shooter.leaveLever();
    shooter.throttle = THREE.MathUtils.clamp(throttle + (palm.x - from.x) / control.travel, 0, 1);
    if (Math.round(shooter.throttle * NOTCHES) !== notch) hand.shake(0.25, 15);
  }

  push({ action }, hand) {
    const [key] = FLIGHT_ACTIONS[action];
    this.keys.add(key);
    this.shooter.hold(key);
    hand.shake(0.7, 40);
  }

  release({ action }) {
    const [key] = FLIGHT_ACTIONS[action];
    this.keys.delete(key);
    this.shooter?.keys.delete(key);
  }

  // Once the cockpit and the controllers are placed: a hand is seen on what it holds, and a finger near the buttons.
  show(isFlying) {
    const { both, battle } = this.hands,
      controls = isFlying ? this.controls : null,
      { scale } = battle.seat;
    if (controls) {
      const { group } = this.shooter.cockpit;
      _model.compose(group.position, group.quaternion, group.scale);
      _inverse.copy(_model).invert();
    }
    both.forEach((hand, index) => {
      const finger = this.fingers[index],
        held = this.held.get(hand);
      finger.visible = false;
      if (!controls || !hand.grip || !hand.aim) return;
      if (held) {
        hand.model.position.copy(held.place).applyMatrix4(held.control.part.group.matrix).applyMatrix4(_model);
        return;
      }
      finger.visible = controls.distanceToButton(_tip.copy(this.fingerOf(hand))) < SHOWN_WITHIN;
      finger.position.copy(hand.model.position);
      finger.quaternion.copy(hand.ray.quaternion);
      finger.scale.setScalar(scale);
    });
  }
}
