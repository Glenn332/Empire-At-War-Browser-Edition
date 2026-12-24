// How the wingmen who flew in beside a pilot over land (besidePilot in groundarrival.js) leave their places: they keep
// them for a moment after the pilot has the controls, then turn away one after another, gently at first.
const KEPT = 2, // seconds the first keeps its place
  EACH = 0.7, // and the next one so much longer
  TURNS_AWAY = 2.5; // seconds until it turns as hard as it can
const LEAST_TURN = 0.3;
const PILOT_TURNS = 0.96; // the cosine of how far the pilot can turn before all let go
const GLIDE = 0.6; // how fast one then changes its place in the formation, a second
const ROOM = 85, // wingmen go round their pilot's craft at this distance
  ROUND = 420;

// place: { ahead, aside, up } of the pilot's craft; index: 0 for the first to leave
export function keepPlace(world, unit, { place, index, heading }) {
  if (unit.fstate) unit.fstate.leaving = { place, until: world.time + KEPT + EACH * index, heading };
}

// { place, isKept, turn, glide }: whether a wingman keeps its place now, else how hard it may turn, up to 1. Null for one that
// is free, as all are in space.
export function leavingOf(world, unit, lead) {
  const leaving = unit.fstate?.leaving;
  if (!leaving) return null;
  // (places ahead of a pilot who turns would sweep across the nose)
  if (world.time < leaving.until && Math.cos(lead.heading - leaving.heading) < PILOT_TURNS) leaving.until = world.time;
  const since = world.time - leaving.until;
  if (since >= TURNS_AWAY) {
    unit.fstate.leaving = null;
    return null;
  }
  return { place: leaving.place, isKept: since < 0, turn: since < 0 ? 1 : LEAST_TURN + ((1 - LEAST_TURN) * since) / TURNS_AWAY, glide: GLIDE };
}

// Moves the place a wingman flies to aside while it is near the pilot's craft, so that it goes round and not through it.
export function goRound(unit, lead, order) {
  const dx = unit.x - lead.x,
    dy = unit.y - lead.y,
    dz = (unit.z || 0) - (lead.z || 0),
    away = Math.hypot(dx, dy, dz);
  if (away >= ROOM) return;
  const cos = Math.cos(lead.heading),
    sin = Math.sin(lead.heading),
    beside = dy * cos - dx * sin,
    side = Math.abs(beside) > 2 ? Math.sign(beside) : unit.id % 2 ? 1 : -1,
    push = side * (1 - away / ROOM) * ROUND;
  order.x -= sin * push;
  order.y += cos * push;
  order.z += (dz < 0 ? -0.2 : 0.3) * Math.abs(push);
}
