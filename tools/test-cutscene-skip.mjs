// Escape in a story cutscene: the script's own handler first, then the rest of the scene played out fast.
import assert from 'node:assert/strict';
const { escapeStoryCutscene, stepCutsceneSkip, inStoryCutscene } = await import('../public/js/game/cutsceneskip.js');

function battle({ campaign = true, net = false } = {}) {
  const speech = { cleared: 0, clear() { this.cleared++; } };
  const audio = { masterVolume: 0.8, speech, setMasterVolume(v) { this.masterVolume = v; } };
  const movies = { active: false, stopped: 0, stop() { this.active = false; this.stopped++; } };
  return {
    setup: { campaign: campaign ? {} : undefined, net },
    speed: 2,
    controlsLocked: true,
    tacticalCinematics: { on: true },
    tacticalMovies: movies,
    audio
  };
}

{
  const game = battle();
  game.tacticalMovies.active = true;
  let asked = 0;
  assert.equal(escapeStoryCutscene(game, () => ++asked && false), true, 'a scene without a handler is still skipped');
  assert.equal(asked, 1, 'the scripts are asked first');
  assert.equal(game.speed, 16);
  assert.equal(game.audio.masterVolume, 0);
  assert.equal(game.tacticalMovies.stopped, 1, 'a movie in the scene is stopped');
  assert.ok(game.audio.speech.cleared >= 1, 'the speech of the scene is cut');
  stepCutsceneSkip(game);
  assert.ok(game.cutsceneSkip, 'still in the scene');
  game.controlsLocked = false;
  game.tacticalCinematics.on = false;
  assert.equal(inStoryCutscene(game), false);
  stepCutsceneSkip(game);
  assert.equal(game.cutsceneSkip, null, 'ends when the script hands control back');
  assert.equal(game.speed, 2, 'the speed from before comes back');
  assert.equal(game.audio.masterVolume, 0.8);
}

{
  const game = battle();
  const handler = () => {
    game.controlsLocked = false;
    game.tacticalCinematics.on = false;
    return true;
  };
  assert.equal(escapeStoryCutscene(game, handler), true);
  assert.equal(game.cutsceneSkip, undefined, 'a handler that ends the scene leaves nothing to fast-forward');
  assert.equal(game.speed, 2);
}

{
  const game = battle({ net: true });
  assert.equal(escapeStoryCutscene(game, () => false), false, 'not in multiplayer');
  assert.equal(game.speed, 2);
  const skirmish = battle({ campaign: false });
  assert.equal(escapeStoryCutscene(skirmish, () => true), true, 'outside a campaign only the scripts decide');
  assert.equal(skirmish.speed, 2);
}

{
  const game = battle();
  game.controlsLocked = false;
  game.tacticalCinematics.on = false;
  assert.equal(escapeStoryCutscene(game, () => assert.fail('no scene, no call')), false);
}

{
  const game = battle();
  escapeStoryCutscene(game, () => false);
  game.over = true;
  stepCutsceneSkip(game);
  assert.equal(game.cutsceneSkip, null, 'a battle that ends during the skip gets its sound back');
  assert.equal(game.audio.masterVolume, 0.8);
}
console.log('ok');
