import { wrecksInTheWay } from './wreckroute.js';

const MOVING = 1,
  STILL = 2,
  FIELD = 4;
const SCELL = 512;
const FRAME = 1 / 30;
const TCELL = 800;
const TAU = Math.PI * 2;
const len = (x, y) => Math.sqrt(x * x + y * y);
const wrap = a => {
  a %= TAU;
  return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a;
};

const _fieldExtent = { ax: 0, sd: 0 };
const reachToward = (e, dx, dy, ux, uy) => {
  const c = ux * dx + uy * dy,
    c2 = c * c;
  return c2 * e.ax + (1 - c2) * e.sd;
};

function touch(q, qdx, qdy, ax, ay, bx, by, e, edx, edy, ex0, ey0, ex1, ey1, enter = 0, leave = 1) {
  const px = ax - ex0,
    py = ay - ey0,
    qx = bx - ex1,
    qy = by - ey1;
  const d0 = len(px, py) || 1,
    d1 = len(qx, qy) || 1;
  const R0 = reachToward(e, edx, edy, px / d0, py / d0) + reachToward(q, qdx, qdy, px / d0, py / d0);
  const R1 = reachToward(e, edx, edy, qx / d1, qy / d1) + reachToward(q, qdx, qdy, qx / d1, qy / d1);
  // The full interval determines directional reach. Only the relative
  // motion is clipped to the time spent on this part of the route.
  const startX = px - (ex1 - ex0) * enter, startY = py - (ey1 - ey0) * enter;
  const velocityX = bx - ax - (ex1 - ex0) * (leave - enter);
  const velocityY = by - ay - (ey1 - ey0) * (leave - enter);
  const change = R1 - R0;
  const c = startX * startX + startY * startY - R0 * R0;
  if (c < 0) return true;
  const a = velocityX * velocityX + velocityY * velocityY - change * change;
  const b = 2 * (startX * velocityX + startY * velocityY - R0 * change);
  const end = a + b + c;
  if (a === 0) return c <= 0 || end <= 0;
  if (end < 0) return true;
  if (a < 0) return false;
  // A single tangency has no interval inside the footprint.
  return b * b > 4 * a * c && (c === 0 || end === 0 || (b < 0 && -b < 2 * a));
}

export function arrivalTangent(px, py, h, gx, gy, face, rs, left, out) {
  if (px === gx && py === gy) {
    out[0] = px;
    out[1] = py;
    out[2] = Math.abs(wrap(h - face));
    return out;
  }
  const fc = Math.cos(face),
    fs = Math.sin(face),
    cx = left ? gx - fs * rs : gx + fs * rs,
    cy = left ? gy + fc * rs : gy - fc * rs;
  const d = len(px - cx, py - cy),
    m = rs > d ? rs : d,
    tl = Math.sqrt(m * m - rs * rs);
  let beta = Math.acos(m > 0 ? Math.min(1, tl / m) : 1);
  if (left) beta = -beta;
  let ux = cx - px,
    uy = cy - py;
  const l = len(ux, uy) || 1;
  ux /= l;
  uy /= l;
  const cb = Math.cos(beta),
    sb = Math.sin(beta),
    qx = px + (ux * cb - uy * sb) * tl,
    qy = py + (ux * sb + uy * cb) * tl;
  let ax = qx - cx,
    ay = qy - cy,
    bx = gx - cx,
    by = gy - cy;
  const la = len(ax, ay) || 1,
    lb = len(bx, by) || 1;
  ax /= la;
  ay /= la;
  bx /= lb;
  by /= lb;
  let ang = Math.acos(Math.max(-1, Math.min(1, bx * ax + by * ay)));
  if ((left ? -1 : 1) * (by * ax - bx * ay) > 0) ang = TAU - ang;
  out[0] = qx;
  out[1] = qy;
  out[2] = ang;
  return out;
}

// The speed at which a ship can turn onto a place that is near and stop there: its full speed, or less when the place lies
// inside its turning circles, or when there is no room to stop, for a facing with three turning radii more.
export function fittedSpeed(unit, goalX, goalY, faced, fullSpeed) {
  const turnRate = Math.max(0.05, unit.turnRate || 0.5), acceleration = Math.max(1, unit.accel || 20);
  const distance = len(goalX - unit.x, goalY - unit.y), circles = faced ? 3 : 1;
  const cos = Math.cos(unit.heading), sin = Math.sin(unit.heading);
  let speed = fullSpeed;
  for (;;) {
    const current = speed, radius = current / turnRate;
    if (!faced) {
      // Where it is when it has that speed.
      const gaining = unit.speed < current ? (current * current - unit.speed * unit.speed) / (2 * acceleration) : 0;
      const x = goalX - unit.x - cos * gaining, y = goalY - unit.y - sin * gaining, left = len(x, y);
      const inside = len(x + sin * radius, y - cos * radius) < radius || len(x - sin * radius, y + cos * radius) < radius;
      if (inside || (cos * x + sin * y < -0.001 && left < 2 * radius)) speed = Math.min(current, current * Math.max(0.1, (0.9 * left) / (2 * radius)));
    }
    let stopping = current;
    while (stopping >= current * 0.1 && distance < (stopping * stopping) / acceleration + (circles * stopping) / turnRate) stopping *= 0.9;
    speed = Math.max(fullSpeed * 0.1, Math.min(speed, stopping));
    if (current - speed <= 0.03) return Math.max(1, speed);
  }
}

export function speedTime(s0, vt, dist, acc, dec) {
  if (s0 === vt) return dist / Math.max(1e-6, s0);
  const A = vt < s0 ? dec : acc,
    reach = Math.abs(s0 * s0 - vt * vt) / (2 * A);
  if (dist > reach) return Math.abs(vt - s0) / A + (dist - reach) / Math.max(vt, s0);
  return Math.sqrt(2 * A * dist) / A;
}

export function routeOf(NX, NY, NS, NT, NH, NOP, NP, end, now, F, turnStep) {
  const out = [];
  for (let n = end; n > 0; n = NP[n]) {
    out.push({ x: NX[n], y: NY[n], speed: NS[n], t: now + NT[n], h: NH[n], turn: NOP[n] === 8 || NOP[n] === 9 });
    if (NOP[n] === 17 && F) {
      const q = NP[n],
        left = NOP[q] === 15,
        fc = Math.cos(F.face),
        fs = Math.sin(F.face),
        cx = left ? F.gx - fs * F.rs : F.gx + fs * F.rs,
        cy = left ? F.gy + fc * F.rs : F.gy - fc * F.rs,
        a0 = Math.atan2(NY[q] - cy, NX[q] - cx),
        T = arrivalTangent(NX[q], NY[q], NH[q], F.gx, F.gy, F.face, F.rs, left, [0, 0, 0]),
        sweep = T[2] * (left ? 1 : -1),
        k = Math.ceil(Math.abs(sweep) / turnStep) - 2;
      for (let i = k; i >= 1; i--) {
        const f = (i * turnStep) / Math.abs(sweep);
        if (f >= 1) continue;
        const a = a0 + sweep * f;
        out.push({
          x: cx + Math.cos(a) * F.rs,
          y: cy + Math.sin(a) * F.rs,
          speed: NS[n],
          t: now + NT[q] + (NT[n] - NT[q]) * f,
          h: a + (left ? Math.PI / 2 : -Math.PI / 2),
          turn: false,
          arc: true
        });
      }
    }
  }
  if (out.length) out[out.length - 1].turnStep = turnStep;
  return out.reverse();
}

export { MOVING, STILL, FIELD, SCELL, touch };

const SOFT_HAZARD_TRY = 4;
const LOOSE_START = 600;
const DETOUR_CELLS = 128;
const DETOUR_MIN_CELL = 100;
const DETOUR_PADDED = 1;
const DETOUR_HARD = 2;
const DETOUR_PADDED_COST = 4;

const nextTryStates = (K, tryNumber, states) => (tryNumber >= 1 ? Math.floor(states * K.expGrow) : states);

export function searchBudget(K) {
  let states = 0,
    tryStates = K.maxExp;
  for (let k = 0; k < K.tries; k++) {
    states += tryStates + 1;
    tryStates = nextTryStates(K, k, tryStates);
  }
  return states;
}

export async function loadPathWasm(url) {
  try {
    const env = { now: () => performance.now(), cos: Math.cos, sin: Math.sin, atan2: Math.atan2, acos: Math.acos };
    let r;
    try {
      r = await WebAssembly.instantiateStreaming(fetch(url), { env });
    } catch {
      r = await WebAssembly.instantiate(await (await fetch(url)).arrayBuffer(), { env });
    }
    return { ex: r.instance.exports, mem: r.instance.exports.memory };
  } catch (e) {
    return null;
  }
}
const WASM_BASE = 1 << 20;
const STILL_CELLS = 48;
const STILL_CELL_MIN = 400;

export class PathCore {
  constructor(world, K, ringStep) {
    this.world = world;
    this.K = K;
    this.trackingInterval = K.trackingInterval || 3;
    this.shipCost = K.minObs / Math.max(0.01, K.coef);
    this.ringStep = ringStep;
    this.still = [];
    this.cells = new Map();
    this.tracks = [];
    this.searchMs = Infinity;
    this.expBudget = Infinity;
    this.statesUsed = 0;
    this.detourStates = 0;
    this.detourSearchBuffers = null;
    this.avoidedFields = null;
    this.avoidedFor = null;
    this.irun = 0;
  }

  ext(o) {
    if (o.pathExt) return o.pathExt;
    const t = o.type,
      s = o.scale || t.num('Scale_Factor', 1) || 1,
      cx = t.num('Custom_Hard_XExtent', 0),
      cy = t.num('Custom_Hard_YExtent', 0);
    const b = o.model && o.model.box;
    if (o.isStructure) {
      const soft = t.num('Custom_Soft_Footprint_Radius', 0),
        obs = t.num('Space_Obstacle_Radius', 0),
        R = Math.max(
          4,
          (soft > 0
            ? soft
            : obs > 0
              ? obs
              : b
                ? Math.max(Math.abs(b.max.x), Math.abs(b.min.x), Math.abs(b.max.y), Math.abs(b.min.y))
                : o.radius || 40) * s
        );
      return (o.pathExt = { ax: R, sd: R, r: R });
    }
    const E = o.extBox || (b ? [(b.max.x - b.min.x) * 0.5, (b.max.y - b.min.y) * 0.5] : null);
    const long = cx > 0 ? cx * s : E ? E[0] * s : 0;
    const wide = cy > 0 ? cy * s : E ? E[1] * s : 0;
    const footprint = t.num('Custom_Soft_Footprint_Radius', 0);
    const obstacle = t.num('Space_Obstacle_Radius', 0);
    const softRadius = footprint > 0 ? footprint * s : obstacle > 0 ? obstacle * s : E ? Math.max(E[0], E[1]) * s : o.radius;
    const forward = t.num('Custom_Hard_XExtent_Offset', 0) * s;
    const lateral = t.num('Custom_Hard_YExtent_Offset', 0) * s;
    const offset = forward || lateral ? [forward, lateral] : null;
    return (o.pathExt = {
      ax: long, sd: wide, r: Math.max(long, wide), radius: Math.hypot(long, wide), softRadius,
      offset, offsetRadius: offset ? Math.hypot(forward, lateral) : 0, stationaryLayer: 0
    });
  }

  sees(u, o) {
    const layer = o.pathExt?.stationaryLayer || o.layer;
    return o !== u && (o.isStructure || (layer & u.layer) === u.layer);
  }

  tracking() {
    return this.tracks;
  }

  trackingAge(track) {
    return Math.max(0, this.world.time - track.ts[0]) % this.trackingInterval;
  }

  index(cand, H) {
    // Keep interval boundaries fixed between tracking updates. Every track in
    // a snapshot starts on the same frame, including on the route workers.
    this.intervalAge = cand.length ? this.trackingAge(cand[0]) : 0;
    const w = this.world,
      now = w.time - this.intervalAge,
      n = cand.length,
      S = Math.max(1, Math.ceil(Math.min(this.K.horizon, H + this.intervalAge) / this.trackingInterval)) + 1;
    const X = (this.ix = this.ix && this.ix.length >= n * S ? this.ix : new Float32Array(Math.max(n * S, 1024)));
    const Y = (this.iy = this.iy && this.iy.length >= n * S ? this.iy : new Float32Array(Math.max(n * S, 1024)));
    const DX = (this.idx = this.idx && this.idx.length >= n * S ? this.idx : new Float32Array(Math.max(n * S, 1024)));
    const DY = (this.idy = this.idy && this.idy.length >= n * S ? this.idy : new Float32Array(Math.max(n * S, 1024)));
    for (let k = 0; k < n; k++) {
      const c = this.samples(cand[k], now, S),
        o = k * S;
      X.set(c.S === S ? c.X : c.X.subarray(0, S), o);
      Y.set(c.S === S ? c.Y : c.Y.subarray(0, S), o);
      DX.set(c.S === S ? c.DX : c.DX.subarray(0, S), o);
      DY.set(c.S === S ? c.DY : c.DY.subarray(0, S), o);
    }
    const gw = Math.max(1, Math.ceil((w.max.x - w.min.x) / TCELL) + 2),
      gh = Math.max(1, Math.ceil((w.max.y - w.min.y) / TCELL) + 2),
      B = S - 1;
    const cells = gw * gh * B;
    const head = (this.ihead = this.ihead && this.ihead.length >= cells + 1 ? this.ihead : new Int32Array(cells + 1));
    head.fill(0, 0, cells + 1);
    const spans = (this.ispans = this.ispans && this.ispans.length >= n * B * 4 ? this.ispans : new Int32Array(Math.max(n * B * 4, 1024)));
    const spanOf = (k, b) => {
      const start = k * S + b;
      const x0 = Math.min(X[start], X[start + 1]), x1 = Math.max(X[start], X[start + 1]);
      const y0 = Math.min(Y[start], Y[start + 1]), y1 = Math.max(Y[start], Y[start + 1]);
      const r = cand[k].ext.r + (cand[k].ext.offsetRadius || 0);
      const c0 = Math.max(0, Math.floor((x0 - r - w.min.x) / TCELL) + 1),
        c1 = Math.min(gw - 1, Math.floor((x1 + r - w.min.x) / TCELL) + 1);
      const r0 = Math.max(0, Math.floor((y0 - r - w.min.y) / TCELL) + 1),
        r1 = Math.min(gh - 1, Math.floor((y1 + r - w.min.y) / TCELL) + 1);
      const at = (k * B + b) * 4;
      spans[at] = c0;
      spans[at + 1] = c1;
      spans[at + 2] = r0;
      spans[at + 3] = r1;
    };
    // Count and fill the same cell spans without allocating two callbacks
    // per ship and interval for every route search.
    for (let k = 0; k < n; k++) for (let b = 0; b < B; b++) spanOf(k, b);
    const visitSpans = (cursor, entries) => {
      let at = 0;
      for (let k = 0; k < n; k++) {
        for (let b = 0; b < B; b++, at += 4) {
          const left = spans[at], right = spans[at + 1], bottom = spans[at + 3];
          for (let row = spans[at + 2]; row <= bottom; row++) {
            const base = (b * gh + row) * gw;
            if (entries) {
              for (let column = left; column <= right; column++) entries[cursor[base + column]++] = k;
            } else {
              for (let column = left; column <= right; column++) cursor[base + column + 1]++;
            }
          }
        }
      }
    };
    visitSpans(head, null);
    for (let c = 0; c < cells; c++) head[c + 1] += head[c];
    const list = (this.ilist = this.ilist && this.ilist.length >= head[cells] ? this.ilist : new Int32Array(Math.max(head[cells], 1024)));
    const fill = (this.ifill = this.ifill && this.ifill.length >= cells ? this.ifill : new Int32Array(cells));
    fill.set(head.subarray(0, cells));
    visitSpans(fill, list);
    this.iS = S;
    this.igw = gw;
    this.igh = gh;
    this.iB = B;
    this.iN = n;
    this.istamp = this.istamp && this.istamp.length >= n ? this.istamp : new Int32Array(Math.max(n, 256));
  }

  samples(tr, now, S) {
    const cache = (this.sampleCache ||= new WeakMap()),
      had = cache.get(tr);
    if (had && had.now === now && had.S >= S) return had;
    const count = Math.max(S, Math.ceil(this.K.horizon / this.trackingInterval) + 1);
    const samples = had && had.S === count ? had : {
      now, S: count, X: new Float32Array(count), Y: new Float32Array(count),
      DX: new Float32Array(count), DY: new Float32Array(count)
    };
    samples.now = now;
    const { X, Y, DX, DY } = samples;
    const { ts, xs, ys } = tr;
    const last = ts.length - 1;
    // The sample times increase, so each leg only needs to be visited once.
    let leg = 0;
    for (let i = 0; i < count; i++) {
      const time = now + i * this.trackingInterval;
      while (leg < last && ts[leg + 1] < time) leg++;
      if (leg === last) {
        X[i] = xs[last];
        Y[i] = ys[last];
      } else {
        const fraction = Math.max(0, Math.min(1, (time - ts[leg]) / Math.max(1e-6, ts[leg + 1] - ts[leg])));
        X[i] = xs[leg] + (xs[leg + 1] - xs[leg]) * fraction;
        Y[i] = ys[leg] + (ys[leg + 1] - ys[leg]) * fraction;
      }
      if (i && tr.directions) {
        const offset = (i - 1) * 2;
        const past = time > ts[last] + 1e-8;
        DX[i] = past ? tr.hx : tr.directions[offset];
        DY[i] = past ? tr.hy : tr.directions[offset + 1];
        continue;
      }
      const dx = i ? X[i] - X[i - 1] : 0, dy = i ? Y[i] - Y[i - 1] : 0;
      const distance = Math.sqrt(dx * dx + dy * dy);
      // Past the predicted route the ship stays put with its current facing.
      DX[i] = distance ? dx / distance : leg === last ? tr.hx : 0;
      DY[i] = distance ? dy / distance : leg === last ? tr.hy : 0;
    }
    cache.set(tr, samples);
    return samples;
  }

  stillQ(q) {
    const B = this.K.staticBonus || 0;
    return B > 0 ? q.st || (q.st = { ax: q.ax, sd: q.sd + B, r: Math.max(q.ax, q.sd + B) }) : q;
  }

  // Which of STILL, FIELD and MOVING the step from a to b runs into. With stillOnly the moving ships are not
  // checked: callers that only ask about stations, structures and fields skip a test against every track.
  sweep(u, q, ax, ay, bx, by, t0, t1, stillOnly = false) {
    let bits = 0;
    let qdx = bx - ax,
      qdy = by - ay;
    const ql = len(qdx, qdy);
    if (ql > 1e-3) {
      qdx /= ql;
      qdy /= ql;
    } else {
      qdx = Math.cos(u.heading);
      qdy = Math.sin(u.heading);
    }
    const qs = this.stillQ(q);
    const pad = Math.max(q.r, qs.r);
    const minx = Math.min(ax, bx) - pad,
      maxx = Math.max(ax, bx) + pad,
      miny = Math.min(ay, by) - pad,
      maxy = Math.max(ay, by) + pad;
    if (this.cand && this.candFor === u) {
      const ss = this.sStill,
        sl = ss.length;
      for (let i = 0; i < sl; i++) {
        const e = ss[i],
          R = (e.structure ? qs.r : q.r) + e.ext.r;
        const px = ax - e.x,
          py = ay - e.y,
          vx = bx - ax,
          vy = by - ay,
          vv = vx * vx + vy * vy;
        let f = vv > 1e-9 ? -(px * vx + py * vy) / vv : 0;
        f = f < 0 ? 0 : f > 1 ? 1 : f;
        const cx = px + vx * f,
          cy = py + vy * f;
        if (cx * cx + cy * cy > R * R) continue;
        if (
          e.field
            ? touch(q, qdx, qdy, ax, ay, bx, by, e.ext, 1, 0, e.x, e.y, e.x, e.y)
            : touch(e.structure ? qs : q, qdx, qdy, ax, ay, bx, by, e.ext, e.dx, e.dy, e.x, e.y, e.x, e.y)
        )
          bits |= e.field ? FIELD : STILL;
        if (bits & STILL) break;
      }
      return stillOnly ? bits : bits | this.sweepIndexed(q, qdx, qdy, ax, ay, bx, by, t0, t1, this.cand);
    }
    const seen = (this.seenRun = (this.seenRun || 0) + 1);
    for (let ix = Math.floor(minx / SCELL), x1 = Math.floor(maxx / SCELL); ix <= x1 && !(bits & STILL); ix++)
      for (let iy = Math.floor(miny / SCELL), y1 = Math.floor(maxy / SCELL); iy <= y1; iy++) {
        const l = this.cells.get(ix * 65536 + iy);
        if (!l) continue;
        for (const e of l) {
          if (e.seen === seen) continue;
          e.seen = seen;
          if (e.o === u || !this.sees(u, e.o)) continue;
          if (touch(e.structure ? qs : q, qdx, qdy, ax, ay, bx, by, e.ext, e.dx, e.dy, e.x, e.y, e.x, e.y)) {
            bits |= STILL;
            break;
          }
        }
        if (bits & STILL) break;
      }
    const avoided = this.avoidedFor === u ? this.avoidedFields : null,
      fe = _fieldExtent,
      qReach = Math.max(q.ax, q.sd),
      vx = bx - ax,
      vy = by - ay,
      vv = vx * vx + vy * vy;
    for (const f of avoided || this.world.fields) {
      if (!avoided && !this.world.hazardous(f, u)) continue;
      // touch cannot reach a field whose centre stays farther from the step than its radius plus the ship's
      // widest reach, so those are skipped without changing the answer.
      const px = f.x - ax,
        py = f.y - ay;
      let along = vv > 1e-9 ? (px * vx + py * vy) / vv : 0;
      along = along < 0 ? 0 : along > 1 ? 1 : along;
      const cx = px - vx * along,
        cy = py - vy * along,
        clear = f.r + qReach + 1e-6;
      if (cx * cx + cy * cy > clear * clear) continue;
      fe.ax = fe.sd = f.r;
      if (touch(q, qdx, qdy, ax, ay, bx, by, fe, 1, 0, f.x, f.y, f.x, f.y)) {
        bits |= FIELD;
        break;
      }
    }
    if (stillOnly) return bits;
    const candidates = this.courseObstacles(u);
    if (!candidates.length) return bits;
    this.index(candidates, Math.min(this.K.horizon, t1));
    return bits | this.sweepIndexed(q, qdx, qdy, ax, ay, bx, by, t0, t1, candidates);
  }

  courseObstacles(unit) {
    return this.tracking().filter(track => track.o !== unit && (track.layer & unit.layer) === unit.layer);
  }

  sweepIndexed(q, qdx, qdy, ax, ay, bx, by, t0, t1, candidates) {
    const w = this.world,
      S = this.iS,
      gw = this.igw,
      gh = this.igh,
      X = this.ix,
      Y = this.iy,
      DX = this.idx,
      DY = this.idy,
      head = this.ihead,
      list = this.ilist,
      stamp = this.istamp;
    t0 += this.intervalAge;
    t1 += this.intervalAge;
    if (!candidates.length || t0 < 0 || t1 < t0) return 0;
    const interval = this.trackingInterval;
    const b0 = Math.min(this.iB - 1, Math.floor(t0 / interval)),
      b1 = Math.min(this.iB - 1, Math.floor(t1 / interval));
    // Split a long step at tracking boundaries. The same ship can move in
    // one interval and be parked in the next, so deduplicate per interval.
    const duration = t1 - t0;
    for (let b = b0; b <= b1; b++) {
      const start = b * interval;
      const first = b === b0 ? t0 : start + FRAME;
      if (first > t1) break;
      const last = Math.min(t1, start + interval);
      const from = duration > 0 ? (first - t0) / duration : 0;
      const to = duration > 0 ? (last - t0) / duration : 1;
      const startX = ax + (bx - ax) * from, startY = ay + (by - ay) * from;
      const endX = ax + (bx - ax) * to, endY = ay + (by - ay) * to;
      const c0 = Math.max(0, Math.floor((Math.min(startX, endX) - q.r - w.min.x) / TCELL) + 1),
        c1 = Math.min(gw - 1, Math.floor((Math.max(startX, endX) + q.r - w.min.x) / TCELL) + 1);
      const r0 = Math.max(0, Math.floor((Math.min(startY, endY) - q.r - w.min.y) / TCELL) + 1),
        r1 = Math.min(gh - 1, Math.floor((Math.max(startY, endY) + q.r - w.min.y) / TCELL) + 1);
      const enter = Math.min(1, Math.max(0, (t0 - start) / interval)), leave = Math.min(1, (t1 - start) / interval);
      const run = ++this.irun;
      let hit = 0;
      for (let cy = r0; cy <= r1; cy++)
        for (let cx = c0; cx <= c1; cx++) {
          const c = (b * gh + cy) * gw + cx;
          for (let i = head[c], e = head[c + 1]; i < e; i++) {
            const k = list[i];
            if (stamp[k] === run) continue;
            stamp[k] = run;
            const previous = k * S + b, current = previous + 1;
            const x = X[previous], y = Y[previous];
            const dx = X[current] - x, dy = Y[current] - y;
            const stationary = dx === 0 && dy === 0;
            const kind = stationary ? STILL : MOVING;
            if (hit & kind) continue;
            const offset = candidates[k].ext.offset;
            const centerX = offset ? x + offset[0] * DX[current] - offset[1] * DY[current] : x;
            const centerY = offset ? y + offset[0] * DY[current] + offset[1] * DX[current] : y;
            const ex0 = centerX + dx * enter, ey0 = centerY + dy * enter;
            const ex1 = centerX + dx * leave, ey1 = centerY + dy * leave;
            const px = startX - ex0, py = startY - ey0;
            const vx = endX - ex1 - px, vy = endY - ey1 - py;
            const squared = vx * vx + vy * vy;
            const fraction = squared > 1e-9 ? Math.max(0, Math.min(1, -(px * vx + py * vy) / squared)) : 0;
            const reach = q.r + candidates[k].ext.r;
            const closestX = px + vx * fraction, closestY = py + vy * fraction;
            if (closestX * closestX + closestY * closestY > reach * reach) continue;
            if (touch(q, qdx, qdy, startX, startY, endX, endY, candidates[k].ext, DX[current], DY[current],
                centerX, centerY, centerX + dx, centerY + dy, enter, leave)) {
              hit |= kind;
              if (hit === (STILL | MOVING)) return hit;
            }
          }
        }
      if (hit) return hit;
    }
    return 0;
  }

  fieldsAvoidedOn(u, gx, gy) {
    const reach = this.ext(u).r,
      touches = (x, y, field) => (x - field.x) ** 2 + (y - field.y) ** 2 < (field.r + reach) ** 2,
      kindOf = field => (field.asteroid ? 1 : 0) | (field.ion ? 2 : 0) | (field.nebula ? 4 : 0),
      hazards = this.hazardsFor(u);
    let touchedKinds = 0;
    for (const field of hazards) if (touches(u.x, u.y, field) || touches(gx, gy, field)) touchedKinds |= kindOf(field);
    this.avoidedFor = u;
    const avoided = touchedKinds ? hazards.filter(field => !(kindOf(field) & touchedKinds)) : hazards,
      wrecks = wrecksInTheWay(this.world.wreckCircles, u, reach);
    return (this.avoidedFields = wrecks.length ? avoided.concat(wrecks) : avoided);
  }

  // The fields that are hazards to the unit, in field order. Without a fly-through order they depend only on
  // whether it takes asteroid damage and has shields, so those lists are kept until a field is added.
  hazardsFor(u) {
    const w = this.world,
      lead = u.isSquad ? u.fighters[0] : u,
      o = (u.squad || u).order;
    if (!lead || (o && o.through)) return w.fields.filter(field => w.hazardous(field, u));
    const key = (lead.asteroidDamage ? 1 : 0) | (lead.maxShield > 0 ? 2 : 0),
      kept = (this.hazardLists ||= { fields: null, count: -1, lists: [] });
    if (kept.fields !== w.fields || kept.count !== w.fields.length) {
      kept.fields = w.fields;
      kept.count = w.fields.length;
      kept.lists = [];
    }
    return (kept.lists[key] ||= w.fields.filter(field => (field.asteroid && key & 1) || (field.ion && key & 2)));
  }

  // Check a destination against all the predicted positions on this flight layer.
  // Reject by the track bounds before looking up its individual time intervals.
  occupiedGoal(unit, footprint, x, y, tracks) {
    for (const track of tracks) {
      if (track.o === unit || (track.layer & unit.layer) !== unit.layer) continue;
      if (x + footprint.r < track.minx || x - footprint.r > track.maxx ||
          y + footprint.r < track.miny || y - footprint.r > track.maxy) continue;
      const age = this.trackingAge(track);
      const samples = this.samples(track, this.world.time - age, 2);
      const reach = footprint.r + track.ext.r;
      for (let i = 1; i < samples.S; i++) {
        const offset = track.ext.offset;
        const shiftX = offset ? offset[0] * samples.DX[i] - offset[1] * samples.DY[i] : 0;
        const shiftY = offset ? offset[0] * samples.DY[i] + offset[1] * samples.DX[i] : 0;
        const startX = samples.X[i - 1] + shiftX, startY = samples.Y[i - 1] + shiftY;
        const endX = samples.X[i] + shiftX, endY = samples.Y[i] + shiftY;
        if (x + reach < Math.min(startX, endX) || x - reach > Math.max(startX, endX) ||
            y + reach < Math.min(startY, endY) || y - reach > Math.max(startY, endY)) continue;
        const enter = i === 1 ? age / this.trackingInterval : 0;
        if (touch(footprint, 1, 0, x, y, x, y, track.ext, samples.DX[i], samples.DY[i], startX, startY, endX, endY, enter)) return true;
      }
    }
    return false;
  }

  slot(unit, x, y, checkCourses = true) {
    const extents = this.ext(unit);
    const radius = Math.max(1, (extents.softRadius || extents.r || unit.radius || 1) * this.K.occR);
    const footprint = { ax: radius, sd: radius, r: radius };
    const world = this.world;
    this.fieldsAvoidedOn(unit, x, y);
    const tracks = checkCourses ? this.tracking() : null;
    const free = (px, py) =>
      !this.sweep(unit, footprint, px, py, px, py, 0, 0, true) && (!tracks || !this.occupiedGoal(unit, footprint, px, py, tracks));
    if (free(x, y)) return null;
    const back = Math.atan2(unit.y - y, unit.x - x);
    for (let ring = 1; ring < 40; ring++) {
      const distance = ring * this.ringStep;
      const count = Math.floor(distance * TAU / radius) + 1;
      for (let i = 0; i < count; i++) {
        const angle = i * TAU / count;
        const reach = distance * (0.75 + 0.25 * Math.cos(angle));
        const px = x + Math.cos(back + angle) * reach;
        const py = y + Math.sin(back + angle) * reach;
        if (px < world.min.x || py < world.min.y || px > world.max.x || py > world.max.y) continue;
        if (free(px, py)) return { x: px, y: py };
      }
    }
    return null;
  }

  find(u, gx, gy, face) {
    const pts = this.engineFind(u, gx, gy, face);
    if (!pts || pts.length) return pts;
    const engineStates = this.statesUsed || 0,
      detour = this.detour(u, gx, gy, face);
    this.statesUsed = engineStates + this.detourStates;
    return detour || pts;
  }

  engineFind(u, gx, gy, face) {
    const pts = this.findOnce(u, gx, gy, 0, face);
    if (!pts || pts.length || !this.looseStartFreesMore(u)) return pts;
    const used = this.statesUsed || 0,
      again = this.findOnce(u, gx, gy, LOOSE_START, face);
    this.statesUsed = used + (this.statesUsed || 0);
    return again;
  }

  detour(u, gx, gy, face) {
    this.detourStates = 0;
    const free = this.slot(u, gx, gy);
    if (free) {
      gx = free.x;
      gy = free.y;
    }
    const obstacles = this.detourObstacles(u, gx, gy),
      grid = this.detourGrid(u, obstacles),
      way = this.coarseWay(grid, u.x, u.y, gx, gy);
    if (!way) return null;
    const waypoints = this.pulledWay(way.points, obstacles);
    return this.flyDetour(u, waypoints, obstacles, way.reached ? face : undefined, !way.reached);
  }

  detourObstacles(u, gx, gy) {
    const q = this.ext(u),
      shipStill = this.stillQ(q),
      obstacles = [],
      holds = (x, y, ox, oy, reach) => (x - ox) ** 2 + (y - oy) ** 2 < reach * reach;
    for (const e of this.still) {
      if (e.o === u || !this.sees(u, e.o)) continue;
      // Left out by the radius it is marked with, so a ship (or goal) inside that radius never finds its own
      // cell walled in.
      const hard = (e.ext?.r || 0) + shipStill.r;
      if (holds(u.x, u.y, e.x, e.y, hard) || holds(gx, gy, e.x, e.y, hard)) continue;
      obstacles.push({ x: e.x, y: e.y, hard, padded: 0 });
    }
    const fieldKind = field => (field.asteroid ? 1 : 0) | (field.ion ? 2 : 0),
      hazards = this.hazardsFor(u);
    let droppedKinds = 0;
    // A field kind is left out when the ship or the goal touches one of it (field radius plus the ship reach),
    // as fieldsAvoidedOn leaves it out of the engine tries.
    for (const field of hazards)
      if (holds(u.x, u.y, field.x, field.y, field.r + q.r) || holds(gx, gy, field.x, field.y, field.r + q.r)) droppedKinds |= fieldKind(field);
    for (const field of hazards)
      if (!(fieldKind(field) & droppedKinds)) obstacles.push({ x: field.x, y: field.y, hard: field.r + q.r, padded: 0 });
    for (const wreck of wrecksInTheWay(this.world.wreckCircles, u, q.r)) obstacles.push({ x: wreck.x, y: wreck.y, hard: wreck.r + q.r, padded: 0 });
    return obstacles;
  }

  detourGrid(u, obstacles) {
    const w = this.world,
      width = Math.max(1, w.max.x - w.min.x),
      height = Math.max(1, w.max.y - w.min.y),
      cell = Math.max(DETOUR_MIN_CELL, Math.max(width, height) / DETOUR_CELLS),
      columns = Math.max(1, Math.ceil(width / cell)),
      rows = Math.max(1, Math.ceil(height / cell)),
      pad = Math.max(cell, Math.min(Math.max(60, (u.radius || 0) * 0.7), 250)),
      blocked = new Uint8Array(columns * rows);
    for (const obstacle of obstacles) {
      obstacle.padded = obstacle.hard + pad;
      const outer = obstacle.padded,
        column0 = Math.max(0, Math.floor((obstacle.x - outer - w.min.x) / cell)),
        column1 = Math.min(columns - 1, Math.floor((obstacle.x + outer - w.min.x) / cell)),
        row0 = Math.max(0, Math.floor((obstacle.y - outer - w.min.y) / cell)),
        row1 = Math.min(rows - 1, Math.floor((obstacle.y + outer - w.min.y) / cell));
      for (let row = row0; row <= row1; row++)
        for (let column = column0; column <= column1; column++) {
          const dx = w.min.x + (column + 0.5) * cell - obstacle.x,
            dy = w.min.y + (row + 0.5) * cell - obstacle.y,
            distanceSquared = dx * dx + dy * dy,
            index = row * columns + column;
          if (distanceSquared < obstacle.hard * obstacle.hard) blocked[index] = DETOUR_HARD;
          else if (distanceSquared < outer * outer && blocked[index] < DETOUR_PADDED) blocked[index] = DETOUR_PADDED;
        }
    }
    return { cell, columns, rows, minX: w.min.x, minY: w.min.y, blocked };
  }

  coarseWay(grid, sx, sy, gx, gy) {
    const { cell, columns, rows, minX, minY, blocked } = grid,
      count = columns * rows,
      cellOf = (x, y) =>
        Math.min(rows - 1, Math.max(0, Math.floor((y - minY) / cell))) * columns + Math.min(columns - 1, Math.max(0, Math.floor((x - minX) / cell))),
      start = cellOf(sx, sy),
      goal = cellOf(gx, gy),
      goalColumn = goal % columns,
      goalRow = (goal / columns) | 0,
      passable = index => blocked[index] !== DETOUR_HARD || index === start || index === goal,
      { costTo, estimate, parent, closed, heap } = this.detourBuffers(count),
      octile = index => {
        const dx = Math.abs((index % columns) - goalColumn),
          dy = Math.abs(((index / columns) | 0) - goalRow);
        return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
      };
    let heapSize = 0;
    const push = index => {
      let i = heapSize++;
      const value = estimate[index];
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (estimate[heap[up]] <= value) break;
        heap[i] = heap[up];
        i = up;
      }
      heap[i] = index;
    };
    const pop = () => {
      const top = heap[0],
        last = heap[--heapSize];
      if (heapSize) {
        const value = estimate[last];
        let i = 0;
        for (;;) {
          let child = i * 2 + 1;
          if (child >= heapSize) break;
          if (child + 1 < heapSize && estimate[heap[child + 1]] < estimate[heap[child]]) child++;
          if (estimate[heap[child]] >= value) break;
          heap[i] = heap[child];
          i = child;
        }
        heap[i] = last;
      }
      return top;
    };
    costTo[start] = 0;
    estimate[start] = octile(start);
    push(start);
    let closest = start,
      closestEstimate = octile(start);
    while (heapSize) {
      const index = pop();
      if (closed[index]) continue;
      closed[index] = 1;
      const remaining = octile(index);
      if (remaining < closestEstimate) {
        closest = index;
        closestEstimate = remaining;
      }
      if (index === goal) break;
      const column = index % columns,
        row = (index / columns) | 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nextColumn = column + dx,
            nextRow = row + dy;
          if (nextColumn < 0 || nextRow < 0 || nextColumn >= columns || nextRow >= rows) continue;
          const next = nextRow * columns + nextColumn;
          if (closed[next] || !passable(next)) continue;
          if (dx && dy && (!passable(row * columns + nextColumn) || !passable(nextRow * columns + column))) continue;
          const cost = costTo[index] + (dx && dy ? Math.SQRT2 : 1) * (blocked[next] === DETOUR_PADDED ? DETOUR_PADDED_COST : 1);
          if (cost >= costTo[next] || heapSize >= heap.length) continue;
          costTo[next] = cost;
          parent[next] = index;
          estimate[next] = cost + octile(next);
          push(next);
        }
    }
    const reached = closed[goal] === 1,
      end = reached ? goal : closest;
    if (end === start) return null;
    const points = [];
    for (let index = end; index !== start; index = parent[index])
      points.push({ x: minX + ((index % columns) + 0.5) * cell, y: minY + (((index / columns) | 0) + 0.5) * cell });
    points.reverse();
    if (reached) points[points.length - 1] = { x: gx, y: gy };
    points.unshift({ x: sx, y: sy });
    return { points, reached };
  }

  detourBuffers(count) {
    let buffers = this.detourSearchBuffers;
    if (!buffers || buffers.count !== count)
      buffers = this.detourSearchBuffers = {
        count,
        costTo: new Float64Array(count),
        estimate: new Float64Array(count),
        parent: new Int32Array(count),
        closed: new Uint8Array(count),
        heap: new Int32Array(count * 8 + 1)
      };
    buffers.costTo.fill(Infinity);
    buffers.parent.fill(-1);
    buffers.closed.fill(0);
    return buffers;
  }

  detourClear(obstacles, ax, ay, bx, by, padded) {
    const vx = bx - ax,
      vy = by - ay,
      lengthSquared = vx * vx + vy * vy;
    for (const obstacle of obstacles) {
      let reach = padded ? obstacle.padded : obstacle.hard;
      if (padded && ((ax - obstacle.x) ** 2 + (ay - obstacle.y) ** 2 < reach * reach || (bx - obstacle.x) ** 2 + (by - obstacle.y) ** 2 < reach * reach))
        reach = obstacle.hard;
      const px = obstacle.x - ax,
        py = obstacle.y - ay;
      let along = lengthSquared > 1e-9 ? (px * vx + py * vy) / lengthSquared : 0;
      along = along < 0 ? 0 : along > 1 ? 1 : along;
      const cx = px - vx * along,
        cy = py - vy * along;
      if (cx * cx + cy * cy < reach * reach) return false;
    }
    return true;
  }

  pulledWay(points, obstacles) {
    const pulled = [points[0]];
    let anchor = 0;
    while (anchor < points.length - 1) {
      let reach = anchor + 1;
      while (reach + 1 < points.length && this.detourClear(obstacles, points[anchor].x, points[anchor].y, points[reach + 1].x, points[reach + 1].y, true)) reach++;
      pulled.push(points[reach]);
      anchor = reach;
    }
    return pulled;
  }

  flyDetour(u, waypoints, obstacles, face, partial) {
    const savedX = u.x,
      savedY = u.y,
      savedHeading = u.heading,
      savedSpeed = u.speed,
      savedBudget = this.expBudget,
      budget = Math.min(searchBudget(this.K), savedBudget),
      v = Math.max(1, u.cruise || u.maxSpeed || 40),
      now = this.world.time,
      route = [];
    let states = 0,
      elapsed = 0,
      x = u.x,
      y = u.y,
      heading = u.heading,
      speed = u.speed,
      complete = true;
    try {
      for (let k = 1; k < waypoints.length; k++) {
        const to = waypoints[k],
          legFace = k === waypoints.length - 1 ? face : undefined;
        let leg = null;
        if (k === 1 || legFace !== undefined || !this.detourClear(obstacles, x, y, to.x, to.y, false)) {
          if (states >= budget) {
            complete = false;
            break;
          }
          u.x = x;
          u.y = y;
          u.heading = heading;
          u.speed = speed;
          this.expBudget = budget - states;
          leg = this.findOnce(u, to.x, to.y, 0, legFace);
          states += this.statesUsed || 0;
          // A leg the engine search cannot fly (a slow turner nosed up to a field, a ship crossing the arc) that
          // is clear of every field and still object in a straight line is flown straight, as the other clear
          // legs are, rather than throwing the whole detour away and leaving the ship standing.
          if (leg && !leg.length && this.detourClear(obstacles, x, y, to.x, to.y, false)) leg = null;
          else if (leg && !leg.length) {
            complete = false;
            break;
          }
        }
        if (leg) {
          for (const point of leg) {
            point.t += elapsed;
            route.push(point);
          }
          const end = leg[leg.length - 1];
          elapsed = end.t - now;
          x = end.x;
          y = end.y;
          heading = end.h;
          speed = end.speed;
        } else {
          const direction = Math.atan2(to.y - y, to.x - x);
          const angle = Math.abs(wrap(direction - heading));
          if (angle > 0 && u.turnRate > 0) {
            elapsed += angle / u.turnRate;
            route.push({ x, y, speed: 0, t: now + elapsed, h: direction, turn: true });
          }
          elapsed += len(to.x - x, to.y - y) / v;
          route.push({ x: to.x, y: to.y, speed: v, t: now + elapsed, h: direction, turn: false });
          x = to.x;
          y = to.y;
          heading = direction;
          speed = v;
        }
      }
    } finally {
      u.x = savedX;
      u.y = savedY;
      u.heading = savedHeading;
      u.speed = savedSpeed;
      this.expBudget = savedBudget;
      this.detourStates = states;
    }
    if (!route.length) return null;
    const last = route[route.length - 1];
    last.detour = true;
    last.partial = partial || !complete;
    return route;
  }

  looseStartFreesMore(u) {
    const q = this.ext(u);
    return this.still.some(e => {
      if (e.o === u || !this.sees(u, e.o)) return false;
      const reach = (e.ext?.r || 0) + q.r,
        distanceSquared = (e.x - u.x) ** 2 + (e.y - u.y) ** 2;
      return distanceSquared >= reach * reach && distanceSquared < (reach + LOOSE_START) ** 2;
    });
  }

  findOnce(u, gx, gy, loose, face) {
    if (this.note) this.note('path search');
    this.statesUsed = 0;
    const free = this.slot(u, gx, gy);
    if (free) {
      gx = free.x;
      gy = free.y;
    }
    this.fieldsAvoidedOn(u, gx, gy);
    const q = this.ext(u),
      v = Math.max(1, u.cruise || u.maxSpeed || 40),
      d = len(gx - u.x, gy - u.y);
    this.candFor = u;
    this.cand = this.courseObstacles(u);
    this.index(this.cand, this.K.horizon);
    const inside = e => {
      // The search can leave a crowded start. Keep ships in the sweep so
      // later steps cannot cross them just because the route started nearby.
      if (!loose && !e.structure) return false;
      const R = (e.ext?.r || 0) + q.r;
      return (e.x - u.x) ** 2 + (e.y - u.y) ** 2 < (R + loose) ** 2 || (e.x - gx) ** 2 + (e.y - gy) ** 2 < R * R;
    };
    this.sStill = this.still
      .filter(e => e.o !== u && this.sees(u, e.o) && !inside(e))
      .concat(
        this.avoidedFields
          .map(f => ({ field: true, x: f.x, y: f.y, ext: { ax: f.r, sd: f.r, r: f.r } }))
      );
    if (this.wasm) this.wasmScene(q);
    try {
      const faced = Number.isFinite(face);
      const expansion = d < 2 * this.K.xy ? Math.max(50, d / 2) : this.K.xy;
      const cell = Math.max(v * FRAME, expansion) / 1.5;
      const yawScale = (this.K.rots + 1) / TAU;
      const yawCell = angle => {
        const value = wrap(angle) * yawScale;
        return Math.trunc(value < 0 ? value - 1 : value);
      };
      if (gx >= u.x && gx - u.x < cell && gy >= u.y && gy - u.y < cell &&
          (!faced || Math.abs(wrap((yawCell(face) - yawCell(u.heading)) / yawScale)) < this.K.matchFace)) {
        // A short sideways move can have two stopped endpoints. Give the
        // ship time to face the displacement before the first moving frame.
        const direction = d ? Math.atan2(gy - u.y, gx - u.x) : u.heading;
        const angle = Math.abs(wrap(direction - u.heading));
        const delay = angle > u.turnRate * FRAME && u.turnRate > 0 ? angle / u.turnRate : 0;
        if (!delay && !free) return null;
        const arrival = { x: gx, y: gy, t: this.world.time + delay + d / v, speed: this.K.idleSpeed || 0,
          h: direction, adjusted: !!free };
        const course = delay ? [{ x: u.x, y: u.y, t: this.world.time + delay, h: direction, speed: 0, turn: true }, arrival] : [arrival];
        // It comes in along the way there and turns to its facing at the place.
        const rest = faced ? Math.abs(wrap(face - direction)) : 0;
        if (rest > 1e-4 && u.turnRate > 0) {
          arrival.speed = 0;
          course.push({ x: gx, y: gy, t: arrival.t + rest / u.turnRate, h: face, speed: 0, turn: true, adjusted: !!free });
        }
        return course;
      }
      const K = this.K,
        fitted = fittedSpeed(u, gx, gy, faced, v),
        inField = this.avoidedFields.some(
          f => (u.x - f.x) ** 2 + (u.y - f.y) ** 2 < f.r * f.r || (gx - f.x) ** 2 + (gy - f.y) ** 2 < f.r * f.r
        );
      let rotMult = 1,
        fwdMult = 1,
        maxExp = K.maxExp,
        soft = inField,
        speed = fitted,
        cutoff = 0,
        wMult = 1,
        progress = 0;
      const until = performance.now() + this.searchMs;
      // A near place can be quicker to reach at the speed that fits its bends, or faster on wider ones.
      let best = null;
      for (const wider of fitted < v ? [v, Math.sqrt(v * fitted)] : []) {
        if (this.statesUsed >= this.expBudget) break;
        const pts = this.search(u, q, gx, gy, { rotMult, fwdMult, maxExp: Math.min(maxExp, this.expBudget - this.statesUsed), soft, v: wider, cutoff, w: 1, until, face });
        this.statesUsed += this.dbg.pushed || 0;
        if (pts && !(best && this.arrivesBefore(u, q, best, pts, gx, gy))) best = pts;
      }
      for (let k = 0; k < K.tries; k++) {
        if (best && k > 0) return this.arriving(best, free);
        if (this.statesUsed >= this.expBudget) break;
        const pts = this.search(u, q, gx, gy, {
          rotMult,
          fwdMult,
          maxExp: Math.min(maxExp, this.expBudget - this.statesUsed),
          soft,
          v: speed,
          cutoff,
          w: 1 / wMult,
          until,
          face: faced && k < 2 ? face : undefined
        });
        this.statesUsed += this.dbg.pushed || 0;
        if (pts) return this.arriving(best && this.arrivesBefore(u, q, best, pts, gx, gy) ? best : pts, free);
        progress = Math.max(progress, this.dbg.farthestTravelled);
        if (performance.now() > until) break;
        maxExp = nextTryStates(K, k, maxExp);
        if (k < 1) continue;
        rotMult += K.rotInc;
        fwdMult += K.fwdInc;
        if (k < 2) continue;
        cutoff = Math.max(cutoff + K.cutK * d, progress);
        wMult *= K.coef;
        if (k < SOFT_HAZARD_TRY - 1) continue;
        soft = true;
        if (k >= SOFT_HAZARD_TRY) speed *= 0.5;
      }
      return [];
    } finally {
      this.cand = null;
      this.candFor = null;
      this.wl = null;
    }
  }

  arriving(points, moved) {
    if (moved && points.length) points[points.length - 1].adjusted = true;
    return points;
  }

  // Whether the first course is the better one: the one that keeps clear of other ships, else the one that ends at the goal
  // and not beside it, else the one that arrives first.
  arrivesBefore(u, q, points, others, gx, gy) {
    const now = this.world.time,
      end = points[points.length - 1],
      otherEnd = others[others.length - 1],
      beside = point => len(point.x - gx, point.y - gy) > 1,
      meetsShips = course => {
        let x = u.x,
          y = u.y,
          time = 0;
        return course.some(point => {
          const until = point.t - now,
            meets = this.sweep(u, q, x, y, point.x, point.y, time, until);
          x = point.x;
          y = point.y;
          time = until;
          return meets;
        });
      },
      meets = meetsShips(points);
    if (meets !== meetsShips(others)) return !meets;
    return beside(end) === beside(otherEnd) ? end.t <= otherEnd.t : !beside(end);
  }

  wasmScene(q) {
    const { ex, mem } = this.wasm,
      K = this.K;
    const ss = this.sStill,
      ns = ss.length,
      cand = this.cand,
      nT = cand.length,
      S = this.iS;
    const cells = this.igw * this.igh * this.iB,
      listLen = this.ihead[cells];
    const most = K.maxExp * Math.pow(K.expGrow, Math.max(0, K.tries - 1));
    const cap = 1 << Math.ceil(Math.log2(Math.ceil(most) + 80)),
      hs = cap * 2;
    let at = WASM_BASE;
    const take = (n, bytes) => {
      at = (at + 7) & ~7;
      const a = at;
      at += Math.max(1, n) * bytes;
      return a;
    };
    const L = {};
    L.table = take(40, 4);
    const offsets = cand.some(track => track.ext.offset);
    L.forward = offsets ? take(nT, 8) : 0;
    L.lateral = offsets ? take(nT, 8) : 0;
    L.P = take(80, 8);
    for (const k of ['SX', 'SY', 'SDX', 'SDY', 'SAX', 'SSD', 'SR', 'SF']) L[k] = take(ns, 8);
    for (const k of ['TX', 'TY', 'TDX', 'TDY']) L[k] = take(nT * S, 4);
    L.THEAD = take(cells + 1, 4);
    L.TLIST = take(listLen, 4);
    L.TSTAMP = take(nT, 4);
    for (const k of ['TAX', 'TSD', 'TR']) L[k] = take(nT, 8);
    for (const k of ['NX', 'NY', 'NH', 'NT', 'NS', 'NG', 'NF']) L[k] = take(cap, 8);
    for (const k of ['NOP', 'NP', 'NK', 'HEAP']) L[k] = take(cap, 4);
    for (const k of ['HKEY', 'HGEN', 'HSHUT']) L[k] = take(hs, 4);
    L.HVAL = take(hs, 8);
    const sw = this.world,
      sminx = sw.min.x,
      sminy = sw.min.y,
      sCell = Math.max(STILL_CELL_MIN, Math.max(sw.max.x - sminx, sw.max.y - sminy) / STILL_CELLS),
      sgw = ns ? Math.max(1, Math.ceil((sw.max.x - sminx) / sCell)) : 0,
      sgh = ns ? Math.max(1, Math.ceil((sw.max.y - sminy) / sCell)) : 0,
      clampCell = (v, n) => (v < 0 ? 0 : v > n - 1 ? n - 1 : v),
      spans = [];
    let sTotal = 0;
    for (let i = 0; i < ns && sgw; i++) {
      const e = ss[i],
        r = e.ext.r,
        c0 = clampCell(Math.floor((e.x - r - sminx) / sCell), sgw),
        c1 = clampCell(Math.floor((e.x + r - sminx) / sCell), sgw),
        r0 = clampCell(Math.floor((e.y - r - sminy) / sCell), sgh),
        r1 = clampCell(Math.floor((e.y + r - sminy) / sCell), sgh);
      spans.push(c0, c1, r0, r1);
      sTotal += (c1 - c0 + 1) * (r1 - r0 + 1);
    }
    const sCells = sgw * sgh;
    L.SHEAD = take(sCells + 1, 4);
    L.SLIST = take(sTotal, 4);
    L.SSTAMP = take(ns, 4);
    L.SCAND = take(ns, 4);
    const need = Math.ceil(at / 65536) - mem.buffer.byteLength / 65536;
    if (need > 0) mem.grow(need);
    const buf = mem.buffer,
      F = (a, n) => new Float64Array(buf, a, Math.max(1, n)),
      I = (a, n) => new Int32Array(buf, a, Math.max(1, n)),
      F32 = (a, n) => new Float32Array(buf, a, Math.max(1, n));
    const order = [
      'P',
      'SX',
      'SY',
      'SDX',
      'SDY',
      'SAX',
      'SSD',
      'SR',
      'SF',
      'TX',
      'TY',
      'TDX',
      'TDY',
      'THEAD',
      'TLIST',
      'TSTAMP',
      'TAX',
      'TSD',
      'TR',
      'NX',
      'NY',
      'NH',
      'NT',
      'NS',
      'NG',
      'NF',
      'NOP',
      'NP',
      'NK',
      'HEAP',
      'HKEY',
      'HGEN',
      'HSHUT',
      'HVAL',
      'SHEAD',
      'SLIST',
      'SSTAMP',
      'SCAND',
      'forward',
      'lateral'
    ];
    I(L.table, 40).set(order.map(k => L[k]));
    ex.setup(L.table, hs - 1, cap);
    const SX = F(L.SX, ns),
      SY = F(L.SY, ns),
      SDX = F(L.SDX, ns),
      SDY = F(L.SDY, ns),
      SAX = F(L.SAX, ns),
      SSD = F(L.SSD, ns),
      SR = F(L.SR, ns),
      SF = F(L.SF, ns);
    for (let i = 0; i < ns; i++) {
      const e = ss[i];
      SX[i] = e.x;
      SY[i] = e.y;
      SDX[i] = e.field ? 1 : e.dx;
      SDY[i] = e.field ? 0 : e.dy;
      SAX[i] = e.ext.ax;
      SSD[i] = e.ext.sd;
      SR[i] = e.ext.r;
      SF[i] = e.field ? 1 : e.structure ? 2 : 0;
    }
    if (nT * S) {
      F32(L.TX, nT * S).set(this.ix.subarray(0, nT * S));
      F32(L.TY, nT * S).set(this.iy.subarray(0, nT * S));
      F32(L.TDX, nT * S).set(this.idx.subarray(0, nT * S));
      F32(L.TDY, nT * S).set(this.idy.subarray(0, nT * S));
    }
    I(L.THEAD, cells + 1).set(this.ihead.subarray(0, cells + 1));
    if (listLen) I(L.TLIST, listLen).set(this.ilist.subarray(0, listLen));
    I(L.TSTAMP, nT).fill(0);
    const TAX = F(L.TAX, nT),
      TSD = F(L.TSD, nT),
      TR = F(L.TR, nT);
    for (let k = 0; k < nT; k++) {
      TAX[k] = cand[k].ext.ax;
      TSD[k] = cand[k].ext.sd;
      TR[k] = cand[k].ext.r;
    }
    if (offsets) {
      const forward = F(L.forward, nT), lateral = F(L.lateral, nT);
      for (let k = 0; k < nT; k++) {
        const offset = cand[k].ext.offset;
        forward[k] = offset ? offset[0] : 0;
        lateral[k] = offset ? offset[1] : 0;
      }
    }
    I(L.HGEN, hs).fill(0);
    if (sgw) {
      const head = I(L.SHEAD, sCells + 1),
        list = I(L.SLIST, sTotal);
      head.fill(0);
      for (let i = 0; i < ns; i++)
        for (let r = spans[i * 4 + 2]; r <= spans[i * 4 + 3]; r++)
          for (let c = spans[i * 4]; c <= spans[i * 4 + 1]; c++) head[r * sgw + c + 1]++;
      for (let k = 0; k < sCells; k++) head[k + 1] += head[k];
      const fill = head.slice(0, sCells);
      for (let i = 0; i < ns; i++)
        for (let r = spans[i * 4 + 2]; r <= spans[i * 4 + 3]; r++)
          for (let c = spans[i * 4]; c <= spans[i * 4 + 1]; c++) list[fill[r * sgw + c]++] = i;
      I(L.SSTAMP, ns).fill(0);
    }
    this.wl = { L, cap, ns, nT, S, cells, still: [sgw, sgh, sCell, sminx, sminy] };
  }

  wasmSearch(u, q, gx, gy, o) {
    const K = this.K,
      w = this.world,
      v = o.v,
      om = Math.max(0.05, u.turnRate || 0.5),
      acc = Math.max(1, u.accel || 20),
      dec = u.deceleration || acc * 1.5;
    const N = Math.max(4, Math.round(K.rots / o.rotMult)),
      th = TAU / N;
    const dist0 = len(gx - u.x, gy - u.y);
    let D = K.xy * o.fwdMult;
    if (dist0 < 2 * D) D = Math.max(50, dist0 / 2);
    const step = v * Math.max(FRAME, D / v),
      cell = step / 1.5;
    const r = v / om,
      chord = 2 * r * Math.sin(th / 2),
      arcF = Math.cos(th / 2) * chord,
      arcS = Math.sin(th / 2) * chord,
      arcT = th / om;
    const slow = v * K.slowK,
      near = K.occR * (q.softRadius || u.radius || q.r) + r;
    const mapped =
      u.x >= w.min.x &&
      u.x <= w.max.x &&
      u.y >= w.min.y &&
      u.y <= w.max.y &&
      gx >= w.min.x &&
      gx <= w.max.x &&
      gy >= w.min.y &&
      gy <= w.max.y;
    const startS = u.speed,
      nearOff = near + (v - startS) ** 2 / (2 * dec) + 100;
    const turns = [],
      run = Math.max(q.r, (v * v) / (2 * dec));
    for (const side of [1, -1])
      for (let k = 1; k <= 18; k++) {
        const h = u.heading + (side * k * 10 * Math.PI) / 180,
          bx = u.x + Math.cos(h) * run,
          by = u.y + Math.sin(h) * run;
        if (!(this.sweep(u, q, u.x, u.y, bx, by, 0, run / v, true) & (STILL | FIELD))) {
          turns.push(h);
          break;
        }
      }
    const { ex, mem } = this.wasm,
      { L, cap, ns, nT, S } = this.wl;
    const P = new Float64Array(mem.buffer, L.P, 80);
    P.set([
      u.x,
      u.y,
      gx,
      gy,
      u.heading,
      q.ax,
      q.sd,
      q.r,
      ns,
      nT,
      S,
      this.igw,
      this.igh,
      this.iB,
      FRAME,
      this.trackingInterval,
      TCELL,
      w.min.x,
      w.min.y,
      w.max.x,
      w.max.y,
      v,
      om,
      acc,
      dec,
      N,
      th,
      step,
      cell,
      r,
      arcF,
      arcS,
      arcT,
      slow,
      near,
      K.waitDist,
      K.waitCost,
      Math.min(o.maxExp, cap - 80),
      o.soft ? STILL : STILL | FIELD,
      this.shipCost,
      K.offMap,
      o.w,
      o.cutoff,
      mapped ? 1 : 0,
      startS,
      o.until && isFinite(o.until) ? o.until : 0,
      turns.length,
      turns[0] || 0,
      turns[1] || 0,
      FRAME,
      dist0,
      nearOff,
      this.stillQ(q).sd,
      this.stillQ(q).r,
      o.face !== undefined ? 1 : 0,
      o.face ?? 0,
      slow / om,
      K.alignK ?? 0.6,
      K.matchFace ?? (10 * Math.PI) / 180,
      K.pen180 ?? 1.5
    ]);
    P[69] = this.intervalAge;
    P.set(this.wl.still, 70);
    const found = ex.search();
    const R = new Float64Array(mem.buffer, L.P, 80);
    this.dbg = { pops: R[60], pushed: R[61], best: R[62], op4: R[64], op4hard: R[65], farthestTravelled: R[67], N, D: step };
    const buf = mem.buffer,
      NX = new Float64Array(buf, L.NX, cap),
      NY = new Float64Array(buf, L.NY, cap),
      NH = new Float64Array(buf, L.NH, cap),
      NT = new Float64Array(buf, L.NT, cap),
      NS = new Float64Array(buf, L.NS, cap),
      NOP = new Int32Array(buf, L.NOP, cap),
      NP = new Int32Array(buf, L.NP, cap);
    return found < 0
      ? null
      : routeOf(
          NX,
          NY,
          NS,
          NT,
          NH,
          NOP,
          NP,
          found,
          this.world.time,
          o.face !== undefined ? { gx, gy, face: o.face, rs: slow / om } : null, th
        );
  }

  room(cap) {
    if (this.cap >= cap) return;
    const n = 1 << Math.ceil(Math.log2(cap + 16));
    this.cap = n;
    this.NX = new Float64Array(n);
    this.NY = new Float64Array(n);
    this.NH = new Float64Array(n);
    this.NT = new Float64Array(n);
    this.NS = new Float64Array(n);
    this.NG = new Float64Array(n);
    this.NF = new Float64Array(n);
    this.NOP = new Int8Array(n);
    this.NP = new Int32Array(n);
    this.NK = new Int32Array(n);
    this.HEAP = new Int32Array(n);
    const hs = n * 2;
    this.HMASK = hs - 1;
    this.HKEY = new Int32Array(hs);
    this.HGEN = new Int32Array(hs);
    this.HVAL = new Float64Array(hs);
    this.HSHUT = new Uint8Array(hs);
    this.hgen = 0;
  }

  search(u, q, gx, gy, o) {
    if (this.wasm && this.wl) return this.wasmSearch(u, q, gx, gy, o);
    const K = this.K,
      w = this.world,
      v = o.v,
      om = Math.max(0.05, u.turnRate || 0.5),
      acc = Math.max(1, u.accel || 20),
      dec = u.deceleration || acc * 1.5;
    const N = Math.max(4, Math.round(K.rots / o.rotMult)),
      th = TAU / N;
    const dist0 = len(gx - u.x, gy - u.y);
    let D = K.xy * o.fwdMult;
    if (dist0 < 2 * D) D = Math.max(50, dist0 / 2);
    const step = v * Math.max(FRAME, D / v),
      cell = step / 1.5;
    const r = v / om,
      chord = 2 * r * Math.sin(th / 2),
      arcF = Math.cos(th / 2) * chord,
      arcS = Math.sin(th / 2) * chord,
      arcT = th / om;
    const slow = v * K.slowK;
    const near = K.occR * (q.softRadius || u.radius || q.r) + r;
    const face = o.face,
      faced = face !== undefined,
      rs = slow / om,
      alignK = K.alignK ?? 0.6,
      pen180 = K.pen180 ?? 1.5,
      matchFace = K.matchFace ?? (10 * Math.PI) / 180,
      TT = [0, 0, 0];
    const est = (op, x, y, h) => {
      if (!faced) return len(gx - x, gy - y);
      if (op === 11 || op === 12 || op === 15 || op === 16) {
        arrivalTangent(x, y, h, gx, gy, face, rs, op === 11 || op === 15, TT);
        return TT[2] * rs * (TT[2] > Math.PI ? pen180 : 1) + len(x - TT[0], y - TT[1]) * alignK;
      }
      return alignK * len(gx - x, gy - y);
    };
    const minX = w.min.x,
      maxX = w.max.x,
      minY = w.min.y,
      maxY = w.max.y;
    const mapped = u.x >= minX && u.x <= maxX && u.y >= minY && u.y <= maxY && gx >= minX && gx <= maxX && gy >= minY && gy <= maxY;
    const ux = u.x,
      uy = u.y,
      gcx = Math.floor((gx - ux) / cell),
      gcy = Math.floor((gy - uy) / cell);
    this.room(Math.ceil(o.maxExp) + 64);
    const NX = this.NX,
      NY = this.NY,
      NH = this.NH,
      NT = this.NT,
      NS = this.NS,
      NG = this.NG,
      NF = this.NF,
      NOP = this.NOP,
      NP = this.NP,
      NK = this.NK,
      HEAP = this.HEAP;
    const HMASK = this.HMASK,
      HKEY = this.HKEY,
      HGEN = this.HGEN,
      HVAL = this.HVAL,
      HSHUT = this.HSHUT,
      gen = ++this.hgen;
    const slotOf = key => {
      const mixed = Math.imul(key, 0x9e3779b1);
      let i = (mixed ^ (mixed >>> 16)) & HMASK;
      while (HGEN[i] === gen && HKEY[i] !== key) i = (i + 1) & HMASK;
      return i;
    };
    let count = 0,
      hn = 0,
      pushed = 0;
    const heapPush = id => {
      let i = hn++;
      const f = NF[id];
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (NF[HEAP[p]] <= f) break;
        HEAP[i] = HEAP[p];
        i = p;
      }
      HEAP[i] = id;
    };
    const heapPop = () => {
      const top = HEAP[0],
        last = HEAP[--hn];
      if (hn) {
        const f = NF[last];
        let i = 0;
        for (;;) {
          let c = i * 2 + 1;
          if (c >= hn) break;
          if (c + 1 < hn && NF[HEAP[c + 1]] < NF[HEAP[c]]) c++;
          if (NF[HEAP[c]] >= f) break;
          HEAP[i] = HEAP[c];
          i = c;
        }
        HEAP[i] = last;
      }
      return top;
    };
    const dbg = (this.dbg = { pops: 0, op4: 0, op4hard: 0, best: Infinity, farthestTravelled: 0, N: 0, D: 0 });
    const startS = u.speed,
      nearOff = near + (v - startS) ** 2 / (2 * dec) + 100;
    NX[0] = ux;
    NY[0] = uy;
    NH[0] = u.heading;
    NOP[0] = -1;
    NT[0] = 0;
    NS[0] = startS;
    NP[0] = -1;
    NG[0] = 0;
    NF[0] = est(-1, ux, uy, u.heading) / v;
    NK[0] = -1;
    count = 1;
    heapPush(0);
    const turns = [];
    const run = Math.max(q.r, (v * v) / (2 * dec));
    for (const side of [1, -1])
      for (let k = 1; k <= 18; k++) {
        const h = u.heading + (side * k * 10 * Math.PI) / 180,
          bx = ux + Math.cos(h) * run,
          by = uy + Math.sin(h) * run;
        if (!(this.sweep(u, q, ux, uy, bx, by, 0, run / v, true) & (STILL | FIELD))) {
          turns.push(h);
          break;
        }
      }
    const maxExp = o.maxExp,
      hardMask = o.soft ? STILL : STILL | FIELD,
      shipCost = this.shipCost,
      offMap = K.offMap,
      ow = o.w,
      cutoff = o.cutoff;
    const add = (n, op, x, y, h, dt, s, mult) => {
      if (pushed > maxExp || dt < 0) return;
      let cost = dt * mult;
      const from = len(NX[n] - ux, NY[n] - uy);
      const jump = op === 4 || op === 15 || op === 16;
      if (x < minX || x > maxX || y < minY || y > maxY) {
        if (mapped && (jump || from > nearOff)) return;
        cost *= offMap;
      }
      // Preserve goal diagnostics and compare again after any obstacle penalty.
      let key = -1, slot = -1;
      if (op === 0 || op === 2 || op === 3 || op === 4) {
        const headingBin = Math.floor(((((h % TAU) + TAU) % TAU) / TAU) * N);
        key = ((Math.floor((x - ux) / cell) + 2048) * 4096 + (Math.floor((y - uy) / cell) + 2048)) * 64 + headingBin;
        slot = slotOf(key);
        if (op !== 4 && HGEN[slot] === gen) {
          if (HSHUT[slot] || (shipCost >= 1 && cost >= 0 && HVAL[slot] <= NG[n] + cost)) return;
        }
      }
      const t0 = NT[n],
        bits = this.sweep(u, q, NX[n], NY[n], x, y, t0, t0 + dt);
      if (bits & hardMask && (jump || from > near)) {
        if (op === 4) dbg.op4hard++;
        return;
      }
      if (op === 4) dbg.op4++;
      if (bits) cost *= shipCost;
      const g = NG[n] + cost;
      if (slot >= 0) {
        if (HGEN[slot] === gen) {
          if (HSHUT[slot] || HVAL[slot] <= g) return;
        } else {
          HGEN[slot] = gen;
          HKEY[slot] = key;
          HSHUT[slot] = 0;
        }
        HVAL[slot] = g;
      }
      if (count >= this.cap) return;
      pushed++;
      const id = count++,
        t = t0 + dt,
        travelled = t * v,
        wh = ow > 1 && travelled < cutoff ? ow : 1;
      if (travelled > dbg.farthestTravelled) dbg.farthestTravelled = travelled;
      NX[id] = x;
      NY[id] = y;
      NH[id] = h;
      NOP[id] = op;
      NT[id] = t;
      NS[id] = s;
      NP[id] = n;
      NG[id] = g;
      NK[id] = key;
      NF[id] = g + (wh * est(op, x, y, h)) / v;
      heapPush(id);
    };
    let found = -1;
    const until = o.until;
    while (hn && pushed <= maxExp) {
      if ((dbg.pops & 255) === 255 && until && performance.now() > until) break;
      const n = heapPop();
      dbg.pops++;
      const nx = NX[n],
        ny = NY[n],
        nh = NH[n],
        ns = NS[n],
        nop = NOP[n];
      const dGoal = len(gx - nx, gy - ny);
      if (dGoal < dbg.best) dbg.best = dGoal;
      if (
        (faced ? n > 0 && Math.abs(wrap(nh - face)) < matchFace : nop === 4) &&
        Math.floor((nx - ux) / cell) === gcx &&
        Math.floor((ny - uy) / cell) === gcy
      ) {
        found = n;
        break;
      }
      if (NK[n] >= 0) {
        const sl = slotOf(NK[n]);
        if (HGEN[sl] === gen) {
          if (HSHUT[sl]) continue;
          HSHUT[sl] = 1;
        }
      }
      const full = Math.abs(ns - v) < acc / 30,
        isSlow = Math.abs(ns - slow) < acc / 30,
        ch = Math.cos(nh),
        sh = Math.sin(nh);
      if (nop === 6) {
        if (isSlow) add(n, 7, nx + ch * K.waitDist, ny + sh * K.waitDist, nh, K.waitDist / slow, slow, K.waitCost);
        continue;
      }
      if (nop === 7) {
        add(n, 7, nx + ch * K.waitDist, ny + sh * K.waitDist, nh, K.waitDist / slow, slow, K.waitCost);
        const dd = (v * v - ns * ns) / (2 * acc);
        add(n, 5, nx + ch * dd, ny + sh * dd, nh, (v - ns) / acc, v, 1);
        continue;
      }
      if (faced && nop >= 11) {
        if (nop === 11 || nop === 12) this.faceJump(add, n, nop + 4, nx, ny, nh, ns, slow, acc, dec, alignK, gx, gy, face, rs, TT);
        else if (nop === 15 || nop === 16) {
          arrivalTangent(nx, ny, nh, gx, gy, face, rs, nop === 15, TT);
          add(n, 17, gx, gy, face, (TT[2] * rs) / slow, slow, slow / v);
        }
        continue;
      }
      if (nop === 1) add(n, 4, gx, gy, nh, dGoal / v, v, 0.98);
      if (full) {
        const L = Math.min(dGoal, step);
        if (L > 1) add(n, 0, nx + ch * L, ny + sh * L, nh, L / v, v, 1);
        const phi = wrap(Math.atan2(gy - ny, gx - nx) - nh);
        if (faced)
          // Only a leg that has turned towards the arrival bend is followed by the run onto it.
          for (let side = 0; side < 2; side++) {
            arrivalTangent(nx, ny, nh, gx, gy, face, rs, side === 0, TT);
            const y = Math.atan2(TT[1] - ny, TT[0] - nx),
              dif = Math.abs(wrap(y - nh));
            if (dif <= th && dif >= 0.01) {
              const dq = len(TT[0] - nx, TT[1] - ny),
                dd = dq > step ? step : dq;
              // Too short for the turn onto it, or no such leg from inside the bend.
              if (4 * dif * v > 1.1 * om * dd) continue;
              add(n, 11 + side, nx + Math.cos(y) * dd, ny + Math.sin(y) * dd, y, dd / v, v, alignK);
            }
          }
        else if (Math.abs(phi) <= th && nop !== 1) {
          // Leave the turning circle on the tangent to the goal. A point inside
          // the circle cannot be reached with this turn and a straight leg.
          const side = phi < 0 ? -1 : 1;
          const offsetX = gx - (nx - sh * r * side);
          const offsetY = gy - (ny + ch * r * side);
          const square = offsetX * offsetX + offsetY * offsetY - r * r;
          if (square > 0) {
            const straight = Math.sqrt(square);
            const forwardX = offsetX * straight - side * r * offsetY;
            const forwardY = offsetY * straight + side * r * offsetX;
            const scale = straight / (square + r * r);
            const heading = phi === 0 ? nh : Math.atan2(forwardY, forwardX);
            const angle = Math.abs(wrap(heading - nh));
            const x = phi === 0 ? nx : gx - scale * forwardX;
            const y = phi === 0 ? ny : gy - scale * forwardY;
            add(n, 1, x, y, heading, angle / om, v, 0.99);
          }
        }
        const tm = 1 + 0.5 / Math.max(1, dGoal / 400);
        add(n, 2, nx + ch * arcF - sh * arcS, ny + sh * arcF + ch * arcS, nh + th, arcT, v, tm);
        add(n, 3, nx + ch * arcF + sh * arcS, ny + sh * arcF - ch * arcS, nh - th, arcT, v, tm);
        const dd = (v * v - slow * slow) / (2 * dec);
        add(n, 6, nx + ch * dd, ny + sh * dd, nh, (v - slow) / dec, slow, 1);
      } else {
        const rate = ns > v ? dec : acc;
        const distance = Math.abs(v * v - ns * ns) / (2 * rate);
        add(n, 5, nx + ch * distance, ny + sh * distance, nh, Math.abs(v - ns) / rate, v, 1);
      }
      if (n === 0)
        for (let i = 0; i < turns.length; i++) {
          const dh = Math.abs(wrap(turns[i] - nh));
          add(n, 8 + i, nx, ny, turns[i], dh / om, 0, 1);
        }
    }
    dbg.pushed = pushed;
    dbg.N = N;
    dbg.D = step;
    return found < 0 ? null : routeOf(NX, NY, NS, NT, NH, NOP, NP, found, this.world.time, faced ? { gx, gy, face, rs } : null, th);
  }

  faceJump(add, n, op, nx, ny, nh, ns, slow, acc, dec, alignK, gx, gy, face, rs, TT) {
    arrivalTangent(nx, ny, nh, gx, gy, face, rs, op === 15, TT);
    const d = len(TT[0] - nx, TT[1] - ny);
    add(n, op, TT[0], TT[1], nh, speedTime(ns, slow, d, acc, dec), slow, alignK);
  }
}
