// Chat between the players of a space battle (battlechat.js): the host hands out every line, team lines only to that side.
import assert from 'node:assert/strict';
import { BattleChat } from '../public/js/game/battlechat.js';
import { readFlightKeys } from '../public/js/game/flightkeys.js';
import { CHAT_MAX } from '../public/js/game/netgame.js';
import { parseXML } from '../public/js/xml.js';

const teams = [{ id: 0 }, { id: 1 }],
  players = [0, 1, 2].map(id => ({ id, name: 'P' + id, team: teams[id && 1], color: 'c' + id })),
  pages = new Map();
const page = (role, human, peers = []) => {
  const lines = [],
    net = { role, peers: new Set(peers), world: { players }, playerOf: peer => players[peer], peerName: peer => 'Peer ' + peer };
  net.game = { human, chatLine: (from, text, team, mine) => lines.push([from.name, from.color, text, team, mine]) };
  net.chat = new BattleChat(net);
  return { net, lines };
};
const host = page('host', players[0], [1, 2]);
for (const id of [1, 2]) pages.set(id, page('client', players[id]));
host.net.session = { send: (peer, message) => pages.get(peer).net.chat.hear(message) };
for (const [id, { net }] of pages) net.session = { send: (to, message) => host.net.chat.receive(id, message) };
const taken = ({ lines }) => lines.splice(0);

host.net.chat.say('  hello ', false);
assert.deepEqual(taken(host), [['P0', 'c0', 'hello', false, true]]);
for (const other of pages.values()) assert.deepEqual(taken(other), [['P0', 'c0', 'hello', false, false]]);
pages.get(1).net.chat.say('secret', true);
assert.deepEqual(taken(host), [], 'not for the other side');
assert.deepEqual(taken(pages.get(1)), [['Peer 1', 'c1', 'secret', true, true]]);
assert.deepEqual(taken(pages.get(2)), [['Peer 1', 'c1', 'secret', true, false]]);
pages.get(2).net.chat.say(' ', false);
pages.get(2).net.chat.say('x'.repeat(500), false);
assert.equal(taken(host)[0][2].length, CHAT_MAX);
for (let count = 0; count < 20; count++) pages.get(2).net.chat.say('again', false);
assert(taken(host).length < 6, 'not too many at once');

const keys = readFlightKeys(parseXML('<A><Flight_Keys><Group><Key Code="KeyY" Action="Chat" /></Group></Flight_Keys></A>').child('A').child('Flight_Keys'));
assert.equal(keys.of('KeyY'), 'Chat');
console.log('battle chat ok');
