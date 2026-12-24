// Game modes from mods: their XML and settings, the embedded mod list, a mode's Lua script in a battle and through a
// save, and a downloaded mod's way back in as a .zip.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path => fileURLToPath(new URL(path, import.meta.url));
// a server with the example mods loaded
const examples = '../public/example-mods/';
const extra = new Map(
  readdirSync(here(examples), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => (entry.parentPath + '/' + entry.name).replace(/[\\/]+/g, '/'))
    .map(file => [file.split('/example-mods/')[1].split('/').slice(1).join('\\').toUpperCase(), file])
);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('file:')) return new Response(readFileSync(fileURLToPath(path)));
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...extra.keys()].filter(name => pattern.test(name))));
  }
  const file = extra.get(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]).replace(/\//g, '\\').toUpperCase());
  return new Response(file ? readFileSync(file) : null, { status: file ? 200 : 404 });
};
const kept = new Map();
globalThis.localStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };

execFileSync(process.execPath, [here('embedded-mods.mjs'), '--check']);

const { embeddedMods, embeddedArchive, setEmbeddedOn } = await import('../public/js/embedded.js');
const { addModScripts, galaxyScripts, modScripts, runningMods, offeredModes, modeTweakPages, modeSetup, storeSetting, settingValue } = await import('../public/js/game/gamemodes.js');

// The three shipped modes and the example are offered; switched off, an embedded mod's mode and pages go.
const names = async () => (await offeredModes()).map(mode => mode.id).sort();
assert.deepEqual(await names(), ['BATTLEFRONT', 'HOLD_THE_CENTRE', 'PLANETARY', 'SANDBOX']);
let pages = await modeTweakPages();
assert.deepEqual(
  pages.map(page => page.name),
  ['Hold the Centre', 'Planetary', 'Kill Counter', 'Spoils of War', 'Tickets', 'Land', 'Land sky', 'Space', 'Flight controls']
);
assert.equal(pages.find(page => page.name === 'Tickets').section, 'Battlefront');
// every row bound to a setting of the game finds it on the battle page
const play = readFileSync(here('../public/play.html'), 'utf8');
const rows = pages.flatMap(page => page.groups.flatMap(group => group.settings));
for (const row of rows) if (row.input) assert(play.includes(`id="${row.input}"`), row.input);
assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
const tickets = rows.find(row => row.input === 'optShooterTickets').values;
assert.deepEqual([tickets[0], tickets[1], tickets.at(-1)], [50, 60, 50000]);
setEmbeddedOn('battlefront', false);
assert.deepEqual(await names(), ['HOLD_THE_CENTRE', 'PLANETARY', 'SANDBOX']);
setEmbeddedOn('battlefront', true);

const mode = (await offeredModes()).find(candidate => candidate.id === 'HOLD_THE_CENTRE'),
  target = mode.pages[0].groups[0].settings[0];
assert.equal(settingValue(target), 120);
storeSetting(target, 30);
assert.equal(modeSetup(mode).settings.Target, 30);

// A battle: the side in the middle fills its bar and wins, and a mode restored from a save goes on where it was.
const { ScriptHost } = await import('../public/js/game/scripts.js');
const { saveBattleScripts, restoreBattleScripts } = await import('../public/js/game/tacticalsave.js');
async function battle(setup) {
  const teams = [0, 1].map(id => ({ id, players: [] })),
    players = teams.map((team, id) => ({ id, team, factionName: id ? 'REBEL' : 'EMPIRE', faction: { name: id ? 'REBEL' : 'EMPIRE' }, upgrades: new Set() })),
    unit = { id: 7, x: 100, y: 0, dead: false, player: players[1], type: { name: 'Frigate', str: () => '' } };
  const seen = { ended: null, hud: [] };
  const world = { time: 0, units: [unit], squads: [], players, teams, viewer: players[0], reveals: [], projectiles: [], onEvent: (kind, data) => kind === 'gameover' && (seen.ended = data.winner) };
  const game = { world, map: { playMin: [-1000, -1000], playMax: [1000, 1000] }, setup, human: players[0], ais: [], modeHud: elements => (seen.hud = elements) };
  const host = (game.scripts = await ScriptHost.create(game));
  const run = seconds => {
    for (let step = 0; step < seconds * 30; step++) {
      world.time += 1 / 30;
      host.modes.update();
    }
  };
  return { game, host, seen, run, players };
}
const setup = { modes: [modeSetup(mode)] };
const first = await battle(setup);
first.run(10);
assert.deepEqual([...first.host.errors], []);
const bar = seen => seen.hud.find(element => element.id === 'score2').value;
assert(bar(first.seen) > 0.25 && bar(first.seen) < 0.4, String(bar(first.seen)));
const saved = JSON.parse(JSON.stringify(saveBattleScripts(first.game, () => null)));
const second = await battle(setup);
second.game.world.time = first.game.world.time;
restoreBattleScripts(second.game, saved, null, () => null);
second.run(12);
assert.deepEqual([...second.host.errors], []);
assert(bar(second.seen) > 0.6, 'the score went on from the save: ' + bar(second.seen));
assert.equal(second.seen.ended, null);
second.run(12);
assert.equal(second.seen.ended, second.players[1].team);
assert.equal((await battle({})).host.modes, null);

// A mod script joins every battle by itself, next to a game mode. In multiplayer only the host's machine runs it.
const [counter, spoils] = await modScripts();
// a script for the galaxy map runs there and in no battle
assert.deepEqual(await galaxyScripts(), [spoils]);
assert.equal(spoils.galaxy, 'MODS/SPOILS_OF_WAR');
assert.deepEqual([await runningMods(false), await runningMods(true)], [['Kill Counter'], ['Kill Counter', 'Spoils of War']]);
const scriptsOf = async (battleSetup, kind = 'space') => {
  await addModScripts(battleSetup, kind);
  return (battleSetup.modScripts || []).map(entry => entry.id);
};
assert.deepEqual(await scriptsOf({}), ['SCRIPT-KILL_COUNTER']);
assert.deepEqual(await scriptsOf({ campaign: {} }, 'land'), ['SCRIPT-KILL_COUNTER']);
for (const hosted of [{ net: { me: 0 } }, { shooterNet: { role: 'host' } }]) assert.deepEqual(await scriptsOf(hosted), ['SCRIPT-KILL_COUNTER']);
for (const other of [{ net: { me: 1 } }, { shooterNet: { role: 'client' } }, { attract: true }, { replay: {} }]) assert.deepEqual(await scriptsOf(other), []);
assert.deepEqual(await scriptsOf({ net: { me: 1 }, modScripts: [{ id: 'SCRIPT-KILL_COUNTER' }] }), [], 'a setup sent by the host brings none along');
const recorded = [{ id: counter.id, settings: { Show_Losses: false } }];
assert.deepEqual(await scriptsOf({ replay: {}, modScripts: recorded }), [counter.id], 'a replay keeps what it was recorded with');
counter.battles = ['land'];
assert.deepEqual([await scriptsOf({}), await scriptsOf({}, 'land')], [[], [counter.id]]);
counter.battles = ['space', 'land'];

const counted = { modes: [modeSetup(mode)] };
await addModScripts(counted, 'space');
const together = await battle(counted),
  textOf = seen => seen.hud.find(element => element.owner === counter.id)?.text,
  lose = (fight, owner, killer) => fight.game.world.onEvent('killed', { unit: { id: 20, dead: true, player: fight.players[owner], type: { name: 'Frigate', str: () => '' } }, killer: killer === undefined ? null : fight.players[killer] });
together.run(1);
assert.equal(textOf(together.seen), 'Destroyed 0   Lost 0');
assert(bar(together.seen) > 0, 'the game mode runs too');
lose(together, 1, 0);
lose(together, 1);
lose(together, 0, 1);
together.run(1);
assert.equal(textOf(together.seen), 'Destroyed 1   Lost 1', 'a unit without a killer is nobody\'s');
assert.deepEqual([...together.host.errors], []);

// a save keeps its count, loads without the mod, and a script new to it begins
const keptCount = JSON.parse(JSON.stringify(saveBattleScripts(together.game, () => null)));
const load = async (battleSetup, data) => {
  const fight = await battle(battleSetup);
  fight.game.world.time = together.game.world.time;
  restoreBattleScripts(fight.game, data, null, () => null);
  fight.run(1);
  assert.deepEqual([...fight.host.errors], []);
  return fight;
};
const again = await load(counted, keptCount);
lose(again, 1, 0);
again.run(1);
assert.equal(textOf(again.seen), 'Destroyed 2   Lost 1');
const without = await load(setup, keptCount);
assert.equal(textOf(without.seen), undefined);
assert(bar(without.seen) > 0, 'the game mode of the save goes on');
const joined = await load(counted, saved);
assert.equal(textOf(joined.seen), 'Destroyed 0   Lost 0');
assert.equal(new Set(joined.host.instances.map(inst => inst.sid)).size, joined.host.instances.length, 'every script has a number of its own');
assert.equal(without.host.instances.length, 1);
// with neither mod nor game mode left
assert.equal((await load({}, keptCount)).host.instances.length, 0);
// and each of those can be saved again
for (const fight of [without, joined]) saveBattleScripts(fight.game, () => null);

// one mod's broken script stops neither the battle nor the other mods
const broken = await battle({ modScripts: [{ id: 'SCRIPT-GONE', settings: {} }, ...counted.modScripts] });
const faulty = broken.host.modes.add({ ...counter, id: 'SCRIPT-FAULTY', name: 'Faulty', script: 'MODS/FAULTY' }, {});
broken.host.sources.set('MODS/FAULTY', 'function On_Update() local nothing = nil; nothing.x = 1 end');
const warn = console.warn;
console.warn = () => {};
broken.run(1);
console.warn = warn;
assert.equal(faulty.state, 'run');
assert(broken.host.errors.has('Mod script Faulty'));
assert.equal(textOf(broken.seen), 'Destroyed 0   Lost 0');

// The Sandbox script: its buttons, panels and rules, on a battle editor that only keeps the teams.
const sandboxMode = (await offeredModes()).find(candidate => candidate.id === 'SANDBOX');
assert.deepEqual([sandboxMode.edits, sandboxMode.ownMenu.teams, sandboxMode.ownMenu.active, sandboxMode.ownMenu.lines.length], [true, 6, 2, 3]);
const sandbox = await battle({ modes: [modeSetup(sandboxMode)], emptyBattle: { teams: 6, active: 2, observer: 6 } });
const screens = new Map(),
  colors = ['#111111', '#222222', '#333333', '#444444', '#555555', '#666666'],
  editor = {
    active: new Set([0, 1]),
    numbers: new Map([[0, 1], [1, 2]]),
    commanders: new Set(),
    calm: new Set(),
    shielded: new Set(),
    played: 6,
    playing: () => editor.played !== 6,
    play: index => (editor.played = index),
    setCommander: (index, on) => (on ? editor.commanders.add(index) : editor.commanders.delete(index)),
    setCalm: (index, on) => (on ? editor.calm.add(index) : editor.calm.delete(index)),
    setInBattle: (index, on) => (on ? editor.active.add(index) : editor.active.delete(index)),
    world: {
      mode: 'space',
      teamCount: 6,
      controlled: () => editor.played,
      teamInfo: index => ({ faction: index % 2 ? 'Rebel' : 'Empire', color: colors[index] }),
      setColor: (index, color) => (colors[index] = color),
      count: () => 0,
      selection: () => []
    }
  };
sandbox.game.modeScreen = (id, name, data) => (data ? screens.set(name, data) : screens.delete(name));
sandbox.run(1);
assert.equal(screens.size, 0, 'an editing mode waits for the editor');
sandbox.game.editor = editor;
sandbox.run(1);
assert.deepEqual([...sandbox.host.errors], []);
assert.equal(editor.calm.size, 6, 'every team starts calm');
const click = (element, ...values) => sandbox.host.modes.input('SANDBOX', element.click, values.length ? values : [element.value]);
const everything = element => [element, ...(element.children || []).flatMap(everything)];
const button = (screen, text) => everything({ children: screens.get(screen).children }).find(element => element.text === text);
const tools = screens.get('Rail').children.filter(element => element.kind === 'tool');
assert.equal(tools.length, 6);
click(tools[2]);
assert.equal(screens.get('Panel').title, 'Teams');
click(button('Panel', 'Add team'));
assert.deepEqual([...editor.active], [0, 1, 2]);
assert.equal(colors[2], '#3686f2');
click(button('Panel', 'Play as'));
assert.equal(editor.played, 0);
assert(button('Panel', 'Stop playing'));
assert.equal(sandbox.host.modes.ask('On_Escape'), true);
assert(!screens.has('Panel'));
assert.equal(sandbox.host.modes.ask('On_Escape'), false, 'with nothing open Escape is the game menu');
assert.deepEqual([...sandbox.host.errors], []);

// A Sandbox battle saved before Sandbox was a mod loads as one with the mode.
const { withEditorState } = await import('../public/js/game/savegame.js');
const converted = withEditorState({ setup: { sandbox: { teams: 6 }, fog: false }, battle: { sandbox: { active: [0] }, units: [] } });
assert.deepEqual(converted, {
  setup: { fog: false, emptyBattle: { teams: 6 }, modes: [{ id: 'SANDBOX', settings: {}, edits: true }] },
  battle: { units: [], editor: { active: [0] } }
});
assert.equal(withEditorState(converted), converted);
assert.equal(withEditorState(null), null);

// The download is a .zip the start page can add again.
const { zipAsTar, isZip } = await import('../public/js/ziparchive.js');
const { TarIndex } = await import('../public/js/archive.js');
const shipped = (await embeddedMods()).find(mod => mod.id === 'battlefront'),
  zip = await embeddedArchive(shipped);
assert(await isZip(zip));
const { stream, total } = await zipAsTar(zip),
  tar = new Uint8Array(await new Response(stream).arrayBuffer()),
  index = new TarIndex();
assert.equal(tar.length, total);
index.append(tar);
const paths = index.finish(),
  [offset, size] = paths.get('battlefront/data/xml/modes/battlefront.xml');
assert.equal(paths.size, shipped.files.length);
assert.equal(new TextDecoder().decode(tar.subarray(offset, offset + size)), readFileSync(here('../public/mods/battlefront/Data/XML/Modes/Battlefront.xml'), 'utf8'));
await assert.rejects(async () => new Response((await zipAsTar(zip.slice(0, zip.size - 30))).stream).arrayBuffer());
console.log('game modes ok');
