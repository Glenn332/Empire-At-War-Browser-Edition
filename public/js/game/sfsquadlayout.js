// Where the craft of a squadron are placed as it launches into a Starfighter battle.
import { formationOffset } from './pilotai/index.js';

// The least gap between two craft of a squadron, in lengths of the craft's longer side.
const ROOM = 1.3;
// The gap between the closest two craft of our own formation at spacing 1 (formationOffset).
const PAIR_GAP = 59;

const sizeOf = f => {
  const b = f.model?.box;
  return b ? Math.max(b.max.x - b.min.x, b.max.y - b.min.y) * f.scale : 0;
};

// A mod's squadrons can be laid out for much smaller craft than the modes fly, so two of them would come out of
// hyperspace one inside the other. Such a squadron launches in our own pairs, wide enough for its largest craft; one
// with room between its craft keeps the layout its game gave it. The leader stays where it is. Heights are left in the
// slots for the caller, who sets the height a squadron comes in at.
export function spreadSquad(sq) {
  const crew = sq?.isSquad ? sq.fighters : [];
  if (crew.length < 2 || crew.some(f => !f.slot)) return false;
  const room = Math.max(...crew.map(sizeOf)) * ROOM;
  let gap = Infinity;
  for (let i = 0; i < crew.length; i++)
    for (let j = i + 1; j < crew.length; j++) gap = Math.min(gap, Math.hypot(crew[i].slot.x - crew[j].slot.x, crew[i].slot.y - crew[j].slot.y));
  if (gap >= room) return false;
  const lead = crew[0],
    c = Math.cos(lead.heading),
    s = Math.sin(lead.heading),
    scale = Math.max(1, room / PAIR_GAP);
  for (let i = 1; i < crew.length; i++) {
    const f = crew[i],
      off = formationOffset(i, crew.length, 1 /* pairs */, scale);
    f.slot = { x: lead.slot.x + off.x, y: lead.slot.y + off.y, z: lead.slot.z + off.z };
    f.x = lead.x + c * off.x - s * off.y;
    f.y = lead.y + s * off.x + c * off.y;
  }
  return true;
}
