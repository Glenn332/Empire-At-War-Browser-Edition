import assert from 'node:assert/strict';
import { Fronts } from '../public/js/game/fronts.js';
import { beatTeam } from '../public/js/game/reinforcements.js';
import { frontRules } from './front-rules.mjs';
import { Shooter } from '../public/js/game/shooter.js';
import { ShooterNet } from '../public/js/game/shooternet.js';
import { LandGame } from '../public/js/game/landgame.js';

const withRules = await frontRules();
function battle(host) {
  const teams = [0, 1];
  const world = { team: teams, time: 12, beaten: new Set(), units: [], transports: [] };
  const shooter = Object.assign(Object.create(Shooter.prototype), { world, tickets: [100, 0], spawningN: [] });
  const shooterNet = Object.assign(Object.create(ShooterNet.prototype), { world, role: host ? 'host' : 'client', events: [], snapAt: 13 });
  const game = withRules({
    shooter, shooterNet, world, teams, me: host ? 0 : 1, myTeam: host ? 0 : 1, setup: {}, said: [],
    message(text, tone) { this.said.push(text + ' ' + tone); },
    end(won) {
      assert.ok(!this.over);
      this.over = true;
      this.won = won;
    }
  });
  shooterNet.game = game;
  const link = shooter.link = {
    host, game, ready: true, inSpace: false,
    space: { message: (...line) => game.message(...line), world: { players: [{ team: {} }, { team: {} }] } },
    goSpace() { this.inSpace = true; },
    goSurface() { this.inSpace = false; }
  };
  link.fronts = new Fronts(link);
  return link;
}
// Hands the client what the host has sent since the last time.
const pass = (from, to) => {
  for (const event of from.shooterNet.events.splice(0)) to.shooterNet.event(event);
};

for (const landFirst of [true, false]) {
  const link = battle(true);
  const client = battle(false);
  const { game, fronts } = link;
  const surface = () => {
    // the side without tickets falls, as the rules of Battlefront say (test-battlefront-rules.mjs)
    beatTeam(game.world, 1);
    LandGame.prototype.stepEnd.call(game, 1 / 30);
  };
  const space = () => fronts.spaceWon(link.space.world.players[1].team);
  link.inSpace = client.inSpace = !landFirst;
  const [first, second] = landFirst ? [surface, space] : [space, surface];
  first();
  first();
  assert.ok(!game.over);
  assert.equal(link.inSpace, landFirst);
  assert.equal(game.shooterNet.events.filter(([kind]) => kind === 'fronts').length, 1);
  assert.equal(game.shooterNet.snapAt, 0);
  pass(game, client.game);
  assert.deepEqual(game.said, [landFirst ? 'Land battle won good' : 'Space battle lost bad']);
  assert.deepEqual(client.game.said, [landFirst ? 'Land battle lost bad' : 'Space battle won good']);
  assert.equal(client.inSpace, landFirst);
  second();
  second();
  assert.equal(game.won, true);
  assert.equal(game.shooter.endTitle, 'Land won · Space lost');
  assert.equal(link.inSpace, false);
  pass(game, client.game);
  assert.ok(!client.game.over);
  client.game.shooterNet.event(['end', 0, 1]);
  assert.equal(client.game.won, false);
  assert.equal(client.game.shooter.endTitle, 'Land lost · Space won');
}

// Returning early from the camera update must still retire every impact instance.
const shooter = Object.assign(Object.create(Shooter.prototype), {
  state: 'dead', cfg: {}, game: {}, world: { time: 1 }, waves: { inRoom: () => false },
  frameCore() {}, stepBotRigs() {}, hookBodies() {}, openOrbit() {}, musicStep() {},
  flashPool: [{ visible: true, userData: { until: -1 } }]
});
const camera = { near: 1, far: 5000 };
shooter.sparks(0, 0, 50, 8, [1, 1, 1], 1);
shooter.sparkBatch = {
  mesh: { material: {} },
  begin() { this.count = 0; },
  add() { this.count++; },
  end() { this.drawn = this.count; }
};
shooter.frame(0.01, camera);
assert.equal(shooter.sparkBatch.drawn, 8);
assert.equal(shooter.flashPool[0].visible, false);
shooter.frame(0.5, camera);
assert.equal(shooter.sparkBatch.drawn, 0);
console.log('Planetary Battlefront results and death camera effects passed');
