// Space Battlefront mode in multiplayer. The host runs the battle as in a single-player game; every other player's
// page mirrors it the way the page mirrors the battle thread (spacemirror.js): the host writes a record of the battle
// (spacerecord.js) and what it showed and sounded, and sends it over the session. Each player flies or captains a
// craft of their own: the client moves it at once on its own page (the flight model is the shooter's own) and sends
// where it is and what it fires; the host puts the craft there, launches its shots and deals all the damage.
import { ScreenSender, takeScreens, NO_SCREENS } from './controlscreens.js';
import { shareOf } from './modshare.js';
import { readTold, tellSettings } from './settingsview.js';
import { controlRulesOf } from './controlrules.js';
import { BoardingNet } from './boardingnet.js';
import { BattleChat } from './battlechat.js';
import { isMissile } from './craftcommander.js';
import { db } from '../gamedata.js';
import { siteOf, spawnedType } from './groundbuildings.js';
import { NetSession, cleanName } from '../net.js';
import { Unit, Squad } from './sim.js';
import { BattlefrontStream } from './battlefrontstream.js';
import { SpaceState, allowed as presentationEvent } from './spaceauthority.js';
import { SpaceRecorder } from './spacerecord.js';
import { plain, stepRecord } from './spacebattlehooks.js';
import { SpaceMirror } from './spacemirror.js';
import { SpaceShooter, FOOT } from './spaceshooter.js';
import { hearPeerKey } from './ownkeys.js';
import { PilotHost, leadOf, spot } from './remotepilot.js';
import { refusalText } from './battlefrontresolve.js';
import { CraftDesk, CraftSales } from './craftsales.js';
import { Hangar, Walker, crewOf } from './hangar.js';
import { HotJoin, battlefrontBinding, leaveWithBattle, connectDropIn } from './hotjoin.js';
import { ownText } from '../ownlabels.js';

const SS = SpaceShooter.prototype;

// The battle steps 30 times a second; the host sends every second step. Client poses go 20 times a second.
const NET = { every: 2, pose: 1 / 20, ready: 2, hangar: 30, seat: 4 };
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



// What someone without a seat may still send: asking for the battle, and letting go of a craft.
const WATCHER_MESSAGES = new Set(['ss-ready', 'ss-free']);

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

export class SpaceNet extends PilotHost {
  constructor(game, cfg) {
    super();
    this.game = game;
    this.world = game.world;
    this.cfg = cfg;
    this.role = cfg.role;
    this.peers = new Set();
    this.mapReadyAt = new Map();
    this.names = new Map(cfg.names || []);
    // the host's: who left, and the own settings of players who joined, by the player they have a seat as (settingsview.js)
    this.gone = new Set();
    this.toldSettings = new Map();
    // the same by the page that told them, for players several people share
    this.toldByPeer = new Map();
    this.feet = new Map();
    this.crew = new HangarCrew(this.world);
    this.boarding = new BoardingNet(this, new HangarCrew(this.world), FOOT);
    this.chat = new BattleChat(this);
    this.remote = new Map();
    // buying craft: the accounts on the host, the desk on the other pages
    this.sales = null;
    this.desk = null;
    this.steps = 0;
    this.events = [];
    this.spawns = [];
    this.poseAt = 0;
    this.own = null;
    this.looks = new Map();
    this.bolts = [];
    this.boltN = 0;
    this.offs = [];
    // of a battle over land: how much of what was done to its ground the others know, and whom its guns followed then
    this.groundSent = 0;
    this.groundAims = '';
  }

  async start() {
    const S = (this.session = this.cfg.session || new NetSession());
    const state = (this.battleState = new SpaceState([]));
    state.apply = (snapshot, events) => this.receiveBattle(snapshot, events);
    this.battle = new BattlefrontStream(this, state);
    const share = shareOf(this.game);
    share.connect({ host: this.role === 'host', seat: peer => this.seatOf(peer)?.id, send: (peer, message) => S.send(peer, message) });
    if (this.role === 'host') {
      // (the room goes on with the next battle, so its players are seated in the one that is on)
      if (this.cfg.room) S.seatDropIn = peer => this.seatDropIn(peer);
      if (!this.cfg.session) await connectDropIn(S, this.cfg.room, this.cfg.name || 'Host', peer => S.seatDropIn(peer));
      this.hookHost();
      this.listen('message', (from, message) => { if (!this.battle.receive(from, message) && !share.receive(from, message)) this.hostMessage(from, message); });
      this.listen('join', (p, name) => this.names.set(p, cleanName(name, 'Player ' + p)));
      this.listen('leave', p => this.drop(p));
      if (this.cfg.hot) this.hot = HotJoin.for(this.game, S, this.cfg.hot, battlefrontBinding(this));
    } else {
      this.hookClient();
      if (this.game.setup.hotjoin) leaveWithBattle(this.game, S);
      this.listen('message', (from, message) => { if (!this.battle.receive(from, message) && !share.receive(from, message)) this.clientMessage(message); });
      this.listen('closed', () => {
        const g = this.game;
        g.spaceShooter?.announce(ownText('The host left the game'), 'bad');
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

  // Until this battle makes room for the next one on the same connection.
  listen(event, handler) {
    this.offs.push(this.session.on(event, handler));
  }

  seatDropIn(peer) {
    const p = this.game.setup.players?.[this.world.players.indexOf(this.game.human)];
    if (p && !p.peers?.includes(peer)) p.peers = [...(p.peers || []), peer];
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

  showScene(player, scene) {
    if (this.role !== 'host') return;
    this.screens?.scene(this.peers, player, scene);
    this.sales.shelter(scene.length);
    if (scene.letsGo) this.letGo(player);
  }

  cutScene(player, shot) {
    if (this.role === 'host') this.screens?.cut(this.peers, player, shot);
  }

  speak(player, occasion) {
    if (this.role === 'host') this.screens?.speak(this.peers, player, occasion);
  }

  announce(player, text, tone, detail) {
    if (this.role === 'host') this.screens?.announce(this.peers, player, text, tone, detail);
  }

  hookHost() {
    this.screens = new ScreenSender(this.world.controlScreens || NO_SCREENS, (peer, message) => this.session.send(peer, message), this.world.controlRules);
    this.sales = new CraftSales(this);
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
      if (lost > 0 && fp && t !== from) this.sales.hit(fp.peer, t);
      if (lost > 0 && fp && t !== from) this.session.send(fp.peer, { k: 'ss-hit', t: t.id, l: lost, s: sh > 0 ? 1 : 0, m: o.proj && isMissile(o.proj) ? 1 : 0 });
      if (lost > 0 && tp) this.session.send(tp.peer, { k: 'ss-hurt', l: lost, s: sh > 0 ? 1 : 0, f: from ? from.id : 0, x: o && o.x, y: o && o.y, z: o && o.z });
      return r;
    };
    const kill = w.kill;
    w.kill = (u, a) => {
      const was = !u.dead,
        P = u.pilot && u.pilot.isRemote ? u.pilot : null,
        r = kill.call(w, u, a);
      if (was && u.dead) {
        this.sales.lost(u);
        if (P && P.me === u) {
          this.mapReadyAt.set(P.peer, performance.now() + controlRulesOf(w).respawnDelayOf(u.player.id) * 1000);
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
      flight: en.isSquad && this.world.conquestFleet ? { firstMember: en.fighters[0]?.member, flightSize: en.fighters.length } : en.scriptOrders ? { scriptOrders: true, asShip: en.asShip, ...(en.building ? { building: en.building } : {}) } : undefined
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
      this.gone.delete(from);
      this.battle.connect(from);
      const r = this.roster();
      this.sendGround([from], 0);
      S.send(from, { k: 'ss-start', me: this.playerOf(from).id, time: w.time, ...r });
      this.screens.join(from);
      this.sales.join(from);
      shareOf(this.game).join(from);
      this.resend();
    } else if (m.k === 'ss-interior') this.boarding.receive(from, m);
    else if (m.k === 'ss-take') {
      const e = this.find(m.id),
        u = leadOf(e),
        p = this.playerOf(from);
      const R = this.remote.get(from),
        mine = !!(R && e && R.ent === e),
        ok = mine || !!(e && u && !u.dead && !e.pilot && !this.sales.sellsTo(from) && e.player.team === p.team && controlRulesOf(w).allowsCraft(e));
      if (ok && !mine) this.take(from, e);
      S.send(from, { k: 'ss-took', id: m.id, ok });
    } else if (m.k === 'ss-buy') this.sales.ask(from, m);
    else if (m.k === 'ss-own') this.hearSettings(from, readTold(m.s));
    else if (m.k === 'ss-vote') this.game.spaceShooter?.scoreScreen?.next.countVote(from, m.i);
    else if (m.k === 'ss-chat') this.chat.receive(from, m);
    else if (m.k === 'ss-free') this.free(from);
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
      ok = !!(controlRulesOf(this.world).allows('Gunner') && ship && !ship.dead && ship.player && ship.player.team === this.playerOf(peer).team && board.take(ship, key, peer, this.peerName(peer)));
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

  hearSettings(peer, settings) {
    this.toldSettings.set(this.seatOf(peer).id, settings);
    this.toldByPeer.set(peer, settings);
  }

  // The craft of the players who see a scene are nobody's from now on; their own pages let go of them as well.
  letGo(player) {
    const team = this.world.players.find(({ id }) => id === player)?.team;
    for (const peer of this.peers) {
      if (team && this.playerOf(peer).team !== team) continue;
      this.sales.letGo(peer);
      this.free(peer);
    }
  }

  claimed(e) {
    this.game.spaceShooter?.director?.claim(e);
  }

  fired(peer) {
    this.sales.fired(peer);
  }

  parks(peer, u) {
    return this.boarding.park(peer, u);
  }

  free(peer) {
    this.boarding.remove(peer);
    super.free(peer);
  }

  remoteLaunch(peer, m) {
    if (!this.boarding.members.has(peer)) super.remoteLaunch(peer, m);
  }

  remoteDo(peer, m) {
    if (m.a === 'resolve') {
      const player = this.playerOf(peer);
      if (!this.game.spaceShooter?.resolveFor(player)) this.session.send(peer, { k: 'ss-why', t: refusalText(this.game.retreat, player) });
    } else if (m.a === 'key') hearPeerKey(this.game, this.remote.get(peer), this.playerOf(peer), String(m.n), peer);
    else super.remoteDo(peer, m);
  }

  // A player who joined leaves their craft for the deploy screen, on the word of the battle's script.
  recall(peer) {
    if (this.remote.get(peer)?.me) this.session.send(peer, { k: 'ss-recall' });
  }

  drop(peer) {
    this.peers.delete(peer);
    this.gone.add(peer);
    // a player may leave before the battle is set up
    this.sales?.leave(peer);
    shareOf(this.game).leave(peer);
    this.mapReadyAt.delete(peer);
    this.feet.delete(peer);
    this.toldByPeer.delete(peer);
    this.game.spaceShooter?.scoreScreen?.next.forget(peer);
    this.game.spaceShooter?.seats.free(peer);
    this.free(peer);
  }

  resend() {
    const r = this.rec;
    if (!r) return;
    r.sent.clear();
    r.sentPoints.clear();
    r.sentAbilities.clear();
    r.rosterSignature = '';
  }

  // Record both player-controlled craft and the fleet on the host clock.
  hostStep() {
    this.screens?.step(this.peers);
    this.sales.step(this.peers);
    // a craft another player flew that died some way the kill hook did not see
    for (const [peer, R] of this.remote)
      if (!R.me || R.me.dead) {
        this.session.send(peer, { k: 'ss-died', by: 0 });
        this.free(peer);
      }
    for (const R of this.remote.values()) R.fleetStep();
    this.shareGround();
    if (this.steps % NET.hangar === 0) {
      this.sendHangars();
      this.sendPilots();
    }
    if (this.steps % CREW.relay === 0) this.sendCrew();
    this.crew.step(TICK);
    this.boarding.update(TICK);
    this.boarding.tick(TICK, this.steps % NET.every === 0);
    if (!this.rec || (++this.steps % NET.every && !this.game.over)) return;
    if (!this.peers.size) {
      this.events.length = 0;
      this.spawns.length = 0;
      return;
    }
    const { message } = stepRecord(this.world, this.rec, this.spawns, this.events);
    this.battleState.update(message);
    if (this.game.over && !this.endSent) {
      this.endSent = true;
      message.events.push(['net', 'end', [this.winner ? this.winner.id : -1]]);
    }
    this.battle.publish(message.events);
  }

  // What was done to the ground of a battle over land since the last step, and whom its guns follow.
  shareGround() {
    const site = this.world.ground?.site;
    if (!site) return;
    if (site.acts.length > this.groundSent) this.sendGround(this.peers, this.groundSent);
    this.groundSent = site.acts.length;
    const aims = site.aims(),
      key = aims.join();
    if (key === this.groundAims) return;
    this.groundAims = key;
    for (const peer of this.peers) this.session.send(peer, { k: 'ss-ground', aims });
  }

  // from: the first act to tell of; a page that joins gets them all.
  sendGround(peers, from) {
    const site = this.world.ground?.site;
    if (site) for (const peer of peers) this.session.send(peer, { k: 'ss-ground', from, acts: site.acts.slice(from), aims: site.aims() });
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
    else if (m.k === 'ss-recall') s?.leave();
    else if (m.k === 'ss-died' && s && !s.me) this.desk?.lost();
    else if (m.k === 'ss-died' && s && s.me) {
      const by = m.by ? this.mirror.byW.get(m.by) : null;
      if (by) s.hurtBy = by;
      this.lose();
    }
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
    for (const shot of fresh) if (!shot.missile && !this.looks.has(shot.def)) this.looks.set(shot.def, shot);
    const units = snapshot.units.map(value => value === null ? NaN : value);
    const effects = events.filter(event => presentationEvent(event) ||
      (event[0] === 'net' && ['split', 'end'].includes(event[1]) && Array.isArray(event[2])));
    this.mirror.queue.push({ ...snapshot, units, fresh, events: effects });
    this.mirror.arrivedAt = performance.now();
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
        if (this.own !== null) this.session.send(0, { k: 'ss-do', a, ...x });
      },
      aim = () => ({ t: s.target && !s.target.dead ? this.hostId(s.target) || 0 : 0, sub: s.sub });
    w.launch = (...a) => this.launch(...a);
    w.tellKey = n => send('key', { n });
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
    const s = this.game.spaceShooter;
    if (s && s.pow) this.session.send(0, { k: 'ss-do', a: 'pow', p: s.pow.slice() });
    if (s?.control.Wing_Orders) s.wingChanged();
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

  launch(proj, shooter, target, th, x, y, z, damageType, inaccuracy, opts) {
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
      // a gun that aims itself scatters by its own inaccuracy, the pilot's aim does not
      i: inaccuracy ? 1 : 0,
      o: opts ? { range: opts.range, damage: opts.damage, mult: opts.mult, strong: opts.alternate ? opts.size : undefined } : undefined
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
    this.world.ground?.site?.step(real);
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
      (S.sendFast ? S.sendFast.bind(S) : S.send.bind(S))(0, { k: 'ss-pose', revision: this.battle.revision, id: this.hostId(m), t: Math.round(now), p: [m.x, m.y, m.z || 0, m.heading, m.pitch || 0, m.roll || 0, m.speed || 0] });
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
    this.battle?.close();
    this.crew.dispose();
    for (const off of this.offs) off();
    clearInterval(this.readyTimer);
    this.unhookProto?.();
  }
}
