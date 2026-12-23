// What the Hero abilities of the Starfighter modes look and sound like (sfheroabilities.js decides what they do). Every
// page draws them itself, from what is written on each Hero (`sfHeroOn`), so they are the same on the host's page, on a
// joined one and for one that comes in halfway. All of it is drawn with the renderer's batches of fire, smoke and glows
// (sffx.js, already the same in WebGL and WebGPU) and sounded by sfherosound.js: no pictures, models or sounds of ours.
//
// Each kind has its own colour and its own shape, so what went off can be told at a glance:
//   Plot Armor gold rings and sparks · Rapid Fire red-hot barrels · SLAM a shock ring and a long blue-white streak ·
//   Stealth a pale ripple down the hull · Seismic Charge one thin blue ring · jamming grey-green static · flares white
//   fires · Corrupt Systems green faults over the target · Lucky Shot a bright torpedo on a double helix · Tractor Beam
//   blue strands · Concentrate Fire orange brackets closing on the target · Evasive Maneuvers blue jets off the wingtips ·
//   Boost Shield Power a blue skin of light · Cluster Missiles a fan of smoke · Buzz Droids small black shapes and
//   sparks on the hull · Particle Cloud a violet cloud
import { db } from '../gamedata.js';
import { CELL } from './sffxcells.js';
import { heroSound, heroHush, heroWarm } from './sfherosound.js';
import { SF_HERO_RULES, heroNow } from './sfheroabilities.js';

const TAU = Math.PI * 2,
  FAR = 6000, // nothing of a craft's own is drawn past this
  THIN = 0.0011; // the least a line is wide, as a share of how far off it is (about a pixel and a half)
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)),
  ease = k => 1 - (1 - clamp(k)) ** 3,
  mix = (a, b, k) => a + (b - a) * k;
// A steady number from 0 to 1 for a whole number or two.
const n1 = (i, j = 0) => {
  const v = Math.sin(i * 127.1 + j * 311.7 + 74.7) * 43758.5453;
  return v - Math.floor(v);
};

// The frame being drawn: the batches, the eye, the time.
const G = { fire: null, smoke: null, glow: null, eye: null, now: 0, f: { x: 1, y: 0, z: 0 }, r: null, world: null };
const off2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) || 1;
const off = p => Math.hypot(G.eye.x - p.x, G.eye.y - p.y, G.eye.z - p.z);
// (nothing bright right in the pilot's face: it fades out within `near` of the eye)
const clear = (p, near = 14) => clamp((off(p) - near * 0.35) / near);

// A craft as it is drawn: where it is, which way it faces, and how large it is.
function body(u) {
  const V = u.view || u,
    c = Math.cos(V.heading || 0),
    s = Math.sin(V.heading || 0),
    pi = V.pitch || 0,
    cp = Math.cos(pi),
    sp = Math.sin(pi),
    cr = Math.cos(V.roll || 0),
    sr = Math.sin(V.roll || 0);
  // (as render.js places a craft's engine effects: x ahead, y to its left, z up)
  const at = (x, y, z) => {
    const ly = y * cr + z * sr,
      rz = z * cr - y * sr,
      lx = x * cp - rz * sp;
    return { x: u.x + c * lx - s * ly, y: u.y + s * lx + c * ly, z: (u.z || 0) + x * sp + rz * cp };
  };
  return { x: u.x, y: u.y, z: u.z || 0, at, f: { x: c * cp, y: s * cp, z: sp }, r: clamp(u.visualRadius || u.hitRadius || 8, 5, 40) };
}

// The shapes everything here is made of.
function glow(p, size, c, a) {
  if (a > 0.003) G.glow.add(p.x, p.y, p.z, size, c[0], c[1], c[2], a * clear(p, size * 0.8));
}
// A dash of light centred at p along d (a unit way), `half` long each way and `w` wide. The batch lays a shape along a
// way as seen dead ahead; off to the side of a wide view that would lean it wrong, so it is given the way it runs across
// the picture from here.
function dash(p, d, half, w, c, alpha) {
  if (!(alpha > 0.004)) return;
  const x = p.x - G.eye.x,
    y = p.y - G.eye.y,
    z = p.z - G.eye.z,
    deep = x * G.f.x + y * G.f.y + z * G.f.z;
  if (deep < 0.5) return;
  const k = (d.x * G.f.x + d.y * G.f.y + d.z * G.f.z) / deep,
    ax = d.x - x * k,
    ay = d.y - y * k,
    az = d.z - z * k,
    l = Math.hypot(ax, ay, az),
    // (and never a broad bar across the picture, however close it passes)
    wide = Math.min(Math.max(w, deep * THIN), Math.max(0.12, deep * 0.012)) * 4,
    long = Math.max(half * l, wide * 0.25);
  if (l > 1e-4) G.fire.add(p.x, p.y, p.z, wide, c[0], c[1], c[2], alpha * clear(p, Math.max(14, half * 3)), CELL.spark, 0, long / wide, -1, 1, ax / l, ay / l, az / l);
}
// A line of light from a to b, `w` wide.
function line(a, b, w, c, alpha, parts = 0) {
  if (!(alpha > 0.004)) return;
  const dx = b.x - a.x,
    dy = b.y - a.y,
    dz = b.z - a.z,
    len = Math.hypot(dx, dy, dz);
  if (len < 0.01) return;
  // (pieces that fade at both ends, laid half over each other, so the whole is even)
  const n = parts || clamp(Math.ceil(len / 140), 1, 14),
    half = len / n;
  for (let i = 0; i <= n; i++) {
    const k = i / n,
      p = { x: a.x + dx * k, y: a.y + dy * k, z: a.z + dz * k };
    dash(p, { x: dx / len, y: dy / len, z: dz / len }, half, w, c, alpha);
  }
}
// (a dash on its own)
const streak = (p, d, long, w, c, alpha) => dash(p, d, long, w, c, alpha);
// A circle of radius r about p, facing along n (none: facing the eye), drawn as a line so it is as thin close to as far
// off, and shows from its edge too.
function circle(p, r, n, w, c, alpha, parts = 0, arc = null) {
  if (!(alpha > 0.004) || !(r > 0.2)) return;
  let N = n;
  if (!N) {
    const d = off(p) || 1;
    N = { x: (G.eye.x - p.x) / d, y: (G.eye.y - p.y) / d, z: (G.eye.z - p.z) / d };
  }
  const flat = Math.abs(N.z) > 0.98,
    l = flat ? 1 : Math.hypot(N.x, N.y),
    ex = flat ? 1 : -N.y / l,
    ey = flat ? 0 : N.x / l,
    fx = -N.z * ey,
    fy = N.z * ex,
    fz = N.x * ey - N.y * ex,
    // (as many pieces as it takes to look round from here)
    m = parts || clamp(Math.ceil(95 * Math.sqrt(r / Math.max(off(p), r * 0.6))), 14, 110),
    // (each half over the next, so the whole is even)
    half = (TAU * r) / m;
  for (let i = 0; i < m; i++) {
    const a = (i / m) * TAU,
      k = arc ? arc(a, i) : 1;
    if (k <= 0.01) continue;
    const ca = Math.cos(a),
      sa = Math.sin(a),
      q = { x: p.x + (ex * ca + fx * sa) * r, y: p.y + (ey * ca + fy * sa) * r, z: p.z + fz * sa * r };
    dash(q, { x: fx * ca - ex * sa, y: fy * ca - ey * sa, z: fz * ca }, half, w, c, alpha * k);
  }
}
// A crooked bolt from a to b.
function bolt(a, b, w, c, alpha, seed, kinks = 4, throwBy = 0.18) {
  const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z),
    t = len * throwBy;
  let last = a;
  for (let i = 1; i <= kinks; i++) {
    const k = i / kinks,
      e = i === kinks ? 0 : 1,
      p = { x: mix(a.x, b.x, k) + (n1(seed, i) - 0.5) * t * e, y: mix(a.y, b.y, k) + (n1(seed + 9, i) - 0.5) * t * e, z: mix(a.z, b.z, k) + (n1(seed + 17, i) - 0.5) * t * e };
    line(last, p, w, c, alpha, 1);
    last = p;
  }
}
const way = (i, j = 0) => {
  const a = n1(i, j) * TAU,
    z = n1(i, j + 50) * 2 - 1,
    w = Math.sqrt(1 - z * z);
  return { x: Math.cos(a) * w, y: Math.sin(a) * w, z };
};
const along = (p, d, k) => ({ x: p.x + d.x * k, y: p.y + d.y * k, z: p.z + d.z * k });
const puff = (p, size, c, a, i, solid = 0.92) => G.smoke.add(p.x, p.y, p.z, size, c[0], c[1], c[2], a * clear(p, size * 1.3), CELL.smoke + (i & 3), n1(i) * TAU, 1, solid);

// Sounds: the pilot's own in their ears, anyone else's from where it is.
const say = (s, name, loud = 1) => heroSound(G.world.audio, name, s.u.id === G.world.possessedEntityId ? null : s.u, loud);
// The game's own sound for an ability. The battle runs where nothing is heard, so each page plays it (sfheroabilities.js
// sfOwn). A click of the game's controls is only for the pilot who pressed the key.
function sayOwn(u, name, at = u) {
  if (!name || (/^GUI_/i.test(name) && u.id !== G.world.possessedEntityId)) return;
  G.world.audio.playAt?.(u.player, name, at.x, at.y, at, at.z || 0);
}
const seen = u => !u.dead && G.world.viewerSees(u);

// The path of each of a Hero's shots since they left it, for what they trail: { p, at: where it is or was last, end: when
// it ended, pts: [{ x, y, z, t }] }. (a shot that ended is off the battle's list, and its numbers are soon another's)
// (`any`: bolts as well as missiles)
function follow(s, secs, take, any = false) {
  s.shots ||= new Map();
  for (const p of G.world.projectiles) if (!p.dead && (any || p.missile) && !s.shots.has(p.id) && take(p)) s.shots.set(p.id, { p, at: { x: p.x, y: p.y, z: p.z }, pts: [], i: s.shots.size });
  for (const q of s.shots.values()) {
    if (q.end === undefined && G.world.projectiles.includes(q.p)) {
      const l = q.pts[q.pts.length - 1],
        { x, y, z } = q.p;
      q.at = { x, y, z };
      if (!l || Math.hypot(x - l.x, y - l.y, z - l.z) > 7) q.pts.push({ x, y, z, t: G.now });
    } else q.end ??= G.now;
    while (q.pts.length && G.now - q.pts[0].t > secs) q.pts.shift();
  }
  return s.shots.values();
}

// How each kind is shown. on(s): as it starts; draw(s, t, left, b): each frame it is on, `t` seconds in, with `left` to
// go; end(s): as it ends; tail: how long after it something of it is still drawn (draw is called with left < 0).
const LOOK = {
  INVULNERABILITY: {
    tail: 0.4,
    clear: true, // (the games' own effect flashes white: the pilot inside it has a clear ring instead)
    on: s => say(s, 'plot'),
    draw(s, t, left, b) {
      const gold = [1, 0.78, 0.3],
        k = left < 0 ? clamp(1 + left / 0.4) : left < 1 ? 0.55 + 0.45 * Math.sin(t * 38) : 1;
      if (t < 0.6) circle(b, b.r * (1 + 5 * ease(t / 0.6)), null, 0.5, gold, 1.1 * (1 - t / 0.6));
      const spin = t * 1.7;
      circle(b, b.r * 1.45, { x: Math.cos(spin), y: Math.sin(spin), z: 0.35 }, 0.22, gold, 0.75 * k);
      circle(b, b.r * 1.45, { x: -Math.sin(spin * 0.8), y: Math.cos(spin * 0.8), z: -0.35 }, 0.22, gold, 0.55 * k);
      const mine = s.u.id === G.world.possessedEntityId,
        soft = mine ? 0.3 : 1;
      if (mine) circle(b, b.r * 1.6, null, 0.8, [0.35, 0.7, 1], 0.6 * k, 0, a => 0.45 + 0.55 * Math.abs(Math.sin(a * 12 + t * 2)));
      glow(b, b.r * 3.2, gold, 0.16 * k * soft);
      // (every shot that comes to it glances off)
      for (const p of G.world.projectiles) {
        if (p.dead || p.team === s.u.player.team || s.hits.has(p.id)) continue;
        if (Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) > b.r * 1.5 + Math.hypot(p.vx, p.vy, p.vz) / 30) continue;
        s.hits.set(p.id, { x: p.x, y: p.y, z: p.z, t: G.now });
        if (G.now - (s.pinged || 0) > 0.09) {
          s.pinged = G.now;
          say(s, 'ping', 0.8);
        }
      }
      for (const [id, h] of s.hits) {
        const q = (G.now - h.t) / 0.35;
        if (q > 1) {
          if (q > 6) s.hits.delete(id);
          continue;
        }
        const d = { x: h.x - b.x, y: h.y - b.y, z: h.z - b.z },
          l = Math.hypot(d.x, d.y, d.z) || 1,
          at = { x: b.x + (d.x / l) * b.r * 1.45, y: b.y + (d.y / l) * b.r * 1.45, z: b.z + (d.z / l) * b.r * 1.45 };
        glow(at, b.r * (mine ? 0.6 : 1.3) * (1 - q), [1, 0.9, 0.6], (1 - q) * (mine ? 0.6 : 1));
        for (let i = 0; i < 5; i++) {
          const w = way(id, i),
            v = { x: d.x / l + w.x * 0.8, y: d.y / l + w.y * 0.8, z: d.z / l + w.z * 0.8 };
          streak(along(at, v, b.r * 2.2 * q), v, b.r * 0.35, 0.12, gold, 1.2 * (1 - q));
        }
      }
    }
  },

  POWER_TO_WEAPONS: {
    tail: 1.2,
    on: s => say(s, 'rapid'),
    draw(s, t, left, b) {
      const hot = clamp(t / 0.8) * (left < 0 ? clamp(1 + left / 1.2) : 1),
        guns = (s.guns ||= muzzles(s.u));
      if (t < 0.4) circle(b, b.r * (0.6 + 2.6 * ease(t / 0.4)), b.f, 0.3, [1, 0.4, 0.12], 1 - t / 0.4);
      guns.forEach((m, i) => {
        const p = b.at(m.x, m.y, m.z),
          beat = 0.75 + 0.25 * Math.sin(t * 26 + i * 2),
          big = Math.max(b.r * 0.34, off(p) * 0.0032);
        glow(p, big * 2.2, [1, 0.24, 0.05], 0.7 * hot * beat);
        glow(p, big * 0.8, [1, 0.8, 0.45], 0.9 * hot * beat);
        streak(b.at(m.x - b.r * 0.35, m.y, m.z), b.f, b.r * 0.55, 0.22, [1, 0.3, 0.06], 0.9 * hot);
        // embers and heat off the barrels
        for (let k = 0; k < 4; k++) {
          const q = (t * 1.6 + n1(i, k)) % 1,
            e = b.at(m.x - b.r * (0.4 + 5 * q), m.y + (n1(k, i) - 0.5) * b.r * 0.9 * q, m.z + (n1(k + 5, i) - 0.4) * b.r * 0.9 * q);
          streak(e, b.f, b.r * 0.22, 0.09, [1, 0.45, 0.12], hot * (1 - q));
        }
      });
    }
  },

  TURBO: {
    tail: 0.7,
    on: s => say(s, 'slam'),
    draw(s, t, left, b) {
      const k = clamp(t / 0.15) * (left < 0 ? clamp(1 + left / 0.7) : 1),
        blue = [0.45, 0.72, 1],
        tailAt = b.at(-b.r * 0.9, 0, 0);
      s.path ||= [];
      if (left > 0 && (!s.path.length || G.now - s.path[s.path.length - 1].t > 0.05)) s.path.push({ ...tailAt, f: b.f, t: G.now });
      while (s.path.length && G.now - s.path[0].t > 0.7) s.path.shift();
      // the bang it leaves with, and a shock ring each half second
      if (t < 0.18) glow(s.from, b.r * 9 * (1 - t / 0.18), [0.9, 0.96, 1], 1);
      for (let i = 0; i < 3; i++) if (t > i * 0.07 && t < 0.75) circle(along(s.from, s.way, -b.r * i * 1.6), b.r * (1 + (9 - 2 * i) * ease((t - i * 0.07) / 0.7)), s.way, 0.5, [0.7, 0.86, 1], 0.95 * (1 - t / 0.75));
      if (left > 0 && Math.floor(t / 0.45) !== s.beat) {
        s.beat = Math.floor(t / 0.45);
        (s.rings ||= []).push({ ...tailAt, f: b.f, t: G.now });
      }
      for (const q of s.rings || []) {
        const a = (G.now - q.t) / 0.6;
        if (a < 1) circle(q, b.r * (0.5 + 2.6 * ease(a)), q.f, 0.2, blue, 0.6 * (1 - a));
      }
      // the streak behind it
      for (let i = 1; i < s.path.length; i++) {
        const a = clamp(1 - (G.now - s.path[i].t) / 0.7);
        line(s.path[i - 1], s.path[i], b.r * 0.34 * (0.4 + a), blue, 0.75 * a * k, 1);
        line(s.path[i - 1], s.path[i], b.r * 0.12, [0.95, 0.98, 1], 0.9 * a * k, 1);
      }
      glow(tailAt, b.r * 2, blue, 0.55 * k);
      glow(tailAt, b.r * 0.8, [1, 1, 1], 0.8 * k);
    }
  },

  STEALTH: {
    tail: 0.6,
    hidden: true, // (it is drawn for those who cannot see the craft, too)
    on: s => say(s, 'hide'),
    end: s => say(s, 'show'),
    draw(s, t, left, b) {
      const camo = s.e.l === 'camo',
        c = camo ? [0.62, 0.5, 1] : [0.55, 0.9, 1],
        going = t < 0.7 ? t / 0.7 : left < 0 ? 1 + left / 0.6 : -1;
      // the ripple that runs along its hull as it goes, and back as it comes out
      if (going >= 0 && going <= 1) {
        for (let i = 0; i < 4; i++) {
          const x = mix(b.r * 1.1, -b.r * 1.1, clamp((left < 0 ? 1 - going : going) + i * 0.05 - 0.1));
          circle(b.at(x, 0, 0), b.r * (0.75 - Math.abs(x) / b.r / 3), b.f, 0.24, c, 0.95 * (1 - i * 0.22));
        }
        for (let i = 0; i < 10; i++) {
          const w = way(s.seed + i),
            p = along(b, w, b.r * (0.5 + 0.7 * going));
          streak(p, b.f, b.r * 0.5, 0.1, c, 0.8 * Math.sin(going * Math.PI));
        }
        glow(b, b.r * 2.6, c, 0.35 * Math.sin(going * Math.PI));
        return;
      }
      if (left < 0) return;
      const own = s.u.player?.team === G.world.viewer?.team;
      if (own) {
        // (its own side still makes it out: a faint outline)
        const x = mix(-b.r, b.r, (t * 0.5) % 1);
        circle(b.at(x, 0, 0), b.r * 0.7, b.f, 0.1, c, 0.3 * (1 - Math.abs(x) / b.r));
        circle(b, b.r * 1.1, null, 0.08, c, 0.14 + 0.06 * Math.sin(t * 3));
      } else {
        // (an enemy who watches closely sees a glint every two seconds, and a shimmer near to)
        const q = (t % 2) / 0.32,
          i = Math.floor(t / 2);
        if (q < 1) glow(b.at((n1(i, 1) - 0.5) * b.r, (n1(i, 2) - 0.5) * b.r * 1.4, (n1(i, 3) - 0.5) * b.r * 0.6), b.r * 0.9, c, 0.55 * Math.sin(q * Math.PI));
      }
    }
  },

  HARMONIC_BOMB: {
    placed: true,
    on(s) {
      say(s, 'chargeDrop');
    },
    draw(s, t, left) {
      const p = s.e,
        d = off(p),
        k = clamp(t / 0.3),
        near = clamp(1 - left / 0.45); // the light being drawn in, just before it goes
      if (left < 0) return;
      if (left < 0.42 && !s.hushed) {
        s.hushed = true;
        const e = G.eye;
        if (Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z) < 1500) heroHush(G.world.audio, 0.42);
        G.world.audio.drainMusicNear?.(p.x, p.y, p.z, SF_HERO_RULES.HARMONIC_BOMB.radius * 4);
      }
      const size = Math.max(3.2, d * 0.006) * (1 - 0.6 * near),
        beat = 0.7 + 0.3 * Math.sin(t * (18 + 40 * near));
      puff(p, size * 1.1, [0.1, 0.12, 0.17], 1, s.seed);
      glow(p, size * (5 - 3.6 * near), [0.2, 0.5, 1], 0.75 * k * beat * (1 - near * 0.5));
      glow(p, size * 1.2, [0.8, 0.93, 1], k * beat);
      circle(p, size * 1.9 * (1 - near), { x: 0, y: 0, z: 1 }, 0.14, [0.45, 0.72, 1], 0.9 * k, 14);
      // (everything near it leans in)
      if (near > 0)
        for (let i = 0; i < 26; i++) {
          const w = way(s.seed + i),
            q = (near * 1.35 + n1(i, 8) * 0.35) % 1,
            r = (1 - q) * (34 + 50 * n1(i, 9)) + 2;
          streak(along(p, w, r), w, 5 + 10 * (1 - q), 0.16, [0.4, 0.7, 1], 0.9 * q);
        }
    }
  },

  SENSOR_JAMMING: {
    tail: 0.5,
    on(s) {
      s.flare = /flare/i.test(s.def?.label || '');
      say(s, s.flare ? 'flares' : 'jam');
    },
    draw(s, t, left, b) {
      if (s.flare || /flare/i.test(s.def?.label || '')) return flares(s, t, left, b);
      const reach = clamp(s.def?.node.num('Effective_Radius', 0) || 0, 70, 320),
        k = (left < 0 ? clamp(1 + left / 0.5) : 1) * clamp(t / 0.2),
        c = [0.55, 0.95, 0.75];
      // static that jumps about close round the hull, and rings of it going out to where it reaches
      const wide = Math.min(reach, b.r * 2.6);
      const slot = Math.floor(G.now * 16);
      for (let i = 0; i < 34; i++) {
        if (n1(slot + i, 4) < 0.35) continue;
        const w = way(slot * 3 + i, 7),
          p = along(b, w, wide * (0.8 + 0.2 * n1(i, slot))),
          v = way(slot + i * 5, 9),
          l = wide * (0.3 + 0.4 * n1(i, 2));
        bolt(p, along(p, v, l), 0.22, c, 0.95 * k, slot + i, 3, 0.5);
      }
      for (let i = 0; i < 3; i++) {
        const q = (t * 0.75 + i / 3) % 1,
          a = 0.8 * k * (1 - q) * clamp(q * 8);
        circle(b, reach * q, i === 1 ? null : { x: i ? 0.5 : 0, y: 0, z: i ? 0.86 : 1 }, 0.4, c, a, 0, (ang, j) => (n1(slot + j, i) > 0.3 ? 1 : 0.15));
      }
      glow(b, b.r * 3.4, c, 0.24 * k);
    }
  },

  CORRUPT_SYSTEMS: {
    tail: 0.3,
    on: s => say(s, 'corrupt'),
    draw(s, t, left, b) {
      const v = s.e.to?.[0];
      if (!v || v.dead) return;
      const q = body(v),
        c = [0.25, 1, 0.35],
        k = left < 0 ? clamp(1 + left / 0.3) : 1,
        slot = Math.floor(G.now * 13);
      if (t < 0.9) {
        // what does it: green code run down a line from the one to the other
        const far = off2(b, q),
          kinks = clamp(Math.round(far / 22), 6, 26);
        for (let i = 0; i < 3; i++) bolt(b, q, 0.3, c, (1 - t / 0.9) * 0.9, slot * 5 + i, kinks, 12 / far);
        for (let i = 0; i < 12; i++) {
          const h = clamp(t * 1.6 - i * 0.05);
          if (h > 0 && h < 1) glow({ x: mix(b.x, q.x, h), y: mix(b.y, q.y, h), z: mix(b.z, q.z, h) }, 5, c, 0.9);
        }
      }
      // faults over its hull: square jumps of light, and a glow that stutters
      for (let i = 0; i < 9; i++) {
        if (n1(slot + i, 1) < 0.35) continue;
        const x = (n1(slot, i) - 0.5) * 2 * q.r,
          y = (n1(slot + 3, i) - 0.5) * 1.7 * q.r,
          z = (n1(slot + 6, i) - 0.5) * 0.9 * q.r,
          l = q.r * (0.25 + 0.5 * n1(i, slot)),
          p1 = q.at(x, y, z),
          p2 = q.at(x + l, y, z),
          p3 = q.at(x + l, y + (n1(i, slot + 1) - 0.5) * l * 2, z);
        line(p1, p2, 0.16, c, 0.95 * k, 1);
        line(p2, p3, 0.16, c, 0.95 * k, 1);
      }
      if (n1(slot, 77) > 0.3) glow(q, q.r * 2.8, c, 0.2 * k);
      const ring = (t * 1.4) % 1;
      circle(q.at(mix(q.r, -q.r, ring), 0, 0), q.r * 0.85, q.f, 0.14, c, 0.6 * k * Math.sin(ring * Math.PI), 0, (a, j) => (n1(slot + j, 5) > 0.4 ? 1 : 0));
    }
  },

  LUCKY_SHOT: {
    tail: 6,
    on: s => say(s, 'luckyCalm'),
    draw(s, t, left, b) {
      const wait = SF_HERO_RULES.LUCKY_SHOT.wait,
        nose = b.at(b.r * 1.15, 0, 0),
        white = [0.85, 0.95, 1];
      if (left > 0) {
        // a moment of aim: the tube under its nose lights up, and a ring settles on the target
        const k = t / wait;
        const v = s.e.to?.[0];
        if (v && !v.dead) circle(body(v), body(v).r * mix(4, 1.3, ease(k)), null, 0.22, white, 0.9 * k);
        glow(nose, b.r * (0.4 + 1.6 * k), [0.55, 0.8, 1], 0.7 * k);
        glow(nose, b.r * 0.9 * k, [1, 1, 1], k);
        return;
      }
      if (!s.fired) {
        s.fired = true;
        say(s, 'luckyFire');
      }
      if (left > -0.3) circle(nose, b.r * (0.5 + 4 * ease(-left / 0.3)), b.f, 0.35, white, 1 + left / 0.3);
      for (const q of follow(s, 1.5, p => p.from === s.u && s.shots.size < 1 && (p.age || 0) < 0.6 && G.now > s.e.at + wait - 0.05)) {
        // (two threads wound round its way)
        const P = q.pts;
        for (let i = 1; i < P.length; i++) {
          const a = P[i - 1],
            e = P[i],
            d = Math.hypot(e.x - a.x, e.y - a.y, e.z - a.z) || 1,
            f = { x: (e.x - a.x) / d, y: (e.y - a.y) / d, z: (e.z - a.z) / d },
            h = Math.hypot(f.x, f.y) || 1,
            sx = -f.y / h,
            sy = f.x / h,
            ux = -f.z * sy,
            uy = f.z * sx,
            uz = h,
            old = clamp((G.now - e.t) / 1.5),
            R = 1.6 + 5 * old;
          for (let j = 0; j < 2; j++) {
            const w = m => {
                const g = m * 0.62 + j * Math.PI;
                return [Math.cos(g) * R, Math.sin(g) * R];
              },
              [c1, s1] = w(P[i - 1].n ??= (s.turns = (s.turns || 0) + 1)),
              [c2, s2] = w(e.n ??= (s.turns = (s.turns || 0) + 1));
            line({ x: a.x + sx * c1 + ux * s1, y: a.y + sy * c1 + uy * s1, z: a.z + uz * s1 }, { x: e.x + sx * c2 + ux * s2, y: e.y + sy * c2 + uy * s2, z: e.z + uz * s2 }, 0.22, j ? [0.5, 0.75, 1] : [1, 0.86, 0.55], 1.1 * (1 - old) ** 1.3, 1);
          }
        }
        if (q.end === undefined) {
          glow(q.at, Math.max(9, off(q.at) * 0.012), [0.5, 0.75, 1], 0.9);
          glow(q.at, Math.max(3.5, off(q.at) * 0.005), [1, 1, 1], 1);
        } else if (P.length || G.now - q.end < 0.6) {
          const h = (G.now - q.end) / 0.6;
          if (h < 1) {
            circle(q.at, 6 + 46 * ease(h), null, 0.5, white, 1 - h);
            circle(q.at, 4 + 34 * ease(h), b.f, 0.4, [1, 0.86, 0.55], 1 - h);
            glow(q.at, 42 * (1 - h), white, 1 - h);
          }
        }
      }
    }
  },

  SF_TRACTOR: {
    tail: 0.35,
    on(s) {
      s.hush = say(s, 'tractor');
    },
    end: s => s.hush?.(),
    draw(s, t, left, b) {
      const v = s.e.to?.[0];
      if (!v || v.dead) return;
      const q = body(v),
        c = [0.4, 0.75, 1],
        k = clamp(t / 0.25) * (left < 0 ? clamp(1 + left / 0.35) : 1),
        D = Math.hypot(q.x - b.x, q.y - b.y, q.z - b.z) || 1,
        f = { x: (q.x - b.x) / D, y: (q.y - b.y) / D, z: (q.z - b.z) / D };
      // four strands that wind from the one to the other, and rings drawn back along them
      const steps = clamp(Math.ceil(D / 45), 5, 22);
      for (let j = 0; j < 4; j++) {
        let last = null;
        for (let i = 0; i <= steps; i++) {
          const h = i / steps,
            w = way0(f, h * 5 + j * (TAU / 4) - t * 5, mix(b.r * 0.2, q.r * 0.95, h)),
            p = { x: b.x + f.x * D * h + w.x, y: b.y + f.y * D * h + w.y, z: b.z + f.z * D * h + w.z };
          if (last) line(last, p, Math.max(0.3, D * 0.0016), c, 0.75 * k, 1);
          last = p;
        }
      }
      for (let i = 0; i < 5; i++) {
        const h = 1 - ((t * 1.3 + i / 5) % 1);
        circle(along(b, f, D * h), mix(b.r * 0.3, q.r * 1.1, h), f, 0.2, [0.75, 0.92, 1], 0.7 * k * clamp(h * 5));
      }
      glow(q, q.r * 3, c, 0.3 * k);
      // (whose it is: the Hero's own nose burns the same colour)
      glow(b.at(b.r * 0.8, 0, 0), b.r * 1.7, c, 0.45 * k);
    }
  },

  SF_FOCUS: {
    tail: 2.6,
    on: s => say(s, 'mark'),
    draw(s, t, left, b) {
      const v = s.e.to?.[0],
        c = [1, 0.55, 0.12];
      if (left > 0 && v && !v.dead) {
        // brackets close on the target, and light gathers at every nose that will fire
        const q = body(v),
          k = ease(t / 0.8),
          r = mix(6, 1.35, k) * q.r;
        circle(q, r, null, 0.3, c, 0.95, 0, a => (Math.abs(Math.sin(a * 2 + 0.785)) > 0.55 ? 1 : 0));
        circle(q, r * 1.25, null, 0.16, c, 0.5 * k);
        glow(q, q.r * 2.2, c, 0.25 * k);
        for (const m of [s.u, ...s.e.to.slice(1)]) {
          if (m.dead) continue;
          const w = body(m);
          glow(w.at(w.r, 0, 0), w.r * (0.4 + 1.8 * k), c, 0.85 * k);
        }
      } else if (left <= 0) {
        if (!s.fired) {
          s.fired = true;
          say(s, 'focus');
        }
        const h = Math.min(1, -left / 0.6),
          all = [s.u, ...s.e.to.slice(1)];
        // each one's shot: a burning lance that runs in on the target with the others, and bursts there
        s.fires ||= new Set();
        const first = p => all.includes(p.from) && !s.fires.has(p.from) && !p.missile && (p.age || 0) < 0.15 && left > -0.6 && s.fires.add(p.from);
        for (const q of follow(s, 0.45, first, true)) {
          for (let i = 1; i < q.pts.length; i++) {
            const a = clamp(1 - (G.now - q.pts[i].t) / 0.45);
            line(q.pts[i - 1], q.pts[i], 0.35 + 0.9 * a, c, 1.1 * a, 1);
            line(q.pts[i - 1], q.pts[i], 0.3 * a, [1, 0.92, 0.7], 1.2 * a, 1);
          }
          if (q.end === undefined) {
            glow(q.at, Math.max(5, off(q.at) * 0.008), c, 0.95);
            glow(q.at, Math.max(2, off(q.at) * 0.003), [1, 0.95, 0.8], 1);
          } else {
            const x = (G.now - q.end) / 0.5;
            if (x < 1 && v && Math.hypot(q.at.x - v.x, q.at.y - v.y, q.at.z - (v.z || 0)) < (v.hitRadius || 10) * 2 + 40) {
              circle(q.at, 3 + 20 * ease(x), null, 0.3, c, 1 - x);
              glow(q.at, 16 * (1 - x), [1, 0.75, 0.4], 1 - x);
            }
          }
        }
        if (h < 1) for (const m of all) {
          if (m.dead) continue;
          const w = body(m),
            nose = w.at(w.r * 1.2, 0, 0);
          glow(nose, w.r * 3.4 * (1 - h), [1, 0.75, 0.4], (1 - h) ** 2);
          circle(nose, w.r * (0.4 + 2.2 * ease(h)), w.f, 0.24, c, 0.9 * (1 - h));
        }
      }
    }
  },

  SF_EVADE: {
    tail: 1.2,
    on: s => say(s, 'evade'),
    draw(s, t, left, b) {
      // the small thrusters at its wingtips burning flat out: blue jets that bend with each turn
      const c = [0.45, 0.78, 1],
        tips = (s.tips ||= wingtips(s.u, b.r));
      s.trail ||= [];
      if (left > 0) {
        const l = s.trail[s.trail.length - 1];
        if (!l || G.now - l.t > 0.03) s.trail.push({ p: tips.map(m => b.at(m.x, m.y, m.z)), t: G.now });
      }
      while (s.trail.length && G.now - s.trail[0].t > 1.2) s.trail.shift();
      for (let i = 1; i < s.trail.length; i++) {
        const a = clamp(1 - (G.now - s.trail[i].t) / 1.2);
        for (let j = 0; j < tips.length; j++) {
          line(s.trail[i - 1].p[j], s.trail[i].p[j], 0.16 + 0.5 * (1 - a), c, 0.85 * a ** 1.4, 1);
        }
      }
      if (left > 0) for (const m of tips) glow(b.at(m.x, m.y, m.z), b.r * 0.8, c, 0.75);
      if (t < 0.5) {
        circle(b, b.r * (0.8 + 3.4 * ease(t / 0.5)), b.f, 0.35, c, 0.9 * (1 - t / 0.5));
        glow(b, b.r * 4 * (1 - t / 0.5), c, 0.6);
      }
    }
  },

  SF_SHIELD: {
    tail: 0.4,
    on: s => say(s, 'shield'),
    draw(s, t, left, b) {
      const c = s.e.l === 'overshield' ? [0.55, 1, 0.3] : [0.35, 0.65, 1],
        k = (left < 0 ? clamp(1 + left / 0.4) : left < 1 ? 0.6 + 0.4 * Math.sin(t * 30) : 1) * clamp(t / 0.35);
      if (t < 0.6) {
        // it comes up from the nose back, with a pulse out from the hull
        const q = ease(t / 0.6),
          a = 1 - t / 0.6;
        circle(b, b.r * (1 + 4.5 * q), null, 0.4, c, a);
        for (let i = 0; i < 3; i++) circle(b.at(mix(b.r * 1.3, -b.r * 1.3, clamp(q + i * 0.08)), 0, 0), b.r * 1.15, b.f, 0.3, [0.85, 0.95, 1], 0.9 * a);
        glow(b, b.r * 5 * a, c, 0.7);
      }
      // a skin of light about it: bands that run along it, and its rim
      for (let i = 0; i < 4; i++) {
        const x = (((t * 0.7 + i / 4) % 1) * 2 - 1) * (i % 2 ? -1 : 1);
        circle(b.at(x * b.r * 1.2, 0, 0), b.r * 1.25 * Math.sqrt(1 - x * x * 0.85), b.f, 0.3, c, 0.6 * k * (1 - Math.abs(x) * 0.6));
      }
      circle(b, b.r * 1.36, null, 0.9, c, 0.55 * k);
      circle(b, b.r * 1.4, null, 0.2, [0.85, 0.95, 1], 0.95 * k);
      glow(b, b.r * 3.4, c, 0.38 * k);
    }
  },

  SF_CLUSTER: {
    tail: 6,
    on: s => say(s, 'cluster'),
    draw(s, t, left, b) {
      const c = [1, 0.35, 0.2];
      if (t < 0.9)
        for (const o of s.e.to || []) {
          if (o.dead) continue;
          const q = body(o);
          circle(q, q.r * mix(4.5, 1.4, ease(t / 0.45)), null, 0.24, c, 0.95 * (1 - clamp((t - 0.5) / 0.4)), 0, a => (Math.abs(Math.cos(a * 1.5)) > 0.5 ? 1 : 0));
        }
      if (left > 0) glow(b.at(0, 0, -b.r * 0.2), b.r * (s.u.id === G.world.possessedEntityId ? 1 : 3), [1, 0.7, 0.4], 0.5 + 0.4 * Math.sin(t * 70));
      for (const q of follow(s, 1.7, p => p.from === s.u && (p.age || 0) < 0.4 && G.now < s.e.till + 0.5 && s.shots.size < SF_HERO_RULES.SF_CLUSTER.count)) {
        const P = q.pts;
        for (let i = 1; i < P.length; i++) {
          const a = clamp(1 - (G.now - P[i].t) / 1.7);
          if (i % 2) puff(P[i], 1.2 + 3.6 * (1 - a), [0.62, 0.6, 0.58], 0.55 * a, i + q.i * 5, 0.9);
          if (a > 0.7) line(P[i - 1], P[i], 0.3, [1, 0.6, 0.25], (a - 0.7) * 3, 1);
        }
        if (q.end === undefined) glow(q.at, Math.max(2.2, off(q.at) * 0.007), [1, 0.6, 0.25], 0.8 * clamp(off(q.at) / 200));
      }
    }
  },

  SF_BUZZ: {
    tail: 0.5,
    on(s) {
      if (s.e.on) s.hush = say(s, 'buzz');
    },
    end: s => s.hush?.(),
    draw(s, t, left, b) {
      const v = s.e.to?.[0];
      if (!s.e.on) {
        // the missile that brings them: a grey trail, and a green eye at its head
        for (const q of follow(s, 1.4, p => p.from === s.u && (p.age || 0) < 0.4 && s.shots.size < 1 && G.now < s.e.at + 0.5)) {
          q.pts.forEach((p, i) => {
            const a = clamp(1 - (G.now - p.t) / 1.4);
            puff(p, 1.3 + 3.4 * (1 - a), [0.5, 0.52, 0.5], 0.5 * a, i, 0.9);
          });
          if (q.end === undefined) glow(q.at, Math.max(2.4, off(q.at) * 0.007), [0.5, 1, 0.45], 0.85);
        }
        return;
      }
      if (!v || v.dead) return;
      const q = body(v);
      // (thrown off: they tumble away)
      const gone = left < 0 ? -left / 0.5 : 0;
      if (t < 0.4) circle(q, q.r * (0.5 + 2.5 * ease(t / 0.4)), null, 0.25, [0.6, 0.9, 0.6], 1 - t / 0.4);
      for (let i = 0; i < 5; i++) {
        // each crawls over the hull, stops, and cuts: a black ball with a red eye, and sparks from its saw
        const go = t * 0.55 + n1(i, 1) * 9,
          x = Math.sin(go * 1.1 + i) * 0.62,
          a = n1(i, 2) * TAU + Math.sin(go * 0.8 + i * 2) * 0.9,
          side = q.r * (0.17 + 0.1 * n1(i, 4) + gone * 2.5),
          p = q.at(q.r * (x - gone * 3), Math.cos(a) * side, Math.sin(a) * side * 0.6),
          cut = Math.sin(go * 3 + i) > -0.35;
        G.smoke.add(p.x, p.y, p.z, Math.max(0.9, q.r * 0.115), 0.05, 0.05, 0.06, 1 - gone, CELL.smoke + (i & 3), i, 1, 1);
        glow(p, Math.max(0.6, q.r * 0.08), [1, 0.12, 0.08], 0.9 * (1 - gone));
        if (cut && !gone) {
          const slot = Math.floor(G.now * 24) + i * 5;
          glow(p, q.r * 0.26 * (0.5 + 0.7 * n1(slot)), [1, 0.62, 0.25], 0.8);
          for (let j = 0; j < 5; j++) {
            const w = way(slot, j);
            streak(along(p, w, q.r * 0.3 * n1(slot, j + 9)), w, q.r * 0.2, 0.08, [1, 0.7, 0.3], 1.2);
          }
        }
      }
    }
  },

  SF_CLOUD: {
    placed: true,
    tail: 0.5,
    on: s => say(s, 'cloud'),
    draw(s, t, left, b) {
      const R = SF_HERO_RULES.SF_CLOUD;
      if (t < R.dur && !s.u.dead && seen(s.u)) glow(b.at(-b.r, 0, 0), b.r * 1.8, [0.7, 0.3, 1], 0.7);
      (s.e.at2 || []).forEach((q, i) => {
        const age = t - i * R.every,
          k = clamp(age / 0.6) * clamp((R.hang - age) / 1.6);
        if (k <= 0) return;
        // (each puff and spark along the way to the next, so that it is one cloud)
        const nx = s.e.at2[i + 1] || q,
          on = h => ({ x: mix(q[0], nx[0], h), y: mix(q[1], nx[1], h), z: mix(q[2], nx[2], h) }),
          p = on(0),
          // (thin round whoever is in it: they see out)
          thin = q => clamp((off(q) - R.size * 0.7) / (R.size * 1.8), 0.05, 1);
        for (let j = 0; j < 6; j++) {
          const w = way(i * 11 + j, 6),
            m = along(on(j / 6), w, R.size * 0.55 * ease(age / 1.4) * (0.6 + 0.4 * Math.sin(age * 0.5 + j)));
          G.smoke.add(m.x, m.y, m.z, R.size * (0.4 + 0.35 * ease(age / 1.2)), 0.36, 0.16, 0.5, 0.42 * k * thin(m), CELL.smoke + (j & 3), n1(i, j) * TAU + age * 0.12 * (j % 2 ? 1 : -1), 1, 0.7);
        }
        // the grains that do the harm, sparking all through it
        const slot = Math.floor(G.now * 11);
        for (let j = 0; j < 9; j++) {
          if (n1(slot + j, i) < 0.4) continue;
          const w = way(slot * 3 + j, i),
            m = along(on(n1(j + 3, slot)), w, R.size * 0.95 * n1(j, slot + i));
          glow(m, 3.4, [0.85, 0.5, 1], 0.9 * k * thin(m));
          if (j < 3) bolt(m, along(m, way(j, slot), 16), 0.14, [0.8, 0.45, 1], 0.7 * k, slot + j, 3, 0.4);
        }
        for (const h of [0, 0.5]) glow(on(h), R.size * 1.5, [0.5, 0.2, 0.9], 0.13 * k * thin(on(h)));
      });
    }
  }
};

// A way across `f`, turned `a` round it, `r` long.
function way0(f, a, r) {
  const h = Math.hypot(f.x, f.y) || 1,
    sx = -f.y / h,
    sy = f.x / h;
  return { x: (sx * Math.cos(a) - f.z * sy * Math.sin(a)) * r, y: (sy * Math.cos(a) + f.z * sx * Math.sin(a)) * r, z: h * Math.sin(a) * r };
}
// Where a craft's guns end, and its wingtips, on its own model (or about where they would be).
function muzzles(u) {
  const own = u.weapon?.muzzles?.length ? u.weapon.muzzles : (u.hardpoints || []).filter(h => h.isWeapon && h.fireLocal?.length && !/TORP|MISSILE/i.test(h.proj?.name || '')).flatMap(h => h.fireLocal);
  const r = clamp(u.visualRadius || 8, 5, 40);
  return own.length ? own.slice(0, 4) : [-1, 1].map(s => ({ x: r * 0.7, y: s * r * 0.4, z: 0 }));
}
function wingtips(u, r) {
  const m = muzzles(u),
    wide = Math.max(r * 0.55, ...m.map(p => Math.abs(p.y)));
  return [-1, 1].map(s => ({ x: -r * 0.15, y: s * Math.min(wide * 1.1, r), z: 0 }));
}

// Flares: three spreads of burning lures thrown out behind, each falling away on a trail of smoke.
function flares(s, t, left, b) {
  s.lures ||= [];
  const spread = Math.floor(t / 4);
  if (left > 0 && t % 4 < 0.75 && s.lures.filter(l => l.s === spread).length < Math.min(8, Math.floor((t % 4) / 0.09) + 1)) {
    const i = s.lures.length,
      side = i % 2 ? 1 : -1,
      from = b.at(-b.r * 0.5, side * b.r * 0.3, 0),
      to = b.at(-b.r * (3 + n1(i) * 2), side * b.r * (2.5 + 2.5 * n1(i, 1)), b.r * (n1(i, 2) * 3 - 1.8)),
      d = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1,
      v = 55 + 30 * n1(i, 3);
    if (i && i % 8 === 0) say(s, 'flares', 0.8);
    s.lures.push({ s: spread, i, t: G.now, ...from, vx: ((to.x - from.x) / d) * v + b.f.x * (s.u.speed || 0) * 0.45, vy: ((to.y - from.y) / d) * v + b.f.y * (s.u.speed || 0) * 0.45, vz: ((to.z - from.z) / d) * v });
  }
  for (const l of s.lures) {
    const age = G.now - l.t;
    if (age > 3) continue;
    const at = q => {
      const m = (1 - Math.exp(-q * 1.1)) / 1.1;
      return { x: l.x + l.vx * m, y: l.y + l.vy * m, z: l.z + l.vz * m - 5 * q * q };
    };
    const k = clamp((3 - age) / 0.8),
      p = at(age),
      w = 0.75 + 0.25 * Math.sin(G.now * 50 + l.i * 3);
    glow(p, Math.max(9, off(p) * 0.011) * w, [1, 0.62, 0.28], 0.85 * k);
    glow(p, Math.max(3.4, off(p) * 0.0045), [1, 0.97, 0.88], k * w);
    for (let i = 1; i < 8; i++) {
      const q = age - i * 0.13;
      if (q > 0) puff(at(q), 1.6 + i * 0.75, [0.6, 0.58, 0.56], 0.45 * k * (1 - i / 8), l.i + i, 0.9);
    }
  }
}

// A Seismic Charge's blast: a crack of light, then one thin ring going flat out over the battle at the pace its damage does,
// throwing up stone and sparks from every rock it goes through; and the light that hangs in the middle after it.
function seismic(q) {
  const t = G.now - q.at,
    spread = q.radius / q.wave,
    c = [0.3, 0.62, 1];
  if (!q.told) {
    q.told = true;
    const a = G.world.audio,
      p = q.proj ? db.type(q.proj) : null;
    if (t < 1) {
      heroSound(a, 'chargeCrack', q);
      a.play?.(p?.str('Projectile_SFXEvent_Detonate') || '', q.x, q.y, undefined, q.z);
      const d = off(q);
      if (d < 1200) G.r.chase?.addShake?.(0.7 * (1 - d / 1200));
    }
    // (the rocks in its way, once)
    q.rocks = (G.world.sfScenery || []).concat(G.world.units.filter(u => u.type?.bool('Is_Asteroid_Field') || (u.player?.id < 0 && u.hitRadius > 0))).filter(o => o.x !== undefined && Math.hypot(o.x - q.x, o.y - q.y) < q.radius * 1.15 + (o.hitRadius || 0) && Math.abs((o.z || 0) - q.z) < (o.hitRadius || 20) * 1.3).slice(0, 24);
  }
  const p = { x: q.x, y: q.y, z: q.z || 0 },
    up = { x: 0, y: 0, z: 1 };
  if (t < 0.16) {
    // (over in an instant: never a white screen)
    const k = 1 - t / 0.16;
    glow(p, 90 * k, [0.75, 0.9, 1], 0.85 * k);
    for (let i = 0; i < 12; i++) {
      const a = n1(i, 1) * TAU,
        d = { x: Math.cos(a), y: Math.sin(a), z: (n1(i, 2) - 0.5) * 0.15 };
      streak(along(p, d, 50 * (1 - k) + 20), d, 40, 0.5, c, k);
    }
  }
  const k = t / spread,
    r = q.radius * k,
    fade = k < 1 ? 1 : clamp(1 - (k - 1) / 0.35);
  if (fade > 0) {
    const out = Math.min(r, q.radius * 1.25),
      n = clamp(Math.round(out * 0.45), 24, 150);
    circle(p, out, up, 0.9, [0.72, 0.9, 1], 1.25 * fade, n);
    circle(p, out - 1.5, up, 3.4, c, 0.8 * fade, n);
    circle(p, out * 0.985 - 5, up, 7, [0.12, 0.3, 0.9], 0.3 * fade, n);
    // (what the ring leaves inside it: a faint sheet, brightest at the rim)
    for (let i = 1; i <= 4; i++) circle(p, out * (1 - i * 0.055) - 6, up, 6, [0.1, 0.26, 0.75], 0.13 * fade * (1 - i / 5), n >> 1);
  }
  for (const o of q.rocks) {
    const d = Math.hypot(o.x - q.x, o.y - q.y),
      e = t - Math.max(0, d - (o.hitRadius || 0) * 0.6) / q.wave;
    if (e < 0 || e > 1.6) continue;
    const R = clamp(o.hitRadius || 14, 6, 60),
      out = { x: (o.x - q.x) / (d || 1), y: (o.y - q.y) / (d || 1), z: 0 },
      side = { x: -out.y, y: out.x, z: 0 },
      m = 1 - e / 1.6;
    // the line the ring cuts through it, then stone thrown off along it
    line({ x: o.x + side.x * R, y: o.y + side.y * R, z: p.z }, { x: o.x - side.x * R, y: o.y - side.y * R, z: p.z }, 0.6, [0.7, 0.9, 1], 1.2 * clamp(1 - e / 0.5), 3);
    for (let i = 0; i < 14; i++) {
      const a = (n1(i, o.x) - 0.5) * 2,
        v = R * (0.7 + 1.6 * n1(i, 5)),
        h = (n1(i, 6) - 0.5) * 2,
        z = { x: o.x + side.x * a * R * 0.9 + out.x * v * ease(e / 1.4), y: o.y + side.y * a * R * 0.9 + out.y * v * ease(e / 1.4), z: p.z + h * R * 0.9 * ease(e / 1.2) };
      if (i % 2) G.smoke.add(z.x, z.y, z.z, R * 0.07 * (0.6 + n1(i, 7)), 0.34, 0.3, 0.26, m, CELL.shard, e * (3 + 6 * n1(i, 8)) + i, 1, 1);
      else puff(z, R * (0.18 + 0.4 * ease(e)), [0.42, 0.38, 0.34], 0.4 * m, i, 0.9);
    }
  }
  if (t < 1.6) {
    const m = 1 - t / 1.6;
    glow(p, 26 + 24 * t, c, 0.4 * m);
    for (let i = 0; i < 8; i++) streak(along(p, way(i + 40), 10 + 40 * ease(t)), way(i + 40), 7 * m, 0.14, c, 0.7 * m);
  }
  return t < spread * 1.35 + 1.7;
}

// Every Hero ability on show, each frame (render.js, before the glows are sent).
export function drawHeroFx(r, world, eye) {
  if (!world?.starfighterMode || !r.sfFx) return;
  const shows = (world.heroShows ||= new Map());
  heroWarm(world.audio);
  G.r = r;
  G.world = world;
  G.eye = eye;
  // (which way the camera looks)
  const m = r.camera.matrixWorld.elements;
  G.f = { x: -m[8], y: -m[9], z: -m[10] };
  G.now = heroNow(world);
  G.fire = r.sfFx.fire;
  G.smoke = r.sfFx.smoke;
  G.glow = r.sprites;
  for (const u of world.units) {
    const list = u.sfHeroOn;
    if (!list?.length || u.dead) continue;
    for (const e of list) {
      const id = `${u.id}|${e.k}|${e.at.toFixed(2)}`,
        had = shows.get(id);
      if (had) had.e = e;
      else if (LOOK[e.k]) {
        const s = { id, u, e, def: u.abilities?.find(st => st.def.kind === e.k)?.def, seed: u.id * 7 + Math.floor(e.at * 10), hits: new Map(), from: { x: u.x, y: u.y, z: u.z || 0 }, way: body(u).f };
        shows.set(id, s);
        // (one that began a while ago is only drawn: this page has just come in)
        if (G.now - e.at < 1) {
          const own = s.def?.sfOwn;
          LOOK[e.k].on?.(s);
          if (own) {
            sayOwn(u, own.on);
            if (own.target) sayOwn(u, own.target, e.to?.[0] || u);
          }
          if (own?.particle && seen(u) && !(LOOK[e.k].clear && u.id === world.possessedEntityId)) r.abilityFx?.(u, u.abilities.findIndex(st => st.def.kind === e.k), own.particle, own.bones);
        }
      }
    }
  }
  for (const [id, s] of shows) {
    const L = LOOK[s.e.k],
      over = !L.placed && (s.u.dead || !s.u.sfHeroOn?.some(e => e.k === s.e.k && e.at === s.e.at)) && G.now < s.e.till;
    if (over) s.e = { ...s.e, till: G.now };
    const left = s.e.till - G.now;
    if (left <= 0 && !s.ended) {
      s.ended = true;
      L.end?.(s);
      const own = s.def?.sfOwn;
      if (own && !s.u.dead) sayOwn(s.u, own.off);
    }
    if (left < -(L.tail || 0)) {
      shows.delete(id);
      continue;
    }
    const b = body(s.u);
    if (!L.placed && off(b) > FAR) continue;
    if (!L.placed && !L.hidden && left > 0 && !seen(s.u)) continue;
    L.draw(s, G.now - s.e.at, left, b);
  }
  if (world.seismicBlasts?.length) world.seismicBlasts = world.seismicBlasts.filter(seismic);
}
