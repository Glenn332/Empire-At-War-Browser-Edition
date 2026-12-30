// The page's end of a pilot's battle on the battle thread (pilotthread.js): which battles run there, how what the player
// does reaches the thread, how the other players' messages pass through the page, and that the battle stands still with
// the pause of the player who started it, and ends for everyone when the thread has stopped.
import assert from 'node:assert/strict';

const sent = [];
Object.assign(globalThis, {
  location: { search: '' },
  window: { addEventListener() {} },
  localStorage: { getItem: () => null, setItem() {} }
});
const mode = (name, tags) =>
    `<Game_Mode Name="${name}"><Direct_Control>Yes</Direct_Control><Lua_Script>Modes/${name}</Lua_Script>${tags}</Game_Mode>`,
  file = `<Game_Modes>${mode('Raid', '<Battle_Thread>Yes</Battle_Thread>')}${mode('Lesson', '')}</Game_Modes>`;
globalThis.fetch = async path => {
  if (String(path).startsWith('api/find'))
    return Response.json(/MODES/i.test(decodeURIComponent(path)) ? ['DATA\\XML\\MODES\\TEST.XML'] : []);
  return /MODES.TEST\.XML/i.test(decodeURIComponent(path)) ? new Response(file) : new Response(null, { status: 404 });
};
globalThis.document = { hidden: false, body: { classList: { add() {}, remove() {} } } };

const { spaceCfg } = await import('../public/js/game/spaceshooter.js');
const { pilotStart, ThreadNet, wantsPilotThread } = await import('../public/js/game/pilotthread.js');

// ---- which battles ----
const raid = { id: 'RAID', settings: {} },
  lesson = { id: 'LESSON', settings: {} };
const wanted = async setup => wantsPilotThread({ modes: [raid], ...setup });
assert.equal(await wanted({}), true, 'a battle alone');
assert.equal(await wanted({ shooterNet: { role: 'host' } }), true, 'one that others can join');
const onPage = {
  'a mode that does not ask for it': { modes: [lesson] },
  'one of two that does not': { modes: [raid, lesson] },
  'no mode at all': { modes: [] },
  'one a player has joined': { shooterNet: { role: 'client' } },
  'one the thread could not start': { pilotThread: false },
  'a campaign': { campaign: {} },
  'a saved one': { restore: {} },
  'a recorded one': { replay: {} },
  'the orbit of a battle on land': { orbitalSpace: true },
  'the benchmark': { benchmark: 100 },
  'one somebody only watches': { spectate: true }
};
for (const [what, setup] of Object.entries(onPage)) assert.equal(await wanted(setup), false, what);
location.search = '?nopilotthread';
assert.equal(await wanted({}), false, 'not with the switch in the address');

const start = await pilotStart({ setup: { modes: [], seed: 7 }, human: { name: 'Ace' }, world: { min: {}, max: {} } });
assert.deepEqual(start, { name: 'Ace', seed: 7, settings: {}, flight: { skill: spaceCfg.skill, speed: spaceCfg.speed }, boxes: [] });

const hosts = await pilotStart({ setup: { modes: [], shooterNet: { name: 'Ace' } }, human: { name: 'You' }, world: { min: {}, max: {} } });
assert.equal(hosts.name, 'Ace', 'the others see the name of the host, not "You"');

// ---- a page and its line ----
function page(guests = null) {
  const human = { id: 0, name: 'Ace' },
    moved = [];
  const world = {
      units: [],
      squads: [],
      players: [human],
      teams: [],
      projectiles: [],
      time: 0,
      forceRules: { refresh: () => moved.splice(0) }
    },
    game = { world, human, setup: { modes: [], players: [{ human: true }] }, speed: 1, paused: false },
    mirror = {
      byW: new Map(),
      toW: new Map(),
      shots: new Map(),
      queue: [],
      apply() {},
      worker: { postMessage: message => sent.push(message) }
    };
  return { game, mirror, moved, net: new ThreadNet(game, mirror, guests) };
}
const last = () => sent.splice(0);

const alone = page();
await alone.net.start();
assert.equal(alone.net.mirror, alone.mirror, 'the picture of the thread is the one the page has');
assert(last().some(({ k, m }) => k === 'pilot' && m.k === 'ss-ready'));
alone.mirror.hearPilot({ to: 0, m: { k: 'ss-start', me: 0, time: 12, map: [], list: [] } });
assert.equal(alone.game.world.time, 12);
assert.equal(alone.net.party, null, 'alone, the next battle is up to the player');

// the settings that can be moved in the middle of a battle go over once, and again when they change
alone.net.tellFlight();
assert.deepEqual(last(), [{ k: 'pilot', m: { k: 'ss-flight', settings: { skill: spaceCfg.skill, speed: spaceCfg.speed }, moved: [] } }]);
alone.net.tellFlight();
assert.equal(last().length, 0);
spaceCfg.speed += 0.5;
alone.net.tellFlight();
assert.equal(last()[0].m.settings.speed, spaceCfg.speed);

// ---- the craft of the player stands still in a pause ----
const { net, game } = alone,
  own = { id: 5, x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, speed: 100, isFighter: true, syncObj() {} };
net.crew.step = net.boarding.update = () => {};
net.crew.show = () => {};
alone.mirror.netOwn = new Set();
alone.mirror.toW.set(own, 5);
game.spaceShooter = { me: own, ent: own, state: 'fly', control: {}, fighterStep: (craft, seconds) => (craft.x += craft.speed * seconds) };
for (let picture = 0; picture < 60; picture++) net.clientFrame(1 / 60);
const poses = last().filter(({ m }) => m.k === 'ss-pose');
assert(poses.length >= 29 && poses.length <= 60, `a pose every picture that has a step (${poses.length})`);
assert(Math.abs(poses.at(-1).m.p[0] - 100) < 4, `it flew ${poses.at(-1).m.p[0]} of 100`);
assert(Math.abs(poses.at(-1).m.t - 1000) < 40, 'the time of a pose is that of the steps');
game.paused = true;
const { x } = own;
for (let picture = 0; picture < 60; picture++) net.clientFrame(1 / 60);
assert(Math.abs(own.x - x) < 4, 'not in a pause');
game.paused = false;
game.speed = 2;
last();
for (let picture = 0; picture < 60; picture++) net.clientFrame(1 / 60);
assert(
  Math.abs(
    last()
      .filter(({ m }) => m.k === 'ss-pose')
      .at(-1).m.p[0] - 300
  ) < 8,
  'and at the speed of the battle'
);
net.dispose();

// ---- the other players ----
const handlers = new Map(),
  heard = [],
  session = {
    on(event, handler) {
      handlers.set(event, [...(handlers.get(event) || []), handler]);
      return () => handlers.delete(event);
    },
    send: (peer, message) => heard.push([peer, message]),
    sendFast: (peer, message) => heard.push([peer, message, 'fast'])
  },
  emit = (event, ...values) => (handlers.get(event) || []).forEach(handler => handler(...values));
const hosted = page({ role: 'host', session, name: 'Ace', names: [[3, 'Wedge']] });
await hosted.net.start();
last();
hosted.game.setup.players[0].peers = [3];
emit('message', 3, { k: 'ss-ready' });
const [seats, ready] = last();
assert.deepEqual([seats.names, seats.seats[0].peers], [[[3, 'Wedge']], [3]], 'who has which seat');
assert.deepEqual(ready, { k: 'pilot', from: 3, m: { k: 'ss-ready' } });
emit('message', 3, { k: 'ss-pose', p: [] });
assert.equal(last().length, 1, 'the seats go over only when they change');
hosted.mirror.hearPilot({ to: 3, m: { k: 'ss-took' } });
hosted.mirror.hearPilot({ to: 3, m: { k: 'battleState' }, fast: true });
assert.deepEqual(heard, [
  [3, { k: 'ss-took' }],
  [3, { k: 'battleState' }, 'fast']
]);
emit('leave', 3);
assert.deepEqual(last(), [{ k: 'pilot', from: 3, left: true }]);
assert.equal(hosted.net.party.peers.size, 0);

// ---- the thread has stopped ----
const clock = globalThis.setTimeout,
  waits = [],
  ends = [];
globalThis.setTimeout = then => waits.push(then);
session.close = () => ends.push('the others are let go');
hosted.game.spaceShooter = { announce: (line, kind) => ends.push(kind) };
hosted.game.gameOver = winner => ends.push(winner);
hosted.mirror.stop = () => ends.push('the thread is ended');
hosted.mirror.silent = true;
hosted.mirror.onStopped();
assert.deepEqual(ends.splice(0), ['bad'], 'the player is told first');
hosted.mirror.silent = false;
waits.pop()();
assert.deepEqual(ends, [], 'a step came after all, and the battle goes on');
const cleared = [],
  clear = globalThis.clearTimeout;
globalThis.clearTimeout = timer => cleared.push(timer);
hosted.mirror.silent = true;
hosted.mirror.onStopped();
cleared.length = 0;
hosted.mirror.onStopped();
assert.deepEqual(cleared, [1], 'stopped again after a pause, the time counts from the second one only');
globalThis.clearTimeout = clear;
waits.pop()();
assert.deepEqual(ends, ['bad', 'bad', 'the others are let go', 'the thread is ended', null], 'it ends for everyone, without a winner');
globalThis.setTimeout = clock;
hosted.net.dispose();
assert(!handlers.get('message')?.length, 'nobody listens after the battle');

// ---- who can save the battle ----
const { SpaceNet } = await import('../public/js/game/spacenet.js'),
  joined = { world: {} };
SpaceNet.prototype.makeMirror.call({}, joined);
assert.equal(joined.noSave, true, 'not a player who joined');
assert(!hosted.game.noSave && !alone.game.noSave, 'but the one who started it');

// ---- left while its room is being opened ----
const { NetSession } = await import('../public/js/net.js'),
  { connect, close } = NetSession.prototype,
  { setInterval: every } = globalThis;
let opened;
const calls = [];
NetSession.prototype.connect = () => new Promise(done => (opened = done));
NetSession.prototype.close = () => calls.push('closed');
const early = page({ role: 'host', room: 'room', name: 'Ace' }),
  starting = early.net.start();
last();
early.net.dispose();
globalThis.setInterval = () => calls.push('a clock');
opened();
await starting;
globalThis.setInterval = every;
Object.assign(NetSession.prototype, { connect, close });
assert.deepEqual(calls, ['closed'], 'the room closes, and nothing goes on for a battle that is over');
assert.deepEqual(last(), []);
console.log('pilot thread ok');
process.exit(0);
