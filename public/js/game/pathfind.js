import { diag } from '../diag.js';
import { db } from '../gamedata.js';
import { PathCore, MOVING, STILL, FIELD, SCELL, loadPathWasm, searchBudget } from './pathcore.js';
import { continueAfterFight, continueFrom, poseAhead, regainSpeed } from './spaceflight.js';
import { unitHash } from './desyncreport.js';

const LAYER_BITS = { CORVETTE: 1, FRIGATE: 2, CAPITAL: 4, SUPERCAPITAL: 8 };
export const ASTEROID_LAYERS = new Set([2, 4, 8]);
export const ALL_LAYERS = 15;
export function layerMask(type, tag = 'Space_Layer', fallback = ALL_LAYERS) {
  let m = 0;
  for (const tok of type
    .str(tag)
    .toUpperCase()
    .split(/[|,\s]+/))
    m |= LAYER_BITS[tok] || 0;
  return m || fallback;
}

const SEARCH_MS = 6;
const STEP_MS = 4;
const STEP_SEARCHES = 6;
const MOVING_GOAL_REPLAN = 150;
const BATCH_DELAY = 20;
const BATCH_MAX = 8;
const RETRY = 2;
const MOST_LEAD = 30;
const LONGEST_WAIT = 1;
const LATE_MS = 3000;
// A ship can still have a flight ahead while turning on the spot.
function hasCourse(unit) {
  return unit.speed >= 2 || (unit.flightStop != null && unit.going && unit.route && unit.route.pts?.length !== 0);
}
// The battle thread has the page start its route threads (SWR_SPAWN_ROUTE). A worker started inside a worker does not
// start in the desktop app's WebView2, and it fails only later, with an error event rather than an exception, so the
// battle would plan every route inside its own step.
const newRouteThread = () => {
  if (typeof globalThis.SWR_SPAWN_ROUTE === 'function') {
    const channel = new MessageChannel();
    globalThis.SWR_SPAWN_ROUTE(channel.port2);
    channel.port1.terminate = () => channel.port1.close();
    return channel.port1;
  }
  if (typeof Worker !== 'undefined') return new Worker(new URL('./pathworker.js', import.meta.url), { type: 'module' });
  throw new Error('no route thread');
};
const routeThreads = () => Math.min(4, Math.max(2, Math.floor((globalThis.navigator?.hardwareConcurrency || 4) / 3)));

export class Pathfinder extends PathCore {
  constructor(world) {
    const c = db.constants,
      n = (k, d) => c.num(k, d);
    super(
      world,
      {
        idleSpeed: c.bool?.('ShouldUseSpaceIdleMovement') ? n('SpaceIdleMovementSpeed', 0) * 30 : 0,
        maxExp: n('SpacePathfindMaxExpansions', 3500),
        coef: n('CurrentPathCostCoefficientSpace', 0.66),
        minObs: n('MinObstacleCostSpace', 15),
        xy: n('XYExpansionDistanceSpace', 300),
        rots: n('MaxRotationsSpace', 24),
        tries: Math.max(1, n('SpacePathingTries', 6)),
        expGrow: n('SpacePathFailureMaxExpansionsCoefficient', 1.7),
        rotInc: n('SpacePathFailureRotationExpansionIncrement', 0.5),
        fwdInc: n('SpacePathFailureForwardExpansionIncrement', 0.5),
        occR: n('OccupationRadiusCoefficientSpace', 1.2),
        staticBonus: n('SpaceStaticObstacleAvoidanceBonusDistance', 0),
        waitCost: n('WaitOperatorCostCoefficient', 0.8),
        waitDist: n('WaitOperatorBaseFrameTime', 100) * n('WaitOperatorSpeedCoefficient', 0.2),
        slowK: n('WaitOperatorSpeedCoefficient', 0.2),
        cutK: n('SpacePathFailureDistanceCutoffCoefficient', 0.25),
        offMap: n('OffMapCostPenalty', 20),
        trackingInterval: Math.max(1, n('SpaceObjectTrackingInterval', 90)) / 30,
        horizon: Math.max(1, n('SpaceObjectTrackingInterval', 90)) / 30 * Math.max(1, n('SpaceObjectTrackingTreeCount', 45)),
        alignK: n('SpecialAlignedOperatorBonus', 0.6),
        matchFace: (n('MatchFacingDeltaSpace', 10) * Math.PI) / 180,
        pen180: n('FinalFacing180Penalty', 1.5)
      },
      Math.max(10, n('DestinationSearchRadiusIncrementSpace', 50))
    );
    this.tracksAt = -1;
    this.changedLayers = ALL_LAYERS;
    this.trackBy = new Map();
    this.version = 0;
    this.structs = -1;
    this.searchMs = SEARCH_MS;
    this.stepMs = STEP_MS;
    this.stepStates = 0;
    this.note = name => diag.note(name);
    this.worker = null;
    const noWasm = typeof location !== 'undefined' && /[?&]nowasm/.test(location.search);
    this.wasmReady = noWasm
      ? Promise.resolve(null)
      : loadPathWasm(new URL('./pathsearch.wasm', import.meta.url)).then(w => {
          this.wasm = w;
          return w;
        });
    this.asked = new Map();
    // Answers whose moment has not come yet, and how many frames ahead the next routes are planned (see ask).
    this.coming = new Map();
    this.lead = 2;
    this.rid = 0;
    if ((typeof Worker !== 'undefined' || typeof globalThis.SWR_SPAWN_ROUTE === 'function') && !(typeof location !== 'undefined' && /[?&]pathsync\b/.test(location.search))) {
      try {
        const wk = newRouteThread();
        wk.postMessage({ kind: 'init', K: this.K, ringStep: this.ringStep, noWasm: noWasm });
        wk.onmessage = e => {
          if (e.data.kind === 'wasm') this.workerWasm = e.data.ok;
          else this.answer(e.data);
        };
        wk.onerror = e => {
          console.warn('route thread', e.message || e);
          this.worker = null;
        };
        this.worker = wk;
      } catch (e) {
        this.worker = null;
      }
    }
  }

  async deterministic() {
    this.fixed = true;
    this.asked.clear();
    this.coming.clear();
    this.searchMs = Infinity;
    this.stepNo = 0;
    this.bid = 0;
    this.batch = [];
    this.due = new Map();
    this.arrived = new Map();
    this.sent = new Map();
    await this.wasmReady;
    if (!this.worker) {
      this.expBudget = searchBudget(this.K);
      return;
    }
    const noWasm = typeof location !== 'undefined' && /[?&]nowasm/.test(location.search),
      wasmOf = (wk, known) =>
        known !== undefined || noWasm
          ? Promise.resolve(noWasm ? false : known)
          : new Promise(r => {
              const was = wk.onmessage;
              wk.onmessage = e => {
                was?.(e);
                if (e.data.kind === 'wasm') r(!!e.data.ok);
              };
              setTimeout(() => r(undefined), 10000);
            });
    const extra = [];
    for (let i = 1; i < routeThreads(); i++) {
      try {
        const wk = newRouteThread();
        wk.postMessage({ kind: 'init', K: this.K, ringStep: this.ringStep, noWasm });
        extra.push(wk);
      } catch {
        break;
      }
    }
    const [own, ...others] = await Promise.all([wasmOf(this.worker, this.workerWasm), ...extra.map(wk => wasmOf(wk))]);
    if (own !== undefined) this.workerWasm = own;
    this.pool = [this.worker];
    extra.forEach((wk, i) => (others[i] === own ? this.pool.push(wk) : wk.terminate()));
    for (const wk of this.pool) {
      wk.onmessage = e => {
        if (e.data.kind === 'batch') {
          // a batch sent again after a lost answer may come back twice; the first answer counts
          if (!this.sent.delete(e.data.bid)) return;
          this.arrived.set(e.data.bid, e.data.answers);
          this.onArrive?.();
        }
      };
      wk.onerror = e => console.error('route thread', e.message || e);
      wk.postMessage({ kind: 'fixed' });
    }
  }

  stop() {
    for (const wk of new Set([this.worker, ...(this.pool || [])])) wk?.terminate();
  }

  ready() {
    if (!this.fixed || !this.worker) return true;
    const bid = this.due.get(this.stepNo + 1);
    if (bid === undefined || this.arrived.has(bid)) return true;
    this.watchLate(bid);
    return false;
  }

  // A step waits for its route batch. If the answer is lost (a route thread that died or dropped it), the same batch
  // goes to the next route thread after a few seconds. Answers depend only on the batch, so this cannot change the
  // battle or split lockstep peers; before, the battle stopped for good without a word.
  watchLate(bid) {
    if (this.lateTimer) return;
    this.lateTimer = setTimeout(() => {
      this.lateTimer = null;
      const s = this.sent.get(bid);
      if (!s || this.arrived.has(bid)) return;
      const pool = this.pool || [this.worker];
      s.thread = (s.thread + 1) % pool.length;
      s.tries++;
      console.warn('route planning: batch ' + bid + ' had no answer after ' + s.tries * LATE_MS + ' ms, sent again to route thread ' + s.thread);
      pool[s.thread].postMessage(s.msg);
      this.onArrive?.();
    }, LATE_MS);
  }

  flush() {
    if (!this.fixed || !this.worker || !this.batch.length) return;
    const bid = ++this.bid;
    this.due.set(this.stepNo + BATCH_DELAY, bid);
    const pool = this.pool || [this.worker],
      msg = { kind: 'batch', bid, world: this.snapshot(), finds: this.batch },
      thread = bid % pool.length;
    this.sent.set(bid, { msg, thread, tries: 0 });
    pool[thread].postMessage(msg);
    this.batch = [];
  }

  sendWorld() {
    const t = this.world.time;
    if (this.sentAt === t) return;
    this.sentAt = t;
    this.worker.postMessage(this.snapshot());
  }
  snapshot() {
    const w = this.world,
      t = w.time;
    return {
      kind: 'world',
      time: t,
      min: { x: w.min.x, y: w.min.y },
      max: { x: w.max.x, y: w.max.y },
      scell: SCELL,
      fields: w.fields.map(f => ({ x: f.x, y: f.y, r: f.r, asteroid: !!f.asteroid, ion: !!f.ion })),
      wrecks: w.wreckCircles,
      still: this.still.map(e => ({ id: e.o.id, x: e.x, y: e.y, dx: e.dx, dy: e.dy, ext: e.ext, layer: e.layer, structure: e.structure })),
      tracks: this.tracking().map(r => ({
        id: r.o.id,
        ext: r.ext,
        layer: r.layer,
        ts: r.ts,
        xs: r.xs,
        ys: r.ys,
        directions: r.directions,
        minx: r.minx,
        maxx: r.maxx,
        miny: r.miny,
        maxy: r.maxy,
        hx: r.hx,
        hy: r.hy
      }))
    };
  }

  // The answer comes some frames later. A ship under way keeps flying its present course until then, or straight on when it
  // has none (see waiting), so its new route is planned from the place where it takes over.
  ask(u, goal, face) {
    const t = this.world.time,
      a = this.asked.get(u.id);
    // Let a pending chase start. Replacing its request every time the target
    // moves would invalidate every reply before it could be played.
    if (a && a.order === u.order && (t - a.at < 2 || this.fixed)) return;
    if (this.fixed && this.batch.length >= BATCH_MAX) return;
    if (!this.fixed) this.sendWorld();
    const rid = ++this.rid,
      course = u.route?.order === u.order && !u.route.paused && u.route.flight,
      ahead = u.route || !(u.speed > 0) ? 0 : this.lead / 30,
      from = (course && poseAhead(course, t, this.lead, u)) || {
        x: u.x + Math.cos(u.heading) * u.speed * ahead,
        y: u.y + Math.sin(u.heading) * u.speed * ahead,
        heading: u.heading,
        speed: u.speed,
        time: t + ahead
      };
    this.asked.set(u.id, { rid, u, gx: goal.x, gy: goal.y, face, ver: this.version, order: u.order, at: t, from });
    (this.fixed ? m => this.batch.push(m) : m => this.worker.postMessage(m))({
      kind: 'find',
      rid,
      gx: goal.x,
      gy: goal.y,
      face,
      ship: {
        id: u.id,
        x: from.x,
        y: from.y,
        heading: from.heading,
        speed: from.speed,
        time: from.time,
        maxSpeed: u.cruise || u.maxSpeed,
        deceleration: u.deceleration,
        turnRate: u.turnRate,
        accel: u.accel,
        radius: u.radius,
        layer: u.layer,
        ext: this.ext(u),
        asteroidDamage: !!u.asteroidDamage && !((u.order?.through | 0) & 4),
        shielded: (u.maxShield || 0) > 0 && !((u.order?.through | 0) & 8)
      }
    });
  }

  answer(m) {
    const a = this.asked.get(m.id);
    if (!a || a.rid !== m.rid) return;
    this.asked.delete(m.id);
    const u = a.u;
    if (u.dead || a.order !== u.order) return;
    const t = this.world.time;
    this.lead = Math.min(MOST_LEAD, Math.max(this.lead - 1, Math.round((t - a.at) * 30) + 1));
    if (m.deferred) {
      if (u.route) u.route.check = u.route.again = t;
      return;
    }
    if ((m.time ?? a.at) > t + 1e-6) this.coming.set(u.id, { a, m, instead: u.route });
    else this.takeRoute(a, m);
  }

  // True while the ship keeps flying as it does until its next route begins. When that moment is there it gets the route.
  untilNext(u, t) {
    const next = this.coming.get(u.id);
    if (!next) return false;
    const wanted = next.a.order === u.order && next.instead === u.route,
      due = next.m.time <= t + 1e-6;
    if (wanted && !due) return true;
    this.coming.delete(u.id);
    if (wanted) this.takeRoute(next.a, next.m);
    return false;
  }

  // The ship has arrived or stopped: what it asked for is no longer wanted.
  forget(id) {
    this.asked.delete(id);
    this.coming.delete(id);
  }

  // A ship without a route whose answer is under way holds its course and speed for that moment.
  waiting(u) {
    const { order, at } = this.asked.get(u.id) || this.coming.get(u.id)?.a || {};
    return order === u.order && this.world.time - at < LONGEST_WAIT;
  }

  takeRoute(a, m) {
    const u = a.u,
      t = this.world.time;
    const failed = !!m.pts && !m.pts.length,
      planned = { ...a.from, time: m.time ?? a.at },
      late = m.pts && !failed ? continueFrom(m.pts, planned, u) : m.pts;
    if ((failed || (m.pts && !late)) && this.holdOld(u, t)) return;
    let pts = late || m.pts;
    if (pts?.length) pts = regainSpeed(pts, planned, u);
    u.route = {
      gx: a.gx,
      gy: a.gy,
      face: a.face,
      ver: a.ver,
      order: a.order,
      pts,
      i: 0,
      plannedAt: m.time ?? a.at,
      check: t + (failed ? RETRY : 1 + (u.id % 7) * 0.05),
      again: t + (failed ? RETRY : 0.5)
    };
  }

  sync() {
    if (this.fixed && this.worker) {
      const bid = this.due.get(++this.stepNo);
      if (bid !== undefined) {
        this.due.delete(this.stepNo);
        for (const m of this.arrived.get(bid) || []) {
          const L = (this.routeLog ||= []),
            p = m.pts;
          L.push([
            this.stepNo,
            m.id,
            p ? p.length : -1,
            p && p.length ? unitHash([p[p.length - 1].x, p[p.length - 1].y, p[0].x, p[0].y]) : 0
          ]);
          if (L.length > 400) L.splice(0, L.length - 300);
          this.answer(m);
        }
        this.arrived.delete(bid);
      }
    }
    const still = this.still,
      cells = this.cells;
    still.length = 0;
    for (const l of cells.values()) l.length = 0;
    let v = 0;
    for (const o of this.world.solid) {
      if (o.dead || o.hyper || (!o.isStructure && hasCourse(o))) continue;
      if (o.isStructure) v = (v * 31 + o.id + 1) | 0;
      const ext = this.ext(o),
        off = o.isStructure ? (o.pathOff ??= this.offsetOf(o)) : ext.offset,
        h = o.heading || 0,
        e = {
          o,
          x: off ? o.x + Math.cos(h) * off[0] - Math.sin(h) * off[1] : o.x,
          y: off ? o.y + Math.sin(h) * off[0] + Math.cos(h) * off[1] : o.y,
          dx: Math.cos(o.heading || 0),
          dy: Math.sin(o.heading || 0),
          ext,
          layer: ext.stationaryLayer || o.layer,
          structure: !!o.isStructure
        };
      still.push(e);
      const r = ext.r,
        x0 = Math.floor((e.x - r) / SCELL),
        x1 = Math.floor((e.x + r) / SCELL),
        y0 = Math.floor((e.y - r) / SCELL),
        y1 = Math.floor((e.y + r) / SCELL);
      for (let ix = x0; ix <= x1; ix++)
        for (let iy = y0; iy <= y1; iy++) {
          const k = ix * 65536 + iy;
          let l = cells.get(k);
          if (!l) cells.set(k, (l = []));
          l.push(e);
        }
    }
    if (v !== this.structs) {
      this.structs = v;
      this.version++;
    }
  }

  ext(unit) {
    if (unit.pathExt) return unit.pathExt;
    const footprint = super.ext(unit);
    if (!unit.isStructure && unit.type.str) footprint.stationaryLayer = layerMask(unit.type, 'Stationary_Space_Layer', 0);
    return footprint;
  }

  offsetOf(o) {
    const v = o.type
      .str('Space_Obstacle_Offset')
      .split(/[\s,]+/)
      .map(Number)
      .filter(Number.isFinite);
    return v.length >= 2 && (v[0] || v[1]) ? [v[0], v[1]] : null;
  }

  tracking() {
    const w = this.world;
    if (!this.changedLayers && this.tracksAt === w.time) return this.tracks;
    let rebuild = this.tracksAt < 0 || w.time < this.tracksAt ? ALL_LAYERS : this.changedLayers;
    this.tracksAt = w.time;
    const tracks = this.tracks,
      now = w.time,
      H = this.K.horizon;
    tracks.length = 0;
    // A changed course invalidates the tracking intervals on its layers.
    // Other layers keep their boundaries until the first interval expires.
    for (const [unit, track] of this.trackBy) {
      if (unit.dead || unit.hyper || !hasCourse(unit)) {
        this.trackBy.delete(unit);
        rebuild |= track.layer;
      }
    }
    this.changedLayers = 0;
    for (const o of w.solid) {
      if (o.isStructure || o.dead || o.hyper || !hasCourse(o)) continue;
      const previous = this.trackBy.get(o);
      if (previous && !(rebuild & o.layer) && previous.flight && previous.flight === o.route?.flight &&
          now - previous.ts[0] < this.K.trackingInterval) {
        tracks.push(previous);
        continue;
      }
      const ts = [now],
        xs = [o.x],
        ys = [o.y],
        r = o.route,
        v = Math.max(o.speed, (o.maxSpeed || 40) * 0.5);
      const predicting = w.predictShip && !o.direct && !o.pilot && o.accel > 0;
      const flight = predicting && o.flightStop != null ? r?.flight : null;
      const directions = flight ? [] : null;
      if (predicting) {
        w.predictShip(o, this.K.trackingInterval, H, ts, xs, ys, directions);
      } else if (r && r.pts)
        for (let i = r.i; i < r.pts.length; i++) {
          const p = r.pts[i],
            t = Math.max(
              ts[ts.length - 1] + 0.01,
              p.t ?? ts[ts.length - 1] + Math.hypot(p.x - xs[xs.length - 1], p.y - ys[ys.length - 1]) / v
            );
          ts.push(t);
          xs.push(p.x);
          ys.push(p.y);
        }
      else {
        const ord = o.order,
          to = r
            ? { x: r.gx, y: r.gy }
            : ord && ord.x !== undefined
              ? ord
              : { x: o.x + Math.cos(o.heading) * v * H, y: o.y + Math.sin(o.heading) * v * H };
        ts.push(now + Math.hypot(to.x - o.x, to.y - o.y) / v);
        xs.push(to.x);
        ys.push(to.y);
      }
      const ext = this.ext(o);
      let minx = Infinity,
        miny = Infinity,
        maxx = -Infinity,
        maxy = -Infinity;
      for (let i = 0; i < xs.length; i++) {
        minx = Math.min(minx, xs[i]);
        maxx = Math.max(maxx, xs[i]);
        miny = Math.min(miny, ys[i]);
        maxy = Math.max(maxy, ys[i]);
      }
      const padding = ext.r + (ext.offsetRadius || 0);
      const k = {
        o,
        ext,
        layer: o.layer,
        ts,
        xs,
        ys,
        flight,
        directions,
        minx: minx - padding,
        maxx: maxx + padding,
        miny: miny - padding,
        maxy: maxy + padding,
        hx: Math.cos(o.heading),
        hy: Math.sin(o.heading)
      };
      tracks.push(k);
      this.trackBy.set(o, k);
    }
    return tracks;
  }

  trackOf(o) {
    this.tracking();
    return this.trackBy.get(o) || null;
  }

  next(u, goal, park = false, face = undefined, chaseDistance = 0) {
    const t = this.world.time;
    let r = u.route;
    if (park && (t >= (u.slotCheck || 0) || t < (u.slotCheck || 0) - 2 || u.slotX !== goal.x || u.slotY !== goal.y)) {
      u.slotCheck = t + 1 + (u.id % 7) * 0.05;
      u.slotX = goal.x;
      u.slotY = goal.y;
      // Recheck stopped ships here. New plans already consider moving ships
      // when choosing the destination, so keep that choice between plans.
      const end = this.slot(u, goal.x, goal.y, false);
      if (end) end.via = false;
      u.slotAt = end;
    }
    const end = park ? u.slotAt : null;
    if (end) {
      return this.next(u, end, false, face, chaseDistance);
    }
    if (this.untilNext(u, t)) return u.route;
    r = u.route;
    if (r && r.order !== u.order && (r.gx !== goal.x || r.gy !== goal.y || r.face !== face)) r = u.route = null;
    if (r?.paused) {
      if (r.order !== u.order || !r.pts?.length || !this.resume(u, r, t) || !this.stillGood(u, r, goal)) r = u.route = null;
    }
    const replanDistance = Math.max(MOVING_GOAL_REPLAN, chaseDistance),
      moved = r && ((r.gx - goal.x) ** 2 + (r.gy - goal.y) ** 2 > replanDistance * replanDistance || r.face !== face);
    if (!r || r.ver !== this.version || (moved && t >= r.again) || t >= r.check) {
      const keep = r && r.ver === this.version && !moved && !(r.pts && !r.pts.length) && this.stillGood(u, r, goal);
      if (this.stepAt !== t) {
        this.stepAt = t;
        this.spent = 0;
        this.stepStates = 0;
      }
      if (!keep && this.worker) {
        this.ask(u, goal, face);
        if (r) {
          r.check = t + 0.05;
          r.again = t + 0.05;
        } else return null;
      } else if (!keep && (this.fixed ? this.spent >= STEP_SEARCHES || this.stepStates >= this.expBudget : this.spent >= this.stepMs)) {
        if (r) r.check = t + 0.05;
        else return null;
      } else {
        let held = false;
        if (!keep) {
          const t0 = this.fixed ? 0 : performance.now(),
            pts = this.find(u, goal.x, goal.y, face);
          this.spent += this.fixed ? 1 : performance.now() - t0;
          this.stepStates += this.statesUsed;
          held = !!pts && !pts.length && this.holdOld(u, t);
          if (held) r = u.route;
          else
            r = u.route = {
              gx: goal.x,
              gy: goal.y,
              face,
              ver: this.version,
              order: u.order,
              pts,
              i: 0,
              plannedAt: t
            };
        }
        if (!held) {
          const failed = r.pts && !r.pts.length;
          r.check = t + (failed ? RETRY : 1 + (u.id % 7) * 0.05);
          r.again = t + (failed ? RETRY : 0.5);
        }
      }
    }
    return r;
  }

  // The ship leaves its course for a fight, and takes it up again from where it is by then.
  pause(unit, route, dt) {
    if (route.paused) return;
    route.paused = true;
    const { x, y, heading, speed } = unit;
    route.held = { x, y, heading, speed, time: route.plannedAt + (route.flight ? this.world.time - dt - route.flight.start / 30 : 0) };
  }

  resume(unit, route, now) {
    const rest = route.pts.slice(route.i);
    const points = route.held && continueAfterFight(rest, route.held, unit, now);
    if (!points?.length || !this.clearUntilBack(unit, route, rest, points)) return false;
    points[0].turnStep = route.pts[0].turnStep;
    Object.assign(route, { pts: points, i: 0, plannedAt: now, flight: null, paused: false });
    return true;
  }

  // Whether the way back to the course stays on the map and out of the fields the ship avoids.
  clearUntilBack(unit, route, rest, points) {
    const { min, max } = this.world;
    this.fieldsAvoidedOn(unit, route.gx, route.gy);
    let from = unit;
    for (const point of points) {
      if (point.x < min.x || point.y < min.y || point.x > max.x || point.y > max.y) return false;
      if (this.sweep(unit, this.ext(unit), from.x, from.y, point.x, point.y, 0, 0, true) & FIELD) return false;
      if (rest.some(({ x, y }) => x === point.x && y === point.y)) break;
      from = point;
    }
    return true;
  }

  finishPartial(route) {
    route.pts = [];
    route.flight = null;
    route.check = route.again = this.world.time + RETRY;
  }

  holdOld(u, t) {
    const r = u.route;
    if (!r || !r.pts || !r.pts.length || !u.order || !(r.order === u.order || u.order.group > 1)) return false;
    r.ver = this.version;
    r.check = r.again = t + RETRY;
    return true;
  }

  stillGood(u, r, goal) {
    const q = this.ext(u),
      v = Math.max(1, u.cruise || u.maxSpeed || 40);
    this.fieldsAvoidedOn(u, goal.x, goal.y);
    const here = this.sweep(u, q, u.x, u.y, u.x, u.y, 0, 0, true) & ~MOVING;
    if (!r.pts) return here || !(this.sweep(u, q, u.x, u.y, goal.x, goal.y, 0, Math.hypot(goal.x - u.x, goal.y - u.y) / v, true) & ~MOVING);
    let ax = u.x,
      ay = u.y,
      t0 = 0;
    for (let i = r.i; i < r.pts.length; i++) {
      const p = r.pts[i],
        dt = Math.hypot(p.x - ax, p.y - ay) / Math.max(1, p.speed || v);
      if (this.sweep(u, q, ax, ay, p.x, p.y, t0, t0 + dt, true) & STILL && !(i === r.i && here & STILL)) return false;
      ax = p.x;
      ay = p.y;
      t0 += dt;
    }
    return true;
  }
}
