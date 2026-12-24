import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes || null, { status: bytes ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { LandWorld, LandSquad, landUnit } = await import('../public/js/game/land.js');
const { LandPaths } = await import('../public/js/game/landpath.js');
const { TERRAIN } = await import('../public/js/game/landtables.js');
const { CELL } = await import('../public/js/game/terrain.js');
const { tickCollisions } = await import('../public/js/game/landcollide.js');

const N = 96;
function makeWorld(walls = []) {
  const W = Object.assign(Object.create(LandWorld.prototype), {
    n: N,
    team: [0, 1],
    wild: 3,
    time: 1,
    units: [],
    squads: [],
    groups: [],
    open: new Uint8Array(N * N).fill(1),
    kind: new Uint16Array(N * N).fill(TERRAIN.CLEAR),
    wet: new Uint8Array(N * N),
    masks: [0],
    roomOf: new Map(),
    openOf: new WeakMap(),
    groundVer: 0,
    tables: null,
    map: { playMin: [0, 0], playMax: [(N - 1) * CELL, (N - 1) * CELL] }
  });
  for (const [x0, y0, x1, y1] of walls) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) W.kind[y * N + x] = TERRAIN.OBSTACLE;
  W.paths = new LandPaths(W);
  W.paceOf = () => 1;
  W.attack = () => {};
  W.setAnim = () => {};
  W.moveRate = () => {};
  return W;
}

let ids = 0;
function squadOf(W, name, side, x, y, count = 1, member = null) {
  const type = db.type(member || name);
  assert(type, member || name);
  const q = new LandSquad(W, db.type(name), side);
  q.id = ++ids;
  const foot = /INFANTRY/i.test(type.str('LandBehavior'));
  q.members = [];
  for (let i = 0; i < count; i++) {
    const u = landUnit({
      type,
      side,
      squad: q,
      x: x + (i % 3) * 8,
      y: y + Math.floor(i / 3) * 8,
      z: 0,
      heading: 0,
      health: 100,
      maxHealth: 100,
      dead: false,
      inside: false,
      flies: false,
      foot,
      need: foot ? 1 : 2,
      body: foot ? 5.5 : 15,
      speed: type.num('Max_Speed', 1) * 30,
      turn: 3,
      off: { x: 0, y: 0 },
      path: [],
      range: 200
    });
    q.members.push(u);
    W.units.push(u);
  }
  q.box = member ? undefined : null;
  W.squads.push(q);
  return q;
}

const DT = 1 / 30;
const turned = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
function troopers(W, side, x, y, heading = 0) {
  const q = squadOf(W, 'Imperial_Stormtrooper_Squad', side, x, y, 6, 'Squad_Stormtrooper');
  for (const u of q.members) u.heading = heading;
  W.teamOf(q);
  return q;
}
function send(q, x, y, face = null) {
  q.box.path = [{ x, y }];
  q.box.face = face;
}
function step(W) {
  W.time += DT;
  tickCollisions(W);
  W.tickTeams(DT);
  for (const q of W.squads) for (const u of q.members) W.teamWalk(u, q.box, DT);
}
function run(W, seconds, each = () => {}) {
  for (let i = 0; i < seconds * 30; i++) {
    step(W);
    each();
  }
}

{
  const W = makeWorld(),
    q = troopers(W, 0, 600, 600);
  W.standMove({ q }, [{ x: 520, y: q.box.y }]);
  run(W, 12);
  assert(!q.box.path.length, 'the squad has moved off');
  assert(turned(q.box.heading, Math.PI) < 0.1, 'it stays facing the way it walked');
}

{
  const W = makeWorld(),
    q = troopers(W, 0, 600, 600),
    { box } = q;
  send(q, box.x + 60, box.y, Math.PI);
  let last = box.heading,
    most = 0,
    walkedWhileTurning = 0;
  run(W, 14, () => {
    most = Math.max(most, turned(box.heading, last));
    last = box.heading;
    if (box.turnTo !== null) walkedWhileTurning = Math.max(walkedWhileTurning, ...q.members.map(u => u.v));
  });
  assert(turned(box.heading, Math.PI) < 1e-6 && box.turnTo === null, 'the squad ends at the facing it was ordered to');
  assert(most <= box.turn * DT + 1e-6, 'it never turns faster than its own rate');
  assert(walkedWhileTurning < q.members[0].speed, 'nobody runs to a new place while the squad still turns');
}

{
  const W = makeWorld(),
    rear = troopers(W, 0, 500, 600),
    front = troopers(W, 0, 545, 600);
  send(rear, 1100, rear.box.y);
  send(front, 1100, front.box.y);
  front.box.max = rear.box.max * 0.5;
  let held = false;
  run(W, 4, () => {
    held ||= rear.ccCap < rear.box.max;
    assert(!rear.box.meets.length && !front.box.meets.length, 'squads going the same way do not step round each other');
    assert(!(front.ccCap < front.box.max), 'the front one is not held back');
  });
  assert(held, 'the rear one holds back');
}

{
  const W = makeWorld(),
    a = troopers(W, 0, 500, 600),
    b = troopers(W, 0, 700, 600, Math.PI),
    far = troopers(W, 0, 600, 900);
  const [ax, bx, y] = [a.box.x, b.box.x, a.box.y];
  send(a, bx, y);
  send(b, ax, y);
  let met = false,
    aside = 0;
  run(W, 25, () => {
    met ||= a.box.meets.length > 0 && b.box.meets.length > 0;
    assert(!far.box.meets.length, 'a squad out of the way is left alone');
    if (a.box.meets.length) aside = Math.max(aside, ...a.members.map(u => turned(u.heading, a.box.heading)));
  });
  assert(met && aside > 0.2, 'squads going opposite ways step round each other');
  assert(Math.hypot(a.box.x - bx, a.box.y - y) < 40 && Math.hypot(b.box.x - ax, b.box.y - y) < 40, 'and both get where they were sent');
  assert(!a.box.meets.length && !b.box.meets.length, 'once past each other it is over');
}

console.log('ok squads meeting on foot');
