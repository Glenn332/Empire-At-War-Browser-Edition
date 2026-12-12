import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
const mod = process.argv.indexOf('--mod');
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), mod < 0 ? [] : [process.argv[mod + 1]]);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const { loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { politicalControlStory, captureHeroStory } = await import('../public/js/game/galacticbattleevents.js');
const { StoryPlots } = await import('../public/js/game/storyplots.js');
const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
const { pollUnitMotion, pollGarrisons, recordMoveOrder } = await import('../public/js/game/tacticalunitevents.js');

const T = name => ({ name });
const event = (type, params, extra = {}) => ({ name: type, type, params, plot: { owner: 'Empire' }, prereqs: [], active: true, ...extra });
const host = events => {
  const fired = [];
  return {
    fired,
    eventTypes: new Map(events.map(e => [e.type, [e]])),
    waiting: e => !e.completed && !e.disabled && e.active,
    fire(e) {
      e.completed = true;
      fired.push(e.name);
    }
  };
};

// STORY_POLITICAL_CONTROL: a planet passes to a side the filter accepts
{
  const h = host([event('STORY_POLITICAL_CONTROL', ['Kuat', '', ''])]);
  politicalControlStory(h, { name: 'Coruscant', type: T('Coruscant'), owner: 'Empire' });
  assert.deepEqual(h.fired, [], 'another planet');
  politicalControlStory(h, { name: 'Kuat', type: T('Kuat'), owner: 'Rebel' });
  assert.deepEqual(h.fired, [], 'friendly only unless a filter is given');
  politicalControlStory(h, { name: 'Kuat', type: T('Kuat'), owner: 'Empire' });
  assert.deepEqual(h.fired, ['STORY_POLITICAL_CONTROL'], 'the plot owner takes the named planet');
  const any = host([event('STORY_POLITICAL_CONTROL', ['', '', 'FILTER_ENEMY_ONLY'])]);
  politicalControlStory(any, { name: 'Kuat', type: T('Kuat'), owner: 'Rebel' });
  assert.deepEqual(any.fired, ['STORY_POLITICAL_CONTROL'], 'no planet names any planet; enemy filter');
}

// STORY_CAPTURE_HERO: counted per hero type, filtered on the side that took it
{
  const h = host([event('STORY_CAPTURE_HERO', ['Han_Solo_Team, Leia', '2, 1', 'FILTER_FRIENDLY_ONLY'])]);
  captureHeroStory(h, [T('Han_Solo'), T('Han_Solo_Team')], 'Rebel');
  assert.deepEqual(h.fired, [], 'taken by the wrong side');
  captureHeroStory(h, [T('Han_Solo'), T('Han_Solo_Team')], 'Empire');
  assert.deepEqual(h.fired, [], 'one of two');
  captureHeroStory(h, [T('Han_Solo'), T('Han_Solo_Team')], 'Empire');
  assert.deepEqual(h.fired, ['STORY_CAPTURE_HERO'], 'team type matches, count reached');
}

// STORY_DIFFICULTY_LEVEL: fires once active when the game is at a named level
{
  const check = (difficulty, params, Host = StoryPlots) => {
    const h = Object.create(Host.prototype),
      fired = [];
    h.game = { setup: { difficulty } };
    h.fire = e => fired.push(e.name);
    h.pollEvent(event('STORY_DIFFICULTY_LEVEL', [params]), false);
    return fired.length > 0;
  };
  assert.equal(check('hard', 'Hard'), true);
  assert.equal(check('easy', 'Hard'), false);
  assert.equal(check('medium', 'Normal'), true, 'medium is normal');
  assert.equal(check('normal', 'DIFFICULTY_EASY, Medium'), true, 'lists and prefixes');
  assert.equal(check('hard', 'hard', GalacticStoryHost), true, 'galactic reads the setup level');
  assert.equal(check('medium', 'Hard', GalacticStoryHost), false);
}

// STORY_FULL_STOP and STORY_UNIT_ARRIVED
{
  const vader = { type: T('Darth_Vader'), player: { factionName: 'Empire' }, x: 0, y: 0, z: 0, radius: 10 },
    rebel = { type: T('Darth_Vader'), player: { factionName: 'Rebel' }, x: 0, y: 0, z: 0 };
  const h = host([event('STORY_FULL_STOP', ['Darth_Vader', '1', 'FILTER_FRIENDLY_ONLY']), event('STORY_UNIT_ARRIVED', ['Darth_Vader', '', ''])]);
  h.game = { world: {} };
  h.scripts = { world: { selectables: () => [vader, rebel] } };
  h.factionOf = u => u.player.factionName;
  const step = (t, x) => {
    h.time = t;
    vader.x = x;
    pollUnitMotion(h);
  };
  recordMoveOrder(h, vader, { x: 1000, y: 0 });
  step(0, 0);
  step(1, 100);
  step(2, 200);
  assert.deepEqual(h.fired, [], 'still moving');
  step(3, 200);
  assert.deepEqual(h.fired, ['STORY_FULL_STOP'], 'stopped short of its order: full stop only');
  step(4, 600);
  step(5, 995);
  step(6, 995);
  assert.deepEqual(h.fired, ['STORY_FULL_STOP', 'STORY_UNIT_ARRIVED'], 'stopped at its ordered place');
  const idle = host([event('STORY_FULL_STOP', ['Darth_Vader', '', ''])]);
  idle.scripts = { world: { selectables: () => [rebel] } };
  idle.factionOf = u => u.player.factionName;
  for (let t = 0; t < 4; t++) (idle.time = t), pollUnitMotion(idle);
  assert.deepEqual(idle.fired, [], 'a unit that never moved does not stop');
}

// STORY_GARRISON_UNIT
{
  const squad = (type, holder) => {
    const q = { type: T(type), side: 0, members: [] };
    q.members.push({ type: T(type + '_Member'), inside: holder });
    return q;
  };
  const bunker = { holds: [] },
    world = { units: [bunker] };
  const h = host([event('STORY_GARRISON_UNIT', ['Stormtrooper_Squad_Member', '2', ''])]);
  h.game = { world };
  h.factionOf = () => 'Empire';
  bunker.holds.push(squad('Stormtrooper_Squad', bunker));
  pollGarrisons(h);
  assert.deepEqual(h.fired, [], 'already inside when the event started waiting');
  const a = squad('Stormtrooper_Squad', bunker),
    b = squad('Stormtrooper_Squad', bunker);
  bunker.holds.push(a);
  pollGarrisons(h);
  pollGarrisons(h);
  assert.deepEqual(h.fired, [], 'one squad counts once');
  const out = squad('Stormtrooper_Squad', null);
  bunker.holds.push(out);
  pollGarrisons(h);
  assert.deepEqual(h.fired, [], 'a squad still outside does not count');
  bunker.holds.push(b);
  pollGarrisons(h);
  assert.deepEqual(h.fired, ['STORY_GARRISON_UNIT'], 'two squads by member type');
}

// none of the battle polls touch the world when nothing waits for them
{
  const h = host([]);
  h.game = {
    get world() {
      throw new Error('world read');
    }
  };
  pollUnitMotion(h);
  pollGarrisons(h);
}
console.log('story dormant events ok');
