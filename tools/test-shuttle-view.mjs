// Land Battlefront: the shuttle a player stands in stays out of view while units fade in and out of the fog, and a
// wreck that comes to rest only has the whole ground looked over when it cuts a post off.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { Shooter } = await import('../public/js/game/shooter.js');
const { ShuttleWaves } = await import('../public/js/game/shuttle.js');

const craft = { name: 'shuttle' },
  other = { name: 'other shuttle' },
  body = { name: 'soldier' },
  waves = Object.assign(Object.create(ShuttleWaves.prototype), { room: null, hideCraft: null }),
  shooter = Object.assign(Object.create(Shooter.prototype), { waves, body, isScoped: false });

assert.equal(shooter.hides(craft), false, 'a shuttle seen from outside is drawn');
waves.room = { F: { t: { craft } } };
assert.equal(shooter.hides(craft), true, 'the own shuttle is not drawn from inside');
assert.equal(shooter.hides(other), false, 'other shuttles are');
waves.room = { F: { t: null } };
assert.equal(shooter.hides(craft), false, 'before the shuttle exists there is nothing to hide');
waves.room = null;
assert.equal(shooter.hides(body), false);
shooter.isScoped = true;
assert.equal(shooter.hides(body), true, 'the own soldier is not drawn in a scope');

const landGame = fs.readFileSync(new URL('../public/js/game/landgame.js', import.meta.url), 'utf8'),
  fade = landGame.slice(landGame.indexOf('\n  fogFade() {'), landGame.indexOf('\n  garrisonPips('));
assert.match(fade, /this\.shooter\?\.hides\(u\)\) continue;/, 'the fade leaves them alone');

const looks = blocked => {
  let looked = 0;
  const post = { x: 100, y: 100, reinforce: true },
    world = {
      n: 8,
      terrain: { size: 9, heights: new Float32Array(81) },
      points: [post],
      open: new Uint8Array(64).fill(1),
      route: () => (blocked ? null : [post]),
      isOpen: () => (looked++, true),
      groundChanged() {}
    },
    sh = Object.assign(Object.create(Shooter.prototype), { world, game: { factions: [{}, {}] }, home: () => ({ x: 20, y: 20 }) }),
    wide = 20;
  sh.keepLinks(new Set([9]), [9], new Float32Array(wide * wide).fill(-Infinity), new Float32Array(wide * wide).fill(Infinity), wide, 8);
  return looked;
};
assert.equal(looks(false), 0, 'every post can be reached: no search of the ground');
assert.ok(looks(true) > 0, 'a post cut off: the ground is searched for a way');
console.log('shuttle view ok');
process.exit(0);
