// AI difficulty for the starfighter AI (in the Starfighter modes, and in an RTS battle with flight on): one table of
// every knob, and one rule for whose difficulty a unit flies at.
//
// Hard is meant to be won by skill and by reading the battle, not lost to cheats: AI craft never outrun their
// own ship except on a visible boost, and they cannot shake a pursuer at will. What makes Hard hard is that it notices
// you quickly, shoots only with a solution (and then hits), hunts pilots who stray from their allies, picks the
// defence that suits its craft against yours, drops one that is not working, works in pairs and leads chasers across
// its friends' guns. Medium is the same pilot, slower and less coordinated. Easy reacts late, finishes the moves it
// starts, repeats itself, lines up before it fires and leads its shots loosely, but it still flies sensibly: it
// evades, holds formation, protects its ships and fights back.
//
// Hardcore (the Starfighter battle modes only, with the rules of sfhardcore.js for every pilot) is Hard with sharper
// teamwork, defence and aim: it reacts and covers its wingman sooner, always works in pairs and drags chasers across
// its friends' guns, dodges missiles every time, and shoots a little straighter.
//
// The same table drives each side's commander in the starfighter modes (sfai.js): how often it rethinks
// its squadrons' orders, whether it reinforces fights its pilots are losing and hunts enemy pilots who stray from
// their team, whether it holds a bomber strike for an opening, and when it spends Battle Points on a Hero.

export const DIFFICULTY = {
  easy: {
    // Dogfighting
    reaction: 2.0, // seconds an enemy must sit on this craft's six before it starts a defensive move
    evadeTriggerScale: 1.6, // multiplies the role's damage-spike threshold for an evasive break
    evadeCooldown: 8,
    evadeTurnCap: 0.44,
    interceptTurnCap: 0.46,
    turnSkill: 0.68,
    aimDelay: 0.42, // seconds between steering lead updates
    brakeFactor: 0.85, // throttle in a brake turn; under 0.75 the craft can bait an overshoot
    surgeFactor: 1.0,
    jinkInterval: 0, // 0: one clean break turn instead of S-turn reversals
    extendScale: 1.3,
    flankSpread: 22,
    coneScale: 0.95, // firing cone, as a share of the base 9 degrees
    telegraph: 0.45, // seconds the target must stay in the cone before the first shot
    missileReactDist: 280,
    missileEvadeChance: 0.28,
    missileEvadeTurn: 0.72,
    clearSixRange: 450,
    // Thinking (the starfighter modes)
    lowClear: 70, // units it keeps from all that is round it when it flies low over a land map, after a target or away from a pursuer
    cover: 0.2, // 0..1: how often it thinks of cover there when it is chased
    judgement: 0.2, // 0..1: how far its choice of defence follows the two craft (speed, turning, role, damage), not habit
    adaptTime: 4.5, // seconds a defence may go on failing (still tailed, still hit, the range not opening) before it tries another
    mateReaction: 1.3, // seconds after its wingman comes under attack before it turns on the attacker
    runWeave: 0.4, // how far its course swings while it runs, as a share of the widest...
    runTurnEvery: 2.4, // ...and about how many seconds apart the swings are
    extendCurve: 0, // radians a second it keeps turning through the break after a pass
    breakHelix: 0, // units of corkscrew a craft weaves into a break or a missile dodge (0: a clean turn)
    // Against a human pilot (starfighter modes only: its target, its pursuer or the craft it just passed is flown by a person)
    humanPace: 0.6, // share of its top speed it flies at (a Tri-fighter, 235, then flies well under an ARC-170's 180)...
    humanPaceHit: 0.66, // ...and while the pilot has just hit it
    humanPilotPace: 0.85, // and never faster than this share of the pilot's own craft's top speed
    humanTurn: 0.5, // share of its turn and climb rate it turns at (slower, it would otherwise turn at its tightest)
    humanAccel: 0.7, // share of its acceleration
    humanBoostUse: 0, // chance to boost then
    humanExtendScale: 0.65, // multiplies extendScale: how long it runs after a pass
    humanRunWeave: 0.2, // runWeave then
    humanRunTurnEvery: 5.5, // runTurnEvery then: a long steady course the pilot can follow
    humanJinkScale: 1, // multiplies jinkInterval: how seldom it reverses a break
    // Chased by a human pilot
    chaseGap: 300, // how far in front of the pilot it tries to stay (0: it flies to no gap)...
    chaseMatch: 1, // ...and how far that sets its speed, not humanPace (0 to 1)
    chaseSlow: 0.6, // slowest it flies then, a share of the slower craft's top speed: how fast a pilot far back catches up
    chaseTurns: 1.5, // how much it favours getting away in slow turns over its other defences (a break scores 1)
    chaseTurn: 0.22, // how hard those turns are, as a share of what the pilot's craft can turn...
    chaseTurnEvery: 5, // ...about how many seconds each lasts...
    chaseTime: 8, // ...and how many it keeps them up before it turns to fight
    // Battle awareness
    teamwork: 0.15, // chance to pincer a shared target, or turn onto the tail of whoever is chasing a friend
    isolationBias: 0, // 0..1: how much targeting favours enemies far from their allies, and damaged ones
    dragChance: 0, // chance a chased craft leads its pursuer across a nearby friend's guns
    retreatRatio: 3.0, // falls back toward friendly ships once enemies near it outnumber friends this many times (in a starfighter mode only when hurt, and only one pair of a squadron at a time)
    boostUse: 0.25, // chance to boost when it would help (closing, escaping)
    attackersAlone: 2, // most enemy craft that go after a human pilot flying alone (those that pilot attacks, and their wingmen, fight back as well)...
    attackersWithAllies: 1, // ...and one flying near other friendly squadrons
    // Weapons
    fireScale: 0.78, // multiplies weapon cooldown (lower fires faster)
    dualFire: true, // fires linked pairs of cannons, as a player does (every difficulty)
    // How far it misjudges where its gun target will be: up to this share of the lead, at anyone but a human pilot
    // (scatterVsPlayer is theirs).
    leadError: 1.4,
    leadFrac: 0.6, // share of the target's motion its shots lead, against a human pilot
    scatterVsPlayer: 1.4, // spread of fighter shots at a human pilot
    flakVsPlayer: 1.3, // spread of capital ship and turret shots at a human pilot
    torpFighterChance: 0, // chance a non-bomber spends a torpedo on a fighter it has lined up
    torpBomberFighterChance: 0.12,
    torpFighterDamage: 45, // the same on every difficulty
    torpCooldownScale: 2.6,
    missileMaxActive: 1, // missiles at once against a human pilot
    heatCare: 1, // how hot it lets its guns get before it rests them (1: until they overheat; sfheat.js)
    missileMinGap: 9.0,
    // How hard human pilots are hit, and how fast their shields come back out of combat
    playerMissileTaken: 0.55,
    playerHullTaken: 0.8,
    playerRegen: 1.5,
    // Commander
    commandEvery: 6, // seconds between rethinks of the squadrons' orders
    reinforce: 0, // squadrons sent to the fight where its pilots are most outnumbered
    huntStrays: 0, // 0: never; 0.5: only pilots strayed deep into its half; 1: any enemy pilot flying alone
    interceptors: 2, // squadrons sent after an enemy bomber strike, and to escort its own
    strikeHold: 0, // seconds it may hold a bomber strike waiting for the defenders to thin out
    heroTiming: 'eager' // eager: buys a Hero as soon as it can; measured: not in the opening; tactical: only at the moment it counts
  },
  medium: {
    reaction: 1.0,
    evadeTriggerScale: 1.15,
    evadeCooldown: 4.6,
    evadeTurnCap: 0.58,
    interceptTurnCap: 0.58,
    turnSkill: 0.88,
    aimDelay: 0.17,
    brakeFactor: 0.72,
    surgeFactor: 1.12,
    jinkInterval: 2.6,
    extendScale: 1.1,
    flankSpread: 50,
    coneScale: 1.0,
    telegraph: 0.15,
    missileReactDist: 560,
    missileEvadeChance: 0.62,
    missileEvadeTurn: 1.15,
    clearSixRange: 760,
    lowClear: 45,
    cover: 0.5,
    judgement: 0.6,
    adaptTime: 2.2,
    mateReaction: 0.9,
    runWeave: 0.75,
    runTurnEvery: 1.6,
    extendCurve: 0.05,
    breakHelix: 15,
    // Against a human pilot (starfighter modes only: its target, its pursuer or the craft it just passed is flown by a person)
    humanPace: 0.72, // share of its top speed it flies at...
    humanPaceHit: 0.8, // ...and while the pilot has just hit it
    humanPilotPace: 0.95, // and never faster than this share of the pilot's own craft's top speed
    humanTurn: 0.65, // share of its turn and climb rate it turns at (a pilot can stay with it in a turn)
    humanAccel: 0.75, // share of its acceleration
    humanBoostUse: 0.15, // chance to boost then
    humanExtendScale: 0.85, // multiplies extendScale: how long it runs after a pass
    humanRunWeave: 0.5, // runWeave then
    humanRunTurnEvery: 3.2, // runTurnEvery then: a long steady course the pilot can follow
    humanJinkScale: 1.5, // multiplies jinkInterval: how seldom it reverses a break
    // Chased by a human pilot
    chaseGap: 340, // how far in front of the pilot it tries to stay...
    chaseMatch: 0.5, // ...and how far that sets its speed, not humanPace (0 to 1)
    chaseSlow: 0.7, // slowest it flies then, a share of the slower craft's top speed
    chaseTurns: 1.1, // how much it favours getting away in slow turns over its other defences (a break scores 1)
    chaseTurn: 0.45, // how hard those turns are, as a share of what the pilot's craft can turn...
    chaseTurnEvery: 3.2, // ...about how many seconds each lasts...
    chaseTime: 4, // ...and how many it keeps them up before it turns to fight
    teamwork: 0.5,
    isolationBias: 0.5,
    dragChance: 0.4,
    retreatRatio: 2.5,
    boostUse: 0.55,
    attackersAlone: 2,
    attackersWithAllies: 2,
    fireScale: 0.65,
    dualFire: true,
    leadError: 1.0,
    leadFrac: 0.75,
    scatterVsPlayer: 1.05,
    flakVsPlayer: 1.0,
    torpFighterChance: 0.65,
    torpBomberFighterChance: 0.12,
    torpFighterDamage: 45,
    torpCooldownScale: 1.65,
    missileMaxActive: 1,
    heatCare: 0.9,
    missileMinGap: 5.5,
    playerMissileTaken: 1, // (player protection is Easy's alone: 2026-11-30)
    playerHullTaken: 1,
    playerRegen: 1,
    commandEvery: 4,
    reinforce: 1,
    huntStrays: 0.5,
    interceptors: 2,
    strikeHold: 12,
    heroTiming: 'measured'
  },
  hard: {
    reaction: 0.35,
    evadeTriggerScale: 0.95,
    evadeCooldown: 2.8,
    evadeTurnCap: 0.68,
    interceptTurnCap: 0.66,
    turnSkill: 1.04,
    aimDelay: 0.08,
    brakeFactor: 0.64,
    surgeFactor: 1.18,
    jinkInterval: 1.55,
    extendScale: 0.72,
    flankSpread: 72,
    coneScale: 0.8,
    telegraph: 0,
    missileReactDist: 860,
    missileEvadeChance: 0.94,
    missileEvadeTurn: 1.48,
    clearSixRange: 1050,
    lowClear: 28,
    cover: 0.9,
    judgement: 1,
    adaptTime: 1.1,
    mateReaction: 0.4,
    runWeave: 1,
    runTurnEvery: 0.75,
    extendCurve: 0.6,
    breakHelix: 75,
    // Against a human pilot (starfighter modes only: its target, its pursuer or the craft it just passed is flown by a person)
    humanPace: 1, // share of its top speed it flies at (unchanged)...
    humanPaceHit: 1, // ...and while the pilot has just hit it
    humanTurn: 1, // share of its turn rate it turns at (unchanged)
    humanBoostUse: 0.9, // chance to boost then
    humanExtendScale: 1, // multiplies extendScale: how long it runs after a pass
    humanRunWeave: 1, // runWeave then
    humanRunTurnEvery: 0.75, // runTurnEvery then: a long steady course the pilot can follow
    humanJinkScale: 1, // multiplies jinkInterval: how seldom it reverses a break
    teamwork: 0.95,
    isolationBias: 1,
    dragChance: 0.85,
    retreatRatio: 1.5,
    boostUse: 0.9,
    attackersAlone: 3,
    attackersWithAllies: 2,
    fireScale: 0.5,
    dualFire: true,
    leadError: 0.6,
    leadFrac: 1,
    scatterVsPlayer: 0.36,
    flakVsPlayer: 0.8,
    torpFighterChance: 1,
    torpBomberFighterChance: 0.22,
    torpFighterDamage: 45,
    torpCooldownScale: 1.15,
    missileMaxActive: 2,
    heatCare: 0.8,
    missileMinGap: 3.2,
    playerMissileTaken: 1,
    playerHullTaken: 1,
    playerRegen: 1.0,
    commandEvery: 2,
    reinforce: 2,
    huntStrays: 1,
    interceptors: 3,
    strikeHold: 24,
    heroTiming: 'tactical'
  }
};

DIFFICULTY.hardcore = {
  ...DIFFICULTY.hard,
  reaction: 0.25,
  aimDelay: 0.06,
  leadError: 0.45, // (its guns the steadiest: leadError and scatterVsPlayer tighter than Hard's)
  scatterVsPlayer: 0.3,
  adaptTime: 0.8,
  mateReaction: 0.25,
  teamwork: 1,
  dragChance: 1,
  missileReactDist: 1000,
  missileEvadeChance: 1,
  missileEvadeTurn: 1.6,
  commandEvery: 1.5,
  lowClear: 24,
  cover: 1
};

const ORDER = { easy: 0, medium: 1, hard: 2, hardcore: 3 };

// The hardest difficulty among the AI players (medium when there are none): what human pilots are up against, and the
// difficulty their own AI wingmen and squadrons fly at so allies stay as sharp as the enemy.
export function opponentDifficulty(world) {
  let best = null;
  for (const p of world?.players || []) if (p && !p.human && p.difficulty && (!best || (ORDER[p.difficulty] ?? 1) > (ORDER[best] ?? 1))) best = p.difficulty;
  return best || 'medium';
}

// The difficulty a unit (or a player) flies and fights at.
export function difficultyOf(world, u) {
  const p = u?.player || (u && 'human' in u ? u : null);
  if (!p) return 'medium';
  // (a craft flown at a skill of its own: Flight Academy's practice drones)
  if (DIFFICULTY[u.sfSkill]) return u.sfSkill;
  if (p.human) return opponentDifficulty(world);
  return DIFFICULTY[p.difficulty] ? p.difficulty : 'medium';
}

export const skillOf = (world, u) => DIFFICULTY[difficultyOf(world, u)];

// The row a craft flies at while it is dealing with a human pilot (a starfighter mode; one flown by a person), from its own
// `row` (skillVs: the one craft `u` flies at against `foe`): the human* knobs replace the plain ones, so a pilot gets runs and breaks that are easy to follow. (One derived row
// per difficulty, kept.)
const humanRows = new WeakMap();
export function humanRow(row) {
  if (row.humanPace === undefined) return row;
  let v = humanRows.get(row);
  if (!v) {
    v = Object.assign({}, row, {
      boostUse: row.humanBoostUse,
      extendScale: row.extendScale * row.humanExtendScale,
      runWeave: row.humanRunWeave,
      runTurnEvery: row.humanRunTurnEvery,
      jinkInterval: row.jinkInterval * row.humanJinkScale,
      vsHuman: true
    });
    humanRows.set(row, v);
  }
  return v;
}

export function skillVs(world, u, foe) {
  const row = skillOf(world, u);
  return foe && !foe.dead && world.starfighterMode && world.isPossessed?.(foe) ? humanRow(row) : row;
}
