// Space Battlefront mode in multiplayer. The host runs the battle as in a single-player game; every other player's
// page mirrors it the way the page mirrors the battle thread (spacemirror.js): the host writes a record of the battle
// (spacerecord.js) and what it showed and sounded, and sends it over the session. Each player flies or captains a
// craft of their own: the client moves it at once on its own page (the flight model is the shooter's own) and sends
// where it is and what it fires; the host puts the craft there, launches its shots and deals all the damage.
import { db } from '../gamedata.js';
import { NetSession } from '../net.js';
import { Unit } from './sim.js';
import { SpaceRecorder, UNIT } from './spacerecord.js';
import { plain, stepRecord } from './spacebattlehooks.js';
import { SpaceMirror } from './spacemirror.js';

// The battle steps 30 times a second; the host sends every second step. Client poses go 20 times a second.
const NET = { every: 2, pose: 1 / 20, ready: 2 };
const TICK = 1 / 30;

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
    this.target = null;
    this.focus = true;
    this.fireAtWill = true;
    this.out = { x: 0, y: 0, z: 0, v: 0, k: 1, fire: null };
  }

  place(u, dt) {
    const p = this.pose;
    if (!p) return;
    const k = Math.min(1, dt * 18);
    u.x += (p[0] - u.x) * k;
    u.y += (p[1] - u.y) * k;
    u.z = (u.z || 0) + (p[2] - (u.z || 0)) * k;
    u.heading = wrap(u.heading + wrap(p[3] - u.heading) * k);
    u.pitch = p[4];
    u.roll = p[5];
    u.speed = p[6];
    if (!u.isFighter) u.view = { heading: u.heading, pitch: p[4], roll: p[5] };
    u.syncObj();
  }

  fighterStep(u, dt) {
    if (u === this.me) this.place(u, dt);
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
}

export class SpaceNet {
  constructor(game, cfg) {
    this.game = game;
    this.world = game.world;
    this.cfg = cfg;
    this.role = cfg.role;
    this.peers = new Set();
    this.names = new Map();
    this.remote = new Map();
    this.steps = 0;
    this.events = [];
    this.spawns = [];
    this.full = false;
    this.poseAt = 0;
    this.own = null;
    this.sentBytes = 0;
  }

  async start() {
    const S = (this.session = this.cfg.session || new NetSession());
    if (this.role === 'host') {
      if (!this.cfg.session) await S.connect(this.cfg.room, { host: true, name: this.cfg.name || 'Host' });
      this.hookHost();
      S.on('message', (from, m) => this.hostMessage(from, m));
      S.on('join', (p, name) => this.names.set(p, String(name || 'Player ' + p).slice(0, 24)));
      S.on('leave', p => this.drop(p));
    } else {
      this.hookClient();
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
    return JSON.parse(JSON.stringify({ ...rest, benchmark: 0, spaceShooter: true }));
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
      fighters: en.isSquad ? en.fighters.map(f => f.id) : null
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

  playerOf(peer) {
    const g = this.game,
      w = this.world,
      i = (g.setup.players || []).findIndex(c => c.human && (c.peer === peer || (c.peers && c.peers.includes(peer))));
    return (i >= 0 && w.players[i]) || g.human;
  }

  hostMessage(from, m) {
    if (!m || typeof m.k !== 'string') return;
    const w = this.world,
      S = this.session;
    if (m.k === 'sh-hello') S.send(from, { k: 'sh-setup', setup: this.setupFor() });
    else if (m.k === 'ss-ready') {
      if (this.peers.has(from)) return;
      this.peers.add(from);
      const r = this.roster();
      S.send(from, { k: 'ss-start', me: this.playerOf(from).id, time: w.time, ...r });
      this.resend();
    } else if (m.k === 'ss-take') {
      const e = this.find(m.id),
        u = leadOf(e),
        p = this.playerOf(from);
      const ok = !!(e && u && !u.dead && !e.pilot && e.player.team === p.team);
      if (ok) this.take(from, e);
      S.send(from, { k: 'ss-took', id: m.id, ok });
    } else if (m.k === 'ss-free') this.free(from);
    else if (m.k === 'ss-pose') {
      const R = this.remote.get(from);
      if (R && R.me.id === m.id && Array.isArray(m.p)) R.pose = m.p;
    } else if (m.k === 'ss-aim') {
      const R = this.remote.get(from);
      if (!R) return;
      R.target = m.t ? this.find(m.t) : null;
      R.focus = !!m.f;
      R.fireAtWill = m.w !== 0;
    } else if (m.k === 'ss-l') this.remoteLaunch(from, m);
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
    const R = this.remote.get(peer);
    if (!R) return;
    this.remote.delete(peer);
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
    this.free(peer);
  }

  remoteLaunch(peer, m) {
    const R = this.remote.get(peer),
      w = this.world,
      u = R && R.me;
    if (!u || u.dead || u.id !== m.u) return;
    const proj = db.type(m.p);
    if (!proj) return;
    let tgt = null;
    if (m.t) tgt = this.find(m.t);
    else if (m.s) tgt = spot(m.s[0], m.s[1], m.s[2]);
    if (!tgt) return;
    const th = m.h && tgt.hardpoints ? tgt.hardpoints[m.h - 1] || null : null,
      P = m.at || [u.x, u.y, u.z || 0];
    w.launch(proj, u, tgt, th, P[0], P[1], P[2], m.d, 0, m.o || {});
  }

  // A page that joins needs everything: clear what the recorder thinks the pages already have.
  resend() {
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
    if (!this.rec || ++this.steps % NET.every) return;
    if (!this.peers.size) {
      this.events.length = 0;
      this.spawns.length = 0;
      return;
    }
    const { message } = stepRecord(this.world, this.rec, this.spawns, this.events);
    const out = {
      k: 'ss-step',
      m: {
        ...message,
        units: enc(message.units),
        shots: enc(message.shots),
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
    if (m.k === 'ss-start') this.begin(m);
    else if (m.k === 'ss-step') {
      if (!this.started) return;
      const r = m.m;
      r.units = dec(r.units);
      r.shots = dec(r.shots);
      r.points = dec(r.points);
      r.abilities = dec(r.abilities);
      this.mirror.queue.push(r);
      this.mirror.arrivedAt = performance.now();
      if (m.end) this.ended = m.end;
    } else if (m.k === 'ss-took') {
      if (!m.ok && s && this.own === m.id) {
        s.say('That craft is taken', '#ff6a5a', 1.6);
        this.forget();
      }
    } else if (m.k === 'ss-hit' && s) {
      const t = this.mirror.byW.get(m.t);
      if (t) s.landed(t, m.l, !!m.s, { from: s.me });
    } else if (m.k === 'ss-hurt' && s && s.me) {
      const from = m.f ? this.mirror.byW.get(m.f) : null;
      if (from) s.hurtBy = from;
      s.hurt(m.l, !!m.s, { from, x: m.x, y: m.y, z: m.z });
    } else if (m.k === 'ss-died' && s && s.me) {
      const by = m.by ? this.mirror.byW.get(m.by) : null;
      if (by) s.hurtBy = by;
      this.lose();
    }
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
    for (const q of [...w.squads]) if (!q.dead) for (const f of [...q.fighters]) if (!f.dead) w.removeUnit(f);
    for (const u of [...w.units]) if (!keep.has(u) && !u.dead) w.removeUnit(u);
    w.squads = w.squads.filter(q => !q.dead && q.fighters.length);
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
    const en = w.spawn(ty, owner, s.x, s.y, s.heading);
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
    if (u && u === s.me && s.state === 'fly') {
      s.died(u);
      if (!u.dead) this.world.removeUnit(u);
    }
  }

  launch(proj, shooter, target, th, x, y, z, damageType, _, opts) {
    const s = this.game.spaceShooter;
    if (!s || shooter !== s.me || this.own === null) return false;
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

  // Every page frame on a client: fly the own craft on this page's clock and tell the host where it is.
  clientFrame(real) {
    const g = this.game,
      s = g.spaceShooter;
    if (!this.started || !s) return;
    if (this.ended && !g.over) {
      g.gameOver(this.world.teams.find(t => t.id === this.ended.winner) || null);
      return;
    }
    const u = s.me;
    if (u && u.dead && u === this.ownUnit) this.lose();
    if (s.me && s.ent && this.ownEnt !== s.ent) this.claim(s.ent);
    if (!s.me && this.own !== null) this.release();
    if (!s.me || this.own === null) return;
    this.acc = Math.min((this.acc || 0) + real, 4 * TICK);
    while (this.acc >= TICK) {
      this.acc -= TICK;
      if (s.me.isFighter) s.fighterStep(s.me, TICK);
      else s.shipStep(s.me, TICK);
      if (!s.me) break;
      if (s.sq) s.squadStep(s.sq);
    }
    const now = performance.now();
    if (s.me && now - this.poseAt >= NET.pose * 1000) {
      this.poseAt = now;
      const m = s.me;
      const S = this.session;
      (S.sendFast ? S.sendFast.bind(S) : S.send.bind(S))(0, { k: 'ss-pose', id: this.hostId(m), p: [m.x, m.y, m.z || 0, m.heading, m.pitch || 0, m.roll || 0, m.speed || 0] });
      const T = s.target && !s.target.dead ? this.hostId(s.target) || 0 : 0,
        key = T + ':' + (s.focus ? 1 : 0) + ':' + (s.fireAtWill ? 1 : 0);
      if (key !== this.aimKey) {
        this.aimKey = key;
        this.session.send(0, { k: 'ss-aim', t: T, f: s.focus ? 1 : 0, w: s.fireAtWill ? 1 : 0 });
      }
    }
  }

  dispose() {
    clearInterval(this.readyTimer);
    this.unhookProto?.();
  }
}
