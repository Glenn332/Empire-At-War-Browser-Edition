// Puts a craft, squadron or ship somewhere else in a battle at once (the Lua call Control.Put), whoever flies it. The
// others of a squadron keep their places beside its leader. Who flies one is told by its pilot: the shooter of this page
// (spaceshooter.js) or the stand-in for the page of a player who joined (remotepilot.js).
import { craftLimits } from './craftlimits.js';

const MOST_SPEED = 4; // times its top speed
const MOST_PITCH = Math.PI / 2;

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));

// place: { x, y, z }, and heading, pitch and speed, which stay as they are when left out. Whether it is there now.
export function putCraft(world, entity, { x, y, z = 0, heading, pitch = 0, speed }) {
  const crew = (entity.isSquad ? entity.fighters : [entity]).filter(unit => !unit.dead),
    [lead] = crew;
  if (!lead || crew.some(unit => unit.hyper)) return false;
  const facing = heading ?? lead.heading,
    turn = facing - lead.heading,
    [cos, sin] = [Math.cos(turn), Math.sin(turn)],
    { minX, minY, maxX, maxY } = craftLimits(world),
    from = { x: lead.x, y: lead.y, z: lead.z || 0 };
  for (const unit of crew) {
    const dx = unit.x - from.x,
      dy = unit.y - from.y;
    unit.x = clamp(x + dx * cos - dy * sin, minX, maxX);
    unit.y = clamp(y + dx * sin + dy * cos, minY, maxY);
    unit.z = z + (unit.z || 0) - from.z;
    unit.heading = Math.atan2(Math.sin(facing), Math.cos(facing));
    unit.pitch = clamp(pitch, -MOST_PITCH, MOST_PITCH);
    unit.roll = 0;
    if (speed !== undefined) unit.speed = clamp(speed, 0, MOST_SPEED * (unit.maxSpeed || 0));
    unit.homeOf = null;
    // (others aim ahead of it by where it was in the last steps)
    if (unit.l1x !== undefined) {
      unit.l1x = unit.l2x = unit.x;
      unit.l1y = unit.l2y = unit.y;
      unit.l1z = unit.l2z = unit.z;
    }
    if (unit.fstate) unit.fstate.loop = unit.fstate.avoid = undefined;
    unit.syncObj();
    world.gates?.forget(unit);
    world.controlRules?.courses.forget(unit);
    unit.pilot?.wasPut(unit);
  }
  if (entity.isSquad) Object.assign(entity, { x: lead.x, y: lead.y, heading: lead.heading, homeOf: null });
  return true;
}
