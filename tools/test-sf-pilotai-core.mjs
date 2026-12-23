// The pilot AI's core (public/js/game/pilotai) stands alone: it imports nothing from outside its own folder and names nothing
// of this engine's, and it flies a battle described by hand, with no engine, no game files and no World behind it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../public/js/game/pilotai/', import.meta.url));

// --- it imports nothing from outside itself
{
  const files = fs.readdirSync(DIR, { recursive: true }).filter(f => String(f).endsWith('.js'));
  assert(files.length > 5, 'the core is there');
  for (const f of files) {
    const file = path.join(DIR, String(f)),
      src = fs.readFileSync(file, 'utf8'),
      code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const from = [...code.matchAll(/\b(?:from|import)\s*\(?\s*(['"`])([^'"`]*)\1/g)].map(m => m[2]);
    assert.equal((code.match(/^\s*import\b/gm) || []).length <= from.length, true, `${f}: every import is read`);
    for (const to of from) {
      const at = to.startsWith('.') ? path.relative(DIR, path.resolve(path.dirname(file), to)) : null;
      assert(at !== null && !at.startsWith('..') && !path.isAbsolute(at), `${f} imports ${to}, from outside pilotai/`);
      assert(fs.existsSync(path.join(DIR, at)), `${f}: ${to} is there`);
    }
    assert(!/\bimport\s*\((?!\s*['"`])/.test(code), `${f}: no import worked out as it runs`);
    const engine = code.match(
      /\b(window|document|globalThis|process|require|fstate|starfighterMode|hardpoints|sfLeash|sfPairAt|Math\.random|Date\.now|performance)\b/
    );
    assert(!engine, `${f} names ${engine?.[0]}, which is the engine's or the machine's`);
  }
}

// --- a battle by hand
const AI = await import('../public/js/game/pilotai/index.js');
const { dragPartner } = await import('../public/js/game/pilotai/awareness.js');
const DT = 1 / 30;
const ROW = {
  reaction: 0.35,
  turnSkill: 1,
  boostUse: 0.8,
  judgement: 0.9,
  adaptTime: 1,
  teamwork: 0.8,
  dragChance: 0,
  brakeFactor: 0.6,
  jinkInterval: 0.7,
  aimDelay: 0.1,
  coneScale: 1,
  telegraph: 0.05,
  flankSpread: 60,
  extendCurve: 0.3,
  retreatRatio: 3,
  mateReaction: 0.6,
  attackersAlone: 3,
  attackersWithAllies: 2,
  isolationBias: 0.5,
  missileReactDist: 700,
  missileEvadeChance: 1,
  evadeCooldown: 2,
  runWeave: 1,
  runTurnEvery: 1
};
const nothing = [];

function battle() {
  const asked = { newPilot: 0, look: 0 };
  const B = new AI.Battle({
    sees: () => true,
    look(u, task) {
      asked.look++;
      u.aimPart = undefined;
      task.shotCount = u.ref.shots ? u.ref.shots.length : 0;
      for (let i = 0; i < task.shotCount; i++) task.shots[i] = u.ref.shots[i];
    },
    newPilot: () => asked.newPilot++,
    shotSpeed: () => 900,
    gunsAllRound: () => false,
    parts: ship => ship.ref.parts || nothing,
    partPlace: (part, out) => (Object.assign(out, part.ref), true),
    solidAhead: () => Infinity,
    floorAt: () => -Infinity,
    cruiseSpeed: () => 0,
    cruise: () => 0,
    note() {}
  });
  B.starfighter = true;
  B.time = 10;
  return { B, asked, bodies: [], task: new AI.Task() };
}
let ids = 0;
function squad(w, team, places, role = AI.SHIP_ROLE.FIGHTER) {
  const q = new AI.Squad(null);
  q.id = ++ids;
  q.team = team;
  q.mode = 'idle';
  for (const [x, y, z, heading] of places) {
    const u = new AI.Body({});
    Object.assign(u, {
      id: ++ids,
      team,
      isFighter: true,
      x,
      y,
      z,
      heading,
      speed: 150,
      maxSpeed: 200,
      turnRate: 1.5,
      health: 100,
      fullHealth: 100
    });
    Object.assign(u, { squad: q, member: q.fighters.length, pilotable: true, role: AI.ROLE_PROFILES[role], skill: ROW, skillVsHuman: ROW });
    q.fighters.push(u);
    w.bodies.push(u);
  }
  w.B.squads.push(q);
  return q;
}
// One step: every craft decides, then flies toward where it chose, as simply as can be.
function step(w, secs, each) {
  const { B, task } = w;
  for (let t = 0; t < secs; t += DT) {
    B.time += DT;
    B.filled++;
    AI.beginStep(B);
    const orders = new Map();
    for (const q of B.squads)
      for (const u of q.fighters) {
        if (u.dead) continue;
        Object.assign(task, {
          squad: q,
          lead: q.fighters[0],
          mode: q.mode,
          tgt: q.target,
          top: u.maxSpeed,
          low: 60,
          gzBase: 0,
          protectUnit: null,
          exactTarget: null
        });
        const o = AI.flyPilot(B, u, DT, task);
        if (o) orders.set(u, o);
      }
    AI.endStep(B);
    for (const [u, o] of orders) {
      assert([o.gx, o.gy, o.gz, o.want, o.turnFactor].every(Number.isFinite), 'an order is made of numbers');
      const turn = Math.atan2(
        Math.sin(Math.atan2(o.gy - u.y, o.gx - u.x) - u.heading),
        Math.cos(Math.atan2(o.gy - u.y, o.gx - u.x) - u.heading)
      );
      u.heading += Math.max(-u.turnRate * DT, Math.min(u.turnRate * DT, turn));
      u.speed += (o.want - u.speed) * Math.min(1, DT * 2);
      u.x += Math.cos(u.heading) * u.speed * DT;
      u.y += Math.sin(u.heading) * u.speed * DT;
      u.z += Math.max(-60 * DT, Math.min(60 * DT, o.gz - u.z));
    }
    each?.(orders);
  }
}

// two craft find an enemy ahead of them, go for it as a pair and fire at it
{
  const w = battle(),
    red = squad(w, 1, [
      [0, 0, 0, 0],
      [-40, 50, 0, 0]
    ]),
    blue = squad(w, 2, [[700, 0, 0, 0]]);
  let fired = 0;
  step(w, 6, orders => {
    for (const u of red.fighters) if (orders.get(u).fireAt === blue.fighters[0]) fired++;
  });
  assert.equal(red.pairs.length, 1);
  assert.deepEqual(
    red.pairs[0].map(u => u.id),
    red.fighters.map(u => u.id),
    'the two fly as a pair'
  );
  assert(
    red.fighters.some(u => u.partner === blue.fighters[0]),
    'they go for it'
  );
  assert(fired > 5, `and fire at it (${fired} steps)`);
  assert.equal(w.asked.newPilot, 3, 'one pilot a craft');
}

// one with an enemy held on its tail defends itself
{
  const w = battle(),
    red = squad(w, 1, [[0, 0, 0, 0]]).fighters[0],
    blue = squad(w, 2, [[-300, 0, 0, 0]]).fighters[0];
  let evaded = false;
  step(w, 2, () => {
    Object.assign(blue, { x: red.x - Math.cos(red.heading) * 300, y: red.y - Math.sin(red.heading) * 300, z: red.z, heading: red.heading });
    Object.assign(red, { hitAt: w.B.time, hitBy: blue });
    evaded ||= red.fg.state === AI.STATE.EVADE;
  });
  assert(evaded, 'it breaks');
}

// one with a missile coming breaks for it, and shakes it off when it is close
{
  const w = battle(),
    red = squad(w, 1, [[0, 0, 0, 0]]).fighters[0],
    shot = Object.assign(new AI.Shot(), { id: 5, x: -400, vx: 700, speed: 700, homing: true, loses: true });
  red.ref.shots = [shot];
  step(w, DT * 1.5);
  assert.equal(red.fg.state, AI.STATE.EVADE);
  assert.equal(red.fg.evadeMode, 'missile');
  for (let id = 5; id < 25 && !shot.shaken; id++) {
    Object.assign(shot, { id, x: red.x - 60, y: red.y, z: red.z });
    step(w, DT * 0.5);
  }
  assert(shot.shaken, 'it is told the host to throw one off');
}

// two bomber squadrons sent at one ship go for a part of it each, and the one that has to go comes before any other
{
  const w = battle();
  const ship = Object.assign(new AI.Body({ parts: [] }), { id: 900, team: 2, x: 2500, hitRadius: 200 });
  for (const [worth, y] of [
    [2, -100],
    [4, 0],
    [3, 100]
  ])
    ship.ref.parts.push(Object.assign(new AI.Part({ x: 2500, y, z: 0 }), { worth }));
  w.B.ships.push(ship);
  const send = y => {
    const q = squad(
      w,
      1,
      [
        [0, y, 0, 0],
        [-60, y + 60, 0, 0]
      ],
      AI.SHIP_ROLE.BOMBER
    );
    Object.assign(q, { mode: 'combat', target: ship, order: 'attack', orderTarget: ship });
    return q;
  };
  const a = send(0);
  step(w, 0.2);
  const b = send(400);
  step(w, 0.3);
  const [low, high, mid] = ship.ref.parts;
  assert(
    a.fighters.every(u => u.fg.state === AI.STATE.ATTACK_RUN && u.aimPart === high),
    'the first takes the best'
  );
  assert(
    b.fighters.every(u => u.aimPart === mid),
    'and the second the next'
  );
  high.alive = false;
  step(w, 0.2);
  assert(
    a.fighters.every(u => u.aimPart === low),
    'the first goes on to the one left'
  );
  low.objective = true;
  low.worth = 5;
  step(w, 0.2);
  assert(
    [...a.fighters, ...b.fighters].every(u => u.aimPart === low),
    'all go for the one that has to go'
  );
}

// two sent at it in the same moment go for a part each as well
{
  const w = battle();
  const ship = Object.assign(new AI.Body({ parts: [] }), { id: 901, team: 2, x: 2500, hitRadius: 200 });
  for (const [worth, y] of [
    [4, 0],
    [3, 100]
  ])
    ship.ref.parts.push(Object.assign(new AI.Part({ x: 2500, y, z: 0 }), { worth }));
  w.B.ships.push(ship);
  const both = [0, 400, 800].map(y => {
    const q = squad(w, 1, [[0, y, 0, 0]], AI.SHIP_ROLE.BOMBER);
    return Object.assign(q, { mode: 'combat', target: ship, order: 'attack', orderTarget: ship });
  });
  step(w, 0.3);
  const [best, next] = ship.ref.parts,
    goes = both.map(q => q.fighters[0].aimPart);
  assert(goes.includes(best) && goes.includes(next), 'they split up');
  assert.equal(goes[0], best, 'the first of them has the best');
  let changed = 0;
  step(w, 1, () => both.forEach((q, i) => (changed += q.fighters[0].aimPart !== goes[i])));
  assert.equal(changed, 0, 'and each keeps its own');
}

// a friend already evading is not asked to take a pursuer, in the Starfighter modes or an RTS battle
for (const starfighter of [true, false]) {
  const w = battle();
  w.B.starfighter = starfighter;
  const u = squad(w, 1, [[0, 0, 0, 0]]).fighters[0],
    mate = squad(w, 1, [[300, 0, 0, 0]]).fighters[0],
    foe = squad(w, 2, [[-300, 0, 0, 0]]).fighters[0];
  assert.equal(dragPartner(w.B, u, foe), mate, 'one that is free is asked');
  mate.fg = { evadeTimer: 1.5, evadeWas: starfighter ? 1.5 : undefined };
  assert.equal(dragPartner(w.B, u, foe), null, 'one that is not is left alone');
}

// the same battle twice is the same battle
{
  const run = () => {
    ids = 1000;
    const w = battle();
    squad(w, 1, [
      [0, 0, 0, 0],
      [-40, 50, 0, 0],
      [-80, 0, 20, 0],
      [-120, 50, 0, 0]
    ]);
    squad(
      w,
      2,
      [
        [900, 100, 0, Math.PI],
        [940, 150, 40, Math.PI],
        [980, 100, 0, Math.PI]
      ],
      AI.SHIP_ROLE.INTERCEPTOR
    );
    step(w, 20);
    return w.bodies.map(u => [u.x, u.y, u.z, u.heading, u.speed, u.fg.state].join()).join(' ');
  };
  assert.equal(run(), run());
}
console.log('sf pilot ai core: ok');
