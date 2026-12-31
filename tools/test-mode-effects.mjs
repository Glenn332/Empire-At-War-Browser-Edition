// Effects, music and sounds of a mode's own (battleeffects.js, flighteffects.js, battlemusic.js, standinsounds.js): what
// the XML asks for, where the engines of a craft are, a script that chooses the music, and sounds only for events
// without one. Without the tags nothing changes.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { rowFor } from '../public/js/game/battleeffects.js';
import { BrokenCraft } from '../public/js/game/brokencraft.js';
import { drawnSolidOf, nearestOn } from '../public/js/game/collmesh.js';
import { CraftBlasts } from '../public/js/game/craftblasts.js';
import { EffectCards } from '../public/js/game/effectcards.js';
import { EngineFlames } from '../public/js/game/engineflames.js';
import { LostEngines } from '../public/js/game/lostengines.js';
import { hangOn, nozzlesNow } from '../public/js/game/movingnozzles.js';
import { HullMarks } from '../public/js/game/hullmarks.js';
import { BattleMusic } from '../public/js/game/battlemusic.js';
import { findNozzles } from '../public/js/game/flighteffects.js';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { addStandIns } from '../public/js/game/standinsounds.js';
import { tipsAmong, WingVapor } from '../public/js/game/wingvapor.js';
import { db, ObjType } from '../public/js/gamedata.js';
import { loadFengari } from '../public/js/lua.js';
import { SNIPPETS } from '../public/js/moddocsdata.js';

// ---- the XML ----
const [full, plain] = readGameModes(`<Game_Modes>
  <Game_Mode Name="A"><Direct_Control>Yes</Direct_Control>
    <Battle_Effects Picture="Shots.tga">
      <Explosions Small="P_A" Huge_From="200" />
      <Shots><Shot Shots="GREEN" Color="0 1 0" /><Shot Shots="RED" Color="wrong" /></Shots>
      <Engine_Glow><Craft Types="X-WING" Color="1 0 0" /><Craft Types="TIE" Engines="-3 0.5 0, -4 0 1, nonsense" /></Engine_Glow>
    </Battle_Effects>
    <Battle_Music>Battle_Music/Mine</Battle_Music>
    <Stand_In_Sounds><Sound Event="My_Event" Files="A.wav B.wav" Volume="40" /><Sound Event="No_Files" /></Stand_In_Sounds>
  </Game_Mode>
  <Game_Mode Name="B"><Direct_Control>Yes</Direct_Control></Game_Mode>
</Game_Modes>`);
assert.equal(plain.battleEffects, null);
assert.equal(plain.battleMusic, '');
assert.deepEqual(plain.standIns, []);
const { battleEffects: effects } = full;
assert.deepEqual(Object.keys(effects).sort(), ['Engine_Glow', 'Explosions', 'Shots', 'picture']);
assert.deepEqual(effects.Explosions, { small: 'P_A', large: 'P_A', huge: 'P_A', hugeFrom: 200 });
assert.deepEqual(effects.Shots.colors.map(row => row.color), [[0, 1, 0]]);
const tie = rowFor(effects.Engine_Glow.craft, 'TIE_FIGHTER');
assert.deepEqual(tie.engines, [{ x: -3, y: 0.5, z: 0 }, { x: -3, y: -0.5, z: 0 }, { x: -4, y: 0, z: 1 }]);
assert.equal(rowFor(effects.Engine_Glow.craft, 'A-WING'), undefined);

// ---- craft that go to pieces ----
{
  const effectsOf = row =>
    readGameModes(
      `<Game_Modes><Game_Mode Name="A"><Direct_Control>Yes</Direct_Control><Battle_Effects>${row}</Battle_Effects></Game_Mode></Game_Modes>`
    )[0].battleEffects;
  assert.equal(effectsOf('<Dust />').Broken_Craft, undefined);
  assert.deepEqual(effectsOf('<Broken_Craft />').Broken_Craft, { pieces: 4, seconds: 4, fire: '', wings: false });
  assert.deepEqual(effectsOf('<Broken_Craft Pieces="90" Seconds="2" Fire="P_F" />').Broken_Craft, {
    pieces: 8,
    seconds: 2,
    fire: 'P_F',
    wings: false
  });

  const scene = new THREE.Scene(),
    fires = [],
    particles = {
      state: () => 'ready',
      spawn: (name, frame) => (fires.push(frame), { release: () => fires.splice(fires.indexOf(frame), 1) })
    },
    broken = new BrokenCraft(
      { scene, camera: { position: new THREE.Vector3() }, fxParticles: particles },
      { pieces: 2, seconds: 2, fire: 'P_F' }
    ),
    half = x => ({ group: new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2))).translateX(x), r: 1 }),
    unit = { type: { name: 'X' }, player: { id: 1 }, scale: 2, visualRadius: 10, obj: new THREE.Group() };
  broken.hulls.set('X 1', [half(-3), half(3)]);
  assert(broken.begin(unit, { x: 100, y: 0, z: 0 }));
  assert.deepEqual(
    scene.children.map(piece => piece.position.x),
    [-6, 6],
    'its pieces are where the hull was'
  );
  for (let i = 0; i < 30; i++) broken.step(1 / 30);
  assert(scene.children.every(piece => piece.position.x > 60) && fires.length === 2, 'they keep its way and burn');
  for (let i = 0; i < 40; i++) broken.step(1 / 30);
  assert.deepEqual([scene.children.length, fires.length], [0, 0], 'and are gone after their time');
  unit.obj.position.x = 9000;
  assert.equal(broken.begin(unit, { x: 0, y: 0, z: 0 }), false, 'nothing is done for one far off');
}

// ---- flames at the engines ----
{
  const flamesOf = row =>
    readGameModes(
      `<Game_Modes><Game_Mode Name="A"><Direct_Control>Yes</Direct_Control><Battle_Effects>${row}</Battle_Effects></Game_Mode></Game_Modes>`
    )[0].battleEffects.Engine_Flames;
  assert.equal(flamesOf('<Dust />'), undefined);
  assert.deepEqual(flamesOf('<Engine_Flames />'), {
    usual: { color: [0.55, 0.8, 1], length: 1, boost: 2.5, glow: 1.6, boostGlow: 0.4, idle: 0.36, fire: '' },
    craft: []
  });
  const { craft } = flamesOf(
    '<Engine_Flames Length="2" Boost_Glow="1" Idle="0.6"><Craft Types="FALCON" Color="1 1 1" Idle="7" Engines="-6 0 0.5 9 1" /></Engine_Flames>'
  );
  assert.deepEqual(
    [craft[0].length, craft[0].boost, craft[0].boostGlow, craft[0].idle, craft[0].engines],
    [2, 2.5, 1, 1, [{ x: -6, y: 0, z: 0.5, wide: 4.5, tall: 0.5 }]],
    'a row takes what it leaves out from the tag'
  );

  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(),
    flames = new EngineFlames({ scene, camera, height: 1080 }),
    unit = { id: 1, isFighter: true, speed: 0, maxSpeed: 100, health: 1, maxHealth: 1, visualRadius: 10 },
    place = (x, y, z) => ({ x: x + 50, y, z }),
    look = { color: [1, 0, 0], length: 1, boost: 3, glow: 1.6, boostGlow: 0.9, idle: 0.36 },
    nozzles = [
      { x: -5, y: 1, z: 0 },
      { x: -5, y: -1, z: 0 }
    ],
    drawn = (speed, asked) => {
      unit.speed = speed;
      for (let i = 0; i < 60; i++) {
        flames.begin(1 / 30);
        flames.draw(unit, nozzles, look, place, asked, false);
        flames.end();
      }
      const [, back, , tint, looks] = flames.fields;
      return {
        count: flames.mesh.geometry.instanceCount,
        long: back.getW(0),
        bright: tint.getW(0),
        way: back.getX(0),
        glow: looks.getZ(0)
      };
    },
    slow = drawn(0),
    fast = drawn(100),
    boosted = drawn(100, { throttle: 1, boost: 1 });
  assert.equal(slow.count, 2);
  assert(slow.bright > 0.3 && slow.long === 0 && slow.way === -1, 'an engine at rest glows without a flame');
  assert(fast.bright > slow.bright && fast.long > 0 && boosted.long > fast.long * 1.5, 'and burns brighter and longer with the speed');
  assert(Math.abs(fast.glow - 1.6) < 1e-4 && boosted.glow > 2, 'the glow grows in a boost');
  // the camera looks down, against z
  const away = z => flames.isBehind({ x: 0, y: 0, z, visualRadius: 10 });
  assert.deepEqual([away(-500), away(60), away(500)], [false, false, true], 'only a craft well behind the camera is left out');
  const wasFast = flames.workOf(unit).thrust;
  unit.speed = 0;
  flames.begin(1);
  assert(wasFast > 0.9 && flames.workOf(unit).thrust === 0, 'one that comes back into view burns as it flies then');
  camera.position.set(90000, 0, 0);
  assert.equal(drawn(100).count, 1, 'far off all engines of a craft are one light');
  flames.dispose();
  assert.equal(scene.children.length, 0);
}

// ---- engines of a ship that are shot away ----
{
  const fires = [],
    particles = {
      systems: [],
      state: () => 'ready',
      spawn: (name, follow, { scale }) => {
        const fire = { name, scale, frame: {} };
        follow(fire.frame);
        fires.push(fire);
        return { release: () => fires.splice(fires.indexOf(fire), 1) };
      }
    },
    flight = {
      eye: { x: 0, y: 0, z: 0 },
      renderer: { fxParticles: particles },
      atPlaces: (unit, places, use) => places.forEach(({ x, y, z }, i) => use({ x: unit.x + x, y: unit.y + y, z }, i))
    },
    engines = new LostEngines(flight),
    hardpoint = (kind, y) => ({ kind, alive: true, local: { x: -90, y, z: 0 }, unit: { id: 7 } }),
    left = hardpoint('HARD_POINT_ENGINE', 30),
    right = hardpoint('HARD_POINT_ENGINE', -30),
    ship = { id: 7, x: 500, y: 0, z: 0, heading: 0, visualRadius: 200, hardpoints: [hardpoint('HARD_POINT_WEAPON_LASER', 0), left, right] },
    nozzles = [40, 20, -20, -40].map(y => ({ x: -100, y, z: 0 })),
    shown = fire => {
      const working = engines.working(ship, nozzles, fire);
      engines.end();
      return working.map(({ y }) => y);
    };
  assert.equal(engines.working({ x: 0, y: 0 }, nozzles, 'P_F'), nozzles, 'a craft without hardpoints has all of them');
  assert.deepEqual([shown('P_F'), fires.length], [[40, 20, -20, -40], 0]);
  left.alive = false;
  assert.deepEqual([shown(''), fires.length], [[-20, -40], 0], 'those of a lost hardpoint are dark');
  shown('P_F');
  assert.deepEqual(
    fires.map(({ name, scale, frame }) => [name, scale, frame.x, frame.y]),
    [
      ['P_F', 4, 400, 40],
      ['P_F', 4, 400, 20]
    ],
    'and burn'
  );
  shown('P_F');
  assert.equal(fires.length, 2, 'each once');
  right.alive = false;
  assert.deepEqual([shown('P_F'), fires.length], [[], 3], 'three on a ship at most');
  left.alive = right.alive = true;
  assert.deepEqual([shown('P_F').length, fires.length], [4, 0], 'none once they are repaired');
  left.alive = false;
  shown('P_F');
  engines.end();
  assert.equal(fires.length, 0, 'none when the ship is gone');
  shown('P_F');
  engines.dispose();
  assert.equal(fires.length, 0);
}

// ---- engines on wings that open ----
{
  const root = new THREE.Group(),
    wing = new THREE.Group(),
    unit = {
      scale: 2,
      model: { root },
      modelMatrix: (node, out) => (root.updateWorldMatrix(true, true), out.copy(root.matrixWorld).invert().multiply(node.matrixWorld))
    },
    round = ({ x, y, z }) => [x, y, z].map(value => Math.round(value * 1000) / 1000 + 0);
  root.position.set(500, 0, 0);
  wing.position.set(1, 0, 0);
  root.add(wing);
  const nozzles = [hangOn(wing, { x: -8, y: 6, z: 0 }, unit), { x: -8, y: 0, z: 1 }];
  assert.deepEqual(
    nozzlesNow(nozzles, unit).map(round),
    [
      [-8, 6, 0],
      [-8, 0, 1]
    ],
    'at first they are where they were found'
  );
  wing.rotation.y = -Math.PI / 2;
  assert.deepEqual(
    nozzlesNow(nozzles, unit).map(round),
    [
      [-8, 2, 4],
      [-8, 0, 1]
    ],
    'and then where the wing takes them'
  );
}

// ---- marks on the hull of a ship ----
{
  const marksOf = row =>
    readGameModes(
      `<Game_Modes><Game_Mode Name="A"><Direct_Control>Yes</Direct_Control><Battle_Effects>${row}</Battle_Effects></Game_Mode></Game_Modes>`
    )[0].battleEffects.Hull_Marks;
  assert.equal(marksOf('<Dust />'), undefined);
  const { rows } = marksOf('<Hull_Marks><Hull_Mark Shots="TORPEDO" /><Hull_Mark Shots="TURBO" Size="wrong" Seconds="0" /></Hull_Marks>');
  assert.deepEqual(
    rows.map(({ size, seconds }) => [size, seconds]),
    [
      [40, 45],
      [40, 1]
    ]
  );
  assert.deepEqual(rows[0].color, [1, 0.62, 0.25]);

  // a hull of 20 by 60 by 10, the corners of each side going round it as in the game's models
  const box = new THREE.BoxGeometry(20, 60, 10),
    model = {
      bones: [{ parent: -1 }],
      meshes: [
        {
          name: 'HULL',
          bone: 0,
          subs: [{ geometry: { nVerts: 24, vertices: { pos: box.attributes.position.array }, indices: box.index.array } }]
        }
      ]
    },
    near = nearestOn(drawnSolidOf(model), 14, 5, 2, 10);
  assert.deepEqual([near.x, near.y, near.z, near.away], [10, 5, 2, 4]);
  assert.equal(nearestOn(drawnSolidOf(model), 14, 5, 2, 3), null, 'nothing that near');
  const corner = nearestOn(drawnSolidOf(model), 13, 34, 5, 10);
  assert.deepEqual([corner.x, corner.y, corner.z, corner.away], [10, 30, 5, 5], 'on an edge');

  const scene = new THREE.Scene(),
    cards = new EffectCards(scene),
    marks = new HullMarks(rows, () => model),
    obj = new THREE.Group(),
    ship = { x: 100, y: 0, z: 0, scale: 2, hitRadius: 60, type: { name: 'S' }, obj },
    eye = new THREE.Vector3(100, 200, 0),
    shown = seconds => {
      marks.step(seconds, eye, cards);
      cards.end();
      return [cards.smoke, cards.fire].map(batch => batch.geometry.instanceCount);
    };
  obj.position.set(100, 0, 0);
  obj.scale.setScalar(2);
  obj.updateMatrix();
  marks.struck([ship], 124, 10, 0, 'LASER_GREEN');
  marks.struck([{ ...ship, isFighter: true }], 124, 10, 0, 'PROTON_TORPEDO');
  assert.deepEqual(shown(0), [0, 0], 'none from other shots, or on craft');
  marks.struck([ship], 124, 10, 0, 'PROTON_TORPEDO');
  assert.deepEqual(shown(0.1), [1, 2], 'a scorch that glows');
  const [center, , , way] = cards.smoke.fields;
  assert(Math.abs(center.getX(0) - 121.6) < 1e-3 && way.getX(0) === 1 && way.getW(0) === 2, 'it lies on the outside of the hull');
  obj.position.x = 300;
  obj.updateMatrix();
  assert.deepEqual(shown(20), [1, 0], 'later it is cold');
  assert(Math.abs(center.getX(0) - 321.6) < 1e-3, 'and has gone with the ship');
  assert.deepEqual(shown(30), [0, 0]);
  cards.dispose();
  assert.equal(scene.children.length, 0);
}

// ---- how craft go ----
{
  const blastsOf = row =>
    readGameModes(
      `<Game_Modes><Game_Mode Name="A"><Direct_Control>Yes</Direct_Control><Battle_Effects>${row}</Battle_Effects></Game_Mode></Game_Modes>`
    )[0].battleEffects.Craft_Blasts;
  assert.equal(blastsOf('<Dust />'), undefined);
  const { usual, craft } = blastsOf('<Craft_Blasts Seconds="3"><Craft Types="TIE" Sparks="22" Color="1 0 0" Blasts="90" /></Craft_Blasts>');
  assert.deepEqual([usual.color, usual.sparks, usual.seconds, usual.blasts, usual.arcs], [[1, 0.62, 0.24], 16, 3, 0, null]);
  assert.deepEqual(
    [craft[0].sparks, craft[0].seconds, craft[0].blasts, craft[0].cool],
    [22, 3, 6, [0.6, 0, 0]],
    'a row has what it leaves out from the others'
  );

  const scene = new THREE.Scene(),
    cards = new EffectCards(scene),
    blasts = new CraftBlasts(() => usual),
    unit = { type: { name: 'A' }, visualRadius: 8 },
    way = { x: 50, y: 0, z: 0 },
    eye = { x: 0, y: -80, z: 100 },
    drawn = (seconds, more) => {
      blasts.step(seconds, { eye, cards, ...more });
      cards.end();
      return [cards.smoke, cards.fire].map(batch => batch.geometry.instanceCount);
    };
  // the blast the battle tells of first is not drawn when it was of a craft, and is when it was not
  const shown = [];
  blasts.hold({ x: 0, y: 0, z: 100 }, () => shown.push('craft'));
  blasts.begin(unit, way, { x: 0, y: 0, z: 100 });
  blasts.hold({ x: 900, y: 0, z: 100 }, () => shown.push('ship'));
  const first = drawn(0.05);
  assert(first[1] > 40, 'a flash, fire and sparks: ' + first);
  assert.deepEqual(shown, ['ship']);
  const [smoke, fire] = drawn(0.9);
  assert(smoke > 10 && fire < 20, 'then smoke');
  assert.deepEqual(drawn(4), [0, 0], 'and nothing of it stays');
  // the share of flashes a player wants
  const bright = flashes => {
    blasts.blasts.length = 0;
    blasts.begin(unit, way, { x: 0, y: 0, z: 100 });
    return drawn(0.01, { flashes })[1];
  };
  assert(bright(0) < bright(1), 'a player can turn flashes off');
  // over land: down on the ground it burns on, on water it does not
  const ground = wet => ({ surfaceAt: () => 95, waterAt: () => (wet ? 95 : -Infinity) });
  blasts.blasts.length = 0;
  blasts.begin(unit, way, { x: 0, y: 0, z: 96 }, ground(false));
  assert(drawn(4, { ground: ground(false) })[0] > 0);
  blasts.blasts.length = 0;
  blasts.begin(unit, way, { x: 0, y: 0, z: 96 }, ground(true));
  assert.deepEqual(drawn(5, { ground: ground(true) }), [0, 0]);
  // a trail behind a piece, and behind a craft that spins away
  const piece = { piece: { position: new THREE.Vector3(0, 0, 100) }, size: 4, craft: 8, look: usual, isDown: false, life: 4, age: 0, way };
  for (let i = 0; i < 20; i++) {
    piece.age += 0.02;
    piece.piece.position.x += 1;
    drawn(0.02, { pieces: [piece] });
  }
  assert(drawn(0, { pieces: [piece] })[0] > 5, 'smoke hangs behind it');
  const holder = new THREE.Group();
  holder.position.set(0, 0, 100);
  scene.add(holder);
  blasts.follow(holder, unit);
  for (let i = 0; i < 10; i++) {
    holder.position.x += 3;
    drawn(0.05);
  }
  scene.remove(holder);
  assert(drawn(0.05)[0] > 5);
  assert.deepEqual(drawn(2), [0, 0], 'its trail goes after it');
  cards.dispose();
}

// ---- vapor off the wings ----
{
  const vaporOf = row =>
    readGameModes(
      `<Game_Modes><Game_Mode Name="A"><Direct_Control>Yes</Direct_Control><Battle_Effects>${row}</Battle_Effects></Game_Mode></Game_Modes>`
    )[0].battleEffects.Wing_Vapor;
  assert.equal(vaporOf('<Dust />'), undefined);
  assert.deepEqual(vaporOf('<Wing_Vapor />'), { seconds: 0.7, color: [1, 1, 1] });
  assert.deepEqual(vaporOf('<Wing_Vapor Seconds="90" Color="wrong" />'), { seconds: 5, color: [1, 1, 1] });
  assert.deepEqual(
    tipsAmong([
      { x: 0, y: 1, z: 0 },
      { x: -2, y: 6, z: 1 },
      { x: -2, y: -6, z: -1 }
    ]),
    [
      { x: -2, y: 6, z: 1 },
      { x: -2, y: -6, z: 1 }
    ],
    'both tips are at the same height'
  );

  const scene = new THREE.Scene(),
    vapor = new WingVapor({ scene, camera: new THREE.PerspectiveCamera() }, { seconds: 0.7, color: [1, 1, 1] }, () => [
      { x: 0, y: 6, z: 0 },
      { x: 0, y: -6, z: 0 }
    ]),
    unit = {
      id: 1,
      isFighter: true,
      heading: 0,
      speed: 100,
      maxSpeed: 100,
      turnRate: 1,
      visualRadius: 8,
      x: 100,
      y: 0,
      z: 0,
      obj: { visible: true }
    },
    place = craft => (x, y, z) => ({ x: craft.x + x, y: craft.y + y, z: craft.z + z }),
    fly = (turn, boosting = null) => {
      for (let i = 0; i < 30; i++) {
        unit.heading += turn / 30;
        unit.x += 100 / 30;
        vapor.step([unit], 1 / 30, place, boosting);
      }
      return vapor.geometry.instanceCount;
    };
  assert.equal(fly(0), 0, 'none in level flight');
  assert(fly(1) > 10, 'some in a hard turn');
  fly(0);
  assert.equal(fly(0), 0, 'and none a while later');
  assert(fly(0, unit) > 10, 'some in a boost');
  unit.x = 9000;
  fly(1);
  assert.equal(fly(1), 0, 'none far off');
  vapor.dispose();
  assert.equal(scene.children.length, 0);
}

// ---- engines on the back of the hull of a craft that marks none ----
// A ball of size 2 in the middle, and wings that reach back to 9. Forward is -y in a model.
function craftOf() {
  const root = new THREE.Group(),
    ball = new THREE.Group(),
    wings = new THREE.Group();
  ball.add(new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4)));
  for (const x of [-6, 6]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.2, 18, 8));
    wing.position.x = x;
    wings.add(wing);
  }
  root.add(ball, wings);
  const modelMatrix = (node, out) => {
    root.updateWorldMatrix(true, true);
    return out.copy(root.matrixWorld).invert().multiply(node.matrixWorld);
  };
  // a part on a bone: its world matrix lags behind the unit, its own does not
  ball.userData.bone = {};
  ball.updateMatrix();
  ball.children[0].matrixWorldAutoUpdate = false;
  ball.children[0].matrixWorld.makeTranslation(500, 500, 0);
  return { scale: 0.5, hitA: 9, hitB: 6, visualRadius: 9, proxies: [], engineGlows: [], modelMatrix, model: { meshByName: new Map([['BALL', ball], ['WINGS', wings]]) } };
}
// a ship whose hidden mesh has a corner for each of its eleven engines
{
  const corners = Array.from({ length: 11 }, (_, i) => [(i % 4) * 3, 0, Math.floor(i / 4) * 3]),
    ship = {
      ...craftOf(),
      scale: 1,
      visualRadius: 40,
      proxies: [{ name: 'PE_ENGINES', bone: new THREE.Group() }],
      proxyPoints: () => corners,
      localOf: () => ({ x: -30, y: 0, z: 0 }),
      modelMatrix: (node, out) => out.identity()
    };
  assert.equal(findNozzles(ship).length, 11, 'each corner is an engine');
}
const guessed = findNozzles(craftOf());
assert.equal(guessed.length, 2);
for (const place of guessed) assert(Math.abs(place.x + 1) < 1e-6 && place.z === 0, 'on the back of the ball, not behind it');
assert.equal(findNozzles(craftOf(), tie.engines), tie.engines);

// ---- the music script ----
const fengari = await loadFengari();
const warnings = [];
console.warn = text => warnings.push(String(text));
const played = [];
const game = {
  audio: { music: null, missingMusic: new Set(['GONE.MP3']), stopMusic() {}, setPlaylist: (...given) => played.push(given) },
  modeDisplay: { values: new Map([['Part', 'Two']]) },
  world: { time: 30, lastViewerCombat: 25 }, human: { factionName: 'REBEL' }, back: 0, resumeModeMusic: () => game.back++
};
const shooter = { state: 'fly', flying: true };
const musicOf = code => new BattleMusic(game, shooter, 'BATTLE_MUSIC/MINE', fengari, new Map([['BATTLE_MUSIC/MINE', code]]));
const music = musicOf(`function Update_Music()
  local state = Music.Get_State()
  if state.Fought == 5 and Music.Get_Value("Part") == "Two" then Music.Play({ "Gone.mp3", "Here.mp3", "More.mp3" }, { Once = true, Fade = 3 }) end
  if Music.Play({ "Gone.mp3" }) then error("a file nobody has") end
end`);
assert.equal(music.step(1000), true);
music.step(1100);
assert.deepEqual(played, [[['Here.mp3', 'More.mp3'], true, true, 3, 0]], 'twice a second, without the files nobody has');
assert.equal(music.resume(), true);
const broken = musicOf('function Update_Music() error("on purpose") end');
assert.equal(broken.step(1000), false, 'the game has its music back');
assert.equal(game.back, 1);
assert(warnings.some(text => text.includes('on purpose')));
// the example of the guide
const faction = new ObjType('Faction', 'REBEL');
faction.props.set('music_event_list_battle', ['Space, Rebel_Battle']);
db.factions?.set?.('REBEL', faction);
const example = musicOf(SNIPPETS['battle-music'].code);
example.step(1000);
assert.equal(example.runs, true, warnings.at(-1));

// ---- sounds only where there are none ----
const there = new ObjType('SFXEvent', 'THERE');
there.props.set('samples', ['Own.wav']);
db.sfx.set('THERE', there);
const remove = addStandIns([...full.standIns, { events: ['THERE'], files: 'Other.wav', volume: 1, distance: 1, most: 1 }]);
assert.equal(db.sfx.get('THERE'), there);
assert.deepEqual(db.sfx.get('MY_EVENT').list('Samples'), ['A.wav', 'B.wav']);
remove();
assert.equal(db.sfx.has('MY_EVENT'), false);
console.log('effects, music and sounds of a mode ok');
