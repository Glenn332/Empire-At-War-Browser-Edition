// A mission script in a space battle points the player at a place on the map by blipping and highlighting a marker
// (FoC's Bespin piracy: where to take the Interdictor). The battle runs on its own thread and the page has no object
// for a marker, so both cues have to reach the page by place.
import assert from 'node:assert/strict';
const { TacticalMarker } = await import('../public/js/game/tacticalobjects.js');
const { plain } = await import('../public/js/game/spacebattlehooks.js');
const { SpaceRecorder } = await import('../public/js/game/spacerecord.js');
const { SpaceMirror } = await import('../public/js/game/spacemirror.js');

const marker = new TacticalMarker({ type: { name: 'Story_Trigger_Zone_00' }, id: 63641, hint: 'goal', pos: [-441, 735, 5] }, () => null);
const page = Object.assign(Object.create(SpaceMirror.prototype), { byW: new Map() });
const cross = v => page.back(structuredClone(plain(v)));

const on = cross({ unit: marker, on: true }),
  off = cross({ unit: marker, on: false });
assert.equal(on.unit.mapMarker, true);
assert.deepEqual([on.unit.x, on.unit.y, on.unit.z], [-441, 735, 5], 'the highlight knows where the marker stands');
assert.equal(on.unit, off.unit, 'turning the highlight off names the same marker');

const ship = { id: 7, dead: false, x: 10, y: 20 },
  blips = new Map([
    ['marker', { obj: marker }],
    ['ship', { obj: ship }],
    ['place', { x: 1, y: 2, until: 9 }]
  ]);
const world = { units: [], squads: [], teams: [], players: [], storyBlips: blips },
  recorder = Object.assign(Object.create(SpaceRecorder.prototype), { w: world, world, sent: new Map(), props: [], recordRoster() {} });
recorder.writeProps();
page.world = { units: [], squads: [], teams: [], players: [], dogGrid: () => ({ cells: new Map() }) };
page.byW.set(ship.id, ship);
page.applyProps({ state: structuredClone(recorder.world_) });
const shown = page.world.storyBlips;
assert.deepEqual(shown.get('marker'), { x: -441, y: 735 }, 'a marker blip is drawn where the marker stands');
assert.deepEqual(shown.get('ship'), { obj: ship }, 'a ship blip still follows the ship');
assert.deepEqual(shown.get('place'), { x: 1, y: 2, until: 9 }, 'a blip on a bare place keeps it');
marker.dead = ship.dead = true;
recorder.writeProps();
page.applyProps({ state: structuredClone(recorder.world_) });
assert.deepEqual([...page.world.storyBlips.keys()], ['place'], 'a blip goes with its marker or ship');

const twin = new TacticalMarker({ type: { name: 'Story_Trigger_Zone_00' }, id: 63641, hint: '', pos: [1, 2, 3] }, () => null);
assert.notEqual(cross({ unit: twin }).unit, on.unit, 'markers that share a map id stay apart');
console.log('PASS: marker blips and highlights of a space mission reach the page');
