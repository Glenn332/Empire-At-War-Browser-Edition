// A space battle seen in a VR headset, a test for the website (Options, Tweaks): from the seat of the fighter the player
// flies with a controller, and otherwise as a model on a table. It only looks at the battle: the game runs as on the
// screen, its frames asked for by the headset and its picture drawn once for each eye. The glow, heat haze and lens
// flare over the whole picture, the HUD and the menus are not in it; headsetmarks.js draws the few marks a pilot needs.
// It is played with a controller on the desk, or with the two in the player's hands (headsethands.js).
import * as THREE from 'three';
import { headsetReady } from '../headset.js';
import { gfx } from '../gfx.js';
import { ownText } from '../ownlabels.js';
import { gamePad } from '../padview.js';
import { readController } from '../padinput.js';
import { BUTTON } from '../padlayouts.js';
import { HeadsetHands } from './headsethands.js';
import { HeadsetMarks } from './headsetmarks.js';
import { HeadsetPage } from './headsetpage.js';
import {
  Centre,
  TABLE,
  captainSeat,
  cockpitSeat,
  fovOver,
  gunnerSeat,
  newSeat,
  pilotSeat,
  placeEye,
  projectEye,
  tableSeat
} from './headsetview.js';
import { FIGHTER } from './spaceshooter.js';

const MODEL_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const _ahead = new THREE.Vector3();
const TABLE_MOVES = { slide: 0.7, turn: 1.2, zoom: 1.1, nearest: 250 }; // metres, radians and doublings a second, units a metre
const DEAD_ZONE = 0.15;
const CENTRE_AFTER = 700; // milliseconds the View button is held

const beyondDeadZone = push => (Math.abs(push) < DEAD_ZONE ? 0 : push);

export class HeadsetBattle {
  // For a battle the player can see in a headset; null in every other.
  static of(game) {
    const { renderer, setup } = game;
    return headsetReady() && !setup.attract && !globalThis.headlessHost && renderer.renderer.isWebGLRenderer
      ? new HeadsetBattle(game)
      : null;
  }

  constructor(game) {
    this.game = game;
    this.view = game.renderer;
    this.session = null;
    this.isEntering = false;
    this.isAsked = false; // whether the headset has been asked for the next frame
    this.frame = null;
    this.eyes = []; // the cameras of this frame
    this.eyeCameras = [];
    this.head = new THREE.Object3D();
    this.seat = newSeat();
    this.centre = new Centre();
    this.isCentred = false;
    this.seated = null;
    this.viewButtonAt = 0;
    this.movedAt = 0;
    const { rig } = this.view,
      { minX, minY, maxX, maxY } = rig.bounds;
    this.widest = Math.max(maxX - minX, maxY - minY) / TABLE.width;
    this.table = { x: (minX + maxX) / 2, y: (minY + maxY) / 2, heading: rig.yaw + Math.PI, scale: this.widest };
    this.viewTurn = 0; // how far a captain or gunner has turned the seat, in radians
    this.hands = new HeadsetHands(this);
    this.page = new HeadsetPage(this);
  }

  get isOn() {
    return !!this.session;
  }

  // Called from a click: the browser lets a page into a headset only after one.
  async enter() {
    if (this.session || this.isEntering) return;
    this.isEntering = true;
    let session = null;
    try {
      session = await navigator.xr.requestSession('immersive-vr');
      const gl = this.view.renderer.getContext();
      await gl.makeXRCompatible();
      const layer = new XRWebGLLayer(session, gl, {
        antialias: gfx.aa !== false,
        depth: true,
        stencil: true,
        alpha: false,
        ignoreDepthValues: true
      });
      session.updateRenderState({ baseLayer: layer });
      const room = await session.requestReferenceSpace('local');
      if (this.isGone) throw new Error('the battle is over');
      room.addEventListener('reset', () => (this.isCentred = false));
      session.addEventListener('end', () => this.ended());
      this.begin(session, layer, room);
    } catch (error) {
      console.warn('VR headset', error);
      session?.end().catch(() => {});
      if (!this.isGone) this.game.message(ownText('The VR headset could not be started: {reason}', { reason: error.message }), 'bad');
    }
    this.isEntering = false;
  }

  begin(session, layer, room) {
    Object.assign(this, { session, layer, room });
    this.target = new THREE.WebGLRenderTarget(layer.framebufferWidth, layer.framebufferHeight, { stencilBuffer: true });
    this.marks = new HeadsetMarks(this.view.scene, this.view.rig.bounds);
    this.hands.begin(this.view.scene);
    this.isCentred = false;
    this.seated = null;
    this.movedAt = performance.now();
    this.view.headset = this;
    if (document.pointerLockElement) document.exitPointerLock();
    this.page.begin();
  }

  leave() {
    this.session?.end().catch(() => {});
  }

  ended() {
    if (!this.session) return;
    this.session = this.frame = this.layer = this.room = null;
    this.eyes = [];
    this.target.dispose();
    this.marks.dispose();
    this.hands.end();
    this.view.headset = null;
    this.page.end();
    if (!this.isAsked) return;
    // (the frame the headset was asked for never comes)
    this.isAsked = false;
    this.game.last = performance.now();
    requestAnimationFrame(this.game.frame);
  }

  // Asks for the next frame of the battle, which the headset times while it is on.
  askFrame(draw) {
    this.isAsked = true;
    this.session.requestAnimationFrame((now, frame) => {
      this.isAsked = false;
      this.frame = frame;
      const from = performance.now();
      try {
        this.hands.read(frame, this.room);
        readController(now);
        this.skipWalk();
        draw(now);
      } finally {
        this.frame = null;
        this.page.count(from, performance.now() - from);
      }
    });
  }

  // Walking is not for a headset yet: a player who comes to a hangar on foot is put in the first craft that is ready.
  skipWalk() {
    const { spaceShooter: shooter } = this.game,
      hangar = shooter?.state === 'foot' && !shooter.foot.boarding?.inside && shooter.foot.H;
    if (!hangar) return;
    const ready = hangar.slots.findIndex((_, index) => hangar.ready(index));
    if (ready >= 0) shooter.board(ready);
  }

  // Where the player is in the battle: 'fighter', 'ship' or 'gun', or null at the table.
  get post() {
    const { spaceShooter: shooter } = this.game;
    if (shooter?.state === 'gun') return shooter.gun && !shooter.gun.ship.dead ? 'gun' : null;
    return shooter?.state === 'fly' && shooter.me && !shooter.me.dead ? shooter.kind : null;
  }

  // Puts the eyes where they are this frame, and the camera of the battle in the middle of the head. It sees all that
  // both eyes see, for what is worked out once for a picture.
  place(camera) {
    this.eyes = [];
    const pose = this.frame?.getViewerPose(this.room);
    if (!pose) return;
    const { post } = this,
      { spaceShooter: shooter } = this.game;
    if (!this.isCentred || (post && this.seated !== post)) this.centre.set(pose.transform);
    if (this.seated !== post) this.viewTurn = 0;
    this.isCentred = true;
    this.seated = post;
    this.readPad(!post);
    if (!post) this.hands.dragTable();
    this.sitDown(post, shooter);
    placeEye(pose.transform, this.centre, this.seat, this.head);
    if (post === 'fighter') this.marks.forPilot(shooter, this.head);
    else if (post === 'ship') this.marks.forCaptain(shooter, this.head);
    else if (post === 'gun') this.marks.hide();
    else this.marks.forTable(shooter?.state === 'deploy' ? shooter.pick : null, this.head);
    this.hands.place(this.head, post);
    const near = post === 'fighter' ? camera.near : TABLE.nearest * this.seat.scale;
    this.eyes = pose.views.map((view, index) => this.placeView(view, index, near, camera.far));
    this.lend(camera, near, pose.views);
  }

  placeView(view, index, near, far) {
    const camera = (this.eyeCameras[index] ||= new THREE.PerspectiveCamera()),
      { x, y, width, height } = this.layer.getViewport(view);
    camera.headsetProjection = view.projectionMatrix;
    camera.userData.part = { x, y, width, height };
    camera.aspect = width / height;
    placeEye(view.transform, this.centre, this.seat, camera);
    projectEye(view.projectionMatrix, near, far, camera);
    return camera;
  }

  sitDown(post, shooter) {
    if (!post) tableSeat(this.seat, this.table);
    else if (post === 'fighter') this.sitInFighter(shooter);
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

  // The View button held down centres the view. At the table the sticks move, turn and size it.
  readPad(isAtTable) {
    const now = performance.now(),
      seconds = Math.min(0.1, (now - this.movedAt) / 1000),
      pad = gamePad();
    this.movedAt = now;
    if (!pad?.buttons[BUTTON.VIEW]?.pressed) this.viewButtonAt = now;
    else if (now - this.viewButtonAt > CENTRE_AFTER) {
      this.isCentred = false;
      this.viewButtonAt = Infinity;
    }
    if (!pad || !isAtTable) return;
    const { table } = this,
      { minX, minY, maxX, maxY } = this.view.rig.bounds,
      [side, back, turn, zoom] = pad.axes.map(beyondDeadZone),
      slide = TABLE_MOVES.slide * table.scale * seconds,
      cos = Math.cos(table.heading),
      sin = Math.sin(table.heading);
    table.x = THREE.MathUtils.clamp(table.x + (sin * side - cos * back) * slide, minX, maxX);
    table.y = THREE.MathUtils.clamp(table.y + (-cos * side - sin * back) * slide, minY, maxY);
    table.heading -= turn * TABLE_MOVES.turn * seconds;
    table.scale = THREE.MathUtils.clamp(table.scale * 2 ** (zoom * TABLE_MOVES.zoom * seconds), TABLE_MOVES.nearest, this.farthest);
  }

  // how much of the battlefield is on a metre of the table, at the most
  get farthest() {
    return this.widest * 1.5;
  }

  get nearest() {
    return TABLE_MOVES.nearest;
  }

  lend(camera, near, views) {
    const { far, fov, aspect, near: ownNear } = camera;
    this.borrowed = { far, fov, aspect, near: ownNear };
    camera.position.copy(this.head.position);
    camera.quaternion.copy(this.head.quaternion);
    camera.near = near;
    camera.fov = fovOver(
      views.map(view => view.projectionMatrix),
      aspect
    );
    camera.updateProjectionMatrix();
  }

  giveBack(camera) {
    if (!this.borrowed) return;
    Object.assign(camera, this.borrowed);
    camera.updateProjectionMatrix();
    this.borrowed = null;
  }

  // What the sky needs to know of the picture it is seen in: one eye, in the middle of the head.
  get skyEye() {
    return this.eyes[0] && { position: this.head.position, aspect: this.eyes[0].aspect };
  }

  get eyeHeight() {
    return this.eyes[0]?.userData.part.height || 1;
  }

  // Draws the picture of each eye, once the battle is ready to be drawn.
  draw({ renderer, bgScene, scene, skyFar = 0 }) {
    const { target, layer, eyes } = this;
    renderer.setRenderTargetFramebuffer(target, layer.framebuffer);
    target.scissorTest = false;
    target.viewport.set(0, 0, target.width, target.height);
    renderer.setRenderTarget(target);
    renderer.clear();
    target.scissorTest = true;
    for (const eye of eyes) {
      const { x, y, width, height } = eye.userData.part,
        { near, far } = eye,
        place = eye.position.clone();
      target.viewport.set(x, y, width, height);
      target.scissor.set(x, y, width, height);
      renderer.setRenderTarget(target);
      // the sky is the same for both eyes, or it would seem as near as its model is
      eye.position.copy(this.head.position);
      projectEye(eye.headsetProjection, near, Math.max(far, skyFar), eye);
      renderer.render(bgScene, eye);
      renderer.clearDepth();
      eye.position.copy(place);
      projectEye(eye.headsetProjection, near, far, eye);
      renderer.render(scene, eye);
    }
    renderer.setRenderTarget(null);
  }

  dispose() {
    this.isGone = true;
    this.isAsked = false;
    const { session } = this;
    this.ended();
    session?.end().catch(() => {});
    this.page.dispose();
  }
}
