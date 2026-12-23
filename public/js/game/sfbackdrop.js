// The battle beyond a Fleet Battle's own: two great fleets fighting far outside the map, only to be seen. It is worked out
// on each page alone, from the map's name and its own random numbers, as a function of battle time: every pilot sees the
// same one, nothing is sent, and the battle itself (its ships, shots and random numbers) knows nothing of it. It makes no
// sound, and cannot be reached, aimed at or hit.

// How far it keeps from the map: past the furthest a craft can fly out (sfflight.js), with room for a ship and its drift.
const KEEP_OUT = 6000;
// How far past that the fleets reach.
const REACH = 30000;
const SHIPS = 2200,
  OUTER = 1100, // of these more in the outer ring
  CRAFT = 4200,
  FIGHT_RANGE = 6000, // how far apart two ships that fire on each other may be
  BOLT_SPEED = 2600,
  BOLT_LENGTH = 420,
  BOLT_WIDTH = 16,
  FLAK = 6, // bursts going on in a fight at once
  BEAM = 1.1, // seconds a Covenant beam burns once it has reached its target
  FIRE = 0.7; // the share of their volleys the ships fire (user 2026-12-09: 30% less than at first)
// (how many there are in a whole one: render.js lays half as many for a half one)
export const BACKDROP_SHIPS = SHIPS,
  BACKDROP_OUTER = OUTER,
  BACKDROP_CRAFT = CRAFT;

// The layers of it, one over another: their middle heights, how far up and down a fight may be from that, and their shares of
// the ships. Those further up or down than OVER also lie right over and under the map.
const OVER = 8800, // (the highest and lowest a craft can fly in a Fleet Battle is about 6,400: sffleetbattle.js bf2Leash)
  LAYERS = [
    { z: 300, deep: 2600, share: 0.31 },
    { z: -5200, deep: 2500, share: 0.2 },
    { z: -11300, deep: 1700, share: 0.24 },
    { z: 5800, deep: 2700, share: 0.13 },
    { z: 12300, deep: 2600, share: 0.12 }
  ],
  // The outer ring: how far from the middle of the map it is, and how far up and down. (render.js draws it all, however far)
  RING = { from: 42000, to: 64000, high: 23000 },
  // How near one another ships count as side by side.
  ALIKE = 5200,
  // Fights further off than this show no flak, smoke or craft.
  PLAIN = 34000,
  // How far over a planet or moon under the battle a fight keeps, more than its ships' reach: seen from among them, any
  // nearer and they seem to skim it.
  FLOOR_GAP = 2500;

// The layout with battle lines (layBackdrop `lines`): the front runs along y through the middle of the map, the first side's
// fleet on the low x side of it and the second's on the high one, as their command ships lie (sffleetbattle.js bf2CommandLanes).
const FRONT = {
  share: 0.4, // of the ships, this many fight at the front
  deep: 7500, // how far to each side of its middle the fights lie
  bend: 2200, // and how far that middle winds
  along: 62000, // how far it runs each way
  rear: [12500, 58000], // how far behind the front the fleets stand
  guns: 0.6, // of the ships that stand, this many fire across it
  range: 52000
};

// How often a side's best-known ship comes, and the first of each other class in its table.
export const ICONIC = 9,
  KNOWN = 4;

const TAU = Math.PI * 2,
  SIZES = [500, 900, 1600, 2600];

export function seedOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
function randomFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// A number from 0 to 1 for thing `a`'s turn `b`: the same whenever it is asked for.
function chance(a, b, c = 0) {
  let h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 1, 668265263) ^ Math.imul(c + 1, 2147483629);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

// The fleets for a map from `min` to `max`: one great melee all round it, over it and under it, in layers, every ship nearly
// level. It is made of many fights at close range, thickest near the map. In each, large ships of both sides run alongside or
// past each other and fire their broadsides, with smaller ones about them. Ships near one another do not point the same way, and
// only the best-known kinds come side by side, as far as that can be had: rows and stacks of them look made. Past all that a ring of far fights, at every
// height, closes the view. `seed` is the battle's own, and with it
// each battle has its ships in other places, and its thick and thin sides, heights and layers. `lengths` are each side's ships'
// lengths to pick from (units, shortest first), `fame` how often each of them comes (1: as any other), `floors` the planets and moons under the battle ({ x, y, r, top }: balls of radius r) and
// `solids` the map's other things as balls ({ x, y, z, r }: planets, moons, stations, rocks and the like, wherever they are), which no
// ship, its drift or the craft about it reaches into. With `lines` it is two fleets facing each other across a front instead (FRONT): the fights are all along that,
// and behind it each side's ships stand formed up, some of them firing across.
export function layBackdrop(seed, min, max, { lengths = [SIZES, SIZES], fame = [], floors = [], solids = [], ships = SHIPS, outer = OUTER, craft = CRAFT, lines = false } = {}) {
  const random = randomFrom(seed),
    cx = (min.x + max.x) / 2,
    cy = (min.y + max.y) / 2,
    hx = (max.x - min.x) / 2 + KEEP_OUT,
    hy = (max.y - min.y) / 2 + KEEP_OUT,
    around = () => random() + random() - 1,
    sizesOf = side => (lengths[side].length ? lengths[side] : SIZES),
    bend = [random() * TAU, random() * TAU],
    thick = [1, 2, 3].map(n => ({ n, at: random() * TAU, much: (0.4 + 0.6 * random()) / n })),
    // how likely a fight is that way (radians)
    crowd = a => Math.max(0.35, 0.55 + 0.55 * thick.reduce((v, k) => v + k.much * Math.cos(k.n * a - k.at), 0)),
    // (the layers clear of where pilots can fly stay so)
    layers = LAYERS.map(l => ({ ...l, z: l.z + (Math.abs(l.z) > OVER ? Math.sign(l.z) * 900 * random() : 700 * around()), share: l.share * (0.65 + 0.7 * random()) })),
    shares = layers.reduce((v, l) => v + l.share, 0);
  // Whether a ship (or a fight's middle) at (x, y, z) keeps out of the map and off its things, with `reach` all round it for
  // its length, drift and craft. (A planet is a ball; 2500 leaves room for a smaller ship and its drift, so only longer
  // ones need more off the map.) Those of the map's things a ship could never be near are left out first.
  const blocks = solids.filter(b => Math.abs(b.x - cx) + b.r > hx - KEEP_OUT || Math.abs(b.y - cy) + b.r > hy - KEEP_OUT || Math.abs(b.z) + b.r > OVER);
  const clear = (x, y, z, reach = 2500) => {
    const more = Math.max(0, reach - 2500);
    if (!(Math.abs(x - cx) > hx + more || Math.abs(y - cy) > hy + more || Math.abs(z) > OVER + more)) return false;
    for (const f of floors) if (Math.hypot(x - f.x, y - f.y, z - f.top + f.r) < f.r + reach + FLOOR_GAP) return false;
    for (const b of blocks) if (Math.hypot(x - b.x, y - b.y, z - b.z) < b.r + reach) return false;
    return true;
  };
  // (a ship's half length, its drift both ways and the craft about it)
  const reachOf = (length, far) => length / 2 + far + 1500;
  const list = [],
    spots = [];
  // One of `side`'s kinds from `from` to `to` of the way up its sizes; its best-known ships also where the largest go.
  const pickKind = (side, from, to) => {
    const n = sizesOf(side).length,
      known = fame[side] || [],
      weight = k => ((k + 0.5) / n >= from && (k + 0.5) / n <= to) || (to === 1 && known[k] >= ICONIC) ? known[k] || 1 : 0;
    let all = 0;
    for (let k = 0; k < n; k++) all += weight(k);
    if (!all) return Math.min(n - 1, Math.floor(n * (from + (to - from) * random())));
    let at = random() * all,
      k = 0;
    while (k < n - 1 && (at -= weight(k)) >= 0) k++;
    return k;
  };
  if (lines) layLines();
  else {
    let upTo = 0;
    for (const layer of layers) {
      upTo += (layer.share / shares) * ships;
      for (let tries = 0; list.length < upTo && tries < 4500; tries++) fight(layer);
    }
  }
  const inner = list.length;
  if (!lines) for (let tries = 0; list.length < inner + outer && tries < 4500; tries++) fight(null);
  // The middle of the front at y.
  function frontAt(y) {
    return cx + FRONT.bend * Math.sin(y / 15000 + bend[0]);
  }
  function layLines() {
    const all = ships + outer,
      height = () => {
        let at = random() * shares,
          k = 0;
        while (k < layers.length - 1 && (at -= layers[k].share) >= 0) k++;
        return layers[k].z + layers[k].deep * around();
      };
    for (let tries = 0; list.length < all * FRONT.share && tries < 20000; tries++) {
      const y = cy + FRONT.along * (2 * random() - 1),
        x = frontAt(y) + FRONT.deep * around();
      if (random() <= crowd((y / FRONT.along) * Math.PI)) clash(x, y, height(), 4100 + 0.05 * Math.max(0, Math.abs(y - cy) - 12000), true);
    }
    for (let tries = 0; list.length < all && tries < 20000; tries++) {
      const y = cy + FRONT.along * (2 * random() - 1),
        back = FRONT.rear[0] + (FRONT.rear[1] - FRONT.rear[0]) * random() ** 1.5;
      // (turn and turn about, so neither fleet is the larger)
      if (random() <= crowd((y / FRONT.along) * Math.PI)) division(tries % 2, frontAt(y) + (tries % 2 ? back : -back), y, height());
    }
  }
  // Ships of `side` formed up about (x, y, z), facing the front: the large ones in a staggered row, smaller ones ahead of it.
  function division(side, x, y, z) {
    if (!clear(x, y, z) || spots.some(s => (s.x - x) ** 2 + (s.y - y) ** 2 + (2.2 * (s.z - z)) ** 2 < 6200 * 6200)) return;
    const spot = spots.length,
      first = list.length,
      sizes = sizesOf(side),
      ahead = side ? -1 : 1,
      heading = (side ? Math.PI : 0) + 0.12 * around(),
      slow = 0.008 + 0.006 * random(),
      phase = random() * TAU,
      far = 250 + 350 * random(),
      slant = 500 * around();
    const stand = (k, row, gap, up, from, to) => {
      const kind = pickKind(side, from, to),
        length = sizes[kind],
        turn = heading + 0.05 * around(),
        s = { x: x + ahead * (row + slant * k + 260 * around()), y: y + k * gap + 200 * around(), z: z + up + 240 * around() };
      if (!clear(s.x, s.y, s.z, reachOf(length, far)) || list.some(o => Math.abs(o.x - s.x) < ALIKE && Math.hypot(o.x - s.x, o.y - s.y, (o.z - s.z) * 1.5) < (o.length + length) * 0.5)) return;
      list.push({ ...s, spot, side, kind, length, dx: Math.cos(turn), dy: Math.sin(turn), dz: 0, roll: 0.03 * around(), far, slow, phase, foe: -1, every: 7 + 8 * random(), burns: random() < 0.04 ? 1 : 0 });
    };
    const large = 2 + Math.floor(3 * random()),
      small = 3 + Math.floor(4 * random());
    for (let k = 0; k < large; k++) stand(k - (large - 1) / 2, 0, 1900, k % 2 ? 420 : -420, 0.55, 1);
    for (let k = 0; k < small; k++) stand(k - (small - 1) / 2, 2300, 1250, k % 2 ? -600 : 600, 0, 0.55);
    if (list.length > first) spots.push({ x, y, z, first, count: list.length - first, busy: 35 + 50 * random(), turn: random() * TAU, formed: true });
  }
  function fight(layer) {
    const whole = layer && Math.abs(layer.z) - layer.deep > OVER,
      a = random() * TAU,
      out = REACH * random() ** 1.5,
      edge = Math.min(hx / Math.max(1e-6, Math.abs(Math.cos(a))), hy / Math.max(1e-6, Math.abs(Math.sin(a)))),
      // (a layer clear of the map is whole; the others have a hole where it is)
      from = !layer ? RING.from + (RING.to - RING.from) * random() : whole ? (edge + REACH) * random() ** 1.15 : edge + 1500 + out,
      x = cx + Math.cos(a) * from,
      y = cy + Math.sin(a) * from,
      z = !layer ? RING.high * (2 * random() - 1) : layer.z + 900 * Math.sin(x / 7000 + bend[0]) * Math.sin(y / 8000 + bend[1]) + (layer.deep - 900) * around(),
      room = 4100 + 0.05 * Math.max(0, from - 12000);
    if (random() <= crowd(a)) clash(x, y, z, room);
  }
  // One fight, at (x, y, z), if no other is within `room`. At a front most of them have each side's ships on its own side.
  function clash(x, y, z, room, front = false) {
    if (!clear(x, y, z) || spots.some(s => (s.x - x) ** 2 + (s.y - y) ** 2 + (1.5 * (s.z - z)) ** 2 < room * room)) return;
    const lined = front && random() < 0.6,
      spot = spots.length,
      first = list.length,
      way = lined ? (random() < 0.5 ? 1 : -1) * (Math.PI / 2) + 0.5 * around() : random() * TAU,
      dx = Math.cos(way),
      dy = Math.sin(way),
      // the two sides pass each other, or run the same way
      turned = random() < 0.6 ? Math.PI : 0,
      near = lined ? -Math.sign(dy) : random() < 0.5 ? 1 : -1,
      // (each ship goes on and comes back along its own way, so slowly that no turn is seen)
      slow = 0.008 + 0.006 * random(),
      phase = random() * TAU,
      far = 300 + 700 * random();
    // A ship `along` the way they lie and `aside` from the middle, on its own side of it.
    const put = (side, along, aside, up, from, to) => {
      const sizes = sizesOf(side),
        b = (side ? near : -near) * aside,
        s = { x: x + dx * along - dy * b, y: y + dy * along + dx * b, z: z + up },
        by = list.filter(o => Math.abs(o.x - s.x) < ALIKE && Math.abs(o.y - s.y) < ALIKE && Math.abs(o.z - s.z) < ALIKE);
      // Of a few tries the one least like the ships about it: not their way, nor their kind (but for the best-known).
      let best = null;
      for (let k = 0; k < 10; k++) {
        const kind = pickKind(side, from, to),
          heading = way + (side ? turned : 0) + (0.35 + 0.25 * k) * around(),
          climb = 0.1 * around(),
          way3 = { dx: Math.cos(heading) * Math.cos(climb), dy: Math.sin(heading) * Math.cos(climb), dz: Math.sin(climb) };
        let like = 0;
        for (const o of by) {
          const same = o.side === side && o.kind === kind;
          if (o.dx * way3.dx + o.dy * way3.dy > 0.93) like += same ? 3.5 : 1.5;
          else if (same && !(fame[side]?.[kind] > 1)) like += 1;
        }
        if (!best || like < best.like) best = { like, kind, way3 };
        if (!like) break;
      }
      const { kind, way3 } = best,
        length = sizes[kind],
        drift = far * (0.6 + 0.8 * random());
      if (!clear(s.x, s.y, s.z, reachOf(length, drift)) || by.some(o => Math.hypot(o.x - s.x, o.y - s.y, (o.z - s.z) * 1.5) < (o.length + length) * 0.5)) return;
      list.push({ ...s, spot, side, kind, length, ...way3, roll: 0.14 * around(), far: drift, slow, phase: phase + around(), foe: -1, every: 2.4 + 4 * random(), burns: random() < 0.2 ? 1 + Math.floor(3 * random()) : 0 });
    };
    for (const side of [0, 1]) {
      const large = random() < 0.35 ? 2 : 1;
      for (let k = 0; k < large; k++) put(side, 1100 * around() + k * 2700, 750 + 500 * random(), 700 * around(), 0.6, 1);
      for (let k = 2 + Math.floor(2 * random()); k > 0; k--) put(side, 3000 * around(), 900 + 1800 * random(), 900 * around(), 0.3, 0.8);
      for (let k = 1 + Math.floor(2 * random()); k > 0; k--) put(side, 3400 * around(), 300 + 2400 * random(), 1100 * around(), 0, 0.35);
    }
    spots.push({ x, y, z, first, count: list.length - first, busy: 35 + 50 * random(), turn: random() * TAU });
  }
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    let near = FIGHT_RANGE;
    const p = spots[a.spot];
    for (let j = p.first; j < p.first + p.count; j++) {
      const b = list[j];
      if (b.side === a.side) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * (0.75 + 0.5 * chance(i, j));
      if (d < near) {
        near = d;
        a.foe = j;
      }
    }
  }
  // The formed-up ships that fire do so at one far across the front, along a line clear of the map and its planets.
  if (lines)
    list.forEach((a, i) => {
      if (!spots[a.spot].formed || random() > FRONT.guns) return;
      for (let k = 0; k < 24; k++) {
        const j = Math.floor(random() * list.length),
          b = list[j],
          d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        if (b.side === a.side || d > FRONT.range || Math.abs(a.y - b.y) > 0.6 * Math.abs(a.x - b.x)) continue;
        let open = true;
        for (let m = 1, n = Math.ceil(d / 600); m < n && open; m++) open = clear(a.x + ((b.x - a.x) * m) / n, a.y + ((b.y - a.y) * m) / n, a.z + ((b.z - a.z) * m) / n);
        if (!open) continue;
        a.foe = j;
        a.long = true;
        break;
      }
    });
  // Squadrons, each round a ship: most at the front.
  // (the outer ring is too far off for craft to show)
  const squads = [],
    fighting = list.map((s, i) => i).filter(i => i < inner && list[i].foe >= 0 && !list[i].long);
  for (let n = 0; n < craft && inner; ) {
    const size = 5 + Math.floor(random() * 8),
      ship = fighting.length && random() < 0.8 ? fighting[Math.floor(random() * fighting.length)] : Math.floor(random() * inner);
    squads.push({ ship, size, r: 500 + 1800 * random(), tilt: (random() - 0.5) * 0.9, turn: random() * TAU, rate: (random() < 0.5 ? -1 : 1) * (0.05 + 0.09 * random()), phase: random() * TAU });
    n += size;
  }
  return { spots, ships: list, squads };
}

// A layout made as if its ships were `k` times smaller, grown `k` times about the map's middle (cx, cy): a source whose
// ships are much longer than the base game's (Humanity's Retaliation) has its battle beyond as far off as it is larger, so
// it looks from the map as the base game's does, and no more of it comes near enough to need a model (sfbackdropart.js).
// What it draws is grown as much (SfBackdrop reads `scale`).
export function spreadBackdrop(laid, cx, cy, k) {
  if (!(k > 1)) return laid;
  const grow = o => {
    o.x = cx + (o.x - cx) * k;
    o.y = cy + (o.y - cy) * k;
    o.z *= k;
  };
  for (const s of laid.ships) {
    grow(s);
    s.length *= k;
    s.far *= k;
  }
  for (const p of laid.spots) grow(p);
  for (const q of laid.squads) q.r *= k;
  laid.scale = k;
  return laid;
}

const at = { x: 0, y: 0, z: 0 },
  to = { x: 0, y: 0, z: 0 };
export function shipAt(s, t, out) {
  const k = s.far * Math.sin(t * s.slow + s.phase);
  out.x = s.x + s.dx * k;
  out.y = s.y + s.dy * k;
  out.z = s.z + s.dz * k;
  return out;
}

// Whether anything within `r` of the line from a to b can be in the view. `sides`: its four side planes, facing in (none: all is).
export function inSides(sides, ax, ay, az, bx, by, bz, r) {
  if (sides)
    for (let i = 0; i < 4; i++) {
      const { normal: n, constant: c } = sides[i];
      if (n.x * ax + n.y * ay + n.z * az + c < -r && n.x * bx + n.y * by + n.z * bz + c < -r) return false;
    }
  return true;
}

export class SfBackdrop {
  // `glows`, `bolts` and `smoke`: the batches it draws with (render.js SpriteBatch and BoltBatch; smoke darkens what is behind
  // it). `tints`: each side's gun colour.
  constructor(laid, glows, bolts, tints, smoke) {
    this.smoke = smoke;
    this.seen = new Uint8Array(laid.spots.length).fill(2); // 0: not in view, 1: too far off for more than ships and bolts, 2: all of it
    this.laid = laid;
    this.glows = glows;
    this.bolts = bolts;
    this.tints = tints;
    this.booms = []; // the frame's explosions, for the page to draw as fire and smoke (sffx.js drawBlast)
  }

  // Draws it as it is at battle time `t` (seconds): only the fights in front of a viewer at `eye` who looks along `look`, and
  // of those only what can be within the view's four side planes `sides`. (Each reach below is the furthest that part is drawn.)
  frame(t, eye = null, look = null, sides = null) {
    const { ships, squads, spots } = this.laid,
      K = this.laid.scale || 1,
      glows = this.glows,
      bolts = this.bolts;
    glows.begin();
    bolts.begin();
    this.smoke.begin();
    this.booms.length = 0;
    if (eye)
      for (let i = 0; i < spots.length; i++) {
        const p = spots[i],
          x = p.x - eye.x,
          y = p.y - eye.y,
          z = p.z - eye.z;
        const d = Math.hypot(x, y, z);
        this.seen[i] = x * look.x + y * look.y + z * look.z < 0.25 * d - 5000 * K ? 0 : d > PLAIN * K ? 1 : 2;
      }
    for (let i = 0; i < ships.length; i++) {
      const s = ships[i],
        len = s.length;
      // (a shot from far behind a viewer may still come into view)
      if (!this.seen[s.spot] && !s.long) continue;
      shipAt(s, t, at);
      const x = at.x,
        y = at.y,
        z = at.z,
        back = len * 0.5,
        tint = s.side ? ENGINE_WARM : ENGINE_COOL;
      if (s.foe >= 0) this.fire(i, s, t, x, y, z, spots[s.spot], sides);
      if (!this.seen[s.spot] || !inSides(sides, x, y, z, x, y, z, len * (s.burns ? 1.6 : 0.6))) continue;
      glows.add(x - s.dx * back, y - s.dy * back, z - s.dz * back, len * 0.03, tint[0], tint[1], tint[2], 0.9);
      // fires along its hull
      for (let k = 0; k < s.burns; k++) {
        const on = (chance(i, k, 40) - 0.5) * len * 0.7,
          flicker = 0.75 + 0.25 * Math.sin(t * (5 + 4 * chance(i, k, 41)) + i);
        glows.add(x + s.dx * on, y + s.dy * on, z + len * 0.03, len * (0.035 + 0.04 * chance(i, k, 42)) * flicker, 1, 0.5, 0.16, 0.9 * flicker);
        if (!k && this.seen[s.spot] > 1) this.trail(i, s, t, x + s.dx * on, y + s.dy * on, z + len * 0.03);
      }
    }
    for (let i = 0; i < squads.length; i++) {
      const q = squads[i];
      if (this.seen[ships[q.ship].spot] < 2) continue;
      shipAt(ships[q.ship], t, at);
      if (!inSides(sides, at.x, at.y, at.z, at.x, at.y, at.z, q.r * 1.1 + 120 * K)) continue;
      const a = q.phase + q.rate * t,
        cosTurn = Math.cos(q.turn),
        sinTurn = Math.sin(q.turn);
      for (let k = 0; k < q.size; k++) {
        const b = a - Math.sign(q.rate) * (k * 70 * K) / q.r,
          u = Math.cos(b) * q.r,
          v = Math.sin(b) * q.r * 0.6,
          w = Math.sin(b + 1) * q.r * q.tilt * 0.5 + ((k % 3) - 1) * 45 * K;
        glows.add(at.x + u * cosTurn - v * sinTurn, at.y + u * sinTurn + v * cosTurn, at.z + w, 26 * K, 0.75, 0.85, 1, 0.55);
      }
    }
    for (let i = 0; i < spots.length; i++)
      if (this.seen[i] && !spots[i].formed) {
        const p = spots[i];
        this.blast(i, t, sides);
        if (this.seen[i] > 1 && inSides(sides, p.x, p.y, p.z, p.x, p.y, p.z, 3800 * K)) this.flak(i, t);
      }
    glows.end();
    this.smoke.end();
    bolts.end();
  }

  // Ship i's volleys at its foe: each bolt from where it is fired to where it lands, with a flash there.
  fire(i, s, t, x, y, z, spot, sides) {
    const foe = this.laid.ships[s.foe],
      K = this.laid.scale || 1,
      tint = this.tints[s.side];
    shipAt(foe, t, to);
    if (!inSides(sides, x, y, z, to.x, to.y, to.z, foe.length * 0.4 + 450 * K)) return;
    const dx = to.x - x,
      dy = to.y - y,
      dz = to.z - z,
      d = Math.hypot(dx, dy, dz) || 1;
    if (tint[3]) return this.fireStyled(i, s, t, x, y, z, spot, tint, foe, dx, dy, dz, d, K);
    const flight = d / (BOLT_SPEED * K),
      // how much of the time this part of the battle is firing: it comes and goes
      busy = spot ? 0.45 + 0.5 * (0.5 + 0.5 * Math.sin((t * TAU) / spot.busy + spot.turn)) : 0.3,
      // (the large ships' guns throw heavier bolts, and more of them)
      heavy = s.length > 1400 ? 1.6 : 1,
      // (those fired across the front are seen from much further off)
      wide = BOLT_WIDTH * K * heavy * (s.long ? 1.8 : 1),
      long = BOLT_LENGTH * K * heavy * (s.long ? 1.8 : 1),
      last = Math.floor(t / s.every);
    for (let turn = last; turn >= 0 && turn * s.every > t - s.every - flight - 2; turn--) {
      if (chance(i, turn) > busy * FIRE) continue;
      const from = (turn + 0.6 * chance(i, turn, 1)) * s.every,
        shots = 3 + Math.floor(4 * heavy * chance(i, turn, 2));
      for (let k = 0; k < shots; k++) {
        const age = t - from - k * 0.17;
        if (age < 0 || age > flight + 0.3) continue;
        const px = (chance(i, turn, 10 + k) - 0.5) * foe.length * 0.5,
          py = (chance(i, turn, 20 + k) - 0.5) * foe.length * 0.5,
          pz = (chance(i, turn, 30 + k) - 0.5) * foe.length * 0.15,
          ex = dx + px,
          ey = dy + py,
          ez = dz + pz;
        if (age <= flight) {
          const head = age / flight,
            tail = Math.max(0, head - long / d);
          this.bolts.add(x + ex * tail, y + ey * tail, z + ez * tail, x + ex * head, y + ey * head, z + ez * head, wide, tint[0], tint[1], tint[2]);
        } else {
          const fade = 1 - (age - flight) / 0.3;
          this.glows.add(x + ex, y + ey, z + ez, (90 + 70 * (1 - fade)) * heavy * K, 1, 0.75, 0.45, fade);
        }
      }
    }
  }

  // Ship i's volleys for a side whose guns are not lasers (its tint's fourth value: 1 shells and missiles, as the UNSC's
  // autocannons, MACs and missile pods; 2 plasma, as the Covenant's): what each volley is is chosen per volley.
  fireStyled(i, s, t, x, y, z, spot, tint, foe, dx, dy, dz, d, K) {
    const busy = spot ? 0.45 + 0.5 * (0.5 + 0.5 * Math.sin((t * TAU) / spot.busy + spot.turn)) : 0.3,
      heavy = s.length > 1400 ? 1.6 : 1,
      wide = BOLT_WIDTH * K * heavy * (s.long ? 1.8 : 1),
      long = BOLT_LENGTH * K * heavy * (s.long ? 1.8 : 1),
      plasma = tint[3] === 2,
      slowest = d / (BOLT_SPEED * K * 0.35),
      last = Math.floor(t / s.every),
      // a side at right angles to the line of fire, for the curving shots
      side = Math.hypot(dx, dy) || 1,
      sx = -dy / side,
      sy = dx / side;
    for (let turn = last; turn >= 0 && turn * s.every > t - s.every - slowest - 2; turn--) {
      if (chance(i, turn) > busy * FIRE) continue;
      const from = (turn + 0.6 * chance(i, turn, 1)) * s.every,
        pick = chance(i, turn, 3);
      // what this volley is: its shots, the time between them, its speed (of BOLT_SPEED) and how far it curves
      let kind, shots, gap, speed, arc;
      if (plasma) {
        if (heavy > 1 && pick < 0.1) [kind, shots, gap, speed, arc] = ['beam', 1, 0, 6, 0];
        else if (heavy > 1 && pick < 0.32) [kind, shots, gap, speed, arc] = ['torpedo', 1 + Math.floor(3 * chance(i, turn, 2)), 0.5, 0.35, 0.18];
        else [kind, shots, gap, speed, arc] = ['plasma', 2 + Math.floor(3 * heavy * chance(i, turn, 2)), 0.32, 0.55, 0];
      } else if (heavy > 1 && pick < 0.26) [kind, shots, gap, speed, arc] = ['mac', 1, 0, 1.3, 0];
      else if (pick < 0.5) [kind, shots, gap, speed, arc] = ['missile', 4 + Math.floor(5 * chance(i, turn, 2)), 0.12, 0.6, 0.12];
      else [kind, shots, gap, speed, arc] = ['gun', 10 + Math.floor(8 * heavy * chance(i, turn, 2)), 0.055, 1.5, 0];
      const flight = d / (BOLT_SPEED * K * speed),
        hk = heavy * K,
        // how long what it leaves stays: a beam burns on, and a shell's whole path glows for a moment
        after = kind === 'beam' ? BEAM : kind === 'mac' ? 0.7 : 0.4;
      for (let k = 0; k < shots; k++) {
        const age = t - from - k * gap;
        if (age < 0 || age > flight + after) continue;
        const spread = kind === 'gun' ? 0.2 : 0.5,
          ex = dx + (chance(i, turn, 10 + k) - 0.5) * foe.length * spread,
          ey = dy + (chance(i, turn, 20 + k) - 0.5) * foe.length * spread,
          ez = dz + (chance(i, turn, 30 + k) - 0.5) * foe.length * 0.15,
          bend = arc * d * (chance(i, turn, 40 + k) - 0.5) * 2;
        // where the shot is at share h of its flight (a curving one bows out to one side and back)
        const at = h => {
          const b = Math.sin(Math.PI * h) * bend;
          return [x + ex * h + sx * b, y + ey * h + sy * b, z + ez * h + b * 0.3];
        };
        // a line along its path from share h0 to h1, in pieces if it curves
        const line = (h0, h1, width, r, g, b, pieces = 1) => {
          let [ax, ay, az] = at(h0);
          for (let q = 1; q <= pieces; q++) {
            const k1 = q / pieces,
              [bx, by, bz] = at(h0 + (h1 - h0) * k1),
              lx = pieces > 1 ? (bx - ax) * 0.16 : 0,
              ly = pieces > 1 ? (by - ay) * 0.16 : 0,
              lz = pieces > 1 ? (bz - az) * 0.16 : 0,
              // (a trail is brightest at its head)
              lit = pieces > 1 ? 0.25 + 0.75 * k1 : 1;
            this.bolts.add(ax - lx, ay - ly, az - lz, bx + lx, by + ly, bz + lz, width * lit, r * lit, g * lit, b * lit);
            ax = bx;
            ay = by;
            az = bz;
          }
        };
        if (age > flight) {
          const fade = 1 - (age - flight) / after,
            [hx, hy, hz] = at(1),
            big = kind === 'mac' ? 3 : kind === 'torpedo' ? 2.6 : kind === 'beam' ? 1.8 : kind === 'gun' ? 0.4 : 1;
          if (kind === 'mac') line(0, 1, wide * 0.7 * fade, fade, 0.75 * fade, 0.38 * fade);
          else if (kind === 'beam') line(0, 1, wide * 2.2 * Math.min(1, fade * 3), 0.7, 0.5, 1);
          if (plasma) this.glows.add(hx, hy, hz, (100 + 80 * (1 - fade)) * hk * big, Math.min(1, tint[0] + 0.25), Math.min(1, tint[1] + 0.15), 1, fade);
          else this.glows.add(hx, hy, hz, (90 + 70 * (1 - fade)) * hk * big, 1, 0.72, 0.36, fade);
          continue;
        }
        const head = age / flight,
          [hx, hy, hz] = at(head),
          back = length => Math.max(0, head - length / d);
        // (the guns' own light, as the heavy ones fire)
        if ((kind === 'mac' || kind === 'torpedo' || kind === 'beam') && age < 0.3) this.glows.add(x, y, z, 260 * hk * (1 - age / 0.3), plasma ? tint[0] : 1, plasma ? tint[1] : 0.7, plasma ? 1 : 0.32, 1);
        // a stream of short, thin tracers, each white hot at its head
        if (kind === 'gun') {
          line(back(long * 0.42), head, wide * 0.5, tint[0], tint[1], tint[2]);
          line(back(long * 0.24), head, wide * 0.3, 1, 0.92, 0.72);
        }
        // one heavy slug on a line of light
        else if (kind === 'mac') line(back(long * 4), head, wide * 1.2, 1, 0.85, 0.5);
        else if (kind === 'beam') line(0, head, wide * 2.2, 0.7, 0.5, 1);
        // a motor's spark on a long pale trail
        else if (kind === 'missile') {
          this.glows.add(hx, hy, hz, 26 * hk, 1, 0.8, 0.5, 1);
          line(back(900 * K), head, wide * 0.32, 0.6, 0.55, 0.72, 4);
        }
        // a bright ember on a violet trail
        else if (kind === 'torpedo') {
          this.glows.add(hx, hy, hz, 95 * hk, 0.85, 0.45, 1, 1);
          line(back(1100 * K), head, wide * 0.55, 0.6, 0.25, 1, 5);
        } else {
          // a bolt of plasma
          this.glows.add(hx, hy, hz, 34 * hk, tint[0], tint[1], tint[2], 0.8);
          line(back(long * 0.45), head, wide * 0.85, tint[0], tint[1], tint[2]);
        }
      }
    }
  }

  // The smoke of the fire at (x, y, z) on ship i: it drifts astern and up, and thins as it spreads.
  trail(i, s, t, x, y, z) {
    const life = 16,
      puffs = 9;
    for (let k = 0; k < puffs; k++) {
      const turn = t / life + k / puffs,
        age = turn - Math.floor(turn),
        n = Math.floor(turn) * puffs + k,
        back = age * s.length * 0.75,
        wide = s.length * 0.09 * age,
        thick = 0.75 * Math.min(1, age * 8) * (1 - age) ** 1.3;
      this.smoke.add(
        x - s.dx * back + (chance(i, n, 50) - 0.5) * wide * 2,
        y - s.dy * back + (chance(i, n, 51) - 0.5) * wide * 2,
        z + age * s.length * 0.1 + (chance(i, n, 52) - 0.5) * wide,
        s.length * (0.03 + 0.1 * age),
        0.8,
        0.9,
        1,
        thick
      );
    }
  }

  // Flak bursts in fight i: a flash, and a dark puff that hangs a while.
  flak(i, t) {
    const p = this.laid.spots[i],
      K = this.laid.scale || 1;
    for (let k = 0; k < FLAK; k++) {
      const every = 2.2 + 2.6 * chance(i, k, 60),
        turn = Math.floor(t / every + k / FLAK),
        age = (t / every + k / FLAK - turn) * every,
        x = p.x + (chance(i, turn, 61 + k) - 0.5) * 4200 * K,
        y = p.y + (chance(i, turn, 71 + k) - 0.5) * 4200 * K,
        z = p.z + (chance(i, turn, 81 + k) - 0.5) * 1800 * K;
      if (age < 0.22) this.glows.add(x, y, z, (130 + 300 * age) * K, 1, 0.72, 0.4, 1 - age / 0.22);
      this.smoke.add(x, y, z, (70 + 45 * age) * K, 0.85, 0.92, 1, 0.6 * Math.max(0, 1 - age / every));
    }
  }

  // The explosions of hot spot i: every so often one of its ships is hit hard.
  blast(i, t, sides) {
    const every = 8 + 14 * chance(i, 0, 5),
      turn = Math.floor(t / every),
      age = t - (turn + 0.5 * chance(i, turn, 6)) * every,
      life = 3.2;
    if (age < 0 || age >= life) return;
    const p = this.laid.spots[i],
      s = this.laid.ships[p.first + Math.floor(chance(i, turn, 7) * p.count)];
    if (!s) return;
    shipAt(s, t, at);
    if (!inSides(sides, at.x, at.y, at.z, at.x, at.y, at.z, s.length * 1.5)) return;
    const off = (chance(i, turn, 8) - 0.5) * s.length * 0.7,
      x = at.x + s.dx * off,
      y = at.y + s.dy * off,
      z = at.z + s.dz * off,
      size = s.length * (0.16 + 0.14 * chance(i, turn, 9));
    // (a short light over it all; the fire itself is ragged, and burns out into smoke)
    if (age < 0.5) this.glows.add(x, y, z, size * 2.2, 1, 0.7, 0.4, 0.7 * (1 - age / 0.5) ** 2);
    this.booms.push({ x, y, z, size, big: false, seed: (i * 977 + turn * 131) % 1000003, age, life });
  }
}
const ENGINE_WARM = [1, 0.62, 0.38],
  ENGINE_COOL = [0.5, 0.75, 1];
