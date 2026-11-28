// Procedural soldier motion: walk, run and crouch-walk cycles in eight directions and a dodge roll, built from
// a small set of gait parameters (stride, cadence, stance share, step height, pelvis bob, sway and turn, chest
// counter-turn, foot roll). A personality nudges those parameters so no two soldiers move quite alike.
//
// Output matches what the soldier rig samples: lengths in leg units (hip to ankle = 1), body frame forward -y,
// left +x, up +z, N samples per cycle with the left foot touching down at sample 0. Rotations are quaternions
// [x, y, z, w] relative to the rest pose.

const N = 40,
  TAU = Math.PI * 2,
  ANKLE = 0.04,
  HIP_W = 0.1,
  THIGH = 0.5,
  SHIN = 0.5;

export const REST = { pelvisH: 1.1, ankleH: ANKLE };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v),
  smooth = t => {
    t = clamp(t, 0, 1);
    return t * t * (3 - 2 * t);
  },
  lerp = (a, b, t) => a + (b - a) * t;

// Quaternion helpers on plain arrays.
const qAxis = (x, y, z, a) => {
    const s = Math.sin(a / 2);
    return [x * s, y * s, z * s, Math.cos(a / 2)];
  },
  qMul = (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
  ],
  qRot = (q, v) => {
    const [x, y, z, w] = q,
      ix = w * v[0] + y * v[2] - z * v[1],
      iy = w * v[1] + z * v[0] - x * v[2],
      iz = w * v[2] + x * v[1] - y * v[0],
      iw = -x * v[0] - y * v[1] - z * v[2];
    return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
  };

// Cubic Hermite: from p0 to p1 with end slopes m0 and m1.
const hermite = (p0, p1, m0, m1, t) => {
  const t2 = t * t,
    t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * m1;
};

// Knee from hip and ankle with a two-bone leg, bending forward (-y).
function knee(hip, foot) {
  const d = [foot[0] - hip[0], foot[1] - hip[1], foot[2] - hip[2]],
    D = Math.min(Math.hypot(d[0], d[1], d[2]), THIGH + SHIN - 1e-3),
    u = d.map(v => v / (Math.hypot(d[0], d[1], d[2]) || 1)),
    a = (THIGH * THIGH - SHIN * SHIN + D * D) / (2 * D),
    e = Math.sqrt(Math.max(0, THIGH * THIGH - a * a));
  // Forward direction with the leg axis taken out.
  const dot = -u[1],
    n = [-dot * u[0], -1 - dot * u[1], -dot * u[2]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  return [hip[0] + u[0] * a + (n[0] / l) * e, hip[1] + u[1] * a + (n[1] / l) * e, hip[2] + u[2] * a + (n[2] / l) * e];
}

// Gait families: speeds in legs per second, stride in legs per full cycle (two steps), stance share of the
// cycle, share of the stance spent ahead of the hip (front), step height and where in the swing it peaks
// (lower: earlier, a heel kick; about 0.5: a knee lift mid-swing), pelvis height, bob (positive: high at
// mid-stance as in walking; negative: low at mid-stance as in running), sway, pelvis turn and tilt, chest
// counter-turn, forward lean (radians).
//
// The run is a combat run: upright behind the rifle, quick short steps landing under the body, a gliding
// pelvis and a quiet chest, the knees lifting rather than the heels kicking up.
const FAMILY = {
  walk: {
    fwd: { speed: 1.25, stride: 1.5, duty: 0.62, front: 0.5, lift: 0.11, peak: 0.8, h: 1.1, bob: 0.02, sway: 0.026, yaw: 0.085, tilt: 0.05, chest: 0.05, lean: 0.04, roll: 'walk' },
    back: { speed: 0.75, stride: 1.05, duty: 0.66, front: 0.5, lift: 0.08, peak: 0.6, h: 1.1, bob: 0.016, sway: 0.024, yaw: 0.06, tilt: 0.04, chest: 0.04, lean: -0.02, roll: 'back' },
    side: { speed: 1.45, stride: 0.82, duty: 0.6, front: 0.5, lift: 0.08, peak: 0.6, h: 1.09, bob: 0.012, sway: 0.01, yaw: 0.02, tilt: 0.03, chest: 0.015, lean: 0.08, roll: 'side' }
  },
  run: {
    fwd: { speed: 5.2, stride: 2.7, duty: 0.34, front: 0.4, lift: 0.26, peak: 0.5, h: 1.02, bob: -0.03, sway: 0.014, yaw: 0.09, tilt: 0.04, chest: 0.065, nod: 0.035, lean: 0.16, roll: 'run' },
    back: { speed: 1.9, stride: 1.3, duty: 0.46, front: 0.55, lift: 0.12, peak: 0.55, h: 1.06, bob: -0.016, sway: 0.014, yaw: 0.05, tilt: 0.03, chest: 0.03, lean: 0.05, roll: 'back' },
    side: { speed: 2.0, stride: 1.15, duty: 0.48, front: 0.5, lift: 0.11, peak: 0.55, h: 1.03, bob: -0.014, sway: 0.008, yaw: 0.02, tilt: 0.03, chest: 0.015, lean: 0.1, roll: 'side' }
  },
  crouch: {
    fwd: { speed: 1.08, stride: 1.3, duty: 0.66, front: 0.5, lift: 0.13, peak: 0.7, h: 1.0, bob: 0.014, sway: 0.03, yaw: 0.07, tilt: 0.04, chest: 0.04, lean: 0.24, roll: 'walk' },
    back: { speed: 0.78, stride: 1.05, duty: 0.68, front: 0.5, lift: 0.1, peak: 0.6, h: 1.0, bob: 0.012, sway: 0.026, yaw: 0.05, tilt: 0.035, chest: 0.03, lean: 0.22, roll: 'back' },
    side: { speed: 1.15, stride: 0.82, duty: 0.62, front: 0.5, lift: 0.1, peak: 0.6, h: 1.01, bob: 0.01, sway: 0.012, yaw: 0.02, tilt: 0.03, chest: 0.015, lean: 0.3, roll: 'side' }
  }
};

// Foot pitch (positive: toes down) over the cycle of one foot: u is the foot's own phase from touchdown.
function footPitch(kind, u, duty) {
  const deg = Math.PI / 180;
  if (u < duty) {
    const s = u / duty;
    if (kind === 'walk') return (s < 0.15 ? -15 * (1 - smooth(s / 0.15)) : s > 0.6 ? 32 * smooth((s - 0.6) / 0.4) : 0) * deg;
    if (kind === 'run') return (s < 0.2 ? -6 * (1 - smooth(s / 0.2)) : s > 0.5 ? 30 * smooth((s - 0.5) / 0.5) : 0) * deg;
    if (kind === 'back') return (s < 0.2 ? 12 * (1 - smooth(s / 0.2)) : s > 0.75 ? -6 * smooth((s - 0.75) / 0.25) : 0) * deg;
    return (s < 0.15 ? 4 * (1 - smooth(s / 0.15)) : s > 0.8 ? 8 * smooth((s - 0.8) / 0.2) : 0) * deg;
  }
  const t = (u - duty) / (1 - duty);
  if (kind === 'walk') return (32 * (1 - smooth(t / 0.45)) - 15 * smooth((t - 0.45) / 0.55)) * deg;
  if (kind === 'run') return (30 * (1 - smooth(t / 0.55)) - 6 * smooth((t - 0.55) / 0.45)) * deg;
  if (kind === 'back') return (-6 + 18 * smooth(t)) * deg;
  return (8 - 4 * smooth(t)) * deg;
}

// One gait cycle travelling along unit direction (dx, dy) in the body frame, from mixed parameters.
function cycle(name, gait, dx, dy, P, who) {
  const S = P.stride * who.stride,
    speed = P.speed,
    duty = P.duty,
    lift = P.lift * who.lift,
    fc = -dy,
    lat = dx,
    width = HIP_W * who.width,
    out = {
      name,
      gait,
      n: N,
      stride: S,
      speed,
      dir: [dx, dy],
      pelvisH: P.h + who.h,
      lean: P.lean + who.lean,
      pelvis: [],
      pelvisR: [],
      chestR: [],
      footL: [],
      footR: [],
      kneeL: [],
      kneeR: [],
      footLR: [],
      footRR: [],
      cL: [],
      cR: []
    };
  // Stance span under the body; the foot lands `front` of it ahead of the hip and leaves the rest behind.
  const span = S * duty,
    ahead = span * P.front,
    behind = span - ahead;
  for (let i = 0; i < N; i++) {
    const ph = i / N;
    // Pelvis: bob twice per cycle, sway toward the standing foot, a slight surge.
    const mid = ph - duty / 2,
      bob = P.bob * who.bob * Math.cos(2 * TAU * mid),
      sway = P.sway * who.sway * Math.cos(TAU * mid),
      surge = 0.01 * Math.sin(2 * TAU * mid) * Math.abs(fc);
    out.pelvis.push(sway, surge, bob);
    // Pelvis turns the swinging hip forward (backwards when backing up), drops the swing side, tips a little.
    const turn = -P.yaw * who.turn * Math.cos(TAU * ph) * Math.sign(fc || 1) * (0.25 + 0.75 * Math.abs(fc)),
      drop = -P.tilt * Math.cos(TAU * mid),
      tip = 0.025 * Math.cos(2 * TAU * mid);
    const pq = qMul(qMul(qAxis(0, 0, 1, turn), qAxis(0, 1, 0, drop)), qAxis(1, 0, 0, tip));
    out.pelvisR.push(...pq);
    // Chest turns against the pelvis, settles the roll, and dips forward a little as each foot lands.
    const nod = (P.nod ?? 0.012) * Math.cos(2 * TAU * (ph - 0.04)) * Math.abs(fc),
      cq = qMul(qMul(qAxis(0, 0, 1, -turn * (P.chest / Math.max(1e-3, P.yaw)) * who.chest), qAxis(0, 1, 0, -drop * 0.5)), qAxis(1, 0, 0, nod));
    out.chestR.push(...cq);
    for (const [side, t0] of [
      ['L', 0],
      ['R', 0.5]
    ]) {
      const u = (((ph - t0) % 1) + 1) % 1,
        sgn = side === 'L' ? 1 : -1;
      let a, z;
      if (u < duty) {
        // Planted: the foot slides back under the body at the body's own speed.
        a = ahead - S * u;
        const s = u / duty;
        z = ANKLE + (P.roll === 'run' ? 0.015 : 0) + 0.05 * Math.min(1, S / 1.6) * smooth((s - 0.72) / 0.28);
      } else {
        // Swing: eases off the ground and down onto it with a little of the body's speed, a slight pull-back
        // before landing, never a visible overshoot.
        const t = (u - duty) / (1 - duty),
          m = -Math.min(S * (1 - duty) * 0.3, span * 0.25);
        a = hermite(-behind, ahead, m, m, t);
        // Step height peaks at P.peak of the swing (sin of a time warp that puts its top there).
        const rise = 0.05 * Math.min(1, S / 1.6) * (1 - t) * (1 - t),
          bend = Math.log(0.5) / Math.log(clamp(P.peak, 0.2, 0.8));
        z = ANKLE + rise + lift * Math.pow(Math.sin(Math.PI * Math.pow(t, bend)), 1.2);
      }
      const swingOut = u >= duty ? Math.sin((Math.PI * (u - duty)) / (1 - duty)) * 0.02 * Math.abs(fc) : 0;
      const fx = sgn * (width + swingOut) + a * dx,
        fy = a * dy,
        foot = [fx, fy, z];
      (side === 'L' ? out.footL : out.footR).push(...foot);
      const hip = [sgn * width, 0, P.h + who.h];
      (side === 'L' ? out.kneeL : out.kneeR).push(...knee(hip, foot));
      // Foot roll: heel strike to toe-off forward, toe first backwards, little when stepping sideways.
      const pf = footPitch(P.roll === 'run' ? 'run' : 'walk', u, duty),
        pb = footPitch('back', u, duty),
        psd = footPitch('side', u, duty),
        pitch = fc >= 0 ? pf * fc + psd * (1 - fc) : pb * -fc + psd * (1 + fc),
        toe = sgn * who.toeOut,
        fq = qMul(qAxis(0, 0, 1, toe), qAxis(1, 0, 0, pitch));
      (side === 'L' ? out.footLR : out.footRR).push(...fq);
      const c = u < duty * 0.9 ? 1 : u < duty ? 1 - (u - duty * 0.9) / (duty * 0.1) : 0;
      (side === 'L' ? out.cL : out.cR).push(c);
    }
  }
  // Side steps: the feet stand wider so they never cross, however far the stride goes sideways. The rig
  // measures each foot from its own average, so the extra width is carried apart from the paths.
  let mL = 0,
    mR = 0,
    closest = Infinity;
  for (let i = 0; i < N; i++) {
    mL += out.footL[i * 3] / N;
    mR += out.footR[i * 3] / N;
  }
  for (let i = 0; i < N; i++) closest = Math.min(closest, out.footL[i * 3] - mL - (out.footR[i * 3] - mR));
  // The rig stands the feet at least 0.18 apart and stretches strides up to about 1.35 times to match the
  // game speed; keep the feet 0.14 apart at their closest even then.
  out.apart = Math.max(0, (0.14 - 0.18 - closest * 1.35) / 2);
  return out;
}

// Parameters for a travel angle: forward, side and back families mixed by how much of each the direction is.
function mix(F, ang) {
  const fc = Math.cos(ang),
    sc = Math.abs(Math.sin(ang)),
    wf = Math.max(0, fc) ** 2,
    wb = Math.max(0, -fc) ** 2,
    ws = sc * sc,
    t = wf + wb + ws,
    P = {};
  for (const k of Object.keys(F.fwd)) {
    if (k === 'roll') continue;
    P[k] = (F.fwd[k] * wf + (F.back[k] ?? F.fwd[k] * 0.5) * wb + (F.side[k] ?? F.fwd[k] * 0.5) * ws) / t;
  }
  P.roll = wf >= wb && wf >= ws ? F.fwd.roll : wb >= ws ? F.back.roll : F.side.roll;
  return P;
}

// A soldier's movement personality from a seed: small, believable differences in stride, step height, bob,
// sway, hip turn, chest swing, stance width, toe-out, posture and lean.
export function personality(seed) {
  let s = (seed >>> 0) || 1;
  const r = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10000) / 10000;
  };
  const span = (a, b) => a + (b - a) * r();
  return {
    stride: span(0.93, 1.07),
    lift: span(0.85, 1.2),
    bob: span(0.75, 1.3),
    sway: span(0.7, 1.35),
    turn: span(0.8, 1.25),
    chest: span(0.7, 1.3),
    width: span(0.85, 1.2),
    toeOut: span(0.02, 0.14),
    h: span(-0.015, 0.012),
    lean: span(-0.03, 0.05),
    // Aim: how the rifle sits and settles (used by the rig, not the gait).
    aim: { sway: span(0.7, 1.4), cheek: span(-0.012, 0.012), cant: span(-0.04, 0.04), out: span(-0.012, 0.012), raise: span(0.85, 1.15), breath: span(0.8, 1.25) }
  };
}

export const NEUTRAL = { stride: 1, lift: 1, bob: 1, sway: 1, turn: 1, chest: 1, width: 1, toeOut: 0.06, h: 0, lean: 0, aim: { sway: 1, cheek: 0, cant: 0, out: 0, raise: 1, breath: 1 } };

// Every cycle the rig blends between: each gait in eight directions.
export function synthGaits(who = NEUTRAL) {
  const list = [];
  for (const gait of ['walk', 'run', 'crouch']) {
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * TAU - Math.PI,
        dx = Math.sin(ang),
        dy = -Math.cos(ang);
      list.push(cycle(`${gait}_${Math.round((ang * 180) / Math.PI)}`, gait, dx, dy, mix(FAMILY[gait], ang), who));
    }
  }
  return list;
}

// Dodge roll: a dive forward over the shoulder into a tucked 360 degree roll and back up to a crouch, with
// RN samples over its play time. Travel is the share of the distance covered so far.
export function synthRoll(who = NEUTRAL) {
  const RN = 64,
    R = {
      n: RN,
      dist: 4.0,
      dur: 1.6,
      travel: [],
      pelvis: [],
      pelvisR: [],
      chestR: [],
      footL: [],
      footR: [],
      kneeL: [],
      kneeR: [],
      footLR: [],
      footRR: []
    };
  for (let i = 0; i < RN; i++) {
    const k = i / (RN - 1),
      // Fast dive, slower roll, recovery.
      trav = 1 - Math.pow(1 - smooth(k / 0.82), 1.7),
      spin = smooth((k - 0.1) / 0.62),
      tuck = smooth((k - 0.1) / 0.18) * (1 - smooth((k - 0.62) / 0.24)),
      lean0 = 0.55 * (1 - smooth((k - 0.02) / 0.12)) + 0.35 * smooth((k - 0.8) / 0.2) * (1 - smooth((k - 0.92) / 0.08)),
      pitch = TAU * spin + lean0,
      dive = 0.16 * Math.sin(Math.PI * clamp((k - 0.04) / 0.26, 0, 1)),
      h = lerp(1.0, 0.3, Math.sin(Math.PI * clamp((k - 0.18) / 0.62, 0, 1)) ** 1.1) + dive;
    R.travel.push(trav);
    R.pelvis.push(0, 0, h);
    const pq = qAxis(1, 0, 0, pitch);
    R.pelvisR.push(...pq);
    R.chestR.push(...qAxis(1, 0, 0, pitch + 0.35 * tuck));
    // Legs in the pelvis frame: standing under the hips, or tucked with knees to the chest.
    for (const [side, sgn] of [
      ['L', 1],
      ['R', -1]
    ]) {
      const w = HIP_W * who.width,
        stagger = sgn * 0.08 * (1 - tuck),
        footLocal = [sgn * (w + 0.02 * tuck), lerp(stagger + 0.12 * (1 - spin) * smooth(k / 0.1), -0.28, tuck), lerp(-h + ANKLE, -0.32, tuck)],
        kneeLocal = [sgn * (w + 0.05 * tuck), lerp(-0.12, -0.62, tuck), lerp((-h + ANKLE) * 0.5, 0.02, tuck)],
        // The legs turn with the body; the feet point along the shins while tucked and flat once standing.
        rot = qAxis(1, 0, 0, TAU * spin + lean0 * tuck),
        f = qRot(rot, footLocal),
        kk = qRot(rot, kneeLocal),
        wrapped = Math.atan2(Math.sin(pitch), Math.cos(pitch));
      (side === 'L' ? R.footL : R.footR).push(f[0], f[1], Math.max(ANKLE, f[2] + h));
      (side === 'L' ? R.kneeL : R.kneeR).push(kk[0], kk[1] - 0.2, kk[2] + h);
      (side === 'L' ? R.footLR : R.footRR).push(...qAxis(1, 0, 0, wrapped * tuck * 0.9));
    }
  }
  return R;
}
