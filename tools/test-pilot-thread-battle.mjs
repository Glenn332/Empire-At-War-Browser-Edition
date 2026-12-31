// A battle of pilots fought on the battle thread as the thread has it: no import map, no page, no storage. The player who
// started it and one who joined later take a craft, fly it and fire, a mode's script runs, a ship comes through the portal of
// its side, and the battle goes on after the guest has left.
//   node tools/test-pilot-thread-battle.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const TICK = 1 / 30;
const GUEST = 3;
const FACTIONS = ['Rebel', 'Empire'];
const MODE = `<Game_Modes><Game_Mode Name="Raid"><Direct_Control>Yes</Direct_Control><Battle_Thread>Yes</Battle_Thread><Lua_Script>Modes/Raid</Lua_Script><Battle_Effects><Portals><Portal Factions="REBEL" /></Portals></Battle_Effects></Game_Mode></Game_Modes>`;
const SCRIPT = `
function Definitions()
  ServiceRate = 1
  Seconds = 0
end
function On_Battle_Start()
  HUD.Text("clock", "started", 0.5, 0.1)
end
function On_Update()
  Seconds = Seconds + 1
  HUD.Text("clock", "second " .. Seconds, 0.5, 0.1)
end
function On_Quit()
end
`;

registerHooks({
  resolve(name, context, next) {
    const isBare = !/^(\.|\/|file:|node:|data:)/.test(name);
    if (isBare && context.parentURL?.includes('/public/js/'))
      throw new TypeError(`Failed to resolve module specifier "${name}" (from ${context.parentURL})`);
    return next(name, context);
  }
});
for (const name of ['document', 'window', 'localStorage', 'Audio', 'Image'])
  Object.defineProperty(globalThis, name, { configurable: true, get: () => undefined });

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const path = decodeURIComponent(String(input));
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(path.slice(11), 'i');
    return Response.json(
      [...archive.index.keys(), 'DATA\\XML\\MODES\\TEST.XML', 'DATA\\SCRIPTS\\MODES\\RAID.LUA'].filter(name => pattern.test(name))
    );
  }
  const file = path.replace(/^asset\//, '').split('?')[0];
  if (/MODES.TEST\.XML$/i.test(file)) return new Response(MODE);
  if (/MODES.RAID\.LUA$/i.test(file)) return new Response(SCRIPT);
  const key = archive.resolve(file),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
Object.assign(globalThis, { self: globalThis, location: { search: '' }, onmessage: null, postMessage() {} });
await import('../public/js/game/spacebattleworker.js');

const THREE = await import('../public/vendor/three/build/three.module.js');
const { loadGameData, spawnList, skirmishStation } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const S = await import('../public/js/game/sim.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { benchFleet } = await import('../public/js/game/benchfleet.js');
const { battleSnapshot } = await import('../public/js/game/spaceprobe.js');
const { gameModes, modeSetup } = await import('../public/js/game/gamemodes.js');
const { loadPrioritySets } = await import('../public/js/game/priorities.js');
const { launchRules, spot } = await import('../public/js/game/remotepilot.js');
const { SpaceRecorder } = await import('../public/js/game/spacerecord.js');
const { BattlefrontStream } = await import('../public/js/game/battlefrontstream.js');
await loadPrioritySets();

// ---- the page's world, handed to the thread ----
const nothing = new Proxy(function () {}, {
  get: (target, name) => (name === Symbol.toPrimitive ? () => 0 : nothing),
  apply: () => undefined,
  set: () => true
});
const mapFile = '_MP_SPACE_CORUSCANT.TED',
  map = await loadMap(mapFile, { teams: 2 });
const fleets = FACTIONS.map(faction => benchFleet(faction)),
  names = new Set(),
  seen = new Set();
for (const [side, faction] of FACTIONS.entries())
  for (const type of [skirmishStation(faction), ...fleets[side]].filter(Boolean)) {
    S.modelsForType(type, null, names, seen);
    for (const entry of spawnList(type, 1)) S.modelsForType(entry.type, null, names, seen);
  }
await preloadModels([...names].filter(Boolean));
seedSim(5);
const world = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
Object.assign(world, { modelOpts: { headless: true }, artReady: () => true, skirmish: true, fog: false });
const [human] = FACTIONS.map((faction, side) =>
  world.addPlayer(
    new S.Player(side, world.addTeam(new S.Team(side, faction)), {
      human: !side,
      credits: 6000,
      difficulty: 'medium',
      color: new THREE.Color(0xffffff)
    })
  )
);
world.viewer = human;
for (const [side, team] of world.teams.entries()) {
  const x = (side ? 1 : -1) * Math.min(6000, world.max.x * 0.6),
    heading = side ? Math.PI : 0;
  team.spawnPoints.push({ x, y: 0, heading });
  team.beginWith(world.spawn(skirmishStation(FACTIONS[side]), team.players[0], x * 1.2, 0, heading));
  for (let i = 0; i < 6; i++) world.spawn(fleets[side][i % fleets[side].length], team.players[0], x * 0.5, (i - 3) * 500, heading);
}
world.recountPop();
const players = FACTIONS.map((faction, team) => ({ team, human: !team, peer: team ? undefined : 0, difficulty: 'medium' })),
  setup = {
    mapFile,
    seed: 5,
    spaceShooter: true,
    teamFactions: FACTIONS,
    players,
    modes: (await gameModes()).filter(({ id }) => id === 'RAID').map(modeSetup)
  };
assert.equal(setup.modes.length, 1, 'the mode of the test is there');
const page = {
  world,
  map,
  setup,
  human,
  losses: new Map(),
  ais: [],
  messages: [],
  ui: { groups: new Map(), selection: [] },
  renderer: { rig: { x: 0, y: 0, dist: 1, yaw: 0, pitch: 0 } },
  pilotStart: { name: 'Ace', seed: 5, settings: {}, flight: { skill: 0.5, speed: 1 }, boxes: [] }
};

// ---- the pilots: what their pages would send, step by step ----
let battle = null,
  stream = null;
const { publish } = BattlefrontStream.prototype;
BattlefrontStream.prototype.publish = function (events) {
  stream = this;
  return publish.call(this, events);
};
const { write } = SpaceRecorder.prototype;
SpaceRecorder.prototype.write = function (...args) {
  battle = this.world || this.w;
  return write.apply(this, args);
};
const tell = (m, from) => globalThis.onmessage({ data: structuredClone({ k: 'pilot', ...(from ? { from } : {}), m }) });
const freshCraft = () =>
  battle.squads.find(squad => !squad.dead && squad.fighters[0]?.isFighter && !squad.pilot && squad.player.team === battle.teams[0]);
const alive = squad => squad?.fighters.find(fighter => !fighter.dead);

class Pilot {
  heard = new Set();
  worstGap = 0;
  revision = 0;
  time = 0;
  squad = null;

  constructor(peer) {
    this.peer = peer;
  }

  hear(message) {
    this.heard.add(message.k);
    if (message.k === 'ss-took' && message.ok) this.squad = battle.squads.find(squad => squad.id === message.id);
    if (message.k === 'ss-died' || message.k === 'ss-gone') this.squad = null;
    if (message.k === 'battleCorrection') this.revision = message.revision;
  }

  // Straight on at full speed, firing at an enemy now and then.
  fly() {
    this.time += TICK;
    const craft = alive(this.squad);
    if (!craft) {
      this.place = null;
      const next = Math.round(this.time * 30) % 60 === 1 && freshCraft();
      if (next) tell({ k: 'ss-take', id: next.id }, this.peer);
      return;
    }
    const { maxSpeed } = craft;
    if (craft !== this.craft) this.place = null;
    this.craft = craft;
    if (this.place) {
      const gap = Math.hypot(craft.x - this.place.x, craft.y - this.place.y) / maxSpeed;
      this.worstGap = Math.max(this.worstGap, gap);
    }
    this.place ||= { x: craft.x, y: craft.y, z: craft.z || 0, heading: craft.heading };
    const { place } = this;
    place.x += Math.cos(place.heading) * maxSpeed * TICK;
    place.y += Math.sin(place.heading) * maxSpeed * TICK;
    tell(
      {
        k: 'ss-pose',
        revision: this.revision,
        id: craft.id,
        t: Math.round(this.time * 1000),
        p: [place.x, place.y, place.z, place.heading, 0, 0, maxSpeed]
      },
      this.peer
    );
    const enemy = battle.units.find(unit => !unit.dead && unit.isFighter && unit.player.team === battle.teams[1]),
      [gun, rule] = [...launchRules(craft)][0] || [];
    if (!enemy || !gun || Math.round(this.time * 30) % 15) return;
    this.fired = (this.fired || 0) + 1;
    // what the picture showed: 0.05 s ago, now and then (as after a hitch) a second, and once later than the battle is
    const seen = battle.time - [0.05, 1, -1][this.fired % 3];
    tell({ k: 'ss-l', u: craft.id, p: gun, t: enemy.id, h: 0, at: [place.x, place.y, place.z], d: rule.damageType, i: 0, seen }, this.peer);
  }
}

const pilots = new Map([[0, new Pilot(0)]]),
  faults = [];
let ready,
  steps = 0;
const loaded = new Promise((resolve, reject) => {
  ready = message => (message.k === 'ready' ? resolve() : message.ok === false && reject(new Error(message.error)));
});
const warned = [];
for (const kind of ['error', 'warn']) {
  const say = console[kind];
  console[kind] = (...args) => {
    (kind === 'error' ? faults : warned).push(args.map(String).join(' '));
    say(...args);
  };
}
globalThis.postMessage = message => {
  ready(message);
  if (message.k === 'pilot') pilots.get(message.to || 0)?.hear(message.m);
  if (message.k !== 'step') return;
  steps++;
  queueMicrotask(() => {
    globalThis.onmessage({ data: { k: 'seen', n: 1 } });
    for (const pilot of pilots.values()) pilot.fly();
  });
};
const until = async (check, what) => {
  for (let i = 0; i < 1200; i++) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.fail('never: ' + what);
};

globalThis.onmessage({ data: structuredClone({ ...battleSnapshot(page), k: 'run', nojobs: true }) });
await loaded;
tell({ k: 'ss-ready' });
globalThis.onmessage({ data: { k: 'pace', speed: 4, paused: false } });
const starter = pilots.get(0);
await until(() => steps > 300 && starter.fired > 5, 'the player who started the battle flies and fires');
assert(starter.heard.has('ss-start'));
const { launch } = battle,
  ages = { own: new Set(), others: new Set() };
battle.launch = function (...args) {
  const [, shooter] = args,
    { ahead = 0 } = args.at(-1) || {};
  ages[shooter === alive(starter.squad) ? 'own' : 'others'].add(+ahead.toFixed(3));
  return launch.apply(this, args);
};
assert(starter.worstGap < 0.5, `their craft is where their page has it (${starter.worstGap.toFixed(3)} s of flight off)`);
assert(starter.heard.has('mode-ui'), 'what the script shows is sent');

// ---- a ship that comes through its side's portal ----
const { portalOf } = await import('../public/js/game/portalrules.js'),
  comer = battle.units.find(unit => !unit.dead && !unit.isFighter && !unit.hyper && unit.player.team === battle.teams[0]);
assert(comer, 'a ship under way');
battle.startHyperspace(comer);
assert(portalOf(comer), 'the thread has the portals of the mode');
const plainShip = battle.units.find(unit => !unit.dead && !unit.isFighter && !unit.hyper && unit.player.team === battle.teams[1]);
if (plainShip) assert.equal(portalOf(plainShip), null);
await until(() => comer.dead || !comer.hyper, 'it is through');

// ---- somebody joins, and leaves ----
const guest = new Pilot(GUEST);
players[0].peers = [GUEST];
globalThis.onmessage({ data: { k: 'pilot', seats: structuredClone(players), names: [[GUEST, 'Guest']] } });
pilots.set(GUEST, guest);
tell({ k: 'ss-ready' }, GUEST);
const joinedAt = steps;
await until(() => steps > joinedAt + 300 && guest.fired > 5, 'the guest flies and fires');
assert(guest.heard.has('battleState'), 'the guest is sent the battle');
assert.notEqual(guest.squad, starter.squad);
await until(() => ages.own.size >= 3, 'the shots of the player who started the battle count from what they saw');
assert.deepEqual([...ages.own].sort(), [0, 0.05, 0.1], 'at most a tenth of a second, and never into the future');
assert.deepEqual([...ages.others], [0], "and nobody else's");
battle.launch = launch;
const { squad } = guest;
assert(stream?.stream.publisher.connections.has(GUEST));
stream.corrections.set(GUEST, 2);
globalThis.onmessage({ data: { k: 'pilot', from: GUEST, left: true } });
pilots.delete(GUEST);
const leftAt = steps;
await until(() => steps > leftAt + 60, 'the battle goes on');
assert(!squad?.pilot, 'the craft of a guest who left is flown by the computer again');
assert(!stream.corrections.has(GUEST) && !stream.stream.publisher.connections.has(GUEST), 'nothing is kept for them');

// ---- a shot that was fired a moment ago ----
globalThis.onmessage({ data: { k: 'pace', speed: 1, paused: true } });
const shooter = battle.units.find(unit => !unit.dead && unit.isFighter && unit.player.team === battle.teams[0]),
  target = battle.units.find(unit => !unit.dead && unit.isFighter && unit.player.team === battle.teams[1]),
  [, bolt] = [...launchRules(shooter)][0],
  empty = { ...spot(0, 0, 0), z: 50000 };
const fire = (ahead, from) => {
  battle.projectiles.length = 0;
  battle.shotRowsOf = null;
  battle.launch(bolt.proj, shooter, { ...empty, x: 3000 }, null, from, 0, 50000, bolt.damageType, 0, { range: 5000, ahead });
  return battle.projectiles[0];
};
const plain = fire(0, 0);
battle.updateProjectiles(TICK);
const step = plain.x;
battle.updateProjectiles(TICK);
assert(Math.abs(plain.x - 2 * step) < 1e-6);
const early = fire(0.1, 0);
battle.updateProjectiles(TICK);
assert(Math.abs(early.x - step * 4) < 1e-6, 'its first step is longer');
battle.updateProjectiles(TICK);
assert(Math.abs(early.x - step * 5) < 1e-6, 'and only that');
Object.assign(target, { x: 0, y: 0, z: 50000, hyper: null });
target.syncObj();
const near = fire(0.1, -target.hitRadius - 5);
battle.updateProjectiles(TICK);
assert(!battle.projectiles.includes(near), 'it hits what is right in front of the gun and does not jump over it');

assert.deepEqual(faults, []);
assert(
  warned.some(text => /On_Quit is never called/.test(text)),
  'a function of the page only is named'
);
console.log(`pilot thread battle ok (${steps} steps)`);
process.exit(0);
