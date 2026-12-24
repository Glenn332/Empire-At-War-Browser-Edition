// The battle thread's half of <Squadron_Piloting> as the thread has it: no import map (so no 'three' by that name), no page,
// no storage. The thread's own module loads, and every order a pilot sends is carried out and stepped.
//   node tools/test-squadron-thread.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

registerHooks({
  resolve(name, context, next) {
    const isBare = !/^(\.|\/|file:|node:|data:)/.test(name);
    if (isBare && context.parentURL?.includes('/public/js/')) throw new TypeError(`Failed to resolve module specifier "${name}" (from ${context.parentURL})`);
    return next(name, context);
  }
});
for (const name of ['document', 'window', 'localStorage', 'Audio', 'Image'])
  Object.defineProperty(globalThis, name, {
    configurable: true,
    get() {
      return undefined;
    }
  });
await assert.rejects(import('../public/js/game/spaceshooter.js'), /Failed to resolve module specifier "three"/, 'the check itself works');

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
globalThis.self = globalThis;
globalThis.onmessage = null;
globalThis.postMessage = () => {};
await import('../public/js/game/spacebattleworker.js');
assert.equal(typeof globalThis.onmessage, 'function', 'the battle thread loads');

const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const S = await import('../public/js/game/sim.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { execute } = await import('../public/js/game/commands.js');
const { launchRules } = await import('../public/js/game/remotepilot.js');
const { SquadronPilots } = await import('../public/js/game/squadronpilots.js');

// ---- a battle on the thread ----
const TICK = 1 / 30;
const nothing = new Proxy(function () {}, { get: (target, name) => (name === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined, set: () => true });
const mapName = [...archive.index.keys()].find(name => /\\MAPS\\[^\\]*_SPACE_PLANET_KUAT[^\\]*\.TED$/.test(name)) || [...archive.index.keys()].find(name => /\\MAPS\\[^\\]*SPACE[^\\]*\.TED$/.test(name));
const map = await loadMap(mapName.split('\\').pop());
const squadronOf = faction => [...db.types.values()].find(type => S.isSquadronType(type) && type.str('Affiliation').toUpperCase().split(/[,\s]+/).includes(faction) && type.num('Build_Cost_Credits', 0) > 0 && type.list('Squadron_Units').length > 2);
const [ours, theirs] = ['EMPIRE', 'REBEL'].map(squadronOf);
const names = new Set();
for (const type of [ours, theirs]) S.modelsForType(type, null, names, new Set());
await preloadModels([...names].filter(Boolean));
S.resetEntityIds();
seedSim(11);
const world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map, battleRules: { squadronPiloting: { mode: '', rules: {} } } });
world.modelOpts = { headless: true };
world.artReady = () => true;
world.skirmish = true;
world.fog = false;
const players = ['Empire', 'Rebel'].map((faction, side) => world.addPlayer(new S.Player(side, world.addTeam(new S.Team(side, faction)), { human: true, credits: 0, color: new THREE.Color(0xffffff) })));
world.spawn(ours, players[0], 0, 0, 0);
world.spawn(theirs, players[1], 2500, 0, Math.PI);
world.recountPop();
world.squadronPilots = new SquadronPilots(world, world.battleRules.squadronPiloting);
const told = [];
world.onEvent = (kind, data) => kind === 'squadronPilot' && told.push(data.message);

const [squad, foe] = world.squads,
  say = (...messages) => execute(world, players[0], { c: 'pilot', who: 1, say: messages }),
  step = (count = 1) => {
    for (let i = 0; i < count; i++) {
      world.updateBegin(TICK);
      world.updateSome(Infinity);
      world.updateEnd();
    }
  };
step(5);

// ---- every order of a pilot ----
say({ k: 'ss-take', id: squad.id });
const { pilot } = squad,
  lead = squad.fighters[0];
assert(pilot && told.at(-1).ok);
const start = { x: lead.x, y: lead.y, z: lead.z },
  speed = lead.maxSpeed;
for (let i = 1; i <= 30; i++) {
  say({ k: 'ss-pose', id: lead.id, t: i * TICK * 1000, p: [start.x + speed * TICK * i, start.y, start.z, 0, 0, 0, speed] });
  step();
}
assert(lead.x - start.x > speed * 0.5, 'the craft follows its pilot');

const target = foe.fighters[0],
  [weapon] = launchRules(lead).keys();
let launched = 0;
const { launch } = world;
world.launch = (...shot) => {
  if (shot[1] === lead) launched++;
  return launch.apply(world, shot);
};
say({ k: 'ss-aim', t: target.id }, { k: 'ss-l', u: lead.id, p: weapon, t: target.id });
assert.equal(pilot.target, target);
assert.equal(launched, 1, 'a shot of the pilot is fired');
const orders = [
  { a: 'pow', p: pilot.sys === 3 ? [4, 1, 1] : [3, 1] },
  { a: 'volley', t: target.id },
  { a: 'fleet', kind: 'attack', t: target.id },
  { a: 'fleet', kind: 'follow' },
  { a: 'cm' },
  { a: 'wing', w: 'attack' },
  { a: 'ab', kind: 'SPOILER_LOCK', on: true },
  { a: 'hurt', d: 1 }
];
for (const order of orders) {
  say({ k: 'ss-do', ...order });
  step(3);
}
assert.equal(pilot.pow[0], orders[0].p[0]);
assert(told.some(message => message.k === 'ss-hurt'));

// ---- the last hit, and a silent page ----
const before = foe.fighters.length;
world.damage(target, 1e6, { from: lead, damageType: 'Damage_Default' });
step();
assert(target.dead && foe.fighters.length < before);
assert(told.some(message => message.k === 'ss-kill'));
step(330);
assert.equal(squad.pilot, null);
assert.equal(told.at(-1).k, 'ss-gone');
console.log('squadron piloting on the battle thread: ok');
process.exit(0);
