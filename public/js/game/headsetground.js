// A land battle of Battlefront seen in a VR headset, a test for the website (Options, Tweaks): on foot with the player's
// own eyes and the weapon in the right hand, from over a vehicle or a hero who fights hand to hand, and before that the
// battlefield as a model on a table, to choose what to be and where to start. The battle runs as on the screen
// (shooter.js), which asks here where the player looks and aims. See headsetsession.js for the headset itself.
import * as THREE from 'three';
import { gamePad } from '../padview.js';
import { HeadsetMarks } from './headsetmarks.js';
import { HeadsetPage } from './headsetpage.js';
import { HeadsetSession } from './headsetsession.js';
import { HeadsetSoldier } from './headsetsoldier.js';
import { TABLE, followSeat, tableSeat } from './headsetview.js';
import { RIG } from './soldierrig.js';
import { heightAt } from './terrain.js';

const NEAREST = 40; // units of the battle on a metre of the table
// how a vehicle and a fighter seen from outside look, see followSeat()
const VEHICLE = { metres: 7, back: 1.1, up: 0.75 };
const FIGURE = { metres: 1.8, back: 1.5, up: 1.15 };
const OVER_GROUND = 0.4; // metres

const _right = new THREE.Vector3(),
  _up = new THREE.Vector3(),
  _ahead = new THREE.Vector3();

export class HeadsetGround extends HeadsetSession {
  constructor(game) {
    super(game, game.renderer, game.scene);
    const { minX, minY, maxX, maxY } = this.bounds,
      widest = Math.max(maxX - minX, maxY - minY) / TABLE.width,
      x = (minX + maxX) / 2,
      y = (minY + maxY) / 2,
      home = this.shooter.home(this.shooter.me) ?? { x: x - 1, y };
    this.nearest = NEAREST;
    this.farthest = widest * 1.5;
    this.table = { x, y, z: heightAt(game.terrain, x, y), heading: Math.atan2(y - home.y, x - home.x), scale: widest };
    this.gunCamera = new THREE.Object3D();
    this.isPlaced = false;
    this.isOnGround = true;
    this.hands = new HeadsetSoldier(this);
    this.page = new HeadsetPage(this);
  }

  get shooter() {
    return this.game.shooter;
  }

  get bounds() {
    const { map, terrain } = this.game,
      size = (terrain.size - 1) * 20,
      [minX, minY] = map.playMin ?? [0, 0],
      [maxX, maxY] = map.playMax ?? [size, size];
    return { minX, minY, maxX, maxY };
  }

  get shots() {
    return this.game.world.shots?.length ?? 0;
  }

  makeMarks() {
    return new HeadsetMarks(this.scene, this.bounds, this.table.z);
  }

  stopped() {
    this.giveBack(this.game.camera);
  }

  // Where the player is: 'foot', 'figure' (someone seen from behind), 'vehicle', 'room' (the shuttle that brings them) or
  // 'fallen', and null at the table.
  get post() {
    const { shooter } = this,
      { state, body, waves, lastCam } = shooter;
    if (state === 'alive' && body) {
      if (shooter.seatOf()) return 'vehicle';
      return shooter.big || shooter.melee ? 'figure' : 'foot';
    }
    if (waves?.room?.bay) return 'room';
    return state === 'dead' && lastCam ? 'fallen' : null;
  }

  // At the start of a step of the battle: where the player looks, aims and walks.
  look(shooter) {
    const { post } = this,
      isWalking = ['foot', 'figure', 'room'].includes(post);
    if (isWalking) this.stand(post === 'room' ? shooter.waves.room.bay : shooter.body, shooter.yaw);
    else this.stoodOn = null;
    if (!isWalking && post !== 'vehicle') return;
    if (post === 'vehicle') this.viewTurn += this.hands.stepTurn();
    shooter.third = shooter.cockpit = shooter.scopeIn = false;
    this.hands.aimNow();
    const { yaw, pitch } = this.wayOf(this.aimFrom),
      move = shooter.padMove;
    shooter.yaw = yaw;
    shooter.pitch = pitch;
    if (post === 'room') {
      const [side = 0, back = 0] = gamePad()?.axes ?? [];
      Object.assign(move, { f: -back, s: side });
    }
    if (isWalking) [move.f, move.s] = this.walk(move.f, move.s, yaw);
  }

  // Once the step has put its camera somewhere: the player's own head takes its place. direction: becomes the way of a shot.
  takeView(camera, direction) {
    if (!this.pose) return;
    this.sit(camera);
    camera.position.copy(this.head.position);
    camera.quaternion.copy(this.head.quaternion);
    direction.set(0, 0, -1).applyQuaternion(this.aimFrom.quaternion);
  }

  sit(camera) {
    const { post, pose } = this;
    this.comeTo(post, pose);
    this.readPad(!post);
    if (!post) this.hands.dragTable();
    this.sitDown(post, camera);
    this.placeHead(pose);
    this.hands.aimNow();
    this.isPlaced = true;
  }

  sitDown(post, camera) {
    const { shooter, seat } = this,
      { body } = shooter;
    if (!post) tableSeat(seat, this.table);
    else if (post === 'foot') {
      const { eye, smoothZ, P } = shooter;
      _up.set(body.x, body.y, (smoothZ ?? body.z) + eye * (P.crouch ? 0.65 : 1));
      this.standAt(_up, null, eye);
    } else if (post === 'room') this.standAt(camera.position, null, shooter.waves.room.bay.H * 0.9);
    else if (post === 'figure') followSeat(seat, body, this.heading, { ...FIGURE, size: shooter.big?.top ?? shooter.eye });
    else if (post === 'vehicle') {
      const vehicle = shooter.seatOf(),
        size = Math.max(shooter.heightOfSeat(vehicle), vehicle.hitRadius * 2, shooter.seatBox.len * 2);
      followSeat(seat, vehicle, this.headingOver(vehicle.heading), { ...VEHICLE, size });
    } else return; // (the fallen stay where they were)
    if (post !== 'vehicle' && post !== 'figure') return;
    const { origin, scale } = seat;
    origin.z = Math.max(origin.z, heightAt(this.game.terrain, origin.x, origin.y) + OVER_GROUND * scale);
  }

  // The camera the arms and weapon of the player are put before, so that the weapon is in the right hand. reach: of an arm.
  gunFrom(reach) {
    const { aim } = this.hands;
    if (!aim) return null;
    const [right, up, ahead] = RIG.fp.hip,
      { position, quaternion } = this.gunCamera;
    quaternion.copy(aim.quaternion);
    _right.set(1, 0, 0).applyQuaternion(quaternion);
    _up.set(0, 1, 0).applyQuaternion(quaternion);
    _ahead.set(0, 0, -1).applyQuaternion(quaternion);
    position
      .copy(aim.position)
      .addScaledVector(_right, -right * reach)
      .addScaledVector(_up, -up * reach)
      .addScaledVector(_ahead, -ahead * reach);
    return this.gunCamera;
  }

  // Puts the eyes where they are this frame, after the step of the battle.
  place(camera) {
    this.eyes = [];
    const { pose, shooter } = this;
    if (!pose) return;
    if (!this.isPlaced) this.sit(camera);
    this.isPlaced = false;
    const { post } = this;
    if (!post) this.showTable();
    if (post === 'foot' || post === 'figure' || post === 'vehicle') this.marks.forSoldier(shooter, this.head);
    else if (post) this.marks.hide();
    else this.marks.forGround(shooter, this.head);
    this.hands.place(this.head, post);
    this.openEyes(camera, pose, TABLE.nearest * this.seat.scale);
  }

  // What is near the middle of the table is drawn, whatever the camera of the screen looked at.
  showTable() {
    const { view } = this.game,
      { x, y, scale } = this.table;
    Object.assign(view, { x, y, dist: scale * TABLE.width });
  }

  // The camera stays lent between frames: the next one starts with what the last one saw.
  lend(camera, near, views) {
    const { borrowed } = this;
    super.lend(camera, near, views);
    this.borrowed = borrowed ?? this.borrowed;
  }
}
