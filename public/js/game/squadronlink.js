// Carries what a commander does in a craft of their squadron to where the battle runs, the battle thread or the host of a
// multiplayer game, and what happens to the craft back. The craft is flown on this page and the battle follows. It uses the messages of
// a joined player of the Battlefront (spacenet.js), a few of them in one order (squadronpilots.js reads them).
import { SpaceNet } from './spacenet.js';

const TICK = 1 / 30;
const MOST_STEPS = 4;
export const MOST_MESSAGES = 32;
// seconds the battle has to answer the first message
const ANSWER = 8;
// a pose goes with every so many steps of the craft, and with everything it does
const POSE_EVERY = 2;

const poseOf = craft => [craft.x, craft.y, craft.z || 0, craft.heading, craft.pitch || 0, craft.roll || 0];

export class SquadronLink {
  constructor(game, shooter) {
    this.battleGame = game;
    this.world = game.world;
    this.mirror = game.mirror;
    this.mirror.netOwn ||= new Set();
    this.game = { spaceShooter: shooter };
    this.shooter = shooter;
    // (one player can have several pages)
    this.who = 1 + Math.floor(Math.random() * 1e9);
    this.queue = [];
    this.session = { send: (host, message) => this.queue.push(message) };
    this.own = null;
    this.ownEnt = this.ownUnit = null;
    this.ownSteps = this.shownOwn = null;
    this.lastOwnId = 0;
    this.looks = new Map();
    this.bolts = [];
    this.boltN = 0;
    this.owed = 0;
    this.steps = 0;
    // how long the craft was flown, in milliseconds of the battle
    this.flown = 0;
    this.aimAt = 0;
    this.askedAt = 0;
    this.attachFlight(shooter);
    // (what ends a craft on this page, such as leaving the battle area, is for the battle to do)
    shooter.world.kill = craft => {
      if (craft === shooter.me && this.own !== null) this.queue.push({ k: 'ss-do', a: 'end' });
    };
  }

  get seat() {
    return `${this.battleGame.human.id}:${this.who}`;
  }

  take(squad) {
    this.claim(squad);
    this.askedAt = performance.now();
    this.aimAt = 0;
    this.owed = 0;
    this.lastOwnId = 0;
    this.ownSteps = null;
  }

  // (the battle answers whether the pilot sits in it)
  took() {}

  // Before the page takes the battle's next step.
  step(real) {
    const { shooter, battleGame } = this;
    this.unshowOwn();
    if (shooter.me?.dead && shooter.me === this.ownUnit) this.lose();
    if (shooter.me && this.own !== null) {
      if (!battleGame.paused && !battleGame.tacticalMovies?.pausesMode) this.fly(real * (battleGame.speed || 1));
      if (this.askedAt && performance.now() - this.askedAt > ANSWER * 1000) shooter.refused();
    }
    this.flush();
    if (shooter.me && this.own !== null) this.showOwn(this.owed / TICK);
  }

  fly(elapsed) {
    const { shooter } = this,
      { me } = shooter;
    this.owed = Math.min(this.owed + elapsed, MOST_STEPS * TICK);
    let isDue = this.queue.length > 0;
    while (this.owed >= TICK && shooter.me === me) {
      this.owed -= TICK;
      this.flown += TICK * 1000;
      const prev = poseOf(me);
      shooter.fighterStep(me, TICK);
      this.ownSteps = { u: me, prev, cur: poseOf(me) };
      if (shooter.sq) shooter.squadStep(shooter.sq);
      if (++this.steps % POSE_EVERY === 0) isDue = true;
    }
    if (shooter.me === me && (isDue || this.queue.length)) this.sendPose(me);
  }

  sendPose(craft) {
    const { target } = this.shooter,
      aimAt = (target && !target.dead && this.hostId(target)) || 0;
    if (aimAt !== this.aimAt) {
      this.aimAt = aimAt;
      this.queue.unshift({ k: 'ss-aim', t: aimAt });
    }
    // (first, so the shots start where the craft is)
    this.queue.unshift({
      k: 'ss-pose',
      id: this.hostId(craft),
      t: Math.round(this.flown),
      p: [...poseOf(craft), craft.speed || 0],
      a: this.shooter.selfAimed?.held(),
      c: this.shooter.cruising || undefined
    });
  }

  flush() {
    while (this.queue.length) this.battleGame.command({ c: 'pilot', who: this.who, say: this.queue.splice(0, MOST_MESSAGES) });
  }

  // The battle's own copies of the pilot's shots show how a shot of that kind looks.
  afterMirror(real) {
    for (const shot of this.world.projectiles)
      if (shot.from === this.lastOwnId && !shot.local && !shot.missile && shot.def && !this.looks.has(shot.def.name)) this.looks.set(shot.def.name, { speed: shot.speed, width: shot.width, length: shot.length, r: shot.r, g: shot.g, b: shot.b });
    SpaceNet.prototype.afterMirror.call(this, real);
  }

  hear({ seat, message }) {
    if (seat !== this.seat || !message) return;
    const { shooter, mirror } = this;
    if (message.k === 'ss-took') return this.answered(message);
    if (!shooter.me || this.own === null) return;
    const other = id => (id ? mirror.byW.get(id) || null : null);
    if (message.k === 'ss-hit') {
      const target = other(message.t);
      if (target) shooter.landed(target, message.l, !!message.s, { from: shooter.me, isLaunched: !!message.m });
    } else if (message.k === 'ss-hurt') {
      const from = other(message.f);
      if (from) shooter.hurtBy = from;
      shooter.hurt(message.l, !!message.s, { ...message, from });
    } else if (message.k === 'ss-kill') shooter.destroyed(String(message.name || ''));
    else if (message.k === 'ss-moved') this.correctPosition(message.id, message.by);
    else if (message.k === 'ss-gone') shooter.refused();
    else if (message.k === 'ss-died') {
      const killer = other(message.by);
      if (killer) shooter.hurtBy = killer;
      this.lose();
    }
  }

  answered({ id, ok, unit }) {
    if (this.own !== id) return;
    this.askedAt = 0;
    if (!ok || this.hostId(this.ownUnit) !== unit) this.shooter.refused();
  }
}
for (const name of ['hostId', 'claim', 'forget', 'release', 'lose', 'launch', 'bolt', 'showOwn', 'unshowOwn', 'correctPosition', 'attachFlight']) SquadronLink.prototype[name] = SpaceNet.prototype[name];
