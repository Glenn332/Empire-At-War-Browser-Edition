// Escape during a story mission's cutscene.
//
// The mission script's own Story_Handle_Esc runs first, as in the original game; only a few missions have one, and
// it usually covers the opening scene alone. Where the script has none, or the cutscene is still running after it,
// the rest of the cutscene plays out at high speed behind a black screen with the sound off (our own addition, so
// every cutscene can be skipped). Playing it out rather than cutting it short keeps everything the script does in
// it: units it spawns, moves and teleports, objectives it adds, the camera and letterbox it gives back at the end.
// Single player story battles only; the game returns to its own speed as soon as the script hands control back.

const SKIP_SPEED = 16;
// a script that never gives control back is not fast-forwarded for ever
const SKIP_LIMIT_SECONDS = 90;

export function inStoryCutscene(game) {
  return !!(game.controlsLocked || game.tacticalCinematics?.on);
}

function canFastForward(game) {
  return !!game.setup?.campaign && !game.setup.net && !game.observer && !game.over;
}

// Escape pressed in a battle. During a cutscene or a movie the script plays, `storyEscape` hands the key to the
// mission scripts and says whether one of them took it. Returns whether the key was used.
export function escapeStoryCutscene(game, storyEscape) {
  const cutscene = inStoryCutscene(game);
  if (!cutscene && !game.tacticalMovies?.active) return false;
  const handled = !!storyEscape();
  if (!cutscene || !canFastForward(game)) return handled;
  // a script's own handler may have ended the scene already
  if (!game.cutsceneSkip && inStoryCutscene(game)) beginCutsceneSkip(game);
  return true;
}

function blackScreen() {
  if (typeof document === 'undefined') return null;
  const screen = document.createElement('div');
  screen.style.cssText = 'position:fixed;inset:0;background:#000;pointer-events:none;z-index:50';
  document.body.appendChild(screen);
  return screen;
}

function beginCutsceneSkip(game) {
  const audio = game.audio;
  game.cutsceneSkip = {
    speed: game.speed || 1,
    volume: audio ? audio.masterVolume : null,
    screen: blackScreen(),
    started: performance.now()
  };
  game.speed = SKIP_SPEED;
  audio?.setMasterVolume?.(0);
  silenceCutscene(game);
}

// The speech of the skipped scene is cut, which also tells the scripts waiting on it that it is over, and a movie
// the script plays in it is stopped the same way.
function silenceCutscene(game) {
  game.audio?.speech?.clear(true);
  if (game.tacticalMovies?.active) game.tacticalMovies.stop();
}

export function endCutsceneSkip(game) {
  const skip = game.cutsceneSkip;
  if (!skip) return;
  game.cutsceneSkip = null;
  if (game.speed === SKIP_SPEED) game.speed = skip.speed;
  if (skip.volume !== null && game.audio?.masterVolume === 0) game.audio.setMasterVolume(skip.volume);
  skip.screen?.remove();
}

// Called once a frame by the battle page.
export function stepCutsceneSkip(game) {
  const skip = game.cutsceneSkip;
  if (!skip) return;
  const tooLong = performance.now() - skip.started > SKIP_LIMIT_SECONDS * 1000;
  if (game.over || tooLong || !inStoryCutscene(game)) {
    endCutsceneSkip(game);
    return;
  }
  silenceCutscene(game);
}
