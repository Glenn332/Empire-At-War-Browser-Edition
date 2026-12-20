import assert from 'node:assert/strict';
import { simulationFiles } from '../public/js/vfs.js';
import { readBrain } from '../public/js/game/landbrain.js';
import { compareGalaxyReports } from '../public/js/game/desyncreport.js';

// Two installations expose the same active files in different orders. One also has
// a backup tree whose copies sort before the active goal and script folders.
const goals = ['ALPHA', 'BETA'].map(name => 'DATA\\XML\\AI\\GOALS\\' + name + '.XML');
const scripts = ['FIRST', 'SECOND'].map(name => 'DATA\\SCRIPTS\\AI\\' + name + '.LUA');
const active = [...goals, ...scripts];
const backup = [goals[1], scripts[1]].map(path => 'DATA\\BACKUP\\' + path);
for (const files of [active, [...backup, ...active], active.slice().reverse()]) {
  globalThis.fetch = async input => {
    const url = new URL(input, 'https://example.invalid/');
    if (url.pathname === '/api/find') {
      const pattern = new RegExp(url.searchParams.get('q'), 'i');
      return Response.json(files.filter(path => pattern.test(path)));
    }
    const name = url.pathname.split('/').pop().split('.')[0];
    return new Response('<' + name + '><AIGoalApplicationFlags>GLOBAL</AIGoalApplicationFlags></' + name + '>');
  };
  const brain = await readBrain([], []);
  assert.deepEqual([...brain.defs.keys()], ['ALPHA', 'BETA']);
  assert.deepEqual(await simulationFiles('SCRIPTS\\\\.*\\.LUA$'), scripts);
}
const host = { aiOrder: { goals, plans: scripts } };
const peer = { aiOrder: { goals: goals.slice().reverse(), plans: scripts.slice(0, 1) } };
const report = compareGalaxyReports(host, peer, 'client');
assert.match(report, /AI goals first differ at entry 1/);
assert.match(report, /AI plans first differ at entry 2/);
assert.doesNotMatch(compareGalaxyReports(host, host, 'client'), /first differ at entry/);
// The fleets at the check have already merged by the time both sides take the snapshot.
const atCheck = value => ({ bad: 4310, at: 4343, record: { ids: ['fleet n9065'], hs: [value] }, galaxy: {} });
const first = atCheck(1);
const second = atCheck(2);
first.record.assignments = [[9065, 431, 3, 'Empire', 'fleet Cruiser']];
second.record.assignments = [[9065, 431, 5, 'Rebel', 'Station']];
const merged = compareGalaxyReports(first, second, 'client');
assert.match(merged, /First differing ID assignment.*fleet Cruiser.*Station/);
assert.match(merged, /1 differ: fleet n9065/);
assert.match(merged, /galaxy at turn 4343: the same/);
console.log('PASS: identical goal and script order across campaign installations');
