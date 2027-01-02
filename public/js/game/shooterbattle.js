// The half of the pilot's battle in space that is no player's own: hits and what they take, who gets the points, computer
// pilots, crashes, waves from the hangars, repair ships and turrets. The page of a player (spaceshooter.js) builds on it.
// Nothing here needs a page: it goes on by the steps of the battle (battleStep), however often a page draws.
import * as THREE from '../../vendor/three/build/three.module.js';
import { db } from '../gamedata.js';
import { isIonGun } from './alternatefire.js';
import { AutoTurrets } from './autoturrets.js';
import { sheltered } from './boarding.js';
import { controlRulesOf } from './controlrules.js';
import { mayFire } from './craftorders.js';
import { PilotRecords } from './pilotrecords.js';
import { Seating } from './seating.js';
import { CraftCommander } from './craftcommander.js';
import { setHit } from './craftfit.js';
import { CraftOffers } from './craftoffers.js';
import { ComputerCrashes, crashShare } from './crashes.js';
import { Crews } from './crews.js';
import { modesWith } from './gamemodes.js';
import { CAT, categoryOf } from './projflight.js';
import { RepairShips } from './repairships.js';
import { onLastHardpoint } from './shipcourse.js';
import { defended, harmTo, sparesHull } from './shipdefense.js';
import { simRandom } from './simrandom.js';
import { SpaceDirector } from './spacefleet.js';
import { WaterWatch } from './watercontact.js';
import { ownText } from '../ownlabels.js';

const DOGFIGHT = 4;
const EVADE = { reach: 1100, cone: 0.36, every: 3.5, side: 120, ahead: 900, near: 220 };
// Smooth weaves instead of random hops: a side-to-side S with a slower up-and-down under it. Period (seconds) and
// width by pilot skill (rookie, veteran, ace); a fighter you have targeted weaves slower and narrower.
const WEAVE = { period: [7.5, 5.5, 3.6], side: [0.7, 1, 1.35], lift: 0.45, calmPeriod: 1.4, calmSide: 0.6 };
const ATK = { max: 2, time: 3.6, close: 110, extend: 3.2, gap: 1.4, ring: 950, reach: 2400 };

const _v = new THREE.Vector3(),
  _f = new THREE.Vector3(),
  _l = new THREE.Vector3(),
  _u = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0),
  Z = new THREE.Vector3(0, 0, 1);

const _lm0 = { x: 0, y: 0, z: 0 },
  _lm1 = { x: 0, y: 0, z: 0 };
function toModel(o, x, y, z, out) {
  const k = 1 / (o.scale || 1),
    a = -((o.heading || 0) + Math.PI / 2),
    c = Math.cos(a),
    s = Math.sin(a),
    P = o.pitch || 0,
    R = o.roll || 0;
  x -= o.x;
  y -= o.y;
  z -= o.z || 0;
  let X = x * c - y * s,
    Y = x * s + y * c,
    Z = z;
  if (P) {
    const cp = Math.cos(P),
      sp = Math.sin(P),
      y2 = Y * cp - Z * sp;
    Z = Y * sp + Z * cp;
    Y = y2;
  }
  if (R) {
    const cr = Math.cos(-R),
      sr = Math.sin(-R),
      x2 = X * cr + Z * sr;
    Z = -X * sr + Z * cr;
    X = x2;
  }
  out.x = X * k;
  out.y = Y * k;
  out.z = Z * k;
  return out;
}
export function lookStep(w, o, x0, y0, z0, x1, y1, z1) {
  const B = o.lookBox;
  if (!B) return o.coll ? w.meshStep(o, x0, y0, z0, x1, y1, z1, true) : -1;
  toModel(o, x0, y0, z0, _lm0);
  toModel(o, x1, y1, z1, _lm1);
  const ox = _lm0.x,
    oy = _lm0.y,
    oz = _lm0.z;
  if (ox >= B[0] && ox <= B[3] && oy >= B[1] && oy <= B[4] && oz >= B[2] && oz <= B[5]) return -2;
  const d = [_lm1.x - ox, _lm1.y - oy, _lm1.z - oz],
    p = [ox, oy, oz];
  let t0 = 0,
    t1 = 1;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-12) {
      if (p[k] < B[k] || p[k] > B[k + 3]) return -1;
      continue;
    }
    let a = (B[k] - p[k]) / d[k],
      c = (B[k + 3] - p[k]) / d[k];
    if (a > c) [a, c] = [c, a];
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    if (t0 > t1) return -1;
  }
  return t0 < 1 ? t0 : -1;
}

export const velOf = (u, out) => {
  const s = u.speed || 0,
    p = u.pitch || 0,
    h = u.heading || 0;
  out.set(Math.cos(h) * Math.cos(p) * s, Math.sin(h) * Math.cos(p) * s, u.isFighter ? Math.sin(p) * s : 0);
  return out;
};

export class ShooterBattle extends CraftCommander {
  constructor(game) {
    super();
    this.game = game;
    this.world = game.world;
    this.state = 'deploy';
    this.me = null;
    this.ent = null;
    this.kind = null;
    this.evadeOut = { x: 0, y: 0, z: 0, v: 0 };
    this.q = new THREE.Quaternion();
    this.target = null;
    this.dealing = null;
    this.lastBy = new WeakMap();
    this.crews = new Crews();
    this.records = new PilotRecords(this);
    this.seating = new Seating(this);
    this.computerCrashes = new ComputerCrashes(this, (...line) => this.freeShare(...line));
    this.score = { kills: 0, assists: 0, deaths: 0, points: 0 };
    this.offers = new CraftOffers(this);
    // the scoreboard of a mode's own (scorescreen.js)
    this.scoreScreen = null;
    this.combatPilots = null;
    this.repairShips = new RepairShips(this);
    this.autoTurrets = new AutoTurrets(this);
    this.ledger = new Map();
    this.atk = new WeakMap();
    this.jinks = new WeakMap();
    this.attackers = new Set();
    this.hook();
    this.director = this.makeDirector();
  }

  // What a craft flown in the middle of a strategy battle does without (squadronshooter.js).
  makeDirector() {
    return new SpaceDirector(this);
  }

  async loadPilots() {
    const mode = (await modesWith('computerPilots', this.game.setup))[0];
    if (!mode) return;
    const [{ loadPilotLevels }, { CombatPilots }] = await Promise.all([import('./pilotlevels.js'), import('./combatpilots.js')]),
      levels = await loadPilotLevels(mode);
    if (levels && !this.disposed) this.combatPilots = new CombatPilots(this, levels);
  }

  // How the battle plays for the people in it, what earns points and what they may take over (controlrules.js).
  get controlRules() {
    return controlRulesOf(this.world);
  }

  get control() {
    return this.controlRules.values;
  }

  // how far up and down a flown craft may go from the battle's plane (z)
  get flightLimits() {
    return { z: this.world.ground?.ceiling ?? this.control.Flight_Height };
  }

  // Gives a craft the heading, pitch and roll of a rotation.
  toEuler(u, q) {
    _f.copy(X).applyQuaternion(q);
    _u.copy(Z).applyQuaternion(q);
    const h = Math.abs(_f.z) < 0.9995 ? Math.atan2(_f.y, _f.x) : u.heading || 0;
    const p = Math.asin(THREE.MathUtils.clamp(_f.z, -1, 1));
    const ch = Math.cos(h),
      sh = Math.sin(h),
      sp = Math.sin(p),
      cp = Math.cos(p);
    const a = _u.x * -sh + _u.y * ch,
      b = _u.x * (-sp * ch) + _u.y * (-sp * sh) + _u.z * cp;
    u.heading = h;
    u.pitch = p;
    u.roll = Math.atan2(a, b);
    return u;
  }

  // One step of the battle.
  battleStep(seconds) {
    const { game } = this;
    if (game.over || game.endScreen || this.state === 'over') return;
    this.director.step(seconds);
    this.offers.step();
    this.repairShips.step();
    this.autoTurrets.step();
    this.controlRules.orders.step(this.world.time);
    this.seating.step();
    this.records.step(seconds);
    this.gatesStep(seconds);
    this.controlRules.courses.step(craft => this.game.scripts?.modes?.courseFlown(craft));
    this.waterStep();
  }

  // Tells the mode's scripts of craft that touch water or leave it.
  waterStep() {
    const { ground } = this.world,
      modes = this.game.scripts?.modes;
    if (!ground || ground.water === null || !modes?.hearsOf('On_Water_Touched', 'On_Water_Left')) return;
    (this.waterWatch ||= new WaterWatch()).step(
      this.world,
      craft => this.personIn(craft),
      (...told) => modes.onWater(...told)
    );
  }

  gatesStep(seconds) {
    const { gates } = this.world;
    if (gates) this.game.scripts?.modes?.gatesPassed(gates.step(this.world, seconds), unit => this.personIn(unit));
  }

  // The number of the person who flies a unit, 0 for the one whose page runs the battle; undefined for the computer.
  personIn(unit) {
    return unit === this.me ? 0 : unit.pilot?.isRemote ? unit.pilot.peer : undefined;
  }

  hook() {
    const w = this.world,
      dmg = w.damage,
      kill = w.kill,
      own = Object.prototype.hasOwnProperty;
    this.ownDamage = own.call(w, 'damage') ? dmg : null;
    this.ownKill = own.call(w, 'kill') ? kill : null;
    const hit = (t, amount, o) => this.records.watch(t, o, () => harm(t, amount, o));
    const harm = (t, amount, o) => {
      const from = o && o.from;
      if (
        this.scoreScreen?.tally &&
        this.control.Damage_Per_Point &&
        from?.isFighter &&
        !t.isFighter &&
        !t.dead &&
        t.player.id >= 0 &&
        from.player.team !== t.player.team
      )
        return this.wearShip(t, amount, o, strike);
      return strike(t, amount, o);
    };
    const strike = (t, amount, o) => {
      const from = o && o.from;
      if (from) this.lastBy.set(t, from);
      if (from) this.scoreScreen?.tally?.hit(t, from);
      if (from?.harm) amount *= harmTo(t, from);
      if ((t.defense || t.strike) && o && !o.script) ({ amount, options: o } = defended(w, t, amount, o, from, db));
      if (t.leastHull && !o?.script && !sparesHull(t, o)) {
        const spare = t.health - t.leastHull * t.maxHealth;
        if (spare <= 0 || onLastHardpoint(t, o?.hp)) o = { ...o, hull: false };
        else amount = Math.min(amount, spare + (t.shield || 0));
      }
      if (!(t.isFighter && from && from.isFighter && from.mods)) return dmg.call(w, t, amount, o);
      const set = from.numbers && setHit(from, amount, o);
      if (set) ({ amount, options: o } = set);
      const flip = from.mods.diminish !== false;
      if (flip) from.mods.diminish = false;
      const bare = this.leastHullHit(t, from, o),
        shielded = this.leastShieldHit(t, o),
        hull = t.health,
        shield = t.shield;
      try {
        const armor = dmg.call(w, t, amount * this.dogfightHarm(t, from, !!set || !!o.exact), o);
        const missing = bare * t.maxHealth - (hull - t.health);
        if (bare && !t.dead && hull > t.health && missing > 0)
          dmg.call(w, t, missing, { ...o, damageType: 'Damage_Default', proj: null, quiet: true });
        const unspent = shielded * t.maxShield - (shield - t.shield);
        if (shielded && t.shield > 0 && unspent > 0)
          dmg.call(w, t, unspent, { ...o, damageType: 'Damage_Default', proj: null, quiet: true, hull: false });
        return armor;
      } finally {
        if (flip) from.mods.diminish = true;
      }
    };
    w.damage = (t, amount, o) => {
      if (!o?.script && ((t.isFighter && sheltered(t)) || controlRulesOf(w).orders.isSafe(t.id, w.time))) return;
      const me = this.me,
        from = o && o.from;
      // another player's craft (multiplayer, spacenet.js) takes damage as this player's own does
      const R = t && t !== me && t.pilot && t.pilot.isRemote && t.pilot.me === t ? t.pilot : null;
      if (R && from !== t) amount *= R.kind === 'fighter' ? this.control.Fighter_Damage_Taken : this.control.Ship_Damage_Taken;
      if (!me || (t !== me && from !== me)) return hit(t, amount, o);
      const sh = t.shield || 0,
        before = (t.health || 0) + sh;
      if (from === me) this.dealing = t;
      if (t === me && from && !from.dead && from !== me) this.hurtBy = from;
      if (t === me && from !== me) amount *= this.kind === 'fighter' ? this.control.Fighter_Damage_Taken : this.control.Ship_Damage_Taken;
      let r;
      try {
        r = hit(t, amount, o);
      } finally {
        this.dealing = null;
      }
      const lost = before - (t.health || 0) - (t.shield || 0);
      if (lost > 0 && from === me && t !== me) this.landed(t, lost, sh > 0, o);
      if (lost > 0 && t === me) this.hurt(lost, sh > 0, o);
      return r;
    };
    w.evade = (u, top) => (this.combatPilots?.flies(u) ? this.combatPilots.steer(u, top) : this.evade(u, top));
    w.lookStep = (...line) => lookStep(w, ...line);
    w.isSwitchedOff = (u, weapon) => !mayFire(this.controlRules, u.id, weapon.proj);
    w.holdShot = (u, weapon, target) => !mayFire(this.controlRules, u.id, weapon.proj) || !!this.combatPilots?.holdsShot(u, weapon, target);
    w.leadShare = (u, target) => this.combatPilots?.leadShare(u, target) ?? 1;
    w.aimError = (u, target, proj) => this.combatPilots?.aimError(u, target, proj) ?? 0;
    w.overDeck = u => u === this.me && this.kind === 'ship';
    const launch = w.launch;
    this.ownLaunch = own.call(w, 'launch') ? launch : null;
    w.launch = (proj, shooter, target, ...rest) => {
      const r = launch.call(w, proj, shooter, target, ...rest);
      const me = this.me;
      if (r) this.records.fired(shooter, proj, rest.at(-1));
      if (r && this.combatPilots && shooter?.isFighter && shooter !== me && !shooter.pilot) this.combatPilots.fired(shooter, proj, target);
      if (r && shooter?.isFighter) shooter.fstate?.cruise?.fired(this.control, w.time);
      if (r && me && target === me && shooter && shooter.isFighter && shooter !== me && shooter.player.team !== me.player.team)
        return this.enemyShot(shooter, me);
      return r;
    };
    w.personOf = u => (this.records.isOn ? this.personIn(u) : undefined);
    const loops = w.loopEmitters;
    this.ownLoops = own.call(w, 'loopEmitters') ? loops : null;
    w.loopEmitters = out => {
      const r = loops.call(w, out),
        me = this.me;
      if (me && this.engine) {
        const i = r.findIndex(e => e.id === me.id);
        if (i >= 0) r.splice(i, 1);
      }
      return r;
    };
    const { destroyHardpoint } = w;
    this.ownDestroyHardpoint = own.call(w, 'destroyHardpoint') ? destroyHardpoint : null;
    w.destroyHardpoint = (unit, hardpoint, attacker) => {
      const stood = hardpoint.alive,
        result = destroyHardpoint.call(w, unit, hardpoint, attacker);
      if (stood && attacker) this.hardpointLost(unit);
      return result;
    };
    w.kill = (u, a) => {
      const was = !u.dead,
        r = kill.call(w, u, a);
      if (was && u.dead) this.died(u);
      return r;
    };
  }

  // A hit on a ship by somebody who earns points for what it takes off.
  wearShip(ship, amount, options, strike) {
    const before = ship.health + (ship.shield || 0),
      armor = strike(ship, amount, options),
      taken = before - ship.health - (ship.shield || 0);
    if (taken > 0) this.scoreScreen.tally.shipHurt(options.from, taken);
    return armor;
  }

  // Factor for what a craft does to another. isSet: its shots do what the mode says
  dogfightHarm(target, from, isSet) {
    if (target === this.me || target.pilot?.isRemote) return isSet ? 1 : this.control.Dogfight_Damage_Taken;
    const usual = isSet ? 1 : DOGFIGHT;
    return from === this.me || from.pilot ? usual : usual * this.control.Computer_Dogfight_Damage;
  }

  // What a blaster takes at least from the hull of a craft whose shields are down, as a share of it (Least_Hull_Hit).
  leastHullHit(craft, from, options) {
    const { Least_Hull_Hit: least, Least_Hull_Hit_Bomber: bomber } = this.control;
    if (!(least || bomber) || craft.shield > 0 || !options?.proj || categoryOf(options.proj) !== CAT.LASER) return 0;
    return craft.squad?.isBomber ? bomber || least : least;
  }

  // And from shields that are up, as a share of all they hold (Least_Shield_Hit). Ion guns do what they do.
  leastShieldHit(craft, options) {
    const { Least_Shield_Hit: least } = this.control;
    return least && craft.shield > 0 && options?.proj && categoryOf(options.proj) === CAT.LASER && !isIonGun(options.proj) ? least : 0;
  }

  // What a crash at this speed does to a craft with this top speed.
  crashDamage(craft, speed, top) {
    const { Crash_Speed: deadly, Crash_Fatal: fatal, Fighter_Damage_Taken: taken } = this.control,
      harm = (craft.maxHealth + craft.maxShield) * crashShare(this.control, speed, speed / Math.max(1, top));
    // (pilots take less from everything; a mode's own shares are of what the craft really has)
    return deadly || fatal ? harm / Math.max(0.01, taken) : harm;
  }

  // The share of a line up to an obstacle: -1 when nothing is in the way, -2 from within it.
  freeShare(obstacle, x0, y0, z0, x1, y1, z1) {
    return obstacle.coll
      ? this.world.meshStep(obstacle, x0, y0, z0, x1, y1, z1, true)
      : lookStep(this.world, obstacle, x0, y0, z0, x1, y1, z1);
  }

  unhook() {
    const w = this.world;
    if (this.ownDamage) w.damage = this.ownDamage;
    else delete w.damage;
    if (this.ownKill) w.kill = this.ownKill;
    else delete w.kill;
    if (this.ownDestroyHardpoint) w.destroyHardpoint = this.ownDestroyHardpoint;
    else delete w.destroyHardpoint;
    if (this.ownLoops) w.loopEmitters = this.ownLoops;
    else delete w.loopEmitters;
    if (this.ownLaunch) w.launch = this.ownLaunch;
    else delete w.launch;
    w.evade = null;
    w.holdShot = null;
    w.isSwitchedOff = null;
    w.lookStep = null;
    w.personOf = null;
    w.leadShare = null;
    w.aimError = null;
    w.overDeck = null;
  }

  // Whoever hit the ship last gets the points for its hardpoint, where a mode gives any (Control.Set_Points).
  hardpointLost(unit) {
    const from = this.lastBy.get(unit),
      points = this.controlRules.points.Hardpoint;
    if (!from || from.player.team === unit.player.team || unit.player.id < 0) return;
    this.world.onEvent('hardpointLost', { unit, by: from });
    this.records.hardpoint(unit);
    this.scoreScreen?.tally?.hardpoint(from, points);
    if (!points) return;
    if (from === this.me) {
      this.score.points += points;
      this.popups.push({ text: ownText('+{points}  HARDPOINT DESTROYED', { points }), at: performance.now() });
      if (this.popups.length > 4) this.popups.shift();
    } else if (from.pilot?.isRemote) this.net?.sales?.award(from.pilot.peer, points);
  }

  // What a wingman did counts for the person who leads it. what: 'kills' or 'assists'
  wingmanScored(peer, what, points) {
    if (peer) return this.net?.sales?.award(peer, points, what);
    this.score[what]++;
    this.score.points += points;
  }

  // What a person did to ships with the own craft and wingmen, where the mode gives points for it.
  wore(peer, points) {
    if (peer) this.net?.sales?.award(peer, points);
    else this.score.points += points;
  }

  died(u) {
    this.records.lost(u);
    this.scoreScreen?.tally?.lost(u);
    if (u !== this.me) this.credit(u);
  }

  credit(u) {
    const k = this.lastBy.get(u);
    if (!k || k === u || k.player.id < 0 || k.player.team === u.player.team) return;
    const mine = k === this.me || !!(this.ent && k.squad === this.ent),
      key = mine ? 'me' : k,
      L = this.ledger;
    let r = L.get(key);
    if (!r)
      L.set(
        key,
        (r = { name: mine ? ownText('You') : `${k.name} ${(k.id % 89) + 10}`, team: k.player.team, kills: 0, ships: 0, me: mine })
      );
    if (u.isFighter) r.kills++;
    else r.ships++;
  }

  pass(u, top, d) {
    const w = this.world,
      me = this.me,
      now = w.time;
    let A = this.atk.get(u);
    if (!A)
      this.atk.set(
        u,
        (A = { phase: 'wait', until: now + simRandom() * ATK.gap, dir: simRandom() < 0.5 ? -1 : 1, out: { x: 0, y: 0, z: 0, v: 0 } })
      );
    for (const o of this.attackers) if (o.dead || this.atk.get(o)?.phase !== 'attack') this.attackers.delete(o);
    const max = ATK.max;
    if (A.phase === 'attack') {
      if (now < A.until && d > ATK.close) return null;
      A.phase = 'extend';
      A.until = now + ATK.extend;
      A.dir = simRandom() < 0.5 ? -1 : 1;
      // Pick the extend point once: fly out past the target and peel off to one side, then turn back.
      const p = u.pitch || 0,
        c = Math.cos(p),
        fx = Math.cos(u.heading) * c,
        fy = Math.sin(u.heading) * c;
      A.ex = u.x + fx * 1700 - fy * 600 * A.dir;
      A.ey = u.y + fy * 1700 + fx * 600 * A.dir;
      A.ez = (u.z || 0) + Math.sin(p) * 800 + 200 * A.dir;
      this.attackers.delete(u);
    }
    const E = A.out,
      st = u.fstate;
    if (A.phase === 'extend') {
      if (now < A.until) {
        st.mode = 'break';
        E.x = A.ex;
        E.y = A.ey;
        E.z = A.ez;
        E.v = top;
        return E;
      }
      A.phase = 'wait';
      A.until = now + ATK.gap;
    }
    if (now >= A.until && this.attackers.size < max) {
      A.phase = 'attack';
      A.until = now + ATK.time * (0.8 + simRandom() * 0.4);
      this.attackers.add(u);
      return null;
    }
    st.mode = 'break';
    const ang = (u.id % 12) * 0.52 + now * 0.25 * A.dir;
    E.x = me.x + Math.cos(ang) * ATK.ring;
    E.y = me.y + Math.sin(ang) * ATK.ring;
    E.z = me.z + ((u.id % 5) - 2) * 90;
    E.v = top * 0.85;
    return E;
  }

  evade(u, top) {
    const me = this.me;
    if (!me || this.kind !== 'fighter' || this.state !== 'fly' || u.player.team === me.player.team || u.player.id < 0) return null;
    const dx = u.x - me.x,
      dy = u.y - me.y,
      dz = (u.z || 0) - me.z;
    if (Math.abs(dx) < ATK.reach && Math.abs(dy) < ATK.reach) {
      const st = u.fstate,
        q = u.squad,
        on = st.partner === me || (q && q.target && (q.target === this.ent || q.target === me));
      if (on) {
        const R = this.pass(u, top, Math.hypot(dx, dy, dz));
        if (R) return R;
        return null;
      }
    }
    if (Math.abs(dx) > EVADE.reach || Math.abs(dy) > EVADE.reach) return null;
    const d = Math.hypot(dx, dy, dz) || 1;
    if (d > EVADE.reach) return null;
    _f.copy(X).applyQuaternion(this.q);
    if ((dx * _f.x + dy * _f.y + dz * _f.z) / d < Math.cos(EVADE.cone)) return null;
    const w = this.world,
      calm = u === this.target,
      sk = (u.fstate && u.fstate.skill) || 0,
      period = WEAVE.period[sk] * (calm ? WEAVE.calmPeriod : 1),
      side = EVADE.side * WEAVE.side[sk] * (calm ? WEAVE.calmSide : 1),
      ph = ((w.time + (u.id % 13) * 0.77) / period) * Math.PI * 2;
    velOf(u, _v);
    const fl = _v.length();
    if (fl > 1) _v.divideScalar(fl);
    else _v.set(Math.cos(u.heading), Math.sin(u.heading), 0);
    _l.crossVectors(_v, Z);
    if (_l.lengthSq() < 1e-4) _l.set(1, 0, 0);
    _l.normalize();
    _u.crossVectors(_l, _v).normalize();
    const cs = Math.sin(ph) * side,
      sn = Math.sin(ph * 0.5 + (u.id % 5)) * side * WEAVE.lift;
    const J = this.jinks.get(u) || { x: 0, y: 0, z: 0 };
    this.jinks.set(u, J);
    J.x = u.x + _v.x * EVADE.ahead + _l.x * cs + _u.x * sn;
    J.y = u.y + _v.y * EVADE.ahead + _l.y * cs + _u.y * sn;
    J.z = (u.z || 0) + _v.z * EVADE.ahead + _l.z * cs + _u.z * sn;
    const E = this.evadeOut;
    E.x = J.x;
    E.y = J.y;
    E.z = J.z;
    E.v = top;
    return E;
  }
}
