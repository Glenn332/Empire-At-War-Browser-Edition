// The difficulty a player's own side flies at (aidifficulty.js opponentDifficulty): the hardest of the AI players, Easy
// included, and Medium only when there are none.
import assert from 'node:assert/strict';
import { opponentDifficulty, difficultyOf, skillVs, DIFFICULTY } from '../public/js/game/aidifficulty.js';

const human = { human: true };
const world = (...ds) => ({ players: [human, ...ds.map(difficulty => ({ human: false, difficulty }))] });
assert.equal(opponentDifficulty(world('easy', 'easy')), 'easy', 'all Easy AI: Easy');
assert.equal(opponentDifficulty(world('easy', 'hard')), 'hard', 'the hardest of them');
assert.equal(opponentDifficulty(world('medium', 'easy')), 'medium');
assert.equal(opponentDifficulty(world()), 'medium', 'no AI players: Medium');
assert.equal(difficultyOf(world('easy'), { player: human }), 'easy', "the player's own craft and wingmen fly at it");

// Against a human pilot (a starfighter mode) the human* knobs replace the plain ones; against anyone else, or in an RTS, the row is unchanged.
{
  const pilot = { id: 7, dead: false },
    w = { ...world('easy'), starfighterMode: {}, isPossessed: u => u === pilot },
    ai = { player: { human: false, difficulty: 'easy' } };
  const v = skillVs(w, ai, pilot);
  assert.equal(v.vsHuman, true);
  assert.equal(v.boostUse, DIFFICULTY.easy.humanBoostUse);
  assert.equal(v.extendScale, DIFFICULTY.easy.extendScale * DIFFICULTY.easy.humanExtendScale);
  assert.equal(v.runTurnEvery, DIFFICULTY.easy.humanRunTurnEvery);
  assert.equal(skillVs(w, ai, pilot), v, 'one derived row per difficulty');
  assert.equal(skillVs(w, ai, { id: 8 }), DIFFICULTY.easy, 'another craft: the plain row');
  assert.equal(skillVs({ ...w, starfighterMode: null }, ai, pilot), DIFFICULTY.easy, 'an RTS battle: the plain row');
  assert(DIFFICULTY.easy.humanPace < DIFFICULTY.medium.humanPace && DIFFICULTY.medium.humanPace < DIFFICULTY.hard.humanPace);
  assert.equal(DIFFICULTY.hard.humanPace, 1);
}
console.log('ai difficulty: ok');
