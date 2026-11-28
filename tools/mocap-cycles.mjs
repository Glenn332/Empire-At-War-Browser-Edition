// Turns motion-capture clips in ASF/AMC form (the CMU Graphics Lab Motion Capture Database,
// mocap.cs.cmu.edu) into looping gait cycles for the Battlefront soldier rig.
//
//   node tools/mocap-cycles.mjs <folder with .asf/.amc files> [out.js]
//
// Each clip is cut into cycles from one left-foot touchdown to the next, the cycles are averaged
// into one loop, and the pelvis, chest and foot motion is written in the rig's body frame
// (forward -y, right -x, up +z) in units of leg length, with stride, speed and direction.

import fs from 'node:fs';
import path from 'node:path';

const CLIPS = [
  // name, file, gait, mocap subject
  ['walk_f', '136_20', 'walk'],
  ['walk_b', '136_25', 'walk'],
  ['walk_side', '69_50', 'walk'],
  ['walk_side_a', '141_33', 'walk'],
  ['walk_side_b', '143_40', 'walk'],
  ['walk_side_c', '111_26', 'walk'],
  ['walk_side_d', '113_18', 'walk'],
  ['walk_side_e', '69_42', 'walk'],
  ['walk_side_f', '69_48', 'walk'],
  ['run_f', '127_06', 'run'],
  ['shuffle_a', '78_29', 'run'],
  ['shuffle_b', '78_30', 'run'],
  ['crouch_f', '136_09', 'crouch'],
  ['crouch_b', '136_11', 'crouch'],
  ['crouch_side1', '139_14', 'crouch'],
  ['crouch_side2', '139_15', 'crouch']
];
const N = 40;

const dir = process.argv[2];
const out = process.argv[3] || path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../public/js/game/mocapclips.js');
if (!dir) {
  console.error('usage: node tools/mocap-cycles.mjs <mocap folder> [out.js]');
  process.exit(1);
}

// ---------- small math ----------
const deg = Math.PI / 180;
const m3mul = (a, b) => {
  const r = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return r;
};
const m3t = a => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
const m3v = (a, v) => [a[0] * v[0] + a[1] * v[1] + a[2] * v[2], a[3] * v[0] + a[4] * v[1] + a[5] * v[2], a[6] * v[0] + a[7] * v[1] + a[8] * v[2]];
const rx = t => [1, 0, 0, 0, Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t)];
const ry = t => [Math.cos(t), 0, Math.sin(t), 0, 1, 0, -Math.sin(t), 0, Math.cos(t)];
const rz = t => [Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t), 0, 0, 0, 1];
// Static x, then y, then z: R = Rz * Ry * Rx (the convention of the ASF/AMC format).
const euler = (x, y, z) => m3mul(rz(z * deg), m3mul(ry(y * deg), rx(x * deg)));
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
function m3quat(m) {
  const [a, b, c, d, e, f, g, h, i] = m,
    tr = a + e + i;
  let x, y, z, w;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = 0.25 * s;
    x = (h - f) / s;
    y = (c - g) / s;
    z = (d - b) / s;
  } else if (a > e && a > i) {
    const s = Math.sqrt(1 + a - e - i) * 2;
    w = (h - f) / s;
    x = 0.25 * s;
    y = (b + d) / s;
    z = (c + g) / s;
  } else if (e > i) {
    const s = Math.sqrt(1 + e - a - i) * 2;
    w = (c - g) / s;
    x = (b + d) / s;
    y = 0.25 * s;
    z = (f + h) / s;
  } else {
    const s = Math.sqrt(1 + i - a - e) * 2;
    w = (d - b) / s;
    x = (c + g) / s;
    y = (f + h) / s;
    z = 0.25 * s;
  }
  return [x, y, z, w];
}

// ---------- ASF / AMC ----------
function parseASF(text) {
  const bones = new Map(),
    children = new Map();
  let len = 1;
  const lines = text.split(/\r?\n/);
  let cur = null,
    sect = '',
    inLimits = false;
  for (const raw of lines) {
    const l = raw.trim();
    if (!l || l.startsWith('#')) continue;
    if (l.startsWith(':')) {
      sect = l.split(/\s+/)[0];
      continue;
    }
    const t = l.split(/\s+/);
    if (sect === ':units' && t[0] === 'length') len = +t[1];
    if (sect === ':bonedata') {
      if (t[0] === 'begin') cur = { dofs: [] };
      else if (t[0] === 'end') {
        bones.set(cur.name, cur);
        cur = null;
      } else if (cur) {
        if (t[0] === 'name') cur.name = t[1];
        else if (t[0] === 'direction') cur.dir = t.slice(1, 4).map(Number);
        else if (t[0] === 'length') cur.length = +t[1];
        else if (t[0] === 'axis') {
          cur.axis = t.slice(1, 4).map(Number);
          if ((t[4] || 'XYZ').toUpperCase() !== 'XYZ') throw new Error('axis order ' + t[4]);
        } else if (t[0] === 'dof') cur.dofs = t.slice(1).map(s => s.toLowerCase());
      }
    }
    if (sect === ':hierarchy' && t[0] !== 'begin' && t[0] !== 'end') children.set(t[0], t.slice(1));
  }
  for (const b of bones.values()) {
    b.C = euler(...b.axis);
    b.Ci = m3t(b.C);
  }
  return { bones, children, scale: 1 / len };
}

function parseAMC(text) {
  const frames = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l || l.startsWith('#') || l.startsWith(':')) continue;
    if (/^\d+$/.test(l)) {
      cur = new Map();
      frames.push(cur);
      continue;
    }
    const t = l.split(/\s+/);
    cur.set(t[0], t.slice(1).map(Number));
  }
  return frames;
}

// World rotation (rest = identity) and start/end point of every bone for one frame.
function fk(asf, f) {
  const out = new Map(),
    r = f.get('root');
  const rootR = euler(r[3], r[4], r[5]),
    rootP = [r[0], r[1], r[2]];
  out.set('root', { R: rootR, p0: rootP, p1: rootP });
  const walk = (name, parent) => {
    const b = asf.bones.get(name),
      v = f.get(name) || [],
      a = [0, 0, 0];
    b.dofs.forEach((d, i) => {
      a['xyz'.indexOf(d[1])] = v[i] || 0;
    });
    const R = m3mul(parent.R, m3mul(b.C, m3mul(euler(a[0], a[1], a[2]), b.Ci))),
      d = m3v(R, b.dir),
      p0 = parent.p1,
      p1 = [p0[0] + d[0] * b.length, p0[1] + d[1] * b.length, p0[2] + d[2] * b.length];
    const me = { R, p0, p1 };
    out.set(name, me);
    for (const c of asf.children.get(name) || []) walk(c, me);
  };
  for (const c of asf.children.get('root') || []) walk(c, out.get('root'));
  return out;
}

// ---------- cycles ----------
// Mocap frame is y-up and faces +z at rest with the left side on +x. The rig's body frame is
// z-up facing -y with the right side on -x: (left, up, forward) -> (x, -forward... ) below.
const toS = v => [v[0], -v[2], v[1]];
// Same change of basis for rotations: S = A * M * A^-1 with A = +90 degrees about x.
const A = rx(Math.PI / 2),
  Ai = m3t(A);
const rotS = M => m3mul(A, m3mul(M, Ai));

function cyclesOf(asf, frames, fps = 120) {
  const P = frames.map(f => fk(asf, f)),
    leg = asf.bones.get('lfemur').length + asf.bones.get('ltibia').length;
  // Floor from the lowest toe and heel points.
  const lows = P.map(p => Math.min(p.get('ltoes').p1[1], p.get('rtoes').p1[1], p.get('lfoot').p0[1], p.get('rfoot').p0[1])).sort((a, b) => a - b),
    floor = lows[Math.floor(lows.length * 0.05)];
  // Contacts: foot low and slow.
  // Each foot against its own lowest point (a crouched back foot stays on its toes, its heel up), and
  // slow against the body's own pace.
  const r0 = P[0].get('root').p0,
    r1 = P[P.length - 1].get('root').p0,
    pace = Math.hypot(r1[0] - r0[0], r1[2] - r0[2]) / leg / (P.length / fps);
  const contact = side => {
    const raw = P.map((p, i) => {
      const q = P[Math.max(0, i - 2)],
        r = P[Math.min(P.length - 1, i + 2)],
        a = p.get(side + 'foot').p0,
        h = Math.min(p.get(side + 'toes').p1[1], a[1], p.get(side + 'toes').p0[1]),
        v = Math.hypot(r.get(side + 'foot').p0[0] - q.get(side + 'foot').p0[0], r.get(side + 'foot').p0[2] - q.get(side + 'foot').p0[2]) / (4 / fps);
      return { h, v: v / leg };
    });
    const low = raw.map(c => c.h).sort((x, y) => x - y)[Math.floor(raw.length * 0.05)];
    return raw.map(c => ({ h: (c.h - low) / leg, v: c.v }));
  };
  const cL = contact('l'),
    cR = contact('r'),
    slow = Math.max(0.35, Math.min(1.2, pace * 0.45));
  const isDown = c => c.h < 0.07 && c.v < slow;
  const downs = [];
  for (let i = 1; i < P.length; i++) if (isDown(cL[i]) && !isDown(cL[i - 1])) downs.push(i);
  const cycles = [];
  for (let k = 0; k + 1 < downs.length; k++) {
    const a = downs[k],
      b = downs[k + 1],
      n = b - a;
    if (n < fps * 0.35 || n > fps * 2.2) continue;
    const r0 = P[a].get('root').p0,
      r1 = P[b].get('root').p0,
      disp = [r1[0] - r0[0], r1[2] - r0[2]],
      dist = Math.hypot(disp[0], disp[1]);
    // Facing from the pelvis forward axis, averaged over the cycle.
    let fx = 0,
      fz = 0;
    for (let i = a; i < b; i++) {
      const f = m3v(P[i].get('root').R, [0, 0, 1]);
      fx += f[0];
      fz += f[2];
    }
    const yaw = Math.atan2(fx, fz),
      Yi = ry(-yaw),
      YiS = rotS(Yi);
    const s = { n, dist: dist / leg, dur: n / fps, frames: [] };
    s.dir = (() => {
      const v = m3v(Yi, [disp[0], 0, disp[1]]),
        l = Math.hypot(v[0], v[2]) || 1;
      return [v[0] / l, v[2] / l];
    })();
    for (let j = 0; j <= N; j++) {
      const t = (j / N) * n,
        i0 = a + Math.floor(t),
        i1 = Math.min(b, i0 + 1),
        k2 = t - Math.floor(t),
        lerp = (u, v) => u.map((x, q) => x + (v[q] - x) * k2);
      const p = P[i0],
        q = P[i1];
      // Moving reference: root start plus straight-line travel.
      const ref = [r0[0] + disp[0] * (t / n), floor, r0[2] + disp[1] * (t / n)];
      const rel = v => {
        const d = m3v(Yi, [v[0] - ref[0], v[1] - ref[1], v[2] - ref[2]]);
        return toS(d).map(x => x / leg);
      };
      const pick = (name, key) => lerp(p.get(name)[key], q.get(name)[key]);
      const R = name => m3quat(rotS(m3mul(Yi, p.get(name).R)));
      s.frames.push({
        pelvis: rel(pick('root', 'p0')),
        pelvisR: R('root'),
        chestR: R('thorax'),
        footL: rel(pick('lfoot', 'p0')),
        footR: rel(pick('rfoot', 'p0')),
        kneeL: rel(pick('ltibia', 'p0')),
        kneeR: rel(pick('rtibia', 'p0')),
        footLR: R('lfoot'),
        footRR: R('rfoot'),
        cL: isDown(cL[i0]) ? 1 : 0,
        cR: isDown(cR[i0]) ? 1 : 0
      });
    }
    seamless(s.frames);
    cycles.push(s);
  }
  return { cycles, leg, rest: restOf(asf, leg) };
}

// A captured step never ends exactly where it began, so spread the end-to-start mismatch evenly
// over the cycle (positions and rotations) and drop the closing sample: the loop then has no seam.
function seamless(F) {
  const last = F.length - 1;
  for (const key of ['pelvis', 'footL', 'footR', 'kneeL', 'kneeR']) {
    const d = F[last][key].map((x, i) => x - F[0][key][i]);
    F.forEach((f, j) => (f[key] = f[key].map((x, i) => x - (d[i] * j) / last)));
  }
  for (const key of ['pelvisR', 'chestR', 'footLR', 'footRR']) {
    let q0 = F[0][key],
      q1 = F[last][key];
    if (q0[0] * q1[0] + q0[1] * q1[1] + q0[2] * q1[2] + q0[3] * q1[3] < 0) q1 = q1.map(x => -x);
    const D = qmul(q1, qinv(q0)),
      w = Math.max(-1, Math.min(1, D[3])),
      ang = 2 * Math.acos(w),
      sn = Math.sqrt(Math.max(0, 1 - w * w)) || 1;
    if (ang < 1e-6) continue;
    const ax = [D[0] / sn, D[1] / sn, D[2] / sn];
    F.forEach((f, j) => {
      const a = (-ang * j) / last / 2,
        c = [ax[0] * Math.sin(a), ax[1] * Math.sin(a), ax[2] * Math.sin(a), Math.cos(a)];
      f[key] = qmul(c, f[key]);
    });
  }
  F.pop();
}

function restOf(asf, leg) {
  const f = new Map([['root', [0, 0, 0, 0, 0, 0]]]),
    p = fk(asf, f),
    floor = Math.min(p.get('ltoes').p1[1], p.get('lfoot').p0[1]);
  return { pelvisH: (0 - floor) / leg, ankleH: (p.get('lfoot').p0[1] - floor) / leg };
}

// Average quaternion over a set (all in one hemisphere).
function qavg(list) {
  const s = [0, 0, 0, 0],
    r = list[0];
  for (const q of list) {
    const sg = q[0] * r[0] + q[1] * r[1] + q[2] * r[2] + q[3] * r[3] < 0 ? -1 : 1;
    for (let i = 0; i < 4; i++) s[i] += q[i] * sg;
  }
  const l = Math.hypot(...s) || 1;
  return s.map(x => x / l);
}
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
];
const qinv = q => [-q[0], -q[1], -q[2], q[3]];

// Captured planted feet still creep against the body's even path. Make each planted span exactly still
// on the ground (sweeping back at stride speed relative to the body, at its mid-span spot) and ease the
// correction into the swings on either side, so a foot the rig holds never fights the cycle.
function plantFeet(P, C, stride, dir) {
  const n = P.length,
    down = C.map(c => c > 0.5),
    step = stride / n,
    out = P.map(v => v.slice());
  if (!down.some(Boolean) || down.every(Boolean)) return out;
  // Spans of planted samples (circular).
  const spans = [];
  const start0 = down.findIndex((d, i) => d && !down[(i - 1 + n) % n]);
  for (let k = 0, i = start0; k < n; k++, i = (i + 1) % n) {
    if (down[i] && !down[(i - 1 + n) % n]) spans.push({ a: i, len: 0 });
    if (down[i]) spans[spans.length - 1].len++;
  }
  const delta = new Map();
  for (const S of spans) {
    const mid = (S.a + Math.floor(S.len / 2)) % n,
      M = P[mid];
    for (let k = 0; k < S.len; k++) {
      const j = (S.a + k) % n,
        off = (k - Math.floor(S.len / 2)) * step,
        want = [M[0] - dir[0] * off, M[1] - dir[1] * off, P[j][2]];
      out[j] = want;
      delta.set(j, [want[0] - P[j][0], want[1] - P[j][1]]);
    }
  }
  // Swings: blend from the correction at the end of one span to the start of the next.
  for (let si = 0; si < spans.length; si++) {
    const A = spans[si],
      B = spans[(si + 1) % spans.length],
      e = (A.a + A.len - 1) % n,
      dA = delta.get(e),
      dB = delta.get(B.a),
      gap = (B.a - e - 1 + n) % n;
    for (let k = 1; k <= gap; k++) {
      const j = (e + k) % n,
        t = k / (gap + 1),
        u = t * t * (3 - 2 * t);
      out[j] = [P[j][0] + dA[0] + (dB[0] - dA[0]) * u, P[j][1] + dA[1] + (dB[1] - dA[1]) * u, P[j][2]];
    }
  }
  return out;
}

function merge(cycles) {
  const avgV = key => {
    const out = [];
    for (let j = 0; j < N; j++) {
      const v = [0, 0, 0];
      for (const c of cycles) for (let i = 0; i < 3; i++) v[i] += c.frames[j][key][i] / cycles.length;
      out.push(v);
    }
    return out;
  };
  const avgQ = key => {
    const out = [];
    for (let j = 0; j < N; j++) out.push(qavg(cycles.map(c => c.frames[j][key])));
    return out;
  };
  const avgS = key => {
    const out = [];
    for (let j = 0; j < N; j++) out.push(cycles.reduce((a, c) => a + c.frames[j][key], 0) / cycles.length);
    return out;
  };
  const pelvis = avgV('pelvis'),
    pelvisR = avgQ('pelvisR'),
    chestR = avgQ('chestR'),
    footLR = avgQ('footLR'),
    footRR = avgQ('footRR');
  // Rotations relative to their cycle mean (posture differences between people drop out),
  // keeping the mean forward lean of the pelvis as its own number.
  const rel = Q => {
    const m = qavg(Q),
      mi = qinv(m);
    return { q: Q.map(q => qmul(q, mi)), mean: m };
  };
  const P = rel(pelvisR),
    C = rel(chestR);
  // Feet: relative to the foot's mean orientation while it is planted (flat on the ground).
  const footRel = (Q, cs) => {
    const flat = qavg(Q.filter((_, j) => cs[j] > 0.5).length ? Q.filter((_, j) => cs[j] > 0.5) : Q),
      fi = qinv(flat);
    return Q.map(q => qmul(q, fi));
  };
  const cL = avgS('cL'),
    cR = avgS('cR');
  const meanH = pelvis.reduce((a, v) => a + v[2], 0) / N;
  // Lean: pitch of the mean pelvis forward axis (forward is -y in the body frame).
  const fwd = (() => {
    const [x, y, z, w] = P.mean,
      v = [0, -1, 0],
      // rotate v by quaternion
      ix = w * v[0] + y * v[2] - z * v[1],
      iy = w * v[1] + z * v[0] - x * v[2],
      iz = w * v[2] + x * v[1] - y * v[0],
      iw = -x * v[0] - y * v[1] - z * v[2];
    return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
  })();
  const lean = Math.atan2(-fwd[2], Math.hypot(fwd[0], fwd[1]));
  const dist = cycles.reduce((a, c) => a + c.dist, 0) / cycles.length,
    dur = cycles.reduce((a, c) => a + c.dur, 0) / cycles.length,
    dx = cycles.reduce((a, c) => a + c.dir[0], 0),
    dz = cycles.reduce((a, c) => a + c.dir[1], 0),
    dl = Math.hypot(dx, dz) || 1,
    // Travel direction in the body frame: mocap (left, forward) -> rig (x = left, y = -forward).
    travel = [dx / dl, -dz / dl];
  return {
    stride: dist,
    speed: dist / dur,
    dir: travel,
    pelvisH: meanH,
    lean,
    pelvis: pelvis.map(v => [v[0], v[1], v[2] - meanH]),
    pelvisR: P.q,
    chestR: C.q,
    footL: plantFeet(avgV('footL'), cL, dist, travel),
    footR: plantFeet(avgV('footR'), cR, dist, travel),
    kneeL: avgV('kneeL'),
    kneeR: avgV('kneeR'),
    footLR: footRel(footLR, cL),
    footRR: footRel(footRR, cR),
    cL,
    cR
  };
}

// Groups cycles by travel direction (clips that change direction, like sideways-then-backwards).
function groups(cycles) {
  const G = [];
  for (const c of cycles) {
    const a = Math.atan2(c.dir[0], c.dir[1]);
    let g = G.find(g => Math.abs(Math.atan2(Math.sin(g.a - a), Math.cos(g.a - a))) < 0.5);
    if (!g) G.push((g = { a, list: [] }));
    g.list.push(c);
  }
  return G;
}

const r3 = x => Math.round(x * 1000) / 1000;
const flat = arr => arr.flat().map(r3);
// --inspect <trial>: prints the root height, uprightness and travel of a trial over time.
if (process.argv.includes('--inspect')) {
  const file = process.argv[process.argv.indexOf('--inspect') + 1],
    asf = parseASF(fs.readFileSync(path.join(dir, file.split('_')[0] + '.asf'), 'utf8')),
    frames = parseAMC(fs.readFileSync(path.join(dir, file + '.amc'), 'utf8')),
    leg = asf.bones.get('lfemur').length + asf.bones.get('ltibia').length;
  let p0 = null;
  frames.forEach((f, i) => {
    if (i % 6) return;
    const P = fk(asf, f),
      r = P.get('root'),
      up = m3v(r.R, [0, 1, 0]),
      fw = m3v(r.R, [0, 0, 1]);
    p0 ||= r.p0;
    const floor = Math.min(P.get('ltoes').p1[1], P.get('rtoes').p1[1]);
    console.log(String(i).padStart(4), 'h', (r.p0[1] / leg).toFixed(2), 'up.y', up[1].toFixed(2), 'fwd.y', fw[1].toFixed(2), 'travel', (Math.hypot(r.p0[0] - p0[0], r.p0[2] - p0[2]) / leg).toFixed(2), 'toes', (floor / leg).toFixed(2), 'thorax', ((P.get('thorax').p1[1] - floor) / leg).toFixed(2), 'head', ((P.get('head').p1[1] - floor) / leg).toFixed(2));
  });
  process.exit(0);
}
const result = [];
// The cycles the rig blends: for each gait and travel direction (degrees, 0 forward, + left), the group
// of the named clips closest to that direction (within 30 degrees, more cycles first).
const WANT = [
  ['walk', 0, ['walk_f']],
  ['walk', 180, ['walk_b']],
  ['walk', 90, ['walk_side_a']],
  ['walk', -90, ['walk_side_a']],
  ['run', 0, ['run_f']],
  ['run', 75, ['shuffle_b']],
  ['run', -75, ['shuffle_b']],
  // Backwards running has no clip of its own; the backwards walk stands in, stretched to speed.
  ['run', 180, ['walk_b']],
  ['crouch', 0, ['crouch_f']],
  ['crouch', 180, ['crouch_b']],
  ['crouch', 60, ['crouch_side1', 'crouch_side2']],
  ['crouch', -60, ['crouch_side1', 'crouch_side2']],
  ['crouch', 100, ['crouch_side1', 'crouch_side2']],
  ['crouch', -100, ['crouch_side1', 'crouch_side2']]
];
const cands = [];
let rest = null;
for (const [name, file, gait] of CLIPS) {
  const subj = file.split('_')[0],
    asf = parseASF(fs.readFileSync(path.join(dir, subj + '.asf'), 'utf8')),
    frames = parseAMC(fs.readFileSync(path.join(dir, file + '.amc'), 'utf8')),
    { cycles, rest: rs } = cyclesOf(asf, frames);
  rest ||= rs;
  const G = groups(cycles);
  for (const g of G) {
    if (g.list.length < 1) continue;
    const m = merge(g.list);
    if (m.speed < 0.3) continue;
    const label = G.length > 1 ? `${name}_${Math.round((Math.atan2(m.dir[0], -m.dir[1]) * 180) / Math.PI)}` : name;
    console.log(
      `${label.padEnd(18)} ${file} cycles ${String(g.list.length).padStart(2)}  stride ${m.stride.toFixed(2)} leg  speed ${m.speed.toFixed(2)} leg/s  dir ${m.dir.map(x => x.toFixed(2))}  pelvisH ${m.pelvisH.toFixed(2)}  lean ${((m.lean * 180) / Math.PI).toFixed(1)}`
    );
    cands.push({ name, label, file, cycles: g.list.length, ang: (Math.atan2(m.dir[0], -m.dir[1]) * 180) / Math.PI, m });
  }
}
const seen = new Set();
for (const [gs, want, names] of WANT) {
  const diff = c => Math.abs(((c.ang - want + 540) % 360) - 180);
  const pick = cands
    .filter(c => names.includes(c.name) && diff(c) <= 30 && !seen.has(gs + c.label))
    .sort((a, b) => b.cycles - a.cycles || diff(a) - diff(b))[0];
  if (!pick) {
    console.log(`no ${gs} cycle near ${want} degrees from ${names.join('/')}`);
    continue;
  }
  seen.add(gs + pick.label);
  const { m, label, file } = pick;
  {
    result.push({
      name: label,
      src: file,
      gait: gs,
      n: N,
      stride: r3(m.stride),
      speed: r3(m.speed),
      dir: m.dir.map(r3),
      pelvisH: r3(m.pelvisH),
      lean: r3(m.lean),
      pelvis: flat(m.pelvis),
      pelvisR: flat(m.pelvisR),
      chestR: flat(m.chestR),
      footL: flat(m.footL),
      footR: flat(m.footR),
      kneeL: flat(m.kneeL),
      kneeR: flat(m.kneeR),
      footLR: flat(m.footLR),
      footRR: flat(m.footRR),
      cL: m.cL.map(r3),
      cR: m.cR.map(r3)
    });
  }
}

const header = `// Gait cycles for the Battlefront soldier rig, made by tools/mocap-cycles.mjs.
// Source: CMU Graphics Lab Motion Capture Database, mocap.cs.cmu.edu (created with funding from
// NSF EIA-0196217). The database allows the data to be copied, modified and redistributed.
// Units: leg lengths; body frame forward -y, right -x, up +z; ${N} samples per cycle, left foot
// touchdown at sample 0.
`;
// One-shot moves: a stretch of a trial from one frame to another, in the body frame of its overall
// travel, with rotations relative to the first frame and the travel along the way as a profile.
function actionOf(asf, frames, f0, f1, n) {
  const P = frames.slice(f0, f1 + 1).map(f => fk(asf, f)),
    leg = asf.bones.get('lfemur').length + asf.bones.get('ltibia').length,
    lows = P.map(p => Math.min(p.get('ltoes').p1[1], p.get('rtoes').p1[1], p.get('lfoot').p0[1], p.get('rfoot').p0[1])),
    floor = Math.min(...lows.slice(0, 12)),
    a = P[0].get('root').p0,
    b = P[P.length - 1].get('root').p0,
    dx = b[0] - a[0],
    dz = b[2] - a[2],
    dl = Math.hypot(dx, dz) || 1,
    yaw = Math.atan2(dx, dz),
    Yi = ry(-yaw),
    Y = m3t(Yi),
    R0 = name => m3t(P[0].get(name).R);
  const r0 = { root: R0('root'), thorax: R0('thorax'), lfoot: R0('lfoot'), rfoot: R0('rfoot') };
  const out = { n, travel: [], pelvis: [], pelvisR: [], chestR: [], footL: [], footR: [], kneeL: [], kneeR: [], footLR: [], footRR: [] };
  for (let j = 0; j < n; j++) {
    const t = (j / (n - 1)) * (P.length - 1),
      i0 = Math.floor(t),
      i1 = Math.min(P.length - 1, i0 + 1),
      k = t - i0,
      pick = (name, key) => P[i0].get(name)[key].map((x, q) => x + (P[i1].get(name)[key][q] - x) * k),
      root = pick('root', 'p0'),
      T = ((root[0] - a[0]) * dx + (root[2] - a[2]) * dz) / dl,
      ref = [a[0] + (dx / dl) * T, floor, a[2] + (dz / dl) * T],
      rel = v => toS(m3v(Yi, [v[0] - ref[0], v[1] - ref[1], v[2] - ref[2]])).map(x => x / leg),
      // Pelvis and chest relative to upright (the capture's rest pose); feet relative to the first frame.
      d = name => m3quat(rotS(name === 'root' || name === 'thorax' ? m3mul(Yi, P[i0].get(name).R) : m3mul(Yi, m3mul(P[i0].get(name).R, m3mul(r0[name], Y)))));
    out.travel.push(T / leg);
    out.pelvis.push(rel(root));
    out.pelvisR.push(d('root'));
    out.chestR.push(d('thorax'));
    out.footL.push(rel(pick('lfoot', 'p0')));
    out.footR.push(rel(pick('rfoot', 'p0')));
    out.kneeL.push(rel(pick('ltibia', 'p0')));
    out.kneeR.push(rel(pick('rtibia', 'p0')));
    out.footLR.push(d('lfoot'));
    out.footRR.push(d('rfoot'));
  }
  // The performer ends up turned a little; turn the second half back so the move ends facing ahead.
  {
    const q = out.pelvisR[n - 1],
      v = (() => {
        const [x, y, z, w] = q,
          ix = w * 0 + y * 0 - z * -1,
          iy = w * -1 + z * 0 - x * 0,
          iz = w * 0 + x * -1 - y * 0,
          iw = -x * 0 - y * -1 - z * 0;
        return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z];
      })(),
      endYaw = Math.atan2(v[0], -v[1]);
    for (let j = 0; j < n; j++) {
      const u = Math.max(0, Math.min(1, (j / (n - 1) - 0.45) / 0.55)),
        a = -endYaw * u * u * (3 - 2 * u),
        c = Math.cos(a),
        sn = Math.sin(a),
        rz = [0, 0, Math.sin(a / 2), Math.cos(a / 2)],
        px = out.pelvis[j][0],
        py = out.pelvis[j][1],
        rot = p => [px + (p[0] - px) * c - (p[1] - py) * sn, py + (p[0] - px) * sn + (p[1] - py) * c, p[2]];
      for (const k of ['footL', 'footR', 'kneeL', 'kneeR']) out[k][j] = rot(out[k][j]);
      for (const k of ['pelvisR', 'chestR', 'footLR', 'footRR']) out[k][j] = qmul(rz, out[k][j]);
    }
  }
  const T = out.travel[n - 1] || 1;
  return {
    n,
    dist: r3(T),
    dur: r3((f1 - f0) / 120),
    travel: out.travel.map(x => r3(x / T)),
    ...Object.fromEntries(['pelvis', 'pelvisR', 'chestR', 'footL', 'footR', 'kneeL', 'kneeR', 'footLR', 'footRR'].map(k => [k, flat(out[k])]))
  };
}
// The dodge roll: a dive forward into a roll and back up (CMU 127_24, frames 36 to 228).
const ROLL = (() => {
  const asf = parseASF(fs.readFileSync(path.join(dir, '127.asf'), 'utf8')),
    frames = parseAMC(fs.readFileSync(path.join(dir, '127_24.amc'), 'utf8'));
  const R = actionOf(asf, frames, 36, 228, 64);
  console.log(`roll               127_24 frames 36-228  travel ${R.dist} leg  ${R.dur} s`);
  return R;
})();
fs.writeFileSync(out, header + `export const REST = ${JSON.stringify({ pelvisH: r3(rest.pelvisH), ankleH: r3(rest.ankleH) })};
export const GAITS = ${JSON.stringify(result)};
export const ROLL = ${JSON.stringify(ROLL)};
`);
console.log('wrote', out, (fs.statSync(out).size / 1024).toFixed(0) + ' KB');
