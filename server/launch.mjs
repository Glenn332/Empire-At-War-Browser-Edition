// Starts the game a setup asks for, in the window this module was loaded in, and keeps its clock going.
import { silentAudio } from './standins.mjs';

const FRAME_MS = 1000 / 30,
  LONGEST_FRAME = 0.1;
const quietly = () => {};

const GAMES = {
  galactic: async setup =>
    new (await import('../public/js/game/galactic.js')).GalacticGame(setup, { audio: silentAudio, progress: quietly }),
  land: async setup => new (await import('../public/js/game/landgame.js')).LandGame(setup, { audio: silentAudio, progress: quietly }),
  space: async setup => new (await import('../public/js/main.js')).Game(setup)
};

// Battles in lockstep and the galaxy step from their own timers. The others step as they are drawn, so here a timer
// stands in for the drawn frames.
function keepTime(game) {
  if (game.lock || game.galactic || game.planetaryHost) return;
  let last = performance.now();
  const timer = setInterval(() => {
    if (game.modeSuspended) return clearInterval(timer);
    const now = performance.now(),
      real = Math.min(LONGEST_FRAME, (now - last) / 1000);
    last = now;
    // (a frame catches up on a few steps at most: at a higher speed the time is taken in smaller parts)
    const parts = Math.max(1, Math.ceil(game.speed));
    for (let part = 0; part < parts; part++) game.unseenFrame(real / parts);
  }, FRAME_MS);
}

// A battle of a campaign ends with a results screen and goes back to the galaxy once that is closed. Nobody closes it
// here, so the players get a moment to read theirs and the server goes on.
function leaveResults(game) {
  if (!game.setup.campaign || game.galactic || game.setup.orbitalSpace) return;
  let shown = 0;
  const timer = setInterval(() => {
    if (!game.over || !game.campaignOutcome || ++shown < window.resultsSeconds) return;
    clearInterval(timer);
    game.tacticalStory?.generic('battle_end_closed');
    game.returnToGalaxy();
  }, 1000);
}

export async function launch(setup) {
  window.game?.dispose?.();
  const { cleanSetupNames } = await import('../public/js/net.js'),
    { autoColors } = await import('../public/js/gamedata.js'),
    { PALETTE } = await import('../public/js/game/slotrows.js'),
    { provideBonus } = await import('../public/js/game/bonusmissions.js');
  cleanSetupNames(setup);
  autoColors(setup.players, setup.teamFactions, PALETTE);
  if (setup.campaign?.galaxy?.storyBonus) await provideBonus(setup.campaign.galaxy.storyBonus);
  const game = await (GAMES[setup.mode] || GAMES.space)(setup);
  await game.start();
  keepTime(game);
  leaveResults(game);
  return game;
}
