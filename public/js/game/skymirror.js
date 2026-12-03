import { db } from '../gamedata.js';

// The space battle over an Orbital Battlefront (see orbitlink.js) is fought in the space game's own frame; the sky
// battle over the battlefield draws a copy of it. Each of its units has a twin in the sky battle's World, which is
// never stepped: the twins only take the real units' places and poses, appear as they appear and die (with the
// sky battle's own explosions and falling wrecks) as they die.
// follow: how fast a twin closes on its unit's place each second (the space game steps in ticks; a share per
// second smooths that out), snap: further than this (space units) it is put there at once

const MIRROR = { follow: 14, snap: 600 };

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export class SkyMirror {
  constructor(battle, link) {
    this.battle = battle;
    this.link = link;
    this.twins = new Map();
  }

  get space() {
    return this.link.world;
  }

  // the sky battle's side for a unit of the space battle (by faction), else null (neutral things stay out)
  planOf(unit) {
    const name = String(unit.player?.factionName || unit.player?.team?.faction?.name || '').toUpperCase();
    return name ? this.battle.plan.find(p => p.faction === name) || null : null;
  }

  // the sides' stations' places in the space battle: where the sky battle lays the two fleets over the bases
  open() {
    const battle = this.battle,
      space = this.space;
    for (const p of battle.plan) p.faction = String(battle.game.factions[p.S.side] || '').toUpperCase();
    for (const p of battle.plan) {
      const station = space.units.find(u => !u.dead && u.isStation && this.planOf(u) === p);
      p.home = station ? { x: station.x, y: station.y } : null;
    }
    const [a, b] = battle.plan.map(p => p.home);
    if (!a || !b) return false;
    battle.full = true;
    battle.O = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    battle.inner.position.set(-battle.O.x, -battle.O.y, 0);
    return true;
  }

  // The twin of a unit, made in the sky battle's World at its place.
  make(unit) {
    const battle = this.battle,
      plan = this.planOf(unit),
      type = plan && unit.type && db.type(unit.type.name);
    if (!type) return null;
    let twin = null;
    battle.isolated(() => {
      const made = battle.w.spawn(type, plan.player, unit.x, unit.y, unit.heading || 0);
      twin = made?.fighters ? made.fighters[0] : made;
      if (made?.fighters) {
        for (const other of made.fighters.slice(1)) battle.w.removeUnit(other);
        made.fighters.length = twin ? 1 : 0;
      }
    });
    if (!twin) return null;
    twin.z = unit.z || 0;
    twin.mirrorOf = unit;
    return twin;
  }

  // Each land frame: twins for new units, places and poses for all, deaths and departures (and the drops' step).
  sync(dt) {
    const space = this.space,
      battle = this.battle;
    if (!space) return;
    // the drop ships flying through the space battle (see orbitdrops.js), by its own clock
    const spaceDt = this.time === undefined ? 0 : Math.max(0, Math.min(1, space.time - this.time));
    this.time = space.time;
    if (spaceDt > 0) battle.drops?.step(spaceDt);
    const seen = (this.seen ||= new Set()),
      k = Math.min(1, dt * MIRROR.follow);
    seen.clear();
    for (const unit of space.units) {
      if (unit.dead || !unit.type || unit.isProjectile) continue;
      let twin = this.twins.get(unit);
      if (twin === undefined) {
        twin = this.make(unit);
        this.twins.set(unit, twin);
      }
      if (!twin) continue;
      seen.add(unit);
      const far = Math.hypot(unit.x - twin.x, unit.y - twin.y) > MIRROR.snap,
        f = far ? 1 : k;
      twin.x += (unit.x - twin.x) * f;
      twin.y += (unit.y - twin.y) * f;
      twin.z += ((unit.z || 0) - twin.z) * f;
      twin.heading += wrap((unit.heading || 0) - twin.heading) * f;
      twin.pitch = unit.pitch || 0;
      twin.roll = unit.roll || 0;
      twin.speed = unit.speed || 0;
      twin.hyper = unit.hyper ? twin.hyper || { shown: true } : null;
    }
    for (const [unit, twin] of this.twins) {
      if (seen.has(unit)) continue;
      this.twins.delete(unit);
      if (!twin || twin.dead) continue;
      // shot down in space: it dies over the battlefield too (its explosion and wreck); gone otherwise (also when
      // it left the space battle for the surface, see orbitcraft.js)
      battle.isolated(() => (unit.dead && !unit.leftSpace ? battle.w.kill(twin, null) : battle.w.removeUnit(twin)));
    }
  }

  dispose() {
    this.twins.clear();
  }
}
