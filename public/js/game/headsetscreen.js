// A screen in front of a player in a VR headset, for what a mod draws over the whole window: its deploy screen and its
// scoreboard, which the right hand points at in place of the mouse, and the titles of its scenes.
import * as THREE from 'three';
import { headsetOption } from '../headsetsettings.js';
import { drawOverlay, GLASS, pane, releasePane } from './headsetglass.js';
import { USUAL_SCREEN } from './headsetoptions.js';

const IN_FRONT = 65;
const WHEEL_EVERY = 110; // milliseconds between steps while the stick is pushed
const WHEEL_FROM = 0.5;

const _back = new THREE.Matrix4(),
  _from = new THREE.Vector3(),
  _along = new THREE.Vector3();

export class HeadsetScreen {
  constructor(battle) {
    this.battle = battle;
    this.page = null; // the one that is shown and can be pointed at
    this.shown = null; // what the pane was made for
    this.pane = null;
    this.drawn = -1;
    this.wheelAt = 0;
  }

  get shooter() {
    return this.battle.game.spaceShooter;
  }

  begin(scene) {
    this.scene = scene;
  }

  end() {
    this.close();
    this.page = null;
  }

  close() {
    if (this.pane) releasePane(this.pane);
    this.pane = this.shown = null;
    this.drawn = -1;
  }

  // The page of a mod that is up now, or null.
  pageNow() {
    const { shooter } = this;
    if (shooter?.scoreScreen?.isUp) return shooter.scoreScreen;
    return shooter?.deployScreen?.isShown && !shooter.scenes.isOn ? shooter.deployScreen : null;
  }

  // Whether a scene has titles of a mod that nothing else shows. post: where the player is.
  hasTitles(post) {
    const { shooter } = this;
    return !post && !!shooter?.flightHud?.drawsScenes && shooter.scenes.hasScreen;
  }

  // Before the seat of the player is known: whether a page takes the hands and sticks.
  look() {
    this.page = this.pageNow();
    return !!this.page;
  }

  // In front of the seat, once it is known.
  place(seat, post, camera) {
    const { page } = this,
      shown = page || (this.hasTitles(post) ? 'titles' : null);
    if (!shown) return this.close();
    if (page) this.showPage(page);
    else this.showTitles(camera);
    if (!this.pane) return;
    const { mesh, canvas } = this.pane,
      { width, distance } = this.shooter.headsetOptions?.screen || USUAL_SCREEN,
      across = width * seat.scale * (headsetOption('panels') / 100);
    mesh.visible = true;
    mesh.position.set(0, 0, -distance * seat.scale).applyQuaternion(seat.turn).add(seat.origin);
    mesh.quaternion.copy(seat.turn);
    mesh.scale.set(across, (across * canvas.height) / canvas.width, 1);
    mesh.updateMatrixWorld();
  }

  open(shown, width, height, pixels) {
    if (this.shown === shown && this.pane.size === `${width} ${height}`) return;
    this.close();
    this.shown = shown;
    this.pane = Object.assign(pane(IN_FRONT, width, height, pixels), { size: `${width} ${height}` });
    this.scene.add(this.pane.mesh);
  }

  // The picture is copied, so the page keeps its own canvas in the window.
  showPage(page) {
    const { canvas } = page;
    page.drawForHeadset?.();
    this.open(page, canvas.width, canvas.height);
    if (this.drawn === page.drawings) return;
    this.drawn = page.drawings;
    const context = this.pane.canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(canvas, 0, 0);
    this.pane.texture.needsUpdate = true;
  }

  showTitles(camera) {
    this.open('titles', GLASS.width, GLASS.height, GLASS.pixels);
    drawOverlay(this.battle.view, this.shooter, this.pane.canvas.getContext('2d'), camera);
    this.pane.texture.needsUpdate = true;
  }

  // ---- the right hand ----

  // Where a line meets the screen: how far along it that is, or null beside it. The page gets the place as its pointer.
  point({ start, direction }) {
    const { page } = this;
    if (!page || !this.pane) return null;
    _back.copy(this.pane.mesh.matrixWorld).invert();
    _from.copy(start).applyMatrix4(_back);
    _along.copy(start).add(direction).applyMatrix4(_back).sub(_from);
    const reach = _along.z < 0 && _from.z > 0 ? -_from.z / _along.z : Infinity,
      x = _from.x + _along.x * reach + 0.5,
      y = 0.5 - _from.y - _along.y * reach,
      isOn = reach < Infinity && x >= 0 && x <= 1 && y >= 0 && y <= 1;
    page.pointAt(isOn ? x : -1, isOn ? y : -1);
    return isOn ? reach : null;
  }

  // Whether there was something to press.
  press() {
    const { page } = this;
    if (!page?.pointer.area) return false;
    page.told('On_Press', page.pointer.area);
    return true;
  }

  // push: of a stick, down is above 0.
  wheel(push, now = performance.now()) {
    if (!this.page || Math.abs(push) < WHEEL_FROM || now < this.wheelAt) return;
    this.wheelAt = now + WHEEL_EVERY;
    this.page.told('On_Wheel', Math.sign(push));
  }
}
