// The turrets and rear guns of a fighter the player flies over the battlefield of a Planetary Battlefront battle: the
// land battle's side of fighterguns.js. They aim and fire by themselves at their hardpoint's own rate and damage,
// first at the target the player chose when they can reach it, else at the nearest enemy.
import { Quaternion, Vector3 } from 'three';
import { db } from '../gamedata.js';
import { modeAllows } from './firemodes.js';
import { ALL_ROUND, SEARCH_INTERVAL, clamp, wrapAngle } from './fighterguns.js';

const DEG = Math.PI / 180;
const _direction = new Vector3();
const _toCraft = new Quaternion();

const ridesHead = (unit, gun) =>
  !!unit.turret?.bone &&
  gun.muzzles.some(muzzle => {
    for (let node = muzzle.bone; node; node = node.parent) if (node === unit.turret.bone) return true;
    return false;
  });

const aimsItself = (unit, gun) => !!gun.turret || ridesHead(unit, gun) || gun.cone / 2 > ALL_ROUND || Math.abs(wrapAngle(gun.facing)) > Math.PI / 2;

// The gun hardpoints that aim themselves. A craft whose guns are all turrets keeps them on the trigger.
export function selfAimedGuns(unit, guns, hasOwnGun) {
  const selfAimed = guns.filter(gun => aimsItself(unit, gun));
  return hasOwnGun || selfAimed.length < guns.length ? selfAimed : [];
}

export class OrbitSelfAimedGuns {
  // `shoot(gun, target)` fires one shot of a gun at a land unit; false when it could not.
  constructor(world, unit, guns, shoot) {
    this.world = world;
    this.unit = unit;
    this.shoot = shoot;
    this.searchIn = 0;
    this.mounts = guns.map(gun => {
      const coneHeight = db.hardpoint(gun.hp)?.num('Fire_Cone_Height', 0) ?? 0,
        head = !gun.turret && ridesHead(unit, gun) ? unit.turret : null;
      return {
        gun,
        head,
        traverse: gun.turret ? gun.turret.extent / 2 : head ? head.extent : 0,
        coneHalf: gun.cone / 2,
        // (a turret of its own lifts its barrels to any height, as in space)
        coneUp: gun.turret ? Math.PI : (coneHeight / 2) * DEG
      };
    });
  }

  get engaged() {
    return this.mounts.some(mount => mount.gun.target);
  }

  // `attitude`: the craft's orientation; `enemies()`: the land units it may fire at.
  step(elapsed, attitude, chosenTarget, listEnemies, weaponDelay) {
    const { unit } = this;
    _toCraft.copy(attitude).invert();
    this.searchIn -= elapsed;
    const enemies = this.searchIn <= 0 ? listEnemies() : null;
    if (enemies) this.searchIn = SEARCH_INTERVAL;
    for (const mount of this.mounts) {
      const usable = !unit.cloaked && !unit.holdFire && modeAllows(mount.gun.modes, unit.squad.abilities);
      mount.gun.target = usable ? this.pickTarget(mount, chosenTarget, enemies) : null;
    }
    this.turn(elapsed);
    for (const mount of this.mounts) this.stepFire(mount, elapsed, weaponDelay);
  }

  pickTarget(mount, chosenTarget, enemies) {
    if (chosenTarget && this.reaches(mount, chosenTarget)) return chosenTarget;
    const held = mount.gun.target;
    if (held && this.reaches(mount, held)) return held;
    if (!enemies) return null;
    let nearest = null,
      nearestDistance = Infinity;
    for (const enemy of enemies) {
      if (enemy.noOpportunity) continue;
      const { distance } = this.bearing(mount.gun, enemy);
      if (distance >= nearestDistance || !this.reaches(mount, enemy)) continue;
      nearest = enemy;
      nearestDistance = distance;
    }
    return nearest;
  }

  // Whether the gun can fire at the target, a turret once it has turned to it.
  reaches({ gun, traverse, coneHalf, coneUp }, target) {
    if (target.dead || target.gone || target.inside || target.cloaked) return false;
    if (!this.world.targetEnemy(this.unit, target) || this.world.gunExcludes(gun, target)) return false;
    const { distance, yaw, pitch } = this.bearing(gun, target);
    if (distance > gun.range + Math.max(0, target.hitRadius || 0) || distance < gun.minRange) return false;
    return Math.abs(yaw) <= traverse + coneHalf && Math.abs(pitch) <= coneUp;
  }

  // The target's direction in the craft's own frame, against where the gun rests.
  bearing(gun, target) {
    const { unit } = this;
    _direction.set(target.x - unit.x, target.y - unit.y, (target.z || 0) + (target.aimZ || 0) - unit.z);
    const distance = _direction.length();
    _direction.applyQuaternion(_toCraft);
    return {
      distance,
      yaw: wrapAngle(Math.atan2(_direction.y, _direction.x) - (gun.facing || 0)),
      pitch: Math.atan2(_direction.z, Math.hypot(_direction.x, _direction.y))
    };
  }

  turn(elapsed) {
    const onHead = this.mounts.filter(mount => mount.head);
    if (onHead.length) {
      const { extent } = onHead[0].head,
        gun = onHead.find(mount => mount.gun.target)?.gun,
        yaw = gun ? this.bearing(gun, gun.target).yaw : 0;
      this.world.aimTurret(this.unit, extent >= Math.PI ? yaw : clamp(yaw, -extent, extent), elapsed);
    }
    for (const { gun } of this.mounts) {
      if (!gun.turret) continue;
      const aim = gun.target ? this.bearing(gun, gun.target) : { yaw: 0, pitch: 0 };
      this.world.turnGunTurret(gun.turret, aim.yaw, aim.pitch, elapsed);
    }
  }

  stepFire(mount, elapsed, weaponDelay) {
    const { gun, head } = mount;
    if (gun.left > 0) {
      gun.timer -= elapsed;
      if (gun.timer > 0) return;
    } else {
      gun.cooldown -= elapsed;
      if (gun.cooldown > 0) return;
    }
    if (!gun.target) return;
    if (head && Math.abs(wrapAngle(this.bearing(gun, gun.target).yaw - head.yaw)) > mount.coneHalf) return;
    if (this.shoot(gun, gun.target) === false) return;
    gun.left = (gun.left || gun.pulses) - 1;
    if (gun.left > 0) gun.timer = gun.pulseDelay;
    else gun.cooldown = gun.recharge * weaponDelay;
  }
}
