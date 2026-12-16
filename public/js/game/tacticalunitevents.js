// Battle story events about one unit's movement and garrisons. Each takes (unit types, counts, filter on the unit's
// owner), as STORY_DEFEAT_HERO does:
//   STORY_FULL_STOP     a unit that was moving comes to a full stop
//   STORY_UNIT_ARRIVED  a unit that was moving stops at the place it was ordered to (any stop when it had no order)
//   STORY_GARRISON_UNIT a unit goes into a structure or vehicle that holds a garrison
// None of the original game data uses them; a battle without them pays nothing.

const MOTION_EVENTS = ['STORY_FULL_STOP', 'STORY_UNIT_ARRIVED'];
const MOVING_SPEED = 5; // world units a second above which a unit counts as moving
const STOPPED_SPEED = 0.5; // and below which it has stopped
const ARRIVAL_REACH = 60; // how near its ordered place a stopped unit counts as there, beyond its own radius

const key = s =>
  String(s || '')
    .trim()
    .toUpperCase();
const names = s =>
  String(s || '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(key);
const FILTERS = {
  FILTER_FRIENDLY_ONLY: ['FRIENDLY'],
  FILTER_ENEMY_ONLY: ['ENEMY'],
  FILTER_NEUTRAL_ONLY: ['NEUTRAL'],
  FILTER_FRIENDLY_AND_NEUTRAL: ['FRIENDLY', 'NEUTRAL'],
  FILTER_ENEMY_AND_NEUTRAL: ['ENEMY', 'NEUTRAL'],
  FILTER_FRIENDLY_AND_ENEMY: ['FRIENDLY', 'ENEMY']
};

const lead = unit => (unit?.isSquad ? unit.fighters?.[0] : unit) || unit;
const typeNames = unit =>
  [unit.scriptType?.name, unit.type?.name, lead(unit)?.type?.name, unit.teamType?.name, unit.members?.[0]?.type?.name].filter(Boolean).map(key);

function filterMatches(host, event, unit) {
  const allowed = FILTERS[key(event.params[2])];
  if (!allowed) return true;
  const owner = key(host.factionOf(unit)),
    relation = owner === key(event.plot?.owner) ? 'FRIENDLY' : !owner || owner === 'NEUTRAL' ? 'NEUTRAL' : 'ENEMY';
  return allowed.includes(relation);
}

// Counts the unit against every waiting event of the kind that names one of its types.
function unitSignal(host, kind, unit) {
  const types = typeNames(unit);
  for (const event of host.eventTypes.get(kind) || []) {
    if (!host.waiting(event)) continue;
    const index = names(event.params[0]).findIndex(name => types.includes(name));
    if (index < 0 || !filterMatches(host, event, unit)) continue;
    event.remainingCounts ||= [];
    if (event.remainingCounts[index] === undefined) event.remainingCounts[index] = Number(names(event.params[1])[index]) || 1;
    if (--event.remainingCounts[index] <= 0) host.fire(event);
  }
}

const anyWaiting = (host, kinds) => kinds.some(kind => (host.eventTypes.get(kind) || []).some(event => host.waiting(event)));

function battleUnits(host) {
  const world = host.scripts?.world || host.game.world;
  return [...(world?.selectables?.() || [])].filter(unit => unit && !unit.dead);
}

// Remembers where a player's move order sends a unit, for STORY_UNIT_ARRIVED.
export function recordMoveOrder(host, unit, at) {
  if (!unit || !at) return;
  (host.moveOrders ||= new WeakMap()).set(unit, { x: at.x, y: at.y });
}

export function pollUnitMotion(host) {
  if (!anyWaiting(host, MOTION_EVENTS)) return;
  const time = host.time || 0,
    motion = (host.unitMotion ||= new WeakMap());
  for (const unit of battleUnits(host)) {
    const body = lead(unit),
      before = motion.get(unit);
    if (!body) continue;
    const now = { x: body.x || 0, y: body.y || 0, z: body.z || 0, time, moving: before?.moving || false };
    motion.set(unit, now);
    if (!before || time <= before.time) {
      if (before) now.moving = before.moving;
      continue;
    }
    const speed = Math.hypot(now.x - before.x, now.y - before.y, now.z - before.z) / (time - before.time);
    if (speed > MOVING_SPEED) now.moving = true;
    else if (before.moving && speed < STOPPED_SPEED) {
      now.moving = false;
      unitSignal(host, 'STORY_FULL_STOP', unit);
      const order = host.moveOrders?.get(unit);
      if (!order || Math.hypot(order.x - now.x, order.y - now.y) <= (body.radius || unit.radius || 0) + ARRIVAL_REACH) {
        host.moveOrders?.delete(unit);
        unitSignal(host, 'STORY_UNIT_ARRIVED', unit);
      }
    }
  }
}

// A squad that goes in counts once, by its own type or the type of its members.
export function pollGarrisons(host) {
  if (!anyWaiting(host, ['STORY_GARRISON_UNIT'])) return;
  const now = new Set();
  for (const holder of host.game.world?.units || [])
    if (!holder.dead && holder.holds?.length)
      for (const squad of holder.holds) if (squad?.members?.some(u => !u.dead && u.inside === holder)) now.add(squad);
  const seeded = !!host.garrisoned,
    inside = (host.garrisoned ||= new Set());
  for (const squad of now)
    if (!inside.has(squad)) {
      inside.add(squad);
      // what was already inside when the first such event started waiting does not count
      if (seeded) unitSignal(host, 'STORY_GARRISON_UNIT', squad);
    }
  // a squad that came out may go in again and count again
  for (const squad of inside) if (!now.has(squad)) inside.delete(squad);
}
