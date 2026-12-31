// Buying craft in a multiplayer battle in space: the host keeps the points of every player and the stock of a side, and
// the page of a player who joined shows them, asks for a craft and sits down in it when it has arrived.
import assert from 'node:assert/strict';
import { serveMods } from './front-rules.mjs';

serveMods(new Map());
const { db } = await import('../public/js/gamedata.js');
const { refusalOf, CraftOffers } = await import('../public/js/game/craftoffers.js');
const { CraftDesk, CraftSales } = await import('../public/js/game/craftsales.js');

const types = new Map(['Dart', 'Ace'].map(name => [name, { name, str: () => '' }]));
db.type = name => types.get(name);
db.t = () => '';
const ROWS = [{ Type: 'Dart', Name: 'Dart' }, { Type: 'Ace', Name: 'Ace', Price: 200, Section: 'Hero', Most: 1, Group: 'Hero', Wait: 60 }];

const teams = [{ id: 0 }, { id: 1 }],
  players = teams.map((team, id) => ({ id, team })),
  world = { time: 10, made: [], spawn(type, player, x, y) { const craft = { id: 100 + this.made.length, type, player, x, y, z: 0, dead: false, hyper: {}, sizeClass: 'FIGHTER' }; this.made.push(craft); return craft; } };
const pageFor = human => {
  const shooter = { world, game: { human }, state: 'deploy', score: { points: 0 }, control: { Arrival_Protection: 4, Assist_Time: 5 }, taken: [], lastBy: new WeakMap(), controlRules: { pointsFor: () => 80, assistPoints: points => points >> 1 }, take(craft) { this.taken.push(craft); this.state = 'fly'; } };
  shooter.director = { arrivals: new Map(teams.map(team => [team, { x: 5, y: 6 }])), arrivalOf: () => ({ x: 5, y: 6, h: 0, z: 300 }), liftTo(craft, z) { craft.z = z; } };
  shooter.offers = new CraftOffers(shooter);
  shooter.game.spaceShooter = shooter;
  return shooter;
};

// players 1 and 2 are on the host's side, player 3 on the other, 4 only watches
const host = pageFor(players[0]),
  seats = new Map([[1, players[0]], [2, players[0]], [3, players[1]]]),
  desks = new Map(),
  sent = [];
const net = {
  game: host.game, world, peers: new Set([1, 2, 3, 4]), mapReadyAt: new Map(), remote: new Map(),
  seatOf: peer => seats.get(peer) || null,
  playerOf: peer => seats.get(peer) || players[0],
  take(peer, craft) { craft.pilot = { isRemote: true, peer }; this.remote.set(peer, craft); },
  session: { send(peer, message) { sent.push([peer, message.k]); desks.get(peer)?.receive(JSON.parse(JSON.stringify(message))); } }
};
const sales = new CraftSales(net);
for (const [peer, player] of seats) {
  const page = pageFor(player);
  const desk = new CraftDesk({ mirror: { byW: { get: id => world.made.find(craft => craft.id === id) } }, session: { send: (to, message) => sales.ask(peer, message) } }, page);
  page.offers.buyer = desk;
  desks.set(peer, desk);
}
const step = count => { for (let i = 0; i < count; i++) sales.step(net.peers); };
const [bob, cleo, foe] = [1, 2, 3].map(peer => desks.get(peer).shooter);

// a battle that sells nothing sends nothing, and everybody may take over what flies
step(60);
sales.join(1);
assert.equal(sent.length, 0);
assert.equal(sales.sellsTo(1), false);

// each side sees what it is offered; someone who watches gets nothing
host.offers.set(teams[0], ROWS);
step(6);
assert.deepEqual(bob.offers.mine.map(offer => [offer.name, offer.price, offer.most, offer.x]), [['Dart', 0, Infinity, 5], ['Ace', 200, 1, 5]]);
assert.equal(foe.offers.mine, null);
assert(sent.every(([peer]) => peer !== 4) && sales.sellsTo(1) && !sales.sellsTo(3));

// a page that claims points it has not earned gets no craft
const [dart, ace] = bob.offers.mine;
bob.score.points = 9999;
assert.equal(bob.offers.buy(ace), true);
assert.equal(world.made.length, 0);
assert.equal(bob.score.points, 0);
assert.equal(bob.offers.refusal(ace), '200 points');

// a free one arrives at its height, is flown by the player who asked, and is safe until they fire
assert.equal(bob.offers.buy(dart), true);
const [flown] = world.made;
assert.deepEqual([flown.pilot.peer, flown.z, bob.offers.refusal(dart)], [1, 300, 'On the way']);
step(1);
bob.offers.step();
assert.equal(bob.taken.length, 0);
flown.hyper = null;
step(1);
assert.equal(bob.offers.refusal(dart), 'On the way');
bob.offers.step();
assert(bob.taken[0] === flown && flown.invulnerable);
sales.fired(1);
step(1);
assert(!flown.invulnerable);

// the last hit earns the points, a recent one half of them, one's own side nothing
const target = player => ({ player, sizeClass: 'FIGHTER' });
const fell = (victim, by) => { host.lastBy.set(victim, by); sales.lost(victim); };
const one = target(players[1]);
sales.hit(1, one);
fell(one, flown);
const two = target(players[1]);
sales.hit(1, two);
fell(two, { pilot: null });
fell(target(players[0]), flown);
const late = target(players[1]);
sales.hit(1, late);
world.time += 6;
fell(late, { pilot: null });
assert.equal(sales.account(1).earned, 120);
sales.award(1, 15);
sales.award(1, 80, 'kills'); // by a wingman
step(6);
assert.deepEqual(
  [bob.score, cleo.score].map(({ points, kills, assists }) => [points, kills, assists]),
  [
    [215, 2, 1],
    [0, 0, 0]
  ],
  'the page of who joined shows the kills too'
);
sales.account(1).earned = sales.account(2).earned = 250;

// one Hero a side: while Bob flies it, nobody else on his side can have one
bob.state = 'deploy';
step(6);
assert.equal(bob.offers.buy(ace), true);
assert.equal(bob.offers.points, 50);
step(6);
const refused = () => [cleo.offers.refusal(cleo.offers.mine[1]), refusalOf(host.offers.byTeam.get(teams[0]).check(host.offers.mine[1], world.time), host.offers.mine[1])];
assert.deepEqual(refused(), ['Already in the battle', 'Already in the battle']);
world.made.at(-1).dead = true;
bob.offers.buyer.lost();
step(6);
assert.deepEqual(refused(), ['Ready in 60 s', 'Ready in 60 s']);

// nobody launches before the wait after a loss is over
net.mapReadyAt.set(2, performance.now() + 60000);
const before = world.made.length;
cleo.offers.buy(cleo.offers.mine[0]);
assert.equal(world.made.length, before);
assert.equal(cleo.offers.refusal(cleo.offers.mine[0]), '');
console.log('craft sales ok');
