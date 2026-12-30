// The looks a mode gives shots in <Shots> (shotreader.js, shotstyles.js): what the rows may say, which row counts for a
// shot, and what is drawn of it in flight and after it has landed.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readBattleEffects } from '../public/js/game/battleeffects.js';
import { rowFor } from '../public/js/game/effectrows.js';
import { FlightEffects } from '../public/js/game/flighteffects.js';
import { HullTones } from '../public/js/game/hulltones.js';
import { Shot, ShotStore } from '../public/js/game/shots.js';
import { ShotStyles } from '../public/js/game/shotstyles.js';
import { db } from '../public/js/gamedata.js';
import { parseXML } from '../public/js/xml.js';

const effects = readBattleEffects(
  parseXML(`<Battle_Effects>
    <Shots File="My_Shots" Thin_Models="0.4">
      <Shot Shots="SHELL" Game="Other_Game" Color="0 0 1" Length="5" />
      <Shot Shots="SHELL" Color="1 0.5 0" Length="100" Width="10" Glow="20" Core="8" Wake="0.5"><Muzzle Size="30" Seconds="0.4" /></Shot>
      <Shot Shots="BULLET" Color="1 0.5 0.2"><Tracer Wide="2" Long="40" Rounds="3" Apart="50" /></Shot>
      <Shot Shots="ROCKET" Side="EMPIRE" Color="1 0 1" Glow="9" />
      <Shot Shots="ROCKET" Color="1 1 0" Glow="12"><Trail Seconds="2" Width="3" Color="0.5 0.5 0.5" /></Shot>
      <Shot Shots="GREEN" Craft="B-Wing" As="Proj_Red" />
      <Shot Shots="GREEN" Color="0 1 0" />
      <Shot Shots="PLAIN" Length="0" />
      <Hit_Flash Files="BLAST" Size="80" Seconds="0.5" Color="1 0 0" Sparks="24" />
    </Shots>
    <Strikes Hull="P" Above="1"><Strike Shots="SHELL" Size="0.5" /></Strikes>
    <Effect_Sizes><Effect Files="NAVLIGHT" Size="0.05" /><Effect Files="ENGINE" Game="Other_Game" Size="3" /></Effect_Sizes>
  </Battle_Effects>`).child('Battle_Effects')
);
const { Shots: shots } = effects;
assert.equal(shots.file, 'My_Shots');
assert.deepEqual([shots.styles.length, shots.borrowed.length, shots.colors.length, shots.flashes.length], [5, 1, 1, 1], 'a colour alone does not replace a shot');
assert.equal(shots.styles[2].tracer.apart, 50);
assert.deepEqual(shots.styles[1].muzzle.color, [1, 0.5, 0], 'the colour of the shot unless it has its own');
assert.equal(ShotStyles.wanted(undefined), false);
assert.equal(ShotStyles.wanted(readBattleEffects(parseXML('<A><Shots><Shot Shots="X" Color="1 0 0" /></Shots></A>').child('A')).Shots), false);

// ---- the battle around it ----
const red = { name: 'Proj_Red' },
  known = new Map([['Proj_Red', red]]);
db.type = name => known.get(name);
const batchOf = () => ({ lines: [], add(...line) { this.lines.push(line); } });
const sprites = batchOf(),
  bolts = batchOf(),
  light = batchOf();
light.mesh = { material: { uniforms: { depthSpan: { value: { x: 0, y: 0 } }, zScale: { value: 8 } } } };
const drawing = {
  eye: { x: 0, y: 0, z: 0 },
  batch: light,
  renderer: { bolts },
  line: FlightEffects.prototype.line,
  shooter: { liking: { flashes: 1 } }
};
const store = new ShotStore(),
  world = {};
const shotOf = (name, more = {}) => new Shot(store, { def: { name }, x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0, vx: 100, vy: 0, vz: 0, speed: 100, ...more }, 1);
const styles = new ShotStyles(drawing, shots);
const frame = (seconds, ...flying) => {
  sprites.lines.length = bolts.lines.length = light.lines.length = 0;
  styles.begin(world, seconds, null);
  for (const shot of flying) {
    shot.x += shot.vx * seconds;
    shot.age += seconds;
    styles.draw(shot, styles.styleOf(shot), 1 / shot.speed, sprites, bolts);
  }
  styles.end(sprites, bolts);
};

// ---- which row counts ----
const shell = shotOf('Proj_Shell');
assert.equal(styles.styleOf(shell), shots.styles[1], 'not the row of another game');
assert.equal(styles.styleOf(shotOf('Proj_Rocket', { from: { player: { factionName: 'Empire' } } })), shots.styles[3]);
assert.equal(styles.styleOf(shotOf('Proj_Rocket', { from: { player: { factionName: 'Rebel' } } })), shots.styles[4]);
assert.equal(styles.styleOf(shotOf('Proj_Green')), null);
assert.equal(styles.lookOf(shotOf('Proj_Green', { from: { type: { name: 'B-Wing' } } })), red);
const green = shotOf('Proj_Green', { from: { type: { name: 'B-Wing_Mark_II' } } });
assert.equal(styles.lookOf(green), green.def, 'Craft has whole names');
known.set('Other_Game', {});
assert.equal(new ShotStyles(drawing, shots).styleOf(shotOf('Proj_Shell')), shots.styles[0], 'the row of the game that runs');
known.delete('Other_Game');

// ---- a shell: a streak no longer than its way, a flash at the gun, and its path lit until after it lands ----
frame(0.1, shell);
assert.equal(sprites.lines.length, 4, 'glow and core, and those of the flash');
const [streak, path] = bolts.lines;
assert.deepEqual([streak[0], streak[3], streak[6]], [0, 10, 10]);
assert.deepEqual([path[0], path[3], path[6]], [0, 10, 6]);
frame(1.9, shell);
assert.deepEqual([bolts.lines[0][0], bolts.lines[0][3]], [100, 200]);
assert.equal(sprites.lines.length, 2, 'the flash is over');
frame(0.25);
assert.equal(bolts.lines.length, 1);
frame(0.25);
assert.equal(bolts.lines[0][6], 1.5, 'half of the wake is left');
frame(0.3);
assert.equal(bolts.lines.length + styles.tracks.length, 0);

// ---- bullets: each round is a line and its core, and those behind fly on after the first lands ----
const bullet = shotOf('Proj_Bullet');
frame(3, bullet);
assert.equal(light.lines.length, 6);
frame(0.2);
assert.equal(light.lines.length, 4);
frame(2);
assert.equal(styles.bursts.length, 0);

// ---- a trail stays where it was and fades ----
const rocket = shotOf('Proj_Rocket');
for (let i = 0; i < 40; i++) frame(0.1, rocket);
assert(bolts.lines.length >= 19 && bolts.lines.length <= 22);
const [trail] = styles.tracks;
for (let i = 0; i < 22; i++) frame(0.1);
assert.equal(styles.tracks.length, 0);
frame(0.1, shotOf('Proj_Rocket'));
assert.equal(styles.tracks[0].points, trail.points, 'the numbers of an old trail are used again');

// ---- for a player who joined, a shot only has the number of its craft and how long it has flown ----
world.units = [{ id: 7, type: { name: 'B-Wing' }, player: { factionName: 'EMPIRE' } }];
const told = name => ({ def: { name }, x: 200, y: 0, z: 0, vx: 100, vy: 0, vz: 0, speed: 100, age: 0.1, from: 7, style: null, track: null, look: null });
assert.equal(styles.styleOf(told('Proj_Rocket')), shots.styles[3]);
assert.equal(styles.lookOf(told('Proj_Green')), red);
frame(0, told('Proj_Shell'));
assert.deepEqual([bolts.lines[0][0], bolts.lines[0][3]], [190, 200], 'its streak starts at the gun');
frame(1);

// ---- where it lands ----
frame(0);
styles.hit('Big_Blast', 5, 5, 5);
styles.hit('Nothing', 5, 5, 5);
styles.hit('Big_Blast', undefined);
assert.equal(styles.flashes.length, 1);
sprites.lines.length = light.lines.length = 0;
styles.end(sprites, bolts);
assert.deepEqual([sprites.lines.length, light.lines.length], [2, 10]);

// ---- strikes that are too small, and effects on models ----
const played = [];
const flight = Object.assign(Object.create(FlightEffects.prototype), { effects, effectSizes: new Map(), play: (...given) => played.push(given) > 0 });
assert.equal(flight.strike(0, 0, 0, 'Proj_Shell', false, 2), false);
assert.equal(flight.strike(0, 0, 0, 'Proj_Shell', false, 3), true);
assert.equal(played[0][4], 1.5);
assert.equal(flight.effectSize('Unsc_NavLight_Red'), 0.05);
assert.equal(flight.effectSize('Some_Engine'), 1);
assert.equal(rowFor(effects.Effect_Sizes, 'NOTHING'), undefined);

const every = readBattleEffects(parseXML('<A><Strikes Above="1" Ships_Only="Yes"><Strike Shots="SHELL" Size="2" /><Strike Shots="*" /></Strikes></A>').child('A'));
flight.effects = every;
assert.equal(flight.strike(0, 0, 0, 'Proj_Shell', false, 0), false, 'a shot of a craft');
assert.equal(flight.strike(0, 0, 0, 'Whatever', false, 1), false);
assert.equal(flight.strike(0, 0, 0, 'Whatever', false, 1.5), true, '* fits every shot');

// ---- hulls that are too bright: once for each material, and back as they were ----
const { Hull_Tones: toneRows } = readBattleEffects(parseXML('<A><Hull_Tones><Craft Models="SABRE" Tone="0.5" Glow="0.25" /></Hull_Tones></A>').child('A'));
const fills = [];
const plainHull = { userData: {}, uniforms: { diffuse: { value: new THREE.Color(1, 1, 1) }, emissive: { value: new THREE.Color(0.4, 0.4, 0.4) } } },
  modHull = { userData: { modEffect: 'A.fx' }, uniforms: { lightScale: { value: new THREE.Vector4(1, 1, 1, 0.8) }, sw_vc: { state: { toneFill: share => fills.push(share) } } } },
  light2 = { userData: { additive: true }, uniforms: { diffuse: { value: new THREE.Color(1, 1, 1) }, emissive: { value: new THREE.Color(1, 1, 1) } } };
const craftWith = (model, ...materials) => ({ isFighter: true, type: { str: () => model }, obj: { traverse: visit => materials.forEach(material => visit({ material })) } });
const tones = new HullTones(toneRows),
  first = craftWith('My_Sabre.alo', plainHull, light2);
tones.unit(first);
tones.unit(first);
tones.unit(craftWith('My_Sabre.alo', plainHull, modHull));
tones.unit(craftWith('Other.alo', light2));
assert.deepEqual([plainHull.uniforms.diffuse.value.r, plainHull.uniforms.emissive.value.r, light2.uniforms.diffuse.value.r], [0.5, 0.1, 1]);
assert.deepEqual(modHull.uniforms.lightScale.value.toArray(), [0.5, 0.5, 0.5, 0.8]);
tones.dispose();
assert.deepEqual([plainHull.uniforms.diffuse.value.r, plainHull.uniforms.emissive.value.r], [1, 0.4]);
assert.deepEqual(modHull.uniforms.lightScale.value.toArray(), [1, 1, 1, 0.8]);
assert.deepEqual(fills, [0.5, 1]);
console.log('shot styles ok');
