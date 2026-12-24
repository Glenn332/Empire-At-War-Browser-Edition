// A story land mission's script looks for its hero on the first frame, when only the first company has landed. The hero
// the mission is about must be that company, whatever else was dropped with them (FoC's Saleucami and Hypori).
import assert from 'node:assert/strict';

const { db } = await import('../public/js/gamedata.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
const { linkedTacticalSetup } = await import('../public/js/game/linktactical.js');
const { placeLandInvasion } = await import('../public/js/game/campaignland.js');

const define = (name, props = {}) => ({
  name,
  str: k => props[k] || '',
  num: (k, d = 0) => props[k] ?? d,
  bool: (k, d = false) => props[k] ?? d,
  has: k => k in props,
  list: k => props[k] || [],
  sub: () => [],
  behaviors: () => new Set()
});
const types = new Map(
  [
    define('Transport'),
    define('Troops'),
    define('Scouts'),
    define('Hero', { Is_Named_Hero: true }),
    define('Hero_Team', { Is_Named_Hero: true, Company_Units: ['Hero'] }),
    define('Second_Hero', { Is_Named_Hero: true }),
    define('Second_Hero_Team', { Is_Named_Hero: true, Company_Units: ['Second_Hero'] })
  ].map(t => [t.name.toUpperCase(), t])
);
db.types = types;
db.type = name => types.get(String(name).toUpperCase()) || null;
db.faction = name => (['Us', 'Them'].includes(name) ? { name, list: () => [] } : null);
db.constants = { num: (_, d) => d, bool: (_, d) => d, str: () => '', list: () => [] };

// Drops the fleet's companies on the planet and returns [first wave, reinforcements].
async function land({ event = null, hero = '', sandbox = '1', companies, dropped = companies, flagged = null }) {
  const units = companies.map(name => ({
      type: db.type('Transport'),
      carries: db.type(name),
      ...(name === flagged ? { pathfinder: true } : {})
    })),
    fleet = { owner: 'Us', planet: 0, units, path: [], leg: null },
    planet = {
      index: 0,
      name: 'Target',
      type: define('Target', { Land_Tactical_Map: 'ordinary.ted', Planet_Surface_Accessible: true }),
      owner: 'Them',
      garrison: [{ type: db.type('Troops'), owner: 'Them' }],
      groundStructures: [],
      orbitalStructures: [],
      tacticalStructures: [],
      production: { space: [], ground: [] }
    };
  let ordinary = null;
  const game = Object.assign(Object.create(GalacticGame.prototype), {
    me: 'Us',
    setup: {},
    galaxy: { campaign: { name: 'Test' }, players: [{ faction: 'Us' }, { faction: 'Them' }], planets: [planet], fleets: [fleet] },
    battles: { engage: (...args) => (ordinary = args) }
  });
  Object.defineProperty(game, 'busy', { value: false });
  const story = Object.assign(Object.create(GalacticStoryHost.prototype), {
    game,
    eventTypes: new Map(),
    errors: new Map(),
    timedEvents: new Set(),
    rewardsFor: e => e.rewards,
    battleContext: () => null
  });
  if (event)
    story.eventTypes.set(event.type, [
      {
        name: 'Start',
        active: true,
        reward: 'LINK_TACTICAL',
        rewards: ['Target', 'LAND', 'Us', 'story.ted', 'Them', hero, '', sandbox],
        ...event
      }
    ]);
  game.story = story;
  assert(game.land(fleet, 0, { records: units.filter(u => dropped.includes(u.carries.name)) }));
  assert.equal(story.errors.size, 0);
  let cb;
  if (event) {
    assert.equal(ordinary, null, 'the story battle replaces the invasion');
    cb = linkedTacticalSetup(game, game.pendingLinkedTactical).setup.campaign;
  } else {
    const ids = ordinary[4].invasionIds;
    cb = {
      sides: ['Us', 'Them'],
      attacker: {
        side: 0,
        units: units.map((u, i) => ({ gid: '0:' + i, type: u.carries.name, lead: ids.includes('0:' + i), pathfinder: !!u.pathfinder }))
      },
      defender: { side: 1, units: [], structures: [] }
    };
  }
  const first = [],
    world = {
      units: [],
      points: [],
      sites: [],
      ready: [[], []],
      garrisons: new Map(),
      time: 0,
      finishSite() {},
      reinforce() {},
      nearestOpen: (x, y) => ({ x, y }),
      spawn: async name => (first.push(name), null)
    };
  await placeLandInvasion(world, { objects: [{ type: define('Attacker Entry Position'), pos: [0, 0, 0], rot: [0, 0, 0] }] }, cb);
  return [first, world.ready[cb.attacker.side].map(t => t.name)];
}
const deploy = (...names) => ({ type: 'STORY_DEPLOY', params: [names.join(' '), 'Target'] });

assert.deepEqual(
  await land({ event: deploy('Hero'), companies: ['Troops', 'Scouts', 'Hero_Team'] }),
  [['Hero_Team'], ['Troops', 'Scouts']],
  'the hero whose landing starts the mission lands first'
);
assert.deepEqual(
  await land({ event: deploy('Hero_Team'), companies: ['Troops', 'Second_Hero_Team', 'Hero_Team'], flagged: 'Troops' }),
  [['Hero_Team'], ['Troops', 'Second_Hero_Team']],
  'ahead of the pathfinder and of the other heroes'
);
assert.deepEqual(
  await land({
    event: { type: 'STORY_LAND_ON', params: ['Target'] },
    hero: 'Hero',
    companies: ['Troops', 'Hero_Team'],
    dropped: ['Troops']
  }),
  [['Hero_Team'], ['Troops']],
  'so does the hero the reward names'
);
assert.deepEqual(
  await land({ event: deploy('Hero_Team'), hero: 'Hero', companies: ['Troops', 'Hero_Team'] }),
  [['Hero_Team'], ['Troops']],
  'the same hero named twice lands once'
);

// Unchanged: a mission that names no hero, one fought by the map's own units, and ordinary invasions.
assert.deepEqual(await land({ event: { type: 'STORY_LAND_ON', params: ['Target'] }, companies: ['Hero_Team', 'Troops', 'Scouts'] }), [
  ['Troops'],
  ['Hero_Team', 'Scouts']
]);
assert.deepEqual(await land({ event: deploy('Hero'), sandbox: '0', companies: ['Troops', 'Hero_Team'] }), [[], []]);
assert.deepEqual(await land({ companies: ['Hero_Team', 'Troops', 'Scouts'] }), [['Troops'], ['Hero_Team', 'Scouts']]);
assert.deepEqual(await land({ companies: ['Hero_Team', 'Troops', 'Scouts'], flagged: 'Scouts' }), [['Scouts'], ['Hero_Team', 'Troops']]);
console.log('PASS: the hero of a story land mission is in the first wave; other landings are unchanged');
