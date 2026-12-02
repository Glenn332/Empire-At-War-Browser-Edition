import assert from 'node:assert/strict';
import { GalacticGame } from '../public/js/game/galactic.js';

const calls = [],
  game = {
    paused: false,
    storyMovie: null,
    rate: 2,
    story: { update: (...args) => calls.push(args) },
    pausedCall: real => GalacticGame.prototype.updateStory.call(game, real),
    netCall: (dt, held) => GalacticGame.prototype.updateStoryNet.call(game, dt, held)
  };

// A paused game still services the scripts with the application clock, so clicks and mod handlers run; their own
// game time (GetCurrentTime, Sleep and timers) stays still. Age of Legends' build filter tabs depend on this.
game.paused = true;
game.pausedCall(1 / 60);
assert.deepEqual(calls.at(-1), [0, false, 1 / 60], 'a paused game services scripts with real time but no game time');
game.storyMovie = { pausesMode: true };
game.paused = false;
game.pausedCall(1 / 60);
assert.deepEqual(calls.at(-1), [0, false, 1 / 60], 'a mode-pausing movie does the same');
game.storyMovie = null;
game.pausedCall(1 / 60);
assert.deepEqual(calls.at(-1), [1 / 30, false, 1 / 60], 'an unpaused game runs scripts at the strategic speed');

// In a lockstep game the script service stays on the logic tick; a pause keeps servicing it, other holds do not.
game.paused = true;
game.netCall(1 / 30, true);
assert.deepEqual(calls.at(-1), [0, false, 1 / 30], 'a lockstep pause still services script clicks');
game.paused = false;
game.netCall(1 / 30, true);
assert.deepEqual(calls.at(-1), [0, false, 0], 'another hold stops the scripts');
game.netCall(1 / 30, false);
assert.deepEqual(calls.at(-1), [1 / 30, false, 1 / 30], 'an unpaused lockstep tick services the scripts');

// A filter script that clicked a GUI while paused and now forces the pause button keeps the galaxy paused: only the
// story clock runs, so the filter can change without the pause shell, music and click sounds flashing.
const toggle = () => GalacticGame.prototype.scriptPauseToggle.call(game);
game.paused = true;
game.scriptPauseBypass = false;
game.scriptPauseBypassTime = 0;
game.scriptClickAt = performance.now();
assert.equal(toggle(), true, 'a pause forced soon after a UI click is handled without unpausing');
assert.equal(game.paused, true, 'the galaxy stays paused');
assert.equal(game.scriptPauseBypass, true);
game.pausedCall(1 / 60);
assert.deepEqual(calls.at(-1), [1 / 30, true, 1 / 60], 'the story clock runs during the pause bypass');
assert.equal(toggle(), true, 'the second forced pause ends the bypass');
assert.equal(game.scriptPauseBypass, false);
game.scriptClickAt = 0;
game.pausedCall(1 / 60);
assert.deepEqual(calls.at(-1), [0, false, 1 / 60], 'story time stops again');
assert.equal(toggle(), false, 'a forced pause with no recent UI click still reaches the button');
assert.equal(game.paused, true);

// A paused click services the scripts at once (Thrawn's Revenge's filter plugin needs no time), and a bypass that starts
// during that update runs its small time slice in the same frame instead of over the next few.
const recentCalls = [];
const recent = {
  paused: true,
  storyMovie: null,
  rate: 1,
  scriptPauseBypass: false,
  scriptPauseBypassTime: 0,
  scriptClickAt: performance.now(),
  story: { update: (...args) => recentCalls.push(args) }
};
GalacticGame.prototype.updateStory.call(recent, 1 / 60);
assert.deepEqual(recentCalls.at(-1), [0, true, 1 / 60], 'a recent paused click forces a story service');
assert.equal(recent.hudTimer, 0, 'and the build bar refreshes in the same frame');
const burstCalls = [],
  burst = {
    paused: true,
    storyMovie: null,
    rate: 1,
    scriptPauseBypass: false,
    scriptPauseBypassTime: 0,
    scriptClickAt: 0,
    story: {
      update: (...args) => {
        burstCalls.push(args);
        if (burstCalls.length === 1) burst.scriptPauseBypass = true;
        else if (burstCalls.length === 3) burst.scriptPauseBypass = false;
      }
    }
  };
GalacticGame.prototype.updateStory.call(burst, 1 / 60);
assert.deepEqual(burstCalls[0], [0, false, 1 / 60]);
assert.deepEqual(burstCalls.slice(1), [
  [1 / 30, true, 0],
  [1 / 30, true, 0]
]);
assert.equal(burst.scriptPauseBypass, false, 'the burst stops when the script ends the bypass');
console.log(
  'Galactic story pause servicing passed: real-time service while paused, frozen game time, lockstep holds, pause bypass and immediate UI service.'
);
