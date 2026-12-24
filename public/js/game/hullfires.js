// Fires on the hulls of ships that have been in a battle for long, from <Hull_Fires>. How worn a ship is follows from
// its number and the time it has been there, so every player sees the same without a message; a script can say it
// itself (Fleet.Set_Fires). The largest fires near the camera are the mod's particle files, the others a few lights each.
import { battleIdOf } from './battleids.js';

const HULL_PER_FIRE = 25; // units of half a ship's length for each fire
const FEWEST = 8,
  MOST = 60;
const SIZE = { share: 0.039, least: 6, most: 90 };
const LIFT = 0.35;
const LEAST_SEEN = 0.0007; // smaller than this from the camera it is not drawn, as a share of the distance
const MOST_LIGHTS = 1800; // of all fires together
const FILES = { most: 10, reach: 4000 };
const MOST_SYSTEMS = 420;
const CLOSE = 60; // times its size: nearer than this a fire has all its flames
const EARLY = 60; // ships that were there before this second have been in the battle for a while
const EARLY_WEAR = 0.2;
const SPREADS = 0.08; // how much more of a ship burns each second once the script says so
const GROWS = 0.08; // the wear in which a fire grows to its size
const BLASTS = { every: 16, reach: 14000 };
const FILE_SIZE = 10; // the size fire and smoke files for craft are made for, by the hull they burn on

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const chance = (seed, scale = 91.7) => {
  const value = Math.sin(seed * scale + 47.3) * 43758.5453;
  return value - Math.floor(value);
};

// How worn a ship ends up, from its number: some hardly, a few all over.
export function wornTo(id, { least, most, wrecks, fresh }) {
  const kind = chance(id);
  if (kind < wrecks) return 1;
  return kind < wrecks + fresh ? least * chance(id + 0.5) : least + (most - least) * chance(id + 0.5);
}

export function wearAt(id, seconds, wasEarly, fires) {
  const [soon, late] = fires.after,
    takes = soon + (late - soon) * chance(id + 0.25),
    had = wasEarly ? EARLY_WEAR * chance(id + 0.75) : 0;
  return wornTo(id, fires) * clamp(had + seconds / Math.max(1, takes), 0, 1);
}

export const fireCount = halfLength => clamp(Math.round(halfLength / HULL_PER_FIRE), FEWEST, MOST);

export class HullFires {
  constructor(flight, options) {
    this.flight = flight;
    this.options = options;
    this.since = new WeakMap();
    this.places = new WeakMap();
    this.shown = new WeakMap(); // how worn a ship is drawn: it catches fire bit by bit
    this.close = [];
    this.burning = new Map();
    this.lights = 0;
  }

  begin() {
    this.close.length = 0;
    this.lights = 0;
  }

  // A ship's number in the battle, which is the same on every page.
  idOf(unit) {
    const { game } = this.flight.shooter;
    return (game && battleIdOf(game, unit)) ?? unit.id;
  }

  wearOf(unit, id) {
    const { world } = this.flight,
      { time } = world,
      asked = world.controlScreens?.fires?.[id];
    if (!this.since.has(unit)) this.since.set(unit, time);
    const since = this.since.get(unit),
      own = wearAt(id, time - since, since < EARLY, this.options);
    const wear = asked === undefined ? own : Math.max(own, asked),
      before = this.shown.get(unit) ?? wear,
      now = wear > before ? Math.min(wear, before + SPREADS * this.flight.dt) : wear;
    this.shown.set(unit, now);
    return now;
  }

  unit(unit, sprites) {
    if (unit.isFighter || !unit.isMobile || !(unit.hitA > 0)) return;
    const { flight, options } = this,
      { eye } = flight,
      away = Math.max(1, Math.hypot(eye.x - unit.x, eye.y - unit.y, eye.z - (unit.z || 0)) - unit.hitA),
      largest = clamp(unit.hitA * SIZE.share, SIZE.least, SIZE.most) * options.size;
    if (largest * 2 < away * LEAST_SEEN) return;
    const id = this.idOf(unit),
      wear = this.wearOf(unit, id);
    if (wear < 0.01) return;
    const count = fireCount(unit.hitA),
      lit = wear * count,
      places = this.placesOf(unit, count),
      { time } = flight.world;
    flight.atPlaces(unit, places.slice(0, Math.ceil(lit)), (at, index) => {
      const own = id * 7.1 + index,
        size = largest * (0.4 + 1.6 * chance(own) ** 3) * clamp((lit - index) / Math.max(1, GROWS * count), 0.2, 1);
      this.fire(unit, index, at, size, own, time, sprites);
    });
    if (options.blast && away < BLASTS.reach && Math.random() < (wear * flight.dt) / BLASTS.every) this.blast(unit, places, largest);
  }

  // Places spread over its hull, in the ship's own frame.
  placesOf(unit, count) {
    let places = this.places.get(unit);
    if (!(places?.length >= count)) this.places.set(unit, (places = this.findPlaces(unit, count)));
    return places;
  }

  findPlaces(unit, count) {
    const hull = this.flight.hullOf(unit),
      scale = unit.scale || 1,
      // so far off the hull that the light is not half hidden in it
      lift = clamp(unit.hitA * SIZE.share, SIZE.least, SIZE.most) * LIFT * this.options.size,
      from = Math.floor(chance(this.idOf(unit)) * (hull.length / 6));
    return Array.from({ length: count }, (_, i) => {
      const at = ((from + i * 7) % (hull.length / 6)) * 6;
      return { x: hull[at] * scale + hull[at + 3] * lift, y: hull[at + 1] * scale + hull[at + 4] * lift, z: hull[at + 2] * scale + hull[at + 5] * lift };
    });
  }

  fire(unit, index, at, size, own, time, sprites) {
    const { eye } = this.flight,
      away = Math.max(1, Math.hypot(eye.x - at.x, eye.y - at.y, eye.z - at.z));
    if (size < away * LEAST_SEEN || this.lights >= MOST_LIGHTS) return;
    if (this.options.fire && away < FILES.reach) this.close.push({ unit, index, size, worth: size / away });
    // the flames lean astern
    const flames = away < size * CLOSE ? 4 : 2,
      back = [-Math.cos(unit.heading), -Math.sin(unit.heading)];
    for (let i = 0; i < flames; i++) {
      const beat = 0.65 + 0.35 * Math.sin(time * (7 + 5 * chance(own + i)) + own * 9 + i * 2),
        far = size * 0.42 * i * (0.8 + 0.4 * beat),
        fade = 1 - i / flames;
      sprites.add(at.x + back[0] * far, at.y + back[1] * far, at.z + size * 0.08 * i, size * (1 - 0.55 * (i / flames)) * (0.8 + 0.3 * beat), 1, 0.36 + 0.3 * fade, 0.08 + 0.2 * fade ** 2, 0.9 * beat * fade);
    }
    this.lights += flames;
  }

  blast(unit, places, size) {
    this.flight.atPlaces(unit, [places[Math.floor(Math.random() * places.length)]], at => this.flight.play(this.options.blast, at.x, at.y, at.z, size / 60));
  }

  // The nearest and largest burn with the mod's own files.
  end() {
    const { fire, smoke } = this.options;
    if (!fire && !smoke) return;
    const shown = new Map(this.close.sort((one, other) => other.worth - one.worth).slice(0, FILES.most).map(row => [`${row.unit.id}:${row.index}`, row]));
    for (const [key, handles] of this.burning)
      if (!shown.has(key)) {
        for (const handle of handles) handle.release();
        this.burning.delete(key);
      }
    for (const [key, row] of shown) if (!this.burning.has(key)) this.light(key, row);
  }

  light(key, { unit, index, size }) {
    const particles = this.flight.renderer.fxParticles,
      place = this.placesOf(unit, index + 1)[index],
      follow = frame => {
        this.flight.atPlaces(unit, [place], at => Object.assign(frame, at));
        frame.rot = 0;
        frame.scale = 1;
        frame.vx = Math.cos(unit.heading) * (unit.speed || 0);
        frame.vy = Math.sin(unit.heading) * (unit.speed || 0);
        frame.vz = 0;
      },
      handles = [];
    for (const name of [this.options.fire, this.options.smoke]) {
      if (!name || particles.systems.length >= MOST_SYSTEMS || particles.state(name) !== 'ready') continue;
      const handle = particles.spawn(name, follow, { scale: size / FILE_SIZE });
      if (handle) handles.push(handle);
    }
    if (handles.length) this.burning.set(key, handles);
  }

  dispose() {
    for (const handles of this.burning.values()) for (const handle of handles) handle.release();
    this.burning.clear();
  }
}
