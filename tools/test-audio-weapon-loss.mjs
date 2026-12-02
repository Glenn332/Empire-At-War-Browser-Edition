import assert from 'node:assert/strict';
import { Audio } from '../public/js/audio.js';

// "Fewer weapon-loss announcements" (Tweaks): a lost weapon is announced at most once in 20 seconds across the
// fleet; every other lost system is always announced, and only the player's own ships speak.
const me = { id: 0 },
  them = { id: 1 };
const ship = { x: 0, y: 0 };
const audio = new Audio();
audio.ctx = { currentTime: 0, state: 'running' };
audio.human = me;
const said = [];
audio.playFor = (player, name, from) => {
  said.push(name);
  return true;
};
const at = (t, weapon, player = me) => {
  audio.ctx.currentTime = t;
  return audio.hardpointLost(player, weapon ? 'Lost_Turbolaser' : 'Lost_Engines', ship, weapon);
};

// off (the default, as in the original game): every loss is announced
assert.equal(audio.quietWeaponLoss, false);
at(0, true);
at(1, true);
at(2, true);
assert.deepEqual(said, ['Lost_Turbolaser', 'Lost_Turbolaser', 'Lost_Turbolaser']);

// on: the first weapon loss speaks, the next ones within 20 s don't, and other systems still do
said.length = 0;
audio.quietWeaponLoss = true;
audio.weaponLossUntil = 0;
assert.equal(at(10, true), true);
assert.equal(at(12, true), false);
at(13, false);
assert.equal(at(29.9, true), false);
assert.equal(at(30, true), true);
assert.deepEqual(said, ['Lost_Turbolaser', 'Lost_Engines', 'Lost_Turbolaser']);

// another player's ship says nothing and doesn't start the quiet time
said.length = 0;
assert.equal(at(100, true, them), false);
assert.equal(at(100, true), true);
assert.deepEqual(said, ['Lost_Turbolaser']);

// a new battle starts without a quiet time left over
audio.reset();
audio.human = me;
at(101, true);
assert.deepEqual(said, ['Lost_Turbolaser', 'Lost_Turbolaser']);

console.log('weapon-loss announcements: at most one in 20 s when the tweak is on, other systems always');
