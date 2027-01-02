// The dedicated server's room (server/room.mjs) against a stand-in connection, with the real games behind it: a player
// joins, readies up, the game starts and runs without a page, and the room opens again once everyone has left.
//   node tools/test-dedicated-server.mjs            every kind of game, each in a process of its own
//   node tools/test-dedicated-server.mjs --game land
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validMatchSetup } from '../public/js/game/matchdata.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)),
  GAME_FOLDER = process.env.EAW_GAME || path.resolve(ROOT, '../Star Wars Empire at War'),
  // conquests whose battles are fought in another way
  CONQUESTS = {
    'campaign-battlefront': 'battlefront',
    'campaign-battlefront-planetary': 'battlefront-planetary',
    'campaign-planetary': 'planetary'
  },
  GAMES = [
    'space',
    'land',
    'campaign',
    'battlefront-space',
    'battlefront-land',
    'battlefront-planetary',
    'planetary',
    ...Object.keys(CONQUESTS)
  ],
  AT_ONCE = 4,
  PLAYED = 4000,
  SETTLING = 3000,
  LONGEST = 100000,
  RETREAT_ALLOWED = 31,
  MODE_OPTIONS = {
    battlefront: {
      ...{ landTickets: 330, spaceTickets: 2150, soldiers: 35, vehicles: 4, conquestTickets: 3, landOverlord: true },
      ...{ skyFighters: 1, skyBombers: 2, skyFrigates: 0, skyCapitals: 0, fighters: 30, frigates: 3, capitals: 1 },
      ...{ spaceOverlord: true, fighterSpeed: 150, fighterSize: 2, pilotSkill: 100 }
    }
  },
  PLAYER = 1,
  LATE_PLAYER = 2;

function runGame(game) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [
      '--experimental-vm-modules',
      '--disable-warning=ExperimentalWarning',
      '--no-compilation-cache',
      '--expose-gc',
      fileURLToPath(import.meta.url),
      '--here',
      game
    ]);
    let said = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', data => (said += data));
    child.on('exit', code => {
      console.log(code ? `FAIL ${game}\n${said}` : `ok   ${said.trim().split('\n').pop()}`);
      resolve(code === 0);
    });
  });
}

async function runAll(games) {
  const waiting = [...games],
    passed = [];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (waiting.length) passed.push(await runGame(waiting.shift()));
    })
  );
  process.exit(passed.every(Boolean) ? 0 : 1);
}

// The room's connection to its players, with nobody behind it.
class FakeConnection {
  constructor() {
    Object.assign(this, {
      id: 0,
      host: true,
      admitted: new Set(),
      peers: new Map(),
      handlers: new Map(),
      sent: [],
      locked: false,
      links: new Map()
    });
  }
  on(event, handler) {
    const handlers = this.handlers.get(event) || this.handlers.set(event, new Set()).get(event);
    handlers.add(handler);
    return () => handlers.delete(handler);
  }
  tell(event, ...values) {
    for (const handler of [...(this.handlers.get(event) || [])]) handler(...values);
  }
  send(peer, message) {
    this.sent.push(message);
  }
  sendFast(peer, message) {
    this.sent.push(message);
  }
  broadcast(message) {
    this.sent.push(message);
  }
  passwordAccepted() {
    return true;
  }
  admit(peer) {
    this.admitted.add(peer);
  }
  leave(peer) {
    this.admitted.delete(peer);
    this.tell('leave', peer);
  }
  drop(peer) {
    if (this.admitted.has(peer)) this.leave(peer);
  }
  linkMode() {
    return 'relay';
  }
  said(kind) {
    return this.sent.filter(message => message.k === kind).length;
  }
  lock() {}
  setListing() {}
  kick(peer) {
    this.drop(peer);
  }
  close() {}
}

const pause = time => new Promise(resolve => setTimeout(resolve, time));

let waitingFor = '';
async function until(what, isTrue) {
  waitingFor = what;
  while (!isTrue()) await pause(50);
}

const clocks = game => ({
  main: game.lock?.tick ?? game.net?.lock?.tick ?? game.world?.time ?? 0,
  above: (game.orbitalRTS?.space ?? game.shooter?.link?.space)?.world.time ?? 0
});

async function playOne(kind, connection, room, started) {
  await until('start', () => connection.said('start') === started);
  const start = connection.sent.findLast(message => message.k === 'start');
  assert.ok(validMatchSetup(start.setup, false, null, PLAYER), 'a player accepts the setup');
  // (a player's page says so once it has loaded)
  const loaded = { k: 'loaded', e: 0 },
    telling = setInterval(() => connection.tell('message', PLAYER, room.playing === 'galactic' ? { k: 'g0', m: loaded } : loaded, 40), 250);
  await until('running', () => room.match.game() && clocks(room.match.game()).main > 0);
  clearInterval(telling);
  if (kind.includes('planetary')) {
    // (the front above loads while the one below already runs)
    await until('both fronts', () => clocks(room.match.game()).above > 0);
    await pause(SETTLING);
  }
  const game = room.match.game(),
    before = clocks(game),
    since = performance.now();
  await pause(PLAYED);
  const after = clocks(game),
    rate = (after.main - before.main) / ((performance.now() - since) / 1000);
  return { rate, before, after, game };
}

// An admin holds the game, lets it go on and speeds it up.
async function rule(desk, game, kind) {
  const run = line => desk.answer(PLAYER, { line }).then(answer => answer.text),
    passed = async time => {
      const before = clocks(game);
      await pause(time);
      const after = clocks(game);
      return { main: after.main - before.main, above: after.above - before.above };
    },
    // (the galaxy counts the same steps whatever its speed, and each covers more time)
    time = () => (kind === 'campaign' ? game.galaxy.time : clocks(game).main),
    aSecond = game.lock ? 30 : 1;
  desk.admins.add(PLAYER);
  assert.equal(await run('pause'), 'Paused.');
  await until('held', () => game.paused);
  await pause(300);
  const held = await passed(1000);
  assert.deepEqual(held, { main: 0, above: 0 }, 'nothing moves while it is held');
  assert.equal(await run('pause'), 'The game is paused already.');
  assert.equal(await run('resume'), 'Going on.');
  await until('going on again', () => !game.paused);
  assert.equal(await run('speed 2'), 'Speed 2.');
  await until('sped up', () => game.speed === 2);
  const since = time(),
    fast = await passed(2000);
  assert.ok(time() - since > aSecond * 2 * 1.5, `twice the speed is (${time() - since} in two seconds)`);
  if (kind.includes('planetary')) assert.ok(fast.above > 3, `and above too (${fast.above})`);
  await assert.rejects(run('speed 77'), /runs at speed/);
  await run('pause');
  await until('held again', () => game.paused);
  await run('logout');
  await until('let go of with the last admin', () => !game.paused && game.speed === 1);
}

// The options of the server's owner hold in the battle, and the pages of its players are told those they need.
function checkOptions(game, { setup }) {
  if (!setup.shooter && !setup.spaceShooter) return;
  assert.deepEqual(setup.battlefront, { fighterSpeed: 1.5, pilotSkill: 1, spaceOverlord: true, landOverlord: true, singleUnits: false });
  const { shooter } = game,
    space = game.spaceShooter ? game : shooter?.link?.space,
    // (some are lost in the first seconds)
    isNear = (tickets, wanted) => assert.ok(tickets <= wanted && tickets > wanted * 0.8, `${tickets} of ${wanted} tickets`);
  if (shooter) {
    isNear(shooter.tickets[0], 330);
    assert.deepEqual([shooter.rules.limit('Soldier', 0), shooter.rules.limit('Vehicle', 0)], [35, 4]);
    assert.equal(shooter.ov.on, true);
    if (!space && !setup.campaign) {
      const [{ ships, squads }] = game.shooterNet.skyInfo.plan;
      assert.deepEqual([ships.length, squads.length], [0, 3], 'a fighter and two bomber squadrons in the sky, and no ships');
    }
  }
  if (space) {
    const { world, spaceShooter } = space,
      limits = ['Fighter', 'Frigate', 'Capital'].map(size => world.forceRules.limit(size, world.teams[0].id));
    isNear(spaceShooter.director.sides.get(world.teams[0]).tickets, 2150);
    assert.deepEqual(limits, [30, 3, 1]);
    assert.equal(spaceShooter.director.speedK, 1.5);
    assert.equal(spaceShooter.ov.on, true);
    assert.equal(world.craftScale, 2);
  }
}

function beatComputer({ world }) {
  // (a unit on land has a side, a ship in space a player)
  for (const unit of [...world.units])
    if (unit.side === 1) world.hurt(unit, unit.health * 1000);
    else if (unit.player && unit.player.team === world.teams[1] && !unit.dead) world.kill(unit);
}

// With a save every second or so there are soon as many as are kept, and new ones take the place of the oldest.
async function keepsNewestSaves(listSaves) {
  const autosaves = async () => (await listSaves()).filter(({ id }) => id.startsWith('gcmpauto')),
    untilSaves = async (what, areThere) => {
      waitingFor = what;
      let saves;
      do {
        await pause(100);
        saves = await autosaves();
      } while (!areThere(saves));
      return saves;
    };
  const first = await untilSaves('two autosaves', saves => saves.length === 2),
    isNew = save => !first.some(({ saved }) => saved === save.saved),
    later = await untilSaves('newer autosaves', saves => saves.length && saves.every(isNew));
  assert.ok(later.length <= 2, 'never more than are kept');
}

// Land and space are fought over at once where a fleet brings troops to a planet that has some.
async function boardTroops({ galaxy }, say, fleet) {
  const { orders } = await import('../public/js/game/galacticnet.js'),
    records = galaxy.planets[fleet.planet].garrison.filter(({ owner }) => owner === fleet.owner);
  say({ k: 'cmd', cmd: orders.embark(galaxy, fleet.planet, { records, fleet }) });
  await until('troops aboard', () => fleet.units.some(unit => unit.carries));
}

// A player sends a fleet to an enemy planet and chooses to fight: the server runs that battle beside its galaxy, and
// the galaxy goes on with its result.
async function playCampaignBattle(connection, game, battles) {
  const { orders } = await import('../public/js/game/galacticnet.js'),
    { galaxy } = game,
    say = message => connection.tell('message', PLAYER, { k: 'g0', m: message }, 200),
    own = owner => owner === game.setup.players[0].faction,
    isAt = (index, side) => galaxy.planets[index].garrison.some(({ owner }) => owner === side),
    offered = () => game.pendingBattle?.request;
  // (a planet with ships or a station over it, so there is something to fight in space)
  const moves = galaxy.fleets
    .filter(fleet => own(fleet.owner) && fleet.units.length && galaxy.planets[fleet.planet])
    .flatMap(fleet =>
      galaxy.fleets
        .filter(other => !own(other.owner) && other.units.length && galaxy.planets[other.planet])
        .filter(
          other =>
            !battles?.includes('planetary') || (isAt(fleet.planet, fleet.owner) && isAt(other.planet, galaxy.planets[other.planet].owner))
        )
        .map(other => ({ fleet, order: orders.move(galaxy, fleet, other.planet) }))
    )
    .filter(({ order }) => order.path?.length === 2);
  assert.ok(moves.length, 'an enemy fleet is next to one of the player');
  const [{ fleet, order }] = moves;
  if (battles?.includes('planetary')) await boardTroops(game, say, fleet);
  say({ k: 'cmd', cmd: order });
  await until('battle offered', offered);
  say({ k: 'cmd', cmd: { c: 'battle', id: offered().id, choice: 'fight' } });
  const battle = () => game.mpBattles.current?.frame?.contentWindow?.game,
    telling = setInterval(() => game.mpBattles.current && say({ k: game.mpBattles.current.tag, m: { k: 'loaded', e: 0 } }), 250);
  await until('battle running', () => battle()?.lock?.tick > 60 || battle()?.world?.time > 3);
  clearInterval(telling);
  const fight = battle();
  if (battles) return fight;
  assert.equal(game.modeSuspended, true, 'the galaxy waits for the battle');
  // (refused for the first half minute of a battle, and a second order takes it back)
  await until('retreat allowed', () => fight.world.time > RETREAT_ALLOWED);
  say({ k: game.mpBattles.current.tag, m: { k: 'cmd', cmd: { c: 'retreat' } } });
  await until('retreat', () => fight.over || !game.mpBattles.current);
  await until('back in the galaxy', () => !game.mpBattles.current && !game.modeSuspended);
  const tick = game.net.lock.tick;
  await until('galaxy going on', () => game.net.lock.tick > tick + 15);
}

// Someone joins while the game runs: the server puts the battle back on its own save with one more player in it.
async function joinRunning(connection, room, hello) {
  const taken = room.hot.seats.findIndex(seat => seat.peer === null);
  assert.ok(taken >= 0, 'an open seat is left');
  connection.tell('message', LATE_PLAYER, { ...hello, name: 'Late' });
  connection.tell('message', LATE_PLAYER, { k: 'take', slot: taken });
  await until('told how to join', () => connection.said('hot') === 1);
  const { setup, epoch } = connection.sent.findLast(message => message.k === 'hot');
  assert.ok(validMatchSetup(setup, false, null, LATE_PLAYER), 'the late player accepts the setup');
  const answer = epoch === undefined ? null : { k: 'loaded', e: epoch },
    telling = setInterval(() => answer && [PLAYER, LATE_PLAYER].forEach(peer => connection.tell('message', peer, answer, 40)), 250);
  await until(
    'going on',
    () => room.match.game()?.world && !room.match.game().over && (!answer || room.match.game().lock?.epoch === epoch)
  );
  const before = clocks(room.match.game()).main;
  await until('running on', () => clocks(room.match.game()).main > before);
  clearInterval(telling);
  return room.match.game();
}

// A server plays for weeks: nothing may keep a game that is over.
async function letsGo(kind, connection, room) {
  const watched = await playOne(kind, connection, room, 2).then(({ game }) => new WeakRef(game));
  connection.leave(PLAYER);
  connection.leave(LATE_PLAYER);
  if (room.hot) room.endBattle();
  await until('over again', () => !room.match);
  // (this connection remembers what it was told, the setups of the games among it)
  connection.sent.length = 0;
  await until('the game is let go of', () => {
    gc();
    return !watched.deref();
  });
}

async function playGame(kind) {
  setTimeout(() => {
    console.error('Took too long waiting for: ' + waitingFor);
    process.exit(1);
  }, LONGEST).unref();
  const battles = CONQUESTS[kind];
  if (battles) kind = 'campaign';
  const { readConfig } = await import('../server/config.mjs'),
    { startRuntime } = await import('../server/runtime.mjs'),
    { fileStorage } = await import('../server/storage.mjs'),
    dataFolder = mkdtempSync(path.join(tmpdir(), 'dedicated-server-')),
    config = readConfig([
      ...['--gameFolder', GAME_FOLDER, '--game', kind, '--emptyMinutes', '0', '--resultsSeconds', '4'],
      ...['--autosaveMinutes', '0.02', '--autosaveKeep', '2', '--shutDownWhenEmpty', 'true'],
      ...['--modeOptions', JSON.stringify(MODE_OPTIONS), ...(battles ? ['--conquestBattles', battles] : [])]
    ]);
  process.on('exit', () => rmSync(dataFolder, { recursive: true, force: true }));
  await startRuntime({ gameFolder: config.gameFolder, mods: [] }, { storage: fileStorage(dataFolder) });
  Object.assign(window, {
    resultsSeconds: config.resultsSeconds,
    autosaveMinutes: config.autosaveMinutes,
    autosaveKeep: config.autosaveKeep
  });
  window.gameFailed = error => {
    console.error(error);
    process.exit(1);
  };
  await (await import('../server/modeoptions.mjs')).applyModeOptions(config.modeOptions);
  const { openCatalog } = await import('../server/catalog.mjs'),
    { Room } = await import('../server/room.mjs'),
    { AdminDesk } = await import('../server/admins.mjs'),
    { BanList } = await import('../server/bans.mjs'),
    { GameClock } = await import('../server/gameclock.mjs'),
    { listSaves } = await import('../public/js/game/savegame.js'),
    { browserMath } = await import('../public/js/game/multiplayer.js'),
    catalog = await openCatalog(),
    connection = new FakeConnection();
  let finished = null;
  const room = new Room({
    net: connection,
    config,
    catalog,
    version: 'test',
    content: { edition: 'foc', mods: [] },
    log() {},
    finished: result => (finished = result)
  });
  const desk = new AdminDesk({
    net: connection,
    room,
    clock: new GameClock(room),
    bans: new BanList(localStorage),
    config,
    access: null,
    log() {}
  });
  await room.open();
  const hello = { k: 'hello', name: 'Player', version: 'test', data: catalog.data, math: browserMath() };
  const join = () => {
    connection.tell('message', PLAYER, hello);
    assert.ok(room.humans().length === 1, 'the player has a seat');
    connection.tell('message', PLAYER, { k: 'ready', on: true });
  };
  join();
  const { rate, before, after, game } = await playOne(kind, connection, room, 1);
  // a campaign and a battle count 30 steps a second, Battlefront its seconds
  const steps = game.lock || game.net?.lock,
    wanted = steps ? 30 : 1;
  assert.ok(rate > wanted * 0.8 && rate < wanted * 1.2, `runs at its own speed (${rate.toFixed(1)} a second, not ${wanted})`);
  if (kind.includes('planetary'))
    assert.ok(after.above > before.above + 2, `the battle above goes on too (${before.above} to ${after.above})`);
  assert.equal(connection.said('refuse'), 0);
  checkOptions(
    game,
    connection.sent.findLast(message => message.k === 'start')
  );
  if (battles) {
    const fight = await playCampaignBattle(connection, game, battles),
      { battlefront } = game.setup;
    assert.equal(battlefront.fighterSpeed, 1.5);
    if (battles === 'battlefront') {
      assert.ok(fight.spaceShooter, 'the battle is one of Battlefront');
      assert.equal(fight.spaceShooter.director.speedK, 1.5);
      assert.equal(fight.world.craftScale, 2);
      assert.deepEqual(fight.setup.battlefront, battlefront);
    } else if (battles === 'battlefront-planetary') {
      assert.ok(fight.shooter && !fight.orbitalRTS, 'a battle on land and in space, played as a soldier or pilot');
      assert.equal(fight.shooter.ov.on, true);
      await until('the battle above', () => clocks(fight).above > 0);
      assert.equal(fight.shooter.link.space.world.craftScale, 2);
      assert.equal(fight.shooter.link.space.spaceShooter.director.speedK, 1.5);
    } else {
      assert.ok(fight.orbitalRTS && !fight.shooter, 'a battle on land and in space, played as a commander');
      await until('the battle above', () => clocks(fight).above > 0);
    }
    console.log(`campaign with ${battles} battles`);
    process.exit(0);
  }
  await rule(desk, game, kind);
  const running = room.hot && kind !== 'campaign' ? await joinRunning(connection, room, hello) : game;
  if (kind === 'space' || kind === 'land') {
    beatComputer(running);
    await until('won', () => running.over);
    // (its players are still there, and go back to the room with it)
    await until('back in the room', () => !room.match);
  }
  if (kind === 'campaign') {
    const goOn = conquestBattles => {
      const setup = { shooter: true },
        galaxy = { battleModes: { land: true } };
      room.setConquestBattles.call({ config: { conquestBattles }, state: { battleModes: { space: true } } }, setup, galaxy);
      return [setup, galaxy.battleModes];
    };
    assert.deepEqual(
      goOn(),
      [{ shooter: true }, { land: true, space: false, orbital: false, rts: false }],
      'a saved conquest keeps its battles'
    );
    assert.deepEqual(
      goOn('battlefront-space'),
      [
        { spaceShooter: true, craftScale: 2 },
        { land: false, space: true, orbital: false, rts: false }
      ],
      'or takes those of the server'
    );
    await keepsNewestSaves(listSaves);
    await playCampaignBattle(connection, game);
  }
  const isJoinable = !!room.hot && !!room.match && kind !== 'campaign';
  connection.leave(PLAYER);
  connection.leave(LATE_PLAYER);
  if (isJoinable) {
    await pause(2500);
    assert.ok(room.match, 'a battle players can still join goes on without any');
    room.endBattle();
  }
  await until('over', () => finished || !room.match);
  if (kind === 'campaign') {
    assert.ok(finished.shutDown && !finished.over, 'the server stops once everyone has left the conquest');
    const [newest] = await listSaves();
    assert.ok(Date.now() - new Date(newest.saved) < 5000, 'which is saved as they left it');
  } else {
    await until('open again', () => room.slots.every(slot => slot.kind === 'open'));
    assert.equal(connection.said('rehost'), 1);
    if (!room.humans().length) join();
    else for (const { peer } of room.humans()) connection.tell('message', peer, { k: 'ready', on: true });
    await letsGo(kind, connection, room);
  }
  console.log(`${kind}: ${rate.toFixed(1)} steps a second, ${Math.round(process.memoryUsage().rss / 1e6)} MB`);
  process.exit(0);
}

const [option, chosen] = process.argv.slice(2);
if (!existsSync(GAME_FOLDER)) console.log('skip: no game installed at ' + GAME_FOLDER);
else if (option === '--here') await playGame(chosen);
else await runAll(option === '--game' ? [chosen] : GAMES);
