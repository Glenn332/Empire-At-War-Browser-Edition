// What water does to craft that touch it, as a mod chooses: without a <Water_Contact> it stops them as the ground does, and
// breaks those that meet it fast. The rows count for a map or for all maps of a file, the first that names a craft for
// it; Control.Set_Water_Contact gives a single craft its own. The page that flies a craft sees to it, so everything here
// comes from numbers that every page has.
//
//   <Water_Contact Types="Shuttle, Transport" Does="Float" Deadly="0.5" Steep="35" Depth="1" />   in a <Ground> or <Grounds>
//   <Water_Contact Does="Slow" Slows="1.2" Least="0.3" Damage_A_Second="0.02" Shots="No" />
import { isNo, numberIn, words } from './effectrows.js';
import { lowestOf, lowOf } from './groundhits.js';

// What each of them is without numbers of its own. deadly: the share of its top speed into the water at which a craft is
// lost, 0 for never (null: as on the ground); steep: the angle at which it is, in degrees; damage: of all it has, at once, and a second; slows:
// how much of its speed it loses, a second; least: the share of its top speed it keeps; depth: how deep its lowest point
// lies in the water; push: how hard the water lifts or throws it; tilt: how far it follows the waves; drift: units a second they carry it along
const USUAL = { deadly: 0, steep: 90, damage: 0, hurts: 0, slows: 0, least: 0, depth: 0, push: 0, tilt: 0, drift: 0 };
const DOES = {
  Crash: { ...USUAL, deadly: null },
  Bounce: { ...USUAL, deadly: null, slows: 0.1, push: 0.6 },
  Slow: { ...USUAL, slows: 1.2, least: 0.3 },
  Stop: { ...USUAL, deadly: null, depth: 1, slows: 1.5, push: 4, tilt: 1 },
  Float: { ...USUAL, deadly: null, depth: 1, slows: 0.4, push: 4, tilt: 1 },
  Nothing: USUAL
};
const KINDS = Object.keys(DOES);
// name in the files and for scripts, its own, least, most
const NUMBERS = [
  ['Deadly', 'deadly', 0, 10],
  ['Steep', 'steep', 1, 90],
  ['Damage', 'damage', 0, 1],
  ['Damage_A_Second', 'hurts', 0, 10],
  ['Slows', 'slows', 0, 20],
  ['Least', 'least', 0, 1],
  ['Depth', 'depth', -100, 200],
  ['Push', 'push', 0, 20],
  ['Tilt', 'tilt', 0, 1],
  ['Drift', 'drift', 0, 200]
];
const DEEPEST = 6; // units under the place where it lies, past which a craft never goes that floats
const LEAVES = 0.35; // units over the water at which a craft that touched it has left it,
const SETTLES = 12; // and at which one that floats and does not point up (LIFTS) has: till then it sinks back onto it
const LIFTS = 0.08;
const HURTS_EVERY = 0.5;
const AGAIN = 1.2; // seconds before a touch hurts again
const NEAR_WATER = 100; // units over the highest wave under which craft are watched for a touch
const LIES_FLAT = 3; // how soon a craft that floats lies as the water does, a second
const SURE = 1.01;
const FLOATS = ['Float', 'Stop'];
const HOLDS = [...FLOATS, 'Slow']; // those in which a craft can go slower than it flies

// values: numbers and Does by their names in the files; null when Does is none of those known
export function contactFrom(values) {
  const does = KINDS.find(
    kind =>
      kind.toLowerCase() ===
      String(values?.Does ?? 'Crash')
        .trim()
        .toLowerCase()
  );
  if (!does) return null;
  const contact = { does, ...DOES[does] };
  for (const [name, own, least, most] of NUMBERS) contact[own] = numberIn(values?.[name], contact[own], least, most);
  return contact;
}

// The same as a script gave it, for the other pages and for the script itself.
export const contactValues = ({ does, ...contact }) => ({
  Does: does,
  ...Object.fromEntries(NUMBERS.filter(([, own]) => contact[own] !== null).map(([name, own]) => [name, contact[own]]))
});

// The rows of these nodes, the first node's first, as [{ types, contact }], and whether shots go through the water: as the
// first row with Shots says
export function readWaterContacts(nodes) {
  const rows = [];
  let shotsPass = null;
  for (const node of nodes)
    for (const { attrs } of node?.all('Water_Contact') || []) {
      const contact = contactFrom(attrs);
      if (attrs.Shots !== undefined) shotsPass ??= isNo(attrs.Shots);
      if (contact) rows.push({ types: words(attrs.Types), contact });
      else console.warn(`<Water_Contact Does="${attrs.Does}">: ${KINDS.join(', ')} are known`);
    }
  return { rows, shotsPass: !!shotsPass };
}

const isMeant = ({ types }, { type }) => {
  if (!types.length || types.includes('*')) return true;
  const name = type.name.toUpperCase(),
    kinds = words(type.str?.('CategoryMask'));
  return types.some(word => name.includes(word) || kinds.includes(word));
};

// What water does to a craft, or null when it is ground to it. id: the number it has in the battle
export function contactOf({ ground, controlRules }, craft, id = craft.id) {
  if (!ground || ground.water === null) return null;
  const own = controlRules?.orders.of(id).water;
  if (own) return own;
  const { waterContacts } = ground.numbers;
  return waterContacts.length ? waterContacts.find(row => isMeant(row, craft))?.contact || null : null;
}

// How fast into what it met a craft is lost, where that was water with a speed of its own for it.
export const deadlyAt = (ground, contact, craft, { x, y, z }) =>
  contact && contact.deadly !== null && Math.abs(z - lowOf(craft) - ground.waterAt(x, y)) < DEEPEST ? contact.deadly : undefined;

const touched = new WeakMap(); // craft in the water now: { hurtAt, at, holds }, `at` the time it was last seen to
const lastHurt = new WeakMap();
// Whether the water slows it or carries it, so that it does not have to keep the speed it needs to fly.
export const isHeldByWater = (craft, time) => {
  const { holds, at } = touched.get(craft) || {};
  return !!holds && time - at < HURTS_EVERY;
};

// Water is ground to it now: a touch after this is a new one.
export const leaveWater = craft => touched.delete(craft);

const dot = (one, other) => one.x * other.x + one.y * other.y + one.z * other.z;
const unit = ({ x, y, z }) => {
  const long = Math.hypot(x, y, z) || 1;
  return { x: x / long, y: y / long, z: z / long };
};

// A craft on its way to a place, where no ground is. Null while it is clear of the water, else what becomes of it:
// { x, y, z, way, speed, harm, flat } with way the one it flies on, harm the share of all it has that it loses, and flat how
// much of the way to lying as `normal` has the water it goes in this step.
export function touchWater(ground, contact, craft, at, way, { speed, top, seconds, time }) {
  const water = ground.waterAt(at.x, at.y),
    low = lowOf(craft),
    state = touched.get(craft),
    over = at.z - low - (water - Math.min(0, contact.depth)); // (one that lies over the water touches its own air there)
  if (over >= (state ? SETTLES : 0)) {
    if (state) touched.delete(craft);
    return null;
  }
  const normal = ground.waterNormal(at.x, at.y, { x: 0, y: 0, z: 1 });
  if (over >= LEAVES && !(FLOATS.includes(contact.does) && dot(way, normal) < LIFTS)) {
    touched.delete(craft);
    return null;
  }
  // (a script can change what the water does to one that is in it)
  if (state) Object.assign(state, { at: time, holds: HOLDS.includes(contact.does) });
  const into = Math.max(0, -dot(way, normal)),
    met = { x: at.x, y: at.y, z: at.z, way, speed, harm: 0, flat: 0, normal };
  if (!state) {
    touched.set(craft, { hurtAt: time + HURTS_EVERY, at: time, holds: HOLDS.includes(contact.does) });
    const deadly = contact.deadly ?? ground.numbers.deadly;
    if ((deadly && (into * speed) / top >= deadly) || (contact.steep < 90 && into >= Math.sin((contact.steep * Math.PI) / 180)))
      return { ...met, harm: SURE };
    if (contact.damage && !(time - lastHurt.get(craft) < AGAIN)) {
      met.harm = contact.damage;
      lastHurt.set(craft, time);
    }
  } else if (contact.hurts && time >= state.hurtAt) {
    state.hurtAt = time + HURTS_EVERY;
    met.harm = contact.hurts * HURTS_EVERY;
  }
  REACTS[contact.does]?.(met, { contact, into, top, seconds, isNew: !state, rest: water + low - contact.depth, normal });
  return met;
}

function slow(met, { contact, top, seconds }) {
  const least = contact.least * top;
  if (met.speed > least) met.speed = Math.max(least, met.speed * Math.exp(-contact.slows * seconds));
}

function float(met, how) {
  const { contact, seconds, rest, normal } = how;
  if (met.z < rest || dot(met.way, normal) < LIFTS)
    met.z = Math.max(rest - DEEPEST, met.z + (rest - met.z) * (1 - Math.exp(-contact.push * seconds)));
  // (its nose comes up out of the water, and it can lift off whenever it points up)
  const inward = Math.min(0, dot(met.way, normal));
  met.way = unit({ x: met.way.x - normal.x * inward, y: met.way.y - normal.y * inward, z: met.way.z - normal.z * inward });
  met.flat = contact.tilt * (1 - Math.exp(-LIES_FLAT * seconds));
  met.x += normal.x * contact.drift * seconds;
  met.y += normal.y * contact.drift * seconds;
  slow(met, how);
}

const REACTS = {
  Slow: slow,
  Float: float,
  Stop(met, how) {
    if (how.isNew) met.speed = 0;
    float(met, how);
  },
  Bounce(met, { contact, into, rest, normal }) {
    met.z = Math.max(met.z, rest);
    if (!into) return;
    const off = into * (1 + contact.push);
    met.way = unit({ x: met.way.x + normal.x * off, y: met.way.y + normal.y * off, z: met.way.z + normal.z * off });
    met.speed *= 1 - Math.min(0.9, contact.slows);
  }
};

// ---- for the mode's script ----

const TOUCHES = 0.6; // units over the water that count as on it,
const CLEARS = 4; // and for one that was on it already: a joined player's craft is seen a moment late, and waves move

// room: how far over the water still counts. One that is made to lie over it (Depth below 0) is on it there.
export function isOnWater(world, craft, room = TOUCHES) {
  const { ground } = world;
  if (ground.water === null) return false;
  const over = Math.max(0, -(contactOf(world, craft)?.depth || 0));
  return (craft.z || 0) - lowestOf(craft) <= ground.waterAt(craft.x, craft.y) + over + room;
}

// Craft that came down on the water or left it, looked at where the battle runs, whoever flies them.
export class WaterWatch {
  constructor() {
    this.low = new Map(); // craft near the water: { speed, person, isOn, clearAt }, with clearAt the last time they were on it
  }

  // personIn(craft): who flies it; tell(what, craft, person, speed): 'On_Water_Touched' or 'On_Water_Left'
  step(world, personIn, tell) {
    const { ground, units, time } = world,
      near = ground.water + (ground.waves?.isSolid ? ground.waves.crest : 0) + NEAR_WATER;
    for (const craft of units) {
      if (!craft.isFighter || craft.dead || craft.hyper) continue;
      const known = this.low.get(craft);
      if (!known && (craft.z || 0) > near) continue;
      const seen = known || { isOn: false, speed: craft.speed },
        isOn = isOnWater(world, craft, seen.isOn ? CLEARS : TOUCHES);
      seen.person = personIn(craft);
      if (isOn) {
        if (!seen.isOn) tell('On_Water_Touched', craft, seen.person, Math.max(seen.speed || 0, craft.speed));
        Object.assign(seen, { isOn, clearAt: time });
      } else if (seen.isOn && time - seen.clearAt > HURTS_EVERY) {
        seen.isOn = false;
        tell('On_Water_Left', craft, seen.person);
      }
      seen.speed = craft.speed;
      if (seen.isOn || (craft.z || 0) <= near) this.low.set(craft, seen);
      else this.low.delete(craft);
    }
    for (const [craft, { isOn, person, speed }] of this.low) {
      if (!craft.dead) continue;
      // (one that was lost as it touched it is no longer among the units)
      if (!isOn && isOnWater(world, craft, CLEARS)) tell('On_Water_Touched', craft, person, Math.max(speed || 0, craft.speed));
      this.low.delete(craft);
    }
  }
}
