// Story rewards that work the same in a galactic plot and in a battle plot: SFX, TRIGGER_EVENT and STORY_ELEMENT,
// the FLASH_PLANET flash, and the build list rewards a battle plot hands back to the galaxy.
import assert from 'node:assert/strict';
import { GalacticStoryHost } from '../public/js/game/galacticstory.js';
import { TacticalStoryHost } from '../public/js/game/tacticalstory.js';
import { tutorialReward } from '../public/js/game/tutorialrewards.js';
import { plainGalaxyRewards } from '../public/js/game/battlepowers.js';

function makeHost(Host, game) {
  const missing = new Map();
  const host = Object.assign(Object.create(Host.prototype), {
    game,
    plots: new Map(),
    eventTypes: new Map(),
    timedEvents: new Set(),
    errors: new Map(),
    missing,
    storyGoals: [],
    resetDepth: 0
  });
  host.unsupported = name => missing.set(name, true);
  return host;
}

function plotWith(name, owner, eventNames) {
  const plot = { name, owner, events: new Map(), active: true };
  for (const eventName of eventNames) plot.events.set(eventName.toUpperCase(), { name: eventName, plot });
  return plot;
}

for (const Host of [GalacticStoryHost, TacticalStoryHost]) {
  const played = [];
  const host = makeHost(Host, { audio: { play: name => played.push(name) }, me: 'EMPIRE' });
  const fired = [];
  host.fire = event => fired.push(event.name);
  const main = plotWith('Main.xml', 'EMPIRE', ['Start', 'Later']);
  const other = plotWith('Other.xml', 'EMPIRE', ['Later']);
  const suspended = plotWith('Act_Two.xml', 'EMPIRE', []);
  suspended.active = false;
  for (const plot of [main, other, suspended]) host.plots.set(plot.name, plot);
  const reward = (name, ...rewards) => host.reward({ name: 'probe', reward: name, rewards, plot: main });

  reward('SFX', 'Unit_Select_Vader');
  assert.deepEqual(played, ['Unit_Select_Vader'], Host.name + ': SFX plays the sound event');
  reward('SFX', '');
  assert.equal(played.length, 1, Host.name + ': SFX without a name plays nothing');

  reward('TRIGGER_EVENT', 'Later');
  assert.deepEqual(fired, ['Later', 'Later'], Host.name + ': TRIGGER_EVENT fires the named event in every plot');

  reward('STORY_ELEMENT', 'Act_Two');
  assert.equal(suspended.active, true, Host.name + ': STORY_ELEMENT switches the suspended plot on');
  reward('STORY_ELEMENT', 'No_Such_Plot');

  assert.equal(host.missing.size, 0, Host.name + ': nothing reported unsupported: ' + [...host.missing.keys()]);
}

// A battle plot's build list and tech cap rewards wait for the galaxy, which takes them when the battle hands back.
{
  const host = makeHost(TacticalStoryHost, { me: 0, world: {} });
  const plot = { name: 'Battle.xml', owner: 'REBEL', events: new Map() };
  for (const name of ['BUILDABLE_UNIT', 'LOCK_UNIT', 'ENABLE_BUILDABLE', 'DISABLE_BUILDABLE', 'SET_MAX_TECH_LEVEL'])
    host.reward({ name: 'unlock', reward: name, rewards: ['X_Wing_Squadron'], plot });
  assert.equal(host.missing.size, 0);
  const handed = plainGalaxyRewards(host.galaxyRewards).map(entry => entry.reward);
  assert.deepEqual(handed, ['BUILDABLE_UNIT', 'LOCK_UNIT', 'ENABLE_BUILDABLE', 'DISABLE_BUILDABLE', 'SET_MAX_TECH_LEVEL']);
}

// FLASH_PLANET flashes the first object of the type as FLASH_OBJECT does, and stays quiet when there is none.
{
  const flashed = { type: { name: 'Corellia' }, holder: null };
  const errors = new Map();
  const host = { game: { world: { units: [flashed] } }, errors };
  assert.equal(tutorialReward(host, { name: 'flash', reward: 'FLASH_PLANET', rewards: ['Corellia'] }), true);
  assert.ok(flashed.guiFlash, 'the object carries the flash');
  tutorialReward(host, { name: 'none', reward: 'FLASH_PLANET', rewards: ['Kuat'] });
  assert.equal(errors.size, 0, 'FLASH_PLANET gives no warning for a missing object');
  tutorialReward(host, { name: 'none', reward: 'FLASH_OBJECT', rewards: ['Kuat'] });
  assert.equal(errors.size, 1, 'FLASH_OBJECT warns for a missing object');
}

console.log('story shared rewards ok');
