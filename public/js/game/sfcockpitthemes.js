// The cockpits a mod's craft are flown from when none of the game's own craft has one like theirs (sfcockpitvariants.js
// says which craft has which). Each is a style rather than one craft's cockpit: whose it is, how old, what it is for.
//
// Every one is a closed cabin. Its wall is a net of rings from the windshield back, with the same points shared by the
// panels, the windows and the frames around them, so there is nowhere for a gap to open, whichever way a pilot looks.
// The panels of the net that are not windows are solid. sfcockpitview.js makes the parts all cockpits have (the dashboard,
// its screens, the seat, the targeting computer) and calls buildTheme for the rest.

import * as THREE from '../../vendor/three/build/three.module.js';

// wall, trim, frame, dash: [base, dark, light] colors. `lights`: the console's three; `led`: left and right; `glow`:
// the color the screens cast. rings: [z, half width, half height, height of the middle], from the windshield back.
// `sides` around, the first corner at `turn`; `square`: 2 is round, more is boxier. `rake` leans the top back.
// `glass(i, up)`: whether the panel behind ring i, whose middle is at height `up` (-1 to 1), is a window.
export const THEMES = {
  // A droid's socket. Nothing here is for a living pilot: no seat and no stick, and the core is behind the eye.
  gen_droid: {
    wall: ['#39424d', '#191e25', '#576472'],
    trim: ['#5b6875', '#29313a', '#8c9cab'],
    frame: ['#2a323c', '#12161c', '#46525f'],
    dash: ['#1b2129', '#0b0e13', '#333d49'],
    seat: null,
    console: ['#0f151d', '#1e2935'],
    lights: ['#6fd0ff', '#ff4a3a', '#b9ecff'],
    led: ['#6fd0ff', '#ff4a3a'],
    glow: [0.2, 0.46, 0.66],
    texture: 'circuit',
    sides: 6,
    turn: 0,
    square: 2,
    rake: 0,
    rings: [[-1.0, 0.5, 0.5, 0.06], [-0.56, 0.63, 0.62, 0.02], [0.02, 0.74, 0.7, 0], [0.44, 0.64, 0.64, 0], [0.64, 0.36, 0.4, 0]],
    glass: (i, up) => i === 0 && up > 0.3 && up < 0.8,
    frames: [0.026, 0.03]
  },
  // Separatist craft with a living pilot: ribs and cells, as their builders' hives have
  gen_separatist: {
    wall: ['#5a4a36', '#2a2118', '#85704f'],
    trim: ['#8a6c42', '#443320', '#c09a60'],
    frame: ['#43372a', '#1e1811', '#6d5a40'],
    dash: ['#2b241b', '#120f0b', '#4b3f2e'],
    seat: '#2b251c',
    console: ['#191510', '#2f271c'],
    lights: ['#b6e85a', '#ffb84a', '#7cf0c0'],
    led: ['#b6e85a', '#ffb84a'],
    glow: [0.46, 0.56, 0.2],
    texture: 'cells',
    sides: 10,
    turn: Math.PI / 10,
    square: 2,
    rake: 0.12,
    rings: [[-1.04, 0.44, 0.44, 0.08], [-0.74, 0.55, 0.55, 0.03], [-0.42, 0.62, 0.62, 0.01], [-0.08, 0.67, 0.65, 0], [0.26, 0.64, 0.64, 0], [0.5, 0.52, 0.54, 0], [0.64, 0.32, 0.36, 0]],
    glass: (i, up) => i < 4 && up > 0.2,
    frames: [0.016, 0.026]
  },
  // Clone Wars Republic: a long flat-paned greenhouse between two heavy rails
  gen_republic: {
    wall: ['#5b6068', '#292d33', '#8a9099'],
    trim: ['#7c2f2c', '#3c1513', '#b04f48'],
    frame: ['#474d56', '#1e2228', '#737b87'],
    dash: ['#262b32', '#101318', '#434b56'],
    seat: '#2c2f35',
    console: ['#131820', '#283039'],
    lights: ['#5cc8ff', '#ffc24a', '#f4f7fa'],
    led: ['#5cc8ff', '#ff5a44'],
    glow: [0.24, 0.5, 0.7],
    texture: 'plates',
    sides: 8,
    turn: Math.PI / 8,
    square: 3,
    rake: 0.06,
    rings: [[-1.02, 0.44, 0.4, 0.08], [-0.58, 0.58, 0.54, 0.02], [-0.16, 0.63, 0.58, 0.01], [0.24, 0.63, 0.58, 0.01], [0.5, 0.55, 0.54, 0], [0.64, 0.34, 0.36, 0]],
    glass: (i, up) => i < 3 && up > 0.1,
    frames: [0.02, 0.02]
  },
  // A royal house's ship: polished, rounded, and inlaid by hand
  gen_royal: {
    wall: ['#4d4a52', '#26242b', '#7c7883'],
    trim: ['#b08a44', '#5c4520', '#efcf86'],
    frame: ['#8d929c', '#474b54', '#d3d8e0'],
    dash: ['#2b2932', '#131218', '#4d4957'],
    seat: '#4a2028',
    console: ['#17161d', '#2c2a36'],
    lights: ['#ffe29a', '#7fe0e8', '#ffffff'],
    led: ['#ffe29a', '#7fe0e8'],
    glow: [0.62, 0.54, 0.34],
    texture: 'inlay',
    sides: 16,
    turn: Math.PI / 16,
    square: 2,
    rake: 0.2,
    rings: [[-1.02, 0.42, 0.42, 0.08], [-0.6, 0.58, 0.57, 0.02], [-0.1, 0.66, 0.63, 0.01], [0.3, 0.63, 0.62, 0], [0.52, 0.5, 0.52, 0], [0.66, 0.28, 0.3, 0]],
    glass: (i, up) => i < 3 && up > 0.14,
    frames: [0.007, 0.011]
  },
  // Chiss: dark crystal in long raked panes, with cold light along every edge
  gen_chiss: {
    wall: ['#1e2a45', '#0c1222', '#3b5080'],
    trim: ['#3d5c94', '#1b2a4a', '#78a4e0'],
    frame: ['#18223a', '#090e1b', '#33466e'],
    dash: ['#121a2d', '#070b15', '#283654'],
    seat: '#171f33',
    console: ['#0b1120', '#1a2540'],
    lights: ['#8fe4ff', '#5c8cff', '#e8fbff'],
    led: ['#8fe4ff', '#8fe4ff'],
    glow: [0.3, 0.56, 0.9],
    texture: 'facets',
    sides: 12,
    turn: Math.PI / 12,
    square: 1.7,
    rake: 0.42,
    rings: [[-1.06, 0.46, 0.4, 0.08], [-0.64, 0.6, 0.58, 0.01], [-0.22, 0.68, 0.64, 0], [0.16, 0.7, 0.64, 0], [0.4, 0.6, 0.6, 0], [0.58, 0.4, 0.44, 0]],
    glass: (i, up) => i < 3 && up > 0.12 && (i < 2 || up < 0.9),
    frames: [0.013, 0.015]
  },
  // Decades in service: a thick pressure hull, small panes in deep frames, and padding worn smooth
  gen_veteran: {
    wall: ['#7b776c', '#3b3932', '#a8a394'],
    trim: ['#4d6468', '#243235', '#7c9a9e'],
    frame: ['#5d5a51', '#2a2823', '#89857a'],
    dash: ['#34332e', '#171613', '#55534b'],
    seat: '#3a3128',
    console: ['#1a1915', '#302e27'],
    lights: ['#ffc05a', '#74e8c4', '#ffe9bc'],
    led: ['#ffc05a', '#74e8c4'],
    glow: [0.62, 0.48, 0.24],
    texture: 'padding',
    sides: 12,
    turn: Math.PI / 12,
    square: 2.4,
    rake: 0,
    rings: [[-0.98, 0.46, 0.44, 0.06], [-0.6, 0.58, 0.56, 0.02], [-0.2, 0.64, 0.6, 0], [0.2, 0.65, 0.61, 0], [0.46, 0.58, 0.57, 0], [0.64, 0.36, 0.38, 0]],
    glass: (i, up) => i < 3 && up > 0.1 && (i !== 1 || up < 0.9),
    frames: [0.032, 0.034]
  },
  // Hutt space: heavy plating, and wealth put where the owner can see it
  gen_hutt: {
    wall: ['#4c4d31', '#222314', '#74754c'],
    trim: ['#9a5a34', '#4c2a16', '#d48a56'],
    frame: ['#3a3724', '#191810', '#605b3c'],
    dash: ['#27261a', '#100f0a', '#464430'],
    seat: '#3d2030',
    console: ['#17160f', '#2d2b1e'],
    lights: ['#ffa646', '#c8f060', '#ff6a8a'],
    led: ['#ffa646', '#c8f060'],
    glow: [0.66, 0.44, 0.18],
    texture: 'scroll',
    sides: 8,
    turn: 0,
    square: 2.3,
    rake: -0.06,
    rings: [[-1.0, 0.5, 0.4, 0.04], [-0.56, 0.63, 0.54, 0], [-0.04, 0.74, 0.6, -0.01], [0.36, 0.68, 0.6, -0.01], [0.62, 0.4, 0.4, 0]],
    glass: (i, up) => i < 2 && up > 0.2 && up < 0.8,
    frames: [0.03, 0.03]
  },
  // The Imperial remnants' gunboats and heavy fighters: slabs of armour round one wide band of window
  gen_gunboat: {
    wall: ['#474d56', '#20242a', '#707884'],
    trim: ['#6f7783', '#333942', '#a6afbc'],
    frame: ['#2b3038', '#12151a', '#4b535f'],
    dash: ['#1a1e24', '#0b0d11', '#323942'],
    seat: '#1c2026',
    console: ['#10141a', '#232a33'],
    lights: ['#f2f6fa', '#ff4a44', '#58a8ff'],
    led: ['#f2f6fa', '#ff4a44'],
    glow: [0.46, 0.52, 0.6],
    texture: 'armour',
    sides: 8,
    turn: Math.PI / 8,
    square: 5,
    rake: 0.16,
    rings: [[-1.04, 0.5, 0.34, 0.08], [-0.58, 0.6, 0.5, 0.02], [0.0, 0.64, 0.57, 0], [0.44, 0.62, 0.56, 0], [0.62, 0.46, 0.44, 0]],
    glass: (i, up) => i < 2 && Math.abs(up) < 0.3,
    frames: [0.028, 0.026]
  },
  // The Corporate Sector: new, clean, and the same as the last thousand off the line
  gen_corporate: {
    wall: ['#a9b2b8', '#59626a', '#dbe3e8'],
    trim: ['#2f7f86', '#143f44', '#5fc0c6'],
    frame: ['#6e7a83', '#353e46', '#a5b2bc'],
    dash: ['#39434b', '#1a2026', '#5c6973'],
    seat: '#26363c',
    console: ['#101a1f', '#20313a'],
    lights: ['#4fe8dc', '#e8fffc', '#ffd257'],
    led: ['#4fe8dc', '#4fe8dc'],
    glow: [0.28, 0.66, 0.64],
    texture: 'clean',
    sides: 12,
    turn: 0,
    square: 3.4,
    rake: 0.1,
    rings: [[-1.04, 0.46, 0.4, 0.08], [-0.58, 0.59, 0.55, 0.02], [-0.06, 0.64, 0.59, 0.01], [0.34, 0.63, 0.58, 0], [0.54, 0.52, 0.5, 0], [0.66, 0.3, 0.32, 0]],
    glass: (i, up) => i < 2 && up > 0.05 && (i === 0 || up < 0.72),
    frames: [0.012, 0.018]
  },
  // Humanity's Retaliation (Halo). From the games' own cockpits where there are any (Halopedia's pictures: the Sabre
  // in Halo: Reach, the Broadsword in Halo 4, the Longsword, the Banshee's seat), and in their makers' style where there
  // are none. The UNSC's: grey steel in stencils and hazard stripes, thick frames, green or blue screens. The Covenant's:
  // closed pods of glossy violet alloy, a slot of window or a viewscreen, and holographic panels for instruments.
  //
  // The Sabre: a tall narrow canopy raked well back, one heavy rail down its middle, green screens each side
  halo_sabre: {
    wall: ['#55595a', '#2a2d2e', '#80868a'],
    trim: ['#9ba33c', '#4b5019', '#d0da6c'],
    frame: ['#383c3e', '#18191a', '#5b6064'],
    dash: ['#2b2f30', '#131516', '#464b4d'],
    seat: '#2f322e',
    console: ['#0c140c', '#1a2a1a'],
    lights: ['#6dff5e', '#ff4a3a', '#c4ffae'],
    led: ['#6dff5e', '#ffb03a'],
    glow: [0.24, 0.6, 0.22],
    texture: 'unsc',
    sides: 10,
    turn: Math.PI / 10,
    square: 2.6,
    rake: 0.3,
    rings: [[-1.02, 0.4, 0.44, 0.1], [-0.6, 0.52, 0.58, 0.04], [-0.18, 0.58, 0.62, 0.02], [0.22, 0.58, 0.6, 0], [0.5, 0.5, 0.52, 0], [0.64, 0.32, 0.34, 0]],
    glass: (i, up) => (i === 0 && up > -0.25) || (i === 1 && up > -0.25 && up < 0.85) || (i === 2 && up > -0.1 && up < 0.6),
    frames: [0.032, 0.03]
  },
  // The Broadsword: one wide wrap of glass under a curved arch, low blue screens
  halo_broadsword: {
    wall: ['#3d444c', '#1b1f24', '#68727d'],
    trim: ['#c27a2c', '#5e3810', '#f0ab5c'],
    frame: ['#2c3238', '#121518', '#4b545d'],
    dash: ['#22272d', '#0e1114', '#3c444c'],
    seat: '#262a2f',
    console: ['#0a121b', '#16273a'],
    lights: ['#4fb6ff', '#ffa040', '#d8f0ff'],
    led: ['#4fb6ff', '#ffa040'],
    glow: [0.22, 0.48, 0.76],
    texture: 'unsc',
    sides: 12,
    turn: Math.PI / 12,
    square: 2.3,
    rake: 0.22,
    rings: [[-1.04, 0.48, 0.4, 0.08], [-0.62, 0.62, 0.54, 0.02], [-0.2, 0.68, 0.58, 0.01], [0.22, 0.66, 0.57, 0], [0.5, 0.54, 0.5, 0], [0.64, 0.32, 0.32, 0]],
    glass: (i, up) => i < 2 ? up > -0.08 : i === 2 && up > 0.35,
    frames: [0.022, 0.024]
  },
  // The Longsword and the bombers: a roomy flight deck, windows wrapped round it under a deep roof of panels
  halo_longsword: {
    wall: ['#5d6164', '#2d3032', '#8b9093'],
    trim: ['#b59a3a', '#574817', '#e6cd6e'],
    frame: ['#404447', '#1c1e20', '#63686c'],
    dash: ['#2e3234', '#141617', '#4a4f52'],
    seat: '#34372f',
    console: ['#14110a', '#2c2616'],
    lights: ['#ffb43a', '#6dff5e', '#fff0c8'],
    led: ['#ffb43a', '#6dff5e'],
    glow: [0.6, 0.44, 0.18],
    texture: 'unsc',
    sides: 8,
    turn: Math.PI / 8,
    square: 3.6,
    rake: 0.08,
    rings: [[-1.0, 0.56, 0.44, 0.08], [-0.6, 0.68, 0.58, 0.02], [-0.16, 0.74, 0.64, 0], [0.24, 0.74, 0.64, 0], [0.5, 0.62, 0.6, 0], [0.66, 0.36, 0.38, 0]],
    glass: (i, up) => i < 2 && up > -0.3 && up < 0.9,
    frames: [0.034, 0.034]
  },
  // The Banshee: a sealed pod, the pilot low in it, one slot of viewscreen ahead
  halo_banshee: {
    wall: ['#3b2a52', '#1a1126', '#6d4d96'],
    trim: ['#8c5ecc', '#3f2662', '#c99dff'],
    frame: ['#2a1d3d', '#110a1b', '#4d3870'],
    dash: ['#1e1529', '#0b0712', '#362751'],
    seat: '#1d1627',
    console: ['#120a1c', '#2b1842'],
    lights: ['#d46cff', '#5ce1ff', '#ffe4ff'],
    led: ['#d46cff', '#5ce1ff'],
    glow: [0.5, 0.26, 0.72],
    texture: 'covenant',
    sides: 12,
    turn: Math.PI / 12,
    square: 1.8,
    rake: 0,
    rings: [[-0.96, 0.42, 0.36, 0.08], [-0.6, 0.56, 0.5, 0.03], [-0.18, 0.62, 0.56, 0], [0.24, 0.6, 0.55, 0], [0.5, 0.46, 0.47, 0], [0.64, 0.26, 0.28, 0]],
    glass: (i, up) => i === 0 && up > 0.12 && up < 0.8,
    frames: [0.012, 0.014]
  },
  // The Seraph: a long sealed cabin, its viewscreen a wide band, and holographic panels arched round the pilot
  halo_seraph: {
    wall: ['#2f3358', '#141629', '#5a62a2'],
    trim: ['#5f8ad8', '#253a66', '#a8c8ff'],
    frame: ['#22264a', '#0d0f20', '#3f4680'],
    dash: ['#191c36', '#090a16', '#2f3462'],
    seat: '#1a1c30',
    console: ['#0b0d20', '#1b2050'],
    lights: ['#8a7dff', '#4fe8ff', '#eef0ff'],
    led: ['#8a7dff', '#4fe8ff'],
    glow: [0.34, 0.3, 0.78],
    texture: 'covenant',
    sides: 14,
    turn: Math.PI / 14,
    square: 1.9,
    rake: 0.1,
    rings: [[-1.02, 0.5, 0.36, 0.07], [-0.64, 0.64, 0.5, 0.02], [-0.2, 0.7, 0.56, 0], [0.22, 0.68, 0.55, 0], [0.5, 0.54, 0.48, 0], [0.64, 0.3, 0.28, 0]],
    glass: (i, up) => i < 2 && up > 0.02 && up < 0.62,
    frames: [0.01, 0.012]
  },
  // The Tarasque and the Gigas: heavy strike craft, a broad armoured pod with two slits of window
  halo_cov_heavy: {
    wall: ['#46284a', '#1e0f22', '#7a4a80'],
    trim: ['#b0549c', '#561e4a', '#ec98d8'],
    frame: ['#30193a', '#13081a', '#563266'],
    dash: ['#221326', '#0d0610', '#3d2444'],
    seat: '#22141f',
    console: ['#170a16', '#331634'],
    lights: ['#ff6ad8', '#6ce8ff', '#ffe6fa'],
    led: ['#ff6ad8', '#6ce8ff'],
    glow: [0.62, 0.24, 0.56],
    texture: 'covenant',
    sides: 10,
    turn: Math.PI / 10,
    square: 2.4,
    rake: 0.04,
    rings: [[-1.0, 0.52, 0.4, 0.06], [-0.6, 0.66, 0.54, 0.02], [-0.16, 0.72, 0.6, 0], [0.24, 0.7, 0.6, 0], [0.5, 0.56, 0.52, 0], [0.64, 0.32, 0.32, 0]],
    glass: (i, up) => i === 0 && ((up > 0.16 && up < 0.42) || (up > 0.55 && up < 0.8)),
    frames: [0.02, 0.02]
  }
};

// ---------------------------------------------------------------- the wall

// Point j of ring i.
function ringPoint(T, i, j) {
  const [z, rx, ry, cy] = T.rings[i],
    a = T.turn + (j * 2 * Math.PI) / T.sides,
    e = 2 / T.square,
    c = Math.cos(a),
    s = Math.sin(a);
  const x = Math.abs(c) < 1e-9 ? 0 : Math.sign(c) * Math.abs(c) ** e * rx,
    y = Math.abs(s) < 1e-9 ? 0 : Math.sign(s) * Math.abs(s) ** e * ry;
  // (the rake is full at the windshield and gone by the last ring, so the back of the cabin stays upright)
  const back = 1 - i / (T.rings.length - 1);
  return [x, cy + y, z + T.rake * back * Math.max(0, y / ry)];
}

// Whether the panel between rings i and i + 1 and points j and j + 1 is a window.
export function isWindow(T, i, j) {
  const a = T.turn + ((j + 0.5) * 2 * Math.PI) / T.sides;
  return !!T.glass(i, Math.sin(a));
}

// The net: every point, and which panels are windows.
export function themeNet(T) {
  const pts = T.rings.map((_, i) => Array.from({ length: T.sides }, (__, j) => ringPoint(T, i, j)));
  const win = T.rings.slice(0, -1).map((_, i) => Array.from({ length: T.sides }, (__, j) => isWindow(T, i, j)));
  return { pts, win };
}

const V = p => new THREE.Vector3(p[0], p[1], p[2]);
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const mirror = (p, side) => [p[0] * side, p[1], p[2]];

// Flat four-sided faces, gathered into one shape. `uv` null: the texture is laid over the cabin by position; else it
// fills each face.
class Faces {
  constructor(fill = false) {
    this.pos = [];
    this.uv = [];
    this.fill = fill;
  }
  quad(a, b, c, d) {
    this.pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    if (this.fill) return this.uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    // the face's own plane, so the texture is never stretched
    const A = V(a),
      n = V(c).sub(A).cross(V(d).sub(V(b))).normalize(),
      ax = Math.abs(n.x),
      ay = Math.abs(n.y),
      az = Math.abs(n.z);
    // (a side wall's texture runs front to back on one side and back to front on the other, so marks on it never read mirrored)
    const flip = a[0] + c[0] < 0 ? -1 : 1;
    const at = p => (ay >= ax && ay >= az ? [p[0], p[2]] : ax >= az ? [p[2] * flip, p[1]] : [p[0], p[1]]);
    for (const p of [a, b, c, a, c, d]) this.uv.push(...at(p).map(v => v * 1.5));
  }
  tri(a, b, c) {
    this.pos.push(...a, ...b, ...c);
    for (const p of [a, b, c]) this.uv.push(p[0] * 1.5, p[1] * 1.5);
  }
  // A raised plate on the face a b c d: its edges slope up from the face to a smaller one `lift` in front of it.
  plate(a, b, c, d, inset = 0.14, lift = 0.012) {
    const n = V(c).sub(V(a)).cross(V(d).sub(V(b))).normalize().multiplyScalar(lift),
      mid = [0, 1, 2].map(k => (a[k] + b[k] + c[k] + d[k]) / 4);
    const low = [a, b, c, d].map(p => mix(p, mid, inset * 0.6)),
      top = [a, b, c, d].map(p => mix(p, mid, inset)).map(p => [p[0] + n.x, p[1] + n.y, p[2] + n.z]);
    for (let k = 0; k < 4; k++) this.quad(low[k], low[(k + 1) % 4], top[(k + 1) % 4], top[k]);
    this.quad(...top);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    return g;
  }
}

const LIT = { ambient: 0.46, keyStrength: 0.62 };

function buildWall(T, K) {
  const { pts, win } = themeNet(T),
    n = T.sides,
    last = T.rings.length - 1;
  const wall = new Faces(),
    plates = new Faces();
  for (let i = 0; i < last; i++)
    for (let j = 0; j < n; j++) {
      if (win[i][j]) continue;
      const k = (j + 1) % n;
      // (facing in)
      const face = [pts[i][j], pts[i + 1][j], pts[i + 1][k], pts[i][k]];
      wall.quad(...face);
      if (T.texture !== 'inlay') plates.plate(...face);
    }
  // the back, closed
  const end = T.rings[last],
    hub = [0, end[3], end[0] + 0.02];
  for (let j = 0; j < n; j++) wall.tri(pts[last][j], hub, pts[last][(j + 1) % n]);
  K.add(wall.geo(), K.wall, LIT);
  if (plates.pos.length) K.add(plates.geo(), K.wall, { ambient: 0.54, keyStrength: 0.7 });

  // Frames: round every ring and along every corner that has a window beside it, and a thin rib along the others.
  const [w, h] = T.frames;
  for (let i = 0; i <= last; i++) {
    const open = i === 0 || win[i - 1].some(Boolean) || (i < last && win[i].some(Boolean));
    K.beam(pts[i], open ? w : w * 0.6, open ? h : h * 0.6, true, K.frame);
  }
  for (let j = 0; j < n; j++) {
    const beside = i => i < last && (win[i][j] || win[i][(j + n - 1) % n]);
    let run = [];
    for (let i = 0; i <= last; i++) {
      run.push(pts[i][j]);
      // (one frame as far back as the last window, so it has no seam between panes)
      if (i > 0 && beside(i - 1) && !beside(i)) {
        K.beam(run, w, h, false, K.frame);
        run = [pts[i][j]];
      }
    }
    if (run.length > 1) K.beam(run, w * 0.5, h * 0.5, false, K.frame);
  }
  return { pts, win };
}

// ---------------------------------------------------------------- what is in it

// A bar with the outline `profile` ([x, y] points) from z0 to z1, on one side of the cabin.
function prism(K, profile, z0, z1, side, mat, lit = LIT) {
  const s = new THREE.Shape();
  profile.forEach(([x, y], i) => (i ? s.lineTo(x * side, y) : s.moveTo(x * side, y)));
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: z1 - z0, bevelEnabled: false });
  g.translate(0, 0, z0);
  K.add(K.boxUv(g), mat, lit);
}

// Two panels of switches on the slope from `low` to `high` ([x, y]), facing the pilot.
function panels(K, low, high, spans, side) {
  const f = new Faces(true),
    dx = high[0] - low[0],
    dy = high[1] - low[1],
    len = Math.hypot(dx, dy),
    nx = (-dy / len) * 0.004,
    ny = (dx / len) * 0.004;
  for (const [z0, z1] of spans) {
    const p = (q, z) => mirror([q[0] + nx, q[1] + ny, z], side);
    const a = p(mix([...low, 0], [...high, 0], 0.1), z0),
      b = p(mix([...low, 0], [...high, 0], 0.1), z1),
      c = p(mix([...low, 0], [...high, 0], 0.9), z1),
      d = p(mix([...low, 0], [...high, 0], 0.9), z0);
    if (side > 0) f.quad(a, b, c, d);
    else f.quad(b, a, d, c);
  }
  K.add(f.geo(), K.console);
}

const SLOPE = [[0.4, -0.33], [0.565, -0.215]];
// (leaving room for a hand between the panels)
const BY_HAND = { spans: [[-0.5, -0.27], [0.02, 0.22]] };
// The consoles down both sides, from the dashboard to beside the seat, and the floor between them.
function consoles(K, { z0 = -0.72, z1 = 0.3, spans = [[-0.5, -0.24], [-0.2, 0.06]], mat = K.dash } = {}) {
  for (const side of [-1, 1]) {
    prism(K, [[0.36, -0.54], [0.36, -0.36], [0.4, -0.33], [0.565, -0.215], [0.6, -0.215], [0.6, -0.54]], z0, z1, side, mat);
    panels(K, ...SLOPE, spans, side);
  }
}
function floor(K) {
  K.add(K.boxUv(new THREE.BoxGeometry(0.76, 0.02, 1.24)), K.dash, LIT, [0, -0.47, -0.04]);
  // the pedals
  for (const side of [-1, 1]) K.add(K.boxUv(new THREE.BoxGeometry(0.1, 0.13, 0.016)), K.trim, LIT, [side * 0.16, -0.43, -0.5], [-0.5, 0, 0]);
}
// A thing on both sides.
const both = fn => {
  for (const side of [-1, 1]) fn(side);
};
const cyl = (K, r0, r1, len, mat, at, turn = [0, 0, 0], seg = 14, lit = LIT) => K.add(new THREE.CylinderGeometry(r0, r1, len, seg), mat, lit, at, turn);
const box = (K, w, h, d, mat, at, turn = [0, 0, 0], lit = LIT) => K.add(K.boxUv(new THREE.BoxGeometry(w, h, d)), mat, lit, at, turn);
const ball = (K, r, mat, at) => K.add(new THREE.SphereGeometry(r, 16, 10), mat, LIT, at);
const hoop = (K, r, tube, mat, at, turn = [0, 0, 0]) => K.add(new THREE.TorusGeometry(r, tube, 8, 28), mat, LIT, at, turn);

// The point of the wall at depth `z` on corner `j`, brought `off` of the way out from the middle of the cabin.
function wallAt(T, pts, z, j, off = 0.95) {
  let i = 0;
  while (i < pts.length - 2 && pts[i + 1][j][2] < z) i++;
  const a = pts[i][j],
    b = pts[i + 1][j],
    p = mix(a, b, Math.min(1, Math.max(0, (z - a[2]) / (b[2] - a[2]))));
  return [p[0] * off, p[1] * off, z];
}

// Light along a line of the wall: `pts` are on it, and the light stands off it towards the middle of the cabin.
const light = (K, pts, mat, off = 0.955, w = 0.004) => K.beam(pts.map(p => [p[0] * off, p[1] * off, p[2]]), w, w, false, mat, true);

// A stick on the right-hand console.
function sideStick(K, side = 1) {
  cyl(K, 0.02, 0.028, 0.03, K.trim, [side * 0.46, -0.275, -0.14], [0, 0, side * 0.5]);
  cyl(K, 0.011, 0.015, 0.12, K.dash, [side * 0.445, -0.215, -0.15], [-0.2, 0, side * 0.12], 12);
  box(K, 0.026, 0.03, 0.026, K.trim, [side * 0.438, -0.155, -0.162], [-0.2, 0, side * 0.12]);
  box(K, 0.01, 0.005, 0.01, K.ledR, [side * 0.438, -0.137, -0.165], [-0.2, 0, side * 0.12]);
}
// A throttle on the other one.
function throttle(K, side = -1) {
  box(K, 0.07, 0.016, 0.16, K.trim, [side * 0.47, -0.276, -0.15], [0, 0, side * 0.61]);
  box(K, 0.016, 0.07, 0.022, K.frame, [side * 0.455, -0.245, -0.17], [0.3, 0, side * 0.4]);
  box(K, 0.075, 0.02, 0.026, K.dash, [side * 0.447, -0.21, -0.182], [0.3, 0, side * 0.2]);
}
// A column up from the floor, with two grips.
function yoke(K) {
  cyl(K, 0.015, 0.024, 0.24, K.trim, [0, -0.39, -0.47], [0.22, 0, 0], 10);
  box(K, 0.22, 0.022, 0.026, K.frame, [0, -0.275, -0.44], [0.12, 0, 0]);
  both(side => {
    cyl(K, 0.013, 0.015, 0.09, K.dash, [side * 0.11, -0.258, -0.436], [0.14, 0, -side * 0.2], 10);
    box(K, 0.012, 0.006, 0.012, K.ledR, [side * 0.119, -0.211, -0.429]);
  });
}

// The nose ahead of the windshield: low, plain, and only as long as any of the craft flown from here could have.
function nose(K, [w0, w1, h, len, sides], drop = 0.05) {
  const g = new THREE.CylinderGeometry(w1, w0, len, sides);
  g.rotateY(Math.PI / sides);
  g.scale(1, 1, h / w0);
  g.rotateX(-Math.PI / 2);
  K.add(g, K.hull, { exterior: true }, [0, -0.36 - h * 0.5, -0.98 - len / 2], [-drop, 0, 0]);
}

const INSIDE = {
  gen_droid(K, T, { pts }) {
    floorless(K);
    // the core: lit discs round a column behind the eye, held by three arms to the wall
    cyl(K, 0.1, 0.13, 1.0, K.frame, [0, 0.0, 0.48], [0, 0, 0], 6);
    for (let k = 0; k < 6; k++) {
      const y = -0.36 + k * 0.145;
      cyl(K, 0.19, 0.19, 0.05, K.trim, [0, y, 0.48], [0, 0, 0], 12);
      cyl(K, 0.194, 0.194, 0.012, k % 2 ? K.ledL : K.ledR, [0, y, 0.48], [0, 0, 0], 12);
    }
    // what it thinks runs along the corners of the socket to the sensors
    const last = T.rings.length - 1;
    for (let j = 0; j < T.sides; j++) {
      const run = pts.slice(0, last).map(r => r[j]);
      light(K, run, j % 3 ? K.ledL : K.ledR, 0.93, 0.0045);
    }
    both(side => {
      // racks of processors down the sides
      for (let k = 0; k < 4; k++) {
        const z = -0.32 + k * 0.2;
        box(K, 0.1, 0.26, 0.14, K.dash, [side * 0.6, -0.1, z], [0, 0, side * 0.12]);
        box(K, 0.012, 0.2, 0.1, K.trim, [side * 0.545, -0.1, z], [0, 0, side * 0.12]);
        for (let b = 0; b < 4; b++) box(K, 0.006, 0.012, 0.07, (b + k) % 3 ? K.ledL : K.ledR, [side * (0.5365 + b * 0.0052), -0.165 + b * 0.043, z], [0, 0, side * 0.12]);
      }
      // clamps that hold the droid by its body
      K.beam([[side * 0.4, -0.5, 0.2], [side * 0.36, -0.36, 0.02], [side * 0.22, -0.3, -0.16], [side * 0.15, -0.33, -0.26]], 0.024, 0.02, false, K.trim);
    });
    nose(K, [0.4, 0.1, 0.2, 1.3, 6]);
  },

  gen_separatist(K, T, { pts }) {
    floor(K);
    consoles(K, { spans: [[-0.5, -0.24]] });
    yoke(K);
    both(side => {
      // a row of lit pods, each its own control
      for (let k = 0; k < 4; k++) {
        const z = -0.16 + k * 0.11;
        cyl(K, 0.044, 0.052, 0.03, K.trim, [side * 0.482, -0.263, z], [0, 0, side * 0.61], 16);
        ball(K, 0.03, k % 2 ? K.ledR : K.ledL, [side * 0.476, -0.252, z]);
      }
    });
    // ribs round the wall behind the seat
    for (const z of [0.35, 0.41, 0.47]) K.beam(pts[0].map((_, j) => wallAt(T, pts, z, j, 0.94)), 0.013, 0.02, true, K.trim);
    // a comb of lit cells at the back
    for (const [x, y] of [[0, 0.2], [-0.13, 0.275], [0.13, 0.275], [0, 0.35], [-0.13, 0.125], [0.13, 0.125]]) {
      cyl(K, 0.074, 0.074, 0.05, K.trim, [x, y, 0.56], [Math.PI / 2, 0, 0], 6);
      cyl(K, 0.052, 0.052, 0.056, x ? K.dash : K.ledL, [x, y, 0.558], [Math.PI / 2, 0, 0], 6);
    }
    light(K, pts.slice(0, 5).map(r => r[9]), K.ledL);
    light(K, pts.slice(0, 5).map(r => r[5]), K.ledL);
    nose(K, [0.34, 0.06, 0.2, 1.5, 10]);
  },

  gen_republic(K, T, { pts }) {
    floor(K);
    consoles(K, BY_HAND);
    sideStick(K);
    throttle(K);
    both(side => {
      // the rails the canopy slides on
      K.beam([[side * 0.52, -0.16, -0.56], [side * 0.565, -0.16, -0.2], [side * 0.565, -0.16, 0.24], [side * 0.5, -0.16, 0.5]], 0.024, 0.02, false, K.trim);
      // a rack of lit cells each side of the headrest
      box(K, 0.15, 0.36, 0.06, K.dash, [side * 0.3, 0.16, 0.5], [0, -side * 0.3, 0]);
      for (let k = 0; k < 5; k++) box(K, 0.1, 0.028, 0.012, k === 1 ? K.ledR : K.ledL, [side * 0.291, 0.03 + k * 0.064, 0.468], [0, -side * 0.3, 0]);
    });
    // the bar over the gunner's hatch
    box(K, 0.56, 0.05, 0.09, K.trim, [0, 0.39, 0.46]);
    box(K, 0.26, 0.014, 0.05, K.ledL, [0, 0.362, 0.44]);
    nose(K, [0.36, 0.12, 0.2, 1.9, 8]);
  },

  gen_royal(K, T, { pts }) {
    floor(K);
    consoles(K, { z1: 0.22, mat: K.wall, spans: [[-0.5, -0.27]] });
    sideStick(K);
    throttle(K);
    both(side => {
      // gold along the edge of each console
      K.beam([[side * 0.398, -0.328, -0.6], [side * 0.398, -0.328, 0.22]], 0.006, 0.006, false, K.trim);
      // and a spray of it in the end wall
      for (let k = 1; k < 5; k++) {
        const a = k * 0.36;
        K.beam(
          [0.11, 0.19, 0.275].map(r => [side * Math.sin(a) * r, Math.cos(a) * r * 1.06, 0.655]),
          0.005, 0.005, false, K.trim
        );
      }
      hoop(K, 0.034, 0.006, K.trim, [side * 0.478, -0.262, 0.145], [Math.PI / 2, -side * 0.61, 0]);
      ball(K, 0.021, side < 0 ? K.ledL : K.ledR, [side * 0.478, -0.262, 0.145]);
    });
    hoop(K, 0.11, 0.009, K.trim, [0, 0, 0.655]);
    K.beam(pts[0].map((_, j) => wallAt(T, pts, 0.42, j, 0.965)), 0.007, 0.01, true, K.trim);
    light(K, pts.slice(0, 4).map(r => r[15]), K.ledL, 0.97, 0.0025);
    light(K, pts.slice(0, 4).map(r => r[8]), K.ledL, 0.97, 0.0025);
    nose(K, [0.34, 0.03, 0.18, 2.1, 16]);
  },

  gen_chiss(K, T, { pts }) {
    floor(K);
    consoles(K, { spans: [[-0.5, -0.24]] });
    both(side => {
      // the pilot's hands rest on these: there is no stick
      cyl(K, 0.056, 0.068, 0.03, K.trim, [side * 0.472, -0.268, -0.1], [0, 0, side * 0.61], 6);
      ball(K, 0.04, K.frame, [side * 0.462, -0.246, -0.1]);
      hoop(K, 0.043, 0.004, K.ledL, [side * 0.462, -0.246, -0.1], [Math.PI / 2, -side * 0.61, 0]);
      // a row of cut crystal in each console, lit round its foot
      for (let k = 0; k < 3; k++) {
        const z = 0.04 + k * 0.085;
        cyl(K, 0.034, 0.034, 0.008, K.ledL, [side * 0.482, -0.27, z], [0, 0, side * 0.61], 6);
        cyl(K, 0.014, 0.03, 0.05, K.trim, [side * 0.472, -0.25, z], [0, 0, side * 0.61], 6);
      }
      // light down every raked frame
      for (const j of side > 0 ? [0, 1, 2] : [5, 4, 3]) light(K, pts.slice(0, 4).map(r => r[j]), K.ledL, 0.965, 0.0028);
      light(K, pts.slice(0, 5).map(r => r[side > 0 ? 11 : 6]), K.ledL, 0.955, 0.004);
    });
    // three shards over the pilot's head
    for (const [x, h] of [[-0.15, 0.3], [0, 0.42], [0.15, 0.3]]) {
      const y = 0.12 + h * 0.4,
        s = Math.sin(x * 1.2),
        c = Math.cos(x * 1.2);
      K.add(new THREE.ConeGeometry(0.065, h, 4), K.trim, LIT, [x, y, 0.47], [0, 0, -x * 1.2]);
      // (down its front edge, from the tip)
      K.beam([[-h * 0.4, 0.061], [h * 0.45, 0.005]].map(([up, r]) => [x + up * s, y + up * c, 0.468 - r]), 0.003, 0.003, false, K.ledL, true);
    }
    nose(K, [0.36, 0.02, 0.15, 1.9, 4], 0.03);
  },

  gen_veteran(K, T, { pts }) {
    floor(K);
    consoles(K);
    yoke(K);
    both(side => {
      // a padded bar along the sill
      K.add(new THREE.CapsuleGeometry(0.032, 0.72, 6, 14), K.seat, LIT, [side * 0.55, -0.155, -0.08], [Math.PI / 2, 0, 0]);
      // deep round lamps set in the rear wall
      cyl(K, 0.075, 0.085, 0.06, K.trim, [side * 0.31, 0.2, 0.52], [Math.PI / 2, 0, 0], 20);
      cyl(K, 0.055, 0.055, 0.066, side < 0 ? K.ledL : K.ledR, [side * 0.31, 0.2, 0.518], [Math.PI / 2, 0, 0], 20);
      // coolant lines up the wall from the floor to a manifold
      for (let k = 0; k < 3; k++)
        K.beam([10, 11, 0, 1].map(j => mirror(wallAt(T, pts, 0.33 + k * 0.045, j, 0.955), side)), 0.011, 0.011, false, k === 1 ? K.trim : K.frame);
      box(K, 0.09, 0.07, 0.17, K.dash, mirror(wallAt(T, pts, 0.375, 1, 0.95), side), [0, 0, side * -0.75]);
    });
    // the overhead block, between the two middle frames
    box(K, 0.28, 0.06, 0.24, K.dash, [0, 0.555, -0.4], [0.05, 0, 0]);
    K.add(new THREE.PlaneGeometry(0.24, 0.09), K.console, null, [0, 0.522, -0.4], [Math.PI / 2 - 0.02, 0, 0]);
    nose(K, [0.38, 0.2, 0.24, 1.3, 12]);
  },

  gen_hutt(K, T, { pts }) {
    floor(K);
    consoles(K, { spans: [[-0.5, -0.24], [-0.2, 0.06]] });
    yoke(K);
    both(side => {
      // a fat coil on each console
      for (let k = 0; k < 4; k++) hoop(K, 0.04, 0.012, k % 2 ? K.dash : K.trim, [side * 0.5, -0.215, 0.1 + k * 0.032]);
      cyl(K, 0.03, 0.03, 0.14, side < 0 ? K.ledL : K.ledR, [side * 0.5, -0.215, 0.148], [Math.PI / 2, 0, 0], 14);
    });
    // copper arches: one behind the windshield, and a heavy one behind the seat
    K.beam([0, 1, 2, 3, 4].map(j => wallAt(T, pts, -0.74, j, 0.95)), 0.012, 0.018, false, K.trim);
    K.beam([7, 0, 1, 2, 3, 4, 5].map(j => wallAt(T, pts, 0.42, j, 0.91)), 0.026, 0.026, false, K.trim);
    // the clan's medallion, lit from behind, over the headrest
    cyl(K, 0.14, 0.15, 0.04, K.trim, [0, 0.25, 0.55], [Math.PI / 2, 0, 0], 24);
    cyl(K, 0.112, 0.112, 0.046, K.ledL, [0, 0.25, 0.549], [Math.PI / 2, 0, 0], 24);
    cyl(K, 0.1, 0.1, 0.052, K.dash, [0, 0.25, 0.548], [Math.PI / 2, 0, 0], 24);
    hoop(K, 0.05, 0.01, K.trim, [0, 0.25, 0.519]);
    box(K, 0.018, 0.15, 0.01, K.trim, [0, 0.25, 0.519], [0, 0, 0.5]);
    nose(K, [0.42, 0.22, 0.22, 1.2, 8]);
  },

  gen_gunboat(K, T, { pts }) {
    floor(K);
    consoles(K);
    yoke(K);
    both(side => {
      // tall light bars in the rear wall
      box(K, 0.17, 0.5, 0.06, K.dash, [side * 0.31, 0.1, 0.52], [0, -side * 0.16, 0]);
      for (let k = 0; k < 3; k++) box(K, 0.022, 0.4, 0.014, K.ledL, [side * (0.262 + k * 0.046), 0.1, 0.487 + k * -0.0074], [0, -side * 0.16, 0]);
      // a lit rail at the sill
      box(K, 0.07, 0.07, 0.5, K.trim, [side * 0.55, -0.16, 0.12]);
      box(K, 0.006, 0.012, 0.42, side < 0 ? K.ledL : K.ledR, [side * 0.513, -0.16, 0.12]);
    });
    // the gunnery panel in the roof
    box(K, 0.44, 0.06, 0.3, K.dash, [0, 0.505, -0.22]);
    K.add(new THREE.PlaneGeometry(0.36, 0.15), K.console, null, [0, 0.4735, -0.22], [Math.PI / 2, 0, 0]);
    both(side => box(K, 0.014, 0.008, 0.26, K.ledL, [side * 0.2, 0.472, -0.22]));
    nose(K, [0.46, 0.24, 0.2, 1.5, 4]);
  },

  gen_corporate(K, T, { pts }) {
    floor(K);
    consoles(K, { mat: K.wall, ...BY_HAND });
    sideStick(K);
    throttle(K);
    // one teal line all the way round the cabin, under the windows
    for (const j of [0, 6]) light(K, pts.slice(0, 5).map(r => [r[j][0], r[j][1] - 0.09, r[j][2]]), K.ledL, 0.95, 0.005);
    both(side => {
      // stowage lockers each side of the seat
      for (let k = 0; k < 2; k++) {
        box(K, 0.19, 0.17, 0.05, K.dash, [side * 0.31, 0.06 + k * 0.2, 0.5], [0, -side * 0.25, 0]);
        box(K, 0.16, 0.14, 0.012, K.wall, [side * 0.303, 0.06 + k * 0.2, 0.472], [0, -side * 0.25, 0]);
        box(K, 0.06, 0.008, 0.006, K.ledL, [side * 0.301, 0.015 + k * 0.2, 0.464], [0, -side * 0.25, 0]);
      }
      box(K, 0.02, 0.02, 0.5, K.trim, [side * 0.16, 0.578, -0.02]);
    });
    // the overhead light panel
    box(K, 0.3, 0.03, 0.46, K.dash, [0, 0.578, -0.02]);
    box(K, 0.22, 0.006, 0.36, K.trim, [0, 0.561, -0.02]);
    box(K, 0.2, 0.004, 0.02, K.ledL, [0, 0.557, -0.15]);
    box(K, 0.2, 0.004, 0.02, K.ledL, [0, 0.557, 0.11]);
    nose(K, [0.38, 0.1, 0.19, 1.6, 12]);
  },
  halo_sabre(K, T, { pts }) {
    floor(K);
    consoles(K, BY_HAND);
    sideStick(K);
    throttle(K);
    // the heavy rail down the middle of the canopy, from the windshield to the roll bar behind the seat
    K.beam(pts.slice(0, 5).map(r => [r[2][0] * 0.97, r[2][1] * 0.97, r[2][2]]), 0.03, 0.026, false, K.frame);
    K.beam([7, 8, 9, 0, 1, 2, 3, 4, 5].map(j => wallAt(T, pts, 0.36, j, 0.94)), 0.03, 0.03, false, K.frame);
    both(side => {
      // a green screen in a hooded pod each side of the dashboard, red caution buttons under it
      box(K, 0.17, 0.13, 0.08, K.dash, [side * 0.41, -0.11, -0.6], [-0.1, -side * 0.35, 0]);
      box(K, 0.07, 0.16, 0.05, K.frame, [side * 0.42, -0.25, -0.61], [0, -side * 0.35, 0]);
      K.add(new THREE.PlaneGeometry(0.14, 0.1), K.console, null, [side * 0.395, -0.106, -0.558], [-0.1, -side * 0.35, 0]);
      box(K, 0.18, 0.012, 0.09, K.trim, [side * 0.41, -0.04, -0.6], [-0.1, -side * 0.35, 0]);
      for (let k = 0; k < 2; k++) cyl(K, 0.016, 0.016, 0.012, k ? K.ledR : K.trim, [side * (0.37 + k * 0.05), -0.2, -0.56], [Math.PI / 2 - 0.2, 0, 0], 12);
      // the yellow band along each sill
      box(K, 0.012, 0.02, 0.8, K.trim, [side * 0.565, -0.2, -0.16]);
    });
    nose(K, [0.34, 0.1, 0.2, 1.7, 10]);
  },

  halo_broadsword(K, T, { pts }) {
    floor(K);
    consoles(K);
    sideStick(K);
    throttle(K);
    // the arch over the canopy, and a lit edge under it
    K.beam([0, 1, 2, 3, 4, 5, 6].map(j => wallAt(T, pts, -0.42, j, 0.95)), 0.026, 0.03, false, K.frame);
    both(side => {
      // low blue screens set in the sills
      for (let k = 0; k < 2; k++) {
        box(K, 0.07, 0.09, 0.1, K.dash, [side * 0.47, -0.22, -0.46 + k * 0.13], [0, 0, side * 0.5]);
        K.add(new THREE.PlaneGeometry(0.08, 0.06), K.console, null, [side * 0.438, -0.2, -0.46 + k * 0.13], [0, side * Math.PI / 2, side * 0.5]);
      }
      // orange grab handles hung from the arch
      const at = wallAt(T, pts, -0.42, side > 0 ? 1 : 4, 0.9);
      box(K, 0.08, 0.014, 0.02, K.trim, [at[0], at[1] - 0.04, at[2]], [0, 0, -side * 0.8]);
      for (const e of [-1, 1]) box(K, 0.01, 0.04, 0.012, K.frame, [at[0] + e * 0.028 * Math.cos(0.8), at[1] - 0.02 - side * e * 0.028 * Math.sin(0.8), at[2]], [0, 0, -side * 0.8]);
    });
    nose(K, [0.4, 0.16, 0.2, 1.4, 12]);
  },

  halo_longsword(K, T, { pts }) {
    floor(K);
    consoles(K, { spans: [[-0.5, -0.24], [-0.2, 0.06]] });
    yoke(K);
    // the deep roof of panels over the windows, lit in amber
    box(K, 0.62, 0.05, 0.6, K.dash, [0, 0.6, -0.24], [0.04, 0, 0]);
    K.add(new THREE.PlaneGeometry(0.5, 0.16), K.console, null, [0, 0.572, -0.36], [Math.PI / 2 - 0.04, 0, 0]);
    K.add(new THREE.PlaneGeometry(0.5, 0.16), K.console, null, [0, 0.572, -0.12], [Math.PI / 2 - 0.04, 0, 0]);
    both(side => {
      for (let k = 0; k < 4; k++) box(K, 0.02, 0.008, 0.08, k % 2 ? K.ledR : K.ledL, [side * (0.08 + k * 0.05), 0.572, 0.02], [0.04, 0, 0]);
      // hazard stripes on the bulkhead posts behind the windows
      for (let k = 0; k < 4; k++) box(K, 0.02, 0.05, 0.014, k % 2 ? K.frame : K.trim, mirror(mix(wallAt(T, pts, 0.3, 1, 0.95), wallAt(T, pts, 0.3, 0, 0.95), 0.1 + k * 0.2), side));
      // the systems officer's screen bank beside the seat
      box(K, 0.16, 0.28, 0.06, K.dash, [side * 0.42, 0.0, 0.36], [0, -side * 0.5, 0]);
      K.add(new THREE.PlaneGeometry(0.12, 0.2), K.console, null, [side * 0.402, 0.0, 0.332], [0, -side * 0.5, 0]);
    });
    nose(K, [0.5, 0.26, 0.24, 1.6, 8]);
  },

  halo_banshee(K, T, { pts }) {
    floor(K);
    consoles(K, { spans: [[-0.5, -0.27]] });
    both(side => {
      // the two handles the pilot steers by
      K.beam([[side * 0.3, -0.34, -0.34], [side * 0.28, -0.24, -0.42], [side * 0.22, -0.2, -0.44]], 0.014, 0.014, false, K.trim);
      cyl(K, 0.016, 0.016, 0.06, K.frame, [side * 0.2, -0.2, -0.44], [0, 0, Math.PI / 2], 10);
      box(K, 0.008, 0.004, 0.008, K.ledL, [side * 0.2, -0.183, -0.44]);
      // holographic readouts standing over each console: lit panes and the lines on them
      K.add(new THREE.PlaneGeometry(0.14, 0.1), K.console, null, [side * 0.44, -0.12, -0.3], [-0.2, -side * 0.6, 0]);
      for (let k = 0; k < 3; k++) box(K, 0.1, 0.004, 0.002, k === 1 ? K.ledR : K.ledL, [side * 0.437, -0.1 - k * 0.025, -0.296], [-0.2, -side * 0.6, 0]);
      // (its emitter on a stem from the console)
      box(K, 0.15, 0.014, 0.03, K.frame, [side * 0.44, -0.178, -0.3], [0, -side * 0.6, 0]);
      box(K, 0.03, 0.1, 0.03, K.frame, [side * 0.44, -0.235, -0.3], [0, -side * 0.6, 0]);
    });
    // the curved brow over the viewscreen
    K.beam([1, 2, 3, 4, 5].map(j => wallAt(T, pts, -0.62, j, 0.93)), 0.02, 0.026, false, K.trim);
    nose(K, [0.36, 0.14, 0.18, 1.1, 12]);
  },

  halo_seraph(K, T, { pts }) {
    floor(K);
    consoles(K, BY_HAND);
    both(side => {
      // a ring of holographic panes arched round the pilot, each lit along its edges
      for (let k = 0; k < 3; k++) {
        const z = -0.42 + k * 0.2,
          a = -side * (0.55 + k * 0.15);
        const x = 0.5 - k * 0.01,
          y = -0.1 + k * 0.03;
        K.add(new THREE.PlaneGeometry(0.16, 0.12), K.console, null, [side * x, y, z], [0, a, 0]);
        box(K, 0.17, 0.004, 0.004, K.ledL, [side * x, y + 0.065, z], [0, a, 0]);
        // (its emitter, and the stem down to the console under it)
        box(K, 0.17, 0.014, 0.03, K.frame, [side * x, y - 0.067, z], [0, a, 0]);
        box(K, 0.004, 0.004, 0.16, K.ledL, [side * x, y - 0.058, z], [0, a + side * Math.PI / 2, 0]);
        const top = -0.33 + ((x - 0.4) / 0.165) * 0.115;
        box(K, 0.03, y - 0.074 - top, 0.03, K.frame, [side * x, (y - 0.074 + top) / 2, z], [0, a, 0]);
      }
      // the control spheres the pilot's hands rest in
      ball(K, 0.036, K.trim, [side * 0.46, -0.24, -0.12]);
      hoop(K, 0.042, 0.004, K.ledR, [side * 0.46, -0.24, -0.12], [Math.PI / 2, 0, 0]);
    });
    nose(K, [0.44, 0.08, 0.16, 1.6, 14]);
  },

  halo_cov_heavy(K, T, { pts }) {
    floor(K);
    consoles(K);
    both(side => {
      // two control spheres, and a bank of lit cells on each console
      ball(K, 0.04, K.trim, [side * 0.47, -0.24, -0.1]);
      hoop(K, 0.046, 0.005, K.ledL, [side * 0.47, -0.24, -0.1], [Math.PI / 2, 0, 0]);
      for (let k = 0; k < 4; k++) cyl(K, 0.022, 0.022, 0.01, k % 2 ? K.ledR : K.ledL, [side * 0.49, -0.26, 0.08 + k * 0.05], [0, 0, side * 0.61], 6);
    });
    // glow lines down the corners of the pod each side, as in the Covenant's ships
    for (const j of [0, 4]) light(K, pts.slice(1, 5).map(r => r[j]), K.ledL, 0.95, 0.003);
    // the armoured bar between the two slits
    K.beam([1, 2, 3, 4].map(j => wallAt(T, pts, -0.9, j, 0.93)), 0.03, 0.022, false, K.frame);
    nose(K, [0.46, 0.2, 0.22, 1.5, 10]);
  }
};

// A droid's socket has no floor to stand on: a grille under its body instead.
function floorless(K) {
  for (let k = 0; k < 7; k++) box(K, 0.8, 0.018, 0.05, K.dash, [0, -0.47, -0.46 + k * 0.14], [0.3, 0, 0]);
  box(K, 0.3, 0.03, 0.96, K.frame, [0, -0.5, -0.04]);
  both(side => box(K, 0.008, 0.008, 0.9, K.ledL, [side * 0.152, -0.483, -0.04]));
}

// The parts a theme's cockpit has of its own. `kit`: add(geo, material, light, at, turn), beam(points, half width, half
// height, closed, material, lit), boxUv(geo), and the materials (wall, trim, frame, dash, seat, console, hull, ledL, ledR).
export function buildTheme(id, kit) {
  const T = THEMES[id];
  INSIDE[id](kit, T, buildWall(T, kit));
}

// ---------------------------------------------------------------- what its wall is made of

// Paints a wall texture, W by H, in the colors [base, dark, light], with `accent` for what is lit or inlaid. It tiles.
export function paintWall(g, kind, W, H, [base, dark, hi], accent) {
  const line = pts => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H)));
    g.stroke();
  };
  // a groove: a dark line, and the light on its far edge
  const groove = (pts, w = 3) => {
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = w;
    line(pts);
    g.strokeStyle = 'rgba(255,255,255,0.13)';
    g.lineWidth = w * 0.45;
    line(pts.map(([x, y]) => [x + 0.005, y + 0.005]));
  };
  g.globalAlpha = 1;
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  // wear: soft patches, the same every time
  for (let i = 0; i < 26; i++) {
    const x = (i * 97) % W,
      y = (i * 61) % H,
      r = 30 + (i % 5) * 18;
    const p = g.createRadialGradient(x, y, 2, x, y, r);
    p.addColorStop(0, i % 2 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.13)');
    p.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = p;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  if (kind === 'circuit') {
    for (let i = 0; i < 9; i++) {
      const y = (i + 0.5) / 9,
        x = ((i * 37) % 60) / 100 + 0.1;
      groove([[0, y], [x, y], [x + 0.06, y + 0.055], [1, y + 0.055]], 2.5);
      g.fillStyle = i % 3 ? dark : accent;
      g.fillRect(x * W - 7, y * H - 7, 14, 14);
    }
    g.fillStyle = dark;
    for (let i = 0; i < 5; i++) g.fillRect(((i * 43) % 80) * 0.01 * W, (0.04 + i * 0.2) * H, 0.13 * W, 0.05 * H);
  } else if (kind === 'cells') {
    const r = W / 12;
    for (let row = -1; row < 9; row++)
      for (let col = -1; col < 8; col++) {
        const x = (col + (row & 1 ? 0.5 : 0)) * r * 1.732,
          y = row * r * 1.5;
        g.beginPath();
        for (let k = 0; k < 6; k++) g.lineTo(x + Math.sin((k * Math.PI) / 3) * r * 0.9, y + Math.cos((k * Math.PI) / 3) * r * 0.9);
        g.closePath();
        g.fillStyle = (row * 3 + col * 5) % 4 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.05)';
        g.fill();
        g.strokeStyle = (row + col) % 3 ? dark : hi;
        g.globalAlpha = 0.6;
        g.lineWidth = 3;
        g.stroke();
        g.globalAlpha = 1;
      }
  } else if (kind === 'plates' || kind === 'armour') {
    const rows = kind === 'armour' ? 2 : 4;
    for (let i = 0; i < rows; i++) {
      const y = i / rows;
      groove([[0, y + 0.01], [1, y + 0.01]], kind === 'armour' ? 5 : 3);
      const x = (i % 2) * 0.28 + 0.3;
      groove([[x, y + 0.01], [x, y + 1 / rows]]);
      g.fillStyle = dark;
      g.globalAlpha = 0.55;
      g.fillRect((x + 0.08) * W, (y + 0.07) * H, 0.24 * W, 0.045 * H);
      g.globalAlpha = 1;
      if (kind === 'plates' && i % 2) {
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillRect(0.04 * W, (y + 0.06) * H, 0.18 * W, 0.045 * H);
        g.fillStyle = accent;
        g.globalAlpha = 0.7;
        g.fillRect(0.05 * W, (y + 0.075) * H, 0.16 * W, 0.015 * H);
        g.globalAlpha = 1;
      }
    }
  } else if (kind === 'inlay') {
    // polished: a long soft shine, and fine curves let into it
    const shine = g.createLinearGradient(0, 0, 0, H);
    shine.addColorStop(0, 'rgba(255,255,255,0)');
    shine.addColorStop(0.5, 'rgba(255,255,255,0.16)');
    shine.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = shine;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = accent;
    g.lineWidth = 2.5;
    g.globalAlpha = 0.75;
    for (const y of [0.22, 0.72])
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(0, y * H);
        g.bezierCurveTo(W * 0.3, (y + s * 0.2) * H, W * 0.7, (y - s * 0.2) * H, W, y * H);
        g.stroke();
      }
    g.globalAlpha = 1;
  } else if (kind === 'facets') {
    const n = 4;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = (i / n) * W,
          y = (j / n) * H,
          w = W / n,
          h = H / n,
          up = (i + j) % 2;
        for (const t of [0, 1]) {
          g.beginPath();
          g.moveTo(x + (up ? 0 : w), y);
          g.lineTo(x + (up ? w : 0), y + h);
          g.lineTo(x + (t === up ? 0 : w), y + (t ? h : 0));
          g.closePath();
          g.fillStyle = (i * 2 + j + t) % 3 ? 'rgba(0,0,0,0.22)' : 'rgba(150,200,255,0.1)';
          g.fill();
        }
      }
    g.strokeStyle = accent;
    g.globalAlpha = 0.35;
    g.lineWidth = 1.5;
    for (const [a, b] of [[0, 0.5], [0.5, 1], [1, 0.5], [0.5, 0]]) line([[a, 0], [b, 1]]);
    g.globalAlpha = 1;
  } else if (kind === 'padding') {
    const n = 5;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = (i + 0.5) * (W / n),
          y = (j + 0.5) * (H / n),
          r = W / n;
        const p = g.createRadialGradient(x, y - r * 0.12, 2, x, y, r * 0.7);
        p.addColorStop(0, 'rgba(255,255,255,0.12)');
        p.addColorStop(0.7, 'rgba(0,0,0,0.05)');
        p.addColorStop(1, 'rgba(0,0,0,0.42)');
        g.fillStyle = p;
        g.fillRect(x - r / 2, y - r / 2, r, r);
      }
  } else if (kind === 'scroll') {
    g.lineWidth = 5;
    for (let i = 0; i < 4; i++) {
      const y = (i + 0.5) * (H / 4);
      groove([[0, i / 4], [1, i / 4]], 4);
      for (let k = 0; k < 4; k++) {
        const x = (k + 0.5) * (W / 4);
        for (const [c, o] of [['rgba(0,0,0,0.5)', 2], [hi, 0]]) {
          g.strokeStyle = c;
          g.globalAlpha = 0.6;
          g.beginPath();
          for (let a = 0; a < 9; a += 0.3) g.lineTo(x + o + Math.cos(a + i) * (34 - a * 3.4), y + o + Math.sin(a + i) * (34 - a * 3.4));
          g.stroke();
        }
        g.globalAlpha = 1;
      }
    }
  } else if (kind === 'clean') {
    groove([[0, 0.01], [1, 0.01]], 2);
    groove([[0.01, 0], [0.01, 1]], 2);
    groove([[0, 0.66], [0.6, 0.66], [0.66, 0.72], [1, 0.72]], 2);
    g.fillStyle = accent;
    g.globalAlpha = 0.8;
    g.fillRect(0.08 * W, 0.695 * H, 0.3 * W, 5);
    g.globalAlpha = 1;
  } else if (kind === 'unsc') {
    // the UNSC's: square-cut panels, a hazard stripe along the bottom and stencilled marks
    for (const y of [0.02, 0.5]) groove([[0, y], [1, y]], 4);
    for (const x of [0.02, 0.36, 0.7]) groove([[x, 0.02], [x, 0.5]], 3);
    groove([[0.5, 0.5], [0.5, 1]], 3);
    g.save();
    g.beginPath();
    g.rect(0, 0.9 * H, W, 0.06 * H);
    g.clip();
    for (let k = -2; k < 14; k++) {
      g.fillStyle = k % 2 ? 'rgba(20,20,16,0.85)' : accent;
      g.globalAlpha = k % 2 ? 1 : 0.55;
      g.beginPath();
      g.moveTo((k / 12) * W, 0.96 * H);
      g.lineTo(((k + 1) / 12) * W, 0.96 * H);
      g.lineTo(((k + 1.6) / 12) * W, 0.9 * H);
      g.lineTo(((k + 0.6) / 12) * W, 0.9 * H);
      g.closePath();
      g.fill();
    }
    g.restore();
    g.globalAlpha = 0.5;
    g.fillStyle = dark;
    g.font = `bold ${Math.round(H * 0.045)}px sans-serif`;
    g.fillText('UNSC', 0.06 * W, 0.12 * H);
    g.fillText('M45A7', 0.74 * W, 0.62 * H);
    g.globalAlpha = 1;
  } else if (kind === 'covenant') {
    // the Covenant's: one smooth sheet of alloy, a sheen across it, and lines that flow round it like script
    // (the same at both edges, so the tiles meet without a seam)
    const sheen = g.createLinearGradient(0, 0, W, 0);
    sheen.addColorStop(0, 'rgba(255,230,255,0.02)');
    sheen.addColorStop(0.5, 'rgba(255,230,255,0.09)');
    sheen.addColorStop(1, 'rgba(255,230,255,0.02)');
    g.fillStyle = sheen;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = accent;
    g.fillStyle = accent;
    g.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const y = (i + 0.5) / 3;
      g.globalAlpha = 0.45;
      g.beginPath();
      g.moveTo(0, y * H);
      g.bezierCurveTo(W * 0.25, (y - 0.12) * H, W * 0.5, (y + 0.12) * H, W, y * H);
      g.stroke();
      // glyphs along it
      g.globalAlpha = 0.6;
      for (let k = 0; k < 5; k++) {
        const x = ((k + 0.5) / 5) * W,
          yy = y * H + Math.sin(k * 1.7 + i) * H * 0.03;
        // a hook, a crescent or a loop with a tail, hung under the line, and a dot beside it
        const f = (k + i * 2) % 3;
        g.beginPath();
        if (f === 0) {
          g.moveTo(x - 7, yy - 6);
          g.quadraticCurveTo(x + 9, yy - 4, x + 2, yy + 9);
          g.quadraticCurveTo(x - 2, yy + 13, x - 5, yy + 8);
        } else if (f === 1) g.arc(x, yy + 2, 8, Math.PI * 0.15, Math.PI * 1.1);
        else {
          g.ellipse(x, yy - 1, 5, 7, 0.5, 0, Math.PI * 2);
          g.moveTo(x + 3, yy + 5);
          g.quadraticCurveTo(x + 6, yy + 12, x + 12, yy + 10);
        }
        g.stroke();
        g.beginPath();
        g.arc(x + 11, yy - 5, 1.8, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.globalAlpha = 1;
  }
  wallDetail(g, kind, W, H, dark, hi, accent);
}

// The small parts every wall carries over its pattern, so a wide wall seen close beside the pilot has something to
// look at: inset hatches with rivets at their corners, vent grilles, stencilled label plates, a cable run in clips and
// a few small lamps. Laid out the same every time, clear of the tile's edges so it still tiles.
function wallDetail(g, kind, W, H, dark, hi, accent) {
  const px = v => v * W,
    py = v => v * H;
  const lit = kind === 'covenant' ? 0.12 : kind === 'padding' || kind === 'inlay' ? 0.5 : 1; // (soft walls take the parts more lightly; the Covenant's have none of a human ship's)
  // hatches: a dark seam, the light along its lower edge, a rivet in each corner
  for (const [x, y, w, h] of [[0.06, 0.3, 0.2, 0.16], [0.62, 0.08, 0.26, 0.12], [0.55, 0.52, 0.16, 0.22]]) {
    g.globalAlpha = 0.6 * lit;
    g.strokeStyle = dark;
    g.lineWidth = 2;
    g.strokeRect(px(x), py(y), px(w), py(h));
    g.strokeStyle = hi;
    g.globalAlpha = 0.28 * lit;
    g.lineWidth = 1;
    g.strokeRect(px(x) + 1.5, py(y) + 1.5, px(w), py(h));
    for (const [rx, ry] of [[x + 0.012, y + 0.012], [x + w - 0.012, y + 0.012], [x + 0.012, y + h - 0.012], [x + w - 0.012, y + h - 0.012]]) {
      g.globalAlpha = 0.7 * lit;
      g.fillStyle = dark;
      g.beginPath();
      g.arc(px(rx), py(ry), 2.2, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 0.35 * lit;
      g.fillStyle = hi;
      g.beginPath();
      g.arc(px(rx) - 0.6, py(ry) - 0.6, 1, 0, Math.PI * 2);
      g.fill();
    }
  }
  // vent grilles: rows of slots in a recessed frame
  for (const [x, y, w, rows] of [[0.1, 0.62, 0.22, 7], [0.7, 0.82, 0.18, 5]]) {
    g.globalAlpha = 0.45 * lit;
    g.fillStyle = 'rgba(0,0,0,0.7)';
    g.fillRect(px(x) - 3, py(y) - 3, px(w) + 6, rows * 6 + 4);
    for (let r = 0; r < rows; r++) {
      g.globalAlpha = 0.8 * lit;
      g.fillStyle = '#05070a';
      g.fillRect(px(x), py(y) + r * 6, px(w), 3);
      g.globalAlpha = 0.25 * lit;
      g.fillStyle = hi;
      g.fillRect(px(x), py(y) + r * 6 + 3, px(w), 1);
    }
  }
  // stencilled label plates: a light plate with dark marks on it
  for (const [x, y, n] of [[0.66, 0.24, 5], [0.3, 0.06, 3], [0.06, 0.88, 4]]) {
    g.globalAlpha = 0.22 * lit;
    g.fillStyle = hi;
    g.fillRect(px(x), py(y), n * 9 + 6, 10);
    g.globalAlpha = 0.55 * lit;
    g.fillStyle = dark;
    for (let k = 0; k < n; k++) g.fillRect(px(x) + 4 + k * 9, py(y) + 3, 5 + ((k * 3) % 3), 4);
  }
  // a cable run across the tile, held in clips
  const cy = py(0.5);
  g.globalAlpha = 0.75 * lit;
  g.strokeStyle = '#0b0d11';
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(0, cy);
  g.lineTo(W, cy);
  g.stroke();
  g.globalAlpha = 0.3 * lit;
  g.strokeStyle = hi;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(0, cy - 2);
  g.lineTo(W, cy - 2);
  g.stroke();
  g.fillStyle = dark;
  for (let k = 0; k < 4; k++) {
    g.globalAlpha = 0.9 * lit;
    g.fillRect(((k + 0.4) / 4) * W - 4, cy - 6, 8, 12);
  }
  // small lamps by the hatches
  g.fillStyle = accent;
  for (const [x, y] of [[0.29, 0.31], [0.29, 0.345], [0.9, 0.09], [0.73, 0.53]]) {
    g.globalAlpha = 0.85;
    g.fillRect(px(x), py(y), 5, 3);
    g.globalAlpha = 0.18;
    g.fillRect(px(x) - 3, py(y) - 3, 11, 9);
  }
  g.globalAlpha = 1;
}
