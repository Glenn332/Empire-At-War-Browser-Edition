// How computer pilots shake off whoever is behind them (combatpilots.js): the ways to fly out of it, which of them suits
// the two craft, and when one that does not work is given up for another.
import { ahead, canFight, distance } from './pilotsenses.js';
import { simRandom } from './simrandom.js';

const PLANS = ['jink', 'turn', 'brake', 'spiral', 'drag', 'run', 'slow'];
const FLOWN = { jink: 'flyJink', missile: 'flyFromMissile', turn: 'flyRound', brake: 'flyBrake', spiral: 'flySpiral', drag: 'flyPastFriend', run: 'flyAway', slow: 'flySlowTurns' };
const BRAKING = 0.75; // a pilot that brakes less than this lets no pursuer fly past
const LOOK = 2.1; // seconds of flight between a craft and the point it steers for
const LEAST_LOOK = 460;
const RUN = { faster: 1.1, clear: 1300, pause: 12 };
const FAILING_CONE = 0.92;

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const bearing = (from, to) => Math.atan2(to.y - from.y, to.x - from.x);
const side = () => (simRandom() < 0.5 ? -1 : 1);

export class Evasion {
  constructor() {
    this.plan = '';
    this.threat = null;
    this.left = 0; // seconds
    this.pause = 0;
    this.since = 0;
    this.failing = 0;
    this.clear = 0;
    this.gap = 0;
    this.tried = new Set();
    this.turn = 1;
    this.climb = 1;
    this.phase = 0;
    this.phaseLeft = 0;
    this.heading = 0;
    this.height = 0;
    this.friend = null;
    this.mayRunAt = 0;
  }

  get flying() {
    return this.left > 0;
  }

  // Breaks across the path of a missile.
  dodge(craft, missile) {
    this.begin('missile', craft, null, 1.7);
    this.pause = Math.min(this.pause, 2.5);
    this.heading = wrap(bearing(missile, craft) + this.turn * 1.4);
  }

  begin(plan, craft, threat, seconds) {
    this.plan = plan;
    this.threat = threat;
    this.left = seconds;
    this.since = this.failing = this.clear = this.phase = 0;
    this.gap = threat ? distance(craft, threat) : 0;
    this.turn = side();
    this.climb = side();
    this.heading = wrap(craft.heading + this.turn * 1.15);
    this.height = (craft.z || 0) + this.climb * 160;
  }

  // Starts on whoever is behind the craft; null when it was hit by something it cannot turn on.
  start(pilot, threat) {
    const { craft, level } = pilot;
    if (threat !== this.threat) this.tried.clear();
    const friend = threat && simRandom() < level.Drag ? pilot.friendAhead(threat) : null,
      plan = threat ? this.choose(pilot, threat, friend) : 'jink';
    this.tried.add(plan);
    this.begin(plan, craft, threat, { turn: 3.4, brake: 2.4, spiral: 3, drag: 3.2, run: 2.9, slow: level.Chase_Time * (0.75 + 0.5 * simRandom()) }[plan] || 2 + simRandom());
    this.pause = level.Evade_Pause;
    this.phaseLeft = plan === 'brake' ? 0.9 + simRandom() * 0.4 : level.Jink_Time;
    if (plan === 'brake') this.heading = wrap(craft.heading + this.turn * 1.45);
    if (plan === 'slow') this.phaseLeft = 0;
    if (plan === 'run') this.mayRunAt = pilot.now + RUN.pause;
    if (plan === 'drag') {
      this.friend = friend;
      pilot.callFriend(friend, threat);
    }
  }

  // How well each way suits this craft against that one. Without judgement the choice is mostly chance.
  choose(pilot, threat, friend) {
    const { craft, level } = pilot,
      speed = craft.maxSpeed / Math.max(1, threat.maxSpeed),
      agility = craft.turnRate / Math.max(0.01, threat.turnRate),
      person = pilot.isPerson(threat),
      close = distance(craft, threat),
      { Judgement: judgement } = level;
    const worth = {
      jink: 1,
      turn: 0.65 + judgement * (clamp((agility - 1) * 1.2, -0.15, 0.4) + (pilot.share < 0.45 ? -0.3 : 0.1)) - (close < 200 ? 0.2 : 0),
      brake: level.Brake < BRAKING && close < 340 && (judgement < 0.5 || threat.speed > craft.speed * 1.12) ? 0.9 + judgement * (speed < 0.95 || agility < 0.95 ? 0.6 : 0.2) : 0,
      spiral: level.Jink_Time > 0 ? 0.75 + judgement * (agility < 0.8 ? 0.4 : 0.1) : 0,
      drag: friend ? 0.95 + judgement * (speed < 1 ? 0.5 : 0.15) : 0,
      run: !person && speed > RUN.faster && pilot.now >= this.mayRunAt && simRandom() < clamp((speed - RUN.faster) * 0.9, 0, 0.35) ? 1.8 : 0,
      slow: person && level.Chase_Turn > 0 ? 1.3 : 0
    };
    let best = 'jink',
      most = 0;
    if (PLANS.every(plan => !worth[plan] || this.tried.has(plan))) this.tried.clear();
    for (const plan of PLANS) {
      if (!worth[plan] || this.tried.has(plan)) continue;
      const value = worth[plan] + simRandom() * (0.25 + 0.3 * judgement);
      if (value > most) {
        most = value;
        best = plan;
      }
    }
    return best;
  }

  // Sees whether it works: done once the pursuer is in front or gone, another way when it goes on failing.
  review(pilot, seconds) {
    const { threat } = this,
      { craft, level } = pilot;
    this.left -= seconds;
    this.since += seconds;
    if (!threat || this.plan === 'missile') return;
    if (!canFight(craft, threat)) return this.stop();
    const inFront = ahead(craft, threat),
      behind = inFront < 0 && ahead(threat, craft) > FAILING_CONE && distance(craft, threat) < 1000,
      hit = pilot.now - pilot.hitAt < 0.7 && pilot.hitBy === threat,
      failing = hit || (behind && this.plan !== 'slow' && !(this.plan === 'run' && distance(craft, threat) > this.gap + 30 * this.since));
    this.failing = failing ? this.failing + seconds * (hit ? 1.6 : 1) : Math.max(0, this.failing - seconds / 2);
    this.clear = behind || hit ? 0 : this.clear + seconds;
    const shaken = this.since > 0.6 && ((level.Judgement >= 0.5 && this.plan !== 'run' && inFront > 0.5) || this.clear > (this.plan === 'slow' ? 2.5 : 1.1));
    if (shaken) {
      this.stop();
      this.pause = Math.min(this.pause, 0.6);
      pilot.take(threat);
    } else if (this.failing >= level.Adapt_Time) this.start(pilot, threat);
    else if (this.left <= 0) {
      if (behind) this.pause = Math.min(this.pause, level.Adapt_Time / 2);
      pilot.take(threat);
    }
  }

  stop() {
    this.left = 0;
    this.tried.clear();
  }

  // Where the craft flies for it now.
  fly(pilot, seconds, order) {
    const { craft, level, top } = pilot;
    order.k = clamp(level.Turn * 1.1, 0.3, 1.5);
    order.v = top;
    this.phaseLeft -= seconds;
    this[FLOWN[this.plan]](pilot, order);
    const reach = Math.max(LEAST_LOOK, craft.speed * LOOK),
      winds = this.plan === 'jink' || this.plan === 'missile' ? level.Corkscrew : 0,
      round = pilot.now * 3.4 + craft.id * 1.3,
      aside = winds && Math.sin(round) * winds;
    order.x = craft.x + Math.cos(this.heading) * reach - Math.sin(this.heading) * aside;
    order.y = craft.y + Math.sin(this.heading) * reach + Math.cos(this.heading) * aside;
    order.z = this.height + (winds && Math.cos(round) * winds * 0.7);
  }

  // Another turn, mostly the other way, at no moment a pursuer can count on.
  swing({ craft, level }) {
    if (simRandom() < 0.75) this.turn = -this.turn;
    this.climb = -this.climb;
    this.phase++;
    this.phaseLeft = level.Jink_Time * (0.4 + simRandom() * 0.65);
    this.heading = wrap(craft.heading + this.turn * (1 + simRandom() * 0.5));
    this.height = (craft.z || 0) + this.climb * (190 + simRandom() * 90);
  }

  flyJink(pilot, order) {
    const { level, top } = pilot;
    if (level.Jink_Time > 0 && this.phaseLeft <= 0) this.swing(pilot);
    order.v = top * (level.Jink_Time > 0 && this.phase % 2 === 0 ? Math.min(0.92, level.Brake + 0.12) : level.Surge);
  }

  flyFromMissile(pilot, order) {
    order.v = pilot.top * 1.25;
    order.k = pilot.level.Missile_Dodge_Turn;
  }

  // Round to face the pursuer, out of the plane it flies in.
  flyRound({ craft }) {
    const round = wrap(bearing(craft, this.threat) - craft.heading);
    if (this.since < 0.1 && Math.abs(round) < 2.9) this.turn = round < 0 ? -1 : 1;
    this.heading = wrap(craft.heading + (Math.abs(round) > 2.3 || round * this.turn < -0.4 ? this.turn * 1.6 : round));
    this.height = (this.threat.z || 0) + this.climb * 110;
  }

  // Slows hard so a pursuer flies past, then goes after it.
  flyBrake(pilot, order) {
    const { craft, level, top } = pilot,
      passed = ahead(craft, this.threat) > 0.25;
    order.v = top * level.Brake;
    if (!passed && this.phaseLeft > 0) return;
    if (!passed) this.failing = Math.max(this.failing, level.Adapt_Time);
    this.plan = 'jink';
    this.phase = 1;
    this.phaseLeft = level.Jink_Time;
    this.heading = passed ? bearing(craft, this.threat) : wrap(craft.heading - this.turn * 1.3);
  }

  flySpiral({ craft, top, now }, order) {
    this.heading = wrap(craft.heading + this.turn * 1.5);
    this.height = (craft.z || 0) + this.climb * 320;
    order.v = top * (0.84 + 0.12 * Math.sin(now * 2.3 + craft.id));
  }

  // Past the nose of a friend, with the pursuer behind.
  flyPastFriend({ craft, level, top }, order) {
    const { friend } = this;
    order.v = top * level.Surge;
    if (!friend || friend.dead) return void (this.plan = 'jink');
    const c = Math.cos(friend.heading),
      s = Math.sin(friend.heading),
      goal = { x: friend.x + c * 180 - s * 140 * this.turn, y: friend.y + s * 180 + c * 140 * this.turn };
    this.heading = bearing(craft, goal);
    this.height = friend.z || 0;
    if (Math.hypot(goal.x - craft.x, goal.y - craft.y) > 160) return;
    this.plan = 'jink';
    this.phaseLeft = level.Jink_Time;
    this.turn = -this.turn;
    this.heading = wrap(craft.heading + this.turn * 1.2);
  }

  flyAway({ craft, level, top }, order) {
    order.v = top * 1.1;
    if (distance(craft, this.threat) > RUN.clear) this.left = 0;
    if (this.phaseLeft > 0) return;
    this.phaseLeft = ((0.6 + simRandom()) * level.Run_Turn_Time) / 1.1;
    this.turn = -this.turn;
    this.heading = wrap(bearing(this.threat, craft) + this.turn * (0.45 + 0.6 * simRandom()) * level.Run_Weave);
    this.height = (craft.z || 0) + side() * (90 + 260 * simRandom()) * level.Run_Weave;
  }

  // Long shallow turns a person can follow.
  flySlowTurns({ craft, level }, order) {
    if (this.phaseLeft <= 0) {
      this.phaseLeft = 3 + 2.5 * simRandom();
      this.turn = -Math.sign(this.turn) * (0.35 + 0.65 * simRandom());
      this.climb = 2 * simRandom() - 1;
    }
    this.heading = wrap(craft.heading + this.turn * 0.5);
    this.height = (craft.z || 0) + this.climb * 150;
    order.k = clamp((Math.abs(this.turn) * level.Chase_Turn * this.threat.turnRate) / Math.max(0.1, craft.turnRate), 0.1, 1);
  }
}
