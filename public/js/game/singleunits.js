// The "Fighters and soldiers take orders one by one" tweak, our own addition: every fighter of a squadron and every
// soldier of a squad of a player is a squadron or squad of its own, so it is picked and ordered alone. The computer's
// forces keep flying and marching in their squads. Off unless a player turns it on.

export const SINGLE_UNITS_KEY = 'swr-single-units';

// Whether a battle that starts now has it, kept in its setup for the battle thread, its saves and its replay. In
// multiplayer the host's choice, sent with the setup, counts on every page. A saved battle stays as it was fought.
export function chooseSingleUnits(setup, isBattlefront = false) {
  if (setup.replay) return;
  const chosen = setup.net ? setup.battlefront?.singleUnits === true : globalThis.singleUnits === true,
    wasOn = !!setup.restore && setup.singleUnits === true;
  if (!setup.attract && !isBattlefront && (chosen || wasOn)) setup.singleUnits = true;
  else delete setup.singleUnits;
}

const isFlying = flight => !flight.dead && flight.fighters.length > 0;

// The flights a squadron was parted into that still fly, itself first; just itself when it was not parted.
export function flightsOf(squadron) {
  if (!squadron.single) return [squadron];
  const first = squadron.partOf || squadron;
  return [first, ...(first.split || []).filter(flight => flight.partOf === first)].filter(isFlying);
}

// Makes a flight that was put down by itself (from a save, or on a page that joined late) one of a parted squadron; the
// first of them has no `first` and stands for the squadron.
export function joinFlights(first, flight) {
  flight.single = true;
  if (!first) return;
  flight.partOf = first;
  (first.split ||= []).push(flight);
}

// What is counted by squadrons (population, build limits, hero icons) counts a parted one once, by its first flight.
export const standsForSquadron = flight => !flight.partOf || flightsOf(flight)[0] === flight;

// A squadron is lost with the last of its flights.
export const squadronLost = squadron => squadron.dead && !(squadron.single && flightsOf(squadron).length);
