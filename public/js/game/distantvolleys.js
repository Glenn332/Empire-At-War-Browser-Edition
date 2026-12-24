// What the ships of a distant battle (distantbattle.js) fire at each other: every shot from where it was fired to where it
// lands, and a light there.
import { chance, shipAt } from './distantplan.js';

const TURN = Math.PI * 2;
const SPEED = 2600; // of a shot, and its length and width, before its kind changes them
const LONG = 420;
const WIDE = 16;
const HEAVY = { from: 1400, factor: 1.6 }; // ships from this length have heavier guns, and more of them
const FAR_SHOT = 1.8; // shots across a front are larger, as they are seen from farther away
const MUZZLE_TIME = 0.3;
const TRAIL_OVERLAP = 0.16; // the pieces of a curved line reach into each other
const FIRE_LIGHT = [1, 0.75, 0.45];
const PLASMA_LIGHT = [0.75, 0.55, 1];

// The kinds of volley a side fires. A ship takes the first one whose `below` is over a number from 0 to 1.
//   largeOnly  only ships with heavy guns
//   bolts, more  at least so many shots and up to so many more; with isHeavier, large ships fire more of those
//   gap, speed  seconds between two shots, and their speed
//   curve  how far a shot swings out on its way, as a share of the way
//   scatter  how far apart they land, as a share of the ship they hit
//   lines  what is drawn behind the head: length, width, color (none: the side's own), pieces for a curved one that thins out
//   ember  the glow at its head
//   muzzle  the light at the gun
//   linger  seconds the light where it lands stays, and hit how large that is
//   path  the line that stays from the gun to where it landed: it fades, or burns on for as long
export const VOLLEYS = {
  Lasers: [{ below: 1, bolts: 3, more: 4, isHeavier: true, gap: 0.17, speed: 1, lines: [{ long: 1, wide: 1 }], linger: 0.3, hit: 1 }],
  Shells: [
    {
      below: 0.26,
      largeOnly: true,
      bolts: 1,
      speed: 1.3,
      lines: [{ long: 4, wide: 1.2, color: [1, 0.85, 0.5] }],
      muzzle: { size: 260, color: [1, 0.7, 0.32] },
      linger: 0.7,
      hit: 3,
      path: { wide: 0.7, color: [1, 0.75, 0.38], burns: false }
    },
    {
      below: 0.5,
      bolts: 4,
      more: 5,
      gap: 0.12,
      speed: 0.6,
      curve: 0.12,
      lines: [{ far: 900, wide: 0.32, color: [0.6, 0.55, 0.72], pieces: 4 }],
      ember: { size: 26, color: [1, 0.8, 0.5], strength: 1 },
      linger: 0.4,
      hit: 1
    },
    {
      below: 1,
      bolts: 10,
      more: 8,
      isHeavier: true,
      gap: 0.055,
      speed: 1.5,
      scatter: 0.2,
      lines: [{ long: 0.42, wide: 0.5 }, { long: 0.24, wide: 0.3, color: [1, 0.92, 0.72] }],
      linger: 0.4,
      hit: 0.4
    }
  ],
  Plasma: [
    {
      below: 0.1,
      largeOnly: true,
      bolts: 1,
      speed: 6,
      lines: [{ long: Infinity, wide: 2.2, color: [0.7, 0.5, 1] }],
      muzzle: { size: 260 },
      light: PLASMA_LIGHT,
      linger: 1.1,
      hit: 1.8,
      path: { wide: 2.2, color: [0.7, 0.5, 1], burns: true }
    },
    {
      below: 0.32,
      largeOnly: true,
      bolts: 1,
      more: 3,
      gap: 0.5,
      speed: 0.35,
      curve: 0.18,
      lines: [{ far: 1100, wide: 0.55, color: [0.6, 0.25, 1], pieces: 5 }],
      ember: { size: 95, color: [0.85, 0.45, 1], strength: 1 },
      muzzle: { size: 260 },
      light: PLASMA_LIGHT,
      linger: 0.4,
      hit: 2.6
    },
    {
      below: 1,
      bolts: 2,
      more: 3,
      isHeavier: true,
      gap: 0.32,
      speed: 0.55,
      lines: [{ long: 0.45, wide: 0.85 }],
      ember: { size: 34, strength: 0.8 },
      light: PLASMA_LIGHT,
      linger: 0.4,
      hit: 1
    }
  ]
};
const slowestOf = kinds => Math.min(...kinds.map(({ speed }) => speed));

const from = { x: 0, y: 0, z: 0 };
const aim = { x: 0, y: 0, z: 0 };
const tail = { x: 0, y: 0, z: 0 };
const head = { x: 0, y: 0, z: 0 };
// one shot's way: where it starts, what it goes along, and how far it swings to a side
const way = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, sideX: 0, sideY: 0, swing: 0 };

function placeOn(share, out) {
  const swing = way.swing && Math.sin(Math.PI * share) * way.swing;
  out.x = way.x + way.dx * share + way.sideX * swing;
  out.y = way.y + way.dy * share + way.sideY * swing;
  out.z = way.z + way.dz * share + 0.3 * swing;
  return out;
}

// A line on the way from one share of it to another. In pieces it follows a curve and is brightest at its end.
function drawLine(lights, start, end, wide, color, strength = 1, pieces = 1) {
  placeOn(start, tail);
  for (let piece = 1; piece <= pieces; piece++) {
    const share = piece / pieces,
      lit = strength * (pieces > 1 ? 0.25 + 0.75 * share : 1),
      over = pieces > 1 ? TRAIL_OVERLAP : 0;
    placeOn(start + (end - start) * share, head);
    const ox = (head.x - tail.x) * over,
      oy = (head.y - tail.y) * over,
      oz = (head.z - tail.z) * over;
    lights.bolt(tail.x - ox, tail.y - oy, tail.z - oz, head.x + ox, head.y + oy, head.z + oz, wide * (pieces > 1 ? lit : 1), color, lit);
    tail.x = head.x;
    tail.y = head.y;
    tail.z = head.z;
  }
}

function glowAt(lights, at, size, [r, g, b], strength) {
  lights.glow(at.x, at.y, at.z, size, r, g, b, strength);
}

// The volleys a ship has under way at its foe.
export function drawVolleys(lights, number, ship, time) {
  const { plan, looks, view } = lights,
    { spread, fights } = plan,
    { color, kinds } = looks[ship.side],
    foe = plan.ships[ship.foe],
    fight = fights[ship.fight];
  shipAt(ship, time, from);
  shipAt(foe, time, aim);
  if (!view.seesLine(from, aim, foe.length * 0.4 + 450 * spread)) return;
  const isLarge = ship.length > HEAVY.from * spread,
    size = (isLarge ? HEAVY.factor : 1) * spread,
    away = Math.hypot(aim.x - from.x, aim.y - from.y, aim.z - from.z) || 1,
    longest = away / (SPEED * spread * slowestOf(kinds)),
    // the fight is hot at times and calm at others
    share = 0.7 * (0.7 + 0.25 * Math.sin((time * TURN) / fight.rhythm + fight.phase)),
    now = Math.floor(time / ship.every),
    gun = { number, foe, color, size, away, spread, drawn: ship.isLongShot ? FAR_SHOT : 1 };
  for (let turn = now; turn >= 0 && turn * ship.every > time - ship.every - longest - 3; turn--) {
    if (chance(number, turn) > share) continue;
    const pick = chance(number, turn, 3),
      kind = kinds.find(({ below, largeOnly }) => pick <= below && (isLarge || !largeOnly)),
      age = time - (turn + 0.6 * chance(number, turn, 1)) * ship.every,
      more = (kind.more || 0) * (kind.isHeavier && isLarge ? HEAVY.factor : 1),
      bolts = kind.bolts + Math.floor(more * chance(number, turn, 2));
    for (let index = 0; index < bolts; index++) drawShot(lights, kind, gun, turn, index, age - index * (kind.gap || 0));
  }
}

function aimShot(kind, { number, foe, away }, turn, index) {
  const scatter = kind.scatter ?? 0.5,
    dx = aim.x - from.x,
    dy = aim.y - from.y,
    flat = Math.hypot(dx, dy) || 1;
  way.x = from.x;
  way.y = from.y;
  way.z = from.z;
  way.dx = dx + (chance(number, turn, 10 + index) - 0.5) * foe.length * scatter;
  way.dy = dy + (chance(number, turn, 40 + index) - 0.5) * foe.length * scatter;
  way.dz = aim.z - from.z + (chance(number, turn, 70 + index) - 0.5) * foe.length * 0.15;
  way.sideX = -dy / flat;
  way.sideY = dx / flat;
  way.swing = kind.curve ? kind.curve * away * 2 * (chance(number, turn, 100 + index) - 0.5) : 0;
}

function drawShot(lights, kind, gun, turn, index, age) {
  const { size, away, spread, color, drawn } = gun,
    flight = away / (SPEED * spread * kind.speed);
  if (age < 0 || age > flight + kind.linger) return;
  aimShot(kind, gun, turn, index);
  if (age > flight) return drawHit(lights, kind, gun, 1 - (age - flight) / kind.linger);
  const share = age / flight,
    { ember, muzzle } = kind;
  if (muzzle && age < MUZZLE_TIME) glowAt(lights, from, muzzle.size * size * (1 - age / MUZZLE_TIME), muzzle.color || color, 1);
  for (const line of kind.lines) {
    const long = line.far ? line.far * spread : line.long * LONG * size * drawn;
    drawLine(lights, Math.max(0, share - long / away), share, line.wide * WIDE * size * drawn, line.color || color, 1, line.pieces);
  }
  if (ember) glowAt(lights, placeOn(share, head), ember.size * size, ember.color || color, ember.strength);
}

function drawHit(lights, { path, light, hit }, { size, drawn }, left) {
  if (path) {
    const width = path.wide * WIDE * size * drawn;
    drawLine(lights, 0, 1, width * (path.burns ? Math.min(1, left * 3) : left), path.color, path.burns ? 1 : left);
  }
  glowAt(lights, placeOn(1, head), (light ? 180 - 80 * left : 160 - 70 * left) * size * hit, light || FIRE_LIGHT, left);
}
