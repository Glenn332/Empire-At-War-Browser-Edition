import assert from 'node:assert/strict';
import { hashCheckpoint, compareReports, unitHash } from '../public/js/game/desyncreport.js';

const unit = { id: 7, type: { name: 'ship' }, player: { id: 1 }, x: 0.32112547132102587, y: 1, heading: 0, health: 100, shield: 50 };
const world = { time: 12, players: [{ id: 1, credits: 500 }], units: [unit], squads: [], projectiles: [] };
const record = { ids: [7], hs: [1] };
hashCheckpoint(world, record);
unit.x = 0.3211254713210259;
world.players[0].credits = 1;
assert.equal(record.units[0][4], 0.32112547132102587);
assert.equal(record.players[0].credits, 500);
const mine = { bad: 10, at: 12, units: record.units, record, orders: [] };
const theirs = { bad: 10, at: 12, units: [[...record.units[0]]], record: { ids: [7], hs: [2] }, orders: [] };
theirs.units[0][4] = unit.x;
const text = compareReports(mine, theirs, 'guest');
assert.match(text, /0\.32112547132102587 \/ 0\.3211254713210259/);

// Values captured from the macOS/Windows LAN report: these last-bit engine
// differences must compare equal, while an actual movement still differs.
assert.equal(
  unitHash([-4392.810546699427, -4033.296338835405, 0.09502782916241491], true),
  unitHash([-4392.810546699427, -4033.296338835405, 0.09502782916239917], true)
);
assert.equal(unitHash([0.6349268976987062], true), unitHash([0.6349268976987086], true));
assert.notEqual(unitHash([0.6349268976987062], true), unitHash([0.6349368976987062], true));
assert.notEqual(unitHash([0.6349268976987062]), unitHash([0.6349268976987086]));
console.log('Desync checkpoint and full precision diagnostics passed');
