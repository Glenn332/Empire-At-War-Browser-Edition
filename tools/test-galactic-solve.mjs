import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { db } from '../public/js/gamedata.js';
import { GalacticPlanning } from '../public/js/game/galacticplanning.js';
import { strategicProductionKind } from '../public/js/game/galacticproduction.js';
import { seedSim, simRandomDraws, simRandomState } from '../public/js/game/simrandom.js';

const C = {
  num: (k, d = 0) => d,
  str: (k, d = '') => d,
  bool: (k, d = false) => d,
  list: () => [],
  has: () => false,
  raw: () => undefined,
  vec: (k, d) => d,
  tuples: () => []
};
db.constants = C;

let reads = 0;
const make = (name, tag, cats, n) => ({
  ...C,
  name,
  tag,
  num: (k, d = 0) => (reads++, n[k] ?? d),
  str: (k, d = '') => n[k] ?? d,
  bool: (k, d = false) => (reads++, n[k] ?? d),
  ownCategories: () => cats,
  behaviors: () => new Set(),
  props: new Map()
});

const CATS = ['FIGHTER', 'BOMBER', 'CORVETTE', 'FRIGATE', 'CAPITAL', 'INFANTRY', 'VEHICLE', 'HERO'];
let s = 7;
const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;

const types = Array.from({ length: 60 }, (_, i) =>
  make('T' + i, i % 3 ? 'SpaceUnit' : 'GroundCompany', [CATS[i % 8], CATS[(i * 3) % 8]], {
    AI_Combat_Power: 50 + ((i * 97) % 900),
    Tech_Level: i % 6,
    Population_Value: 1 + (i % 4),
    Build_Cost_Credits: 100 + i * 10,
    Build_Limit_Current_Per_Player: i % 7 ? -1 : 2,
    Is_Generic_Hero: i % 8 === 7,
    Hyperspace: i % 3 !== 0
  })
);
const planets = Array.from({ length: 20 }, (_, i) => ({
  index: i,
  name: 'P' + i,
  pos: [rnd() * 900, rnd() * 900, 0],
  owner: 'A',
  production: { space: [], ground: [], null: [], undefined: [] },
  groundStructures: [],
  orbitalStructures: [],
  garrison: [],
  type: C
}));
const galaxy = { time: 1, planets, fleets: [], players: [{ faction: 'A', tech: 3 }], routes: [], links: [] };
const force = { total: (f, friendly, space, c) => (c ? 600 + 150 * CATS.indexOf(c[0]) : 9000) };
const plans = new GalacticPlanning({ game: { galaxy, story: {} }, forces: () => force });

const entries = Array.from({ length: 200 }, (_, i) => ({
  record: { i },
  type: types[(i * i) % 40],
  owner: 'A',
  planet: planets[i % 17],
  fleet: null
}));
// Ensure at least one HERO unit is in the owned pool (i^2 mod 8 never hits 7).
entries.push({ record: { i: 200 }, type: types[7], owner: 'A', planet: planets[0], fleet: null });
const monoEntries = Array.from({ length: 25 }, (_, i) => ({
  record: { i: 1000 + i },
  type: types[0],
  owner: 'A',
  planet: planets[i % 5],
  fleet: null
}));

const poolCache = { entries, types, room: 400, worlds: null };
const monoPoolCache = { entries: monoEntries, types, room: 400, worlds: null };
let activePool = poolCache;
plans.pool = () => activePool;
plans.reach = () => planets;

let factoryCalls = 0;
plans.factory = (c, type, stage, target, reach, cache, queues) => {
  factoryCalls++;
  let best = null,
    top = Infinity;
  for (let k = 0; k < 4; k++) {
    const p = planets[(+type.name.slice(1) * 5 + k * 3) % 20],
      q = queues?.get(p.index + '|' + strategicProductionKind(type)) ?? 0,
      v = q + 10 + k;
    if (v < top) {
      top = v;
      best = { planet: p, time: 10 + k, cost: 100, base: 100 + k, kind: strategicProductionKind(type) };
    }
  }
  return best;
};

const spec = (cats, max, percent = 0, min = 0) => ({ types: null, cats, excluded: [], min, max: percent ? Infinity : max, percent });
const F = (name, specs, flags = []) => ({ name, specs, flags: new Set(flags), minSize: 0, minForce: 0 });
const contrast = new Map(
  CATS.map((c, i) => [c, { types: new Map([[types[i], 0.7]]), kinds: new Map(CATS.map((k, j) => [k, ((i + j) % 4) / 3])) }])
);
const def = (name, forces, extra = {}) =>
  plans.defs.set(name, {
    name,
    forces,
    freeStore: true,
    engaged: true,
    magic: false,
    ignoreTarget: false,
    min: 1,
    max: 1.2,
    perFail: 0.1,
    additional: 0,
    minimum: 0,
    required: [],
    contrast,
    ...extra
  });

def('GRAB', [F('Main', [spec(CATS.slice(0, 5), 0, 100), spec(['INFANTRY'], 3), spec(['VEHICLE', 'HERO'], 2)])]);
const spaceContrast = new Map(
  ['FIGHTER', 'BOMBER', 'CORVETTE', 'FRIGATE', 'CAPITAL'].map((c, i) => [
    c,
    { types: new Map([[types[i], 0.7]]), kinds: new Map(CATS.map((k, j) => [k, ((i + j) % 4) / 3])) }
  ])
);
def(
  'ESCORT',
  [
    F('Main', [spec(['CAPITAL', 'FRIGATE'], 20, 0, 2), spec(['INFANTRY', 'VEHICLE'], 8, 0, 2)]),
    F('Escort', [spec(['FIGHTER', 'BOMBER', 'CORVETTE'], 0, 50)], ['ESCORTFORCE', 'DENYHEROATTACH'])
  ],
  { min: 0.01, max: 0.5, contrast: spaceContrast, required: [['CAPITAL', 'FRIGATE']] }
);
def('PLAIN', [F('Main', [spec(CATS, 30)])], { min: 0.1, max: 0.2, ignoreTarget: true, required: [['HERO']] });
def('BUILD', [F('Main', [spec(['FRIGATE'], 12, 0, 4), spec(['FIGHTER'], 10)])], { freeStore: false, ignoreTarget: true });
def('MAGIC', [F('Main', [spec(['FIGHTER', 'CORVETTE'], 6, 0, 2)])], { magic: true, freeStore: false, ignoreTarget: true, contrast: null });
def('ALLDOM', [F('Main', [spec(['FIGHTER'], 10)])], { ignoreTarget: true, contrast: null });

let credit = 0;
const controller = {
  player: { faction: 'A' },
  planSwitches: new Map([...plans.defs.keys()].map(n => [n, 1])),
  brain: { defs: new Map([['G', { reach: 'ANY', category: 'X', timeLimit: -1 }]]) },
  budget: { admits: (c, cost) => cost <= credit }
};

const h = createHash('sha256');
const solvedBy = new Map([...plans.defs.keys()].map(n => [n, 0]));
let solved = 0,
  picks = 0;
seedSim(99);
const t = performance.now();
for (let round = 0; round < 10; round++) {
  for (const name of plans.defs.keys()) {
    activePool = name === 'ALLDOM' ? monoPoolCache : poolCache;
    for (credit of [0, 1500]) {
      const r = plans.solve(controller, name, planets[round % 20], { goal: 'G', fails: round % 3, all: round % 2 === 0 });
      if (r) {
        solved++;
        solvedBy.set(name, solvedBy.get(name) + 1);
        for (const g of r.groups.values()) picks += g.length;
      }
      h.update(
        JSON.stringify([
          name,
          r && [
            [...r.groups].map(([k, g]) => [k, g.map(e => [e.type.name, e.record?.i ?? -1, e.factory?.planet.index ?? -1, e.force])]),
            r.cost,
            r.horizon
          ],
          simRandomDraws(),
          simRandomState()
        ])
      );
    }
  }
}
const ms = performance.now() - t;
const golden = h.digest('hex').slice(0, 24);
console.log(JSON.stringify({ ms: Number(ms.toFixed(1)), solved, picks, draws: simRandomDraws(), factoryCalls, reads, golden }));

// Capture golden on base commit with: PRINT_GOLDEN=1 node tools/test-galactic-solve.mjs
if (process.env.PRINT_GOLDEN !== '1') {
  for (const [name, count] of solvedBy) assert.ok(count > 0, `plan ${name} must be solved at least once`);
  assert.equal(golden, '975b12135330dcd445aeef28', 'solve output and RNG stream must match unoptimized reference');
  assert.ok(factoryCalls < 15000, `expected <15000 factory calls (was 133k+), got ${factoryCalls}`);
  assert.ok(reads < 250000, `expected <250000 property reads (was 2M+), got ${reads}`);
  console.log('galactic solve ok');
}
