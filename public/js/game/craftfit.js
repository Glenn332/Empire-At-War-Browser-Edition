// Gives a fighter or bomber the numbers its mode has for it (craftnumbers.js), and works out what its shots do then.
import { db } from '../gamedata.js';
import { missileShareAtCraft } from './missilecluster.js';
import { isMissileGun } from './sim.js';
import { simRandom } from './simrandom.js';

const DEGREES = Math.PI / 180;
const STANDARD_MISSILE = 'Proj_Ship_Concussion_Missile';
const ANY_ARMOR = 'Damage_By_Numbers'; // a type no armor table knows

// What this craft gets: everybody but the leader of a squadron may have a share only.
function shareOf(numbers, craft) {
  if (!numbers.Wingmen || !(craft.member > 0)) return numbers;
  const share = { ...numbers };
  for (const name of ['Hull', 'Shield', 'Shield_Refill']) if (numbers[name] !== undefined) share[name] = numbers[name] * numbers.Wingmen;
  return share;
}

function giveStrength(craft, { Hull, Shield, Shield_Refill }) {
  if (Hull) craft.rescaleHealth(Hull / Math.max(1, craft.maxHealth));
  if (Shield !== undefined) {
    const filled = craft.maxShield > 0 ? craft.shield / craft.maxShield : 1;
    craft.maxShield = Shield;
    craft.shield = Shield * filled;
  }
  if (Shield_Refill !== undefined) craft.shieldRate = Shield_Refill;
}

// Every gun or launcher of a craft in one shape: guns of its own and those on hardpoints keep their numbers differently.
const armsOf = craft => [
  ...(craft.weapons || []).filter(Boolean).map(gun => ({ gun, isOwn: true })),
  ...craft.hardpoints.filter(({ isWeapon, proj }) => isWeapon && proj).map(gun => ({ gun, isOwn: false }))
];

function setArm({ gun, isOwn }, { damage, every, range }) {
  if (damage) gun[isOwn ? 'damage' : 'projDamage'] = damage;
  if (range) gun.range = range;
  if (!every) return;
  gun.pulses = 1;
  gun.isSteady = true;
  if (isOwn) gun.recharge = every;
  else gun.rechargeMin = gun.rechargeMax = every;
  gun.cooldown = Math.min(gun.cooldown, every);
}

// Only one gun of its own fires at a time, and each on a hardpoint by itself.
const firingAtOnce = arms => Math.max(1, arms.filter(({ isOwn }) => !isOwn).length + (arms.some(({ isOwn }) => isOwn) ? 1 : 0));

function giveLauncher(craft, { Missile_Shot, Missile_Delay = 6, Missile_Damage }) {
  const proj = db.type(Missile_Shot || STANDARD_MISSILE);
  if (!proj || !isMissileGun({ proj })) return;
  const muzzles = craft.weapon?.muzzles.length ? craft.weapon.muzzles : [{ x: 0, y: 0, z: 0 }];
  craft.launcher = {
    proj, pulses: 1, pulseDelay: 0.1, recharge: Missile_Delay, energy: 0, cooldown: simRandom() * Missile_Delay, pulsesLeft: 0, pulseTimer: 0,
    range: proj.num('Projectile_Max_Flight_Distance', 1200), damageType: proj.str('Damage_Type'), damage: Missile_Damage || 0, inaccuracy: [new Map()], muzzles,
    muzzleIndex: 0, fixed: -1, forward: false, isSteady: true
  };
  craft.weapons = [...(craft.weapons || []), craft.launcher];
}

// A craft without its missiles keeps the launchers as parts of the model.
function takeLaunchers(craft, launchers) {
  for (const { gun, isOwn } of launchers) if (!isOwn) gun.isWeapon = false;
  if (!craft.weapons) return;
  craft.weapons = craft.weapons.filter(gun => gun && !isMissileGun(gun));
  if (craft.weapon && isMissileGun(craft.weapon)) craft.weapon = craft.weapons[0] || null;
}

function giveArms(craft, numbers) {
  const arms = armsOf(craft),
    guns = arms.filter(({ gun }) => !isMissileGun(gun)),
    launchers = arms.filter(({ gun }) => isMissileGun(gun)),
    { Gun_Damage, Gun_Delay, Gun_Range, Linked = 1, Missiles, Missile_Damage, Missile_Delay } = numbers;
  // guns on hardpoints fire by themselves, so for them linked shots are more shots
  for (const arm of guns) setArm(arm, { damage: Gun_Damage, every: Gun_Delay && (Gun_Delay * firingAtOnce(guns)) / (arm.isOwn ? 1 : Linked), range: Gun_Range });
  if (Missiles === 0) takeLaunchers(craft, launchers);
  else if (Missiles > 0 && !launchers.length) giveLauncher(craft, numbers);
  else for (const arm of launchers) setArm(arm, { damage: Missile_Damage, every: Missile_Delay && Missile_Delay * firingAtOnce(launchers) });
  craft.hasWeapons = !!craft.weapon || craft.hardpoints.some(({ isWeapon }) => isWeapon);
}

// numbers: what craftNumbers.of gives for this craft. Its speed and turning are the caller's to set.
export function fitCraft(craft, numbers) {
  craft.numbers = shareOf(numbers, craft);
  craft.linked = numbers.Linked || 1;
  giveStrength(craft, craft.numbers);
  giveArms(craft, craft.numbers);
  return { speed: numbers.Speed, turn: numbers.Turning && numbers.Turning * DEGREES };
}

// A shot of a craft with numbers at another craft does what they say, whatever the armor. null for any other shot.
export function setHit(craft, amount, options) {
  const { numbers } = craft,
    proj = options?.proj;
  if (!numbers || !proj) return null;
  const isMissile = isMissileGun((proj.asGun ??= { proj }));
  if (!(isMissile ? numbers.Missile_Damage_To_Craft : numbers.Gun_Damage)) return null;
  const share = isMissile ? missileShareAtCraft(craft) : 1;
  return { amount: amount * share, options: { ...options, damageType: ANY_ARMOR } };
}
