// What craft, shots and blasts throw up off the ground of a battle over land: dust, snow, grit, bits of leaf or spray, by
// what the ground is there and in its own colour. A craft that flies low and fast leaves it behind and to both sides,
// never in front. Only drawn: the battle knows nothing of it.
import * as THREE from 'three';
import { puffMaterial } from './groundmaterials.js';
import { clamp, easedBetween, noise } from './groundshape.js';

const MOST = 1500;
// a craft kicks it up from `high` over the ground down, all of it at `low`, from the speed `slow` on and all of it at
// `fast`; one puff for every `gap` units of its way, less often further off, and none past `far` from the eye
export const KICK = { high: 62, low: 22, slow: 55, fast: 190, gap: 5.5, far: 3200 };
// each kind of ground: how long a puff hangs, how large it grows, how thick, how high it is thrown and how fast aside,
// how far it pales toward the light's own colour in the air, and how many bits come with it
export const KINDS = {
  snow: { life: 3.4, grow: 19, thick: 1.05, up: 16, out: 18, pale: 0.9, bits: 0 },
  dust: { life: 2.8, grow: 20, thick: 1.15, up: 13, out: 17, pale: 0.46, bits: 0 },
  grit: { life: 1.5, grow: 12, thick: 0.7, up: 10, out: 14, pale: 0.3, bits: 0.35 },
  grass: { life: 1.8, grow: 14, thick: 0.85, up: 12, out: 15, pale: 0.45, bits: 1 },
  lava: { life: 1.6, grow: 12, thick: 0.5, up: 13, out: 12, pale: 0, bits: 0.7 },
  water: { life: 1.3, grow: 14, thick: 1.3, up: 30, out: 22, pale: 0, bits: 0.6 }
};
const NAMES = [
  [/snow|ice/i, 'snow'],
  [/moss|grass|leaf|forest|jungle|grn(?!d)/i, 'grass'],
  [/sand|dirt|dust|desert|salt|mud|ash|dune|geo/i, 'dust'],
  [/rock|rck|cliff|mnt|stone|concrete|metal|road|pave|floor|tower|riverbed|lava/i, 'grit'],
  [/grnd|ground/i, 'grass']
];
const FOAM = [0.86, 0.92, 0.95],
  LAVA_SMOKE = [0.2, 0.16, 0.15],
  EMBER = [2, 0.7, 0.15];
const NEAR_GROUND = 5; // a shot that ends lower than this over the ground throws it up

// What a texture of the ground is of, by its name or else its colour.
export function groundKind(layer, color) {
  for (const name of [layer.texture, layer.bump]) for (const [words, kind] of NAMES) if (words.test(name || '')) return kind;
  const [red, green] = color;
  if (green === Math.max(...color) && green > red * 1.08) return 'grass';
  return Math.min(...color) > 0.62 ? 'snow' : 'dust';
}

// ---- the pictures ----

const CELL = 128,
  COLUMNS = 4,
  ROWS = 3;
export const PICTURE = { smoke: 0, shard: 4, drop: 5, splash: 6, mist: 8 }; // (four of smoke, two of each of the last)

// How thick and how light a picture is at a place, -1 to 1 each way.
function smokeAt(seed, x, y) {
  const away = Math.hypot(x, y),
    wisps = noise(x * 2.1 + seed * 17, y * 2.1) * 0.55 + noise(x * 4.7, y * 4.7 + seed * 31) * 0.3 + noise(x * 10 + seed, y * 10) * 0.15;
  return { thick: clamp((1 - away - 0.12) * 1.5 + wisps * 0.5, 0, 1) * clamp((1 - away) * 5, 0, 1), light: 0.86 + 0.1 * y + 0.12 * wisps };
}
const cloud = (x, y, seed) =>
  noise(x + seed * 17, y) * 0.53 + noise(x * 2.03, y * 2.03 + seed * 31) * 0.31 + noise(x * 4.1 + seed, y * 4.1) * 0.16;
// Water thrown up from the foot of the picture: threads that fan out and break into drops toward their tips.
function splashAt(seed, x, y) {
  const up = (y + 1) / 2,
    fan = Math.atan2(x, y + 2.6) * 3.1,
    far = Math.hypot(x, y + 2.6) / 3.6,
    thread = cloud(fan * 9 + 30, far * 1.7 + 4, seed),
    drops = noise(fan * 44 + 60, far * 40 + seed) * noise(fan * 17 + 20 + seed, far * 12),
    reach = 0.45 + 0.5 * cloud(fan * 3 + 12, 2, seed + 2),
    inside =
      easedBetween(1, 0.2, Math.abs(fan) / 1.05) *
      easedBetween(0, 0.3, up + 0.25 * (thread - 0.5)) *
      easedBetween(1.05, 0.55, up / (reach + 0.1)),
    sheet = easedBetween(0.42, 0.75, thread) * easedBetween(0.95, 0.2, up),
    fleck = easedBetween(0.3, 0.55, drops) * easedBetween(0.05, 0.4, up);
  return { thick: inside * Math.max(sheet * 0.85, fleck) * insideEdge(x, y), light: 0.75 + 0.2 * thread + 0.15 * fleck };
}
// Its mist: torn wisps with light between them.
function mistAt(seed, x, y) {
  const wisp = cloud(x * 2.6 + 30, y * 2.6 + 30, seed + 7),
    fine = cloud(x * 11 + 50, y * 11 + 50, seed + 3),
    away = 1 - Math.hypot(x, y);
  return {
    thick:
      easedBetween(0.3, 0.75, wisp) *
      (0.35 + 0.65 * easedBetween(0.3, 0.7, fine)) *
      easedBetween(0, 0.75, away - 0.35 * cloud(x * 3 + 40, y * 3, seed + 2)) *
      easedBetween(0, 0.25, away),
    light: 0.75 + 0.3 * wisp
  };
}
const insideEdge = (x, y) => easedBetween(1, 0.9, Math.max(Math.abs(x), Math.abs(y)));
const PAINTERS = [
  ...[0, 1, 2, 3].map(seed => (x, y) => smokeAt(seed, x, y)),
  (x, y) => ({ thick: Math.abs(x) * 1.7 + Math.abs(y - 0.25 * x) < 0.8 ? 1 : 0, light: 0.8 + 0.2 * y }),
  (x, y) => ({ thick: clamp((1 - Math.hypot(x, y)) * 2, 0, 1), light: 1 }),
  ...[6, 7].map(seed => (x, y) => splashAt(seed, x, y)),
  ...[8, 9].map(seed => (x, y) => mistAt(seed, x, y))
];

function paintSheet() {
  const wide = CELL * COLUMNS,
    pixels = new Uint8Array(wide * CELL * ROWS * 4);
  PAINTERS.forEach((paint, cell) => {
    for (let row = 0; row < CELL; row++)
      for (let column = 0; column < CELL; column++) {
        const { thick, light } = paint(((column + 0.5) / CELL) * 2 - 1, ((row + 0.5) / CELL) * 2 - 1),
          at = (((cell / COLUMNS) | 0) * CELL + row) * wide + (cell % COLUMNS) * CELL + column;
        pixels.fill(clamp(light, 0, 1) * 255, at * 4, at * 4 + 3);
        pixels[at * 4 + 3] = clamp(thick, 0, 1) * 255;
      }
  });
  const sheet = new THREE.DataTexture(pixels, wide, CELL * ROWS, THREE.RGBAFormat);
  sheet.minFilter = sheet.magFilter = THREE.LinearFilter;
  sheet.needsUpdate = true;
  return sheet;
}

// ---- the puffs drawn in one go, the furthest first ----

class PuffBatch {
  constructor(most) {
    this.most = most;
    this.count = 0;
    this.sheet = paintSheet();
    this.rows = Array.from({ length: most }, () => ({ values: new Float32Array(12), away: 0 }));
    const geometry = (this.geometry = new THREE.InstancedBufferGeometry());
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.attributes = ['center', 'tint', 'look'].map(name => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
      return attribute;
    });
    this.mesh = new THREE.Mesh(geometry, puffMaterial(this.sheet));
    this.mesh.frustumCulled = this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 4;
  }

  // stands: 0 for one turned to the eye, 1 for one that lies flat, and less than 0 for one that stands upright, so many times
  // as tall as it is wide
  add(x, y, z, size, [red, green, blue], light, thick, picture, turn, stands, away) {
    if (this.count >= this.most) return;
    const row = this.rows[this.count++];
    row.away = away;
    row.values.set([
      x,
      y,
      z,
      size,
      red * light,
      green * light,
      blue * light,
      thick,
      turn,
      picture % COLUMNS,
      (picture / COLUMNS) | 0,
      stands
    ]);
  }

  finish() {
    const drawn = this.rows.slice(0, this.count).sort((one, other) => other.away - one.away);
    drawn.forEach(({ values }, i) => this.attributes.forEach((attribute, part) => attribute.array.set(values.subarray(part * 4, part * 4 + 4), i * 4)));
    for (const attribute of this.attributes) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * 4);
      attribute.needsUpdate = true;
    }
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    this.count = 0;
  }

  dispose() {
    this.geometry.dispose();
    this.mesh.material.dispose();
    this.sheet.dispose();
  }
}

// ---- what is in the air ----

const aside = () => Math.random() - 0.5,
  anyTurn = () => Math.random() * Math.PI * 2,
  anySmoke = () => PICTURE.smoke + ((Math.random() * 4) | 0);

export class GroundDust {
  // light: how bright the land is lit, red, green and blue
  constructor(ground, colors, light) {
    this.ground = ground;
    this.colors = colors;
    this.puffs = [];
    this.owed = new WeakMap(); // by craft: the share of the next puff it has flown for
    this.before = new WeakMap(); // by craft: where it was drawn last
    this.batch = new PuffBatch(MOST);
    this.root = this.batch.mesh;
    this.brightest = Math.max(...light);
    this.kinds = ground.map.terrain.layers.map((layer, i) => (layer && colors.colors[i] ? this.kindOf(layer, colors.colors[i], light) : null));
    this.water = this.kindOfWater(ground.map.terrain.water?.mode);
    // what the pilot flies low over: { kind, share }, or null
    this.under = null;
  }

  kindOf(layer, own, light) {
    const kind = groundKind(layer, own),
      { pale } = KINDS[kind],
      // (powder in the air is white, whatever the sun makes of the snow it came off)
      powder = 0.35 + 0.6 * Math.min(1, this.brightest);
    const color = own.map((value, i) => {
      const lit = Math.min(1, value * 1.7 * light[i]);
      return kind === 'snow' ? powder : lit + (Math.min(1, light[i]) - lit) * pale;
    });
    return { kind, color };
  }

  // The land game's water is water, lava or ice.
  kindOfWater(mode) {
    const color = FOAM.map(value => Math.min(1, value * (0.35 + 0.65 * this.brightest)));
    if (mode === 2) return { kind: 'lava', color: LAVA_SMOKE };
    return { kind: mode === 3 ? 'snow' : 'water', color };
  }

  kindAt(x, y) {
    if (this.ground.waterAt(x, y) > -Infinity) return this.water;
    return this.kinds[this.colors.layerAt(x, y)] || this.kinds.find(Boolean) || this.water;
  }

  add(puff) {
    if (this.puffs.length < MOST) this.puffs.push({ age: 0, spin: anyTurn(), isBit: false, isFoam: false, ...puff });
  }

  puff(ground, x, y, z, alongX, alongY, rise, size, strength) {
    const { thick, grow, life } = KINDS[ground.kind];
    this.add({
      ground, x, y, z, alongX, alongY, rise, size, thick: thick * strength, grow: grow * (0.7 + 0.6 * Math.random()), life: life * (0.7 + 0.6 * Math.random()),
      turning: aside() * 0.9, picture: anySmoke(), light: 0.85 + 0.3 * Math.random()
    });
  }

  bit(ground, x, y, z, alongX, alongY, rise) {
    const isWet = ground.kind === 'water';
    this.add({
      ground, x, y, z, alongX, alongY, rise, size: isWet ? 0.35 + 0.5 * Math.random() : 0.3 + 0.35 * Math.random(), thick: 0.9, grow: 0, life: 0.6 + 0.7 * Math.random(),
      turning: aside() * 14, picture: isWet ? PICTURE.drop : PICTURE.shard, light: 0.8 + 0.4 * Math.random(), isBit: true
    });
  }

  // White water on the surface, that spreads.
  foam(x, y, size, strength, alongX = 0, alongY = 0) {
    this.add({ ground: this.water, x, y, z: this.ground.water + 0.4, alongX, alongY, rise: 0, size, thick: 0.8 * strength, grow: 10, life: 2.6 + Math.random(), turning: 0, picture: anySmoke(), light: 1, isFoam: true });
  }

  // Smoke that is no ground: of a wreck or a gun.
  smoke(x, y, z, color, { alongX = 0, alongY = 0, rise = 0, size, grow, thick, life }) {
    this.add({ ground: { kind: 'dust', color }, x, y, z, alongX, alongY, rise, size, grow, thick, life, turning: aside() * 0.4, picture: anySmoke(), light: 1, isSmoke: true });
  }

  // Something so large meets the ground: a shot, a wreck, a blast.
  burst(x, y, size, strength = 1) {
    const ground = this.kindAt(x, y),
      { up } = KINDS[ground.kind],
      z = this.ground.surfaceAt(x, y) + 1,
      count = Math.min(16, 3 + Math.round(size / 3)),
      force = Math.sqrt(size / 6),
      higher = ground.kind === 'water' ? 1.3 : 1;
    for (let i = 0; i < count; i++) {
      const way = anyTurn(),
        speed = (4 + 12 * Math.random()) * force;
      this.puff(ground, x + aside() * size * 0.3, y + aside() * size * 0.3, z, Math.cos(way) * speed, Math.sin(way) * speed, up * (0.6 + 1.6 * Math.random()) * force * higher, size * 0.28, 1.6 * strength);
    }
    for (let i = 0; i < count * 0.8; i++) {
      const way = anyTurn(),
        speed = 14 * Math.random() * force;
      this.bit(ground, x, y, z, Math.cos(way) * speed, Math.sin(way) * speed, (12 + 26 * Math.random()) * force);
    }
    if (ground.kind === 'water') this.foam(x, y, size * 0.5, 0.6);
  }

  isAtGround(x, y, z, room = NEAR_GROUND) {
    return z - this.ground.surfaceAt(x, y) < room;
  }

  // ---- low craft ----

  // How fast a craft is drawn to move, between this frame and the last.
  speedOf(unit, { x, y, z }, seconds) {
    const before = this.before.get(unit);
    this.before.set(unit, { x, y, z });
    return before && seconds > 0 ? Math.hypot(x - before.x, y - before.y, z - before.z) / seconds : 0;
  }

  followCraft(units, pilot, seconds, eye) {
    this.under = null;
    for (const unit of units) {
      if (!unit.isFighter || unit.dead || !unit.obj || (unit.hyper && !unit.hyper.shown)) continue;
      const { position } = unit.obj,
        away = position.distanceTo(eye);
      if (away > KICK.far) continue;
      const speed = Math.min(600, this.speedOf(unit, position, seconds)),
        lowness = clamp((KICK.high - (position.z - this.ground.surfaceAt(position.x, position.y))) / (KICK.high - KICK.low), 0, 1);
      if (speed <= KICK.slow || lowness <= 0) continue;
      const strength = lowness * lowness * (0.35 + 0.65 * clamp((speed - KICK.slow) / (KICK.fast - KICK.slow), 0, 1)) * (speed > KICK.fast * 1.2 ? 1.25 : 1);
      if (unit === pilot) this.under = { kind: this.kindAt(position.x, position.y).kind, share: Math.min(1, strength) };
      this.trail(unit, { speed, strength, seconds, away, isPilot: unit === pilot });
    }
  }

  // How many puffs a craft throws up on the way it flew.
  puffsOwed(unit, { speed, strength, seconds, away, isPilot }) {
    const gap = KICK.gap * (isPilot ? 0.6 : 1 + away / 420),
      owed = (this.owed.get(unit) ?? Math.random()) + (speed * seconds * (0.35 + 0.65 * strength)) / gap;
    this.owed.set(unit, owed - Math.floor(owed));
    return Math.min(8, Math.floor(owed));
  }

  trail(unit, { speed, strength, seconds, away, isPilot }) {
    const count = this.puffsOwed(unit, { speed, strength, seconds, away, isPilot }),
      cos = Math.cos(unit.heading),
      sin = Math.sin(unit.heading),
      half = clamp((unit.visualRadius || 10) * 0.7, 5, 13);
    for (let i = 0; i < count; i++) {
      // (from beside its nose back and out past its wings, so that nothing rises before a pilot's eyes)
      const back = -half * 1.8 + (speed * seconds * (i + Math.random())) / count,
        side = Math.random() < 0.5 ? -1 : 1,
        beside = side * half * (0.8 + 0.9 * Math.random()),
        x = unit.obj.position.x - cos * back - sin * beside,
        y = unit.obj.position.y - sin * back + cos * beside,
        ground = this.kindAt(x, y),
        { up, out, bits } = KINDS[ground.kind],
        z = this.ground.surfaceAt(x, y) + 1,
        outward = side * out * (0.5 + 0.8 * Math.random()) * (0.6 + 0.6 * strength),
        alongX = cos * speed * 0.5 - sin * outward,
        alongY = sin * speed * 0.5 + cos * outward;
      this.puff(ground, x, y, z, alongX, alongY, up * (0.35 + 0.9 * Math.random()) * (0.5 + 0.7 * strength), 3.5 + 3.5 * strength, strength);
      if (away < 700 && Math.random() < bits * strength) this.bit(ground, x, y, z, alongX, alongY, 10 + 16 * Math.random());
      if (ground.kind === 'water' && away < 1500 && i === 0) this.foam(x, y, 4, strength, -sin * side * 13, cos * side * 13);
    }
  }

  // ---- drawing ----

  step(seconds, eye) {
    let kept = 0;
    for (const puff of this.puffs) {
      puff.age += seconds;
      if (puff.age >= puff.life) continue;
      this.puffs[kept++] = puff;
      if (seconds > 0) this.move(puff, seconds);
      this.show(puff, eye);
    }
    this.puffs.length = kept;
    this.batch.finish();
  }

  move(puff, seconds) {
    puff.x += puff.alongX * seconds;
    puff.y += puff.alongY * seconds;
    puff.z += puff.rise * seconds;
    if (puff.isFoam && this.ground.waves) puff.z = this.ground.waves.surfaceAt(puff.x, puff.y) + 0.4;
    if (puff.isFoam || puff.isSmoke) return;
    const slower = Math.exp(-seconds * (puff.isBit ? 0.6 : 1.9)),
      falls = puff.isBit || puff.ground.kind === 'water';
    puff.alongX *= slower;
    puff.alongY *= slower;
    puff.rise = falls ? puff.rise - 34 * seconds : puff.rise * slower - 1.2 * seconds;
    const lowest = this.ground.surfaceAt(puff.x, puff.y) + (puff.isBit ? 0.2 : 0.6);
    if (puff.z >= lowest) return;
    if (puff.isBit) puff.age = puff.life;
    puff.z = lowest;
    puff.rise = 0;
  }

  show(puff, eye) {
    const { x, y, z, ground, isBit, isFoam } = puff,
      past = Math.min(1, puff.age / puff.life),
      away = Math.hypot(x - eye.x, y - eye.y, z - eye.z),
      color = isBit && ground.kind === 'lava' ? EMBER : ground.color;
    if (isFoam) {
      this.batch.add(
        x,
        y,
        z,
        puff.size + puff.grow * past,
        color,
        1,
        Math.min(1, puff.thick * (1 - past) * Math.min(1, past * 12)),
        puff.picture,
        puff.spin,
        1,
        away
      );
      return;
    }
    const size = isBit ? this.sizeOfBit(puff, away) : puff.size + puff.grow * (1 - (1 - past) ** 3),
      // (none of it right before the eye)
      near = clamp((away - size * 0.6 - 3) / 14, 0, 1),
      thick = puff.thick * near * this.shareSeen(puff, size, eye) * (isBit ? 1 - past * past : Math.min(1, past * 14) * (1 - past) ** 1.3);
    if (thick >= 0.008)
      this.batch.add(
        x,
        y,
        z + (isBit ? 0 : size * (puff.tall ? puff.tall * 0.8 : 0.35)),
        size,
        color,
        puff.light,
        Math.min(1, thick),
        puff.picture,
        puff.spin + puff.turning * puff.age,
        -(puff.tall || 0),
        away
      );
  }

  // (both for LowDust in lowdust.js)
  shareSeen() {
    return 1;
  }

  sizeOfBit({ size }) {
    return size;
  }

  dispose() {
    this.batch.dispose();
  }
}
