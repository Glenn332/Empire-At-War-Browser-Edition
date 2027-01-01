// How soon a craft changes its speed, where the mode gives it the number Pickup (Control.Set_Craft): the seconds from its
// slowest to its full speed. A craft without that number goes by what its game gives it.

const LAGS = 3.4; // the gap to the speed it wants closes by this many lags in those seconds, to nearly nothing
const BOOST = 1.75; // times sooner with a boost
const SLOWING = 1.5; // times longer to slow down
const RAMP = 0.6; // of a lag, until its engines give their most

// What the engines of a craft with a person in it can do, as FTHRUST in spaceshooter.js has it for the others: the most it
// gains and loses each second, and the seconds over which it eases into a speed and into its most. range: from its slowest
// to its full speed. null without the number.
export function enginesOf({ numbers, speed }, { range, wanted, isBoosting }) {
  if (!numbers?.Pickup) return null;
  const close = (numbers.Pickup / LAGS) * (wanted < speed ? SLOWING : isBoosting ? 1 / BOOST : 1),
    most = range / close;
  return { up: most, down: most, close, ramp: close * RAMP };
}

// The thrust a craft without a person gains speed with, evenly, and sooner when it wants more than its full speed, as in a
// boost; 0 without the number, and below its slowest speed, as when it comes out of a hangar or has crashed. It keeps its own
// brakes, for its pilot counts on them before a bend or a wall. A cruise may build up faster (pilotcruise.js).
export function pickupOf({ numbers, fstate, maxSpeed, minSpeed, speed }, wanted) {
  if (!numbers?.Pickup || speed < minSpeed) return 0;
  const even = (maxSpeed - minSpeed) / numbers.Pickup;
  return Math.max(wanted > maxSpeed ? even * BOOST : even, fstate.cruise?.gain || 0);
}
