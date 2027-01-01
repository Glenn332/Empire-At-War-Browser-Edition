// Space Battlefront mode in multiplayer. The host runs the battle as in a single-player game; every other player's
// page mirrors it the way the page mirrors the battle thread (spacemirror.js): the host writes a record of the battle
// (spacerecord.js) and what it showed and sounded, and sends it over the session. Each player flies or captains a
// craft of their own: the client moves it at once on its own page (the flight model is the shooter's own) and sends
// where it is and what it fires; the host puts the craft there, launches its shots and deals all the damage.
import { takeScreens } from './controlscreens.js';
import { shareOf } from './modshare.js';
import { tellSettings } from './settingsview.js';
import { db } from '../gamedata.js';
import { siteOf, spawnedType } from './groundbuildings.js';
import { cleanName } from '../net.js';
import { Squad, placeOnUnit, unitIn } from './sim.js';
import { allowed as presentationEvent } from './spaceauthority.js';
import { SpaceMirror } from './spacemirror.js';
import { SpaceHost, footRow, CREW, SEND_EVERY } from './spacehost.js';
import { SpaceShooter } from './spaceshooter.js';
import { recordFrom } from './pilotrecords.js';
import { leadOf } from './remotepilot.js';
import { CraftDesk } from './craftsales.js';
import { Hangar } from './hangar.js';
import { closedText, leaveWithBattle } from './hotjoin.js';
import { mirrored, wentOverTop } from './unitposes.js';

const SS = SpaceShooter.prototype;

// Client poses go 20 times a second.
const NET = { pose: 1 / 20, ready: 2, seat: 4 };
const TICK = 1 / 30;
// A craft's pose: x, y, z, heading, pitch, roll.
const poseOf = u => [u.x, u.y, u.z || 0, u.heading, u.pitch || 0, u.roll || 0];
const turnBetween = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export class SpaceNet extends SpaceHost {
  poseEvery = NET.pose;

  // Whom the next battle is for as well (nextbattle.js): everyone who is in this one.
  get party() {
    return this;
  }

  async start() {
    this.connect();
    if (this.role === 'host') await this.startHost();
    else {
      const S = this.session,
        share = shareOf(this.game);
      this.hookClient();
      if (this.game.setup.hotjoin) leaveWithBattle(this.game, S);
      this.listen('message', (from, message) => { if (!this.battle.receive(from, message) && !share.receive(from, message)) this.clientMessage(message); });
      this.listen('closed', why => {
        const g = this.game;
        g.spaceShooter?.announce(closedText(S, why), 'bad');
        setTimeout(() => {
          if (!g.over) g.gameOver(null);
        }, 3000);
      });
      this.offs.push(tellSettings(this.game.setup, s => S.send(0, { k: 'ss-own', s })));
      S.send(0, { k: 'ss-ready' });
      this.readyTimer = setInterval(() => {
        if (this.started || this.game.over) clearInterval(this.readyTimer);
        else S.send(0, { k: 'ss-ready' });
      }, NET.ready * 1000);
    }
  }

  // ---- client ----

  // The same on this page, in the same order.
  hearGround({ from, acts, aims }) {
    const { world, game } = this;
    if (!world.ground) return;
    const site = siteOf(world, { isHost: false, prepare: type => game.artFor?.(type), unitOf: id => this.mirror.byW.get(id) || null });
    if (Array.isArray(acts)) for (const [index, act] of acts.entries()) if (from + index === site.acts.length && Array.isArray(act)) site.act(...act);
    if (Array.isArray(aims)) site.takeAims(aims);
  }

  hookClient() {
    const g = this.game;
    const mirror = (this.mirror = this.makeMirror(g));
    mirror.netOwn = new Set();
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

  makeMirror(game) {
    // (the battle to save is the host's)
    game.noSave = true;
    const mirror = SpaceMirror.headless(game);
    mirror.worker = { postMessage: m => this.fromMirror(m), terminate() {} };
    mirror.tick = TICK * SEND_EVERY;
    return mirror;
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
    if (takeScreens(g, s, m) || this.desk?.receive(m) || s?.scoreScreen?.receive(m)) return;
    if (m.k === 'ss-interior') this.boarding.apply(m);
    else if (m.k === 'ss-ground') this.hearGround(m);
    else if (m.k === 'ss-start') this.begin(m);
    else if (m.k === 'ss-took') {
      if (!m.ok && s && this.own === m.id) {
        s.say('That craft is taken', '#ff6a5a', 1.6);
        if (s.ent === this.ownEnt) s.leave();
        this.forget();
      }
    } else if (m.k === 'ss-hit' && s) {
      const t = this.mirror.byW.get(m.t);
      if (t) s.landed(t, m.l, !!m.s, { from: s.me, isLaunched: !!m.m });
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
    else if (m.k === 'ss-chat') this.chat.hear(m);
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
    else if (m.k === 'ss-rearm' && Number.isFinite(m.n)) this.rearmOwn(m.id, m.n);
    else if (m.k === 'ss-unlock' && Array.isArray(m.on) && Array.isArray(m.by)) {
      if (s?.me && (m.on.includes(this.hostId(s.target)) || m.by.includes(this.hostId(s.me)))) s.breakLock();
    } else if (m.k === 'ss-seat') this.seatIn = m.id;
    else if (m.k === 'ss-put' && Array.isArray(m.p) && m.p.length === 7 && m.p.every(Number.isFinite)) this.putOwn(m.id, m.p);
    else if (m.k === 'ss-record' && s) s.sentRecord = recordFrom(m.r);
    else if (m.k === 'ss-boost' && Number.isFinite(m.n)) s?.addBoost(m.n);
    else if (m.k === 'ss-recall') {
      if (s?.me) s.leave();
      else if (s?.state === 'dead') s.openDeploy();
    }
    else if (m.k === 'ss-died' && s && !s.me) {
      this.seatIn = null;
      this.desk?.lost();
    }
    else if (m.k === 'ss-died' && s && s.me) {
      const by = m.by ? this.mirror.byW.get(m.by) : null;
      if (by) s.hurtBy = by;
      this.lose();
    }
  }

  // Missiles from the mode's script: for the craft of this page, or for one it is about to fly.
  rearmOwn(id, number) {
    const s = this.game.spaceShooter;
    if (s?.me && this.ownUnit === s.me && this.hostId(s.me) === id) s.rearm(number);
    else {
      this.rearms ||= [];
      this.rearms.push([id, number]);
    }
  }

  // Sits down in the craft the mode's script has for the person of this page (seating.js), once it is in sight.
  sitDown(s) {
    const craft = this.mirror.byW.get(this.seatIn),
      lead = leadOf(craft);
    if (!lead || lead.hyper || !s.canSit) return;
    this.seatIn = null;
    if (!lead.dead) s.sitIn(craft);
  }

  // The mode's script has put the craft of this page somewhere else (craftplace.js).
  putOwn(id, [x, y, z, heading, pitch, roll, speed]) {
    const unit = this.ownUnit;
    if (!unit || unit.dead || this.hostId(unit) !== id) return;
    this.unshowOwn();
    this.ownSteps = null;
    Object.assign(unit, { x, y, z, heading, pitch, roll, speed });
    unit.syncObj();
    this.game.spaceShooter?.wasPut(unit);
  }

  correctPosition(id, [x, y, z]) {
    const unit = this.ownUnit;
    if (!unit || unit.dead || this.hostId(unit) !== id) return;
    this.unshowOwn();
    this.ownSteps = null;
    unit.x += x;
    unit.y += y;
    unit.z = (unit.z || 0) + z;
  }

  receiveBattle(snapshot, events) {
    if (!this.started) throw new Error('Waiting for space roster');
    const fresh = snapshot.fresh.filter(shot => !this.mirror.shots.has(shot.id));
    this.learnLooks(fresh);
    const units = snapshot.units.map(value => value === null ? NaN : value);
    const effects = events.filter(event => presentationEvent(event) ||
      (event[0] === 'net' && ['split', 'end'].includes(event[1]) && Array.isArray(event[2])));
    this.mirror.queue.push({ ...snapshot, units, fresh, events: effects });
    this.mirror.arrivedAt = performance.now();
  }

  // How the bolts of each kind look, from the first of them, for the player's own (bolt).
  learnLooks(shots) {
    for (const shot of shots) if (!shot.missile && !this.looks.has(shot.def)) this.looks.set(shot.def, shot);
  }

  netEvent(name, a) {
    if (name === 'end') { this.ended = { winner: a[0] }; return; }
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
      ty = spawnedType(w, s),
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
    this.attachFlight(s);
    this.attachDeck(s);
    this.shooter = s;
  }

  // What the pilot does with the craft. s.world is the battle as that pilot has it.
  attachFlight(s) {
    const w = s.world,
      send = (a, x = {}) => {
        if (this.own !== null) this.session.send(0, { k: 'ss-do', a, u: this.hostId(this.ownUnit), ...x });
      },
      aim = () => ({ t: s.target && !s.target.dead ? this.hostId(s.target) || 0 : 0, sub: s.sub });
    w.launch = (...a) => this.launch(...a);
    w.tellKey = n => send('key', { n });
    w.damage = (t, amount) => {
      if (t && t === s.me) send('hurt', { d: amount });
    };
    // what ends the craft on this page, such as leaving the battle area, is for the battle to do
    const { kill } = w;
    w.kill = (unit, ...by) => {
      if (unit !== s.me) return kill.call(w, unit, ...by);
      this.hasLeftArea = s.oobKill;
      send('end');
      return undefined;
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
    s.wingChanged = () => send('wing', { w: s.wingOrders.rows() });
    s.applyPower = () => {
      SS.applyPower.call(s);
      send('pow', { p: s.pow.slice() });
    };
  }

  // How the pilot comes by a craft.
  attachDeck(s) {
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
    this.desk = s.offers.buyer = new CraftDesk(this, s);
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
    const s = this.game.spaceShooter,
      unitId = this.hostId(u),
      rearms = this.rearms || [];
    this.rearms = rearms.filter(([craft]) => craft !== unitId);
    for (const [craft, number] of rearms) if (craft === unitId) s?.rearm(number);
    if (s && s.pow) this.session.send(0, { k: 'ss-do', a: 'pow', u: unitId, p: s.pow.slice() });
    if (s?.control.Wing_Orders) s.wingChanged();
  }

  // The time of a pose in milliseconds.
  poseTime(now) {
    return now;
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
    const id = this.own;
    this.forget();
    this.session.send(0, { k: 'ss-free', id });
  }

  lose() {
    const s = this.game.spaceShooter,
      u = s && s.me;
    this.forget();
    if (u && u === s.me && (s.state === 'fly' || s.foot?.H.ship)) {
      s.oobKill = !!this.hasLeftArea;
      s.died(u);
      s.oobKill = this.hasLeftArea = false;
      if (!u.dead) this.world.removeUnit(u);
    }
  }

  launch(proj, shooter, target, th, x, y, z, damageType, inaccuracy, opts) {
    const s = this.game.spaceShooter;
    if (!s || shooter !== s.me || this.own === null) return false;
    this.bolt(proj, x, y, z, target, opts, shooter);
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
      // the turret and barrel it left
      g: opts?.turret ? [opts.turret.index, opts.turret.barrel] : undefined,
      d: damageType,
      // a gun that aims itself scatters by its own inaccuracy, the pilot's aim does not
      i: inaccuracy ? 1 : 0,
      o: opts ? { range: opts.range, damage: opts.damage, mult: opts.mult, strong: opts.alternate ? opts.size : undefined } : undefined
    });
    return true;
  }

  // A bolt for the player's own shot, drawn at once on this page; the host's copy of it is not drawn.
  bolt(proj, x, y, z, target, opts, shooter) {
    const look = this.looks.get(proj.name);
    if (!look || !target) return;
    // (from a turret it goes the way the barrel points)
    const goal = opts?.turret?.point || target;
    let dx = goal.x - x,
      dy = goal.y - y,
      dz = (goal.z || 0) - z;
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
      width: look.width * (opts?.size || 1),
      length: look.length * (opts?.size || 1),
      r: look.r,
      g: look.g,
      b: look.b,
      missile: false,
      age: 0,
      hidden: false,
      fxs: null,
      fxSeen: 0,
      style: null,
      track: null,
      look: null,
      local: true,
      life: range / v,
      aim: target.free ? null : target,
      leaves: opts?.turret ? { unit: shooter, at: unitIn(shooter, x - shooter.x, y - shooter.y, z - (shooter.z || 0), { x: 0, y: 0, z: 0 }) } : null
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
      if (b.leaves) {
        // first seen at the end of the barrel, with the craft where it is drawn now
        const { unit, at } = b.leaves;
        b.leaves = null;
        if (!unit.dead) placeOnUnit(unit, at.x, at.y, at.z, b);
        continue;
      }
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
    const passed = g.paused ? 0 : real * (g.speed || 1);
    this.crew.step(passed);
    this.world.ground?.follow(this.world.time);
    this.world.ground?.site?.step(passed);
    this.sendFoot(s);
    this.boarding.update(passed);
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
    if (this.seatIn) this.sitDown(s);
    if (s.me && s.ent && this.ownEnt !== s.ent) this.claim(s.ent);
    if (!s.me && this.own !== null) this.release();
    if (!s.me || this.own === null) return;
    this.acc = Math.min((this.acc || 0) + passed, 4 * Math.max(1, g.speed || 1) * TICK);
    while (this.acc >= TICK) {
      this.acc -= TICK;
      this.flown = (this.flown || 0) + TICK;
      const before = poseOf(s.me);
      if (s.me.isFighter) s.fighterStep(s.me, TICK);
      else s.shipStep(s.me, TICK);
      if (!s.me) break;
      this.ownSteps = { u: s.me, prev: before, cur: poseOf(s.me) };
      if (s.sq) s.squadStep(s.sq);
    }
    const now = performance.now();
    if (s.me && now - this.poseAt >= this.poseEvery * 1000) {
      this.poseAt = now;
      const m = s.me;
      const S = this.session;
      (S.sendFast ? S.sendFast.bind(S) : S.send.bind(S))(0, {
        k: 'ss-pose',
        revision: this.battle.revision,
        id: this.hostId(m),
        t: Math.round(this.poseTime(now)),
        p: [m.x, m.y, m.z || 0, m.heading, m.pitch || 0, m.roll || 0, m.speed || 0],
        a: m.isFighter ? s.selfAimed?.held() : undefined
      });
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
    const [x0, y0, z0, ...before] = O.prev,
      [x1, y1, z1, h1, p1, r1] = O.cur,
      [h0, p0, r0] = wentOverTop(...before, h1, p1, r1) ? mirrored(...before) : before,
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
    this.battle?.close();
    this.crew.dispose();
    for (const off of this.offs) off();
    clearInterval(this.readyTimer);
    this.unhookProto?.();
  }
}
