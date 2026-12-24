// Flight Academy: flying lessons, alone. The battle side (StarfighterMode's methods, mixed in like the other modes'): the
// pilot's Hangar ship arriving, a target ship that does not shoot back, drones that do not shoot, an enemy Hero that
// does, and a craft that cannot be destroyed. Which of them a battle has is its part's (sfacademyparts.js). The lessons
// run on the pilot's page (sfacademyui.js, sfacademylessons.js), which calls the helpers here as each is reached. Solo
// only: it never runs on the battle thread or in multiplayer (sfbattlelink.js wantsThread).

import { db } from '../gamedata.js';
import { sfSource, sfOwn, SF_SOURCES, fleetForFaction, rosterForFaction } from './sffactions.js';
import { normalizeSquadStats } from './sfstats.js';
import { academyPart, ACADEMY_DRONES, ACADEMY_ROLES } from './sfacademyparts.js';
import { heroAbilityKinds, heroAbilities, heroAbilityBlock } from './sfheroabilities.js';
import { useAbility } from './abilities.js';
import { seedSim } from './simrandom.js';
import { starfighterCapabilities, starfighterProfileForType } from './sfdefs.js';
import { playerLeadPoint } from './sfdogfightai.js';
import { isGun } from './sfheat.js';

// The craft each game's lessons are flown in, and the two sides (the faction table's keys). A game not listed flies
// its first side's first free craft against its second side. A row may also name (by craft or Hangar key) a `target`
// ship, the `hero` the pilot flies and the enemy Hero (`villain`) in Heroes and Villains, and the craft of each role in
// Fighter Types (`roles: { interceptor, multirole, bomber }`); what it does not name is picked by rule.
// Every supported game names its two Heroes, so the lessons on them are the same each time: the Millennium Falcon
// against Darth Vader where it has them, else a Hero whose ability protects it against one that uses its ability on the
// pilot (Humanity's Retaliation has none of those: a Zealot, who jams).
const VADER = 'Darth_Vader_TIE_Fighter_Squadron';
const REMAKE = { side: 'REBEL', enemy: 'EMPIRE', craft: 'X-Wing', hero: 'Millennium_Falcon', villain: 'Black_Squadron' }; // (Vader's)
export const ACADEMY = {
  base: { side: 'REBEL', enemy: 'EMPIRE', craft: 'X-Wing', hero: 'Millennium_Falcon', villain: VADER },
  // Thrawn's Revenge: the New Republic's X-wing; Blue Squadron's shields, and Stele's Tractor Beam
  1125571106: { side: 'REBEL', enemy: 'EMPIRE', craft: 'X_Wing', hero: 'Alexandra_Winger_Blue_Squadron_MP', villain: 'Maarek_Stele_181st_Squadron_MP' },
  // Fall of the Republic: the Republic's ARC-170; Odd Ball's jamming, and the 31st Flight's Buzz Droids
  1976399102: { side: 'EMPIRE', enemy: 'REBEL', craft: 'Clone_ARC_170', hero: 'Odd_Ball_ARC170_Squad_Seven_Squadron_MP', villain: 'DFS1VR_31st_Squadron' },
  1770851727: REMAKE, // Remake 4.0
  2894927178: REMAKE, // Remake 3.5
  3689306867: { ...REMAKE, villain: 'R5_Black_Squadron' }, // Remake 5.0
  2794270450: REMAKE, // Clone Wars Holdout Factions
  2712013423: { side: 'REBEL', enemy: 'EMPIRE', craft: 'X-Wing', hero: 'Millennium_Falcon', villain: VADER }, // Battlefront Commander GCW
  1397421866: { side: 'REBEL', enemy: 'EMPIRE', craft: 'R_X_Wing', hero: 'Millennium_Falcon', villain: VADER }, // Awakening of the Rebellion
  // Humanity's Retaliation: the UNSC's Sabre; Master Chief's Overshield
  1886416517: { side: 'REBEL', enemy: 'EMPIRE', craft: 'Sabre', hero: 'HR_Chief_Broadsword_Squadron', villain: 'HR_Zealot_Seraph_Squadron' }
};

// The two sides of this game's lessons, as faction-table keys.
export function academyPlan(source = sfSource()) {
  const own = sfOwn(ACADEMY, source);
  if (own) return own;
  const keys = Object.keys(SF_SOURCES[source]?.factions || SF_SOURCES.base.factions);
  return { side: keys[0], enemy: keys[1] || keys[0], craft: null };
}

const leadType = r => db.type(r.key)?.list?.('Squadron_Units')?.[0] || r.key;
const named = (roster, want) => (want && roster.find(r => r.key === want || leadType(r) === want)) || null;

// The Hangar squadron the lessons are flown in, for the pilot's faction: the plan's craft, else the first free one.
export function academyCraftKey(factionName, source = sfSource()) {
  const roster = rosterForFaction(factionName),
    free = roster.filter(r => !r.bp);
  return (named(free, academyPlan(source).craft) || free[0] || roster[0])?.key || null;
}

// The Hero the pilot flies: the plan's, else one with Plot Armor, else the one with the most abilities to try.
export function academyHeroKey(factionName, source = sfSource()) {
  const heroes = rosterForFaction(factionName).filter(r => r.hero),
    worth = r => {
      const kinds = heroAbilityKinds(r.key);
      return (kinds.includes('INVULNERABILITY') ? 10 : 0) + kinds.length;
    };
  return (named(heroes, academyPlan(source).hero) || heroes.sort((a, b) => worth(b) - worth(a))[0])?.key || null;
}

// The enemy Hero: the plan's, else the first with an ability to meet, else the first.
export function academyVillainKey(factionName, source = sfSource()) {
  const heroes = rosterForFaction(factionName).filter(r => r.hero);
  return (named(heroes, academyPlan(source).villain) || heroes.find(r => heroAbilityKinds(r.key).length) || heroes[0])?.key || null;
}

// The side's craft of a role: the plan's, else its first free one, else one that costs BP; null when it has none.
export function academyRoleKey(factionName, role, source = sfSource()) {
  const all = rosterForFaction(factionName).filter(r => r.kind === role);
  return (named(all, academyPlan(source).roles?.[role]) || all.find(r => !r.bp) || all[0])?.key || null;
}

// Whether this game has what part `id` is about: a Hero on the pilot's side, or craft of at least two roles.
export function academyHas(id, source = sfSource()) {
  const { craft } = academyPart(id),
    { side } = academyPlan(source);
  if (craft === 'hero') return !!academyHeroKey(side, source);
  if (craft === 'roles') return ACADEMY_ROLES.filter(r => academyRoleKey(side, r, source)).length > 1;
  return true;
}

// The target ship, the same every time in a game: the plan's `target` if it has one, else the first ship of the enemy's
// table (frigates first, then the other slots) with a gun that can be shot off. A ship with no hardpoints would leave
// the lessons on hardpoints with nothing to aim at. (A game none of whose guns can be shot off, as Humanity's
// Retaliation, gets its first ship with guns: the lessons make the target's guns destroyable, setupFlightAcademy.)
const TARGET_SLOTS = ['frigate', 'escortFrigate', 'cruiser', 'corvette', 'capital', 'carrier'];
const armed = (t, off) =>
  !!t &&
  t.list('HardPoints').some(n => {
    const h = db.hardpoint(n);
    return !!h && !!h.str('Fire_Projectile_Type') && (!off || h.bool('Is_Destroyable', true));
  });
export function academyTargetKey(fleet, source = sfSource()) {
  const want = academyPlan(source).target;
  if (want && armed(db.type(want), false)) return want;
  for (const off of [true, false])
    for (const slot of TARGET_SLOTS)
      for (const e of fleet?.ships?.[slot] || []) {
        const name = Array.isArray(e) ? e[0] : e;
        if (armed(db.type(name), off)) return name;
      }
  return null;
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
// The enemy Hero has this share of its hull and shields, so a pilot alone can shoot it down before long. It comes in this
// far ahead of the pilot, or towards the middle of the map where there is no room ahead. It keeps its ability for the
// lesson on it: it uses it this long after that begins (s), the first time the pilot is this near.
const VILLAIN_HEALTH = 0.5,
  VILLAIN_AHEAD = 2200,
  VILLAIN_USES = 3,
  VILLAIN_NEAR = 1050;
// Until then weapons (a Hero's auto-turret too) cannot take its hull below this share, but for no longer than this into
// the lesson (s): a pilot who never lets it face them still shoots it down.
const VILLAIN_FLOOR = 0.5,
  VILLAIN_WAITS = 20;
// How far inside the map's edge a part with no target ship starts, and how far clear of the Hangar ship's side.
const START_IN = 700,
  START_ASIDE = 400;
// The seed of every part with lessons, so that each run of one is the same battle.
const LESSON_SEED = 1138;
// Target Practice's drones: how far from the pilot they come in, how long after one is shot down the next does (s), and
// how far off one is left behind: it leaves, and comes in again near the pilot.
const PRACTICE_OFF = 1100,
  PRACTICE_BACK = 4,
  PRACTICE_FAR = 4000;
// A practice kill is the pilot's if they hit the drone this recently (s): one lost in a crash is not.
const KILL_MEMORY = 10;
// Time on target: the pilot's nose this near (radians) where their shots would meet a drone in reach, as the aim assist
// has it (sfguns.js fireFighterSingle).
const ON_TARGET = 0.075,
  GUN_REACH = 2200;

const _lead = { x: 0, y: 0, z: 0 };
// The faction table's key for a side.
const sideOf = st => st.team.factionName || st.team.faction;

// The share of the pilot's blaster shots that hit, in percent.
export const academyAccuracy = T => (T.shots > 0 ? Math.min(100, Math.round((100 * T.hits) / T.shots)) : 0);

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
    // (nor what the clouds and rocks do to a craft: a nebula would block a Hero's ability in the lesson on it)
    w.fields.length = 0;
    if (w.radarFields) w.radarFields.length = 0;
    const human = [...this.playerState.values()].find(ps => ps.player.human)?.player;
    const mySt = this.teamState.get(human?.team?.id) || [...this.teamState.values()][0];
    const enSt = this.otherTeam(mySt);
    this.academySide = mySt.index;
    // the part being flown (sfacademyparts.js): the set-up's, else Basic Training
    const part = (this.academyPart = academyPart(this.options.academy));
    if (!part.endless) seedSim(LESSON_SEED);
    this.spawnHangarShip(mySt);
    const hs = mySt.hangarShip;
    if (hs) {
      w.startHyperspace(hs);
      hs.hyper.holdUntil = 1e9;
    }
    const dir = mySt.index === 0 ? 1 : -1;
    // With no ship to fly at, a pilot who only reads the cards flies straight on: they start from their own edge of the
    // map, beside the Hangar ship, with all of it ahead. (Ahead of a big Hangar ship there can be half of it left.)
    if (hs && !part.ship && !part.endless) {
      const aside = (hs.y > (w.min.y + w.max.y) / 2 ? -1 : 1) * ((this.hullOf(hs.type.name)?.hy || 150) + START_ASIDE);
      mySt.stageAnchor = this.clearPoint(dir > 0 ? w.min.x : w.max.x, hs.y + aside, mySt.anchor.heading, START_IN);
    }
    if (enSt && part.ship) {
      const x = Math.max(w.min.x + 1500, Math.min(w.max.x - 1500, mySt.stageAnchor.x + dir * TARGET_AHEAD));
      const cy = (w.min.y + w.max.y) * 0.5,
        y = mySt.stageAnchor.y + (mySt.stageAnchor.y > cy ? -1 : 1) * TARGET_ASIDE;
      const target = this.spawnCapital(enSt.owner, academyTargetKey(enSt.fleet) || this.pickFor(enSt, 'frigate'), x, y, enSt.anchor.heading, 1, 'frigate', false);
      if (target) {
        target.holdFire = true;
        target.maxSpeed = 0;
        // (weapons cannot take it below this, nor destroy it with its last hardpoint: later lessons need it)
        target.sfHullFloor = TARGET_FLOOR;
        target.maxHealth *= TARGET_HEALTH;
        target.health = target.maxHealth;
        // (its guns can always be shot off here, so the lesson on hardpoints has something to destroy)
        const guns = (target.hardpoints || []).filter(h => h.isWeapon);
        if (!guns.some(h => h.destroyable && h.targetable)) for (const hp of guns) hp.destroyable = hp.targetable = true;
        for (const hp of target.hardpoints || []) {
          hp.maxHealth *= TARGET_HEALTH;
          hp.health = Math.min(hp.health, hp.maxHealth);
        }
        enSt.frigates.push(target);
      }
    }
    // The pilot goes straight to their craft, with no Hangar choice, unless picking it is part of it.
    for (const ps of this.playerState.values())
      if (ps.player.human) {
        const faction = sideOf(mySt);
        const key =
          part.craft === 'hero'
            ? academyHeroKey(faction)
            : part.craft === 'roles'
              ? ACADEMY_ROLES.map(r => academyRoleKey(faction, r)).find(Boolean)
              : part.craft === 'hangar'
                ? null
                : academyCraftKey(faction);
        ps.needsPick = !key;
        ps.queuedShip = key;
        ps.bp = Math.max(0, ...rosterForFaction(faction).filter(r => (key ? r.key === key : true)).map(r => r.bp || 0));
      }
    if (part.endless) this.academyCount();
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
    const { mySt, squad, target } = this.academyParts(),
      part = this.academyPart;
    if (mySt?.hangarShip) mySt.hangarShip.holdFire = true;
    if (squad && part.alone) this.academyDismiss(squad);
    if (squad) this.academyKeepIn(squad.isSquad ? squad.fighters : [squad]);
    if (squad)
      for (const f of squad.isSquad ? squad.fighters : [squad]) {
        if (f.dead) continue;
        f.sfInvincible = true;
        f.health = f.maxHealth;
        if (f.maxShield > 0) f.shield = f.maxShield;
        if (part.locked && !this.world.isPossessed(f)) f.holdFire = !this.academyWingsFree;
      }
    if (target && target.health < target.maxHealth * TARGET_FLOOR) target.health = target.maxHealth * TARGET_FLOOR;
    // (it never fires: held each step, as its arrival can clear a hold set when it was placed)
    if (target) {
      target.shield = 0;
      target.holdFire = true;
    }
    if (this.academyDrone?.dead) this.academyDrone = null;
    if (this.academyFoe?.dead) {
      this.academyFoe = null;
      this.academyFoeDown = true;
    }
    if (this.academyFoe && squad) this.academyFoeStep(squad.isSquad ? squad.fighters.find(f => !f.dead) : squad);
    if (part.endless && squad) this.academyPractice(squad);
  },

  // A pilot who has left the battlefield cannot be destroyed for it here: as their time runs out they are put back where
  // the part began, facing as they did then, with their wingmen round them. The lesson stays where it was.
  academyKeepIn(crew) {
    const w = this.world,
      me = crew.find(f => !f.dead && w.isPossessed(f)) || crew.find(f => !f.dead);
    if (!me || me.hyper) return;
    const start = (this.academyStart ||= { x: me.x, y: me.y, z: me.z || 0, heading: me.heading }),
      left = me.oobTimer || 0,
      was = this.academyOutLeft || 0,
      out = me.x < w.min.x || me.x > w.max.x || me.y < w.min.y || me.y > w.max.y;
    this.academyOutLeft = left;
    // (sfflight.js counts down to 0, then would start again)
    if (!out || !(was > 0) || (left > 0 && left <= was)) return;
    this.academyOutLeft = 0;
    const from = { x: me.x, y: me.y, z: me.z || 0 };
    for (const f of crew) {
      if (f.dead) continue;
      f.x += start.x - from.x;
      f.y += start.y - from.y;
      f.z = (f.z || 0) + start.z - from.z;
      f.heading = start.heading;
      f.pitch = f.roll = f.oobTimer = 0;
      if (f.fstate) Object.assign(f.fstate, { quat: null, rotVelYaw: 0, rotVelPitch: 0, rotVelRoll: 0, turnBank: 0, oobRemaining: 0 });
      f.syncObj();
    }
  },

  // A pilot who flies alone: the rest of their squadron leaves as it arrives.
  academyDismiss(squad) {
    if (!squad.isSquad || this.academyAlone === squad) return;
    this.academyAlone = squad;
    const lead = squad.fighters.find(f => !f.dead && this.world.isPossessed(f)) || squad.fighters.find(f => !f.dead);
    for (const f of [...squad.fighters]) if (f !== lead) this.world.removeUnit(f);
  },

  // The drone: one enemy fighter that circles the target ship, never shoots, and flies at `pace` of its kind's speed.
  academySpawnDrone(pace = DRONE_PACE) {
    const { enSt, target } = this.academyParts();
    if (!enSt || this.academyDrone) return this.academyDrone;
    const at = target || enSt.anchor,
      sq = this.academyDroneCraft(enSt, at.x, at.y + DRONE_OFF + (target?.hitA || 0), enSt.anchor.heading);
    if (!sq) return null;
    const drone = sq.isSquad ? sq.fighters[0] : sq;
    drone.maxSpeed *= pace;
    drone.z = (target?.z || 0) + 120;
    if (sq.isSquad && target) sq.setOrder({ kind: 'guard', target });
    this.academyDrone = drone;
    return drone;
  },

  // One enemy fighter on its own that never shoots, as a squadron of one. (On the modes' own hull and speed, as every other
  // craft is: a mod's can be so light that one shot ends the lesson.)
  academyDroneCraft(enSt, x, y, heading) {
    const key = fleetForFaction(sideOf(enSt)).aiFighters?.find(k => db.type(k)),
      t = key && db.type(key),
      sq = t && this.world.spawn(t, enSt.owner, x, y, heading);
    if (!sq) return null;
    normalizeSquadStats(sq);
    this.academyLone(sq).holdFire = true;
    return sq;
  },

  // Leaves a squadron its leader only, and returns it.
  academyLone(sq) {
    const crew = sq.isSquad ? [...sq.fighters] : [sq];
    for (const f of crew.slice(1)) this.world.removeUnit(f);
    return crew[0];
  },

  // Heroes and Villains: the enemy Hero, alone and with less hull than in a battle, sent at the pilot.
  academyVillain() {
    const { enSt } = this.academyParts();
    return enSt ? rosterForFaction(sideOf(enSt)).find(r => r.key === academyVillainKey(sideOf(enSt))) || null : null;
  },
  academyHasFoe() {
    return !!this.academyVillain();
  },
  academyFoeName() {
    return String(this.academyVillain()?.name || '').toUpperCase();
  },
  academySpawnFoe() {
    const { enSt, squad } = this.academyParts(),
      entry = this.academyVillain();
    if (!entry || !squad || this.academyFoe || this.academyFoeDown) return this.academyFoe;
    const me = squad.isSquad ? squad.fighters.find(f => !f.dead) : squad,
      w = this.world,
      ahead = a => this.clearPoint(me.x + Math.cos(a) * VILLAIN_AHEAD, me.y + Math.sin(a) * VILLAIN_AHEAD, a + Math.PI, 600);
    let at = ahead(me.heading);
    if (Math.hypot(at.x - me.x, at.y - me.y) < VILLAIN_AHEAD * 0.8) at = ahead(Math.atan2((w.min.y + w.max.y) / 2 - me.y, (w.min.x + w.max.x) / 2 - me.x));
    const sq = w.spawn(db.type(entry.key), enSt.owner, at.x, at.y, at.heading);
    if (!sq) return null;
    normalizeSquadStats(sq, true);
    const foe = this.academyLone(sq);
    foe.maxHealth = foe.health = Math.round(foe.maxHealth * VILLAIN_HEALTH);
    foe.maxShield = foe.shield = Math.round((foe.maxShield || 0) * VILLAIN_HEALTH);
    foe.sfHullFloor = VILLAIN_FLOOR;
    foe.z = me.z || 0;
    this.jumpIn(sq);
    sq.setOrder({ kind: 'attack', target: squad });
    this.academyFoe = foe;
    // (what the lesson on it says, still there once it is shot down)
    this.academyFoeAbility = heroAbilities(foe)[0] || null;
    const name = this.academyFoeName();
    w.onEvent('sfPhaseBanner', {
      kind: 'hero_arrival',
      heroKey: entry.key,
      attackerTeamId: enSt.team.id,
      atkTitle: 'FRIENDLY HERO ARRIVED',
      atkSubtitle: name,
      defTitle: 'ENEMY HERO ARRIVED',
      defSubtitle: name
    });
    return foe;
  },
  // The lesson on shooting it down begins.
  academyDuel() {
    this.academyDuelAt ??= this.world.time;
  },
  // The enemy Hero's ability, kept until that lesson and then used once as soon as it can be, whatever its AI would do;
  // after that it is its AI's.
  academyFoeStep(me) {
    const w = this.world,
      foe = this.academyFoe,
      st = this.academyFoeAbility;
    if (!st || this.academyFoeUsed || w.time > this.academyDuelAt + VILLAIN_WAITS) foe.sfHullFloor = 0;
    if (!st || !me || this.academyFoeUsed) return;
    for (const a of heroAbilities(foe)) if (!a.active) a.cooldown = Math.max(a.cooldown, 1);
    if (!(w.time > this.academyDuelAt + VILLAIN_USES) || foe.hyper || Math.hypot(foe.x - me.x, foe.y - me.y, (foe.z || 0) - (me.z || 0)) > VILLAIN_NEAR) return;
    if (heroAbilityBlock(foe, st.def.kind, me)) return;
    for (const a of heroAbilities(foe)) a.cooldown = 0;
    useAbility(w, foe, st.def.kind, true, st.def.target === 'unit' ? me : null);
    this.academyFoeUsed = true;
  },
  // What a Hero costs in the Hangar: the cheapest of the pilot's side.
  academyHeroCost() {
    const { mySt } = this.academyParts();
    return Math.min(...rosterForFaction(sideOf(mySt)).filter(r => r.hero).map(r => r.bp)).toLocaleString('en-US');
  },

  // How many times the hull of the lessons' fighter the pilot's own craft has.
  academyHeroHull() {
    const { ps } = this.academyParts(),
      hero = ps?.squad?.isSquad ? ps.squad.fighters[0] : ps?.squad,
      own = starfighterProfileForType(db.type(leadType({ key: academyCraftKey(sideOf(this.academyParts().mySt)) })));
    return Math.round((hero?.maxHealth || 0) / (own?.sfHull || 70));
  },

  // The name of the craft the pilot is flying, as the Hangar has it.
  academyCraftName() {
    const { mySt, ps } = this.academyParts(),
      entry = rosterForFaction(sideOf(mySt)).find(r => r.key === ps?.lastShipKey);
    return String(entry?.name || '').toUpperCase();
  },
  // The Hangar craft of a role on the pilot's side (Fighter Types), or null.
  academyRole(role) {
    const { mySt } = this.academyParts();
    return mySt ? academyRoleKey(sideOf(mySt), role) : null;
  },
  // Puts the pilot in another craft, launched as from the Hangar.
  academyFly(key) {
    const { mySt, ps } = this.academyParts();
    if (!key || !ps || (ps.squad && !ps.squad.dead && ps.lastShipKey === key)) return;
    const old = ps.squad;
    for (const f of old?.isSquad ? [...old.fighters] : old ? [old] : []) this.world.removeUnit(f);
    if (old) old.dead = true;
    ps.squad = null;
    ps.respawnTimer = 0;
    ps.bp = rosterForFaction(sideOf(mySt)).find(r => r.key === key)?.bp || 0;
    this.spawnPlayerSquadron(ps.player, key);
  },
  // Keeps torpedoes (or missiles) on the pilot's craft while a lesson needs them.
  academyRearm(ui) {
    const { squad } = this.academyParts(),
      lead = squad?.isSquad ? squad.fighters.find(f => !f.dead) : squad,
      most = lead ? starfighterCapabilities(lead).torpMax || 0 : 0;
    if (!most || (ui.torpAmmo ?? 0) >= 2) return;
    ui.torpAmmo = most;
    if (lead.fstate) lead.fstate.torpAmmo = most;
  },

  // Target Practice's drones, one of each skill, near the pilot (sfdogfightai.js sfTarget: they take no targets, so they
  // evade whoever is after them, and otherwise circle the pilot). Each comes back a moment after it is lost.
  academyPractice(squad) {
    const w = this.world,
      T = this.academyScore,
      { enSt } = this.academyParts(),
      me = squad.isSquad ? squad.fighters.find(f => !f.dead) : squad;
    if (!me || me.hyper) return;
    const dt = Math.max(0, Math.min(0.2, w.time - (T.at ?? w.time)));
    T.at = w.time;
    T.time += dt;
    this.academyDrones ||= ACADEMY_DRONES.map(() => ({ unit: null, at: 0 }));
    let on = false;
    this.academyDrones.forEach((slot, i) => {
      let d = slot.unit;
      if (d && !d.dead && !d.hyper && Math.hypot(d.x - me.x, d.y - me.y, (d.z || 0) - (me.z || 0)) > PRACTICE_FAR) {
        w.removeUnit(d);
        d = slot.unit = null;
      }
      if (d?.dead) {
        if ([...(d.sfHitBy?.values() || [])].some(at => w.time - at < KILL_MEMORY)) T.kills[ACADEMY_DRONES[i].skill]++;
        slot.unit = null;
        slot.at = w.time + PRACTICE_BACK;
      } else if (!d && w.time >= slot.at) {
        const a = me.heading + (i - 1.5) * 0.5,
          p = this.clearPoint(me.x + Math.cos(a) * PRACTICE_OFF, me.y + Math.sin(a) * PRACTICE_OFF, a + Math.PI / 2),
          sq = this.academyDroneCraft(enSt, p.x, p.y, p.heading);
        if (!sq) return;
        slot.unit = sq.isSquad ? sq.fighters[0] : sq;
        slot.unit.sfSkill = ACADEMY_DRONES[i].skill;
        slot.unit.sfDrone = true;
        slot.unit.z = me.z || 0;
        this.jumpIn(sq);
      } else if (d && !d.hyper && !on) {
        const L = playerLeadPoint(me, d, null, _lead) || d;
        on = w.inCone(me, L.x, L.y, L.z || 0, ON_TARGET, ON_TARGET, GUN_REACH * GUN_REACH);
      }
    });
    if (on) T.onTarget += dt;
  },

  // Target Practice's tally: kills by skill, the pilot's blaster shots and those that hit, and how long they were on
  // target (s).
  academyCount() {
    const w = this.world,
      T = (this.academyScore = { kills: Object.fromEntries(ACADEMY_DRONES.map(d => [d.skill, 0])), shots: 0, hits: 0, onTarget: 0, time: 0 }),
      { fireFighterSingle, damage } = w;
    w.fireFighterSingle = function (u, gun, ...rest) {
      const fired = fireFighterSingle.call(this, u, gun, ...rest);
      if (fired && isGun(gun.proj) && this.isPossessed(u)) T.shots++;
      return fired;
    };
    w.damage = function (u, amount, o, ...rest) {
      if (u?.sfDrone && !u.dead && o?.proj && isGun(o.proj) && o.from && this.isPossessed(o.from)) T.hits++;
      return damage.call(this, u, amount, o, ...rest);
    };
  },
  // The tally as the top bar has it.
  academyTally() {
    const T = this.academyScore;
    if (!T) return null;
    return [...ACADEMY_DRONES.map(d => `${d.label} ${T.kills[d.skill]}`), `${academyAccuracy(T)}% HIT`].join(' · ');
  },

  // What the HUD marks: the target ship, and each drone and the enemy Hero once it has arrived.
  academyMarks() {
    const { target } = this.academyParts(),
      out = [],
      mark = (u, label, color, big = false) => {
        if (u && !u.dead && !u.hyper) out.push({ x: u.x, y: u.y, z: u.z || 0, label, color, edge: true, ...(big ? { big } : {}) });
      };
    mark(target, 'TARGET SHIP', '#ffd87a', true);
    mark(this.academyDrone, 'DRONE', '#ff9a3c');
    mark(this.academyFoe, 'ENEMY HERO', '#ff3b30');
    (this.academyDrones || []).forEach((slot, i) => mark(slot.unit, ACADEMY_DRONES[i].label, ACADEMY_DRONES[i].color));
    return out;
  },

  // The lessons are over: the target ship is destroyed and the battle ends.
  academyFinish() {
    const { mySt } = this.academyParts();
    if (!mySt || this.world.winner) return;
    this.endReason = 'academy';
    this.declareVictory(mySt);
  },
  // Its cameras watch the target ship go. An endless part has none, and goes to its end screen at once.
  academyEnding(E, out) {
    out.winText = out.loseText = 'TRAINING COMPLETE';
    const hs = this.academyParts().mySt?.hangarShip;
    if (!this.academyPart.endless || !hs) return;
    E.duration = 0.05;
    out.shots.push({ at: 0, unit: hs, radius: Math.max(500, hs.hitA || 0), style: 'orbit' });
  },
  // Quit in the pause menu (`menus`: menus.js): an endless part ends there, at its end screen. Returns whether it did
  // (else the pilot leaves as from any battle).
  academyLeave(menus) {
    if (!this.academyPart?.endless || this.world.winner) return false;
    menus.closeAll();
    this.academyFinish();
    return true;
  }
};
