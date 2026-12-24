// A story battle (LINK_TACTICAL) loaded from a save has no galaxy waiting behind it. Its result must finish the mission as
// the unbroken battle does: the resolution the story asked for, not an invasion or an ordinary space battle.
import assert from 'node:assert/strict';

const { db } = await import('../public/js/gamedata.js');
const { setInPlace, loadSaved } = await import('../public/js/game/transit.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { LandGame } = await import('../public/js/game/landgame.js');
const linktactical = await import('../public/js/game/linktactical.js');
const { StoryFlags } = await import('../public/js/game/storyflags.js');
const { linkedTacticalSetup, finishLinkedTactical } = linktactical;
globalThis.window = globalThis;
globalThis.parent = globalThis;

const type = name => ({
  name,
  str: () => '',
  num: (_, d = 0) => d,
  bool: () => false,
  list: () => [],
  behaviors: () => new Set()
});
const types = Object.fromEntries(['Ship', 'Tank', 'Base'].map(n => [n, type(n)]));
db.type = name => types[name] || null;
db.faction = () => null;
db.constants = { num: (_, d) => d };

const unit = (nid, name, extra = {}) => ({ nid, type: types[name], ...extra });
// Two player fleets share the orbit, as they can when a mission starts; a rebuilt galaxy has them merged.
function campaign(merged) {
  const first = [unit(1, 'Ship'), unit(2, 'Ship')],
    second = [unit(3, 'Ship'), unit(4, 'Ship')],
    fleet = (nid, units) => ({ nid, owner: 'Us', planet: 0, units, path: [] });
  const planet = {
    index: 0,
    name: 'Target',
    type: type('Target'),
    owner: 'Them',
    garrison: [unit(5, 'Tank', { owner: 'Them' })],
    groundStructures: [unit(6, 'Base', { owner: 'Them' })],
    orbitalStructures: [],
    tacticalStructures: [],
    production: { space: [], ground: [] }
  };
  const log = [],
    game = Object.assign(Object.create(GalacticGame.prototype), {
      me: 'Us',
      setup: {},
      battles: { dirty: new Set(), retreat: (p, owner) => log.push(['retreat', p, owner]) },
      victory: { superweaponBattle() {}, tacticalDeaths() {}, heroKilled() {}, ownershipChanged: () => log.push(['owner']) },
      tacticalTreasury: () => null,
      galacticPerceptions: () => ({}),
      globalValues: () => ({}),
      galaxy: {
        campaign: { name: 'Test' },
        nextId: 10,
        active: 'Us',
        players: ['Us', 'Them'].map(faction => ({ faction, credits: 0 })),
        planets: [planet],
        fleets: merged ? [fleet(7, [...first, ...second])] : [fleet(7, first), fleet(8, second)]
      }
    });
  game.story = {
    eventTypes: new Map(),
    flags: new StoryFlags(),
    reasonCache: new Map(),
    battleContext: () => null,
    deaths: run => run(),
    combatDeath: (record, p, owner) => log.push(['dead', record.nid, owner]),
    planetCaptured: () => log.push(['captured']),
    stationChanged() {},
    queueDelayed: record => log.push(['delayed', record.type, record.name]),
    battleFinished: (p, owners, sides, winner, space) => log.push(['finished', owners, winner, space])
  };
  return { game, log };
}
const state = ({ game, log }) => ({
  log,
  flags: game.story.flags.snapshot(),
  owner: game.galaxy.planets[0].owner,
  fleets: game.galaxy.fleets.flatMap(f => f.units.map(u => [u.nid, f.owner])),
  garrison: game.galaxy.planets[0].garrison.map(u => [u.nid, u.owner]),
  structures: game.galaxy.planets[0].groundStructures.map(u => u.nid)
});
const plain = v => JSON.parse(JSON.stringify(v));

// The setup as a save keeps it, and the unbroken end of the same battle to compare with.
function mission(mode, result, { sandbox = false, oldSave = false } = {}) {
  const request = { planet: 0, mode, attacker: 'Us', defender: 'Them', map: 'm', hero: '', plot: 'Plot', sandbox, resolution: 1 };
  const unbroken = campaign(false),
    session = linkedTacticalSetup(unbroken.game, request);
  const cb = plain(session.setup.campaign);
  if (oldSave) for (const u of [...cb.attacker.units, ...cb.defender.units, ...cb.defender.structures]) delete u.nid;
  if (result.winner === 'defender') unbroken.game.story.queueDelayed({ type: 'STORY_MISSION_LOST', name: 'Plot' });
  finishLinkedTactical(unbroken.game, session, result);
  return { cb, unbroken: state(unbroken) };
}

let started = null;
setInPlace({ start: setup => (started = setup) });
const lost = [{ type: 'STORY_MISSION_LOST', name: 'Plot' }];

for (const winner of ['attacker', 'defender']) {
  // land, through the battle's own way back to the galaxy
  const outcome = { mode: 'land', planet: 0, sides: ['Us', 'Them'], participants: [], alive: [], winner };
  const { cb, unbroken } = mission('land', outcome);
  LandGame.prototype.returnToGalaxy.call({
    setup: { campaign: cb, linkedTactical: cb.linked, tacticalStoryPlot: 'Plot' },
    campaignOutcome: outcome,
    storyDelayed: winner === 'defender' ? lost : []
  });
  const loaded = campaign(true);
  loaded.game.applyResult(started.result);
  assert.deepEqual(state(loaded), unbroken, `a loaded land mission won by the ${winner} ends as the unbroken one`);
}

for (const oldSave of [false, true])
  for (const winner of ['attacker', 'defender']) {
    // space, with the player's fleets in the battle: the ship at 1:0 is lost
    const outcome = { planet: 0, alive: ['0:0', '0:1', '1:1'], winner, linkedStation: null, storyFlags: [[42, 1]] };
    const { cb, unbroken } = mission('space', outcome, { sandbox: true, oldSave });
    const loaded = campaign(true);
    loaded.game.applyResult(plain({ ...outcome, storyDelayed: winner === 'defender' ? lost : [], linked: linktactical.linkedRecord(cb) }));
    assert.deepEqual(state(loaded), unbroken, `a loaded space mission won by the ${winner} ends as the unbroken one`);
    assert.deepEqual(
      state(loaded).fleets.map(([id]) => id),
      [1, 2, 4],
      'only the ship lost in the battle is gone'
    );
  }

// Loading from the battle's own menu replaces the whole page, the waiting galaxy with it.
const visited = [],
  page = name => ({ location: { pathname: '/', assign: url => visited.push([name, url]) } }),
  outer = page('top');
globalThis.sessionStorage = { setItem() {} };
globalThis.location = page('frame').location;
globalThis.parent = outer;
globalThis.top = outer;
loadSaved('a');
assert.deepEqual(visited, [['top', '/']], 'a save loaded in a story battle opens in the page, not in its frame');

console.log('ok');
