import assert from 'node:assert/strict';
import { RelayBudget, countLobbyEvent } from '../lobby/src/relay.js';
import { NetSession } from '../public/js/net.js';

let now = 1000;
Date.now = () => now;
Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true });

const host = { role: 'host' };
const player = { role: 'join' };
const chunk = { m: '{"_part":1}' };
const command = { m: 'command' };
for (const enforce of [true, false]) {
  const room = new RelayBudget(enforce);
  room.play.bytes = 8;
  assert.equal(room.forward(host, command, 'é', 4), true);
  assert.equal(room.forward(player, command, 'x', 1), !enforce, 'shared UTF-8 budget includes every recipient');
  assert.equal(room.forward(host, chunk, 'save', 1), true);
  room.transfer.messages = 0;
  assert.equal(room.forward(host, chunk, 'save', 1), !enforce);
  now += 1000;
  assert.equal(room.forward(player, command, 'turn', 1), true);
  assert.equal(room.forward(host, chunk, 'save', 1), true);
}

// Pass a large save or report through the actual splitter, paced sender, room and receiver.
for (const hosting of [true, false]) {
  const sender = new NetSession();
  const receiver = new NetSession();
  const room = new RelayBudget(true);
  sender.host = hosting;
  receiver.host = !hosting;
  const peer = hosting ? 1 : 0;
  const from = hosting ? 0 : 1;
  const role = hosting ? host : player;
  const results = [];
  receiver.on('message', (source, message) => results.push(message));
  sender.ws = {
    readyState: 1,
    bufferedAmount: 0,
    send(frame) {
      const packet = JSON.parse(frame);
      if (packet.to !== peer) return;
      assert.ok(room.accept(this, role, packet.d, frame));
      assert.ok(room.forward(role, packet.d, frame, 1));
      receiver.receive(from, JSON.parse(packet.d.m));
    }
  };
  const payload = { k: 'snapshot', data: 'a'.repeat(hosting ? 34000000 : 10000000) };
  // Create a relay link without requesting a direct channel in Node.
  sender.host = sender.gated = true;
  sender.control({ t: 'join', id: peer });
  sender.host = hosting;
  sender.gated = false;
  sender.send(peer, payload);
  sender.send(peer, { k: 'after' });
  assert.ok(sender.transfers.has(peer));
  assert.equal(results.length, 0);
  for (let i = 0; i < 2000 && sender.transfers.held; i++) {
    now += 20;
    sender.transfers.flush();
  }
  assert.equal(sender.transfers.held, 0);
  assert.equal(results.length, 2);
  assert.equal(results[0].data.length, payload.data.length);
  assert.ok(results[0].data === payload.data);
  assert.equal(results[1].k, 'after');
  sender.transfers.clear();
  for (const timer of sender.waits.values()) clearTimeout(timer);
}
// Seven guests share the remaining seats. Saturated guest traffic still leaves host capacity.
{
  const room = new RelayBudget(true);
  for (let i = 0; i < 7; i++) assert.ok(room.forward(player, command, 'ready', 1));
  room.guests.play.messages = 0;
  assert.equal(room.forward(player, command, 'ready', 1), false);
  assert.ok(room.forward(host, command, 'turn', 7));
  const pending = { role: 'join', pending: true };
  const socket = {};
  const legacy = { m: JSON.stringify({ k: 'hello', password: 'private' }) };
  assert.equal(room.accept({}, pending, legacy, legacy.m), false);
  const hello = { m: JSON.stringify({ k: 'hello', login: 'request' }) };
  for (let i = 0; i < 12; i++) assert.ok(room.accept(socket, pending, hello, hello.m));
  assert.equal(room.accept(socket, pending, hello, hello.m), false);
  now += 1000;
  assert.ok(room.accept(socket, pending, hello, hello.m));
}

const reports = [];
const originalLog = console.log;
try {
  console.log = report => reports.push(report);
  now += 60000;
  for (let i = 0; i < 100; i++) countLobbyEvent('joins');
  assert.equal(reports.length, 1);
  assert.equal(reports[0].event, 'lobbyTotals');
  assert.ok(reports[0].transferBytes > 44000000);
  assert.ok(reports[0].senderLimit);
  assert.ok(Object.entries(reports[0]).every(([key, value]) => key === 'event' || Number.isFinite(value)));
} finally {
  console.log = originalLog;
}
console.log('relay budgets ok');
