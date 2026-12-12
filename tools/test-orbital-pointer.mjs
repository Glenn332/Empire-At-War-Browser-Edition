import assert from 'node:assert/strict';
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
  mouse: { dx: 0, dy: 0 }, pad: {}, freeHome() {}, release() { this.me = null; },
  r: { rig: { dist: 0 }, camera: { updateProjectionMatrix() {} } }, setNear() {}, refreshList() {}
});
const link = Object.assign(Object.create(OrbitLink.prototype), {
  game, shooter: land, space: { spaceShooter: space }, maps: { close() {} },
  frameEl: { ...element, focus() {}, blur() {}, contentWindow: { focus() {} } }
});
land.link = space.orbitLink = link;
land.input();
link.goSpace();
space.lockPointer();
assert.equal(space.locks, true);
listeners.get('mousemove')({ movementX: 9, movementY: -1, stopImmediatePropagation() {} });
assert.equal(space.mouse.dx, 9);
land.state = 'alive';
land.lock();
space.me.leftSpace = true;
space.leave();
link.goSurface();
assert.equal(document.pointerLockElement, canvas);
assert.equal(land.spaceMouse, null);
assert.equal(space.locks, false);
land.state = 'deploy';
link.goSpace(true);
space.me = {};
space.state = 'fly';
space.lockPointer();
assert.equal(space.locks, true);
assert.equal(requests, 1);
space.leave();
assert.equal(document.pointerLockElement, null);
assert.equal(space.locks, false);
console.log('Planetary fighter keeps a single mouse capture through descent and climb, then releases on deployment');
