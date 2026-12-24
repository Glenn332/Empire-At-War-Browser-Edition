// Shields with four sides, for mods that ask for them (<Shield_Sides> in <Battle_Rules>). A hit drains only the side that
// faces it. When that side is gone, shots from there reach the hull while the others still hold.
//
// The bow has the strength of the ship's one shield, the other sides a share of it. The ship's `shield` and `maxShield`
// stay the sum of its sides, so everything that reads or changes the whole shield keeps working: when something else
// changed the sum, the sides follow it (follow).
//
// The idea and the usual shares are from Admiral's Directive by hostileninja.
export const SIDES = ['Fore', 'Aft', 'Port', 'Starboard'];
export const FORE = 0,
  AFT = 1,
  PORT = 2,
  STARBOARD = 3;
const CLOSE_ENOUGH = 1e-6;

const sum = values => values[FORE] + values[AFT] + values[PORT] + values[STARBOARD];
const usable = shares => shares.length === 4 && shares.every(share => Number.isFinite(share) && share >= 0) && sum(shares) > 0;

// <Shield_Sides><Class Name="Capital" Fore="1" Aft="0.5" Port="0.75" Starboard="0.75" /></Shield_Sides>, by class of ship.
export function shieldSideRules(node) {
  const classes = {};
  for (const entry of node.all('Class')) {
    const shares = SIDES.map(side => (entry.attrs[side] === undefined ? 1 : parseFloat(entry.attrs[side])));
    if (entry.attrs.Name && usable(shares)) classes[entry.attrs.Name.toUpperCase()] = shares;
  }
  return classes;
}

// The shares of a ship: its own (<Shield_Side_Shares> in its XML), or those of its class. A ship of a class the rules leave
// out has one shield, as have fighters and stations.
export function sharesOf(unit, rules) {
  if (!rules || unit.isSquad || unit.squad || unit.isFighter || unit.isStation || !unit.isMobile) return null;
  const own = unit.type.list('Shield_Side_Shares').map(Number);
  return usable(own) ? own : rules[unit.sizeClass] || null;
}

// The ship's shield has this strength from now on, at the start or by an upgrade or ability. More strength comes full.
export function strengthen(unit, shares, strength) {
  const most = shares.map(share => strength * share),
    before = unit.shieldSides;
  if (before) {
    follow(unit);
    unit.shieldSides = { shares, most, left: before.left.map((left, side) => Math.min(most[side], left + Math.max(0, most[side] - before.most[side]))) };
  } else unit.shieldSides = { shares, most, left: most.slice() };
  unit.maxShield = sum(most);
  unit.shield = sum(unit.shieldSides.left);
}

// Something else changed the whole shield: an ion pulse, a script, a loaded battle. Each side keeps its part of it.
export function follow(unit) {
  const { left, most } = unit.shieldSides,
    had = sum(left),
    now = Math.max(0, Math.min(unit.shield, sum(most)));
  if (Math.abs(had - now) < CLOSE_ENOUGH) return;
  const parts = had > CLOSE_ENOUGH ? left.slice() : most,
    whole = sum(parts);
  for (let side = 0; side < 4; side++) left[side] = whole > 0 ? Math.min(most[side], (now * parts[side]) / whole) : 0;
}

// The side of a ship that faces a place on the map.
export function sideFacing(unit, x, y) {
  const dx = x - unit.x,
    dy = y - unit.y,
    cos = Math.cos(unit.heading),
    sin = Math.sin(unit.heading),
    ahead = dx * cos + dy * sin,
    left = dy * cos - dx * sin;
  if (Math.abs(ahead) >= Math.abs(left)) return ahead >= 0 ? FORE : AFT;
  return left > 0 ? PORT : STARBOARD;
}

// A hit of this strength; returns what the shield held back. Without a place it comes from the attacker, else from ahead.
export function absorb(unit, strength, x, y, from) {
  follow(unit);
  const { left } = unit.shieldSides,
    side = x !== undefined && y !== undefined ? sideFacing(unit, x, y) : from?.x !== undefined ? sideFacing(unit, from.x, from.y) : FORE,
    held = Math.min(strength, left[side]);
  left[side] -= held;
  if (left[side] < CLOSE_ENOUGH) left[side] = 0;
  unit.shield = sum(left);
  return held;
}

// The whole shield changes to this strength by itself. What it gains goes to the sides by their shares, so an empty side
// fills as fast as the ship's one shield would. Returns what the shield has then.
export function recharge(unit, strength) {
  follow(unit);
  const { left, most, shares } = unit.shieldSides,
    gain = strength - unit.shield;
  if (gain > 0) for (let side = 0; side < 4; side++) left[side] = Math.min(most[side], left[side] + gain * shares[side]);
  else {
    unit.shield = strength;
    follow(unit);
  }
  return sum(left);
}

export const sideShare = (unit, side) => (unit.shieldSides.most[side] > 0 ? unit.shieldSides.left[side] / unit.shieldSides.most[side] : 0);

// ---- what the page draws ----

// Sent with each step of the battle thread, and by the host to the other players: the ship's id, the strength of all its
// sides together, how full each is and whether they are drawn around its outline. A page needs no rules for it.
const ROW = 7,
  STEPS = 200;
export function sideRows(units, outlined = false) {
  const rows = [];
  for (const unit of units)
    if (unit.shieldSides && !unit.dead) rows.push(unit.id, unit.maxShield, ...SIDES.map((name, side) => Math.ceil(sideShare(unit, side) * STEPS) / STEPS), outlined ? 1 : 0);
  return rows.length ? rows : undefined;
}

export function applySideRows(rows, unitOf) {
  for (let at = 0; at + ROW <= (rows?.length || 0); at += ROW) {
    const unit = unitOf(rows[at]);
    if (!unit || !(rows[at + 1] > 0)) continue;
    unit.maxShield = rows[at + 1];
    unit.shownSides = rows.slice(at + 2, at + 6);
    unit.shownOutline = rows[at + 6] === 1;
  }
}

// Whether the sides of a ship are drawn around its outline (<Shield_Side_Outline>).
export const showsOutline = unit => unit.shownOutline ?? !!unit.world?.battleRules?.shieldSideOutline;

// How full each side of a ship is, or null for a ship with one shield.
export const sidesOf = unit => unit.shownSides || (unit.shieldSides ? SIDES.map((name, side) => sideShare(unit, side)) : null);
