import assert from 'node:assert/strict';
import { Audio } from '../public/js/audio.js';
import { OrbitMaps } from '../public/js/game/orbitmaps.js';
import { OrbitLink } from '../public/js/game/orbitlink.js';
import { Shooter } from '../public/js/game/shooter.js';
import { SpaceShooter } from '../public/js/game/spaceshooter.js';

const listeners = new Map();
let requests = 0;
const canvas = {
  requestPointerLock() {
    requests++;
    document.pointerLockElement = this;
    listeners.get('pointerlockchange')();
  }
};
globalThis.document = canvas.ownerDocument = {
  addEventListener: (type, handler) => listeners.set(type, handler),
  exitPointerLock() {
    this.pointerLockElement = null;
    listeners.get('pointerlockchange')();
  },
  body: { classList: { remove() {} } }
};
globalThis.window = { focus() {} };
const game = {
  renderer: { domElement: canvas },
  life: new AbortController(),
  listen: (type, handler) => listeners.set(type, handler)
};
const land = Object.assign(Object.create(Shooter.prototype), {
  game, state: 'deploy', panel: { style: {} }, hud: { style: {} }, keys: new Set()
});
const element = { classList: { add() {}, remove() {}, toggle() {} } };
const space = Object.assign(Object.create(SpaceShooter.prototype), {
  state: 'fly', me: {}, game: {}, resume: element, deploy: element, card: element,
  mouse: { dx: 0, dy: 0 }, pad: {}, flightStick: {}, freeHome() {}, release() { this.me = null; },
  r: { rig: { dist: 0 }, camera: { updateProjectionMatrix() {} } }, setNear() {}, refreshList() {}
});
const link = Object.assign(Object.create(OrbitLink.prototype), {
  game, shooter: land, space: { spaceShooter: space }, maps: { close() {} },
  frameEl: { ...element, focus() {}, blur() {}, contentWindow: { focus() {} } }
});
land.link = space.orbitLink = link;
land.input();
game.audio = new Audio();
game.audio.setMasterVolume(0.6);
link.space.audio = new Audio();
link.space.audio.setMasterVolume(0.35);
let resumes = 0;
window.AudioContext = class {
  state = 'suspended';
  createGain() { return { gain: {}, connect() {} }; }
  resume() { resumes++; this.state = 'running'; }
};
link.muteSpace(true);
assert.equal(link.space.audio.masterVolume, 0);
link.goSpace();
assert.equal(resumes, 1, 'entering space from land starts sound before any input in the space frame');
assert.equal(link.space.audio.master.gain.value, 0.35);
assert.equal(game.audio.masterVolume, 0);
space.lockPointer();
assert.equal(space.locks, true);
listeners.get('mousemove')({ movementX: 9, movementY: -1, stopImmediatePropagation() {} });
assert.equal(space.mouse.dx, 9);
land.state = 'alive';
land.lock();
space.me.leftSpace = true;
space.leave();
link.goSurface();
assert.equal(link.space.audio.master.gain.value, 0);
assert.equal(game.audio.masterVolume, 0.6);
link.space.audio.ctx.state = 'suspended';
assert.equal(document.pointerLockElement, canvas);
assert.equal(land.spaceMouse, null);
assert.equal(space.locks, false);
land.state = 'deploy';
link.goSpace(true);
assert.equal(resumes, 2);
assert.equal(link.space.audio.master.gain.value, 0.35);
space.me = {};
space.state = 'fly';
space.lockPointer();
assert.equal(space.locks, true);
assert.equal(requests, 1);
space.leave();
assert.equal(document.pointerLockElement, null);
assert.equal(space.locks, false);
// The deployment selector is shared across the two views. A resolved orbit skips it.
const maps = link.maps = Object.assign(Object.create(OrbitMaps.prototype), {
  link, deployCv: {}, surfaceButton: {}, spaceButton: {}, surfaceHint: {}, spaceHint: {},
  back: { style: {} }, close() {}
});
land.panel.classList = element.classList;
land.sub = {};
land.world = { time: 12 };
land.readyAt = 13;
land.spaceOffered = () => !link.failed;
land.refreshDeploy = () => maps.updateDeployment(true);
link.returnToMaps();
assert.equal(maps.choosing, true);
maps.chooseBattle(true);
assert.equal(link.inSpace, false);
maps.chooseBattle(false);
assert.equal(maps.choosing, false);
assert.equal(maps.back.style.display, '');
land.openDeploy();
land.world.time = 14;
land.state = 'dead';
maps.chooseBattle(true);
assert.equal(link.inSpace, true);
assert.equal(land.state, 'deploy');
link.returnToMaps();
assert.equal(maps.choosing, true);
link.failed = true;
land.refreshDeploy();
assert.equal(maps.choosing, false);
assert.equal(maps.back.style.display, 'none');
console.log('Planetary fighter keeps a single mouse capture through descent and climb, then releases on deployment');
