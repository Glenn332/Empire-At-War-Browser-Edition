import assert from 'node:assert/strict';
import { Overlord } from '../public/js/game/overlord.js';
import { ShuttleWaves } from '../public/js/game/shuttle.js';

globalThis.document = { pointerLockElement: null };

function deployment() {
  const shooter = {
    game: { view: {} }, world: { credits: [0], time: 0 }, boardCost: 25,
    state: 'dead', panel: { style: {} }, hud: { style: {} }, keys: new Set(),
    boarded(entry, unit) { this.body = unit; }
  };
  const waves = shooter.waves = new ShuttleWaves(shooter);
  const overlord = Object.assign(Object.create(Overlord.prototype), {
    sh: shooter, on: true, pull: 0, startBlend() {}, look() {}
  });
  const flight = waves.flight(0, {}, {}, true, 0);
  const passenger = { who: 'me', side: 0 };
  flight.load.push(passenger);
  flight.t = { holder: { visible: false, position: {} } };
  waves.startRoom(flight);
  const trooper = { squad: { noAI: true, selectable: false } };
  return { shooter, waves, overlord, flight, passenger, trooper };
}

for (const state of ['command', 'alive', 'dead']) {
  const { shooter, waves, overlord, flight, passenger, trooper } = deployment();
  for (let i = 0; i < 4; i++) overlord.wheelAlive({ deltaY: 1 });
  assert.equal(shooter.state, 'command');
  assert.equal(waves.inRoom(), false);
  assert.equal(flight.t.holder.visible, true);
  shooter.state = state;
  const selection = shooter.body = state === 'alive' ? {} : null;
  waves.out(passenger, trooper);
  assert.equal(shooter.body, selection);
  assert.deepEqual(trooper.squad, { noAI: false, selectable: true });
}

{
  const { waves, overlord, flight, passenger, trooper } = deployment();
  flight.H = 12;
  flight.inside.set(passenger, trooper);
  waves.exit = () => {};
  overlord.keyPress();
  assert.equal(flight.inside.size, 0);
  assert.equal(trooper.squad.noAI, false);
}

{
  const { shooter, waves, overlord, passenger } = deployment();
  overlord.keyPress();
  waves.lose(passenger);
  assert.equal(shooter.world.credits[0], 25);
  assert.equal(shooter.state, 'command');
}

{
  const { shooter, waves, passenger, trooper } = deployment();
  waves.out(passenger, trooper);
  assert.equal(shooter.body, trooper);
  assert.equal(waves.inRoom(), false);
}

{
  const { ShooterNet } = await import('../public/js/game/shooternet.js');
  const host = deployment();
  const client = deployment();
  const peer = 4;
  host.shooter.seatSide = () => 0;
  host.shooter.remotes = new Map();
  host.shooter.ov = host.overlord;
  const network = Object.create(ShooterNet.prototype);
  network.game = { shooter: host.shooter };
  const pending = Promise.withResolvers();
  const passenger = { who: peer, resolve: pending.resolve };
  host.flight.load.push(passenger);
  client.shooter.game.shooterNet = {
    wantYou: { r: 1 },
    session: { send: (recipient, message) => network.hostMessage(peer, message) }
  };
  client.waves.endRoom(false);
  client.waves.rideFor(host.flight.key, 'p4');
  client.overlord.keyPress();
  assert.equal(client.shooter.game.shooterNet.wantYou, null);
  assert.equal(client.waves.inRoom(), false);
  assert.equal(await pending.promise, null);
  host.waves.out(passenger, client.trooper);
  assert.equal(client.trooper.squad.noAI, false);
  assert.equal(host.waves.inRoom(), true);
}
