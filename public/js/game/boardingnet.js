import * as THREE from '../../vendor/three/build/three.module.js';
import { CapitalDeck } from './capitaldeck.js';
import { controlRulesOf } from './controlrules.js';
import { NO_SCREENS } from './controlscreens.js';
import {
  accessPoint,
  advanceGuard,
  boardingRecord,
  canSee,
  disabled,
  floorPlan,
  makeGuard,
  moveInside,
  damageConsole,
  consoleRows,
  launchDetonator,
  advanceDetonator,
  blast,
  shelterFighter,
  shotContact
} from './boarding.js';
import { ownLine } from '../ownlabels.js';

const distance = (first, second) => Math.hypot(first.x - second.x, first.y - second.y);
const vector = values =>
  Array.isArray(values) && values.length === 3 && values.every(Number.isFinite) ? new THREE.Vector3(...values) : null;
const host = 'host';

// One encounter per carrier, independent of which page is currently looking inside.
// Only the host advances combat and applies changes to the space battle.
export class BoardingNet {
  constructor(net, crew, controls) {
    this.net = net;
    this.crew = crew;
    this.controls = controls;
    this.members = new Map();
    this.parked = new Map();
    this.rooms = new WeakMap();
    this.serial = 0;
  }

  get rules() {
    return controlRulesOf(this.net.world);
  }

  start(foot) {
    const deck = foot.H;
    this.foot = foot;
    this.serial++;
    this.next = 0;
    foot.boarding.network = this;
    const ship = this.net.role === 'host' ? deck.ship.id : this.net.hostId(deck.ship);
    this.send('join', { ship, index: deck.index, direction: deck.direction });
  }

  send(command, extra = {}) {
    const foot = this.foot;
    if (!foot) return;
    const message = {
      k: 'ss-interior',
      serial: this.serial,
      command,
      x: foot.x,
      y: foot.y,
      face: foot.face,
      animation: foot.moving ? 1 : foot.aiming ? 2 : 0,
      ...extra
    };
    if (this.net.role === 'host') this.receive(host, message);
    else this.net.session.send(0, message);
  }

  stop() {
    if (!this.foot) return;
    this.send('leave');
    this.crew.dispose();
    this.foot = null;
  }

  update(seconds) {
    if (!this.foot) return;
    if ((this.next -= seconds) <= 0) {
      this.next = 1 / 15;
      this.send('move');
    }
    this.crew.step(seconds);
  }

  reply(peer, message) {
    if (peer === host) this.apply(message);
    else this.net.session.send(peer, { k: 'ss-interior', ...message });
  }

  remove(peer) {
    const member = this.members.get(peer);
    if (!member) return;
    member.restoreTargeting();
    member.room.people.delete(member);
    this.members.delete(peer);
    if (peer !== host && member.fighter.obj) member.fighter.obj.scale.setScalar(member.scale);
  }

  join(peer, message) {
    if (!this.rules.allows('Ship_Hangar')) return false;
    const pilot = this.net.game.spaceShooter;
    const local = peer === host;
    const fighter = (local ? pilot : this.net.remote.get(peer))?.me;
    const ship = this.net.find(message.ship);
    if (!fighter?.isFighter || fighter.dead || !ship || ship.dead || ship.hyper || ship.limbo || !Number.isInteger(message.index))
      return false;
    const bay = pilot.bayFlight.passage(ship);
    if (!bay) return false;
    const deck = (bay.deck ||= new CapitalDeck(ship, bay));
    deck.refresh();
    const position = deck.toLocal(fighter.x, fighter.y, fighter.z, deck.point);
    // Allow for interpolation of the carrier and the last flight pose.
    const margin = deck.F + 0.35 * ((ship.maxSpeed || 0) + (fighter.maxSpeed || 0));
    if (Math.abs(position.x) > deck.D / 2 + margin || Math.abs(position.y) > deck.W / 2 + margin || Math.abs(position.z) > deck.H + margin)
      return false;
    let room = this.rooms.get(ship);
    if (!room) {
      const record = boardingRecord(ship, this.net.world);
      const plan = floorPlan(record.targets.length);
      const guards = plan.terminals.map((terminal, index) => {
        const guard = makeGuard(index, terminal, this.rules.values.Guard_Hits);
        if (record.defeated.has(index)) guard.health = 0;
        return { ...guard, team: ship.player.team };
      });
      room = { ship, record, plan, guards, people: new Set(), shots: [], charges: [], bursts: [] };
      this.rooms.set(ship, room);
    }
    const available = index =>
      deck.slots[index] &&
      (!deck.slots[index].holder || (local && deck.index === index)) &&
      ![...room.people].some(person => person.index === index);
    const index = available(message.index) ? message.index : deck.slots.findIndex((slot, index) => available(index));
    if (index < 0) return false;
    const slot = deck.slots[index];
    const height = deck.F * this.controls.tall;
    const member = {
      peer,
      room,
      deck,
      index,
      serial: message.serial,
      fighter,
      restoreTargeting: shelterFighter(fighter),
      scale: fighter.obj.scale.x,
      team: fighter.player.team,
      name: local ? String(this.net.cfg.name || 'Host') : this.net.peerName(peer),
      height,
      x: slot.x,
      y: slot.y - Math.sign(slot.y) * deck.F * 0.67,
      face: 0,
      inside: false,
      health: 100,
      budget: 1,
      cooldown: 0,
      ammunition: this.rules.values.Detonators,
      throwCooldown: 0
    };
    if (!local) {
      member.heading = new THREE.Quaternion();
      member.facing = new THREE.Quaternion();
      if (message.direction === -1) member.heading.set(0, 0, 1, 0);
      const size = fighter.model?.box?.getSize(new THREE.Vector3());
      const scale = size ? Math.min(member.scale, deck.F / Math.max(0.01, size.x, size.y, size.z)) : member.scale;
      member.rest = size ? 0.012 * deck.F - fighter.model.box.min.z * scale : slot.rest;
      fighter.obj.scale.setScalar(scale);
    }
    this.members.set(peer, member);
    room.people.add(member);
    this.reply(peer, { serial: member.serial, index, x: member.x, y: member.y, consoles: consoleRows(room.record) });
    return true;
  }

  park(peer, fighter) {
    const member = this.members.get(peer);
    if (!member || member.fighter !== fighter) return false;
    const { deck, index, rest } = member;
    deck.refresh();
    const slot = deck.slots[index];
    deck.toWorld(slot.x, slot.y, rest, fighter);
    member.facing.multiplyQuaternions(deck.group.quaternion, member.heading);
    this.net.game.spaceShooter.toEuler(fighter, member.facing);
    fighter.speed = 0;
    fighter.syncObj();
    return true;
  }

  // Flight records carry positions and angles. A parked craft also fits to
  // its pad, so restore the usual scale when it leaves the deck.
  showParked(rows) {
    const next = new Map();
    for (const [id, scale] of rows) {
      const fighter = this.net.mirror.byW.get(id);
      if (!fighter || fighter.dead || fighter === this.net.ownUnit) continue;
      next.set(fighter, this.parked.get(fighter) ?? fighter.obj.scale.x);
      fighter.obj.scale.setScalar(scale);
      fighter.obj.updateMatrix();
    }
    for (const [fighter, scale] of this.parked)
      if (!next.has(fighter) && !fighter.dead && fighter !== this.net.ownUnit) {
        fighter.obj.scale.setScalar(scale);
        fighter.obj.updateMatrix();
      }
    this.parked = next;
  }

  receive(peer, message) {
    const { command, serial, x, y, face } = message;
    if (!Number.isSafeInteger(serial)) return;
    const member = this.members.get(peer);
    if (command === 'join') {
      if (member || !this.join(peer, message)) this.reply(peer, { serial, rejected: true });
      return;
    }
    if (!member || member.serial !== serial) return;
    if (command === 'leave') return this.remove(peer);
    if (!member.health || member.fighter.dead || member.deck.gone || ![x, y, face].every(Number.isFinite)) return;
    const { room, deck, height } = member;
    const scale = member.inside ? 1 : height;
    const gap = distance(member, message) / scale;
    // A burst of delayed poses must not strand the host copy behind the player.
    // Spend only accrued travel distance, even when the reported position is farther away.
    if (Number.isFinite(gap)) {
      const fraction = gap > 0 ? Math.min(1, member.budget / gap) : 1;
      const nextX = member.x + (x - member.x) * fraction;
      const nextY = member.y + (y - member.y) * fraction;
      member.budget = Math.max(0, member.budget - gap);
      if (member.inside) {
        moveInside(room.plan, member, nextX - member.x, nextY - member.y);
      } else if (Math.abs(nextX) <= deck.D / 2 && Math.abs(nextY) <= deck.W / 2) {
        member.x = nextX;
        member.y = nextY;
      }
    }
    member.face = face;
    member.animation = message.animation | 0;
    if (command === 'enter' && !member.inside) {
      if (!this.rules.allows('Boarding')) return this.reply(peer, { serial, denied: true });
      if (distance(member, accessPoint(deck, member.index)) >= 2.45 * height) return this.reply(peer, { serial, denied: true });
      member.returnPoint = { x: member.x, y: member.y };
      Object.assign(member, { inside: true, x: 0, y: 0, budget: 1 });
      this.net.world.scripts?.modes?.boarded(room.ship, member.fighter.player);
    } else if (member.inside) {
      if (command === 'exit') {
        if (Math.hypot(member.x + 1.64, member.y) >= 1.4) return this.reply(peer, { serial, inside: true, x: member.x, y: member.y });
        Object.assign(member, member.returnPoint, { inside: false, budget: 1 });
      } else if (command === 'throw' && member.ammunition > 0 && member.throwCooldown <= 0) {
        const aim = vector(message.aim);
        if (!aim || Math.abs(aim.length() - 1) > 0.01) return;
        member.ammunition--;
        member.throwCooldown = 0.75;
        room.charges.push({ owner: member, charge: launchDetonator(member, aim) });
      } else if (command === 'fire' && member.cooldown <= 0) this.fire(member, message);
    }
  }

  damage(member, index, amount) {
    const { room } = member;
    if (!damageConsole(this.net.world, room.ship, member.fighter, index, amount)) return;
    member.hit = true;
    const target = room.record.targets[index];
    if (disabled(target)) member.result = (this.net.world.controlScreens || NO_SCREENS).words('Console_Destroyed').replace('{name}', target.name);
  }

  strike(member, victim, explosion = false) {
    const { Boarder_Damage, Detonator_Damage } = this.rules.values;
    member.hit ||= member !== victim;
    if (victim.fighter) {
      victim.health = Math.max(0, victim.health - (explosion ? Detonator_Damage : Boarder_Damage));
      if (!victim.health) victim.killer = member.fighter;
    } else {
      victim.health = explosion ? 0 : Math.max(0, victim.health - 1);
      if (!victim.health) member.room.record.defeated.add(victim.index);
    }
  }

  fire(member, message) {
    const { room } = member;
    const origin = vector(message.origin),
      aim = vector(message.aim);
    if (
      !origin ||
      !aim ||
      Math.abs(aim.length() - 1) > 0.01 ||
      distance(origin, member) > 2.1 ||
      origin.z < 0 ||
      origin.z > 2.1 ||
      !canSee(room.plan, member, origin)
    )
      return;
    member.cooldown = this.controls.every - 0.03;
    const actors = [...room.guards, ...[...room.people].filter(person => person.inside)];
    const { range, victim, terminalIndex } = shotContact(room.plan, member, origin, aim, actors);
    room.shots.push([member.peer, member.x, member.y, ...origin.addScaledVector(aim, range).toArray()]);
    if (victim) this.strike(member, victim);
    else if (terminalIndex >= 0) this.damage(member, terminalIndex, 1);
  }

  tick(seconds, relay) {
    if (!this.members.size) return;
    const active = new Set();
    for (const member of this.members.values()) {
      if (member.deck.gone || member.fighter.dead) {
        this.remove(member.peer);
        continue;
      }
      member.cooldown -= seconds;
      member.throwCooldown -= seconds;
      member.budget = Math.min(2, member.budget + seconds * this.controls.run * 1.1);
      active.add(member.room);
    }
    for (const room of active) {
      const { ship, people, guards, plan, record, shots } = room;
      if (room.charges.length)
        room.charges = room.charges.filter(({ owner, charge }) => {
          if (!people.has(owner)) return false;
          if (!advanceDetonator(plan, charge, seconds)) return true;
          room.bursts.push([charge.x, charge.y, charge.z]);
          blast(
            plan,
            charge,
            owner,
            [...guards, ...[...people].filter(person => person.inside)],
            index => this.damage(owner, index, this.rules.values.Detonator_Console_Hits),
            victim => this.strike(owner, victim, true)
          );
          return false;
        });
      const intruders = [...people].filter(person => person.inside && person.team !== ship.player.team);
      for (const guard of guards)
        if (guard.health && intruders.length)
          advanceGuard(plan, guard, intruders, seconds, this.rules.values, (source, aim) => shots.push([null, source.x, source.y, aim.x, aim.y, aim.z]));
      for (const member of people) {
        if (!member.health) {
          this.remove(member.peer);
          this.net.world.kill(member.fighter, member.killer || ship);
          continue;
        }
      }
      if (!relay) continue;
      for (const member of people) {
        const { peer, serial, inside, health, ammunition, result, hit } = member;
        const rows = [];
        for (const other of people)
          if (other !== member && other.inside === inside)
            rows.push([other.peer, other.x, other.y, other.face, other.animation, other.fighter.player.id, other.name]);
        this.reply(peer, {
          serial,
          rows,
          health,
          ammunition,
          charges: inside ? room.charges.map(({ charge }) => [charge.x, charge.y, charge.z]) : [],
          bursts: inside ? room.bursts.slice() : [],
          integrity: record.targets.map(target => target.health),
          result,
          hit,
          interior: inside,
          offline: record.targets.map(disabled),
          guards: inside ? guards.map(guard => [guard.x, guard.y, guard.angle, guard.moving, guard.warning, guard.health]) : [],
          shots: inside ? shots.filter(shot => shot[0] !== peer) : []
        });
        member.result = null;
        member.hit = false;
      }
      shots.length = room.bursts.length = 0;
    }
  }

  apply(message) {
    const foot = this.foot;
    if (!foot || message.serial !== this.serial) return;
    const party = foot.boarding;
    const pilot = this.net.game.spaceShooter;
    const deck = foot.H;
    if (message.rejected) {
      pilot.say('Landing unavailable', '#ff6a5a', 2);
      if (party.inside) party.returnToDeck(foot);
      pilot.board(deck.index);
      return;
    }
    if (message.index !== undefined) {
      if (this.net.role !== 'host') party.takeConsoles(message.consoles);
      if (message.index !== deck.index) {
        const previous = deck.slots[deck.index],
          next = deck.slots[message.index];
        Object.assign(next, { holder: true, type: previous.type, rest: previous.rest });
        previous.holder = false;
        previous.type = null;
        deck.index = pilot.lift.i = foot.near = message.index;
        foot.x = message.x;
        foot.y = message.y;
        party.placeDoor(foot);
      }
      return;
    }
    if (message.denied || message.inside) {
      if (message.denied && party.inside) party.returnToDeck(foot);
      if (message.inside && !party.inside) {
        party.enter(foot);
        foot.x = message.x;
        foot.y = message.y;
      }
      pilot.r.camera.userData.shipInterior = party.inside;
      return;
    }
    if (message.interior !== party.inside) return;
    if (party.inside && !party.frame)
      party.frame = {
        group: party.room,
        F: 1 / this.controls.tall,
        toWorld: (x, y, z) => party.room.localToWorld(party.offset.set(x, y, z))
      };
    this.crew.show(party.inside ? party.frame : deck, message.rows);
    if (message.health < party.health) party.hurt = 0.35;
    party.health = message.health;
    party.ammunition = message.ammunition;
    if (party.inside) {
      party.showCharges(message.charges);
      for (const point of message.bursts) party.explode(point, pilot);
    }
    if (message.hit) {
      party.hit = 0.16;
      pilot.tone('hit');
    }
    if (message.result) {
      party.message = ownLine(message.result);
      party.messageTime = 2;
      pilot.tone('ann');
    }
    message.offline.forEach((value, index) => {
      const target = party.record.targets[index];
      if (!target) return;
      target.health = message.integrity[index];
      target.disabled = value;
    });
    message.guards.forEach(([x, y, angle, moving, warning, health], index) => {
      const guard = party.guards[index];
      if (!guard?.health) return;
      if (!health) party.removeGuard(guard);
      else Object.assign(guard, { x, y, angle, moving, warning, health });
    });
    for (const [source, x, y, ...end] of message.shots) {
      party.flash(new THREE.Vector3(x, y, 0.72), new THREE.Vector3(...end), source === null ? 0xff5634 : 0x6adfff);
      if (source === null) pilot.sound(party.guardSound);
    }
  }
}
