// Hardcore (sfhardcore.js): when it is on, what a blaster hit on a bare hull and a crash do, the AI row it flies, and
// its name in the AI lists.
import assert from 'node:assert/strict';
import { DIFFICULTY, opponentDifficulty } from '../public/js/game/sfdifficulty.js';
import { HARDCORE, hardcoreOn, hardcoreHull, hardcoreShield } from '../public/js/game/sfhardcore.js';
import { crashShare, crashTakes } from '../public/js/game/sfcrash.js';

const human = { human: true };
const world = (kind, ...ds) => ({ starfighterMode: kind ? { kind } : null, players: [human, ...ds.map(difficulty => ({ human: false, difficulty }))] });

// On: a battle mode with a Hardcore AI player; never Flight Academy or an RTS battle.
assert.equal(opponentDifficulty(world(null, 'hard', 'hardcore')), 'hardcore', 'the hardest AI player');
for (const kind of ['flash_action', 'bf2_fleet_battle', 'deep_strike']) assert(hardcoreOn(world(kind, 'hardcore')), kind);
assert(!hardcoreOn(world('flight_academy', 'hardcore')), 'not in Flight Academy');
assert(!hardcoreOn(world(null, 'hardcore')), 'not in an RTS battle');
assert(!hardcoreOn(world('flash_action', 'hard')), 'not on Hard');

// The AI row: Hard, with sharper teamwork and defence; no stat cheats (the same weapons and pace as Hard).
const H = DIFFICULTY.hardcore,
  hard = DIFFICULTY.hard;
assert.deepEqual(Object.keys(H).sort(), Object.keys(hard).sort(), 'the same knobs as every row');
// (it fires torpedoes and missiles at craft as readily as Hard: saving them for kill shots made it lose to Hard)
assert(H.torpFighterChance >= hard.torpFighterChance && H.torpCooldownScale <= hard.torpCooldownScale);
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

// A blaster hit on shields: with shieldHits at 0, what it does on any difficulty. With a number, any craft's are down after
// that many, a bomber's and a heavily shielded craft's too.
const shieldHits = HARDCORE.shieldHits;
HARDCORE.shieldHits = 0;
assert.equal(hardcoreShield({ ...fighter, maxShield: 35 }, fighter, true, 5), 5, 'no rule for shields');
HARDCORE.shieldHits = 3;
for (const c of [fighter, bomber]) for (const maxShield of [20, 35, 400]) {
  const t = { ...c, maxShield, shield: maxShield };
  let n = 0;
  for (; t.shield > 0; n++) t.shield -= hardcoreShield(t, fighter, true, 1);
  assert.equal(n, HARDCORE.shieldHits, `${maxShield} of shields`);
  assert.equal(hardcoreShield(t, fighter, true, maxShield), maxShield, 'a harder hit does what it does');
  assert.equal(hardcoreShield(t, fighter, false, 1), 1, 'ion, torpedoes and missiles as on any difficulty');
  assert.equal(hardcoreShield(t, ship, true, 1), 1, 'ship guns as on any difficulty');
}
assert.equal(hardcoreShield({ ...fighter, maxShield: 35 }, fighter, true, 0), 0, 'a shot that does nothing to shields still does nothing');
assert.equal(hardcoreShield({ ...fighter, maxShield: 0 }, fighter, true, 1), 1, 'no shields, no change');
assert.equal(hardcoreShield({ isFighter: false, maxShield: 1000 }, fighter, true, 5), 5, "a ship's shields as on any difficulty");
HARDCORE.shieldHits = shieldHits;

// Crashes: a scrape still only hurts; a crash flown in at crashKill of the deadly speed destroys the craft.
const on = world('flash_action', 'hardcore'),
  off = world('flash_action', 'hard'),
  deadly = 300;
assert.equal(crashTakes(on, deadly * HARDCORE.crashKill, deadly), 1);
assert.equal(crashTakes(off, deadly * HARDCORE.crashKill, deadly), crashShare(deadly * HARDCORE.crashKill, deadly));
assert(crashTakes(on, 50, deadly) < 0.2, 'a scrape');
console.log('sf hardcore: ok');
