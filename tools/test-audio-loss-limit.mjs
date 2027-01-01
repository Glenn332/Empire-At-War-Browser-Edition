import assert from 'node:assert/strict';
import { Audio, LOSS_GROUPS } from '../public/js/audio.js';

// "Limit repeated hardpoint-loss announcements" (Tweaks): each ticked kind of lost hardpoint is announced at most
// once in the chosen seconds across the fleet, on a clock of its own; unticked kinds always speak, and only the
// player's own ships speak at all.
const me = { id: 0 },
  them = { id: 1 };
const ship = { x: 0, y: 0 };
const audio = new Audio();
audio.ctx = { currentTime: 0, state: 'running' };
audio.human = me;
const said = [];
audio.playFor = (player, name) => {
  said.push(name);
  return true;
};
const lose = (t, kind, player = me) => {
  audio.ctx.currentTime = t;
  return audio.hardpointLost(player, 'Lost_' + kind, ship, kind);
};
const L = audio.lossLimit;

// the groups: every kind belongs to one, weapons ticked to begin with, the systems that matter most not
assert.deepEqual(
  LOSS_GROUPS.map(g => g.id),
  ['lasers', 'ion', 'launchers', 'massdrivers', 'engines', 'shields', 'hangars', 'other']
);
assert.deepEqual([...L.groups].sort(), ['ion', 'lasers', 'launchers', 'massdrivers']);
assert.equal(L.on, false);
assert.equal(L.seconds, 20);

// off (the default, as in the original game): every loss is announced
lose(0, 'HARD_POINT_WEAPON_LASER');
lose(1, 'HARD_POINT_WEAPON_LASER');
assert.equal(said.length, 2);

// on with the default groups: one turbolaser line in 20 s, each limited group on its own clock, engines always
said.length = 0;
L.on = true;
assert.equal(lose(10, 'HARD_POINT_WEAPON_LASER'), true);
assert.equal(lose(11, 'HARD_POINT_WEAPON_LASER'), false);
assert.equal(lose(12, 'HARD_POINT_WEAPON_ION_CANNON'), true, 'ion cannons have their own clock');
assert.equal(lose(13, 'HARD_POINT_WEAPON_TORPEDO'), true);
assert.equal(lose(14, 'HARD_POINT_WEAPON_MISSILE'), false, 'missiles and torpedoes are one group');
lose(15, 'HARD_POINT_ENGINE');
lose(16, 'HARD_POINT_ENGINE');
lose(17, 'HARD_POINT_SHIELD_GENERATOR');
lose(18, 'HARD_POINT_TRACTOR_BEAM');
assert.equal(lose(29.9, 'HARD_POINT_WEAPON_LASER'), false);
assert.equal(lose(30, 'HARD_POINT_WEAPON_LASER'), true);
assert.deepEqual(said, [
  'Lost_HARD_POINT_WEAPON_LASER',
  'Lost_HARD_POINT_WEAPON_ION_CANNON',
  'Lost_HARD_POINT_WEAPON_TORPEDO',
  'Lost_HARD_POINT_ENGINE',
  'Lost_HARD_POINT_ENGINE',
  'Lost_HARD_POINT_SHIELD_GENERATOR',
  'Lost_HARD_POINT_TRACTOR_BEAM',
  'Lost_HARD_POINT_WEAPON_LASER'
]);

// the player's own choice of groups and seconds: engines and "other systems" limited, turbolasers free, 5 s apart
said.length = 0;
L.groups = new Set(['engines', 'other']);
L.seconds = 5;
audio.lossUntil.clear();
lose(100, 'HARD_POINT_WEAPON_LASER');
lose(100.5, 'HARD_POINT_WEAPON_LASER');
lose(101, 'HARD_POINT_ENGINE');
lose(102, 'HARD_POINT_ENGINE');
lose(103, 'HARD_POINT_GRAVITY_WELL');
lose(104, 'HARD_POINT_ENABLE_SPECIAL_ABILITY');
lose(106, 'HARD_POINT_ENGINE');
assert.deepEqual(said, [
  'Lost_HARD_POINT_WEAPON_LASER',
  'Lost_HARD_POINT_WEAPON_LASER',
  'Lost_HARD_POINT_ENGINE',
  'Lost_HARD_POINT_GRAVITY_WELL',
  'Lost_HARD_POINT_ENGINE'
]);

// another player's ships say nothing and start no clock
said.length = 0;
assert.equal(lose(200, 'HARD_POINT_ENGINE', them), false);
assert.equal(lose(200, 'HARD_POINT_ENGINE'), true);
assert.deepEqual(said, ['Lost_HARD_POINT_ENGINE']);

// a new battle starts with every clock cleared
audio.reset();
audio.human = me;
assert.equal(lose(201, 'HARD_POINT_ENGINE'), true);

console.log('hardpoint-loss announcements: each ticked kind on its own clock, unticked kinds always');
