// Wrecks whose type names a script, and effects scripts make: objects of a space battle that end by themselves.
import assert from 'node:assert/strict';
import { ObjType } from '../public/js/gamedata.js';
import { addEffect, addScriptedWreck, isEffectType, stepScriptObjects, wreckPieces } from '../public/js/game/scriptobjects.js';
import { storyView, applyStoryView } from '../public/js/game/campaignview.js';

const typeOf = (tag, name, values) => {
  const type = new ObjType(tag, name);
  type.str = key => String(values[key] ?? '');
  type.num = (key, fallback = 0) => values[key] ?? fallback;
  return type;
};
const drawn = [];
const world = {
  time: 10,
  viewerSees: () => true,
  viewFogged: () => false,
  fx: { scriptEffect: (...args) => drawn.push(['start', ...args]), endScriptEffect: id => drawn.push(['end', id]) }
};
const player = { id: 1 };
const ripple = typeOf('Particle', 'Ripple', { Space_Model_Name: 'RIPPLE.ALO', Scale_Factor: 9.5, Particle_Lifetime_Frames: 30 });
const haze = typeOf('Particle', 'Haze', { Space_Model_Name: 'HAZE.ALO' });
const ship = { type: typeOf('SpaceUnit', 'Ship', {}), player, x: 1, y: 2, z: 3, dead: false };
assert.ok(isEffectType(ripple) && !isEffectType(ship.type));

const timed = addEffect(world, ripple, player, { x: 5, y: 6, z: 7 }, 1);
const hung = addEffect(world, haze, player, ship, 2, ship);
assert.deepEqual(drawn[0], ['start', 1, 'RIPPLE.ALO', { x: 5, y: 6, z: 7 }, 9.5, null, '']);
assert.equal(drawn[1][5], ship);
world.time = 10.9;
stepScriptObjects(world);
assert.ok(!timed.dead && !hung.dead);
world.time = 11.01;
stepScriptObjects(world);
assert.ok(timed.dead && !hung.dead, 'the lifetime is in frames of 1/30 s, and without one the effect stays');
ship.dead = true;
stepScriptObjects(world);
assert.ok(hung.dead, 'an effect goes with the unit it hangs on');
assert.deepEqual(drawn.slice(2), [['end', 1], ['end', 2]]);

const clone = typeOf('SpaceUnit', 'Ship_Death_Clone', { Lua_Script: 'Breakup', Death_Persistence_Duration: 4 });
assert.equal(addScriptedWreck(world, ship, ship.type, 3, false), null);
assert.equal(addScriptedWreck(world, ship, typeOf('SpaceUnit', 'Plain', {}), 3, false), null);
const wreck = addScriptedWreck(world, ship, clone, 3, false);
assert.deepEqual([wreck.type, wreck.player, wreck.x, wreck.y, wreck.z], [clone, player, 1, 2, 3]);
world.time += 3.9;
stepScriptObjects(world);
assert.ok(!wreck.dead);
world.time += 0.2;
stepScriptObjects(world);
assert.ok(wreck.dead && !world.scriptObjects.length);

const piece = typeOf('SpaceProp', 'Hull_Piece', {}),
  named = typeOf('SpaceUnit', 'Big_Ship', { Build_Cost_Credits: 5900 });
assert.deepEqual(wreckPieces(new Set([piece, named])), [piece], 'ships a wreck script only names are not loaded for it');

// A guest in a multiplayer conquest shows the effects that hang on planets at the host, and drops those that ended.
const host = { setup: { players: [{ faction: 'Rebel' }] }, attachedEffects: new Map([[4, { type: haze, planet: 1, bone: undefined }]]) };
const shown = [];
const guest = {
  setup: host.setup, galaxy: { planets: ['a', 'b'] },
  story: { storyGoals: [], removeChoice() {}, showNextChoice() {} },
  attachParticle: (planet, name) => (shown.push(['start', planet, name]), { end: () => shown.push(['end', planet, name]) })
};
applyStoryView(guest, storyView(host, 0), () => null);
applyStoryView(guest, storyView(host, 0), () => null);
host.attachedEffects.clear();
applyStoryView(guest, storyView(host, 0), () => null);
assert.deepEqual(shown, [['start', 'b', 'Haze'], ['end', 'b', 'Haze']]);
// The effect a script holds comes back with a saved game: once, however often the script refers to it.
const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
const hungAgain = [],
  story = Object.assign(Object.create(GalacticStoryHost.prototype), {
    planet: () => ({}),
    game: { galaxy: { planets: ['a', 'b'] }, attachParticle: (planet, type) => (hungAgain.push([planet, type]), { ended: false, end() { this.ended = true; } }) }
  });
const saved = { id: 7, p: 1, t: 'Haze', b: null, ended: false },
  back = story.restoredEffect(saved);
assert.equal(story.restoredEffect(saved), back);
assert.deepEqual(hungAgain, [['b', 'Haze']]);
assert.ok(back.Is_Valid());
back.Despawn();
assert.ok(!back.Is_Valid());
assert.ok(!story.restoredEffect({ ...saved, id: 8, ended: true }).Is_Valid());
assert.equal(hungAgain.length, 1);
console.log('ok');
