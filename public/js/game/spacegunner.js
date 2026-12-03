// Gunner seats in space Battlefront: other players man a warship's batteries while its captain (a player or the
// computer) flies it. A warship with at least two weapon hardpoints has up to four seats, fore, port, starboard and
// aft, each holding the weapon hardpoints whose fire arcs cover that side (worked out from the ship's own hardpoint
// data, so any mod's ships have them). While a gunner holds the trigger, that seat's guns fire where the gunner
// aims; otherwise they fire as the ship's captain or computer has them fire. The host decides all of it.

const SEAT = { probe: 1500, least: 2 };

export const SEAT_NAMES = { fore: 'Fore guns', port: 'Port guns', starboard: 'Starboard guns', aft: 'Aft guns' };
// the direction of each seat, as an angle from the ship's heading (the heading turns to the left as it grows)
const SEAT_ANGLES = [
  ['fore', 0],
  ['port', Math.PI / 2],
  ['aft', Math.PI],
  ['starboard', -Math.PI / 2]
];

const seatCache = new WeakMap();

// A ship that can have gunner seats: a warship (no fighter or bomber) of a real player with enough weapon hardpoints.
export const seatable = u =>
  !!u && !u.dead && !u.isFighter && !u.isSquad && !!u.player && u.player.id >= 0 && (u.hardpoints || []).filter(hp => hp.isWeapon).length >= SEAT.least;

// The ship's seats: { key: [hardpoints] }, kept per ship (its hardpoints and their arcs do not change).
export function seatsOf(w, u) {
  if (!seatable(u)) return null;
  let seats = seatCache.get(u);
  if (seats) return seats;
  seats = {};
  const probe = { x: 0, y: 0, z: 0, dead: false, free: true, hitRadius: 0, player: { id: -1, team: { id: -1 } }, type: { name: '', categories: () => null, num: (k, d) => d } };
  for (const hp of u.hardpoints) {
    if (!hp.isWeapon) continue;
    const arc = w.arcOf(u, hp),
      at = hp.worldPos({ x: 0, y: 0, z: 0 }),
      lx = (at.x - u.x) * Math.cos(-u.heading) - (at.y - u.y) * Math.sin(-u.heading),
      ly = (at.x - u.x) * Math.sin(-u.heading) + (at.y - u.y) * Math.cos(-u.heading);
    let best = null,
      score = -Infinity;
    for (const [key, a] of SEAT_ANGLES) {
      const dx = Math.cos(u.heading + a),
        dy = Math.sin(u.heading + a);
      probe.x = u.x + dx * SEAT.probe;
      probe.y = u.y + dy * SEAT.probe;
      probe.z = u.z || 0;
      // a hardpoint whose arc covers a side belongs there; among several, the side it sits furthest out on
      const covers = w.inArc(arc, probe.x, probe.y, probe.z) ? 1e6 : 0,
        out = lx * Math.cos(a) + ly * Math.sin(a);
      if (covers + out > score) {
        score = covers + out;
        best = key;
      }
    }
    (seats[best] ||= []).push(hp);
  }
  seatCache.set(u, seats);
  return seats;
}

// One gunner at one seat: what they aim at (a ship, or a free point in space) and whether they hold the trigger.
export class Gunner {
  constructor(w, ship, key, who, name) {
    this.world = w;
    this.ship = ship;
    this.key = key;
    this.who = who;
    this.name = name;
    this.aim = null;
    this.firing = false;
    this.hardpoints = seatsOf(w, ship)?.[key] || [];
  }

  // The seat's guns fire at the gunner's aim while the trigger is held; otherwise as the ship would anyway.
  hpTarget(u, hp) {
    if (!this.firing) return undefined;
    const t = this.aim,
      w = this.world;
    if (!t || t.dead) return null;
    return w.canBear(u, hp, t) && !w.restricted(hp, t) ? t : null;
  }
}

// Who holds which seat, on the host (and on a single-player page). A seat is `${shipId}:${key}`.
export class SeatBoard {
  constructor(world) {
    this.world = world;
    this.gunners = new Map();
  }

  key(ship, key) {
    return ship.id + ':' + key;
  }

  holder(ship, key) {
    return this.gunners.get(this.key(ship, key)) || null;
  }

  take(ship, key, who, name) {
    if (!seatable(ship) || !seatsOf(this.world, ship)?.[key] || this.holder(ship, key)) return null;
    this.free(who);
    const G = new Gunner(this.world, ship, key, who, name);
    for (const hp of G.hardpoints) hp.gunner = G;
    this.gunners.set(this.key(ship, key), G);
    return G;
  }

  of(who) {
    for (const G of this.gunners.values()) if (G.who === who) return G;
    return null;
  }

  free(who) {
    for (const [k, G] of this.gunners) {
      if (G.who !== who) continue;
      for (const hp of G.hardpoints) if (hp.gunner === G) hp.gunner = null;
      this.gunners.delete(k);
    }
  }

  // seats of ships that died go free
  sweep() {
    for (const G of [...this.gunners.values()]) if (G.ship.dead) this.free(G.who);
  }

  // [[shipId, key, name]] for the other pages
  rows() {
    return [...this.gunners.values()].map(G => [G.ship.id, G.key, G.name]);
  }
}
