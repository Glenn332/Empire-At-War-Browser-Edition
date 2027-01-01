// Computer pilots cruise too, where a mode's script has turned cruising on (craftcruise.js): on a long way to a place or an
// enemy, and behind a leader who does. What ends it for a person ends it for them, and so does coming near, something in
// their way, and flying low over land. Asked in every step of a craft without a person, before it flies (sim.js).
import { Cruise, cruiseShareOf, tellCruise } from './craftcruise.js';

const FROM = 2600; // only to a place farther off than this
const FULL = 0.97; // of its top speed: one that wants to fly slower has a reason
const LEADS = 0.94; // of its cruising speed, so that those behind it can close up
const CLOSES_UP = 1.6; // times its top speed: the fastest one that follows flies without a cruise of its own
const HARDEST = 1.15; // radians off its way: as hard as it turns

// The speed its cruise gives a craft without a person, 0 when it is in none.
export const cruisingOf = craft => craft.fstate?.cruise?.speed || 0;

const offWay = ({ x, y, heading }, wayX, wayY) => {
  const turn = Math.atan2(wayY - y, wayX - x) - heading;
  return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
};

// Whether nothing was in its way when it last looked, in space or over land.
const isFree = ({ avoid, course }, time) => !(avoid > 0) && !(course && (course.veers || course.until > time));

// Where a squadron without an order of its pilots goes. Guards stay with what they guard, at its speed.
const goalOf = ({ approach, aim, mode, order, goal }) => (approach ? aim : mode === 'move' && order.kind !== 'guard' ? goal : null);

// How fast a craft flies that wants to fly at `speed` toward a place. leader: whom it follows there; isOwnWay: the place is
// where it goes itself, and not only the next part of its squadron's way; canCruise: false near something it has to go round;
// isLow: low over land or on a way of it.
export function cruisePilot(world, craft, { x, y, leader, isOwnWay, canCruise, isLow, speed, top }, seconds) {
  const { controlRules: rules, time } = world,
    state = craft.fstate,
    goal = isOwnWay ? { x, y } : craft.squad && goalOf(craft.squad),
    isOnWay = leader
      ? cruiseShareOf(leader, time) > 0
      : !!goal && speed >= top * FULL && Math.hypot(goal.x - craft.x, goal.y - craft.y) > FROM,
    isReady = canCruise && !isLow && isOnWay && isFree(state, time);
  if (!isReady && !state.cruise) return speed;
  const cruise = (state.cruise ||= new Cruise()),
    load = Math.min(1, offWay(craft, x, y) / HARDEST),
    cruising = cruise.step(rules, craft, { top, time, seconds, isReady, load }),
    left = cruising ? 0 : cruise.shed(craft.speed, top, seconds) || 0,
    shed = isLow ? 0 : left; // (there it needs its own brakes at once)
  tellCruise(craft, cruise.shareOf(craft), time);
  if (!(rules.values.Cruise_Speed > 1) && !cruise.drop) state.cruise = null;
  // (one that follows has its speed from its place behind the leader)
  if (leader) return Math.max(shed, Math.min(speed, Math.max(top * CLOSES_UP, cruising)));
  return Math.max(speed, shed, craft.squad?.fighters.length > 1 ? cruising * LEADS : cruising);
}
