import * as THREE from 'three';
import { CAT, categoryOf } from './projflight.js';
import { CELL } from './terrain.js';

// Clip against each triangle in the cells crossed by the shot. A touch at either endpoint
// alone is not a terrain impact. Both falling and horizontal shots use the same diagonal.
function groundFraction(terrain, start, end) {
  const { size, heights } = terrain;
  const x = start.x / CELL, y = start.y / CELL;
  const dx = (end.x - start.x) / CELL, dy = (end.y - start.y) / CELL, dz = end.z - start.z;
  let column = Math.floor(x), row = Math.floor(y);
  const stepX = Math.sign(dx), stepY = Math.sign(dy);
  let edgeX = dx ? (column + (dx > 0 ? 1 : 0) - x) / dx : Infinity;
  let edgeY = dy ? (row + (dy > 0 ? 1 : 0) - y) / dy : Infinity;
  let entry = 0;
  while (entry < 1 && row >= 0 && row < size - 1 && column >= 0 && column < size - 1) {
    const index = row * size + column;
    const base = heights[index], opposite = heights[index + size + 1];
    const exit = Math.min(edgeX, edgeY, 1);
    let closest = Infinity;
    for (let i = 0; i < 2; i++) {
      const alongX = i === 0 ? heights[index + 1] - base : opposite - heights[index + size];
      const alongY = opposite - base - alongX;
      const slope = dz - alongX * dx - alongY * dy;
      if (Math.abs(slope * CELL * CELL) < 0.0001) continue;
      const fraction = (base + alongX * (x - column) + alongY * (y - row) - start.z) / slope;
      if (fraction <= 0 || fraction >= 1 || fraction < entry || fraction > exit) continue;
      const diagonal = x + dx * fraction - column - (y + dy * fraction - row);
      if (i === 0 ? diagonal >= 0 : diagonal <= 0) closest = Math.min(closest, fraction);
    }
    if (closest < Infinity) return closest;
    entry = exit;
    if (edgeX === exit) {
      column += stepX;
      edgeX += Math.abs(1 / dx);
    }
    if (edgeY === exit) {
      row += stepY;
      edgeY += Math.abs(1 / dy);
    }
  }
  return Infinity;
}

const contact = new THREE.Vector3();
const up = new THREE.Vector3(0, 0, 1);

export class ScriptProjectile {
  constructor(type, position, side, player, framesPerSecond) {
    this.scripted = true;
    this.type = type;
    this.w = { proj: type };
    this.cat = categoryOf(type);
    this.from = { side };
    this.player = player;
    this.x = position.x;
    this.y = position.y;
    this.z = this.bz = position.z;
    this.heading = 0;
    this.struck = null;
    this.ground = false;
    this.framesPerSecond = framesPerSecond;
    this.speed = Math.max(0, type.num('Max_Speed', 0.25)) * framesPerSecond;
    this.age = this.pendingTime = this.fall = 0;
    this.total = this.flown = this.left = 0;
    this.vx = this.speed;
    this.vy = this.vz = this.arc = 0;
    this.done = false;
    this.hidden = this.scriptHidden = false;
    // Without a weapon supplying a destination, rockets and sabers have no path to follow.
    this.stationary = [CAT.STATIC_BOMB, CAT.ROCKET, CAT.MPTL_ROCKET, CAT.LIGHT_SABER].includes(this.cat);
    if (this.stationary) this.vx = 0;
    this.attachment = null;
    this.sticky = this.cat === CAT.GRENADE && type.bool('Projectile_Grenade_Sticks_On_Collision');
    if (this.cat === CAT.GRENADE) {
      // Our own guess: use the supplied position when there is no weapon to set the launch point.
      this.origin = { x: this.x, y: this.y, z: this.z };
      this.gravity = type.num('Projectile_Grenade_Gravity', 1.05) * type.num('Projectile_Grenade_Gravity_Lob_Mod', 5.02);
    }
  }

  get dead() {
    return this.done;
  }

  get side() {
    return this.from.side;
  }

  advance(time) {
    const rate = this.framesPerSecond;
    // An unassigned missile flies straight. Its scan starts at zero distance, so no candidate is closer.
    this.vx = Math.cos(this.heading) * this.speed;
    this.vy = Math.sin(this.heading) * this.speed;
    if (this.cat === CAT.GRENADE) {
      const frames = Math.round(time * rate);
      this.x = this.origin.x + this.vx * frames / rate;
      this.y = this.origin.y + this.vy * frames / rate;
      const height = this.origin.z - this.gravity * frames * frames / 2;
      this.vz = (height - this.z) * rate;
      this.z = height;
    } else {
      this.x += this.vx / rate;
      this.y += this.vy / rate;
      if (this.cat === CAT.BOMB || this.cat === CAT.CLUSTER_BOMB) {
        this.vz = -this.fall * rate;
        this.z -= this.fall;
        this.fall += this.type.num('Projectile_Bomb_Fall_Accel_Rate', 0);
      }
    }
    this.bz = this.z;
  }

  finishStep(world, start, hit, fraction, bone) {
    const ground = groundFraction(world.terrain, start, this);
    const impact = hit || ground < Infinity;
    if (impact) {
      const distance = Math.min(ground, fraction);
      this.x = start.x + (this.x - start.x) * distance;
      this.y = start.y + (this.y - start.y) * distance;
      this.z = this.bz = start.z + (this.z - start.z) * distance;
      this.struck = hit && fraction <= ground ? hit : null;
      this.ground = !this.struck;
    }
    if (impact && this.sticky) {
      this.stationary = true;
      this.vx = this.vy = this.vz = 0;
      if (this.struck) this.attach(this.struck, bone);
      return true;
    }
    // A generic shot has no weapon range or launch frame. Expiry uses time since battle start.
    if (!impact && world.time <= this.type.num('Projectile_Max_Lifetime', -1)) return true;
    world.scriptDetonation(this.type, this.side, impact ? start : this, this);
    this.done = true;
    return false;
  }

  attach(unit, boneIndex) {
    const bone = unit.inst?.bones?.[boneIndex];
    const offset = new THREE.Vector3(this.x, this.y, this.z);
    if (bone) bone.worldToLocal(offset);
    else offset.sub(unit).applyAxisAngle(up, -unit.heading);
    this.attachment = { unit, bone, offset };
  }

  follow() {
    const { unit, bone, offset } = this.attachment;
    if (unit.dead) {
      this.attachment = null;
      return;
    }
    contact.copy(offset);
    if (bone) bone.localToWorld(contact);
    else contact.applyAxisAngle(up, unit.heading).add(unit);
    this.x = contact.x;
    this.y = contact.y;
    this.z = this.bz = contact.z;
  }
}
