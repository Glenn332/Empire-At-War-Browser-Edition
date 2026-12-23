import * as THREE from 'three';
import { db } from '../gamedata.js';
import { heightAt } from './terrain.js';
import { GloryCamera } from './glorycinematics.js';
import { applyCinematicLens, loadTacticalCameraData } from './tacticalcameradata.js';
import { cinematicShot, pickCinematicSubject } from './spacecinematic.js';
import { shakeCamera } from './camerashake.js';

const _pos = new THREE.Vector3(),
  _look = new THREE.Vector3();

export class LandCinematic {
  constructor(game) {
    this.game = game;
    this.glory = new GloryCamera(game);
    this.on = false;
    this.shot = null;
    this.subject = this.lastSubject = null;
    this.bars = db.constants.num('Camera_FX_Manager_Letterbox_Height', 0.085);
  }

  toggle() {
    if (this.on) this.stop();
    else this.start();
  }

  start() {
    if (this.on) return;
    const g = this.game;
    this.on = true;
    this.subject = this.lastSubject = null;
    document.body.classList.add('cinematic');
    document.documentElement.style.setProperty('--letterbox', this.bars * 100 + 'vh');
    this.fov = g.camera.fov;
    this.savedNear = g.camera.near;
    this.savedFar = g.camera.far;
    g.world.gloryCamera = this.glory;
    if (!g.tacticalCameraData) loadTacticalCameraData().then(data => { g.tacticalCameraData = data; }).catch(() => {});
    this.shot = null;
    if (g.ui) {
      g.ui.placing = g.ui.armed = g.ui.aiming = null;
    }
  }

  stop() {
    if (!this.on) return;
    const g = this.game;
    this.on = false;
    document.body.classList.remove('cinematic');
    g.camera.fov = this.fov;
    g.camera.near = this.savedNear;
    g.camera.far = this.savedFar;
    g.world.gloryCamera = null;
    this.glory.stop();
    g.camera.up.set(0, 0, 1);
    g.camera.updateProjectionMatrix();
    this.subject = null;
  }

  visible(unit) {
    return unit?.holder && !unit.dead && !unit.inside && unit.seen !== false && !unit.scriptHidden && !unit.netHidden && !unit.mine;
  }

  newShot() {
    const selection = pickCinematicSubject(this.game, this.subject, !this.lastSubject);
    if (!selection) return null;
    const unit = selection.unit;
    this.lastSubject = this.subject = unit;
    if (unit.type.str('Glory_Cinematics')) this.glory.begin(unit.type, unit.holder, false);
    const shot = cinematicShot(this.game, unit, selection.hardpoint);
    shot.start = this.game.world.time;
    return shot;
  }

  frame() {
    const game = this.game;
    const camera = game.camera;
    if (this.glory.paint(camera)) {
      this.shot = null;
      game.view.x = this.glory.aim.x;
      game.view.y = this.glory.aim.y;
      return;
    }
    const now = game.world.time;
    let shot = this.shot;
    if (!shot || now - shot.start + 1e-8 >= shot.duration || !this.visible(shot.unit))
      shot = this.shot = this.newShot();
    if (!shot) return;
    const time = now - shot.start;
    shot.camera(time, _pos);
    shot.look(time, _look);
    let floor = -Infinity;
    for (let x = -15; x <= 15; x += 15)
      for (let y = -15; y <= 15; y += 15)
        floor = Math.max(floor, heightAt(game.terrain, _pos.x + x, _pos.y + y) + 15);
    _pos.z = Math.max(floor, _pos.z);
    applyCinematicLens(camera, game.tacticalCameraData || undefined, game.cam?.horizontalFov || 55);
    camera.position.copy(_pos);
    camera.up.set(0, 0, 1);
    camera.lookAt(_look);
    if (shot.screenShake) shakeCamera(camera, _look, time / shot.duration, shot.duration * 0.3, 20, 20);
    camera.position.z = Math.max(floor, camera.position.z);
    game.view.x = _look.x;
    game.view.y = _look.y;
  }
}
