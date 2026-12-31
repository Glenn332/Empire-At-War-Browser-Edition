// No land unit turns faster than it can, or turns away for a moment and straight back. The headless land battle here runs
// a set of abilities that turn their user to a target, a duel of two heroes, a jump, a tow cable, soldiers who take
// cover, squads that make room, answer a second foe, guard or attack-move, and an ordered fight of two armies, and looks at the heading of every unit in every step.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('file:')) {
    try {
      return new Response(readFileSync(fileURLToPath(path.split('?')[0])));
    } catch {
      return new Response(null, { status: 404 });
    }
  }
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const nothing = new Proxy(function () {}, {
  get: (t, k) =>
    k === Symbol.toPrimitive
      ? h => (h === 'string' ? 'WebGL 2.0' : 0)
      : k === 'then'
        ? undefined
        : k === Symbol.iterator
          ? function* () {}
          : k === 'length'
            ? 0
            : nothing,
  apply: () => nothing,
  construct: () => nothing,
  set: () => true
});
const report = console.log;
console.log = () => {};
console.warn = () => {};
console.info = () => {};
globalThis.window = globalThis;
globalThis.document = nothing;
globalThis.location = { search: '?nomenu&nowarm', href: 'http://localhost/play.html', pathname: '/play.html' };
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};
globalThis.devicePixelRatio = 1;
globalThis.innerWidth = 1280;
globalThis.innerHeight = 720;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.Image = class {
  set src(v) {
    setTimeout(() => this.onerror?.(), 0);
  }
};
globalThis.ImageData = class {
  constructor(d, w, h) {
    this.data = d;
    this.width = w;
    this.height = h;
  }
};
globalThis.HTMLCanvasElement = class {};
globalThis.HTMLElement = class {};
globalThis.Element = class {};
{
  const m = await import('fengari');
  globalThis.fengari = m.default || m;
}
const { loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { LandGame } = await import('../public/js/game/landgame.js');
globalThis.Worker = class {
  postMessage() {}
  terminate() {}
  addEventListener() {}
};
const mapFile = [...archive.index.keys()]
  .filter(name => /MAPS.*_LAND.*TATOOINE.*\.TED$/i.test(name))
  .map(name => name.split(String.fromCharCode(92)).pop())
  .sort()[0];
const setup = {
  mode: 'land',
  mapFile,
  credits: 20000,
  popCap: 0,
  fog: false,
  preBuilt: true,
  teamFactions: ['Empire', 'Rebel'],
  seed: 7,
  players: [
    { human: true, peer: 0, name: 'A', team: 0, color: '#ff0000' },
    { human: true, peer: 0, name: 'B', team: 1, color: '#0000ff' }
  ],
  net: { session: { id: 0, on: () => () => {}, send() {}, broadcast() {} }, me: 0 },
  headless: { ui: nothing, cine: nothing, cam: { start: 1200 } }
};
const audio = new Proxy(
  {},
  { get: (t, k) => (k === 'then' ? undefined : k === 'audioXml' || k === 'useAudioMode' ? () => Promise.resolve(null) : nothing) }
);
const game = new LandGame(setup, { audio, progress() {} });
await game.start();
const world = game.world;

const DEGREE = Math.PI / 180,
  SPAN = 11;
const turnFrom = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
let step = 0;
let seen = new Map(),
  tooFast = [];
function watch() {
  for (const unit of world.units) {
    if (unit.dead || unit.inside || unit.rope || unit.structure || !unit.squad) {
      seen.delete(unit);
      continue;
    }
    let record = seen.get(unit);
    if (!record) seen.set(unit, (record = { heading: unit.heading, turned: [0] }));
    const turn = turnFrom(record.heading, unit.heading),
      most = Math.max(unit.turn || 0, unit.stopTurn || 0) / 30;
    if (Math.abs(turn) > most * 1.05 + 0.002)
      tooFast.push(`${unit.type.name} ${(Math.abs(turn) / DEGREE).toFixed(0)} of ${(most / DEGREE).toFixed(0)} degrees in step ${step}`);
    record.heading = unit.heading;
    record.turned.push(record.turned[record.turned.length - 1] + turn);
  }
}
async function run(steps) {
  for (let i = 0; i < steps; i++, step++) {
    game.owed = 1 / 30;
    await game.pump();
    watch();
  }
}
// How often a unit turned at least this far one way and then the other within a third of a second (or the given steps).
function turnsAndBack(least, span = SPAN) {
  let count = 0;
  for (const { turned } of seen.values())
    for (let middle = 1; middle < turned.length - 1; middle++) {
      let found = false;
      for (let first = Math.max(0, middle - span + 1); first < middle && !found; first++) {
        const there = turned[middle] - turned[first];
        if (Math.abs(there) < least) continue;
        for (let last = middle + 1; last < turned.length && last - first <= span && !found; last++)
          found = (turned[middle] - turned[last]) * Math.sign(there) >= least;
      }
      if (!found) continue;
      count++;
      middle += span;
    }
  return count;
}
function begin() {
  seen = new Map();
  tooFast = [];
}
function clear() {
  for (const squad of [...world.squads]) if (squad.isMobile) for (const unit of [...squad.members]) world.hurt(unit, 1e9);
}
const own = side => world.squads.filter(squad => squad.side === side && !squad.structure && squad.members.length);
const middle = world.nearestOpen(world.map.playMin[0] / 2 + world.map.playMax[0] / 2, world.map.playMin[1] / 2 + world.map.playMax[1] / 2);
async function place(name, side, x, y, heading = 0) {
  const spot = world.nearestOpen(middle.x + x, middle.y + y),
    before = new Set(world.squads);
  await world.spawn(name, spot.x, spot.y, heading, side);
  const squads = world.squads.filter(squad => !before.has(squad) && squad.members.length);
  assert(squads.length, name + ' is there');
  return squads[0];
}

// each ability is used by a hero who looks the other way
const checks = [];
let failed = false;
function noneTooFast(name) {
  if (tooFast.length) checks.push(`${name}: ${tooFast.length} turns too fast, first ${tooFast[0]}`);
  else report(name + ': none turns faster than it can');
  if (tooFast.length) failed = true;
}
function none(name, count) {
  report(`${name}: ${count} soldiers turn away and back`);
  if (!count) return;
  checks.push(`${name}: ${count} soldiers turn away and back`);
  failed = true;
}
async function scene(name, user, x, target, kind, steps) {
  clear();
  await run(10);
  begin();
  const caster = await place(user, 0, 0, 0, Math.PI / 2),
    victim = target && (await place(target, 1, x, -10));
  watch();
  const aim = kind === 'JET_PACK' ? { x: caster.members[0].x - 150, y: caster.members[0].y } : { unit: victim?.members[0] };
  if (kind) {
    const refused = world.useAbility(caster, kind, aim);
    assert.equal(refused, null, `${user} uses ${kind}: ${refused}`);
  }
  await run(steps);
  noneTooFast(name);
  return { caster, victim };
}
{
  // soldiers whose target is gone turn from it to the next one, not to their squad's heading in between
  clear();
  await run(10);
  const troopers = await place('Imperial_Stormtrooper_Squad', 0, 0, 0, 0),
    foes = [await place('T2B_Tank', 1, -90, -20), await place('T2B_Tank', 1, -90, 20)];
  for (const foe of foes)
    for (const unit of foe.members) {
      unit.weapon = unit.guns = null;
      unit.speed = 0;
      unit.health = unit.maxHealth = 1e7;
    }
  world.attack(troopers, foes[0]);
  await run(45);
  const aiming = troopers.members.filter(unit => unit.target?.squad === foes[0]).length;
  assert(aiming > 4, `the soldiers fight: ${aiming}`);
  begin();
  watch();
  // they have only just looked round, so the next search is some steps away
  troopers.box.heading = 0;
  for (const unit of troopers.members) unit.scanAt = world.time + 0.3;
  for (const unit of [...foes[0].members]) world.hurt(unit, 1e12);
  await run(20);
  const next = troopers.members.filter(unit => unit.target?.squad === foes[1]).length;
  assert(next > 4, `the soldiers fight the next one: ${next}`);
  none('target gone', turnsAndBack(45 * DEGREE, 20));
}
await scene('telekinesis', 'Darth_Vader', -120, 'T2B_Tank', 'FORCE_TELEKINESIS', 60);
await scene('lightning', 'Emperor_Palpatine', -120, 'Rebel_Infantry_Squad', 'FORCE_LIGHTNING', 60);
await scene('flame thrower', 'Boba_Fett', -70, 'Rebel_Infantry_Squad', 'FLAME_THROWER', 60);
await scene('jet pack', 'Boba_Fett', 0, null, 'JET_PACK', 60);
{
  const { caster } = await scene('duel', 'Darth_Vader', -40, 'Obi_Wan_Kenobi', null, 120);
  assert(caster.members[0]?.clash, 'the two heroes fight a duel');
}
{
  clear();
  await run(10);
  begin();
  const speeders = await place('Snowspeeder', 1, 0, 0),
    walker = await place('AT_AT_Walker', 0, -85, 10),
    speeder = speeders.members[0];
  watch();
  let was = { x: speeder.x, y: speeder.y },
    farthest = 0;
  const refused = world.useAbility(speeders, 'CABLE_ATTACK', { unit: walker.members[0] });
  assert.equal(refused, null, 'the speeder uses its cable: ' + refused);
  for (let i = 0; i < 90; i++) {
    await run(1);
    farthest = Math.max(farthest, Math.hypot(speeder.x - was.x, speeder.y - was.y));
    was = { x: speeder.x, y: speeder.y };
  }
  noneTooFast('tow cable');
  if (farthest > 12) {
    checks.push(`tow cable: the speeder leaps ${farthest.toFixed(0)} units in a step`);
    failed = true;
  }
}
{
  // soldiers who take cover spread out where they stand and keep their squad's place and heading
  clear();
  await run(10);
  const troopers = await place('Imperial_Stormtrooper_Squad', 0, 0, 0, Math.PI / 2);
  await run(60);
  const { x, y } = troopers.box;
  begin();
  watch();
  world.useAbility(troopers, 'SPREAD_OUT');
  await run(1);
  if (troopers.box.path.length || Math.hypot(troopers.box.x - x, troopers.box.y - y) > 0.01) {
    checks.push('take cover: the squad is sent somewhere');
    failed = true;
  } else report('take cover: the squad stays where it stands');
}
{
  // soldiers who face the way they are sent already, from a fight, do not turn away while their squad comes round
  let count = 0;
  for (const angle of [90, 120, 150, -90, -120, -150]) {
    clear();
    await run(10);
    const troopers = await place('Imperial_Stormtrooper_Squad', 0, 0, 0, 0);
    await run(60);
    for (const unit of troopers.members) unit.heading = angle * DEGREE;
    begin();
    watch();
    world.order(troopers, troopers.box.x + 200 * Math.cos(angle * DEGREE), troopers.box.y + 200 * Math.sin(angle * DEGREE));
    await run(25);
    count += turnsAndBack(75 * DEGREE);
  }
  none('setting off', count);
}
{
  // a squad led round something on its way to a foe is not sent the straight way again
  clear();
  await run(10);
  const troopers = await place('Imperial_Stormtrooper_Squad', 0, 0, 0, 0),
    foe = await place('T2B_Tank', 1, 400, 0);
  troopers.foe = foe;
  world.advance(troopers);
  const way = troopers.box.path;
  assert(way.length, 'the squad goes to its foe');
  way.unshift({ x: troopers.box.x + 20, y: troopers.box.y + 20, round: true });
  world.advance(troopers);
  if (troopers.box.path !== way) {
    checks.push('going round: the squad is sent the straight way again');
    failed = true;
  } else report('going round: the squad keeps its way');
}
{
  // two armies ordered at each other
  clear();
  await run(10);
  begin();
  const armies = [
    ['Imperial_Stormtrooper_Squad', 'Imperial_Stormtrooper_Squad', 'Imperial_Stormtrooper_Squad', 'Imperial_Heavy_Scout_Squad'],
    ['Rebel_Infantry_Squad', 'Rebel_Infantry_Squad', 'Rebel_Tank_Buster_Squad', 'Rebel_Light_Tank_Brigade']
  ];
  for (const [side, names] of armies.entries())
    for (const [i, name] of names.entries()) await place(name, side, side ? 220 : -220, (i - 1.5) * 90, side ? Math.PI : 0);
  for (let round = 0; round < 3; round++) {
    for (const side of [0, 1]) {
      const u = own(side)
        .filter(squad => squad.isMobile)
        .map(squad => squad.id);
      if (u.length) game.lock.collected.push([side, { c: 'move', u, x: middle.x + (side ? -200 : 200), y: middle.y, mode: 'attackmove' }]);
    }
    await run(200);
  }
  noneTooFast('battle');
}
function holds(name, isRight, wrong) {
  if (isRight) return report(`${name}: ok`);
  checks.push(`${name}: ${wrong}`);
  failed = true;
}
// A foe that stands still, does not fire back and is not killed.
async function placeTarget(name, x, y, side = 1) {
  const squad = await place(name, side, x, y);
  for (const unit of squad.members) {
    unit.weapon = unit.guns = null;
    unit.speed = 0;
    unit.health = unit.maxHealth = 1e6;
  }
  return squad;
}
const firingAt = (squad, foe) => squad.members.filter(unit => unit.target?.squad === foe).length;
{
  // a standing squad that goes a few steps aside or back does not turn for it
  clear();
  await run(10);
  const troopers = await place('Imperial_Stormtrooper_Squad', 0, 0, 0, 0);
  await run(60);
  begin();
  watch();
  const { x, y } = troopers.box;
  world.order(troopers, x - 9, y + 6, 0);
  await run(40);
  none('few steps', turnsAndBack(50 * DEGREE, 40));
  holds('few steps are made', Math.hypot(troopers.box.x - x + 9, troopers.box.y - y - 6) < 2, 'the squad stays where it was');
}
{
  // a squad that answers a second foe by itself first finishes the one it is firing at
  clear();
  await run(10);
  const troopers = await place('Imperial_Stormtrooper_Squad', 0, 0, 0, 0),
    first = await placeTarget('T2B_Tank', 90, 0);
  world.attack(troopers, first);
  await run(45);
  const second = await placeTarget('T2B_Tank', -90, 0),
    before = firingAt(troopers, first);
  assert(before > 4, `the soldiers fight: ${before}`);
  begin();
  watch();
  world.attack(troopers, second, true);
  await run(20);
  holds('answering', firingAt(troopers, first) >= before, `${before - firingAt(troopers, first)} soldiers leave their target for the next`);
  none('answering', turnsAndBack(45 * DEGREE, 20));
  world.attack(troopers, second);
  holds('ordered at another foe', !firingAt(troopers, first), 'the soldiers stay with their target');
  for (let i = 0; i < 150 && firingAt(troopers, second) < 5; i++) await run(1);
  holds('the other foe is reached', firingAt(troopers, second) > 4, 'the soldiers do not follow the order');
}
{
  // on an attack-move a squad whose foe has gone out of reach goes on firing at who is in reach, without setting off between
  clear();
  await run(10);
  const troopers = await place('Imperial_Stormtrooper_Squad', 0, 0, 0, 0),
    near = await placeTarget('T2B_Tank', -90, 0),
    far = await placeTarget('T2B_Tank', 330, 0);
  await run(1);
  game.lock.collected.push([0, { c: 'move', u: [troopers.id], x: middle.x + 600, y: middle.y, mode: 'attackmove' }]);
  for (let i = 0; i < 90 && firingAt(troopers, near) < 5; i++) await run(1);
  assert(firingAt(troopers, near) > 4, `the soldiers fight on their attack-move: ${firingAt(troopers, near)}`);
  troopers.foe = far;
  begin();
  watch();
  let dropped = 0;
  for (let i = 0; i < 40; i++) {
    const aims = troopers.members.map(unit => unit.target);
    await run(1);
    dropped += troopers.members.filter((unit, at) => aims[at] && !unit.target).length;
  }
  holds('foe out of reach', !dropped, `soldiers drop a target in reach ${dropped} times`);
}
{
  // one sent to guard a place far off does not go to and fro between that place and a foe beside it
  clear();
  await run(10);
  const tanks = await place('T2B_Tank', 0, 0, 0, 0);
  const foe = await placeTarget('AT_AT_Walker', 750, 30);
  tanks.post = { x: middle.x + 700, y: middle.y };
  world.order(tanks, tanks.post.x, tanks.post.y);
  let changes = 0,
    was = tanks.foe;
  for (let i = 0; i < 60; i++) {
    await run(1);
    if (tanks.foe !== was) changes++;
    was = tanks.foe;
  }
  assert(!foe.members[0].dead);
  holds('guarding a far place', changes <= 1, `its foe changes ${changes} times in two seconds`);
}
{
  // a unit that waited to be moved out of another and gets an order goes where it was ordered
  clear();
  await run(10);
  const tanks = [await place('T2B_Tank', 0, 0, 0), await place('T2B_Tank', 0, 0, 0)];
  const [a, b] = tanks.map(squad => squad.members[0]);
  b.x = a.x + 2;
  b.y = a.y;
  for (const unit of [a, b]) unit.rooted = true;
  await run(20);
  for (const unit of [a, b]) unit.rooted = false;
  const goal = { x: a.x + 400, y: a.y };
  world.order(tanks[0], goal.x, goal.y);
  let farthest = 0;
  for (let i = 0; i < 45; i++) {
    await run(1);
    const end = a.path[a.path.length - 1];
    farthest = Math.max(farthest, end ? Math.hypot(end.x - goal.x, end.y - goal.y) : Infinity);
  }
  holds('ordered out of another', farthest < 60, 'the order is lost on the way');
}
{
  // a computer soldier of the Battlefront mode who is hit from two sides stays with the one he has just turned to
  const { Shooter } = await import('../public/js/game/shooter.js');
  const foes = [1, 2].map(id => ({ id, x: id === 1 ? 100 : -100, y: 0, side: 1, health: 10, maxHealth: 10, squad: { id } }));
  const soldier = { x: 0, y: 0, z: 0, side: 0, range: 200, speed: 0, path: [], health: 10, maxHealth: 10 };
  const squad = { members: [soldier] },
    state = {};
  const mind = {
    world: { time: 10, foesNear: () => foes, enemy: () => true, targetEnemy: () => true },
    meleeOf: () => null,
    antiArmor: () => false,
    harmless: () => false,
    sees: () => true,
    callOut() {},
    tactics: { observe: () => null },
    engage(q, unit, foe) {
      unit.target = foe;
    }
  };
  let changes = 0;
  for (let hit = 0; hit < 4; hit++) {
    const was = soldier.target;
    state.attacker = foes[hit % 2];
    state.attackedAt = mind.world.time;
    Shooter.prototype.combat.call(mind, squad, soldier, state, mind.world.time);
    if (was && soldier.target !== was) changes++;
    mind.world.time += 0.15;
  }
  holds('hit from two sides', soldier.target && !changes, `he changes his target ${changes} times in half a second`);
}
assert(!failed, checks.join('\n'));
report('land flips ok');
process.exit(0);
