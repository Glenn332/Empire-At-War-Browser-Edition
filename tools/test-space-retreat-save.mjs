// Reinforcements called into a campaign space battle that had already jumped out when it was saved still return to
// the galaxy after loading, for both sides, as do ships that were in the battle from the start.
import assert from 'node:assert/strict';

const { db } = await import('../public/js/gamedata.js');
const { snapshot, restoreSpaceCampaign } = await import('../public/js/game/savegame.js');
const { battleResult } = await import('../public/js/game/campaignbattle.js');

const type = name => ({ name, bool: () => false, num: (tag, fallback = 0) => fallback, str: () => '', list: () => [] });
const types = { Cruiser: type('Cruiser'), Frigate: type('Frigate') };
db.type = name => types[name];
db.constants = type('GameConstants');

const teams = ['Attackers', 'Defenders'].map((factionName, id) => ({ id, factionName, players: [], upgrades: new Set() }));
const players = teams.map((team, id) => {
  const player = { id, team, factionName: team.factionName, credits: 0, stats: {}, upgrades: new Set(), everBought: new Map() };
  player.reinforcements = [];
  team.players.push(player);
  return player;
});
const world = { teams, players, units: [], squads: [], fields: [], projectiles: [], time: 60 };
world.neutral = { id: -1, team: { id: -1 } };

const left = (player, name) => ({ type: types[name], player, dead: true, retreated: true });
const lost = (player, name) => ({ type: types[name], player, dead: true, retreated: false });
const entity = new Map(),
  called = new Map(),
  waiting = [];
for (const player of players) {
  const side = player.id ? 'd' : 'a';
  entity.set(side + '-start-left', left(player, 'Cruiser')).set(side + '-start-lost', lost(player, 'Cruiser'));
  // Three called in: one frigate destroyed, another jumped out, one cruiser jumped out. One frigate still in reserve.
  called.set(player.id, [lost(player, 'Frigate'), left(player, 'Frigate'), left(player, 'Cruiser')]);
  player.reinforcements.push(types.Frigate);
  for (const [gid, name] of Object.entries({ reserve: 'Frigate', lost: 'Frigate', left: 'Frigate', cruiser: 'Cruiser' }))
    waiting.push({ gid: side + '-called-' + gid, type: types[name], team: player.id });
}
const campaign = { planet: 'Test', attacker: { team: 0, units: [] }, defender: { team: 1, units: [] } };
for (const gid of entity.keys()) campaign[gid[0] === 'a' ? 'attacker' : 'defender'].units.push({ gid });
const game = {
  world,
  map: {},
  speed: 1,
  human: players[0],
  renderer: { rig: { x: 0, y: 0, dist: 0, yaw: 0, pitch: 0 } },
  ui: { groups: new Map(), selection: [] },
  setup: { campaign, players: [], teamFactions: teams.map(team => team.factionName) },
  campaignBook: { entity, called, waiting, absent: [], station: null, orbital: new Map() }
};

const survivors = book => battleResult(world, book, campaign, 1).alive.sort();
const reload = save => {
  const loaded = { campaignBook: {} };
  restoreSpaceCampaign(loaded, JSON.parse(JSON.stringify(save)), new Map());
  return loaded.campaignBook;
};
const expected = ['a', 'd'].flatMap(side => ['called-cruiser', 'called-left', 'called-reserve', 'start-left'].map(gid => `${side}-${gid}`));
assert.deepEqual(survivors(game.campaignBook), expected);

const save = snapshot(game, 'mid-retreat');
assert.deepEqual(survivors(reload(save)), expected, 'ships that had left survive a reload');
// The battle thread starts from a save the page takes of the battle it just loaded.
game.campaignBook = reload(save);
assert.deepEqual(survivors(reload(snapshot(game, 'again'))), expected, 'and a second one');

// A save made before types were kept loads as it did.
const old = JSON.parse(JSON.stringify(save));
for (const [, list] of old.campaign.book.called) for (const ship of list) delete ship.type;
assert.deepEqual(survivors(reload(old)), ['a-called-reserve', 'a-start-left', 'd-called-reserve', 'd-start-left']);
console.log('PASS: reinforcements that left a campaign space battle before it was saved survive the reload');
