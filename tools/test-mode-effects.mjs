// Effects, music and sounds of a mode's own (battleeffects.js, flighteffects.js, battlemusic.js, standinsounds.js): what
// the XML asks for, where the engines of a craft are, a script that chooses the music, and sounds only for events
// without one. Without the tags nothing changes.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { rowFor } from '../public/js/game/battleeffects.js';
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
