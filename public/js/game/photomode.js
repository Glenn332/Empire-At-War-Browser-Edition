// Photo mode: a free camera over any battle, in space or on land, whatever game mode or mod it runs. The battle stands
// still or goes on, and what the camera sees is saved as a picture of any size.
//
// The battle's own camera, controls and view are left as they are: the photo camera is put on for the drawing of a
// frame only (place and restore, called where the battles draw), and while photo mode is on this page's keys and
// mouse go to it before anything else hears of them.
import * as THREE from 'three';
import trap from '../pointertrap.js';
import { inputState, setInputMethod } from '../inputmethod.js';
import { ownText } from '../ownlabels.js';
import { pressed } from './keybinds.js';
import { heightAt } from './terrain.js';
import { PhotoCamera, LENS } from './photocamera.js';
import { ballOf, focusAlong, groundInView } from './photofocus.js';
import { PhotoPanel } from './photopanel.js';
import { PhotoPicture, longestSide, pngOf } from './photopicture.js';
import { GROUPS, PhotoSettings, SIZES } from './photosettings.js';
import { setPhotoMode } from './photoslot.js';

const SPEED = { land: 130, space: 900 }; // a second, at the flying speed of 100%
const FASTER = 4,
  SLOWER = 0.25;
const LOWEST = 2.5; // over the ground
const HIGHEST = { land: 6000, space: 12000 };
const OUTSIDE = { land: 1500, space: 6000 }; // how far over the edge of the map
// In a multiplayer battle fought on foot or in a craft the camera stays about where the player could look anyway.
const LEASH = { land: 260, space: 2600 };
const LENS_OPENING = 0.07; // of what the picture shows at the focus distance, at full blur
const FIRST_BLUR = 35;
const TAP_REACH = 8; // pixels a finger or the mouse may move and still tap
const WHEEL_ZOOM = 1.08;
const PAD_REPEAT = { first: 0.35, next: 0.06 };
const RADIANS = Math.PI / 180;

const ROWS = Object.fromEntries(GROUPS.flatMap(group => group.rows).map(row => [row.id, row]));
const MOVES = {
  KeyW: ['ahead', 1], ArrowUp: ['ahead', 1],
  KeyS: ['ahead', -1], ArrowDown: ['ahead', -1],
  KeyD: ['side', 1], ArrowRight: ['side', 1],
  KeyA: ['side', -1], ArrowLeft: ['side', -1],
  KeyE: ['rise', 1], KeyQ: ['rise', -1],
  KeyC: ['roll', 1], KeyZ: ['roll', -1]
};
const FASTER_KEYS = ['ShiftLeft', 'ShiftRight'],
  SLOWER_KEYS = ['AltLeft', 'AltRight'];
const BUTTON = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const stillPush = () => ({ ahead: 0, side: 0, rise: 0, yaw: 0, pitch: 0, roll: 0 });
const _ray = new THREE.Vector3();

const isTyping = event => !!event.target?.closest?.('textarea, select, [contenteditable=""], [contenteditable=true], input:not([type=range]):not([type=checkbox])');

// The page that draws the battle on the screen: the space battle of a Planetary game or an Orbital Battlefront runs
// in a frame of its own.
function shownPage(game) {
  if (game.orbitalRTS?.inSpace) return game.orbitalRTS.frame?.contentWindow;
  if (game.shooter?.link?.spaceShown) return game.shooter.link.frameEl?.contentWindow;
  return window;
}

function pagesAbove() {
  const pages = [];
  for (let page = window; page !== page.parent; page = page.parent)
    try {
      pages.push(page.parent.document.body);
    } catch {
      break;
    }
  return pages;
}

class PhotoMode {
  constructor() {
    this.isOn = false;
    this.keys = new Set();
    this.padPush = stillPush();
    this.pointers = new Map();
  }

  // ---- in and out ----

  canOpen(game) {
    return !!(
      game?.setup &&
      (game.begun || (game.begun === undefined && !game.terrain)) && // (past its loading screen)
      !game.setup.attract &&
      !game.setup.benchmark &&
      !game.galaxy &&
      !game.over &&
      !game.warming &&
      !game.menus?.open &&
      !game.controlsLocked &&
      !game.tacticalCinematics?.on &&
      !game.tacticalMovies?.pausesMode &&
      !globalThis.orbitalHidden &&
      this.viewOf(game).camera &&
      !document.querySelector('#loading:not(.hidden), #splash:not(.hidden)')
    );
  }

  // What the space and the land battle call the same things.
  viewOf(game) {
    if (game.terrain) return { kind: 'land', camera: game.camera, renderer: game.gpuOn ? game.gpu : game.renderer, width: innerWidth, height: innerHeight };
    const { renderer } = game;
    return { kind: 'space', camera: renderer?.camera, renderer: renderer?.renderer, width: renderer?.width, height: renderer?.height };
  }

  toggle() {
    if (this.isOn) return this.leave(), true;
    const game = window.game,
      page = game && shownPage(game);
    if (page && page !== window) return !!page.photoMode?.toggle();
    if (!this.canOpen(game)) return false;
    this.enter(game);
    return true;
  }

  enter(game) {
    this.game = game;
    this.isShared = !!(game.lock || game.setup.net || game.netRole || game.shooterNet);
    this.before = { isPaused: !!game.paused, speed: game.speed, isHidden: document.body.classList.contains('hud-hidden'), focused: document.activeElement };
    if (game.cine?.on) game.cine.stop();
    this.takeOverControls(game);
    const view = this.viewOf(game);
    this.kind = view.kind;
    this.settings = new PhotoSettings();
    this.settings.values.speed = Math.round((game.speed || 1) * 100);
    this.camera = new PhotoCamera();
    this.camera.start(view.camera);
    this.settings.values.fov = this.camera.fov;
    this.settings.values.roll = this.camera.roll / RADIANS;
    this.target = null;
    this.picture = new PhotoPicture(this.settings.look);
    this.picture.load(view.renderer).catch(error => console.warn('photo mode:', error));
    this.isClean = false;
    this.steppedAt = performance.now();
    this.isOn = true;
    this.focusAt(0, 0, false);
    for (const body of [document.body, ...pagesAbove()]) body.classList.add('photo-mode');
    document.body.classList.add('hud-hidden');
    this.panel = new PhotoPanel(this);
    if (!this.isShared && !game.paused) game.togglePause();
    window.focus();
  }

  leave() {
    if (!this.isOn) return;
    const { game, before } = this;
    this.isOn = false;
    this.restore();
    this.picture.dispose();
    this.panel.close();
    for (const body of [document.body, ...pagesAbove()]) body.classList.remove('photo-mode', 'photo-clean');
    if (!before.isHidden) document.body.classList.remove('hud-hidden');
    if (!this.isShared && !game.over) {
      if (!!game.paused !== before.isPaused) game.togglePause();
      if (game.speed !== before.speed) game.setSpeed(before.speed);
    }
    this.giveControlsBack(game);
    this.game = this.picture = this.panel = this.target = null;
    this.keys.clear();
    this.pointers.clear();
    this.padPush = stillPush();
    if (window !== window.parent && document.activeElement === document.body) before.focused?.focus?.();
  }

  takeOverControls(game) {
    const { shooter, spaceShooter, ui } = game;
    game.keys?.clear?.();
    ui?.keys?.clear?.();
    // the edge of the screen does not push the battle's own view while the mouse is here
    if (ui?.mouse) ui.mouse.moved = false;
    if (shooter) {
      shooter.keys?.clear?.();
      shooter.fire = shooter.zoom = false;
      // seen from outside the player has a body, whichever view they play in
      this.wasThird = shooter.third;
      shooter.third = true;
      shooter.escAt = performance.now(); // letting go of the mouse is no call for the game menu
    }
    if (spaceShooter) {
      spaceShooter.keys?.clear?.();
      if (spaceShooter.mouse) spaceShooter.mouse.l = spaceShooter.mouse.r = spaceShooter.mouse.m = false;
      spaceShooter.unlockPointer?.();
    }
    if (document.pointerLockElement && !trap.locked) document.exitPointerLock();
  }

  giveControlsBack(game) {
    const { shooter, spaceShooter } = game;
    if (shooter) {
      shooter.third = this.wasThird;
      if (shooter.state === 'alive' && !game.over && !game.menus?.open) shooter.lock?.();
    }
    if (spaceShooter?.flying && !game.over && !game.menus?.open) spaceShooter.lockPointer?.();
  }

  // ---- drawing a frame ----

  // Puts the photo camera on the battle's camera.
  place(camera) {
    if (window.game !== this.game || !this.canOpen(this.game)) return this.leave();
    const now = performance.now(),
      seconds = Math.min(0.1, (now - this.steppedAt) / 1000);
    this.steppedAt = now;
    if (this.leashed) this.leash = camera.position.clone();
    this.fly(seconds);
    this.hideCockpit();
    this.kept = {
      camera,
      position: camera.position.clone(),
      quaternion: camera.quaternion.clone(),
      fov: camera.fov,
      aspect: camera.aspect,
      near: camera.near,
      far: camera.far,
      view: camera.view && { ...camera.view }
    };
    this.camera.putOn(camera);
    this.setLens(camera);
    camera.updateMatrixWorld();
    this.panel.frame(now);
  }

  get leashed() {
    return this.isShared && !!(this.game.shooter || this.game.spaceShooter);
  }

  fly(seconds) {
    const { camera, game, kind } = this,
      { values } = this.settings,
      push = this.push();
    this.keepWithTarget();
    if (push.roll) this.shows('roll');
    camera.fly(push, seconds, (SPEED[kind] * values.pace * push.haste) / 100, values.glide / 100);
    values.roll = camera.roll / RADIANS;
    this.keepInside(game);
    if (this.target) values.focus = this.distanceTo(ballOf(this.target.unit));
  }

  push() {
    const push = { ...this.padPush, haste: this.padPush.haste || 1 };
    for (const code of this.keys) if (MOVES[code]) push[MOVES[code][0]] += MOVES[code][1];
    if (FASTER_KEYS.some(code => this.keys.has(code))) push.haste *= FASTER;
    if (SLOWER_KEYS.some(code => this.keys.has(code))) push.haste *= SLOWER;
    return push;
  }

  // The camera goes along with the unit it follows.
  keepWithTarget() {
    const { target } = this;
    if (!target) return;
    if (target.unit.dead) {
      this.target = null;
      return;
    }
    const ball = ballOf(target.unit),
      { last } = target;
    if (this.settings.values.follow) this.camera.position.add(_ray.set(ball.x - last.x, ball.y - last.y, ball.z - last.z));
    target.last = ball;
  }

  distanceTo({ x, y, z }) {
    return Math.max(1, _ray.set(x, y, z).sub(this.camera.position).dot(this.camera.forward));
  }

  keepInside(game) {
    const { position } = this.camera,
      { kind } = this,
      edge = OUTSIDE[kind];
    let least, most;
    if (kind === 'land') {
      const side = (game.terrain.size - 1) * 20;
      least = { x: 0, y: 0 };
      most = { x: side, y: side };
    } else ({ min: least, max: most } = game.world);
    position.x = clamp(position.x, least.x - edge, most.x + edge);
    position.y = clamp(position.y, least.y - edge, most.y + edge);
    position.z = clamp(position.z, kind === 'land' ? heightAt(game.terrain, position.x, position.y) + LOWEST : -HIGHEST.space, HIGHEST[kind]);
    if (!this.leash) return;
    const reach = LEASH[kind],
      away = _ray.copy(position).sub(this.leash);
    if (away.lengthSq() > reach * reach) position.copy(this.leash).add(away.setLength(reach));
  }

  hideCockpit() {
    const cockpit = this.game.spaceShooter?.cockpit;
    if (!cockpit?.group && !cockpit?.craft) return;
    this.cockpit = { cockpit, isShown: !!cockpit.group?.visible, isInside: !!cockpit.craft?.flownInside };
    if (cockpit.group) cockpit.group.visible = false;
    if (cockpit.craft) cockpit.craft.flownInside = false;
  }

  // The part of the screen the picture takes.
  get frame() {
    const { width, height } = this.viewOf(this.game),
      screen = width / height,
      shape = this.settings.entry('shape').aspect || screen;
    return shape >= screen ? { width: 1, height: screen / shape } : { width: shape / screen, height: 1 };
  }

  // The lens shows the picture's frame at the field of view set, and the rest of the screen around it.
  setLens(camera) {
    const { values } = this.settings,
      view = this.viewOf(this.game);
    const { order } = this.picture,
      tangent = Math.tan((values.fov * RADIANS) / 2);
    this.tangent = order ? tangent : tangent / this.frame.height;
    camera.fov = (2 * Math.atan(this.tangent)) / RADIANS;
    const { width, height } = this.picture.sizeFor(view.renderer, view.width, view.height);
    this.aspect = camera.aspect = width / height;
    this.picture.look = this.settings.look;
    this.picture.settle(this.stillness(), values.blur > 0);
    this.shiftLens(camera, width, height);
    camera.updateProjectionMatrix();
  }

  // The eye moves about the lens and by parts of a pixel from frame to frame, with everything at the focus distance
  // staying where it is in the picture.
  shiftLens(camera, width, height) {
    const { shift } = this.picture;
    if (!shift) return camera.clearViewOffset();
    const { blur, focus } = this.settings.values,
      opening = (blur / 100) * LENS_OPENING * focus * this.tangent,
      x = shift.lensX * opening,
      y = shift.lensY * opening,
      { right, up } = this.camera;
    camera.position.addScaledVector(right, x).addScaledVector(up, y);
    const perPixel = height / (2 * focus * this.tangent);
    camera.setViewOffset(width, height, shift.pixelX - x * perPixel, shift.pixelY + y * perPixel, width, height);
  }

  // Everything the picture depends on, or null while something moves.
  stillness() {
    const { camera, game, settings } = this,
      { values } = settings;
    if (!game.paused || camera.velocity.lengthSq() || Math.abs(camera.owed.yaw) + Math.abs(camera.owed.pitch) > 1e-4) return null;
    const { x, y, z } = camera.position,
      { order } = this.picture;
    return [x, y, z, camera.yaw, camera.pitch, camera.roll, values.fov, values.blur, values.blur && values.focus, values.shape, order?.width, order?.height].join();
  }

  // The effects the battle draws its frame through: its own ones, or some without any effect. Null as long as the
  // picture's programs are still on their way.
  effectsFor(post, renderer, width, height) {
    return this.picture.aim(post, renderer, width, height);
  }

  // The frame is drawn: develops it for the screen or the picture being taken.
  finish() {
    this.picture.finish(this.frame, this.game.paused ? 0.5 : Math.random());
  }

  // The battle has its own camera again.
  restore() {
    const { kept, cockpit } = this;
    if (cockpit) {
      if (cockpit.cockpit.group) cockpit.cockpit.group.visible = cockpit.isShown;
      if (cockpit.cockpit.craft) cockpit.cockpit.craft.flownInside = cockpit.isInside;
      this.cockpit = null;
    }
    if (!kept) return;
    this.kept = null;
    const { camera } = kept;
    camera.position.copy(kept.position);
    camera.quaternion.copy(kept.quaternion);
    for (const name of ['fov', 'aspect', 'near', 'far', 'view']) camera[name] = kept[name];
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.picture?.read();
  }

  // The ground the camera looks at, for the shadows of the battle.
  shadowView() {
    return groundInView(this.game.terrain || null, this.camera.position, this.camera.forward);
  }

  // ---- what the player does ----

  change(id, value) {
    const row = ROWS[id],
      { settings, camera, game } = this;
    settings.set(row, value);
    if (id === 'fov') camera.fov = settings.values.fov;
    if (id === 'roll') camera.roll = settings.values.roll * RADIANS;
    if (id === 'focus') this.target = null;
    if (id === 'speed' && !this.isShared) game.setSpeed(settings.values.speed / 100);
    if (id === 'follow' && value && !this.target) this.focusAt(0, 0);
    this.panel.refresh();
  }

  step(row, direction) {
    this.change(row.id, this.settings.step(row, direction));
  }

  shows(id) {
    this.panel.refresh(id);
  }

  reset() {
    this.settings.reset();
    this.camera.roll = 0;
    this.panel.refresh();
  }

  // x, y: a point of the screen from -1 to 1.
  focusAt(x, y, isAsked = true) {
    const { camera, game, settings } = this,
      tangent = this.tangent || Math.tan((camera.fov * RADIANS) / 2),
      view = this.viewOf(game);
    camera.rayThrough(x, y, tangent, this.aspect || view.width / view.height, _ray);
    const found = focusAlong(game.world.units, game.terrain || null, camera.position, _ray);
    if (!found) return;
    this.target = found.unit && { unit: found.unit, last: ballOf(found.unit) };
    settings.values.focus = clamp(found.distance * _ray.dot(camera.forward), ...ROWS.focus.range.slice(0, 2));
    if (!isAsked) return;
    if (!settings.values.blur) settings.values.blur = FIRST_BLUR;
    this.panel.mark(x, y);
    this.panel.refresh();
  }

  togglePause() {
    const { game } = this;
    if (this.isTaking) return;
    if (this.isShared && !game.lock) return this.panel.say(ownText('A multiplayer battle goes on while you take pictures.'));
    game.togglePause();
    this.panel.refresh();
  }

  toggleClean() {
    this.isClean = !this.isClean;
    document.body.classList.toggle('photo-clean', this.isClean);
  }

  pictureSize(size) {
    const view = this.viewOf(this.game),
      ratio = view.renderer.getPixelRatio(),
      width = view.width * ratio * this.frame.width,
      height = view.height * ratio * this.frame.height,
      longest = Math.min(size.longest || Math.max(width, height), longestSide(view.renderer)),
      scale = longest / Math.max(width, height);
    return { width: Math.round((width * scale) / 2) * 2, height: Math.round((height * scale) / 2) * 2 };
  }

  // Takes the picture; where the graphics card has no room for one that size, the next smaller one.
  async savePicture() {
    const { game, picture, panel } = this;
    if (this.isTaking) return;
    if (!picture.effects) return panel.say(ownText('One moment, photo mode is still getting ready.'));
    this.isTaking = true;
    const wasRunning = !this.isShared && !game.paused;
    if (wasRunning) game.togglePause();
    try {
      const taken = await this.takeLargest(picture);
      if (this.isOn) panel.flash();
      const name = await this.saveFile(taken);
      if (this.isOn) panel.say(ownText('Saved: {name} ({width} × {height})', { name, width: taken.width, height: taken.height }));
    } catch (error) {
      console.warn('photo mode:', error);
      if (this.isOn && this.picture === picture) panel.say(ownText('The picture could not be taken.'));
    } finally {
      this.isTaking = false;
      if (wasRunning && this.isOn && this.game === game && game.paused) game.togglePause();
      if (this.isOn) this.panel.refresh();
    }
  }

  async takeLargest(picture) {
    const wanted = this.settings.entry('size'),
      smaller = SIZES.filter(size => size.longest && size.longest < wanted.longest).reverse();
    for (const size of [wanted, ...smaller])
      try {
        const { width, height } = this.pictureSize(size);
        return await picture.take(width, height, !!this.game.paused);
      } catch (error) {
        console.warn(`photo mode: no ${size.id} picture:`, error);
        if (!this.isOn || this.picture !== picture) throw error;
      }
    throw new Error('no size worked');
  }

  async saveFile(taken) {
    const blob = await pngOf(taken),
      now = new Date(),
      two = value => String(value).padStart(2, '0'),
      day = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join('-'),
      time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join('.'),
      name = `Empire at War ${day} ${time}.png`,
      link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.className = 'photo-ui';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    return name;
  }

  // ---- keys, mouse and fingers ----

  keyDown(event) {
    if (!this.isOn) {
      if (event.repeat || isTyping(event) || !pressed(event, 'PHOTO_MODE') || !this.toggle()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.code === 'F11') return;
    event.stopImmediatePropagation();
    if (event.isTrusted) setInputMethod('keyboard');
    if (this.command(event)) event.preventDefault();
  }

  command(event) {
    const once = action => (event.repeat || action.call(this), true);
    if (event.code === 'Escape' || pressed(event, 'PHOTO_MODE')) return once(this.leave);
    if (pressed(event, 'TOGGLE_HUD')) return once(this.toggleClean);
    if (pressed(event, 'PAUSE')) return once(this.togglePause);
    if (event.ctrlKey || event.metaKey) return false;
    if (event.code === 'Enter' || event.code === 'NumpadEnter') return once(this.savePicture);
    if (!MOVES[event.code] && !FASTER_KEYS.includes(event.code) && !SLOWER_KEYS.includes(event.code)) return event.code === 'Space' || event.code === 'Tab';
    this.keys.add(event.code);
    return true;
  }

  keyUp(event) {
    this.keys.delete(event.code);
    if (this.isOn) {
      event.stopImmediatePropagation();
      if (SLOWER_KEYS.includes(event.code)) event.preventDefault();
    }
  }

  // Mouse events are only kept from the battle: pointer events say the same, for the mouse and for fingers.
  mouse(event) {
    if (!this.isOn || (event.isTrusted && trap.locked) || event.target?.closest?.('.vpad')) return;
    const isOverPanel = !!event.target?.closest?.('.photo-ui');
    if (event.type === 'click' && isOverPanel) return;
    event.stopImmediatePropagation();
    if (event.type === 'contextmenu') event.preventDefault();
    if (event.type !== 'wheel' || isOverPanel) return;
    event.preventDefault();
    if (event.deltaY) this.change('fov', this.settings.values.fov * WHEEL_ZOOM ** Math.sign(event.deltaY));
  }

  pointer(event) {
    if (!this.isOn || (event.isTrusted && trap.locked)) return;
    const isTouch = event.pointerType === 'touch';
    if (event.type === 'pointerdown') {
      if (event.target?.closest?.('.photo-ui, .vpad')) return;
      if (isTouch) setInputMethod('touch');
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, far: 0, button: event.button });
    }
    const held = this.pointers.get(event.pointerId);
    if (!held) return;
    // (the page makes mouse events of touches on the battle otherwise)
    if (isTouch) event.stopImmediatePropagation();
    if (event.type === 'pointermove') this.drag(event, held);
    else if (event.type !== 'pointerdown') {
      this.pointers.delete(event.pointerId);
      if (event.type === 'pointerup' && held.far < TAP_REACH) this.tap(event, held, isTouch);
    }
  }

  drag(event, held) {
    const x = event.clientX - held.x,
      y = event.clientY - held.y,
      spread = this.spread();
    held.x = event.clientX;
    held.y = event.clientY;
    held.far += Math.hypot(x, y);
    if (this.pointers.size > 1) {
      const wider = this.spread() / spread;
      if (wider > 0 && Number.isFinite(wider)) this.change('fov', this.settings.values.fov / wider);
      return;
    }
    if (held.button === 2) return;
    const perPixel = (this.settings.values.fov * RADIANS) / innerHeight;
    this.camera.look(-x * perPixel, -y * perPixel);
  }

  // How far two fingers are apart.
  spread() {
    const [first, second] = this.pointers.values();
    return second ? Math.hypot(first.x - second.x, first.y - second.y) : 0;
  }

  tap(event, held, isTouch) {
    if (isTouch && this.isClean) return this.toggleClean();
    if (isTouch || held.button === 2) this.focusAt((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2);
  }

  letGo() {
    this.keys.clear();
    this.pointers.clear();
  }

  // ---- the controller, read by padinput.js ----

  // axes: both sticks. pull: how far a trigger is pulled. isDown: whether a button went down in this frame.
  pad(axes, held, pull, isDown, seconds) {
    const push = this.padPush;
    push.side = axes[0];
    push.ahead = -axes[1];
    push.yaw = axes[2];
    push.pitch = -axes[3];
    push.rise = pull(BUTTON.RT) - pull(BUTTON.LT);
    push.roll = (held[BUTTON.RB] ? 1 : 0) - (held[BUTTON.LB] ? 1 : 0);
    push.haste = held[BUTTON.L3] ? FASTER : 1;
    if (isDown(BUTTON.B)) return this.leave();
    if (isDown(BUTTON.A)) this.savePicture();
    if (isDown(BUTTON.X)) this.togglePause();
    if (isDown(BUTTON.Y)) this.toggleClean();
    if (isDown(BUTTON.R3)) this.focusAt(0, 0);
    if (!this.isClean) this.padRows(held, seconds);
  }

  padRows(held, seconds) {
    const direction = [BUTTON.UP, BUTTON.DOWN, BUTTON.LEFT, BUTTON.RIGHT].find(button => held[button]);
    if (direction !== this.padDirection) this.padWait = 0;
    const isFirst = direction !== this.padDirection;
    this.padDirection = direction;
    if (direction === undefined || (this.padWait -= seconds) > 0) return;
    this.padWait = isFirst ? PAD_REPEAT.first : PAD_REPEAT.next;
    if (direction === BUTTON.UP || direction === BUTTON.DOWN) this.panel.choose(direction === BUTTON.UP ? -1 : 1);
    else {
      const row = this.panel.chosen;
      if (row.range || isFirst) this.step(row, direction === BUTTON.LEFT ? -1 : 1);
    }
  }

  get usesController() {
    return inputState.method === 'pad' || inputState.method === 'touch';
  }
}

export const photoMode = new PhotoMode();
setPhotoMode(photoMode);

if (typeof window !== 'undefined' && window.addEventListener) {
  window.photoMode = photoMode;
  const options = { capture: true, passive: false };
  addEventListener('keydown', event => photoMode.keyDown(event), options);
  addEventListener('keyup', event => photoMode.keyUp(event), options);
  for (const type of ['mousedown', 'mouseup', 'mousemove', 'wheel', 'click', 'dblclick', 'contextmenu']) addEventListener(type, event => photoMode.mouse(event), options);
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) addEventListener(type, event => photoMode.pointer(event), options);
  addEventListener('blur', () => photoMode.letGo());
}
