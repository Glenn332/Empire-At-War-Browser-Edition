// How computer pilots use the land under a battle (groundflight.js): they follow an enemy down among the hills and trees,
// and with somebody behind them they stay down there and turn in behind what hides them. A better pilot thinks of it more
// often (Cover) and flies closer to what is round it (Ground_Room).
import { ahead, canFight, distance } from './pilotsenses.js';
import { simRandom } from './simrandom.js';

const HIDES = { from: 1300, corner: 400, time: 9, rest: 5 }; // from pursuers this near; round a corner only from farther ones
const HIDES_AT = 45; // how near the ground a pilot may fly whom a script sent into cover (pilotrefuge.js)
const EYES_ON = { within: 900, ahead: 0.8 }; // an enemy so near and in front of it is all it looks at
const LOOK_EVERY = 0.4;
const LEG = 1.05; // seconds of flight to the first turn, and from there on
const LEAST_SPEED = 120;
const FIRST_WAYS = [0, 1, -1, 2, -2, 3, -3].map(step => step * 0.34);
const TURNS = [
  { angle: 0.8, worth: 0 },
  { angle: -0.8, worth: 0 },
  { angle: 1.35, worth: 0.2 },
  { angle: -1.35, worth: 0.2 }
];

// What one pilot thinks of cover.
class Cover {
  constructor() {
    this.until = 0; // it goes by its last thought of it until then
    this.seeks = false;
    this.lookAt = 0;
    this.way = []; // the places it flies to behind something
  }
}

export class PilotCover {
  constructor(world, flight) {
    this.world = world;
    this.flight = flight;
  }

  // Sets how low the craft may go for its order, and turns that toward cover.
  guide(pilot, order) {
    order.low = order.isHiding ? Math.max(HIDES_AT, pilot.level.Ground_Room) : this.wantsLow(pilot, order) ? pilot.level.Ground_Room : 0;
    const { fstate } = pilot.craft,
      late = pilot.level.Chase_Blindness && order.low && !order.isHiding && this.hasEyesOn(pilot) ? pilot.level.Chase_Blindness : 0;
    if ((fstate.seesLate || 0) !== late) fstate.seesLate = late;
  }

  hasEyesOn({ craft, target, evasion, away }) {
    return (
      !evasion.flying &&
      !(away > 0) &&
      canFight(craft, target) &&
      distance(craft, target) < EYES_ON.within &&
      ahead(craft, target) > EYES_ON.ahead
    );
  }

  wantsLow(pilot, order) {
    const { craft, evasion, target } = pilot,
      isEvading = evasion.flying,
      threat = isEvading && evasion.threat ? evasion.threat : pilot.behind;
    if (canFight(craft, threat) && !(isEvading && /^(missile|brake)$/.test(evasion.plan)) && (isEvading || !craft.squad?.isBomber)) {
      const far = distance(craft, threat);
      if (far < HIDES.from && this.isHiding(pilot)) {
        if (far > HIDES.corner) this.turnBehind(pilot, threat, order);
        return true;
      }
    }
    if (isEvading || pilot.away > 0) return false;
    return canFight(craft, target) ? this.flight.isLow(target) : this.isDiving(craft, order.fire);
  }

  // A bomber dives at the building it attacks as soon as it sees it: from above the hills its missiles do not bear.
  isDiving(craft, attacked) {
    return !!craft.squad?.isBomber && !!attacked && !attacked.isFighter && this.flight.isLow(attacked) && !this.world.isHiddenFrom(craft, attacked);
  }

  // Only from down there: over the hilltops it would be hit before it gets behind one.
  isHiding(pilot) {
    const cover = (pilot.cover ||= new Cover()),
      { now, level, craft } = pilot;
    if (!this.flight.isLow(craft)) return false;
    if (now >= cover.until) {
      cover.seeks = simRandom() < level.Cover;
      cover.until = now + (cover.seeks ? HIDES.time + HIDES.rest : HIDES.rest);
      cover.way.length = 0;
    }
    return cover.seeks && cover.until - now > HIDES.rest;
  }

  turnBehind(pilot, threat, order) {
    const { cover, craft, level, now } = pilot,
      speed = Math.max(LEAST_SPEED, craft.speed || 0);
    if (cover.way.length && Math.hypot(cover.way[0].x - craft.x, cover.way[0].y - craft.y) < speed * 0.5) cover.way.shift();
    // (one that is on its last part goes on to its end)
    if (now >= cover.lookAt && cover.way.length !== 1) {
      cover.lookAt = now + LOOK_EVERY;
      cover.way = this.findCover(craft, threat, level, speed * LEG);
    }
    const [place] = cover.way;
    if (!place) return;
    order.x = place.x;
    order.y = place.y;
    order.z = place.z;
    order.k = Math.max(order.k, level.Turn * (0.6 + 0.4 * level.Cover));
  }

  // A way on and then a turn behind something, both open: the two places, or nothing.
  findCover(craft, threat, { Ground_Room: room, Cover: skill }, leg) {
    const { flight } = this;
    let best = [],
      most = 0;
    for (const way of FIRST_WAYS) {
      const heading = craft.heading + way,
        first = this.placeAhead(craft, heading, leg, room, skill);
      if (!flight.isInside(first.x, first.y) || !flight.isOpen(craft, first, room)) continue;
      for (const { angle, worth } of TURNS) {
        const second = this.placeAhead(first, heading + angle, leg, room, skill);
        if (!flight.isInside(second.x, second.y) || !flight.isHidden(craft, second)) continue;
        const value = 1 + worth + (flight.isHidden(threat, second) ? 0.4 : 0) + Math.min(1, flight.depthOf(second) / 400) * 0.4;
        if (value <= most || !flight.isOpen(first, second, room)) continue;
        most = value;
        best = [first, second];
      }
    }
    return best;
  }

  // Down as steeply as the pilot dares, but clear of the ground there.
  placeAhead(from, heading, leg, room, skill) {
    const x = from.x + Math.cos(heading) * leg,
      y = from.y + Math.sin(heading) * leg;
    return { x, y, z: Math.max(this.world.ground.surfaceAt(x, y) + room * 1.3, (from.z || 0) - leg * (0.35 + 0.5 * skill)) };
  }
}
