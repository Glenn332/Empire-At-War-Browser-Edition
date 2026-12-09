// Flight Academy: flying lessons, alone, in one craft of each game. The battle side (StarfighterMode's methods, mixed
// in like the other modes'): the pilot's Hangar ship arriving, a target ship that does not shoot back, one drone
// fighter that does not shoot, and a craft that cannot be destroyed. The lessons themselves run on the pilot's page
// (sfacademyui.js), which calls academyStep's helpers here as each one is reached. Solo only: it never runs on the
// battle thread or in multiplayer (sfbattlelink.js wantsThread).

import { db } from '../gamedata.js';
import { sfSource, SF_SOURCES, fleetForFaction, rosterForFaction } from './sffactions.js';

// The craft each game's lessons are flown in, and the two sides (the faction table's keys). A game not listed flies
// its first side's first free craft against its second side.
export const ACADEMY = {
  base: { side: 'REBEL', enemy: 'EMPIRE', craft: 'X-Wing' },
  1125571106: { side: 'REBEL', enemy: 'EMPIRE', craft: 'X_Wing' }, // Thrawn's Revenge: the New Republic's X-wing
  1976399102: { side: 'EMPIRE', enemy: 'REBEL', craft: 'Clone_ARC_170' }, // Fall of the Republic: the Republic's ARC-170
  1770851727: { side: 'REBEL', enemy: 'EMPIRE', craft: 'X-Wing' }, // Remake
  2712013423: { side: 'REBEL', enemy: 'EMPIRE', craft: 'X-Wing' }, // Battlefront Commander GCW
  1397421866: { side: 'REBEL', enemy: 'EMPIRE', craft: 'R_X_Wing' } // Awakening of the Rebellion
};

// The two sides of this game's lessons, as faction-table keys.
export function academyPlan(source = sfSource()) {
  const own = ACADEMY[source];
  if (own) return own;
  const keys = Object.keys(SF_SOURCES[source]?.factions || SF_SOURCES.base.factions);
  return { side: keys[0], enemy: keys[1] || keys[0], craft: null };
}

// The Hangar squadron the lessons are flown in, for the pilot's faction: the plan's craft, else the first free one.
export function academyCraftKey(factionName, source = sfSource()) {
  const roster = rosterForFaction(factionName);
  const want = academyPlan(source).craft;
  const lead = r => db.type(r.key)?.list?.('Squadron_Units')?.[0] || r.key;
  return (want && roster.find(r => !r.bp && (r.key === want || lead(r) === want))?.key) || roster.find(r => !r.bp)?.key || roster[0]?.key || null;
}

// Where the target ship sits from the Hangar ship's launch point: this far ahead, and this far to one side, so a pilot
// who has not learnt to steer yet flies past it rather than into it. And how far the drone starts from it.
const TARGET_AHEAD = 2600,
  TARGET_ASIDE = 1400;
const DRONE_OFF = 900;
// The drone flies at this share of its craft's speed, so a new pilot can stay behind it.
const DRONE_PACE = 0.6;
// The target ship's hull never falls below this share: its hardpoints can be destroyed, the ship itself only at the end.
const TARGET_FLOOR = 0.5;
// The target ship's hull and hardpoints are this share of its kind's, so a new pilot's blasters take a hardpoint down
// in a pass or two.
const TARGET_HEALTH = 0.25;

export const academyMethods = {
  // The pilot's side: its Hangar ship, held in hyperspace until the battle goes live. The other side: the target ship,
  // ahead of the launch point. Nothing else of the map stays (no rocks, nebulae or ion storms to fly into).
  setupFlightAcademy() {
    const w = this.world;
    for (const u of [...w.units]) {
      if (u.dead) continue;
      u.dead = true;
      w.removeUnit(u);
    }
    const human = [...this.playerState.values()].find(ps => ps.player.human)?.player;
    const mySt = this.teamState.get(human?.team?.id) || [...this.teamState.values()][0];
    const enSt = this.otherTeam(mySt);
    this.academySide = mySt.index;
    this.spawnHangarShip(mySt);
    const hs = mySt.hangarShip;
    if (hs) {
      w.startHyperspace(hs);
      hs.hyper.holdUntil = 1e9;
    }
    if (enSt) {
      const dir = mySt.index === 0 ? 1 : -1;
      const x = Math.max(w.min.x + 1500, Math.min(w.max.x - 1500, mySt.stageAnchor.x + dir * TARGET_AHEAD));
      const cy = (w.min.y + w.max.y) * 0.5,
        y = mySt.stageAnchor.y + (mySt.stageAnchor.y > cy ? -1 : 1) * TARGET_ASIDE;
      const target = this.spawnCapital(enSt.owner, this.pickFor(enSt, 'frigate'), x, y, enSt.anchor.heading, 1, 'frigate', false);
      if (target) {
        target.holdFire = true;
        target.maxSpeed = 0;
        target.maxHealth *= TARGET_HEALTH;
        target.health = target.maxHealth;
        for (const hp of target.hardpoints || []) {
          hp.maxHealth *= TARGET_HEALTH;
          hp.health = Math.min(hp.health, hp.maxHealth);
        }
        enSt.frigates.push(target);
      }
    }
    // The pilot goes straight to their craft: no Hangar choice.
    for (const ps of this.playerState.values())
      if (ps.player.human) {
        ps.needsPick = false;
        ps.queuedShip = academyCraftKey(mySt.team.factionName || mySt.team.faction || ps.player.factionName);
      }
  },

  // The pilot's side's state, the target ship and the pilot's squadron (null before they launch).
  academyParts() {
    const mySt = [...this.teamState.values()].find(st => st.index === this.academySide);
    const enSt = mySt && this.otherTeam(mySt);
    const ps = [...this.playerState.values()].find(x => x.player.human);
    const squad = ps?.squad && !ps.squad.dead ? ps.squad : null;
    return { mySt, enSt, ps, squad, target: enSt?.frigates.find(f => f && !f.dead) || null };
  },

  // Each step: the pilot's craft is mended in full (it cannot be destroyed), their wingmen hold their fire until the
  // lesson on orders, and the target ship's hull stays above its floor. It has no shields, so its hardpoints go down to
  // a new pilot's blasters in a few passes.
  academyStep() {
    const { squad, target } = this.academyParts();
    if (squad)
      for (const f of squad.isSquad ? squad.fighters : [squad]) {
        if (f.dead) continue;
        f.sfInvincible = true;
        f.health = f.maxHealth;
        if (f.maxShield > 0) f.shield = f.maxShield;
        if (!this.world.isPossessed(f)) f.holdFire = !this.academyWingsFree;
      }
    if (target && target.health < target.maxHealth * TARGET_FLOOR) target.health = target.maxHealth * TARGET_FLOOR;
    // (it never fires: held each step, as its arrival can clear a hold set when it was placed)
    if (target) {
      target.shield = 0;
      target.holdFire = true;
    }
    if (this.academyDrone?.dead) this.academyDrone = null;
  },

  // The drone: one enemy fighter that circles the target ship, never shoots, and flies slower than its kind.
  academySpawnDrone() {
    const { enSt, target } = this.academyParts();
    if (!enSt || this.academyDrone) return this.academyDrone;
    const key = fleetForFaction(enSt.team.factionName || enSt.team.faction).aiFighters?.find(k => db.type(k));
    const t = key && db.type(key);
    if (!t) return null;
    const at = target || enSt.anchor;
    const sq = this.world.spawn(t, enSt.owner, at.x, at.y + DRONE_OFF + (target?.hitA || 0), enSt.anchor.heading);
    if (!sq) return null;
    const crew = sq.isSquad ? sq.fighters : [sq];
    for (const f of crew.slice(1)) {
      f.dead = true;
      this.world.removeUnit(f);
    }
    const drone = crew[0];
    drone.holdFire = true;
    drone.maxSpeed *= DRONE_PACE;
    drone.z = (target?.z || 0) + 120;
    if (sq.isSquad && target) sq.setOrder({ kind: 'guard', target });
    this.academyDrone = drone;
    return drone;
  },

  // The lessons are over: the target ship is destroyed and the battle ends.
  academyFinish() {
    const { mySt } = this.academyParts();
    if (!mySt || this.world.winner) return;
    this.endReason = 'academy';
    this.declareVictory(mySt);
  }
};
