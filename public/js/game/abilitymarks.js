// What is on in a battle with <Pilot_Abilities>: one mark for each ability at work, with who used it, whom it is on, where
// it is and how far it has come. The battle writes them, and every page draws, sounds and warns from them. In a
// multiplayer battle they go to the other pages with each step.
let last = 0;

export class AbilityMark {
  // phase: Aim, Fly, On, Boom or Gone, as the act has it (abilityacts.js)
  constructor(user, kind, phase, since, until, targets = []) {
    this.id = ++last;
    this.user = user;
    this.kind = kind;
    this.phase = phase;
    this.since = since;
    this.until = until;
    this.targets = targets;
    this.places = []; // x, y, z and when, one after the other
  }

  put({ x, y, z }, time) {
    this.places.push(Math.round(x), Math.round(y), Math.round(z || 0), time);
  }

  turn(phase, since, until) {
    this.phase = phase;
    this.since = since;
    this.until = until;
  }
}

export const PLACE = 4; // numbers for each place

export const markRows = marks => marks.map(({ id, user, kind, phase, since, until, targets, places }) => [id, user.id, kind, phase, since, until, targets.map(target => target.id), places]);

// The marks another page sent. unitOf gives a unit by the number it has there. Those that were there stay the same objects.
export function marksFrom(rows, unitOf, before) {
  const known = new Map(before.map(mark => [mark.id, mark])),
    marks = [];
  for (const [id, userId, kind, phase, since, until, targetIds, places] of rows || []) {
    const user = unitOf(userId);
    if (!user) continue;
    const mark = known.get(id) || new AbilityMark(user, kind, phase, since, until);
    mark.id = id;
    mark.turn(phase, since, until);
    mark.targets = targetIds.map(unitOf).filter(Boolean);
    mark.places = places;
    marks.push(mark);
  }
  return marks;
}
