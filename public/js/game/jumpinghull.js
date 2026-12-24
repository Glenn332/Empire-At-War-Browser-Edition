// The hull of a ship during its jump, from <Hyperspace_Streaks Stretch="Yes">: it is drawn long along its way and comes
// from much farther than its jump in the battle begins, and it goes as far. Before it leaves its engines burn up, and a
// point of their light stays behind. Only the drawn hull changes, never the unit.
import { departureOf, hasLeapt } from './departure.js';
import { HYPER, LOGIC_FPS } from './sim.js';

const CRAFT = 22; // the length of a fighter, which the numbers below are for
const WAY = { lengths: 60, less: -0.25, most: 200000 };
const BRAKE = { frames: 10, more: 0.15 };
const LONGER = { share: 0.45, most: 1.1 };
const LEAVES = 18; // frames a jump out takes
const LEAVING_SPEED = 8000; // a ship as fast as this is leaving
const BURNS_LATE = 1.5; // how the engines grow over a whole departure: little at first
const POINT_TIME = 0.6;
const GLOW = { color: [0.35, 0.55, 1], every: 8, size: 0.55, strength: 0.35 };
const clamp01 = value => Math.min(1, Math.max(0, value));

const lengthOf = unit => Math.max(6, 2 * (unit.hitA || unit.visualRadius || 20));

export const isLeaving = unit => !unit.hyper && !unit.world?.ground && (hasLeapt(unit) || (!unit.isFighter && unit.speed >= LEAVING_SPEED));

// How much farther along its way a hull is drawn, at a frame after it is first seen or since it left.
export function wayLeft(length, frame) {
  const way = Math.min(WAY.most, length * WAY.lengths * (length / CRAFT) ** WAY.less),
    extra = Math.max(0, way - (HYPER.far - HYPER.gone[HYPER.show])),
    brake = BRAKE.frames * (length / CRAFT) ** BRAKE.more;
  return extra * (1 - clamp01(frame / brake)) ** 3;
}

// How bright they are: over the last seconds before it leaps, or over the whole departure.
export function burnOf({ leaving, spool }, seconds) {
  return seconds === 'Whole' ? clamp01(leaving / spool) ** BURNS_LATE : clamp01(1 - (spool - leaving) / seconds);
}

export class JumpingHulls {
  constructor(flight) {
    this.flight = flight;
    this.stretched = new Map(); // ships whose hull is drawn changed, and since when
    this.points = [];
  }

  // Frames since a ship was first seen in this jump. Another player's page is not told the frame.
  since(unit) {
    const { time } = this.flight.world;
    let entry = this.stretched.get(unit);
    if (!entry || entry.isLeaving !== isLeaving(unit)) this.stretched.set(unit, (entry = { from: time, isLeaving: isLeaving(unit), x: 0, y: 0, z: 0 }));
    entry.seen = time;
    return unit.hyper?.f > 0 ? Math.max(0, unit.hyper.f - HYPER.show) : (time - entry.from) * LOGIC_FPS;
  }

  // Draws the hull where it is in its jump. The answer is how far along its way it was moved and how far it flies in a
  // frame on top of its own speed.
  draw(unit, sprites) {
    if (unit.hyper && !unit.hyper.shown) return { shift: 0, faster: 0 };
    const length = lengthOf(unit),
      frame = this.since(unit),
      leaves = !unit.hyper,
      far = at => (leaves ? wayLeft(length, 0) * clamp01(at / LEAVES) ** 3 : -wayLeft(length, at)),
      shift = far(frame),
      faster = far(frame + 1) - shift,
      own = leaves ? (unit.speed || 0) / LOGIC_FPS : ownPace(unit),
      long = 1 + Math.min(LONGER.most, (LONGER.share * (own + faster)) / length),
      entry = this.stretched.get(unit),
      { obj } = unit;
    entry.x = unit.x + Math.cos(unit.heading) * shift;
    entry.y = unit.y + Math.sin(unit.heading) * shift;
    entry.z = unit.z || 0;
    obj.position.set(entry.x, entry.y, entry.z);
    obj.scale.set(unit.scale, unit.scale * long, unit.scale);
    obj.updateMatrix();
    this.glow(unit, entry, (long - 1) / LONGER.most, long, sprites);
    return { shift, faster };
  }

  glow(unit, at, strength, long, sprites) {
    if (strength < 0.02) return;
    const hull = this.flight.hullOf(unit),
      size = (unit.hitB || lengthOf(unit) * 0.2) * GLOW.size,
      scale = unit.scale || 1,
      fx = Math.cos(unit.heading),
      fy = Math.sin(unit.heading),
      [r, g, b] = GLOW.color;
    for (let i = 0; i < hull.length; i += 6 * GLOW.every) {
      const x = hull[i] * scale * long,
        y = hull[i + 1] * scale;
      sprites.add(at.x + fx * x - fy * y, at.y + fy * x + fx * y, at.z + hull[i + 2] * scale, size, r, g, b, GLOW.strength * strength);
    }
  }

  // The engines of a ship that is about to leave, white by the time it goes.
  burnUp(unit, sprites) {
    const departure = departureOf(unit);
    if (!departure || departure.gone) return;
    const strength = burnOf(departure, this.flight.effects.Hyperspace_Streaks.burnUp);
    if (!strength) return;
    const nozzles = this.flight.nozzlesOf(unit),
      size = Math.max(2, ((unit.hitB || 10) * 0.45) / Math.sqrt(nozzles.length)) * (0.4 + 0.6 * strength);
    this.flight.atPlaces(unit, nozzles, ({ x, y, z }) => {
      sprites.add(x, y, z, size, 0.5, 0.7, 1, (1.6 * strength) / Math.sqrt(nozzles.length));
      sprites.add(x, y, z, size * 0.4, 1, 0.98, 0.94, 0.8 * strength);
    });
  }

  // Hulls that are through get their own shape back, and ships that left leave a point of light.
  end(dt, sprites) {
    const { time } = this.flight.world;
    for (const [unit, entry] of this.stretched) {
      if (entry.seen === time && !unit.dead && (unit.hyper || isLeaving(unit))) continue;
      this.stretched.delete(unit);
      if (entry.isLeaving) this.points.push({ x: entry.x, y: entry.y, z: entry.z, size: lengthOf(unit), age: 0 });
      else if (!unit.dead && unit.obj) {
        unit.obj.scale.setScalar(unit.scale);
        unit.syncObj();
      }
    }
    if (!this.points.length) return;
    this.points = this.points.filter(point => {
      point.age += dt;
      const strength = clamp01(1 - point.age / POINT_TIME) ** 2;
      sprites.add(point.x, point.y, point.z, point.size * (0.5 + strength), 0.55, 0.75, 1, strength);
      return point.age < POINT_TIME;
    });
  }
}

// How far a ship comes in a frame of its jump in.
export function ownPace({ hyper }) {
  if (!(hyper?.f > 0)) return 0;
  const frame = Math.max(0, Math.min(HYPER.frames - 1, Math.floor(hyper.f)));
  return HYPER.gone[frame + 1] - HYPER.gone[frame];
}
