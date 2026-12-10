// The targeting computers in the first-person cockpits (sfcockpitview.js mounts their screens). They work with the HUD
// off: each shows the battle from the pilot's seat, so the middle of the screen is where the guns point.
//   the craft   the target, drawn as a wireframe turned the way it is really facing; its line runs ahead of its nose.
//               Facing you or facing away shows as the usual arrow signs: a ringed dot is its point, a ringed cross
//               its tail.
//   the mark    where to aim so the shots meet the target: the same point as the HUD's lead ring
//               (sfdogfightai.js playerLeadPoint). Bring it to the middle. Each cockpit's own sign of a firing
//               solution then shows: the same cone and range the guns settle on a target in (sim.js, fireFighter).
//   missiles    a craft with missiles left also shows where a missile meets the target (playerMissileLeadPoint), as a
//               diamond in MISSILE_LEAD, the same on every screen and on the HUD. It stays on Hardcore.
// A target far off the nose is shown with an arrow the way to turn, and no mark until it is in view. Every craft's screen is its own.
// All of it is drawing: nothing here touches the simulation.

import { playerLeadPoint, playerMissileLeadPoint, showsMissileLead } from './sfdogfightai.js';
import { cockpitFor } from './sfcockpitvariants.js';

export const SCOPE_SIZE = 256;
const S = SCOPE_SIZE,
  C = S / 2,
  R = C - 22;
// what the guns settle on a target within (sim.js fireFighter)
export const SOLUTION_CONE = 0.075;
export const SOLUTION_RANGE = 2200;
// the widest angle off the nose a screen shows (radians); the middle of it is drawn larger, for aiming
const TORP_LOCK = 2; // ui.js torpedoLockTimer when locked on
const FIELD = 0.62;
const ZOOM = 9;

const _lead = { x: 0, y: 0, z: 0 },
  _missile = { x: 0, y: 0, z: 0 };
// the missile lead marker's colour, here and on the HUD (sfhud.js)
export const MISSILE_LEAD = '#c88cff';
// a world point `p` from the pilot's eye
const ahead = (p, eye) => [p.x - eye.x, p.y - eye.y, p.z - eye.z];

// A world direction in the ship's own frame (x right, y up, z back), as its orientation (a quaternion) has it.
function toShip(q, x, y, z) {
  const qx = -q.x,
    qy = -q.y,
    qz = -q.z,
    w = q.w;
  const tx = 2 * (qy * z - qz * y),
    ty = 2 * (qz * x - qx * z),
    tz = 2 * (qx * y - qy * x);
  return { x: x + w * tx + (qy * tz - qz * ty), y: y + w * ty + (qz * tx - qx * tz), z: z + w * tz + (qx * ty - qy * tx) };
}

// Where a point in the ship's frame is on a screen: pixels from its middle, and how far off the nose (radians).
function place(v) {
  const side = Math.hypot(v.x, v.y),
    off = Math.atan2(side, -v.z);
  const r = (R * Math.log1p(ZOOM * Math.min(off, FIELD))) / Math.log1p(ZOOM * FIELD);
  // dead behind: no way to turn is shorter, so it shows below
  const ux = side > 1e-6 ? v.x / side : 0,
    uy = side > 1e-6 ? v.y / side : -1;
  return { x: ux * r, y: -uy * r, ux, uy: -uy, off, out: off > FIELD };
}

// What a targeting computer knows, from the pilot's eye (`eye`, the ship's orientation `q`): null with no target.
export function scopeSolution(state, eye, q) {
  const f = state?.fighter,
    t = state?.target;
  if (!f || !t || t.dead || f.hyper || !eye || !q) return null;
  playerLeadPoint(f, t, state.targetHp, _lead);
  const lead = place(toShip(q, _lead.x - eye.x, _lead.y - eye.y, _lead.z - eye.z));
  const mark = place(toShip(q, t.x - eye.x, t.y - eye.y, (t.z || 0) - eye.z));
  const missile = showsMissileLead(state) ? place(toShip(q, ...ahead(playerMissileLeadPoint(f, t, state.targetHp, _missile), eye))) : null;
  const dist = Math.hypot(t.x - f.x, t.y - f.y, (t.z || 0) - (f.z || 0));
  // the target's own axes (as chaseview.js has a ship's), in our frame
  const h = t.heading || 0,
    p = t.pitch || 0,
    roll = t.roll || 0;
  const ch = Math.cos(h),
    sh = Math.sin(h),
    cp = Math.cos(p),
    sp = Math.sin(p),
    cr = Math.cos(roll),
    sr = Math.sin(roll);
  const F = [ch * cp, sh * cp, sp],
    U = [-ch * sp * cr - sh * sr, -sh * sp * cr + ch * sr, cp * cr];
  const X = [F[1] * U[2] - F[2] * U[1], F[2] * U[0] - F[0] * U[2], F[0] * U[1] - F[1] * U[0]];
  const range = dist - (t.hitRadius || 0);
  const inRange = range <= SOLUTION_RANGE;
  return {
    lead,
    mark,
    missile,
    dist,
    inRange,
    on: inRange && lead.off <= SOLUTION_CONE,
    near: Math.max(0, 1 - lead.off / FIELD), // 1 on the mark, 0 at the rim
    facing: (F[0] * (f.x - t.x) + F[1] * (f.y - t.y) + F[2] * ((f.z || 0) - (t.z || 0))) / (dist || 1), // 1 at us, -1 away
    fwd: toShip(q, ...F),
    up: toShip(q, ...U),
    right: toShip(q, ...X),
    model: modelFor(t),
    // the torpedoes: null out of range, or with none to fire (concussion missiles are not guided), else how far locked on, 0 to 1
    torp: state.torpInRange ? Math.min(1, (state.torpedoLock || 0) / TORP_LOCK) : null
  };
}

// Wireframes, as lines of points (x right, y up, z back; about one unit long), by the sort of craft.
const hex = (x, w) => [0, 1, 2, 3, 4, 5, 0].map(i => [x, Math.sin((i * Math.PI) / 3) * 0.85 * w, Math.cos((i * Math.PI) / 3) * w]);
const MODELS = {
  dart: [
    [[0, 0, -1], [-0.8, 0, 0.7], [0, 0, 0.4], [0.8, 0, 0.7], [0, 0, -1]],
    [[0, 0, -1], [0, 0.3, 0.5], [0, 0, 0.4]]
  ],
  tie: [hex(-0.7, 0.85), hex(0.7, 0.85), [[-0.7, 0, 0], [0.7, 0, 0]], [[-0.22, 0.22, -0.2], [0.22, 0.22, -0.2], [0.22, -0.22, -0.2], [-0.22, -0.22, -0.2], [-0.22, 0.22, -0.2]]],
  foils: [
    [[0, 0.1, -1.1], [-0.14, 0, 0.7], [0.14, 0, 0.7], [0, 0.1, -1.1]],
    [[-0.9, 0.4, -0.2], [-0.9, 0.4, 0.5], [0.9, -0.4, 0.5], [0.9, -0.4, -0.2]],
    [[0.9, 0.4, -0.2], [0.9, 0.4, 0.5], [-0.9, -0.4, 0.5], [-0.9, -0.4, -0.2]]
  ],
  disc: [
    [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => [Math.sin((i * Math.PI) / 4) * 0.8, 0, Math.cos((i * Math.PI) / 4) * 0.8]),
    [[-0.45, 0, -0.65], [-0.3, 0, -1.1], [-0.08, 0, -0.75], [0.08, 0, -0.75], [0.3, 0, -1.1], [0.45, 0, -0.65]]
  ],
  ship: [
    [[0, 0, -1.3], [-0.55, -0.12, 0.9], [0.55, -0.12, 0.9], [0, 0, -1.3]],
    [[0, 0, -1.3], [-0.3, 0.2, 0.9], [0.3, 0.2, 0.9], [0, 0, -1.3]],
    [[-0.16, 0.25, 0.55], [-0.16, 0.5, 0.8], [0.16, 0.5, 0.8], [0.16, 0.25, 0.55]]
  ]
};
function modelFor(t) {
  if (!t.isFighter) return MODELS.ship;
  const name = t.type?.name || '',
    c = cockpitFor(name);
  if (c.startsWith('tie_')) return MODELS.tie;
  // (craft with four wings round a round body, or split ones)
  if (/ARC_?170|E_WING|SSIS/i.test(name)) return MODELS.foils;
  if (c === 'rebel_xwing' || c === 'rebel_bwing') return MODELS.foils;
  return c === 'rebel_falcon' ? MODELS.disc : MODELS.dart;
}

// --- drawing, around the middle of the screen ---
const line = (g, ...pts) => {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
};
const ring = (g, r, a = 0, b = Math.PI * 2, x = 0, y = 0) => {
  g.beginPath();
  g.arc(x, y, Math.max(0, r), a, b);
  g.stroke();
};
const cross = (g, r, gap = 0) => {
  line(g, [-r, 0], [-gap, 0]);
  line(g, [gap, 0], [r, 0]);
  line(g, [0, -r], [0, -gap]);
  line(g, [0, gap], [0, r]);
};
// four corners of a box
const corners = (g, w, h, n, x = 0, y = 0) => {
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) line(g, [x + sx * (w - n), y + sy * h], [x + sx * w, y + sy * h], [x + sx * w, y + sy * (h - n)]);
};
const poly = (g, n, r, turn = 0, x = 0, y = 0) => line(g, ...Array.from({ length: n + 1 }, (_, i) => [x + Math.cos(turn + (i * 2 * Math.PI) / n) * r, y + Math.sin(turn + (i * 2 * Math.PI) / n) * r]));
const text = (g, s, x, y, size = 19, align = 'center') => {
  g.font = `bold ${size}px Consolas, monospace`;
  g.textAlign = align;
  g.fillText(s, x, y);
};
const range = sol => String(Math.min(9999, Math.round(sol.dist))).padStart(4, '0');
// how far through the guns' range it is: 0 alongside, 1 at its edge or beyond
const reach = sol => Math.min(1, sol.dist / SOLUTION_RANGE);

// The target as a wireframe, turned as it is.
function craft(g, sol, x = sol.mark.x, y = sol.mark.y, size = 0) {
  const k = size || 23 + 15 * (1 - reach(sol));
  const at = (vx, vy, vz) => [x + (sol.right.x * vx + sol.up.x * vy - sol.fwd.x * vz) * k, y - (sol.right.y * vx + sol.up.y * vy - sol.fwd.y * vz) * k];
  for (const l of sol.model) line(g, ...l.map(v => at(...v)));
  // which way it is going
  const nose = at(0, 0, -1),
    tip = at(0, 0, -2);
  g.save();
  g.globalAlpha *= 0.8;
  line(g, nose, tip);
  const side = Math.hypot(sol.fwd.x, sol.fwd.y);
  if (side > 0.35) {
    const a = Math.atan2(tip[1] - nose[1], tip[0] - nose[0]);
    line(g, [tip[0] - 8 * Math.cos(a - 0.5), tip[1] - 8 * Math.sin(a - 0.5)], tip, [tip[0] - 8 * Math.cos(a + 0.5), tip[1] - 8 * Math.sin(a + 0.5)]);
  } else {
    ring(g, k * 1.35, 0, Math.PI * 2, x, y);
    if (sol.facing > 0) {
      g.beginPath();
      g.arc(x, y, 4, 0, Math.PI * 2);
      g.fill();
    } else {
      const d = k * 0.95;
      line(g, [x - d, y - d], [x + d, y + d]);
      line(g, [x - d, y + d], [x + d, y - d]);
    }
  }
  g.restore();
}

// Off the edge: an arrow at the rim, the way to turn.
function turnArrow(g, sol) {
  if (!sol.mark.out) return;
  const a = Math.atan2(sol.mark.uy, sol.mark.ux),
    x = Math.cos(a) * (R + 16),
    y = Math.sin(a) * (R + 16);
  g.beginPath();
  for (const [r, t] of [[0, 0], [17, 2.7], [17, -2.7]]) g.lineTo(x + Math.cos(a + t) * r, y + Math.sin(a + t) * r);
  g.closePath();
  g.fill();
}

// target and mark joined, the mark drawn by the cockpit
function plot(g, st, sol, mark) {
  const { lead } = sol;
  g.lineWidth = 2.5;
  g.strokeStyle = g.fillStyle = st.target;
  turnArrow(g, sol);
  if (sol.mark.out) return craft(g, sol, sol.mark.x * 0.55, sol.mark.y * 0.55);
  craft(g, sol);
  g.save();
  g.globalAlpha = 0.6;
  g.setLineDash([5, 5]);
  g.lineWidth = 2;
  line(g, [sol.mark.x, sol.mark.y], [lead.x, lead.y]);
  g.restore();
  g.lineWidth = 3.5;
  g.strokeStyle = g.fillStyle = sol.on ? st.hot : st.col;
  mark(lead.x, lead.y);
}

// Each cockpit's screen. `draw(g, sol, st, time)` with the pen at the middle and `st.col` picked; `sol` is null with no
// target. `pair` is a second screen of its own; a screen that `moves` does so with no target too. The colors: the screen's, the target's, and a firing solution's.
export const SCOPES = {
  // A long corridor of frames with the guns' line down the middle, closing as the range does
  rebel_xwing: {
    col: '#ffb02e',
    target: '#ffe9a8',
    hot: '#ff4a2e',
    draw(g, sol, st, time) {
      g.globalAlpha = 0.4;
      for (const [x, y] of [[-1, -0.8], [1, -0.8], [1, 0.8], [-1, 0.8]]) line(g, [x * 8, y * 8], [x * C, y * C]);
      const run = sol ? (sol.dist % 400) / 400 : 0;
      for (let i = 0; i < 5; i++) {
        const r = 10 * Math.pow(1.72, i + 1 - run);
        if (r < C) g.strokeRect(-r, -r * 0.8, r * 2, r * 1.6);
      }
      g.globalAlpha = 1;
      cross(g, 20, 7);
      if (!sol) return;
      plot(g, st, sol, (x, y) => g.strokeRect(x - 12, y - 10, 24, 20));
      text(g, range(sol), 0, C - 12);
      if (sol.on) corners(g, 34, 28, 12);
    }
  },
  // A bombsight: a ring marked in steps, and a range ladder with a falling pointer
  rebel_ywing: {
    col: '#ffa436',
    target: '#ffe2b0',
    hot: '#ff5230',
    draw(g, sol, st) {
      g.globalAlpha = 0.55;
      ring(g, 34);
      ring(g, 76);
      cross(g, 92, 12);
      for (let i = 1; i < 6; i++) for (const s of [-1, 1]) line(g, [s * i * 15, -5], [s * i * 15, 5]);
      for (let i = 0; i <= 8; i++) line(g, [C - 26, -80 + i * 20], [C - (i % 4 ? 16 : 10), -80 + i * 20]);
      g.globalAlpha = 1;
      if (!sol) return;
      const y = 80 - reach(sol) * 160;
      line(g, [C - 42, y - 8], [C - 28, y], [C - 42, y + 8]);
      plot(g, st, sol, (x, v) => (ring(g, 12, 0, Math.PI * 2, x, v), line(g, [x - 18, v], [x + 18, v])));
      text(g, range(sol), -58, C - 12);
      if (sol.on) (g.lineWidth = 6), ring(g, 34);
    }
  },
  // Its cockpit turns to stay level, and so does this: the level line and its ring turn as the ship rolls
  rebel_bwing: {
    col: '#4fd8ff',
    target: '#d9f7ff',
    hot: '#ffb13c',
    moves: true,
    draw(g, sol, st, time, roll) {
      g.save();
      g.rotate(roll);
      g.globalAlpha = 0.5;
      ring(g, R);
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6,
          n = i % 3 ? 8 : 18;
        line(g, [Math.cos(a) * R, Math.sin(a) * R], [Math.cos(a) * (R - n), Math.sin(a) * (R - n)]);
      }
      line(g, [-R, 0], [-40, 0], [-30, 10], [-20, 0]);
      line(g, [R, 0], [40, 0], [30, 10], [20, 0]);
      g.restore();
      cross(g, 12, 4);
      if (!sol) return;
      plot(g, st, sol, (x, y) => poly(g, 4, 15, 0, x, y));
      text(g, range(sol), 0, C - 8, 17);
      if (sol.on) poly(g, 4, 40);
    }
  },
  // Made for quick passes: no clutter, and an arc that closes as the nose comes on
  rebel_awing: {
    col: '#7fe9ff',
    target: '#ffffff',
    hot: '#ff6a4a',
    draw(g, sol, st) {
      g.globalAlpha = 0.4;
      for (const a of [0.25, 0.75, 1.25, 1.75]) line(g, [Math.cos(a * Math.PI) * 60, Math.sin(a * Math.PI) * 60], [Math.cos(a * Math.PI) * 108, Math.sin(a * Math.PI) * 108]);
      g.globalAlpha = 1;
      line(g, [-14, 10], [0, 0], [14, 10]);
      if (!sol) return;
      const a = Math.PI * sol.near;
      g.lineWidth = 5;
      if (sol.on) g.strokeStyle = st.hot;
      ring(g, 50, -Math.PI / 2 - a, -Math.PI / 2 + a);
      plot(g, st, sol, (x, y) => line(g, [x - 13, y - 9], [x, y + 9], [x + 13, y - 9]));
      text(g, range(sol), 0, C - 12);
    }
  },
  // Steps up and down the middle, like a pitch ladder
  rebel_vwing: {
    col: '#5fe0d0',
    target: '#e2fff9',
    hot: '#ffa02e',
    draw(g, sol, st) {
      g.globalAlpha = 0.45;
      for (let i = 1; i < 4; i++)
        for (const s of [-1, 1]) {
          const w = 18 + i * 16,
            y = s * i * 28;
          line(g, [-w, y + s * 10], [-w + 14, y], [-12, y]);
          line(g, [w, y + s * 10], [w - 14, y], [12, y]);
        }
      g.globalAlpha = 1;
      line(g, [-24, 0], [-8, 0], [0, 8], [8, 0], [24, 0]);
      if (!sol) return;
      plot(g, st, sol, (x, y) => (line(g, [x - 16, y], [x, y - 13], [x + 16, y]), line(g, [x - 16, y + 4], [x, y + 17], [x + 16, y + 4])));
      text(g, range(sol), -C + 14, C - 14, 18, 'left');
      if (sol.on) (line(g, [-46, -20], [-34, 0], [-46, 20]), line(g, [46, -20], [34, 0], [46, 20]));
    }
  },
  // Two round screens. On the right, lights round the rim that gather on the side to turn to and go all the way round on
  // a solution; on the left, the target and which way it faces.
  rebel_z95: {
    col: '#74f0a0',
    target: '#d8ffe4',
    hot: '#ffcf4a',
    draw(g, sol, st) {
      g.globalAlpha = 0.6;
      ring(g, 40);
      cross(g, 14, 5);
      const n = 24,
        to = sol && Math.atan2(sol.mark.out ? sol.mark.uy : sol.lead.y, sol.mark.out ? sol.mark.ux : sol.lead.x);
      g.lineWidth = 9;
      if (sol?.on) g.strokeStyle = st.hot;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2,
          lit = sol && (sol.on || Math.cos(a - to) > 1 - 1.6 * Math.max(0.12, sol.near));
        g.globalAlpha = lit ? 1 : 0.2;
        ring(g, C - 18, a, a + 0.17);
      }
      g.globalAlpha = 1;
      if (!sol) return;
      plot(g, st, sol, (x, y) => ring(g, 12, 0, Math.PI * 2, x, y));
    },
    pair: {
      targetOnly: true, // (nothing to aim by: the torpedoes' light is on the other one)
      col: '#5fdcff',
      target: '#e0f8ff',
      hot: '#ffcf4a',
      draw(g, sol, st) {
        g.globalAlpha = 0.5;
        ring(g, C - 14);
        ring(g, 70);
        g.globalAlpha = 1;
        if (!sol) return text(g, '----', 0, 7);
        g.strokeStyle = g.fillStyle = st.target;
        g.lineWidth = 4;
        craft(g, sol, 0, -6, 40);
        g.fillStyle = st.col;
        text(g, range(sol), 0, 98);
      }
    }
  },
  // A gunner's screen: a bowl of curved lines, as through the quad laser turret's window
  rebel_falcon: {
    col: '#4aa8ff',
    target: '#ffd27a',
    hot: '#ff5c3c',
    draw(g, sol, st) {
      g.globalAlpha = 0.5;
      for (const k of [0.3, 0.65, 1]) {
        g.beginPath();
        g.ellipse(0, 0, R * k, R, 0, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.ellipse(0, 0, R, R * k, 0, 0, Math.PI * 2);
        g.stroke();
      }
      g.globalAlpha = 1;
      cross(g, 16, 5);
      if (!sol) return;
      plot(g, st, sol, (x, y) => corners(g, 16, 16, 9, x, y));
      text(g, range(sol), C - 12, C - 12, 18, 'right');
      if (sol.on) g.strokeRect(-30, -30, 60, 60);
    }
  },
  // The eight spokes of the window in front of it
  tie_standard: {
    col: '#52e07c',
    target: '#d4ffdf',
    hot: '#ff5040',
    draw(g, sol, st) {
      g.globalAlpha = 0.45;
      poly(g, 8, 108, Math.PI / 8);
      poly(g, 8, 42, Math.PI / 8);
      for (let i = 0; i < 8; i++) {
        const a = (i + 0.5) * (Math.PI / 4);
        line(g, [Math.cos(a) * 42, Math.sin(a) * 42], [Math.cos(a) * 108, Math.sin(a) * 108]);
      }
      g.globalAlpha = 1;
      cross(g, 10);
      if (!sol) return;
      plot(g, st, sol, (x, y) => ring(g, 11, 0, Math.PI * 2, x, y));
      if (sol.on) (g.lineWidth = 5), poly(g, 8, 42, Math.PI / 8);
    }
  },
  // Four corners that close in on the guns' line as the nose comes on
  tie_interceptor: {
    col: '#3ff0a4',
    target: '#e0fff0',
    hot: '#ff4636',
    draw(g, sol, st) {
      g.globalAlpha = 0.4;
      for (let i = -3; i <= 3; i++) line(g, [i * 32, -6], [i * 32, 6]);
      g.globalAlpha = 1;
      line(g, [-18, 0], [18, 0]);
      const w = sol ? 26 + (1 - sol.near) * 80 : 106;
      if (sol?.on) g.strokeStyle = st.hot;
      corners(g, w, w, 22);
      if (!sol) return;
      plot(g, st, sol, (x, y) => (line(g, [x - 11, y - 11], [x + 11, y + 11]), line(g, [x - 11, y + 11], [x + 11, y - 11])));
      text(g, range(sol), 0, C - 10, 17);
    }
  },
  // Two range columns down the sides, level when in range
  tie_bomber: {
    col: '#ffa62e',
    target: '#ffe7bd',
    hot: '#ff4e38',
    draw(g, sol, st) {
      g.globalAlpha = 0.5;
      for (const s of [-1, 1]) g.strokeRect(s * 106 - 8, -90, 16, 180);
      line(g, [0, -100], [0, 100]);
      line(g, [-70, 0], [70, 0]);
      for (const y of [30, 60, 90]) line(g, [-y * 0.4, y], [y * 0.4, y]);
      g.globalAlpha = 1;
      if (!sol) return;
      const h = 180 * (1 - reach(sol));
      g.fillStyle = sol.inRange ? st.hot : st.col;
      for (const s of [-1, 1]) g.fillRect(s * 106 - 5, 90 - h, 10, h);
      plot(g, st, sol, (x, y) => g.strokeRect(x - 13, y - 13, 26, 26));
      g.fillStyle = st.col;
      text(g, range(sol), 0, C - 8, 17);
      if (sol.on) (g.strokeRect(-24, -24, 48, 48), g.strokeRect(-32, -32, 64, 64));
    }
  },
  // Three wings, three parts: a triangle that turns upright and shuts on a solution
  tie_defender: {
    col: '#72e6ff',
    target: '#ffffff',
    hot: '#ff4c6a',
    draw(g, sol, st) {
      g.globalAlpha = 0.4;
      for (const a of [-0.5, 0.17, 0.83]) line(g, [0, 0], [Math.cos(a * Math.PI) * 108, Math.sin(a * Math.PI) * 108]);
      poly(g, 3, 104, -Math.PI / 2);
      g.globalAlpha = 1;
      const open = sol ? 1 - sol.near : 1;
      if (sol?.on) g.strokeStyle = st.hot;
      poly(g, 3, 24 + open * 50, -Math.PI / 2 + open * Math.PI);
      if (!sol) return;
      plot(g, st, sol, (x, y) => poly(g, 3, 15, Math.PI / 2, x, y));
      text(g, range(sol), C - 14, -C + 30, 18, 'right');
    }
  },
  // Faint six-sided cells; the one the mark is in lights up
  tie_phantom: {
    col: '#a08cff',
    target: '#efeaff',
    hot: '#4cf0ff',
    draw(g, sol, st) {
      const w = 34,
        h = w * 0.866;
      let cell = null,
        best = Infinity;
      for (let q = -3; q <= 3; q++)
        for (let r = -3; r <= 3; r++) {
          const x = q * w * 1.0,
            y = (r + (q & 1 ? 0.5 : 0)) * h * 1.32;
          if (Math.hypot(x, y) > R) continue;
          g.globalAlpha = 0.28;
          poly(g, 6, 21, 0, x, y);
          const d = sol ? Math.hypot(sol.lead.x - x, sol.lead.y - y) : Infinity;
          if (d < best) (best = d), (cell = [x, y]);
        }
      g.globalAlpha = 1;
      cross(g, 9, 3);
      if (!sol) return;
      g.lineWidth = 4;
      if (sol.on) g.strokeStyle = st.hot;
      poly(g, 6, 21, 0, cell[0], cell[1]);
      plot(g, st, sol, (x, y) => ring(g, 7, 0, Math.PI * 2, x, y));
      text(g, range(sol), 0, C - 8, 17);
    }
  },
  // Two gates that slide in from the sides and meet when the shot is on
  tie_advanced: {
    col: '#ff5a44',
    target: '#ffd9c8',
    hot: '#ffe24a',
    draw(g, sol, st) {
      g.globalAlpha = 0.45;
      for (const y of [-72, -36, 36, 72]) line(g, [-110, y], [110, y]);
      line(g, [-110, 0], [-30, 0]);
      line(g, [30, 0], [110, 0]);
      g.globalAlpha = 1;
      const x = sol ? 16 + (1 - sol.near) * 92 : 108;
      g.lineWidth = 5;
      if (sol?.on) g.strokeStyle = st.hot;
      for (const s of [-1, 1]) line(g, [s * (x - 12), -54], [s * x, -54], [s * x, 54], [s * (x - 12), 54]);
      if (!sol) return;
      plot(g, st, sol, (a, b) => (line(g, [a - 14, b], [a + 14, b]), line(g, [a, b - 14], [a, b + 14])));
      text(g, range(sol), 0, C - 10, 18);
    }
  },
  // A rangefinder's: a narrow pane, with the range on a scale that runs past a pointer
  slave1: {
    col: '#ff5138',
    target: '#ffd7a8',
    hot: '#7dff7a',
    draw(g, sol, st) {
      g.globalAlpha = 0.5;
      line(g, [-C + 34, -108], [-C + 34, 108]);
      const at = sol ? sol.dist : 0;
      for (let i = -6; i <= 6; i++) {
        const v = Math.round(at / 100) + i,
          y = (at - v * 100) * 0.17;
        if (v >= 0 && Math.abs(y) < 104) line(g, [-C + 34, y], [-C + (v % 5 ? 24 : 14), y]);
      }
      corners(g, 84, 96, 26, 20, 0);
      g.globalAlpha = 1;
      line(g, [-C + 48, -7], [-C + 37, 0], [-C + 48, 7]);
      line(g, [-16, 0], [-5, 0]);
      line(g, [5, 0], [16, 0]);
      line(g, [0, 5], [0, 24]);
      if (!sol) return;
      plot(g, st, sol, (x, y) => (line(g, [x, y - 15], [x + 12, y + 8], [x - 12, y + 8], [x, y - 15])));
      text(g, range(sol), 20, C - 12, 18);
      if (sol.on) ring(g, 30);
    }
  },
  // Curved fangs either side of the guns' line, shut on a solution
  zann_starviper: {
    col: '#ffc04a',
    target: '#fff0c4',
    hot: '#ff4a5c',
    draw(g, sol, st) {
      g.globalAlpha = 0.35;
      for (const r of [60, 100]) (ring(g, r, 0.2, Math.PI - 0.2), ring(g, r, Math.PI + 0.2, -0.2));
      g.globalAlpha = 1;
      const gap = sol ? 14 + (1 - sol.near) * 74 : 88;
      g.lineWidth = 4;
      if (sol?.on) g.strokeStyle = st.hot;
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(s * gap, -62);
        g.quadraticCurveTo(s * (gap + 44), 0, s * gap, 62);
        g.quadraticCurveTo(s * (gap + 20), 0, s * gap, -62);
        g.stroke();
      }
      if (!sol) return;
      plot(g, st, sol, (x, y) => poly(g, 4, 13, Math.PI / 4, x, y));
      text(g, range(sol), 0, C - 10, 17);
    }
  },
  // Four quarters, the target's lit
  zann_skipray: {
    col: '#f0a030',
    target: '#ffe6b8',
    hot: '#ff5634',
    draw(g, sol, st) {
      if (sol) {
        const { x, y } = sol.lead;
        g.globalAlpha = 0.2;
        if (sol.on) (g.fillStyle = st.hot), g.fillRect(-R, -R, 2 * R, 2 * R);
        else g.fillRect(x < 0 ? -R : 0, y < 0 ? -R : 0, R, R);
      }
      g.globalAlpha = 0.6;
      g.strokeRect(-R, -R, R * 2, R * 2);
      line(g, [-R, 0], [R, 0]);
      line(g, [0, -R], [0, R]);
      g.strokeRect(-36, -36, 72, 72);
      g.globalAlpha = 1;
      if (!sol) return;
      plot(g, st, sol, (x, y) => (ring(g, 13, 0, Math.PI * 2, x, y), line(g, [x, y - 13], [x, y + 13])));
      text(g, range(sol), R - 4, R - 8, 18, 'right');
    }
  },
  // Its owner sees heat, and so does this: the target glows, brighter the nearer it is
  zann_houndstooth: {
    col: '#ff8a3a',
    target: '#fff3b0',
    hot: '#ffffff',
    draw(g, sol, st) {
      if (sol) {
        const { x, y } = sol.mark,
          r = 40 + 50 * (1 - reach(sol));
        const heat = g.createRadialGradient(x, y, 2, x, y, r);
        heat.addColorStop(0, 'rgba(255,236,120,0.85)');
        heat.addColorStop(0.35, 'rgba(255,90,40,0.6)');
        heat.addColorStop(0.7, 'rgba(150,20,110,0.35)');
        heat.addColorStop(1, 'rgba(40,0,80,0)');
        g.fillStyle = heat;
        g.fillRect(-C, -C, S, S);
      }
      g.globalAlpha = 0.45;
      for (const r of [36, 72, 108]) poly(g, 6, r, Math.PI / 6);
      g.globalAlpha = 1;
      cross(g, 22, 10);
      if (!sol) return;
      plot(g, st, { ...sol }, (x, y) => (line(g, [x - 15, y - 12], [x - 5, y], [x - 15, y + 12]), line(g, [x + 15, y - 12], [x + 5, y], [x + 15, y + 12])));
      g.fillStyle = st.col;
      text(g, range(sol), 0, C - 8, 17);
      if (sol.on) poly(g, 6, 36, Math.PI / 6);
    }
  },
  // Made for a droid: no picture of space, only a field of cells with the mark's row, column and numbers
  zann_ig2000: {
    col: '#ff3a3a',
    target: '#ffb0b0',
    hot: '#ffffff',
    draw(g, sol, st) {
      const n = 4,
        w = 25;
      const px = sol ? Math.max(-n, Math.min(n, Math.round(sol.lead.x / w))) : null,
        py = sol ? Math.max(-n, Math.min(n, Math.round(sol.lead.y / w))) : null;
      for (let i = -n; i <= n; i++)
        for (let k = -n; k <= n; k++) {
          const hit = sol && (i === px || k === py);
          g.globalAlpha = sol?.on ? 0.55 : hit ? 0.6 : 0.22;
          g.fillRect(i * w - 3, k * w - 3, 6, 6);
        }
      g.globalAlpha = 1;
      g.strokeRect(-12, -12, 24, 24);
      if (!sol) return;
      plot(g, st, sol, (x, y) => (g.fillRect(x - 8, y - 8, 16, 16), g.strokeRect(x - 14, y - 14, 28, 28)));
      text(g, range(sol), -C + 10, C - 9, 16, 'left');
      text(g, (sol.lead.off * 57.3).toFixed(1), C - 10, C - 9, 16, 'right');
    }
  },
  // Salvaged: a sweep that never quite lines up, on a screen that flickers
  zann_pirate: {
    col: '#9be04a',
    target: '#f0ffd0',
    hot: '#ff6a2e',
    moves: true,
    draw(g, sol, st, time) {
      g.rotate(-0.035);
      g.globalAlpha = 0.45;
      ring(g, 44, 0.3, 6.1);
      ring(g, 92, 0.1, 5.7);
      line(g, [-104, 4], [-12, 0]);
      line(g, [12, 0], [104, -3]);
      line(g, [0, -104], [0, -12]);
      line(g, [0, 12], [2, 104]);
      const a = (time * 1.7) % (Math.PI * 2);
      line(g, [0, 0], [Math.cos(a) * 92, Math.sin(a) * 92]);
      const y = ((time * 70) % S) - C;
      g.fillRect(-C, y, S, 5);
      g.globalAlpha = 1;
      if (!sol) return;
      plot(g, st, sol, (x, v) => (ring(g, 13, 0.6, 5.4, x, v), line(g, [x, v], [x + 14, v + 3])));
      text(g, range(sol), -C + 18, C - 16, 18, 'left');
      if (sol.on) (g.lineWidth = 5), ring(g, 44, 0.3, 6.1);
    }
  },

  // --- the styles the mods' craft are flown from (sfcockpitthemes.js) ---
  // Read by a droid: two rows of columns that rise where the mark is, across and down
  gen_droid: {
    col: '#6fd0ff',
    target: '#d8f2ff',
    hot: '#ff5a48',
    draw(g, sol, st) {
      const bar = (v, i) => 6 + (v === null ? 0 : 30 * Math.exp(-(((i * 14 - v) / 22) ** 2)));
      if (sol?.on) g.fillStyle = st.hot;
      g.globalAlpha = 0.6;
      for (let i = -7; i <= 7; i++) {
        const a = bar(sol && sol.lead.x, i),
          b = bar(sol && sol.lead.y, i);
        g.fillRect(i * 14 - 4, C - 8 - a, 8, a);
        g.fillRect(-C + 8, i * 14 - 4, b, 8);
      }
      g.globalAlpha = 1;
      poly(g, 6, 16);
      if (!sol) return;
      plot(g, st, sol, (x, y) => (poly(g, 6, 12, 0, x, y), g.fillRect(x - 3, y - 3, 6, 6)));
      text(g, range(sol), C - 10, -C + 26, 17, 'right');
    }
  },
  // A web: the strands nearest the mark light up
  gen_separatist: {
    col: '#b6e85a',
    target: '#f1ffd0',
    hot: '#ffb03a',
    draw(g, sol, st) {
      const to = sol ? Math.atan2(sol.lead.y, sol.lead.x) : null;
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5,
          b = a + Math.PI / 5;
        g.globalAlpha = to !== null && Math.cos(a + Math.PI / 10 - to) > 0.8 ? 0.85 : 0.28;
        for (const r of [36, 70, 106]) {
          g.beginPath();
          g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          g.quadraticCurveTo(Math.cos((a + b) / 2) * r * 0.82, Math.sin((a + b) / 2) * r * 0.82, Math.cos(b) * r, Math.sin(b) * r);
          g.stroke();
        }
        line(g, [Math.cos(a) * 14, Math.sin(a) * 14], [Math.cos(a) * 106, Math.sin(a) * 106]);
      }
      g.globalAlpha = 1;
      if (!sol) return;
      plot(g, st, sol, (x, y) => poly(g, 5, 14, -Math.PI / 2, x, y));
      text(g, range(sol), 0, C - 5, 16);
      if (sol.on) (g.lineWidth = 5), poly(g, 10, 36);
    }
  },
  // A plotting table seen from its edge: the mark stands on a stalk from the table, as high as it is off the guns' line
  gen_republic: {
    col: '#5cc8ff',
    target: '#e4f6ff',
    hot: '#ff6048',
    draw(g, sol, st) {
      const oval = (r, x = 0) => {
        g.beginPath();
        g.ellipse(x, 0, r, r * 0.34, 0, 0, Math.PI * 2);
        g.stroke();
      };
      g.globalAlpha = 0.45;
      for (const r of [38, 74, 110]) oval(r);
      line(g, [-110, 0], [110, 0]);
      line(g, [-38, 32], [38, -32]);
      line(g, [38, 32], [-38, -32]);
      g.globalAlpha = 1;
      cross(g, 10, 3);
      if (!sol) return;
      if (!sol.mark.out) {
        line(g, [sol.lead.x, 0], [sol.lead.x, sol.lead.y]);
        oval(9, sol.lead.x);
      }
      plot(g, st, sol, (x, y) => line(g, [x - 14, y], [x, y - 14], [x + 14, y], [x, y + 14], [x - 14, y]));
      text(g, range(sol), -C + 12, C - 14, 18, 'left');
      if (sol.on) (g.lineWidth = 6), oval(38);
    }
  },
  // Six petals that fold in as the nose comes on
  gen_royal: {
    col: '#ffe29a',
    target: '#ffffff',
    hot: '#7ff0ea',
    draw(g, sol, st) {
      const near = sol ? sol.near : 0,
        r = 108 - near * 56;
      if (sol?.on) g.strokeStyle = st.hot;
      g.globalAlpha = 0.6;
      for (let i = 0; i < 6; i++) {
        g.save();
        g.rotate((i * Math.PI) / 3);
        g.beginPath();
        g.moveTo(22, 0);
        g.quadraticCurveTo(r * 0.6, -r * 0.34, r, 0);
        g.quadraticCurveTo(r * 0.6, r * 0.34, 22, 0);
        g.stroke();
        g.restore();
      }
      g.globalAlpha = 1;
      ring(g, 8);
      if (!sol) return;
      plot(g, st, sol, (x, y) => (ring(g, 13, 0, Math.PI * 2, x, y), ring(g, 5, 0, Math.PI * 2, x, y)));
      text(g, range(sol), 0, C - 5, 16);
    }
  },
  // A star with the mark at its heart: its four points stay put and its edges follow
  gen_chiss: {
    col: '#8fe4ff',
    target: '#f0fcff',
    hot: '#ff5870',
    draw(g, sol, st) {
      const tips = [[0, -112], [112, 0], [0, 112], [-112, 0]],
        x = sol && !sol.mark.out ? sol.lead.x * 0.5 : 0,
        y = sol && !sol.mark.out ? sol.lead.y * 0.5 : 0;
      g.globalAlpha = 0.35;
      line(g, ...tips, tips[0]);
      g.globalAlpha = 0.75;
      if (sol?.on) g.strokeStyle = st.hot;
      tips.forEach((t, i) => {
        const n = tips[(i + 1) % 4];
        line(g, t, [x + (t[0] + n[0]) * 0.16, y + (t[1] + n[1]) * 0.16], n);
      });
      g.globalAlpha = 1;
      if (!sol) return;
      plot(g, st, sol, (a, b) => line(g, [a, b - 17], [a + 8, b], [a, b + 17], [a - 8, b], [a, b - 17]));
      text(g, range(sol), C - 10, C - 12, 17, 'right');
    }
  },
  // Two shutters, above and below, that close as the range does
  gen_veteran: {
    col: '#ffc05a',
    target: '#fff0cc',
    hot: '#74f0cc',
    draw(g, sol, st) {
      const open = 40 + 60 * (sol ? reach(sol) : 1);
      g.globalAlpha = 0.22;
      for (const s of [-1, 1]) for (let y = open; y < 116; y += 9) g.fillRect(-100, s * y - 2, 200, 4);
      g.globalAlpha = 0.7;
      for (const s of [-1, 1]) line(g, [-100, s * (open + 8)], [-84, s * open], [84, s * open], [100, s * (open + 8)]);
      g.globalAlpha = 1;
      line(g, [-30, 0], [-10, 0]);
      line(g, [10, 0], [30, 0]);
      if (!sol) return;
      plot(g, st, sol, (x, y) => (line(g, [x - 15, y - 8], [x - 15, y + 8]), line(g, [x + 15, y - 8], [x + 15, y + 8]), line(g, [x - 15, y], [x + 15, y])));
      text(g, range(sol), 0, C - 8, 17);
      if (sol.on) g.strokeRect(-36, -22, 72, 44);
    }
  },
  // A coil that lights from the outside in
  gen_hutt: {
    col: '#ffa646',
    target: '#fff0c8',
    hot: '#c8ff5a',
    draw(g, sol, st) {
      const turns = 3,
        upTo = sol ? (sol.on ? 1 : sol.near) : 0;
      if (sol?.on) g.strokeStyle = st.hot;
      for (const lit of [false, true]) {
        g.globalAlpha = lit ? 0.9 : 0.28;
        g.lineWidth = lit ? 4 : 2.5;
        g.beginPath();
        for (let k = 0; k <= (lit ? upTo : 1) * 72; k++) {
          const a = (k / 72) * turns * Math.PI * 2 - Math.PI / 2,
            r = 110 - (k / 72) * 88;
          g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        g.stroke();
      }
      g.globalAlpha = 1;
      if (!sol) return;
      plot(g, st, sol, (x, y) => (poly(g, 3, 15, -Math.PI / 2, x, y), ring(g, 5, 0, Math.PI * 2, x, y)));
      text(g, range(sol), C - 8, C - 8, 16, 'right');
    }
  },
  // A wide band in five lanes, like the window over it: the mark's lane is filled in
  gen_gunboat: {
    col: '#dfe8f2',
    target: '#8cc4ff',
    hot: '#ff4a44',
    draw(g, sol, st) {
      const lane = sol ? Math.max(-2, Math.min(2, Math.round(sol.lead.y / 40))) : null;
      if (sol?.on) g.strokeStyle = g.fillStyle = st.hot;
      for (let i = -2; i <= 2; i++) {
        g.globalAlpha = i === lane ? 0.28 : 0.07;
        g.fillRect(-114, i * 40 - 17, 228, 34);
        g.globalAlpha = 0.5;
        for (const s of [-1, 1]) line(g, [s * 114, i * 40 - 17], [s * 114, i * 40 + 17]);
      }
      g.globalAlpha = 1;
      line(g, [0, -17], [0, -6]);
      line(g, [0, 6], [0, 17]);
      if (!sol) return;
      plot(g, st, sol, (x, y) => (line(g, [x - 16, y - 12], [x - 16, y + 12], [x - 6, y + 12]), line(g, [x + 16, y + 12], [x + 16, y - 12], [x + 6, y - 12])));
      text(g, range(sol), 0, C - 2, 15);
    }
  },
  // For someone who has had a day's training: how good the shot is, out of a hundred
  gen_corporate: {
    col: '#4fe8dc',
    target: '#ffffff',
    hot: '#ffd257',
    draw(g, sol, st) {
      const score = sol ? (sol.on ? 100 : Math.min(99, Math.round(sol.near * 99))) : 0;
      if (sol?.on) g.strokeStyle = g.fillStyle = st.hot;
      for (let i = 0; i < 10; i++) {
        g.globalAlpha = i * 10 < score ? 0.95 : 0.2;
        g.fillRect(-109 + i * 22, C - 18, 18, 8);
      }
      g.globalAlpha = 0.5;
      corners(g, 108, 88, 14, 0, -12);
      g.globalAlpha = 1;
      ring(g, 22);
      if (!sol) return;
      plot(g, st, sol, (x, y) => (ring(g, 14, 0.4, 2.7, x, y), ring(g, 14, 3.5, 5.9, x, y)));
      text(g, score + '%', C - 14, C - 26, 18, 'right');
      text(g, range(sol), -C + 14, C - 26, 18, 'left');
    }
  },
  // Humanity's Retaliation (Halo). The UNSC's screens are green-on-black or blue-on-black tactical displays; the
  // Covenant's are holograms in their script.
  //
  // The Sabre's: two curved brackets either side of the aim, as its own screen has them, closing as the nose comes on
  halo_sabre: {
    col: '#6dff5e',
    target: '#d6ffcc',
    hot: '#ffcf3a',
    draw(g, sol, st) {
      const near = sol ? sol.near : 0,
        gap = 74 - near * 40;
      if (sol?.on) g.strokeStyle = st.hot;
      for (const s of [-1, 1]) {
        ring(g, 62, s < 0 ? Math.PI * 0.75 : -Math.PI * 0.25, s < 0 ? Math.PI * 1.25 : Math.PI * 0.25, s * (gap - 62), 0);
        line(g, [s * (gap + 6), -44], [s * (gap + 22), -44]);
        line(g, [s * (gap + 6), 44], [s * (gap + 22), 44]);
      }
      g.globalAlpha = 0.35;
      line(g, [-110, 0], [-70, 0]);
      line(g, [70, 0], [110, 0]);
      g.globalAlpha = 1;
      cross(g, 7, 2);
      if (!sol) return;
      plot(g, st, sol, (x, y) => (ring(g, 11, 0, Math.PI * 2, x, y), g.fillRect(x - 2, y - 2, 4, 4)));
      text(g, range(sol), 0, C - 8, 17);
    }
  },
  // The Broadsword's: a ring of ticks that fills as the range closes
  halo_broadsword: {
    col: '#4fb6ff',
    target: '#e0f2ff',
    hot: '#ffa040',
    draw(g, sol, st) {
      const filled = sol ? Math.round((1 - reach(sol)) * 24) : 0;
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2 - Math.PI / 2;
        g.globalAlpha = k < filled ? 0.95 : 0.25;
        if (sol?.on) g.strokeStyle = st.hot;
        line(g, [Math.cos(a) * 96, Math.sin(a) * 96], [Math.cos(a) * 112, Math.sin(a) * 112]);
      }
      g.globalAlpha = 0.6;
      ring(g, 40);
      g.globalAlpha = 1;
      line(g, [0, -40], [0, -28]);
      line(g, [0, 28], [0, 40]);
      if (!sol) return;
      plot(g, st, sol, (x, y) => (line(g, [x - 12, y], [x + 12, y]), line(g, [x, y - 12], [x, y + 12]), ring(g, 8, 0, Math.PI * 2, x, y)));
      text(g, range(sol), C - 10, -C + 26, 17, 'right');
    }
  },
  // The Longsword's: a pitch ladder, with the aim boxed on it
  halo_longsword: {
    col: '#ffb43a',
    target: '#fff0c8',
    hot: '#6dff5e',
    draw(g, sol, st) {
      const off = sol && !sol.mark.out ? sol.lead.y * 0.4 : 0;
      g.globalAlpha = 0.45;
      for (let k = -3; k <= 3; k++) {
        if (!k) continue;
        const y = k * 30 + (off % 30);
        line(g, [-90, y], [-40, y]);
        line(g, [40, y], [90, y]);
      }
      g.globalAlpha = 1;
      line(g, [-100, 0], [-24, 0], [-14, 10]);
      line(g, [100, 0], [24, 0], [14, 10]);
      if (!sol) return;
      plot(g, st, sol, (x, y) => g.strokeRect(x - 13, y - 13, 26, 26));
      text(g, range(sol), -C + 12, C - 14, 17, 'left');
      if (sol.on) (g.lineWidth = 5), g.strokeRect(-30, -30, 60, 60);
    }
  },
  // The Banshee's: three glyphs that turn about the aim and meet when the shot is good
  halo_banshee: {
    col: '#d46cff',
    target: '#ffe4ff',
    hot: '#5ce1ff',
    moves: true,
    draw(g, sol, st, time = 0) {
      const near = sol ? sol.near : 0,
        r = 96 - near * 56,
        spin = time * 0.8;
      if (sol?.on) g.strokeStyle = st.hot;
      for (let k = 0; k < 3; k++) {
        const a = spin + (k * Math.PI * 2) / 3;
        poly(g, 3, 14, a + Math.PI, Math.cos(a) * r, Math.sin(a) * r);
      }
      g.globalAlpha = 0.3;
      ring(g, 104);
      g.globalAlpha = 1;
      ring(g, 5);
      if (!sol) return;
      plot(g, st, sol, (x, y) => (poly(g, 3, 13, -Math.PI / 2, x, y), poly(g, 3, 13, Math.PI / 2, x, y)));
      text(g, range(sol), 0, C - 5, 16);
    }
  },
  // The Seraph's: rings of script about the aim, the inner ones lit as the range closes
  halo_seraph: {
    col: '#8a7dff',
    target: '#eef0ff',
    hot: '#4fe8ff',
    moves: true,
    draw(g, sol, st, time = 0) {
      const lit = sol ? 1 - reach(sol) : 0;
      for (const [i, r] of [[0, 110], [1, 80], [2, 50]].entries()) {
        const on = lit > i / 3;
        g.globalAlpha = on ? 0.85 : 0.22;
        if (on && sol?.on) g.strokeStyle = st.hot;
        const turn = time * (r[0] % 2 ? -0.4 : 0.3);
        for (let k = 0; k < 8; k++) ring(g, r[1], turn + (k * Math.PI) / 4, turn + (k * Math.PI) / 4 + Math.PI / 6);
      }
      g.globalAlpha = 1;
      if (!sol) return;
      plot(g, st, sol, (x, y) => (ring(g, 12, 0, Math.PI * 2, x, y), poly(g, 4, 6, 0, x, y)));
      text(g, range(sol), C - 10, C - 12, 17, 'right');
    }
  },
  // The heavy craft's: a lattice of cells, the one under the aim lit
  halo_cov_heavy: {
    col: '#ff6ad8',
    target: '#ffe6fa',
    hot: '#6ce8ff',
    draw(g, sol, st) {
      const r = 22,
        at = sol && !sol.mark.out ? [sol.lead.x, sol.lead.y] : null;
      for (let row = -3; row <= 3; row++)
        for (let col = -3; col <= 3; col++) {
          const x = (col + (row & 1 ? 0.5 : 0)) * r * 1.73,
            y = row * r * 1.5;
          if (Math.hypot(x, y) > 110) continue;
          const hit = at && Math.hypot(at[0] - x, at[1] - y) < r;
          g.globalAlpha = hit ? 0.9 : 0.2;
          if (hit && sol.on) g.strokeStyle = st.hot;
          poly(g, 6, r * 0.9, Math.PI / 6, x, y);
          g.strokeStyle = st.col;
        }
      g.globalAlpha = 1;
      if (!sol) return;
      plot(g, st, sol, (x, y) => poly(g, 6, 12, 0, x, y));
      text(g, range(sol), 0, C - 5, 16);
    }

  }
};

// The torpedoes' own light, the same on every screen and apart from the guns' mark: an amber frame in range, filling as
// they lock on, and a solid red one once they have. Its words say the same, for anyone who cannot tell the colours apart.
const TORP_IN = '#ffc23d',
  TORP_LOCKED = '#ff3b30';
function torpLight(g, sol) {
  if (sol?.torp == null) return;
  const locked = sol.torp >= 1,
    w = 100,
    h = 26,
    x = -w / 2,
    y = -C + 10;
  g.globalAlpha = 1;
  g.fillStyle = '#080806';
  g.fillRect(x - 4, y - 4, w + 8, h + 8);
  g.fillStyle = locked ? TORP_LOCKED : 'rgba(255, 194, 61, 0.38)';
  g.fillRect(x, y, w * sol.torp, h);
  g.strokeStyle = locked ? TORP_LOCKED : TORP_IN;
  g.lineWidth = 2.5;
  g.strokeRect(x, y, w, h);
  g.fillStyle = locked ? '#ffffff' : TORP_IN;
  text(g, locked ? 'LOCKED' : sol.torp > 0 ? 'LOCKING' : 'IN RANGE', 0, y + 19, 18);
}

// The missile lead marker, the same on every screen: a diamond where a missile meets the target, while it is in view.
function missileMark(g, sol) {
  const m = sol?.missile;
  if (!m || m.out || sol.mark.out) return;
  g.globalAlpha = 1;
  g.strokeStyle = MISSILE_LEAD;
  g.lineWidth = 3;
  poly(g, 4, 11, 0, m.x, m.y);
}

// Draws one screen (a SCOPES entry, or its `pair`) over a whole SCOPE_SIZE canvas. `roll`: how far the ship is rolled.
export function drawScope(g, st, sol, time = 0, roll = 0) {
  g.save();
  g.globalAlpha = 1;
  g.fillStyle = '#080806';
  g.fillRect(0, 0, S, S);
  g.translate(C, C);
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = g.fillStyle = st.col;
  g.lineWidth = 2.5;
  g.save();
  st.draw(g, sol, st, time, roll);
  g.restore();
  g.save();
  if (!st.targetOnly) {
    missileMark(g, sol);
    torpLight(g, sol);
  }
  g.restore();
  g.globalAlpha = 0.1;
  g.fillStyle = '#000000';
  for (let y = -C; y < C; y += 5) g.fillRect(-C, y, S, 2);
  g.restore();
}
