// Craft that fly into something, for the rules of a mode: how much a crash takes by its speed into the surface, and
// computer pilots that can crash as people do (Computer_Crashes). Off unless a mode asks.
import { crashOnGround, groundRules, meetGround, speedAfter, wayAfter } from './groundhits.js';
import { contactOf, deadlyAt, leaveWater, touchWater } from './watercontact.js';
import { canFight, distance } from './pilotsenses.js';

const LEAST_SPEED = 45; // slower into the surface than this a craft comes away unhurt
const LEAST_SHARE = 0.06;
const SAFE = 1.75; // seconds a craft has to get away before another crash hurts it
const ARRIVES = 4; // seconds after a craft came, out of a hangar as well, in which nothing stops it
const HIT_WITHIN = 8;
const CHASED_WITHIN = 1200;
const NOSE = 5;
const CLEAR = 1.6; // how far off the surface a craft is put
const APART = 3; // between the lines that feel out which way a surface faces
const EDGE_ON = 0.7; // how squarely a craft meets something too thin to tell

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const along = (from, way, far) => ({ x: from.x + way.x * far, y: from.y + way.y * far, z: from.z + way.z * far });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const unit = vector => {
  const long = Math.hypot(vector.x, vector.y, vector.z) || 1;
  return { x: vector.x / long, y: vector.y / long, z: vector.z / long };
};

// The share of all it has a craft loses by a crash. speed: into the surface; pace: that as a share of its top speed.
export function crashShare({ Crash_Speed: deadly, Crash_Fatal: fatal }, speed, pace) {
  if (!deadly && !fatal) return clamp(0.06 + pace * 0.18, 0.06, 0.3);
  if (speed < LEAST_SPEED) return 0;
  if (fatal && pace >= fatal) return 1.01;
  if (!deadly) return clamp(0.06 + pace * 0.18, 0.06, 0.3);
  return Math.min(1.01, LEAST_SHARE + (1 - LEAST_SHARE) * (pace / deadly));
}

// Which way the surface faces that a line of flight meets, and how squarely it is met: { normal, into } with into from 0
// for a brush to 1 for straight in. trace(from, to) is the share of a line that is free, or less than 0 for all of it.
export function surfaceAt(trace, from, to, met) {
  const way = unit({ x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }),
    long = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z),
    side = unit(Math.abs(way.z) < 0.9 ? { x: -way.y, y: way.x, z: 0 } : { x: 0, y: -way.z, z: way.y }),
    over = cross(way, side),
    far = long + APART * 6;
  const place = aside => {
    const start = along(from, aside, APART),
      share = trace(start, along(start, way, far));
    return share >= 0 ? along(start, way, share * far) : null;
  };
  const middle = along(from, way, met * long),
    right = place(side),
    top = place(over);
  if (!right || !top) return { normal: { x: -way.x, y: -way.y, z: -way.z }, into: EDGE_ON };
  let normal = unit(cross({ x: right.x - middle.x, y: right.y - middle.y, z: right.z - middle.z }, { x: top.x - middle.x, y: top.y - middle.y, z: top.z - middle.z }));
  if (dot(normal, way) > 0) normal = { x: -normal.x, y: -normal.y, z: -normal.z };
  return { normal, into: clamp(-dot(normal, way), 0, 1) };
}

export class ComputerCrashes {
  // trace(obstacle, x0, y0, z0, x1, y1, z1): the share of the line that is free, -1 for all of it, -2 when it starts inside
  constructor(shooter, trace) {
    this.shooter = shooter;
    this.trace = trace;
    this.safeUntil = new WeakMap();
    this.freeUntil = new WeakMap();
    this.count = 0;
  }

  // After every craft has moved: what one flown by the computer met on its way.
  step(craft, seconds = 1 / 30) {
    const { shooter } = this;
    if (!craft.isFighter || craft.pilot || craft === shooter.me || craft.hyper || craft.dead || craft.l1x === undefined) return;
    if (shooter.world.ground && this.meetsGround(craft, shooter.world.ground, seconds)) return;
    if (!shooter.control.Computer_Crashes || this.isArriving(craft)) return;
    const { x, y } = craft,
      near = shooter.world.obstacleGrid?.get(Math.floor(x / 1024) * 65536 + Math.floor(y / 1024));
    if (!near?.length) return;
    const pitch = craft.pitch || 0,
      flat = Math.cos(pitch),
      way = { x: Math.cos(craft.heading) * flat, y: Math.sin(craft.heading) * flat, z: Math.sin(pitch) },
      from = { x: craft.l1x, y: craft.l1y, z: craft.l1z || 0 },
      to = { x: x + way.x * NOSE, y: y + way.y * NOSE, z: (craft.z || 0) + way.z * NOSE };
    let met = 2,
      into = null;
    for (const obstacle of near) {
      if (obstacle.dead || obstacle.isFighter || this.isFar(obstacle, to) || this.isInside(obstacle, from)) continue;
      const share = this.trace(obstacle, from.x, from.y, from.z, to.x, to.y, to.z);
      if (share >= 0 && share < met) {
        met = share;
        into = obstacle;
      }
    }
    if (into) this.crash(craft, into, from, to, met, way);
  }

  // The ground of a battle over land stops every craft (groundhits.js).
  meetsGround(craft, ground, seconds) {
    const contact = contactOf(this.shooter.world, craft),
      isSolid = !contact || contact.does === 'Crash',
      meet = () =>
        meetGround(ground, craft, { x: craft.l1x, y: craft.l1y, z: craft.l1z || 0 }, { x: craft.x, y: craft.y, z: craft.z || 0 }),
      met = isSolid ? meet() : ground.withoutWater(meet);
    if (isSolid) leaveWater(craft);
    if (!met) return !isSolid && this.meetsWater(craft, ground, contact, seconds);
    const { speed } = craft,
      top = Math.max(1, craft.maxSpeed),
      flat = Math.cos(craft.pitch || 0),
      way = wayAfter({ x: Math.cos(craft.heading) * flat, y: Math.sin(craft.heading) * flat, z: Math.sin(craft.pitch || 0) }, met.normal);
    craft.x = met.x;
    craft.y = met.y;
    craft.z = met.z;
    craft.heading = Math.atan2(way.y, way.x);
    craft.pitch = Math.asin(clamp(way.z, -1, 1));
    craft.speed = speedAfter(speed, met.into, top);
    craft.syncObj?.();
    const into = speed * met.into;
    this.harm(
      craft,
      crashOnGround(crashShare(groundRules(this.shooter.control, ground, deadlyAt(ground, contact, craft, met)), into, into / top), met),
      met.isDome
    );
    return true;
  }

  // Water that is no ground to it (watercontact.js).
  meetsWater(craft, ground, contact, seconds) {
    const flat = Math.cos(craft.pitch || 0),
      way = { x: Math.cos(craft.heading) * flat, y: Math.sin(craft.heading) * flat, z: Math.sin(craft.pitch || 0) },
      met = touchWater(ground, contact, craft, { x: craft.x, y: craft.y, z: craft.z || 0 }, way, {
        speed: craft.speed,
        top: Math.max(1, craft.maxSpeed),
        seconds,
        time: this.shooter.world.time
      });
    if (!met) return false;
    Object.assign(craft, { x: met.x, y: met.y, z: met.z, speed: met.speed });
    if (met.way !== way) {
      craft.heading = Math.atan2(met.way.y, met.way.x);
      craft.pitch = Math.asin(clamp(met.way.z, -1, 1));
    }
    if (met.flat) craft.roll = (craft.roll || 0) * (1 - met.flat);
    craft.syncObj?.();
    if (met.harm) this.harm(craft, met.harm, true);
    return true;
  }

  isFar({ cull }, { x, y, z }) {
    const room = NOSE * 4;
    return !!cull && (Math.abs(x - cull[0]) > cull[3] + room || Math.abs(y - cull[1]) > cull[4] + room || Math.abs(z - cull[2]) > cull[5] + room);
  }

  isArriving(craft) {
    const { time } = this.shooter.world;
    if (!this.freeUntil.has(craft)) this.freeUntil.set(craft, time + ARRIVES);
    return time < this.freeUntil.get(craft);
  }

  // Of things without a hull of their own only the box round them is known, and that is wider than they are.
  isInside(obstacle, { x, y, z }) {
    return !obstacle.coll && this.trace(obstacle, x, y, z, x, y, z + 0.01) === -2;
  }

  // The craft comes to lie just off the surface and turns along it, slower the more squarely it met it.
  crash(craft, obstacle, from, to, met, way) {
    const { normal, into } = surfaceAt((a, b) => this.trace(obstacle, a.x, a.y, a.z, b.x, b.y, b.z), from, to, met),
      { speed } = craft,
      top = Math.max(1, craft.maxSpeed),
      inward = Math.min(0, dot(way, normal)),
      off = unit({ x: way.x - normal.x * (inward - 0.25), y: way.y - normal.y * (inward - 0.25), z: way.z - normal.z * (inward - 0.25) });
    craft.x = from.x + (to.x - from.x) * met - way.x * NOSE + normal.x * CLEAR;
    craft.y = from.y + (to.y - from.y) * met - way.y * NOSE + normal.y * CLEAR;
    craft.z = from.z + (to.z - from.z) * met - way.z * NOSE + normal.z * CLEAR;
    craft.heading = Math.atan2(off.y, off.x);
    craft.pitch = Math.asin(clamp(off.z, -1, 1));
    craft.speed = into < 0.35 ? speed * (1 - into * 0.15) : Math.min(speed, top * (0.45 - into * 0.25));
    craft.syncObj?.();
    this.harm(craft, crashShare(this.shooter.control, speed * into, (speed * into) / top));
  }

  // Takes this share of all it has, unless it crashed just before.
  harm(craft, share, isSure = false) {
    const { shooter, safeUntil } = this,
      { world } = shooter;
    if (!share || (!isSure && world.time < (safeUntil.get(craft) || 0))) return;
    safeUntil.set(craft, world.time + SAFE);
    this.count++;
    const by = this.causeOf(craft);
    if (by) shooter.lastBy.set(craft, by);
    else shooter.lastBy.delete(craft);
    world.damage(craft, (craft.maxHealth + (craft.maxShield || 0)) * share, { damageType: 'Damage_Default', attacker: by?.player || null, x: craft.x, y: craft.y, z: craft.z });
  }

  // Whoever has just hit the craft, or else is after it, made it crash. By a rule also the one it was close behind.
  causeOf(craft) {
    const { shooter } = this,
      { now, hitAt, hitBy, behind, target } = craft.fstate?.mind || {};
    if (hitBy && !hitBy.dead && now - hitAt < HIT_WITHIN) return hitBy;
    if (behind && !behind.dead) return behind;
    if (shooter.control.Crash_Credits_Chased && canFight(craft, target) && distance(craft, target) < CHASED_WITHIN) return target;
    const { me } = shooter;
    return me && !me.dead && shooter.kind === 'fighter' && shooter.target === craft && me.player.team !== craft.player.team && Math.hypot(me.x - craft.x, me.y - craft.y, me.z - craft.z) < CHASED_WITHIN ? me : null;
  }
}
