import assert from 'node:assert/strict';
import { LandGame } from '../public/js/game/landgame.js';
import { PlanetaryOverview } from '../public/js/game/planetaryoverview.js';
import { CameraRig } from '../public/js/game/render.js';
import { Lockstep, stateHash } from '../public/js/game/netgame.js';
import { execute } from '../public/js/game/commands.js';
import { OrbitalRTS } from '../public/js/game/orbitalrts.js';

// Yield between ticks without leaving browser message ports open in Node.
globalThis.MessageChannel = class {
  port1 = {};
  port2 = { postMessage: () => setImmediate(() => this.port1.onmessage()) };
};
const listeners = [];
function makePeer(me) {
  const session = {
    on(event, receive) {
      if (event === 'message') listeners[me] = receive;
    },
    send(peer, message) {
      listeners[peer](me, structuredClone(message));
    },
    broadcast(message) {
      this.send(1, message);
    }
  };
  const players = [0, 1].map(peer => ({ human: true, peer, team: peer }));
  const setup = { players, net: { me, session }, seed: 33, orbitalRTS: true, teamFactions: ['Empire', 'Rebel'] };
  const game = new LandGame(setup, {});
  game.world = {
    time: 0, credits: [], units: [], squads: [], shots: [],
    update(seconds) { this.time += seconds; }
  };
  game.loadWait = game.stepEnd = game.stepCommanders = () => {};
  game.begun = true;
  game.lock = new Lockstep(game, setup.net);
  const link = (game.orbitalRTS = new OrbitalRTS(game));
  link.inSpace = me === 1;
  link.lib = { execute, stateHash };
  link.world = {
    time: 0, units: [], projectiles: [], players: [{ id: 0 }, { id: 1 }],
    paths: { ready: () => true }
  };
  link.space = {
    world: link.world,
    settle() {},
    artHeld: () => false,
    commandResult() {},
    stepPlanetary() { link.world.time += 1 / 30; }
  };
  link.drops = { drops: [], step(seconds) { link.flightTime = (link.flightTime || 0) + seconds; } };
  return game;
}

const host = makePeer(0);
const guest = makePeer(1);
const peers = [host, guest];
try {
  await Promise.all(peers.map(game => game.lock.ready()));
  // The same screen point represents different coordinates on each front.
  const overview = Object.assign(Object.create(PlanetaryOverview.prototype), { link: host.orbitalRTS });
  const rect = { left: 80, top: 50, width: 400, height: 400 };
  const rig = new CameraRig();
  host.map = { playMin: [200, 300], playMax: [4200, 2300] };
  host.ui = { mouse: {} };
  host.orbitalRTS.space.ui = { mouse: {}, following: {} };
  host.orbitalRTS.space.renderer = { rig };
  Object.assign(host.orbitalRTS.world, { min: { x: -3000, y: -2000 }, max: { x: 3000, y: 2000 } });
  const guestView = { ...guest.view };
  overview.focus(false, rect, 180, 150);
  assert.deepEqual([host.view.x, host.view.y], [1200, 1800]);
  overview.focus(true, rect, 180, 150);
  assert.deepEqual([rig.x, rig.y, rig.dist], [-1500, 1000, 2100]);
  assert.equal(host.orbitalRTS.space.ui.following, null);
  assert.deepEqual(guest.view, guestView);
  host.command({ c: 'autofire', on: true });
  guest.command({ c: 'spaceOrder', order: { c: 'autofire', on: true } });
  const tick = async game => {
    game.owed = 1 / 30;
    await game.pump();
  };
  guest.orbitalRTS.world.paths.ready = () => false;
  await tick(guest);
  assert.equal(guest.lock.tick, 0);
  guest.orbitalRTS.world.paths.ready = () => true;
  for (let i = 0; i < 65; i++) {
    if (i === 17) host.orbitalRTS.inSpace = true;
    if (i === 32) guest.orbitalRTS.inSpace = false;
    host.orbitalRTS.sync();
    for (const game of peers) await tick(game);
  }
  for (const game of peers) {
    const link = game.orbitalRTS;
    assert.equal(game.lock.tick, 65);
    assert.equal(game.world.time, link.world.time);
    assert.equal(game.world.time, link.flightTime);
    assert.deepEqual([...game.world.autofireSides], [0]);
    assert.equal(link.world.players[1].autofire, true);
    assert.ok(!link.world.players[0].autofire);
  }
  assert.deepEqual(host.lock.log, guest.lock.log);
  assert.ok(host.lock.log.length >= 3);
  guest.orbitalRTS.world.players[1].credits = 100;
  assert.notEqual(host.hashState(), guest.hashState());
  for (const game of peers) {
    const link = game.orbitalRTS;
    link.fronts.space = { side: 0 };
    await tick(game);
    assert.ok(game.world.time > link.world.time);
  }
} finally {
  for (const game of peers) game.lock.close();
}
// A peer that finishes loading early must still wait for the other space map.
const early = makePeer(1);
const late = makePeer(0);
try {
  early.orbitalRTS.failed = true;
  const waiting = early.lock.ready();
  assert.equal(early.lock.started, false);
  await Promise.all([waiting, late.lock.ready()]);
  assert.ok(early.lock.spaceUnavailable && late.lock.spaceUnavailable);
} finally {
  early.lock.close();
  late.lock.close();
}
console.log('Planetary lockstep passed with two peers, independent views, orders, timing, combined hashes and load fallback');
