// Starfighter battle stats: the hull, shield and speed every craft is put on (one balance curve, from its class in
// sfdefs.js), AI callsigns and strike weights. Data and pure helpers only.

import { db } from '../gamedata.js';
import { starfighterProfileForType } from './sfdefs.js';
import { sfIsRemake, sfSource } from './sffactions.js';
import { isGun } from './sfheat.js';
import { boundHeroAbilities } from './sfheroabilities.js';

// The faction table (each faction's ships, AI squadrons and Hangar roster, for the base game and each mod) is
// sffactions.js; its lookups are re-exported here, where the modes have always found them.
export {
  ELITE_BP_COST,
  HERO_BP_COST,
  HERO_FREIGHTER_BP_COST,
  FACTION_FLEETS,
  SF_FACTIONS,
  SF_SOURCES,
  SF_SLOTS,
  fleetForFaction,
  rosterForFaction,
  callsignAt,
  callsignsForFaction,
  pickShip,
  sfFactionOffer,
  sfSource,
  sfIdentity
} from './sffactions.js';

export const HERO_COOLDOWN_S = 60;
export const RESPAWN_DELAY_BASE = 4.0;
export const RESPAWN_DELAY_NO_HANGAR = 7.0;
export const SPAWN_PROTECT_AFTER_JUMP = 4.5;

// A fleet ship turns no faster than a ship its length should, and flies no faster than SHIP_SPEED_MAX, whatever the RTS
// gives it: there a corvette comes about in four seconds and a kilometre-long frigate in nine. A Star Destroyer
// takes 75 s, a frigate of 500 units 30 s and a Corellian corvette 20 s.
const SHIP_SPEED_MAX = 62;
export function limitShipHandling(u) {
  const length = Math.max(150, 2 * (u.hitA || u.visualRadius || 150));
  const cap = ((2.4 * Math.PI) / 180) * (2688 / length) ** 0.55;
  u.turnRate = Math.min(u.turnRate, cap);
  // and a long hull is slower: a mod's capital ships carry RTS speeds several times the base game's, and a Venator
  // would outrun a Star Destroyer fourfold. None of the base game's ships is near this limit.
  u.maxSpeed = Math.min(u.maxSpeed, SHIP_SPEED_MAX * Math.min(1, (450 / length) ** 0.8));
}

// A mod's script that brings reinforcements with a ship or a station does not run (Remake 3.5's Viscount and its Golan III
// each call a fleet of their own): the mode decides which ships are in the battle.
export function noReinforcements(u) {
  if (/^Reinforce/i.test(u.type.str('Lua_Script') || '')) u.scripted = true;
}

export function normalizeCapitalStats(u, role, hpScale = 1) {
  if (!u) return;
  // Normalize baseline hull/shield pools across Rebel, Empire, and Underworld so no faction's escorts/frigates steamroll another.
  const targetHull =
    role === 'flagship'
      ? 9000
      : role === 'capital'
        ? 6000
      : role === 'frigate'
        ? Math.round(3200 * hpScale)
        : role === 'raider'
          ? 780
          : role === 'escort'
            ? Math.round(620 * hpScale)
            : role === 'convoy'
              ? 1100
              : u.maxHealth;
  const k = u.maxHealth > 0 ? targetHull / u.maxHealth : 1;
  u.maxHealth = Math.max(120, targetHull);
  u.health = u.maxHealth;
  if (u.maxShield > 0 || role === 'convoy') {
    const targetShield =
      role === 'flagship'
        ? 4500
        : role === 'capital'
          ? 3000
        : role === 'frigate'
          ? Math.round(1400 * hpScale)
          : role === 'convoy'
            ? 500
            : role === 'raider' || role === 'escort'
              ? Math.round(360 * hpScale)
              : Math.round(u.maxShield * k);
    u.maxShield = Math.max(80, targetShield);
    u.shield = u.maxShield;
  }
  if (u.hardpoints) {
    for (const hp of u.hardpoints) {
      if (hp.maxHealth > 0) {
        hp.maxHealth = Math.max(50, Math.round(hp.maxHealth * Math.max(0.55, Math.min(1.4, k))));
        hp.health = hp.maxHealth;
      }
    }
  }
}

// Starfighter modes fly every craft on one balance curve (the sf* fields of its sfdefs.js profile) instead
// of the RTS's own pools, which were never meant for cockpit dogfights. Speeds keep the X-wing's as the reference
// (144 top speed at a 1.25 flight scale for an effective 5.6). In a Hero squadron the leader carries the Hero's pools
// and every wingman flies the leader's craft at a share of them.
const REF_PACE = 144 * 1.25,
  REF_EFF = 5.6,
  HERO_WINGMAN_SHARE = 0.35,
  EAWR_GUN_RANGE_MIN = 1000;
export function normalizeFighterStats(u, lead = null) {
  if (!u?.isFighter) return;
  boundHeroAbilities(u);
  const own = starfighterProfileForType(u.type);
  const p = lead ? starfighterProfileForType(lead.type) : own;
  if (!(p?.sfHull > 0)) return;
  const k = lead && lead !== u ? HERO_WINGMAN_SHARE : 1;
  u.maxHealth = Math.max(1, Math.round(p.sfHull * k));
  u.health = u.maxHealth;
  u.maxShield = Math.round((p.sfShield || 0) * k);
  u.shield = u.maxShield;
  u.shieldRate = (p.sfShieldRegen || 0) * k;
  if (p.sfEffSpeed > 0) u.maxSpeed = (REF_PACE * (p.sfEffSpeed / REF_EFF)) / (own.speedScale || 1);
  // Remake fighter normalization (4.0 and its relatives):
  // 1. Remake XML splits fighters into Armor_Fighter_Light/Medium/Heavy where Heavy takes only 40% damage from
  //    light lasers (giving XG1_Starwing 2.5x effective laser EHP vs base game's uniform Armor_Fighter).
  //    Normalize non-bomber Remake fighters to Armor_Fighter_Light so all fighters take consistent laser damage.
  // 2. Normalize gun engagement range (1000u) and laser cadence across u.weapon, u.weapons, and u.hardpoints
  //    to match base-game fighter roles (~62-85 DPS, 4-shot bursts instead of 500-pulse dead-target jams).
  // 3. Prevent raw XML ordnance hardpoints from double-firing at fighters, and tame XG1_Starwing's burst.
  if (sfIsRemake()) {
    const isIon = p => /(^|_)ION(_|$)/i.test(p?.name || '');
    const isBomber = own.role === 'bomber' || !!u.type?.categories?.().has('BOMBER');
    const isHero = !!lead || !!u.isHero || !!u.squad?.isHero || u.maxHealth >= 300;
    const isStarwing = !isHero && /^XG1_Starwing/i.test(u.type?.name || '');
    if (!isBomber && !isHero && u.armor && /^Armor_Fighter_/i.test(u.armor)) u.armor = 'Armor_Fighter_Light';
    // (Remake guns hit as the base game's craft of the same role do: their profiles' laserDmg and fireCd, sffactions.js)
    const gunSlots = [];
    if (u.weapon?.proj) gunSlots.push(u.weapon);
    if (u.weapons?.length) for (const g of u.weapons) if (g?.proj && g !== u.weapon) gunSlots.push(g);
    if (u.hardpoints?.length) for (const h of u.hardpoints) if (h.isWeapon && h.proj) gunSlots.push(h);
    for (const hp of gunSlots) {
      if (isGun(hp.proj)) {
        if ((hp.range || 0) < EAWR_GUN_RANGE_MIN) hp.range = EAWR_GUN_RANGE_MIN;
        if (isStarwing && isIon(hp.proj)) {
          hp.pulses = 1;
          hp.rechargeMin = 7.5;
          hp.rechargeMax = 7.5;
          if ('recharge' in hp) hp.recharge = 7.5;
        } else if ((hp.pulses || 1) > 6) {
          hp.pulses = 4;
          const gap = Math.max(0.35, hp.pulseDelay || 0.5);
          hp.rechargeMin = gap;
          hp.rechargeMax = gap;
          if ('recharge' in hp) hp.recharge = gap;
        }
      } else if (/TORPEDO|MISSILE|ROCKET|BOMB/i.test(hp.proj.name)) {
        if (isStarwing && (hp.pulses || 1) > 1) hp.pulses = 1;
        hp.restrict = new Set(hp.restrict);
        hp.restrict.add('FIGHTER');
        hp.restrict.add('BOMBER');
      }
    }
  }
  // Battlefront Commander GCW's X-Wing and X-Wing-Advanced reference R_Fighter_Medium_Laser_03 whose samples are not
  // shipped in the mod; use Unit_X_Wing_Fire (the mod's sound on Red_Leader_XWing and Luke_XWing) in Starfighter modes.
  if (sfSource() === '2712013423' && (u.type?.name === 'X-Wing' || u.type?.name === 'X-Wing-Advanced')) {
    if (u.weapon) u.weapon.fireSfx = 'Unit_X_Wing_Fire';
    if (u.weapons) for (const g of u.weapons) if (g) g.fireSfx = 'Unit_X_Wing_Fire';
  }
}

// The same for every craft of a newly spawned squadron (or a lone Hero ship). A Hero squadron keeps its leader's craft
// and place (`heroLead`), so the craft it gains later and the copies on a joined pilot's page match, even once the
// leader is gone.
export function normalizeSquadStats(sq, hero = false) {
  const fighters = sq?.isSquad ? sq.fighters : sq ? [sq] : [];
  const lead = hero && fighters.length > 1 ? fighters[0] : null;
  if (sq?.isSquad) sq.heroLead = lead ? { type: lead.type, member: lead.member ?? 0 } : null;
  for (const f of fighters) normalizeFighterStats(f, lead);
}

// A craft a squadron gains after it was made (its replacements, or a joined pilot's copy): as its squadron's others are.
export function normalizeLaunched(f) {
  const lead = f?.squad?.heroLead;
  normalizeFighterStats(f, lead && lead.member !== (f.member ?? 0) ? lead : null);
}

// Bomber strikes: every faction's strike should land about as hard, whatever its bombers carry. A squadron's torpedo
// damage per second (craft x torpedo damage / seconds between torpedoes) against STRIKE_DPS gives the weight its strike
// craft's torpedoes and missiles hit ships with: a three-ship Y-Wing flight fires about two thirds of what a four-ship
// TIE Bomber wing does.
const STRIKE_DPS = 200;
export function strikeWeight(sq) {
  const lead = sq?.isSquad ? sq.fighters[0] : sq;
  if (!lead) return 1;
  const p = starfighterProfileForType(lead.type);
  const craft = (sq.isSquad && (sq.members?.length || sq.type?.list?.('Squadron_Units')?.length)) || 1;
  const dps = p?.torpReload > 0 ? (craft * (p.torpCapDmg || 0)) / p.torpReload : 0;
  return dps > 0 ? Math.max(0.6, Math.min(2, STRIKE_DPS / dps)) : 1;
}

export function isBomberType(type) {
  // the faction table says what each of its craft is (a heavy fighter counts as a bomber)
  if (type?._sfKind) return type._sfKind === 'bomber';
  const n = String(type?.name || '').toUpperCase();
  return /BOMBER|Y[-_]?WING|B[-_]?WING|SKIPRAY|DEFENDER/.test(n);
}
