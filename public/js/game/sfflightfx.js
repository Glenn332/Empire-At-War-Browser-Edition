// What the pilot sees of a fight close to: their own guns' bolts, flash and light, the smoke and fire of badly hit craft,
// and the dust they fly past. All of it is drawing only: hits, damage and the battle go by the shots and craft
// themselves. Drawn with the batches the renderer already has (render.js), so both of its renderers show it.

// The pilot's own bolts are drawn longer and thicker as they leave the gun (`long`, `wide` times), easing to `after`
// times as long over `ease` seconds past the first `hold`.
const NEAR = { long: 4, wide: 1.15, after: 2, hold: 0.12, ease: 0.25 };
// The flash at the gun: how long (s) and how big (units); and the light the shot throws on the craft or cockpit it left.
const FLASH = { time: 0.05, size: 3 },
  LIGHT = { time: 0.08, reach: 40, power: 2.4 };

// A bolt's length and width as drawn, `age` seconds after it left the gun and `flown` units on. It never reaches back past
// the gun it came from. Its front stays where the shot is: `back` is how far its middle is moved for that.
export function nearBolt(length, width, age, flown, out) {
  const k = Math.max(0, Math.min(1, (age - NEAR.hold) / NEAR.ease)),
    want = length * (NEAR.long + (NEAR.after - NEAR.long) * k);
  out.length = Math.max(length, Math.min(want, length + Math.max(0, flown)));
  out.width = width * (NEAR.wide + (1 - NEAR.wide) * k);
  out.back = (out.length - length) / 2;
  return out;
}

// The flash of a shot `p` the pilot's craft `u` has just fired, and its light on the craft (`lit`, the renderer's feed of
// bolt lights; null with extra effects off). The flash goes along with the craft, at the gun.
export function gunFlash(p, u, inv, tint, sprites, lit) {
  const age = p.age;
  if (age >= LIGHT.time) return;
  const back = p.flown * inv,
    x = p.x - p.vx * back,
    y = p.y - p.vy * back,
    z = p.z - p.vz * back,
    go = age * (u.speed || 0),
    cp = Math.cos(u.pitch || 0),
    fx = x + Math.cos(u.heading) * cp * go,
    fy = y + Math.sin(u.heading) * cp * go,
    fz = z + Math.sin(u.pitch || 0) * go,
    k = 1 - age / FLASH.time;
  if (k > 0) {
    sprites.add(fx, fy, fz, FLASH.size * (0.7 + 0.3 * k), tint[0], tint[1], tint[2], 0.9 * k);
    sprites.add(fx, fy, fz, FLASH.size * 0.4, 1, 0.96, 0.88, 0.9 * k);
  }
  if (lit) lit.add(fx, fy, fz, LIGHT.reach, tint[0], tint[1], tint[2], LIGHT.power * (1 - age / LIGHT.time), 1, 0);
}

// A craft below `smoke` of its hull trails grey smoke, and below `fire` burns: `rate` puffs a second, on the `most`
// nearest craft within `reach` of the view.
const HURT = { smoke: 0.5, fire: 0.25, rate: 26, most: 16, reach: 1500 };

export class HurtCraft {
  constructor() {
    this.near = [];
    this.owed = new Map();
  }

  begin() {
    this.near.length = 0;
  }

  // Craft `u`, drawn this frame, `d2` from the view (squared). (Not the pilot's own: its smoke would fill their view.)
  see(u, d2) {
    if (d2 > HURT.reach * HURT.reach || !(u.maxHealth > 0) || u.health > u.maxHealth * HURT.smoke) return;
    this.near.push({ u, d2 });
  }

  // `puff` is the renderer's spawnParticle.
  end(now, dt, sprites, puff) {
    const near = this.near;
    if (!near.length) {
      if (this.owed.size) this.owed.clear();
      return;
    }
    if (near.length > HURT.most) {
      near.sort((a, b) => a.d2 - b.d2);
      near.length = HURT.most;
    }
    const was = this.owed,
      next = new Map();
    for (const { u } of near) {
      const cp = Math.cos(u.pitch || 0),
        fx = Math.cos(u.heading) * cp,
        fy = Math.sin(u.heading) * cp,
        fz = Math.sin(u.pitch || 0),
        size = Math.max(3, Math.min(9, (u.visualRadius || 10) * 0.45)),
        // (where it is hit: off its middle, on a side of its own)
        side = (u.id % 2 ? 1 : -1) * size * 0.45,
        x = u.x - fx * size * 0.8 - Math.sin(u.heading) * side,
        y = u.y - fy * size * 0.8 + Math.cos(u.heading) * side,
        z = (u.z || 0) - fz * size * 0.8 + size * 0.2,
        burning = u.health < u.maxHealth * HURT.fire,
        speed = u.speed || 0;
      let owed = (was.get(u.id) || 0) + dt * HURT.rate;
      // (puffs spread along the way it came since the last frame, so a fast craft's trail has no gaps)
      const n = Math.min(4, Math.floor(owed));
      for (let i = 0; i < n; i++) {
        const back = (speed * dt * (i + Math.random())) / n,
          grey = burning ? 0.24 : 0.34,
          px = x - fx * back,
          py = y - fy * back,
          pz = z - fz * back,
          drift = () => (Math.random() - 0.5) * 7;
        puff(px, py, pz, fx * speed * 0.12 + drift(), fy * speed * 0.12 + drift(), fz * speed * 0.12 + drift(), size * 0.7, size * 2, 0.9, grey, grey * 1.02, grey * 1.1, 0.8);
        if (burning) puff(px, py, pz, fx * speed * 0.4 + drift(), fy * speed * 0.4 + drift(), fz * speed * 0.4 + drift(), size * 0.35, size * 0.5, 0.3, 1, 0.5, 0.16, 0.7);
      }
      owed -= Math.floor(owed);
      next.set(u.id, owed);
      if (burning) {
        const f = 0.65 + 0.35 * Math.sin(now * 23 + u.id * 7) * Math.sin(now * 37 + u.id);
        sprites.add(x, y, z, size * 0.7 * f, 1, 0.56, 0.18, 0.8 * f);
        sprites.add(x, y, z, size * 0.3 * f, 1, 0.88, 0.6, 0.8 * f);
      }
    }
    this.owed = next;
  }
}

// Dust in the space round the view: `n` motes at places of their own in a box `box` across that repeats, so they stand
// still while the craft flies past them. At speed each is drawn as a short streak, `streak` seconds of travel long.
const DUST = { n: 300, box: 500, near: 12, fade: 90, streak: 0.02, most: 7 };
const dust = new Float32Array(DUST.n * 4);
for (let i = 0, s = 20261; i < dust.length; i++) {
  s = (s * 48271) % 2147483647;
  dust[i] = s / 2147483647;
}

const SPACE_DUST = [0.78, 0.84, 0.95],
  LAND_DUST = 55; // (how high above a planet's ground there is any)
// `cam` is where the view is, `u` the pilot's craft (its way and speed stretch them) and `k` how strongly they show.
export function drawDust(sprites, cam, u, k) {
  // (over a planet, a little of its ground's dust, only near the ground: sfland.js)
  const land = u.world?.sfLand,
    [r, g, b] = land ? land.dust : SPACE_DUST;
  const B = DUST.box,
    half = B / 2,
    cp = Math.cos(u.pitch || 0),
    long = Math.min(DUST.most, (u.speed || 0) * DUST.streak),
    dx = Math.cos(u.heading) * cp * long,
    dy = Math.sin(u.heading) * cp * long,
    dz = Math.sin(u.pitch || 0) * long;
  for (let i = 0; i < DUST.n; i++) {
    const j = i * 4,
      ox = ((((dust[j] * B - cam.x) % B) + B) % B) - half,
      oy = ((((dust[j + 1] * B - cam.y) % B) + B) % B) - half,
      oz = ((((dust[j + 2] * B - cam.z) % B) + B) % B) - half,
      d = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (d > half || d < DUST.near) continue;
    const own = dust[j + 3],
      size = 0.3 + 0.5 * own,
      a = k * (0.15 + 0.2 * own) * Math.min(1, (half - d) / DUST.fade) * Math.min(1, (d - DUST.near) / 25),
      x = cam.x + ox,
      y = cam.y + oy,
      z = cam.z + oz,
      low = land ? 1 - (z - land.surfaceAt(x, y)) / LAND_DUST : 1,
      links = 1 + Math.min(4, Math.floor(long / size / 1.2));
    if (low <= 0) continue;
    for (let q = 0; q < links; q++) {
      const f = links > 1 ? q / (links - 1) : 0;
      sprites.add(x - dx * f, y - dy * f, z - dz * f, size, r, g, b, a * (1 - 0.6 * f) * (land ? Math.min(1, low) * 0.5 : 1));
    }
  }
}
