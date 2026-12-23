// How the Starfighter host and a joined page treat each other's messages (public/js/game/sfnethost.js,
// sfnetclient.js): which battle a message is for, who may ask what and how often, what the host keeps for each page,
// and the banner a page shows when its host goes quiet. All on stubs, with no game data.
import assert from 'node:assert/strict';

globalThis.RTCPeerConnection = class {
  close() {}
};
globalThis.addEventListener ||= () => {};
globalThis.removeEventListener ||= () => {};
const { SfNet } = await import('../public/js/game/sfnet.js');
const { SfNotices } = await import('../public/js/game/sfnotices.js');
const { ASK_EVERY, HOST_QUIET, MOVE_FIRST } = await import('../public/js/game/sfnetwire.js');
const { SF_NET_FORMAT } = await import('../public/js/game/sfmodes.js');

const SEED = 0xdeadbeef;
const session = () => {
  const s = { sent: [], kicked: [], send: (to, m) => s.sent.push([to, m]), kick: p => s.kicked.push(p), admit() {}, linkMode: () => 'direct' };
  return s;
};
const world = () => ({ time: 0, winner: null, players: [], units: [], squads: [], possessedByPlayer: new Map(), starfighterMode: null });

function host(seed = SEED) {
  let t = 1000;
  const w = world(),
    S = session(),
    net = new SfNet({ world: w, setup: { seed, players: [] }, message() {} }, { role: 'host', me: 0, session: S, now: () => t, version: 'v1', data: 'd1' });
  return { net, w, S, wait: ms => (t += ms) };
}
const seated = (w, peer, id) => {
  const p = { id, peer, human: true, team: { id: 0 }, name: 'P' + peer };
  w.players.push(p);
  return p;
};

// --- sf-ready: only for this battle, only from a page with a seat, and answered once
{
  const { net, w, S } = host();
  assert.equal(net.battleId, SEED);
  seated(w, 1, 1);
  net.hostMessage(1, { k: 'sf-ready', ep: SEED + 1 });
  net.hostMessage(1, { k: 'sf-ready' });
  assert.equal(S.sent.length, 0, 'a page still on an earlier battle is not sent this one');
  assert.equal(net.peers.get(1).ready, false);
  net.hostMessage(1, { k: 'sf-ready', ep: SEED });
  assert.equal(S.sent.length, 1);
  const [to, all] = S.sent[0];
  assert.equal(to, 1);
  assert.equal(all.k, 'sf-all');
  assert.equal(all.ep, SEED, 'the whole battle says which battle it is');
  assert.equal(all.q, 0);
  assert.equal(all.me, 1);
  assert.ok(net.peers.get(1).ready);
  net.hostMessage(1, { k: 'sf-ready', ep: SEED });
  assert.equal(S.sent.length, 1, 'once');
  net.hostMessage(2, { k: 'sf-ready', ep: SEED });
  assert.equal(S.sent.length, 1, 'a page with no seat (and not a spectator) gets nothing');
  // a battle whose set-up has no seed is battle 0, and so is a message with no id
  const old = host(null);
  seated(old.w, 1, 1);
  old.net.hostMessage(1, { k: 'sf-ready' });
  assert.equal(old.S.sent.length, 1);
  assert.equal(old.S.sent[0][1].ep, 0);
}

// --- a joined page reads the whole battle only when it is this battle's
{
  const S = session(),
    net = new SfNet({ world: world(), setup: { seed: SEED }, message() {} }, { role: 'client', session: S, now: () => 0 });
  const read = [];
  net.roster = m => read.push(m.t);
  net.clientMessage({ k: 'sf-all', ep: SEED - 1, t: 1 });
  net.clientMessage({ k: 'sf-all', t: 2 });
  assert.deepEqual(read, [], 'an earlier battle on the same room, come late');
  net.clientMessage({ k: 'sf-all', ep: SEED, t: 3 });
  assert.deepEqual(read, [3]);
  // nothing else counts before the battle is in hand
  net.reliable = () => assert.fail('news before the battle');
  net.clientMessage({ k: 'sf-e', q: 1 });
  for (const m of [null, undefined, 5, 'x', {}, { k: 7 }]) net.clientMessage(m);
}

// --- the end of the battle: told once, also to a page that only hears who won (it came in after the win)
{
  const told = [],
    team = { id: 1 },
    make = () => {
      told.length = 0;
      const w = { ...world(), teams: [{ id: 0 }, team], onEvent: (k, d) => told.push([k, d?.winner]) };
      return new SfNet({ world: w, setup: { seed: SEED }, message() {} }, { role: 'client', session: session(), now: () => 0 });
    };
  const late = make();
  late.winner(-1);
  assert.deepEqual(told, [], 'nobody has won');
  late.winner(1);
  assert.equal(late.world.winner, team);
  assert.deepEqual(told, [], 'not while the page loads');
  late.clientTick(0.03);
  assert.deepEqual(told, [['gameover', team]], 'the scoreboard opens from who won alone');
  late.event(['ev', 'gameover', { winner: { $t: 1 } }]);
  late.winner(1);
  late.clientTick(0.03);
  assert.equal(told.length, 1, 'once');
  const there = make();
  there.event(['ev', 'gameover', { winner: { $t: 1 } }]);
  there.winner(1);
  there.clientTick(0.03);
  there.clientTick(0.03);
  assert.deepEqual(told, [['gameover', team]], 'and once for a page that was in the battle');
}

// --- asking for a seat: at most one ask of each kind every ASK_EVERY, none once the battle is won, and the same checks
// as the lobby
{
  const { net, w, S, wait } = host();
  const asks = [];
  net.hello = (from, m) => asks.push(['hello', from]);
  net.seatFor = (from, P, team) => asks.push(['side', from, team]);
  net.hostMessage(3, { k: 'hello' });
  net.hostMessage(3, { k: 'hello' });
  net.hostMessage(3, { k: 'sf-side', team: 1 });
  net.hostMessage(4, { k: 'hello' });
  assert.deepEqual(asks, [['hello', 3], ['side', 3, 1], ['hello', 4]]);
  wait(ASK_EVERY - 1);
  net.hostMessage(3, { k: 'hello' });
  assert.equal(asks.length, 3, 'too soon');
  wait(1);
  net.hostMessage(3, { k: 'hello' });
  assert.equal(asks.length, 4);
  w.winner = { id: 0 };
  wait(ASK_EVERY);
  net.hostMessage(5, { k: 'hello' });
  net.hostMessage(5, { k: 'sf-side', team: 0 });
  assert.equal(asks.length, 4, 'a battle that is won takes no more pilots');
  assert.equal(S.sent.length, 0);

  const real = host();
  real.net.hostMessage(6, { k: 'hello', version: 'v0', data: 'd1', fmt: SF_NET_FORMAT });
  real.wait(ASK_EVERY);
  real.net.hostMessage(7, { k: 'hello', version: 'v1', data: 'd1', fmt: SF_NET_FORMAT + 1 });
  assert.deepEqual(
    real.S.sent.map(([to, m]) => [to, m.k]),
    [
      [6, 'refuse'],
      [7, 'refuse']
    ],
    'another version, or another wire format'
  );
}

// --- a pilot's controls: only from a ready page, numbers only, and a pose no further than a fighter could have flown
{
  const { net, w } = host();
  const p = seated(w, 1, 1);
  const fighter = { id: 50, x: 0, y: 0, z: 0, dead: false, hyper: null, netPose: null };
  w.units.push(fighter);
  w.possessedByPlayer.set(p.id, fighter.id);
  net.hostMessage(1, { k: 'sf-in', id: 50, p: [99, 0, 0, 0, 0, 0, 100, 0] });
  assert.equal(fighter.netPose, null, 'not before the page is ready');
  net.hostMessage(1, { k: 'sf-ready', ep: SEED });
  net.hostMessage(1, { k: 'sf-in', c: [NaN, 'x', 5], id: 50, p: [NaN, 0, 0, 0, 0, 0, 100, 0] });
  assert.deepEqual(net.peers.get(1).focus, { x: 0, y: 0, z: 5 }, 'what is not a number counts as 0');
  assert.equal(fighter.netPose, null, 'a pose that is not all numbers is ignored');
  net.hostMessage(1, { k: 'sf-in', id: 50, p: [1e6, 0, 0, 0, 0, 0, 1e9, 0] });
  assert.ok(fighter.netPose);
  assert.ok(Math.abs(fighter.netPose.x - MOVE_FIRST) < 1e-6, 'as far as a first pose may reach');
  assert.equal(fighter.netPose.speed, 5000);
  fighter.hyper = { f: 1 };
  fighter.netPose = null;
  net.hostMessage(1, { k: 'sf-in', id: 50, p: [10, 0, 0, 0, 0, 0, 100, 0] });
  assert.equal(fighter.netPose, null, 'in hyperspace the jump moves the fighter');
}

// --- a ship that leaves the battle leaves every page's list of still ships with it
{
  const { net } = host();
  const ship = { id: 77, dead: false },
    other = { id: 78, dead: false };
  net.known.set(77, ship).set(78, other);
  for (const peer of [1, 2]) net.peerOf(peer).still = new Map([[77, '10|0|3'], [78, '10|0|3']]);
  ship.dead = true;
  const out = [];
  net.scanGone(out);
  assert.deepEqual(out, [77]);
  assert.ok(!net.known.has(77));
  for (const peer of [1, 2]) assert.deepEqual([...net.peers.get(peer).still.keys()], [78]);
}

// --- a joined page whose host has gone quiet says so, and stops saying so when the host is heard again
{
  let t = 0;
  const notices = new SfNotices(() => t),
    game = { world: world(), setup: { seed: SEED }, message() {}, ui: { sfNotices: notices }, over: false },
    net = new SfNet(game, { role: 'client', session: session(), now: () => t });
  net.recvAt = 0;
  const banner = () => notices.live('banner')[0] || null;
  t = HOST_QUIET;
  net.hostQuiet();
  assert.equal(banner(), null, 'not yet');
  t = HOST_QUIET + 1;
  net.hostQuiet();
  const b = banner();
  assert.ok(b && b.hostQuiet);
  assert.equal(b.title, 'LOST CONTACT WITH THE HOST');
  t += 60000;
  net.hostQuiet();
  assert.equal(banner(), b, 'one banner, up for as long as the host is quiet');
  net.recvAt = t;
  net.hostQuiet();
  assert.equal(banner(), null, 'gone when a snapshot comes');
  // (another banner that came meanwhile stays)
  t += HOST_QUIET + 1;
  net.hostQuiet();
  notices.show('banner', { title: 'OTHER' });
  net.recvAt = t;
  net.hostQuiet();
  assert.equal(banner()?.title, 'OTHER');
  // a battle that is over is quiet by right
  game.over = true;
  net.recvAt = t - HOST_QUIET * 2;
  net.hostQuiet();
  assert.equal(banner()?.title, 'OTHER');
}

console.log('sf net protocol ok');
