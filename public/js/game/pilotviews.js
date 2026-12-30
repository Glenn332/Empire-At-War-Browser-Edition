// More views of the craft a pilot flies, for a mode with <Pilot_Views>: places on the craft, a slow round about it, and a
// camera that stands still while it flies past. A pilot holds the key of the action Pick_View and presses the view's own
// key; Change_View goes back. It only moves the camera on this player's page: the craft flies and aims as before.
import * as THREE from 'three';

const OVER_GROUND = 0.4; // how high above the ground a camera stays, in sizes of the craft
const PASSED = 5, // a camera that stands still moves on when the craft is so far past it, in sizes
  LOST = 3; // or this many times farther away than it was put
const LEAST_AHEAD = 1.1; // seconds of flight it is put ahead at the least, so a fast craft does not outrun it

const _ahead = new THREE.Vector3(),
  _left = new THREE.Vector3(),
  _up = new THREE.Vector3(),
  _way = new THREE.Vector3(),
  _aim = new THREE.Vector3();

export class PilotViews {
  constructor(shooter, views) {
    this.shooter = shooter;
    this.views = views;
    this.current = null;
    this.craft = null;
    this.seconds = 0;
    this.spot = null; // where a camera that stands still is, and since when; or from where one began its round
    this.side = 1;
  }

  // Whether a key picks a view, while the key for picking is held.
  pick(code) {
    const view = this.views.find(({ key }) => key === code);
    if (!view) return false;
    const { cockpit } = this.shooter;
    this.leave();
    if (view.kind === 'behind' || view.kind === 'cockpit') {
      if (cockpit && cockpit.wanted !== (view.kind === 'cockpit')) cockpit.toggle();
      return true;
    }
    this.current = view;
    this.craft = this.shooter.me;
    this.seconds = 0;
    cockpit?.stepOut();
    return true;
  }

  // Back to the usual views; false when one of those is on already.
  leave() {
    const { current } = this;
    this.current = this.craft = this.spot = null;
    if (current) this.shooter.cam.ready = false;
    return !!current;
  }

  // Puts the camera of this frame for a craft of this size, and returns how wide it sees; 0 while a usual view is on.
  place(camera, seconds, size, shake = 0) {
    const { shooter, current: view } = this,
      craft = shooter.me;
    if (view && craft !== this.craft) this.leave();
    if (!this.current) return 0;
    this.seconds += seconds;
    const turn = shooter.qShow,
      eye = camera.position;
    _ahead.set(1, 0, 0).applyQuaternion(turn);
    _left.set(0, 1, 0).applyQuaternion(turn);
    _up.set(0, 0, 1).applyQuaternion(turn);
    eye.set(craft.x, craft.y, craft.z || 0);
    if (view.kind === 'round') this.goRound(view, eye, size);
    else if (view.kind === 'still') this.stand(view, eye, craft, size);
    else {
      eye
        .addScaledVector(_ahead, view.ahead * size)
        .addScaledVector(_left, view.left * size)
        .addScaledVector(_up, view.up * size);
    }
    if (view.kind === 'fixed') camera.up.copy(view.noseUp ? _ahead : _up);
    else camera.up.set(0, 0, 1);
    const { ground } = shooter.world;
    if (ground?.surfaceAt) eye.z = Math.max(eye.z, ground.surfaceAt(eye.x, eye.y) + size * OVER_GROUND);
    if (view.kind !== 'fixed' || view.atCraft) _aim.set(craft.x, craft.y, craft.z || 0);
    else
      _aim
        .copy(eye)
        .addScaledVector(_ahead, Math.cos(view.tilt) * size * 20)
        .addScaledVector(_up, Math.sin(view.tilt) * size * 20);
    // one that rides on the craft shakes with it
    if (view.kind === 'fixed' && shake > 0.01) for (const axis of ['x', 'y', 'z']) eye[axis] += (Math.random() - 0.5) * shake * size * 0.12;
    camera.lookAt(_aim);
    return view.lens;
  }

  // Level round the craft, from behind it, whichever way it turns meanwhile.
  goRound(view, eye, size) {
    this.spot ||= { from: Math.atan2(-_ahead.y, -_ahead.x) };
    const angle = this.spot.from + (this.seconds / view.round) * 2 * Math.PI,
      far = Math.max(1, Math.hypot(view.ahead, view.left)) * size;
    eye.x += Math.cos(angle) * far;
    eye.y += Math.sin(angle) * far;
    eye.z += view.up * size;
  }

  // Ahead of the craft and beside its way, by turns left and right, until it is past.
  stand(view, eye, craft, size) {
    const { spot } = this,
      far = Math.max(view.ahead * size, (craft.speed || 0) * LEAST_AHEAD);
    if (spot) _way.set(craft.x - spot.x, craft.y - spot.y, (craft.z || 0) - spot.z);
    if (!spot || _way.dot(_ahead) > PASSED * size || _way.length() > LOST * spot.far || this.seconds - spot.at > view.wait) {
      this.side = -this.side;
      eye.addScaledVector(_ahead, far).addScaledVector(_left, this.side * view.left * size);
      eye.z += view.up * size;
      this.spot = { x: eye.x, y: eye.y, z: eye.z, at: this.seconds, far: Math.max(far, size) };
    } else eye.set(spot.x, spot.y, spot.z);
  }
}
