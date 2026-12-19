import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
const fixture = `<Story>
  <Event Name="Quiet"><Event_Type>STORY_GENERIC</Event_Type><Event_Param1>click drag_select</Event_Param1>
    <Inactive_Delay>2.5</Inactive_Delay><Multiplayer>False</Multiplayer></Event>
  <Event Name="Follow"><Event_Type>STORY_TRIGGER</Event_Type><Prereq>Quiet</Prereq></Event>
</Story>`;
globalThis.fetch = async input => {
  if (String(input).includes('Quiet.xml')) return new Response(fixture);
  if (String(input).startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(String(input).slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const key = archive.resolve(decodeURIComponent(String(input).replace(/^asset\//, '').split('?')[0]));
  return key ? new Response(new Uint8Array(archive.read(key))) : new Response(null, { status: 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { TacticalStoryHost } = await import('../public/js/game/tacticalstory.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { UI } = await import('../public/js/game/ui.js');
const { startLandSetup, stepLandSetup, setupPrompt } = await import('../public/js/game/landsetup.js');
const { executeLand } = await import('../public/js/game/landcommands.js');
const { acceptsOrder } = await import('../public/js/game/netorders.js');
const { TutorialFx } = await import('../public/js/game/tutorialfx.js');
const { tutorialReward, stepDualFlash, stepPlanetControlFlashes, drawPlanetFlash } = await import('../public/js/game/tutorialrewards.js');

const game = { setup: { net: true }, world: {} };
const story = new TacticalStoryHost(game, null);
const plot = await story.readPlot('Quiet.xml');
const quiet = plot.events.get('QUIET');
const fired = [];
story.reward = event => fired.push(event.name);
const poll = time => {
  story.time = time;
  story.pollEvents();
};
poll(1);
assert.equal(quiet.inactiveFrom, null);
game.setup.net = false;
poll(2);
assert.equal(quiet.inactiveFrom, 2);
story.generic('unrelated');
assert.equal(quiet.inactiveFrom, 2);
story.generic('drag_select');
assert.equal(quiet.inactiveFrom, null);
poll(4);
poll(6);
assert.deepEqual(fired, []);
story.generic('click');
poll(7);
const saved = story.combatSnapshot();
quiet.inactiveFrom = null;
await story.restoreCombatEvents(saved);
assert.equal(quiet.inactiveFrom, 7);
poll(9.49);
assert.deepEqual(fired, []);
quiet.disabled = true;
poll(9.5);
quiet.disabled = false;
plot.active = false;
poll(10);
assert.deepEqual(fired, []);
plot.active = true;
poll(10);
poll(13);
assert.deepEqual(fired, ['Quiet', 'Follow']);

const signals = [];
const tacticalStory = { generic: name => signals.push(name) };
const land = { world: {}, players: [{ human: true }, { human: true }, { human: false }], tacticalStory };
startLandSetup(land);
assert.equal(land.setupPhase, undefined);
startLandSetup(land, { setupPhase: { ready: [], remaining: null } });
assert.equal(land.world.aiSuspended, true);
assert.equal(setupPrompt(land.setupPhase), db.t('TEXT_SETUP_PHASE_PRESS_END'));
executeLand(land, 2, { c: 'endSetup' });
stepLandSetup(land, 20);
assert.equal(land.setupPhase.remaining, null);
executeLand(land, 0, { c: 'endSetup' });
stepLandSetup(land, 1);
assert.equal(land.setupPhase.remaining, 4);
executeLand(land, 1, { c: 'endSetup' });
stepLandSetup(land, 0.1);
assert.equal(land.world.aiSuspended, false);
assert.deepEqual(signals, ['end_setup']);
startLandSetup(land, { setupPhase: { ready: [0], remaining: 1 } });
stepLandSetup(land, 1);
stepLandSetup(land, 1);
assert.deepEqual(signals.splice(0), ['end_setup', 'end_setup']);
const lock = { game: { landBattle: true }, playing: new Set([0]) };
assert.ok(acceptsOrder(lock, 0, { c: 'endSetup' }));
assert.ok(acceptsOrder(lock, 0, { c: 'tutorialInput', name: 'drag_select' }));
assert.ok(!acceptsOrder(lock, 0, { c: 'tutorialInput', name: 'end_setup' }));

const storyPlayer = { factionName: 'Empire' };
land.world.sidePlayers = [storyPlayer, { factionName: 'Rebel' }];
land.tacticalStory = {
  hearsOrdersOf: player => player === storyPlayer,
  command: TacticalStoryHost.prototype.command,
  generic: tacticalStory.generic
};
for (const side of [0, 1]) executeLand(land, side, { c: 'tutorialInput', name: 'click' });
assert.deepEqual(signals.splice(0), ['click']);

globalThis.innerWidth = 1024;
globalThis.innerHeight = 768;
const handlers = {};
const galaxy = Object.assign(Object.create(GalacticGame.prototype), {
  story: tacticalStory, life: new AbortController(), listen() {}, planetSelectionLocked: true,
  renderer: { domElement: { addEventListener(name, callback) { handlers[name] = callback; }, setPointerCapture() {} } },
  pickStack: spots => spots?.[0], setup: {}, fleetTip: stack => ({ key: stack.p }),
  galacticLog: { encyclopedia: { showFleet() {} } },
  tips: { update() {}, hover(entry) { this.pending = entry; } }
});
galaxy.bindInput();
for (const button of [0, 2]) handlers.pointerdown({ button, clientX: 10, clientY: 10 });
galaxy.controlsLocked = true;
handlers.pointerdown({ button: 0 });
assert.deepEqual(signals.splice(0), ['click', 'click']);
galaxy.mouse.in = true;
galaxy.lastSpots = [{ p: 0, f: { owner: 'Empire' }, displaySlot: 2 }];
galaxy.lastSurfaceSpots = [{ p: 0, empty: false }];
galaxy.corruptionTip();
assert.deepEqual(signals, []);
galaxy.tips.pending.show();
galaxy.lastSpots = [];
galaxy.corruptionTip();
galaxy.tips.pending.show();
assert.deepEqual(signals.splice(0), ['fleet_tooltip', 'land_tooltip']);
const player = {};
const selection = [{ player, isMobile: true }];
const input = Object.assign(Object.create(UI.prototype), {
  game: { tacticalStory }, selection: [], player, world: { selectables: () => selection },
  screenOf: () => ({ x: 5, y: 5 }), select() { signals.push('selected'); }
});
for (const inside of [true, false]) {
  input.drag = { box: true, x0: 0, y0: 0, x1: inside ? 20 : 2, y1: 20 };
  input.mouseUp({ button: 0 });
}
assert.deepEqual(signals.splice(0), ['drag_select', 'selected', 'selected']);

const planet = { index: 0, type: { name: 'Kuat' }, pos: [0, 0] };
const arrows = [];
galaxy.galaxy = { planets: [planet] };
galaxy.lastSpots = [{ p: 0, displaySlot: 2, x: 41, y: 35 }];
galaxy.tutorialFx = {
  pointAt: target => arrows.push(target),
  flashComponent: name => signals.push(name),
  hideArrow: tag => signals.push(tag)
};
const run = (reward, ...rewards) => tutorialReward({ game: galaxy }, { reward, rewards });
const flash = (...params) => run('FLASH_PLANET_GUI', 'Kuat', ...params);
for (const kind of ['FLASH_COINS', 'FLASH_AFFILIATION', 'FLASH_CREDITS', 'FLASH_FLEET', 'UNKNOWN']) flash(kind);
assert.equal(arrows.length, 0);
const fleet = { planet: 0, slot: 1, units: [{ type: { name: 'Probe' } }] };
galaxy.galaxy.fleets = [fleet];
galaxy.lastSpots[0].fleets = [fleet];
run('FLASH_FLEET_WITH_UNIT', 'Probe', 'ProbeTag');
assert.deepEqual(arrows.pop().at(), [41, 35]);
flash('FLASH_FLEET', '2', 'Target');
assert.deepEqual(arrows[0].at(), [41, 35]);
assert.equal(arrows[0].tag, 'Target');
flash('FLASH_BASE_BARS', '', '', '0');
assert.equal(arrows.at(-1).persistent, true);
assert.deepEqual([...galaxy.planetControlFlashes.get(0).keys()], [2, 'BASE_BARS', 'GROUND_BAR']);
flash('FLASH_WEATHER');
assert.ok(galaxy.planetControlFlashes.get(0).has('PLANET_VALUE'));
for (const kind of ['PRODUCTION', 'SMUGGLER', 'SMUGGLED']) {
  flash('FLASH_' + kind);
  galaxy.statusLocations = [{ planet: 0, kind, x: 5, y: 6 }];
  assert.deepEqual(arrows.at(-1).at(), [5, 6]);
}
const context = { save() {}, restore() {}, globalAlpha: 1 };
drawPlanetFlash(context, 0.75, () => {
  assert.equal(context.globalCompositeOperation, 'lighter');
  assert.equal(context.globalAlpha, 127 / 255);
});
stepPlanetControlFlashes(galaxy, 1.5);
assert.equal(galaxy.planetControlFlashes.size, 0);
arrows.length = 0;
run('DUAL_FLASH', '2', '0.5');
run('FLASH_GUI', 'First');
stepDualFlash(galaxy, 3);
assert.equal(galaxy.dualFlash.time, 2);
flash('FLASH_PLANET', '', 'Ignored');
run('FLASH_GUI', 'Third');
assert.deepEqual(signals, ['First']);
stepDualFlash(galaxy, 0.75);
assert.deepEqual(arrows, [{ planet, tag: '' }]);
stepDualFlash(galaxy, 0.25);
assert.deepEqual(signals, ['First', 'First']);
stepDualFlash(galaxy, 1);
assert.equal(galaxy.dualFlash, null);
run('DUAL_FLASH', '2', '0');
run('HIDE_TUTORIAL_CURSOR', 'Exact');
assert.equal(galaxy.dualFlash, null);
const effects = new TutorialFx(galaxy);
effects.arrows = [{ tag: 'Exact' }, { tag: 'exact' }, { tag: 'Exact', persistent: true }];
effects.hideArrow('Exact');
assert.equal(effects.arrows[0].tag, 'exact');
effects.leaveMode();
assert.equal(effects.arrows.length, 1);
console.log('Tutorial signals, setup, planet flashes and inactivity passed');
