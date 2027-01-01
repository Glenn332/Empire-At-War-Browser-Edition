// The half of a multiplayer Battlefront in space that runs the battle (see spacenet.js): who has which seat, the craft the
// other players fly, and what goes out to their pages. It needs no page of its own.
import { ScreenSender, NO_SCREENS } from './controlscreens.js';
import { shareOf } from './modshare.js';
import { readTold } from './settingsview.js';
import { controlRulesOf } from './controlrules.js';
import { BoardingNet } from './boardingnet.js';
import { BattleChat } from './battlechat.js';
import { isMissile } from './craftcommander.js';
import { NetSession, cleanName } from '../net.js';
import { Unit } from './sim.js';
import { BattlefrontStream } from './battlefrontstream.js';
import { SpaceState } from './spaceauthority.js';
import { SpaceRecorder } from './spacerecord.js';
import { plain, stepRecord } from './spacebattlehooks.js';
import { hearPeerKey } from './ownkeys.js';
import { PilotHost, leadOf, spot } from './remotepilot.js';
import { refusalText } from './battlefrontresolve.js';
import { CraftSales } from './craftsales.js';
import { FOOT, Walker, crewOf } from './hangar.js';
import { HotJoin, battlefrontBinding, connectDropIn } from './hotjoin.js';

// The battle steps 30 times a second; the host sends every second step.
export const SEND_EVERY = 2;
const HANGAR_EVERY = 30;
const TICK = 1 / 30;
// players on foot in a hangar: how often a page tells where it walks, how often the host passes it on (in battle
// steps), and how quickly the others' walkers catch up with what they last heard
export const CREW = { every: 0.1, relay: 3, follow: 12 };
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
          W = {
            H,
            team: player?.team,
            walker: new Walker(H.group, crewOf(player?.factionName), H.F * FOOT.tall, player?.color),
            x,
            y,
            face,
            tx: x,
            ty: y,
            tf: face,
            anim: 0
          };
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

// Where a shooter walks in its hangar, as a crew row (or null when it is not on foot).
export const footRow = (key, s, playerId, name = '') => {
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

export class SpaceHost extends PilotHost {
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

  connect() {
    const S = (this.session = this.cfg.session || new NetSession());
    const state = (this.battleState = new SpaceState([]));
    state.apply = (snapshot, events) => this.receiveBattle(snapshot, events);
    this.battle = new BattlefrontStream(this, state);
    shareOf(this.game).connect({
      host: this.role === 'host',
      seat: peer => this.seatOf(peer)?.id,
      send: (peer, message) => S.send(peer, message)
    });
  }

  async startHost() {
    const S = this.session,
      share = shareOf(this.game);
    // (the room goes on with the next battle, so its players are seated in the one that is on)
    if (this.cfg.room) S.seatDropIn = peer => this.seatDropIn(peer);
    if (!this.cfg.session) await connectDropIn(S, this.cfg.room, this.cfg.name || 'Host', peer => S.seatDropIn(peer));
    this.hookHost();
    this.listen('message', (from, message) => {
      if (!this.battle.receive(from, message) && !share.receive(from, message)) this.hostMessage(from, message);
    });
    this.listen('join', (p, name) => this.names.set(p, cleanName(name, 'Player ' + p)));
    this.listen('leave', p => this.drop(p));
    if (this.cfg.hot) this.hot = HotJoin.for(this.game, S, this.cfg.hot, battlefrontBinding(this));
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
    this.screens = new ScreenSender(
      this.world.controlScreens || NO_SCREENS,
      (peer, message) => this.session.send(peer, message),
      this.world.controlRules
    );
    this.sales = new CraftSales(this);
    this.hookRecord();
    this.hookHits();
    const g = this.game,
      over = g.gameOver.bind(g);
    g.gameOver = (winner, ready) => {
      this.winner = winner;
      return over(winner, ready);
    };
  }

  // Everything the other pages show and sound of the battle.
  hookRecord() {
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
    this.rec = new SpaceRecorder(w);
  }

  // Hits and kills of craft other players fly go back to them for their hit marks, pain and death screen.
  hookHits() {
    const w = this.world,
      damage = w.damage;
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
      if (lost > 0 && fp && t !== from)
        this.session.send(fp.peer, { k: 'ss-hit', t: t.id, l: lost, s: sh > 0 ? 1 : 0, m: o.proj && isMissile(o.proj) ? 1 : 0 });
      if (lost > 0 && tp)
        this.session.send(tp.peer, {
          k: 'ss-hurt',
          l: lost,
          s: sh > 0 ? 1 : 0,
          f: from ? from.id : 0,
          x: o && o.x,
          y: o && o.y,
          z: o && o.z
        });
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
      flight:
        en.isSquad && this.world.conquestFleet
          ? { firstMember: en.fighters[0]?.member, flightSize: en.fighters.length }
          : en.scriptOrders
            ? { scriptOrders: true, asShip: en.asShip, ...(en.building ? { building: en.building } : {}) }
            : undefined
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
        ok =
          mine ||
          !!(e && u && !u.dead && !e.pilot && !this.sales.sellsTo(from) && e.player.team === p.team && controlRulesOf(w).allowsCraft(e));
      if (ok && !mine) this.take(from, e);
      S.send(from, { k: 'ss-took', id: m.id, ok });
    } else if (m.k === 'ss-buy') this.sales.ask(from, m);
    else if (m.k === 'ss-own') this.hearSettings(from, readTold(m.s));
    else if (m.k === 'ss-vote') this.game.spaceShooter?.scoreScreen?.next.countVote(from, m.i);
    else if (m.k === 'ss-chat') this.chat.receive(from, m);
    else if (m.k === 'ss-free') {
      // (not the craft a script has put them into since)
      if (m.id === undefined || this.remote.get(from)?.ent.id === m.id) this.free(from);
    } else if (m.k === 'ss-pose') {
      const R = this.remote.get(from);
      if (R && R.me.id === m.id && Array.isArray(m.p) && m.p.length >= 7 && m.p.every(Number.isFinite)) R.hear(m.p, +m.t, m.a, +m.c);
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
      G.aim = m.t
        ? this.find(m.t)
        : Array.isArray(m.s) && m.s.length === 3 && m.s.every(Number.isFinite)
          ? spot(m.s[0], m.s[1], m.s[2])
          : null;
    } else if (m.k === 'ss-foot') {
      if (m.off) this.feet.delete(from);
      else if ([m.x, m.y, m.f].every(Number.isFinite))
        this.feet.set(from, [from, m.x, m.y, m.f, m.a | 0, this.playerOf(from).id, this.peerName(from)]);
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
      ok = !!(
        controlRulesOf(this.world).allows('Gunner') &&
        ship &&
        !ship.dead &&
        ship.player &&
        ship.player.team === this.playerOf(peer).team &&
        board.take(ship, key, peer, this.peerName(peer))
      );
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
    this.crew.show(
      D && D.hangarOf(g.human.team),
      rows.filter(r => r[0] !== 'h' && teamOf(r) === g.human.team)
    );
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
      this.session.send(peer, {
        k: 'ss-hg',
        st: H.station.id,
        F: H.F,
        s: H.slots.map((sl, k) => [sl.type ? sl.type.name : '', H.ready(k) ? 1 : 0])
      });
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

  // What the host does for the other players in a step of the battle, besides the record of it.
  tend() {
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
    if (this.steps % HANGAR_EVERY === 0) {
      this.sendHangars();
      this.sendPilots();
    }
    if (this.steps % CREW.relay === 0) this.sendCrew();
    this.crew.step(TICK);
    this.boarding.update(TICK);
    this.boarding.tick(TICK, this.steps % SEND_EVERY === 0);
  }

  // Record both player-controlled craft and the fleet on the host clock.
  hostStep() {
    this.tend();
    if (!this.rec || (++this.steps % SEND_EVERY && !this.game.over)) return;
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
}
