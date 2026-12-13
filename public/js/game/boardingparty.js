import * as THREE from 'three';
import { db } from '../gamedata.js';
import { fireSound } from './weaponswap.js';
import { Walker, crewOf } from './hangar.js';
import { boardingRecord, disabled, floorPlan, trace, sabotage, makeGuard, advanceGuard, shotContact, accessPoint } from './boarding.js';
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
    const door = (this.door = accessDoor());
    this.placeDoor(foot);
    deck.group.add(door);
    this.inside = false;
  }

  placeDoor(foot) {
    const door = this.door;
    const point = accessPoint(this.deck, this.deck.index);
    const side = Math.sign(point.y);
    door.position.set(point.x, point.y, 0);
    door.rotation.z = (-side * Math.PI) / 2;
    door.scale.setScalar(foot.P);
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
    if (!this.hostile && !this.network) return;
    const player = this.deck.ship.player;
    const crew = crewOf(player.factionName);
    this.guardSound = crewSound(crew);
    for (const [index, terminal] of this.plan.terminals.entries()) {
      if (!this.network && this.record.defeated.has(index)) continue;
      const walker = new Walker(room, crew, 1, player.color);
      const fallback = new THREE.Group();
      room.add(fallback);
      marker(fallback, 0x909ca6, 0.38, 0.46, 0.45).position.z = 0.66;
      marker(fallback, 0xff472b, 0.06, 0.26, 0.08).position.set(0.2, 0, 0.72);
      marker(fallback, 0x394857, 0.25, 0.27, 0.32).position.z = 0.39;
      const guard = { ...makeGuard(index, terminal), walker, fallback };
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
      this.network?.send('enter', this.returnPoint);
    } else if (distance(foot, exit) < 1.4) {
      const position = { x: foot.x, y: foot.y };
      this.returnToDeck(foot);
      this.network?.send('exit', position);
    } else if (this.network && this.prompt(foot)) this.network.send('use');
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
    const { range, victim } = shotContact(this.plan, foot, origin, aim, this.guards);
    if (this.network) this.network.send('fire', { origin: origin.toArray(), aim: aim.toArray() });
    const muzzle = this.room.worldToLocal(foot.walker.muzzleWorld(new THREE.Vector3()));
    this.flash(muzzle, origin.addScaledVector(aim, range), 0x6adfff);
    if (this.network || !victim) return false;
    this.hit = 0.16;
    if (--victim.health === 0) this.removeGuard(victim);
    return true;
  }

  removeGuard(victim) {
    victim.health = 0;
    this.record.defeated.add(victim.index);
    victim.walker.dispose();
    victim.fallback.visible = victim.banner.visible = false;
  }

  drawGuard(guard, foot, seconds) {
    const { angle = 0, moving } = guard;
    guard.walker.set(guard.x, guard.y, 0, angle);
    guard.walker.play(moving ? 'MOVE' : 'ATTACKIDLE');
    guard.walker.step(seconds);
    guard.fallback.visible = !guard.walker.holder.visible;
    guard.fallback.position.set(guard.x, guard.y, 0);
    guard.fallback.rotation.z = angle;
    guard.banner.position.set(guard.x, guard.y, 1.17);
    guard.banner.rotation.z = foot.yaw + Math.PI / 2;
    guard.banner.scale.x = guard.health * 0.18;
    guard.banner.material.color.setHex(!this.hostile ? 0x58ffc1 : guard.warning > 0 ? 0xffe777 : 0xff6249);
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
    for (const guard of this.guards)
      if (guard.health) {
        if (!this.network) {
          foot.health = this.health;
          advanceGuard(this.plan, guard, [foot], seconds, (source, aim) => {
            this.flash(new THREE.Vector3(source.x, source.y, 0.72), new THREE.Vector3(aim.x, aim.y, aim.z), 0xff5634);
            pilot.sound(this.guardSound);
          });
          if (foot.health < this.health) this.hurt = 0.35;
          this.health = foot.health;
        }
        this.drawGuard(guard, foot, seconds);
      }
    if (this.network) return;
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
