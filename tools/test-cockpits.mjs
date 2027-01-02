// Cockpits of a mod's mode (cockpitfiles.js, cockpitpen.js, cockpitscreens.js): which one a craft gets, and the screens
// their scripts draw. A script can only draw, leaves the random numbers of the battle alone and is stopped by an error.
import assert from 'node:assert/strict';
import { cockpitFor, loadCockpits, readCockpits } from '../public/js/game/cockpitfiles.js';
import * as THREE from 'three';
import { CockpitParts } from '../public/js/game/cockpitparts.js';
import { CockpitControls } from '../public/js/game/cockpitcontrols.js';
import { CockpitPen } from '../public/js/game/cockpitpen.js';
import { addPieces, cutPieces } from '../public/js/game/cockpitpieces.js';
import { CockpitScreens } from '../public/js/game/cockpitscreens.js';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { loadFengari } from '../public/js/lua.js';
import { seedSim, simRandomState } from '../public/js/game/simrandom.js';

// ---- which cockpit ----
const FILE = `<Cockpits><Eye Ahead="0.5" Up="9" />
  <Cockpit Name="Bomber"><Model>B.alo</Model><Name_Has>TIE+*BOMBER*</Name_Has></Cockpit>
  <Cockpit Name="Tie"><Model>T.alo</Model><Units>Odd_One</Units><Name_Has>TIE</Name_Has>
    <Screen Mesh="Screen_1" Script="Cockpits/Radar.lua" Width="99999" Rate="500" /><Screen Mesh="NONE" /></Cockpit>
  <Cockpit Name="Hero"><Model>H.alo</Model><Flown_As Faction="Empire" Hero="Yes" /></Cockpit>
  <Cockpit Name="Usual"><Model>U.alo</Model><Default>Yes</Default></Cockpit>
  <Cockpit Name="Without_Model"><Units>Lost</Units></Cockpit>
</Cockpits>`;
const book = readCockpits(FILE);
assert.deepEqual(book.eye, { ahead: 0.5, up: 2 });
assert.equal(book.list.length, 4);
assert.deepEqual(book.list[1].screens, [{ mesh: 'SCREEN_1', script: 'COCKPITS/RADAR', width: 1024, height: 256, rate: 30 }]);
const type = (name, faction = 'Rebel', hero = false) => ({ name, list: () => [faction], categories: () => new Set(['FIGHTER']), bool: () => hero });
const chosen = (...of) => cockpitFor(book, type(...of)).name;
assert.equal(chosen('TIE_Fighter_Bomber_2'), 'Bomber', 'both words, in the order of the file');
assert.equal(chosen('TIE_Fighter'), 'Tie');
assert.equal(chosen('Odd_One', 'Empire', true), 'Tie', 'its own name counts first');
assert.equal(chosen('Necktie_Fighter'), 'Usual', 'not a part of another word');
assert.equal(chosen('Someone', 'Empire', true), 'Hero');
assert.equal(chosen('Someone', 'Empire'), 'Usual');
assert.equal(readCockpits('<Other />'), null);
assert.equal(cockpitFor(readCockpits('<Cockpits><Cockpit Name="A"><Model>A.alo</Model></Cockpit></Cockpits>'), type('X')), null, 'none without a default');

// ---- parts that move ----
const [{ parts: rules }] = readCockpits(`<Cockpits><Cockpit Name="A"><Model>A.alo</Model>
  <Moving_Part Bone="Stick" By="pitch" Turn="-10 10" Speed="60" /><Moving_Part Bone="Stick" By="Roll" Axis="X" Turn="-20, 20" Speed="60" />
  <Moving_Part Bone="Lever" By="Throttle" Axis="x" Slide="0.5" Speed="60" /><Moving_Part Bone="Ball" By="Bank" Axis="X" Turn="-180 180" Speed="60" />
  <Moving_Part Bone="None" By="Wind" Turn="5" /><Moving_Part Bone="Still" By="Yaw" /></Cockpit></Cockpits>`).list;
assert.deepEqual(
  rules.map(({ bone, by, axis, turn, slide }) => [bone, by, axis, turn, slide]),
  [
    ['STICK', 'Pitch', 'Y', [-10, 10], null],
    ['STICK', 'Roll', 'X', [-20, 20], null],
    ['LEVER', 'Throttle', 'X', null, [0, 0.5]],
    ['BALL', 'Bank', 'X', [-180, 180], null]
  ]
);
const at = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z],
  bones = [
    { name: 'Root', parent: -1, matrix: at(0, 0, 0) },
    { name: 'Desk', parent: 0, matrix: at(1, 0, 0) },
    { name: 'Stick', parent: 1, matrix: at(0, 0, -2) },
    { name: 'Lever', parent: 0, matrix: at(0, 3, 0) },
    { name: 'Ball', parent: 0, matrix: at(0, 0, 0) }
  ],
  parts = new CockpitParts(rules, bones),
  flown = { ctl: { pitch: 0, roll: 0, yaw: 0 }, throttle: 0, me: { roll: 0 } },
  point = (bone, ...of) =>
    new THREE.Vector3(...of)
      .applyMatrix4(parts.of(bone).group.matrix)
      .toArray()
      .map(value => +value.toFixed(3));
assert.equal(parts.of(1), undefined, 'a bone nothing moves');
parts.move(flown, 0);
assert.deepEqual(
  [point(2, 0, 0, 0), point(3, 0, 0, 0)],
  [
    [1, 0, -2],
    [0, 3, 0]
  ],
  'at rest a part is where its bones are'
);
Object.assign(flown, { ctl: { pitch: 1, roll: 0, yaw: 0 }, throttle: 1 });
for (let i = 0; i < 60; i++) parts.move(flown, 0.1);
assert.deepEqual(
  [point(2, 0, 0, 1), point(3, 0, 0, 0)],
  [
    [+(1 + Math.sin(Math.PI / 18)).toFixed(3), 0, +(Math.cos(Math.PI / 18) - 2).toFixed(3)],
    [0.5, 3, 0]
  ]
);
const lean = () => parts.of(2).group.matrix.elements[8];
flown.ctl.pitch = 0.25;
for (let i = 0; i < 60; i++) parts.move(flown, 0.1);
assert.ok(Math.abs(lean() - Math.sin(Math.PI / 36)) < 1e-3, 'a small turn of the mouse is seen on the stick');
flown.r = { headset: {} };
for (let i = 0; i < 60; i++) parts.move(flown, 0.1);
assert.ok(Math.abs(lean() - Math.sin(Math.PI / 72)) < 1e-3, 'in a headset it stays with the hand');
flown.me.roll = Math.PI * 0.99;
for (let i = 0; i < 60; i++) parts.move(flown, 0.1);
flown.me.roll = -Math.PI * 0.99;
parts.move(flown, 0.005);
assert.ok(point(4, 0, 0, 1)[2] < -0.99, 'a level ball does not spin round when the craft passes upside down');

// ---- parts cut out of a model, and hands that use them ----
const [desk, bare] = readCockpits(`<Cockpits>
  <Every_Cockpit><Piece Name="Stick" Box="1.2 -0.2 0.2 0.8 0.2 -1" Pivot="1 0 -1" /><Piece Name="Knob" Box="0.9 1.9 -0.1 1.1 2.1 0.1" /><Piece Name="Gone" Box="5 5 5 6 6 6" />
    <Moving_Part Bone="Gone" By="Yaw" Turn="5" /><Control Bone="Stick" Use="stick" /><Control Bone="Knob" Use="Button" Action="power_shields" Depth="0.005" /><Control Bone="Gone" Use="Throttle" /></Every_Cockpit>
  <Cockpit Name="Desk"><Model>D.alo</Model><Piece Name="Stick" Box="0.9 -0.1 -1 1.1 0.1 0" /></Cockpit>
  <Cockpit Name="Bare"><Model>E.alo</Model></Cockpit></Cockpits>`).list;
assert.deepEqual([desk.pieces.length, desk.pieces[0].pivot.map(value => +value.toFixed(3)), bare.pieces[0].pivot], [3, [1, 0, -0.5], [1, 0, -1]], 'its own piece comes first');
assert.equal(desk.controls[1].action, 'Power_Shields');
// two flat shapes across the view and a third that is only partly in a box
const plate = (x, y, z, size) => [x, y - size, z - size, x, y + size, z - size, x, y, z + size],
  pos = new Float32Array([...plate(1, 0, -0.5, 0.05), ...plate(1, 2, 0, 0.05), ...plate(1, 0, 0, 0.5)]),
  model = { bones: [{ name: 'Root', parent: -1 }], meshes: [{ name: 'All', bone: 0, subs: [{ material: {}, geometry: { vertices: { pos }, indices: new Uint16Array([0, 1, 2, 3, 4, 5, 6, 7, 8]), nVerts: 9 } }] }] },
  cutOut = cutPieces(model, bare.pieces);
assert.deepEqual(cutOut.bones.map(({ name }) => name), ['Root', 'STICK', 'KNOB']);
assert.deepEqual(cutOut.meshes.map(({ bone, subs }) => [bone, subs[0].geometry.nVerts]), [[0, 3], [1, 3], [2, 3]]);
assert.equal(model.meshes[0].subs[0].geometry.indices.length, 9, 'the model itself stays whole');
assert.equal(cutPieces(model, bare.pieces, () => true).meshes[0], model.meshes[0], 'a screen is left alone');
// one from another model, where this one has none
const [{ pieces: lent }] = readCockpits(`<Cockpits><Cockpit Name="Lent"><Model>F.alo</Model>
  <Piece Name="Lever" From="D.alo" Box="0.9 1.9 -0.1 1.1 2.1 0.1" Pivot="1 2 0" At="0.5 0 -1" Texture="Own.dds" /><Piece Name="Lever" From="D.alo" Box="0.9 -0.1 -1 1.1 0.1 0" Pivot="1 2 0" At="0.5 0 -1" />
  <Piece Name="Other" From="Lost.alo" Box="0 0 0 1 1 1" /></Cockpit></Cockpits>`).list,
  empty = { bones: [{ name: 'Root', parent: -1 }], meshes: [] },
  added = addPieces(empty, lent, name => (name === 'D.alo' ? model : null));
assert.deepEqual(added.bones.map(({ name }) => name), ['Root', 'LEVER'], 'two lines of one name are one part');
assert.deepEqual([added.bones[1].matrix[3], added.bones[1].matrix[7], added.bones[1].matrix[11]], [1.5, 2, -1]);
assert.deepEqual(added.meshes.map(({ bone, subs }) => [bone, subs[0].geometry.nVerts, subs[0].material.params?.BaseTexture]).sort(), [[1, 3, 'Own.dds'], [1, 3, undefined]].sort());
const other = addPieces({ bones: [{ name: 'LEVER', parent: -1, matrix: [1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0] }], meshes: [] }, lent.slice(0, 1), () => model),
  place = other.meshes[0].subs[0].geometry.vertices.pos;
assert.deepEqual([other.bones.length, +place[0].toFixed(3), +((place[1] + place[4]) / 2).toFixed(3)], [1, 0.5, 2], 'added to a part that is there, at its own place');
assert.equal(empty.meshes.length + Object.keys(model.meshes[0].subs[0].material).length, 0, 'neither model changes');
const quiet = console.warn;
console.warn = text => assert.fail(text);
const used = new CockpitParts(bare.parts, cutOut.bones, [...bare.controls, ...bare.pieces.map(({ name, isShared }) => ({ bone: name, isShared }))]);
console.warn = quiet;
for (const { bone, subs } of cutOut.meshes.slice(1)) {
  const shape = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(subs[0].geometry.vertices.pos, 3));
  used.of(bone).group.add(new THREE.Mesh(shape));
}
const controls = new CockpitControls(bare.controls, used, new THREE.Group()),
  spot = (...of) => new THREE.Vector3(...of),
  done = [],
  finger = (x, y = 2) => controls.press([['hand', spot(x, y, 0)]], ({ action }) => done.push('+' + action), ({ action }) => done.push('-' + action));
assert.deepEqual(controls.list.map(({ bone }) => bone), ['STICK', 'KNOB']);
assert.equal(controls.grab(spot(0.5, 0, -0.5)), null, 'too far away');
assert.equal(controls.grab(spot(1, 2, 0)), null, 'a button is not held');
const held = controls.grab(spot(0.95, 0, -0.5));
assert.equal(held.control.bone, 'STICK');
assert.deepEqual(controls.lean(held, spot(0.95, -1, -0.5)), [1, 0], 'to the right');
assert.ok(controls.lean(held, spot(0.97, 0, -0.5))[1] > 0.1, 'pushed ahead the nose goes down');
finger(1.01);
finger(1.03);
assert.deepEqual(done, [], 'not from behind');
finger(0.9);
finger(0.97);
finger(1.01);
finger(1.02);
assert.deepEqual(done, ['+Power_Shields'], 'once for each push');
assert.equal(used.named('KNOB').pushed, 0.005);
finger(0.97);
finger(1.01, 2.2);
assert.deepEqual(done, ['+Power_Shields', '-Power_Shields']);
assert.equal(used.named('KNOB').pushed, 0);

// ---- a mode without them reads no file ----
globalThis.fetch = () => assert.fail('nothing is read');
const [mode] = readGameModes('<Game_Modes><Game_Mode Name="A"><Direct_Control>Yes</Direct_Control></Game_Mode></Game_Modes>');
assert.equal(mode.cockpits, '');
assert.equal(await loadCockpits(mode), null);
assert.equal(await loadCockpits({ name: 'A', cockpits: '../../Secret' }), null, 'only from its own folder');

// ---- the pen ----
function recorder() {
  const calls = [];
  const gradient = { addColorStop: (...stop) => calls.push(['stop', ...stop]) };
  const context = new Proxy({}, {
    get: (own, name) => (name in own ? own[name] : (...values) => (calls.push([name, ...values]), String(name).startsWith('create') ? gradient : undefined))
  });
  return { calls, context };
}
const { calls, context } = recorder(),
  pen = new CockpitPen(context, 64, 32),
  draw = pen.functions(),
  drawn = action => (calls.splice(0), action(), calls.splice(0));
assert.deepEqual(drawn(() => draw.Draw_Lines(1, 2, 3, NaN)), [['beginPath'], ['lineTo', 1, 2], ['lineTo', 3, 0], ['stroke']]);
assert.deepEqual(drawn(() => draw.Fill_Box('a', 1, 2, 3)), [['fillRect', 0, 1, 2, 3]]);
assert.throws(() => draw.Set_Font('Comic'), /no font/);
draw.Restore();
assert.throws(() => { for (;;) draw.Save(); }, /Restore/);
assert.equal(drawn(() => pen.begin()).filter(([name]) => name === 'restore').length, 32, 'every drawing starts fresh');

// ---- the screens and their scripts ----
const fengari = await loadFengari();
globalThis.document = { createElement: () => ({ getContext: () => recorder().context }) };
const warnings = [];
console.warn = text => warnings.push(String(text));
const screen = script => ({ mesh: script, script, width: 64, height: 32, rate: 10 });
const cockpit = { name: 'Tie', screens: ['GOOD', 'BAD', 'ENDLESS', 'MISSING'].map(screen) };
const sources = new Map([
  ['GOOD', 'require("Shared") function Draw_Screen(Pen) count = (count or 0) + 1 seen = Pen.Get_Cockpit() .. Pen.Get_Mesh() .. Shared math.random() reach = tostring(Battle) .. tostring(io) end'],
  ['SHARED', 'Shared = "!"'],
  ['BAD', 'function Draw_Screen(Pen) Pen.No_Such_Thing() end'],
  ['ENDLESS', 'function Draw_Screen(Pen) while true do end end']
]);
const screens = new CockpitScreens({}, new Set(cockpit.screens.map(each => each.script)), fengari, sources);
assert(warnings.some(text => /MISSING was not found/.test(text)));
const pictures = screens.use(cockpit);
assert.deepEqual([...pictures.keys()], ['GOOD', 'BAD', 'ENDLESS']);
seedSim(3);
const before = JSON.stringify(simRandomState());
warnings.length = 0;
screens.draw(1000);
screens.draw(1050);
assert.equal(warnings.length, 2, warnings.join('\n'));
assert.deepEqual([...screens.scripts.running.keys()], ['GOOD'], 'a script with an error is not called again');
screens.draw(1100);
assert.equal(JSON.stringify(simRandomState()), before);
const env = screens.scripts.running.get('GOOD');
assert.equal(screens.scripts.vm.run('assert(count == 2 and seen == "TieGOOD!" and reach == "nilnil", tostring(count) .. seen .. reach)', 'check', env), null, 'ten times a second, with nothing of the battle');
screens.close();
assert.equal(screens.open.length, 0);
console.log('cockpits ok');
