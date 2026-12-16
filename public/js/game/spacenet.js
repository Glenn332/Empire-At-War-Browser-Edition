// Space Battlefront mode in multiplayer. The host runs the battle as in a single-player game; every other player's
// page mirrors it the way the page mirrors the battle thread (spacemirror.js): the host writes a record of the battle
// (spacerecord.js) and what it showed and sounded, and sends it over the session. Each player flies or captains a
// craft of their own: the client moves it at once on its own page (the flight model is the shooter's own) and sends
// where it is and what it fires; the host puts the craft there, launches its shots and deals all the damage.
import { BoardingNet } from './boardingnet.js';
import { db } from '../gamedata.js';
import { NetSession, cleanName } from '../net.js';
import { Unit, Squad } from './sim.js';
import { SpaceRecorder, UNIT, SHOT as SHOT_ROW } from './spacerecord.js';
import { plain, stepRecord } from './spacebattlehooks.js';
import { SpaceMirror } from './spacemirror.js';
import { SpaceShooter, VOLLEY, FOOT } from './spaceshooter.js';
import { refusalText } from './battlefrontresolve.js';
import { refreshMods } from './abilities.js';
import { Hangar, Walker, crewOf } from './hangar.js';
import { HotJoin, battlefrontBinding, leaveWithBattle, connectDropIn } from './hotjoin.js';

const SS = SpaceShooter.prototype;

// The battle steps 30 times a second; the host sends every second step. Client poses go 20 times a second.
const NET = { every: 2, pose: 1 / 20, ready: 2, key: 30, hangar: 30, seat: 4 };
const TICK = 1 / 30;
// players on foot in a hangar: how often a page tells where it walks, how often the host passes it on (in battle
// steps), and how quickly the others' walkers catch up with what they last heard
const CREW = { every: 0.1, relay: 3, follow: 12 };
const CREW_ANIMS = ['IDLE', 'MOVE', 'ATTACKIDLE'];

// The other players walking the same hangar, drawn as crew in this page's copy of it. A row is
// [key, x, y, face, anim, playerId, name], in the hangar's own frame.
class HangarCrew {
  constructor(world) {
    this.world = world;
    this.walkers = new Map();
  }

  show(H, rows) {
    const seen = new Set();
    if (H && !H.gone)
      for (const [key, x, y, face, anim, playerId, name] of rows) {
        if (![x, y, face].every(Number.isFinite)) continue;
        seen.add(key);
        let W = this.walkers.get(key);
        if (!W || W.H !== H) {
          W?.walker.dispose();
          const player = this.world.players.find(p => p.id === playerId);
          W = { H, team: player?.team, walker: new Walker(H.group, crewOf(player?.factionName), H.F * FOOT.tall, player?.color), x, y, face, tx: x, ty: y, tf: face, anim: 0 };
          this.walkers.set(key, W);
        }
        W.tx = x;
        W.ty = y;
        W.tf = face;
        W.anim = anim | 0;
        W.name = cleanName(name, '');
      }
    for (const [key, W] of this.walkers)
      if (!seen.has(key)) {
        W.walker.dispose();
        this.walkers.delete(key);
      }
  }

  step(dt) {
    const k = Math.min(1, dt * CREW.follow);
    for (const W of this.walkers.values()) {
      W.x += (W.tx - W.x) * k;
      W.y += (W.ty - W.y) * k;
      W.face += Math.atan2(Math.sin(W.tf - W.face), Math.cos(W.tf - W.face)) * k;
      W.walker.set(W.x, W.y, 0, W.face);
      W.walker.play(CREW_ANIMS[W.anim] || 'IDLE');
      W.walker.step(dt);
    }
  }

  dispose() {
    for (const W of this.walkers.values()) W.walker.dispose();
    this.walkers.clear();
  }
}

// A craft's pose: x, y, z, heading, pitch, roll.
const poseOf = u => [u.x, u.y, u.z || 0, u.heading, u.pitch || 0, u.roll || 0];
const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

// Where a shooter walks in its hangar, as a crew row (or null when it is not on foot).
const footRow = (key, s, playerId, name = '') => {
  const F = s && s.state === 'foot' ? s.foot : null;
  if (!F || F.H.ship) return null;
  const r = v => Math.round(v * 100) / 100;
  return [key, r(F.x), r(F.y), r(F.face), F.moving ? 1 : F.aiming ? 2 : 0, playerId, name];
};

const enc = a => {
  const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
};
const dec = s => {
  const bin = atob(s || ''),
    b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return new Float32Array(b.buffer);
};
const leadOf = e => (e && e.isSquad ? e.fighters[0] : e);

// A unit row packed for the network in 41 bytes instead of 64: places to a sixteenth of a unit, angles and shares
// in 16 bits. The page unpacks it back into the record's row of floats.
const ROW = 41,
  ANG = 32767 / Math.PI,
  bin = n => new DataView(new ArrayBuffer(n));
const angOut = a => Math.round(Math.atan2(Math.sin(a), Math.cos(a)) * ANG);
function packRow(D, o, U, u) {
  D.setUint32(o, U[u]);
  D.setUint8(o + 4, U[u + 1] & 255);
  D.setInt32(o + 5, Math.round(U[u + 2] * 16));
  D.setInt32(o + 9, Math.round(U[u + 3] * 16));
  D.setInt32(o + 13, Math.round(U[u + 4] * 16));
  D.setInt16(o + 17, angOut(U[u + 5]));
  D.setInt16(o + 19, angOut(U[u + 6]));
  D.setInt16(o + 21, angOut(U[u + 7]));
  D.setUint16(o + 23, Math.round(Math.max(0, Math.min(2, U[u + 8])) * 32767));
  D.setUint16(o + 25, Math.round(Math.max(0, Math.min(2, U[u + 9])) * 32767));
  D.setUint16(o + 27, Math.round(Math.max(0, Math.min(8191, U[u + 10])) * 8));
  D.setUint8(o + 29, Math.round(Math.max(0, Math.min(1, U[u + 11])) * 255));
  D.setUint8(o + 30, Math.round(Math.max(0, Math.min(1, U[u + 12])) * 255));
  D.setUint32(o + 31, U[u + 13] >>> 0);
  D.setInt32(o + 35, U[u + 14]);
  const aim = U[u + 15];
  D.setInt16(o + 39, aim !== aim ? -32768 : angOut(aim));
}
function unpackRow(D, o, out) {
  out[0] = D.getUint32(o);
  out[1] = D.getUint8(o + 4);
  out[2] = D.getInt32(o + 5) / 16;
  out[3] = D.getInt32(o + 9) / 16;
  out[4] = D.getInt32(o + 13) / 16;
  out[5] = D.getInt16(o + 17) / ANG;
  out[6] = D.getInt16(o + 19) / ANG;
  out[7] = D.getInt16(o + 21) / ANG;
  out[8] = D.getUint16(o + 23) / 32767;
  out[9] = D.getUint16(o + 25) / 32767;
  out[10] = D.getUint16(o + 27) / 8;
  out[11] = D.getUint8(o + 29) / 255;
  out[12] = D.getUint8(o + 30) / 255;
  out[13] = D.getUint32(o + 31);
  out[14] = D.getInt32(o + 35);
  const aim = D.getInt16(o + 39);
  out[15] = aim === -32768 ? NaN : aim / ANG;
  return out;
}
const encBytes = u8 => {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
};
const decBytes = s => {
  const bin = atob(s || ''),
    b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
};
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const spot = (x, y, z) => ({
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

// What someone without a seat may still send: asking for the battle, and letting go of a craft.
const WATCHER_MESSAGES = new Set(['ss-ready', 'ss-free']);

// How far from the craft the host lets another player's shot start: the craft's size, the way it moved while the
// shot was on its way, and a margin.
const SHOT_REACH = { size: 2, speed: 0.5, base: 60 };
// How much faster than its weapons recharge a craft's shots may come in: the player's fire is quicker than the
// battle's own (the shooter's rapid fire), buffs speed it up, and network bursts bunch shots together.
const SHOT_SLACK = { rate: 5 * 3, burst: 2, most: 120 };

// What a craft can fire, by projectile name: the projectile, the strongest damage and longest range any of its
// weapons gives it, the damage types they use and how many shots a second they make between them.
// Worked out for each shot: abilities can swap a craft's weapons.
function launchRules(u) {
  const rules = new Map();
  const add = (proj, damage, range, damageType, cycle, pulses) => {
    if (!proj || !proj.name) return;
    const r = rules.get(proj.name) || { proj, damage: undefined, range: 0, damageType, types: new Set(), rate: 0 };
    if (Number.isFinite(damage)) r.damage = Math.max(r.damage ?? 0, damage);
    r.range = Math.max(r.range, Number.isFinite(range) && range > 0 ? range : proj.num('Projectile_Max_Flight_Distance', 800));
    r.types.add(damageType);
    r.rate += Math.max(1, pulses || 1) / Math.max(0.12, Number.isFinite(cycle) ? cycle : 1);
    rules.set(proj.name, r);
  };
  for (const w of u.weapons || []) if (w) add(w.proj, w.damage, w.range, w.damageType, w.recharge, w.pulses);
  for (const hp of u.hardpoints || [])
    if (hp && hp.isWeapon) add(hp.proj, hp.projDamage, hp.range, hp.damageType, Math.min(hp.rechargeMin ?? 1, hp.rechargeMax ?? 1), hp.pulses);
  return rules;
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

// Calls on the battle's effects and sounds are made as usual and also kept for the other pages.
function tee(real, to, events) {
  if (!real) return real;
  return new Proxy(real, {
    get(t, k) {
      const v = t[k];
      if (typeof v !== 'function' || typeof k !== 'string') return v;
      return (...args) => {
        events.push([to, k, args.map(a => plain(a))]);
        return v.apply(t, args);
      };
    }
  });
}

// How the host carries on a craft another player flies between the poses that player's page sends: along the
// velocity of the last poses for at most `lead` seconds, easing towards that at `follow` per second.
const POSE = { lead: 0.25, follow: 10, blend: 0.5, gap: 0.5 };
// How far a pose may move the craft from the last one, against its top speed (boost, a late pose and a margin go well
// past it), and how far outside the battle area it may go: further is cut short
const POSE_REACH = { least: 60, speed: 4, slack: 0.5, base: 80, edge: 2000 };

// The host's stand-in for a craft another player flies: it puts the craft where that player's page says it is and
// aims the ship's batteries the way the player chose.
class RemotePilot {
  constructor(net, peer, e) {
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
  }

  // what the shooter says and plays is for the player's own page
  say() {}
  voice() {}
  sound() {}
  tone() {}

  // A pose from the player's page, stamped with that page's clock (ms): a late or reordered one is dropped, and the
  // velocity between poses is kept to carry the craft on until the next one.
  hear(p, at) {
    const now = performance.now();
    if (Number.isFinite(at) && this.pose && at <= this.poseAt) return;
    p = this.fence(p, now);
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
      top = Math.max(POSE_REACH.least, u.maxSpeed || 0),
      last = this.pose || [u.x, u.y, u.z || 0],
      since = this.heardAt ? Math.max(0, (now - this.heardAt) / 1000) : 0,
      most = POSE_REACH.base + top * POSE_REACH.speed * (since + POSE_REACH.slack),
      d = [p[0] - last[0], p[1] - last[1], p[2] - last[2]],
      len = Math.hypot(d[0], d[1], d[2]),
      k = len > most ? most / len : 1,
      out = p.slice(0, 7);
    for (let i = 0; i < 3; i++) out[i] = last[i] + d[i] * k;
    if (w.min && w.max) {
      const e = POSE_REACH.edge;
      out[0] = Math.max(w.min.x - e, Math.min(w.max.x + e, out[0]));
      out[1] = Math.max(w.min.y - e, Math.min(w.max.y + e, out[1]));
    }
    out[6] = Math.max(-top * POSE_REACH.speed, Math.min(top * POSE_REACH.speed, out[6]));
    return out;
  }

  place(u, dt) {
    if (this.volleyOwed.length && this.world.time >= this.volleyAt + VOLLEY.settle) {
      for (const [hp, owed] of this.volleyOwed) if (hp.alive) hp.cooldown += owed;
      this.volleyOwed.length = 0;
    }
    const p = this.pose;
    if (!p) return;
    const V = this.velocity,
      ahead = V ? Math.min(POSE.lead, (performance.now() - this.heardAt) / 1000) : 0,
      k = Math.min(1, dt * POSE.follow);
    u.x += (p[0] + (V ? V[0] * ahead : 0) - u.x) * k;
    u.y += (p[1] + (V ? V[1] * ahead : 0) - u.y) * k;
    u.z = (u.z || 0) + (p[2] + (V ? V[2] * ahead : 0) - (u.z || 0)) * k;
    u.heading = wrap(u.heading + wrap(p[3] - u.heading) * k);
    u.pitch = p[4];
    u.roll = p[5];
    u.speed = p[6];
    if (!u.isFighter) u.view = { heading: u.heading, pitch: p[4], roll: p[5] };
    u.syncObj();
  }

  fighterStep(u, dt) {
    if (u === this.me && !this.net.boarding.park(this.peer, u)) this.place(u, dt);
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
    const o = this.out,
      i = slot >= 0 ? slot : Math.max(0, (u.member || 1) - 1),
      side = i % 2 ? -1 : 1,
      back = 45 + 35 * Math.floor(i / 2),
      c = Math.cos(lead.heading),
      s = Math.sin(lead.heading);
    o.x = lead.x - c * back - s * side * 40;
    o.y = lead.y - s * back + c * side * 40;
    o.z = (lead.z || 0) + 6 * side;
    o.v = Math.max(low, Math.min(top, lead.speed * 1.05));
    o.k = 1;
    const T = this.target;
    o.fire = T && !T.dead ? T : null;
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
    for (const p of this.world.projectiles)
      if (p.homing && p.target === this.me && !p.dead) {
        p.target = null;
        p.targetHp = null;
        p.scan = 0;
      }
  }

  letGo() {
    this.freeFleet();
    this.volleyOwed.length = 0;
    const u = this.me;
    if (this.status && u) {
      const i = u.statuses.indexOf(this.status);
      if (i >= 0) u.statuses.splice(i, 1);
      this.status = null;
      refreshMods(u);
    }
  }
}
for (const k of ['volley', 'fleetOrder', 'freeFleet', 'fleetStep', 'subHp', 'applyPower']) RemotePilot.prototype[k] = SS[k];

export class SpaceNet {
  constructor(game, cfg) {
    this.game = game;
    this.world = game.world;
    this.cfg = cfg;
    this.role = cfg.role;
    this.peers = new Set();
    this.mapReadyAt = new Map();
    this.names = new Map();
    this.feet = new Map();
    this.crew = new HangarCrew(this.world);
    this.boarding = new BoardingNet(this, new HangarCrew(this.world), FOOT);
    this.remote = new Map();
    this.steps = 0;
    this.events = [];
    this.spawns = [];
    this.full = false;
    this.poseAt = 0;
    this.own = null;
    this.sentBytes = 0;
    this.looks = new Map();
    this.bolts = [];
    this.boltN = 0;
    this.records = 0;
  }

  async start() {
    const S = (this.session = this.cfg.session || new NetSession());
    if (this.role === 'host') {
      if (!this.cfg.session)
        await connectDropIn(S, this.cfg.room, this.cfg.name || 'Host', peer => {
          const p = this.game.setup.players?.[this.world.players.indexOf(this.game.human)];
          if (p && !p.peers?.includes(peer)) p.peers = [...(p.peers || []), peer];
        });
      this.hookHost();
      S.on('message', (from, m) => this.hostMessage(from, m));
      S.on('join', (p, name) => this.names.set(p, cleanName(name, 'Player ' + p)));
      S.on('leave', p => this.drop(p));
      if (this.cfg.hot) this.hot = HotJoin.for(this.game, S, this.cfg.hot, battlefrontBinding(this));
    } else {
      this.hookClient();
      if (this.game.setup.hotjoin) leaveWithBattle(this.game, S);
      S.on('message', (from, m) => this.clientMessage(m));
      S.on('closed', () => {
        const g = this.game;
        g.spaceShooter?.announce('The host left the game', 'bad');
        setTimeout(() => {
          if (!g.over) g.gameOver(null);
        }, 3000);
      });
      S.send(0, { k: 'ss-ready' });
      this.readyTimer = setInterval(() => {
        if (this.started || this.game.over) clearInterval(this.readyTimer);
        else S.send(0, { k: 'ss-ready' });
      }, NET.ready * 1000);
    }
  }

  setupFor() {
    const { shooterNet, net, benchmark, restore, ...rest } = this.game.setup;
    const out = JSON.parse(JSON.stringify({ ...rest, benchmark: 0, spaceShooter: true, craftScale: this.world.craftScale || 1 }));
    // The other pages use the colours this battle's players really have. Left as automatic colours, a joining page
    // picks its own (faction colours first) and can paint a friendly side in the enemy's colour.
    (out.players || []).forEach((cfg, i) => {
      const c = this.world.players[i]?.color;
      if (c && c.getHexString) Object.assign(cfg, { color: '#' + c.getHexString(), auto: false });
    });
    return out;
  }

  // ---- host ----

  hookHost() {
    const w = this.world,
      ev = this.events,
      sp = this.spawns;
    w.fx = tee(w.fx, 'fx', ev);
    w.audio = tee(w.audio, 'audio', ev);
    const told = w.onEvent;
    w.onEvent = (kind, data) => {
      ev.push(['world', 'onEvent', [kind, plain(data)]]);
      return told && told(kind, data);
    };
    const spawn = w.spawn;
    w.spawn = (...a) => {
      const en = spawn.apply(w, a);
      if (en) sp.push(this.spawnRec(en));
      return en;
    };
    // Battlefront mode flies a squadron's fighters as single-fighter squadrons: the pages split theirs the same way
    const split = w.splitSquad;
    w.splitSquad = q => {
      const out = split.call(w, q);
      if (out && out.length) ev.push(['net', 'split', [q.id, out.map(n => [n.id, n.fighters[0] ? n.fighters[0].id : 0])]]);
      return out;
    };
    const play = Unit.prototype.playAnim,
      rest = Unit.prototype.restPose;
    Unit.prototype.playAnim = function (kind, opts) {
      if (this.world === w) ev.push(['unit', 'playAnim', [{ $u: this.id }, kind, plain(opts)]]);
      return play.call(this, kind, opts);
    };
    Unit.prototype.restPose = function () {
      if (this.world === w) ev.push(['unit', 'restPose', [{ $u: this.id }]]);
      return rest.call(this);
    };
    this.unhookProto = () => {
      Unit.prototype.playAnim = play;
      Unit.prototype.restPose = rest;
    };
    // Hits and kills of craft other players fly go back to them for their hit marks, pain and death screen.
    const damage = w.damage;
    w.damage = (t, amount, o) => {
      const from = o && (o.from || o.attacker),
        tp = t && t.pilot && t.pilot.isRemote ? t.pilot : null,
        fp = from && from.pilot && from.pilot.isRemote ? from.pilot : null;
      if (!tp && !fp) return damage.call(w, t, amount, o);
      const sh = t.shield || 0,
        before = (t.health || 0) + sh,
        r = damage.call(w, t, amount, o),
        lost = before - (t.health || 0) - (t.shield || 0);
      if (lost > 0 && fp && t !== from) this.session.send(fp.peer, { k: 'ss-hit', t: t.id, l: lost, s: sh > 0 ? 1 : 0 });
      if (lost > 0 && tp) this.session.send(tp.peer, { k: 'ss-hurt', l: lost, s: sh > 0 ? 1 : 0, f: from ? from.id : 0, x: o && o.x, y: o && o.y, z: o && o.z });
      return r;
    };
    const kill = w.kill;
    w.kill = (u, a) => {
      const was = !u.dead,
        P = u.pilot && u.pilot.isRemote ? u.pilot : null,
        r = kill.call(w, u, a);
      if (was && u.dead) {
        if (P && P.me === u) {
          this.mapReadyAt.set(P.peer, performance.now() + this.game.spaceShooter.respawnDelayMs);
          this.session.send(P.peer, { k: 'ss-died', by: a && a.id ? a.id : 0 });
          this.free(P.peer);
        }
        for (const R of this.remote.values()) if (R.target === u) R.target = null;
      }
      return r;
    };
    this.rec = new SpaceRecorder(w);
    const g = this.game,
      over = g.gameOver.bind(g);
    g.gameOver = (winner, ready) => {
      this.winner = winner;
      return over(winner, ready);
    };
  }

  spawnRec(en) {
    return {
      wid: en.id,
      type: en.type.name,
      player: en.player.id,
      x: en.x,
      y: en.y,
      heading: en.heading || 0,
      fighters: en.isSquad ? en.fighters.map(f => f.id) : null,
      flight: en.isSquad && this.world.conquestFleet ? { firstMember: en.fighters[0]?.member, flightSize: en.fighters.length } : undefined
    };
  }

  // Everything in the battle now, for a page that joins: the map's own objects by their place in the map, the rest
  // as arrivals.
  roster() {
    const w = this.world,
      map = [],
      list = [];
    for (const u of w.units) {
      if (u.dead || u.squad) continue;
      if (u.mapIndex !== undefined) map.push([u.id, u.mapIndex]);
      else list.push(this.spawnRec(u));
    }
    for (const q of w.squads) if (!q.dead && q.fighters.length) list.push(this.spawnRec(q));
    return { map, list };
  }

  // The player a person has a seat as, or null: someone in the game without one (a spectator, or a player still
  // picking a slot to hot-join) only watches.
  seatOf(peer) {
    const g = this.game,
      i = (g.setup.players || []).findIndex(c => (c.human && c.peer === peer) || (c.peers && c.peers.includes(peer)));
    return (i >= 0 && this.world.players[i]) || null;
  }

  // The side a person's page shows: their own, or the host's for someone who only watches.
  playerOf(peer) {
    return this.seatOf(peer) || this.game.human;
  }

  // A player some person plays (the host or a joiner). The director gives a side's craft to one of them, so
  // teammates pick from each other's craft as well as their own.
  personPlayer(p) {
    if (!p) return false;
    if (p === this.game.human) return true;
    const c = (this.game.setup.players || [])[this.world.players.indexOf(p)];
    return !!(c && c.human);
  }

  hostMessage(from, m) {
    if (!m || typeof m.k !== 'string') return;
    const w = this.world,
      S = this.session;
    if (m.k === 'sh-hello') S.send(from, { k: 'sh-setup', setup: this.setupFor() });
    else if (!WATCHER_MESSAGES.has(m.k) && !this.seatOf(from)) return;
    else if (m.k === 'ss-ready') {
      if (this.peers.has(from)) return;
      this.peers.add(from);
      const r = this.roster();
      S.send(from, { k: 'ss-start', me: this.playerOf(from).id, time: w.time, ...r });
      this.resend();
    } else if (m.k === 'ss-interior') this.boarding.receive(from, m);
    else if (m.k === 'ss-take') {
      const e = this.find(m.id),
        u = leadOf(e),
        p = this.playerOf(from);
      const R = this.remote.get(from),
        mine = !!(R && e && R.ent === e),
        ok = mine || !!(e && u && !u.dead && !e.pilot && e.player.team === p.team);
      if (ok && !mine) this.take(from, e);
      S.send(from, { k: 'ss-took', id: m.id, ok });
    } else if (m.k === 'ss-free') this.free(from);
    else if (m.k === 'ss-pose') {
      const R = this.remote.get(from);
      if (R && R.me.id === m.id && Array.isArray(m.p) && m.p.length >= 7 && m.p.every(Number.isFinite)) R.hear(m.p, +m.t);
    } else if (m.k === 'ss-aim') {
      const R = this.remote.get(from);
      if (!R) return;
      R.target = m.t ? this.find(m.t) : null;
      R.focus = !!m.f;
      R.fireAtWill = m.w !== 0;
    } else if (m.k === 'ss-l') this.remoteLaunch(from, m);
    else if (m.k === 'ss-do') this.remoteDo(from, m);
    else if (m.k === 'ss-board') this.remoteBoard(from, m.i);
    else if (m.k === 'ss-gun') this.remoteSeat(from, m);
    else if (m.k === 'ss-gaim') {
      const G = this.game.spaceShooter?.seats.of(from);
      if (!G) return;
      G.firing = !!m.f;
      G.aim = m.t ? this.find(m.t) : Array.isArray(m.s) && m.s.length === 3 && m.s.every(Number.isFinite) ? spot(m.s[0], m.s[1], m.s[2]) : null;
    } else if (m.k === 'ss-foot') {
      if (m.off) this.feet.delete(from);
      else if ([m.x, m.y, m.f].every(Number.isFinite)) this.feet.set(from, [from, m.x, m.y, m.f, m.a | 0, this.playerOf(from).id, this.peerName(from)]);
    }
  }

  // What another player did with their craft: run on the host, where the battle is.
  remoteDo(peer, m) {
    const R = this.remote.get(peer),
      w = this.world;
    if (m.a === 'resolve') {
      const player = this.playerOf(peer);
      if (!this.game.spaceShooter?.resolveFor(player)) this.session.send(peer, { k: 'ss-why', t: refusalText(this.game.retreat, player) });
      return;
    }
    if (!R || !R.me || R.me.dead) return;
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
    else if (m.a === 'ab' && typeof m.kind === 'string') {
      const at = T || (Array.isArray(m.p) ? { x: +m.p[0], y: +m.p[1] } : undefined);
      w.useAbility(R.ent, m.kind, !!m.on, at);
    } else if (m.a === 'hurt' && m.d > 0) {
      const u = R.me;
      w.damage(u, Math.min(+m.d, (u.maxHealth + (u.maxShield || 0)) * 0.5), { damageType: 'Damage_Default', attacker: null, x: u.x, y: u.y, z: u.z });
    }
  }

  // A player launches from their side's hangar: the craft on a ready pad becomes theirs, sitting on the pad.
  remoteBoard(peer, pad = -1) {
    const w = this.world,
      p = this.playerOf(peer),
      D = this.game.spaceShooter?.director,
      H = D && D.hangarOf(p.team),
      // the pad the player walked to, else the first ready one
      i = !H ? -1 : Number.isInteger(pad) && H.slots[pad] && H.ready(pad) ? pad : H.slots.findIndex((sl, k) => H.ready(k));
    if (i < 0) {
      this.session.send(peer, { k: 'ss-boarded', ok: false });
      return;
    }
    const sl = H.slots[i],
      at = H.padWorld(i),
      q = w.spawn(sl.type, p, at.x, at.y, H.yaw);
    if (!q || !q.isSquad || !q.fighters[0]) {
      this.session.send(peer, { k: 'ss-boarded', ok: false });
      return;
    }
    for (const f of q.fighters) {
      f.z = at.z;
      f.speed = 0;
      f.pitch = 0;
      f.roll = 0;
    }
    H.handoff(i, q.fighters);
    this.take(peer, q);
    this.session.send(peer, { k: 'ss-boarded', ok: true, id: q.id, i });
  }

  // A player asks for a gunner seat on a ship of their side: theirs if it is free.
  remoteSeat(peer, m) {
    const board = this.game.spaceShooter?.seats;
    if (!board) return;
    if (m.off) {
      board.free(peer);
      return;
    }
    const ship = this.find(+m.id),
      key = String(m.key || ''),
      ok = !!(ship && !ship.dead && ship.player && ship.player.team === this.playerOf(peer).team && board.take(ship, key, peer, this.peerName(peer)));
    this.session.send(peer, { k: 'ss-gunok', id: +m.id, key, ok });
  }

  peerName(peer) {
    const cfg = (this.game.setup.players || []).find(c => (c.human && c.peer === peer) || (c.peers && c.peers.includes(peer)));
    return cleanName(this.names.get(peer) || (cfg && cfg.peer === peer && cfg.name), 'Player ' + peer);
  }

  // Who flies which craft (the host's own and every other player's), once a second: every page puts their names on
  // the craft they fly.
  sendPilots() {
    const who = new Map(),
      s = this.game.spaceShooter;
    if (s && s.me && !s.me.dead) who.set(s.me, String(this.cfg.name || 'Host').slice(0, 24));
    for (const [peer, R] of this.remote) if (R.me && !R.me.dead) who.set(R.me, this.peerName(peer));
    this.pilots = who;
    const board = s && s.seats;
    board?.sweep();
    if (!this.peers.size) return;
    const list = [...who].map(([u, name]) => [u.id, name]),
      seats = board ? board.rows() : [];
    const parked = [...this.boarding.members.values()].map(({ fighter }) => [fighter.id, fighter.obj.scale.x]);
    for (const peer of this.peers) this.session.send(peer, { k: 'ss-who', w: list, g: seats, parked });
  }

  // The name of the player flying a craft, or null.
  pilotName(u) {
    if (this.role === 'host') return (this.pilots && this.pilots.get(u)) || null;
    const id = this.hostId(u);
    return (id !== undefined && this.pilotIds && this.pilotIds.get(id)) || null;
  }

  // Everyone on foot in a hangar goes to the other players of that side; the host draws the ones in its own hangar.
  sendCrew() {
    const g = this.game,
      w = this.world,
      s = g.spaceShooter,
      rows = [...this.feet.values()],
      mine = footRow('h', s, g.human.id, String(this.cfg.name || 'Host').slice(0, 24));
    if (mine) rows.push(mine);
    const teamOf = row => w.players.find(p => p.id === row[5])?.team;
    const D = s && s.director;
    this.crew.show(D && D.hangarOf(g.human.team), rows.filter(r => r[0] !== 'h' && teamOf(r) === g.human.team));
    for (const peer of this.peers) {
      const team = this.playerOf(peer).team,
        theirs = rows.filter(r => r[0] !== peer && teamOf(r) === team);
      if (!theirs.length && !this.feetSent?.has(peer)) continue;
      (this.feetSent ||= new Set())[theirs.length ? 'add' : 'delete'](peer);
      const S = this.session;
      (S.sendFast ? S.sendFast.bind(S) : S.send.bind(S))(peer, { k: 'ss-feet', r: theirs });
    }
  }

  // Each player's hangar: what stands on its pads, once a second.
  sendHangars() {
    const D = this.game.spaceShooter?.director;
    if (!D) return;
    for (const peer of this.peers) {
      const team = this.playerOf(peer).team,
        H = D.hangarOf(team);
      if (!H) continue;
      this.session.send(peer, { k: 'ss-hg', st: H.station.id, F: H.F, s: H.slots.map((sl, k) => [sl.type ? sl.type.name : '', H.ready(k) ? 1 : 0]) });
    }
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

  take(peer, e) {
    this.free(peer);
    const w = this.world,
      u = leadOf(e),
      D = this.game.spaceShooter?.director,
      R = new RemotePilot(this, peer, e);
    D?.claim(e);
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
  }

  free(peer) {
    this.boarding.remove(peer);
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

  drop(peer) {
    this.peers.delete(peer);
    this.mapReadyAt.delete(peer);
    this.feet.delete(peer);
    this.game.spaceShooter?.seats.free(peer);
    this.free(peer);
  }

  // A shot another player fired. The host only takes what that craft could fire itself: one of its own weapons'
  // projectiles, with that weapon's damage, range and damage type, from about where the craft is, and no faster than
  // its weapons recharge. Anything else is dropped, so a changed page can't fire other units' weapons or flood the host.
  remoteLaunch(peer, m) {
    const R = this.remote.get(peer),
      w = this.world,
      u = R && R.me;
    if (!u || u.dead || u.id !== m.u || this.boarding.members.has(peer) || typeof m.p !== 'string') return;
    const gun = launchRules(u).get(m.p);
    if (!gun || !spendShot(R, m.p, gun, w.time)) return;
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
    const o = m.o && typeof m.o === 'object' ? m.o : {},
      opts = { range: Math.min(gun.range * 1.2, Number.isFinite(o.range) && o.range > 0 ? o.range : gun.range) };
    if (Number.isFinite(gun.damage)) opts.damage = Math.min(gun.damage, Number.isFinite(o.damage) && o.damage >= 0 ? o.damage : gun.damage);
    if (Number.isFinite(o.mult) && o.mult > 0) opts.mult = Math.min(1, o.mult);
    w.launch(gun.proj, u, tgt, th, P[0], P[1], P[2], gun.types.has(m.d) ? m.d : gun.damageType, 0, opts);
  }

  // Unit rows: every id in order, but only the rows that changed since they were last sent (stations, props and
  // wrecks mostly stand still). A keyframe sends all of them.
  packUnits(U, key) {
    const last = (this.lastU ||= new Map()),
      n = U.length / UNIT,
      ids = new Float32Array(n),
      all = bin(n * ROW),
      bytes = new Uint8Array(all.buffer),
      keep = [];
    for (let i = 0, o = 0; i < n; i++, o += UNIT) {
      const id = U[o];
      ids[i] = id;
      packRow(all, i * ROW, U, o);
      // a squadron's place is its lead fighter's: the page takes it from there
      if (U[o + 1] & 16) bytes.fill(0, i * ROW + 5, i * ROW + 23);
      const row = bytes.subarray(i * ROW, (i + 1) * ROW),
        prev = last.get(id);
      let same = !key && !!prev;
      if (same)
        for (let k = 4; k < ROW; k++)
          if (row[k] !== prev[k]) {
            same = false;
            break;
          }
      if (same) continue;
      last.set(id, row.slice());
      keep.push(i);
    }
    if (key) {
      const live = new Set(ids);
      for (const id of last.keys()) if (!live.has(id)) last.delete(id);
    }
    const out = new Uint8Array(keep.length * ROW);
    keep.forEach((i, k) => out.set(bytes.subarray(i * ROW, (i + 1) * ROW), k * ROW));
    // the list of ids goes again only when units came or went
    const L = this.lastIds;
    let same = !key && !!L && L.length === ids.length;
    if (same)
      for (let i = 0; i < ids.length; i++)
        if (L[i] !== ids[i]) {
          same = false;
          break;
        }
    this.lastIds = ids;
    return { ids: same ? null : ids, rows: out };
  }

  // Shot rows: a shot flying straight is sent when it is new; the page moves it on by its velocity. Homing shots,
  // which turn, are sent every time.
  packShots(S, key) {
    const last = (this.lastS ||= new Map()),
      n = S.length / SHOT_ROW,
      ids = new Float32Array(n),
      rows = [];
    for (let i = 0, o = 0; i < n; i++, o += SHOT_ROW) {
      const id = S[o];
      ids[i] = id;
      const prev = last.get(id);
      if (!key && prev && prev[0] === S[o + 4] && prev[1] === S[o + 5] && prev[2] === S[o + 6] && prev[3] === S[o + 8]) continue;
      last.set(id, [S[o + 4], S[o + 5], S[o + 6], S[o + 8]]);
      rows.push(S.slice(o, o + SHOT_ROW));
    }
    if (key || last.size > n * 2 + 256) {
      const live = new Set(ids);
      for (const id of last.keys()) if (!live.has(id)) last.delete(id);
    }
    const out = new Float32Array(rows.length * SHOT_ROW);
    rows.forEach((r, i) => out.set(r, i * SHOT_ROW));
    return { ids, rows: out };
  }

  // A page that joins needs everything: clear what the recorder thinks the pages already have.
  resend() {
    this.keyNext = true;
    const r = this.rec;
    if (!r) return;
    r.sent.clear();
    r.sentPoints.clear();
    r.sentAbilities.clear();
    r.rosterSignature = '';
  }

  // After each battle step (main.js frame); every NET.every steps the record goes out.
  hostStep() {
    // a craft another player flew that died some way the kill hook did not see
    for (const [peer, R] of this.remote)
      if (!R.me || R.me.dead) {
        this.session.send(peer, { k: 'ss-died', by: 0 });
        this.free(peer);
      }
    for (const R of this.remote.values()) R.fleetStep();
    if (this.steps % NET.hangar === 0) {
      this.sendHangars();
      this.sendPilots();
    }
    if (this.steps % CREW.relay === 0) this.sendCrew();
    this.crew.step(TICK);
    this.boarding.update(TICK);
    this.boarding.tick(TICK, this.steps % NET.every === 0);
    if (!this.rec || ++this.steps % NET.every) return;
    if (!this.peers.size) {
      this.events.length = 0;
      this.spawns.length = 0;
      return;
    }
    const { message } = stepRecord(this.world, this.rec, this.spawns, this.events);
    const key = this.keyNext || ++this.records % NET.key === 0;
    this.keyNext = false;
    const U = this.packUnits(message.units, key),
      S = this.packShots(message.shots, key);
    // players, build queues and pads go again only when they changed; the page keeps the last ones
    const sent = (this.sentLists ||= {});
    for (const f of ['players', 'queues', 'pads']) {
      const j = JSON.stringify(message[f] || []);
      if (!key && sent[f] === j) message[f] = undefined;
      else sent[f] = j;
    }
    const out = {
      k: 'ss-step',
      m: {
        ...message,
        key: key ? 1 : 0,
        ui: U.ids ? enc(U.ids) : '',
        units: encBytes(U.rows),
        si: enc(S.ids),
        shots: enc(S.rows),
        points: enc(message.points),
        abilities: enc(message.abilities)
      }
    };
    if (this.game.over && !this.endSent) {
      this.endSent = true;
      out.end = { winner: this.winner ? this.winner.id : -1 };
    }
    for (const p of this.peers) this.session.send(p, out);
    // the size of a record now and then, for the network diagnostics (game.spaceNet.size)
    if (this.steps % 60 === 0) this.size = JSON.stringify(out).length;
  }

  // ---- client ----

  hookClient() {
    const g = this.game;
    const mirror = SpaceMirror.headless(g);
    mirror.worker = { postMessage: m => this.fromMirror(m), terminate() {} };
    mirror.tick = TICK * NET.every;
    mirror.netOwn = new Set();
    this.mirror = mirror;
    // the host's own events ('net') are played right after their record: a squadron that arrived and split in the
    // same step is on this page by then
    const apply = mirror.apply.bind(mirror);
    mirror.apply = m => {
      const mine = [];
      if (m.events && m.events.length) {
        const rest = [];
        for (const e of m.events) (e[0] === 'net' ? mine : rest).push(e);
        m.events = rest;
      }
      const r = apply(m);
      for (const e of mine) this.netEvent(e[1], e[2]);
      return r;
    };
  }

  fromMirror(m) {
    if (m.k === 'cmd') this.session.send(0, { k: 'ss-cmd', cmd: m.cmd });
  }

  hostId(e) {
    return e ? this.mirror.toW.get(e) : undefined;
  }

  clientMessage(m) {
    if (!m || typeof m.k !== 'string') return;
    const g = this.game,
      s = g.spaceShooter;
    if (m.k === 'ss-interior') this.boarding.apply(m);
    else if (m.k === 'ss-start') this.begin(m);
    else if (m.k === 'ss-step') {
      if (!this.started) return;
      const r = m.m;
      if (r.ui) this.ids = dec(r.ui);
      const keep = (this.lists ||= { players: [], queues: [], pads: [] });
      for (const f of ['players', 'queues', 'pads']) {
        if (r[f] === undefined) r[f] = keep[f];
        else keep[f] = r[f];
      }
      r.units = this.unpackUnits(this.ids || new Float32Array(0), decBytes(r.units), r.key);
      r.shots = this.unpackShots(dec(r.si), dec(r.shots), r.key, r.time);
      for (const f of r.fresh || []) if (!f.missile && !this.looks.has(f.def)) this.looks.set(f.def, f);
      r.points = dec(r.points);
      r.abilities = dec(r.abilities);
      this.mirror.queue.push(r);
      this.mirror.arrivedAt = performance.now();
      if (m.end) this.ended = m.end;
    } else if (m.k === 'ss-took') {
      if (!m.ok && s && this.own === m.id) {
        s.say('That craft is taken', '#ff6a5a', 1.6);
        if (s.ent === this.ownEnt) s.leave();
        this.forget();
      }
    } else if (m.k === 'ss-hit' && s) {
      const t = this.mirror.byW.get(m.t);
      if (t) s.landed(t, m.l, !!m.s, { from: s.me });
    } else if (m.k === 'ss-hurt' && s && s.me) {
      const from = m.f ? this.mirror.byW.get(m.f) : null;
      if (from) s.hurtBy = from;
      s.hurt(m.l, !!m.s, { from, x: m.x, y: m.y, z: m.z });
    } else if (m.k === 'ss-boarded') {
      this.awaitingStationCraft = false;
      if (!m.ok) s?.say('No craft ready in the hangar', '#ff6a5a', 1.6);
      else {
        this.boardId = m.id;
        this.boardSlot = m.i;
        if (this.H && this.H.slots[m.i]) this.H.handoff(m.i, []);
      }
    } else if (m.k === 'ss-hg') this.hangar(m);
    else if (m.k === 'ss-why' && s) s.announce(String(m.t || '').slice(0, 80), 'bad');
    else if (m.k === 'ss-feet' && Array.isArray(m.r)) this.crew.show(this.H, m.r.filter(r => Array.isArray(r)));
    else if (m.k === 'ss-who' && Array.isArray(m.w)) {
      this.boarding.showParked(m.parked || []);
      this.pilotIds = new Map(m.w.filter(r => Array.isArray(r)).map(([id, name]) => [+id, cleanName(name, '')]));
      if (Array.isArray(m.g)) this.seatRows = new Map(m.g.filter(r => Array.isArray(r)).map(([id, key, name]) => [+id + ':' + key, cleanName(name, '')]));
    } else if (m.k === 'ss-gunok' && this.seatWait && this.seatWait.id === m.id && this.seatWait.key === m.key) {
      const W = this.seatWait;
      this.seatWait = null;
      clearTimeout(W.timer);
      W.done(!!m.ok);
    }
    else if (m.k === 'ss-died' && s && s.me) {
      const by = m.by ? this.mirror.byW.get(m.by) : null;
      if (by) s.hurtBy = by;
      this.lose();
    }
  }

  unpackUnits(ids, bytes, key) {
    const cache = (this.cu ||= new Map()),
      D = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let o = 0; o + ROW <= bytes.length; o += ROW) {
      const row = unpackRow(D, o, new Float32Array(UNIT));
      cache.set(row[0], row);
    }
    const out = new Float32Array(ids.length * UNIT),
      mir = this.mirror;
    let n = 0;
    for (const id of ids) {
      const row = cache.get(id);
      if (!row) continue;
      const o = n * UNIT;
      out.set(row, o);
      // a squadron row comes without a place: its lead fighter's
      if (row[1] & 16) {
        const q = mir.byW.get(id),
          f = q && q.fighters && q.fighters.find(x => !x.dead),
          fr = f && cache.get(mir.toW.get(f));
        if (fr) {
          out[o + 2] = fr[2];
          out[o + 3] = fr[3];
          out[o + 4] = fr[4];
          out[o + 5] = fr[5];
        } else if (q) {
          out[o + 2] = q.x;
          out[o + 3] = q.y;
          out[o + 5] = q.heading || 0;
        }
      }
      n++;
    }
    if (key) {
      const live = new Set(ids);
      for (const id of cache.keys()) if (!live.has(id)) cache.delete(id);
    }
    return out.subarray(0, n * UNIT);
  }

  unpackShots(ids, rows, key, time) {
    const cache = (this.cs ||= new Map());
    for (let o = 0; o < rows.length; o += SHOT_ROW) cache.set(rows[o], { row: rows.slice(o, o + SHOT_ROW), t: time });
    const out = new Float32Array(ids.length * SHOT_ROW);
    let n = 0;
    for (const id of ids) {
      const c = cache.get(id);
      if (!c) continue;
      const r = c.row,
        dt = time - c.t;
      if (dt > 0) {
        r[1] += r[4] * dt;
        r[2] += r[5] * dt;
        r[3] += r[6] * dt;
        r[7] += dt;
        c.t = time;
      }
      out.set(r, n * SHOT_ROW);
      n++;
    }
    if (key || cache.size > ids.length * 2 + 256) {
      const live = new Set(ids);
      for (const id of cache.keys()) if (!live.has(id)) cache.delete(id);
    }
    return out.subarray(0, n * SHOT_ROW);
  }

  netEvent(name, a) {
    if (name !== 'split' || !Array.isArray(a)) return;
    const w = this.world,
      mir = this.mirror,
      q = mir.byW.get(a[0]);
    if (!q || !q.isSquad) return;
    for (const [qid, fid] of a[1] || []) {
      if (mir.byW.has(qid)) continue;
      const f = mir.byW.get(fid);
      if (!f || f.dead) continue;
      const from = f.squad || q,
        i = from.fighters.indexOf(f);
      if (i >= 0) from.fighters.splice(i, 1);
      const n = new Squad(w, q.type, q.player, f.x, f.y, f.heading, true);
      n.fighters.push(f);
      f.squad = n;
      f.member = 0;
      n.size = 1;
      n.speed = f.maxSpeed;
      n.sizeClass = f.sizeClass;
      n.carrier = q.carrier;
      n.noAI = true;
      w.squads.push(n);
      mir.match(qid, n);
      (q.split ||= []).push(n);
    }
    q.size = Math.max(1, q.fighters.length);
  }

  // The host's battle as it is when this page joins: match the map's objects, drop what this page made on its own,
  // put down everything else.
  begin(m) {
    if (this.started) return;
    this.started = true;
    const g = this.game,
      w = this.world,
      mir = this.mirror,
      byIndex = new Map();
    for (const u of w.units) if (u.mapIndex !== undefined && !u.squad) byIndex.set(u.mapIndex, u);
    const keep = new Set();
    for (const [hid, mi] of m.map) {
      const u = byIndex.get(mi);
      if (!u) continue;
      mir.match(hid, u);
      keep.add(u);
    }
    for (const q of [...w.squads]) {
      for (const f of [...q.fighters]) if (!f.dead) w.removeUnit(f);
      q.fighters.length = 0;
      q.dead = true;
    }
    for (const u of [...w.units]) if (!keep.has(u) && !u.dead) w.removeUnit(u);
    w.squads = [];
    for (const s of m.list) this.place(s);
    const me = w.players.find(p => p.id === m.me);
    if (me && me !== g.human) {
      g.human = me;
      w.viewer = me;
      if (g.audio) g.audio.human = me;
    }
    w.time = m.time;
  }

  place(s) {
    const w = this.world,
      mir = this.mirror,
      ty = db.type(s.type),
      owner = w.players.find(p => p.id === s.player);
    if (!ty || !owner || mir.byW.has(s.wid)) return;
    const en = w.spawn(ty, owner, s.x, s.y, s.heading, s.flight);
    if (!en) return;
    mir.match(s.wid, en);
    if (en.isSquad && s.fighters) {
      en.fighters.forEach((f, i) => {
        if (s.fighters[i] !== undefined) mir.match(s.fighters[i], f);
      });
      // the host's squadron may have fewer fighters than a new one (losses, single-fighter flights)
      for (const f of en.fighters.slice(s.fighters.length)) w.removeUnit(f);
    }
  }

  // The side's hangar as on the host: the same shell beside the same station, the pads stocked as there.
  hangar(m) {
    const w = this.world,
      s = this.game.spaceShooter,
      D = s && s.director;
    if (!D) return;
    if (!this.H || this.H.gone) {
      const st = this.mirror.byW.get(m.st);
      if (!st || st.dead) return;
      const crafts = [...new Set(m.s.map(x => x[0]).filter(Boolean))].map(n => db.type(n)).filter(Boolean);
      if (!crafts.length) return;
      this.H = new Hangar(w, st, crafts, m.F || 30);
      this.H.order = crafts;
      this.H.crew = [];
      D.hangars = new Map([[this.game.human.team, this.H]]);
    }
    const H = this.H;
    m.s.forEach(([name, ready], i) => {
      const sl = H.slots[i];
      if (!sl) return;
      const have = sl.type ? sl.type.name : '';
      if (have !== name) {
        if (name) {
          const t = db.type(name);
          if (t) H.stock(i, t);
        } else H.clear(i);
      }
      sl.busy = ready || !sl.type ? null : 'host';
    });
  }

  // Shooter hooks on a client: what the player does with the craft goes to the host.
  attach(s) {
    const w = this.world,
      send = (a, x = {}) => {
        if (this.own !== null) this.session.send(0, { k: 'ss-do', a, ...x });
      },
      aim = () => ({ t: s.target && !s.target.dead ? this.hostId(s.target) || 0 : 0, sub: s.sub });
    w.launch = (...a) => this.launch(...a);
    w.damage = (t, amount) => {
      if (t && t === s.me) send('hurt', { d: amount });
    };
    w.useAbility = (e, kind, on, at) => {
      if (e !== s.ent && e !== s.me) return undefined;
      const tid = at && !at.free && this.hostId(at);
      send('ab', { kind, on: !!on, t: tid || 0, p: !tid && at && at.x !== undefined ? [at.x, at.y] : undefined });
      return undefined;
    };
    s.volley = () => {
      const was = s.volleyAt;
      SS.volley.call(s);
      if (s.volleyAt !== was) send('volley', aim());
    };
    s.fleetOrder = kind => {
      SS.fleetOrder.call(s, kind);
      send('fleet', { kind, ...aim() });
    };
    s.countermeasure = () => {
      const was = s.cm;
      SS.countermeasure.call(s);
      if (s.cm > was) send('cm');
    };
    s.applyPower = () => {
      SS.applyPower.call(s);
      send('pow', { p: s.pow.slice() });
    };
    // the hangar on this page mirrors the host's pads: walk it as on the host, and E at a ready craft asks the host
    // for that craft
    s.launch = () => {
      if (s.state === 'deploy' && s.pick && s.pick.isHangar) {
        if (this.H && !this.H.gone) s.startFoot(this.H);
        else s.say('The hangar is not ready yet', '#ff6a5a', 1.6);
        return;
      }
      SS.launch.call(s);
    };
    s.board = i => {
      if (s.foot?.H.ship) return SS.board.call(s, i);
      const H = this.H;
      if (!s.foot || i < 0 || !H || !H.ready(i)) {
        s.tone('empty');
        return;
      }
      if (this.awaitingStationCraft) return;
      this.awaitingStationCraft = true;
      const cam = s.r.camera;
      this.boardCam = { p: cam.position.clone(), q: cam.quaternion.clone() };
      this.session.send(0, { k: 'ss-board', i });
    };
    this.shooter = s;
  }

  // The client's shooter took a craft: ask the host for it and fly it here from now on.
  claim(e) {
    const id = this.hostId(e);
    if (id === undefined) return;
    this.forget();
    this.own = id;
    const u = leadOf(e);
    this.ownEnt = e;
    this.ownUnit = u;
    this.mirror.netOwn.add(u);
    if (u !== e) this.mirror.netOwn.add(e);
    this.session.send(0, { k: 'ss-take', id });
    const s = this.game.spaceShooter;
    if (s && s.pow) this.session.send(0, { k: 'ss-do', a: 'pow', p: s.pow.slice() });
  }

  forget() {
    if (this.ownUnit) this.mirror.netOwn.delete(this.ownUnit);
    if (this.ownEnt) this.mirror.netOwn.delete(this.ownEnt);
    this.own = null;
    this.ownEnt = this.ownUnit = null;
  }

  // The player let go of the craft (back to the deploy screen) or lost it.
  release() {
    if (this.own === null) return;
    this.forget();
    this.session.send(0, { k: 'ss-free' });
  }

  lose() {
    const s = this.game.spaceShooter,
      u = s && s.me;
    this.forget();
    if (u && u === s.me && (s.state === 'fly' || s.foot?.H.ship)) {
      s.died(u);
      if (!u.dead) this.world.removeUnit(u);
    }
  }

  launch(proj, shooter, target, th, x, y, z, damageType, _, opts) {
    const s = this.game.spaceShooter;
    if (!s || shooter !== s.me || this.own === null) return false;
    this.bolt(proj, x, y, z, target, opts);
    const tid = target && !target.free ? this.hostId(target) : 0,
      hi = th && target && target.hardpoints ? target.hardpoints.indexOf(th) + 1 : 0;
    this.session.send(0, {
      k: 'ss-l',
      u: this.hostId(shooter),
      p: proj.name,
      t: tid || 0,
      s: tid ? undefined : [target.x, target.y, target.z || 0],
      h: hi,
      at: [x, y, z],
      d: damageType,
      o: opts ? { range: opts.range, damage: opts.damage, mult: opts.mult } : undefined
    });
    return true;
  }

  // A bolt for the player's own shot, drawn at once on this page; the host's copy of it is not drawn.
  bolt(proj, x, y, z, target, opts) {
    const look = this.looks.get(proj.name);
    if (!look || !target) return;
    let dx = target.x - x,
      dy = target.y - y,
      dz = (target.z || 0) - z;
    const d = Math.hypot(dx, dy, dz) || 1,
      v = look.speed || 1;
    dx /= d;
    dy /= d;
    dz /= d;
    const range = (opts && opts.range) || d * 1.2;
    this.bolts.push({
      id: -++this.boltN,
      def: proj,
      x,
      y,
      z,
      vx: dx * v,
      vy: dy * v,
      vz: dz * v,
      speed: v,
      width: look.width,
      length: look.length,
      r: look.r,
      g: look.g,
      b: look.b,
      missile: false,
      age: 0,
      hidden: false,
      fxs: null,
      fxSeen: 0,
      local: true,
      life: range / v,
      aim: target.free ? null : target
    });
  }

  // After the mirror's frame: move the own bolts, hide the host's copies of them, keep the hangar's hand-offs going.
  afterMirror(real) {
    const w = this.world,
      own = this.hostId(this.game.spaceShooter?.me) || this.lastOwnId || 0;
    if (own) this.lastOwnId = own;
    const B = this.bolts;
    for (let i = B.length - 1; i >= 0; i--) {
      const b = B[i];
      b.x += b.vx * real;
      b.y += b.vy * real;
      b.z += b.vz * real;
      b.age += real;
      const T = b.aim,
        hit = T && !T.dead && (T.x - b.x) ** 2 + (T.y - b.y) ** 2 + ((T.z || 0) - b.z) ** 2 < Math.max(12, T.hitRadius || 0) ** 2;
      if (b.age > b.life || hit) B.splice(i, 1);
    }
    const list = w.projectiles.filter(p => !p.local && !(own && p.from === own && p.def && this.looks.has(p.def.name)));
    for (const b of B) list.push(b);
    w.projectiles = list;
    this.H?.tick(real);
  }

  // Every page frame on a client: fly the own craft on this page's clock and tell the host where it is.
  clientFrame(real) {
    const g = this.game,
      s = g.spaceShooter;
    if (!this.started || !s) return;
    this.crew.step(real);
    this.sendFoot(s);
    this.boarding.update(real);
    if (this.ended && !g.over) {
      g.gameOver(this.world.teams.find(t => t.id === this.ended.winner) || null);
      return;
    }
    if (this.boardId !== undefined && this.boardId !== null) {
      const e = this.mirror.byW.get(this.boardId);
      if (e && !e.dead && (s.state === 'deploy' || s.state === 'foot')) {
        this.boardId = null;
        s.endFoot();
        s.take(e);
        // lift off the pad and out of the hangar mouth, as a craft boarded on the host does
        const H = this.H,
          sl = H && H.slots[this.boardSlot];
        if (sl && s.me) {
          const cam = s.r.camera,
            lz = sl.rest || H.F * 0.2;
          s.home = { H, i: this.boardSlot };
          s.lift = { H, i: this.boardSlot, t: 0, lx: sl.x, ly: sl.y, lz, z0: lz, v: 0, cam0: this.boardCam || { p: cam.position.clone(), q: cam.quaternion.clone() } };
          this.boardCam = null;
        }
      }
    }
    this.unshowOwn();
    const u = s.me;
    if (u && u.dead && u === this.ownUnit) this.lose();
    if (s.me && s.ent && this.ownEnt !== s.ent) this.claim(s.ent);
    if (!s.me && this.own !== null) this.release();
    if (!s.me || this.own === null) return;
    this.acc = Math.min((this.acc || 0) + real, 4 * TICK);
    while (this.acc >= TICK) {
      this.acc -= TICK;
      const before = poseOf(s.me);
      if (s.me.isFighter) s.fighterStep(s.me, TICK);
      else s.shipStep(s.me, TICK);
      if (!s.me) break;
      this.ownSteps = { u: s.me, prev: before, cur: poseOf(s.me) };
      if (s.sq) s.squadStep(s.sq);
    }
    const now = performance.now();
    if (s.me && now - this.poseAt >= NET.pose * 1000) {
      this.poseAt = now;
      const m = s.me;
      const S = this.session;
      (S.sendFast ? S.sendFast.bind(S) : S.send.bind(S))(0, { k: 'ss-pose', id: this.hostId(m), t: Math.round(now), p: [m.x, m.y, m.z || 0, m.heading, m.pitch || 0, m.roll || 0, m.speed || 0] });
      const T = s.target && !s.target.dead ? this.hostId(s.target) || 0 : 0,
        key = T + ':' + (s.focus ? 1 : 0) + ':' + (s.fireAtWill ? 1 : 0);
      if (key !== this.aimKey) {
        this.aimKey = key;
        this.session.send(0, { k: 'ss-aim', t: T, f: s.focus ? 1 : 0, w: s.fireAtWill ? 1 : 0 });
      }
    }
    this.showOwn(this.acc / TICK);
  }

  // The craft this page flies moves in steps of the flight model, 30 a second; like every other craft it is drawn the
  // given part of the way from its previous step to its last one. Its true pose goes back before the next steps.
  showOwn(part) {
    const O = this.ownSteps,
      u = O && O.u;
    if (!u || u.dead || u !== this.game.spaceShooter?.me) return;
    // moved since its last step by something else (a jump, a push): drawn where it is, and the steps go on from there
    const now = poseOf(u);
    if (now.some((v, i) => v !== O.cur[i])) O.prev = O.cur = now;
    const [x0, y0, z0, h0, p0, r0] = O.prev,
      [x1, y1, z1, h1, p1, r1] = O.cur,
      k = 1 - Math.min(1, part);
    // drawn a part of a step behind the true pose, so it never runs ahead of where the flight model has been
    u.x = x1 + (x0 - x1) * k;
    u.y = y1 + (y0 - y1) * k;
    u.z = z1 + (z0 - z1) * k;
    u.heading = h1 + turnBetween(h1, h0) * k;
    u.pitch = p1 + turnBetween(p1, p0) * k;
    u.roll = r1 + turnBetween(r1, r0) * k;
    u.syncObj();
    this.shownOwn = O;
    O.shown = poseOf(u);
  }

  // Each value goes back only where nothing else moved the craft since it was drawn (a lift, a push, a jump).
  unshowOwn() {
    const O = this.shownOwn;
    this.shownOwn = null;
    if (!O || O.u.dead || !O.shown) return;
    const u = O.u,
      [x, y, z, heading, pitch, roll] = O.cur,
      [sx, sy, sz, sh, sp, sr] = O.shown;
    if (u.x === sx) u.x = x;
    if (u.y === sy) u.y = y;
    if ((u.z || 0) === sz) u.z = z;
    if (u.heading === sh) u.heading = heading;
    if ((u.pitch || 0) === sp) u.pitch = pitch;
    if ((u.roll || 0) === sr) u.roll = roll;
  }

  // ---- gunner seats on a client ----

  seatTaken(ship, key) {
    const id = this.hostId(ship);
    return id !== undefined && !!this.seatRows && this.seatRows.has(id + ':' + key);
  }

  requestSeat(ship, key) {
    const id = this.hostId(ship);
    if (id === undefined) return Promise.resolve(false);
    if (this.seatWait) {
      clearTimeout(this.seatWait.timer);
      this.seatWait.done(false);
    }
    return new Promise(done => {
      this.seatWait = { id, key, done, timer: setTimeout(() => this.seatWait?.id === id && (this.seatWait = null, done(false)), NET.seat * 1000) };
      this.session.send(0, { k: 'ss-gun', id, key });
    });
  }

  leaveSeat() {
    this.session.send(0, { k: 'ss-gun', off: 1 });
  }

  // what this page's gunner aims at (a ship, or a free point) and whether they hold the trigger
  sendAim(unit, at, firing) {
    const t = unit ? this.hostId(unit) || 0 : 0,
      r = v => Math.round(v);
    this.session.send(0, { k: 'ss-gaim', t, s: !t && at ? [r(at[0]), r(at[1]), r(at[2])] : null, f: firing ? 1 : 0 });
  }

  // On a client: where this player walks in the hangar, to the host, and once when they stop walking it.
  sendFoot(s) {
    const row = footRow(0, s, 0),
      now = performance.now();
    if (!row) {
      if (this.footSent) this.session.send(0, { k: 'ss-foot', off: 1 });
      this.footSent = false;
      return;
    }
    if (now - (this.footAt || 0) < CREW.every * 1000) return;
    this.footAt = now;
    this.footSent = true;
    const S = this.session;
    (S.sendFast ? S.sendFast.bind(S) : S.send.bind(S))(0, { k: 'ss-foot', x: row[1], y: row[2], f: row[3], a: row[4] });
  }

  dispose() {
    this.boarding.stop();
    this.crew.dispose();
    clearInterval(this.readyTimer);
    this.unhookProto?.();
  }
}
