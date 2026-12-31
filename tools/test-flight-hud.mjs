// The HUD of a mod's own for craft (flighthud.js): it draws in place of the game's HUD but for the parts it keeps, only
// while the pilot flies a craft, sees nothing of the battle beyond View and Flight, and gives the game's HUD back after
// an error. Values from the battle's script reach the right players (scriptdisplay.js, modehud.js).
import assert from 'node:assert/strict';
import { FlightHud } from '../public/js/game/flighthud.js';
import { readGameModes } from '../public/js/game/gamemodes.js';
import { loadFengari } from '../public/js/lua.js';
import { SNIPPETS } from '../public/js/moddocsdata.js';
import { seedSim, simRandomState } from '../public/js/game/simrandom.js';

// ---- the tag ----
const modes = readGameModes(`<Game_Modes>
  <Game_Mode Name="A"><Direct_Control>Yes</Direct_Control><Flight_HUD>Flight_HUD/Mine</Flight_HUD></Game_Mode>
  <Game_Mode Name="B"><Direct_Control>Yes</Direct_Control></Game_Mode>
</Game_Modes>`);
assert.deepEqual(modes.map(mode => mode.flightHud), ['Flight_HUD/Mine', '']);

// ---- a canvas that writes down what is drawn on it ----
function recorder() {
  const calls = [],
    gradient = { addColorStop() {} };
  const context = new Proxy({ canvas: {}, getTransform: () => ({ a: 2 }), measureText: text => ({ width: text.length }) }, {
    get: (own, name) => (name in own ? own[name] : (...values) => (calls.push([name, ...values]), String(name).startsWith('create') ? gradient : undefined))
  });
  return { calls, context, count: name => calls.filter(([each]) => each === name).length };
}
const fengari = await loadFengari(); // before there is a document: it loads as in a page then
const panels = recorder();
globalThis.document = { createElement: () => ({ getContext: () => panels.context }) };
const warnings = [];
console.warn = text => warnings.push(String(text));
const values = new Map([['Wave', 3]]);
const pilot = () => ({ flying: true, kind: 'fighter', me: { dead: false }, game: { modeDisplay: { values } } });
const hudOf = (shooter, code) => new FlightHud(shooter, 'MINE', fengari, new Map([['MINE', code]]));

// ---- whose HUD is shown ----
const shooter = pilot(),
  hud = hudOf(shooter, `View.Keep_Part("reticle")
    wave = View.Get_Value("Wave") closed = tostring(Battle) .. tostring(io) .. tostring(View.No_Such_Thing)
    function Draw_HUD(Pen) math.random() Pen.Save() Pen.Fill_Box(0, 0, 10, 10) end
    function Draw_Panels(Pen) Pen.Fill_Box(0, 0, 20, 20) end`);
assert(hud.runs && hud.replaces('Radar') && !hud.replaces('Reticle'));
hud.keep('Reticle', false);
assert(hud.replaces('Reticle'));
assert.throws(() => hud.keep('Horn', true), /no part of the HUD/);
for (const change of [{ flying: false }, { kind: 'capital' }, { me: { dead: true } }]) assert(!hudOf({ ...pilot(), ...change }, 'x = 1').isShown);
const env = hud.scripts.running.get('MINE');
assert.equal(hud.scripts.vm.run('assert(wave == 3 and closed == "nilnilnil", closed)', 'check', env), null);

// ---- the map in the corner: only for a script that asks for it, and never over a scene ----
const shown = [];
hud.map = { show: isOn => shown.push(isOn), dispose() {} };
shooter.scenes = { hasScreen: false };
hud.showMap();
hud.keep('Map', true);
hud.showMap();
shooter.scenes.hasScreen = true;
hud.showMap();
assert.deepEqual(shown, [false, true, false]);

// ---- drawing: every frame, the panels less often, and nothing of it touches the battle or the canvas's state ----
const screen = recorder();
seedSim(3);
const before = JSON.stringify(simRandomState());
hud.draw(screen.context, 800, 600);
hud.draw(screen.context, 800, 600);
assert.equal(screen.calls.filter(([name, , , width]) => name === 'fillRect' && width === 10).length, 2);
assert.equal(panels.calls.filter(([name, , , width]) => name === 'fillRect' && width === 20).length, 1);
assert.equal(screen.count('save'), screen.count('restore'), 'a Save without a Restore is undone');
assert.equal(JSON.stringify(simRandomState()), before);

// ---- an error brings the game's HUD back ----
for (const code of ['function Draw_HUD(Pen) Pen.No_Such_Thing() end', 'function Draw_HUD() while true do end end']) {
  warnings.length = 0;
  const broken = hudOf(pilot(), code),
    canvas = recorder();
  assert(broken.replaces('Radar'));
  broken.draw(canvas.context, 800, 600);
  broken.draw(canvas.context, 800, 600);
  assert(!broken.runs && !broken.replaces('Radar'));
  assert.equal(warnings.length, 1, 'one warning');
  assert.equal(canvas.count('save'), canvas.count('restore'));
}

// ---- the example of the documentation runs ----
warnings.length = 0;
const example = hudOf(pilot(), SNIPPETS['flight-hud'].code);
example.view.Get_Units = () => [{ X: 5, Y: 6, Is_Enemy: true, Is_Target: true }];
example.scripts.vm.run('Flight = { Get_State = function() return { Name = "X-wing", Hull = 0.5 } end }', 'stand-in', example.scripts.running.get('MINE'));
example.draw(recorder().context, 800, 600);
assert.deepEqual(warnings, []);
assert(example.runs && !example.replaces('Warnings') && example.replaces('Radar'));
assert(panels.calls.some(([name, text]) => name === 'fillText' && text === 'Wave 3'));

// ---- the names of what a ship is made of ----
const { FlightSight } = await import('../public/js/game/flightview.js');
const sight = Object.assign(Object.create(FlightSight.prototype), { shooter: { sub: 0 }, screenOf: () => ({}) }),
  partOf = kind => ({ kind, alive: true, destroyable: true, targetable: true, health: 1, maxHealth: 2, worldPos() {} });
assert.deepEqual(
  sight
    .hardpoints({ hardpoints: ['HARD_POINT_WEAPON_LASER', 'HARD_POINT_SHIELD_GENERATOR', undefined].map(partOf) })
    .map(part => part.Name),
  ['Laser', 'Shield generator', 'Hardpoint']
);
console.log('flight hud ok');
