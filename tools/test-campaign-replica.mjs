import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
import { CampaignEvents } from '../public/js/game/campaignview.js';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]));
  const bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const { loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy, stampIds } = await import('../public/js/game/galaxy.js');
const { GalacticNet } = await import('../public/js/game/galacticnet.js');
const { stepVisibility, stepOtherVisibility } = await import('../public/js/game/galacticfog.js');
const data = await loadCampaignData();
const campaign = data.campaigns.get('MULTIPLAYER_SANDBOX_HEART_OF_THE_MAW');
const seats = ['Rebel', 'Empire'].map((faction, peer) => ({ faction, peer, human: true }));
const messages = [];
const games = seats.map(({ peer, faction }) => {
  const session = {
    on: () => () => {},
    send(to, message) { messages.push({ peer, to, message }); },
    broadcast(message) { this.send(1 - peer, message); }
  };
  const game = {
    galactic: true, galaxy: startingGalaxy(data, campaign), me: faction, localPid: peer,
    setup: { mode: 'galactic', players: structuredClone(seats), net: { session, me: peer } },
    paused: false, speed: 1, campaignEvents: new CampaignEvents(),
    syncFleetViews() {}, mpBattles: { receiveBattle(battle) { this.received = battle; } },
    netStep() { assert.fail('client ran the simulation'); },
    execute() { assert.fail('client executed an order'); }
  };
  game.galaxy.humans = ['REBEL', 'EMPIRE'];
  stepVisibility(game.galaxy, faction);
  stepOtherVisibility(game.galaxy);
  stampIds(game.galaxy);
  game.net = new GalacticNet(game, game.setup.net);
  game.net.lock.begin();
  return game;
});
const [host, client] = games;
const authority = host.net.lock.campaignStream;
const replica = client.net.lock.campaignStream;
async function deliver() {
  while (messages.length) {
    const { peer, to, message } = messages.shift();
    assert.notEqual(message.k, 'turn');
    games[to].net.lock.receive(peer, message);
    await replica.subscriber.queue;
  }
}
async function publish(now) {
  authority.publish(now);
  while (authority.publisher.connections.get(1).sending) await new Promise(resolve => setImmediate(resolve));
  await deliver();
}
try {
  const galaxy = host.galaxy;
  const nextId = galaxy.nextId;
  galaxy.storyLuaSnapshot = () => assert.fail('live updates serialized the interpreter');
  await publish(0);
  assert.equal(replica.subscriber.sequence, 1);
  assert.equal(client.galaxy.visibility.viewer, 'Empire');
  const fleet = client.galaxy.fleets[0];
  assert(fleet?.units.length);
  const unit = fleet.units[0];
  const player = galaxy.players.find(player => player.faction === 'Empire');
  player.credits += 123;
  galaxy.time = 60;
  host.net.lock.tick = 1800;
  await publish(250);
  assert.equal(client.galaxy.time, 60);
  assert.equal(client.galaxy.players.find(player => player.faction === 'Empire').credits, player.credits);
  assert.equal(client.galaxy.fleets[0], fleet);
  assert.equal(fleet.units[0], unit);
  assert.equal(galaxy.nextId, nextId);
  assert.equal(client.net.lock.step(), false);
  client.net.pump();
  assert.equal(client.net.lock.tick, 1800);
  client.net.lock.command({ c: 'select', p: 0 });
  await deliver();
  assert.deepEqual(host.net.lock.collected, [[1, { c: 'select', p: 0 }]]);
  assert.equal(client.shipRules, null);
  host.shipRules = { ranks: { levels: [{ name: 'Green', experience: 0 }] } };
  await publish(500);
  assert.deepEqual(client.shipRules, host.shipRules, 'the rules of the mods of the host count for everyone');
  client.galaxy.time = 5000;
  await publish(62000);
  assert.equal(client.galaxy.time, 60);
  console.log('Host state, client input, identity, fog and full refresh passed');
} finally {
  for (const game of games) game.net.lock.close();
}
