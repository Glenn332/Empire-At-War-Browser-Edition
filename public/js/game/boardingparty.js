import * as THREE from 'three';
import { db } from '../gamedata.js';
import { fireSound } from './weaponswap.js';
import { Walker, crewOf } from './hangar.js';
import { boardingRecord, disabled, floorPlan, moveInside, trace, canSee, sabotage } from './boarding.js';
import { accessDoor, buildRoom, disposeRoom, marker } from './boardingroom.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const exit = { x: -1.64, y: 0 };
const forward = new THREE.Vector3(1, 0, 0);
function crewSound(crew) {
  const type = crew?.type;
  return type && fireSound(type, db.type(type.list('Projectile_Types')[0]));
}

export class BoardingParty {
  constructor(foot, player) {
    const deck = foot.H;
    const ship = deck.ship;
    this.deck = deck;
    this.hostile = ship.player.team !== player.team;
    this.record = boardingRecord(ship);
    this.plan = floorPlan(this.record.targets.length);
    this.health = 100;
    this.hit = this.hurt = this.messageTime = 0;
    this.guards = [];
    this.flashes = [];
    this.offset = new THREE.Vector3();
    this.position = new THREE.Vector3();
    this.direction = new THREE.Vector3();
    const slot = deck.slots[deck.index];
    const side = Math.sign(slot.y);
    const door = (this.door = accessDoor());
    // The gap between two pad markings is clear even on short ships.
    const neighbor = deck.slots
      .filter(other => other.y === slot.y && other !== slot)
      .sort((first, second) => Math.abs(first.x - slot.x) - Math.abs(second.x - slot.x))[0];
    door.position.set(neighbor ? (slot.x + neighbor.x) / 2 : 0, side * deck.span * 0.86, 0);
    door.rotation.z = (-side * Math.PI) / 2;
    door.scale.setScalar(foot.P);
    deck.group.add(door);
    this.inside = false;
  }

  nearDoor(foot) {
    return distance(foot, this.door.position) < 2.45 * foot.P;
  }

  build(foot) {
    // A sealed compartment outside the battle volume avoids intersections
    // with arbitrary hull meshes. It inherits the deck's full rigid motion.
    const room = (this.room = new THREE.Group());
    room.position.z = 14000;
    room.scale.setScalar(foot.P);
    this.deck.group.add(room);
    room.add(buildRoom(this.plan));
    const door = accessDoor();
    door.position.set(-1.75, 0, 0);
    room.add(door);
    for (const terminal of this.plan.terminals) {
      terminal.strip = marker(room, 0xff9534, 0.07, 1.37, 0.095);
      terminal.strip.position.set(terminal.x, terminal.y, 2);
      terminal.strip.rotation.z = terminal.yaw;
      terminal.strip.translateX(0.23);
    }
    if (!this.hostile) return;
    const player = this.deck.ship.player;
    const crew = crewOf(player.factionName);
    this.guardSound = crewSound(crew);
    for (const [index, terminal] of this.plan.terminals.entries()) {
      if (this.record.defeated.has(index)) continue;
      const walker = new Walker(room, crew, 1, player.color);
      const fallback = new THREE.Group();
      room.add(fallback);
      marker(fallback, 0x909ca6, 0.38, 0.46, 0.45).position.z = 0.66;
      marker(fallback, 0xff472b, 0.06, 0.26, 0.08).position.set(0.2, 0, 0.72);
      marker(fallback, 0x394857, 0.25, 0.27, 0.32).position.z = 0.39;
      const guard = {
        index,
        walker,
        fallback,
        health: 3,
        cooldown: 1.6,
        warning: 0,
        x: index ? terminal.x : 10,
        y: index ? Math.sign(terminal.y) * 5 : 0,
        patrol: 1
      };
      guard.banner = marker(room, 0xff6249, 0.54, 0.055, 0.065);
      this.guards.push(guard);
    }
  }

  enter(foot) {
    if (!this.room) this.build(foot);
    this.inside = this.room.visible = true;
    this.room.updateWorldMatrix(true, true);
    this.messageTime = 0;
    this.returnPoint = { x: foot.x, y: foot.y, yaw: foot.yaw + Math.PI };
    this.deck.group.remove(foot.walker.holder);
    this.room.add(foot.walker.holder);
    foot.walker.holder.scale.setScalar(1 / foot.P);
    Object.assign(foot, { x: 0, y: 0, yaw: 0, face: 0, pitch: 0.065, near: -1 });
    foot.walker.set(0, 0, 0, 0);
  }

  returnToDeck(foot) {
    this.inside = this.room.visible = false;
    for (const guard of this.guards) {
      guard.cooldown = 1.15;
      guard.warning = 0;
    }
    this.action = null;
    this.deck.group.add(foot.walker.holder);
    foot.walker.holder.scale.setScalar(1);
    Object.assign(foot, this.returnPoint, { pitch: 0.08, near: -1 });
    foot.walker.set(foot.x, foot.y, 0, foot.yaw);
  }

  nearby(foot) {
    return this.plan.terminals.findIndex(terminal => distance(foot, terminal) < 1.65);
  }

  prompt(foot) {
    if (!this.inside) return this.nearDoor(foot) ? 'Enter ship' : '';
    if (distance(foot, exit) < 1.4) return 'Return to hangar';
    const target = this.record.targets[this.nearby(foot)];
    if (this.hostile && target && !disabled(target) && !this.action) return 'Sabotage ' + target.name;
    return '';
  }

  interact(foot) {
    if (!this.inside) {
      if (!this.nearDoor(foot)) return false;
      this.enter(foot);
    } else if (distance(foot, exit) < 1.4) this.returnToDeck(foot);
    else if (this.prompt(foot)) this.action = { index: this.nearby(foot), elapsed: 0 };
    return true;
  }

  camera(foot, camera) {
    const eye = this.position.set(foot.x, foot.y, 0.91);
    const facing = this.direction.set(
      Math.cos(foot.yaw) * Math.cos(foot.pitch),
      Math.sin(foot.yaw) * Math.cos(foot.pitch),
      -Math.sin(foot.pitch)
    );
    const offset = this.offset
      .set(Math.sin(foot.yaw) * 0.34, -Math.cos(foot.yaw) * 0.34, 0.11)
      .addScaledVector(facing, -(1.95 - foot.aimK * 0.94));
    let boom = trace(this.plan, eye, offset.x, offset.y, 1, 0.33);
    if (offset.z > 0) boom = Math.min(boom, 1.1 / offset.z);
    if (offset.z < 0) boom = Math.min(boom, -0.65 / offset.z);
    camera.position.copy(eye).addScaledVector(offset, boom).applyMatrix4(this.room.matrixWorld);
    camera.up.copy(this.deck.up);
    camera.lookAt(eye.addScaledVector(facing, 10).applyMatrix4(this.room.matrixWorld));
    const near = 0.07 * foot.P;
    if (camera.near !== near || camera.fov !== 70) {
      camera.near = near;
      camera.fov = 70;
      camera.updateProjectionMatrix();
    }
  }

  flash(from, to, color) {
    const beam = marker(this.room, color, from.distanceTo(to), 0.025, 0.025);
    beam.position.lerpVectors(from, to, 0.5);
    beam.quaternion.setFromUnitVectors(forward, to.clone().sub(from).normalize());
    this.flashes.push({ beam, life: 0.09 });
  }

  fire(foot, pilot) {
    const camera = pilot.r.camera;
    pilot.sound(crewSound(crewOf(pilot.game.human.factionName)));
    this.camera(foot, camera);
    const origin = this.room.worldToLocal(this.position.copy(camera.position));
    const aim = camera.getWorldDirection(this.direction).applyQuaternion(this.deck.inverse);
    let range = trace(this.plan, origin, aim.x, aim.y, 30);
    let victim = null;
    for (const guard of this.guards) {
      if (!guard.health || !canSee(this.plan, foot, guard)) continue;
      const along = ((guard.x - origin.x) * aim.x + (guard.y - origin.y) * aim.y) / (aim.x ** 2 + aim.y ** 2);
      if (along < 0 || along >= range) continue;
      const height = origin.z + aim.z * along;
      if (height < 0 || height > 1.12 || Math.hypot(origin.x + aim.x * along - guard.x, origin.y + aim.y * along - guard.y) > 0.34)
        continue;
      range = along;
      victim = guard;
    }
    const muzzle = this.room.worldToLocal(foot.walker.muzzleWorld(new THREE.Vector3()));
    this.flash(muzzle, origin.addScaledVector(aim, range), 0x6adfff);
    if (!victim) return false;
    this.hit = 0.16;
    if (--victim.health === 0) {
      this.record.defeated.add(victim.index);
      victim.walker.dispose();
      victim.fallback.visible = victim.banner.visible = false;
    }
    return true;
  }

  defend(guard, foot, seconds, pilot) {
    const visible = distance(guard, foot) < 14 && canSee(this.plan, guard, foot);
    const destination = visible
      ? foot
      : guard.index
        ? { x: guard.x, y: Math.sign(this.plan.terminals[guard.index].y) * (guard.patrol > 0 ? 7 : 1.4) }
        : { x: guard.patrol > 0 ? 15 : 7, y: 0 };
    const angle = Math.atan2(destination.y - guard.y, destination.x - guard.x);
    const gap = distance(guard, destination);
    const moving = gap > (visible ? 5 : 0.18);
    if (moving) {
      const speed = seconds * (visible ? 1.25 : 0.8);
      moveInside(this.plan, guard, speed * Math.cos(angle), speed * Math.sin(angle));
    } else if (!visible) guard.patrol *= -1;
    guard.walker.set(guard.x, guard.y, 0, angle);
    guard.walker.play(moving ? 'MOVE' : 'ATTACKIDLE');
    guard.walker.step(seconds);
    guard.fallback.visible = !guard.walker.holder.visible;
    guard.fallback.position.set(guard.x, guard.y, 0);
    guard.fallback.rotation.z = angle;
    guard.banner.position.set(guard.x, guard.y, 1.17);
    guard.banner.rotation.z = foot.yaw + Math.PI / 2;
    guard.banner.scale.x = guard.health * 0.18;
    if (!visible) {
      guard.cooldown = 1.15;
      guard.warning = 0;
    } else if (guard.warning > 0) {
      guard.warning -= seconds;
      if (guard.warning <= 0) {
        this.flash(new THREE.Vector3(guard.x, guard.y, 0.72), guard.aim, 0xff5634);
        pilot.sound(this.guardSound);
        if (distance(guard.aim, foot) < 0.48) {
          this.health = Math.max(0, this.health - 12);
          this.hurt = 0.35;
        }
        guard.cooldown = 1.35;
      }
    } else if ((guard.cooldown -= seconds) <= 0) {
      guard.warning = 0.48;
      guard.aim = new THREE.Vector3(foot.x, foot.y, 0.66);
    }
    guard.banner.material.color.setHex(guard.warning > 0 ? 0xffe777 : 0xff6249);
  }

  step(foot, pilot, seconds) {
    this.messageTime = Math.max(0, this.messageTime - seconds);
    this.hit = Math.max(0, this.hit - seconds);
    this.hurt = Math.max(0, this.hurt - seconds);
    this.flashes = this.flashes.filter(flash => {
      if ((flash.life -= seconds) > 0) return true;
      disposeRoom(flash.beam);
      return false;
    });
    for (const [index, terminal] of this.plan.terminals.entries()) {
      terminal.strip.material.color.setHex(!this.hostile || disabled(this.record.targets[index]) ? 0x58ffc1 : 0xff9135);
    }
    for (const guard of this.guards) if (guard.health) this.defend(guard, foot, seconds, pilot);
    if (!this.health) {
      pilot.hurtBy = this.deck.ship;
      pilot.world.kill(pilot.me, this.deck.ship);
      return;
    }
    if (!this.action) return;
    const index = this.action.index;
    if (this.nearby(foot) !== index) this.action = null;
    else if ((this.action.elapsed += seconds) >= 2) {
      this.action = null;
      const target = this.record.targets[index];
      this.message = sabotage(pilot.world, this.deck.ship, pilot.me, target) ? target.name + ' disabled' : 'System unavailable';
      this.messageTime = 2;
      pilot.tone(disabled(target) ? 'ann' : 'empty');
    }
  }

  dispose(foot) {
    if (this.inside) this.returnToDeck(foot);
    for (const guard of this.guards) guard.walker.dispose();
    if (this.room) disposeRoom(this.room);
    disposeRoom(this.door);
  }
}
