// The battle thread starts a battle played alone with the models of what is on the field. What a side can build loads
// when it is queued: a recorded battle holds its steps for it, an unrecorded one holds only that build.
import assert from 'node:assert/strict';

globalThis.onmessage = null;
globalThis.postMessage = () => {};
const { db } = await import('../public/js/gamedata.js');
const { modelSettled } = await import('../public/js/model.js');
const { startModels, artLoader } = await import('../public/js/game/spacebattleworker.js');

const types = new Map();
const add = (name, lists = {}) =>
  types.set(name, {
    name,
    str: key => (key === 'Space_Model_Name' ? name + '.ALO' : ''),
    list: key => lists[key] || [],
    has: key => key in lists,
    behaviors: () => new Set(),
    tuples: () => []
  });
add('Station', { Tactical_Buildable_Objects_Multiplayer: ['Cruiser', 'Frigate'], HardPoints: [] });
add('Cruiser');
add('Frigate');
add('Field_Ship');
add('Queued_Ship');
add('Reserve_Ship');
add('Satellite_Pad', { Tactical_Buildable_Objects_Multiplayer: ['Satellite_Under_Construction'] });
add('Satellite_Under_Construction', { Tactical_Buildable_Constructed: ['Satellite'] });
add('Satellite');
db.type = name => types.get(name) || null;

const message = net => ({
  net,
  mapObjects: [{ type: 'Station' }, { type: 'Satellite_Pad' }, { type: 'Not_In_The_Data' }],
  save: {
    battle: {
      entities: [{ type: 'Field_Ship' }, { type: 'Station', q: [['0:Tactical_Units', [{ type: 'Queued_Ship' }]]] }],
      players: [{ reinforcements: ['Reserve_Ship'] }]
    }
  }
});
const field = ['FIELD_SHIP.ALO', 'QUEUED_SHIP.ALO', 'RESERVE_SHIP.ALO', 'STATION.ALO'];
// a pad raises its structure the moment it is ordered: both stages are in from the start
field.push('SATELLITE_PAD.ALO', 'SATELLITE_UNDER_CONSTRUCTION.ALO', 'SATELLITE.ALO');
field.sort();
const names = m => [...startModels(m)].map(n => n.toUpperCase()).sort();
assert.deepEqual(names(message(null)), field, 'alone: the field, its queues and reserves, and what its pads raise');
assert.deepEqual(names(message({ me: 0, seed: 1 })), [...field, 'CRUISER.ALO', 'FRIGATE.ALO'].sort(), 'multiplayer: the build lists too');

// recorded: queueing a ship holds the battle's steps until its models are in
{
  const world = {};
  const resumed = new Promise(done => (world.onArtLoaded = done));
  artLoader(world, true);
  world.bring(types.get('Cruiser'));
  assert.equal(world.artLoading.size, 1, 'the steps wait');
  world.bring(types.get('Cruiser'));
  assert.equal(world.artLoading.size, 1, 'a second one of the same type adds no wait');
  await resumed;
  assert.equal(world.artLoading.size, 0);
  assert.ok(modelSettled('CRUISER.ALO'));
  assert.equal(world.artReady(types.get('Cruiser')), true);
}
// not recorded: the battle goes on and only the build waits
{
  const world = {};
  const artFor = artLoader(world, false);
  world.bring(types.get('Frigate'));
  assert.equal(world.artLoading.size, 0);
  assert.equal(world.artReady(types.get('Frigate')), false, 'a build is not finished before its models are in');
  await artFor(types.get('Frigate'));
  assert.equal(world.artReady(types.get('Frigate')), true);
  // a station made during the battle does not bring its build list
  add('Late_Station', { Tactical_Buildable_Objects_Multiplayer: ['Never_Queued'] });
  add('Never_Queued');
  await artFor(types.get('Late_Station'));
  assert.ok(modelSettled('LATE_STATION.ALO'));
  assert.equal(modelSettled('NEVER_QUEUED.ALO'), false);
  // a pad made during the battle does
  add('Late_Pad', { Tactical_Buildable_Objects_Multiplayer: ['Raised_At_Once'] });
  add('Raised_At_Once');
  await artFor(types.get('Late_Pad'));
  assert.ok(modelSettled('RAISED_AT_ONCE.ALO'), 'a pad brings what it raises');
}
console.log('space build models: all checks passed');
process.exit(0);
