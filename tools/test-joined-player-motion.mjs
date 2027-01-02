// A joined player sees units move as evenly as the host does, in space and on land, on any usual connection: one far
// away, one whose messages come unevenly, a host with a low frame rate, and a battle at twice the speed.
//
// One unit moves at a constant speed on the host. Its updates go through the real stream and the real drawing of the
// joined player's page, over a made-up connection on a made-up clock, and the speed it is drawn at is taken from
// picture to picture.
import assert from 'node:assert/strict';
import { serveMods } from './front-rules.mjs';

serveMods(new Map());
const { SpaceMirror } = await import('../public/js/game/spacemirror.js');
const { TacticalStream } = await import('../public/js/game/tacticalstream.js');
const { networkSpace } = await import('../public/js/game/spaceauthority.js');
const { ShooterNet } = await import('../public/js/game/shooternet.js');

const UNIT_SPEED = 90,
  STEP = 1 / 30,
  SECONDS = 20,
  SETTLED = 8000;
let now = 0;
performance.now = () => now;

let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const turn = () => new Promise(resolve => setImmediate(resolve));

function spacePage(lock) {
  let before = 0,
    after = 0,
    drawn = 0;
  const game = { lock, speed: 1, world: { units: [], squads: [], time: 0 }, settle() {}, remember() {}, present(part) { drawn = before + (after - before) * part; } };
  lock.game = game;
  const mirror = (game.mirror = SpaceMirror.headless(game));
  mirror.initialIds = [];
  mirror.apply = record => {
    before = after;
    after = record.time * UNIT_SPEED;
  };
  networkSpace(game);
  return { draw: seconds => mirror.frame(seconds), position: () => drawn };
}

function landPage(lock) {
  const unit = { type: {}, x: 0, y: 0, z: 0, heading: 0, health: 1, maxHealth: 1, anims: {} };
  const world = { time: 0, units: [unit], points: [], followAnim: () => '', show() {}, update: seconds => network.puppet(unit, seconds) };
  const game = (lock.game = { lock, speed: 1, world, remoteBattle: true });
  const network = Object.assign(Object.create(ShooterNet.prototype), {
    world, game, ids: new WeakMap([[unit, 1]]), byId: new Map([[1, unit]]), track: new Map(),
    clock: null, hostT: 0, hostRate: 1, snapDelay: 0.15, recvAt: 0
  });
  new TacticalStream(lock, { apply: state => network.snapshot(state.motion) });
  return { draw: seconds => network.clientStep(seconds * game.speed), position: () => unit.x };
}

const spacePicture = time => ({ ids: [], time, units: [], shots: [], beams: [], props: [], fresh: [], spawns: [], points: [], abilities: [], players: [], queues: [], pads: [], teams: [] });
const landPicture = time => ({ motion: { t: time, u: [[1, Math.round(time * UNIT_SPEED * 4), 0, 0, 0, 100, '']], p: null, o: [] } });

// Plays a battle and gives the speeds the unit was drawn at, as parts of its true speed, and the updates a second.
async function play({ makePage, picture, delay, unevenness, hostFrames = 60, speed = 1 }) {
  now = 1000;
  const due = [];
  let count = 0;
  const at = (time, run) => due.push({ time, order: count++, run });
  const arrival = { guest: 0, host: 0 };
  const carry = (to, run) => at((arrival[to] = Math.max(arrival[to], now + delay + random() * unevenness)), run);

  let time = 0,
    updates = 0;
  const host = {
    host: true, peers: [1], gone: new Set(), started: true, tick: 0, game: { speed },
    tx(peer, message) {
      if (message.index === 0) updates++;
      carry('guest', () => guest.tacticalStream.receive(0, structuredClone(message)));
    }
  };
  const guest = {
    host: false, peers: [], gone: new Set(), started: true, tick: 0, applyPause() {},
    tx: (peer, message) => carry('host', () => stream.receive(1, structuredClone(message)))
  };
  const stream = new TacticalStream(host, { available: () => true, capture: () => picture(time) });
  const page = makePage(guest),
    end = now + SECONDS * 1000;
  let owed = 0;
  const hostFrame = when => at(when, () => {
    for (owed += speed / hostFrames; owed >= STEP - 1e-9; owed -= STEP) {
      time += STEP;
      host.tick++;
      stream.publish();
    }
    hostFrame(when + 1000 / hostFrames);
  });
  const speeds = [];
  let position = 0;
  const pageFrame = when => at(when, () => {
    page.draw(1 / 60);
    if (when > SETTLED) speeds.push(((page.position() - position) * 60) / UNIT_SPEED / speed);
    position = page.position();
    pageFrame(when + 1000 / 60);
  });
  hostFrame(now);
  pageFrame(now + 5);
  while (true) {
    due.sort((a, b) => a.time - b.time || a.order - b.order);
    const next = due.shift();
    if (next.time > end) break;
    now = next.time;
    next.run();
    await turn();
    while (stream.publisher.connections.get(1).sending) await turn();
    await guest.tacticalStream.subscriber.queue;
  }
  stream.close();
  guest.tacticalStream.close();
  return { speeds, rate: updates / SECONDS };
}

const connections = {
  'a near player': { delay: 1, unevenness: 1 },
  'an uneven connection': { delay: 40, unevenness: 25 },
  'a far player': { delay: 90, unevenness: 30 },
  'a very far player': { delay: 125, unevenness: 40 },
  'a host at 25 frames a second': { delay: 20, unevenness: 10, hostFrames: 25 },
  'twice the speed': { delay: 20, unevenness: 10, speed: 2 }
};
const fronts = { space: { makePage: spacePage, picture: spacePicture }, land: { makePage: landPage, picture: landPicture } };
for (const [front, battle] of Object.entries(fronts))
  for (const [name, connection] of Object.entries(connections)) {
    const { speeds, rate } = await play({ ...battle, ...connection }),
      slowest = Math.min(...speeds),
      fastest = Math.max(...speeds);
    assert(slowest > 0.75 && fastest < 1.25, `${front}, ${name}: drawn at ${slowest.toFixed(2)} to ${fastest.toFixed(2)} of its speed`);
    assert(rate > 14, `${front}, ${name}: ${rate.toFixed(1)} updates a second`);
  }
console.log("units move evenly on a joined player's screen: ok");
process.exit(0);
