import assert from 'node:assert/strict';
import { GalacticGame } from '../public/js/game/galactic.js';
import { GalacticStoryHost } from '../public/js/game/galacticstory.js';

const G = GalacticGame.prototype;
const near = (a, b, msg) => assert(Math.abs(a - b) < 1e-9, `${msg}: ${a} is not ${b}`);

// A fake story: records its updates and lets a test act inside one (as a script pressing a button would).
const makeGame = (extra = {}) => {
  const game = {
    paused: false,
    storyMovie: null,
    rate: 2,
    scriptPauseBypass: false,
    scriptPauseBypassTime: 0,
    scriptPauseCommit: null,
    scriptClickAt: 0,
    calls: [],
    lead: 0,
    onUpdate: null,
    ...extra
  };
  game.story = {
    update: (...args) => {
      game.calls.push(args);
      game.onUpdate?.(game.calls.length, args);
    },
    advanceScriptClock: dt => (game.lead += dt)
  };
  for (const name of ['updateStory', 'updateStoryNet', 'scriptPauseToggle', 'endScriptPauseBypass', 'runScriptPauseBypass'])
    game[name] = G[name];
  return game;
};

// The two second fallback for an undefended planet must not expire during the battle zoom.
{
  const game = makeGame({ battle: { mode: 'space' }, rate: 4 });
  for (let i = 0; i < 60; i++) game.updateStory(1 / 60);
  assert.equal(game.calls.length, 60);
  assert.equal(game.calls.reduce((total, [step]) => total + step, 0), 0);
  game.battle = null;
  game.updateStory(1 / 60);
  near(game.calls.at(-1)[0], 4 / 60, 'story time resumes after battle');
}

// Servicing: a paused game still services the scripts with the application clock, but their game time stays still.
{
  const game = makeGame({ paused: true });
  game.updateStory(1 / 60);
  assert.deepEqual(game.calls.at(-1), [0, false, 1 / 60], 'a paused game services scripts with real time but no game time');
  game.paused = false;
  game.storyMovie = { pausesMode: true };
  game.updateStory(1 / 60);
  assert.deepEqual(game.calls.at(-1), [0, false, 1 / 60], 'a mode-pausing movie does the same');
  game.storyMovie = null;
  game.updateStory(1 / 60);
  assert.deepEqual(game.calls.at(-1), [1 / 30, false, 1 / 60], 'an unpaused game runs scripts at the strategic speed');
}

// Lockstep: the script service stays on the logic tick; a pause or a campaign script's pause keeps servicing it (the
// same on every machine), a battle being fought does not, and the pause trial never runs.
{
  const game = makeGame({ paused: true, net: {} });
  game.updateStoryNet(1 / 30, true);
  assert.deepEqual(game.calls.at(-1), [0, false, 1 / 30], 'a lockstep pause still services script clicks');
  game.paused = false;
  game.updateStoryNet(1 / 30, true);
  assert.deepEqual(game.calls.at(-1), [0, false, 1 / 30], 'a campaign script pause still services the scripts');
  game.busy = true;
  game.updateStoryNet(1 / 30, true);
  assert.deepEqual(game.calls.at(-1), [0, false, 0], 'a battle being fought stops the scripts');
  game.busy = false;
  const refreshed = [];
  game.screenText = { refreshValues: () => refreshed.push(game.calls.length) };
  game.updateStoryNet(1 / 30, false);
  assert.deepEqual(refreshed, [4], 'persistent text follows the script update without waiting for a rendered frame');
  assert.deepEqual(game.calls.at(-1), [1 / 30, false, 1 / 30], 'an unpaused lockstep tick services the scripts');
  game.paused = true;
  game.scriptClickAt = performance.now();
  assert.equal(
    game.scriptPauseToggle(() => {}),
    false,
    'multiplayer keeps the real pause press'
  );
}

// A forced pause press with no recent paused click is a real press.
{
  const game = makeGame({ paused: true });
  assert.equal(
    game.scriptPauseToggle(() => {}),
    false,
    'no recent click: the native button is pressed'
  );
  game.paused = false;
  game.scriptClickAt = performance.now();
  assert.equal(
    game.scriptPauseToggle(() => {}),
    false,
    'an unpaused galaxy: the native button is pressed'
  );
}

// A filter script (Age of Legends): pauses off, sleeps a moment, pauses on. The two presses cancel within the frame,
// the galaxy never unpauses, and only the Lua clock ran.
{
  let committed = 0;
  const game = makeGame({ paused: true, scriptClickAt: performance.now() });
  game.onUpdate = n => {
    if (n === 1) game.scriptPauseToggle(() => committed++);
    else if (n === 7) game.scriptPauseToggle(() => committed++);
  };
  game.hudTimer = 0.2;
  game.updateStory(1 / 60);
  assert.equal(game.calls.length, 7, 'the trial runs six logic ticks before the script presses pause again');
  assert.deepEqual(game.calls[0], [0, true, 1 / 60], 'the paused click services the scripts at once');
  assert.deepEqual(game.calls.slice(1), Array(6).fill([0, true, 1 / 30]), 'trial ticks give the story clock nothing');
  near(game.lead, 6 / 30, 'only the Lua clock ran');
  assert.equal(committed, 0, 'the presses cancelled');
  assert.equal(game.paused, true);
  assert.equal(game.scriptPauseBypass, false);
  assert.equal(game.hudTimer, 0, 'the build bar refreshes in the same frame');
}

// A script that only meant to unpause (a mod's own Resume button): it never takes the press back, so after the trial
// second the real press is carried out, in the same frame.
{
  let committed = 0;
  const game = makeGame({ paused: true, scriptClickAt: performance.now() });
  game.onUpdate = n => n === 1 && game.scriptPauseToggle(() => ((game.paused = false), committed++));
  game.updateStory(1 / 60);
  assert.equal(committed, 1, 'the press is carried out');
  assert.equal(game.paused, false, 'and the galaxy runs');
  assert.equal(game.scriptPauseBypass, false);
  assert.equal(game.scriptPauseCommit, null);
  assert.equal(game.calls.length, 31, 'after a second of trial ticks');
  near(game.lead, 1, 'the Lua clock is a second ahead');
}

// A press three times: off, on, then off again on the next frame. The first two cancel; the third is a fresh trial
// that ends in a real press.
{
  let committed = 0;
  const game = makeGame({ paused: true, scriptClickAt: performance.now() });
  game.onUpdate = n => (n === 1 || n === 3 || n === 4) && game.scriptPauseToggle(() => committed++);
  game.updateStory(1 / 60);
  assert.equal(committed, 0, 'the first pair cancels');
  game.updateStory(1 / 60);
  assert.equal(committed, 1, 'only the unmatched press happens');
}

// A trial started outside the story update (a click handler pressing pause) is settled on the next frame.
{
  let committed = 0;
  const game = makeGame({ paused: true, scriptClickAt: performance.now() });
  assert.equal(
    game.scriptPauseToggle(() => committed++),
    true
  );
  game.onUpdate = n => n === 4 && game.scriptPauseToggle(() => committed++);
  game.updateStory(1 / 60);
  assert.equal(committed, 0);
  assert.equal(game.scriptPauseBypass, false);
}

// The player unpausing during a trial drops it: the script's own unpause is already done.
{
  let committed = 0;
  const game = makeGame({ paused: true, scriptClickAt: performance.now() });
  game.scriptPauseToggle(() => committed++);
  game.paused = false;
  game.updateStory(1 / 60);
  assert.equal(committed, 0);
  assert.equal(game.scriptPauseBypass, false);
  assert.equal(game.calls.length, 1);
}

// The Lua clock lead: GetCurrentTime reads story time plus the lead, XML timers read story time alone, and the lead is
// paid back as the story clock runs again, so the Lua clock holds still and never goes back.
{
  const host = Object.assign(Object.create(GalacticStoryHost.prototype), {
    disposed: false,
    running: false,
    time: 10,
    scriptLead: 0,
    serviceTime: 0,
    lastLogicTick: 0,
    instances: [],
    suspended: false,
    eventTypes: new Map(),
    reasonCache: new Map(),
    game: { net: null, modeSuspended: false, paused: false, galaxy: null },
    pollEvents() {},
    replayDelayed() {},
    serviceObjectScripts() {}
  });
  host.advanceScriptClock(0.2);
  near(host.time, 10, 'story time is untouched by the trial');
  near(host.luaTime(), 10.2, 'the Lua clock ran');
  host.update(0.15, false, 0);
  near(host.luaTime(), 10.2, 'the Lua clock holds while the story catches up');
  near(host.time, 10.15, 'the story clock runs');
  host.update(0.15, false, 0);
  near(host.luaTime(), 10.3, 'once caught up the clocks run together');
  near(host.scriptLead, 0, 'the lead is paid back');
}

console.log(
  'Galactic story pause servicing passed: paused service with frozen game time, lockstep holds, pause trials that cancel or commit, and the Lua clock lead.'
);
