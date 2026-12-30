// Space skirmishes on maps that place each faction's base, when a side has none of its own (our own addition): the side
// takes over a start area nobody uses, with the base objects of its own faction. Runs on all base game space maps.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), [], { expansion: false });
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11).split('&')[0]), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const { useEdition } = await import('../public/js/edition.js');
useEdition('eaw');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadMap, skirmishMaps } = await import('../public/js/ted.js');
const { StartAreas } = await import('../public/js/game/mapstartareas.js');
const { playersForOwner } = await import('../public/js/game/mapowners.js');

// sides: per side the factions of its players
function start(map, sides, extra = {}) {
  const players = sides.flatMap((factions, team) => factions.map(faction => ({ team, faction })));
  const areas = new StartAreas(map, { mode: 'space', teamFactions: sides.map(factions => factions[0]), players, ...extra });
  const teams = sides.map((_, id) => ({ id })),
    world = { teams, players: players.map(({ team, faction }, id) => ({ id, team: teams[team], factionName: faction })) };
  const bases = [],
    markers = sides.map(() => 0);
  let others = 0;
  for (const object of map.objects) {
    if (object.owner < 0) continue;
    const found = areas.playersFor(object, world),
      type = areas.typeFor(object) || object.type;
    if (/^PLAYER_0_SPAWN/i.test(type.name) && found?.[0]) markers[found[0].team.id]++;
    if (!found?.[0] || type.behaviors().has('MARKER')) continue;
    if (type.behaviors().has('DUMMY_STAR_BASE')) bases.push({ type: type.name, player: found[0], x: object.pos[0], y: object.pos[1] });
    else others++;
  }
  return { areas, world, bases, markers, others };
}
const summary = ({ bases }) => bases.map(base => base.player.team.id + ' ' + base.type).sort();
const REBEL = 'Skirmish_Rebel_Star_Base_1',
  EMPIRE = 'Skirmish_Empire_Star_Base_1';

const maps = (await skirmishMaps()).space;
assert.equal(maps.length, 16);
for (const name of maps) {
  const map = await loadMap(name);
  for (const sides of [
    [['Rebel'], ['Empire']],
    [['Empire'], ['Rebel']],
    [
      ['Rebel', 'Rebel'],
      ['Empire', 'Empire']
    ]
  ]) {
    const { areas, world } = start(map, sides);
    assert.ok(!areas.shared, name);
    for (const object of map.objects) {
      if (object.owner < 0) continue;
      assert.equal(areas.typeFor(object), object.type);
      assert.deepEqual(
        areas.playersFor(object, world),
        playersForOwner([...db.factions.values()][object.owner], object.type, world.players)
      );
    }
  }
  for (const [faction, base] of [
    ['Rebel', REBEL],
    ['Empire', EMPIRE]
  ]) {
    const same = start(map, [[faction], [faction]]);
    assert.ok(same.areas.shared, name);
    assert.deepEqual(summary(same), ['0 ' + base, '1 ' + base], name);
    assert.deepEqual(same.markers, [1, 1], name);
    assert.ok(Math.hypot(same.bases[0].x - same.bases[1].x, same.bases[0].y - same.bases[1].y) > 1000, name);
    assert.deepEqual(
      summary(
        start(map, [
          [faction, faction],
          [faction, faction]
        ])
      ),
      ['0 ' + base, '1 ' + base],
      name
    );
    // a save from before this keeps what it had, one from now keeps its two bases
    assert.deepEqual(summary(start(map, [[faction], [faction]], { restore: { battle: {} } })), ['0 ' + base], name);
    assert.deepEqual(summary(start(map, [[faction], [faction]], { restore: { battle: { sharedStarts: true } } })), [
      '0 ' + base,
      '1 ' + base
    ]);
  }
  // teams of mixed factions: no side holds both bases while the other has none
  assert.deepEqual(summary(start(map, [['Rebel', 'Empire'], ['Rebel']])), ['0 ' + EMPIRE, '1 ' + REBEL], name);
  assert.deepEqual(
    summary(
      start(map, [
        ['Rebel', 'Empire'],
        ['Rebel', 'Empire']
      ])
    ),
    ['0 ' + REBEL, '1 ' + EMPIRE],
    name
  );
  // more sides than bases: the third side has none, and the first two keep theirs
  assert.deepEqual(summary(start(map, [['Rebel'], ['Rebel'], ['Rebel']])), ['0 ' + REBEL, '1 ' + REBEL], name);
  // other kinds of battle are not touched
  for (const kind of ['attract', 'campaign', 'linkedTactical', 'instant'])
    assert.ok(!new StartAreas(map, { teamFactions: ['Rebel', 'Rebel'], players: [{ team: 0 }, { team: 1 }], [kind]: {} }).shared, kind);
}

// the shipyard of Kuat has parked fighters for the Empire only: a Rebel side there does not get them
const kuat = await loadMap('_MP_SPACE_KUAT.TED');
assert.equal(start(kuat, [['Rebel'], ['Rebel']]).others, 0);
assert.ok(start(kuat, [['Empire'], ['Empire']]).others > 100);

// a higher level stays that level, and with several free areas the farthest one is taken
const order = [...db.factions.values()],
  owner = name => order.findIndex(faction => faction.name.toUpperCase() === name.toUpperCase()),
  object = (faction, type, x) => ({ owner: owner(faction), type: db.type(type), pos: [x, 0, 0], rot: [0, 0, 0] });
{
  const map = { objects: [object('Rebel', REBEL, 0), object('Empire', 'Skirmish_Empire_Star_Base_3', 5000)] };
  assert.deepEqual(summary(start(map, [['Rebel'], ['Rebel']])), ['0 ' + REBEL, '1 Skirmish_Rebel_Star_Base_3']);
}
{
  // the only base belongs to a faction nobody plays: it would help one side only
  const map = { objects: [object('Empire', EMPIRE, 0)] };
  assert.deepEqual(summary(start(map, [['Rebel'], ['Rebel']])), []);
  // the other faction's ships are not handed over
  const fleet = { objects: [object('Rebel', REBEL, 0), object('Empire', EMPIRE, 5000), object('Empire', 'Star_Destroyer', 6000)] };
  assert.equal(start(fleet, [['Rebel'], ['Rebel']]).others, 0);
  assert.equal(start(fleet, [['Empire'], ['Empire']]).others, 1);
}
{
  // the save says that the bases are shared out, also when the battle thread writes it
  const { World } = await import('../public/js/game/sim.js');
  const { snapshot } = await import('../public/js/game/savegame.js');
  const { battleSnapshot } = await import('../public/js/game/spaceprobe.js');
  const nothing = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
  const world = new World({ scene: nothing, fx: nothing, audio: nothing, map: kuat });
  const page = {
    world,
    map: kuat,
    setup: { mode: 'space', mapFile: kuat.file, teamFactions: ['Rebel', 'Rebel'], players: [] },
    renderer: { rig: { x: 0, y: 0, dist: 1, yaw: 0, pitch: 0 } },
    ui: { groups: new Map(), selection: [] },
    speed: 1
  };
  globalThis.location ||= { search: '' };
  assert.equal(snapshot(page).battle.sharedStarts, undefined);
  world.sharedStarts = true;
  assert.equal(snapshot(page).battle.sharedStarts, true);
  assert.equal(battleSnapshot(page).sharedStarts, true);
  const thread = readFileSync(new URL('../public/js/game/spacebattleworker.js', import.meta.url), 'utf8');
  assert.match(thread, /w\.sharedStarts = !!m\.sharedStarts/);
}
console.log('shared starts ok');
process.exit(0);
