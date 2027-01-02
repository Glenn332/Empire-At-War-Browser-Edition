// The battle's half of a pilot's battle in space (shooterbattle.js) goes on by the steps of the battle: waves from a
// hangar, repairs and turrets do the same however often the page draws, and while nobody looks at it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AutoTurrets } from '../public/js/game/autoturrets.js';
import { ControlRules } from '../public/js/game/controlrules.js';
import { CraftOffers } from '../public/js/game/craftoffers.js';
import { stepHidden } from '../public/js/game/hiddenhost.js';
import { PilotRecords } from '../public/js/game/pilotrecords.js';
import { Seating } from '../public/js/game/seating.js';
import { RepairShips } from '../public/js/game/repairships.js';
import { ShooterBattle } from '../public/js/game/shooterbattle.js';
import { SpaceDirector } from '../public/js/game/spacefleet.js';
import { db } from '../public/js/gamedata.js';

const TICK = 1 / 30;
const LONG = 120; // seconds each battle runs

// the page's own loop, as main.js has it
const source = readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'),
  loop = source.match(/\n {2}(ownClockFrame\(real\) \{\n[\s\S]*?\n {2}\})\n/)[1],
  { ownClockFrame } = new Function('TICK', 'diag', `return { ${loop} }`)(TICK, { lap() {} });

const shot = { name: 'Shot', str: () => '' },
  craftType = {
    name: 'Dart',
    str: () => '',
    bool: () => false,
    num: () => 0,
    has: () => false,
    list: () => [],
    behaviors: () => new Set()
  };
db.type = name => ({ Shot: shot, Dart: craftType })[name];

function battle() {
  const mine = { id: 0 },
    theirs = { id: 1 },
    unit = (id, team, x) => ({
      id,
      type: craftType,
      x,
      y: 0,
      z: 0,
      player: { id: team.id, team, factionName: 'SIDE' },
      health: 100,
      maxHealth: 1e6,
      shield: 0,
      maxShield: 1e6,
      isMobile: true
    });
  const me = Object.assign(unit(1, mine, 0), { isFighter: true }),
    ship = unit(2, mine, 50),
    foe = unit(3, theirs, 200);
  const world = {
    time: 0,
    units: [me, ship, foe],
    squads: [],
    controlRules: new ControlRules(),
    shots: 0,
    aiSuspended: true,
    updateBegin(seconds) {
      this.time += seconds;
    },
    updateSome() {},
    updateEnd() {},
    viewerSees: () => false,
    launch() {
      this.shots++;
    }
  };
  world.controlRules.setRepairs(2, { Hull: 0.001, Shield: 0.002, Range: 500 });
  const group = { add() {}, remove() {} },
    slots = [0, 1, 2, 3].map(at => ({ x: at * 10, y: 0, type: craftType, busy: null })),
    hangar = {
      F: 30,
      player: ship.player,
      station: ship,
      group,
      slots,
      door: { x: -90, y: 0 },
      order: [craftType],
      next: 0,
      nextWave: 3,
      crew: [],
      handing: 0,
      stock() {},
      ready: at => !slots[at].busy,
      tick(seconds) {
        this.handing += seconds;
      }
    };
  hangar.side = { full: false, tickets: 100 };
  const launched = [],
    director = Object.assign(Object.create(SpaceDirector.prototype), {
      w: world,
      hangars: new Map([[mine, hangar]]),
      fighterCap: () => 2,
      count: () => 0,
      step(seconds) {
        this.waves(seconds);
      },
      launchAI(_, { sl }) {
        launched.push(world.time);
        sl.busy = null;
      }
    });
  const pilot = Object.assign(Object.create(ShooterBattle.prototype), {
    world,
    me,
    kind: 'fighter',
    state: 'fly',
    director,
    gun2: [],
    score: { points: 0 },
    rearm() {}
  });
  const game = {
    world,
    speed: 1,
    human: me.player,
    spaceShooter: pilot,
    ownClockFrame,
    settle() {},
    campaignVictoryStep() {},
    stepCinematicJumps() {},
    remember() {}
  };
  pilot.game = director.game = game;
  director.s = pilot;
  pilot.offers = new CraftOffers(pilot);
  pilot.offers.set(mine, [{ Type: 'Dart', Turret: { Shot: 'Shot', Range: 600, Delay: 0.7, Damage: 9 } }]);
  pilot.records = new PilotRecords(pilot);
  pilot.seating = new Seating(pilot);
  pilot.repairShips = new RepairShips(pilot);
  pilot.autoTurrets = new AutoTurrets(pilot);
  return {
    game,
    me,
    launched,
    result: () => ({ launched, shots: world.shots, hull: me.health, shield: me.shield, handing: Math.round(hangar.handing) })
  };
}

const rounded = result => JSON.parse(JSON.stringify(result, (_, value) => (typeof value === 'number' ? +value.toFixed(3) : value)));

// what a battle of LONG seconds comes to on a page that draws so often
function drawn(rate, speed = 1) {
  const { game, result } = battle();
  game.speed = speed;
  while (game.world.time < LONG - 1e-6) game.ownClockFrame(1 / rate);
  return rounded(result());
}

const usual = drawn(30);
assert.ok(usual.launched.length >= 14 && usual.shots > 150 && usual.hull > 5000 && usual.shield > 10000, JSON.stringify(usual));
for (const rate of [10, 60, 144]) {
  const other = drawn(rate);
  if (process.argv.includes('--show'))
    console.log(rate, other.launched.length, other.launched.slice(0, 4).join(' '), other.shots, other.hull, other.shield, other.handing);
  assert.deepEqual(other, usual, `at ${rate} pictures a second as at 30`);
}
assert.deepEqual(drawn(60, 2), usual, 'and at twice the speed of the battle');

// a host who looks at another page: the waves come as before
const away = battle();
let clock = 0;
away.game.last = 0;
while (away.game.world.time < LONG - 1e-6) stepHidden(away.game, () => (clock += 25));
assert.deepEqual(rounded(away.result()), usual, 'while the page is hidden');

// nothing goes on after the end
const { game: ended, result } = battle();
ended.over = true;
for (let i = 0; i < 300; i++) ended.ownClockFrame(1 / 30);
assert.deepEqual([result().launched.length, result().shots], [0, 0]);
