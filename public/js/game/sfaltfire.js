// Alternate fire in the Starfighter modes (right click, or RB). Every craft has one. Most carry torpedoes or missiles.
// One that carries none fires its guns another way: a craft with ion cannons a slow ion shot (its main guns are then
// lasers only), any other a linked shot, all its guns at once. It comes from the craft's own weapons, so a mod's craft
// need nothing set up for them, and AI pilots use it as players do (sim.js fireAlt, aiAltFire).
import { db } from '../gamedata.js';
import { starfighterProfileForType } from './starfighterdefs.js';
import { isGun } from './sfheat.js';

//   damage   what it does in all, shared between its bolts (one a muzzle, up to MOST_BOLTS)
//   every    how long it takes to be ready again (seconds)
//   heat     how much it heats the guns (a share of overheating)
//   size     how much bigger its bolts are drawn
//   reach    how near an AI pilot gets before firing it
export const ALT_FIRE = {
  linked: { damage: 32, every: 5, heat: 0.35, size: 1.7, reach: 900, label: 'LINKED SHOT', tag: 'LINK' },
  ion: { damage: 24, every: 6, heat: 0, size: 1.4, reach: 900, label: 'ION SHOT', tag: 'ION' }
};
export const MOST_BOLTS = 4;

const isIon = proj => /ION/i.test(proj.name);

// The alternate fire of a craft type: 'linked', 'ion', or null for its torpedoes or missiles (or for no guns at all).
export function altFireOf(type) {
  if (!type?.list) return null;
  const weapons = type.list('HardPoints').map(n => db.type(db.hardpoint(n)?.str('Fire_Projectile_Type'))).filter(Boolean),
    guns = weapons.filter(isGun),
    ion = guns.filter(isIon);
  // (one whose only guns are ion cannons carries no torpedoes or missiles: starfighterdefs.js sfIonOnly)
  if (guns.length && ion.length === guns.length) return 'ion';
  // (torpedoes or missiles only as the base craft of its role carries them, whatever hardpoints a mod's model has)
  if (starfighterProfileForType(type).canTorp) return null;
  if (ion.length) return 'ion';
  return guns.length || db.type(type.list('Projectile_Types')[0]) ? 'linked' : null;
}

// The same for a craft in the battle.
export function sfAltFire(u) {
  if (!u?.isFighter) return null;
  if (u.sfAlt === undefined) u.sfAlt = altFireOf(u.type);
  return u.sfAlt;
}

// The weapon `u` fires its alternate fire with, as sim.js fireFighterSingle takes one, or null when those guns are gone.
export function altWeapon(u, kind) {
  const A = ALT_FIRE[kind];
  let gun = null,
    muzzles = [];
  if (u.weapon) {
    gun = u.weapons?.find(g => g?.proj && isGun(g.proj)) || u.weapon;
    muzzles = gun.muzzles || [];
  } else {
    const all = (u.hardpoints || []).filter(h => h.isWeapon && h.alive && h.proj && isGun(h.proj)),
      own = all.filter(h => isIon(h.proj) === (kind === 'ion')),
      use = own.length ? own : all;
    if (!use.length) return null;
    gun = use[0];
    for (const h of use) for (const m of h.fireLocal || []) if (!muzzles.some(e => Math.hypot(e.x - m.x, e.y - m.y, e.z - m.z) < 0.35)) muzzles.push(m);
  }
  muzzles = muzzles.slice(0, MOST_BOLTS);
  if (!muzzles.length) muzzles = [{ x: 10, y: 0, z: 0 }];
  return {
    proj: gun.proj,
    range: 2100,
    damageType: gun.damageType || gun.proj.str('Damage_Type'),
    damage: A.damage / muzzles.length,
    inaccuracy: gun.inaccuracy,
    fireSfx: gun.fireSfx,
    muzzles,
    fixed: -1,
    muzzleIndex: 0,
    forward: !u.weapon || u.type.bool('Fires_Forward'),
    alt: kind
  };
}
