// A browser draws nothing for a page nobody looks at, and a battle on the page steps as it draws. When that page hosts a
// battle with pilots, it would stand still for all the others while the host looks at something else. So a clock of its
// own keeps it going there, without a picture.
import { ticker } from '../net.js';

const MOST = 0.1; // seconds of the battle at once

// Steps the battle of `game` for the time since its last frame or steps. Steps that take longer than the time they are
// for would be late again at once, and the messages of the other players would wait behind them for ever. Then the battle
// runs slower.
export function stepHidden(game, now = () => performance.now()) {
  const from = now(),
    seconds = Math.max(0, Math.min(MOST, (from - game.last) / 1000));
  if (!game.paused && !game.orbitalWin && !game.tacticalMovies?.pausesMode) {
    if (game.mirror) stepCopy(game, seconds);
    else game.ownClockFrame(seconds);
    game.scripts?.updateStory(seconds * game.speed);
  }
  const to = now();
  game.last = to - from > seconds * 1000 ? to : from;
}

// The battle runs on a thread of its own, and only what this page shows of it has to keep up.
function stepCopy({ mirror, spaceNet }, seconds) {
  spaceNet?.clientFrame(seconds);
  mirror.frame(seconds);
}

// Returns what ends it, or null on a dedicated server: its page is always hidden, and it steps its battles itself.
export function keepHosting(game, seconds, isHidden = () => document.hidden) {
  if (globalThis.headlessHost) return null;
  const clock = ticker(seconds * 1000, () => {
    if (game.over) clock.stop();
    else if (isHidden()) stepHidden(game);
  });
  return clock;
}
