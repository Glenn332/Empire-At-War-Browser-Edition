// What a big space battle costs to draw. A battle is fought and drawn here with the game's own code, without a screen, and the
// work of a frame is counted and not timed, so the result is the same on a slow or a busy computer.
//   --print   shows what was counted
import assert from 'node:assert/strict';
import { setFlagsFromString } from 'node:v8';
import { fileURLToPath } from 'node:url';
import { Session } from 'node:inspector';
import { openGame } from './megfs.mjs';

const SHIPS_A_SIDE = 60,
  STEPS = 300,
  FRAMES_COUNTED = 12,
  TICK = 1 / 30,
  WIDTH = 1280,
  HEIGHT = 800;
const isPrinting = process.argv.includes('--print');

// ---- a page without a screen ----
let seed = 1;
Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
globalThis.ImageData ||= class {
  constructor(data, width, height) {
    if (typeof data === 'number') [data, width, height] = [new Uint8ClampedArray(data * width * 4), data, width];
    Object.assign(this, { data, width, height: height ?? data.length / width / 4 });
  }
};
function makeCanvas(width = 0, height = 0) {
  const canvas = { width, height, clientWidth: width, clientHeight: height, offsetWidth: width, offsetHeight: height, style: {}, drawn: [] };
  const gradient = { addColorStop() {} };
  const methods = {
    canvas,
    drawImage: picture => canvas.drawn.push(picture),
    fillRect: () => canvas.drawn.push('rectangle'),
    getImageData: (x, y, w, h) => new ImageData(w, h),
    createImageData: (w, h) => new ImageData(w, h),
    measureText: () => ({ width: 10 }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    createRadialGradient: () => gradient,
    createLinearGradient: () => gradient
  };
  const context = new Proxy(methods, { get: (target, key) => (key in target ? target[key] : () => {}) });
  return Object.assign(canvas, { getContext: () => context, getBoundingClientRect: () => ({ width, height }), remove() {} });
}
const minimap = makeCanvas(256, 256);
globalThis.window = globalThis;
globalThis.devicePixelRatio = 1;
globalThis.innerWidth = WIDTH;
globalThis.innerHeight = HEIGHT;
globalThis.addEventListener ||= () => {};
globalThis.Element = class {};
globalThis.document = {
  createElement: () => makeCanvas(),
  getElementById: id => (id === 'minimap' ? minimap : null),
  addEventListener() {}
};
// How often each piece of the game's code runs is counted by the JavaScript engine, which must know before it loads the code.
const inspector = new Session();
inspector.connect();
function ask(method, parameters) {
  let answer;
  inspector.post(method, parameters, (error, result) => {
    if (error) throw new Error(method + ': ' + error.message);
    answer = result;
  });
  return answer;
}
ask('Profiler.enable');
ask('Profiler.startPreciseCoverage', { callCount: true, detailed: true });

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]));
  return key ? new Response(new Uint8Array(archive.read(key))) : new Response(null, { status: 404 });
};

const THREE = await import('three');
const { db, loadGameData, spawnList, skirmishStation } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { loadIcons, iconAtlas } = await import('../public/js/icons.js');
await loadIcons();
const S = await import('../public/js/game/sim.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { orderMove } = await import('../public/js/game/orders.js');
const { benchFleet } = await import('../public/js/game/benchfleet.js');
const { SpaceRecorder } = await import('../public/js/game/spacerecord.js');
const { keeper, hookBattle, stepRecord } = await import('../public/js/game/spacebattlehooks.js');
const { SpaceMirror } = await import('../public/js/game/spacemirror.js');
const { Renderer, CameraRig, SpriteBatch, BoltBatch, glowTex, boltTex } = await import('../public/js/game/render.js');
const { Instances } = await import('../public/js/game/instances.js');
const { UI } = await import('../public/js/game/ui.js');
const { ParticleManager } = await import('../public/js/particles.js');
const { LaserBatch } = await import('../public/js/game/laser.js');
const { ShotModels } = await import('../public/js/game/shotmodels.js');
const { Radar } = await import('../public/js/game/radar.js');
const { ControlGroups } = await import('../public/js/game/controlgroups.js');
const { parseXML } = await import('../public/js/xml.js');
const { fetchText } = await import('../public/js/vfs.js');

// ---- the battle, as its thread fights it ----
const mapName = [...archive.index.keys()].find(name => /_MP_SPACE_KUAT\.TED$/.test(name)).split('\\').pop();
const map = await loadMap(mapName, { teams: 2 });
const factions = ['Empire', 'Rebel'],
  models = new Set(),
  seenTypes = new Set();
for (const faction of factions)
  for (const type of [skirmishStation(faction), ...benchFleet(faction)].filter(Boolean))
    for (const needed of [type, ...spawnList(type, 1).map(entry => entry.type), ...type.list('Squadron_Units').map(name => db.type(name))])
      if (needed) S.modelsForType(needed, null, models, seenTypes);
await preloadModels([...models].filter(Boolean));

function makeWorld(fx, audio, headless) {
  const world = new S.World({ scene: new THREE.Scene(), fx, audio, map });
  if (headless) world.modelOpts = { headless };
  world.artReady = () => true;
  world.fog = false;
  factions.forEach((faction, index) => {
    const team = world.addTeam(new S.Team(index, faction)),
      color = new THREE.Color(index ? 0xff0000 : 0x0000ff);
    world.addPlayer(new S.Player(index, team, { human: index === 0, credits: 6000, color })).popCap = 9999;
  });
  world.viewer = world.players[0];
  return world;
}
S.resetEntityIds();
seedSim(4242);
const events = [],
  spawns = [],
  battle = makeWorld(keeper('fx', events), keeper('audio', events), true);
hookBattle(battle, events, spawns);
factions.forEach((faction, index) => {
  const fleet = benchFleet(faction),
    side = index ? 1 : -1;
  for (let i = 0; i < SHIPS_A_SIDE; i++) {
    const x = side * (900 + Math.floor(i / 12) * 230),
      y = ((i % 12) - 5.5) * 230;
    const ship = battle.spawn(fleet[i % fleet.length], battle.players[index], x, y, index ? Math.PI : 0);
    if (ship) orderMove([ship], -side * 3000, y, true);
  }
});
await battle.paths.deterministic?.();
const recorder = new SpaceRecorder(battle);

// ---- the page that shows it ----
// the helper threads: the minimap's takes the icons and gives an empty picture back, the particles' never has any
const askedOfThread = [];
globalThis.OffscreenCanvas = class {
  constructor(width, height) {
    const canvas = makeCanvas(width, height);
    canvas.transferToImageBitmap = () => ({ width, height, close() {} });
    return canvas;
  }
};
globalThis.Worker = class {
  constructor(address) {
    this.isMinimap = /radariconworker/.test(address);
  }
  postMessage(message) {
    if (this.isMinimap) askedOfThread.push(message);
    const data = this.isMinimap ? { id: message.id, image: { close() {} } } : { total: 0, batches: [], dead: [] };
    queueMicrotask(() => this.onmessage?.({ data }));
  }
  terminate() {}
};
const nothing = new Proxy(function () {}, { get: (target, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
const page = makeWorld(nothing, nothing);
const renderer = Object.assign(Object.create(Renderer.prototype), {
  renderer: {},
  scene: page.scene,
  camera: new THREE.PerspectiveCamera(42, WIDTH / HEIGHT, 20, 90000),
  shotFx: [],
  shotStamp: 0,
  flightEffects: null,
  clones: [],
  idlers: [],
  sceneryBillboards: [],
  particles: [],
  texts: [],
  skydomes: [],
  shadowsOn: true,
  width: WIDTH,
  height: HEIGHT,
  overlayRatio: 1,
  overlay: makeCanvas(WIDTH, HEIGHT)
});
renderer.ctx = renderer.overlay.getContext('2d');
renderer.rig = new CameraRig(renderer.camera);
renderer.rig.dist = 4500;
renderer.sprites = new SpriteBatch(6000, glowTex());
renderer.bolts = new BoltBatch(4000, boltTex());
renderer.pills = new LaserBatch(4000, false);
renderer.kites = new LaserBatch(4000, true);
renderer.shotModels = new ShotModels(page.scene);
renderer.fxParticles = new ParticleManager(page.scene);
renderer.updateFog = () => {};
// (everything up to the graphics card)
renderer.draw = function (world) {
  this.gatherInstances(world, this.renderer, this.camera);
  this.releaseInstances();
};

const components = new Map();
for (const group of parseXML(await fetchText('Data/XML/CommandBarComponents.xml')).children)
  for (const component of group.children) if (component.attrs.Name) components.set(component.attrs.Name.toUpperCase(), component);
const game = new Proxy(
  { world: page, renderer, human: page.viewer, hudAssets: { comps: components }, setup: {}, speed: 1, paused: false, observer: false, endScreen: null, ended: false, reveal: false, advisor: undefined, lock: undefined, mirror: null },
  { get: (target, key) => (key in target ? target[key] : nothing) }
);
const mirror = (game.mirror = SpaceMirror.headless(game));
const ui = Object.assign(Object.create(UI.prototype), {
  game,
  world: page,
  r: renderer,
  player: page.viewer,
  selection: [],
  pings: [],
  mouse: { x: 0, y: 0, inside: false },
  groups: new ControlGroups(),
  radar: new Radar(),
  hover: null,
  armed: null
});
await ui.radar.ready;

function step() {
  battle.updateBegin(TICK);
  battle.updateSome(Infinity);
  battle.updateEnd();
  return structuredClone(stepRecord(battle, recorder, spawns, events).message);
}
function drawFrame() {
  renderer.render(page, TICK, context => ui.drawOverlay(context));
}
for (let i = 0; i < STEPS; i++) {
  while (!battle.paths.ready()) await new Promise(resolve => setImmediate(resolve));
  mirror.apply(step());
  if (i > STEPS - 60) drawFrame();
  if (i % 10 === 0) await new Promise(resolve => setImmediate(resolve));
}
const alive = page.units.filter(unit => !unit.dead && unit.obj),
  ships = alive.filter(unit => !unit.isFighter),
  fighters = alive.filter(unit => unit.isFighter),
  shots = page.projectiles;
if (isPrinting) console.log(`${ships.length} ships, ${fighters.length} fighters, ${shots.length} shots`);
assert(ships.length > 50 && fighters.length > 200 && shots.length > 300, 'a big battle is on');

// ---- one layout for all shots and few for the units ----
// The loops over them are several times slower once the objects differ in layout: fields added later and in another order, or an
// object used as the prototype of another.
setFlagsFromString('--allow-natives-syntax');
const isSameLayout = new Function('a', 'b', 'return %HaveSameMap(a, b)');
setFlagsFromString('--no-allow-natives-syntax');
function layoutsOf(objects) {
  const layouts = [];
  for (const object of objects) if (!layouts.some(known => isSameLayout(known, object))) layouts.push(object);
  return layouts.length;
}
function checkLayouts(what, objects, most) {
  const found = layoutsOf(objects);
  if (isPrinting) console.log(`${what}: ${found} layouts (at most ${most})`);
  assert(found <= most, `${objects.length} ${what} have ${found} layouts, at most ${most} are expected`);
}
checkLayouts('shots on the page', shots, 4);
checkLayouts('ships on the page', ships, 4);
checkLayouts('fighters on the page', fighters, 4);
checkLayouts('shots of the battle', battle.projectiles, 4);
checkLayouts('units of the battle', battle.units, 8);

// ---- still ships are drawn from their plans ----
{
  const { drawPlanned } = Instances.prototype;
  let planned = 0;
  Instances.prototype.drawPlanned = function (...given) {
    planned++;
    return drawPlanned.apply(this, given);
  };
  drawFrame();
  Instances.prototype.drawPlanned = drawPlanned;
  const shown = alive.filter(unit => unit.obj.visible && unit.instStamp === renderer.instances.stamp),
    withShadow = shown.filter(unit => renderer.castsShadowInView(unit)),
    withShield = shown.filter(unit => unit.shieldMesh);
  if (isPrinting) console.log(`${planned} of ${shown.length} units in the picture drawn from a plan; ${withShadow.length} cast shadows, ${withShield.length} have shields`);
  assert(withShadow.length > 20 && withShield.length > 20, 'ships with shadows and with shields are in the picture');
  assert(planned > shown.length * 0.8, `only ${planned} of ${shown.length} units are drawn from a plan, the others part by part`);
  for (const [what, units] of Object.entries({ 'cast shadows': withShadow, 'have shields': withShield })) {
    const ready = units.filter(unit => unit.instPlan).length;
    assert(ready > units.length * 0.8, `only ${ready} of the ${units.length} ships that ${what} are drawn from a plan`);
  }
}

// ---- the icons and bars over the units ----
{
  renderer.overlay.drawn.length = 0;
  drawFrame();
  const { drawn } = renderer.overlay,
    shown = page.selectablesInto([]).filter(entity => entity._iconFrame === ui.overlayFrame).length,
    fromAtlas = drawn.filter(picture => picture === iconAtlas()).length;
  if (isPrinting) console.log(`${drawn.length} pictures for ${shown} icons, ${fromAtlas} of them cut from the atlas`);
  assert(shown > 40, 'many icons are in the picture');
  assert.equal(fromAtlas, 0, 'small pieces cut from the big atlas are slow to draw, each is kept as a small picture');
  assert(drawn.length <= shown * 3, `${drawn.length} pictures are drawn for ${shown} icons: at most the icon, its bar and its flag`);
}

// ---- the minimap ----
{
  askedOfThread.length = minimap.drawn.length = 0;
  ui.drawMinimap();
  await new Promise(resolve => setImmediate(resolve));
  const icons = askedOfThread.reduce((sum, message) => sum + message.count, 0);
  if (isPrinting) console.log(`${icons} icons of the minimap painted on its thread, ${minimap.drawn.length} pictures on the page`);
  assert(icons > 300, 'the icons of a big battle are painted on the helper thread');
  assert(minimap.drawn.length < 40, `${minimap.drawn.length} pictures are painted on the page for the minimap`);
}

// ---- the work of a frame ----
function countWork(job) {
  ask('Profiler.takePreciseCoverage'); // (and forgets what ran before)
  const result = job(),
    parts = new Map();
  let total = 0;
  for (const { url, functions } of ask('Profiler.takePreciseCoverage').result) {
    if (!/\/public\//.test(url)) continue;
    for (const { functionName, ranges } of functions) {
      const runs = ranges.reduce((sum, range) => sum + range.count, 0),
        name = `${functionName || '(unnamed)'} in ${url.split('/').pop()}`;
      total += runs;
      parts.set(name, (parts.get(name) || 0) + runs);
    }
  }
  return { result, total, parts };
}
// For each unit and shot of the battle, the pieces of code that may run: about a quarter more than when this was written.
// When a new feature needs more, and the benchmark (play.html?benchmark=300) still runs as fast, raise the number. (Routes
// are left out by taking the middle count: they are looked for now and then, and on a thread of their own in the game.)
const LIMITS = { 'a step of the battle': 375, 'showing the step on the page': 25, 'drawing a frame': 92, 'drawing the minimap': 22 };
const counted = Object.fromEntries(Object.keys(LIMITS).map(what => [what, []]));
for (let i = 0; i < FRAMES_COUNTED; i++) {
  while (!battle.paths.ready()) await new Promise(resolve => setImmediate(resolve));
  const stepped = countWork(step);
  counted['a step of the battle'].push(stepped);
  counted['showing the step on the page'].push(countWork(() => mirror.apply(stepped.result)));
  counted['drawing a frame'].push(countWork(drawFrame));
  counted['drawing the minimap'].push(countWork(() => ui.drawMinimap()));
  await new Promise(resolve => setImmediate(resolve));
}
const entities = page.units.length + page.projectiles.length,
  tooMuch = [];
for (const [what, counts] of Object.entries(counted)) {
  const middle = counts.sort((a, b) => a.total - b.total)[counts.length >> 1],
    each = middle.total / entities,
    most = [...middle.parts].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const report = `${what}: ${each.toFixed(1)} for each unit and shot (at most ${LIMITS[what]}), most of it in\n` + most.map(([name, runs]) => `    ${runs} ${name}`).join('\n');
  if (isPrinting) console.log(report);
  if (each > LIMITS[what]) tooMuch.push(report);
}
assert(!tooMuch.length, 'the game does more work than it did:\n' + tooMuch.join('\n'));
console.log('what a big space battle costs to draw passed');
process.exit(0);
