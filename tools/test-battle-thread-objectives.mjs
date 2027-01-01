// A campaign space battle runs its story on the battle thread, which has no page to draw on. The objectives the story
// adds, completes and removes there reach the page as a copy of the list, once per step: also the ones set while the
// story starts (t=0) and the ones a saved battle puts back, both of which happen before the battle clears its events.
import assert from 'node:assert/strict';

assert.equal(typeof document, 'undefined', 'this test stands for the battle thread, which has no document');
const { StoryPlots } = await import('../public/js/game/storyplots.js');
const { relayObjectives } = await import('../public/js/game/spacecampaignworker.js');
const { OBJECTIVE_ACTIVE, OBJECTIVE_COMPLETE, OBJECTIVE_FAILED } = await import('../public/js/game/objectives.js');

// One battle thread: a story on a game whose objective calls go through the campaign's relay, the event queue the
// worker sends to the page, and a page whose handler (Game.prototype.showObjectives) records what the panel is given.
function battle() {
  const events = [],
    page = { calls: [] },
    game = {};
  const flush = relayObjectives(game, events);
  const story = new (class extends StoryPlots {})();
  story.game = game;
  story.plots = new Map();
  story.errors = new Map();
  const reward = (name, ...rewards) => assert.equal(story.commonReward({ name, reward: name, rewards }), true, name);
  return {
    story,
    events,
    page,
    reward,
    // the worker's own order: the story is set up, the battle clears its events, then each step runs the story and flushes
    clearEvents: () => (events.length = 0),
    step() {
      flush();
      // the page receives each event as a structured clone, as postMessage delivers it
      for (const e of structuredClone(events.splice(0))) {
        assert.deepEqual(e.slice(0, 2), ['game', 'showObjectives']);
        page.calls.push({ list: e[2][0], sound: e[2][1] });
      }
    },
    shown: () => page.calls.at(-1)?.list.items.map(o => [o.id, o.state])
  };
}

// 1. a fresh start: the story adds objectives and enables the display at t=0, before the events are cleared
{
  const b = battle();
  b.reward('ADD_OBJECTIVE', 'TEXT_GOAL_CAPTURE');
  b.reward('ADD_OBJECTIVE', 'TEXT_GOAL_PROTECT');
  b.reward('ENABLE_OBJECTIVE_DISPLAY', '1');
  b.clearEvents();
  b.step();
  assert.equal(b.page.calls.length, 1, 'the start-up changes arrive as one copy');
  assert.deepEqual(b.shown(), [
    ['TEXT_GOAL_CAPTURE', OBJECTIVE_ACTIVE],
    ['TEXT_GOAL_PROTECT', OBJECTIVE_ACTIVE]
  ]);
  assert.equal(b.page.calls[0].list.display, true);
  b.step();
  assert.equal(b.page.calls.length, 1, 'a step without a change sends nothing');
}

// 2. a battle restored from a save: the saved list is put back before the events are cleared
{
  const saved = battle();
  saved.reward('ADD_OBJECTIVE', 'TEXT_GOAL_CAPTURE');
  saved.reward('ADD_OBJECTIVE', 'TEXT_GOAL_PROTECT');
  saved.reward('OBJECTIVE_COMPLETE', 'TEXT_GOAL_CAPTURE');
  const data = structuredClone(saved.story.objectives.snapshot());
  const b = battle();
  b.story.objectives.restore(data);
  b.clearEvents();
  b.step();
  assert.deepEqual(b.shown(), [
    ['TEXT_GOAL_CAPTURE', OBJECTIVE_COMPLETE],
    ['TEXT_GOAL_PROTECT', OBJECTIVE_ACTIVE]
  ]);
  assert.equal(b.page.calls.length, 1);
}

// 3. changes during the battle: add, replace, complete, fail, remove, remove all, hide
{
  const b = battle();
  b.clearEvents();
  b.reward('ADD_OBJECTIVE', 'TEXT_GOAL_CAPTURE');
  b.reward('ADD_OBJECTIVE', 'TEXT_GOAL_PROTECT');
  b.step();
  assert.equal(b.page.calls.length, 1, 'a burst within one step reaches the page as one copy');
  assert.deepEqual(b.shown(), [
    ['TEXT_GOAL_CAPTURE', OBJECTIVE_ACTIVE],
    ['TEXT_GOAL_PROTECT', OBJECTIVE_ACTIVE]
  ]);
  assert.equal(b.page.calls.at(-1).sound, false);

  b.reward('UPDATE_OBJECTIVE', 'TEXT_GOAL_CAPTURE', 'TEXT_GOAL_DESTROY');
  b.step();
  assert.deepEqual(b.shown()[0], ['TEXT_GOAL_DESTROY', OBJECTIVE_ACTIVE]);

  b.reward('OBJECTIVE_COMPLETE', 'TEXT_GOAL_DESTROY');
  b.step();
  assert.deepEqual(b.shown()[0], ['TEXT_GOAL_DESTROY', OBJECTIVE_COMPLETE]);
  assert.equal(b.page.calls.at(-1).sound, true, 'a goal that completes plays its sound on the page');

  b.reward('OBJECTIVE_FAILED', 'TEXT_GOAL_PROTECT');
  b.step();
  assert.deepEqual(b.shown()[1], ['TEXT_GOAL_PROTECT', OBJECTIVE_FAILED]);
  assert.equal(b.page.calls.at(-1).sound, true, 'a goal that fails plays its sound on the page');

  // the sound of a goal that finishes is not lost to a later silent change in the same step
  b.reward('OBJECTIVE_COMPLETE', 'TEXT_GOAL_DESTROY');
  b.reward('ADD_OBJECTIVE', 'TEXT_GOAL_HOLD');
  b.step();
  assert.equal(b.page.calls.at(-1).sound, true);

  b.reward('REMOVE_OBJECTIVE', 'TEXT_GOAL_DESTROY');
  b.step();
  assert.equal(b.page.calls.at(-1).sound, false, 'a flush resets the sound');
  assert.deepEqual(b.shown(), [
    ['TEXT_GOAL_PROTECT', OBJECTIVE_FAILED],
    ['TEXT_GOAL_HOLD', OBJECTIVE_ACTIVE]
  ]);

  b.reward('ENABLE_OBJECTIVE_DISPLAY', '0');
  b.step();
  assert.equal(b.page.calls.at(-1).list.display, false, 'hiding the list reaches the page too');
  b.reward('ENABLE_OBJECTIVE_DISPLAY', '1');
  b.step();
  assert.equal(b.page.calls.at(-1).list.display, true);

  b.reward('REMOVE_ALL_OBJECTIVES');
  b.step();
  assert.deepEqual(b.shown(), [], 'removing every objective empties the page list');

  // what crosses to the page is a copy: later changes do not reach it
  const before = b.page.calls.length;
  b.reward('ADD_OBJECTIVE', 'TEXT_GOAL_LATE');
  assert.equal(b.page.calls.length, before);
  assert.deepEqual(b.page.calls.at(-1).list.items, []);
}

console.log('battle thread objectives: ok');
