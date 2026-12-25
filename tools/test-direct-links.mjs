// The dedicated server's direct links (server/directlinks.mjs) under the game's own connection (public/js/net.js): a
// host and its players in one process, with the lobby between them played by this test.
import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { openDirectLinks } from '../server/directlinks.mjs';

globalThis.addEventListener ||= () => {};
globalThis.removeEventListener ||= () => {};
globalThis.location = new URL('https://game.test/play.html');
globalThis.localStorage = { getItem: () => null, setItem() {} };

// The lobby's part of one room: it numbers whoever comes in and carries their messages.
const members = new Map(),
  relayed = [];
globalThis.WebSocket = class {
  readyState = 0;
  constructor(address) {
    this.id = new URL(address).searchParams.get('role') === 'host' ? 0 : members.size;
    members.set(this.id, this);
    setTimeout(() => {
      this.readyState = 1;
      this.onopen();
      this.hear({ t: 'welcome', id: this.id });
      if (this.id) members.get(0).hear({ t: 'join', id: this.id, name: 'Player' });
    });
  }
  hear(message) {
    setTimeout(() => this.onmessage({ data: JSON.stringify(message) }));
  }
  send(text) {
    const message = JSON.parse(text);
    if (message.t !== 'to') return;
    if (message.d.m) relayed.push(message.d.m);
    for (const to of [message.to].flat()) members.get(to)?.hear({ t: 'from', from: this.id, d: message.d });
  }
  close() {}
};
const { NetSession } = await import('../public/js/net.js');

const LONGEST = 20000,
  LONG_TEXT = 'long '.repeat(20000);
let waitingFor = '';
setTimeout(() => {
  console.error('Took too long waiting for: ' + waitingFor);
  process.exit(1);
}, LONGEST).unref();
async function until(what, isTrue) {
  waitingFor = what;
  while (!isTrue()) await new Promise(resolve => setTimeout(resolve, 20));
}

function freePort() {
  return new Promise(resolve => {
    const socket = createSocket('udp4').bind(0, () => {
      const { port } = socket.address();
      socket.close(() => resolve(port));
    });
  });
}

const missing = await openDirectLinks({ port: 0, library: 'a-library-nobody-has' });
assert.match(missing, /a-library-nobody-has/, 'a server without the library says so');
assert.equal(globalThis.RTCPeerConnection, undefined, 'and goes on over the relay');

const port = await freePort(),
  problem = await openDirectLinks({ port });
if (problem) {
  console.log('skip: ' + problem);
  process.exit(0);
}

async function join(host) {
  const net = new NetSession();
  Object.assign(net, { heard: [], modes: [] });
  net.on('message', (from, message) => net.heard.push(message));
  net.on('link', (peer, mode) => net.modes.push(mode));
  await net.connect('direct-links', { host, name: 'Someone', gated: host });
  return net;
}
const server = await join(true),
  players = [await join(false), await join(false)];
await until('both at the door', () => server.links.size === 2);
assert.deepEqual(
  [...server.links.values()].map(link => link.pc),
  [null, null],
  'nobody learns the address of the server before it lets them in'
);

for (const player of players) server.admit(player.id);
// (the server has made its ends: the players' own, which answer it, are not on its port)
globalThis.RTCPeerConnection = Object.getPrototypeOf(RTCPeerConnection);
await until('direct links', () => [server, ...players].flatMap(net => net.modes).filter(mode => mode === 'direct').length === 4);
for (const link of server.links.values()) assert.equal(link.pc.selectedCandidatePair().local.port, port, 'all players use the one port');

server.broadcast({ k: 'long', text: LONG_TEXT });
for (const player of players) {
  player.send(0, { k: 'order', from: player.id });
  await until('the long message', () => player.heard.some(message => message.text === LONG_TEXT));
}
await until('the orders', () => server.heard.length === 2);
for (let sent = 0; !players[0].heard.some(message => message.k === 'fast'); sent++) {
  assert.ok(sent < 50, 'the fast channel carries something');
  server.sendFast(players[0].id, { k: 'fast' });
  await new Promise(resolve => setTimeout(resolve, 20));
}
assert.equal(relayed.length, 0, 'none of it went through the lobby');

const [leaving, staying] = players;
let left = null;
server.on('leave', peer => (left = peer));
leaving.links.get(0).close();
waitingFor = 'told that a player is gone';
while (left !== leaving.id) {
  // (a battle goes on sending to a player who is on the way out)
  server.broadcast({ k: 'step' });
  await new Promise(setImmediate);
}
assert.equal(server.links.size, 1);

const blocked = await join(false);
blocked.links.get(0).takeSignal = async () => {};
await until('the blocked player at the door', () => server.links.has(blocked.id));
server.admit(blocked.id);
server.broadcast({ k: 'after' });
for (const player of [staying, blocked]) await until('heard by everyone', () => player.heard.some(message => message.k === 'after'));
assert.equal(relayed.length, 1, 'only the player without a way through is on the relay');

console.log('direct links: ok');
process.exit(0);
