// Cockpits of a mod's mode (cockpitfiles.js, cockpitpen.js, cockpitscreens.js): which one a craft gets, and the screens
// their scripts draw. A script can only draw, leaves the random numbers of the battle alone and is stopped by an error.
import assert from 'node:assert/strict';
import { cockpitFor, loadCockpits, readCockpits } from '../public/js/game/cockpitfiles.js';
import * as THREE from 'three';
import { CockpitParts } from '../public/js/game/cockpitparts.js';
import { CockpitPen } from '../public/js/game/cockpitpen.js';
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
flown.me.roll = Math.PI * 0.99;
for (let i = 0; i < 60; i++) parts.move(flown, 0.1);
flown.me.roll = -Math.PI * 0.99;
parts.move(flown, 0.005);
assert.ok(point(4, 0, 0, 1)[2] < -0.99, 'a level ball does not spin round when the craft passes upside down');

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
