// The guns of a fighter a player flies in a Battlefront battle: which of them the trigger fires, which follow the
// data's own recharge, what they are called, and the turrets and rear guns that aim and fire by themselves.
import { placeOnUnit, unitIn } from './sim.js';
import { modeAllows, modeDelay, rechargeDelay } from './firemodes.js';
import { weaponFireSound } from './weaponswap.js';

// How often (seconds) a turret without a target looks for one.
export const SEARCH_INTERVAL = 0.25;
// A gun whose cone is wider than this (radians to one side) reaches behind the craft: it is a turret.
export const ALL_ROUND = Math.PI / 2 + 0.01;

// What a gun may pick for itself: not what the battle keeps from opportunity fire, nor a projectile a script or an
// ability placed as an object of its own (the carrier of a bonus, for example).
const isFairTarget = enemy => !enemy.noOpportunity && !enemy.limbo && enemy.type.tag !== 'Projectile';

export const wrapAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const between = (low, high) => low + (high - low) * Math.random();

export const isIonCannon = (hardpoint, projectile) =>
  hardpoint?.kind === 'HARD_POINT_WEAPON_ION_CANNON' || /(^|_)ion/i.test(projectile.name);

export function gunKind(gun) {
  if (gun.ion) return 'Ion cannons';
  return /mass_?driver/i.test(gun.proj.name) ? 'Mass drivers' : 'Lasers';
}

export function launcherKind(gun) {
  if (gun.bomb) return 'Bombs';
  if (/TORPEDO/i.test(gun.proj.name)) return 'Torpedoes';
  return gun.homing ? 'Missiles' : 'Rockets';
}

// The choice after `current` among the kinds of weapon a craft carries: every kind together (null), then each alone.
export function nextKind(kinds, current) {
  const choices = [null, ...new Set(kinds)];
  return choices[(choices.indexOf(current) + 1) % choices.length];
}

// Whether a hardpoint is a turret or a rear gun, which the pilot cannot aim with the nose.
function aimsItself(hardpoint) {
  if (hardpoint.onTurret || hardpoint.turret >= 0 || hardpoint.coneHalf > ALL_ROUND) return true;
  return Math.abs(wrapAngle(hardpoint.fireYaw)) > Math.PI / 2;
}

// The gun hardpoints that aim themselves. A craft whose guns are all turrets keeps them on the trigger.
export function selfAimedHardpoints(unit, gunHardpoints, hasOwnGun) {
  const selfAimed = gunHardpoints.filter(aimsItself);
  return hasOwnGun || selfAimed.length < gunHardpoints.length ? selfAimed : [];
}

const _direction = { x: 0, y: 0, z: 0 };
const _muzzle = { x: 0, y: 0, z: 0 };

// The turrets and rear guns of the player's fighter. Each fires at the target the player chose when it can reach it,
// otherwise at the nearest enemy it can reach, at its hardpoint's own rate, damage and inaccuracy.
export class SelfAimedGuns {
  constructor(world, unit, hardpoints, onShot) {
    this.world = world;
    this.unit = unit;
    this.hardpoints = hardpoints;
    this.onShot = onShot;
    this.searchIn = 0;
    this.turretPlace = this.findTurretPlace();
  }

  get engaged() {
    return this.hardpoints.some(hardpoint => hardpoint.target);
  }

  // Where the craft's own turret (Turret_Bone_Name) turns, in the craft's frame.
  findTurretPlace() {
    const { unit } = this,
      bone = this.hardpoints.some(hardpoint => hardpoint.onTurret) && unit.model?.bone(unit.type.str('Turret_Bone_Name'));
    return bone ? unit.localOf(bone) : null;
  }

  step(elapsed, chosenTarget, listEnemies, abilities) {
    const { unit } = this;
    this.searchIn -= elapsed;
    const enemies = this.searchIn <= 0 ? listEnemies() : null;
    if (enemies) this.searchIn = SEARCH_INTERVAL;
    for (const hardpoint of this.hardpoints) {
      const usable = hardpoint.alive && !unit.cloaked && modeAllows(hardpoint.modes, abilities);
      hardpoint.target = usable ? this.pickTarget(hardpoint, chosenTarget, enemies) : null;
    }
    this.turnTurret(elapsed);
    if (unit.hasTurretHardpoints) unit.turnTurretHardpoints(elapsed);
    for (const hardpoint of this.hardpoints) this.stepFire(hardpoint, elapsed, abilities);
  }

  pickTarget(hardpoint, chosenTarget, enemies) {
    if (chosenTarget && this.reaches(hardpoint, chosenTarget)) return chosenTarget;
    const held = hardpoint.target;
    if (held && !held.dead && !(held.cloaked && !held.revealed) && this.reaches(hardpoint, held)) return held;
    if (!enemies) return null;
    let nearest = null,
      nearestDistance = Infinity;
    for (const enemy of enemies) {
      const distance = (enemy.x - this.unit.x) ** 2 + (enemy.y - this.unit.y) ** 2 + ((enemy.z || 0) - this.unit.z) ** 2;
      if (distance >= nearestDistance || !isFairTarget(enemy) || !this.reaches(hardpoint, enemy)) continue;
      nearest = enemy;
      nearestDistance = distance;
    }
    return nearest;
  }

  // Whether the hardpoint can fire at the target, a turret once it has turned to it.
  reaches(hardpoint, target) {
    if (!hardpoint.onTurret) return this.world.canBear(this.unit, hardpoint, target);
    if (this.world.restricted(hardpoint, target)) return false;
    const distance = Math.hypot(target.x - this.unit.x, target.y - this.unit.y),
      { yaw, pitch } = this.bearing(target);
    if (distance > hardpoint.range + target.hitRadius || distance < hardpoint.minRange) return false;
    return Math.abs(yaw) <= this.unit.turretAim.limit + hardpoint.coneHalf && Math.abs(pitch) <= hardpoint.coneUp;
  }

  // The target's direction from the craft's turret, against where the turret rests.
  bearing(target) {
    const { unit } = this;
    unitIn(unit, target.x - unit.x, target.y - unit.y, (target.z || 0) - unit.z, _direction);
    const place = this.turretPlace;
    if (place) {
      _direction.x -= place.x;
      _direction.y -= place.y;
      _direction.z -= place.z;
    }
    return {
      yaw: wrapAngle(Math.atan2(_direction.y, _direction.x) - (unit.turretAim.ref.fireYaw || 0)),
      pitch: Math.atan2(_direction.z, Math.hypot(_direction.x, _direction.y))
    };
  }

  // The craft's own turret turns to its target at Turret_Rotate_Speed, and back to rest without one.
  turnTurret(elapsed) {
    const aim = this.unit.turretAim,
      gun = aim && this.hardpoints.find(hardpoint => hardpoint.onTurret && hardpoint.target);
    if (!aim) return;
    const full = aim.limit >= Math.PI,
      wanted = gun ? this.bearing(gun.target).yaw : 0,
      turn = full ? wrapAngle(wanted - aim.yaw) : clamp(wanted, -aim.limit, aim.limit) - aim.yaw,
      most = aim.rate * elapsed;
    aim.yaw = wrapAngle(aim.yaw + clamp(turn, -most, most));
    aim.held = true;
  }

  stepFire(hardpoint, elapsed, abilities) {
    const { unit } = this;
    if (hardpoint.pulsesLeft > 0) {
      hardpoint.pulseTimer -= elapsed;
      if (hardpoint.pulseTimer > 0) return;
    } else {
      hardpoint.cooldown -= elapsed;
      if (hardpoint.cooldown > 0) return;
    }
    const target = hardpoint.target;
    if (!target) return;
    if (hardpoint.onTurret && Math.abs(wrapAngle(this.bearing(target).yaw - unit.turretAim.yaw)) > hardpoint.coneHalf) return;
    const place = this.muzzle(hardpoint);
    const options = { range: hardpoint.range, damage: hardpoint.projDamage };
    if (this.world.launch(hardpoint.proj, unit, target, null, place.x, place.y, place.z, hardpoint.damageType, hardpoint.inaccuracy, options) === false) return;
    this.onShot(weaponFireSound(unit.type, hardpoint), place, hardpoint);
    if (!hardpoint.pulsesLeft) hardpoint.pulsesLeft = hardpoint.pulses;
    if (--hardpoint.pulsesLeft > 0) hardpoint.pulseTimer = hardpoint.pulseDelay * modeDelay(hardpoint, abilities);
    else hardpoint.cooldown = rechargeTime(unit, hardpoint, abilities);
  }

  // Where the next shot leaves the hardpoint: its fire bones in turn, turned with the craft's own turret.
  muzzle(hardpoint) {
    const { unit } = this;
    if (!hardpoint.onTurret || !this.turretPlace) return this.world.firePoint(unit, hardpoint, _muzzle);
    const bones = hardpoint.fireLocal,
      bone = bones[hardpoint.fireIndex++ % bones.length],
      place = this.turretPlace,
      cos = Math.cos(unit.turretAim.yaw),
      sin = Math.sin(unit.turretAim.yaw),
      x = bone.x - place.x,
      y = bone.y - place.y;
    return placeOnUnit(unit, place.x + x * cos - y * sin, place.y + x * sin + y * cos, bone.z, _muzzle);
  }

  // The player left the craft: its guns go back to the battle's own rules.
  release() {
    for (const hardpoint of this.hardpoints) hardpoint.target = null;
    const aim = this.unit.turretAim;
    if (aim) {
      aim.yaw = 0;
      aim.held = false;
    }
  }
}

// Seconds until a hardpoint has recharged after its last pulse.
export const rechargeTime = (unit, hardpoint, abilities) =>
  (between(hardpoint.rechargeMin, hardpoint.rechargeMax) * unit.mods.weaponDelay * rechargeDelay(hardpoint, abilities)) / (unit.bonus.fireRate || 1);
