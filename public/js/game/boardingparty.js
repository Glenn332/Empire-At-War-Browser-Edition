import * as THREE from 'three';
import { db } from '../gamedata.js';
import { fireSound } from './weaponswap.js';
import { Walker, crewOf } from './hangar.js';
import { scatterShot } from './infantryaim.js';
import { controlRulesOf } from './controlrules.js';
import { NO_SCREENS } from './controlscreens.js';
import {
  boardingRecord,
  disabled,
  floorPlan,
  trace,
  takeConsoles,
  damageConsole,
  launchDetonator,
  advanceDetonator,
  blast,
  makeGuard,
  advanceGuard,
  shotContact,
  accessPoint
} from './boarding.js';
import { accessDoor, buildRoom, disposeRoom, marker } from './boardingroom.js';
import { ownText } from '../ownlabels.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const exit = { x: -1.64, y: 0 };
const forward = new THREE.Vector3(1, 0, 0);
function crewSound(crew) {
  const type = crew?.type;
  return type && fireSound(type, db.type(type.list('Projectile_Types')[0]));
}

export class BoardingParty {
  constructor(foot, player, world) {
    const deck = foot.H;
    const ship = deck.ship;
    this.deck = deck;
    this.world = world;
    this.player = player;
    this.hostile = ship.player.team !== player.team;
    this.record = boardingRecord(ship, world);
    this.plan = floorPlan(this.record.targets.length);
    this.health = 100;
    this.ammunition = this.rules.values.Detonators;
    this.throwCooldown = 0;
    this.charges = [];
    this.projectiles = [];
    this.arc = [];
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

  get rules() {
    return controlRulesOf(this.world);
  }

  label(name, values) {
    return (this.world?.controlScreens || NO_SCREENS).label(name, values);
  }

  // The host's page chose the consoles; the room is built around them on the way in.
  takeConsoles(rows) {
    if (this.room) return;
    this.record = takeConsoles(this.deck.ship, rows);
    this.plan = floorPlan(this.record.targets.length);
  }

  // The hangar's door further into the ship, when the mode lets people board.
  get open() {
    return this.rules.allows('Boarding');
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
    return this.open && distance(foot, this.door.position) < 2.45 * foot.P;
  }

  build(foot) {
    // A sealed compartment outside the battle volume avoids intersections
    // with arbitrary hull meshes. It inherits the deck's full rigid motion.
    const room = (this.room = new THREE.Group());
    room.position.z = 14000;
    room.scale.setScalar(foot.P);
    this.deck.group.add(room);
    this.lining = buildRoom(this.plan);
    room.add(this.lining);
    const door = accessDoor();
    door.position.set(-1.75, 0, 0);
    room.add(door);
    for (const terminal of this.plan.terminals) {
      terminal.initial = true;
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
      const guard = { ...makeGuard(index, terminal, this.rules.values.Guard_Hits), walker, fallback };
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
    foot.preparing = false;
    for (const dot of this.arc) dot.visible = false;
    this.inside = this.room.visible = false;
    for (const guard of this.guards) {
      guard.cooldown = 1.15;
      guard.warning = 0;
    }
    this.deck.group.add(foot.walker.holder);
    foot.walker.holder.scale.setScalar(1);
    Object.assign(foot, this.returnPoint, { pitch: 0.08, near: -1 });
    foot.walker.set(foot.x, foot.y, 0, foot.yaw);
  }

  prompt(foot) {
    if (!this.inside) return this.nearDoor(foot) ? this.label('Boarding_Enter') : '';
    if (distance(foot, exit) < 1.4) return this.label('Boarding_Leave');
    return '';
  }

  interact(foot) {
    if (!this.inside) {
      if (!this.nearDoor(foot)) return false;
      this.enter(foot);
      if (this.network) this.network.send('enter', this.returnPoint);
      else this.world?.scripts?.modes?.boarded(this.deck.ship, this.player);
    } else if (distance(foot, exit) < 1.4) {
      const position = { x: foot.x, y: foot.y };
      this.returnToDeck(foot);
      this.network?.send('exit', position);
    }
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
    let boom = foot.firstPerson ? 0 : trace(this.plan, eye, offset.x, offset.y, 1, 0.33);
    if (offset.z > 0) boom = Math.min(boom, 1.1 / offset.z);
    if (offset.z < 0) boom = Math.min(boom, -0.65 / offset.z);
    camera.position.copy(eye).addScaledVector(offset, boom).applyMatrix4(this.room.matrixWorld);
    camera.up.copy(this.deck.up);
    camera.lookAt(eye.addScaledVector(facing, 10).applyMatrix4(this.room.matrixWorld));
    const near = 0.07 * foot.P;
    const fov = (foot.settings?.fov || 70) * (1 - 0.24 * foot.aimK);
    if (camera.near !== near || camera.fov !== fov) {
      camera.near = near;
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  flash(from, to, color) {
    const beam = marker(this.room, color, from.distanceTo(to), 0.025, 0.025);
    beam.position.lerpVectors(from, to, 0.5);
    beam.quaternion.setFromUnitVectors(forward, to.clone().sub(from).normalize());
    this.flashes.push({ beam, life: 0.09 });
  }

  damage(pilot, index, amount) {
    if (index < 0 || !damageConsole(pilot.world, this.deck.ship, pilot.me, index, amount)) return false;
    this.hit = 0.16;
    const target = this.record.targets[index];
    if (disabled(target)) {
      this.message = this.label('Console_Destroyed', { name: ownText(target.name) });
      this.messageTime = 2;
      pilot.tone('ann');
    }
    return true;
  }

  throwCharge(foot, pilot) {
    if (!this.inside || !this.ammunition || this.throwCooldown > 0) return;
    const aim = this.aim(foot, pilot);
    this.throwCooldown = 0.75;
    this.ammunition--;
    if (this.network) this.network.send('throw', { aim: aim.toArray() });
    else this.charges.push(launchDetonator(foot, aim));
  }

  preview(foot, pilot, visible) {
    if (visible && this.ammunition) {
      const charge = launchDetonator(foot, this.aim(foot, pilot));
      for (let i = 0; i < 16; i++) {
        advanceDetonator(this.plan, charge, 0.084);
        const dot = (this.arc[i] ||= new THREE.Mesh(
          new THREE.SphereGeometry(0.5, 8, 6),
          new THREE.MeshBasicMaterial({ color: i === 15 ? 0xff9638 : 0x79deff, fog: false })
        ));
        if (!dot.parent) this.room.add(dot);
        dot.scale.setScalar(i === 15 ? 0.15 : Math.min(0.056, 0.008 * (i + 1)));
        dot.visible = true;
        dot.position.copy(charge);
      }
    } else for (const dot of this.arc) dot.visible = false;
  }

  showCharges(points) {
    while (this.projectiles.length > points.length) disposeRoom(this.projectiles.pop());
    points.forEach((point, index) => {
      const mesh = (this.projectiles[index] ||= new THREE.Mesh(
        new THREE.SphereGeometry(0.075, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xff842a, fog: false })
      ));
      if (!mesh.parent) this.room.add(mesh);
      mesh.position.fromArray(point);
      mesh.material.color.setHex(Math.floor(performance.now() / 90) % 2 ? 0xff691f : 0xffdb72);
    });
  }

  explode(point, pilot) {
    const center = new THREE.Vector3(...point);
    for (let i = 0; i < 14; i++) {
      const angle = (Math.PI * i) / 7;
      const end = new THREE.Vector3(Math.cos(angle), Math.sin(angle), Math.random() * 1.5 - 0.3)
        .multiplyScalar(0.45 + Math.random() * 0.65)
        .add(center);
      this.flash(center, end, i % 2 ? 0xff6820 : 0xffdf83);
    }
    pilot.sound('Small_Explosion_Land');
  }

  stepCharges(foot, pilot, seconds) {
    this.throwCooldown = Math.max(0, this.throwCooldown - seconds);
    if (this.network || !this.charges.length) return;
    this.charges = this.charges.filter(charge => {
      if (!advanceDetonator(this.plan, charge, seconds)) return true;
      this.explode([charge.x, charge.y, charge.z], pilot);
      const actors = this.hostile ? [...this.guards] : [];
      if (this.inside) actors.push(foot);
      foot.health = this.health;
      blast(
        this.plan,
        charge,
        foot,
        actors,
        index => {
          if (this.damage(pilot, index, this.rules.values.Detonator_Console_Hits)) pilot.tone('hit');
        },
        victim => {
          if (victim === foot) {
            this.health = Math.max(0, this.health - this.rules.values.Detonator_Damage);
            this.hurt = 0.35;
          } else {
            this.removeGuard(victim);
            this.hit = 0.16;
            pilot.tone('hit');
          }
        }
      );
      return false;
    });
    this.showCharges(this.charges.map(charge => [charge.x, charge.y, charge.z]));
  }

  aim(foot, { r: { camera, headset } }) {
    this.camera(foot, camera);
    const { quaternion } = headset?.aimFrom ?? camera;
    return this.direction.set(0, 0, -1).applyQuaternion(quaternion).applyQuaternion(this.deck.inverse);
  }

  fire(foot, pilot) {
    const { headset } = pilot.r;
    pilot.sound(crewSound(crewOf(pilot.game.human.factionName)));
    const aim = this.aim(foot, pilot);
    if (foot.spread) scatterShot(aim, aim, foot.spread).normalize();
    const { position } = headset?.aimFrom ?? pilot.r.camera;
    const origin = this.room.worldToLocal(this.position.copy(position));
    const { range, victim, terminalIndex } = shotContact(this.plan, foot, origin, aim, this.guards);
    if (this.network) this.network.send('fire', { origin: origin.toArray(), aim: aim.toArray() });
    const muzzle = this.room.worldToLocal(headset ? position.clone() : foot.walker.muzzleWorld(new THREE.Vector3()));
    this.flash(muzzle, origin.addScaledVector(aim, range), 0x6adfff);
    if (this.network) return false;
    if (!victim) return this.damage(pilot, terminalIndex, 1);
    this.hit = 0.16;
    if (--victim.health <= 0) this.removeGuard(victim);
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
    guard.banner.scale.x = (0.54 * guard.health) / guard.strength;
    guard.banner.material.color.setHex(!this.hostile ? 0x58ffc1 : guard.warning > 0 ? 0xffe777 : 0xff6249);
  }

  step(foot, pilot, seconds) {
    this.stepCharges(foot, pilot, seconds);
    this.preview(foot, pilot, foot.preparing);
    this.messageTime = Math.max(0, this.messageTime - seconds);
    this.hit = Math.max(0, this.hit - seconds);
    this.hurt = Math.max(0, this.hurt - seconds);
    this.flashes = this.flashes.filter(flash => {
      if ((flash.life -= seconds) > 0) return true;
      disposeRoom(flash.beam);
      return false;
    });
    for (const [index, terminal] of this.plan.terminals.entries()) {
      const target = this.record.targets[index];
      const offline = disabled(target) || target.health === 0;
      terminal.strip.material.color.setHex(this.hostile ? 0xff9135 : 0x58ffc1);
      terminal.strip.scale.y = offline ? 0 : (1.37 * target.health) / target.strength;
      if (offline !== !!terminal.dark) {
        const colors = this.lining.geometry.attributes.color;
        if (offline) {
          terminal.dark = colors.array.slice(terminal.start, terminal.end);
          for (let i = terminal.start; i < terminal.end; i++) colors.array[i] *= 0.16;
          if (!terminal.initial) this.explode([terminal.x, terminal.y, 1], pilot);
        } else {
          colors.array.set(terminal.dark, terminal.start);
          terminal.dark = null;
        }
        colors.needsUpdate = true;
      }
      terminal.initial = false;
    }
    for (const guard of this.guards)
      if (guard.health) {
        if (!this.network) {
          foot.health = this.health;
          advanceGuard(this.plan, guard, [foot], seconds, this.rules.values, (source, aim) => {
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
  }

  dispose(foot) {
    if (this.inside) this.returnToDeck(foot);
    for (const guard of this.guards) guard.walker.dispose();
    if (this.room) disposeRoom(this.room);
    disposeRoom(this.door);
  }
}
