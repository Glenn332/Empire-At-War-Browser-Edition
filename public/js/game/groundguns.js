// The guns of a building on the ground (Ground.Set_Guns): it turns and raises its barrels to where its shots will meet the
// craft it follows, and fires along them, from their tips, only once they point there. The page that decides the battle
// chooses the craft and fires; every page turns the barrels in the same way.
import { db } from '../gamedata.js';
import { buildModel, getModelData } from '../model.js';
import { LOGIC_FPS } from './sim.js';
import { gunReach } from './battleweather.js';

const DEGREES = Math.PI / 180;
const PUSH = 220 * DEGREES; // how quickly it gets up to its pace, radians a second squared
const LOWEST = -12 * DEGREES,
  HIGHEST = 84 * DEGREES;
const LINED_UP = 2.2 * DEGREES, // it opens fire pointing so near to where it should
  LOST_LINE = 5 * DEGREES; // and stops a burst when it is so far off
const CROSSES = 1.5 * DEGREES; // the most its barrels' shots turn in to meet at the craft
const LOOK_EVERY = 0.4;
const STAYS = 1.2; // seconds it stays with a craft behind a hill
const LEAVES_AT = 1.1; // times its reach
const KEEPS = 0.7; // how much nearer the craft it follows counts, so it does not change it for nothing
const PROTECTED = 5000; // how much farther one that cannot be hurt yet counts
const LONGEST_LEAD = 2.5;
const FOLLOWS = 7; // how hard it closes what is left
const WATCH = { side: 45 * DEGREES, up: 16 * DEGREES, nods: 6 * DEGREES, seconds: 16 }; // how it looks about without a craft

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

// ---- the moving parts of a model ----

const kept = new Map();

// Where a gun turns, where its barrels rise and where their tips are, in the unit's own frame: x ahead, y to its left, z up.
// The barrels as they are with the gun facing ahead and level; yaw and pitch: how the model itself has them. Null for a
// model without such parts.
export function gunParts(file, turretName, barrelName) {
  const key = [file, turretName, barrelName].join('|').toUpperCase();
  const data = getModelData(file);
  if (!data) return null;
  if (!kept.has(key)) kept.set(key, measureParts(data, turretName, barrelName));
  return kept.get(key);
}

function measureParts(data, turretName, barrelName) {
  const model = buildModel(data, { headless: true, showHidden: true, fresh: true }),
    turret = model.bone(turretName),
    barrel = (barrelName && model.bone(barrelName)) || turret;
  if (!turret) return null;
  model.root.updateMatrixWorld(true);
  // (a model looks along its own -y; a muzzle's own x is the way of its shots)
  const placeOf = bone => {
    const at = bone.matrixWorld.elements;
    return { x: -at[13], y: at[12], z: at[14], wayX: -at[1], wayY: at[0], wayZ: at[2] };
  };
  const ridesBarrel = bone => {
    for (let node = bone; node; node = node.parent) if (node === barrel) return true;
    return false;
  };
  const muzzles = [...model.boneByName].filter(([name, bone]) => /^MUZZLE[A-D]_0[0-7]$/i.test(name) && ridesBarrel(bone)).sort(([one], [other]) => (one < other ? -1 : 1));
  if (!muzzles.length) return null;
  const tips = muzzles.map(([, bone]) => placeOf(bone)),
    base = placeOf(turret),
    pivot = placeOf(barrel),
    [{ wayX, wayY, wayZ }] = tips,
    yaw = Math.atan2(wayY, wayX),
    pitch = Math.asin(clamp(wayZ, -1, 1)),
    turnBack = (x, y) => ({ x: x * Math.cos(yaw) + y * Math.sin(yaw), y: y * Math.cos(yaw) - x * Math.sin(yaw) });
  return {
    yaw,
    pitch,
    turret: { x: base.x, y: base.y },
    pivot: { ...turnBack(pivot.x - base.x, pivot.y - base.y), z: pivot.z },
    tips: tips.map(tip => {
      const flat = turnBack(tip.x - pivot.x, tip.y - pivot.y),
        up = tip.z - pivot.z;
      return { x: flat.x * Math.cos(pitch) + up * Math.sin(pitch), y: flat.y, z: up * Math.cos(pitch) - flat.x * Math.sin(pitch) };
    })
  };
}

const middleOf = tips => ({ x: tips.reduce((sum, tip) => sum + tip.x, 0) / tips.length, y: tips.reduce((sum, tip) => sum + tip.y, 0) / tips.length, z: tips.reduce((sum, tip) => sum + tip.z, 0) / tips.length });

const isTarget = (craft, unit) => craft.isFighter && !craft.dead && !craft.hyper && !craft.cloaked && craft.player?.id >= 0 && craft.player.team !== unit.player.team;
const farFrom = (one, other) => Math.hypot(one.x - other.x, one.y - other.y, (one.z || 0) - (other.z || 0));

export class GroundGun {
  constructor({
    reach = 1500,
    damage = 5,
    speed = 1400,
    shots = 6,
    between = 0.1,
    every = 1.4,
    turn = 50,
    sway = 20,
    strike = 1,
    shot = ''
  } = {}) {
    this.options = { reach, damage, speed, shots, between, every, turn: turn * DEGREES, sway, strike, shot };
    this.target = null;
    this.parts = undefined;
    this.middle = null;
    this.time = 0;
    this.yaw = 0;
    this.pitch = WATCH.up;
    this.yawPace = 0;
    this.pitchPace = 0;
    this.wanted = { yaw: 0, pitch: 0, isOut: true, distance: 0 };
    this.followed = null; // whom the last wanted way was for
    this.lookAt = 0;
    this.seenAt = 0;
    this.seesTarget = false;
    this.left = 0; // shots of the burst
    this.wait = 1;
    this.fired = 0;
    // what the renderer holds the drawn gun by, as it does for a turret the battle turns itself
    this.held = { alive: true, target: null, turretPivot: { stepped: true, yaw: 0, pitch: 0 } };
  }

  partsOf({ type }) {
    if (!this.parts) {
      this.parts = gunParts(type.str('Space_Model_Name'), type.str('Turret_Bone_Name'), type.str('Barrel_Bone_Name'));
      if (this.parts) this.middle = middleOf(this.parts.tips);
    }
    return this.parts;
  }

  // Where a tip is with the barrels turned like that, or the middle of them all.
  tipAt(unit, yaw, pitch, tip = this.middle) {
    const { pivot, turret } = this.parts,
      { scale, heading } = unit,
      ahead = pivot.x + tip.x * Math.cos(pitch) - tip.z * Math.sin(pitch),
      side = pivot.y + tip.y,
      turned = heading + yaw;
    return {
      x: unit.x + scale * (turret.x * Math.cos(heading) - turret.y * Math.sin(heading) + ahead * Math.cos(turned) - side * Math.sin(turned)),
      y: unit.y + scale * (turret.x * Math.sin(heading) + turret.y * Math.cos(heading) + ahead * Math.sin(turned) + side * Math.cos(turned)),
      z: unit.z + scale * (pivot.z + tip.x * Math.sin(pitch) + tip.z * Math.cos(pitch))
    };
  }

  step(world, unit, seconds, decides) {
    if (!(seconds > 0) || !this.partsOf(unit)) return;
    this.time = world.time;
    if (decides) this.choose(world, unit);
    if (this.target?.dead) this.target = null;
    this.aim(unit);
    this.turn(Math.min(0.1, seconds));
    for (const drawn of unit.turrets || []) if (!drawn.hp) drawn.hp = this.held;
    if (decides) this.shoot(world, unit, seconds);
  }

  sees(world, unit, craft) {
    const from = this.tipAt(unit, this.yaw, Math.max(0, this.pitch));
    return world.ground.hit(from.x, from.y, from.z, craft.x, craft.y, craft.z || 0) < 0;
  }

  choose(world, unit) {
    const reach = gunReach(world, this.options.reach);
    if (this.target && (!isTarget(this.target, unit) || farFrom(this.target, unit) > reach * LEAVES_AT)) this.target = null;
    if (this.time < this.lookAt) return;
    this.lookAt = this.time + LOOK_EVERY;
    const near = [];
    for (const craft of world.units) {
      if (!isTarget(craft, unit)) continue;
      const away = farFrom(craft, unit);
      if (away < reach)
        near.push({
          craft,
          cost:
            away * (craft.strike?.left > 0 ? this.options.strike : 1) * (craft === this.target ? KEEPS : 1) +
            (craft.invulnerable ? PROTECTED : 0)
        });
    }
    const best = near.sort((one, other) => one.cost - other.cost).find(({ craft }) => this.sees(world, unit, craft));
    this.seesTarget = !!best;
    if (best) {
      this.target = best.craft;
      this.seenAt = this.time;
    } else if (this.time - this.seenAt > STAYS) this.target = null;
  }

  // Which way the barrels should point: at where the shots meet the craft, wandering a little about it.
  aim(unit) {
    const { target, wanted, time } = this,
      { speed, sway } = this.options;
    if (!target) {
      const round = (time / WATCH.seconds + unit.y * 0.001) * Math.PI * 2;
      Object.assign(wanted, { yaw: WATCH.side * Math.sin(round), pitch: WATCH.up + WATCH.nods * Math.sin(round / 2), isOut: true, distance: 0 });
      return;
    }
    const from = this.tipAt(unit, this.yaw, this.pitch),
      flat = Math.cos(target.pitch || 0) * (target.speed || 0),
      way = { x: Math.cos(target.heading) * flat, y: Math.sin(target.heading) * flat, z: Math.sin(target.pitch || 0) * (target.speed || 0) },
      goal = { x: 0, y: 0, z: 0 };
    let lead = 0;
    for (let round = 0; round < 4; round++) {
      goal.x = target.x + way.x * lead;
      goal.y = target.y + way.y * lead;
      goal.z = (target.z || 0) + way.z * lead;
      wanted.distance = farFrom(goal, from);
      lead = Math.min(LONGEST_LEAD, wanted.distance / speed);
    }
    const phase = time + unit.x * 0.01;
    goal.x += sway * Math.sin(phase * 1.7);
    goal.y += sway * Math.sin(phase * 2.3 + 1);
    goal.z += sway * 0.6 * Math.sin(phase * 1.9 + 2);
    this.pointAt(unit, goal);
  }

  pointAt(unit, goal) {
    const { wanted } = this;
    let { yaw, pitch } = this;
    // (its tips move as it turns)
    for (let round = 0; round < 3; round++) {
      const from = this.tipAt(unit, yaw, pitch);
      yaw = wrap(Math.atan2(goal.y - from.y, goal.x - from.x) - unit.heading);
      pitch = Math.atan2(goal.z - from.z, Math.hypot(goal.x - from.x, goal.y - from.y));
    }
    Object.assign(wanted, { yaw, pitch: clamp(pitch, LOWEST, HIGHEST), isOut: pitch < LOWEST - 0.01 || pitch > HIGHEST + 0.01 });
  }

  // It turns as fast as what it follows passes, and closes on it.
  turn(seconds) {
    const { wanted, target, options, held, parts } = this,
      isSame = this.followed?.target === target ? this.followed : null,
      most = options.turn;
    const pace = (now, before, rest, was) => {
      const passes = isSame ? clamp(wrap(now - before) / seconds, -most, most) : 0;
      return was + clamp(clamp(passes + rest * FOLLOWS, -most, most) - was, -PUSH * seconds, PUSH * seconds);
    };
    const yawLeft = wrap(wanted.yaw - this.yaw),
      pitchLeft = wanted.pitch - this.pitch;
    this.yawPace = pace(wanted.yaw, isSame?.yaw, yawLeft, this.yawPace);
    this.pitchPace = pace(wanted.pitch, isSame?.pitch, pitchLeft, this.pitchPace);
    this.yaw = wrap(this.yaw + this.yawPace * seconds);
    this.pitch = clamp(this.pitch + this.pitchPace * seconds, LOWEST, HIGHEST);
    this.followed = { target, yaw: wanted.yaw, pitch: wanted.pitch };
    held.turretPivot.yaw = wrap(this.yaw - parts.yaw);
    held.turretPivot.pitch = this.pitch - parts.pitch;
  }

  get offLine() {
    return Math.hypot(wrap(this.wanted.yaw - this.yaw) * Math.cos(this.pitch), this.wanted.pitch - this.pitch);
  }

  shoot(world, unit, seconds) {
    const { target, options, wanted } = this,
      canFire =
        target &&
        this.seesTarget &&
        !wanted.isOut &&
        wanted.distance < gunReach(world, options.reach) * 1.05 &&
        !target.invulnerable &&
        !unit.cloaked;
    this.wait -= seconds;
    if (!canFire || this.offLine > (this.left > 0 ? LOST_LINE : LINED_UP)) {
      if (this.left > 0 && this.left < options.shots) this.wait = options.every;
      this.left = 0;
      return;
    }
    if (this.wait > 0) return;
    if (this.left <= 0) this.left = options.shots;
    this.fire(world, unit, target, this.left === options.shots);
    this.left--;
    this.wait = this.left > 0 ? options.between : options.every;
  }

  fire(world, unit, target, isFirst) {
    const { options, parts, wanted } = this,
      shot = db.type(options.shot);
    if (!shot) return;
    const tip = parts.tips[this.fired++ % parts.tips.length],
      { x, y, z } = this.tipAt(unit, this.yaw, this.pitch, tip),
      yaw = unit.heading + this.yaw - clamp(Math.atan2(tip.y * unit.scale, Math.max(150, wanted.distance)), -CROSSES, CROSSES),
      flat = Math.cos(this.pitch),
      aimed = { x: Math.cos(yaw) * flat, y: Math.sin(yaw) * flat, z: Math.sin(this.pitch) },
      usual = Math.max(1, shot.num('Max_Speed', 0) * LOGIC_FPS);
    const launched = world.launch(shot, unit, target, null, x, y, z, shot.str('Damage_Type'), null, { range: options.reach, damage: options.damage, pace: options.speed / usual, aimed });
    if (isFirst && launched && world.audible(x, y, unit.player)) world.hearWeapon(unit, { proj: shot }, x, y, z);
  }
}
