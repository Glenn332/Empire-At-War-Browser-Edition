// The guns of a fighter a player flies in a Battlefront battle: which of them the trigger fires, which follow the
// data's own recharge, what they are called, and the turrets and rear guns that aim and fire by themselves.
import { unitIn } from './sim.js';
import { canAimAt } from './closedtargets.js';
import { LastPose, craftTurrets, heldTurrets, letTurretsGo } from './craftturrets.js';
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
const AT_REST = { yaw: 0, pitch: 0 };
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

const _muzzle = { x: 0, y: 0, z: 0 };
const _aim = { x: 0, y: 0, z: 0 };

// The turrets and rear guns of the player's fighter. Each fires at the target the player chose when it can reach it,
// otherwise at the nearest enemy it can reach, at its hardpoint's own rate, damage and inaccuracy. A turret fires only
// once its barrels point at where the shot meets the target.
export class SelfAimedGuns {
  constructor(world, unit, hardpoints, onShot) {
    this.world = world;
    this.unit = unit;
    this.hardpoints = hardpoints;
    this.onShot = onShot;
    this.searchIn = 0;
    this.model = null;
    this.turrets = new Map();
    this.lastPose = new LastPose(world, unit);
  }

  get engaged() {
    return this.hardpoints.some(hardpoint => hardpoint.target);
  }

  // How the turrets are held, for the machine that runs the battle; nothing for a craft without any.
  held() {
    return this.turrets.size ? heldTurrets(this.turrets) : undefined;
  }

  // The turrets are measured from the craft's model, again when it gets another one.
  findTurrets() {
    if (this.model === this.unit.model) return;
    this.model = this.unit.model;
    this.turrets = craftTurrets(this.unit, this.hardpoints);
  }

  step(elapsed, chosenTarget, listEnemies, abilities) {
    const { unit } = this;
    this.findTurrets();
    this.searchIn -= elapsed;
    const enemies = this.searchIn <= 0 ? listEnemies() : null;
    if (enemies) this.searchIn = SEARCH_INTERVAL;
    for (const hardpoint of this.hardpoints) {
      const usable = hardpoint.alive && !unit.cloaked && modeAllows(hardpoint.modes, abilities);
      hardpoint.target = usable ? this.pickTarget(hardpoint, chosenTarget, enemies) : null;
    }
    this.turnTurrets(elapsed);
    for (const hardpoint of this.hardpoints) this.stepFire(hardpoint, elapsed, abilities);
    this.lastPose.keep();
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
    const turret = this.turrets.get(hardpoint);
    if (!hardpoint.onTurret) {
      if (!this.world.canBear(this.unit, hardpoint, target)) return false;
    } else {
      if (this.world.restricted(hardpoint, target)) return false;
      const distance = Math.hypot(target.x - this.unit.x, target.y - this.unit.y);
      if (distance > hardpoint.range + target.hitRadius || distance < hardpoint.minRange) return false;
    }
    return !turret || !!this.aimOf(hardpoint, turret, target);
  }

  // Which part of the target a turret goes for and how it has to stand for it, or null when it cannot turn that far.
  aimOf(hardpoint, turret, target) {
    const { world, unit } = this,
      nearest = target.hpDriven ? world.pickHardpoint(target, unit.x, unit.y, unit) : null,
      aim = this.aimAt(hardpoint, turret, target, nearest);
    if (turret.allows(aim)) return aim;
    if (!nearest) return null;
    for (const part of target.hardpoints) {
      if (part === nearest || !part.destroyable || !canAimAt(part)) continue;
      const other = this.aimAt(hardpoint, turret, target, part);
      if (turret.allows(other)) return other;
    }
    return null;
  }

  aimAt(hardpoint, turret, target, part) {
    const { world, unit } = this,
      barrel = turret.barrel(hardpoint.fireIndex),
      from = turret.muzzle(barrel, _muzzle),
      point = world.boltMeets(hardpoint.proj, unit, target, part, from.x, from.y, from.z, { x: 0, y: 0, z: 0 });
    unitIn(unit, point.x - unit.x, point.y - unit.y, point.z - unit.z, _aim);
    const { yaw, pitch } = turret.bearing(barrel, _aim);
    return { yaw, pitch, part, point, isOn: turret.isOn(barrel, _aim) };
  }

  // Turrets turn to their targets at Turret_Rotate_Speed, and back to rest without one. The craft's own turret follows
  // the first of its guns that has a target.
  turnTurrets(elapsed) {
    const turning = new Map();
    for (const [hardpoint, turret] of this.turrets) {
      const { held } = turret;
      if (!turning.has(held)) turning.set(held, { turret, aim: null });
      const turn = turning.get(held);
      if (!turn.aim && hardpoint.target) turn.aim = this.aimOf(hardpoint, turret, hardpoint.target);
    }
    for (const { turret, aim } of turning.values()) turret.turn(aim || AT_REST, elapsed);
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
    const turret = this.turrets.get(hardpoint),
      aim = turret && this.aimOf(hardpoint, turret, target);
    if (turret && !aim?.isOn) return;
    const place = turret ? turret.muzzle(turret.barrel(hardpoint.fireIndex), _muzzle) : this.world.firePoint(unit, hardpoint, _muzzle);
    const options = {
      range: hardpoint.range,
      damage: hardpoint.projDamage,
      isSelfAimed: true,
      shownFrom: this.lastPose.placed(place, elapsed),
      turret: turret && { index: unit.hardpoints.indexOf(hardpoint), barrel: hardpoint.fireIndex % turret.barrels.length, point: aim.point }
    };
    if (this.world.launch(hardpoint.proj, unit, target, aim?.part || null, place.x, place.y, place.z, hardpoint.damageType, hardpoint.inaccuracy, options) === false) return;
    if (turret) hardpoint.fireIndex++;
    this.onShot(weaponFireSound(unit.type, hardpoint), place, hardpoint);
    if (!hardpoint.pulsesLeft) hardpoint.pulsesLeft = hardpoint.pulses;
    if (--hardpoint.pulsesLeft > 0) hardpoint.pulseTimer = hardpoint.pulseDelay * modeDelay(hardpoint, abilities);
    else hardpoint.cooldown = rechargeTime(unit, hardpoint, abilities);
  }

  // The player left the craft: its guns go back to the battle's own rules.
  release() {
    for (const hardpoint of this.hardpoints) hardpoint.target = null;
    letTurretsGo(this.unit);
  }
}

// Seconds until a hardpoint has recharged after its last pulse.
export const rechargeTime = (unit, hardpoint, abilities) =>
  (between(hardpoint.rechargeMin, hardpoint.rechargeMax) * unit.mods.weaponDelay * rechargeDelay(hardpoint, abilities)) / (unit.bonus.fireRate || 1);
