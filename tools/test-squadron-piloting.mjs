// A commander flies a craft of an own squadron in a strategy battle (<Squadron_Piloting>): off without the rule, taken with
// the key and given back, the page's craft followed by the battle, its shots fired there, the next craft after a loss, and
// nobody flies what is not theirs.
//   node tools/test-squadron-piloting.mjs
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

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
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { parseXML } = await import('../public/js/xml.js');
const S = await import('../public/js/game/sim.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { SpaceRecorder } = await import('../public/js/game/spacerecord.js');
const { keeper, hookBattle, stepRecord } = await import('../public/js/game/spacebattlehooks.js');
const { SpaceMirror } = await import('../public/js/game/spacemirror.js');
const { readBattleRules, combinedRules } = await import('../public/js/game/battlerules.js');
const { SquadronPilots } = await import('../public/js/game/squadronpilots.js');
const { pilotSquadron } = await import('../public/js/game/squadronpiloting.js');
const { execute } = await import('../public/js/game/commands.js');
const { acceptsOrder } = await import('../public/js/game/netorders.js');

// ---- the rule ----
const block = parseXML('<Battle_Rules><Squadron_Piloting Setting="Fly" Mode="Aces"><Rules Fighter_Damage_Taken="0.5" Wrong="x" /></Squadron_Piloting></Battle_Rules>').child('Battle_Rules'),
  rules = readBattleRules(block);
assert.deepEqual(combinedRules([{ rules, settings: { Fly: true } }]), { squadronPiloting: { mode: 'ACES', rules: { Fighter_Damage_Taken: 0.5 } } });
assert.equal(combinedRules([{ rules, settings: { Fly: false } }]), null);
const battleRules = combinedRules([{ rules, settings: {} }]);

// ---- a page without a screen ----
const nothing = new Proxy(function () {}, { get: (target, name) => (name === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined, set: () => true });
const classes = new Set();
const classList = { add: (...names) => names.forEach(name => classes.add(name)), remove: (...names) => names.forEach(name => classes.delete(name)), contains: name => classes.has(name), toggle: () => false };
const element = () => new Proxy({ classList: { add() {}, remove() {}, toggle() {}, contains: () => true }, style: {}, appendChild() {}, remove() {}, replaceChildren() {}, querySelector: element, querySelectorAll: () => [] }, { get: (own, name) => (name in own ? own[name] : nothing), set: (own, name, value) => ((own[name] = value), true) });
const listeners = new Map();
globalThis.document = { createElement: element, head: element(), body: Object.assign(element(), { classList }), addEventListener() {}, removeEventListener() {}, pointerLockElement: null };
document.body.classList = classList;
globalThis.window = globalThis;
globalThis.location = { search: '', href: 'http://localhost/' };
globalThis.addEventListener = (name, listener) => listeners.set(name, listener);
globalThis.removeEventListener = name => listeners.delete(name);
const canvas = Object.assign(element(), { ownerDocument: document, contains: () => true, requestPointerLock: () => undefined });

// ---- a battle and the page that shows it ----
const TICK = 1 / 30;
const mapName = [...archive.index.keys()].find(name => /\\MAPS\\[^\\]*_SPACE_PLANET_KUAT[^\\]*\.TED$/.test(name)) || [...archive.index.keys()].find(name => /\\MAPS\\[^\\]*SPACE[^\\]*\.TED$/.test(name));
const map = await loadMap(mapName.split('\\').pop());
const squadronOf = faction => [...db.types.values()].find(type => S.isSquadronType(type) && type.str('Affiliation').toUpperCase().split(/[,\s]+/).includes(faction) && type.num('Build_Cost_Credits', 0) > 0 && type.list('Squadron_Units').length > 2);
const [ours, theirs] = ['EMPIRE', 'REBEL'].map(squadronOf);
const names = new Set(),
  seen = new Set();
for (const type of [ours, theirs]) S.modelsForType(type, null, names, seen);
await preloadModels([...names].filter(Boolean));

function build(events, given) {
  S.resetEntityIds();
  seedSim(11);
  const world = new S.World({ scene: new THREE.Scene(), fx: events ? keeper('fx', events) : nothing, audio: events ? keeper('audio', events) : nothing, map, battleRules: given });
  world.modelOpts = { headless: true };
  world.artReady = () => true;
  world.skirmish = true;
  world.fog = false;
  const players = ['Empire', 'Rebel'].map((faction, side) => world.addPlayer(new S.Player(side, world.addTeam(new S.Team(side, faction)), { human: true, credits: 0, color: new THREE.Color(side ? 0xff0000 : 0x00ff00) })));
  world.viewer = players[0];
  world.spawn(ours, players[0], -2000, 1500, 0);
  world.spawn(theirs, players[1], 4500, 1500, Math.PI);
  world.recountPop();
  return world;
}
const events = [],
  spawns = [],
  battle = build(events, battleRules);
events.length = 0;
hookBattle(battle, events, spawns);
const page = build(null, battleRules);

const messages = [],
  orders = [];
const plain = {
  world: page,
  setup: {},
  human: page.players[0],
  message: text => messages.push(text),
  speed: 1,
  paused: false,
  over: false,
  endScreen: null,
  chatDlg: null,
  spaceShooter: null,
  squadronPiloting: null,
  observer: false,
  spectator: false,
  lock: null,
  reveal: false,
  tacticalMovies: null,
  cine: null,
  menus: null,
  orbitalWin: null,
  advisor: undefined,
  audio: new Proxy({ ctx: null }, { get: (own, name) => (name in own ? own[name] : nothing) }),
  ui: { keys: new Set(['KeyV']), selection: [], select: list => (plain.ui.selection = list) },
  command: order => orders.push(order),
  renderer: Object.assign(element(), { dom: canvas, camera: new THREE.PerspectiveCamera(), rig: { x: 0, y: 0, dist: 1500 }, scene: new THREE.Scene(), width: 1280, height: 720, spawnParticle() {} }),
  onEvent: (kind, data) => kind === 'squadronPilot' && plain.squadronPiloting?.hear(data)
};
const game = new Proxy(plain, { get: (own, name) => (name in own ? own[name] : nothing), set: (own, name, value) => ((own[name] = value), true) });
page.onEvent = plain.onEvent;
const mirror = SpaceMirror.headless(game);
mirror.worker = { postMessage() {} };
game.mirror = mirror;
for (const entity of [...page.units, ...page.squads, ...page.squads.flatMap(squad => squad.fighters)]) if (!mirror.toW.has(entity)) mirror.match(entity.id, entity);
const recorder = new SpaceRecorder(battle);
const step = (count = 1) => {
  for (let i = 0; i < count; i++) {
    game.squadronPiloting?.beforeMirror(TICK);
    for (const order of orders.splice(0)) execute(battle, battle.players[0], structuredClone(mirror.ours(order)));
    battle.updateBegin(TICK);
    battle.updateSome(Infinity);
    battle.updateEnd();
    mirror.apply(structuredClone(stepRecord(battle, recorder, spawns, events).message));
    game.squadronPiloting?.afterMirror(TICK);
    game.squadronPiloting?.frame(TICK);
  }
};
const own = page.squads.find(squad => squad.player === page.players[0]),
  foe = page.squads.find(squad => squad.player === page.players[1]),
  twin = entity => [...battle.squads, ...battle.units].find(each => each.id === mirror.toW.get(entity));
step(5);

// ---- off without the rule, and for a battle that has none ----
assert.equal(pilotSquadron(game, [own]), false);
assert.equal(game.squadronPiloting, null);
assert.match(execute(build(null, null), battle.players[0], { c: 'pilot', who: 1, say: [] }).why, /cannot be flown/);

// ---- on ----
plain.setup.battleRules = battleRules;
battle.squadronPilots = new SquadronPilots(battle, battleRules.squadronPiloting);
assert.equal(pilotSquadron(game, []), true);
assert.match(messages.pop(), /Select one/);
assert.equal(pilotSquadron(game, [foe]), true);
assert.match(messages.pop(), /Select one/);
assert.equal(pilotSquadron(game, [own]), true);
const until = async (what, holds) => {
  for (let i = 0; i < 200 && !holds(); i++) await new Promise(done => setTimeout(done, 10));
  assert(holds(), what);
};
await until('the craft is taken', () => game.squadronPiloting.isOn);
const { shooter } = game.squadronPiloting,
  first = own.fighters[0];
assert.equal(shooter.me, first);
assert(classes.has('space-shooter-on') && classes.has('ss-fly'));
assert.equal(shooter.control.Fighter_Damage_Taken, 0.5);
step();
const squad = twin(own);
assert(squad.pilot && squad.fighters[0].pilot === squad.pilot, 'the battle has a pilot in it');

// ---- the battle follows the craft, the wingmen too, and the page draws it itself ----
const from = { x: first.x, y: first.y };
shooter.throttle = 1;
shooter.keys.add('KeyD');
step(60);
shooter.keys.clear();
assert(Math.hypot(first.x - from.x, first.y - from.y) > 50, 'it flies');
const lead = squad.fighters[0];
assert(Math.hypot(first.x - lead.x, first.y - lead.y, first.z - lead.z) < 60, 'where the page flies it');
assert(squad.fighters.every(craft => Math.hypot(craft.x - lead.x, craft.y - lead.y) < 900), 'the wingmen come along');
assert.equal(orders.length, 0);

// ---- a shot is fired by the battle, and a hit is told ----
const shots = () => battle.projectiles.filter(shot => shot.from === lead || shot.shooter === lead || shot.from === lead.id).length + battle.pendingShots.length;
shooter.keys.add('Fire');
let most = 0;
for (let i = 0; i < 30; i++) {
  step();
  most = Math.max(most, shots());
}
shooter.keys.clear();
assert(shooter.stats.shots > 0 && most > 0, `shots: ${shooter.stats.shots} here, ${most} there`);
const victim = twin(foe).fighters[0],
  hits = shooter.stats.hits;
battle.damage(victim, 1, { from: lead, damageType: 'Damage_Default' });
step();
assert.equal(shooter.stats.hits, hits + 1);
const { health, shield } = lead;
battle.damage(lead, 1, { from: victim, damageType: 'Damage_Default' });
assert(lead.health + lead.shield < health + shield);
step();
assert.equal(shooter.hurtBy, foe.fighters[0]);

// ---- the pilot cannot throw the craft across the battle ----
first.x += 50000;
step(4);
assert(Math.abs(first.x - lead.x) < 2500, 'the battle puts it back');

// ---- what the pilot shoots down counts ----
const prey = twin(foe).fighters.at(-1);
battle.damage(prey, 1e6, { from: lead, damageType: 'Damage_Default' });
assert(prey.dead);
step();
assert.equal(shooter.score.kills, 1);

// ---- a loss: the next craft of the squadron ----
const count = squad.fighters.length;
battle.kill(lead, victim.player);
step(2);
assert.equal(shooter.state, 'dead');
assert.equal(squad.pilot, null);
assert.equal(squad.fighters.length, count - 1);
shooter.deathAt -= 5000;
step(2);
assert(shooter.flying && shooter.me !== first && !shooter.me.dead);
assert.equal(mirror.toW.get(shooter.me), squad.fighters[0].id);
assert(squad.pilot);

// ---- the key gives it back ----
const press = code => {
  const event = { code, target: {}, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, repeat: false, preventDefault() {}, stopImmediatePropagation() {} };
  shooter.keyDown(event);
};
press('KeyV');
assert(!shooter.isOn && !game.squadronPiloting.craft);
assert(!classes.has('space-shooter-on') && !classes.has('ss-fly'));
assert.deepEqual(plain.ui.selection, [own]);
assert.equal(plain.ui.keys.size, 0);
assert.equal(plain.renderer.cameraOverride, null);
step(2);
assert.equal(squad.pilot, null);
assert.equal(mirror.netOwn.size, 0);
execute(battle, battle.players[0], { c: 'move', u: [squad.id], x: 0, y: 0 });
step(30);
assert(!squad.fighters[0].pilot && Math.abs(own.x - squad.x) < 200, 'and the page follows the battle again');

// ---- not somebody else's, nor one that is flown, and a silent page loses it ----
const ask = (player, who, id) => execute(battle, battle.players[player], { c: 'pilot', who, say: [{ k: 'ss-take', id }] });
ask(1, 5, squad.id);
assert.equal(squad.pilot, null);
ask(0, 6, squad.id);
const { pilot } = squad;
assert(pilot);
ask(0, 7, squad.id);
assert.equal(squad.pilot, pilot);
execute(battle, battle.players[1], { c: 'pilot', who: 6, say: [{ k: 'ss-free' }] });
assert.equal(squad.pilot, pilot);
step(320);
assert.equal(squad.pilot, null);

// ---- the last craft lost gives the battle back ----
pilotSquadron(game, [own]);
await until('taken again', () => shooter.isOn);
step(2);
for (const craft of [...squad.fighters]) battle.kill(craft, victim.player);
step(2);
shooter.deathAt -= 5000;
step(2);
assert(!shooter.isOn);
assert.match(messages.at(-1), /squadron is lost/);

// ---- what goes over the network ----
const lock = { galactic: false, game: { landBattle: false }, playing: new Set(battle.players), hostPlayer: battle.players[0] };
const sent = (order, land = false) => acceptsOrder({ ...lock, game: { landBattle: land } }, battle.players[0], order);
if (sent({ c: 'autofire', on: true })) {
  assert(sent({ c: 'pilot', who: 1, say: [{ k: 'ss-pose' }] }));
  assert(!sent({ c: 'pilot', who: 1, say: [{ k: 'ss-cheat' }] }));
  assert(!sent({ c: 'pilot', who: 1, say: Array(40).fill({ k: 'ss-pose' }) }));
  assert(!sent({ c: 'pilot', who: 'x', say: [] }));
  assert(!sent({ c: 'pilot', who: 1, say: [] }, true));
} else assert.fail('the check of orders was asked wrongly');
game.squadronPiloting.dispose();
console.log('squadron piloting: ok');
process.exit(0);
