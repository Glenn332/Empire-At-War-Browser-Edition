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

  // The sides' places in the space battle: where the sky battle lays the two fleets over the bases. A side's place
  // is its station; without one (a galactic conquest's attacker, a defender whose station is gone) the middle of
  // its ships; a side with nothing in space at all is opposite the other across the battle.
  open() {
    const battle = this.battle,
      space = this.space;
    for (const p of battle.plan) p.faction = String(battle.game.factions[p.S.side] || '').toUpperCase();
    for (const p of battle.plan) p.home = this.placeOf(p);
    let [a, b] = battle.plan.map(p => p.home);
    if (!a && !b) return false;
    const mid = { x: (space.min.x + space.max.x) / 2, y: (space.min.y + space.max.y) / 2 },
      across = o => ({ x: 2 * mid.x - o.x, y: 2 * mid.y - o.y });
    if (!a) a = battle.plan[0].home = across(b);
    if (!b) b = battle.plan[1].home = across(a);
    battle.full = true;
    battle.O = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    battle.inner.position.set(-battle.O.x, -battle.O.y, 0);
    return true;
  }

  placeOf(p) {
    const own = this.space.units.filter(u => !u.dead && this.planOf(u) === p && (u.isStation || u.isMobile)),
      station = own.find(u => u.isStation);
    if (station) return { x: station.x, y: station.y };
    if (!own.length) return null;
    let x = 0,
      y = 0;
    for (const u of own) {
      x += u.x;
      y += u.y;
    }
    return { x: x / own.length, y: y / own.length };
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
