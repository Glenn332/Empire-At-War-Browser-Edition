import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
import { CampaignEvents, showPlayers } from '../public/js/game/campaignview.js';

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

  // What the host shows a side reaches that side's players, and the host itself only when it plays that side.
  const heard = games.map(() => []);
  games.forEach((game, seat) => {
    game.audio = { play: name => heard[seat].push(name) };
    game.planetDestroyed = planet => heard[seat].push('destroyed ' + planet.index);
  });
  showPlayers(host, 'Empire', 'sound', 'for the client');
  showPlayers(host, 'Rebel', 'sound', 'for the host');
  showPlayers(host, null, 'sound', 'for everyone');
  Object.assign(host, { me: 'Empire', localFaction: 'Rebel', localAudio: host.audio, audio: { play() {} } });
  showPlayers(host, 'Rebel', 'sound', 'during an order of the client');
  Object.assign(host, { me: 'Rebel', audio: host.localAudio });

  // A queued unit stays the same object, so a click on it can still be turned into an order.
  const index = galaxy.planets.findIndex(planet => !planet.background);
  const queue = galaxy.planets[index].production.space;
  const type = unit.type;
  queue.push({ type, owner: 'Empire', total: 10, left: 1 }, { type, owner: 'Empire', total: 10, left: 10 });
  // Where a player put a unit in the slots of a planet stays that player's own.
  unit.guiIndex = 4;
  galaxy.fleets[0].units[0].guiIndex = 1;
  await publish(62500);
  assert.deepEqual(heard[1], ['for the client', 'for everyone']);
  assert.deepEqual(heard[0], ['for the host', 'for everyone', 'during an order of the client']);
  assert.equal(client.galaxy.fleets[0].units[0].guiIndex, 4);
  const second = client.galaxy.planets[index].production.space[1];
  queue.shift();
  queue[0].left = 9;
  galaxy.planets[index].destroyed = true;
  // A fleet in hyperspace flies on between two updates, and follows the host without a jump.
  const flying = galaxy.fleets[0];
  const [from, to] = [[0, 0, 0], [1000, 0, 0]];
  flying.leg = { a: 0, b: 1, from, to, dir: [1, 0, 0], speed: 2, t: 10 };
  flying.pos = [20, 0, 0];
  await publish(63000);
  assert.equal(client.galaxy.planets[index].production.space[0], second);
  assert.equal(heard[1].at(-1), 'destroyed ' + index);
  const shown = client.galaxy.fleets[0];
  replica.glide(6);
  assert.equal(shown.pos[0], 32);
  flying.leg.t = 13;
  await publish(63500);
  assert.equal(shown.pos[0], 32);
  replica.glide(1);
  assert(shown.pos[0] > 32 && shown.pos[0] < 34, 'the client takes back a small lead gradually');
  flying.leg.t = 300;
  await publish(64000);
  assert.equal(shown.leg.t, 300);
  console.log('Host state, client input, identity, fog and full refresh passed');
} finally {
  for (const game of games) game.net.lock.close();
}
