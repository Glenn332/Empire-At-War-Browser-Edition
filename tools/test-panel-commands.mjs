import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
const mod = process.argv.indexOf('--mod');
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), mod < 0 ? [] : [process.argv[mod + 1]]);
globalThis.fetch = async input => {
  const path = String(input);
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { panelSide, offerPanel } = await import('../public/js/game/panelside.js');
const { runCommand, recordRef } = await import('../public/js/game/galacticnet.js');
const bm = await import('../public/js/game/blackmarket.js');
const humans = new Set(['UNDERWORLD', 'EMPIRE']);
const game = { me: 'Underworld', localFaction: 'Underworld', isHuman: f => humans.has(String(f).toUpperCase()) };
assert.equal(panelSide(game, 'Underworld'), 'local', 'the local player opens its own panel');
game.me = 'Empire';
assert.equal(panelSide(game, 'Empire'), 'remote', 'while another player command runs here, no panel opens and nothing is chosen for it');
assert.equal(panelSide(game, 'Rebel'), 'ai', 'a computer player chooses at once');
const sp = { me: 'Rebel', isHuman: f => String(f).toUpperCase() === 'REBEL' };
assert.equal(panelSide(sp, 'Rebel'), 'local', 'single player keeps its own panel');
const items = await bm.loadBlackMarket();
const item = items[0],
  planetType = [...db.types.values()].find(t => t.tag.toLowerCase() === 'planet'),
  hero = [...db.types.values()].find(t => t.bool('Is_Generic_Hero') || t.bool('Is_Named_Hero'));
const record = { type: hero, owner: 'Underworld' };
const g = {
  time: 0,
  planets: [{ index: 0, type: planetType, owner: 'Empire', garrison: [record], groundStructures: [], orbitalStructures: [], pos: [0, 0, 0] }],
  fleets: [],
  players: [{ faction: 'Underworld', credits: 1000, blackMarket: [] }]
};
const events = [];
const host = { galaxy: g, net: {}, story: { generic: name => events.push(name), despawn() {} }, me: 'Underworld' };
const buy = price => ({ c: 'panel', kind: 'market', rec: recordRef(g, record), p: 0, item: item.name, price, respawn: 0 });
assert.deepEqual(runCommand(host, 'Underworld', buy(10)), {}, 'no purchase unless the game opened the market for this hero here');
offerPanel(host, 'market', record, g.planets[0], { rows: [{ item, price: 10 }], respawn: 0 });
assert.deepEqual(events, ['open_black_market_menu'], 'the shared offer signals the story without loading a panel');
const r = runCommand(host, 'Underworld', buy(-5000));
assert.equal(r.ok, true, 'a market purchase runs as a command');
assert.deepEqual(g.players[0].blackMarket, [item.name]);
assert.equal(g.players[0].credits, 1000 - 10, 'the price is the one the game offered, not the one in the command');
assert.deepEqual(runCommand(host, 'Underworld', buy(10)), {}, 'an offer is used once');
assert.deepEqual(runCommand(host, 'Empire', { c: 'panel', kind: 'market', rec: recordRef(g, record), p: 0, item: item.name, price: 10, respawn: 0 }), {}, 'never for another player unit');
{
  // a fleet unit has no owner of its own: another faction can't pick from its panel
  const enemy = { type: hero };
  g.fleets.push({ owner: 'Empire', planet: 0, units: [enemy] });
  g.players.push({ faction: 'Empire', credits: 1000, blackMarket: [] });
  offerPanel(host, 'market', { owner: 'Empire', record: enemy }, g.planets[0], { rows: [{ item, price: 10 }], respawn: 0 });
  const steal = { c: 'panel', kind: 'market', rec: recordRef(g, enemy), p: 0, item: item.name, price: 10, respawn: 0 };
  assert.deepEqual(runCommand(host, 'Underworld', steal), {}, "never another faction's fleet hero");
  g.fleets.pop();
}
{
  const { startingGalaxy, loadCampaignData } = await import('../public/js/game/galaxy.js');
  const data = await loadCampaignData();
  const gx = startingGalaxy(data, data.campaigns.get('SANDBOX_EQUAL_FOOTING_REBEL'));
  const fleet = gx.fleets.find(f => f.planet >= 0 && f.units.some(u => (u.carries || u.type).num('Max_Speed', 0) > 0));
  const far = (() => {
    const seen = new Map([[fleet.planet, null]]),
      queue = [fleet.planet];
    for (let k = 0; k < queue.length; k++) for (const l of gx.links[queue[k]] || []) if (!seen.has(l.to)) (seen.set(l.to, queue[k]), queue.push(l.to));
    const end = queue.at(-1),
      path = [];
    for (let at = end; at !== fleet.planet; at = seen.get(at)) path.unshift(at);
    return path;
  })();
  const moved = [];
  const host2 = { galaxy: gx, moveFleet: (f, to, slot, path) => (moved.push(path), true) };
  runCommand(host2, fleet.owner, { c: 'move', f: gx.fleets.indexOf(fleet), to: far.at(-1), slot: null, raid: false, ability: null, path: far });
  assert.deepEqual(moved[0], far, 'a move command carries the route its issuer chose, so every machine flies the same one');
}
console.log('ok', item.name);
