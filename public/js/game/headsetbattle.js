// A space battle seen in a VR headset, a test for the website (Options, Tweaks): from the seat of the fighter the player
// flies, from over their ship or on foot in a hangar, and otherwise as a model on a table. It only looks at the battle:
// the game runs as on the screen, its frames asked for by the headset and its picture drawn once for each eye
// (headsetsession.js). The glow, heat haze and lens flare over the whole picture, the HUD and the menus are not in it;
// headsetmarks.js draws the few marks a pilot needs. It is played with a controller on the desk, or with the two in the
// player's hands (headsethands.js).
import * as THREE from 'three';
import { headsetReady } from '../headset.js';
import { HeadsetHands } from './headsethands.js';
import { HeadsetMarks } from './headsetmarks.js';
import { HeadsetPage } from './headsetpage.js';
import { HeadsetSession } from './headsetsession.js';
import { TABLE, captainSeat, cockpitSeat, gunnerSeat, pilotSeat, projectEye, tableSeat } from './headsetview.js';
import { FIGHTER, FOOT_EYE } from './spaceshooter.js';

const MODEL_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const _ahead = new THREE.Vector3();
const NEAREST = 250; // units of the battle on a metre of the table

export class HeadsetBattle extends HeadsetSession {
  // For a battle the player can see in a headset; null in every other.
  static of(game) {
    const { renderer, setup } = game;
    return headsetReady() && !setup.attract && !globalThis.headlessHost && renderer.renderer.isWebGLRenderer
      ? new HeadsetBattle(game)
      : null;
  }

  constructor(game) {
    super(game, game.renderer.renderer, game.renderer.scene);
    this.view = game.renderer;
    const { rig } = this.view,
      { minX, minY, maxX, maxY } = this.bounds,
      widest = Math.max(maxX - minX, maxY - minY) / TABLE.width;
    this.nearest = NEAREST;
    this.farthest = widest * 1.5;
    this.table = { x: (minX + maxX) / 2, y: (minY + maxY) / 2, heading: rig.yaw + Math.PI, scale: widest };
    this.hands = new HeadsetHands(this);
    this.page = new HeadsetPage(this);
  }

  get bounds() {
    return this.view.rig.bounds;
  }

  makeMarks() {
    return new HeadsetMarks(this.scene, this.bounds);
  }

  began() {
    this.view.headset = this;
  }

  stopped() {
    this.view.headset = null;
  }

  // Where the player is in the battle: 'fighter', 'ship', 'gun' or 'foot', or null at the table.
  get post() {
    const { spaceShooter: shooter } = this.game;
    if (shooter?.state === 'foot') return shooter.foot ? 'foot' : null;
    if (shooter?.state === 'gun') return shooter.gun && !shooter.gun.ship.dead ? 'gun' : null;
    return shooter?.state === 'fly' && shooter.me && !shooter.me.dead ? shooter.kind : null;
  }

  // Before a step on foot: the player sees with their own eyes, and aims where the right hand points.
  lookOnFoot(foot) {
    const { H, boarding, walker } = foot,
      floor = H.group.quaternion;
    if (!foot.firstPerson) {
      foot.firstPerson = true;
      walker.show(false);
    }
    this.stand(boarding?.inside ? boarding : foot, foot.yaw);
    this.hands.aimNow();
    const { yaw, pitch } = this.wayOf(this.aimFrom, floor);
    foot.yaw = yaw;
    foot.pitch = -pitch; // (counted downward there)
  }

  // Puts the eyes where they are this frame.
  place(camera) {
    this.eyes = [];
    const { pose, post } = this,
      { spaceShooter: shooter } = this.game;
    if (!pose) return;
    this.comeTo(post, pose);
    if (post !== 'foot') this.stoodOn = null;
    this.readPad(!post);
    if (!post) this.hands.dragTable();
    this.sitDown(post, shooter, camera);
    this.placeHead(pose);
    if (post === 'fighter') this.marks.forPilot(shooter, this.head);
    else if (post === 'ship') this.marks.forCaptain(shooter, this.head);
    else if (post) this.marks.hide();
    else this.marks.forTable(shooter?.state === 'deploy' ? shooter.pick : null, this.head);
    this.hands.place(this.head, post);
    this.openEyes(camera, pose, post === 'fighter' ? camera.near : TABLE.nearest * this.seat.scale);
  }

  sitDown(post, shooter, camera) {
    if (!post) tableSeat(this.seat, this.table);
    else if (post === 'fighter') this.sitInFighter(shooter);
    else if (post === 'foot') this.standAt(camera.position, shooter.foot.H.group.quaternion, shooter.foot.P * FOOT_EYE);
    else if (post === 'ship') {
      const { me, qShow } = shooter;
      _ahead.set(1, 0, 0).applyQuaternion(qShow);
      captainSeat(this.seat, me, Math.atan2(_ahead.y, _ahead.x) + this.viewTurn, FIGHTER.sizeOf(me));
    } else {
      const { place, heading, size } = shooter.gunSeat();
      gunnerSeat(this.seat, place, heading + this.viewTurn, size);
    }
  }

  // The pilot sits still on the craft: it is drawn as it is steered, without the lean into turns seen from behind.
  sitInFighter(shooter) {
    const { me, qShow, cockpit } = shooter;
    shooter.aimScreen = null; // what is aimed at by looking is in the middle of the view
    if (cockpit?.isInside && cockpit.group) return cockpitSeat(this.seat, cockpit.eye, qShow, cockpit.group.scale.x);
    if (me.obj) {
      me.obj.quaternion.copy(qShow).multiply(MODEL_TURN);
      me.obj.updateMatrix();
    }
    pilotSeat(this.seat, me, qShow, FIGHTER.sizeOf(me));
  }

  // What the sky needs to know of the picture it is seen in: one eye, in the middle of the head.
  get skyEye() {
    return this.eyes[0] && { position: this.head.position, aspect: this.eyes[0].aspect };
  }

  get eyeHeight() {
    return this.eyes[0]?.userData.part.height || 1;
  }

  get shots() {
    return this.game.world.projectiles.length;
  }

  // Draws the picture of each eye, once the battle is ready to be drawn.
  draw({ renderer, bgScene, scene, skyFar = 0 }) {
    this.drawEyes(eye => {
      const { near, far } = eye,
        place = eye.position.clone();
      // the sky is the same for both eyes, or it would seem as near as its model is
      eye.position.copy(this.head.position);
      projectEye(eye.headsetProjection, near, Math.max(far, skyFar), eye);
      renderer.render(bgScene, eye);
      renderer.clearDepth();
      eye.position.copy(place);
      projectEye(eye.headsetProjection, near, far, eye);
      renderer.render(scene, eye);
    });
  }
}
