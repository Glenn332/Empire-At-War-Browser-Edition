// The space battle over an Orbital Battlefront (see orbitlink.js) is fought in the space game's own frame, in orbit
// far above the cloud: none of it is drawn over the battlefield. Only what comes down from it shows in the land
// battle's sky: the landing shuttles (shuttle.js, from where a drop ship left the space battle, see orbitdrops.js)
// and the squadrons sent down (orbitair.js). The sky battle keeps the space battle's map laid over the battlefield
// (the sides' stations over their bases), so a place in one is a place in the other.

export class SkyMirror {
  constructor(battle, link) {
    this.battle = battle;
    this.link = link;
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

  // Each land frame: the drops' step, by the space game's own clock.
  sync() {
    const space = this.space;
    if (!space) return;
    const spaceDt = this.time === undefined ? 0 : Math.max(0, Math.min(1, space.time - this.time));
    this.time = space.time;
    if (spaceDt > 0) this.battle.drops?.step(spaceDt);
  }

  dispose() {}
}
