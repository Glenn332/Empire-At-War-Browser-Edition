// Gates in space or over land that a mode's script sets up (the Lua object Gates): lines and spaces units come through, such
// as the mouth of a tunnel, the edge of a minefield or a crate to pick up. The way each unit went in a step is tested, so
// none is too fast for a thin gate, and the script hears the moment within that step. Only where the battle runs.
import { nameIn } from './controlrules.js';
import { asNumber } from './scriptdisplay.js';

const MOST = 256;
const WIDEST = 20000;
// whose way is looked at, by the value Units of a gate; people always count, whatever they fly
const UNITS = {
  Craft: unit => unit.isFighter || !!unit.pilot,
  Ships: unit => !unit.isFighter,
  All: () => true
};
const DEGREES = 180 / Math.PI;

const within = (value, least, most) => Math.min(most, Math.max(least, value));

// where: { x, y, z }; values: { Radius } for a ball, with Facing (and Pitch) for a ring, and Width and Height for a frame
export function gateFrom({ x, y, z = 0 }, { Facing, Pitch, Radius, Width, Height } = {}) {
  const isFlat = Number.isFinite(Facing) || Number.isFinite(Width),
    size = value => within(asNumber(value), 1, WIDEST),
    gate = { x, y, z, radius: 0, reach: 0, normal: null };
  if (!Number.isFinite(Width) && !Number.isFinite(Radius)) throw new Error('Gates.Set needs a Radius, or a Width and a Height');
  if (isFlat) {
    const facing = asNumber(Facing) / DEGREES,
      pitch = asNumber(Pitch) / DEGREES,
      flat = Math.cos(pitch);
    gate.normal = [Math.cos(facing) * flat, Math.sin(facing) * flat, Math.sin(pitch)];
    gate.side = [-Math.sin(facing), Math.cos(facing), 0];
    gate.up = [-Math.cos(facing) * Math.sin(pitch), -Math.sin(facing) * Math.sin(pitch), flat];
  }
  if (Number.isFinite(Width)) {
    gate.wide = size(Width) / 2;
    gate.high = size(Height ?? Width) / 2;
    gate.reach = Math.hypot(gate.wide, gate.high);
  } else gate.reach = gate.radius = size(Radius);
  return gate;
}

const dot = ([x, y, z], [a, b, c]) => x * a + y * b + z * c;

// What a line from one place to another passes of a gate: a list of { share, forward }, with share from 0 to 1 along the line.
export function passesOf(gate, from, to) {
  const start = [from.x - gate.x, from.y - gate.y, from.z - gate.z],
    way = [to.x - from.x, to.y - from.y, to.z - from.z],
    far = Math.hypot(...way);
  if (!far || Math.hypot(...start) > gate.reach + far) return [];
  if (!gate.normal) return passesOfBall(gate, start, way);
  const before = dot(start, gate.normal),
    after = before + dot(way, gate.normal);
  if (before < 0 === after < 0) return [];
  const share = before / (before - after),
    place = start.map((value, i) => value + way[i] * share),
    isInside = gate.radius
      ? Math.hypot(...place) <= gate.radius
      : Math.abs(dot(place, gate.side)) <= gate.wide && Math.abs(dot(place, gate.up)) <= gate.high;
  return isInside ? [{ share, forward: before < 0 }] : [];
}

// Into a ball is forward, out of it is not.
function passesOfBall({ radius }, start, way) {
  const long = dot(way, way),
    along = dot(start, way),
    root = along * along - long * (dot(start, start) - radius * radius);
  if (root <= 0) return [];
  const isOn = share => share > 0 && share <= 1;
  return [
    { share: (-along - Math.sqrt(root)) / long, forward: true },
    { share: (-along + Math.sqrt(root)) / long, forward: false }
  ].filter(({ share }) => isOn(share));
}

export class Gates {
  constructor() {
    this.byName = new Map();
    this.places = new WeakMap(); // where each craft was after the last step
  }

  set(name, where, values) {
    const gate = gateFrom(where, values),
      counts = UNITS[nameIn(Object.keys(UNITS), values?.Units ?? 'Craft', 'kind of units for a gate')];
    if (this.byName.size >= MOST && !this.byName.has(name)) throw new Error(`No more than ${MOST} gates can stand at once`);
    this.byName.set(name, { ...gate, counts, values: { ...values } });
  }

  // A craft that was put somewhere else has flown through nothing on the way.
  forget(unit) {
    this.places.delete(unit);
  }

  // What craft passed in the step that ends now, in the order of time: { name, unit, time, forward }.
  step({ units, time }, seconds) {
    const passes = [];
    if (!this.byName.size) {
      // (or the first step of the next gate would count the whole way since the last one went)
      this.places = new WeakMap();
      return passes;
    }
    for (const unit of units) {
      if (unit.dead || unit.isStructure || (unit.squad && unit.squad.fighters[0] !== unit)) continue;
      const before = this.places.get(unit),
        now = { x: unit.x, y: unit.y, z: unit.z || 0 };
      this.places.set(unit, now);
      if (!before || unit.hyper) continue;
      for (const [name, gate] of this.byName) {
        if (!gate.counts(unit)) continue;
        for (const { share, forward } of passesOf(gate, before, now))
          passes.push({ name, unit, time: time - seconds * (1 - share), forward });
      }
    }
    return passes.sort((one, other) => one.time - other.time);
  }
}

export function gatesObject(scripts) {
  const gates = () => {
    if (scripts.land || !scripts.game.spaceShooter) throw new Error('Gates needs a battle in space with Direct_Control');
    return (scripts.world.gates ||= new Gates());
  };
  return {
    __wrap: true,
    __name: 'Gates',
    // the same name again moves or changes a gate
    Set: (name, position, values) => {
      const where = scripts.at(position);
      if (!where) throw new Error('Gates.Set needs a position');
      gates().set(String(name), where, values && typeof values === 'object' ? values : {});
    },
    // { Position } and the values it was set with, or nil
    Get: name => {
      const gate = gates().byName.get(String(name));
      return gate && { ...gate.values, Position: scripts.pos(gate.x, gate.y, gate.z) };
    },
    Get_Names: () => [...gates().byName.keys()],
    // the units inside a ball now
    Get_Inside: name => {
      const gate = gates().byName.get(String(name));
      if (!gate || gate.normal) return [];
      return scripts.world.units
        .filter(unit => !unit.dead && !unit.hyper && gate.counts(unit) && !(unit.squad && unit.squad.fighters[0] !== unit))
        .filter(unit => Math.hypot(unit.x - gate.x, unit.y - gate.y, (unit.z || 0) - gate.z) <= gate.radius)
        .map(unit => scripts.wrap(unit.squad || unit));
    },
    Remove: name => void gates().byName.delete(String(name)),
    Remove_All: () => gates().byName.clear(),
    __missing: scripts.absent('Gates')
  };
}
