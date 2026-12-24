// How a bomber of a mode with <Computer_Pilots> attacks the ship it was sent at when its level has <Run_Break>
// (pilotlevels.js): it goes there fast, spread out from the others, swings from side to side while somebody follows it,
// fires all the way in, flies on past the ship and comes round for another run.
const BOOST = { from: 1500, pace: 1.25 };
const SWING_RATE = 1.7; // radians a second
const SPREAD = 90; // units between two craft on their way in, less and less near the ship
const FAN = 0.34; // radians round the ship between the points two craft of a squadron aim at
const PASS = { room: 125, strafe: 0.48, turn: 0.48, side: 520 }; // it turns away this near the hull, and flies on towards a point so far off
const PART = 80; // about the reach of a part of a big ship
const COME_BACK = { room: 420, seconds: 2.4 }; // how much farther off it is before it turns round
const LONGEST = 3.5; // seconds more it flies on at most when it does not get that far

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));

export class ShipRun {
  constructor() {
    this.ship = null;
    this.breaks = 0; // seconds it still flies on after a pass
    this.isPast = false;
    this.heading = 0;
    this.point = { x: 0, y: 0, z: 0 };
  }

  // Fills `order` for this step. place: the number of the craft in its squadron. swing: how far it goes to either side
  // while somebody is after it. isOverLand: the hills keep it high above what it attacks, so only how far it is over the
  // ground says when it has passed.
  fly(craft, ship, { seconds, time, top, place, follower, strafe, turnRoom, breakTime, swing, isOverLand = false }, order) {
    if (this.ship !== ship) {
      this.ship = ship;
      this.isPast = false;
    }
    const { point } = this,
      reach = craft.squad?.target === ship && craft.squad.aimHp ? PART : ship.hitRadius || PART;
    this.aim(craft, ship, place, reach);
    const far = Math.hypot(point.x - craft.x, point.y - craft.y, isOverLand ? 0 : point.z - (craft.z || 0)),
      nearest = Math.max(reach + PASS.room, strafe * PASS.strafe);
    this.turnAwayOrBack(craft, far, nearest, place, breakTime, seconds);
    if (this.isPast) return this.flyPast(craft, ship, place, top, turnRoom, order);
    this.flyIn(craft, { far, nearest, top, time, place, swing: follower ? swing : 0 }, order);
    order.fire = ship;
    return order;
  }

  // The part of the ship its squadron goes for, each craft from its own side.
  aim(craft, ship, place, reach) {
    const { point } = this,
      { squad } = craft,
      at = squad?.target === ship && squad.aim ? squad.aim : ship,
      angle = Math.atan2(craft.y - at.y, craft.x - at.x) + ((place % 4) - 1.5) * FAN;
    point.x = at.x + Math.cos(angle) * reach * 0.3;
    point.y = at.y + Math.sin(angle) * reach * 0.3;
    point.z = at.z || 0;
  }

  turnAwayOrBack(craft, far, nearest, place, breakTime, seconds) {
    if (!this.isPast) {
      if (far > nearest) return;
      this.isPast = true;
      this.breaks = breakTime + (place % 3) * 0.4;
      this.heading = craft.heading + (place & 1 ? PASS.turn : -PASS.turn);
      return;
    }
    this.breaks -= seconds;
    const away = nearest + Math.max(COME_BACK.room, craft.speed * COME_BACK.seconds);
    if ((this.breaks <= 0 && far >= away) || this.breaks <= -LONGEST) this.isPast = false;
  }

  flyPast(craft, ship, place, top, turnRoom, order) {
    order.x = craft.x + Math.cos(this.heading) * PASS.side;
    order.y = craft.y + Math.sin(this.heading) * PASS.side;
    order.z = (ship.z || 0) + (place % 3 === 1 ? -1 : 1) * turnRoom;
    order.v = top;
    order.fire = null;
    craft.fstate.mode = 'break';
    return order;
  }

  flyIn(craft, { far, nearest, top, time, place, swing }, order) {
    const { point } = this,
      heading = Math.atan2(point.y - craft.y, point.x - craft.x),
      phase = time * SWING_RATE + craft.id * 1.7,
      slot = ((place % 4) - 1.5) * SPREAD * clamp((far - 600) / 1500, 0, 1),
      side = slot + (far > nearest * 2.5 ? Math.sin(phase) * Math.min(swing * (far > BOOST.from ? 6 : 1), far * (far > BOOST.from ? 0.45 : 0.12)) : 0);
    order.x = point.x - Math.sin(heading) * side;
    order.y = point.y + Math.cos(heading) * side;
    order.z = (craft.z || 0) + clamp(point.z + Math.cos(phase * 0.8) * Math.min(swing, far * 0.1) - (craft.z || 0), -400, 400);
    order.v = far > BOOST.from || (swing && far > nearest * 2) ? top * BOOST.pace : top;
    craft.fstate.mode = 'attack';
  }
}
