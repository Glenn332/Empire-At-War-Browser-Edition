import assert from 'node:assert/strict';
import { Fronts } from '../public/js/game/fronts.js';
import { Shooter } from '../public/js/game/shooter.js';
import { ShooterNet } from '../public/js/game/shooternet.js';
import { SpaceNet } from '../public/js/game/spacenet.js';
import { Overlord } from '../public/js/game/overlord.js';
import { SpaceOverlord } from '../public/js/game/spaceoverlord.js';
import { OrbitMapControls } from '../public/js/game/orbitmapcontrols.js';
import { channel } from '../public/js/game/galacticmpbattle.js';
import { GAME_TYPES, planetaryMapPicker } from '../public/js/game/multiplayer.js';
import { battlefrontLayout, fillMapLists, planetaryPairs, skirmishLists, skirmishMapRows } from '../public/js/game/lobby.js';
import { db } from '../public/js/gamedata.js';
import { skirmishMaps } from '../public/js/ted.js';

db.constants = { num: (key, fallback) => fallback };
assert.equal(GAME_TYPES.find(mode => mode.type === 'planetary').fallback, 'Battlefront');
assert.equal(GAME_TYPES.find(mode => mode.type === 'planetaryRTS').fallback, 'Planetary');
// A departing landing craft disappears without a combat death. Send the removal exactly once.
{
  const world = { time: 1, units: [], points: [] };
  const host = new ShooterNet({ world }, { role: 'host' });
  host.peers.add(1);
  host.rosterAt = Infinity;
  const sent = [];
  host.battle = { publish: events => sent.push(...events) };
  host.byId.set(120, { dead: true, gone: true, squad: { craft: true } });
  host.byId.set(121, { dead: true, gone: true, squad: {} });
  host.hostStep();
  world.time++;
  host.hostStep();
  assert.deepEqual(sent, [['gone', 120]]);
  assert.equal(host.byId.size, 0);
}

const lists = new Map();
const buttons = new Map();
const dialog = {
  on(id, click) { buttons.set(id, click); },
  enable() {},
  ctl() { return { classList: { toggle() {} }, querySelector() {} }; },
  list(id, rows, pick) {
    const list = {
      rows,
      reveal(key) { this.revealed = key; },
      select(key) {
        const row = rows.find(candidate => candidate.key === key);
        if (row) pick(row);
      }
    };
    lists.set(id, list);
    return list;
  }
};
// Only one surface and orbit share a planet. An unrelated fallback must never be shown as a pair.
const originalFetch = globalThis.fetch;
const files = ['surface.ted', 'desert.ted', 'orbit.ted', 'nebula.ted'];
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find')) return Response.json(files);
  const index = files.findIndex(file => path.includes(file));
  const planet = Buffer.from(['Forest', 'Desert', 'Desert', 'Cloud'][index], 'utf16le');
  const header = Buffer.alloc(22 + planet.length);
  header.writeUInt32LE(header.length - 8, 4);
  header.set([1, 4, index < 2 ? 1 : 2, 0, 0, 0, 2, 4, 2, 0, 0, 0, 9, planet.length], 8);
  header.set(planet, 22);
  return new Response(header);
};
const official = await skirmishMaps();
globalThis.fetch = originalFetch;
const custom = { land: ['custom-land.ted'], space: ['custom.ted'] };
const pairs = planetaryPairs(official, custom);
assert.deepEqual([...pairs], [['desert.ted', 'orbit.ted']]);
assert.equal(planetaryPairs(custom, official).size, 0);
const solo = skirmishMapRows('orbitalRTS', official, pairs);
assert.deepEqual(solo.map(row => [row.file, row.spaceMap]), [['desert.ted', 'orbit.ted']]);
// Solo can change game type without reopening the dialog. Keep the original map list intact.
{
  const original = { id: 'IDC_STAGING_MAP_LIST', y: 150, h: 209 };
  const layout = battlefrontLayout({ controls: [original] }, skirmishLists);
  assert.deepEqual(layout.extra.map(control => [control.y, control.h]), [[150, 67], [221, 67], [292, 67]]);
  assert.ok(layout.extra.every(control => control.id !== original.id));
  const rows = skirmishMapRows('battlefront', official, pairs);
  const picks = [];
  fillMapLists(dialog, skirmishLists, rows, 'orbital:desert.ted', row => picks.push(row.key));
  assert.deepEqual(picks, []);
  assert.equal(lists.get('IDC_PLANETARY_LAND_LIST').revealed, 'land:desert.ted');
  assert.equal(lists.get('IDC_PLANETARY_SPACE_LIST').revealed, 'space:orbit.ted');
  for (const { id, variant } of skirmishLists) {
    const list = lists.get(id);
    assert.ok(list.rows.every(row => row.variant === variant));
    list.select(list.rows[0].key);
  }
  assert.equal(picks.length, 3);
}
for (const type of ['planetary', 'planetaryRTS']) {
  lists.clear();
  const settings = { type };
  let changes = 0;
  planetaryMapPicker(dialog, settings, official, custom, () => changes++);
  const list = lists.get('IDC_STAGING_MAP_LIST');
  assert.equal(lists.size, type === 'planetaryRTS' ? 1 : 3);
  assert.equal(changes, 0);
  assert.equal(settings.mapFile, 'desert.ted');
  assert.equal(settings.spaceMap, 'orbit.ted');
  if (type === 'planetaryRTS') {
    assert.deepEqual(list.rows, solo);
    continue;
  }
  const combined = lists.get('IDC_PLANETARY_PAIR_LIST');
  const spaceList = lists.get('IDC_PLANETARY_SPACE_LIST');
  assert.deepEqual(combined.rows.map(row => row.note), ['Planetary']);
  assert.deepEqual(list.rows.map(row => row.note), ['Land', 'Land']);
  assert.deepEqual(spaceList.rows.map(row => row.note), ['Space', 'Space']);
  list.select('land:desert.ted');
  assert.equal(settings.mapFile, 'desert.ted');
  assert.equal(settings.spaceMap, undefined);
  spaceList.select('space:nebula.ted');
  assert.equal(settings.mapFile, 'nebula.ted');
  assert.equal(settings.spaceMap, undefined);
  combined.select('orbital:desert.ted');
  assert.equal(settings.mapFile, 'desert.ted');
  assert.equal(settings.spaceMap, 'orbit.ted');
  assert.equal(list.revealed, 'land:desert.ted');
  assert.equal(spaceList.revealed, 'space:orbit.ted');
  assert.equal(changes, 3);
  buttons.get('IDC_SELECT_CUSTOM_MAPS')();
  assert.equal(settings.spaceMap, undefined);
  buttons.get('IDC_SELECT_OFFICIAL_MAPS')();
  assert.equal(settings.spaceMap, 'orbit.ted');
}

const players = [{ human: true, peer: 0 }, { human: true, peer: 1, peers: [1, 2] }];
const setup = { players, spectators: [3], orbital: true, orbitalNet: {}, overlord: false };
const moved = [];
const world = {
  n: 101, time: 25, squads: [], dropCombatMod() {},
  places: () => new Map(),
  order: (squad, x, y) => moved.push([squad.id, x, y])
};
const game = { setup, players, world, camera: {} };
const host = game.shooterNet = new ShooterNet(game, { role: 'host' });
host.peers = new Set([1, 2, 3]);
const land = game.shooter = {
  game, world, me: 0, remotes: new Map(), names: new Map(), teamOf: new Map(), bots: new Map(),
  seatSide: Shooter.prototype.seatSide, peerSide: Shooter.prototype.peerSide
};
land.ov = new Overlord(land);
const owner = { id: 1, team: {} };
const orbit = {
  time: 25, players: [{ id: 0 }, owner], units: [], squads: [],
  min: { x: -1000, y: -1000 }, max: { x: 1000, y: 1000 }
};
const space = { setup, world: orbit, human: orbit.players[0] };
const fleet = space.spaceNet = new SpaceNet(space, { role: 'host' });
fleet.peers = host.peers;
const pilot = space.spaceShooter = { game: space, world: orbit, director: { claim() {} }, isDecor: () => false };
pilot.ov = new SpaceOverlord(pilot, false);
land.link = { ready: true, space, game: land.game };
land.link.fronts = new Fronts(land.link);
const ship = {
  id: 92, type: { str: () => '' }, x: 0, y: 0, isMobile: true, player: owner, statuses: [], abilities: [], mods: {}, order: { kind: 'idle' },
  setOrder(order) { this.order = order; }
};
orbit.units.push(ship);
const clients = new Map();
host.session = { send: (peer, message) => clients.get(peer).clientMessage(structuredClone(message)) };
for (const peer of host.peers) {
  const client = new ShooterNet({}, { role: 'client', me: peer });
  client.session = { send: (to, message) => host.hostMessage(peer, structuredClone(message)) };
  clients.set(peer, client);
}
const client = clients.get(1);
function soldier(side, id) {
  const squad = { id, side, isMobile: true };
  const unit = { side, squad, kind: 'INFANTRY', speed: 10, path: [] };
  squad.members = [unit];
  world.squads.push(squad);
  const remote = { ...unit, squad: { id: id + 100, isMobile: true } };
  remote.squad.members = [remote];
  for (const connection of clients.values()) connection.bind(host.idOf(unit), remote);
  return remote;
}
const first = soldier(1, 10), second = soldier(1, 11), enemy = soldier(0, 12);
const firstId = client.ids.get(first);
const clientGame = { setup, shooterNet: client };
const clientLand = { game: clientGame, netClient: true, me: 1 };
const link = { game: clientGame, shooter: clientLand };
const controls = new OrbitMapControls({ link }, { addEventListener() {} }, false, true);
controls.begin(0, 0, 1, 0, 2000, 2000, 0);
for (const unit of [first, second, enemy]) {
  controls.mark(unit, 100, 100);
  controls.selected.add(unit.squad);
}
controls.move({ x: 200, y: 1200 });
assert.deepEqual(moved, [[10, 200, 800], [11, 200, 800]]);
assert.equal(await client.requestMapUnit(false, client.ids.get(enemy)), null);
assert.equal(await clients.get(3).requestMapUnit(false, firstId), null);
host.mapReadyAt.set(1, 26);
assert.equal(await client.requestMapUnit(false, firstId), null);
world.time = 26;
assert.equal((await client.requestMapUnit(false, firstId)).body, first);
assert.equal(await clients.get(2).requestMapUnit(false, firstId), null);
assert.equal(land.remotes.get(1), host.byId.get(firstId));
const move = { k: 'sh-map-move', space: false, ids: [firstId, client.ids.get(enemy)], x: 5, y: 5 };
host.hostMessage(2, move);
assert.equal(moved.length, 2);
const flight = { ...move, space: true, ids: [ship.id], x: 500, y: -500 };
host.hostMessage(1, { ...flight, x: 5000 });
assert.equal(ship.order.kind, 'idle');
host.hostMessage(1, flight);
assert.equal(ship.order.kind, 'move');
assert.equal(ship.held, true);
assert.ok(await client.requestMapUnit(true, ship.id));
assert.equal(land.remotes.size, 0);
assert.equal(ship.pilot.peer, 1);
assert.equal(await clients.get(2).requestMapUnit(true, ship.id), null);
assert.ok(await client.requestMapUnit(false, firstId));
assert.equal(ship.pilot, null);
Object.assign(land.link.fronts, { surface: { side: 1 }, space: { side: 0 } });
assert.equal(await client.requestMapUnit(false, client.ids.get(second)), null);
assert.equal(await client.requestMapUnit(true, ship.id), null);
assert.equal(land.remotes.get(1), host.byId.get(firstId));

Object.assign(land.link.fronts, { surface: null, space: null });
host.release(1);
assert.equal(host.byId.get(firstId).squad.selectable, undefined);
assert.equal(host.byId.get(firstId).remote, null);
fleet.mapReadyAt.set(2, performance.now() + 3800);
assert.equal(await clients.get(2).requestMapUnit(true, ship.id), null);
fleet.mapReadyAt.delete(2);
assert.ok(await clients.get(2).requestMapUnit(true, ship.id));
pilot.seats = { free() {} };
fleet.drop(2);
assert.equal(ship.pilot, null);
assert.equal(fleet.remote.size, 0);
// A client switches views only after the host grants the clicked marker.
let controlled;
clientLand.keys = new Set();
clientLand.ov = {
  release(notify) { assert.equal(notify, false); },
  possessFrom(body) { controlled = body; }
};
controls.maps.close = () => {};
link.goSpace = () => { link.inSpace = true; };
link.goSurface = () => { link.inSpace = false; };
const localShip = { id: 501 };
link.space = {
  spaceNet: { hostId: entity => entity === localShip ? ship.id : null },
  spaceShooter: {
    state: 'deploy', ov: { unhold() {} },
    take(entity) { controlled = entity; },
    leave() { controlled = null; }
  }
};
const spaceControls = new OrbitMapControls(controls.maps, { addEventListener() {} }, true, true);
await controls.take(first);
assert.equal(controlled, first);
await spaceControls.take(localShip);
assert.equal(controlled, localShip);
assert.equal(link.inSpace, true);
assert.equal(ship.pilot.peer, 1);
assert.equal(land.remotes.size, 0);
await controls.take(second);
assert.equal(controlled, second);
assert.equal(link.inSpace, false);
assert.equal(ship.pilot, null);
assert.equal(land.remotes.get(1), host.byId.get(client.ids.get(second)));

const listeners = new Set();
const session = {
  on(event, listener) { listeners.add(listener); return () => listeners.delete(listener); },
  send(peer, message) { for (const listener of listeners) listener(peer, message); }
};
const spaceChannel = channel(session, 'planetary-space');
const received = [];
spaceChannel.on('message', (peer, message) => received.push(message.k));
session.send(1, { k: 'sh-ready' });
spaceChannel.send(1, { k: 'ss-ready' });
spaceChannel.close();
assert.deepEqual(received, ['ss-ready']);
assert.equal(listeners.size, 0);
console.log('Planetary multiplayer map orders, conflicting claims, transfers and channel isolation passed');
