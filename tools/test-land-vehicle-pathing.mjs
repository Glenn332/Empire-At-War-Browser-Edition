// Vehicles on ground beside walls, on made-up maps (no game files): route() leads a vehicle over any open cell, also one
// beside a wall, so a vehicle that cuts a corner there and meets the wall has to find its way on instead of dropping
// the move. The world's own update() walks the units.
import assert from 'node:assert/strict';
import { db, ObjType } from '../public/js/gamedata.js';
import { LandWorld, LandSquad, landUnit } from '../public/js/game/land.js';
import { TERRAIN } from '../public/js/game/landtables.js';
import { CELL } from '../public/js/game/terrain.js';

const N = 48,
  DT = 1 / 30;
db.constants ||= new ObjType('GameConstants', 'GameConstants');

function makeWorld(ground) {
  const passability = new Uint16Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) passability[y * N + x] = ground(x, y);
  const map = {
      terrain: { size: N, heights: new Float32Array(N * N), passability, layers: [], layerIndex: [] },
      playMin: [0, 0],
      playMax: [(N - 1) * CELL, (N - 1) * CELL]
    },
    W = new LandWorld(map, { add() {}, remove() {} }, { factions: ['Empire', 'Rebel'] });
  W.time = 1;
  // no models here, so nothing to pose
  W.setAnim = W.moveRate = W.show = () => {};
  return W;
}

function vehicle(W, x, y, { heading = 0, foot = false, turn = 1.2 } = {}) {
  const type = new ObjType('GroundVehicle', foot ? 'Test_Soldier' : 'Test_Walker'),
    q = new LandSquad(W, type, 0),
    u = landUnit({
      type,
      side: 0,
      squad: q,
      x: x * CELL,
      y: y * CELL,
      z: 0,
      heading,
      health: 100,
      maxHealth: 100,
      shield: 0,
      maxShield: 0,
      dead: false,
      inside: false,
      flies: false,
      structure: false,
      foot,
      need: foot ? 1 : 2,
      body: foot ? 5.5 : 13.5,
      hitRadius: 15,
      aimZ: 5,
      speed: 51,
      turn,
      lift: 0,
      hoverZ: 0,
      hoverH: 0,
      energy: null,
      weapon: null,
      guns: null,
      off: { x: 0, y: 0 },
      path: [],
      range: 0,
      mod: { speed: 1, taken: 1, delay: 1, dealt: 1, energy: 1, energyInterval: 1, noDiminish: false },
      holder: { visible: true, position: { set() {} }, rotation: { z: 0 } },
      inst: null
    });
  q.members = [u];
  q.box = null;
  W.units.push(u);
  W.squads.push(q);
  return u;
}

const cellAt = (W, u) => Math.round(u.y / CELL) * N + Math.round(u.x / CELL);

// Walks until the path is used up; a unit may never stand on ground its movement class cannot enter.
function walk(W, u, seconds = 60) {
  const mask = W.maskOf(u.need);
  for (let t = 0; t < seconds && u.path.length; t += DT) {
    W.update(DT);
    const k = W.kind[cellAt(W, u)];
    assert(!(k & ~mask), `never on closed ground: ${(u.x / CELL).toFixed(2)},${(u.y / CELL).toFixed(2)}`);
  }
}
const off = (u, x, y) => Math.hypot(u.x / CELL - x, u.y / CELL - y);
const OPEN = TERRAIN.CLEAR,
  WALL = TERRAIN.OBSTACLE;

// Every heading and three turn rates, so that some of them cut the corner into the wall.
function sweep(name, ground, start, goal, path = null) {
  const stalls = [];
  for (let h = 0; h < 8; h++)
    for (const turn of [0.6, 1.2, 2])
      for (const dx of [0, 0.3]) {
        const W = makeWorld(ground),
          u = vehicle(W, start[0] + dx, start[1] + dx / 2, { heading: (h * Math.PI) / 4, turn });
        if (path) u.path = path.map(([x, y]) => ({ x: x * CELL, y: y * CELL }));
        else assert(W.order(u.squad, goal[0] * CELL, goal[1] * CELL), name + ': the move is taken');
        walk(W, u, 90);
        if (off(u, ...goal) > 1) stalls.push(`${(u.x / CELL).toFixed(2)},${(u.y / CELL).toFixed(2)}`);
      }
  assert.deepEqual(stalls, [], `${name}: ${stalls.length} of 48 vehicles stopped short of the goal`);
}

{
  // The steep ridge of the Nal Hutta kidnapping map: the way runs along its foot, over cells with room for one cell only.
  const rows = { 24: [21, 22], 23: [21, 23], 22: [20, 23], 21: [19, 23] },
    ridge = (x, y) => {
      const r = y <= 20 ? [19, 40] : rows[y];
      return r && x >= r[0] && x <= r[1] ? WALL : OPEN;
    },
    way = [
      [20, 25],
      [25.3, 25],
      [30, 23]
    ];
  assert.equal(makeWorld(ridge).rooms(2)[25 * N + 20], 1, 'the corner cell is open and lies beside the ridge');
  sweep('ridge', ridge, [21.5, 26.3], [30, 23], way);
}
sweep('block', (x, y) => (x >= 20 && x <= 24 && y >= 12 && y <= 28 ? WALL : OPEN), [10, 20], [34, 20]);
sweep('two-cell gap', (x, y) => (x >= 20 && x <= 22 && y !== 24 && y !== 25 ? WALL : OPEN), [8, 14], [36, 34]);

{
  const W = makeWorld((x, y) => (x >= 20 && x <= 22 && y !== 24 && y !== 25 ? WALL : OPEN)),
    u = vehicle(W, 8, 14, { foot: true });
  assert(W.order(u.squad, 36 * CELL, 34 * CELL));
  walk(W, u);
  assert(off(u, 36, 34) < 1, 'a soldier takes the same gap');
}

{
  // A wall right across: the vehicle beside it finds no way round, stays on its side and gives the move up.
  const W = makeWorld(x => (x >= 20 && x <= 22 ? WALL : OPEN)),
    u = vehicle(W, 19, 24);
  u.path = [{ x: 30 * CELL, y: 24 * CELL }];
  walk(W, u, 10);
  assert.equal(u.path.length, 0, 'no way round a closed wall: the move is given up');
  assert(u.x < 19.5 * CELL, 'the wall is not crossed');
}

{
  // The way round for a vehicle keeps to its own ground, also where it takes cells beside a wall.
  const at = gap => {
      const W = makeWorld((x, y) => (x < 20 || x > 22 ? OPEN : y === 24 ? gap : WALL));
      W.tables = {
        moves: new Map([
          ['INFANTRY', TERRAIN.CLEAR | TERRAIN.INFANTRYONLY],
          ['TRACKED', TERRAIN.CLEAR]
        ]),
        weather: new Map()
      };
      const u = vehicle(W, 19, 25);
      u.path = [{ x: 26 * CELL, y: 25 * CELL }];
      return { W, u, found: W.blocked(u, u.path[0]) && u.path.length > 0 };
    },
    open = at(OPEN),
    feet = at(TERRAIN.INFANTRYONLY);
  assert(open.found, 'a one-cell opening its route would use is a way round');
  assert(
    open.u.path.every(p => open.W.isOpen(p.x, p.y, open.W.tightNeed(2))),
    'over open cells only'
  );
  assert(!feet.found, 'an opening for infantry only is no way round for a vehicle');
}

{
  // Seeded random blocks: every vehicle arrives or gives the move up, none goes round for ever.
  const livelocked = [];
  for (let seed = 1; seed <= 150; seed++) {
    let r = seed;
    const rand = n => (r = (r * 48271) % 2147483647) % n,
      walls = new Uint8Array(N * N);
    for (let i = 0; i < 40; i++) {
      const x0 = 10 + rand(26),
        y0 = rand(44),
        w = 1 + rand(4),
        h = 1 + rand(4);
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) walls[y * N + x] = 1;
    }
    const W = makeWorld((x, y) => (walls[y * N + x] ? WALL : OPEN)),
      u = vehicle(W, 5, 8 + rand(32), { heading: (rand(8) * Math.PI) / 4, turn: [0.6, 1.2, 2][rand(3)] });
    W.order(u.squad, 42 * CELL, (8 + rand(32)) * CELL);
    walk(W, u, 180);
    if (u.path.length) livelocked.push(seed);
  }
  assert.deepEqual(livelocked, [], 'vehicles still going round after 180 s, by seed');
}

{
  // A new order from the same spot starts the count of ways round afresh, and so does a stop.
  const W = makeWorld((x, y) => (x >= 20 && x <= 22 && y !== 24 && y !== 25 ? WALL : OPEN)),
    u = vehicle(W, 19, 14),
    to = { x: 30 * CELL, y: 14 * CELL },
    goRound = () => {
      u.path = [to];
      u.detourAt = 0;
      W.blocked(u, to);
    };
  for (let i = 0; i < 3; i++) goRound();
  assert.equal(u.detourFrom.n, 3, 'ways round from one spot are counted');
  W.order(u.squad, to.x, to.y);
  assert.equal(u.detourFrom, null, 'a new order drops the count');
  goRound();
  W.stop(u.squad);
  assert.equal(u.detourFrom, null, 'a stop drops the count');
}

console.log('ok vehicles go on past corners beside walls, and stop at closed ground');
