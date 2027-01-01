// A build left over by an ended computer plan is paid from the budget's spare money. That is float32, what the queue
// has paid is not, so the last installment must not depend on the two agreeing. Needs no game install.
import assert from 'node:assert/strict';
import { GalacticPlanning } from '../public/js/game/galacticplanning.js';
import { GalacticBudget } from '../public/js/game/galacticbudget.js';
import { db } from '../public/js/gamedata.js';

db.constants = { num: (name, fallback) => fallback };

const player = { faction: 'Empire', credits: 30000 },
  budget = new GalacticBudget(),
  queues = [],
  ai = { player, budget };
const planning = Object.assign(Object.create(GalacticPlanning.prototype), {
  game: { galaxy: { players: [player], planets: [{ owner: 'Empire' }], fleets: [], time: 0 } },
  jobs: new Set(),
  queueJobs: new Map(),
  reservations: new Map(),
  history: [],
  poolCache: new Map(),
  vm: { free() {} }
});
planning.trimHistory = () => {};
// Three builds of one plan, partly paid, ended together: they share the spare money.
const builds = [
    [9000.7, 0.1],
    [6500.3, 1234.5678],
    [4100.9, 0]
  ],
  row = { saved: 100000, immediate: 0, category: { total: 100000, cash: 100000, rows: new Set() } },
  inst = { ai, budget: row, state: 'run', threads: [], events: [], env: null };
for (const [cost, paid] of builds) {
  const q = { cost, paid, total: 90, left: 90 * (1 - paid / cost), owner: 'Empire', planet: 0 },
    job = { inst, queue: q, complete: false, created: queues.length, type: { num: () => 0 } };
  queues.push(q);
  planning.jobs.add(job);
  planning.queueJobs.set(q, job);
}
planning.stop(inst);
assert(queues.every(q => q.aiOrphan));
const owed = queues.reduce((n, q) => n + q.cost - q.paid, 0),
  before = player.credits;
// stepProduction's payment for a computer player's queue, at its own step length.
for (const q of queues) {
  for (let step = 0; q.left > 1e-7 && step < 4000; step++) {
    const next = Math.max(0, q.left - 1 / 30),
      amount = ((q.left - next) / q.total) * q.cost;
    if (!planning.pay(q, amount)) break;
    q.paid += amount;
    q.left = next;
  }
  assert(q.left <= 1e-7, `${q.cost} stalls ${q.cost - q.paid} credits short, spare ${budget.spare}`);
}
assert(Math.abs(before - player.credits - owed) < 20, `paid ${before - player.credits} of ${owed}`);
assert(budget.spare >= 0 && budget.spare < 1, `spare ${budget.spare}`);

// A save made while such a build was stuck: the spare is already short. It finishes, but only with real credits.
const q = queues[0],
  job = planning.queueJobs.get(q);
assert(job.orphan);
budget.spare = 0.4;
player.credits = 0.2;
assert.equal(planning.pay(q, 0.41), false, 'no credits, no payment');
player.credits = 5;
assert.equal(planning.pay(q, 0.41), true);
assert.equal(budget.spare, 0);
assert(Math.abs(player.credits - 4.59) < 0.001);
console.log('ok');
