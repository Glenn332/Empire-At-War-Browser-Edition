// The computer pilots of a mode with <Computer_Pilots> (pilotlevels.js). Every craft decides for itself: it breaks away
// from missiles, shakes off whoever is behind it (pilotevasion.js), helps its wingman, falls back when it is lost and
// chases targets of its own near its squadron's. Orders and long flights stay as they are in every battle. Runs where
// the battle runs, so on the host for the players who joined. All chance comes from the battle's own random numbers, so a
// recorded strategy battle (battlepilots.js) plays back alike.
import { boltSpeed } from './boltspeeds.js';
import { GroundFlight } from './groundflight.js';
import { ahead, canFight, distance, PilotSenses } from './pilotsenses.js';
import { PilotCover } from './pilotcover.js';
import { Evasion } from './pilotevasion.js';
import { PilotHeat } from './pilotheat.js';
import { PilotMissiles } from './pilotmissiles.js';
import { ShipRun } from './pilotruns.js';
import { PilotSectors } from './pilotsectors.js';
import { PilotSkills } from './pilotskills.js';
import { PilotWays } from './pilotways.js';
import { isMissileGun } from './sim.js';
import { simRandom } from './simrandom.js';

const LOOK_EVERY = 0.22;
const TAKE_WITHIN = 1150;
const KEEP_WITHIN = 1700;
const HELP_WITHIN = 2300;
const HOLD_TARGET = 2;
const HUNTS_WITHIN = 1200;
const THINKS_OF_FRIENDS = 4; // seconds that it goes by the same thought of helping them
const BEFORE_GUNS = { within: 600, ahead: 0.95 };
const FRIEND_WITHIN = 1000;
const PASS = { slash: 200, crowd: 145, turnBack: 520 };
const STALEMATE = { within: 520, time: 4.5 };
const LEAD_MOST = 1.8; // seconds
const HIT_FOR = 1; // seconds after a hit that a pilot is still just hit
const RUSH = { from: 1500, pace: 1.25 }; // a bomber still so far from the ship it was sent at flies there this much faster
const RUN_HEIGHT = 190; // how far above or below a ship a bomber flies on after its run
const CIRCLE_AHEAD = 0.6; // radians along its circle that a passive craft flies towards
// one that stays round a place: how far off an enemy may be that it goes after, or that it goes on after, as shares of its
// reach, and how near one always counts, any other or whoever attacks it or a friend
const POST = { take: 0.9, keep: 1.1, atHand: 700, attacker: 1000 };
const PATROL = 0.35; // a pair without an enemy circles its part of the battle this share of its reach from the middle
const CIRCLE = 950; // how far from a person those wait who may not attack yet
const DEG = Math.PI / 180;

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const strengthOf = craft => craft.health + (craft.shield || 0);

// What one pilot remembers between two steps.
class Pilot {
  constructor(crew, craft) {
    this.crew = crew;
    this.craft = craft;
    this.level = null;
    this.top = 0;
    this.now = 0;
    this.at = -1;
    this.lookIn = simRandom() * LOOK_EVERY;
    this.strength = strengthOf(craft);
    this.full = Math.max(1, craft.maxHealth + (craft.maxShield || 0));
    this.hitAt = -99;
    this.awayTurn = 0; // radians a second while it flies on after a pass
    this.hitBy = null;
    this.behind = null;
    this.behindFor = 0;
    this.target = null;
    this.targetAt = 0;
    this.waitsFor = null; // a person enough others are after already
    this.sighted = 0;
    this.aimAt = 0;
    this.aim = { x: 0, y: 0, z: 0 };
    this.boosting = false;
    this.seenAhead = -99;
    this.stalemate = 0;
    this.attacker = null; // of its wingman
    this.attackerAt = 0;
    this.helps = false; // it looks for friends in trouble
    this.helpsUntil = 0;
    this.call = null; // a friend leads this enemy past its guns
    this.callUntil = 0;
    this.away = 0; // seconds it still flies on after a pass
    this.awayHeading = 0;
    this.awayHeight = 0;
    this.retreat = 0;
    this.retreatTo = null;
    this.retreatAt = 0;
    this.run = null; // its attack on a ship (pilotruns.js)
    this.follower = null; // who is behind it meanwhile
    this.dodged = new WeakSet();
    this.odds = { friends: 0, enemies: 0, sheltered: false };
    this.evasion = new Evasion();
    this.cover = null; // what it thinks of the land under it (pilotcover.js)
    this.ride = null; // the way of the land it is on (pilotways.js)
    this.since = crew.world.time;
  }

  get share() {
    return this.strength / this.full;
  }

  isPerson(craft) {
    return this.crew.isPerson(craft);
  }

  take(target) {
    if (this.target === target) return;
    this.crew.senses.changeHunted(this.target, target);
    this.target = target;
    if (target) this.waitsFor = null;
    this.targetAt = this.now;
    this.sighted = 0;
    this.aimAt = 0;
  }

  // A friend ahead that could shoot at whoever follows this craft.
  friendAhead(threat) {
    const { craft, crew } = this;
    let best = null,
      least = FRIEND_WITHIN;
    crew.senses.near(craft, FRIEND_WITHIN, (other, far) => {
      if (far >= least || other === threat || other.player.team !== craft.player.team || other.squad?.isBomber) return;
      if (other.fstate?.mind?.evasion.flying || ahead(craft, other) < -0.2) return;
      best = other;
      least = far;
    });
    return best;
  }

  callFriend(friend, threat) {
    const mind = friend && !this.isPerson(friend) && this.crew.pilotOf(friend);
    if (!mind) return;
    mind.call = threat;
    mind.callUntil = this.now + 4;
  }
}

export class CombatPilots {
  // shooter: the battle fought as one of the units (spaceshooter.js)
  constructor(shooter, levels) {
    this.shooter = shooter;
    this.world = shooter.world;
    this.levels = levels;
    this.crews = shooter.crews;
    this.senses = new PilotSenses(this.world);
    this.missiles = new PilotMissiles(this);
    this.heat = new PilotHeat(this);
    this.sectors = new PilotSectors(this);
    this.skills = this.world.pilotAbilities ? new PilotSkills(this) : null;
    // isHiding: it is on its way into cover a script sent it to, or there (pilotrefuge.js)
    // low: how near the ground and what stands on it the craft may fly, 0 to stay clear of all of it
    this.order = { x: 0, y: 0, z: 0, v: 0, k: 1, fire: null, low: 0, isOnWay: false, isHiding: false };
    this.cover = null; // from the first look at a battle over land
    this.ways = null; // the same, where the land has ways
  }

  // The level the script chose for the craft of a player; those of a player without one fly as they always do.
  levelOf(craft) {
    return this.levels.get(this.choiceFor(craft)?.level ?? this.world.controlRules?.pilots.get(craft.player.id));
  }

  // What the script chose for this squadron alone (Control.Set_Pilot).
  choiceFor(craft) {
    return this.world.controlRules?.flyers?.get(craft.squad || craft);
  }

  flies(craft) {
    return !!this.levelOf(craft);
  }

  isPerson(craft) {
    return !!craft && (craft === this.shooter.me || !!craft.pilot);
  }

  pilotOf(craft) {
    return craft.fstate ? (craft.fstate.mind ||= new Pilot(this, craft)) : null;
  }

  // In a fight: shaking somebody off, or close to its target.
  isBusy(craft) {
    const mind = craft.fstate?.mind;
    return !!mind && (mind.evasion.flying || (canFight(craft, mind.target) && distance(craft, mind.target) < TAKE_WITHIN));
  }

  // Whether a craft that could fire this gun now keeps its missile (pilotmissiles.js) or lets its guns cool (pilotheat.js).
  holdsShot(craft, weapon, target) {
    return isMissileGun(weapon) ? this.missiles.holds(craft, weapon, target) : this.heat.holds(craft);
  }

  // proj: the shot that just left a craft without a person
  fired(craft, proj, target) {
    if (isMissileGun((proj.asGun ??= { proj }))) this.missiles.fired(craft, target);
    else this.heat.fired(craft);
  }

  // How far ahead of a craft another without a person aims, as a share of the way it moves until the shot is there.
  leadShare(craft, target) {
    return this.isPerson(target) && !this.isPerson(craft) ? (this.levelOf(craft)?.Person_Lead ?? 1) : 1;
  }

  // How far a shot at a craft without a person is aimed ahead of or behind where that will be, as a share of the way it
  // moves until then.
  aimError(craft, target, proj) {
    if (this.isPerson(target) || this.isPerson(craft) || isMissileGun((proj.asGun ??= { proj }))) return 0;
    const most = this.levelOf(craft)?.Craft_Aim_Error || 0;
    return most && most * 2 * (simRandom() + simRandom() - 1);
  }

  // Factor for the spread of a craft's shots at a person.
  spreadOf(craft) {
    return this.levelOf(craft)?.Shot_Spread ?? 1;
  }

  // Where a craft flies this step, how fast and at whom it fires; null to go on as its squadron does.
  steer(craft, top) {
    const level = this.levelOf(craft);
    if (craft.squad?.pilot || craft.pilot) return null;
    this.senses.refresh();
    this.sectors.update();
    const pilot = this.pilotOf(craft),
      seconds = pilot.at < 0 ? 0 : clamp(this.world.time - pilot.at, 0, 0.2);
    pilot.at = pilot.now = this.world.time;
    pilot.level = level;
    pilot.top = top;
    if (craft.fstate.fireDelay !== level.Fire_Delay) craft.fstate.fireDelay = level.Fire_Delay;
    if (craft.fstate.missileReach !== level.Missile_Reach) craft.fstate.missileReach = level.Missile_Reach;
    if ((craft.fstate.foresight || 0) !== level.Foresight) craft.fstate.foresight = level.Foresight;
    const onCourse = this.world.controlRules?.courses?.guide(this, pilot);
    if (onCourse) return this.stayOnCourse(pilot, onCourse);
    this.feel(pilot, seconds);
    this.dodge(pilot);
    pilot.lookIn -= seconds;
    if (pilot.lookIn <= 0) {
      pilot.lookIn += LOOK_EVERY;
      this.look(pilot);
      this.skills?.consider(pilot);
    }
    const chosen = this.asChosen(pilot, this.decide(pilot, seconds)),
      { refuge } = this.world.controlRules || {},
      order = refuge ? refuge.guide(this, pilot, chosen) : chosen;
    if (order && this.world.ground) this.guideOverLand(pilot, order);
    else if (craft.fstate.seesLate) craft.fstate.seesLate = 0;
    return order;
  }

  // What it keeps out of comes before its course. That is free as it is, so over land it is flown as low as it goes.
  stayOnCourse(pilot, course) {
    const { craft, level } = pilot,
      { ground, controlRules } = this.world,
      order = controlRules.refuge.guide(this, pilot, course);
    if (ground && !order.isHiding) Object.assign(order, { low: level.Ground_Room, isOnWay: !level.Foresight });
    if (craft.fstate.seesLate) craft.fstate.seesLate = 0;
    return order;
  }

  guideOverLand(pilot, order) {
    const { world } = this,
      flight = (world.groundFlight ||= new GroundFlight(world));
    (this.cover ||= new PilotCover(world, flight)).guide(pilot, order);
    if (world.ground.ways) (this.ways ||= new PilotWays(world, flight)).guide(pilot, order);
  }

  // A passive craft circles its place while nobody is behind it; any other flies as it decided, at the pace it was given.
  asChosen(pilot, order) {
    const choice = this.choiceFor(pilot.craft);
    if (!choice) return order;
    const flown = order || (choice.passive ? this.circle(pilot, choice) : this.backToPost(pilot, choice));
    if (flown) flown.v *= choice.speed;
    return flown;
  }

  // One that stays round a place and is too far from it with nobody to fight.
  backToPost(pilot, { around, stay }) {
    return stay && !around.dead && distance(pilot.craft, around) > stay ? this.circle(pilot, { around, radius: stay * PATROL }) : null;
  }

  // Whether an enemy is near enough to the place a craft stays round (Control.Set_Pilot) for it to fight. attacks: it is
  // after the craft or a friend it helps.
  isInPost(pilot, enemy, attacks = false) {
    const { craft, target } = pilot,
      { around, stay } = this.choiceFor(craft) || {};
    if (!stay || around.dead) return true;
    const isKept = target === enemy;
    if (distance(craft, around) < stay && distance(craft, enemy) < (attacks ? POST.attacker : POST.atHand) * (isKept ? POST.keep : 1))
      return true;
    return distance(enemy, around) < stay * (isKept ? POST.keep : POST.take);
  }

  // The ship a bomber was sent at. It holds its course there, whoever follows it.
  shipFor({ squad }) {
    const target = squad?.isBomber && squad.order?.kind === 'attack' ? squad.order.target : null;
    return target && !target.dead && !target.isSquad && !target.isFighter ? target : null;
  }

  rush({ craft, top }, ship) {
    const { order } = this;
    order.x = ship.x;
    order.y = ship.y;
    order.z = (craft.z || 0) + clamp((ship.z || 0) - (craft.z || 0), -400, 400);
    order.v = top * RUSH.pace;
    return order;
  }

  attackShip(pilot, ship, seconds) {
    const { craft, level, top } = pilot,
      run = (pilot.run ||= new ShipRun());
    return run.fly(
      craft,
      ship,
      {
        seconds,
        time: pilot.now,
        top,
        place: Math.max(0, this.crews.of(craft).indexOf(craft)),
        follower: canFight(craft, pilot.follower) ? pilot.follower : null,
        strafe: this.world.flight(craft).strafe,
        turnRoom: RUN_HEIGHT,
        breakTime: level.Run_Break,
        swing: level.Run_Swing,
        isOverLand: !!this.world.ground
      },
      this.order
    );
  }

  circle({ craft, top, level }, { around, radius }) {
    const { order } = this,
      angle = Math.atan2(craft.y - around.y, craft.x - around.x) + CIRCLE_AHEAD * (craft.id & 1 ? 1 : -1);
    craft.fstate.mode = 'break';
    order.x = around.x + Math.cos(angle) * radius;
    order.y = around.y + Math.sin(angle) * radius;
    order.z = (around.z || 0) + 60 * Math.sin(this.world.time * 0.4 + craft.id);
    order.v = top;
    order.k = level.Turn;
    order.fire = null;
    return order;
  }

  decide(pilot, seconds) {
    const { craft, evasion } = pilot,
      { order } = this;
    order.k = 1;
    order.fire = null;
    order.isHiding = false;
    evasion.pause -= seconds;
    if (evasion.flying) evasion.review(pilot, seconds);
    if (evasion.flying) {
      evasion.fly(pilot, seconds, order);
      return this.breakOff(pilot, evasion.threat);
    }
    if (pilot.away > 0) return this.flyOn(pilot, seconds);
    if (pilot.retreat > 0) return this.fallBack(pilot, seconds);
    if (pilot.target && !canFight(craft, pilot.target)) pilot.take(null);
    if (pilot.target) return this.chase(pilot, pilot.target, seconds);
    if (canFight(craft, pilot.waitsFor)) return this.wait(pilot, pilot.waitsFor);
    const ship = this.shipFor(craft);
    if (ship && pilot.level.Run_Break) return this.attackShip(pilot, ship, seconds);
    if (ship && distance(craft, ship) > RUSH.from) return this.rush(pilot, ship);
    const sector = this.sectors.of(craft);
    return sector ? this.circle(pilot, { around: sector.place, radius: sector.reach * PATROL }) : null;
  }

  // Holds its fire. The height stays within what the battle is fought in.
  breakOff(pilot, enemy) {
    pilot.craft.fstate.mode = 'break';
    return this.bounded(pilot, enemy);
  }

  bounded(pilot, enemy) {
    const { order } = this,
      { level, craft } = pilot,
      { ground } = this.world,
      // (over land its height above that is seen to by groundflight.js)
      most = ground ? ground.ceiling : this.shooter.flightLimits.z * 0.6,
      least = ground ? ground.lowest : -most;
    order.z = clamp(order.z, Math.min(least, craft.z || 0), Math.max(most, craft.z || 0));
    if (enemy && this.isPerson(enemy)) {
      const isHit = level.Person_Hit_Speed !== null && pilot.now - pilot.hitAt < HIT_FOR;
      order.v *= isHit ? level.Person_Hit_Speed : level.Person_Speed;
      if (level.Person_Craft_Speed && enemy.maxSpeed > 0) order.v = Math.min(order.v, enemy.maxSpeed * level.Person_Craft_Speed);
      order.k *= level.Person_Turn;
      this.keepGap(pilot, enemy);
    }
    return order;
  }

  // Chased by a person it stays about as far ahead as its level says, so the person can catch up.
  keepGap({ craft, level, top, behind }, enemy) {
    if (!level.Chase_Gap || behind !== enemy) return;
    const far = distance(craft, enemy),
      pace = enemy.speed * clamp(1 + (level.Chase_Gap - far) / 900, 0.6, 1.1);
    this.order.v = clamp(pace, top * 0.55, Math.max(top * 0.55, this.order.v));
  }

  // Notices hits, and who they came from.
  feel(pilot) {
    const { craft } = pilot,
      strength = strengthOf(craft);
    if (strength < pilot.strength - 0.01) {
      const by = this.shooter.lastBy.get(craft);
      pilot.hitAt = pilot.now;
      pilot.hitBy = by?.isFighter ? by : null;
    }
    pilot.strength = strength;
  }

  dodge(pilot) {
    const missiles = this.senses.missilesAt(pilot.craft),
      { level, evasion, craft } = pilot;
    if (!missiles || (evasion.flying && evasion.plan === 'missile')) return;
    for (const missile of missiles) {
      if (pilot.dodged.has(missile) || distance(craft, missile) > level.Missile_Sight) continue;
      pilot.dodged.add(missile);
      if (simRandom() < level.Missile_Dodge) return evasion.dodge(craft, missile);
    }
  }

  // Looks round: who is behind it, whether it has to fall back, and whom it fights.
  look(pilot) {
    const { craft, evasion, level } = pilot,
      squadron = craft.squad,
      strikes = squadron?.mode === 'combat' && squadron.target && !squadron.target.dead && !squadron.target.isSquad && !squadron.target.isFighter,
      onRun = !!this.shipFor(craft) || (!!squadron?.isBomber && !!strikes);
    const behind = onRun ? null : this.senses.tail(craft) || (pilot.now - pilot.hitAt < 1.2 && canFight(craft, pilot.hitBy) && ahead(craft, pilot.hitBy) < 0.2 ? pilot.hitBy : null);
    pilot.follower = onRun && level.Run_Swing ? this.senses.tail(craft) : null;
    pilot.behindFor = behind && behind === pilot.behind ? pilot.behindFor + LOOK_EVERY : 0;
    pilot.behind = behind;
    if (behind && !evasion.flying && evasion.pause <= 0 && pilot.behindFor >= level.Reaction) {
      pilot.away = 0;
      evasion.start(pilot, behind);
      return;
    }
    if (evasion.flying) return;
    if (this.choiceFor(craft)?.passive) return this.leaveFight(pilot);
    if (!onRun && pilot.share < 0.5 && pilot.now >= pilot.retreatAt) this.considerRetreat(pilot);
    // the wingmen of a person fight whom their orders say
    if (onRun || pilot.retreat > 0 || squadron?.wingLead?.pilot) this.leaveFight(pilot);
    else this.choose(pilot, squadron, !!strikes);
  }

  leaveFight(pilot) {
    pilot.take(null);
    pilot.waitsFor = null;
  }

  choose(pilot, squadron, strikes) {
    const { craft, level } = pilot;
    if (pilot.call) {
      if (pilot.now >= pilot.callUntil || !canFight(craft, pilot.call) || !this.isInPost(pilot, pilot.call, true)) pilot.call = null;
      else if (!this.finishes(pilot, pilot.call)) return pilot.take(pilot.call);
    }
    const attacker = squadron?.isBomber ? null : this.wingmansAttacker(pilot);
    if (attacker && this.isInPost(pilot, attacker, true) && !this.finishes(pilot, attacker)) return pilot.take(attacker);
    const { target } = pilot,
      kept =
        canFight(craft, target) &&
        distance(craft, target) < KEEP_WITHIN &&
        this.isInPost(pilot, target, target === pilot.behind || target === pilot.hitBy);
    if (kept && pilot.now - pilot.targetAt < HOLD_TARGET) return;
    const sector = this.sectors.of(craft);
    if (sector) return this.keepTo(pilot, squadron, sector);
    // those sent for a ship or on their way fight only what they are already in a fight with
    if (strikes || squadron?.isBomber || squadron?.mode === 'move') return kept ? undefined : this.leaveFight(pilot);
    const best = this.bestTarget(pilot, squadron) || (kept ? null : this.unansweredNear(pilot));
    if (best) return pilot.take(best);
    if (kept && !this.crowded(pilot, target, level)) return;
    pilot.take(null);
    pilot.waitsFor = this.personToWaitFor(pilot, squadron);
  }

  // Whether it stays with its own target for now although a friend needs help against another: one it has just taken, or
  // has before its guns.
  finishes({ craft, level, target, targetAt, now }, other) {
    const held = now - targetAt;
    if (held >= level.Finish_Target || target === other || !canFight(craft, target)) return false;
    return held < HOLD_TARGET || (distance(craft, target) < BEFORE_GUNS.within && ahead(craft, target) > BEFORE_GUNS.ahead);
  }

  // Whoever is near, or else the enemy its pair is after in its part of the battle.
  keepTo(pilot, squadron, { foe }) {
    const near = this.bestTarget(pilot, squadron),
      open = canFight(pilot.craft, foe) && !this.crowded(pilot, foe, pilot.level) ? foe : null;
    pilot.take(near || open);
    if (!pilot.target) pilot.waitsFor = null;
  }

  // The person the squadron was sent after, while others are.
  personToWaitFor({ craft }, squadron) {
    const sent = squadron?.target?.isSquad ? squadron.target.fighters : null,
      person = sent?.find(other => this.isPerson(other));
    return canFight(craft, person) && distance(craft, person) < KEEP_WITHIN * 1.5 ? person : null;
  }

  // Craft fly in pairs: the other of the pair, if someone is behind it or has just hit it.
  wingmansAttacker(pilot) {
    const { craft, level } = pilot,
      mind = this.crews.partnerOf(craft)?.fstate?.mind;
    const by = mind && !mind.craft.dead ? (pilot.now - mind.hitAt < 2.5 && canFight(craft, mind.hitBy) ? mind.hitBy : canFight(craft, mind.behind) ? mind.behind : null) : null;
    if (!by || distance(craft, by) > HELP_WITHIN) return (pilot.attacker = null);
    if (pilot.attacker !== by) {
      pilot.attacker = by;
      pilot.attackerAt = pilot.now;
    }
    return pilot.now - pilot.attackerAt >= level.Help_Reaction ? by : null;
  }

  // Whether it goes by who hunts its friends now.
  helpsFriends(pilot) {
    if (!pilot.level.Help_Any_Friend) return false;
    if (pilot.now >= pilot.helpsUntil) {
      pilot.helps = simRandom() < pilot.level.Help_Any_Friend;
      pilot.helpsUntil = pilot.now + THINKS_OF_FRIENDS;
    }
    return pilot.helps;
  }

  // Whether an enemy is after a friend near it, or has just hit one, and nobody else is after that enemy.
  isUnanswered(pilot, enemy) {
    const { craft, now } = pilot;
    if (this.senses.huntersOf(enemy) - (pilot.target === enemy ? 1 : 0) > 0) return false;
    if (!this.isPerson(enemy)) {
      const prey = enemy.fstate?.mind?.target;
      return !!prey && !prey.dead && prey.player.team === craft.player.team && distance(enemy, prey) < HUNTS_WITHIN;
    }
    let hunts = false;
    this.senses.near(enemy, HUNTS_WITHIN, friend => {
      const mind = friend.player.team === craft.player.team && friend.fstate?.mind;
      hunts ||= !!mind && mind.hitBy === enemy && now - mind.hitAt < HOLD_TARGET;
    });
    return hunts;
  }

  // The nearest such enemy, for a pilot with nobody to fight: from as far off as it helps its wingman.
  unansweredNear(pilot) {
    const { craft, level } = pilot;
    let best = null,
      least = HELP_WITHIN;
    if (!this.helpsFriends(pilot)) return null;
    this.senses.near(craft, HELP_WITHIN, (enemy, far) => {
      if (
        far >= least ||
        !canFight(craft, enemy) ||
        !this.isInPost(pilot, enemy, true) ||
        !this.isUnanswered(pilot, enemy) ||
        this.crowded(pilot, enemy, level)
      )
        return;
      best = enemy;
      least = far;
    });
    return best;
  }

  bestTarget(pilot, squadron) {
    const { craft, level } = pilot,
      sent = squadron?.target?.isSquad ? squadron.target : null,
      helps = this.helpsFriends(pilot);
    let best = null,
      least = Infinity;
    this.senses.near(craft, TAKE_WITHIN, (enemy, far) => {
      if (!canFight(craft, enemy)) return;
      let score = far * far;
      if (score * 0.1 >= least || !this.isInPost(pilot, enemy)) return;
      if (sent && enemy.squad === sent) score *= 0.72;
      if (ahead(enemy, craft) > 0.8) score *= 0.6;
      if (enemy.squad?.isBomber) score *= 0.5;
      const mind = enemy.fstate?.mind;
      score *= 1 - level.Hunt_Strays * 0.3 * (1 - (mind ? mind.share : enemy.health / Math.max(1, enemy.maxHealth)));
      if (mind && !this.isPerson(enemy)) score *= 1 + 0.6 * Math.max(0, this.senses.huntersOf(enemy) - (pilot.target === enemy ? 1 : 0));
      if (this.isPerson(enemy)) {
        if (this.crowded(pilot, enemy, level)) return;
        score *= 1 - 0.45 * level.Hunt_Strays;
      } else if (this.crowded(pilot, enemy, level)) return;
      if (helps && this.isUnanswered(pilot, enemy)) score *= 0.5;
      if (score < least) {
        best = enemy;
        least = score;
      }
    });
    return best;
  }

  // Whether enough others are after a craft already. Whoever goes after any but a person keeps it.
  crowded(pilot, enemy, level) {
    const any = level.Most_On_Craft || Infinity;
    if (!this.isPerson(enemy)) return pilot.target !== enemy && this.senses.huntersOf(enemy) >= any;
    this.senses.odds(enemy, pilot.odds);
    const most = Math.min(any, pilot.odds.friends > 3 ? level.Most_On_Person_With_Friends : level.Most_On_Person);
    return this.senses.huntersOf(enemy) - (pilot.target === enemy ? 1 : 0) >= most;
  }

  considerRetreat(pilot) {
    const { craft, level } = pilot,
      odds = this.senses.odds(craft, pilot.odds);
    pilot.retreatAt = pilot.now + 1;
    if (odds.enemies < 2 || odds.sheltered || odds.enemies < (odds.friends + 1) * level.Retreat_Odds) return;
    pilot.retreat = 3.5 + simRandom() * 1.5;
    pilot.retreatTo = this.senses.nearestShip(craft, 6000);
  }

  fallBack(pilot, seconds) {
    const { craft, retreatTo: ship, top } = pilot,
      from = pilot.behind || pilot.hitBy || pilot.target,
      { order } = this;
    pilot.retreat -= seconds;
    if (pilot.retreat <= 0) pilot.retreatAt = pilot.now + 6;
    const heading = ship && !ship.dead ? Math.atan2(ship.y - craft.y, ship.x - craft.x) : from ? Math.atan2(craft.y - from.y, craft.x - from.x) : craft.heading,
      sway = 0.5 * Math.sin(pilot.now * 1.7 + craft.id);
    order.x = craft.x + Math.cos(heading + sway) * 900;
    order.y = craft.y + Math.sin(heading + sway) * 900;
    order.z = (ship ? ship.z || 0 : craft.z || 0) + 120 * Math.sin(pilot.now + craft.id);
    order.v = top * 1.15;
    order.k = pilot.level.Turn;
    return this.breakOff(pilot, from);
  }

  // On past the target in a wide curve, until there is room to turn back.
  flyOn(pilot, seconds) {
    const { craft, level, top } = pilot,
      { order } = this;
    pilot.away -= seconds;
    if (pilot.awayTurn) pilot.awayHeading = wrap(pilot.awayHeading + pilot.awayTurn * seconds);
    if (!canFight(craft, pilot.target) || (level.Judgement >= 0.5 && distance(craft, pilot.target) > PASS.turnBack)) pilot.away = 0;
    order.x = craft.x + Math.cos(pilot.awayHeading) * 600;
    order.y = craft.y + Math.sin(pilot.awayHeading) * 600;
    order.z = pilot.awayHeight;
    order.v = top * 0.96;
    order.k = level.Turn * 0.7;
    return this.breakOff(pilot, pilot.target);
  }

  passBy(pilot, target) {
    const { craft, level } = pilot,
      side = simRandom() < 0.5 ? -1 : 1;
    pilot.away = (1.8 + simRandom() * 0.7) * level.Break_Away * (this.isPerson(target) ? level.Person_Break_Away : 1);
    pilot.awayHeading = wrap(craft.heading + side * (0.32 + simRandom() * 0.35));
    pilot.awayTurn = side * level.Break_Curve;
    pilot.awayHeight = (craft.z || 0) + (simRandom() < 0.5 ? -1 : 1) * 220;
    pilot.stalemate = 0;
    pilot.seenAhead = -99;
    return this.flyOn(pilot, 0);
  }

  // After its target: to where that will be when the shots arrive, matching its speed close behind it.
  chase(pilot, target, seconds) {
    const { craft, level, top, now } = pilot,
      { order } = this;
    this.lead(pilot, target, seconds);
    const far = distance(craft, target),
      front = ahead(craft, pilot.aim);
    if (front > 0.3) pilot.seenAhead = now;
    const passed = now - pilot.seenAhead < 1.5 && far < PASS.slash && front < 0.15;
    if (passed || far < PASS.crowd) return this.passBy(pilot, target);
    const sighted = front > Math.cos(level.Sights * DEG);
    pilot.sighted = sighted ? pilot.sighted + seconds : 0;
    pilot.stalemate = far < STALEMATE.within && !sighted ? pilot.stalemate + seconds : Math.max(0, pilot.stalemate - seconds * 0.6);
    if (pilot.stalemate > STALEMATE.time) return this.passBy(pilot, target);
    Object.assign(order, pilot.aim);
    if (far > 320) this.comeRound(pilot, target, far);
    order.v = this.chaseSpeed(pilot, target, far);
    order.k = level.Turn;
    const fires = sighted && pilot.sighted >= level.Telegraph;
    craft.fstate.mode = fires ? 'attack' : 'break';
    order.fire = target;
    return this.bounded(pilot, target);
  }

  lead(pilot, target, seconds) {
    const { craft, level, aim } = pilot,
      pitch = target.pitch || 0,
      flat = target.speed * Math.cos(pitch),
      vx = Math.cos(target.heading) * flat,
      vy = Math.sin(target.heading) * flat,
      vz = Math.sin(pitch) * target.speed;
    pilot.aimAt -= seconds;
    if (pilot.aimAt <= 0) {
      pilot.aimAt = level.Aim_Delay;
      const time = Math.min(LEAD_MOST, distance(craft, target) / Math.max(200, this.shotSpeed(craft)));
      aim.x = target.x + vx * time;
      aim.y = target.y + vy * time;
      aim.z = (target.z || 0) + vz * time;
    } else {
      aim.x += vx * seconds;
      aim.y += vy * seconds;
      aim.z += vz * seconds;
    }
  }

  shotSpeed(craft) {
    const proj = craft.weapon?.proj;
    return (proj && boltSpeed(this.world.controlRules?.values, craft, proj)) || 600;
  }

  // From above or below, and the second of a pair from the side.
  comeRound(pilot, target, far) {
    const { order } = this,
      { craft, level } = pilot,
      crew = this.crews.of(craft),
      place = crew.indexOf(craft),
      heading = Math.atan2(order.y - craft.y, order.x - craft.x),
      side = place & 2 ? 1 : -1,
      together = place & 1 && crew[place - 1].fstate?.mind?.target === target && (craft.id * 37) % 100 < level.Teamwork * 100,
      flank = side * (together ? Math.min(far * 0.5, 420) : 25 + 45 * level.Judgement),
      rise = clamp((far - 280) / 340, 0, 1);
    order.x -= Math.sin(heading) * flank;
    order.y += Math.cos(heading) * flank;
    order.z += (craft.id & 1 ? 1 : -1) * 150 * rise * rise * (3 - 2 * rise);
  }

  chaseSpeed(pilot, target, far) {
    const { top, level, craft } = pilot,
      least = top * 0.55,
      boost = this.isPerson(target) ? (level.Person_Boost ?? level.Boost) : level.Boost,
      behind = Math.max(240, (this.world.flight(craft).follow || 90) * 2.5);
    if (far < behind * 0.85) return clamp(target.speed * 0.84, least, top);
    if (far < behind * 1.45) return clamp(target.speed * (0.94 + ((far - behind * 0.85) / (behind * 0.6)) * 0.26), least, top);
    if (far > 900 && (craft.id * 13 + Math.floor(pilot.now / 6) * 29) % 100 < boost * 100) return top * 1.2;
    return top;
  }

  // Circles a person others are already after.
  wait(pilot, target) {
    const { craft, top, now } = pilot,
      { order } = this,
      angle = (craft.id % 12) * 0.52 + now * 0.25 * (craft.id & 1 ? 1 : -1);
    order.x = target.x + Math.cos(angle) * CIRCLE;
    order.y = target.y + Math.sin(angle) * CIRCLE;
    order.z = (target.z || 0) + ((craft.id % 5) - 2) * 90;
    order.v = top * 0.85;
    return this.breakOff(pilot, target);
  }
}
