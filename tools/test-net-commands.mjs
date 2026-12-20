import assert from 'node:assert/strict';
import { runCommand, fromRecordRef } from '../public/js/game/galacticnet.js';
import { dropOverviewUnits } from '../public/js/game/fleetmanagement.js';
import { NeutralizeShell } from '../public/js/game/neutralizeshell.js';
import { GalacticStoryHost } from '../public/js/game/galacticstory.js';

// orders from another machine are checked before they touch the galaxy
const planet = { index: 0, owner: 'Empire', garrison: [{ type: {}, owner: 'Empire' }], groundStructures: [], orbitalStructures: [] };
planet.production = { space: [], ground: [] };
const fleet = { owner: 'Empire', planet: 0, units: [{ type: {} }], path: [], dest: -1, leg: null };
const calls = [];
const game = {
  galaxy: { planets: [planet], fleets: [fleet] },
  embarkFresh: (...a) => calls.push(['embarkFresh', ...a]),
  embark: (...a) => calls.push(['embark', ...a]),
  moveFleet: (...a) => calls.push(['moveFleet', ...a]),
  land: (...a) => calls.push(['land', ...a]),
  queueBuild: (...a) => calls.push(['queueBuild', ...a]),
  transferUnits: (...a) => calls.push(['transferUnits', ...a]),
  dropUnits: (s, t) => dropOverviewUnits({ galaxy: game.galaxy, me: 'Empire', audio: null }, s, t),
  galacticBattleChanged: () => {}
};
const run = cmd => assert.deepEqual(runCommand(game, 'Empire', cmd), {}, JSON.stringify(cmd));

run({ c: 'drop', s: { kind: 'fleet', planet: 0, fleet: -1 }, t: { kind: 'ground', planet: 0, fleet: -1 } });
run({ c: 'drop', s: { kind: 'fleet', planet: '0', fleet: 0 }, t: { kind: 'ground', planet: 0, fleet: -1 } });
run({ c: 'drop', s: null, t: 7 });
run({ c: 'embark', p: '0', fresh: true, slot: 0, to: -1, path: null });
run({ c: 'embark', p: 0, fresh: true, slot: '1', to: -1, path: null });
run({ c: 'move', f: '0', to: 0, slot: null, path: [0] });
run({ c: 'move', f: 0, to: 0.5, slot: null, path: [0] });
run({ c: 'land', f: 0, p: [0] });
run({ c: 'build', p: '0', type: 'X' });
run({ c: 'cancel', p: 0, q: '__proto__', i: 0 });
run({ c: 'marker', p: 0, rec: ['g', 0, 0], id: '3' });
run(null);
assert.deepEqual(calls, [], 'no malformed order reached the game');
assert.equal(fromRecordRef(game.galaxy, ['g', '0', 0]), null, 'record refs take integer indices only');
assert.equal(fromRecordRef(game.galaxy, ['f', 0, 'length']), null, 'not a property of the unit list');
assert.equal(fromRecordRef(game.galaxy, ['g', 0, 0]), planet.garrison[0]);
runCommand(game, 'Empire', { c: 'embark', p: 0, fresh: true, slot: 0, to: -1, path: null });
assert.equal(calls.length, 1, 'a well-formed order still runs');

// a neutralize answer passes on only the popup's own button names
assert(NeutralizeShell.control('H_0201', true) && NeutralizeShell.control('H_CLOSE', false));
assert(!NeutralizeShell.control('H_CLOSE', true) && !NeutralizeShell.control('B_TACTICAL_OVERRIDE', false));
const clicked = [];
const story = Object.assign(Object.create(GalacticStoryHost.prototype), {
  game: { localFaction: 'Rebel' },
  popup: { close() {} },
  clickGUI: name => clicked.push(name)
});
story.choices = new Map([[1, { owner: 'EMPIRE', rows: [] }]]);
story.neutralizeAnswer('Empire', 1, -1, 'SOME_STORY_BUTTON');
story.choices.set(2, { owner: 'EMPIRE', rows: [] });
story.neutralizeAnswer('Empire', 2, -1, 'H_CLOSE');
story.neutralizeAnswer('Empire', 3, -1, 'H_CLOSE');
assert.deepEqual(clicked, ['H_CLOSE'], 'only the close button, and only for an open prompt');
// The two picture buttons may be disabled by the story while the dialog artwork loads.
{
  const controls = new Map();
  const disabled = new Set();
  const shell = { root: { querySelectorAll: () => [] }, shell: new Map(), origins: new Map() };
  const scriptUI = {
    controls,
    comps: new Map(),
    shells: new Map([['TARGET_TYPE_BACK', shell]]),
    async ready() { disabled.add('H_0000'); },
    scriptDisabled: name => disabled.has(name),
    visibility() {},
    icon() {}
  };
  const popup = new NeutralizeShell({ scriptUI, net: {}, held: true, galaxy: { players: [] } });
  const rows = ['Picture', 'Option'].map(name => ({ valid: true, cost: 0, type: { name, str: () => '' } }));
  const picks = [];
  globalThis.requestAnimationFrame = () => 1;
  try {
    await popup.open(rows, (row, control) => picks.push([row.type.name, control]));
  } finally {
    delete globalThis.requestAnimationFrame;
  }
  popup.handlers.get('H_0000')();
  popup.dismiss();
  assert.ok(popup.opened);
  popup.handlers.get('H_0001')();
  assert.deepEqual(picks, [['Option', 'H_0001']]);
}

{
  const opened = [];
  story.popup.open = rows => opened.push(rows);
  story.choices = new Map([
    [4, { owner: 'REBEL', rows: ['first'] }],
    [5, { owner: 'EMPIRE', rows: ['remote'] }],
    [6, { owner: 'REBEL', rows: ['second'] }]
  ]);
  story.showNextChoice();
  story.showNextChoice();
  story.neutralizeAnswer('Empire', 5, -1);
  assert.deepEqual(opened, [['first']]);
  story.neutralizeAnswer('Rebel', 4, -1);
  assert.deepEqual(opened, [['first'], ['second']]);
}
// An ability can be activated again while its first answer is still in flight.
// Compare the underlying record even when the script hands back a new wrapper.
for (const localFaction of ['Rebel', 'Empire']) {
  const opened = [];
  let rolls = 0;
  const host = Object.assign(Object.create(GalacticStoryHost.prototype), {
    game: { localFaction, setup: { net: {} }, galaxy: { planets: [{}], players: [] }, isHuman: () => true },
    popup: { open: rows => opened.push(rows), close() {} },
    neutralizeRows: () => [{ valid: true, number: ++rolls }],
    neutralizeExecute: object => { object.record.dead = true; return true; },
    clickGUI: () => assert.fail('an expired choice cannot signal a click')
  });
  const first = { owner: 'Rebel', planet: 0, record: {} };
  const second = { ...first, record: {} };
  const third = { ...first, record: {} };
  assert(host.neutralize(first, {}));
  assert(host.neutralize({ ...first }, {}));
  assert.equal(rolls, 1, 'repeated activation reuses the pending offer without rolling again');
  host.neutralize(second, {});
  host.neutralize(third, {});
  second.record.dead = true;
  host.neutralizeAnswer('Rebel', 1, 0);
  assert.deepEqual([...host.choices.keys()], [3], 'all peers drop the expired offer and preserve the next ID');
  assert.deepEqual(opened.map(rows => rows[0].number), localFaction === 'Rebel' ? [1, 3] : []);
  third.dead = true;
  host.neutralizeAnswer('Rebel', 3, 0, 'H_0100');
  assert.equal(host.choices.size, 0);
  assert.equal(third.record.dead, undefined, 'late orders never execute a stale choice');
  assert(!host.neutralize(first, {}));
}
// Two publishers see the same empty slot, then post different events before scoring runs.
{
  const copy = { side: 'Rebel', ledger: new Map() };
  const shared = { copies: [copy] };
  const scoring = { scoring: true };
  const host = Object.assign(Object.create(GalacticStoryHost.prototype), {
    game: { setup: { net: {}, singlePlayerCampaign: true } },
    values: new Map([['requests', 'previous']]),
    current: scoring
  });
  const receiver = { __name: 'GlobalValue' };
  const read = name => host.sideCall('Get', receiver, [name], () => host.values.get(name));
  const post = (name, value) => host.sideCall('Set', receiver, [name, value], () => host.setGlobalValue(name, value));
  host.setGlobalValue('requests', '');
  host.current = shared;
  assert.equal(read('requests'), '');
  read('status');
  post('requests', 'selection');
  post('status', 'first');
  host.current = copy;
  assert.equal(read('requests'), '');
  read('status');
  post('requests', 'mission');
  post('status', 'second');
  host.current = scoring;
  assert.equal(read('status'), 'second');
  assert.equal(read('requests'), 'selection');
  post('requests', '');
  assert.equal(read('requests'), 'mission');
  post('requests', '');
  assert.equal(read('requests'), '');
}
console.log('net commands ok');
