// Fleet ships in the Starfighter modes, matched by class across games: what their guns do to starfighters, what
// starfighters' weapons do to them, and their shield recharge, hardpoint health, gun range and (Deep Strike's)
// Starbase. Every ship keeps its own guns and its place among its class: one that is stronger or weaker than its
// class's middle ship in its own game stays so, by up to SPREAD.
import { db } from '../gamedata.js';
import { isGun } from './sfheat.js';
import { isBomberType } from './sfstats.js';
import { fleetForFaction, sfKin, sfOwn, sfSource, SF_SOURCES } from './sffactions.js';
import { SHIP_GUN_FIT } from './sfshipfit.js';

export const SPREAD = 0.25;
// How far one ship's guns can be brought up or down to reach it.
const FIT_MAX = 3;

// By game and role: `damage`, how much of a ship's gun damage fighters take, and `scatter`, how wide its guns miss them.
export const GUNS = {
  base: {
    flagship: { damage: 2.4, scatter: 0.4 },
    cruiser: { damage: 1.7, scatter: 0.6 },
    frigate: { damage: 3 },
    corvette: { damage: 1.4 },
    raider: {},
    station: { scatter: 0.5 },
    transport: {}
  },
  1125571106: {
    flagship: { damage: 0.157 },
    cruiser: { damage: 0.135 },
    frigate: { damage: 0.17 },
    corvette: { damage: 1.75 },
    raider: { damage: 1.3 },
    station: {},
    transport: {}
  },
  1976399102: {
    flagship: { damage: 0.147 },
    cruiser: { damage: 0.15 },
    frigate: { damage: 0.107 },
    corvette: { damage: 3.3 },
    raider: { damage: 0.45 },
    station: {},
    transport: {}
  },
  1770851727: {
    flagship: { damage: 0.5 },
    cruiser: { damage: 0.5 },
    frigate: { damage: 0.5 },
    corvette: { damage: 1 },
    raider: { damage: 1 },
    station: {},
    transport: {}
  },
  2712013423: {
    flagship: { damage: 1 },
    cruiser: { damage: 0.75, scatter: 1.2 },
    frigate: { damage: 1 },
    corvette: { damage: 0.45 },
    raider: { damage: 0.5 },
    station: {},
    transport: {}
  },
  1397421866: {
    flagship: { damage: 0.5 },
    cruiser: { damage: 0.5 },
    frigate: { damage: 0.5 },
    corvette: { damage: 0.7 },
    raider: { damage: 0.7 },
    station: {},
    transport: {}
  },
  1886416517: {
    flagship: {},
    cruiser: {},
    frigate: {},
    corvette: {},
    raider: {},
    station: {},
    transport: {}
  }
};

// How much of a starfighter's weapon gets through [hull, shields] (a torpedo, from a bomber or from any other craft).
export const ARMOR = {
  flagship: { laser: [0.5, 0.25], heavy: [4, 1], light: [3, 1], missile: [0.5, 1] },
  cruiser: { laser: [0.5, 0.5], heavy: [4, 1], light: [3, 1], missile: [1, 1] },
  frigate: { laser: [0.5, 0.5], heavy: [4, 1], light: [2, 1], missile: [1, 1] },
  corvette: { laser: [0.5, 1], heavy: [3, 1], light: [1, 1], missile: [1.6, 1] },
  transport: { laser: [1, 1], heavy: [1, 1], light: [1, 1], missile: [1, 1] },
  station: { laser: [0.25, 0.25], heavy: [2.5, 1], light: [1, 1], missile: [0.5, 1] }
};

// What each class is brought to: shield points a second, health a destroyable hardpoint, and the reach of its
// longest gun. Deep Strike's flagship recharges at DS_FLAGSHIP_RECHARGE; its Starbase is STATION.
export const MATCH = {
  recharge: { flagship: 14, cruiser: 13, frigate: 8, corvette: 5, raider: 4 },
  hardpoint: { flagship: 440, cruiser: 320, frigate: 260 },
  range: { flagship: 2500, cruiser: 2200, frigate: 1900, corvette: 1400, raider: 1400 }
};
export const DS_FLAGSHIP_RECHARGE = 13;
export const STATION = { hull: 88200, shield: 22000, recharge: 37 };

// A type's own numbers, before anything here: shield points a second, mean health of a destroyable hardpoint, and
// its longest gun's reach.
const recharge = t => t.num('Shield_Refresh_Rate', 0) / db.constants.num('ShieldRechargeIntervalInSecs', 3);
function hardpointHealth(t) {
  const l = t.list('HardPoints').map(n => db.hardpoint(n)).filter(h => h && h.bool('Is_Destroyable', true) && h.num('Health', 0) > 0);
  return l.length ? l.reduce((a, h) => a + h.num('Health', 0), 0) / l.length : 0;
}
function reach(t) {
  let r = 0;
  for (const n of t.list('HardPoints')) {
    const h = db.hardpoint(n);
    if (h && isGun(db.type(h.str('Fire_Projectile_Type')))) r = Math.max(r, h.num('Fire_Range_Distance', 0));
  }
  return r;
}
const keep = (own, mid) => (own > 0 && mid > 0 ? Math.max(1 - SPREAD, Math.min(1 + SPREAD, own / mid)) : 1);

// A ship's measured share: its game's own, or its kin's (sffactions.js sfKin) for a ship they share.
const fitOf = (source, key) => {
  for (const s of sfKin(source)) if (SHIP_GUN_FIT[s]?.[key] !== undefined) return SHIP_GUN_FIT[s][key];
};

let cache = null;
// This game's ships by slot, and each role's middle gun rating.
function tables() {
  const source = sfSource();
  if (cache?.source === source) return cache;
  const slots = new Map(),
    seen = { capital: [], cruiser: [], frigate: [], escortFrigate: [], corvette: [], station: [] };
  for (const name of Object.keys(SF_SOURCES[source]?.factions || {})) {
    const ships = fleetForFaction(name).ships;
    for (const slot of Object.keys(seen))
      for (const e of ships[slot] || []) {
        const key = Array.isArray(e) ? e[0] : e,
          t = db.type(key);
        if (!t || seen[slot].includes(t)) continue;
        seen[slot].push(t);
        if (!slots.has(t.name)) slots.set(t.name, slot);
      }
  }
  const of = f => l => {
    const r = l.map(f).filter(v => v > 0).sort((a, b) => a - b);
    return r.length ? r[r.length >> 1] : 0;
  };
  const by = f => ({ flagship: f(seen.capital), cruiser: f(seen.cruiser), frigate: f(seen.frigate), corvette: f(seen.escortFrigate), raider: f(seen.corvette), station: f(seen.station) });
  return (cache = { source, slots, middle: by(of(gunRating)), recharge: by(of(recharge)), hardpoint: by(of(hardpointHealth)), reach: by(of(reach)) });
}

// What a ship is here.
export function shipClass(u) {
  switch (u.sfRole) {
    case 'flagship':
    case 'capital':
      return 'flagship';
    case 'frigate':
      return tables().slots.get(u.type.name) === 'cruiser' ? 'cruiser' : 'frigate';
    case 'escort':
      return 'corvette';
    case 'raider':
      return 'raider';
    case 'convoy':
      return 'transport';
    case 'station':
      return 'station';
  }
  return null;
}

// About what a type's guns do a second to a fighter 1000 away: how much they fire, and how many of those shots a
// RATED wide craft would be hit by.
const RATED = 20,
  ratings = new Map();
export function gunRating(type) {
  if (ratings.has(type)) return ratings.get(type);
  const armor = db.armorMod.has('DAMAGES_LASER|ARMOURS_FIGHTER') ? 'ArmourS_Fighter' : 'Armor_Fighter';
  let sum = 0;
  for (const n of type.list('HardPoints')) {
    const h = db.hardpoint(n),
      p = h && db.type(h.str('Fire_Projectile_Type'));
    if (!p || !isGun(p) || !p.bool('Projectile_Does_Hitpoint_Damage', true)) continue;
    if (h.list('Fire_Category_Restrictions').some(c => /^FIGHTER$/i.test(c))) continue;
    const lo = h.num('Fire_Min_Recharge_Seconds', 2),
      hi = h.num('Fire_Max_Recharge_Seconds', lo),
      pulses = Math.max(1, h.num('Fire_Pulse_Count', 1)),
      each = (h.num('Projectile_Damage', 0) || p.num('Projectile_Damage', 0)) * db.damageMod(h.str('Damage_Type') || p.str('Damage_Type'), armor),
      miss = h.tuples('Fire_Inaccuracy_Distance').find(([c]) => /^FIGHTER$/i.test(c)),
      s = miss ? (2000 * parseFloat(miss[1])) / Math.max(1, h.num('Fire_Range_Distance', 2000)) : 0;
    sum += ((each * pulses) / Math.max(0.1, (lo + hi) / 2 + (pulses - 1) * h.num('Fire_Pulse_Delay_Seconds', 0))) * Math.min(1, (Math.PI * RATED * RATED) / Math.max(1, 4 * s * s));
  }
  ratings.set(type, sum);
  return sum;
}

// How much of a ship's gun damage a fighter takes, and how much wider or tighter its guns scatter at one. A ship
// measured in battle (sfshipfit.js) takes its own share; any other is worked out from its guns.
export function gunsVsFighter(u) {
  const c = shipClass(u),
    t = tables(),
    g = c && sfOwn(GUNS, t.source)?.[c];
  if (!g) return 1;
  const measured = fitOf(t.source, c + ':' + u.type.name);
  if (measured > 0) return measured;
  const own = gunRating(u.type),
    mid = t.middle[c];
  let fit = 1;
  if (own > 0 && mid > 0) fit = Math.max(1 / FIT_MAX, Math.min(FIT_MAX, Math.max(mid * (1 - SPREAD), Math.min(mid * (1 + SPREAD), own)) / own));
  return (g.damage ?? 1) * fit;
}
// A ship gun that cannot aim at starfighters (its Fire_Category_Restrictions) still hits one that crosses its line of
// fire. Such a stray hit does no more to a craft than the shooter's heaviest gun that can aim at it, so an anti-ship
// cannon (an Underworld starbase's main cannon, an Aggressor's super ion cannon, a Subjugator's ion cannons) does not
// destroy a craft outright. Returns that cap, or 0 when the hit is not capped. Kept per shooter, gun and craft type.
export function strayCapVsFighter(world, from, target, proj, amount) {
  if (!proj || !from.hardpoints?.length || !target.type) return 0;
  const key = proj.name + '|' + target.type.name,
    seen = (from.sfStrayCap ||= new Map());
  let cap = seen.get(key);
  if (cap === undefined) {
    let aims = false,
      top = 0;
    for (const h of from.hardpoints) {
      if (!h.isWeapon || !h.proj || world.restricted(h, target)) continue;
      if (h.proj === proj) aims = true;
      else if (isGun(h.proj)) top = Math.max(top, h.projDamage || h.proj.num('Projectile_Damage', 0));
    }
    cap = aims ? 0 : top;
    seen.set(key, cap);
  }
  return cap > 0 && amount > cap ? cap : 0;
}
// The most one hit from a ship may take from a craft's hull or shields, in a source that sets it (sffactions.js
// craftHitMax). A share brings a ship's damage a second to its class's (above), but a gun that fires seldom and hard
// (a MAC) or a missile, which has no share, would still destroy a craft at a stroke. `amount` is the hit before armor;
// returns the share of it that lands, 1 when it is within the limit.
export function shipHitLimit(target, proj, damageType, amount) {
  const most = proj && SF_SOURCES[sfSource()]?.craftHitMax;
  if (!most) return 1;
  const lands = amount * Math.max(db.damageMod(damageType, target.armor), target.shield > 0 ? db.damageMod(damageType, target.shieldArmor) : 0),
    top = isGun(proj) && !/MISSILE|ROCKET/i.test(proj.str('Projectile_Category')) ? most.gun : most.ordnance;
  return lands > top ? top / lands : 1;
}
export function scatterVsFighter(u) {
  const c = shipClass(u);
  return (c && sfOwn(GUNS, tables().source)?.[c]?.scatter) ?? 1;
}

// How much of a starfighter's hit gets through a ship's hull (or its shields). Null for any other hit, or a weapon
// with none of its own here (ion cannons, rockets and bombs): the game's table has it.
export function pilotArmor(target, from, proj, damageType, shield) {
  if (!from?.isFighter || !proj || target.isFighter) return null;
  const row = ARMOR[shipClass(target)];
  if (!row) return null;
  const n = proj.name,
    kind = /TORP/i.test(n)
      ? isBomberType(from.squad?.type || from.type)
        ? 'heavy'
        : 'light'
      : /MISSILE/i.test(n)
        ? 'missile'
        : /ROCKET|BOMB/i.test(n) || !isGun(proj) || /ION/i.test(n) || /ION/i.test(damageType || '')
          ? null
          : 'laser';
  return kind ? row[kind][shield ? 1 : 0] : null;
}

// Brings a newly spawned fleet ship's shield recharge, hardpoint health and gun range to its class's (MATCH).
export function matchShip(u, deepStrike = false) {
  freeGunsAtCraft(u);
  const c = shipClass(u);
  if (!c || c === 'transport' || c === 'station') return;
  const t = tables();
  const rate = c === 'flagship' && deepStrike ? DS_FLAGSHIP_RECHARGE : MATCH.recharge[c];
  if (rate && u.maxShield > 0) u.shieldRate = rate * keep(recharge(u.type), t.recharge[c]);
  const health = MATCH.hardpoint[c],
    parts = (u.hardpoints || []).filter(h => h.destroyable && h.maxHealth > 0);
  if (health && parts.length) {
    const k = (health * keep(hardpointHealth(u.type), t.hardpoint[c])) / (parts.reduce((a, h) => a + h.maxHealth, 0) / parts.length);
    for (const h of parts) h.health = h.maxHealth = Math.max(50, Math.round(h.maxHealth * k));
  }
  const far = MATCH.range[c],
    guns = (u.hardpoints || []).filter(h => h.isWeapon),
    longest = Math.max(0, ...guns.filter(h => isGun(h.proj)).map(h => h.range || 0)) || Math.max(0, ...guns.map(h => h.range || 0), ...(u.weapons || [u.weapon]).map(w => w?.range || 0));
  if (far && longest > 0) {
    const k = (far * keep(reach(u.type) || longest, t.reach[c])) / longest;
    for (const h of guns) h.range *= k;
    for (const w of u.weapons || [u.weapon]) if (w) w.range *= k;
    u.attackRange *= k;
    u.maxRange = Math.max(u.attackRange, ...guns.map(h => h.range), u.weapon ? u.weapon.range : 0);
    u.engageRange = Math.min(u.engageRange || Infinity, u.maxRange);
  }
}

// A game whose ships' heavy guns may not fire at craft (`gunsAtCraft` in SF_SOURCES: Humanity's Retaliation, where the
// Covenant ships' only guns that may are a few short pulse lasers): in the Starfighter modes every gun may, so its ships
// can be matched to their class's threat like any other game's. Torpedoes and missiles keep their restrictions.
const CRAFT_CATEGORIES = ['FIGHTER', 'BOMBER'];
function freeGunsAtCraft(u) {
  if (!SF_SOURCES[sfSource()]?.gunsAtCraft) return;
  for (const h of u.hardpoints || [])
    if (h.isWeapon && h.restrict?.size && isGun(h.proj) && CRAFT_CATEGORIES.some(c => h.restrict.has(c)))
      h.restrict = new Set([...h.restrict].filter(c => !CRAFT_CATEGORIES.includes(c)));
}

// Deep Strike's Starbase, as STATION has it.
export function matchStation(u) {
  freeGunsAtCraft(u);
  u.health = u.maxHealth = STATION.hull;
  if (u.maxShield > 0 || STATION.shield) {
    u.shield = u.maxShield = STATION.shield;
    u.shieldRate = STATION.recharge;
  }
}
