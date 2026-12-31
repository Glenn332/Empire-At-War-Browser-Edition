// Engines of a ship that are shot away, for <Engine_Flames> of <Battle_Effects> (flighteffects.js): those nearest to a hardpoint
// that is gone are dark. With a `Fire` in the row, the particle file it names burns there, as long as they are not repaired.
const MOST = { ship: 3, all: 12, systems: 420 }; // fires on a ship, on all of them, and particle files at once
const REACH = 6000; // units from the eye
const FILE_SIZE = 10; // the size fire files for craft are made for
const SIZE = { share: 0.2, least: 8, most: 120 }; // by the hull's radius

export class LostEngines {
  constructor(flight) {
    this.flight = flight;
    this.homes = new WeakMap(); // the hardpoint of each engine of a ship
    this.wanted = [];
    this.burning = new Map(); // by the hardpoint and the number of its engine
  }

  // The engines of a ship that still work, of all it has.
  working(unit, nozzles, fire) {
    const engines = unit.hardpoints?.filter(({ kind }) => kind === 'HARD_POINT_ENGINE') || [];
    if (engines.every(({ alive }) => alive)) return nozzles;
    const homes = this.homesOf(unit, nozzles, engines),
      lost = nozzles.map((nozzle, i) => ({ unit, nozzle, i, home: homes[i] })).filter(({ home }) => !home.alive);
    if (fire && !unit.hyper) this.burn(unit, lost, fire);
    return nozzles.filter((_, i) => homes[i].alive);
  }

  homesOf(unit, nozzles, engines) {
    let homes = this.homes.get(unit);
    if (homes?.length !== nozzles.length) {
      const away = ({ local }, { y, z }) => Math.hypot(local.y - y, local.z - z);
      homes = nozzles.map(nozzle => engines.reduce((nearest, engine) => (away(engine, nozzle) < away(nearest, nozzle) ? engine : nearest)));
      this.homes.set(unit, homes);
    }
    return homes;
  }

  // Fires on some of the lost engines, spread over them.
  burn(unit, lost, fire) {
    const { eye } = this.flight,
      away = Math.hypot(unit.x - eye.x, unit.y - eye.y, (unit.z || 0) - eye.z);
    if (away > REACH) return;
    const step = Math.max(1, lost.length / MOST.ship);
    for (let at = 0; at < lost.length; at += step) this.wanted.push({ ...lost[Math.floor(at)], fire, away });
  }

  // After all units of a frame: the nearest burn.
  end() {
    const shown = new Map(
      this.wanted
        .sort((one, other) => one.away - other.away)
        .slice(0, MOST.all)
        .map(row => [row.home.unit.id + ' ' + row.i, row])
    );
    this.wanted.length = 0;
    for (const [key, handle] of this.burning)
      if (!shown.has(key)) {
        handle.release();
        this.burning.delete(key);
      }
    for (const [key, row] of shown) if (!this.burning.has(key)) this.light(key, row);
  }

  light(key, { unit, nozzle, fire }) {
    const particles = this.flight.renderer.fxParticles;
    if (particles.systems.length >= MOST.systems || particles.state(fire) !== 'ready') return;
    const size = Math.min(SIZE.most, Math.max(SIZE.least, (unit.visualRadius || 10) * SIZE.share)),
      follow = frame => {
        this.flight.atPlaces(unit, [nozzle], at => Object.assign(frame, at));
        const speed = unit.speed || 0;
        Object.assign(frame, { rot: 0, scale: 1, vx: Math.cos(unit.heading) * speed, vy: Math.sin(unit.heading) * speed, vz: 0 });
      },
      handle = particles.spawn(fire, follow, { scale: size / FILE_SIZE });
    if (handle) this.burning.set(key, handle);
  }

  dispose() {
    for (const handle of this.burning.values()) handle.release();
    this.burning.clear();
  }
}
