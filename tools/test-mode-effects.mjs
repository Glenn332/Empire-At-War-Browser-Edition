// Effects, music and sounds of a mode's own (battleeffects.js, flighteffects.js, battlemusic.js, standinsounds.js): what
// the XML asks for, where the engines of a craft are, a script that chooses the music, and sounds only for events
// without one. Without the tags nothing changes.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { rowFor } from '../public/js/game/battleeffects.js';
import { BrokenCraft } from '../public/js/game/brokencraft.js';
import { EngineFlames } from '../public/js/game/engineflames.js';
import { hangOn, nozzlesNow } from '../public/js/game/movingnozzles.js';
import { BattleMusic } from '../public/js/game/battlemusic.js';
import { findNozzles } from '../public/js/game/flighteffects.js';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { addStandIns } from '../public/js/game/standinsounds.js';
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
