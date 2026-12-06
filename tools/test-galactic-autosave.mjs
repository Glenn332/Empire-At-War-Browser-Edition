// Timed galactic autosaves: off by default, wait the set minutes of unpaused play, rotate through the kept slots
// writing over the oldest, drop slots past a lowered count, and retry shortly when the story refuses a snapshot.
import assert from 'node:assert/strict';

const store = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
    key: i => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    }
  }
});
globalThis.window = globalThis;
const { GalacticAutosave } = await import('../public/js/game/galacticautosave.js');
const { listSaves } = await import('../public/js/game/savegame.js');

let clock = 0,
  refuse = 0;
const game = {
  setup: {},
  galaxy: { time: 0 },
  saveName: () => 'Test - Cycle ' + Math.floor(game.galaxy.time / 60),
  galacticSnapshot(name, meta) {
    if (refuse > 0) {
      refuse--;
      throw new Error('The story scripts cannot be saved just now');
    }
    clock++;
    return {
      format: 'sw-revival-save',
      ...meta,
      saved: new Date(Date.UTC(2026, 0, 1, 0, 0, clock)).toISOString(),
      name,
      mode: 'galactic',
      summary: { mode: 'galactic' },
      galaxy: { time: game.galaxy.time }
    };
  }
};
game.galactic = true;
const notes = [];
const { db } = await import('../public/js/gamedata.js');
const saved = () => db.t('TEXT_GUI_AUTO_SAVE').replace(/^[\s[\]]+|[\s[\]]+$/g, '') + ': ' + db.t('TEXT_SAVED_OK');
game.galacticLog = { message: (t, o) => notes.push([t, o.urgent]) };
const auto = new GalacticAutosave(game);
const settle = async () => {
  while (auto.writing) await new Promise(r => setTimeout(r, 1));
};
const play = async seconds => {
  for (let t = 0; t < seconds; t += 0.1) {
    game.galaxy.time += 0.1;
    auto.step(0.1);
    await settle();
  }
};
const slots = async () =>
  (await listSaves())
    .filter(s => /^gcauto\d+$/.test(s.id))
    .map(s => s.id)
    .sort();

window.autosaveMinutes = 0;
window.autosaveKeep = 3;
await play(600);
assert.deepEqual(await slots(), [], 'off by default: no autosave');

window.autosaveMinutes = 1;
await play(59);
assert.deepEqual(await slots(), [], 'nothing before the minute is up');
await play(2);
assert.deepEqual(await slots(), ['gcauto1'], 'first autosave after one minute');
await play(60 * 2 + 1);
assert.deepEqual(await slots(), ['gcauto1', 'gcauto2', 'gcauto3']);
const before = (await listSaves()).find(s => s.id === 'gcauto1').saved;
await play(61);
const after = await listSaves();
assert.equal(after.filter(s => /^gcauto/.test(s.id)).length, 3, 'never more than the kept count');
assert.notEqual(after.find(s => s.id === 'gcauto1').saved, before, 'the fourth wrote over the oldest');
await play(61);
assert.equal((await listSaves()).find(s => s.saved === after.reduce((m, s) => (s.saved > m ? s.saved : m), '')).id, 'gcauto1');
assert.match((await listSaves()).find(s => s.id === 'gcauto2').name, /Test - Cycle/, 'named after the campaign and cycle');

window.autosaveKeep = 1;
await play(61);
assert.deepEqual(await slots(), ['gcauto1'], 'lowering the count removes the extra slots');

refuse = 2;
const t0 = clock;
await play(61);
assert.equal(clock, t0, 'refused snapshots write nothing');
await play(11);
assert.equal(clock, t0 + 1, 'retried a few seconds later');

game.battle = {};
const t1 = clock;
await play(200);
assert.equal(clock, t1, 'no autosave during a battle');
game.battle = null;
await play(1);
assert.equal(clock, t1 + 1, 'saves as soon as it is allowed again');
assert.deepEqual(notes.at(-1), [saved(), false], 'single player: notice in the advisor tooltip');

// multiplayer: only the host saves, then tells everyone with a lockstep command
const orders = [];
game.order = cmd => orders.push(cmd);
game.setup.players = [
  { human: true, peer: 0, name: 'Host', faction: 'Rebel' },
  { human: true, peer: 1, name: 'Guest', faction: 'Empire' }
];
game.net = { host: false };
const t2 = clock;
await play(200);
assert.equal(clock, t2, 'a client never autosaves');
game.net = { host: true };
await play(1);
assert.equal(clock, t2 + 1, 'the host autosaves');
assert.deepEqual(orders, [{ c: 'autosaved' }], 'and sends the notice as a command');

const { runCommand } = await import('../public/js/game/galacticnet.js');
const noted = notes.length;
runCommand(game, 'Empire', { c: 'autosaved' });
assert.equal(notes.length, noted, 'only the host may announce');
runCommand(game, 'Rebel', { c: 'autosaved' });
assert.deepEqual(notes.at(-1), [saved(), false], 'host sees the plain notice');
game.net = { host: false };
runCommand(game, 'Rebel', { c: 'autosaved' });
assert.deepEqual(notes.at(-1), [saved() + ' (Host)', false], 'clients see whose machine holds it');
console.log('galactic autosave ok');
