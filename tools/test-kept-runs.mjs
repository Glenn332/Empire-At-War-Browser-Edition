// Runs that a script records, keeps and shows (the Lua object Runs): the page of whoever flew one writes it down, keeps it on
// that computer and flies it again later, smoothly and at the same pace. Nothing of it is sent.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadALO } from '../public/js/alo.js';
import { loadModEffect } from '../public/js/d3d9/material.js';
import { db } from '../public/js/gamedata.js';
import { cutRun, loadRun, packPath, placeAt, placeOf, runsObject, saveRun, unpackPath } from '../public/js/game/keptruns.js';
import { cleanElement } from '../public/js/game/modescreendata.js';
import { RunView } from '../public/js/game/runview.js';
import { gfx } from '../public/js/gfx.js';
import { ScriptDisplay } from '../public/js/game/scriptdisplay.js';
import { loadModel } from '../public/js/model.js';
import { openGame } from './megfs.mjs';

const near = (value, wanted, room, what) => assert(Math.abs(value - wanted) <= room, `${what}: ${value} is about ${wanted}`);
// (as a browser keeps it: its names are fields of its own)
class Storage {
  setItem(name, value) {
    this[name] = String(value);
  }
  getItem(name) {
    return Object.hasOwn(this, name) ? this[name] : null;
  }
}
const storeOf = () => (globalThis.localStorage = new Storage());
db.type = name => (name === 'X_Wing' ? { str: tag => (tag === 'Space_Model_Name' ? 'XWing.alo' : '') } : null);

// ---- a path ----
const flown = time => ({
  x: 1000 * Math.cos(time / 4),
  y: 1000 * Math.sin(time / 4),
  z: time * 5,
  heading: Math.atan2(Math.cos(time / 4), -Math.sin(time / 4)),
  pitch: 0.1,
  roll: 0.4
});
const places = [];
for (let time = 50; time < 110; time += 0.21) places.push(placeOf(flown(time), time, places.at(-1)));
const path = cutRun(places, 60, 100),
  again = unpackPath(packPath(path));
assert(packPath(path).length < 6000, 'a run of 40 seconds is short');
for (let seconds = 1; seconds < 39; seconds += 0.07) {
  const shown = placeAt(again, seconds),
    real = flown(60 + seconds);
  near(Math.hypot(shown.x - real.x, shown.y - real.y, shown.z - real.z), 0, 1, 'on its way');
  near(Math.cos(shown.heading - real.heading), 1, 0.001, 'never the long way round');
}
assert.equal(cutRun(places, 500, 600), null);
assert.equal(unpackPath('1 2,x'), null);

// ---- kept on this computer ----
storeOf();
const run = { type: 'X_Wing', scale: 1.5, seconds: 40, path };
assert(saveRun('RACE', 'best', run));
assert(!saveRun('RACE', 'best', { ...run, seconds: 41 }, true), 'not when it took longer');
assert(saveRun('RACE', 'best', { ...run, seconds: 39 }, true));
assert.deepEqual([loadRun('RACE', 'best').seconds, loadRun('RACE', 'best').scale], [39, 1.5]);
assert.equal(loadRun('OTHER', 'best'), null, 'each mode has its own');
const { warn } = console;
console.warn = () => {};
for (let i = 0; i < 60; i++) saveRun('RACE', 'run ' + i, run);
console.warn = warn;
assert.equal(Object.keys(localStorage).length, 50, 'no more than fit');
const long = [];
for (let time = 0; time <= 1200; time += 0.2) long.push(placeOf(flown(time), time, long.at(-1)));
const letters = packPath(long).length;
assert(letters > 80000 && letters < 200000, `${letters} letters for 20 minutes`);
storeOf();
console.warn = () => {};
for (let i = 0; i < 40; i++) saveRun('MODE ' + i, 'long', { ...run, path: long });
console.warn = warn;
const filled = Object.values(localStorage).reduce((sum, text) => sum + text.length, 0);
assert(filled > 800000 && filled < 1000000, 'all modes together leave room for what else the game keeps');
localStorage.setItem('swr-run RACE broken', '{"path":"?"}');
assert.equal(loadRun('RACE', 'broken'), null);

// ---- a script, the host and a player who joined ----
const craft = id => ({ id, type: { name: 'X_Wing' }, scale: 2, pilot: null }),
  host = craft(1),
  guest = { ...craft(2), pilot: { isRemote: true } },
  computer = craft(3),
  world = { time: 0, units: [host, guest, computer], squads: [] },
  display = new ScriptDisplay({ at: () => null, playerId: player => player?.id, absent: () => undefined }),
  inst = { mode: { id: 'PATROL' }, ...ScriptDisplay.fields() },
  Runs = runsObject({ world, absent: () => undefined }, display, inst),
  unit = entity => ({ __entity: entity });
function pageOf(me, netClient) {
  const store = new Storage(),
    game = { world, netClient, spaceShooter: { me } },
    view = new RunView({ game, renderScene: { add() {} } });
  return {
    view,
    store,
    frame(time, isToldOf = true) {
      globalThis.localStorage = store;
      if (isToldOf) view.show([...inst.hud.values()].map(element => cleanElement(JSON.parse(JSON.stringify(element)))));
      view.frame(time);
    }
  };
}
const pages = [pageOf(host, false), pageOf(guest, true)];
function fly(until) {
  for (; world.time < until - 1e-9; world.time += 1 / 30) {
    for (const each of world.units) Object.assign(each, flown(world.time + each.id));
    for (const page of pages) page.frame(world.time);
  }
}
assert.equal(Runs.Keep('none', unit(host)), false, 'nothing was recorded');
for (const each of world.units) Runs.Record(unit(each));
fly(10);
near(Runs.Get_Time(unit(guest)), 10, 0.05, 'so long already');
for (const each of world.units) assert(Runs.Keep('run ' + each.id, unit(each)));
// (the next lap begins in the same moment)
Runs.Record(unit(host));
assert.equal(Runs.Get_Time(unit(guest)), undefined, 'kept is over');
fly(25);
Runs.Keep('second', unit(host));
guest.dead = true;
fly(26);
const kept = ({ store }) =>
  Object.keys(store)
    .map(name => name.replace('swr-run PATROL ', ''))
    .sort();
assert.deepEqual(kept(pages[0]), ['run 1', 'run 3', 'second'], "the host's page has those of its pilot and of the computer");
assert.deepEqual(kept(pages[1]), ['run 2'], 'a player who joined has their own');
globalThis.localStorage = pages[0].store;
near(loadRun('PATROL', 'run 1').seconds, 10, 0.05, 'whole');
near(loadRun('PATROL', 'second').seconds, 15, 0.05, 'the second lap');
near(placeAt(loadRun('PATROL', 'second').path, 5).x, flown(16).x, 2, 'from where it began');

// longer than is written down
Runs.Record(unit(computer));
world.time += 1201;
console.warn = () => {};
assert.equal(Runs.Keep('long', unit(computer)), false);
console.warn = warn;
world.time -= 1201;

// shown where there is one
Runs.Show('run 2', { Opacity: 0.25 });
fly(26.2);
const [{ craft: none }, { craft: shown }] = pages.map(({ view }) => view.runs.get('PATROL:run 2'));
assert.equal(none, undefined, 'the host has no such run');
assert.deepEqual([shown.element.file, shown.element.opacity, shown.pose(30).scale], ['XWing.alo', 0.25, 2]);
near(shown.pose(31).x, flown(7).x, 2, 'as it was flown, at the same pace');
Runs.Hide('run 2');
fly(26.4);
assert.equal(pages[1].view.runs.size, 0);
assert.throws(() => Runs.Show('run 2', { Type: '../x' }), /no name/);
assert.throws(() => Runs.Record(3), /needs a craft/);

// ---- what another computer could send ----
assert.equal(cleanElement({ kind: 'run', id: 'a', owner: 'b', at: 1, opacity: 1, file: 'http://x/y.alo' }), null);
assert.equal(cleanElement({ kind: 'kept', id: 'a', owner: 'b', unit: 1, from: 'x', until: 2 }), null);

// ---- a shown craft can be seen through, and nothing else that looks like it ----
{
  const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
  globalThis.fetch = async input => {
    const key = archive.resolve(decodeURIComponent(String(input).replace(/^asset\//, ''))),
      bytes = key && archive.read(key);
    return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
  };
  const FILE = 'rv_ywing.alo',
    partsOf = root => {
      const found = [];
      root.traverse(({ material }) => material?.uniforms?.dissolve && found.push(material));
      return found;
    },
    thinOf = root => [...new Set(partsOf(root).map(({ uniforms }) => uniforms.dissolve.value))],
    until = async isSo => {
      for (let i = 0; !isSo() && i < 400; i++) await new Promise(after => setTimeout(after, 10));
      assert(isSo());
    },
    { meshes } = await loadALO(FILE);
  // (as a page does before it makes the materials)
  for (const { subs } of meshes) for (const { material } of subs) await loadModEffect(material.shader, gfx.shader | 0);
  const { root: ordinary } = await loadModel(FILE, { fresh: true }),
    shared = partsOf(ordinary),
    made = new Set(),
    gone = new Set(),
    [, page] = pages;
  assert(shared.length > 0);
  for (const material of shared) material.addEventListener('dispose', () => assert.fail('what others are drawn with is not freed'));
  page.store.setItem('swr-run PATROL other', page.store.getItem('swr-run PATROL run 2'));
  for (let lap = 0; lap < 12; lap++) {
    Runs.Show('run 2', { Opacity: 0.25, Type: FILE });
    Runs.Show('other', { Opacity: 0.6, Type: FILE });
    fly(world.time + 0.2);
    const crafts = ['run 2', 'other'].map(id => page.view.runs.get('PATROL:' + id).craft);
    await until(() => crafts.every(({ root }) => root && !thinOf(root).includes(0)));
    assert.deepEqual(
      crafts.map(({ root }) => thinOf(root)),
      [[0.75], [0.4]],
      'each run as it was asked for'
    );
    assert.deepEqual(thinOf(ordinary), [0], 'an ordinary one stays solid');
    for (const { root } of crafts)
      partsOf(root).forEach((material, i) => {
        assert(!shared.includes(material));
        for (const name of Object.keys(shared[i].uniforms))
          if (name !== 'dissolve')
            assert.equal(material.uniforms[name], shared[i].uniforms[name], `${name} is the same one, not a copy that stands still`);
        made.add(material);
        material.addEventListener('dispose', () => gone.add(material));
      });
    if (lap % 3 === 0) Runs.Show('run 2', { Opacity: 0.9, Type: FILE });
    else Runs.Hide('run 2');
    if (lap < 11) Runs.Hide('other');
    fly(world.time + 0.2);
    if (lap === 11) page.view.dispose();
  }
  assert.equal(made.size, 24 * shared.length);
  assert.equal(gone.size, made.size, 'hidden, shown anew or at the end of the battle: none is left');
  assert.deepEqual(partsOf((await loadModel(FILE, { fresh: true })).root), shared, 'the next ordinary one is drawn with the same as ever');
  assert.deepEqual(thinOf(ordinary), [0]);
}

console.log(`kept runs ok (${letters} letters for 20 minutes)`);
