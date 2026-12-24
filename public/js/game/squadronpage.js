// Flying an own squadron in a battle this page runs by itself, such as the Sandbox: the battle asks the pilot (squadronshooter.js)
// for every step of the craft, so nothing has to be sent. It has the methods of the link to a battle that runs elsewhere
// (squadronlink.js), and the hits and losses of the craft count as they do there.
import { SquadronPilots } from './squadronpilots.js';

const SEAT = 'page';

// The battle itself, with a few fields of the pilot's own. Its methods always work on the battle.
export function pageWorld(world, own) {
  const bound = new Map();
  const methodOf = (name, method) => {
    const known = bound.get(name);
    if (known?.method === method) return known.call;
    const call = method.bind(world);
    bound.set(name, { method, call });
    return call;
  };
  return new Proxy(world, {
    get(target, name) {
      if (name in own) return own[name];
      const value = target[name];
      return typeof value === 'function' ? methodOf(name, value) : value;
    },
    set(target, name, value) {
      (name in own ? own : target)[name] = value;
      return true;
    }
  });
}

// The one pilot there can be sits at this page.
class PagePilots extends SquadronPilots {
  constructor(world, rule, hear) {
    super(world, rule);
    this.hear = hear;
  }

  seatPage(shooter) {
    this.hook();
    this.remote.set(SEAT, { peer: SEAT, me: shooter.me, target: null });
  }

  free(seat) {
    this.remote.delete(seat);
  }

  pilotOf(unit) {
    const pilot = this.remote.get(SEAT);
    return pilot && unit === pilot.me ? pilot : null;
  }

  tell(seat, message) {
    this.hear(message);
  }
}

export class SquadronPageLink {
  constructor(game, shooter) {
    this.world = game.world;
    this.shooter = shooter;
    this.pilots = new PagePilots(game.world, shooter.rule, message => this.told(message));
    this.isOwning = false;
  }

  // The pilot sits in the craft.
  took() {
    this.isOwning = true;
    this.pilots.seatPage(this.shooter);
  }

  release() {
    this.isOwning = false;
    this.pilots.free(SEAT);
  }

  // A craft that went without being shot down is lost as well.
  step() {
    const { me } = this.shooter;
    if (this.isOwning && me?.dead) this.lose();
  }

  lose() {
    const { shooter } = this;
    this.release();
    if (shooter.me && shooter.state === 'fly') shooter.died(shooter.me);
  }

  find(id) {
    return id ? this.pilots.find(id) : null;
  }

  told(message) {
    const { shooter } = this;
    if (!this.isOwning) return;
    if (message.k === 'ss-hit') {
      const target = this.find(message.t);
      if (target) shooter.landed(target, message.l, message.s, { from: shooter.me, isLaunched: message.m });
    } else if (message.k === 'ss-hurt') {
      const from = this.find(message.f);
      if (from) shooter.hurtBy = from;
      shooter.hurt(message.l, message.s, { ...message, from });
    } else if (message.k === 'ss-kill') shooter.destroyed(String(message.name || ''));
    else if (message.k === 'ss-died') {
      const killer = this.find(message.by);
      if (killer) shooter.hurtBy = killer;
      this.lose();
    }
  }

  take() {}

  unshowOwn() {}

  flush() {}

  afterMirror() {}

  hear() {}
}
