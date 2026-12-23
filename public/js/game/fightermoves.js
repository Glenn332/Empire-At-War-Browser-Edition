// Collects the fighters that asked to move this step, packs them and the obstacles they steer around, moves
// them all (on the job threads when the battle has them) and writes the results back. The packing and the
// kernel are the same with and without job threads, so a battle plays out the same either way.
import { sfCraftFlight, sfTurnAtSpeed, SF_ACCEL } from './sfdefs.js';
import { F, O, PROBE_CELL, MoveScene, moveFighter, flyRow } from './fighterflight.js';
import { MOVE_CAP, MOVE_HEAD, readMoveHead, sharedMoveScene } from './scanjobs.js';

// An AI craft's share of its turn and pitch rates `since` s after it comes out of hyperspace: a little at once, all of it
// by ARRIVE_EASE s, rising smoothly.
const ARRIVE_EASE = 1.6,
  ARRIVE_FIRST = 0.12;
const arriveEase = since => {
  if (!(since < ARRIVE_EASE)) return 1;
  const t = Math.max(0, since) / ARRIVE_EASE;
  return ARRIVE_FIRST + (1 - ARRIVE_FIRST) * t * t * (3 - 2 * t);
};

// A page's Starfighter copy packs only the probe cells its moving fighters are in: a fighter's probe reads the one cell
// under it (fighterflight.js probe), so the moves come out the same. ?noobstaclecut packs every cell; ?obstaclecheck
// packs the few and counts the fighters whose cell differs from the whole grid's (obstacleCheck).
const QS = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const NEAR_CELLS = !QS?.has('noobstaclecut'),
  NEAR_CHECK = !!QS?.has('obstaclecheck');
export const obstacleCheck = { fighters: 0, diffs: 0 };

const grown = (array, Type, size) => (array && array.length >= size ? array : new Type(Math.max(size, array ? array.length * 2 : 1024)));

export class FighterMoves {
  constructor(world) {
    this.world = world;
    this.fighters = [];
    this.requests = [];
    this.local = { head: new Float64Array(8), fighters: null, obstacles: null, keys: null, starts: null, items: null };
    this.obstacleRows = new Map();
    this.sortedKeys = null; // (a Float64Array, sorted as numbers without a compare function)
  }

  // Called from a fighter's step once it knows where it wants to go.
  request(unit, goalX, goalY, goalZ, goalZDefault, want, wantIfHit, turnFactor, loopAllowed, leader) {
    const r = (unit.fstate.move ||= { goalX: 0, goalY: 0, goalZ: 0, goalZDefault: 0, want: 0, wantIfHit: 0, turnFactor: 1, loopAllowed: 1, leader: 0 });
    r.goalX = goalX;
    r.goalY = goalY;
    r.goalZ = goalZ;
    r.goalZDefault = goalZDefault;
    r.want = want;
    r.wantIfHit = wantIfHit;
    r.turnFactor = turnFactor;
    r.loopAllowed = loopAllowed ? 1 : 0;
    r.leader = leader ? 1 : 0;
    this.fighters.push(unit);
  }

  // Flies one fighter toward a point for one step with no obstacle check, as the step's flight does.
  flyOne(unit, x, y, z, want, dt, turnFactor = 1, loopAllowed = true) {
    const store = this.localStore(1),
      w = this.world;
    this.request(unit, x, y, z, z, want, NaN, turnFactor, loopAllowed, false);
    this.fighters.pop();
    this.packFighters(store, [unit]);
    const scene = new MoveScene(store.fighters, store.obstacles, store.keys, store.starts, store.items, () => null);
    scene.minX = w.min.x;
    scene.minY = w.min.y;
    scene.maxX = w.max.x;
    scene.maxY = w.max.y;
    scene.dt = dt;
    flyRow(scene, 0, x, y, z, want);
    this.unpack(store, [unit]);
  }

  // Moves every fighter that asked this step and returns them, in the order they asked.
  run(dt) {
    const list = this.fighters;
    this.fighters = [];
    let count = 0;
    for (const u of list) if (!u.dead && !u.suspended) list[count++] = u;
    list.length = count;
    if (!count) return list;
    const w = this.world,
      ahead = w.ahead,
      shared = ahead && ahead.moveShared();
    const fits = shared && count <= MOVE_CAP.FIGHTERS && w.obstacles.length <= MOVE_CAP.OBSTACLES;
    const store = fits ? shared : this.localStore(count);
    if (!this.packObstacles(store, fits, list)) return this.runLocal(list, dt);
    this.packFighters(store, list);
    const h = store.head;
    h[MOVE_HEAD.MIN_X] = w.min.x;
    h[MOVE_HEAD.MIN_Y] = w.min.y;
    h[MOVE_HEAD.MAX_X] = w.max.x;
    h[MOVE_HEAD.MAX_Y] = w.max.y;
    h[MOVE_HEAD.DT] = dt;
    const meshes = ahead ? ahead.meshList : [];
    const scene = fits ? sharedMoveScene(store, meshes) : new MoveScene(store.fighters, store.obstacles, store.keys, store.starts, store.items, ref => meshes[ref] || null);
    if (fits) ahead.runMoves(count, scene);
    else {
      readMoveHead(scene, store);
      for (let i = 0; i < count; i++) moveFighter(scene, i);
    }
    this.unpack(store, list);
    return list;
  }

  runLocal(list, dt) {
    const store = this.localStore(list.length);
    this.packObstacles(store, false, list);
    this.packFighters(store, list);
    const w = this.world,
      h = store.head,
      meshes = w.ahead ? w.ahead.meshList : [];
    h[MOVE_HEAD.MIN_X] = w.min.x;
    h[MOVE_HEAD.MIN_Y] = w.min.y;
    h[MOVE_HEAD.MAX_X] = w.max.x;
    h[MOVE_HEAD.MAX_Y] = w.max.y;
    h[MOVE_HEAD.DT] = dt;
    const scene = new MoveScene(store.fighters, store.obstacles, store.keys, store.starts, store.items, ref => meshes[ref] || null);
    readMoveHead(scene, store);
    for (let i = 0; i < list.length; i++) moveFighter(scene, i);
    this.unpack(store, list);
    return list;
  }

  localStore(count) {
    const L = this.local,
      w = this.world;
    L.fighters = grown(L.fighters, Float64Array, count * F.STRIDE);
    L.obstacles = grown(L.obstacles, Float64Array, Math.max(1, w.obstacles.length) * O.STRIDE);
    return L;
  }

  // The battle's probe grid, cell by cell in ascending key order, with each obstacle's pose now (on a page's copy, only
  // the cells under `movers`). False when it does not fit the shared columns.
  packObstacles(store, shared, movers) {
    const w = this.world,
      grid = w.obstacleGrid,
      rows = this.obstacleRows,
      ahead = w.ahead;
    rows.clear();
    const near = NEAR_CELLS && w.netCopy && movers && grid;
    const all = (this.sortedKeys = grown(this.sortedKeys, Float64Array, near ? movers.length : grid ? grid.size : 0));
    let n = 0,
      items = 0;
    if (near)
      for (const u of movers) {
        const key = Math.floor(u.x / PROBE_CELL) * 65536 + Math.floor(u.y / PROBE_CELL),
          list = grid.get(key);
        if (!list || !list.length) continue;
        let had = false;
        for (let i = 0; i < n && !had; i++) had = all[i] === key;
        if (had) continue;
        all[n++] = key;
        items += list.length;
      }
    else if (grid)
      for (const [key, list] of grid)
        if (list.length) {
          all[n++] = key;
          items += list.length;
        }
    const keys = all.subarray(0, n).sort();
    if (near && NEAR_CHECK) this.checkCells(keys, movers, grid);
    if (shared && (keys.length > MOVE_CAP.CELLS || items > MOVE_CAP.ITEMS)) return false;
    if (!shared) {
      store.keys = grown(store.keys, Float64Array, keys.length);
      store.starts = grown(store.starts, Int32Array, keys.length + 1);
      store.items = grown(store.items, Int32Array, items);
    }
    const ob = store.obstacles;
    let at = 0;
    for (let c = 0; c < keys.length; c++) {
      store.keys[c] = keys[c];
      store.starts[c] = at;
      for (const o of grid.get(keys[c])) {
        let row = rows.get(o);
        if (row === undefined) {
          row = rows.size;
          rows.set(o, row);
          const r = row * O.STRIDE,
            cull = o.cull,
            box = o.lookBox;
          ob[r + O.ID] = o.id;
          ob[r + O.X] = o.x;
          ob[r + O.Y] = o.y;
          ob[r + O.Z] = o.z;
          ob[r + O.HEADING] = o.heading || 0;
          ob[r + O.PITCH] = o.pitch || 0;
          ob[r + O.ROLL] = o.roll || 0;
          ob[r + O.SCALE] = o.scale || 1;
          ob[r + O.HAS_CULL] = cull ? 1 : 0;
          if (cull) for (let i = 0; i < 6; i++) ob[r + O.CULL + i] = cull[i];
          ob[r + O.HAS_BOX] = box ? 1 : 0;
          if (box) for (let i = 0; i < 6; i++) ob[r + O.BOX + i] = box[i];
          ob[r + O.MESH] = !box && o.coll && ahead ? ahead.meshRef(o.coll) : -1;
        }
        store.items[at++] = row;
      }
    }
    store.starts[keys.length] = at;
    store.head[MOVE_HEAD.CELLS] = keys.length;
    return true;
  }

  // (?obstaclecheck) each mover's cell in the few packed, against the whole grid
  checkCells(keys, movers, grid) {
    for (const u of movers) {
      const key = Math.floor(u.x / PROBE_CELL) * 65536 + Math.floor(u.y / PROBE_CELL),
        whole = grid.get(key)?.length ? grid.get(key) : null,
        packed = keys.includes(key) ? grid.get(key) : null;
      obstacleCheck.fighters++;
      if (whole !== packed) obstacleCheck.diffs++;
    }
  }

  packFighters(store, list) {
    const fi = store.fighters,
      w = this.world;
    for (let i = 0; i < list.length; i++) {
      const u = list[i],
        st = u.fstate,
        r = st.move,
        row = i * F.STRIDE,
        fly = w.flight(u);
      fi[row + F.ID] = u.id;
      fi[row + F.X] = u.x;
      fi[row + F.Y] = u.y;
      fi[row + F.Z] = u.z;
      fi[row + F.HEADING] = u.heading;
      fi[row + F.PITCH] = u.pitch === undefined ? NaN : u.pitch;
      fi[row + F.ROLL] = u.roll === undefined ? NaN : u.roll;
      fi[row + F.SPEED] = u.speed;
      // In a Starfighter mode an AI craft turns, gains and sheds speed as a player's of its class does (and turns as
      // well as a player's at the speed it flies: sfTurnAtSpeed).
      const sf = w.starfighterMode && u.isFighter && !w.isPossessed(u) ? sfCraftFlight(u.type) : null,
        range = sf ? u.maxSpeed * sf.pace * (1 - sf.floor) : 0,
        // (just out of hyperspace, it flies on straight and its turning builds up over ARRIVE_EASE s, never snapping round)
        ease = sf && u.hyperEnd !== undefined ? arriveEase(w.time - u.hyperEnd) : 1;
      // (and, dealing with a human pilot, at its difficulty's humanTurn share, climbing and diving too, and gaining speed
      // at its humanAccel share: sfdifficulty.js)
      fi[row + F.TURN_RATE] = sf ? sf.yawRate * sfTurnAtSpeed((u.speed || 0) / Math.max(1, u.maxSpeed * sf.pace), sf.floor) * (u.fstate?.fotg?.turnScale ?? 1) * u.mods.turn * ease : u.turnRate;
      fi[row + F.ACCEL] = u.accel === undefined ? NaN : u.accel;
      fi[row + F.LIFT] = fly.lift * (w.liftScale || 1) * ease * (sf ? u.fstate?.fotg?.turnScale ?? 1 : 1);
      fi[row + F.ROLL_RATE] = fly.roll * (w.rollScale || 1);
      // (a boost picks up speed faster, as a player's does in sfflight.js)
      fi[row + F.THRUST] = sf ? range * sf.up * SF_ACCEL * (u.fstate?.boostBlend > 0.05 ? 1.75 : 1) * (u.fstate?.fotg?.accelScale ?? 1) : fly.thrust;
      fi[row + F.DECEL] = sf ? range * sf.down : NaN;
      fi[row + F.FLIGHT] = w.starfighterMode || w.fotgAI ? 1 : 0;
      fi[row + F.BANK] = fly.bank;
      fi[row + F.GOAL_X] = r.goalX;
      fi[row + F.GOAL_Y] = r.goalY;
      fi[row + F.GOAL_Z] = r.goalZ;
      fi[row + F.GOAL_Z_DEFAULT] = r.goalZDefault;
      fi[row + F.WANT] = r.want;
      fi[row + F.WANT_IF_HIT] = r.wantIfHit;
      fi[row + F.TURN_FACTOR] = r.turnFactor;
      fi[row + F.LOOP_ALLOWED] = w.noLoops ? 0 : r.loopAllowed;
      fi[row + F.LEADER] = r.leader;
      fi[row + F.LOOP] = st.loop === undefined ? NaN : st.loop;
      fi[row + F.AVOID] = st.avoid === undefined ? NaN : st.avoid;
      fi[row + F.FLIPPED] = 0;
      fi[row + F.SPIN] = w.fighterSpin ? st.spin || w.fighterSpin : 0;
      fi[row + F.YAW_RATE] = st.yawRate || 0;
    }
  }

  unpack(store, list) {
    const fi = store.fighters;
    for (let i = 0; i < list.length; i++) {
      const u = list[i],
        st = u.fstate,
        row = i * F.STRIDE,
        pitch = fi[row + F.PITCH],
        loop = fi[row + F.LOOP],
        avoid = fi[row + F.AVOID];
      u.x = fi[row + F.X];
      u.y = fi[row + F.Y];
      u.z = fi[row + F.Z];
      u.heading = fi[row + F.HEADING];
      u.pitch = pitch === pitch ? pitch : undefined;
      u.roll = fi[row + F.ROLL];
      u.speed = fi[row + F.SPEED];
      st.loop = loop === loop ? loop : undefined;
      st.avoid = avoid === avoid ? avoid : undefined;
      if (fi[row + F.FLIPPED]) u.flip = true;
      st.yawRate = fi[row + F.YAW_RATE];
      u.syncObj();
    }
  }
}
