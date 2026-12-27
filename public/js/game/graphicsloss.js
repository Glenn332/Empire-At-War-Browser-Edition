import { beforeFallbackReload } from '../gpu/env.js';
import { ownText } from '../ownlabels.js';
import { keepForNextPage } from './resume.js';

// When the graphics device fails for good, the page is loaded again to draw with WebGL. The game that is running is
// saved first and goes on after that; one that cannot be saved ends, and the main menu says why (our own addition).

const isPlayed = game => !!game?.setup && !game.setup.attract && !game.setup.benchmark && !game.over;

// A saved Battlefront battle would go on as an ordinary one, without the soldier or craft the player had.
const isBattlefront = game => !!(game.shooter || game.spaceShooter);

export function keepGameThroughGraphicsLoss(currentGame, tellMenu) {
  if (window.parent !== window) return;
  beforeFallbackReload(async () => {
    const game = currentGame();
    if (!isPlayed(game)) return;
    if (game.begun && !isBattlefront(game)) {
      game.paused = true;
      if (await keepForNextPage(game)) return;
    }
    tellMenu(
      ownText(
        'The graphics card stopped answering and the game could not go on. Until you close the game it draws in a simpler way that more graphics cards can handle: you can start again now.'
      )
    );
  });
}
