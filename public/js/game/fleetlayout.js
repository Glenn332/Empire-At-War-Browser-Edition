// The fleet formation a side's ships take at the start of a campaign space battle or an Instant Battle, and that a
// computer player's call-in takes (World.reinforceStep). It has no page code and no tie to the battle, so the battle
// thread loads it for the call-ins without the campaign battle module.
import { db } from '../gamedata.js';
import { getModelData, buildModel } from '../model.js';

const CLASS = s => {
  const v = String(s || '').toLowerCase();
  return v.startsWith('fighter')
    ? 0
    : v.startsWith('bomber')
      ? 1
      : v.startsWith('transport')
        ? 2
        : v.startsWith('corvette')
          ? 3
          : v.startsWith('frigate')
            ? 4
            : v.startsWith('super')
              ? 6
              : v.startsWith('capital')
                ? 5
                : 4;
};
export function shipClass(t) {
  if (t.has('Ship_Class')) return CLASS(t.str('Ship_Class'));
  const f = db.type(t.list('Squadron_Units')[0]);
  return f ? (f.has('Ship_Class') ? CLASS(f.str('Ship_Class')) : 0) : 4;
}

const extents = new Map();
function extentOf(t) {
  if (extents.has(t)) return extents.get(t);
  let e = { along: 30, across: 30 };
  const m = getModelData(t.str('Space_Model_Name'));
  if (m) {
    const box = buildModel(m, { headless: true }).box,
      k = t.num('Scale_Factor', 1);
    e = { along: box.max.x * k, across: box.max.y * k };
    extents.set(t, e);
  }
  return e;
}
function groupSize(list) {
  let a = 0,
    b = 0;
  for (const u of list) {
    const t = u.type,
      members = t.has('Space_Model_Name') ? [] : t.list('Squadron_Units');
    if (!members.length) {
      const e = extentOf(t);
      b = Math.max(b, e.along);
      a = Math.max(a, e.across);
      continue;
    }
    const offsets = t.tuples('Squadron_Offsets').map(o => o.map(parseFloat));
    let x0 = 0,
      x1 = 0,
      y0 = 0,
      y1 = 0;
    members.forEach((n, i) => {
      const f = db.type(n);
      if (!f) return;
      const e = extentOf(f),
        o = offsets[i] || [0, 0];
      x0 = Math.min(x0, o[0] - e.across);
      x1 = Math.max(x1, o[0] + e.across);
      y0 = Math.min(y0, (o[1] || 0) - e.along);
      y1 = Math.max(y1, (o[1] || 0) + e.along);
    });
    b = Math.max(b, (x1 - x0) / 2);
    a = Math.max(a, (y1 - y0) / 2);
  }
  return [a * 2, b * 2, 0];
}

// Full size of one ship or squadron from its model box: [length, beam, 0].
// Space models run nose to tail along their Y axis, so `across` above is the length.
export const footprint = t => groupSize([{ type: t }]);

// The gap kept between two neighbouring ships: a share of the longer one, so Star Destroyers keep more room between
// them than corvettes do, and some room however small.
const gapFor = (p, q) => Math.max(GAP_MIN, GAP_SHARE * 2 * Math.max(p.a, q.a));
const GAP_MIN = 40,
  GAP_SHARE = 0.2,
  // A ship stands at least this share of its length wide beside its neighbours, so needle-thin hulls seen from
  // above are not packed into a wall.
  WIDE = 0.3,
  // How much wider than deep the core of the fleet is.
  ASPECT = 2.5;

// A ship's hull seen from above, from the whole box of its model: a, half its length; b, half its beam; and how far
// the middle of the hull is from the ship's origin, ahead along its heading and aside to its left. The sim turns a
// model by its heading plus a right angle, so the nose points along the model's -Y axis and its left side along +X.
// Many models have their origin well off the middle of the hull (the Star Destroyer's is 113 behind it). A squadron, or
// a ship whose model is not loaded, takes its footprint round its origin.
const hulls = new Map();
function hull(t) {
  if (hulls.has(t)) return hulls.get(t);
  const m = getModelData(t.str('Space_Model_Name'));
  if (!m) {
    const [len, beam] = footprint(t);
    return { a: len / 2, b: beam / 2, ahead: 0, aside: 0 };
  }
  const { min, max } = buildModel(m, { headless: true }).box,
    k = t.num('Scale_Factor', 1),
    h = { a: ((max.y - min.y) * k) / 2, b: ((max.x - min.x) * k) / 2, ahead: (-(max.y + min.y) * k) / 2, aside: ((max.x + min.x) * k) / 2 };
  hulls.set(t, h);
  return h;
}

// Each unit with the room it takes, seen from above and placed by the middle of its hull: a, half its length (along
// the heading), and b, half its room across: its beam, or WIDE of its length if that is more.
function boxes(list) {
  return list.map(u => {
    const h = hull(u.type);
    return { u, h, a: h.a, b: Math.max(h.b, WIDE * h.a), along: 0, left: 0 };
  });
}
const bigFirst = list =>
  list
    .map((s, i) => [s, i])
    .sort((p, q) => q[0].a * q[0].b - p[0].a * p[0].b || p[1] - q[1])
    .map(p => p[0]);

// Which ship of an odd number goes in the middle, the rest pairing off in order: the first of a type there is an odd
// number of, so that ships of one type stand opposite each other.
function middleOf(list) {
  const count = new Map();
  for (const s of list) count.set(s.u.type, (count.get(s.u.type) || 0) + 1);
  return Math.max(
    0,
    list.findIndex(s => count.get(s.u.type) % 2)
  );
}

// Ships of one line across the heading, in pairs out from the middle in the order of the list (a lone one of an odd
// number in the middle), each beside the next with the gap between them, the line centred on `left` 0.
function line(list, along) {
  const rest = list.slice(),
    order = rest.length % 2 ? rest.splice(middleOf(rest), 1) : [];
  for (let i = 0; i < rest.length; i += 2) order.unshift(rest[i]), order.push(rest[i + 1]);
  let left = 0;
  order.forEach((s, i) => {
    if (i) left += order[i - 1].b + gapFor(order[i - 1], s) + s.b;
    s.left = left;
    s.along = along;
  });
  const mid = (order[0].left - order[0].b + order.at(-1).left + order.at(-1).b) / 2;
  for (const s of order) s.left -= mid;
}

// The core of the fleet: lines across the heading, the ships shared out among them as evenly as they go, the biggest
// in the front line and in the middle of each. Each line stands in the gaps of the line ahead: one with an odd number
// of ships behind an even one does so centred, and one with an odd or even number alike is moved half a place aside.
// The block is about ASPECT times wider than it is deep and centred on the anchor along the heading.
function core(list) {
  const n = list.length,
    across = list.reduce((s, q) => s + 2 * q.b + gapFor(q, q), 0) / n,
    deep = list.reduce((s, q) => s + 2 * q.a + gapFor(q, q), 0) / n;
  const rows = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * across) / (ASPECT * deep)))));
  const lines = [];
  for (let k = 0, r = 0; r < rows; r++) {
    const take = Math.floor(n / rows) + (r < n % rows ? 1 : 0);
    lines.push(list.slice(k, k + take));
    k += take;
  }
  let along = 0,
    shift = 0;
  lines.forEach((ships, i) => {
    if (i) {
      const ahead = lines[i - 1],
        aA = Math.max(...ahead.map(s => s.a)),
        aB = Math.max(...ships.map(s => s.a));
      along -= aA + aB + gapFor({ a: aA }, { a: aB });
    }
    line(ships, along);
    if (i && ships.length % 2 === lines[i - 1].length % 2) {
      const ahead = lines[i - 1],
        half = ahead.length > 1 ? (Math.max(...ahead.map(s => s.left)) - Math.min(...ahead.map(s => s.left))) / (ahead.length - 1) / 2 : 0;
      shift += shift > 0 ? -half : half;
    }
    for (const s of ships) s.left += shift;
  });
  const front = Math.max(...list.map(s => s.along + s.a)),
    back = Math.min(...list.map(s => s.along - s.a));
  for (const s of list) s.along -= (front + back) / 2;
}

// The bounds of what has been placed: front and back along the heading, and the half width across it.
function bounds(list) {
  return {
    front: Math.max(...list.map(s => s.along + s.a)),
    back: Math.min(...list.map(s => s.along - s.a)),
    side: Math.max(...list.map(s => Math.abs(s.left) + s.b))
  };
}

// The screen: escorts round the front and both flanks of what is inside, in a U. The biggest go first: one of an odd
// number straight ahead, then pairs mirrored across the heading, out along the front edge and back along the flanks
// as far as the back of the core. A U that is full starts another outside it.
function screen(list, inside, back) {
  const rest = list.slice();
  for (let layer = 0; rest.length; layer++) {
    const b = bounds(inside),
      big = rest[0],
      edge = b.front + gapFor(big, big) + big.a,
      flank = b.side + gapFor(big, big) + big.b,
      placed = [];
    let last = null;
    if (!layer && rest.length % 2) {
      last = rest.splice(middleOf(rest), 1)[0];
      last.along = edge;
      last.left = 0;
      placed.push(last);
    }
    while (rest.length >= 2) {
      const [p, q] = rest,
        s = { a: Math.max(p.a, q.a), b: Math.max(p.b, q.b) };
      const front = !last || last.along === edge;
      let along = edge,
        side = last ? last.left + last.b + gapFor(last, s) + s.b : s.b + gapFor(s, s) / 2;
      if (!front || side > flank) {
        along = (front ? edge - last.a : last.along - last.a) - gapFor(last, s) - s.a;
        side = flank;
        if (along - s.a < back && placed.length) break;
      }
      rest.splice(0, 2);
      p.along = q.along = along;
      p.left = side;
      q.left = -side;
      last = { along, left: side, a: s.a, b: s.b };
      placed.push(p, q);
    }
    inside = [...inside, ...placed];
  }
  return inside;
}

// Lines ahead of everything else, centred, as wide as what is behind them; a line that is full starts another ahead.
function lead(list, inside) {
  let rest = list.slice();
  while (rest.length) {
    const b = bounds(inside),
      width = Math.max(2 * b.side, 2 * rest[0].b);
    const take = [];
    let w = 0;
    for (const s of rest) {
      const add = (take.length ? gapFor(take.at(-1), s) : 0) + 2 * s.b;
      if (take.length && w + add > width) break;
      take.push(s);
      w += add;
    }
    rest = rest.slice(take.length);
    const a = Math.max(...take.map(s => s.a));
    line(take, b.front + gapFor({ a }, { a }) + a);
    inside = [...inside, ...take];
  }
  return inside;
}

// Rows behind everything else, centred: at least two to a row, about the square root of their number.
function rear(list, inside) {
  const per = Math.max(2, Math.ceil(Math.sqrt(list.length)));
  for (let k = 0; k < list.length; k += per) {
    const take = list.slice(k, k + per),
      a = Math.max(...take.map(s => s.a)),
      b = bounds(inside);
    line(take, b.back - gapFor({ a }, { a }) - a);
    inside = [...inside, ...take];
  }
  return inside;
}

// The fleet formation round `at`, facing `facing`. Ships go into groups by Ship_Class: super capitals and capital ships;
// frigates and corvettes; fighters and bombers; transports. The first group present of the first three is the core,
// centred on `at`. The frigates and corvettes, when not the core, screen it; fighters and bombers, when not the core,
// lead ahead of everything; transports follow behind. Returns a spot for each unit: { u, x, y }.
export function arrange(units, at, facing) {
  if (!units.length) return [];
  const cls = u => shipClass(u.type);
  const groups = [
    bigFirst(boxes(units.filter(u => cls(u) >= 5))),
    bigFirst(boxes(units.filter(u => cls(u) === 3 || cls(u) === 4))),
    bigFirst(boxes(units.filter(u => cls(u) <= 1)))
  ];
  const transports = bigFirst(boxes(units.filter(u => cls(u) === 2)));
  const first = groups.findIndex(g => g.length);
  let inside;
  if (first < 0) {
    core(transports);
    inside = transports;
  } else {
    core(groups[first]);
    inside = groups[first];
    const back = bounds(inside).back;
    if (first < 1 && groups[1].length) inside = screen(groups[1], inside, back);
    if (first < 2 && groups[2].length) inside = lead(groups[2], inside);
    if (transports.length) inside = rear(transports, inside);
  }
  const fx = Math.cos(facing),
    fy = Math.sin(facing);
  return inside.map(s => {
    const along = s.along - s.h.ahead,
      left = s.left - s.h.aside;
    return { u: s.u, x: at.x + fx * along - fy * left, y: at.y + fy * along + fx * left };
  });
}
