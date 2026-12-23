// Hero abilities in the Starfighter modes. A Hero craft (the faction table's `hero` kind, and every craft of its
// squadron) keeps its game's abilities, each held to one rule here so none decides a dogfight alone: how long it lasts,
// how soon it comes back, and what it does to craft. A pilot fires them with the Hero Ability key (the first one ready);
// an AI pilot by heroAiAbilities. Abilities of other craft, and every ability outside these modes, are as their game has
// them.
import { db, particleFile } from '../gamedata.js';
import { parseAbilities, useAbility, validTarget, inRange } from './abilities.js';

// kind: { dur: the most it lasts (s), rech: the least it takes to come back (s), ... }
//   INVULNERABILITY  (Plot Armor) no weapon damage at all; a crash still hurts (sfcrash.js takes hull directly)
//   POWER_TO_WEAPONS (Rapid Fire) the guns fire `gunRate` times as fast at their full damage
//   TURBO            (SLAM) `speed` times as fast, and a full afterburner for the pilot
//   STEALTH          hidden; firing the guns, or the key again, ends it
//   HARMONIC_BOMB    (Seismic Charge) `damage` to each enemy within `radius`, craft and ships alike, `fuse` seconds
//                    after it is dropped at the most
//   SENSOR_JAMMING   (jamming, flares) nothing near can lock on or home in
//   CORRUPT_SYSTEMS  a target's shields drain and its guns weaken, at the locked target within `range`
//   LUCKY_SHOT       (Lucky Shot, Critical Strike) one shot as hard as two proton torpedoes, at the locked target
//                    within `range` (the RTS's reach is too short for a dogfight)
export const SF_HERO_RULES = {
  INVULNERABILITY: { dur: 4, exact: true, rech: 90 },
  POWER_TO_WEAPONS: { dur: 8, rech: 60, gunRate: 1.6 },
  TURBO: { dur: 5, rech: 60, speed: 1.5 },
  STEALTH: { dur: 20, rech: 60 },
  HARMONIC_BOMB: { rech: 60, damage: 150, radius: 400, fuse: 1.5 },
  SENSOR_JAMMING: { dur: 15, rech: 60 },
  CORRUPT_SYSTEMS: { dur: 8, rech: 60, range: 1500 },
  LUCKY_SHOT: { rech: 60, range: 1500 }
};

// The kinds a hero craft fires with the Hero Ability key, in the order the key tries them.
const ORDER = Object.keys(SF_HERO_RULES);

const bounded = new WeakMap();
// The Starfighter modes' copy of an ability: SF_HERO_RULES' limits on its time, its return and its effects.
function boundDef(def) {
  const rule = SF_HERO_RULES[def.kind];
  if (!rule) return def;
  let out = bounded.get(def);
  if (out) return out;
  const mods = new Map(def.mods);
  // (fire rate and damage are SF_HERO_RULES' alone: the game's own would stack on them, or do nothing in these modes)
  mods.delete('WEAPON_DELAY_MULTIPLIER');
  mods.delete('FIRE_RATE_MULTIPLIER');
  mods.delete('CAUSE_DAMAGE_MULTIPLIER');
  if (rule.gunRate) mods.set('SF_GUN_RATE', rule.gunRate);
  if (rule.speed) mods.set('SPEED_MULTIPLIER', rule.speed);
  const own = def.duration > 0 ? def.duration : rule.dur || 0;
  out = {
    ...def,
    mods,
    toggle: def.kind === 'STEALTH' ? false : def.toggle,
    duration: rule.dur ? (rule.exact ? rule.dur : Math.min(own || rule.dur, rule.dur)) : def.duration,
    recharge: Math.max(def.recharge || 0, rule.rech),
    range: rule.range || def.range,
    sfHero: rule,
    // (a Lucky Shot that works in these modes, and a Seismic Charge's fuse and blast)
    sfCrit: def.kind === 'LUCKY_SHOT',
    sfFuse: def.kind === 'HARMONIC_BOMB' ? Math.min(def.node.num('Bomb_Countdown_Seconds', 1.5), rule.fuse) : undefined,
    sfBlast: def.kind === 'HARMONIC_BOMB' ? (world, u, x, y, z) => seismic(world, u, x, y, z, rule, def.blast) : undefined
  };
  bounded.set(def, out);
  return out;
}

// A Seismic Charge in these modes: its rule's damage to every enemy in reach, the same to a craft as to a ship. It
// goes off as its game draws it (its projectile's detonation effect), with the ring spreading as far as it reaches,
// its blast sound, and the music drained out for a moment near it.
function seismic(world, u, x, y, z, rule, proj) {
  const r2 = rule.radius * rule.radius;
  for (const o of world.units.slice()) {
    if (o.dead || o.hyper || o.player.id < 0 || o.player.team === u.player.team || !o.targetableUnit) continue;
    const reach = rule.radius + (o.hitRadius || 0);
    if ((o.x - x) ** 2 + (o.y - y) ** 2 + ((o.z || 0) - z) ** 2 > Math.max(r2, reach * reach)) continue;
    world.damage(o, rule.damage, { damageType: 'Damage_Default', attacker: u.player, from: u });
  }
  const blast = { x, y, z, radius: rule.radius, proj: proj?.name || '' };
  showSeismic(world, blast);
  // (and on every page that shows this battle: sfnetwire.js FORWARD, sfnetclient.js)
  world.onEvent?.('sfSeismic', blast);
}

// How a Seismic Charge's blast looks and sounds on this page.
export function showSeismic(world, { x, y, z, radius, proj }) {
  const p = proj ? db.type(proj) : null,
    own = p ? particleFile(p.str('Projectile_Lifetime_Detonation_Particle')) || particleFile(p.str('Projectile_Object_Detonation_Particle')) : '';
  world.fx.explosion?.(x, y, z, radius * 0.8, true, own);
  world.fx.seismicRing?.(x, y, z, radius);
  world.audio.play?.(p?.str('Projectile_SFXEvent_Detonate') || 'Unit_Star_Destroyer_Death_SFX', x, y, undefined, z);
  world.audio.drainMusicNear?.(x, y, z, radius * 4);
}

export const isHeroCraft = u => u?.type?._sfKind === 'hero';

// A Hero craft's abilities, held to SF_HERO_RULES (sfstats.js calls it for each Hero craft it readies).
export function boundHeroAbilities(u) {
  if (!isHeroCraft(u) || !u.abilities?.length) return;
  for (const st of u.abilities) if (SF_HERO_RULES[st.def.kind]) st.def = boundDef(st.def);
  // (a Seismic Charge's charge and blast effects are loaded before its first drop)
  for (const st of u.abilities) {
    const p = st.def.kind === 'HARMONIC_BOMB' ? st.def.blast : null;
    if (p) u.world?.fx?.warm?.(p.str('Space_Model_Name'), particleFile(p.str('Projectile_Lifetime_Detonation_Particle')) || particleFile(p.str('Projectile_Object_Detonation_Particle')));
  }
}

// The Hero abilities a Hero squadron's leader brings: their names (the Hangar's briefing), and their kinds.
function leadAbilities(key) {
  const t = db.type(key),
    lead = db.type(t?.list?.('Squadron_Units')?.[0] || '') || t;
  if (!lead) return [];
  const own = parseAbilities(lead);
  return ORDER.map(k => own.find(d => d.kind === k)).filter(Boolean);
}
export const heroAbilityNames = key => leadAbilities(key).map(d => String(d.label || d.kind).toUpperCase());
export const heroAbilityKinds = key => leadAbilities(key).map(d => d.kind);

// The abilities the Hero Ability key fires, in the order it tries them.
// Only the Hero itself has them: its squadron's leader (sfstats.js heroLead), not its wingmen.
export function heroAbilities(u) {
  if (!u?.abilities?.length) return [];
  const lead = u.squad?.heroLead;
  if (lead && (u.member ?? 0) !== lead.member) return [];
  return ORDER.map(k => u.abilities.find(st => st.def.kind === k && st.def.sfHero)).filter(Boolean);
}

// What the pilot's HUD shows of each: [kind, label, seconds left active (0 when not), seconds to wait, its whole wait].
export function heroAbilityView(u) {
  return heroAbilities(u).map(st => [
    st.def.kind,
    String(st.def.label || st.def.kind).toUpperCase(),
    st.active ? Math.max(0, st.timer || 0) : 0,
    st.active ? 0 : Math.max(0, st.cooldown || 0),
    st.def.recharge || 0
  ]);
}

// Why the ability `kind` of `u`, aimed at a target, cannot go off at `target` now ('' when it can, or is not aimed): the
// pilot's HUD shows it in place of READY, and the key passes over it (useHeroAbility).
export function heroAbilityBlock(u, kind, target) {
  const st = u?.abilities?.find(s => s.def.kind === kind);
  if (!st || st.def.target !== 'unit') return '';
  const t = target?.isSquad ? target.fighters.find(f => !f.dead) : target;
  if (!t || t.dead || t.free || !t.type || t.x === undefined || !t.player || t.player.id < 0 || t.player.team === u.player.team) return 'LOCK A TARGET';
  if (!validTarget(st.def, t)) return 'WRONG TARGET';
  const range = SF_HERO_RULES[kind]?.range ?? st.def.range;
  return range && !inRange(u, t, range) ? 'OUT OF RANGE' : '';
}

// A pilot's Hero Ability key: stops a Stealth that is on, else fires the first ability ready. `target` is the pilot's
// locked target, for the abilities aimed at one. Returns the ability fired (or stopped), or null.
export function useHeroAbility(world, u, target = null) {
  const list = heroAbilities(u);
  const hidden = list.find(st => st.active && st.def.kind === 'STEALTH');
  if (hidden) {
    useAbility(world, u, 'STEALTH', false);
    return hidden.def.kind;
  }
  for (const st of list) {
    if (st.active || st.cooldown > 0) continue;
    const aimed = st.def.target === 'unit';
    const t = aimed ? (target?.isSquad ? target.fighters.find(f => !f.dead) : target) : null;
    if (aimed && (!t || t.dead || t.free || t.player?.team === u.player.team)) continue;
    if (!useAbility(world, u, st.def.kind, true, t)) return st.def.kind;
  }
  return null;
}

// Each step for a Hero craft with abilities: a Stealth ends as its pilot fires.
export function heroAbilityStep(world, u, firing) {
  if (firing && u.cloaked && u.abilities?.some(st => st.active && st.def.kind === 'STEALTH' && st.def.sfHero)) useAbility(world, u, 'STEALTH', false);
}

// An AI Hero pilot's use of its abilities (every half second): each when it helps, by the craft's state and its target.
export function heroAiAbilities(world, u) {
  const list = heroAbilities(u);
  if (!list.length || (u.abilityLock || 0) > world.time) return;
  const shield = u.maxShield > 0 ? u.shield / u.maxShield : 0,
    pools = (u.health + (u.shield || 0)) / Math.max(1, u.maxHealth + (u.maxShield || 0)),
    hurt = pools < 0.5 && shield < 0.3,
    // (its own target, its squadron's, or what its guns are on)
    raw = [u.target, u.squad?.target, u.fstate?.fireAt].find(t => t && !t.dead && t.type),
    tgt = raw ? (raw.isSquad ? raw.fighters.find(f => !f.dead) : raw) : null,
    d = tgt ? Math.hypot(tgt.x - u.x, tgt.y - u.y, (tgt.z || 0) - (u.z || 0)) : Infinity,
    near = d < 1200;
  // (hidden, it comes out to fight again once its shields are back and a target is near)
  const hid = list.find(st => st.active && st.def.kind === 'STEALTH');
  if (hid && shield > 0.5 && near) useAbility(world, u, 'STEALTH', false);
  for (const st of list) {
    if (st.active || st.cooldown > 0) continue;
    const k = st.def.kind;
    let want = false;
    if (k === 'INVULNERABILITY' || k === 'STEALTH' || k === 'SENSOR_JAMMING') want = hurt || (k === 'SENSOR_JAMMING' && homingOn(world, u));
    else if (k === 'POWER_TO_WEAPONS') want = near;
    else if (k === 'TURBO') want = hurt || (tgt && d > 2500);
    else if (k === 'HARMONIC_BOMB') want = enemyBehind(world, u);
    else if (k === 'CORRUPT_SYSTEMS' || k === 'LUCKY_SHOT') want = !!tgt && d < (st.def.range || 1200) && tgt.player?.team !== u.player.team;
    if (!want) continue;
    if (!useAbility(world, u, k, true, st.def.target === 'unit' ? tgt : null)) return;
  }
}

// Whether a homing shot of the enemy's is flying at `u`.
function homingOn(world, u) {
  for (const s of world.projectiles || []) if (!s.dead && s.homing && s.target === u && s.team !== u.player.team) return true;
  return false;
}

// Whether an enemy craft is close behind `u` (a Seismic Charge's mark).
function enemyBehind(world, u) {
  const cp = Math.cos(u.pitch || 0),
    fx = Math.cos(u.heading) * cp,
    fy = Math.sin(u.heading) * cp,
    fz = Math.sin(u.pitch || 0);
  for (const o of world.units) {
    if (o.dead || !o.isFighter || o.player.id < 0 || o.player.team === u.player.team) continue;
    const dx = o.x - u.x,
      dy = o.y - u.y,
      dz = (o.z || 0) - (u.z || 0),
      d = Math.hypot(dx, dy, dz);
    if (d < 350 && d > 1 && (dx * fx + dy * fy + dz * fz) / d < -0.5) return true;
  }
  return false;
}
