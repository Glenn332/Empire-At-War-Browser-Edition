// The side that runs a battle in space and the craft people on other pages fly in it: what stands in for each of them, and
// the checks of what they send. The host of a Battlefront (spacenet.js) and the commanders of a strategy battle who
// fly their own squadrons (squadronpilots.js) build on it. Nothing here needs a page: the battle thread loads it too.
import { refreshMods } from './abilities.js';
import { craftTurrets, holdTurrets, letTurretsGo } from './craftturrets.js';
import { AlternateBudget } from './alternatefire.js';
import { controlRulesOf } from './controlrules.js';
import { CraftCommander, VOLLEY, isBomb, isHoming } from './craftcommander.js';
import { tellCruise } from './craftcruise.js';
import { cruisingOf } from './pilotcruise.js';
import { craftLimits } from './craftlimits.js';
import { mayFire, takeRearms } from './craftorders.js';
import { shotDamage } from './sim.js';
import { goRound, leavingOf } from './wingarrival.js';
import { WingOrders } from './wingorders.js';
import { wentOverTop } from './unitposes.js';

export const leadOf = e => (e && e.isSquad ? e.fighters[0] : e);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
export const spot = (x, y, z) => ({
  x,
  y,
  z,
  dead: false,
  free: true,
  hitRadius: 0,
  heading: 0,
  speed: 0,
  sizeClass: '',
  player: { id: -1, team: { id: -1 } },
  type: { name: '', categories: () => null, num: (k, d) => d }
});

// How far from the craft the host lets another player's shot start: the craft's size, the way it moved while the
// shot was on its way, and a margin.
const SHOT_REACH = { size: 2, speed: 0.5, base: 60 };
// How much faster than its weapons recharge a craft's shots may come in: the player's fire is quicker than the
// battle's own (the shooter's rapid fire), buffs speed it up, and network bursts bunch shots together.
const SHOT_SLACK = { rate: 5 * 3, burst: 2, most: 120 };

// What a craft can fire, by projectile name: the projectile, the strongest damage and longest range any of its
// weapons gives it, the damage types they use and how many shots a second they make between them.
// Worked out for each shot: abilities can swap a craft's weapons.
export function launchRules(u) {
  const rules = new Map();
  const add = (proj, damage, range, damageType, cycle, pulses, inaccuracy = 0) => {
    if (!proj || !proj.name) return;
    const r = rules.get(proj.name) || { proj, damage: undefined, range: 0, damageType, types: new Set(), rate: 0, inaccuracy };
    if (Number.isFinite(damage)) r.damage = Math.max(r.damage ?? 0, damage);
    r.range = Math.max(r.range, Number.isFinite(range) && range > 0 ? range : proj.num('Projectile_Max_Flight_Distance', 800));
    r.types.add(damageType);
    r.rate += Math.max(1, pulses || 1) / Math.max(u.numbers?.Gun_Delay ? 0.03 : 0.12, Number.isFinite(cycle) ? cycle : 1);
    rules.set(proj.name, r);
  };
  for (const w of u.weapons || []) if (w) add(w.proj, w.damage, w.range, w.damageType, w.recharge, w.pulses * (u.linked || 1));
  for (const hp of u.hardpoints || [])
    if (hp && hp.isWeapon) add(hp.proj, hp.projDamage, hp.range, hp.damageType, Math.min(hp.rechargeMin ?? 1, hp.rechargeMax ?? 1), hp.pulses, hp.inaccuracy);
  return rules;
}

// The damage a craft's guns do in a second, without its missiles and bombs.
function gunRate(rules) {
  let rate = 0;
  for (const gun of rules.values()) if (!isHoming(gun.proj) && !isBomb(gun.proj)) rate += shotDamage(gun.proj, gun.damage) * gun.rate;
  return rate;
}

// A token bucket per projectile and one for all of a player's shots, in battle seconds.
function spendShot(R, name, gun, now) {
  const buckets = (R.shots ||= new Map()),
    take = (key, rate, burst) => {
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { left: burst, at: now }));
      b.left = Math.min(burst, b.left + Math.max(0, now - b.at) * rate);
      b.at = now;
      return b.left >= 1;
    };
  const rate = gun.rate * SHOT_SLACK.rate,
    burst = Math.max(4, rate * SHOT_SLACK.burst);
  if (!take(name, rate, burst) || !take('', SHOT_SLACK.most, SHOT_SLACK.most)) return false;
  buckets.get(name).left--;
  buckets.get('').left--;
  return true;
}

// How the host carries on a craft another player flies between the poses that player's page sends: along the
// velocity of the last poses for at most `lead` seconds, easing towards that at `follow` per second.
const POSE = { lead: 0.25, follow: 10, blend: 0.5, gap: 0.5 };
// How far from where the host holds a craft its player's page may have it, before that page is told.
const HELD_REACH = 1;
// How far a pose may move the craft from the last one, against its top speed (boost, a late pose and a margin go well
// past it, and so does a cruise), and how far outside the battle area it may go: further is cut short
const POSE_REACH = { least: 60, speed: 4, slack: 0.5, base: 80, edge: 2000 };

// The host's stand-in for a craft another player flies: it puts the craft where that player's page says it is and
// aims the ship's batteries the way the player chose.
export class RemotePilot extends CraftCommander {
  constructor(net, peer, e) {
    super();
    this.net = net;
    this.peer = peer;
    this.ent = e;
    this.me = leadOf(e);
    this.kind = this.me.isFighter ? 'fighter' : 'ship';
    this.isRemote = true;
    this.pose = null;
    this.poseAt = 0;
    this.heardAt = 0;
    this.velocity = null;
    this.follow = POSE.follow;
    this.target = null;
    this.focus = true;
    this.fireAtWill = true;
    this.out = { x: 0, y: 0, z: 0, v: 0, k: 1, fire: null };
    this.world = net.world;
    this.game = { human: e.player };
    this.fleet = new Map();
    this.fleetKind = '';
    this.fleetUntil = 0;
    this.volleyAt = -1e9;
    this.volleyOwed = [];
    this.sub = -1;
    this.cam = { shake: 0 };
    this.sys = this.me.maxShield > 0 ? 3 : 2;
    this.pow = this.sys === 3 ? [2, 2, 2] : [2, 2];
    this.status = null;
    this.turretModel = null;
    this.turrets = null;
    this.wingOrders = new WingOrders(this);
    this.strongShots = new AlternateBudget();
  }

  get control() {
    return controlRulesOf(this.world).values;
  }

  get isHeld() {
    return controlRulesOf(this.world).orders.holds(this.me.id);
  }

  // the time in milliseconds the poses are heard by
  get clock() {
    return performance.now();
  }

  // what the shooter says and plays is for the player's own page
  say() {}
  voice() {}
  sound() {}
  tone() {}

  // A pose from the player's page, stamped with that page's clock (ms): a late or reordered one is dropped, and the
  // velocity between poses is kept to carry the craft on until the next one. cruise: how far it is into one, 0 to 1
  hear(p, at, turrets, cruise) {
    const now = this.clock;
    if (Number.isFinite(at) && this.pose && at <= this.poseAt) return;
    if (cruise > 0) tellCruise(this.me, cruise, this.world.time);
    else if (this.me.cruiseShare) tellCruise(this.me, 0, this.world.time);
    if (turrets) holdTurrets(this.me, turrets);
    const requested = p,
      { isHeld, me } = this;
    p = isHeld ? [me.x, me.y, me.z || 0, me.heading, me.pitch || 0, me.roll || 0, 0] : this.fence(p, now);
    if (isHeld && Math.hypot(p[0] - requested[0], p[1] - requested[1], p[2] - requested[2]) < HELD_REACH) {
      // it stands where it should
    } else if (p[0] !== requested[0] || p[1] !== requested[1] || p[2] !== requested[2])
      this.net.battle.correct(this.peer, this.me.id, [p[0] - requested[0], p[1] - requested[1], p[2] - requested[2]]);
    const gap = Number.isFinite(at) && this.pose ? (at - this.poseAt) / 1000 : 0;
    if (gap > 0 && gap < POSE.gap) {
      const q = this.pose,
        v = [(p[0] - q[0]) / gap, (p[1] - q[1]) / gap, (p[2] - q[2]) / gap],
        V = this.velocity;
      this.velocity = V ? V.map((old, i) => old + (v[i] - old) * POSE.blend) : v;
    } else this.velocity = null;
    this.pose = p;
    this.poseAt = Number.isFinite(at) ? at : 0;
    this.heardAt = now;
  }

  // the player's page says where its craft is, but can't move it faster than it flies or far out of the battle
  fence(p, now) {
    const u = this.me,
      w = this.world,
      top = Math.max(POSE_REACH.least, (u.maxSpeed || 0) * Math.max(1, controlRulesOf(w).orders.of(u.id).pace?.speed || 1)),
      last = this.pose || [u.x, u.y, u.z || 0],
      since = this.heardAt ? Math.max(0, (now - this.heardAt) / 1000) : 0,
      most = POSE_REACH.base + top * POSE_REACH.speed * (this.net.game?.speed || 1) * (since + POSE_REACH.slack),
      d = [p[0] - last[0], p[1] - last[1], p[2] - last[2]],
      len = Math.hypot(d[0], d[1], d[2]),
      k = len > most ? most / len : 1,
      out = p.slice(0, 7);
    for (let i = 0; i < 3; i++) out[i] = last[i] + d[i] * k;
    if (w.min && w.max) {
      const e = POSE_REACH.edge,
        { minX, minY, maxX, maxY } = craftLimits(w);
      out[0] = Math.max(minX - e, Math.min(maxX + e, out[0]));
      out[1] = Math.max(minY - e, Math.min(maxY + e, out[1]));
    }
    out[6] = Math.max(-top * POSE_REACH.speed, Math.min(top * POSE_REACH.speed, out[6]));
    return out;
  }

  place(u, dt) {
    if (this.volleyOwed.length && this.world.time >= this.volleyAt + VOLLEY.settle) {
      for (const [hp, owed] of this.volleyOwed) if (hp.alive) hp.cooldown += owed;
      this.volleyOwed.length = 0;
    }
    if (this.isHeld) {
      u.speed = 0;
      this.velocity = null;
      u.syncObj();
      return;
    }
    const p = this.pose;
    if (!p) return;
    const V = this.velocity,
      ahead = V ? Math.min(POSE.lead, (this.clock - this.heardAt) / 1000) : 0,
      k = Math.min(1, dt * this.follow);
    u.x += (p[0] + (V ? V[0] * ahead : 0) - u.x) * k;
    u.y += (p[1] + (V ? V[1] * ahead : 0) - u.y) * k;
    u.z = (u.z || 0) + (p[2] + (V ? V[2] * ahead : 0) - (u.z || 0)) * k;
    const overTop = wentOverTop(u.heading, u.pitch || 0, u.roll || 0, p[3], p[4], p[5]),
      from = overTop ? u.heading + Math.PI : u.heading;
    u.heading = wrap(from + wrap(p[3] - from) * k);
    u.pitch = p[4];
    u.roll = p[5];
    u.speed = p[6];
    if (!u.isFighter) u.view = { heading: u.heading, pitch: p[4], roll: p[5] };
    u.syncObj();
  }

  fighterStep(u, dt) {
    if (u === this.me && !this.net.parks(this.peer, u)) this.place(u, dt);
  }

  shipStep(u, dt) {
    if (u === this.me) this.place(u, dt);
  }

  squadStep(s) {
    const lead = s.fighters[0];
    if (!lead) return;
    s.x = lead.x;
    s.y = lead.y;
    s.heading = lead.heading;
    s.mode = 'move';
    s.target = null;
    s.fireTarget = null;
    s.travel = lead.speed;
    s.goal ||= { x: lead.x, y: lead.y };
    s.goal.x = lead.x;
    s.goal.y = lead.y;
    if (s.dogKey >= 0) this.net.world.dogRemove(s);
  }

  // Wingmen keep station behind and beside the player's craft, and join the player's target.
  wing(u, lead, top, low, slot = -1) {
    const order = this.wingOrder(u, lead, top, low, slot);
    if (this.net.world.ground) goRound(u, lead, order);
    return order;
  }

  wingOrder(u, lead, top, low, slot) {
    if (this.control.Wing_Orders) {
      const mates = Math.max(0, (this.ent?.isSquad ? this.ent.fighters.length : 1) - 1);
      return this.wingOrders.steer(u, lead, top, low, slot >= 0 ? mates + slot : Math.max(0, (u.member || 1) - 1), Math.max(mates, 1), this.out);
    }
    const leaving = leavingOf(this.net.world, u, lead),
      o = this.out,
      i = slot >= 0 ? slot : Math.max(0, (u.member || 1) - 1),
      side = i % 2 ? -1 : 1,
      back = 45 + 35 * Math.floor(i / 2),
      c = Math.cos(lead.heading),
      s = Math.sin(lead.heading);
    const { ahead, aside, up } = leaving?.isKept ? leaving.place : { ahead: -back, aside: side * 40, up: 6 * side };
    o.x = lead.x + c * ahead - s * aside;
    o.y = lead.y + s * ahead + c * aside;
    o.z = (lead.z || 0) + up;
    o.v = Math.max(low, Math.min(Math.max(top, cruisingOf(u)), lead.speed * 1.05));
    o.k = leaving?.turn ?? 1;
    const T = this.target;
    o.fire = T && !T.dead && !leaving?.isKept ? T : null;
    return o;
  }

  hpTarget(u, hp) {
    const T = this.target,
      w = this.net.world;
    if (T && !T.dead && this.focus && w.canBear(u, hp, T) && !w.restricted(hp, T)) return T;
    return this.fireAtWill ? undefined : null;
  }

  // Missiles locked on the craft lose their lock (the player's page shows the flares).
  countermeasure() {
    if (!controlRulesOf(this.world).orders.allows(this.me.id, 'Countermeasures')) return;
    for (const p of this.world.projectiles)
      if (p.homing && p.target === this.me && !p.dead) {
        p.target = null;
        p.targetHp = null;
        p.scan = 0;
      }
  }

  // The craft is somewhere else now (craftplace.js). The page hears where before the correction, after which the host takes
  // its poses again; those still on the way are from the old place.
  wasPut(u) {
    const place = [u.x, u.y, u.z || 0, u.heading, u.pitch || 0, u.roll || 0, u.speed || 0];
    this.pose = place;
    this.velocity = null;
    this.heardAt = this.clock;
    this.net.session?.send(this.peer, { k: 'ss-put', id: u.id, p: place });
    this.net.battle.correct(this.peer, u.id, [0, 0, 0]);
  }

  // Whether a page speaks of the craft it has now: it may not know yet that it lost the last one and sits in another.
  isMeant({ u }) {
    return u === undefined || u === this.me.id;
  }

  // The page of the player counts the missiles and the boost.
  rearm(number) {
    this.net.session?.send(this.peer, { k: 'ss-rearm', id: this.me.id, n: number });
  }

  addBoost(share) {
    this.net.session?.send(this.peer, { k: 'ss-boost', n: share });
  }

  // Where a shot of one of the craft's turrets starts: at the barrel's end as the battle has the craft and the turret.
  turretMuzzle([index, barrel]) {
    const unit = this.me,
      hardpoint = unit.hardpoints?.[index];
    if (!hardpoint || !Number.isInteger(barrel) || barrel < 0) return null;
    if (this.turretModel !== unit.model || !this.turrets?.size) {
      this.turretModel = unit.model;
      this.turrets = craftTurrets(unit, unit.hardpoints.filter(gun => gun.heldAim || gun.onTurret));
    }
    const turret = this.turrets.get(hardpoint);
    return turret ? turret.muzzle(turret.barrel(barrel), { x: 0, y: 0, z: 0 }) : null;
  }

  letGo() {
    this.freeFleet();
    this.volleyOwed.length = 0;
    const u = this.me;
    if (u?.isFighter) letTurretsGo(u);
    if (this.status && u) {
      const i = u.statuses.indexOf(this.status);
      if (i >= 0) u.statuses.splice(i, 1);
      this.status = null;
      refreshMods(u);
    }
  }
}
// Who flies what, by the page or seat that flies it. Who builds on it has world, remote (a Map) and battle.correct.
export class PilotHost {
  // What else the host has to do about a craft that is taken, about a pilot who fires, and whether a craft stands
  // still inside a ship.
  claimed() {}

  fired() {}

  parks() {
    return false;
  }

  find(id) {
    const w = this.world;
    for (const u of w.units) if (u.id === id) return u;
    for (const q of w.squads) {
      if (q.id === id) return q;
      for (const f of q.fighters) if (f.id === id) return f;
    }
    return null;
  }

  pilotFor(peer, e) {
    return new RemotePilot(this, peer, e);
  }

  take(peer, e) {
    this.free(peer);
    const w = this.world,
      u = leadOf(e),
      R = this.pilotFor(peer, e);
    this.claimed(e);
    e.setOrder({ kind: 'idle', now: true });
    R.prevNoAI = e.noAI;
    R.applyPower();
    e.noAI = true;
    e.pilot = R;
    if (u !== e) u.pilot = R;
    if (e.isSquad) {
      w.dogRemove(e);
      e.target = null;
      e.fireTarget = null;
    }
    this.remote.set(peer, R);
    for (const number of takeRearms(u)) R.rearm(number);
  }

  free(peer) {
    const R = this.remote.get(peer);
    if (!R) return;
    this.remote.delete(peer);
    R.letGo();
    const e = R.ent,
      u = R.me;
    if (e.pilot === R) e.pilot = null;
    if (u && u.pilot === R) u.pilot = null;
    if (u && !u.isFighter) u.view = undefined;
    e.noAI = R.prevNoAI;
    if (u && !u.dead && u.fstate) {
      u.fstate.loop = undefined;
      u.fstate.avoid = undefined;
    }
  }

  // How long ago the battle was as the pilot saw it when they fired, in seconds of the battle. Their bolt flies that much
  // further in its first step, so that it meets what they aimed at where they saw it.
  firedAgo() {
    return 0;
  }

  // A shot another player fired. The host only takes what that craft could fire itself: one of its own weapons'
  // projectiles, with that weapon's damage, range and damage type, from about where the craft is, and no faster than
  // its weapons recharge. Anything else is dropped, so a changed page can't fire other units' weapons or flood the host.
  remoteLaunch(peer, m) {
    const R = this.remote.get(peer),
      w = this.world,
      u = R && R.me;
    if (!u || u.dead || u.id !== m.u || typeof m.p !== 'string') return;
    const guns = launchRules(u),
      gun = guns.get(m.p),
      strong = Number.isFinite(m.o?.strong);
    if (!gun || !mayFire(controlRulesOf(w), u.id, gun.proj, strong) || !(strong || spendShot(R, m.p, gun, w.time))) return;
    let tgt = null;
    if (m.t) tgt = this.find(m.t);
    else if (Array.isArray(m.s) && m.s.length === 3 && m.s.every(Number.isFinite)) tgt = spot(m.s[0], m.s[1], m.s[2]);
    if (!tgt) return;
    const th = Number.isInteger(m.h) && m.h > 0 && tgt.hardpoints ? tgt.hardpoints[m.h - 1] || null : null;
    let P = [u.x, u.y, u.z || 0];
    if (Array.isArray(m.at) && m.at.length === 3 && m.at.every(Number.isFinite)) {
      const reach = SHOT_REACH.size * (u.hitRadius || 0) + SHOT_REACH.speed * (u.maxSpeed || 0) + SHOT_REACH.base;
      if (Math.hypot(m.at[0] - P[0], m.at[1] - P[1], m.at[2] - P[2]) <= reach) P = m.at;
    }
    const barrelEnd = Array.isArray(m.g) ? R.turretMuzzle(m.g) : null;
    if (barrelEnd) P = [barrelEnd.x, barrelEnd.y, barrelEnd.z];
    const o = m.o && typeof m.o === 'object' ? m.o : {},
      opts = { range: Math.min(gun.range * 1.2, Number.isFinite(o.range) && o.range > 0 ? o.range : gun.range) };
    if (barrelEnd) opts.shownFrom = barrelEnd;
    const ahead = this.firedAgo(peer, m);
    if (ahead > 0) opts.ahead = ahead;
    if (m.i) opts.isSelfAimed = true;
    if (Number.isFinite(gun.damage)) opts.damage = Math.min(gun.damage, Number.isFinite(o.damage) && o.damage >= 0 ? o.damage : gun.damage);
    if (Number.isFinite(o.mult) && o.mult > 0) opts.mult = Math.min(1, o.mult);
    if (strong) {
      opts.damage = R.strongShots.take(R.control, w.time, gunRate(guns), +o.damage);
      if (!opts.damage) return;
      opts.size = Math.min(2, Math.max(1, o.strong));
    }
    this.fired(peer);
    w.launch(gun.proj, u, tgt, th, P[0], P[1], P[2], gun.types.has(m.d) ? m.d : gun.damageType, m.i ? gun.inaccuracy : 0, opts);
  }

  // What another player did with their craft: run on the host, where the battle is.
  remoteDo(peer, m) {
    const R = this.remote.get(peer),
      w = this.world;
    if (!R || !R.me || R.me.dead || !R.isMeant(m)) return;
    const T = m.t ? this.find(m.t) : null;
    if (m.a === 'volley' || m.a === 'fleet') {
      R.target = T && !T.dead ? T : null;
      R.sub = Number.isInteger(m.sub) ? m.sub : -1;
      if (m.a === 'volley') R.volley();
      else R.fleetOrder(String(m.kind));
    } else if (m.a === 'pow' && Array.isArray(m.p) && m.p.length === R.pow.length) {
      R.pow = m.p.map(v => Math.max(0, Math.min(4, +v || 0)));
      R.applyPower();
    } else if (m.a === 'cm') R.countermeasure();
    else if (m.a === 'wing') R.wingOrders.take(m.w);
    else if (m.a === 'ab' && typeof m.kind === 'string') {
      const at = T || (Array.isArray(m.p) ? { x: +m.p[0], y: +m.p[1] } : undefined);
      w.useAbility(R.ent, m.kind, !!m.on, at);
    } else if (m.a === 'hurt' && m.d > 0) {
      const u = R.me,
        { Crash_Speed: deadly, Crash_Fatal: fatal, Fighter_Damage_Taken: taken } = R.control,
        most = deadly || fatal || w.ground ? 1.01 / Math.max(0.01, taken) : 0.5;
      w.damage(u, Math.min(+m.d, (u.maxHealth + (u.maxShield || 0)) * most), { damageType: 'Damage_Default', attacker: null, x: u.x, y: u.y, z: u.z });
    }
  }
}
