// The HUD of a mod's own on land (groundhud.js): it takes the place of the game's HUD and crosshair but for the parts it
// keeps, only while the player fights, tells no more than the player can see, and gives the game's HUD back after an error.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { GROUND_PARTS, GroundHud } from '../public/js/game/groundhud.js';
import { loadFengari } from '../public/js/lua.js';
import { SNIPPETS } from '../public/js/moddocsdata.js';

// ---- the tag ----
const modes = readGameModes(`<Game_Modes>
  <Game_Mode Name="A"><Direct_Control>Yes</Direct_Control><Ground_HUD>Ground_HUD/Mine</Ground_HUD></Game_Mode>
  <Game_Mode Name="B"><Direct_Control>Yes</Direct_Control></Game_Mode>
</Game_Modes>`);
assert.deepEqual(modes.map(mode => mode.groundHud), ['Ground_HUD/Mine', '']);

// ---- a page that writes down what is drawn on it, and which classes it has ----
function recorder() {
  const calls = [];
  const context = new Proxy({ canvas: {}, getTransform: () => ({ a: 1 }), measureText: text => ({ width: text.length }) }, {
    get: (own, name) => (name in own ? own[name] : (...values) => void calls.push([name, ...values]))
  });
  return { calls, context, names: () => calls.map(([name]) => name) };
}
const fengari = await loadFengari(); // before there is a document: it loads as in a page then
const classes = new Set(),
  made = [];
globalThis.innerWidth = 800;
globalThis.innerHeight = 600;
globalThis.window = { devicePixelRatio: 1 };
globalThis.document = {
  head: { append() {} },
  body: { classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)), remove: name => classes.delete(name) } },
  createElement: tag => {
    const own = recorder(),
      element = { tag, own, style: {}, getContext: () => own.context, remove: () => (element.isGone = true) };
    made.push(element);
    return element;
  }
};
const warnings = [];
console.warn = text => warnings.push(String(text));

// ---- a battle with the player at the origin, looking along x ----
const camera = new THREE.PerspectiveCamera(70, 800 / 600, 1, 5000);
camera.up.set(0, 0, 1);
camera.position.set(0, 0, 10);
camera.lookAt(100, 0, 10);
camera.updateMatrixWorld();
const unit = (side, x, y, more) => ({ side, x, y, z: 0, kind: 'INFANTRY', type: { name: 'TROOPER' }, health: 50, maxHealth: 100, shield: 0, maxShield: 0, holder: { visible: true }, ...more });
const body = unit(0, 0, 0),
  friend = unit(0, 100, 10),
  foe = unit(1, 200, 0),
  hidden = unit(1, 150, 0, { isCovered: true }),
  cloaked = unit(1, 120, 0, { cloaked: true }),
  behind = unit(0, -100, 0);
const player = more => ({
  state: 'alive',
  body,
  tgtU: foe,
  yaw: 0,
  spread: 0.1,
  spreadOnScreen: 25,
  aimHit: foe,
  aimState: () => 'foe',
  zoom: true,
  isScoped: false,
  gun: { kind: 'heat', heat: 0.5, hot: false, name: 'E-11' },
  control: { Grenades: 3 },
  nadeW: {},
  nades: 2,
  kills: 4,
  deaths: 1,
  matchScore: 40,
  tickets: [90, 80],
  me: 0,
  hurtMarks: [{ from: { x: 0, y: 50 }, at: performance.now() }],
  hitUntil: 0,
  headUntil: 0,
  killUntil: performance.now() + 900,
  results: [{ text: 'KILL +10', kind: 'kill', at: performance.now() }],
  feed: [{ a: 'You', as: 0, v: 'Trooper 2', vs: 1, mine: true, at: performance.now() }],
  announces: [],
  shownAbilities: [],
  hint: { textContent: 'E: get in AT-ST' },
  tip: { textContent: '' },
  hud: { append() {} },
  seatOf: () => null,
  heightOf: () => 12,
  nameFor: () => 'Trooper 1',
  nameOf: type => type.name,
  letterOf: () => 'A',
  sees: (from, other) => !other.isCovered,
  world: { time: 5, units: [body, friend, foe, hidden, cloaked, behind], ally: (a, b) => a === b, wild: 9, points: [{ x: 300, y: 0, z: 1, side: 1, taker: 0, progress: 0.4, reinforce: true }, { x: 0, y: 0, z: 0, side: -1, taker: -2, progress: 0.5, locked: true }] },
  game: { camera, factions: ['Empire', 'Rebel'], modeDisplay: { values: new Map([['Wave', 3]]), markers: [], placeOf: marker => marker } },
  ...more
});
const hudOf = (shooter, code) => {
  const hud = new GroundHud(shooter, 'MINE', fengari, new Map([['MINE', code]]));
  hud.open();
  return hud;
};

// ---- whose HUD is shown ----
const shooter = player(),
  hud = hudOf(shooter, `View.Keep_Part("radar")
    assert(View.Get_Value("Wave") == 3 and Battle == nil and io == nil and View.No_Such_Thing == nil)
    function Draw_HUD(Pen) Pen.Fill_Box(0, 0, 10, 10) end`);
assert.deepEqual(warnings, []);
assert(hud.replaces('Reticle') && !hud.replaces('Radar'));
assert.throws(() => hud.keep('Horn', true), /no part of the HUD/);
hud.makeRoom();
assert(classes.has('no-ground-reticle') && classes.has('no-ground-kill_feed') && !classes.has('no-ground-radar'));
for (const change of [{ state: 'dead' }, { state: 'deploy' }, { body: null }, { ended: true }]) {
  Object.assign(shooter, change);
  assert(!hud.isShown && !hud.replaces('Reticle'));
  hud.makeRoom();
  assert.equal(classes.size, 0, 'the HUD of the game is back');
  Object.assign(shooter, { state: 'alive', body, ended: false });
}
hud.makeRoom();
hud.drawOver();
assert(hud.canvas.own.calls.some(([name, , , width]) => name === 'fillRect' && width === 10));
assert.deepEqual([hud.canvas.width, hud.canvas.height], [800, 600]);

// ---- every part of the game's HUD has elements that carry its class ----
const page = (await import('node:fs')).readFileSync(new URL('../public/js/game/shooter.js', import.meta.url), 'utf8');
for (const [name] of made.find(each => each.tag === 'style').textContent.matchAll(/\.sh-[a-z-]+/g)) assert(page.includes(`'${name.slice(1)}`) || page.includes(` ${name.slice(1)}'`), name);
assert.equal(new Set(GROUND_PARTS).size, GROUND_PARTS.length);

// ---- what it can see ----
const { view } = hud;
const units = view.Get_Units(5000);
assert.deepEqual(units.map(each => [each.Is_Enemy, Math.round(each.Distance)]), [[false, 100], [true, 200]], 'no foe that is covered or cloaked, no one behind');
assert(units[0].X < 400 && Math.abs(units[1].X - 400) < 1e-6 && units[1].Is_Target);
assert.deepEqual([units[1].Health, units[1].Has_Shield, units[1].Kind], [0.5, false, 'Soldier']);
assert.equal(view.Get_Units(150).length, 1);
const aim = view.Get_Aim();
assert.deepEqual([aim.X, aim.Y, aim.Spread, aim.On], [400, 300, 25, 'Enemy']);
const [point, ...others] = view.Get_Points();
assert.equal(others.length, 0);
assert.deepEqual([point.Letter, point.Owner, point.Taken_By, point.Progress, point.Is_Inside, point.Is_Fought_Over], ['A', 'Enemy', 'Friend', 0.4, false, false]);
const [hurt] = view.Get_Hurts();
assert(Math.abs(hurt.Toward_X + 1) < 1e-6 && Math.abs(hurt.Toward_Y) < 1e-6, 'a shot from the left');
assert(view.Get_Hits()[0].Is_Kill && view.Get_Results()[0].Is_Kill && view.Get_Feed()[0].Victim_Is_Enemy);
assert.equal(view.Get_Hint(), 'E: get in AT-ST');
assert.equal(view.Get_Message(), null);
assert.equal(view.Get_Lock(), null);

// ---- the player ----
const env = hud.scripts.running.get('MINE'),
  check = code => assert.equal(hud.scripts.vm.run(code, 'check', env), null);
check(`local state = Soldier.Get_State()
  assert(state.Health == 0.5 and state.Vehicle == nil and state.Side == "Empire" and state.Reinforcements == 90)
  assert(state.Weapon.Kind == "Heat" and state.Weapon.Heat == 0.5 and state.Weapon.Is_Ready and state.Weapon.Grenades == 2)`);
Object.assign(shooter, { gun: { kind: 'ammo', ammo: 0, max: 4, reloadAt: 7 } });
check('assert(tostring(View.Get_Value("None")) == "nil" and tostring(View.Get_Lock()) == "nil")');
check('local gun = Soldier.Get_State().Weapon assert(gun.Kind == "Rounds" and gun.Reload_Left == 2 and not gun.Is_Ready)');
const walker = unit(0, 0, 0, { kind: 'VEHICLE', type: { name: 'AT_ST' }, maxShield: 10, shield: 5 });
Object.assign(shooter, { rideQ: { members: [walker] }, A: {}, warning: 'MISSILE INCOMING', vehicleReadings: () => ({ ready: 1, speed: 20, height: null, shots: 2, mostShots: 2 }) });
check('local ride = Soldier.Get_State().Vehicle assert(ride.Type == "AT_ST" and ride.Shield == 0.5 and ride.Speed == 20 and ride.Height == nil and ride.Warning)');
Object.assign(shooter, { rideQ: null });
check('local near = Soldier.Get_Contacts(99999) assert(table.getn(near) == 5 and near[1].Ahead == 100 and near[1].Right == -10)');

// ---- an error brings the game's HUD back ----
for (const code of ['function Draw_HUD(Pen) Pen.No_Such_Thing.Oops() end', 'function Draw_HUD() while true do end end']) {
  warnings.length = 0;
  const broken = hudOf(player(), code);
  broken.makeRoom();
  assert(classes.has('no-ground-reticle'));
  broken.drawOver();
  broken.makeRoom();
  assert(!broken.runs && !classes.has('no-ground-reticle'));
  assert.equal(broken.canvas.own.names().at(-1), 'clearRect', 'nothing half drawn stays');
  assert.equal(warnings.length, 1);
}

// ---- gone with the battle ----
hud.makeRoom();
hud.dispose();
assert(classes.size === 0 && hud.canvas.isGone && hud.style.isGone);

// ---- the example of the documentation runs ----
warnings.length = 0;
const example = hudOf(player(), SNIPPETS['ground-hud'].code);
example.drawOver();
assert.deepEqual(warnings, []);
assert(example.replaces('Reticle') && !example.replaces('Marks'));
assert(example.canvas.own.calls.some(([name, x, y, radius]) => name === 'arc' && x === 400 && y === 300 && radius === 25), 'its crosshair is as wide as the shots scatter');
console.log('ground hud ok');
