@external("env", "now") declare function now(): f64;
@external("env", "cos") declare function jcos(x: f64): f64;
@external("env", "sin") declare function jsin(x: f64): f64;
@external("env", "atan2") declare function jatan2(y: f64, x: f64): f64;
@external("env", "acos") declare function jacos(x: f64): f64;

const MOVING: i32 = 1,
  STILL: i32 = 2,
  FIELD: i32 = 4;
const TAU: f64 = Math.PI * 2;

let P: usize = 0;
let SX: usize = 0,
  SY: usize = 0,
  SDX: usize = 0,
  SDY: usize = 0,
  SAX: usize = 0,
  SSD: usize = 0,
  SR: usize = 0,
  SF: usize = 0;
let forwardOffset: usize = 0, lateralOffset: usize = 0;
let TX: usize = 0,
  TY: usize = 0,
  TDX: usize = 0,
  TDY: usize = 0;
let THEAD: usize = 0,
  TLIST: usize = 0,
  TSTAMP: usize = 0;
let TAX: usize = 0,
  TSD: usize = 0,
  TR: usize = 0;
let NX: usize = 0,
  NY: usize = 0,
  NH: usize = 0,
  NT: usize = 0,
  NS: usize = 0,
  NG: usize = 0,
  NF: usize = 0;
let NOP: usize = 0,
  NP: usize = 0,
  NK: usize = 0,
  HEAP: usize = 0;
let HKEY: usize = 0,
  HGEN: usize = 0,
  HSHUT: usize = 0;
let HVAL: usize = 0;
let SHEAD: usize = 0,
  SLIST: usize = 0,
  SSTAMP: usize = 0,
  SCAND: usize = 0;
let sgw: i32 = 0,
  sgh: i32 = 0,
  srun: i32 = 0,
  sCell: f64 = 0,
  sminx: f64 = 0,
  sminy: f64 = 0;
let HMASK: i32 = 0,
  CAP: i32 = 0,
  gen: i32 = 0,
  irun: i32 = 0;

@inline function f(a: usize, i: i32): f64 {
  return load<f64>(a + ((<usize>i) << 3));
}
@inline function fs(a: usize, i: i32, v: f64): void {
  store<f64>(a + ((<usize>i) << 3), v);
}
@inline function g32(a: usize, i: i32): f32 {
  return load<f32>(a + ((<usize>i) << 2));
}
@inline function ii(a: usize, i: i32): i32 {
  return load<i32>(a + ((<usize>i) << 2));
}
@inline function is(a: usize, i: i32, v: i32): void {
  store<i32>(a + ((<usize>i) << 2), v);
}

export function setup(table: usize, hmask: i32, cap: i32): void {
  P = <usize>ii(table, 0);
  SX = <usize>ii(table, 1);
  SY = <usize>ii(table, 2);
  SDX = <usize>ii(table, 3);
  SDY = <usize>ii(table, 4);
  SAX = <usize>ii(table, 5);
  SSD = <usize>ii(table, 6);
  SR = <usize>ii(table, 7);
  SF = <usize>ii(table, 8);
  TX = <usize>ii(table, 9);
  TY = <usize>ii(table, 10);
  TDX = <usize>ii(table, 11);
  TDY = <usize>ii(table, 12);
  THEAD = <usize>ii(table, 13);
  TLIST = <usize>ii(table, 14);
  TSTAMP = <usize>ii(table, 15);
  TAX = <usize>ii(table, 16);
  TSD = <usize>ii(table, 17);
  TR = <usize>ii(table, 18);
  NX = <usize>ii(table, 19);
  NY = <usize>ii(table, 20);
  NH = <usize>ii(table, 21);
  NT = <usize>ii(table, 22);
  NS = <usize>ii(table, 23);
  NG = <usize>ii(table, 24);
  NF = <usize>ii(table, 25);
  NOP = <usize>ii(table, 26);
  NP = <usize>ii(table, 27);
  NK = <usize>ii(table, 28);
  HEAP = <usize>ii(table, 29);
  HKEY = <usize>ii(table, 30);
  HGEN = <usize>ii(table, 31);
  HSHUT = <usize>ii(table, 32);
  HVAL = <usize>ii(table, 33);
  SHEAD = <usize>ii(table, 34);
  SLIST = <usize>ii(table, 35);
  SSTAMP = <usize>ii(table, 36);
  SCAND = <usize>ii(table, 37);
  forwardOffset = <usize>ii(table, 38);
  lateralOffset = <usize>ii(table, 39);
  HMASK = hmask;
  CAP = cap;
}

let ux: f64 = 0,
  uy: f64 = 0,
  gx: f64 = 0,
  gy: f64 = 0,
  uh: f64 = 0,
  qax: f64 = 0,
  qsd: f64 = 0,
  qr: f64 = 0,
  sqsd: f64 = 0,
  sqr: f64 = 0;
let nStill: i32 = 0,
  nT: i32 = 0,
  S: i32 = 0,
  gw: i32 = 0,
  gh: i32 = 0,
  B: i32 = 0;
let frameSeconds: f64 = 0,
  TB: f64 = 0,
  TCELL: f64 = 0,
  wminx: f64 = 0,
  wminy: f64 = 0,
  wmaxx: f64 = 0,
  wmaxy: f64 = 0;

@inline function reach(ax: f64, sd: f64, dx: f64, dy: f64, ux_: f64, uy_: f64): f64 {
  const c = ux_ * dx + uy_ * dy,
    c2 = c * c;
  return c2 * ax + (1 - c2) * sd;
}

function touch(
  qdx: f64,
  qdy: f64,
  ax: f64,
  ay: f64,
  bx: f64,
  by: f64,
  eax: f64,
  esd: f64,
  edx: f64,
  edy: f64,
  ex0: f64,
  ey0: f64,
  ex1: f64,
  ey1: f64,
  enter: f64 = 0,
  leave: f64 = 1
): bool {
  const px = ax - ex0,
    py = ay - ey0,
    qx = bx - ex1,
    qy = by - ey1;
  let d0 = Math.sqrt(px * px + py * py);
  if (d0 == 0) d0 = 1;
  let d1 = Math.sqrt(qx * qx + qy * qy);
  if (d1 == 0) d1 = 1;
  const R0 = reach(eax, esd, edx, edy, px / d0, py / d0) + reach(qax, qsd, qdx, qdy, px / d0, py / d0);
  const R1 = reach(eax, esd, edx, edy, qx / d1, qy / d1) + reach(qax, qsd, qdx, qdy, qx / d1, qy / d1);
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

function stillBits(i: i32, qdx: f64, qdy: f64, ax: f64, ay: f64, bx: f64, by: f64): i32 {
  const obstacle = f(SF, i);
  const field = obstacle == 1;
  const ex = f(SX, i),
    ey = f(SY, i),
    R = (obstacle == 2 ? sqr : qr) + f(SR, i);
  const px = ax - ex,
    py = ay - ey,
    vx = bx - ax,
    vy = by - ay,
    vv = vx * vx + vy * vy;
  let k = vv > 1e-9 ? -(px * vx + py * vy) / vv : 0.0;
  k = k < 0 ? 0 : k > 1 ? 1 : k;
  const cx = px + vx * k,
    cy = py + vy * k;
  if (cx * cx + cy * cy > R * R) return 0;
  let hit = false;
  if (field) hit = touch(qdx, qdy, ax, ay, bx, by, f(SAX, i), f(SSD, i), 1, 0, ex, ey, ex, ey);
  else {
    const keep = qsd;
    if (obstacle == 2) qsd = sqsd;
    hit = touch(qdx, qdy, ax, ay, bx, by, f(SAX, i), f(SSD, i), f(SDX, i), f(SDY, i), ex, ey, ex, ey);
    qsd = keep;
  }
  return hit ? (field ? FIELD : STILL) : 0;
}

@inline function scol(x: f64): i32 {
  const c = <i32>Math.floor((x - sminx) / sCell);
  return c < 0 ? 0 : c > sgw - 1 ? sgw - 1 : c;
}

@inline function srow(y: f64): i32 {
  const c = <i32>Math.floor((y - sminy) / sCell);
  return c < 0 ? 0 : c > sgh - 1 ? sgh - 1 : c;
}

function readStillGrid(): void {
  sgw = <i32>f(P, 70);
  sgh = <i32>f(P, 71);
  sCell = f(P, 72);
  sminx = f(P, 73);
  sminy = f(P, 74);
}

function sweep(ax: f64, ay: f64, bx: f64, by: f64, t0: f64, t1: f64, costOnly: bool = false): i32 {
  let bits: i32 = 0;
  let qdx = bx - ax,
    qdy = by - ay;
  const ql = Math.sqrt(qdx * qdx + qdy * qdy);
  if (ql > 1e-3) {
    qdx /= ql;
    qdy /= ql;
  } else {
    qdx = jcos(uh);
    qdy = jsin(uh);
  }
  const pad = Math.max(qr, sqr);
  const minx = Math.min(ax, bx) - pad,
    maxx = Math.max(ax, bx) + pad,
    miny = Math.min(ay, by) - pad,
    maxy = Math.max(ay, by) + pad;
  if (sgw > 0) {
    const run = ++srun;
    let n: i32 = 0;
    const x0 = scol(minx),
      x1 = scol(maxx),
      y0 = srow(miny),
      y1 = srow(maxy);
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const c = cy * sgw + cx;
        for (let j = ii(SHEAD, c), e = ii(SHEAD, c + 1); j < e; j++) {
          const i = ii(SLIST, j);
          if (ii(SSTAMP, i) == run) continue;
          is(SSTAMP, i, run);
          // Search costs only distinguish a blocked step from a penalized
          // step. A hard blocker settles the result in any visitation order.
          if (costOnly) {
            bits |= stillBits(i, qdx, qdy, ax, ay, bx, by);
            if (bits & hardMask) return bits;
            continue;
          }
          let at = n++;
          while (at > 0 && ii(SCAND, at - 1) > i) {
            is(SCAND, at, ii(SCAND, at - 1));
            at--;
          }
          is(SCAND, at, i);
        }
      }
    for (let m = 0; m < n; m++) {
      bits |= stillBits(ii(SCAND, m), qdx, qdy, ax, ay, bx, by);
      if (bits & STILL) break;
    }
  } else
    for (let i = 0; i < nStill; i++) {
      bits |= stillBits(i, qdx, qdy, ax, ay, bx, by);
      if (bits & STILL) break;
    }
  if (!nT || (costOnly && (bits & hardMask) != 0)) return bits;
  const intervalAge = f(P, 69);
  t0 += intervalAge;
  t1 += intervalAge;
  if (t0 < 0 || t1 < t0) return bits;
  const interval = TB;
  let b0 = <i32>Math.floor(t0 / TB);
  if (b0 >= B) b0 = B - 1;
  let b1 = <i32>Math.floor(t1 / TB);
  if (b1 > B - 1) b1 = B - 1;
  // Split a long step at tracking boundaries. The same ship can move in
  // one interval and be parked in the next, so deduplicate per interval.
  const duration = t1 - t0;
  for (let b = b0; b <= b1; b++) {
    const start = b * interval;
    const first = b === b0 ? t0 : start + frameSeconds;
    if (first > t1) break;
    const last = Math.min(t1, start + interval);
    const from = duration > 0 ? (first - t0) / duration : 0;
    const to = duration > 0 ? (last - t0) / duration : 1;
    const startX = ax + (bx - ax) * from, startY = ay + (by - ay) * from;
    const endX = ax + (bx - ax) * to, endY = ay + (by - ay) * to;
    let c0 = <i32>Math.floor((Math.min(startX, endX) - qr - wminx) / TCELL) + 1;
    if (c0 < 0) c0 = 0;
    let c1 = <i32>Math.floor((Math.max(startX, endX) + qr - wminx) / TCELL) + 1;
    if (c1 > gw - 1) c1 = gw - 1;
    let r0 = <i32>Math.floor((Math.min(startY, endY) - qr - wminy) / TCELL) + 1;
    if (r0 < 0) r0 = 0;
    let r1 = <i32>Math.floor((Math.max(startY, endY) + qr - wminy) / TCELL) + 1;
    if (r1 > gh - 1) r1 = gh - 1;
    const enter = Math.min(1, Math.max(0, (t0 - start) / interval)), leave = Math.min(1, (t1 - start) / interval);
    const run = ++irun;
    let hit: i32 = 0;
    for (let cy = r0; cy <= r1; cy++)
      for (let cx = c0; cx <= c1; cx++) {
        const c = (b * gh + cy) * gw + cx;
        for (let i = ii(THEAD, c), e = ii(THEAD, c + 1); i < e; i++) {
          const k = ii(TLIST, i);
          if (ii(TSTAMP, k) == run) continue;
          is(TSTAMP, k, run);
          const previous = k * S + b, current = previous + 1;
          let x = <f64>g32(TX, previous), y = <f64>g32(TY, previous);
          const dx = <f64>g32(TX, current) - x, dy = <f64>g32(TY, current) - y;
          const stationary = dx === 0 && dy === 0;
          const kind = stationary ? STILL : MOVING;
          if (hit & kind) continue;
          if (forwardOffset) {
            const forward = f(forwardOffset, k), lateral = f(lateralOffset, k);
            const facingX = <f64>g32(TDX, current), facingY = <f64>g32(TDY, current);
            x = x + forward * facingX - lateral * facingY;
            y = y + forward * facingY + lateral * facingX;
          }
          const ex0 = x + dx * enter, ey0 = y + dy * enter;
          const ex1 = x + dx * leave, ey1 = y + dy * leave;
          const px = startX - ex0, py = startY - ey0;
          const vx = endX - ex1 - px, vy = endY - ey1 - py;
          const squared = vx * vx + vy * vy;
          const fraction = squared > 1e-9 ? Math.max(0, Math.min(1, -(px * vx + py * vy) / squared)) : 0;
          const reach = qr + f(TR, k);
          const closestX = px + vx * fraction, closestY = py + vy * fraction;
          if (closestX * closestX + closestY * closestY > reach * reach) continue;
          if (touch(qdx, qdy, startX, startY, endX, endY, f(TAX, k), f(TSD, k), <f64>g32(TDX, current), <f64>g32(TDY, current), x, y, x + dx, y + dy, enter, leave)) {
            if (costOnly && stationary) return bits | STILL;
            hit |= kind;
            if (hit === (STILL | MOVING)) return bits | hit;
          }
        }
      }
    if (hit) return bits | hit;
  }
  return bits;
}

@inline function wrap(a: f64): f64 {
  a %= TAU;
  return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a;
}

let faced: bool = false,
  face: f64 = 0,
  rs: f64 = 0,
  alignK: f64 = 0,
  matchFace: f64 = 0,
  pen180: f64 = 0,
  TQX: f64 = 0,
  TQY: f64 = 0,
  TQA: f64 = 0;

function arrival(px: f64, py: f64, h: f64, left: bool): void {
  if (px == gx && py == gy) {
    TQX = px;
    TQY = py;
    TQA = Math.abs(wrap(h - face));
    return;
  }
  const fc = jcos(face),
    fsn = jsin(face),
    cx = left ? gx - fsn * rs : gx + fsn * rs,
    cy = left ? gy + fc * rs : gy - fc * rs;
  const ex = px - cx,
    ey = py - cy,
    d = Math.sqrt(ex * ex + ey * ey),
    m = rs > d ? rs : d,
    tl = Math.sqrt(m * m - rs * rs);
  let beta = jacos(m > 0 ? Math.min(1, tl / m) : 1);
  if (left) beta = -beta;
  let ux = cx - px,
    uy = cy - py;
  let l = Math.sqrt(ux * ux + uy * uy);
  if (l == 0) l = 1;
  ux /= l;
  uy /= l;
  const cb = jcos(beta),
    sb = jsin(beta),
    qx = px + (ux * cb - uy * sb) * tl,
    qy = py + (ux * sb + uy * cb) * tl;
  let ax = qx - cx,
    ay = qy - cy,
    bx = gx - cx,
    by = gy - cy;
  let la = Math.sqrt(ax * ax + ay * ay),
    lb = Math.sqrt(bx * bx + by * by);
  if (la == 0) la = 1;
  if (lb == 0) lb = 1;
  ax /= la;
  ay /= la;
  bx /= lb;
  by /= lb;
  let ang = jacos(Math.max(-1, Math.min(1, bx * ax + by * ay)));
  const sg: f64 = left ? -1 : 1;
  if (sg * (by * ax - bx * ay) > 0) ang = TAU - ang;
  TQX = qx;
  TQY = qy;
  TQA = ang;
}

function est(op: i32, x: f64, y: f64, h: f64): f64 {
  const ddx = gx - x,
    ddy = gy - y;
  if (!faced) return Math.sqrt(ddx * ddx + ddy * ddy);
  if (op == 11 || op == 12 || op == 15 || op == 16) {
    arrival(x, y, h, op == 11 || op == 15);
    const rx = x - TQX,
      ry = y - TQY;
    return TQA * rs * (TQA > Math.PI ? pen180 : 1) + Math.sqrt(rx * rx + ry * ry) * alignK;
  }
  return alignK * Math.sqrt(ddx * ddx + ddy * ddy);
}

function speedTime(s0: f64, vt: f64, dist: f64): f64 {
  if (s0 == vt) return dist / Math.max(1e-6, s0);
  const A = vt < s0 ? dec : acc,
    reach = Math.abs(s0 * s0 - vt * vt) / (2 * A);
  if (dist > reach) return Math.abs(vt - s0) / A + (dist - reach) / Math.max(vt, s0);
  return Math.sqrt(2 * A * dist) / A;
}

function faceJump(n: i32, op: i32, nx: f64, ny: f64, nh: f64, ns: f64): void {
  arrival(nx, ny, nh, op == 15);
  const ex = TQX - nx,
    ey = TQY - ny;
  add(n, op, TQX, TQY, nh, speedTime(ns, slow, Math.sqrt(ex * ex + ey * ey)), slow, alignK);
}

let count: i32 = 0,
  hn: i32 = 0,
  pushed: i32 = 0;
let v: f64 = 0,
  om: f64 = 0,
  acc: f64 = 0,
  dec: f64 = 0,
  th: f64 = 0,
  step: f64 = 0,
  cell: f64 = 0,
  rr: f64 = 0,
  arcF: f64 = 0,
  arcS: f64 = 0,
  arcT: f64 = 0;
let slow: f64 = 0,
  near: f64 = 0,
  nearOff: f64 = 0,
  waitDist: f64 = 0,
  waitCost: f64 = 0,
  maxExp: f64 = 0,
  shipCost: f64 = 0,
  offMap: f64 = 0,
  ow: f64 = 0,
  cutoff: f64 = 0,
  farthestTravelled: f64 = 0;
let N: i32 = 0,
  hardMask: i32 = 0,
  mapped: bool = false,
  op4: i32 = 0,
  op4hard: i32 = 0;

function heapPush(id: i32): void {
  let i = hn++;
  const fv = f(NF, id);
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (f(NF, ii(HEAP, p)) <= fv) break;
    is(HEAP, i, ii(HEAP, p));
    i = p;
  }
  is(HEAP, i, id);
}
function heapPop(): i32 {
  const top = ii(HEAP, 0),
    last = ii(HEAP, --hn);
  if (hn) {
    const fv = f(NF, last);
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= hn) break;
      if (c + 1 < hn && f(NF, ii(HEAP, c + 1)) < f(NF, ii(HEAP, c))) c++;
      if (f(NF, ii(HEAP, c)) >= fv) break;
      is(HEAP, i, ii(HEAP, c));
      i = c;
    }
    is(HEAP, i, last);
  }
  return top;
}
@inline function slotOf(key: i32): i32 {
  // The high bits hold the X coordinate. Mix them in before masking.
  const mixed = key * <i32>0x9e3779b1;
  let i = (mixed ^ (mixed >>> 16)) & HMASK;
  while (ii(HGEN, i) == gen && ii(HKEY, i) != key) i = (i + 1) & HMASK;
  return i;
}

function add(n: i32, op: i32, x: f64, y: f64, h: f64, dt: f64, s: f64, mult: f64): void {
  if (<f64>pushed > maxExp || dt < 0) return;
  let cost = dt * mult;
  const sx = f(NX, n),
    sy = f(NY, n),
    from = Math.sqrt((sx - ux) * (sx - ux) + (sy - uy) * (sy - uy));
  const jump = op == 4 || op == 15 || op == 16;
  if (x < wminx || x > wmaxx || y < wminy || y > wmaxy) {
    if (mapped && (jump || from > nearOff)) return;
    cost *= offMap;
  }
  // A collision can only raise a nonnegative cost when the multiplier
  // is at least one. Discard already dominated states before sweeping.
  let key: i32 = -1, slot: i32 = -1;
  const parentCost = f(NG, n);
  if (op == 0 || op == 2 || op == 3 || op == 4) {
    const headingBin = <i32>Math.floor(((((h % TAU) + TAU) % TAU) / TAU) * <f64>N);
    key = ((<i32>Math.floor((x - ux) / cell) + 2048) * 4096 + (<i32>Math.floor((y - uy) / cell) + 2048)) * 64 + headingBin;
    slot = slotOf(key);
    if (op != 4 && ii(HGEN, slot) == gen) {
      if (ii(HSHUT, slot) || (shipCost >= 1 && cost >= 0 && f(HVAL, slot) <= parentCost + cost)) return;
    }
  }
  const t0 = f(NT, n),
    bits = sweep(sx, sy, x, y, t0, t0 + dt, true);
  if (bits & hardMask) {
    if (jump || from > near) {
      if (op == 4) op4hard++;
      return;
    }
  }
  if (op == 4) op4++;
  if (bits) cost *= shipCost;
  const gg = parentCost + cost;
  if (slot >= 0) {
    if (ii(HGEN, slot) == gen) {
      if (ii(HSHUT, slot) || f(HVAL, slot) <= gg) return;
    } else {
      is(HGEN, slot, gen);
      is(HKEY, slot, key);
      is(HSHUT, slot, 0);
    }
    fs(HVAL, slot, gg);
  }
  if (count >= CAP) return;
  pushed++;
  const id = count++,
    t = t0 + dt,
    travelled = t * v,
    wh = ow > 1 && travelled < cutoff ? ow : 1.0;
  if (travelled > farthestTravelled) farthestTravelled = travelled;
  fs(NX, id, x);
  fs(NY, id, y);
  fs(NH, id, h);
  is(NOP, id, op);
  fs(NT, id, t);
  fs(NS, id, s);
  is(NP, id, n);
  fs(NG, id, gg);
  is(NK, id, key);
  fs(NF, id, gg + (wh * est(op, x, y, h)) / v);
  heapPush(id);
}

export function search(): i32 {
  ux = f(P, 0);
  uy = f(P, 1);
  gx = f(P, 2);
  gy = f(P, 3);
  uh = f(P, 4);
  qax = f(P, 5);
  qsd = f(P, 6);
  qr = f(P, 7);
  sqsd = f(P, 52);
  sqr = f(P, 53);
  nStill = <i32>f(P, 8);
  nT = <i32>f(P, 9);
  S = <i32>f(P, 10);
  gw = <i32>f(P, 11);
  gh = <i32>f(P, 12);
  B = <i32>f(P, 13);
  frameSeconds = f(P, 14);
  TB = f(P, 15);
  TCELL = f(P, 16);
  wminx = f(P, 17);
  wminy = f(P, 18);
  wmaxx = f(P, 19);
  wmaxy = f(P, 20);
  readStillGrid();
  v = f(P, 21);
  om = f(P, 22);
  acc = f(P, 23);
  dec = f(P, 24);
  N = <i32>f(P, 25);
  th = f(P, 26);
  step = f(P, 27);
  cell = f(P, 28);
  rr = f(P, 29);
  arcF = f(P, 30);
  arcS = f(P, 31);
  arcT = f(P, 32);
  slow = f(P, 33);
  near = f(P, 34);
  waitDist = f(P, 35);
  waitCost = f(P, 36);
  maxExp = f(P, 37);
  hardMask = <i32>f(P, 38);
  shipCost = f(P, 39);
  offMap = f(P, 40);
  ow = f(P, 41);
  cutoff = f(P, 42);
  mapped = f(P, 43) != 0;
  const startS = f(P, 44),
    until = f(P, 45);
  const nTurns = <i32>f(P, 46),
    turn0 = f(P, 47),
    turn1 = f(P, 48),
    FRAME = f(P, 49),
    dist0 = f(P, 50);
  nearOff = f(P, 51);
  faced = f(P, 54) != 0;
  face = f(P, 55);
  rs = f(P, 56);
  alignK = f(P, 57);
  matchFace = f(P, 58);
  pen180 = f(P, 59);
  const gcx = <i32>Math.floor((gx - ux) / cell),
    gcy = <i32>Math.floor((gy - uy) / cell);
  gen++;
  count = 0;
  hn = 0;
  pushed = 0;
  op4 = 0;
  op4hard = 0;
  farthestTravelled = 0;
  fs(NX, 0, ux);
  fs(NY, 0, uy);
  fs(NH, 0, uh);
  is(NOP, 0, -1);
  fs(NT, 0, 0);
  fs(NS, 0, startS);
  is(NP, 0, -1);
  fs(NG, 0, 0);
  fs(NF, 0, est(-1, ux, uy, uh) / v);
  is(NK, 0, -1);
  count = 1;
  heapPush(0);
  let found: i32 = -1,
    best: f64 = Infinity,
    bestNode: i32 = -1,
    pops: i32 = 0;
  const wd = waitDist;
  while (hn && <f64>pushed <= maxExp) {
    if ((pops & 255) == 255 && until > 0 && now() > until) break;
    const n = heapPop();
    pops++;
    const nx = f(NX, n),
      ny = f(NY, n),
      nh = f(NH, n),
      ns = f(NS, n),
      nop = ii(NOP, n);
    const ddx = gx - nx,
      ddy = gy - ny,
      dGoal = Math.sqrt(ddx * ddx + ddy * ddy);
    if (dGoal < best) {
      best = dGoal;
      bestNode = n;
    }
    if (
      (faced ? n > 0 && Math.abs(wrap(nh - face)) < matchFace : nop == 4) &&
      <i32>Math.floor((nx - ux) / cell) == gcx &&
      <i32>Math.floor((ny - uy) / cell) == gcy
    ) {
      found = n;
      break;
    }
    const nk = ii(NK, n);
    if (nk >= 0) {
      const sl = slotOf(nk);
      if (ii(HGEN, sl) == gen) {
        if (ii(HSHUT, sl)) continue;
        is(HSHUT, sl, 1);
      }
    }
    const full = Math.abs(ns - v) < acc / 30,
      isSlow = Math.abs(ns - slow) < acc / 30,
      ch = jcos(nh),
      sh = jsin(nh);
    if (nop == 6) {
      if (isSlow) add(n, 7, nx + ch * wd, ny + sh * wd, nh, wd / slow, slow, waitCost);
      continue;
    }
    if (nop == 7) {
      add(n, 7, nx + ch * wd, ny + sh * wd, nh, wd / slow, slow, waitCost);
      const dd = (v * v - ns * ns) / (2 * acc);
      add(n, 5, nx + ch * dd, ny + sh * dd, nh, (v - ns) / acc, v, 1);
      continue;
    }
    if (faced && nop >= 11) {
      if (nop == 11 || nop == 12) faceJump(n, nop + 4, nx, ny, nh, ns);
      else if (nop == 15 || nop == 16) {
        arrival(nx, ny, nh, nop == 15);
        add(n, 17, gx, gy, face, (TQA * rs) / slow, slow, slow / v);
      }
      continue;
    }
    if (nop == 1) add(n, 4, gx, gy, nh, dGoal / v, v, 0.98);
    if (full) {
      const L = Math.min(dGoal, step);
      if (L > 1) add(n, 0, nx + ch * L, ny + sh * L, nh, L / v, v, 1);
      const phi = wrap(jatan2(gy - ny, gx - nx) - nh);
      if (faced) {
        // Only a leg that has turned towards the arrival bend is followed by the run onto it.
        for (let side: i32 = 0; side < 2; side++) {
          arrival(nx, ny, nh, side == 0);
          const yy = jatan2(TQY - ny, TQX - nx),
            dif = Math.abs(wrap(yy - nh));
          if (dif <= th && dif >= 0.01) {
            const qx = TQX - nx,
              qy = TQY - ny,
              dq = Math.sqrt(qx * qx + qy * qy),
              dd = dq > step ? step : dq;
            // Too short for the turn onto it, or no such leg from inside the bend.
            if (4 * dif * v > 1.1 * om * dd) continue;
            add(n, 11 + side, nx + jcos(yy) * dd, ny + jsin(yy) * dd, yy, dd / v, v, alignK);
          }
        }
      } else if (Math.abs(phi) <= th && nop != 1) {
        // Leave the turning circle on the tangent to the goal. A point inside
        // the circle cannot be reached with this turn and a straight leg.
        const side: f64 = phi < 0 ? -1 : 1;
        const offsetX = gx - (nx - sh * rr * side);
        const offsetY = gy - (ny + ch * rr * side);
        const square = offsetX * offsetX + offsetY * offsetY - rr * rr;
        if (square > 0) {
          const straight = Math.sqrt(square);
          const forwardX = offsetX * straight - side * rr * offsetY;
          const forwardY = offsetY * straight + side * rr * offsetX;
          const scale = straight / (square + rr * rr);
          const heading = phi === 0 ? nh : jatan2(forwardY, forwardX);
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
    if (n == 0) {
      if (nTurns > 0) add(n, 8, nx, ny, turn0, Math.abs(wrap(turn0 - nh)) / om, 0, 1);
      if (nTurns > 1) add(n, 9, nx, ny, turn1, Math.abs(wrap(turn1 - nh)) / om, 0, 1);
    }
  }
  fs(P, 60, <f64>pops);
  fs(P, 61, <f64>pushed);
  fs(P, 62, best);
  fs(P, 63, <f64>bestNode);
  fs(P, 64, <f64>op4);
  fs(P, 65, <f64>op4hard);
  fs(P, 66, <f64>count);
  fs(P, 67, farthestTravelled);
  return found;
}

export function sweepOnly(ax: f64, ay: f64, bx: f64, by: f64, t0: f64, t1: f64): i32 {
  ux = f(P, 0);
  uy = f(P, 1);
  uh = f(P, 4);
  qax = f(P, 5);
  qsd = f(P, 6);
  qr = f(P, 7);
  sqsd = f(P, 52);
  sqr = f(P, 53);
  nStill = <i32>f(P, 8);
  nT = <i32>f(P, 9);
  S = <i32>f(P, 10);
  gw = <i32>f(P, 11);
  gh = <i32>f(P, 12);
  B = <i32>f(P, 13);
  frameSeconds = f(P, 14);
  TB = f(P, 15);
  TCELL = f(P, 16);
  wminx = f(P, 17);
  wminy = f(P, 18);
  wmaxx = f(P, 19);
  wmaxy = f(P, 20);
  readStillGrid();
  return sweep(ax, ay, bx, by, t0, t1);
}
