import { movieDefinitions } from './galacticmovies.js';
import { TacticalMovies } from './tacticalmovies.js';

const STARTUP_MOVIES = ['LOGO1', 'LOGO2', 'LOGO3'];
const SHOWN = 'swr-startup-movies';

const fileOf = movie => String(movie?.val('Movie_File') || '').trim();

// The movies the game opens with, in their order: Logo1, Logo2 and Logo3 of Movies.xml. One without a file is passed over.
export function startupMovies(definitions) {
  return STARTUP_MOVIES.map(name => ({ name, file: fileOf(definitions.get(name)) })).filter(movie => movie.file);
}

// The original shows them each time the program starts. Here the page is loaded again after every game, so they are shown
// once for as long as the tab is open, and again when other mods bring other movies.
export function takeUnseen(movies, storage) {
  const files = movies.map(movie => movie.file.toUpperCase()).join('|');
  try {
    if (!files || storage.getItem(SHOWN) === files) return [];
    storage.setItem(SHOWN, files);
  } catch {
    return [];
  }
  return movies;
}

// Plays the startup movies on a black screen and resolves when the last one has ended or was skipped. Escape or Space
// skips the one that plays; a touch screen has neither key, so there a tap does.
export async function playStartupMovies(audio, storage = sessionStorage) {
  const waiting = takeUnseen(startupMovies(await movieDefinitions()), storage);
  if (!waiting.length) return;
  const screen = document.createElement('div');
  screen.className = 'startup-movies';
  screen.style.cssText = 'position:fixed;inset:0;z-index:160;background:#000;touch-action:none';
  document.body.appendChild(screen);
  const movies = new TacticalMovies({ audio });
  movies.canvas.style.zIndex = '161';
  // a browser that holds sound back until the first click gets it with that click
  const onPointer = event => {
    audio.unlock();
    if (!movies.player.soundNode) movies.player.startSound();
    if (event.pointerType === 'touch') movies.skip();
  };
  screen.addEventListener('pointerdown', onPointer);
  audio.startMusicWhenAllowed?.();
  let last = performance.now(),
    request = 0;
  const step = now => {
    movies.update(Math.max(0, now - last) / 1000, false);
    last = now;
    request = requestAnimationFrame(step);
  };
  request = requestAnimationFrame(step);
  try {
    for (const { name } of waiting)
      await new Promise(resolve => {
        movies.play(name, { skippable: true });
        movies.onFinish = resolve;
      });
  } finally {
    cancelAnimationFrame(request);
    movies.dispose();
    screen.remove();
  }
}
