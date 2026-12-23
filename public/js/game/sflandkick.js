// What craft, shots and blasts throw up off the ground of a land map (sfland.js): dust, snow, grit, bits of leaf or
// spray, by what the ground is there and in its own colour. Every craft flying low and fast leaves it behind and to both
// sides, never in front. Drawing only (sffx.js's smoke, so both renderers show it): the battle knows nothing of it.
import { loadTextureCanvas } from '../dds.js';
import { SRC_CELL } from './sfland.js';
import { CELL } from './sffxcells.js';

const PUFFS = 1500; // the most at once
// A craft kicks it up from `high` down, all of it at `low`, from `slow` on and all of it at `fast` (units, units a
// second); every `gap` units of its way when near, less often further off, and none past `far` from the view.
const KICK = { high: 62, low: 22, slow: 55, fast: 190, gap: 5.5, far: 3200 };
// Each kind of ground: how long a puff hangs (s), how large it grows, how thick, how high it is thrown, how fast it
// spreads aside, how far toward the light's own colour it pales in the air, and how many bits come with it.
const KINDS = {
  snow: { life: 3.4, grow: 19, thick: 1.05, up: 16, out: 18, pale: 0.9, bits: 0 },
  dust: { life: 2.8, grow: 20, thick: 1.15, up: 13, out: 17, pale: 0.46, bits: 0 },
  grit: { life: 1.5, grow: 12, thick: 0.7, up: 10, out: 14, pale: 0.3, bits: 0.35 },
  grass: { life: 1.8, grow: 14, thick: 0.85, up: 12, out: 15, pale: 0.45, bits: 1 },
  // (lava: dark smoke and embers)
  lava: { life: 1.6, grow: 12, thick: 0.5, up: 13, out: 12, pale: 0, bits: 0.7 },
  water: { life: 1.3, grow: 14, thick: 1.3, up: 30, out: 22, pale: 0, bits: 0.6 }
};
// Which kind a ground texture is, by its name, then its bump map's; one that says nothing goes by its colour.
const NAMES = [
  [/snow|ice/i, 'snow'],
  [/moss|grass|leaf|forest|jungle|grn(?!d)/i, 'grass'],
  [/sand|dirt|dust|desert|salt|mud|ash|dune|geo/i, 'dust'],
  [/rock|rck|cliff|mnt|stone|concrete|metal|road|pave|floor|tower|riverbed|lava/i, 'grit'],
  [/grnd|ground/i, 'grass']
];
const kindOf = L => {
  for (const name of [L.texture, L.bump]) for (const [is, kind] of NAMES) if (is.test(name || '')) return kind;
  return null;
};
const FOAM = [0.86, 0.92, 0.95],
  EMBER = [2, 0.7, 0.15];

// The mean colour of a ground texture (0 to 1 each), or null.
async function meanColour(name) {
  const cv = await loadTextureCanvas(name).catch(() => null);
  if (!cv) return null;
  const small = document.createElement('canvas');
  small.width = small.height = 8;
  const g = small.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(cv, 0, 0, 8, 8);
  const d = g.getImageData(0, 0, 8, 8).data,
    sum = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k] / 255 / 64;
  return sum;
}

const rnd = () => Math.random() - 0.5,
  clamp = v => (v < 0 ? 0 : v > 1 ? 1 : v);

export class LandKick {
  // `light` is how bright the land is lit (red, green, blue).
  constructor(land, light) {
    this.land = land;
    this.light = light;
    this.ground = []; // by texture layer: { kind, colour }
    this.puffs = [];
    this.owed = new WeakMap();
    this.frames = 0;
  }
  async ready() {
    const t = this.land.source.terrain,
      seen = new Map();
    for (const i of new Set(t.layerIndex)) {
      const L = t.layers[i];
      if (!L) continue;
      if (!seen.has(L.texture)) seen.set(L.texture, await meanColour(L.texture));
      const c = (seen.get(L.texture) || [0.5, 0.45, 0.4]).map((v, k) => v * (L.diffuse?.[k] ?? 1)),
        most = Math.max(...c),
        // (nothing known by name: green ground is grass, bright grey is snow, the rest dust)
        kind = kindOf(L) || (c[1] === most && c[1] > c[0] * 1.08 ? 'grass' : Math.min(...c) > 0.62 ? 'snow' : 'dust');
      this.ground[i] = { kind, colour: c.map((v, k) => {
        const lit = Math.min(1, v * 1.7 * this.light[k]);
        // (powder in the air is white, whatever the sun makes of the snow it came off)
        if (kind === 'snow') return 0.35 + 0.6 * Math.min(1, Math.max(...this.light));
        return lit + (Math.min(1, this.light[k]) - lit) * KINDS[kind].pale;
      }) };
    }
    // (the land game's water is water, lava or ice: terrain.js)
    const wet = FOAM.map((v, k) => Math.min(1, v * (0.35 + 0.65 * Math.max(...this.light))));
    this.water = { 2: { kind: 'lava', colour: [0.2, 0.16, 0.15] }, 3: { kind: 'snow', colour: wet } }[t.water?.mode] || { kind: 'water', colour: wet };
  }
  // What lies at (x, y).
  at(x, y) {
    const land = this.land;
    if (land.water !== null && land.heightAt(x, y) < land.water) return this.water;
    return this.ground[land.source.terrain.layerIndex[land.grid.cellAt(x, y)]] || this.ground.find(Boolean) || this.water;
  }
  puff(G, x, y, z, vx, vy, vz, size, strength) {
    if (this.puffs.length >= PUFFS) return;
    const K = KINDS[G.kind];
    this.puffs.push({ G, x, y, z, vx, vy, vz, size, thick: K.thick * strength, grow: K.grow * (0.7 + 0.6 * Math.random()), life: K.life * (0.7 + 0.6 * Math.random()), age: 0, spin: Math.random() * 6.3, turn: rnd() * 0.9, cell: CELL.smoke + ((Math.random() * 4) | 0), bit: 0, shade: 0.85 + 0.3 * Math.random() });
  }
  bit(G, x, y, z, vx, vy, vz) {
    if (this.puffs.length >= PUFFS) return;
    const wet = G.kind === 'water';
    this.puffs.push({ G, x, y, z, vx, vy, vz, size: wet ? 0.35 + 0.5 * Math.random() : 0.3 + 0.35 * Math.random(), thick: 0.9, grow: 0, life: 0.6 + 0.7 * Math.random(), age: 0, spin: Math.random() * 6.3, turn: rnd() * 14, cell: wet ? CELL.smoke : CELL.shard, bit: 1, shade: 0.8 + 0.4 * Math.random() });
  }
  // Something of `size` across meets the ground at (x, y): a shot, a crash, a blast.
  burst(x, y, size, strength = 1) {
    const G = this.at(x, y),
      K = KINDS[G.kind],
      z = this.land.surfaceAt(x, y),
      n = Math.min(16, 3 + Math.round(size / 3)),
      f = Math.sqrt(size / 6);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.3,
        w = (4 + 12 * Math.random()) * f;
      this.puff(G, x + rnd() * size * 0.3, y + rnd() * size * 0.3, z + 1, Math.cos(a) * w, Math.sin(a) * w, K.up * (0.6 + 1.6 * Math.random()) * f * (G.kind === 'water' ? 1.3 : 1), size * 0.28, 1.6 * strength);
    }
    for (let i = 0; i < n * 0.8; i++) {
      const a = Math.random() * 6.3,
        w = 14 * Math.random() * f;
      this.bit(G, x, y, z + 1, Math.cos(a) * w, Math.sin(a) * w, (12 + 26 * Math.random()) * f);
    }
    if (G.kind === 'water') this.foam(x, y, size * 0.5, 0.6);
  }
  // White water lying on the surface, that spreads.
  foam(x, y, size, strength, vx = 0, vy = 0) {
    if (this.puffs.length >= PUFFS) return;
    this.puffs.push({ G: this.water, x, y, z: this.land.water + 0.4, vx, vy, vz: 0, size, thick: 0.8 * strength, grow: 10, life: 2.6 + Math.random(), age: 0, spin: Math.random() * 6.3, turn: 0, cell: CELL.smoke + ((Math.random() * 4) | 0), bit: 2, shade: 1 });
  }
  // The low craft of this frame.
  fly(world, dt, eye) {
    const land = this.land;
    land.under = null;
    for (const u of world.units) {
      if (!u.isFighter || u.dead || !((u.speed || 0) > KICK.slow) || (u.hyper && !u.hyper.shown)) continue;
      const far = Math.hypot(u.x - eye.x, u.y - eye.y, u.z - eye.z);
      if (far > KICK.far) continue;
      const g = land.surfaceAt(u.x, u.y),
        up = clamp((KICK.high - (u.z - g)) / (KICK.high - KICK.low));
      if (!up) continue;
      const v = u.speed,
        s = up * up * (0.35 + 0.65 * clamp((v - KICK.slow) / (KICK.fast - KICK.slow))) * (v > KICK.fast * 1.2 ? 1.25 : 1);
      // (for the sound of it: sfflightfeel.js)
      if (u.id === world.possessedEntityId) land.under = { kind: this.at(u.x, u.y).kind, k: Math.min(1, s) };
      let owed = (this.owed.get(u) || Math.random()) + (v * dt * (0.35 + 0.65 * s)) / (KICK.gap * (u.id === world.possessedEntityId ? 0.6 : 1 + far / 420));
      const n = Math.min(8, Math.floor(owed));
      this.owed.set(u, owed - Math.floor(owed));
      const c = Math.cos(u.heading),
        q = Math.sin(u.heading),
        half = Math.max(5, Math.min(13, (u.visualRadius || 10) * 0.7));
      for (let i = 0; i < n; i++) {
        // (from beside its nose back, out past its wings: a pilot looking on from behind and above sees no ground nearer
        // than that, and nothing rises in front of them)
        const back = -half * 1.8 + (v * dt * (i + Math.random())) / n,
          side = Math.random() < 0.5 ? -1 : 1,
          off = side * half * (0.8 + 0.9 * Math.random()),
          x = u.x - c * back - q * off,
          y = u.y - q * back + c * off,
          G = this.at(x, y),
          K = KINDS[G.kind],
          z = land.surfaceAt(x, y),
          out = side * K.out * (0.5 + 0.8 * Math.random()) * (0.6 + 0.6 * s),
          on = v * 0.5;
        this.puff(G, x, y, z + 1, c * on - q * out, q * on + c * out, K.up * (0.35 + 0.9 * Math.random()) * (0.5 + 0.7 * s), 3.5 + 3.5 * s, s);
        if (far < 700 && Math.random() < K.bits * s) this.bit(G, x, y, z + 1, c * on - q * out, q * on + c * out, 10 + 16 * Math.random());
        if (G.kind === 'water' && far < 1500 && i === 0) this.foam(x, y, 4, s, -q * side * 13, c * side * 13);
      }
    }
  }
  draw(world, fx, dt, eye) {
    if (!this.water) return;
    if (dt > 0) this.fly(world, Math.min(dt, 0.1), eye);
    const smoke = fx.smoke,
      land = this.land;
    let n = 0;
    for (const p of this.puffs) {
      p.age += dt;
      if (p.age >= p.life) continue;
      this.puffs[n++] = p;
      const t = p.age / p.life,
        [r, g, b] = p.bit === 1 && p.G.kind === 'lava' ? EMBER : p.G.colour;
      if (p.bit === 2) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        smoke.add(p.x, p.y, p.z, p.size + p.grow * t, r, g, b, p.thick * (1 - t) * Math.min(1, t * 12), p.cell, p.spin, 1, 0.95, 2, 0, 0, 1);
        continue;
      }
      const slow = Math.exp(-dt * (p.bit ? 0.6 : 1.9)),
        wet = p.G.kind === 'water';
      p.vx *= slow;
      p.vy *= slow;
      p.vz = p.bit || wet ? p.vz - 34 * dt : p.vz * slow - 1.2 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const low = land.surfaceAt(p.x, p.y) + (p.bit ? 0.2 : 0.6);
      if (p.z < low) {
        if (p.bit) p.age = p.life;
        p.z = low;
        p.vz = 0;
      }
      const size = p.bit ? p.size : p.size + p.grow * (1 - (1 - t) ** 3),
        // (none of it right against the view)
        near = clamp((Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z) - size * 0.6 - 3) / 14),
        a = p.thick * near * (p.bit ? 1 - t * t : Math.min(1, t * 14) * (1 - t) ** 1.3);
      if (a < 0.008) continue;
      smoke.add(p.x, p.y, p.z + (p.bit ? 0 : size * 0.35), size, r * p.shade, g * p.shade, b * p.shade, a, p.cell, p.spin + p.turn * p.age, 1, 0.92);
    }
    this.puffs.length = n;
  }
}

// Has the renderer's hits and blasts at the ground throw it up too: `sfKick` is the land on show's (sfrender.js), if any.
export function kickHits(renderer) {
  if (renderer.sfKick !== undefined) return;
  renderer.sfKick = null;
  const { hit, explosion } = renderer;
  renderer.hit = function (x, y, z, ...rest) {
    const k = this.sfKick;
    // (a shot on the base's shield is the shield's to show)
    if (k && x !== undefined && k.shield?.(x, y, z || 0, 6, rest[0]) && !(rest[3] > 1)) return;
    if (k && x !== undefined && (z || 0) - k.land.surfaceAt(x, y) < 5) {
      k.burst(x, y, 9, 0.8);
      k.burn?.(x, y);
    }
    return hit.call(this, x, y, z, ...rest);
  };
  renderer.explosion = function (x, y, z, size, ...rest) {
    const k = this.sfKick;
    if (k && x !== undefined) k.shield?.(x, y, z || 0, 25, (size || 20) * 1.6);
    if (k && x !== undefined && (z || 0) - k.land.surfaceAt(x, y) < (size || 20) * 0.7) {
      k.burst(x, y, Math.min(60, (size || 20) * 0.7));
      k.burn?.(x, y, size || 20);
    }
    return explosion.call(this, x, y, z, size, ...rest);
  };
}
