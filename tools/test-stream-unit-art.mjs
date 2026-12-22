import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { preloadBudget, ensureArtState, restoreEntityTypes, ATTRACT_PRELOAD_BYTES } from '../public/js/game/artpreload.js';
import { World } from '../public/js/game/sim.js';
import { preloadModels, getModelData, modelSettled } from '../public/js/model.js';
import { SpaceMirror } from '../public/js/game/spacemirror.js';
import { UNIT } from '../public/js/game/spacerecord.js';

// 1. preloadBudget: solo skirmish/GC stream (0); net, benchmark, attract, and explicit ?preload keep their own.
assert.equal(preloadBudget({}), 0);
assert.equal(preloadBudget({ capMB: 0, net: false, attract: false, benchmark: false }), 0);
assert.equal(preloadBudget({ capMB: 128 }), 128 * 1048576);
assert.equal(preloadBudget({ capMB: 64, attract: true }), 64 * 1048576);
assert.equal(preloadBudget({ capMB: 64, benchmark: true }), 64 * 1048576);
assert.equal(preloadBudget({ attract: true }), ATTRACT_PRELOAD_BYTES);
assert.equal(preloadBudget({ net: true }), Infinity);
assert.equal(preloadBudget({ net: true, capMB: 32 }), Infinity);
assert.equal(preloadBudget({ benchmark: true }), Infinity);
// Space Battlefront spawns ships without a build queue, alone and in multiplayer (which has no setup.net there)
assert.equal(preloadBudget({ battlefront: true }), Infinity);
assert.equal(preloadBudget({ battlefront: true, capMB: 32 }), 32 * 1048576);

// 2. ensureArtState (shared by artFor and bring):
// - refuses 'here' while any dependent model is still loading (even if its own model is loaded);
// - passes a later sink array so builders do not traverse their build tree;
// - marks 'here' once every returned model has settled: a mesh, a particle effect or a missing file;
// - preserves existing 'here' and pending Promise states.
{
  const makeType = (name, model) => ({ name, str: k => (k === 'Space_Model_Name' ? model : '') });
  const loaded = new Set(['OWN_MODEL', 'HP_OK']);
  const laterSinks = [];
  const depsByType = new Map();
  const modelsForType = (type, _factions, out, _seen, later) => {
    laterSinks.push(later);
    for (const m of depsByType.get(type) || []) out.add(m);
    if (!later) out.add('BUILDABLE_UNIT_MODEL');
    return out;
  };
  // a settled name finished loading: a mesh, a particle effect (no mesh data) or a missing file
  const settled = name => loaded.has(name);

  const artState = new Map();
  const ownOnlyMissingDep = makeType('Squadron_With_Missing_Child', 'OWN_MODEL');
  depsByType.set(ownOnlyMissingDep, ['OWN_MODEL', 'HP_OK', 'MISSING_FIGHTER_OR_PROJ']);
  assert.equal(ensureArtState(artState, ownOnlyMissingDep, { factions: [], modelsForType, settled }), 'later');
  assert.equal(artState.get(ownOnlyMissingDep), 'later');
  assert.ok(Array.isArray(laterSinks.at(-1)), 'ensureArtState must pass a later sink array to modelsForType');

  const readyType = makeType('Ready_Ship', 'OWN_MODEL');
  depsByType.set(readyType, ['OWN_MODEL', 'HP_OK']);
  assert.equal(ensureArtState(artState, readyType, { factions: [], modelsForType, settled }), 'here');
  assert.equal(artState.get(readyType), 'here');

  const particleShot = makeType('Ship_With_Particle_Projectile', 'OWN_MODEL');
  depsByType.set(particleShot, ['OWN_MODEL', 'PARTICLE_PROJECTILE']);
  assert.equal(ensureArtState(artState, particleShot, { factions: [], modelsForType, settled }), 'later');
  loaded.add('PARTICLE_PROJECTILE');
  artState.delete(particleShot);
  assert.equal(ensureArtState(artState, particleShot, { factions: [], modelsForType, settled }), 'here');

  const upgradeType = makeType('Pure_Upgrade', '');
  depsByType.set(upgradeType, []);
  assert.equal(ensureArtState(artState, upgradeType, { factions: [], modelsForType, settled }), 'here');

  const pendingType = makeType('In_Flight', 'OWN_MODEL');
  const pending = Promise.resolve();
  artState.set(pendingType, pending);
  assert.equal(ensureArtState(artState, pendingType, { factions: [], modelsForType, settled }), pending);
  assert.equal(ensureArtState(artState, null, { factions: [], modelsForType, settled }), null);
  assert.equal(ensureArtState(null, readyType, { factions: [], modelsForType, settled }), null);
}

// 2b. The production default: a model whose load finished without mesh data (a particle effect or a missing file)
// is settled, so a type needing it is 'here' rather than waiting forever.
{
  await preloadModels(['__STREAM_TEST_MISSING__']);
  assert.equal(getModelData('__STREAM_TEST_MISSING__'), null);
  assert.equal(modelSettled('__STREAM_TEST_MISSING__'), true);
  assert.equal(modelSettled('__STREAM_TEST_NEVER_ASKED__'), false);
  const type = { name: 'Particle_Only', str: () => '' };
  const names = out => out.add('__STREAM_TEST_MISSING__');
  assert.equal(ensureArtState(new Map(), type, { factions: [], modelsForType: (t, f, out) => names(out) }), 'here');
  const waiting = out => out.add('__STREAM_TEST_NEVER_ASKED__');
  assert.equal(ensureArtState(new Map(), type, { factions: [], modelsForType: (t, f, out) => waiting(out) }), 'later');
}

// 3. restoreEntityTypes: collects entities, pad construction results, entity/map queues, respawns, carried units, and reinforcement pools.
{
  assert.deepEqual(restoreEntityTypes(null), []);
  const types = restoreEntityTypes({
    battle: {
      entities: [
        {
          type: 'Star_Destroyer',
          con: { result: 'Defense_Sat' },
          q: [['0:Tactical_Units', [{ type: 'TIE_Squadron' }, { type: 'Star_Destroyer' }]]]
        },
        { type: 'Nebulon_B', con: null }
      ],
      map: {
        4: { q: [['1:Tactical_Units', [{ type: 'X_Wing_Squadron' }]]] }
      },
      respawns: [{ type: 'Cargo_Ship' }],
      carried: [{ type: 'AT_AT_Transport' }],
      players: [{ reinforcements: ['Victory_Destroyer'] }, {}]
    }
  });
  assert.deepEqual(types.sort(), [
    'AT_AT_Transport',
    'Cargo_Ship',
    'Defense_Sat',
    'Nebulon_B',
    'Star_Destroyer',
    'TIE_Squadron',
    'Victory_Destroyer',
    'X_Wing_Squadron'
  ]);
}

// 4. Production World.raiseOnPad calls world.bring for both the under-construction type and Tactical_Buildable_Constructed.
{
  const brought = [];
  const builtType = { name: 'Turret_Done', str: () => '' };
  const ucType = { name: 'Turret_UC', str: k => (k === 'Tactical_Buildable_Constructed' ? 'Turret_Done' : ''), num: (_k, d) => d };
  const prevType = db.type;
  db.type = name => (name === 'Turret_Done' ? builtType : null);
  try {
    const fakeWorld = {
      bring: t => brought.push(t),
      spawn: () => ({}),
      cheatFlags: null,
      audio: { playFor() {}, playAt() {} },
      audible: () => false
    };
    const builder = { x: 10, y: 20, heading: 0, type: { bool: () => true }, obj: { visible: true } };
    const player = { adjust: null, faction: { str: () => '' } };
    World.prototype.raiseOnPad.call(fakeWorld, builder, ucType, player);
    assert.deepEqual(brought, [ucType, builtType]);
  } finally {
    db.type = prevType;
  }
}

// 5. Production SpaceMirror.prototype.apply calls world.bring for:
// - new items entering m.queues (once, not repeated on subsequent ticks),
// - worker-mode pad construction (child === -4) for e.construction.result (once).
{
  const brought = [];
  const sdType = { name: 'Queued_SD' };
  const satDoneType = { name: 'Pad_Sat_Done' };
  const prevType = db.type;
  db.type = name => (name === 'Queued_SD' ? sdType : name === 'Pad_Sat_Done' ? satDoneType : null);
  try {
    const station = { id: 1, dead: false, buildQueues: new Map(), obj: { visible: true, scale: { setScalar() {} }, updateMatrix() {} } };
    const padChild = {
      id: 2,
      dead: false,
      type: { str: k => (k === 'Tactical_Buildable_Constructed' ? 'Pad_Sat_Done' : '') },
      construction: null,
      obj: { visible: true, scale: { setScalar() {} }, updateMatrix() {} }
    };
    const fakeWorld = {
      time: 0,
      players: [{ id: 0 }],
      units: [station, padChild],
      squads: [],
      beams: [],
      fx: {},
      audio: {},
      bring: t => brought.push(t),
      holdQueues() {},
      removeUnit() {}
    };
    const fakeMirror = Object.create(SpaceMirror.prototype);
    fakeMirror.world = fakeWorld;
    fakeMirror.game = { advisor: { update() {} } };
    fakeMirror.stats = { records: 0, events: 0, failed: 0 };
    fakeMirror.byW = new Map([
      [1, station],
      [2, padChild]
    ]);
    fakeMirror.shots = new Map();
    fakeMirror.held = new Set();
    fakeMirror.warned = new Set();
    fakeMirror.applyProps = () => {};

    const unitRow = wid => {
      const r = new Array(UNIT).fill(0);
      r[0] = wid;
      r[14] = -1;
      r[15] = NaN;
      return r;
    };
    const packet = {
      time: 1,
      spawns: [],
      events: [],
      units: [...unitRow(1), ...unitRow(2)],
      points: [],
      beams: [],
      abilities: [],
      players: [],
      fresh: [],
      shots: [],
      gone: [],
      pads: [[2, -4, 15, 20]],
      queues: [[1, [['0:Tactical_Units', [['Queued_SD', 30, 30, 0]]]]]]
    };
    fakeMirror.apply(packet);
    assert.deepEqual(brought, [satDoneType, sdType]);

    // Second tick with the same pad construction and queue item must not re-call bring.
    fakeMirror.apply({ ...packet, time: 2, pads: [[2, -4, 14, 20]], queues: [[1, [['0:Tactical_Units', [['Queued_SD', 30, 29, 0]]]]]] });
    assert.deepEqual(brought, [satDoneType, sdType]);
  } finally {
    db.type = prevType;
  }
}

console.log('stream-unit-art: all checks passed');
