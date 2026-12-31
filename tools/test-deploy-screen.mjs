// The deploy screen of a mod's own (deployscreen.js): it draws in place of the game's screen and only asks for what is
// chosen, marks answer to the pointer as they lie on the screen, keys and the controller reach the script, and an error
// gives the game's screen back.
import assert from 'node:assert/strict';
import { DeployScreen } from '../public/js/game/deployscreen.js';
import { missilesOffered } from '../public/js/game/craftoffers.js';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { loadFengari } from '../public/js/lua.js';
import { SNIPPETS } from '../public/js/moddocsdata.js';

const modes = readGameModes(`<Game_Modes>
  <Game_Mode Name="A"><Direct_Control>Yes</Direct_Control><Deploy_Screen>Deploy_Screen/Mine</Deploy_Screen></Game_Mode>
  <Game_Mode Name="B"><Direct_Control>Yes</Direct_Control></Game_Mode>
</Game_Modes>`);
assert.deepEqual(modes.map(mode => mode.deployScreen), ['Deploy_Screen/Mine', '']);

// ---- a page with a canvas that keeps count of moves and sizes ----
const texts = [];
function contextOf(canvas) {
  let place = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const kept = [];
  const own = {
    canvas,
    save: () => kept.push(place),
    restore: () => (place = kept.pop() || place),
    setTransform: (a, b, c, d, e, f) => (place = { a, b, c, d, e, f }),
    translate: (x, y) => (place = { ...place, e: place.e + x * place.a, f: place.f + y * place.d }),
    scale: (x, y) => (place = { ...place, a: place.a * x, d: place.d * y }),
    getTransform: () => place,
    measureText: text => ({ width: text.length }),
    fillText: text => texts.push(text)
  };
  return new Proxy(own, { get: (target, name) => (name in target ? target[name] : () => ({ addColorStop() {} })) });
}
const classes = () => {
  const set = new Set();
  return { contains: name => set.has(name), toggle: (name, on) => (on ? set.add(name) : set.delete(name)) };
};
const fengari = await loadFengari(); // before there is a document: it loads as in a page then
globalThis.window = { innerWidth: 800, innerHeight: 600, devicePixelRatio: 2 };
globalThis.document = {
  createElement: () => {
    const canvas = { style: {}, remove() {} };
    canvas.getContext = () => contextOf(canvas);
    return canvas;
  }
};
const warnings = [];
console.warn = text => warnings.push(String(text));

function shooterWith(cands) {
  const shooter = {
    state: 'deploy', cands, pick: null, launched: 0, score: { points: 90, kills: 1, assists: 0, deaths: 2 }, pad: { active: false },
    offers: { mine: cands, points: 40, buyer: { isComing: false }, check: craft => (craft.price > 40 ? { why: 'Points' } : {}) },
    deploy: { classList: classes(), append() {} }, control: {}, setEl: null,
    game: { modeDisplay: { values: new Map([['Starts', 4]]) } },
    choose: craft => (shooter.pick = craft), launch: () => shooter.launched++, sides: () => ({ ours: ['Rebels'] }), tickets: () => ({ ours: 7 }),
    groupOf: craft => craft.section, healthOf: () => 1
  };
  return shooter;
}
const dart = { isOffer: true, name: 'Dart', kind: 'Fighter', text: '', section: 'FIGHTER', price: 0 },
  ace = { ...dart, name: 'Ace', price: 200 };
const screenOf = (shooter, code) => new DeployScreen(shooter, 'MINE', fengari, new Map([['MINE', code]]));
const env = screen => screen.scripts.running.get('MINE');
const check = (screen, code) => assert.equal(screen.scripts.vm.run(code, 'check', env(screen)), null);

// ---- what the script sees and asks for ----
const shooter = shooterWith([dart, ace]),
  screen = screenOf(shooter, `keys = {}
    function Draw_Deploy(Pen)
      Pen.Stretch(2) Pen.Move(10, 20)
      Pen.Mark_Area("Under", 0, 0, 100, 100)
      Pen.Mark_Area("Over", 50, 50, 10, 10)
      Pen.Save() Pen.Clip_Box(0, 100, 50, 10) Pen.Mark_Area("Cut", 0, 90, 80, 15) Pen.Mark_Area("Hidden", 0, 200, 10, 10) Pen.Restore()
      Pen.Mark_Area("Free", 200, 100, 10, 10)
    end
    function On_Press(name) pressed = name end
    function On_Key(code) table.insert(keys, code) return code == "KeyA" end
    function On_Wheel(steps) turned = steps end`);
assert(screen.isShown && shooter.deploy.classList.contains('ss-replaced'));
check(screen, `local state, craft = Deploy_Screen.Get_State(), Deploy_Screen.Get_Craft()
  assert(state.Points == 40 and state.Score == 90 and state.Side == "Rebels" and state.Selected == nil and state.Reinforcements == 7)
  assert(craft[1].Is_Ready and not craft[2].Is_Ready and craft[2].Refusal == "Points" and craft[2].Price == 200)
  assert(Deploy_Screen.Get_Value("Starts") == 4 and Battle == nil and io == nil)
  Deploy_Screen.Select(2) assert(Deploy_Screen.Get_State().Selected == 2)
  Deploy_Screen.Select() assert(Deploy_Screen.Get_State().Selected == nil)
  Deploy_Screen.Launch()`);
assert.deepEqual([shooter.pick, shooter.launched], [null, 1]);

// ---- marks ----
screen.draw(1000);
assert.deepEqual(screen.areas.map(({ name }) => name), ['Under', 'Over', 'Cut', 'Free'], 'nothing outside the clipped box');
const cut = screen.areas[2];
assert.deepEqual([cut.x, cut.y, cut.width, cut.height], [20, 240, 100, 10], 'in points of the window, on a screen with twice the pixels');
const at = (clientX, clientY) => screen.canvas.onpointermove({ clientX, clientY });
const named = (x, y) => (at(x, y), screen.pointer.area);
assert.deepEqual([named(25, 45), named(125, 145), named(700, 500)], ['Under', 'Over', '']);
screen.canvas.onpointerdown({ button: 0, clientX: 125, clientY: 145 });
screen.canvas.onwheel({ deltaY: 120, preventDefault() {} });
check(screen, 'assert(pressed == "Over" and turned == 1)');

// ---- keys, and a stick that repeats ----
assert.deepEqual([screen.key('KeyA'), screen.key('KeyB')], [true, false]);
screen.padKeys(index => index === 0, 0, 0, 0);
for (const now of [0, 100, 250]) screen.padKeys(() => false, 0.9, 0.1, now);
check(screen, 'assert(table.concat(keys, " ") == "KeyA KeyB Pad_A Pad_Right Pad_Right")');
shooter.setEl = { classList: { contains: () => false } };
assert(!screen.listens, 'the settings lie over it');
assert(!screen.leavesEnter, 'and Enter launches nothing behind them');
shooter.setEl = null;
assert(screen.leavesEnter);
const plain = shooterWith([dart]);
screenOf(plain, 'x = 1').padKeys(index => index === 0, 0, 0, 0);
assert.equal(plain.launched, 1, 'A launches without On_Key');

// ---- an error gives the game's screen back ----
const broken = shooterWith([dart]),
  bad = screenOf(broken, 'function Draw_Deploy(Pen) Pen.No_Such_Thing() end');
bad.draw(1000);
assert(!bad.runs && !bad.isShown && !broken.deploy.classList.contains('ss-replaced'));
assert.equal(warnings.length, 1);

// ---- the example of the documentation ----
warnings.length = 0;
const chooser = shooterWith([dart, ace]),
  example = screenOf(chooser, SNIPPETS['deploy-screen'].code);
example.draw(1000);
for (let press = 0; press < 2; press++) example.canvas.onpointerdown({ button: 0, clientX: 100, clientY: 120 });
assert.deepEqual([warnings, chooser.pick, chooser.launched, texts.includes('Ace')], [[], dart, 1, true]);

// ---- how many missiles an offered craft carries ----
const type = { list: () => [] };
assert.deepEqual([missilesOffered([{ type, missiles: 16 }], type), missilesOffered([{ type, missiles: 0 }], type), missilesOffered(null, type)], [16, 0, 0]);
console.log('deploy screen ok');
