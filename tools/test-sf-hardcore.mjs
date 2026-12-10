// Hardcore (sfhardcore.js): when it is on, what a blaster hit on a bare hull and a crash do, the AI row it flies, and
// its name in the AI lists.
import assert from 'node:assert/strict';
import { DIFFICULTY, opponentDifficulty } from '../public/js/game/sfdifficulty.js';
import { HARDCORE, hardcoreOn, hardcoreHull, killable } from '../public/js/game/sfhardcore.js';
import { crashShare, crashTakes } from '../public/js/game/sfcrash.js';

const human = { human: true };
const world = (kind, ...ds) => ({ starfighterMode: kind ? { kind } : null, players: [human, ...ds.map(difficulty => ({ human: false, difficulty }))] });

// On: a battle mode with a Hardcore AI player; never Flight Academy or an RTS battle.
assert.equal(opponentDifficulty(world(null, 'hard', 'hardcore')), 'hardcore', 'the hardest AI player');
for (const kind of ['flash_action', 'bf2_fleet_battle', 'deep_strike']) assert(hardcoreOn(world(kind, 'hardcore')), kind);
assert(!hardcoreOn(world('flight_academy', 'hardcore')), 'not in Flight Academy');
assert(!hardcoreOn(world(null, 'hardcore')), 'not in an RTS battle');
assert(!hardcoreOn(world('flash_action', 'hard')), 'not on Hard');

// The AI row: Hard, with sharper teamwork and ordnance; no stat cheats (the same weapons and pace as Hard).
const H = DIFFICULTY.hardcore,
  hard = DIFFICULTY.hard;
assert.equal(H.killShot, true);
for (const d of ['easy', 'medium', 'hard']) assert.equal(DIFFICULTY[d].killShot, false, d);
assert.deepEqual(Object.keys(H).sort(), Object.keys(hard).sort(), 'the same knobs as every row');
assert(H.teamwork >= hard.teamwork && H.missileEvadeChance >= hard.missileEvadeChance && H.reaction <= hard.reaction);
for (const k of ['fireScale', 'leadFrac', 'torpFighterDamage', 'humanPace', 'humanTurn', 'playerHullTaken'])
  assert.equal(H[k], hard[k], `${k} as on Hard`);
// (its aim is steadier than Hard's: a pilot's skill, not a stat)
assert(H.scatterVsPlayer <= hard.scatterVsPlayer && H.leadError <= hard.leadError, 'aims at least as steadily as Hard');

// A blaster hit on a bare hull: a fighter goes down in four, a bomber in five; anything else is untouched.
const craft = (cls, maxHealth = 100) => ({ isFighter: true, maxHealth, health: maxHealth, type: { name: cls === 'bomber' ? 'TIE_Bomber' : 'X-Wing', str: () => '', num: () => 0, categories: () => new Set(cls === 'bomber' ? ['BOMBER'] : ['FIGHTER']) } });
const fighter = craft('fighter'),
  bomber = craft('bomber'),
  ship = { isFighter: false };
assert.equal(hardcoreHull(fighter, fighter, true, 5), 100 / HARDCORE.hits);
assert.equal(Math.ceil(100 / hardcoreHull(fighter, fighter, true, 5)), 4, 'a fighter: four hits');
assert.equal(Math.ceil(100 / hardcoreHull(bomber, fighter, true, 5)), 5, 'a bomber: five');
assert.equal(hardcoreHull(fighter, fighter, true, 60), 60, 'a harder hit does what it does');
assert.equal(hardcoreHull(fighter, fighter, false, 5), 5, 'torpedoes and missiles as on any difficulty');
assert.equal(hardcoreHull(fighter, ship, true, 5), 5, 'ship guns as on any difficulty');
assert.equal(hardcoreHull(ship, fighter, true, 5), 5, 'a ship takes what it takes');

// Kill shots: only at a bare hull low enough.
assert(killable({ shield: 0, maxShield: 50, health: 40 }, 45));
assert(!killable({ shield: 10, maxShield: 50, health: 40 }, 45), 'shields up');
assert(!killable({ shield: 0, maxShield: 50, health: 60 }, 45), 'too much hull');

// Crashes: a scrape still only hurts; a crash flown in at crashKill of the deadly speed destroys the craft.
const on = world('flash_action', 'hardcore'),
  off = world('flash_action', 'hard'),
  deadly = 300;
assert.equal(crashTakes(on, deadly * HARDCORE.crashKill, deadly), 1);
assert.equal(crashTakes(off, deadly * HARDCORE.crashKill, deadly), crashShare(deadly * HARDCORE.crashKill, deadly));
assert(crashTakes(on, 50, deadly) < 0.2, 'a scrape');
console.log('sf hardcore: ok');
