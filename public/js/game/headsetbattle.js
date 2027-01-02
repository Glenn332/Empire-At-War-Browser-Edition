// A space battle seen in a VR headset, a test for the website (Options, Tweaks): from the seat of the fighter the player
// flies, from over their ship or on foot in a hangar, and otherwise as a model on a table. It only looks at the battle:
// the game runs as on the screen, its frames asked for by the headset and its picture drawn once for each eye
// (headsetsession.js). The glow, heat haze and lens flare over the whole picture, the HUD and the menus are not in it;
// headsetmarks.js draws the few marks a pilot needs. What a mod draws is: its screens (headsetscreen.js) and, where it
// asks for it, its HUD (headsetglass.js). It is played with a controller on the desk, or with the two in the
// player's hands (headsethands.js).
import * as THREE from 'three';
import { headsetReady } from '../headset.js';
import { headsetOption } from '../headsetsettings.js';
import { LevelTurn } from './headsetcomfort.js';
import { HeadsetGlass } from './headsetglass.js';
import { HeadsetHands } from './headsethands.js';
import { HeadsetMarks } from './headsetmarks.js';
import { HeadsetPage } from './headsetpage.js';
import { HeadsetScreen } from './headsetscreen.js';
import { HeadsetSession } from './headsetsession.js';
import { TABLE, captainSeat, cockpitSeat, gunnerSeat, pilotSeat, projectEye, tableSeat } from './headsetview.js';
import { FIGHTER, FOOT_EYE } from './spaceshooter.js';

const MODEL_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const BEHIND = Math.cos(THREE.MathUtils.degToRad(100)); // how far a pilot turns to look behind
const _ahead = new THREE.Vector3(),
  _nose = new THREE.Vector3();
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
    this.glass = new HeadsetGlass(this.view);
    this.screen = new HeadsetScreen(this);
    this.level = new LevelTurn();
    this.leveledAt = 0;
    this.viewBefore = null; // whether the player had the cockpit on the screen
  }

  get bounds() {
    return this.view.rig.bounds;
  }

  makeMarks() {
    return new HeadsetMarks(this.scene, this.bounds);
  }

  began() {
    this.view.headset = this;
    this.glass.begin(this.scene);
    this.screen.begin(this.scene);
  }

  stopped() {
    this.view.headset = null;
    this.glass.end();
    this.screen.end();
    if (this.viewBefore === null) return;
    const { cockpit } = this.game.spaceShooter || {};
    if (cockpit) cockpit.wanted = this.viewBefore;
    this.viewBefore = null;
  }

  // Where the player is in the battle: 'fighter', 'ship', 'gun' or 'foot', or null at the table.
  get post() {
    const { spaceShooter: shooter } = this.game;
    if (shooter?.state === 'foot') return shooter.foot ? 'foot' : null;
    if (shooter?.state === 'gun') return shooter.gun && !shooter.gun.ship.dead ? 'gun' : null;
    return shooter?.state === 'fly' && shooter.me && !shooter.me.dead ? shooter.kind : null;
  }

  // A mode can have its pilots start in the cockpit, whatever they have on the screen; from there they switch as usual.
  takeView({ cockpit, headsetOptions }) {
    if (!cockpit || !headsetOptions || this.viewBefore !== null) return;
    this.viewBefore = cockpit.wanted;
    cockpit.wanted = headsetOptions.startsInside;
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
    if (this.comeTo(post, pose)) this.level.reset();
    if (post !== 'foot') this.stoodOn = null;
    if (shooter) this.takeView(shooter);
    // (the sticks are for a page of a mod while one is up)
    const hasPage = this.screen.look();
    this.readPad(!post && !hasPage);
    if (!post && !hasPage) this.hands.dragTable();
    this.sitDown(post, shooter, camera);
    this.placeHead(pose);
    const hud = post === 'fighter' && shooter.headsetOptions?.hud;
    if (hud) this.glass.draw(shooter, this.seat, hud, camera);
    else this.glass.hide();
    if (hud) this.marks.hide();
    else if (post === 'fighter') this.marks.forPilot(shooter, this.head);
    else if (post === 'ship') this.marks.forCaptain(shooter, this.head);
    else if (post) this.marks.hide();
    else this.marks.forTable(shooter?.state === 'deploy' ? shooter.pick : null, this.head);
    if (shooter) this.lookBehind(shooter, post === 'fighter');
    this.screen.place(this.seat, post, camera);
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
      captainSeat(this.seat, me, this.headingOver(Math.atan2(_ahead.y, _ahead.x)), FIGHTER.sizeOf(me));
    } else {
      const { place, heading, size } = shooter.gunSeat();
      gunnerSeat(this.seat, place, heading + this.viewTurn, size);
    }
  }

  // A pilot who turns round to look does what the key for it does, for battles that ask for that.
  lookBehind(shooter, isFlying) {
    _ahead.set(0, 0, -1).applyQuaternion(this.head.quaternion);
    _nose.set(1, 0, 0).applyQuaternion(shooter.qShow);
    const isBehind = isFlying && _ahead.dot(_nose) < BEHIND;
    if (isBehind && !this.isBehind) shooter.hold('Look_Behind');
    else if (!isBehind && this.isBehind) shooter.keys.delete('Look_Behind');
    this.isBehind = isBehind;
  }

  // The pilot sits still on the craft: it is drawn as it is steered, without the lean into turns seen from behind.
  sitInFighter(shooter) {
    const { me, qShow, cockpit } = shooter;
    shooter.aimScreen = null; // what is aimed at by looking is in the middle of the view
    const turn = this.seatTurn(qShow);
    if (cockpit?.isInside && cockpit.group) return cockpitSeat(this.seat, cockpit.eye, turn, cockpit.group.scale.x);
    if (me.obj) {
      me.obj.quaternion.copy(qShow).multiply(MODEL_TURN);
      me.obj.updateMatrix();
    }
    pilotSeat(this.seat, me, turn, FIGHTER.sizeOf(me));
  }

  // The pilot rolls with the craft, or stays upright while it rolls round them.
  seatTurn(turn) {
    const now = performance.now(),
      seconds = Math.min(0.1, (now - this.leveledAt) / 1000);
    this.leveledAt = now;
    if (headsetOption('isLevel')) return this.level.of(turn, seconds);
    this.level.reset();
    return turn;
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
