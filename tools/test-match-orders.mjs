import assert from 'node:assert/strict';
import { Lockstep, turnShape } from '../public/js/game/netgame.js';
import { cheatsAllowed } from '../public/js/game/cheats.js';
import { execute } from '../public/js/game/commands.js';
import { executeLand } from '../public/js/game/landcommands.js';
import { runCommand } from '../public/js/game/galacticnet.js';
import { GalacticGame } from '../public/js/game/galactic.js';
import { Menus } from '../public/js/game/menus.js';

const session = { on: () => () => {}, send() {}, broadcast() {} };
function match(mode, cheats, me = 0) {
  const players = [{ human: true, peer: 0 }, { human: true, peer: 4, peers: [4, 5] }, { human: false }];
  const game = {
    setup: { players, cheats, mode },
    galactic: mode === 'galactic',
    landBattle: mode === 'land',
    anyoneSetsSpeed: mode === 'galactic',
    world: { players: [{}, {}] }
  };
  const lock = new Lockstep(game, { session, me, spectators: [6] });
  lock.started = true;
  return lock;
}

const order = (lock, command, peer = 4) => {
  const message = { k: 'cmd', cmd: command };
  const before = lock.collected.length;
  lock.receive(peer, message, JSON.stringify(message).length);
  return lock.collected.length > before;
};
const credits = { c: 'cheat', k: 'credits', n: 50 };
assert.ok(cheatsAllowed({}, false));
assert.equal(cheatsAllowed({ cheats: 'false' }, true), false);
for (const mode of ['space', 'land', 'galactic']) {
  for (const enabled of [false, true]) {
    const lock = match(mode, enabled);
    try {
      const cheats = [
        credits,
        { k: 'spawn', type: 'Mod_Unit', n: 5, p: 2 },
        { k: 'build', on: true },
        { k: 'research', max: true },
        { k: 'unlimited', on: false },
        { k: 'population', me: true, on: true },
        { k: 'win' },
        ...(mode === 'galactic'
          ? [
              { k: 'galacticpopulation', on: true },
              { k: 'teleport', on: true }
            ]
          : [
              { k: 'god', u: [1, 2], on: false },
              { k: 'godall', on: true },
              { k: 'heal', u: [2] }
            ])
      ];
      for (const fields of cheats) {
        const command = { c: 'cheat', ...fields };
        assert.equal(order(lock, command), enabled, mode + ' ' + fields.k);
        assert.equal(turnShape({ n: 3, cmds: [[1, command]] }, 2, lock), enabled);
      }
      lock.command(credits);
      assert.equal(
        lock.collected.some(([player]) => player === 0),
        enabled
      );
      assert.equal(order(lock, credits, 6), false, 'spectators cannot issue orders');
      assert.equal(order(lock, { c: 'cheat', k: 'unknown' }), false);
      assert.equal(order(lock, { ...credits, n: '50' }), false);
      assert.equal(order(lock, { c: 'left' }), false);
      assert.equal(order(lock, { c: 'pause' }), false);
      assert.equal(order(lock, { c: 'desyncdump', n: 1 }), false);
      assert.equal(order(lock, { c: 'popcaps', land: 3, space: 4 }), false);
      assert.equal(order(lock, { c: 'battlefront', land: true }), false);
      assert.equal(order(lock, { c: 'speed', s: 2 }), mode === 'galactic');
      assert.equal(order(lock, { c: 'unknown' }), false);
      const game = lock.game;
      game.net = { lock };
      game.world.cheats = cheatsAllowed(game.setup, true);
      game.world.credits = [0, 0];
      game.world.addCredits = (player, amount) => (game.world.credits[player.id] += amount);
      game.galaxy = { players: [{ faction: 'Custom', credits: 0 }] };
      if (mode === 'space') execute(game.world, { id: 1 }, credits);
      if (mode === 'land') executeLand(game, 1, credits);
      if (mode === 'galactic') runCommand(game, 'Custom', credits);
      assert.equal(mode === 'galactic' ? game.galaxy.players[0].credits : game.world.credits[1], enabled ? 50 : 0);
    } finally {
      lock.close();
    }
  }
}

{
  const lock = match('space', false);
  try {
    const move = { c: 'move', u: [1, 2], x: 45, y: -300 };
    assert.equal(order(lock, { ...move, u: [2, 2] }), false);
    assert.equal(order(lock, { ...move, x: Infinity }), false);
    assert.equal(order(lock, { c: 'formmove', p: [null] }), false);
    assert.equal(order(lock, { ...move, extra: 'a'.repeat(32768) }), false);
    assert.ok(order(lock, { ...move, player: 0 }, 5));
    assert.equal(lock.collected[0][0], 1, 'a shared seat is selected by connection');
    for (let i = 1; i < 64; i++) assert.ok(order(lock, move));
    assert.equal(order(lock, move, 5), false);
  } finally {
    lock.close();
  }
}
{
  const lock = match('galactic', false);
  try {
    const report = { c: 'result', id: 7, r: { winner: 'defender' } };
    assert.equal(order(lock, report), false);
    lock.game.mpBattles = { current: { id: 7 } };
    assert.ok(order(lock, report));
    assert.equal(order(lock, report), false);
  } finally {
    lock.close();
  }
}
{
  const lock = match('land', false, 4);
  try {
    const move = { c: 'move', u: [1], t: 7 };
    const turn = { k: 'turn', n: 2, cmds: [[1, move]] };
    lock.receive(5, turn);
    lock.receive(0, { ...turn, cmds: [[2, move]] });
    lock.receive(0, { ...turn, cmds: [[1, credits]] });
    assert.equal(lock.turns.has(2), false);
    lock.receive(0, turn);
    lock.receive(0, { ...turn, cmds: [] });
    assert.deepEqual(lock.turns.get(2), turn.cmds);
  } finally {
    lock.close();
  }
}
{
  // the campaign's Battlefront switches: only the host's order counts, and it only changes the campaign setup
  const lock = match('galactic', false);
  try {
    const game = lock.game;
    game.net = { lock };
    game.galaxy = { players: [] };
    const hostOrder = command => {
      const before = lock.collected.length;
      lock.command(command);
      return lock.collected.length > before;
    };
    assert.ok(hostOrder({ c: 'battlefront', land: true, space: true, craftScale: 2 }));
    assert.ok(hostOrder({ c: 'battlefront', land: false }));
    assert.ok(hostOrder({ c: 'battleModes', modes: { orbital: true, rts: false }, craftScale: 2 }));
    assert.equal(hostOrder({ c: 'battleModes', modes: { orbital: 'yes' } }), false);
    assert.equal(hostOrder({ c: 'battlefront', land: 'yes' }), false);
    assert.equal(hostOrder({ c: 'battlefront', space: true, craftScale: [2] }), false);
    assert.equal(hostOrder({ c: 'battlefront', space: true, craftScale: '2' }), false);
    game.actingPid = 1;
    runCommand(game, 'Custom', { c: 'battlefront', land: true });
    assert.equal(game.setup.shooter, undefined, 'a client order changes nothing');
    game.actingPid = lock.hostPlayer;
    runCommand(game, 'Custom', { c: 'battlefront', land: true, space: true, craftScale: 9 });
    assert.equal(game.setup.shooter, true);
    assert.equal(game.setup.spaceShooter, true);
    assert.equal(game.setup.craftScale, 4, 'fighter size stays in its range');
    runCommand(game, 'Custom', { c: 'battlefront', land: false });
    assert.equal(game.setup.shooter, undefined);
    assert.equal(game.setup.spaceShooter, true, 'a switch the order leaves out keeps its value');
    runCommand(game, 'Custom', { c: 'battlefront', space: false });
    assert.equal(game.setup.spaceShooter, undefined);
    assert.equal(game.setup.craftScale, undefined);
  } finally {
    lock.close();
  }
}
for (const mode of ['galactic', 'space', 'land']) {
  const host = match(mode, false);
  const guest = match(mode, false, 4);
  const notices = [];
  const shells = [];
  try {
    host.session = { ...session, broadcast: packet => guest.receive(0, packet) };
    for (const lock of [host, guest]) {
      const game = lock.game;
      game.setup.players[0].name = 'Morgan';
      game.hashState = () => 0;
      game.message = text => notices.push(text);
      game.userPaused = game.paused = false;
      if (game.galactic) {
        game.net = { lock };
        game.setUserPaused = GalacticGame.prototype.setUserPaused;
        game.networkPauseChanged = GalacticGame.prototype.networkPauseChanged;
        game.setUIPause = () => {};
        game.showPauseShell = open => shells.push(open);
      } else game.lock = lock;
    }
    let pressPause = () => host.togglePause();
    if (host.game.galactic) {
      const game = host.game;
      game.keys = new Set();
      game.planetInfo = {};
      game.life = new AbortController();
      game.renderer = { domElement: new EventTarget() };
      game.listen = (type, handler) => {
        if (type === 'keydown') pressPause = () => handler({ code: 'KeyP', preventDefault() {} });
      };
      globalThis.innerWidth = 1024;
      globalThis.innerHeight = 768;
      try {
        GalacticGame.prototype.bindInput.call(game);
      } finally {
        delete globalThis.innerWidth;
        delete globalThis.innerHeight;
      }
    }
    pressPause();
    pressPause();
    assert.equal(host.collected.length, 1);
    for (let tick = 0; tick < 12 && !host.game.paused; tick++) {
      assert.ok(host.step());
      assert.ok(guest.step());
      assert.equal(host.game.paused, guest.game.paused);
      if (!host.game.paused) {
        host.stepped();
        guest.stepped();
      }
    }
    assert.ok(guest.game.userPaused);
    assert.deepEqual(notices, ['The host (Morgan) has paused the game.']);
    if (guest.game.galactic) guest.game.setUserPaused(false);
    else {
      Menus.prototype.releasePause.call({ game: guest.game, pauseHeld: true, wasPaused: false });
      guest.togglePause();
    }
    assert.ok(guest.game.paused);
    assert.ok(host.game.paused);
    if (host.game.galactic) host.game.setUserPaused(false);
    else pressPause();
    for (const lock of [host, guest]) {
      assert.equal(lock.game.paused, false);
      assert.equal(lock.game.userPaused, false);
      assert.ok(lock.step());
    }
    if (host.game.galactic) assert.deepEqual(shells, [true, true, false, false]);
  } finally {
    host.close();
    guest.close();
  }
}
console.log('match orders ok');
