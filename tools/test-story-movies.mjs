// The movies the game opens with, and the story movies of a multiplayer conquest: every player is told to show them and
// the story at the host goes on when the file is over.
import assert from 'node:assert/strict';

const frames = 90;
const head = new ArrayBuffer(44);
new Uint8Array(head).set([66, 73, 75, 105]);
const view = new DataView(head);
[[8, frames], [20, 640], [24, 360], [28, 24], [32, 1], [40, 1]].forEach(([at, value]) => view.setUint32(at, value, true));
const XML = `<Movies>
  <Movie Name="Logo1"><Movie_File>Data\\Art\\Movies\\First.bik</Movie_File></Movie>
  <Movie Name="Logo2"><Movie_File>Data\\Art\\Movies\\Second.bik</Movie_File></Movie>
  <Movie Name="Logo3"><Movie_File/></Movie>
  <Movie Name="Opening"><Movie_File>Data\\Art\\Movies\\Opening.bik</Movie_File></Movie>
</Movies>`;
globalThis.fetch = async input => {
  const path = decodeURIComponent(String(input)).toUpperCase();
  const body = path.includes('MOVIES.XML') ? new TextEncoder().encode(XML) : path.includes('OPENING.BIK') ? head : null;
  return new Response(body, { status: body ? 200 : 404 });
};
const { movieDefinitions } = await import('../public/js/game/galacticmovies.js');
const { startupMovies, takeUnseen } = await import('../public/js/game/startupmovies.js');
const { playForPlayers, stopForPlayers } = await import('../public/js/game/storynetmovies.js');
const { galacticStoryReward, storyMoviesDone } = await import('../public/js/game/storyrewards.js');

const opening = startupMovies(await movieDefinitions());
assert.deepEqual(opening.map(movie => movie.name), ['LOGO1', 'LOGO2'], 'a logo without a file is passed over');
const kept = new Map(),
  storage = { getItem: name => kept.get(name) ?? null, setItem: (name, value) => kept.set(name, value) };
assert.equal(takeUnseen(opening, storage).length, 2);
assert.equal(takeUnseen(opening, storage).length, 0, 'once for an open tab');
assert.equal(takeUnseen([{ name: 'LOGO1', file: 'other.bik' }], storage).length, 1, 'again when a mod brings other ones');

const sent = [],
  signals = [],
  story = {
    serviceTime: 10,
    game: { net: {}, playStoryMovie: name => sent.push(['here', name]), playScriptMovie: name => sent.push(['here', name]) },
    present(show, kind, args) {
      sent.push([kind, ...args]);
      show();
    },
    signal: (type, name) => signals.push([type, name])
  };
const settle = () => new Promise(resolve => setTimeout(resolve, 20));
const { status, ends } = playForPlayers(story, 'scriptMovie', 'Opening');
assert.deepEqual(sent, [['scriptMovie', 'Opening'], ['here', 'Opening']]);
assert(!status.IsFinished(), 'not over before its length is known');
assert.equal(await ends, 10 + frames / 30);
story.serviceTime = 12.9;
assert(!status.IsFinished());
story.serviceTime = 13;
assert(status.IsFinished());

const stopped = playForPlayers(story, 'scriptMovie', 'Opening').status;
stopForPlayers(story);
await settle();
assert(stopped.IsFinished(), 'Stop_Bink_Movie ends it, also before its length is known');

const missing = playForPlayers(story, 'scriptMovie', 'Not_There');
await missing.ends;
assert(missing.status.IsFinished(), 'a movie that is not there holds nothing up');

story.serviceTime = 20;
galacticStoryReward(story, { reward: 'START_MOVIE', rewards: ['Opening'] });
assert.deepEqual(sent.at(-2), ['storyMovie', 'Opening']);
await settle();
storyMoviesDone(story);
assert.deepEqual(signals, []);
story.serviceTime = 23;
storyMoviesDone(story);
storyMoviesDone(story);
assert.deepEqual(signals, [['STORY_MOVIE_DONE', 'Opening']]);
console.log('startup movies and multiplayer story movies passed');
