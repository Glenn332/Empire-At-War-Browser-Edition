import assert from 'node:assert/strict';
import { NetSession, ownerKey } from '../public/js/net.js';
import { startRoomLogin } from '../public/js/roompassword.js';

globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.location = { search: '', hostname: 'localhost' };
const stored = new Map();
globalThis.localStorage = { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) };

const room = 'abc12345';
const password = 'unique room 🔐';
const host = new NetSession();
assert.ok(host.passwordAccepted(1, {}));
await host.protect(room, password);
assert.ok(host.locked);
const replies = [];
host.send = (peer, message) => replies.push({ peer, ...message });
const check = (peer, fields) => host.passwordAccepted(peer, { k: 'hello', ...fields });
const challenge = async (peer, input) => {
  const attempt = await startRoomLogin(input);
  assert.equal(check(peer, { login: attempt.login }), false);
  const response = replies.at(-1);
  assert.equal(response.k, 'challenge');
  assert.equal(response.peer, peer);
  const proof = attempt.finish(response.response);
  assert.ok(!JSON.stringify([attempt.login, response, proof]).includes(input));
  return proof;
};

assert.equal(check(1, { password }), false, 'no plaintext fallback');
assert.equal(replies.at(-1).k, 'password');
assert.equal(check(1, { proof: await challenge(1, 'another password') }), false);
assert.equal(replies.at(-1).wrong, true);
const proof = await challenge(1, password);
assert.ok(proof);
assert.equal(check(2, { proof }), false, 'a proof belongs to one peer');
assert.ok(check(1, { proof }));
assert.equal(check(1, { proof }), false, 'one use only');
const expired = await challenge(3, password);
const originalClock = Date.now;
Date.now = () => originalClock() + 31000;
assert.equal(check(3, { proof: expired }), false);
Date.now = originalClock;
assert.equal(check(4, { login: 'malformed' }), false);
assert.equal(replies.at(-1).wrong, true);
assert.ok(!Object.values(host).includes(password));
assert.ok(!JSON.stringify(replies).includes(password));
host.close();

const connections = [];
globalThis.WebSocket = class {
  constructor(url) {
    this.url = new URL(url);
    this.sent = [];
    connections.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen();
  }
  send(data) {
    this.sent.push(JSON.parse(data));
  }
  receive(message) {
    this.onmessage({ data: JSON.stringify(message) });
  }
  close() {
    this.readyState = 3;
  }
};

const session = new NetSession();
const opening = session.connect(room, { name: 'player', host: true, gated: true });
const first = connections.at(-1);
first.open();
const owner = ownerKey(room, 'http://localhost:8787');
assert.notEqual(ownerKey(room), owner, 'ownership keys are scoped to a lobby service');
assert.deepEqual(first.sent, [{ t: 'credentials', owner, gated: true }]);
assert.ok(!first.url.href.includes(owner));
assert.equal(first.url.searchParams.has('owner'), false);
const token = crypto.randomUUID();
first.receive({ t: 'welcome', token, id: 0, relayGroups: true });
assert.equal(session.relayGroups, true);
await opening;
const renewed = crypto.randomUUID();
first.receive({ t: 'renewed', token: renewed });
first.close();
session.open();
const returning = connections.at(-1);
returning.open();
session.lock(true);
assert.equal(returning.url.searchParams.get('resume'), '0');
assert.equal(returning.url.searchParams.has('token'), false);
assert.ok(!returning.url.href.includes(renewed));
assert.deepEqual(returning.sent, [{ t: 'credentials', token: renewed }]);
returning.receive({ t: 'welcome', token: crypto.randomUUID(), id: 0, resumed: true });
assert.equal(session.relayGroups, false, 'a previous connection cannot enable grouped sends on an older lobby');
assert.deepEqual(returning.sent[1], { t: 'lock', on: true }, 'queued controls wait for authentication');
session.close();
console.log('room credentials ok');
