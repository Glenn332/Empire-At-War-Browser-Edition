import * as THREE from 'three';
import { AnimState } from '../ala.js';
import * as CAPTURED from './mocapclips.js';
import { synthGaits, synthRoll, personality, NEUTRAL } from './gaitsynth.js';

// Procedural full-body animation for the soldier the player controls in Battlefront mode.
// It takes the model's own skeleton (pelvis, chest, head, arms, legs and the gun on the right hand),
// measures it once in its standing and aiming poses, and then builds every frame itself:
//   - legs walk, run, sprint and side-step with distance-matched strides, so planted feet never slide,
//     and two-bone IK sets each foot on the ground (slopes, steps, crouch)
//   - the pelvis bobs, sways and leans with speed; the chest and head follow the aim
//   - the gun is placed in view space in first person (hip, aim, sprint, sway, recoil, bob) or on the
//     shoulder line in third person, and both arms reach it with IK
//   - reloads, power-cell swaps and grenade throws are keyframed moves of the gun and the off hand
// Models whose skeleton does not have these bones keep using their clips.

const NAMES = {
  root: ['ROOT'],
  pelvis: ['B_PELVIS', 'B_HIPS', 'B_HIP'],
  chest: ['B_CHEST', 'B_SPINE', 'B_TORSO'],
  head: ['B_HEAD'],
  clavR: ['B_CLAV_R'],
  clavL: ['B_CLAV_L'],
  upR: ['B_BICEP_R', 'B_UPPERARM_R'],
  loR: ['B_FARM_R', 'B_FOREARM_R'],
  handR: ['B_HAND_R'],
  upL: ['B_BICEP_L', 'B_UPPERARM_L'],
  loL: ['B_FARM_L', 'B_FOREARM_L'],
  handL: ['B_HAND_L'],
  thighR: ['B_THIGH_R'],
  calfR: ['B_CALF_R', 'B_SHIN_R'],
  footR: ['B_FOOT_R'],
  thighL: ['B_THIGH_L'],
  calfL: ['B_CALF_L', 'B_SHIN_L'],
  footL: ['B_FOOT_L']
};

// All lengths below are fractions of the leg (L) or of the arm reach (R) so any model size works.
export const RIG = {
  walk: { duty: 0.62, stride: 1.25, lift: 0.1, bob: 0.025, sway: 0.035 },
  run: { duty: 0.4, stride: 2.9, lift: 0.2, bob: 0.05, sway: 0.02 },
  sprint: { stride: 3.6, lift: 0.26, lean: 0.24 },
  runSpeed: 3.2, // leg lengths per second where the run gait is fully in
  // Third-person carry bob: rifle bounce (reach), swing, roll and pitch (radians); share kept while aiming.
  tpBob: { y: 0.035, yaw: 0.06, roll: 0.07, pitch: 0.03, ads: 0.75 },
  // Stride-to-stride variation: cadence, step height, sway and bounce as fractions, lean in radians.
  vary: { cadence: 0.035, lift: 0.22, sway: 0.35, bob: 0.3, lean: 0.035 },
  crouch: { drop: 0.36, lean: 0.2, stride: 0.75, knee: 0.35 },
  lean: { run: 0.16, accel: 0.03, side: 0.08 },
  turnStep: { dist: 0.3, yaw: 0.6, time: 0.24, lift: 0.1 },
  // Motion-captured gait: how far strides may stretch to match the game's speeds, how much of the
  // captured chest swing a rifle carrier keeps, and how fast a released foot rejoins its cycle.
  mocap: { warpMin: 0.7, warpMax: 1.3, crouchWarp: 1.5, crouchDrop: 0.22, reach: 0.95, slip: 0.2, narrow: [0.3, 0.65], maxLeg: 0.97, jump: 0.05, blend: 0.18, chest: 0.7, release: 0.2, sprintLean: 0.12 },
  air: { tuck: 0.22, rate: 8 },
  chest: { pitch: 0.55, counter: 0.1, maxYaw: 1.15 },
  head: { pitch: 0.75 },
  blend: { move: 7, run: 6, crouch: 7, sprint: 7, ads: 11, ready: 8, air: 10, dir: 8 },
  // Crossfade, in seconds, between the rig and whatever pose the soldier had (its clips) when the
  // rig takes over or hands back.
  fade: { in: 0.3, out: 0.25 },
  // first person weapon placement in view space: right, up, forward, as fractions of arm reach
  fp: {
    hip: [0.34, -0.46, 1.02],
    toe: 0.05,
    // In first person only the arms are drawn, so the shoulders sit where the view needs them.
    shoulderR: [0.36, -0.5, 0.26],
    shoulderL: [-0.3, -0.54, 0.36],
    ads: [0.02, -0.46, 1.05],
    eyeFwd: 0.25,
    eyeUp: 0.45,
    sway: { look: 0.016, max: 0.12, k: 140, d: 18, move: 0.04 },
    recoil: { back: 0.09, up: 0.075, yaw: 0.025, roll: 0.06, k: 420, d: 24 },
    bob: { x: 0.014, y: 0.016, roll: 0.025, sprint: 2.2, ads: 0.25 },
    breathe: { y: 0.004, pitch: 0.006, rate: 1.4 }
  },
  // Sprint: rifle carried across the chest, muzzle up and to the left.
  sprintPose: [-0.02, -0.22, -0.02, 0.35, 0.65, -0.6],
  // Weapon weight: springs for raising and aiming down the sights (a little overshoot), the lag of the gun
  // when the body speeds up or slows down, and how much of each shot the chest takes in third person.
  weight: { raise: 120, ads: 150, damp: 0.72, inertia: 0.0035, inertiaMax: 0.09, chestKick: 0.45 },
  // Kneeling (crouched and still), in leg lengths: front and back foot offsets (left, back, up), the drop
  // of the hips, their turn (bladed stance), forward lean, back toes tucked (radians) and knee directions.
  kneel: { front: [0.1, -0.42, 0], back: [-0.06, 0.5, 0.1], drop: 0.36, blade: -0.35, lean: 0.12, toes: 1.0, poleFront: [0.25, -1, 0.5], poleBack: [-0.1, -0.5, -1] },
  // Third person, guns in the hands, from the right shoulder (right, up, forward in reach units): the carry
  // (plus its barrel pitch and turn to the left, radians) and the hip-fire hold.
  tpCarry: [0.05, -0.75, 0.45, -0.55, 0.6],
  tpHip: [0.02, -0.5, 0.62],
  // Third person aiming down the sights: the grip against the eye (right, up, forward in reach units), pulled
  // in tight so the stock sits in the shoulder and the rifle comes up to the jaw line,
  // and the head's cant and dip onto the stock.
  tpAds: [0.2, -0.55, 0.12],
  cheek: [0.22, 0.22],
  // Moving while aiming: share of chest swing removed, lean into side steps, and the rifle's trail, cant,
  // push forward, tuck back and dip (reach units and radians).
  moveFire: { steady: 0.6, lean: 0.08, trail: 0.03, cant: 0.09, push: 0.03, tuck: 0.05, dip: 0.025 },
  // Dodge roll: the rifle tucked in against the body.
  rollPose: [0.05, -0.3, -0.1, -0.7, 0.35, 0.6],
  lowReady: [0.0, -0.08, -0.04, -0.42, 0.3, 0.0],
  crouchCant: 0.07
};

// Keyframed moves. Each key: [time 0..1, gun x right, y up, z forward, pitch up, yaw left, roll,
// then weights for where the off hand goes: grip, port, belt, back, rear, out (arm thrown forward)].
const CELL_SWAP = [
  [0.0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
  [0.1, 0.05, -0.06, -0.02, 0.1, 0.18, 0.6, 1, 0, 0, 0, 0, 0],
  [0.2, 0.06, -0.08, -0.03, 0.13, 0.22, 0.8, 0, 1, 0, 0, 0, 0],
  [0.3, 0.06, -0.06, -0.03, 0.16, 0.22, 0.74, 0, 1, 0, 0, 0, 0],
  [0.44, 0.06, -0.08, -0.03, 0.12, 0.22, 0.8, 0, 0, 1, 0, 0, 0],
  [0.6, 0.06, -0.08, -0.03, 0.12, 0.22, 0.8, 0, 0, 1, 0, 0, 0],
  [0.74, 0.06, -0.08, -0.03, 0.12, 0.22, 0.8, 0, 1, 0, 0, 0, 0],
  [0.8, 0.06, -0.11, -0.05, 0.04, 0.24, 0.72, 0, 1, 0, 0, 0, 0],
  [0.88, 0.02, -0.03, -0.01, -0.04, 0.06, 0.12, 1, 0, 0, 0, 0, 0],
  [0.95, 0, 0.01, 0, -0.02, 0, -0.04, 1, 0, 0, 0, 0, 0],
  [1.0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0]
];

const ROCKET_LOAD = [
  [0.0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
  [0.1, 0.04, -0.2, -0.06, -0.4, 0.3, 0.25, 1, 0, 0, 0, 0, 0],
  [0.2, 0.04, -0.21, -0.06, -0.42, 0.3, 0.25, 0, 0, 0, 1, 0, 0],
  [0.4, 0.04, -0.21, -0.06, -0.42, 0.3, 0.25, 0, 0, 0, 1, 0, 0],
  [0.56, 0.04, -0.2, -0.06, -0.4, 0.3, 0.25, 0, 0, 0, 0, 1, 0],
  [0.63, 0.04, -0.18, -0.02, -0.36, 0.3, 0.22, 0, 0, 0, 0, 1, 0],
  [0.72, 0.04, -0.2, -0.06, -0.4, 0.3, 0.25, 0.3, 0, 0, 0, 0.7, 0],
  [0.8, 0.03, -0.15, -0.05, -0.3, 0.22, 0.18, 1, 0, 0, 0, 0, 0],
  [0.92, 0, 0.01, 0, 0.03, 0, -0.03, 1, 0, 0, 0, 0, 0],
  [1.0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0]
];

// Grenade throw: the gun drops to the side while the off hand winds back and throws overhand.
const THROW_MOVE = [
  [0.0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
  [0.15, 0.06, -0.14, -0.04, -0.3, -0.25, -0.3, 0, 0, 0, 1, 0, 0],
  [0.36, 0.06, -0.16, -0.05, -0.32, -0.28, -0.32, 0, 0, 0, 1, 0, 0],
  [0.46, 0.06, -0.15, -0.04, -0.3, -0.25, -0.3, 0, 0, 0, 0, 0, 1],
  [0.6, 0.05, -0.12, -0.03, -0.24, -0.2, -0.24, 0, 0, 0, 0, 0, 1],
  [0.82, 0.02, -0.04, -0.01, -0.06, -0.05, -0.05, 1, 0, 0, 0, 0, 0],
  [1.0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0]
];

export const MOVES = { cell: CELL_SWAP, rocket: ROCKET_LOAD, throw: THROW_MOVE };

// What the off hand carries during a move, and between which times it is in the hand.
const PROPS = {
  cell: { shape: 'cell', from: 0.2, to: 0.8 },
  rocket: { shape: 'rocket', from: 0.22, to: 0.66 },
  throw: { shape: 'nade', from: 0.1, to: 0.44 }
};

function propMesh(shape, R) {
  const g = new THREE.Group(),
    dark = new THREE.MeshBasicMaterial({ color: 0x30343a }),
    metal = new THREE.MeshBasicMaterial({ color: 0x8a9098 }),
    glow = new THREE.MeshBasicMaterial({ color: shape === 'nade' ? 0xff5a2a : 0x5fc4ff });
  const add = (geo, m, y = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.y = y;
    g.add(o);
    return o;
  };
  if (shape === 'cell') {
    add(new THREE.CylinderGeometry(R * 0.05, R * 0.05, R * 0.2, 12), dark);
    add(new THREE.CylinderGeometry(R * 0.053, R * 0.053, R * 0.045, 12), glow, R * 0.03);
    add(new THREE.CylinderGeometry(R * 0.03, R * 0.03, R * 0.03, 10), metal, R * 0.115);
  } else if (shape === 'rocket') {
    add(new THREE.CylinderGeometry(R * 0.05, R * 0.05, R * 0.3, 12), metal);
    add(new THREE.ConeGeometry(R * 0.05, R * 0.1, 12), dark, R * 0.2);
    add(new THREE.CylinderGeometry(R * 0.052, R * 0.052, R * 0.03, 12), glow, -R * 0.1);
  } else {
    add(new THREE.SphereGeometry(R * 0.055, 14, 10), metal);
    add(new THREE.CylinderGeometry(R * 0.057, R * 0.057, R * 0.02, 14), dark);
    add(new THREE.SphereGeometry(R * 0.015, 8, 6), glow, R * 0.05);
  }
  g.traverse(o => {
    o.frustumCulled = false;
    o.renderOrder = 2;
  });
  return g;
}

// Gait cycles grouped by gait and sorted by travel direction (0 = forward, +left).
function gaitSets(GAITS) {
  const S = { walk: [], run: [], crouch: [] };
  for (const g of GAITS) {
    const n = g.n,
      mean = a => {
        let x = 0,
          y = 0;
        for (let i = 0; i < n; i++) {
          x += a[i * 3];
          y += a[i * 3 + 1];
        }
        return [x / n, y / n];
      };
    // Foot timing: share of the cycle each foot stands, and when the right foot lands (the left lands at 0).
    const share = c => Math.min(0.85, Math.max(0.15, c.reduce((a, v) => a + (v > 0.5 ? 1 : 0), 0) / n));
    let tdR = 0.5;
    for (let i = 0; i < n; i++)
      if (g.cR[i] > 0.5 && g.cR[(i + n - 1) % n] <= 0.5) {
        tdR = i / n;
        break;
      }
    S[g.gait]?.push({
      ...g,
      ang: Math.atan2(g.dir[0], -g.dir[1]),
      mL: mean(g.footL),
      mR: mean(g.footR),
      mP: mean(g.pelvis),
      dutyL: share(g.cL),
      dutyR: share(g.cR),
      tdR
    });
  }
  for (const k in S) S[k].sort((a, b) => a.ang - b.ang);
  return S;
}

// A soldier's motion: its gait cycles, dodge roll and personality. Our own procedural motion by default, each
// soldier with one of a set of personalities; the captured cycles stay available for comparison.
let SOURCE = 'ours';
const MOODS = 16,
  motions = new Map();
function motion(G, rest, roll, who) {
  const sets = gaitSets(G),
    fwd = sets.walk.reduce((a, g) => (!a || Math.abs(g.ang) < Math.abs(a.ang) ? g : a), null);
  return {
    sets,
    ok: sets.walk.length > 0 && sets.run.length > 0 && sets.crouch.length > 0,
    standH: fwd ? fwd.pelvisH : rest.pelvisH,
    rest,
    roll,
    who
  };
}
export function setMotionSource(src) {
  SOURCE = src === 'captured' ? 'captured' : 'ours';
}
export function motionSource() {
  return SOURCE;
}
export function motionFor(seed) {
  const key = SOURCE === 'captured' ? 'captured' : `ours${(seed >>> 0) % MOODS}`;
  let M = motions.get(key);
  if (!M) {
    if (SOURCE === 'captured') M = motion(CAPTURED.GAITS, CAPTURED.REST, CAPTURED.ROLL, NEUTRAL);
    else {
      const who = personality(((seed >>> 0) % MOODS) * 2654435761 + 97);
      M = motion(synthGaits(who), REST_OURS, synthRoll(who), who);
    }
    motions.set(key, M);
  }
  return M;
}
// Each soldier keeps the personality it was first given for as long as it lives.
const seeds = new WeakMap();
let nextSeed = 0;
function seedOf(u) {
  let s = seeds.get(u);
  if (s === undefined) seeds.set(u, (s = nextSeed++ * 7 + 3));
  return s;
}
const REST_OURS = { pelvisH: 1.1, ankleH: 0.04 },
  ROLL_REF = synthRoll();

// The two cycles either side of a travel direction, weighted by angle.
function dirPair(set, ang, w, out) {
  const n = set.length;
  if (!n || w <= 0) return;
  let i = n - 1;
  for (let j = 0; j < n; j++) if (set[j].ang <= ang) i = j;
  const a = set[i],
    b = set[(i + 1) % n];
  let span = b.ang - a.ang,
    off = ang - a.ang;
  if (span <= 0) span += Math.PI * 2;
  if (off < 0) off += Math.PI * 2;
  const k = a === b ? 0 : Math.max(0, Math.min(1, off / span));
  out.push(a, w * (1 - k), b, w * k);
}

// Blended gait pose; every length is in leg units and every rotation a delta in the body frame.
class GaitPose {
  constructor(M) {
    this.M = M;
    this.pelvis = new Float64Array(3);
    this.pq = new Float64Array(4);
    this.cq = new Float64Array(4);
    this.f = { L: new Float64Array(3), R: new Float64Array(3) };
    this.k = { L: new Float64Array(3), R: new Float64Array(3) };
    this.q = { L: new Float64Array(4), R: new Float64Array(4) };
    this.c = { L: 0, R: 0 };
    this.list = [];
  }
  weights(ang, run, crouch) {
    const L = this.list;
    L.length = 0;
    const S = this.M.sets;
    dirPair(S.walk, ang, (1 - run) * (1 - crouch), L);
    dirPair(S.run, ang, run * (1 - crouch), L);
    dirPair(S.crouch, ang, crouch, L);
    let stride = 0,
      speed = 0,
      lean = 0,
      h = 0;
    for (let i = 0; i < L.length; i += 2) {
      const g = L[i],
        w = L[i + 1];
      stride += g.stride * w;
      speed += g.speed * w;
      lean += g.lean * w;
      h += g.pelvisH * w;
    }
    this.stride = stride;
    this.speed = speed;
    this.lean = lean;
    this.h = h;
  }
  sample(phase) {
    const L = this.list;
    this.pelvis.fill(0);
    this.pq.fill(0);
    this.cq.fill(0);
    for (const s of ['L', 'R']) {
      this.f[s].fill(0);
      this.k[s].fill(0);
      this.q[s].fill(0);
      this.c[s] = 0;
    }
    const addQ = (acc, a, i0, i1, t, w) => {
      let x = a[i0 * 4] + (a[i1 * 4] - a[i0 * 4]) * t,
        y = a[i0 * 4 + 1] + (a[i1 * 4 + 1] - a[i0 * 4 + 1]) * t,
        z = a[i0 * 4 + 2] + (a[i1 * 4 + 2] - a[i0 * 4 + 2]) * t,
        q = a[i0 * 4 + 3] + (a[i1 * 4 + 3] - a[i0 * 4 + 3]) * t;
      if (q < 0) {
        x = -x;
        y = -y;
        z = -z;
        q = -q;
      }
      acc[0] += x * w;
      acc[1] += y * w;
      acc[2] += z * w;
      acc[3] += q * w;
    };
    // Cycles are mixed in step: each one's timing is stretched so every foot lands and lifts at the same
    // moment in all of them (a shared stance share), so a walk and a run blended never drag a leg backwards
    // in mid-swing.
    let Dc = 0,
      W = 0;
    for (let i = 0; i < L.length; i += 2) {
      Dc += ((L[i].dutyL + L[i].dutyR) / 2) * L[i + 1];
      W += L[i + 1];
    }
    Dc = W > 0 ? Dc / W : 0.5;
    const wrap1 = x => ((x % 1) + 1) % 1,
      // Shared foot phase (0 at landing) to this cycle's own foot phase.
      own = (pf, duty) => (pf < Dc ? (pf / Dc) * duty : duty + ((pf - Dc) / (1 - Dc)) * (1 - duty));
    for (let i = 0; i < L.length; i += 2) {
      const g = L[i],
        w = L[i + 1];
      if (w <= 1e-4) continue;
      const n = g.n,
        at = ph => {
          const f = wrap1(ph) * n,
            i0 = Math.floor(f) % n;
          return [i0, (i0 + 1) % n, f - Math.floor(f)];
        },
        idx = {
          L: at(own(wrap1(phase), g.dutyL)),
          R: at(g.tdR + own(wrap1(phase - 0.5), g.dutyR))
        },
        [i0, i1, t] = idx.L,
        v = (a, j) => a[i0 * 3 + j] + (a[i1 * 3 + j] - a[i0 * 3 + j]) * t;
      this.pelvis[0] += (v(g.pelvis, 0) - g.mP[0]) * w;
      this.pelvis[1] += (v(g.pelvis, 1) - g.mP[1]) * w;
      this.pelvis[2] += v(g.pelvis, 2) * w;
      addQ(this.pq, g.pelvisR, i0, i1, t, w);
      addQ(this.cq, g.chestR, i0, i1, t, w);
      for (const [s, P, K, Q, C, M] of [
        ['L', g.footL, g.kneeL, g.footLR, g.cL, g.mL],
        ['R', g.footR, g.kneeR, g.footRR, g.cR, g.mR]
      ]) {
        const [i0, i1, t] = idx[s],
          v = (a, j) => a[i0 * 3 + j] + (a[i1 * 3 + j] - a[i0 * 3 + j]) * t;
        // Extra stance width some cycles carry so the feet never cross when stepping sideways.
        this.f[s][0] += (v(P, 0) - M[0] + (s === 'L' ? 1 : -1) * (g.apart || 0)) * w;
        this.f[s][1] += (v(P, 1) - M[1]) * w;
        this.f[s][2] += (v(P, 2) - this.M.rest.ankleH) * w;
        this.k[s][0] += (v(K, 0) - M[0]) * w;
        this.k[s][1] += (v(K, 1) - M[1]) * w;
        this.k[s][2] += v(K, 2) * w;
        addQ(this.q[s], Q, i0, i1, t, w);
        this.c[s] += (C[i0] + (C[i1] - C[i0]) * t) * w;
      }
    }
    for (const a of [this.pq, this.cq, this.q.L, this.q.R]) {
      const l = Math.hypot(a[0], a[1], a[2], a[3]) || 1;
      for (let j = 0; j < 4; j++) a[j] /= l;
    }
  }
}

// The dodge roll: a dive roll played faster, turned to whichever way the dodge goes.
export const ROLL_TIME = ROLL_REF.dur / 1.85;

// Share of the roll's distance covered at progress k (fast dive, slower roll, recovery).
export function rollTravel(k) {
  const ROLL = SOURCE === 'captured' && CAPTURED.ROLL ? CAPTURED.ROLL : ROLL_REF,
    n = ROLL.n,
    f = Math.max(0, Math.min(1, k)) * (n - 1),
    i = Math.min(n - 2, Math.floor(f));
  return ROLL.travel[i] + (ROLL.travel[i + 1] - ROLL.travel[i]) * (f - i);
}

class RollPose {
  constructor(R) {
    this.R = R;
    this.pelvis = new Float64Array(3);
    this.pq = new Float64Array(4);
    this.cq = new Float64Array(4);
    this.f = { L: new Float64Array(3), R: new Float64Array(3) };
    this.k = { L: new Float64Array(3), R: new Float64Array(3) };
    this.q = { L: new Float64Array(4), R: new Float64Array(4) };
  }
  sample(k) {
    const R = this.R,
      n = R.n,
      f = Math.max(0, Math.min(1, k)) * (n - 1),
      i0 = Math.min(n - 2, Math.floor(f)),
      i1 = i0 + 1,
      t = f - i0,
      v3 = (src, dst) => {
        for (let j = 0; j < 3; j++) dst[j] = src[i0 * 3 + j] + (src[i1 * 3 + j] - src[i0 * 3 + j]) * t;
      },
      q4 = (src, dst) => {
        let d = 0;
        for (let j = 0; j < 4; j++) d += src[i0 * 4 + j] * src[i1 * 4 + j];
        const sg = d < 0 ? -1 : 1;
        for (let j = 0; j < 4; j++) dst[j] = src[i0 * 4 + j] + (src[i1 * 4 + j] * sg - src[i0 * 4 + j]) * t;
        const l = Math.hypot(dst[0], dst[1], dst[2], dst[3]) || 1;
        for (let j = 0; j < 4; j++) dst[j] /= l;
      };
    v3(R.pelvis, this.pelvis);
    q4(R.pelvisR, this.pq);
    q4(R.chestR, this.cq);
    v3(R.footL, this.f.L);
    v3(R.footR, this.f.R);
    v3(R.kneeL, this.k.L);
    v3(R.kneeR, this.k.R);
    q4(R.footLR, this.q.L);
    q4(R.footRR, this.q.R);
  }
}

const _qI = new THREE.Quaternion(),
  _qr = new THREE.Quaternion(),
  _r1 = new THREE.Vector3(),
  _r2 = new THREE.Vector3();
const _Z = new THREE.Vector3(0, 0, 1),
  _v1 = new THREE.Vector3(),
  _v2 = new THREE.Vector3(),
  _v3 = new THREE.Vector3(),
  _v4 = new THREE.Vector3(),
  _v5 = new THREE.Vector3(),
  _A = new THREE.Vector3(),
  _B = new THREE.Vector3(),
  _C = new THREE.Vector3(),
  _K = new THREE.Vector3(),
  _T = new THREE.Vector3(),
  _D = new THREE.Vector3(),
  _P = new THREE.Vector3(),
  _n1 = new THREE.Vector3(),
  _n2 = new THREE.Vector3(),
  _q1 = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _q3 = new THREE.Quaternion(),
  _q4 = new THREE.Quaternion(),
  _qb = new THREE.Quaternion(),
  _m1 = new THREE.Matrix4(),
  _m2 = new THREE.Matrix4(),
  _m3 = new THREE.Matrix4(),
  _s = new THREE.Vector3(),
  _key = new Float64Array(16),
  _wts = new Float64Array(6),
  _off = new Float64Array(6),
  _off2 = new Float64Array(6);

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x),
  approach = (x, to, rate, dt) => x + (to - x) * (1 - Math.exp(-rate * dt)),
  ease = t => t * t * (3 - 2 * t),
  wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

function findBone(inst, list) {
  for (const n of list) {
    const b = inst.bone(n);
    if (b) return b;
  }
  return null;
}

function under(b, top) {
  for (let p = b; p; p = p.parent) if (p === top) return true;
  return false;
}

function setWorldQuat(bone, q) {
  bone.parent.getWorldQuaternion(_q4);
  bone.quaternion.copy(_q4.invert().multiply(q));
  bone.updateMatrixWorld(true);
}

function setWorldPos(bone, p) {
  bone.position.copy(bone.parent.worldToLocal(_v5.copy(p)));
}

function rotateWorld(bone, q) {
  bone.getWorldQuaternion(_q3);
  setWorldQuat(bone, _q3.premultiply(q));
}

// Two-bone IK in world space. Bends in the plane through the pole point, then twists the upper bone
// so the joint hinges in that plane, and finally sets the end bone's world rotation when given one.
const _it = new THREE.Vector3(),
  _ip = new THREE.Vector3(),
  _iq = new THREE.Quaternion();
function ik2(up, lo, end, target0, pole0, endQ0) {
  const target = _it.copy(target0),
    pole = _ip.copy(pole0),
    endQ = endQ0 ? _iq.copy(endQ0) : null;
  up.getWorldPosition(_A);
  lo.getWorldPosition(_B);
  end.getWorldPosition(_C);
  const l1 = _A.distanceTo(_B),
    l2 = _B.distanceTo(_C);
  if (l1 < 1e-5 || l2 < 1e-5) return;
  _D.subVectors(target, _A);
  const d = clamp(_D.length(), Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.9995);
  _D.normalize();
  _T.copy(_A).addScaledVector(_D, d);
  const c = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1),
    s = Math.sqrt(1 - c * c);
  _P.subVectors(pole, _A);
  _P.addScaledVector(_D, -_P.dot(_D));
  if (_P.lengthSq() < 1e-8) _P.set(0, 0, 1).addScaledVector(_D, -_D.z);
  _P.normalize();
  _K.copy(_A).addScaledVector(_D, l1 * c).addScaledVector(_P, l1 * s);
  rotateWorld(up, _q1.setFromUnitVectors(_v1.subVectors(_B, _A).normalize(), _v2.subVectors(_K, _A).normalize()));
  end.getWorldPosition(_C);
  _n1.subVectors(_K, _A).cross(_v3.subVectors(_C, _K));
  _n2.subVectors(_K, _A).cross(_v4.subVectors(_T, _K));
  const axis = _v1.subVectors(_K, _A).normalize();
  if (_n1.lengthSq() > 1e-6 * l1 * l1 * l2 * l2 && _n2.lengthSq() > 1e-8) {
    _n1.addScaledVector(axis, -_n1.dot(axis)).normalize();
    _n2.addScaledVector(axis, -_n2.dot(axis)).normalize();
    const ang = Math.atan2(_v3.crossVectors(_n1, _n2).dot(axis), clamp(_n1.dot(_n2), -1, 1));
    if (Math.abs(ang) > 1e-4) rotateWorld(up, _q1.setFromAxisAngle(axis, ang));
  }
  lo.getWorldPosition(_B);
  end.getWorldPosition(_C);
  rotateWorld(lo, _q1.setFromUnitVectors(_v1.subVectors(_C, _B).normalize(), _v2.subVectors(_T, _B).normalize()));
  if (endQ) setWorldQuat(end, endQ);
}

// Smooth curve through keyframes (Catmull-Rom), written into _key.
function sample(keys, t) {
  const n = keys.length;
  let i = 0;
  while (i < n - 2 && keys[i + 1][0] <= t) i++;
  const k0 = keys[Math.max(0, i - 1)],
    k1 = keys[i],
    k2 = keys[i + 1],
    k3 = keys[Math.min(n - 1, i + 2)],
    u = clamp((t - k1[0]) / Math.max(1e-6, k2[0] - k1[0]), 0, 1),
    u2 = u * u,
    u3 = u2 * u;
  for (let j = 1; j < k1.length; j++) {
    const p0 = k0[j],
      p1 = k1[j],
      p2 = k2[j],
      p3 = k3[j];
    _key[j - 1] = 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
  }
  return _key;
}

class Spring {
  constructor() {
    this.x = 0;
    this.v = 0;
  }
  step(to, k, d, dt) {
    const n = Math.max(1, Math.ceil(dt / 0.008)),
      h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += ((to - this.x) * k - this.v * d) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

function capture(u, clip, bones) {
  const inst = u.inst;
  new AnimState(inst, clip, { loop: true }).pose();
  u.holder.updateMatrixWorld(true);
  u.holder.getWorldQuaternion(_qb);
  const inv = _qb.clone().invert(),
    hp = u.holder.getWorldPosition(new THREE.Vector3()),
    sc = u.holder.getWorldScale(_s).x || 1,
    out = {};
  for (const [k, b] of Object.entries(bones)) {
    if (!b) continue;
    const p = b.getWorldPosition(new THREE.Vector3());
    out[k] = {
      rel: p.sub(hp).applyQuaternion(inv).divideScalar(sc),
      relQ: b.getWorldQuaternion(new THREE.Quaternion()).premultiply(inv),
      lp: b.position.clone(),
      lq: b.quaternion.clone()
    };
  }
  return out;
}

const mat = (p, q) => new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1));

// Barrel axis and length of a weapon model attached under the gun bone (rigid meshes), in the gun bone's
// space; the axis points to the far end (the barrel), the length runs from the gun bone to that end.
function gunShape(u, gun, hint, root = gun) {
  u.holder.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(gun.matrixWorld).invert(),
    m = new THREE.Matrix4(),
    pts = [];
  root.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || !o.geometry || !o.geometry.attributes.position) return;
    m.multiplyMatrices(inv, o.matrixWorld);
    const P = o.geometry.attributes.position;
    for (let i = 0; i < P.count; i += Math.max(1, Math.floor(P.count / 400))) pts.push(new THREE.Vector3(P.getX(i), P.getY(i), P.getZ(i)).applyMatrix4(m));
  });
  if (pts.length < 12) return null;
  const c = new THREE.Vector3();
  for (const p of pts) c.add(p);
  c.divideScalar(pts.length);
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) {
    const d = [p.x - c.x, p.y - c.y, p.z - c.z];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] += d[i] * d[j];
  }
  let v = new THREE.Vector3(1, 0.1, 0.05).normalize();
  for (let it = 0; it < 40; it++) {
    const n = new THREE.Vector3(C[0] * v.x + C[1] * v.y + C[2] * v.z, C[3] * v.x + C[4] * v.y + C[5] * v.z, C[6] * v.x + C[7] * v.y + C[8] * v.z);
    if (n.lengthSq() < 1e-12) return null;
    v = n.normalize();
  }
  let lo = Infinity,
    hi = -Infinity;
  for (const p of pts) {
    const t = p.dot(v);
    lo = Math.min(lo, t);
    hi = Math.max(hi, t);
  }
  // The barrel is the end the clips put the muzzle at, or else the end farther from the gun bone.
  if (hint && hint.lengthSq() > 1e-6 ? hint.dot(v) < 0 : -lo > hi) {
    v.negate();
    [lo, hi] = [-hi, -lo];
  }
  return hi > 1e-3 ? { axis: v, len: hi } : null;
}

// Long axis of the gun, in the gun bone's space, from the mesh vertices skinned to it (pointing toward the
// muzzle); null when the model has too few of them.
function gunAxis(inst, gun, toMuzzle) {
  const bi = inst.bones.indexOf(gun),
    restInv = gun.userData && gun.userData.restInv;
  if (bi < 0 || !restInv || !inst.skins) return null;
  const pts = [];
  for (const sk of inst.skins) {
    const g = sk.mesh && sk.mesh.geometry,
      P = g && g.attributes.position,
      SI = g && g.attributes.skinIndex,
      SW = g && g.attributes.skinWeight;
    if (!P || !SI || !SW || !sk.boneMap) continue;
    const slots = new Set();
    for (let i = 0; i < sk.boneMap.length; i++) if (sk.boneMap[i] === bi) slots.add(i);
    if (!slots.size) continue;
    for (let i = 0; i < P.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (slots.has(SI.getComponent(i, k))) w += SW.getComponent(i, k);
      if (w > 0.5) pts.push(new THREE.Vector3(P.getX(i), P.getY(i), P.getZ(i)).applyMatrix4(restInv));
    }
  }
  if (pts.length < 12) return null;
  const c = new THREE.Vector3();
  for (const p of pts) c.add(p);
  c.divideScalar(pts.length);
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) {
    const d = [p.x - c.x, p.y - c.y, p.z - c.z];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] += d[i] * d[j];
  }
  let v = new THREE.Vector3().copy(toMuzzle).normalize();
  for (let it = 0; it < 40; it++) {
    const n = new THREE.Vector3(C[0] * v.x + C[1] * v.y + C[2] * v.z, C[3] * v.x + C[4] * v.y + C[5] * v.z, C[6] * v.x + C[7] * v.y + C[8] * v.z);
    if (n.lengthSq() < 1e-12) return null;
    v = n.normalize();
  }
  if (v.dot(toMuzzle) < 0) v.negate();
  return v;
}

export class SoldierRig {
  // Returns a rig for this unit, or null when its skeleton or clips do not fit.
  static fit(u, { idle, aim, height }) {
    const inst = u.inst;
    if (!inst || !inst.bone || !aim) return null;
    const b = {};
    for (const [k, list] of Object.entries(NAMES)) b[k] = findBone(inst, list);
    const need = ['pelvis', 'chest', 'upR', 'loR', 'handR', 'upL', 'loL', 'handL', 'thighR', 'calfR', 'footR', 'thighL', 'calfL', 'footL'];
    if (need.some(k => !b[k])) return null;
    const chain = (x, y, z) => b[y].parent === b[x] && b[z].parent === b[y];
    if (!chain('thighR', 'calfR', 'footR') || !chain('thighL', 'calfL', 'footL') || !chain('upR', 'loR', 'handR') || !chain('upL', 'loL', 'handL')) return null;
    if (!under(b.chest, b.pelvis) || !under(b.thighR, b.pelvis) || !under(b.thighL, b.pelvis) || !under(b.upR, b.chest) || !under(b.upL, b.chest)) return null;
    const muzzle = inst.bones.find(x => /^MUZZLE/i.test(x.name)) || null;
    let gun = null,
      free = false,
      held = false;
    if (muzzle && under(muzzle, b.handR)) {
      gun = muzzle;
      while (gun.parent && gun.parent !== b.handR) gun = gun.parent;
      if (gun === muzzle) gun = null;
    } else {
      // A weapon held through a bone under the right hand (mods hang a hardpoint model off it): the muzzle
      // bones elsewhere in the skeleton are placeholders the clips move; the rig moves them to the barrel.
      b.handR.traverse(o => {
        if (!gun && o !== b.handR && inst.bones.includes(o) && /GUN|WEAPON|RIFLE|BLASTER|PISTOL|ATTACH/i.test(o.name)) gun = o;
      });
      if (gun) held = true;
      else {
        // A weapon on its own bone outside the arms (a shoulder launcher), named as a gun or carrying the muzzle:
        // the rig places it itself.
        const loose = inst.bones.find(o => /GUN|WEAPON|RIFLE|BLASTER|LAUNCHER/i.test(o.name) && o !== b.pelvis && !under(o, b.chest) && !under(b.chest, o));
        gun = loose || (muzzle ? muzzle.parent : null);
        if (!gun || gun === b.pelvis || gun === b.chest || under(b.chest, gun) || under(gun, b.upL)) return null;
        free = true;
      }
    }
    const real = muzzle && gun && under(muzzle, gun);
    if (gun) b.gun = gun;
    if (real) b.muzzle = muzzle;
    // A placeholder muzzle still shows where the clips put the barrel's end: it settles which end is the barrel.
    else if (muzzle) b.tip = muzzle;
    const A = capture(u, aim, b),
      I = idle ? capture(u, idle, b) : A;
    if (u.anim) u.anim.pose();
    const rig = new SoldierRig(u, b, A, I, height);
    rig.freeGun = free;
    rig.placeholders = gun && !real ? inst.bones.filter(x => /^MUZZLE/i.test(x.name) && !under(x, gun)) : [];
    return rig;
  }

  constructor(u, b, A, I, height) {
    this.u = u;
    this.b = b;
    this.A = A;
    this.I = I;
    this.height = height / (u.holder.getWorldScale(_s).x || 1);
    const len = (x, y) => I[x].rel.distanceTo(I[y].rel);
    this.leg = (len('thighR', 'calfR') + len('calfR', 'footR') + len('thighL', 'calfL') + len('calfL', 'footL')) / 2;
    this.reach = (A.upR.rel.distanceTo(A.loR.rel) + A.loR.rel.distanceTo(A.handR.rel) + A.upL.rel.distanceTo(A.loL.rel) + A.loL.rel.distanceTo(A.handL.rel)) / 2;
    // Feet stand under the hips at their idle spread.
    this.home = {
      R: new THREE.Vector3(I.footR.rel.x, I.thighR.rel.y * 0.5 + I.footR.rel.y * 0.5, I.footR.rel.z),
      L: new THREE.Vector3(I.footL.rel.x, I.thighL.rel.y * 0.5 + I.footL.rel.y * 0.5, I.footL.rel.z)
    };
    const spread = Math.max(this.leg * 0.18, Math.abs(this.home.L.x - this.home.R.x));
    const mid = (this.home.L.x + this.home.R.x) / 2;
    this.home.L.x = mid + spread / 2;
    this.home.R.x = mid - spread / 2;
    this.home.L.y = this.home.R.y = (this.home.L.y + this.home.R.y) / 2;
    this.ankle = Math.max(0, (I.footR.rel.z + I.footL.rel.z) / 2);
    this.pelvis0 = I.pelvis.rel.clone();
    this.pelvis0.x = (this.home.L.x + this.home.R.x) / 2 + (I.pelvis.rel.x - (I.footL.rel.x + I.footR.rel.x) / 2) * 0.3;
    this.pelvis0.y = this.home.R.y;
    // The gun in the hand, the off hand on the gun and the gun against the chest, from the aiming pose.
    const G = b.gun ? mat(A.gun.rel, A.gun.relQ) : mat(A.handR.rel, A.handR.relQ),
      Hr = mat(A.handR.rel, A.handR.relQ),
      Hl = mat(A.handL.rel, A.handL.relQ),
      Ch = mat(A.chest.rel, A.chest.relQ),
      Gi = G.clone().invert();
    this.gunInHand = Hr.clone().invert().multiply(G);
    this.handInGun = this.gunInHand.clone().invert();
    this.offInGun = Gi.clone().multiply(Hl);
    this.gunInChest = Ch.clone().invert().multiply(G);
    const gp = new THREE.Vector3().setFromMatrixPosition(G),
      gq = new THREE.Quaternion().setFromRotationMatrix(G),
      gqi = gq.clone().invert();
    let barrel = new THREE.Vector3(0, -1, 0);
    if (A.muzzle) {
      const d = A.muzzle.rel.clone().sub(gp);
      this.gunLen = d.length();
      if (this.gunLen > this.reach * 0.08) barrel = d.normalize();
    } else this.gunLen = this.reach * 0.6;
    this.barrel = barrel.clone().applyQuaternion(gqi).normalize();
    // The muzzle bone usually sits off the barrel line, so take the barrel from the gun's own shape.
    if (b.gun && A.muzzle) {
      const m = A.muzzle.rel.clone().sub(gp).applyQuaternion(gqi),
        axis = gunAxis(u.inst, b.gun, m);
      if (axis) this.barrel = axis;
    }
    // The weapon's fire bone inside a model attached to the gun bone (mods hang each soldier's blaster on the
    // hand as a hardpoint model): the bolts leave from it, so it is the barrel's end. The barrel runs along
    // that model's long axis, as far as the fire bone.
    const fire = b.gun && u.weapon && u.weapon.muzzles && u.weapon.muzzles[0] && u.weapon.muzzles[0].bone;
    let attached = null;
    if (fire && fire !== b.muzzle && !u.inst.bones.includes(fire))
      for (let o = fire; o && o !== b.gun; o = o.parent) if (o.parent === b.gun) attached = o;
    if (attached) {
      u.holder.updateMatrixWorld(true);
      const f = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(b.gun.matrixWorld).invert().multiply(fire.matrixWorld)),
        S = gunShape(u, b.gun, f, attached),
        axis = S ? S.axis : f.clone().normalize();
      if (f.dot(axis) > 1e-3) {
        this.barrel = axis;
        this.gunLen = f.dot(axis);
      }
    } else if (b.gun && !A.muzzle) {
      // No muzzle on the gun (an attached weapon model): barrel and length from the model itself.
      const S = gunShape(u, b.gun, A.tip ? A.tip.rel.clone().sub(gp).applyQuaternion(gqi) : null);
      if (S) {
        this.barrel = S.axis;
        this.gunLen = S.len;
      }
    }
    const up = new THREE.Vector3(0, 0, 1).applyQuaternion(gqi);
    up.addScaledVector(this.barrel, -up.dot(this.barrel)).normalize();
    this.gunUp = up;
    this.gunLeft = new THREE.Vector3().crossVectors(up, this.barrel).normalize();
    this.gunBasisInv = new THREE.Matrix4().makeBasis(this.gunLeft, this.gunUp, this.barrel).invert();
    // Two hands only when the off hand rests near the gun in the aiming pose.
    // Two hands when the off hand rests near the gun in the reference pose, or for any long gun.
    this.twoHand = new THREE.Vector3().setFromMatrixPosition(this.offInGun).length() < Math.max(this.gunLen * 1.3, this.reach * 0.55) || this.gunLen > this.reach * 0.35;
    const offP = new THREE.Vector3().setFromMatrixPosition(this.offInGun);
    if (!this.twoHand) offP.set(0, 0, 0).addScaledVector(this.barrel, this.gunLen * 0.45);
    this.anchors = {
      grip: offP,
      port: offP.clone().multiplyScalar(0.45).addScaledVector(this.gunLeft, this.reach * 0.22).addScaledVector(this.gunUp, -this.reach * 0.1),
      rear: new THREE.Vector3().addScaledVector(this.barrel, -Math.max(this.gunLen * 0.35, this.reach * 0.2)).addScaledVector(this.gunLeft, this.reach * 0.05)
    };
    this.offQInGun = new THREE.Quaternion().setFromRotationMatrix(this.offInGun);
    // Eye: above and in front of the head pivot, kept in the head's frame.
    const top = Math.max(A.head ? A.head.rel.z + this.leg * 0.15 : 0, this.height || 0);
    if (A.head) {
      const e = new THREE.Vector3(0, -this.reach * RIG.fp.eyeFwd * 0.5, Math.max(this.leg * 0.08, (top - A.head.rel.z) * RIG.fp.eyeUp));
      this.eyeInHead = e.applyQuaternion(A.head.relQ.clone().invert());
    } else this.eyeInHead = null;
    this.eyeRel = new THREE.Vector3();
    this.eyeRelStill = new THREE.Vector3();
    this.eyeOk = false;
    // State
    this.phase = 0;
    this.moveW = 0;
    this.runK = 0;
    this.sprintW = 0;
    this.crouchW = 0;
    this.adsW = 0;
    this.readyW = 0;
    this.airW = 0;
    this.vx = this.vy = 0;
    this.lx = u.x;
    this.ly = u.y;
    this.mdx = 0;
    this.mdy = -1;
    this.leanF = 0;
    this.leanS = 0;
    this.lastYaw = null;
    this.lastPitch = 0;
    this.time = 0;
    // Smooth per-soldier noise channels (frequencies around 0.2 to 0.7 Hz, random phases).
    this.nz = { f: [], p: [], q: [] };
    for (let i = 0; i < 6; i++) {
      this.nz.f.push(1.2 + Math.random() * 3.2);
      this.nz.p.push(Math.random() * 6.283);
      this.nz.q.push(Math.random() * 6.283);
    }
    this.feet = { R: { plant: null, step: null, yaw: 0, out: new THREE.Vector3() }, L: { plant: null, step: null, yaw: 0, out: new THREE.Vector3() } };
    this.sway = { x: new Spring(), y: new Spring() };
    this.rec = { z: new Spring(), p: new Spring(), r: new Spring(), y: new Spring(), roll: 0 };
    // Gun mass from its size against the arm: heavier guns kick harder and move slower.
    this.mass = clamp(0.55 + (this.gunLen / this.reach) * 0.65, 0.8, 2.2);
    this.adsS = new Spring();
    this.readyS = new Spring();
    this.inert = { x: new Spring(), y: new Spring(), z: new Spring(), vx: 0, vy: 0, vz: 0 };
    this.bobZ = 0;
    this.gunW = new THREE.Matrix4();
    this.props = new Map();
    // Motion of our own (or the captured cycles when comparing), with this soldier's personality.
    const M = (this.motion = motionFor(seedOf(u)));
    this.who = M.who;
    this.gait = M.ok ? new GaitPose(M) : null;
    this.roll = M.roll ? new RollPose(M.roll) : null;
    this.rollW = 0;
    this.camTilt = { roll: 0, pitch: 0 };
    this.eyeOverPelvis = null;
    this.rq = new THREE.Quaternion();
    this.rqi = new THREE.Quaternion();
    this.w = 0;
    this.snap = new Map();
    this.gdx = 0;
    this.gdy = -1;
    this.drivenRest = ['root', 'pelvis', 'chest', 'head', 'clavR', 'clavL', 'upR', 'loR', 'handR', 'upL', 'loL', 'handL', 'thighR', 'calfR', 'footR', 'thighL', 'calfL', 'footL', 'gun'];
  }

  // Forget motion history, for a rig that starts driving its unit again after a pause.
  reset() {
    this.lx = this.u.x;
    this.ly = this.u.y;
    this.vx = this.vy = 0;
    this.lastYaw = null;
    this.w = 0;
    this.dropFeet();
  }

  // Forget where the feet were planted (after a jump in position, or when the rig starts again).
  dropFeet() {
    for (const F of Object.values(this.feet)) {
      F.plant = null;
      F.step = null;
      F.yawOff = 0;
      F.lock = null;
      F.rel = null;
      F.off = null;
      F.last = null;
      F.raw = null;
      F.slipped = false;
    }
  }

  hideProps() {
    for (const m of this.props.values()) m.visible = false;
  }

  dispose() {
    for (const m of this.props.values()) {
      m.parent?.remove(m);
      m.traverse(o => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
    }
    this.props.clear();
  }

  // Shows the move's prop in the off hand, or hides them all.
  showProp(move) {
    const P = move && PROPS[move.kind],
      on = P && move.k >= P.from && move.k <= P.to;
    for (const [k, m] of this.props) if (!on || k !== P.shape) m.visible = false;
    if (!on) return;
    let m = this.props.get(P.shape);
    if (!m) {
      m = propMesh(P.shape, this.reach);
      this.props.set(P.shape, m);
    }
    const scene = this.u.holder.parent;
    if (m.parent !== scene && scene) scene.add(m);
    const h = this.b.handL;
    h.getWorldPosition(m.position);
    h.getWorldQuaternion(m.quaternion);
    // Sit in the palm, a little toward the fingers.
    m.position.addScaledVector(_v1.set(0, 0, -1).applyQuaternion(this.bq), this.reach * this.sc * 0.02);
    m.scale.setScalar(this.sc);
    m.visible = true;
  }

  kick(k) {
    const R = RIG.fp.recoil,
      m = this.mass,
      s = clamp(k / 0.012, 0.6, 4) * Math.sqrt(m),
      w = Math.sqrt(R.k / m);
    this.rec.z.v -= R.back * w * s;
    this.rec.p.v += R.up * w * s * (0.8 + Math.random() * 0.4);
    this.rec.y.v += R.yaw * w * s * (Math.random() - 0.5) * 2;
    this.rec.r.v += R.roll * w * s * (Math.random() - 0.5) * 2;
  }

  // World position of a point given in body space (holder frame, model units).
  toWorld(rel, out) {
    return out.copy(rel).multiplyScalar(this.sc).applyQuaternion(this.bq).add(this.hp);
  }

  solve(I) {
    const u = this.u,
      b = this.b,
      dt = Math.max(1e-4, Math.min(0.1, I.dt)),
      B = RIG.blend;
    this.time += dt;
    u.holder.updateMatrixWorld(true);
    this.bq = u.holder.getWorldQuaternion(this.bq || new THREE.Quaternion());
    this.bqi = (this.bqi || new THREE.Quaternion()).copy(this.bq).invert();
    this.hp = u.holder.getWorldPosition(this.hp || new THREE.Vector3());
    this.sc = u.holder.getWorldScale(_s).x || 1;
    // Crossfade weight: rises when the rig takes over, falls when it hands the body back.
    {
      const to = I.fadeTo ?? 1;
      if (to > this.w) this.w = Math.min(to, this.w + dt / RIG.fade.in);
      else this.w = Math.max(to, this.w - dt / RIG.fade.out);
    }
    // While fading, keep the pose the soldier had before the rig touched it this frame.
    if (this.w < 1)
      for (const k of this.drivenRest) {
        const bone = b[k];
        if (!bone) continue;
        let S = this.snap.get(k);
        if (!S) this.snap.set(k, (S = { p: new THREE.Vector3(), q: new THREE.Quaternion() }));
        S.p.copy(bone.position);
        S.q.copy(bone.quaternion);
      }
    // Rest pose for every driven bone, so nothing a clip did leaks in.
    for (const k of this.drivenRest) {
      const bone = b[k],
        r = (k === 'thighR' || k === 'calfR' || k === 'footR' || k === 'thighL' || k === 'calfL' || k === 'footL' || k === 'pelvis' || k === 'root' ? this.I : this.A)[k];
      if (bone && r) {
        bone.position.copy(r.lp);
        bone.quaternion.copy(r.lq);
      }
    }
    if (b.root) b.root.updateMatrixWorld(true);
    else u.holder.updateMatrixWorld(true);

    // Movement in body space.
    const ivx = (u.x - this.lx) / dt,
      ivy = (u.y - this.ly) / dt;
    this.lx = u.x;
    this.ly = u.y;
    const tele = Math.hypot(ivx, ivy) / this.sc > this.leg * 40;
    if (tele) this.dropFeet();
    this.vx = tele ? 0 : approach(this.vx, ivx, 18, dt);
    this.vy = tele ? 0 : approach(this.vy, ivy, 18, dt);
    _v1.set(this.vx, this.vy, 0).applyQuaternion(this.bqi).divideScalar(this.sc);
    const sx = _v1.x,
      sy = _v1.y,
      spd = Math.hypot(sx, sy),
      leg = this.leg,
      moving = spd > leg * 0.15 && !I.air;
    if (spd > leg * 0.05) {
      this.mdx = sx / spd;
      this.mdy = sy / spd;
    }
    const fwd = -this.mdy, // forward component of the move direction (body forward is -y)
      side = -this.mdx; // positive = to the right
    this.moveW = approach(this.moveW, moving ? 1 : 0, B.move, dt);
    this.runK = approach(this.runK, clamp((spd / leg - 1.2) / (RIG.runSpeed - 1.2), 0, 1), B.run, dt);
    this.sprintW = approach(this.sprintW, I.sprint && moving ? 1 : 0, B.sprint, dt);
    this.crouchW = approach(this.crouchW, I.crouch ? 1 : 0, B.crouch, dt);
    this.adsW = approach(this.adsW, I.ads ? 1 : 0, B.ads, dt);
    this.readyW = approach(this.readyW, I.ready ? 1 : 0, B.ready, dt);
    this.airW = approach(this.airW, I.air ? 1 : 0, RIG.air.rate, dt);
    const W = RIG.walk,
      Rn = RIG.run,
      rk = this.runK,
      sw = this.sprintW,
      cw = this.crouchW,
      duty = W.duty + (Rn.duty - W.duty) * rk,
      stride = leg * (W.stride + (Rn.stride - W.stride) * rk + (RIG.sprint.stride - Rn.stride) * sw * rk) * (1 + (RIG.crouch.stride - 1) * cw),
      lift = leg * (W.lift + (Rn.lift - W.lift) * rk + (RIG.sprint.lift - Rn.lift) * sw) * (1 - 0.4 * cw);
    // Gait cycles follow the travel direction a little behind it, so turns sweep through the blend.
    // Smoothed as an angle (a reversal sweeps through a side step instead of flipping at once).
    {
      const want = Math.atan2(this.mdx, -this.mdy);
      this.gang = this.gang === undefined ? want : wrap(this.gang + wrap(want - this.gang) * (1 - Math.exp(-B.dir * dt)));
      this.gdx = Math.sin(this.gang);
      this.gdy = -Math.cos(this.gang);
    }
    const G = this.gait,
      ang = this.gang;
    let warp = 1;
    if (G) {
      G.weights(ang, rk, cw);
      // No two strides alike: slow, smooth drift in cadence, step height per leg, sway, bounce and lean.
      // Cadence changes through the stride length, so planted feet still keep pace with the body.
      const nz = this.nz,
        T = this.time,
        n = i => 0.6 * Math.sin(T * nz.f[i] + nz.p[i]) + 0.4 * Math.sin(T * nz.f[i] * 2.37 + nz.q[i]),
        NV = RIG.vary;
      warp = clamp(Math.sqrt(spd / leg / Math.max(0.2, G.speed)), RIG.mocap.warpMin, RIG.mocap.warpMax + (RIG.mocap.crouchWarp - RIG.mocap.warpMax) * cw) * (1 + NV.cadence * n(0));
      if (moving) this.phase = (this.phase + (spd / (G.stride * leg * warp)) * dt) % 1;
      G.sample(this.phase);
      G.f.L[2] *= 1 + NV.lift * n(1);
      G.f.R[2] *= 1 + NV.lift * n(2);
      G.pelvis[0] *= 1 + NV.sway * n(3);
      G.pelvis[2] *= 1 + NV.bob * n(4);
      G.lean += NV.lean * n(5);
    } else if (moving) this.phase = (this.phase + (spd / stride) * dt) % 1;
    const mw = this.moveW;
    // Dodge roll: weight eases in at the dive and out over the get-up; the clip turns to the dodge direction.
    const RL = I.roll && this.roll ? this.roll : null;
    let rw = 0,
      ra = 0;
    if (RL) {
      const k = clamp(I.roll.k, 0, 1);
      rw = ease(clamp(k / 0.1, 0, 1)) * ease(clamp((1 - k) / 0.2, 0, 1));
      _v1.set(I.roll.x, I.roll.y, 0).applyQuaternion(this.bqi);
      ra = Math.atan2(_v1.x, -_v1.y);
      this.rq.setFromAxisAngle(_Z, ra);
      this.rqi.copy(this.rq).invert();
      RL.sample(k);
      const sd = Math.sin(ra),
        fd = Math.cos(ra),
        sk = Math.sin(Math.PI * k);
      this.camTilt.roll = sd * 0.32 * sk * rw;
      this.camTilt.pitch = -(0.25 + 0.35 * Math.max(0, fd)) * sk * rw;
    } else this.camTilt.roll = this.camTilt.pitch = 0;
    this.rollW = rw;
    const rotS = (x, y, out) => {
      const c = Math.cos(ra),
        sn = Math.sin(ra);
      out.x = x * c - y * sn;
      out.y = x * sn + y * c;
      return out;
    };

    // Pelvis: bob, sway, crouch, lean.
    const stanceMid = duty / 2,
      ph2 = (this.phase - stanceMid) * Math.PI * 4,
      bobAmp = leg * (W.bob + (Rn.bob - W.bob) * rk) * mw,
      bob = (1 - rk) * bobAmp * Math.cos(ph2) * 0.5 - rk * bobAmp * Math.cos(ph2) * 0.5 - bobAmp * 0.5 * rk,
      sway = leg * (W.sway + (Rn.sway - W.sway) * rk) * mw * Math.cos((this.phase - stanceMid) * Math.PI * 2) * (Math.abs(fwd) * 0.7 + 0.3);
    const gz0 = G ? G.pelvis[2] * leg * mw : 0;
    this.bobZ = G ? gz0 : bob;
    // Crouched and still: a kneel. Weight eases out as the soldier starts to move (into the crouch walk).
    const kw = cw * (1 - mw) * (1 - this.airW),
      K = RIG.kneel;
    this.kneelW = kw;
    const leanF = (K.lean * kw) + (G ? (G.lean + RIG.mocap.sprintLean * sw) * mw + RIG.crouch.lean * cw * (1 - mw) : (RIG.lean.run * rk + RIG.sprint.lean * sw) * mw * fwd + RIG.crouch.lean * cw * (1 - kw)),
      leanS = G ? 0 : RIG.lean.side * mw * side * (0.4 + rk);
    this.leanF = approach(this.leanF, leanF, 6, dt);
    this.leanS = approach(this.leanS, leanS, 6, dt);

    // Feet: gait targets in body space, idle feet planted in the world with turn steps.
    const feet = this.feet,
      gaitOut = { R: _v3, L: _v4 },
      pitchOf = { R: 0, L: 0 },
      crouchSpread = cw * leg * 0.06;
    let lowest = 0;
    for (const [k, off] of [
      ['R', 0],
      ['L', 0.5]
    ]) {
      const F = feet[k],
        home = this.home[k],
        out = gaitOut[k],
        p = (this.phase + off) % 1;
      out.copy(home);
      out.x += (k === 'L' ? 1 : -1) * crouchSpread * (1 - kw);
      let along,
        up = 0,
        pitch = 0;
      if (G) {
        // Captured foot path, stretched along the travel direction to the game's speed.
        const f = G.f[k],
          d = f[0] * this.gdx + f[1] * this.gdy;
        // Feet land closer to the centre line the faster the soldier goes, as runners do.
        const hm = (this.home.L.x + this.home.R.x) / 2,
          hx = hm + (home.x - hm) * (1 - (RIG.mocap.narrow[0] + (RIG.mocap.narrow[1] - RIG.mocap.narrow[0]) * rk) * mw * (1 - cw));
        out.x = hx + (f[0] + (warp - 1) * d * this.gdx) * leg * mw;
        out.y = home.y + (f[1] + (warp - 1) * d * this.gdy) * leg * mw;
        out.z = home.z + Math.max(0, f[2]) * leg * mw;
        const K = G.k[k],
          kd = K[0] * this.gdx + K[1] * this.gdy;
        F.knee = F.knee || new THREE.Vector3();
        F.knee.set(home.x + (K[0] + (warp - 1) * kd * this.gdx) * leg, home.y + (K[1] + (warp - 1) * kd * this.gdy) * leg - leg * 0.6, K[2] * leg);
        F.contact = G.c[k];
      } else if (p < duty) {
        const t = p / duty;
        along = stride * duty * (0.5 - t);
        pitch = t < 0.18 ? 0.28 * (1 - t / 0.18) : t > 0.7 ? -0.5 * ((t - 0.7) / 0.3) : 0;
      } else {
        const t = (p - duty) / (1 - duty),
          e = 0.5 - 0.5 * Math.cos(Math.PI * t);
        along = stride * duty * (-0.5 + e);
        up = lift * Math.sin(Math.PI * Math.pow(t, 0.75));
        pitch = -0.5 * (1 - e) + 0.28 * e;
        // Side steps swing a little wide so the legs do not cross.
        out.x += (k === 'L' ? 1 : -1) * Math.abs(side) * Math.sin(Math.PI * t) * leg * 0.08;
      }
      if (!G) {
        const dir = fwd >= -0.2 ? 1 : -1;
        pitchOf[k] = pitch * mw * (Math.abs(fwd) * dir * 0.85 + 0.15);
        out.x += this.mdx * along * mw;
        out.y += this.mdy * along * mw;
        out.z = home.z + up * mw;
      }
      // Kneel: left foot planted forward and out, right foot back on its toes under the lowered knee.
      {
        const kf = k === 'L' ? K.front : K.back;
        out.x += kf[0] * leg * kw;
        out.y += kf[1] * leg * kw;
        out.z += kf[2] * leg * kw;
      }
      // Idle: plant the foot where it is and step when the body has turned or drifted off it.
      if (mw < 0.5 && !I.air) {
        if (F.plant && !F.step) {
          _v5.copy(F.plant).sub(this.hp).applyQuaternion(this.bqi).divideScalar(this.sc);
          if (Math.hypot(_v5.x - home.x, _v5.y - home.y) > leg * RIG.mocap.reach) F.plant = null;
        }
        if (!F.plant) {
          F.plant = F.last ? F.last.clone() : this.toWorld(out, new THREE.Vector3());
          F.plantYaw = I.heading;
        }
        if (F.step) {
          F.step.t += dt / RIG.turnStep.time;
          const t = Math.min(1, F.step.t),
            e = ease(t);
          F.plant.lerpVectors(F.step.from, this.toWorld(out, _v5), e);
          F.plantYaw = F.step.yaw + wrap(I.heading - F.step.yaw) * e;
          F.lift = Math.sin(Math.PI * t) * RIG.turnStep.lift * leg;
          if (t >= 1) F.step = null;
        } else {
          F.lift = 0;
          const there = this.toWorld(out, _v5),
            dx = (there.x - F.plant.x) / this.sc,
            dy = (there.y - F.plant.y) / this.sc,
            other = feet[k === 'R' ? 'L' : 'R'],
            turned = Math.abs(wrap(I.heading - F.plantYaw)) > RIG.turnStep.yaw;
          if (!other.step && (turned || Math.hypot(dx, dy) > RIG.turnStep.dist * leg)) F.step = { t: 0, from: F.plant.clone(), yaw: F.plantYaw };
        }
        F.yawOff = wrap(F.plantYaw - I.heading) * (1 - clamp(mw * 2, 0, 1));
        _v5.copy(F.plant).sub(this.hp).applyQuaternion(this.bqi).divideScalar(this.sc);
        const k2 = clamp(mw * 2, 0, 1);
        out.x = _v5.x + (out.x - _v5.x) * k2;
        out.y = _v5.y + (out.y - _v5.y) * k2;
        out.z += (F.lift || 0) * (1 - k2);
      } else {
        F.plant = null;
        F.step = null;
        F.yawOff = 0;
        // Planted by the capture: hold the foot where it touched down until the cycle lifts it.
        if (G && !I.air) {
          if (F.lock) {
            // A held foot that drifts from where the cycle wants it (turning, a change of gait, being
            // pushed) lets go and eases back onto the cycle instead of trailing behind the body.
            _v5.copy(F.lock).sub(this.hp).applyQuaternion(this.bqi).divideScalar(this.sc);
            if (Math.hypot(_v5.x - out.x, _v5.y - out.y) > leg * RIG.mocap.slip) {
              F.rel = { x: _v5.x - out.x, y: _v5.y - out.y, t: 1 };
              F.lock = null;
              F.slipped = true;
            }
          }
          if (F.contact <= 0.5) F.slipped = false;
          if (F.contact > 0.5 && !F.slipped) {
            if (!F.lock) {
              F.lock = this.toWorld(out, new THREE.Vector3());
              // A release still easing out carries on as the smoothing offset, so the touchdown does not pop.
              if (F.rel) {
                const e = ease(F.rel.t);
                F.off = { x: F.rel.x * e + (F.off ? F.off.x * ease(F.off.t) : 0), y: F.rel.y * e + (F.off ? F.off.y * ease(F.off.t) : 0), t: 1 };
                F.rel = null;
              }
            }
            _v5.copy(F.lock).sub(this.hp).applyQuaternion(this.bqi).divideScalar(this.sc);
            out.x = _v5.x;
            out.y = _v5.y;
          } else if (F.lock) {
            _v5.copy(F.lock).sub(this.hp).applyQuaternion(this.bqi).divideScalar(this.sc);
            F.rel = { x: _v5.x - out.x, y: _v5.y - out.y, t: 1 };
            F.lock = null;
          }
          if (F.rel && !F.lock) {
            F.rel.t -= dt / RIG.mocap.release;
            if (F.rel.t <= 0) F.rel = null;
            else {
              const e = ease(F.rel.t);
              out.x += F.rel.x * e;
              out.y += F.rel.y * e;
            }
          }
        } else F.lock = F.rel = null;
      }
      if (mw < 0.5) F.lock = F.rel = null;
      if (rw > 0) {
        const f = RL.f[k],
          r = rotS(f[0], f[1], _r1);
        out.x += (r.x * leg - out.x) * rw;
        out.y += (r.y * leg - out.y) * rw;
        out.z += ((f[2] - this.motion.rest.ankleH) * leg + home.z - out.z) * rw;
        F.lock = F.rel = F.plant = F.step = null;
        F.off = null;
        const K = RL.k[k],
          rk2 = rotS(K[0], K[1], _r2);
        F.rollKnee = F.rollKnee || new THREE.Vector3();
        F.rollKnee.set(rk2.x * leg, rk2.y * leg, K[2] * leg);
      }
      // Any jump in the target (a stop, a start, a release, a blend) is carried as an offset from where
      // the foot was last shown and eased out, so the foot never pops.
      // A jump is judged on the raw target (before any easing), and eased from where the foot was shown.
      if (F.raw && F.last && !tele && rw === 0) {
        _v5.copy(F.raw).sub(this.hp).applyQuaternion(this.bqi).divideScalar(this.sc);
        if (Math.hypot(_v5.x - out.x, _v5.y - out.y) > leg * RIG.mocap.jump + spd * dt * 2.5) {
          _v5.copy(F.last).sub(this.hp).applyQuaternion(this.bqi).divideScalar(this.sc);
          F.off = { x: _v5.x - out.x, y: _v5.y - out.y, t: 1 };
        }
      }
      F.raw = this.toWorld(out, F.raw || new THREE.Vector3());
      if (F.off) {
        F.off.t -= dt / RIG.mocap.blend;
        if (F.off.t <= 0) F.off = null;
        else {
          const e = ease(F.off.t);
          out.x += F.off.x * e;
          out.y += F.off.y * e;
        }
      }
      // Ground under the foot.
      this.toWorld(out, _v5);
      const g = I.ground(_v5.x, _v5.y),
        gz = (g - this.hp.z) / this.sc;
      F.ground = gz;
      F.slope = (I.ground(_v5.x + Math.cos(I.heading) * leg * 0.15, _v5.y + Math.sin(I.heading) * leg * 0.15) - g) / (leg * 0.15 * this.sc);
      F.slopeS = (I.ground(_v5.x + Math.sin(I.heading) * leg * 0.15, _v5.y - Math.cos(I.heading) * leg * 0.15) - g) / (leg * 0.15 * this.sc);
      out.z += gz * (1 - this.airW);
      // Airborne: tuck the legs up.
      out.z += this.airW * leg * RIG.air.tuck * (k === 'L' ? 1.2 : 0.8);
      if (k === 'L') out.y -= this.airW * leg * 0.1;
      lowest = Math.min(lowest, gz * (1 - this.airW));
      F.out.copy(out);
      F.last = this.toWorld(out, F.last || new THREE.Vector3());
    }

    // Pelvis placement.
    const P0 = this.pelvis0,
      drop = cw * leg * (G ? RIG.mocap.crouchDrop : RIG.crouch.drop) * (1 - kw) + K.drop * leg * kw;
    if (G) {
      const px = G.pelvis[0],
        py = G.pelvis[1],
        pd = px * this.gdx + py * this.gdy;
      _v1.set(
        P0.x + (px + (warp - 1) * pd * this.gdx) * leg * mw,
        P0.y + (py + (warp - 1) * pd * this.gdy) * leg * mw - this.leanF * leg * 0.15,
        P0.z - drop + gz0 + (G.h - this.motion.standH) * leg * mw * (1 - cw) + Math.max(lowest, -leg * 0.35)
      );
    } else {
      _v1.set(P0.x - this.leanS * leg * 0.4, P0.y - this.leanF * leg * 0.3, P0.z - drop + bob + Math.max(lowest, -leg * 0.35));
      _v1.x -= sway;
    }
    if (rw > 0) {
      const P = RL.pelvis,
        r = rotS(P[0], P[1], _v3);
      _v1.x += (r.x * leg - _v1.x) * rw;
      _v1.y += (r.y * leg - _v1.y) * rw;
      _v1.z += (P0.z * (P[2] / this.motion.standH) - _v1.z) * rw;
    }
    this.toWorld(_v1, _v2);
    _q1.setFromAxisAngle(_v3.set(-1, 0, 0), -this.leanF * 0.6);
    _q2.setFromAxisAngle(_v4.set(0, -1, 0), this.leanS * 0.5);
    const counter = G ? 0 : RIG.chest.counter * mw * Math.sin(this.phase * Math.PI * 2) * (0.4 + 0.6 * rk);
    _q3.setFromAxisAngle(_Z, counter * 0.6 + K.blade * kw);
    _q1.multiply(_q2).premultiply(_q3);
    if (G) _q1.multiply(_q4.set(G.pq[0], G.pq[1], G.pq[2], G.pq[3]).slerp(_qI, 1 - mw));
    _q2.copy(this.bq).multiply(_q1).multiply(this.I.pelvis.relQ);
    if (rw > 0) {
      _q3.copy(this.bq).multiply(this.rq).multiply(_q4.set(RL.pq[0], RL.pq[1], RL.pq[2], RL.pq[3])).multiply(this.rqi).multiply(this.I.pelvis.relQ);
      _q2.slerp(_q3, rw);
    }
    setWorldPos(b.pelvis, _v2);
    setWorldQuat(b.pelvis, _q2);

    // Legs.
    for (const k of ['R', 'L']) {
      const F = feet[k],
        thigh = b['thigh' + k],
        calf = b['calf' + k],
        foot = b['foot' + k];
      this.toWorld(F.out, _T.set(0, 0, 0));
      const target = _K.copy(_T);
      // Knee points forward and a little out, more so in a crouch.
      _v1.set((k === 'L' ? 1 : -1) * (0.15 + cw * RIG.crouch.knee), -1, 0.2);
      // Kneeling: the back knee points down to the ground, the front knee forward and up.
      if (kw > 0) _v1.lerp(_v2.fromArray(k === 'L' ? K.poleFront : K.poleBack), kw);
      _v1.normalize().applyQuaternion(this.bq);
      thigh.getWorldPosition(_v2);
      const pole = _v2.addScaledVector(_v1, leg * 2);
      if (G && F.knee && mw > 0.05) {
        this.toWorld(F.knee, _v5);
        pole.lerp(_v5, mw);
      }
      if (rw > 0 && F.rollKnee) {
        this.toWorld(F.rollKnee, _v5);
        pole.lerp(_v5, rw);
      }
      // Foot rotation: rest pose, rolled heel-to-toe and tilted to the ground.
      const fp = clamp(pitchOf[k] + Math.atan(F.slope || 0) * (1 - this.airW) - this.airW * 0.35, -0.9, 0.9) - (k === 'R' ? K.toes * kw : 0),
        fr = clamp(Math.atan(F.slopeS || 0) * (1 - this.airW), -0.5, 0.5);
      _q1.setFromAxisAngle(_v3.set(-1, 0, 0), fp);
      _q2.setFromAxisAngle(_v4.set(0, -1, 0), -fr);
      _q3.copy(this.bq)
        .multiply(_q4.setFromAxisAngle(_Z, F.yawOff || 0))
        .multiply(_q2)
        .multiply(_q1);
      if (G) _q3.multiply(_q4.set(G.q[k][0], G.q[k][1], G.q[k][2], G.q[k][3]).slerp(_qI, 1 - mw * (1 - this.airW)));
      _q3.multiply(this.I['foot' + k].relQ);
      if (rw > 0) {
        const q = RL.q[k];
        _q4.copy(this.bq).multiply(this.rq).multiply(_qr.set(q[0], q[1], q[2], q[3])).multiply(this.rqi).multiply(this.I['foot' + k].relQ);
        _q3.slerp(_q4, rw);
      }
      // Never past 97% of the leg: a foot out of reach would snap the knee straight. It comes in along
      // the ground (keeping its height) rather than being lifted into the air.
      const tg = _P.copy(target);
      thigh.getWorldPosition(_v5);
      {
        const d = tg.distanceTo(_v5),
          max = leg * this.sc * RIG.mocap.maxLeg;
        if (d > max) {
          const dz = tg.z - _v5.z,
            hx = tg.x - _v5.x,
            hy = tg.y - _v5.y,
            h = Math.hypot(hx, hy);
          if (Math.abs(dz) < max * 0.98 && h > 1e-6) {
            const k = Math.sqrt(max * max - dz * dz) / h;
            tg.x = _v5.x + hx * k;
            tg.y = _v5.y + hy * k;
          } else tg.sub(_v5).multiplyScalar(max / d).add(_v5);
        }
      }
      ik2(thigh, calf, foot, tg, pole, _q3);
    }

    // Upper body: chest and head follow the aim.
    const aimRel = clamp(wrap(I.yaw - I.heading), -RIG.chest.maxYaw, RIG.chest.maxYaw) * (I.fp ? 1 : Math.max(this.readyW, this.adsW)),
      pitch = clamp(I.pitch, -1.2, 1.2),
      chestPitch = pitch * (I.fp ? RIG.chest.pitch : RIG.chest.pitch * Math.max(this.readyW, this.adsW));
    _q1.setFromAxisAngle(_v3.set(-1, 0, 0), chestPitch - this.leanF * 0.5 + (I.fp ? 0 : this.rec.p.x * RIG.weight.chestKick));
    _q2.setFromAxisAngle(_Z, aimRel - counter);
    _q3.copy(this.bq).multiply(_q2).multiply(_q1);
    // A shouldered rifle keeps the upper body quiet: less of the captured chest swing while aiming.
    if (G) {
      const steady = 1 - RIG.moveFire.steady * clamp(Math.max(this.readyV ?? 0, this.adsV ?? 0), 0, 1);
      _q3.multiply(_q4.set(G.cq[0], G.cq[1], G.cq[2], G.cq[3]).slerp(_qI, 1 - mw * RIG.mocap.chest * steady));
      // Shoulders dip into a sideways move.
      const r = clamp(Math.max(this.readyV ?? 0, this.adsV ?? 0), 0, 1);
      if (r > 0) _q3.premultiply(_q4.setFromAxisAngle(_v4.set(Math.cos(I.yaw), Math.sin(I.yaw), 0), -this.gdx * RIG.moveFire.lean * mw * r));
    }
    _q3.multiply(this.A.chest.relQ);
    if (rw > 0) {
      _q4.copy(this.bq).multiply(this.rq).multiply(_qr.set(RL.cq[0], RL.cq[1], RL.cq[2], RL.cq[3])).multiply(this.rqi).multiply(this.A.chest.relQ);
      _q3.slerp(_q4, rw);
    }
    setWorldQuat(b.chest, _q3);
    if (b.head) {
      const hp = I.fp ? pitch - chestPitch + this.leanF * 0.5 : (pitch - chestPitch) * RIG.head.pitch;
      _q1.setFromAxisAngle(_v3.set(-1, 0, 0), chestPitch - this.leanF * 0.5 + hp);
      _q2.setFromAxisAngle(_Z, I.fp ? wrap(I.yaw - I.heading) : aimRel + clamp(wrap(I.yaw - I.heading) - aimRel, -0.6, 0.6) * 0.7);
      _q3.copy(this.bq).multiply(_q2).multiply(_q1).multiply(this.A.head.relQ);
      // Cheek on the stock when aiming down the sights in third person: head canted and dipped to the gun.
      if (!I.fp && this.adsV > 0) {
        const a = clamp(this.adsV, 0, 1);
        _v4.set(Math.cos(I.yaw), Math.sin(I.yaw), 0);
        _q3.premultiply(_q4.setFromAxisAngle(_v4, RIG.cheek[0] * a));
        _v4.set(Math.sin(I.yaw), -Math.cos(I.yaw), 0);
        _q3.premultiply(_q4.setFromAxisAngle(_v4, -RIG.cheek[1] * a));
      }
      if (rw > 0) {
        b.chest.getWorldQuaternion(_q4).multiply(_qr.copy(this.A.chest.relQ).invert()).multiply(this.A.head.relQ);
        _q3.slerp(_q4, rw);
      }
      setWorldQuat(b.head, _q3);
      if (this.eyeInHead) {
        b.head.getWorldPosition(_v1);
        b.head.getWorldQuaternion(_q1);
        _v2.copy(this.eyeInHead).multiplyScalar(this.sc).applyQuaternion(_q1).add(_v1);
        this.eyeRel.copy(_v2).sub(this.hp).applyQuaternion(this.bqi).divideScalar(this.sc);
        // In a roll the view rides on the pelvis (dipping to the ground) instead of tumbling with the head.
        b.pelvis.getWorldPosition(_v3).sub(this.hp).applyQuaternion(this.bqi).divideScalar(this.sc);
        if (rw === 0) (this.eyeOverPelvis ||= new THREE.Vector3()).subVectors(this.eyeRel, _v3);
        else if (this.eyeOverPelvis) {
          _v4.set(0, -this.leg * 0.15, this.leg * 0.35).lerp(this.eyeOverPelvis, 1 - rw);
          this.eyeRel.lerp(_v4.add(_v3), rw);
        }
        this.eyeRelStill.copy(this.eyeRel);
        this.eyeRelStill.z -= this.bobZ * (1 - rw);
        this.eyeOk = true;
      }
    }

    if (I.fp && I.cam) {
      const C = I.cam,
        Rr = this.reach * this.sc;
      _n2.set(0, 1, 0).applyQuaternion(C.quaternion);
      _D.set(0, 0, -1).applyQuaternion(C.quaternion);
      _n1.crossVectors(_n2, _D).normalize();
      for (const [bone, a] of [
        [b.upR, RIG.fp.shoulderR],
        [b.upL, RIG.fp.shoulderL]
      ]) {
        _v1.copy(C.position).addScaledVector(_n1, -a[0] * Rr).addScaledVector(_n2, a[1] * Rr).addScaledVector(_D, a[2] * Rr);
        setWorldPos(bone, _v1);
        bone.updateMatrixWorld(true);
      }
    }
    // Weapon pose.
    this.placeGun(I, dt, fwd, side);
    // Placeholder muzzle bones (weapons attached as hardpoint models) sit at the visible barrel's end, so
    // shots leave the gun the player sees.
    if (this.placeholders && this.placeholders.length && b.gun) {
      b.gun.updateMatrixWorld(true);
      _v1.copy(this.barrel).multiplyScalar(this.gunLen).applyMatrix4(b.gun.matrixWorld);
      for (const m of this.placeholders) {
        setWorldPos(m, _v1);
        m.updateMatrixWorld(true);
      }
    }
    if (this.w < 1) {
      const e = ease(this.w);
      for (const k of this.drivenRest) {
        const bone = b[k],
          S = this.snap.get(k);
        if (!bone || !S) continue;
        _v1.copy(bone.position);
        bone.position.copy(S.p).lerp(_v1, e);
        _q1.copy(bone.quaternion);
        bone.quaternion.copy(S.q).slerp(_q1, e);
      }
      (b.root || u.holder).updateMatrixWorld(true);
      if (this.w < 0.5) this.hideProps();
    }
    return true;
  }

  // Offsets of the gun from its base pose: [right, up, forward] in reach units, [pitch up, yaw left, roll].
  offsets(I, dt, out) {
    out.fill(0);
    const add = (v, w) => {
      if (w <= 0) return;
      for (let i = 0; i < 6; i++) out[i] += v[i] * w;
    };
    const busy = I.move ? 1 : 0;
    add(RIG.sprintPose, this.sprintW * (1 - this.adsW) * (1 - busy));
    if (!I.fp && this.freeGun) add(RIG.lowReady, (1 - Math.max(this.readyV ?? this.readyW, this.adsV ?? this.adsW)) * (1 - this.sprintW));
    out[5] += RIG.crouchCant * this.crouchW * (1 - this.adsW);
    add(RIG.rollPose, this.rollW);
    // Firing on the move: the rifle cants and trails against a sideways step, pushes out going forward and
    // tucks in going back.
    {
      const r = clamp(Math.max(this.readyV ?? 0, this.adsV ?? 0), 0, 1) * this.moveW,
        M = RIG.moveFire,
        sideL = this.gdx,
        fwdC = -this.gdy;
      if (r > 0) {
        out[0] += sideL * M.trail * r;
        out[5] += -sideL * M.cant * r * (1 - 0.5 * (this.adsV ?? 0));
        out[2] += (fwdC > 0 ? M.push : M.tuck) * fwdC * r;
        out[3] += (fwdC > 0 ? -M.dip : M.dip * 0.5) * Math.abs(fwdC) * r;
      }
    }
    return out;
  }

  placeGun(I, dt, fwd, side) {
    const b = this.b,
      R = this.reach * this.sc,
      F = RIG.fp,
      G = this.gunW;
    const yawV = this.lastYaw === null ? 0 : wrap(I.yaw - this.lastYaw) / dt,
      pitV = this.lastYaw === null ? 0 : (I.pitch - this.lastPitch) / dt;
    this.lastYaw = I.yaw;
    this.lastPitch = I.pitch;
    // How this soldier holds and settles the rifle (the player's own first-person view stays neutral).
    const Wa = !I.fp && this.who ? this.who.aim : null,
      S = F.sway,
      adsK = (1 - 0.7 * this.adsW) * (Wa ? Wa.sway : 1);
    const sx = this.sway.x.step(clamp(-yawV * S.look, -S.max, S.max) * adsK - side * S.move * this.moveW * adsK, S.k, S.d, dt),
      sy = this.sway.y.step(clamp(-pitV * S.look, -S.max, S.max) * adsK, S.k, S.d, dt);
    const Rc = F.recoil,
      m = this.mass,
      rk = Rc.k / m,
      rd = Rc.d / Math.sqrt(m),
      rz = this.rec.z.step(0, rk, rd, dt),
      rp = this.rec.p.step(0, rk, rd, dt),
      ry = this.rec.y.step(0, rk, rd, dt),
      rr = this.rec.r.step(0, rk, rd, dt);
    // Raising and aiming down the sights move the gun's mass: springy, settling with a small overshoot.
    {
      const Wt = RIG.weight,
        spring = (S, to, k0) => {
          const k = k0 / m;
          return S.step(to, k, 2 * Math.sqrt(k) * Wt.damp, dt);
        };
      const brisk = Wa ? Wa.raise : 1;
      this.adsV = clamp(spring(this.adsS, I.ads ? 1 : 0, Wt.ads * brisk), -0.08, 1.08);
      this.readyV = clamp(spring(this.readyS, I.ready || I.fp ? 1 : 0, Wt.raise * brisk), -0.08, 1.08);
      // Inertia: the gun trails when the body speeds up and swings on when it slows.
      const In = this.inert,
        ax = (this.vx - In.vx) / dt,
        ay = (this.vy - In.vy) / dt;
      In.vx = this.vx;
      In.vy = this.vy;
      _v4.set(ax, ay, 0).applyQuaternion(this.bqi).divideScalar(this.sc * this.leg);
      const c = Wt.inertia * m,
        lim = Wt.inertiaMax;
      this.inX = In.x.step(clamp(_v4.x * c, -lim, lim), 90 / m, 2 * Math.sqrt(90 / m) * 0.6, dt);
      this.inY = In.y.step(clamp(_v4.y * c, -lim, lim), 90 / m, 2 * Math.sqrt(90 / m) * 0.6, dt);
    }
    // Frame the offsets are given in: L (left), U (up), Fw (forward).
    const L = _n1,
      U = _n2,
      Fw = _D,
      grip = _T;
    const aimP = I.aimPoint;
    if (I.fp && I.cam) {
      const C = I.cam;
      U.set(0, 1, 0).applyQuaternion(C.quaternion);
      Fw.set(0, 0, -1).applyQuaternion(C.quaternion);
      L.crossVectors(U, Fw).normalize();
      const hip = F.hip,
        ads = F.ads,
        a = this.adsV;
      const x = hip[0] + (ads[0] - hip[0]) * a,
        y = hip[1] + (ads[1] - hip[1]) * a,
        z = hip[2] + (ads[2] - hip[2]) * a;
      grip.copy(C.position).addScaledVector(L, -x * R).addScaledVector(U, y * R).addScaledVector(Fw, z * R);
    } else {
      const r = clamp(Math.max(this.readyV, this.adsV), 0, 1);
      if (this.freeGun) {
        // A weapon on its own bone (shoulder launcher): from the chest the way the aiming pose holds it.
        _m1.copy(b.chest.matrixWorld);
        G.multiplyMatrices(_m1, this.gunInChest);
        grip.setFromMatrixPosition(G);
        Fw.set(0, 0, 0);
        if (aimP) Fw.copy(aimP).sub(grip);
        if (Fw.lengthSq() < (R * 2) ** 2) Fw.set(Math.cos(I.yaw) * Math.cos(I.pitch), Math.sin(I.yaw) * Math.cos(I.pitch), Math.sin(I.pitch));
        Fw.normalize();
        _v4.copy(this.barrel).applyQuaternion(_q1.setFromRotationMatrix(_m3.extractRotation(G)));
        Fw.multiplyScalar(r).addScaledVector(_v4, 1 - r).normalize();
      } else {
        // A gun in the hands, placed from the right shoulder the same way for every model (the models' own
        // attack poses vary too much): carried low across the body, or at the hip on the target when ready.
        const yaw = I.heading + clamp(wrap(I.yaw - I.heading), -RIG.chest.maxYaw, RIG.chest.maxYaw) * r,
          fx = Math.cos(yaw),
          fy = Math.sin(yaw),
          C = RIG.tpCarry,
          H = RIG.tpHip;
        b.upR.getWorldPosition(_v3);
        const at = (P, out) => out.set(_v3.x + (fx * P[2] + fy * P[0]) * R, _v3.y + (fy * P[2] - fx * P[0]) * R, _v3.z + P[1] * R);
        at(C, grip);
        at(H, _v4);
        grip.lerp(_v4, r);
        // Carry direction: forward, pitched down and turned across to the left.
        const cp = Math.cos(C[3]),
          cl = Math.sin(C[4]),
          cf = Math.cos(C[4]);
        _v4.set((fx * cf - fy * cl) * cp, (fy * cf + fx * cl) * cp, Math.sin(C[3]));
        Fw.set(0, 0, 0);
        if (aimP) Fw.copy(aimP).sub(grip);
        if (Fw.lengthSq() < (R * 2) ** 2) Fw.set(Math.cos(I.yaw) * Math.cos(I.pitch), Math.sin(I.yaw) * Math.cos(I.pitch), Math.sin(I.pitch));
        Fw.normalize().multiplyScalar(r).addScaledVector(_v4, 1 - r).normalize();
      }
      U.set(0, 0, 1).addScaledVector(Fw, -Fw.z).normalize();
      L.crossVectors(U, Fw).normalize();
      // Aiming down the sights: the rifle comes up to the shoulder with the sight line just under the eye.
      const a = clamp(this.adsV ?? 0, 0, 1);
      if (a > 0 && this.eyeOk) {
        const T = RIG.tpAds;
        this.toWorld(this.eyeRel, _v3);
        _v4
          .copy(_v3)
          .addScaledVector(L, -(T[0] + (Wa ? Wa.out : 0)) * R)
          .addScaledVector(U, (T[1] + (Wa ? Wa.cheek : 0)) * R)
          .addScaledVector(Fw, T[2] * R);
        grip.lerp(_v4, a);
      }
    }
    // Barrel direction: in first person parallel to the view (a slight cant in from the hip), so the
    // sights line up under the crosshair; in third person on the target.
    _v1.copy(Fw);
    if (I.fp) _v1.addScaledVector(L, F.toe * (1 - this.adsW)).normalize();
    else if (aimP && (this.readyW > 0.5 || this.adsW > 0.5)) {
      _v2.copy(aimP).sub(grip);
      if (_v2.lengthSq() > (R * 3) ** 2) _v1.copy(_v2).normalize();
    }
    // Base gun rotation: barrel along _v1, gun up along U.
    _v2.copy(U).addScaledVector(_v1, -U.dot(_v1)).normalize();
    _v3.crossVectors(_v2, _v1).normalize();
    _m1.makeBasis(_v3, _v2, _v1).multiply(this.gunBasisInv);
    _q1.setFromRotationMatrix(_m1);
    // Offsets: stance, sprint, moves, sway, bob, recoil.
    const off = this.offsets(I, dt, _off);
    if (I.move) {
      const keys = MOVES[I.move.kind];
      if (keys) {
        const k = sample(keys, clamp(I.move.k, 0, 1));
        for (let i = 0; i < 6; i++) off[i] += k[i];
        for (let i = 0; i < 6; i++) _wts[i] = Math.max(0, k[6 + i]);
      }
    } else {
      _wts.fill(0);
      _wts[0] = 1;
    }
    if (I.fp) {
      const bb = F.bob,
        bk = this.moveW * (1 - this.airW) * (1 - (1 - bb.ads) * this.adsW) * (1 + (bb.sprint - 1) * this.sprintW) * (0.6 + 0.4 * this.runK),
        a = this.phase * Math.PI * 2;
      off[0] += Math.sin(a) * bb.x * bk + sx * 0.5;
      off[1] += -Math.abs(Math.cos(a)) * bb.y * bk + sy * 0.5 + Math.sin(this.time * F.breathe.rate) * F.breathe.y * (1 - 0.6 * this.adsW);
      off[3] += sy + Math.sin(this.time * F.breathe.rate * 0.8) * F.breathe.pitch * (1 - 0.6 * this.adsW);
      off[4] += sx;
      off[5] += Math.sin(a) * bb.roll * bk;
      off[1] += -(I.dip || 0) / R + this.airW * 0.03;
      off[3] -= this.airW * 0.04;
    } else {
      // Third person: the carried rifle rides the stride, bouncing with each footfall, swinging with the
      // chest's counter-turn and rolling a little; much steadier at the shoulder.
      const T = RIG.tpBob,
        k = this.moveW * (1 - this.airW) * (1 - T.ads * this.adsW) * (0.5 + 0.5 * this.runK) * (Wa ? Wa.sway : 1),
        a = this.phase * Math.PI * 2;
      off[1] += -Math.abs(Math.cos(a)) * T.y * k + T.y * 0.5 * k;
      off[4] += Math.sin(a) * T.yaw * k;
      off[5] += Math.sin(a + 0.6) * T.roll * k;
      off[3] += Math.cos(2 * a) * T.pitch * k;
    }
    if (Wa) {
      // Third person: each soldier's own slight cant and breathing while the rifle is up.
      const up = clamp(Math.max(this.readyV ?? 0, this.adsV ?? 0), 0, 1);
      off[5] += Wa.cant * up;
      off[3] += Math.sin(this.time * F.breathe.rate * Wa.breath) * F.breathe.pitch * 0.6 * up * (1 - this.moveW);
      off[1] += Math.sin(this.time * F.breathe.rate * Wa.breath + 0.6) * F.breathe.y * 0.6 * up * (1 - this.moveW);
    }
    off[2] += rz;
    off[3] += rp;
    off[4] += ry;
    off[5] += rr;
    // Body-space inertia: x is left in the body frame, y is back (forward is -y).
    off[0] += this.inX || 0;
    off[2] += this.inY || 0;
    off[3] -= (this.inY || 0) * 0.6;
    grip.addScaledVector(L, -off[0] * R).addScaledVector(U, off[1] * R).addScaledVector(Fw, off[2] * R);
    _q2.setFromAxisAngle(U, off[4]);
    _q3.setFromAxisAngle(L, -off[3]);
    _q2.premultiply(_q3);
    _q3.setFromAxisAngle(Fw, off[5]);
    _q2.premultiply(_q3);
    _q1.premultiply(_q2);
    G.compose(grip, _q1, _s.set(this.sc, this.sc, this.sc));
    // Keep the gun within reach of the right shoulder.
    b.upR.getWorldPosition(_v4);
    _m2.multiplyMatrices(G, this.handInGun);
    _v5.setFromMatrixPosition(_m2);
    const maxR = this.reach * this.sc * 0.97,
      dR = _v5.distanceTo(_v4);
    if (dR > maxR) {
      _v1.subVectors(_v4, _v5).multiplyScalar((dR - maxR) / dR);
      grip.add(_v1);
      G.compose(grip, _q1, _s.set(this.sc, this.sc, this.sc));
      _m2.multiplyMatrices(G, this.handInGun);
    }
    // Right hand holds the gun.
    const handQ = _q2.setFromRotationMatrix(_m3.extractRotation(_m2)),
      handP = _v5.setFromMatrixPosition(_m2).clone();
    _v1.set(-0.6, 0.25, -1).normalize().applyQuaternion(this.bq);
    b.upR.getWorldPosition(_v2);
    const poleR = _v2.addScaledVector(_v1, this.reach * this.sc).clone();
    ik2(b.upR, b.loR, b.handR, handP, poleR, handQ.clone());
    if (b.gun && this.freeGun) {
      setWorldPos(b.gun, _v4.setFromMatrixPosition(G));
      setWorldQuat(b.gun, _q4.setFromRotationMatrix(_m3.extractRotation(G)).clone());
    } else if (b.gun) {
      b.gun.position.copy(this.A.gun.lp);
      b.gun.quaternion.copy(this.A.gun.lq);
      b.gun.updateMatrixWorld(true);
    }
    // Off hand: blend of where the move sends it.
    if (this.twoHand || I.move) {
      const sum = _wts[0] + _wts[1] + _wts[2] + _wts[3] + _wts[4] + _wts[5] || 1,
        tgt = _v3.set(0, 0, 0);
      const A = this.anchors;
      if (_wts[0]) tgt.addScaledVector(_v4.copy(A.grip).applyMatrix4(G), _wts[0] / sum);
      if (_wts[1]) tgt.addScaledVector(_v4.copy(A.port).applyMatrix4(G), _wts[1] / sum);
      if (_wts[4]) tgt.addScaledVector(_v4.copy(A.rear).applyMatrix4(G), _wts[4] / sum);
      if (_wts[2]) {
        _v1.set(this.home.L.x + this.leg * 0.12, -this.reach * 0.15, this.pelvis0.z - this.crouchW * this.leg * RIG.crouch.drop);
        tgt.addScaledVector(this.toWorld(_v1, _v4), _wts[2] / sum);
      }
      if (_wts[3]) {
        b.upL.getWorldPosition(_v4);
        _v1.set(0.1, 0.35, 0.3).applyQuaternion(this.bq).multiplyScalar(this.reach * this.sc);
        tgt.addScaledVector(_v4.add(_v1), _wts[3] / sum);
      }
      if (_wts[5]) {
        b.upL.getWorldPosition(_v4);
        const cp = Math.cos(I.pitch);
        _v1.set(Math.cos(I.yaw) * cp, Math.sin(I.yaw) * cp, Math.sin(I.pitch) + 0.25);
        tgt.addScaledVector(_v4.addScaledVector(_v1, this.reach * this.sc * 0.95), _wts[5] / sum);
      }
      if (!this.twoHand) {
        const k = 1 - _wts[0] / sum;
        b.handL.getWorldPosition(_v4);
        tgt.lerpVectors(_v4, tgt, k);
      }
      _q1.setFromRotationMatrix(_m3.extractRotation(G)).multiply(this.offQInGun);
      _v1.set(0.7, 0.1, -1).normalize().applyQuaternion(this.bq);
      b.upL.getWorldPosition(_v2);
      const poleL = _v2.addScaledVector(_v1, this.reach * this.sc).clone();
      ik2(b.upL, b.loL, b.handL, tgt.clone(), poleL, _q1.clone());
    }
    this.showProp(I.move);
  }
}
