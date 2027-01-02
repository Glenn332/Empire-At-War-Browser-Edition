// A battle seen in a VR headset: the way into it, the frames the headset asks for and the picture for each eye. What a
// player is and does there is up to the kind of battle: headsetbattle.js in space, headsetground.js on land.
import * as THREE from 'three';
import { gfx } from '../gfx.js';
import { headsetOption } from '../headsetsettings.js';
import { ownText } from '../ownlabels.js';
import { gamePad } from '../padview.js';
import { gamepadInHeadset, readController } from '../padinput.js';
import { BUTTON } from '../padlayouts.js';
import { HeadsetComfort } from './headsetcomfort.js';
import { HeadsetPage } from './headsetpage.js';
import { Centre, fovOver, newSeat, placeEye, projectEye, standSeat } from './headsetview.js';

const TABLE_MOVES = { slide: 0.7, turn: 1.2, zoom: 1.1 }; // metres, radians and doublings a second
const DEAD_ZONE = 0.15;
const CENTRE_AFTER = 700; // milliseconds the View button is held

const _ahead = new THREE.Vector3(),
  _back = new THREE.Quaternion();

const beyondDeadZone = push => (Math.abs(push) < DEAD_ZONE ? 0 : push);

export class HeadsetSession {
  // renderer: what draws the battle, which has to be WebGL.
  constructor(game, renderer, scene) {
    Object.assign(this, { game, renderer, scene });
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
    this.viewTurn = 0; // how far the player has turned a seat that is carried along, in radians
    this.heldHeading = null; // of a ship or vehicle as the player came to it, for a view that does not turn with it
    this.heading = 0; // the way a player on foot faces when sitting straight, on the floor they stand on
    this.stoodOn = null;
    this.nearest = 1; // units of the battle on a metre of the table, at the least and the most
    this.farthest = Infinity;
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
      const gl = this.renderer.getContext();
      await gl.makeXRCompatible();
      const layer = new XRWebGLLayer(session, gl, {
        antialias: gfx.aa !== false,
        depth: true,
        stencil: true,
        alpha: false,
        ignoreDepthValues: true,
        framebufferScaleFactor: headsetOption('sharpness') / 100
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
    this.target.isOfHeadset = true;
    this.marks = this.makeMarks();
    this.comfort = new HeadsetComfort();
    this.hands.begin(this.scene);
    this.isCentred = false;
    this.seated = this.stoodOn = null;
    this.movedAt = performance.now();
    this.began();
    if (document.pointerLockElement) document.exitPointerLock();
    this.page.begin();
  }

  // What a kind of battle does as the headset goes on and off.
  began() {}
  stopped() {}

  leave() {
    this.session?.end().catch(() => {});
  }

  ended() {
    if (!this.session) return;
    this.session = this.frame = this.layer = this.room = null;
    this.eyes = [];
    this.target.dispose();
    this.marks.dispose();
    this.comfort.dispose();
    this.hands.end();
    this.stopped();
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
        this.pose = frame.getViewerPose(this.room);
        this.hands.read(frame, this.room, gamepadInHeadset());
        readController(now);
        draw(now);
      } finally {
        this.frame = this.pose = null;
        this.page.count(from, performance.now() - from);
      }
    });
  }

  // ---- on foot ----

  // A player who comes to stand somewhere else faces the way the battle has them face, and turns from there with the
  // right stick, or by turning round in the room. floor: what tells one place to stand from another.
  stand(floor, yaw) {
    if (this.stoodOn !== floor) {
      this.stoodOn = floor;
      this.heading = yaw;
      this.isCentred = false;
    }
    this.heading += this.hands.stepTurn();
  }

  // The way something in the player's hands or the head points, over a floor that is turned.
  wayOf({ quaternion }, floor) {
    _ahead.set(0, 0, -1).applyQuaternion(quaternion);
    if (floor) _ahead.applyQuaternion(_back.copy(floor).invert());
    return { yaw: Math.atan2(_ahead.y, _ahead.x), pitch: Math.asin(THREE.MathUtils.clamp(_ahead.z, -1, 1)) };
  }

  // What a player aims with: the right hand, or else the head.
  get aimFrom() {
    return this.hands.aim ?? this.head;
  }

  // The stick walks the way the player looks, or the other hand points; the battle counts a step from the way they aim.
  walk(forward, side, yaw, floor) {
    const { left } = this.hands,
      turn = this.wayOf(headsetOption('walks') === 'hand' && left.aim ? left.ray : this.head, floor).yaw - yaw,
      cos = Math.cos(turn),
      sin = Math.sin(turn);
    return [forward * cos + side * sin, side * cos - forward * sin];
  }

  // eye: how high the eyes are over the floor, in units of the battle.
  standAt(place, floor, eye) {
    standSeat(this.seat, place, floor, this.heading, eye);
  }

  // ---- the picture ----

  // Puts the head of the player in the seat of this frame.
  placeHead(pose) {
    placeEye(pose.transform, this.centre, this.seat, this.head);
  }

  // Centres the view where it has to be, and says whether the player has just come to another post.
  comeTo(post, pose) {
    const isNew = this.seated !== post;
    if (!this.isCentred || isNew) this.comfort.blink();
    if (!this.isCentred || (post && isNew)) this.centre.set(pose.transform);
    this.centre.raise(headsetOption('height') / 100);
    if (isNew) {
      this.viewTurn = 0;
      this.heldHeading = null;
    }
    this.isCentred = true;
    this.seated = post;
    return isNew;
  }

  // The way the view faces over a ship or vehicle that heads there.
  headingOver(heading) {
    if (headsetOption('turnsAlong')) this.heldHeading = null;
    else heading = this.heldHeading ??= heading;
    return heading + this.viewTurn;
  }

  // How far the stick is pushed that moves the player; a pilot only feels the turns.
  get pushed() {
    const { post } = this,
      [side = 0, back = 0] = gamePad()?.axes ?? [];
    return post && post !== 'fighter' && post !== 'gun' ? Math.hypot(beyondDeadZone(side), beyondDeadZone(back)) : 0;
  }

  // The cameras of the eyes, and the camera of the battle in the middle of the head. It sees all that both eyes see, for
  // what is worked out once for a picture.
  openEyes(camera, pose, near) {
    this.comfort.step(this.seat, !!this.post, this.pushed);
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
      { minX, minY, maxX, maxY } = this.bounds,
      [side, back, turn, zoom] = pad.axes.map(beyondDeadZone),
      slide = TABLE_MOVES.slide * table.scale * seconds,
      cos = Math.cos(table.heading),
      sin = Math.sin(table.heading);
    table.x = THREE.MathUtils.clamp(table.x + (sin * side - cos * back) * slide, minX, maxX);
    table.y = THREE.MathUtils.clamp(table.y + (-cos * side - sin * back) * slide, minY, maxY);
    table.heading -= turn * TABLE_MOVES.turn * seconds;
    table.scale = THREE.MathUtils.clamp(table.scale * 2 ** (zoom * TABLE_MOVES.zoom * seconds), this.nearest, this.farthest);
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

  // Has each eye's part of the picture painted, with the camera of that eye.
  drawEyes(paint) {
    const { target, layer, eyes, renderer } = this;
    renderer.setRenderTargetFramebuffer(target, layer.framebuffer);
    target.scissorTest = false;
    target.viewport.set(0, 0, target.width, target.height);
    renderer.setRenderTarget(target);
    renderer.clear();
    target.scissorTest = true;
    for (const eye of eyes) {
      const { x, y, width, height } = eye.userData.part;
      target.viewport.set(x, y, width, height);
      target.scissor.set(x, y, width, height);
      renderer.setRenderTarget(target);
      eye.updateMatrixWorld();
      paint(eye);
      this.comfort.draw(renderer, eye);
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
