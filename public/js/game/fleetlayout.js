// The fleet formation a side's ships take at the start of a campaign space battle or an Instant Battle, and that a
// computer player's call-in takes (World.reinforceStep). It has no page code and no tie to the battle, so the battle
// thread loads it for the call-ins without the campaign battle module.
//
// The formation follows what each ship is for in the game data. A ship's CategoryMask names what it is built to fight
// (AntiFighter, AntiBomber, AntiCorvette, AntiFrigate, AntiCapital, AntiSuper), and the game's default targeting
// priority sets (SpaceUnitTargetingPriorities.xml) make each class go first for what it beats: fighters for
// transports and bombers, bombers for capital ships, corvettes for transports, bombers and fighters, frigates for
// transports, bombers and corvettes, capital ships for frigates and then capital ships. Idle ships hardly move by
// themselves (base frigates have no Idle_Chase_Range, corvettes 400), so where a ship starts decides what it can shoot
// and what it covers when the enemy comes. So:
// - Capital ships stand in front, in rows across the heading. The enemy's capital ships go for frigates first and its
//   frigates for corvettes and bombers, so the front draws the least of the enemy's heavy fire, and capital ships are
//   the toughest. Ships of the line at least half as long as the longest stand in the rows too: frigates fill the
//   wings of a row the capital ships leave room in, else stand in a row behind.
// - The small ships stand on the flanks of the ships of the line, in columns beside them from their bows back, shared
//   out so that every ship of the line has some: the escorts (ships built against fighters or bombers and not against
//   frigates or capital ships) nearest the bows, since bombers go for capital ships, then the light warships. None
//   hides behind the line, where its guns would reach nothing.
// - A ship whose guns reach further than those of the front's toughest ship stands back by the difference: its guns
//   still reach what the front engages, from out of that enemy's reach.
// - Fighters lead, to meet enemy bombers before they reach the line. Bombers, which enemy fighters and corvettes hunt,
//   wait behind the front line. Transports, which nearly every priority set takes first, go behind everything, with
//   the small ships the line has no room for beside them.
// - The line is no wider than the guns of its front can cover, so a ship on the wing still reaches what is straight
//   ahead of the middle.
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
  // The battle line reaches at most this share of the reach of its toughest ship's guns to each side of the middle,
  // so a ship on the wing still reaches a target four fifths of that reach straight ahead of the middle.
  SPREAD = 0.6,
  // A fleet too big for that widens its line rather than be more than half as deep as it is wide.
  ASPECT = 2,
  // A ship of the line at least this share of the longest one's length stands in the line; a smaller one stands on its
  // flanks with the escorts.
  HEAVY = 0.5,
  EPS = 1e-6;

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

// What a unit is for.
const LINE = 0,
  ESCORT = 1,
  FIGHTER = 2,
  BOMBER = 3,
  REAR = 4;
// An escort is built against fighters or bombers and not against frigates, capital ships or super weapons.
const CRAFT_ROLES = ['ANTIFIGHTER', 'ANTIBOMBER'],
  HEAVY_ROLES = ['ANTIFRIGATE', 'ANTICAPITAL', 'ANTISUPER'];

// A squadron is what its fighters are.
const body = t => (t.has('Space_Model_Name') || !t.has('Squadron_Units') ? t : db.type(t.list('Squadron_Units')[0]) || t);

// How far a unit's guns reach, as the sim takes it (its engage range): Targeting_Max_Attack_Distance, else the
// farthest of 800 and its hardpoint weapons. Nothing for a unit with no weapon.
function reachOf(t) {
  const ranges = t
    .list('HardPoints')
    .map(n => db.hardpoint(n))
    .filter(h => h && db.type(h.str('Fire_Projectile_Type')))
    .map(h => h.num('Fire_Range_Distance', 0));
  if (!ranges.length && !db.type(t.list('Projectile_Types')[0])) return 0;
  return t.num('Targeting_Max_Attack_Distance', 0) || Math.max(800, ...ranges);
}

// Which rank of the battle line a ship stands in, by the category the enemy's targeting sees: capital ships and super
// weapons, then frigates, then corvettes. A ship with none of those goes by its Ship_Class.
function rankOf(t) {
  const c = t.ownCategories();
  if (c.has('CAPITAL') || c.has('SUPER')) return 0;
  if (c.has('FRIGATE')) return 1;
  if (c.has('CORVETTE')) return 2;
  const k = shipClass(t);
  return k >= 5 ? 0 : k === 4 ? 1 : 2;
}

const roles = new Map();
function roleOf(t) {
  let r = roles.get(t);
  if (r) return r;
  const k = shipClass(t),
    b = body(t),
    reach = reachOf(b),
    c = b.ownCategories(),
    escort = CRAFT_ROLES.some(n => c.has(n)) && !HEAVY_ROLES.some(n => c.has(n));
  r = {
    role: k === 0 ? FIGHTER : k === 1 ? BOMBER : k === 2 || !reach ? REAR : escort ? ESCORT : LINE,
    reach,
    tough: b.num('Tactical_Health', 0) + b.num('Shield_Points', 0),
    rank: rankOf(b)
  };
  roles.set(t, r);
  return r;
}

// Each unit with the room it takes, seen from above and placed by the middle of its hull: a, half its length (along
// the heading), and b, half its room across: its beam, or WIDE of its length if that is more.
function boxes(list) {
  return list.map((u, i) => {
    const h = hull(u.type);
    return { u, h, i, ...roleOf(u.type), a: h.a, b: Math.max(h.b, WIDE * h.a), along: 0, left: 0 };
  });
}
const bigFirst = list => list.slice().sort((p, q) => q.a * q.b - p.a * p.b || p.i - q.i);
const toughFirst = list => list.slice().sort((p, q) => q.tough - p.tough || q.a * q.b - p.a * p.b || p.i - q.i);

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

// The order across the heading of a line of ships given in order of precedence: one of an odd number in the middle,
// the rest in pairs out from it.
function ordered(list) {
  const rest = list.slice(),
    order = rest.length % 2 ? rest.splice(middleOf(rest), 1) : [];
  for (let i = 0; i < rest.length; i += 2) order.unshift(rest[i]), order.push(rest[i + 1]);
  return order;
}

// Ships side by side across the heading in the order given, each beside the next with the gap between them, centred on
// `left` 0 at `along`.
function place(row, along) {
  let left = 0;
  row.forEach((s, i) => {
    if (i) left += row[i - 1].b + gapFor(row[i - 1], s) + s.b;
    s.left = left;
    s.along = along;
  });
  const mid = (row[0].left - row[0].b + row.at(-1).left + row.at(-1).b) / 2;
  for (const s of row) s.left -= mid;
}
const line = (list, along) => place(ordered(list), along);
const span = row => row.reduce((w, s, i) => w + 2 * s.b + (i ? gapFor(row[i - 1], s) : 0), 0);

// The battle line: rows across the heading of the ships of the line, a rank at a time, each row as many of the
// toughest left of its rank as fit side by side within the width, the toughest in the middle. A rank that runs out
// with room left in its row has the next rank present fill the wings, a pair at a time while they fit (frigates beside
// capital ships, and corvettes only where there are no frigates), so a lone capital ship leads a line, not a column.
function lineRows(ranks, half) {
  const rows = [],
    queue = ranks.map(r => r.slice()),
    fits = list => span(ordered(list)) <= 2 * half;
  for (let r = 0; r < queue.length; r++)
    while (queue[r].length) {
      const rest = queue[r];
      let k = 1;
      while (k < rest.length && fits(rest.slice(0, k + 1))) k++;
      const ships = rest.splice(0, k),
        next = queue[r + 1];
      if (!rest.length && next) while (next.length >= 2 && fits([...ships, ...next.slice(0, 2)])) ships.push(...next.splice(0, 2));
      rows.push(ordered(ships));
    }
  return rows;
}

// How deep a column of ships one behind another runs, with `more` added at its back.
const depthOf = (list, more = []) => [...list, ...more].reduce((d, s, i, all) => d + 2 * s.a + (i ? gapFor(all[i - 1], s) : 0), 0);

// The small ships share out to the flanks of the ships of the line: a row of n ships has n + 1 columns, one beside
// each gap between them and one at each end, and each column holds small ships one behind another from the bow of
// the row back, as deep as the row's longest ship. Ships of one type go in pairs to columns mirrored across the
// middle (a row with an even number of ships has a column in its middle, which takes both of a pair), the pairs of
// columns nearest the middle first and then round the row in turn, so every ship of the line gets its share; the
// singles left over pair up the same way. The small ships come in order of precedence, escorts first, so the escorts
// stand nearest the bows. What the rows have no room for is returned.
function flanks(rows, small) {
  const items = [],
    singles = [];
  for (let i = 0; i < small.length; )
    if (small[i + 1] && small[i + 1].u.type === small[i].u.type) items.push([small[i], small[i + 1]]), (i += 2);
    else singles.push(small[i++]);
  for (let i = 0; i < singles.length; i += 2) items.push(singles.slice(i, i + 2));
  const cols = [];
  let rest = items;
  for (const row of rows) {
    const n = row.length,
      room = 2 * Math.max(...row.map(s => s.a)),
      col = Array.from({ length: n + 1 }, () => []),
      slots = n % 2 ? [] : [[n / 2, n / 2]];
    for (let d = n % 2 ? 0 : 1; (n % 2 ? (n - 1) / 2 : n / 2) - d >= 0; d++)
      slots.push(n % 2 ? [(n - 1) / 2 - d, (n + 1) / 2 + d] : [n / 2 - d, n / 2 + d]);
    // A column takes ships while they fit in the row's depth; an empty one takes a single ship however long.
    const takes = (c, ships) => depthOf(c, ships) <= room || (!c.length && ships.length === 1);
    const left = [];
    let k = 0;
    for (const [p, q] of rest) {
      let t = 0;
      for (; t < slots.length; t++) {
        const [l, r] = slots[(k + t) % slots.length];
        if (l === r ? takes(col[l], q ? [p, q] : [p]) : takes(col[l], [p]) && (!q || takes(col[r], [q]))) {
          col[l].push(p);
          if (q) col[r].push(q);
          break;
        }
      }
      if (t < slots.length) k = (k + t + 1) % slots.length;
      else left.push(q ? [p, q] : [p]);
    }
    cols.push(col);
    rest = left;
  }
  return { cols, rest: rest.flat() };
}

// A row across the heading at `along`, centred: each column and ship of the line side by side with the gap between
// them (an empty column takes no room), the ships of the line by their middles and each column's ships one behind
// another from the bow of the row's longest ship.
function placeRow(row, col, along) {
  const box = list => ({ list, a: Math.max(...list.map(s => s.a)), b: Math.max(...list.map(s => s.b)) }),
    across = [];
  row.forEach((s, i) => {
    if (col[i].length) across.push(box(col[i]));
    across.push(s);
  });
  if (col[row.length].length) across.push(box(col[row.length]));
  place(across, along);
  const bow = along + Math.max(...row.map(s => s.a));
  for (const c of across)
    if (c.list) {
      let at = bow;
      c.list.forEach((s, j) => {
        if (j) at -= gapFor(c.list[j - 1], s);
        s.along = at - s.a;
        s.left = c.left;
        at -= 2 * s.a;
      });
    }
}

// The rows one behind another, each with its columns. Each row stands in the gaps of the ships of the row ahead: one
// with an odd number of ships behind an even one does so centred, and one with an odd or even number alike is moved
// half a place aside.
function stack(rows, cols) {
  let shift = 0,
    back = 0;
  rows.forEach((row, i) => {
    const a = Math.max(...row.map(s => s.a));
    let along = 0;
    if (i) {
      const aA = Math.max(...rows[i - 1].map(s => s.a));
      along = back - gapFor({ a: aA }, { a }) - a;
    }
    placeRow(row, cols[i], along);
    const ahead = i ? rows[i - 1] : [];
    if (ahead.length > 1 && row.length % 2 === ahead.length % 2) {
      const lefts = ahead.map(s => s.left);
      shift += (shift > 0 ? -1 : 1) * ((Math.max(...lefts) - Math.min(...lefts)) / (ahead.length - 1) / 2);
    }
    const mine = [...row, ...cols[i].flat()];
    for (const s of mine) s.left += shift;
    back = Math.min(...mine.map(s => s.along - s.a));
  });
}

// The bounds of what has been placed: front and back along the heading, and the half width across it.
function bounds(list) {
  return {
    front: Math.max(...list.map(s => s.along + s.a)),
    back: Math.min(...list.map(s => s.along - s.a)),
    side: Math.max(...list.map(s => Math.abs(s.left) + s.b))
  };
}

const clear = (s, along, left, placed) =>
  placed.every(q => {
    const g = gapFor(s, q);
    return Math.abs(along - q.along) >= s.a + q.a + g - EPS || Math.abs(left - q.left) >= s.b + q.b + g - EPS;
  });

// Puts s on the free spot nearest `want`, and no further ahead than it when `back`, and adds it to `placed`. The spots
// tried are `want` and those just beside, behind and (unless `back`) ahead of each placed ship; behind everything is
// always free. A ship of the same type as the one just put here takes the mirror of its spot across `want` if free.
function settle(s, want, placed, back, twin) {
  if (
    twin &&
    twin.u.type === s.u.type &&
    Math.abs(twin.left - want.left) > EPS &&
    clear(s, twin.along, 2 * want.left - twin.left, placed)
  ) {
    s.along = twin.along;
    s.left = 2 * want.left - twin.left;
    placed.push(s);
    return null;
  }
  const lefts = [want.left],
    alongs = [want.along];
  for (const q of placed) {
    const g = gapFor(s, q);
    lefts.push(q.left + q.b + g + s.b, q.left - q.b - g - s.b);
    alongs.push(q.along - q.a - g - s.a);
    if (!back) alongs.push(q.along + q.a + g + s.a);
  }
  if (placed.length) alongs.push(Math.min(...placed.map(q => q.along - q.a - gapFor(s, q) - s.a)));
  let best = null;
  for (const along of alongs) {
    if (back && along > want.along + EPS) continue;
    for (const left of lefts) {
      const cost = Math.hypot(along - want.along, left - want.left);
      if ((!best || cost < best.cost - EPS) && clear(s, along, left, placed)) best = { along, left, cost };
    }
  }
  s.along = best.along;
  s.left = best.left;
  placed.push(s);
  return s;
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

// The fleet formation round `at`, facing `facing`, its battle line centred on `at` along the heading. With no ship of
// the line, the escorts form the line; with neither, the fighters, then the bombers, then the transports. Returns a
// spot for each unit: { u, x, y }.
export function arrange(units, at, facing) {
  if (!units.length) return [];
  const all = boxes(units),
    of = role => all.filter(s => s.role === role);
  let ships = toughFirst(of(LINE)),
    escorts = bigFirst(of(ESCORT)),
    fighters = bigFirst(of(FIGHTER)),
    bombers = bigFirst(of(BOMBER)),
    transports = bigFirst(of(REAR));
  if (!ships.length) [ships, escorts] = [toughFirst(escorts), []];
  if (!ships.length) [ships, fighters] = [fighters, []];
  if (!ships.length) [ships, bombers] = [bombers, []];
  if (!ships.length) [ships, transports] = [transports, []];

  // The reach the line is measured by: its toughest ship's. A ship whose guns reach further by at least its own length
  // stands back by the difference (at most half that reach). Of the rest, capital ships and those at least HEAVY of
  // the longest ship's length stand in the line; the smaller ones join the escorts on its flanks.
  const reach = ships[0].reach,
    back = s => Math.min(s.reach - reach, reach / 2),
    standing = ships.filter((s, i) => i && s.reach - reach >= 2 * s.a),
    longest = Math.max(...ships.map(s => 2 * s.a)),
    front = ships.filter(s => !standing.includes(s) && (s.rank === 0 || 2 * s.a >= HEAVY * longest)),
    small = [...escorts, ...ships.filter(s => !standing.includes(s) && !front.includes(s))];
  const room = front.reduce((sum, s) => sum + (2 * s.b + gapFor(s, s)) * (2 * s.a + gapFor(s, s)), 0),
    half = Math.max(SPREAD * reach, Math.sqrt(ASPECT * room) / 2);
  const rows = lineRows(
      [0, 1, 2].map(k => front.filter(s => s.rank === k)).filter(r => r.length),
      half
    ),
    { cols, rest } = flanks(rows, small);
  stack(rows, cols);
  const core = [...rows.flat(), ...cols.flat(2)],
    placed = core.slice(),
    edge = bounds([...rows[0], ...cols[0].flat()]);

  // The ships standing back go behind the ships of the first row in turn, from the middle out, each as far back as its
  // reach allows, on the nearest free spot.
  const leads = rows[0].slice().sort((p, q) => Math.abs(p.left) - Math.abs(q.left) || q.left - p.left);
  standing
    .sort((p, q) => back(p) - back(q) || q.tough - p.tough || p.i - q.i)
    .forEach((s, k) => settle(s, { along: edge.front - back(s) - s.a, left: leads[k % leads.length].left }, placed, true));
  let twin = null;
  for (const s of bombers) twin = settle(s, { along: edge.back - GAP_MIN - s.a, left: 0 }, placed, true, twin);
  let inside = transports.length ? rear(transports, placed) : placed;
  // The small ships the rows have no room for guard the flanks of the transports, else of the bombers, else of the
  // ships standing back, else of the line.
  const ward = [transports, bombers, standing, core].find(g => g.length);
  rest.forEach((s, k) => {
    const w = bounds(ward);
    settle(s, { along: (w.front + w.back) / 2, left: (k % 2 ? -1 : 1) * (w.side + gapFor(s, s) + s.b) }, inside, false);
  });
  if (fighters.length) inside = lead(fighters, inside);

  const mid = (bounds(core).front + bounds(core).back) / 2,
    fx = Math.cos(facing),
    fy = Math.sin(facing);
  return inside.map(s => {
    const along = s.along - mid - s.h.ahead,
      left = s.left - s.h.aside;
    return { u: s.u, x: at.x + fx * along - fy * left, y: at.y + fy * along + fx * left };
  });
}
