import { binkHeader, NATIVE_BINK_FPS } from '../binkdata.js';
import { fetchHead } from '../vfs.js';
import { movieDefinitions } from './galacticmovies.js';

// The full-screen movies of a multiplayer conquest's story. Every player the story is told to sees them on their own
// machine, and can skip one there. The story itself runs at the host and goes by the length of the file, so it does not
// matter who skipped it, whose machine was slow to open it or that a server without a screen shows nothing.

const BINK_HEADER_BYTES = 44;

async function movieSeconds(name) {
  try {
    const movie = (await movieDefinitions()).get(name.toUpperCase()),
      file = movie?.val('Movie_File'),
      head = file && (await fetchHead(file, BINK_HEADER_BYTES));
    return head ? binkHeader(head).frames / NATIVE_BINK_FPS : 0;
  } catch (error) {
    console.warn('Story movie', name, error);
    return 0;
  }
}

// `kind` is the event the other players get: 'storyMovie' for START_MOVIE, 'scriptMovie' for a script's Play_Bink_Movie.
// Returns the status a script waits on, and the time the movie ends once its length is known.
export function playForPlayers(story, kind, name) {
  const game = story.game,
    now = () => story.serviceTime || 0,
    started = now(),
    run = { ends: Infinity };
  story.present(() => (kind === 'storyMovie' ? game.playStoryMovie?.(name) : game.playScriptMovie?.(name)), kind, [name]);
  const runs = (story.netMovies = (story.netMovies || []).filter(other => other.ends > started));
  runs.push(run);
  const ends = movieSeconds(name).then(seconds => (run.ends = Math.min(run.ends, started + seconds)));
  const finished = () => now() >= run.ends;
  return {
    status: { __wrap: true, __name: 'BinkMovieBlockStatus', Is_Valid: () => true, IsFinished: finished, Result: () => true },
    ends
  };
}

export function stopForPlayers(story) {
  const now = story.serviceTime || 0;
  for (const run of story.netMovies || []) run.ends = Math.min(run.ends, now);
  story.present(() => story.game.storyMovie?.stop(), 'stopScriptMovie', []);
}
