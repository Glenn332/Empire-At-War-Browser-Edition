// Chat in a Starfighter network battle (sfnet.js say, sfnethost.js chat, sfnetclient.js): a line goes through the host
// to every page, or only to the sender's side for a team line; a joined page's own line comes back to it as its own;
// one page cannot send lines faster than one every half second; and Enter opens the chat box only in a network battle.
import assert from 'node:assert/strict';
const { SfNet } = await import('../public/js/game/sfnet.js');
const { CHAT_MAX } = await import('../public/js/game/netgame.js');

const A = { team: 0 }, B = { team: 0 }, C = { team: 1 };
Object.assign(A, { id: 1, name: 'Host' });
Object.assign(B, { id: 2, name: 'Wing' });
Object.assign(C, { id: 3, name: 'Foe' });
let clock = 0;
function page(role, human, sent) {
  const heard = [];
  const net = Object.create(SfNet.prototype);
  Object.assign(net, {
    role,
    cfg: { now: () => clock },
    ready: true,
    world: { players: [A, B, C] },
    peers: new Map(),
    game: { human, chatLine: (p, text, team, mine) => heard.push([p.name, text, team, mine]) },
    session: { send: (to, m) => sent.push([to, m]) }
  });
  return { net, heard };
}
const wire = [];
const host = page('host', A, wire);
host.net.peers.set(10, { ready: true, player: B });
host.net.peers.set(11, { ready: true, player: C });
host.net.peers.set(12, { ready: false, player: C });

// the host's own line: heard by the host, and sent to every ready page
host.net.say('  hello  ', false);
assert.deepEqual(host.heard.at(-1), ['Host', 'hello', false, true]);
assert.deepEqual(wire.map(([p]) => p), [10, 11], 'to every ready page');
// a team line: only its own side
wire.length = 0;
host.net.say('on me', true);
assert.deepEqual(wire.map(([p]) => p), [10], 'a team line to its side only');
// an empty line goes nowhere
wire.length = 0;
host.net.say('   ', false);
assert.equal(wire.length, 0);

// a joined page sends its line to the host, which hands it out
const up = [];
const wing = page('client', B, up);
wing.net.say('x'.repeat(CHAT_MAX + 50), false);
assert.equal(up[0][0], 0, 'to the host');
assert.equal(up[0][1].k, 'sf-chat');
assert.equal(up[0][1].text.length, CHAT_MAX, 'cut to the longest line');
wire.length = 0;
clock = 10000;
const P = host.net.peers.get(10);
host.net.hostMessage(10, { k: 'sf-chat', text: 'from the wing', team: true });
assert.deepEqual(host.heard.at(-1), ['Wing', 'from the wing', true, false], 'the host hears its side');
assert.deepEqual(wire.map(([p, m]) => [p, m.k, m.id]), [[10, 'sf-say', 2]], 'and the team line goes back to the wing');
// it comes back to the wing as its own line
wing.net.clientMessage(wire[0][1]);
assert.deepEqual(wing.heard.at(-1), ['Wing', 'from the wing', true, true]);
// a foe's team line is not heard by the host's side
const n = host.heard.length;
clock = 20000;
host.net.hostMessage(11, { k: 'sf-chat', text: 'their plan', team: true });
assert.equal(host.heard.length, n, "the other side's team line");
// lines too close together from one page
wire.length = 0;
clock = 30000;
host.net.hostMessage(10, { k: 'sf-chat', text: 'one' });
clock = 30200;
host.net.hostMessage(10, { k: 'sf-chat', text: 'two' });
assert.deepEqual(wire.filter(([p]) => p === 10).map(([, m]) => m.text), ['one'], 'one line every half second');
assert.ok(P.chatAt > 0);
console.log('sf chat ok');
process.exit(0);
