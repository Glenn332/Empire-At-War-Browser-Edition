import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

// The battle report of a multiplayer battle: a joined machine is sent the battle by the host, and its report shows the
// host's figures, during the battle and once it is decided.
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { SpectatorView } = await import('../public/js/game/spectator.js');
const { LandGame } = await import('../public/js/game/landgame.js');
const { LandWorld } = await import('../public/js/game/land.js');
const { networkLand } = await import('../public/js/game/landauthority.js');
const { loadMap } = await import('../public/js/ted.js');

const FACTIONS = ['Rebel', 'Empire'];
const map = await loadMap('_Land_Planet_Bestine_02.ted');
const channel = [];

async function machine(host) {
  const world = new LandWorld(map, new THREE.Scene(), { factions: FACTIONS, teams: [0, 1] });
  world.fixed = true;
  const game = Object.assign(Object.create(LandGame.prototype), {
    world,
    setup: { fog: false },
    factions: FACTIONS,
    teams: [0, 1],
    me: host ? 0 : 1,
    myTeam: host ? 0 : 1,
    players: FACTIONS.map((faction, index) => ({ name: faction, human: true, peer: index })),
    losses: new Map(),
    end() {
      this.tacticalWinner = this.world.winner;
      this.reportView.finished(this.tacticalWinner);
    }
  });
  world.onDeath = unit => game.countDeath(unit);
  // The guest gets its troops from the host: both worlds share one count of ids here, so its own would be others.
  if (host) {
    await world.spawn('Rebel_Infantry_Squad', 100, 100, 0, 0);
    await world.spawn('Rebel_Infantry_Squad', 160, 100, 0, 0);
    await world.spawn('Imperial_Stormtrooper_Squad', 400, 400, 0, 1);
  }
  world.spawnsPending = 0;
  game.reportView = new SpectatorView(game, 'land', { quiet: true });
  game.lock = {
    game,
    host,
    peers: host ? [1] : [0],
    gone: new Set(),
    started: true,
    tick: 0,
    tx: (peer, message) => channel.push([peer, JSON.parse(JSON.stringify(message))])
  };
  networkLand(game);
  return game;
}

const host = await machine(true),
  guest = await machine(false),
  hostStream = host.lock.tacticalStream,
  guestStream = guest.lock.tacticalStream;
let now = performance.now() + 1000;
async function deliver() {
  host.lock.tick++;
  host.world.time += 0.5;
  host.reportView.update();
  hostStream.publish((now += 1000));
  while (hostStream.publisher.connections.get(1).sending) await new Promise(resolve => setImmediate(resolve));
  while (channel.length) {
    const [peer, message] = channel.shift();
    if (peer === 1) guestStream.receive(0, message);
    else hostStream.receive(1, message);
    await guestStream.subscriber.queue;
  }
  await guestStream.view.playUpTo(Infinity);
  assert.equal(guest.lock.tick, host.lock.tick);
  guest.reportView.update();
}
const totals = game => game.reportView.src.totals();

try {
  await deliver();
  assert.deepEqual(totals(guest), totals(host));

  // One order stays one order, however many updates it takes to finish; a second of the same type is another.
  const order = (type, left) => ({ type: db.type(type), left, total: 10, side: 1 });
  const queue = host.world.queues[1].units;
  queue.push(order('Imperial_Stormtrooper_Squad', 10));
  for (let update = 0; update < 5; update++) {
    queue[0].left -= 1;
    await deliver();
  }
  assert.deepEqual([totals(host)[1].built, totals(guest)[1].built], [1, 1]);
  queue.push(order('Imperial_Stormtrooper_Squad', 10));
  await deliver();
  queue.shift();
  await deliver();
  assert.deepEqual([totals(host)[1].built, totals(guest)[1].built], [2, 2]);

  // Losses, who made the kill and what was earned.
  host.world.earned[1] = 750;
  host.world.collected[1] = 2000;
  const { company } = host.world.squads.find(entry => entry.side === 0);
  for (const squad of host.world.squads.filter(entry => entry.side === 0 && entry.company === company))
    for (const unit of squad.members.slice()) {
      unit.hitBy = 1;
      host.world.onDeath(unit);
      unit.dead = true;
      squad.members = squad.members.filter(member => member !== unit);
    }
  await deliver();
  assert.deepEqual(
    totals(host).map(({ lost, killed }) => [lost, killed]),
    [
      [1, 0],
      [0, 1]
    ]
  );
  assert.deepEqual(totals(guest), totals(host));
  assert.equal(guest.reportView.stats[1].income, 2750);
  assert.deepEqual(
    guest.reportView.deaths.map(death => death.type.name),
    ['Rebel_Infantry_Squad']
  );

  // Troops from a garrison building take no population, on both machines.
  const { company: garrison } = host.world.squads.find(entry => entry.side === 1),
    before = host.world.popUsed(1);
  host.world.uncountedCompanies.add(garrison);
  await deliver();
  assert.ok(host.world.popUsed(1) < before);
  assert.equal(guest.world.popUsed(1), host.world.popUsed(1));

  // Once decided the host's report is the report, also for what the guest never saw.
  assert.equal(host.reportView.outcome(), null);
  host.reportView.src.tally[1].built += 4;
  host.world.owned[1].add('Any_Upgrade');
  host.world.winner = 1;
  host.end();
  await deliver();
  const shown = ({ reportView: { final, history, deaths } }) => ({
    t: final.t,
    totals: final.totals,
    stats: final.stats,
    upgrades: final.m.map(team => [...(team.upgrades || [])]),
    losses: [...final.losses]
      .map(([team, lost]) => [team, [...lost].map(([type, count]) => [type.name, count])])
      .filter(([, lost]) => lost.length),
    history,
    deaths: deaths.map(({ t, i, type, station, by }) => [t, i, type.name, station, by])
  });
  assert.equal(guest.tacticalWinner, 1);
  assert.deepEqual(shown(guest), shown(host));
  assert.equal(shown(guest).totals[1].built, 6);
  assert.deepEqual(shown(guest).losses, [[0, [['Rebel_Infantry_Squad', 1]]]]);
  assert.equal(guest.reportView.outcome(), null, 'only the host tells the others');
  const kept = JSON.stringify(shown(guest));
  await deliver();
  assert.equal(JSON.stringify(shown(guest)), kept);
} finally {
  hostStream.close();
  guestStream.close();
}
console.log('Battle report of a joined player: orders, losses, kills, earnings and the final report as the host has them passed');
process.exit(0);
