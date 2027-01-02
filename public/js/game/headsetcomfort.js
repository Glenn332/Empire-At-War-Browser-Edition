// What keeps a player in a VR headset from feeling ill: the edges of the view go dark while the battle moves it about, all
// of it does for a moment when it jumps, and the horizon stays level in a fighter. Each is a setting (headsetsettings.js).
import * as THREE from 'three';
import { headsetOption } from '../headsetsettings.js';

const WIDEST = 1.3, // where the dark begins, as a slope from straight ahead: past the edge of any headset
  NARROWEST = 0.55;
const TURNS_FROM = THREE.MathUtils.degToRad(8), // a second: slower turns of the seat do not count,
  TURNS_FULL = THREE.MathUtils.degToRad(70); // and from here on they count in full
const JUMP = THREE.MathUtils.degToRad(12); // a turn in one frame that is a jump and no movement
const CLOSES_IN = 0.12, // seconds
  OPENS_IN = 0.45,
  BLINK = 0.22;
const RIGHTS_AT = THREE.MathUtils.degToRad(150); // a second: how fast a seat comes upright again after a loop

const _up = new THREE.Vector3(),
  _side = new THREE.Vector3(),
  _nose = new THREE.Vector3(),
  _across = new THREE.Vector3(),
  _basis = new THREE.Matrix4();

// How much a movement narrows the view, from 0 to 1. turned: of the seat, in radians a second; pushed: of the stick a
// player walks or drives with.
export const narrowingFor = (turned, pushed) =>
  Math.max(THREE.MathUtils.smoothstep(turned, TURNS_FROM, TURNS_FULL), THREE.MathUtils.clamp(pushed, 0, 1));

// The turn of a craft without its roll. It keeps the way up of the last frame where there is no other, flying straight up
// or down, and comes upright from there without a jump.
export class LevelTurn {
  constructor() {
    this.up = new THREE.Vector3();
    this.turn = new THREE.Quaternion();
    this.reset();
  }

  reset() {
    this.up.set(0, 0, 0);
  }

  of(turn, seconds) {
    const { up } = this;
    _nose.set(1, 0, 0).applyQuaternion(turn);
    _up.set(0, 0, 1).addScaledVector(_nose, -_nose.z); // (as long as the nose is level, and 0 straight up)
    const sure = _up.length();
    if (up.lengthSq() === 0) up.set(0, 0, 1).applyQuaternion(turn).lerp(_up, sure);
    up.addScaledVector(_nose, -up.dot(_nose)).normalize();
    if (sure > 1e-4) {
      _up.divideScalar(sure);
      _across.crossVectors(up, _up);
      const off = Math.atan2(_across.dot(_nose), up.dot(_up));
      up.applyAxisAngle(_nose, Math.sign(off) * Math.min(Math.abs(off), RIGHTS_AT * sure * seconds));
    }
    _side.crossVectors(up, _nose).normalize();
    up.crossVectors(_nose, _side);
    return this.turn.setFromRotationMatrix(_basis.makeBasis(_nose, _side, up));
  }
}

export class HeadsetComfort {
  constructor() {
    this.amount = 0;
    this.dark = 0;
    this.before = new THREE.Quaternion();
    this.movedAt = 0;
    this.camera = new THREE.Camera();
    this.material = new THREE.ShaderMaterial({
      uniforms: { slopes: { value: new THREE.Vector4() }, from: { value: WIDEST }, edge: { value: 0 }, dark: { value: 0 } },
      vertexShader: 'varying vec2 place; void main() { place = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      // (slopes: of the view of an eye, whose middle is not straight ahead)
      fragmentShader: `uniform vec4 slopes; uniform float from, edge, dark; varying vec2 place;
        void main() {
          float off = length((place + slopes.zw) / slopes.xy);
          gl_FragColor = vec4(0.0, 0.0, 0.0, max(dark, edge * smoothstep(from, from * 1.5, off)));
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.mesh);
  }

  // The view jumps with this frame.
  blink() {
    if (headsetOption('blinks')) this.dark = 1;
  }

  // Once the seat of a frame is known. isMoved: whether the battle moves it, and not the player's own hands; pushed: how
  // far the stick is that it moves by.
  step({ turn }, isMoved, pushed, now = performance.now()) {
    const seconds = THREE.MathUtils.clamp((now - this.movedAt) / 1000, 0.001, 0.1),
      turned = this.before.angleTo(turn);
    this.movedAt = now;
    this.before.copy(turn);
    const goal = isMoved && headsetOption('narrowing') ? narrowingFor(turned > JUMP ? 0 : turned / seconds, pushed) : 0;
    this.amount += THREE.MathUtils.clamp(goal - this.amount, -seconds / OPENS_IN, seconds / CLOSES_IN);
    this.isDrawn = this.amount > 0.001 || this.dark > 0;
    const { from, edge, dark } = this.material.uniforms,
      share = this.amount * (headsetOption('narrowing') / 100);
    from.value = THREE.MathUtils.lerp(WIDEST, NARROWEST, share);
    edge.value = Math.min(1, share * 8);
    dark.value = this.dark;
    this.dark = Math.max(0, this.dark - seconds / BLINK);
  }

  // Over the finished picture of an eye.
  draw(renderer, { headsetProjection: of }) {
    if (!this.isDrawn) return;
    this.material.uniforms.slopes.value.set(of[0], of[5], of[8], of[9]);
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = autoClear;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
