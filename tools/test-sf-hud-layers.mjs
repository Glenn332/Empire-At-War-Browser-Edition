// The flight HUD keeps parts that change only now and then: the top bar in a layer redrawn when topBarKey changes, and
// the stats row's measured widths (drawRow's memo). Checks that the key follows everything the bar shows and that a
// remembered row draws exactly what a measured one does.
import assert from 'node:assert/strict';
import { topBarKey } from '../public/js/game/sftopbar.js';
import { drawRow } from '../public/js/game/hudtext.js';

const fb = () => ({
  kind: 'bf2_fleet_battle',
  myTeamIdx: 0,
  team0: { name: 'Galactic Empire', tickets: 180 },
  team1: { name: 'Rebel Alliance', tickets: 161 },
  maxTickets: 200,
  matchTimeLeft: 612.3,
  bp: 340.6
});
const k0 = topBarKey(fb(), '');
assert.equal(topBarKey(fb(), ''), k0, 'the same state gives the same key');
assert.equal(topBarKey({ ...fb(), matchTimeLeft: 612.01 }, ''), k0, 'the clock within the same second keeps the key');
assert.equal(topBarKey({ ...fb(), bp: 340.9 }, ''), k0, 'BP within the same whole point keeps the key');
for (const [why, sf, under] of [
  ['the clock ticking', { ...fb(), matchTimeLeft: 611.2 }, ''],
  ['a ticket lost', { ...fb(), team1: { name: 'Rebel Alliance', tickets: 160 } }, ''],
  ['BP earned', { ...fb(), bp: 341 }, ''],
  ['the hero cost reached', { ...fb(), bp: 100000 }, ''],
  ['a side renamed', { ...fb(), team0: { name: 'Empire', tickets: 180 } }, ''],
  ['the clock gone', { ...fb(), matchTimeLeft: null }, ''],
  ['the clock turning red', { ...fb(), matchTimeLeft: 59.5 }, ''],
  ['a reward line', fb(), 'SQUADRON DESTROYED +50 BP'],
  ['the pilot on the other side', { ...fb(), myTeamIdx: 1 }, '']
])
  assert.notEqual(topBarKey(sf, under), k0, `the key changes with ${why}`);
const fa = m => ({ kind: 'flash_action', myTeamIdx: 0, attackerTeamIdx: 0, morale: m, phase: 'assault', nextStep: 'DESTROY THE STATION', phaseTimer: 40, bp: 0, team0: { name: 'A' }, team1: { name: 'B' } });
assert.notEqual(topBarKey(fa(10), ''), topBarKey(fa(12), ''), 'Flash Action: the shared bar moving changes the key');
const ds = (t, pct) => ({
  kind: 'deep_strike',
  myTeamIdx: 0,
  bp: 0,
  deepStrike: { attackerIdx: 0, tickets: t, maxTickets: 60, targetPct: pct, targetText: 'STAR DESTROYER 80%', clock: 300, objective: { atk: 'DESTROY IT', def: 'DEFEND IT' }, count: null }
});
assert.notEqual(topBarKey(ds(40, 80), ''), topBarKey(ds(40, 79), ''), 'Deep Strike: the target bar changes the key');
assert.notEqual(topBarKey(ds(40, 80), ''), topBarKey(ds(39, 80), ''), 'Deep Strike: the tickets change the key');

// A recording 2D context: text widths from the font size, every call kept.
const ctx = () => {
  const c = { font: '', fillStyle: '', textAlign: 'start', calls: [], measured: 0 };
  c.measureText = s => (c.measured++, { width: s.length * parseFloat(c.font.split(' ')[1]) * 0.6 });
  c.fillText = (s, x, y) => c.calls.push(['fillText', s, x, y, c.font, c.fillStyle, c.textAlign]);
  return c;
};
const items = spd => [
  { text: `SPD ${spd}`, widest: 'SPD 000', color: '#e4f5ff' },
  { text: 'THR 75%', widest: 'THR 100%', color: '#9dd4ee' },
  { text: 'BOOST 60%', widest: 'BOOST 100%', color: '#f2c96b' },
  { text: 'TRP 4', widest: 'TRP 00', color: '#ffd86b' }
];
const memo = { key: '' };
for (const spd of [142, 151, 98]) {
  const a = ctx(),
    b = ctx();
  drawRow(a, items(spd), 14, 83, 282, 11.5, 'mono');
  drawRow(b, items(spd), 14, 83, 282, 11.5, 'mono', 8, memo);
  assert.deepEqual(b.calls, a.calls, `a remembered row draws what a measured one does (speed ${spd})`);
  assert.equal(b.font, a.font, 'and leaves the same font set');
  if (spd !== 142) assert.equal(b.measured, 0, 'a remembered row is not measured again');
}
const narrow = ctx();
drawRow(narrow, items(142), 14, 83, 120, 11.5, 'mono', 8, memo);
assert(narrow.measured > 0, 'less space: measured again');
const plain = ctx();
drawRow(plain, items(142), 14, 83, 120, 11.5, 'mono');
assert.deepEqual(narrow.calls, plain.calls, 'and drawn smaller, as without the memo');
memo.key = '';
const reset = ctx();
drawRow(reset, items(142), 14, 83, 120, 11.5, 'mono', 8, memo);
assert(reset.measured > 0, 'an emptied memo (fonts loaded) measures again');

console.log('sf hud layers: ok');
