// Numbers a script puts in mission text, or sets as event and reward values, become the nearest whole number.
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { StoryPlots } from '../public/js/game/storyplots.js';
import { storyDialogEntry } from '../public/js/game/galacticstorydialog.js';

db.text.set('TEXT_TEST_REWARD', 'You will receive: %s x %s');
const line = (...params) => storyDialogEntry({ text: 'TEXT_TEST_REWARD', params });
assert.equal(line('Speeder', 1.4666666666666666), 'You will receive: Speeder x 1');
assert.equal(line('Speeder', 2.730834999999944), 'You will receive: Speeder x 3');
assert.equal(line('Speeder', 12), 'You will receive: Speeder x 12');
assert.equal(line('Speeder', 0), 'You will receive: Speeder x 0');
assert.equal(line('Speeder', -6), 'You will receive: Speeder x -5', 'a half is added before the cut, also below zero');
assert.equal(line('Speeder', '1.5'), 'You will receive: Speeder x 1.5', 'text a script wrote itself stays');

const event = { name: 'reward', params: [], rewards: [], type: 'STORY_CONSTRUCT', entries: [] };
const wrapper = Object.assign(Object.create(StoryPlots.prototype), { absent: () => undefined }).eventWrapperOf({}, event);
wrapper.Set_Reward_Parameter(2, 1.6);
wrapper.Set_Reward_Parameter(1, 'Coruscant');
wrapper.Set_Event_Parameter(1, 3.2);
assert.deepEqual([event.rewards[1], event.rewards[2], event.params[1]], ['Coruscant', '2', '3']);
console.log('ok');
