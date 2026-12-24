// A ship on its way out of a battle by hyperspace (shipcourse.js): how far it is, for whatever draws its engines, its hull
// and the camera. The battle knows it from the course of the ship; a page that only draws the battle is told it in the
// flags of the unit's row and the seconds left (spacerecord.js), and keeps it in unit.departs.
export const LEAVING_FLAG = 256;
export const GONE_FLAG = 512;

// { leaving: seconds it has been on its way out, spool: seconds until it leaps, gone: it has leapt }, or null.
export const departureOf = unit => (unit.scriptCourse?.leaving >= 0 ? unit.scriptCourse : unit.departs);

export const hasLeapt = unit => !!departureOf(unit)?.gone;

export const secondsToLeap = ({ leaving, spool, wait = 0 }) => Math.max(0, spool + wait - leaving);

// What the row of a unit says about it.
export function departureFlags({ scriptCourse }) {
  if (!(scriptCourse?.leaving >= 0)) return 0;
  return LEAVING_FLAG | (scriptCourse.gone ? GONE_FLAG : 0);
}

// On a page that draws the battle: what the row told. The first one tells how long it takes.
export function takeDeparture(unit, flags, left) {
  if (!(flags & LEAVING_FLAG)) {
    unit.departs = null;
    return;
  }
  const departure = (unit.departs ||= { leaving: 0, spool: Math.max(0.1, left), gone: false });
  departure.leaving = Math.max(0, departure.spool - left);
  departure.gone = (flags & GONE_FLAG) !== 0;
}
