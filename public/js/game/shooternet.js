import { NO_SCREENS, ScreenSender, takeScreens } from './controlscreens.js';
import { shareOf } from './modshare.js';
import { BattlefrontStream } from './battlefrontstream.js';
import { orderCompany, productionMenu } from './planetarydeploy.js';
import { mapOrder } from './orbitalorders.js';
import { NetSession, cleanName } from '../net.js';
import { heightAt } from './terrain.js';
import { HotJoin, battlefrontBinding, leaveWithBattle, connectDropIn, closedText } from './hotjoin.js';
import { ownText } from '../ownlabels.js';

// snapshots: played `delay` behind the host's clock, more when they come in with less than `spare` seconds of newer
// play in hand (up to `most`; it eases back by `ease` a second), all three longer at a higher battle speed; when they
// are late all the same, a moving unit goes on along its last two for at most `ahead` seconds (a unit the host left out
// of them did not change, and stands).
// Between snapshots the host's clock is taken to run at the rate it was seen running (measured over at least
// `window` seconds, kept between `slowest` and `fastest`): a busy host's clock runs slower than real time. A unit
// carried on that turns out to be elsewhere eases there over about `settle` seconds (one more than `snap` away is
// put there at once).
const SNAP = { every: 1 / 15, delay: 0.15, most: 0.35, spare: 0.06, ease: 0.02, keep: 12, drift: 0.5, ahead: 0.2, window: 2, slowest: 0.5, fastest: 1.2, blend: 0.5, settle: 0.25, snap: 30 },
  SEND = { every: 1 / 20, wait: 5 },
  ROSTER = { every: 1 },
  READY = { every: 2 },
  MATCH = 4,
  Q = 4;

const membersOf = q => (q.mates || [q]).flatMap(m => m.members || []);

export class ShooterNet {
  constructor(game, cfg) {
    this.game = game;
    this.world = game.world;
    this.cfg = cfg;
    this.role = cfg.role;
    this.ids = new WeakMap();
    this.byId = new Map();
    this.next = 1;
    this.peers = new Set();
    this.mapReadyAt = new Map();
    this.rosterState = {};
    this.screens = null;
    this.events = [];
    this.snapAt = 0;
    this.track = new Map();
    this.clock = null;
    this.snapDelay = SNAP.delay;
    this.hostRate = 1;
    this.rateMark = null;
    this.hostT = 0;
    this.recvAt = 0;
    this.waiting = new Map();
    this.names = new Map();
    this.offs = [];
    this.stats = new Map();
    this.players = [];
    this.rosterAt = 0;
    this.statAt = 0;
  }

  async start() {
    const S = (this.session = this.cfg.session || new NetSession());
    this.battle = new BattlefrontStream(this, {
      available: () => !!this.latest,
      capture: () => this.latest,
      forPeer: (peer, snapshot) => {
        const defender = this.productionState && this.game.players[this.world.planetaryDefender];
        if (defender && (defender.peer === peer || defender.peers?.includes(peer)))
          return { ...snapshot, production: this.productionState };
      },
      apply: async (snapshot, events) => {
        await this.loadingRoster;
        for (const event of events) {
          if (event[0] === 'sp') await this.spawnRec(event[1]);
          else this.event(event, snapshot.t);
        }
        this.snapshot(snapshot);
      }
    });
    const share = shareOf(this.game);
    share.connect({ host: this.role === 'host', seat: peer => this.sideOf(peer), send: (peer, message) => S.send(peer, message) });
    if (this.role === 'host') {
      if (!this.cfg.session)
        await connectDropIn(S, this.cfg.room, this.cfg.name || 'Host', peer => {
          const p = this.game.players[this.game.me];
          if (p && !p.peers?.includes(peer)) p.peers = [...(p.peers || []), peer];
        });
      this.hookHost();
      this.listen('message', (from, message) => { if (!this.battle.receive(from, message) && !share.receive(from, message)) this.hostMessage(from, message); });
      this.listen('join', (p, name) => this.names.set(p, cleanName(name, 'Player ' + p)));
      this.listen('leave', p => {
        this.peers.delete(p);
        share.leave(p);
        this.mapReadyAt.delete(p);
        this.release(p);
        this.stats.delete(p);
      });
      if (this.cfg.hot) this.hot = HotJoin.for(this.game, S, this.cfg.hot, battlefrontBinding(this));
    } else {
      this.hookClient();
      if (this.game.setup.hotjoin) leaveWithBattle(this.game, S);
      this.listen('message', (from, m) => {
        if (!this.battle.receive(from, m) && !share.receive(from, m)) this.clientMessage(m);
      });
      this.listen('closed', why => {
        const g = this.game;
        g.shooter?.announce(closedText(S, why), 'bad');
        setTimeout(() => {
          if (g.over) return;
          if (g.shooter) g.shooter.endTitle = why === 'host left' ? ownText('Host left') : ownText('Disconnected');
          g.end(false, { suppress: true });
        }, 3000);
      });
      S.send(0, { k: 'sh-ready' });
      this.readyTimer = setInterval(() => {
        if (this.ready || this.game.over) clearInterval(this.readyTimer);
        else S.send(0, { k: 'sh-ready' });
      }, READY.every * 1000);
    }
  }

  // Until this battle makes room for the next one on the same connection.
  listen(event, handler) {
    this.offs.push(this.session.on(event, handler));
  }

  dispose() {
    this.battle?.close();
    for (const off of this.offs) off();
    clearInterval(this.readyTimer);
  }

  // The side a person plays, or undefined for someone who only watches.
  sideOf(peer) {
    const side = this.game.players.findIndex(player => player.human && (player.peer === peer || player.peers?.includes(peer)));
    return side < 0 ? undefined : side;
  }

  peerName(p) {
    return this.names.get(p) || cleanName(this.game.players.find(x => x.human && x.peer === p)?.name, 'Player ' + p);
  }

  idOf(u) {
    let n = this.ids.get(u);
    if (!n) {
      n = this.next++;
      this.ids.set(u, n);
      this.byId.set(n, u);
    }
    return n;
  }

  setupFor() {
    const { shooterNet, orbitalNet, net, benchmark, ...rest } = this.game.setup;
    return JSON.parse(JSON.stringify({ ...rest, benchmark: 0 }));
  }

  squadRec(q, name, seen = null) {
    // (an arriving company holds a placeholder until it lands, see land.js reinforceOn)
    const live = (seen ? q.members : membersOf(q)).filter(u => u && typeof u === 'object' && !u.dead && !u.gone && !(seen && seen.has(u)));
    if (seen) for (const u of live) seen.add(u);
    if (!live.length) return null;
    return {
      t: name || q.spawnName || q.type?.name || live[0].type.name,
      s: q.side,
      st: live[0].structure ? 1 : 0,
      m: live.map(u => [this.idOf(u), live[0].type === u.type ? 0 : u.type.name, Math.round(u.x * Q), Math.round(u.y * Q), Math.round(u.heading * 100)])
    };
  }

  announce(player, text, tone, detail) {
    if (this.role === 'host') this.screens?.announce(this.peers, player, text, tone, detail);
  }

  hookHost() {
    this.screens = new ScreenSender(this.world.controlScreens || NO_SCREENS, (peer, message) => this.session.send(peer, message), this.world.controlRules);
    const w = this.world,
      spawn = w.spawn;
    w.spawn = (...a) => {
      const p = spawn.apply(w, a);
      Promise.resolve(p).then(q => {
        if (!q) return;
        q.spawnName = a[0];
        if (!this.peers.size) return;
        const r = this.squadRec(q, a[0]);
        if (r) this.events.push(['sp', r]);
      });
      return p;
    };
    const died = w.onDeath;
    w.onDeath = u => {
      const peer = u.remote?.peer;
      if (peer != null && this.game.shooter?.remotes.get(peer) === u)
        this.mapReadyAt.set(peer, w.time + this.game.shooter.respawnDelay);
      if (died) died(u);
      if (this.peers.size && this.ids.has(u)) this.events.push(['die', this.ids.get(u), u.lastDamage || '', Math.round(u.x * Q), Math.round(u.y * Q), Math.round(u.heading * 100)]);
    };
    const sh = this.game.shooter;
    if (sh) {
      const log = sh.logKill.bind(sh);
      sh.logKill = (killer, victim) => {
        log(killer, victim);
        if (this.peers.size && victim) this.events.push(['kf', killer && killer.x !== undefined ? this.idOf(killer) : 0, this.idOf(victim)]);
      };
    }
    const shot = w.onShot;
    w.onShot = s => {
      if (shot) shot(s);
      if (!this.peers.size || !s.from) return;
      const u = s.from,
        wi = s.w === u.weapon ? 0 : s.w === this.game.shooter?.nadeW ? -2 : u.guns ? u.guns.indexOf(s.w) + 1 : -1;
      if (wi === -1 || !this.ids.has(u)) return;
      const t = s.target,
        tid = t && !t.spot && t.x !== undefined && this.ids.has(t) ? this.ids.get(t) : 0;
      this.events.push(['sh', this.ids.get(u), wi, tid, tid ? 0 : Math.round((s.aimX ?? s.ax) * Q), tid ? 0 : Math.round((s.aimY ?? s.ay) * Q), tid ? 0 : Math.round((s.aimZ ?? 0) * Q)]);
    };
  }

  planetaryOrder(from, message) {
    const game = this.game;
    const side = game.players.findIndex(player => (player.human && player.peer === from) || player.peers?.includes(from));
    if (side < 0 || !game.world.planetary || game.world.planetary.surface || game.over) return;
    let why;
    if (message.k === 'sh-retreat') {
      if (game.landRetreat?.request(side)) why = 'No ground evacuation available';
    } else if (typeof message.name === 'string') why = orderCompany(game.world, side, message.name);
    if (why) this.session.send(from, { k: 'sh-why', t: why });
  }

  hostMessage(from, m) {
    if (!m || typeof m.k !== 'string') return;
    if (m.k === 'sh-hello') this.session.send(from, { k: 'sh-setup', setup: this.setupFor() });
    // someone without a seat only watches: they may ask for the battle and report their stats, nothing else
    else if (m.k !== 'sh-ready' && m.k !== 'sh-st' && !(this.game.shooter?.seatSide(from) >= 0)) {
      if (m.k === 'sh-map-take') this.session.send(from, { k: 'sh-map-result', r: m.r, result: null });
      return;
    }
    else if (m.k === 'sh-me') this.game.shooter?.remoteState(from, m);
    else if (m.k === 'sh-st' && Array.isArray(m.st)) this.stats.set(from, m.st.slice(0, 5).map(v => Math.max(0, Math.min(1e6, Math.round(+v || 0)))));
    else if (m.k === 'sh-f') this.game.shooter?.remoteFire(from, m);
    else if (m.k === 'sh-rp') this.game.shooter?.waves?.remotePos(from, m);
    else if (m.k === 'sh-ab') this.game.shooter?.remoteAbility(from, m);
    else if (m.k === 'sh-exit') this.game.shooter?.remoteExit(from);
    else if (m.k === 'sh-train' || m.k === 'sh-retreat') this.planetaryOrder(from, m);
    else if (m.k === 'sh-ar') this.game.shooter?.autoResolve(this.game.shooter.peerSide(from), from);
    else if (m.k === 'sh-enter') {
      const got = this.game.shooter?.remoteSeat(from);
      this.session.send(from, got ? { k: 'sh-in', r: m.r, ok: 1, seat: got.seat, id: this.idOf(got.id) } : { k: 'sh-in', r: m.r, ok: 0 });
    }
    else if (m.k === 'sh-deploy') this.deployFor(from, m);
    else if (m.k === 'sh-orb') this.orbitFor(from, m);
    else if (m.k === 'sh-map-move') mapOrder(this, from, m);
    else if (m.k === 'sh-map-take') {
      const result = mapOrder(this, from, m);
      this.session.send(from, { k: 'sh-map-result', r: m.r, result });
    }
    else if (m.k === 'sh-cmd') this.game.shooter?.ov?.remoteCommand(from, m.cmd);
    else if (m.k === 'sh-free') {
      const shooter = this.game.shooter;
      if (m.shuttle) shooter?.waves.releasePassenger(m.shuttle, from);
      shooter?.ov?.remoteFree(from);
    }
    else if (m.k === 'sh-take') {
      const sh = this.game.shooter,
        got = sh?.ov?.remoteTake(from, +m.id || 0);
      if (got) sh.names.set(got.unit, this.peerName(from));
      this.session.send(from, { k: 'sh-you', id: got ? this.idOf(got.unit) : 0, seat: got ? got.seat : '', r: m.r });
    }
    else if (m.k === 'sh-ready') {
      if (this.peers.has(from)) return;
      const roster = [],
        seen = new Set();
      for (const q of this.world.squads) {
        const r = this.squadRec(q, q.type?.name, seen);
        if (r) roster.push(r);
      }
      const sky = this.game.shooter?.sky?.space;
      this.session.send(from, { k: 'sh-all', t: this.world.time, r: roster, p: this.pointsRec(), cr: this.game.shooter?.craterList() || [], ...(this.skyInfo ? { sky: this.skyInfo, wk: sky?.ready ? sky.poses() : [] } : {}) });
      this.screens.join(from);
      shareOf(this.game).join(from);
      this.peers.add(from);
      this.battle.connect(from);
    }
  }

  async deployFor(from, m) {
    const sh = this.game.shooter;
    const notify = info => this.session.send(from, { k: 'sh-q', r: m.r, ...info });
    const u = sh && (!m.v || sh.mayTake('Vehicle')) ? await sh.remoteDeploy(from, String(m.c || ''), +m.x, +m.y, +m.v || 0, notify, String(m.u || '')) : null;
    if (u) sh.names.set(u, this.peerName(from));
    this.session.send(from, { k: 'sh-you', id: u ? this.idOf(u) : 0, r: m.r });
  }

  // An Orbital Battlefront: another player's fighter diving out of the space battle to fly over the battlefield,
  // or climbing back up (see orbitcraft.js remoteDown and remoteUp). Down answers as a deploy does, with the craft;
  // up with the craft's id in the space battle.
  async orbitFor(from, m) {
    const sh = this.game.shooter,
      C = sh?.link?.craft;
    if (m.a === 'up') {
      const id = C ? C.remoteUp(from) : 0;
      this.session.send(from, { k: 'sh-orbup', id: id || 0, r: m.r });
      return;
    }
    const u = C ? await C.remoteDown(from, m) : null,
      v = u && u.inside;
    if (u) sh.names.set(u, this.peerName(from));
    this.session.send(from, { k: 'sh-you', id: u ? this.idOf(u) : 0, v: v ? this.idOf(v) : 0, r: m.r });
  }

  // this page's player's fighter between the two battles of an Orbital Battlefront (see orbitFor): down, the
  // pilot and craft once both are here, else null (`yes` called the moment the host agrees); up, the craft's id in
  // the space battle, else 0
  requestOrbit(m, yes = null) {
    const r = (this.req = (this.req || 0) + 1);
    this.session.send(0, { k: 'sh-orb', ...m, r });
    const until = performance.now() + SEND.wait * 1000;
    if (m.a === 'up')
      return new Promise(res => {
        this.wantUp = { r, res };
        setTimeout(() => {
          if (this.wantUp?.r !== r) return;
          this.wantUp = null;
          res(0);
        }, SEND.wait * 1000);
      });
    this.wantYou = { r, id: null, v: 0, yes };
    return new Promise(res => {
      const look = () => {
        const W = this.wantYou;
        if (!W || W.r !== r || W.id === 0) return res(null);
        const u = W.id ? this.byId.get(W.id) : null,
          v = W.v ? this.byId.get(W.v) : null;
        if (u && !u.dead && v && !v.dead) {
          this.wantYou = null;
          return res({ unit: u, v });
        }
        if (performance.now() > until) {
          this.wantYou = null;
          return res(null);
        }
        setTimeout(look, 50);
      };
      look();
    });
  }

  credit(peer, m) {
    if (this.peers.has(peer)) this.session.send(peer, { k: 'sh-cr', ...m });
  }

  release(peer) {
    const sh = this.game.shooter,
      u = sh?.remotes.get(peer);
    if (!u) return;
    if (sh.link && sh.ov) return sh.ov.remoteFree(peer);
    sh.remoteExit(peer);
    sh.remotes.delete(peer);
    if (u.dead) return;
    u.remote = null;
    if (u.squad) u.squad.noAI = false;
  }

  requestMapUnit(space, id) {
    if (this.mapRequest) return null;
    const request = (this.req = (this.req || 0) + 1);
    return new Promise(resolve => {
      const finish = result => {
        clearTimeout(timer);
        this.mapRequest = null;
        if (!result || space) return resolve(result);
        const body = this.byId.get(result.id);
        resolve(body && !body.dead ? { body, drive: result.drive } : null);
      };
      const timer = setTimeout(() => finish(null), SEND.wait * 1000);
      this.mapRequest = { request, finish };
      this.session.send(0, { k: 'sh-map-take', space, id, r: request });
    });
  }

  async requestTake(id) {
    const r = (this.req = (this.req || 0) + 1);
    this.session.send(0, { k: 'sh-take', id, r });
    const W = (this.wantYou = { r, id: null, seat: '' }),
      unit = await this.awaitYou(r);
    return unit ? { unit, seat: W.seat } : null;
  }

  awaitYou(r) {
    return new Promise(res => {
      const until = performance.now() + SEND.wait * 1000;
      const look = () => {
        const W = this.wantYou;
        if (!W || W.r !== r || W.id === 0) return res(null);
        const u = W.id ? this.byId.get(W.id) : null;
        if (u && !u.dead) {
          this.wantYou = null;
          return res(u);
        }
        if (performance.now() > until) {
          this.wantYou = null;
          return res(null);
        }
        setTimeout(look, 50);
      };
      look();
    });
  }

  requestDeploy(name, x, y, v = 0, unit = '') {
    const r = (this.req = (this.req || 0) + 1);
    this.session.send(0, { k: 'sh-deploy', c: name, u: unit, x, y, v, r });
    return new Promise(res => {
      const until = performance.now() + SEND.wait * 1000;
      this.wantYou = { r, id: null };
      const look = () => {
        const W = this.wantYou;
        if (!W || W.r !== r) return res(null);
        if (W.id === 0) return res(null);
        const u = W.id ? this.byId.get(W.id) : null;
        if (u && !u.dead) {
          this.wantYou = null;
          return res(u);
        }
        if (performance.now() > (W.until ?? until)) {
          this.wantYou = null;
          return res(null);
        }
        setTimeout(look, 50);
      };
      look();
    });
  }

  playerUnits() {
    const now = performance.now();
    if (this.pu && now < this.puAt) return this.pu;
    this.puAt = now + 250;
    const out = (this.pu = new Map()),
      sh = this.game.shooter,
      mine = sh?.body;
    for (const p of this.playerRows() || []) {
      if (this.isMe(p)) continue;
      const u = (p.v && this.byId.get(p.v)) || (p.id && this.byId.get(p.id));
      if (!u || u.dead || u === mine) continue;
      out.set(u, { n: String(p.n || 'Player'), s: p.s, seat: !!p.v });
    }
    return out;
  }

  isMe(p) {
    return this.role === 'host' ? !!p.host : p.peer === this.session?.id;
  }

  playerRows() {
    const sh = this.game.shooter,
      rows = [];
    if (this.role === 'host') {
      const b = sh?.body;
      rows.push({ n: this.cfg.name || 'Host', s: this.game.me, id: b && !b.dead ? this.idOf(b) : 0, v: b && !b.dead && b.inside ? this.idOf(b.inside) : 0, st: sh ? [sh.kills, sh.assists, sh.deaths, sh.matchScore, sh.caps] : [0, 0, 0, 0, 0], host: 1 });
      for (const p of this.peers) {
        const u = sh?.remotes.get(p);
        rows.push({ n: this.peerName(p), s: sh ? sh.peerSide(p) : this.game.me, id: u && !u.dead ? this.idOf(u) : 0, v: u && !u.dead && u.inside ? this.idOf(u.inside) : 0, st: this.stats.get(p) || [0, 0, 0, 0, 0], peer: p });
      }
      return rows;
    }
    return this.players;
  }

  requestEnter() {
    const r = (this.req = (this.req || 0) + 1);
    this.session.send(0, { k: 'sh-enter', r });
    return new Promise(res => {
      this.wantIn = { r, res };
      setTimeout(() => {
        if (this.wantIn && this.wantIn.r === r) {
          this.wantIn = null;
          res(false);
        }
      }, SEND.wait * 1000);
    });
  }

  pointsRec() {
    return this.world.points.map(p => [p.side, p.taker ?? -1, Math.round((p.progress || 0) * 100)]);
  }

  hostStep() {
    this.screens?.step(this.peers);
    const w = this.world,
      ending = this.game.over && !this.endSent;
    if (!this.peers.size || (w.time < this.snapAt && !ending)) return;
    this.snapAt = w.time + SNAP.every;
    const out = [], hid = [];
    for (const u of w.units) {
      if (u.dead || u.gone) continue;
      // Landing craft enter directly through the transport queue.
      if (!this.ids.has(u) && u.squad?.craft) {
        const craft = this.squadRec(u.squad, u.type.name);
        if (craft) this.events.push(['sp', craft]);
      }
      if (!this.ids.has(u)) continue;
      if (u.inside || (u.holder && u.holder.visible === false && u !== this.game.shooter?.body)) hid.push(this.ids.get(u));
      const id = this.ids.get(u),
        kind = u.animKind === '~' ? '~' + (u.onceKind || '') + '|' + (u.once || '') : u.animKind || '',
        row = [id, Math.round(u.x * Q), Math.round(u.y * Q), Math.round(u.z * Q), Math.round(u.heading * 100),
          Math.round((u.health / (u.maxHealth || 1)) * 100), kind];
      out.push(row);
    }
    // Departing transports and script removals can mark a unit dead without a death event.
    for (const [id, u] of this.byId)
      if (u.gone && (!u.dead || u.squad?.craft || u.squad?.scriptDespawned)) {
        this.events.push(['gone', id]);
        this.byId.delete(id);
      } else if (u.gone) this.byId.delete(id);
    const g = this.game,
      sh = g.shooter;
    if (g.over && !this.endSent) {
      this.endSent = true;
      this.events.push(['end', w.winner ?? -1, w.loser ?? -1]);
    }
    const ori = [];
    for (const u of w.units) if (u.flies && !u.dead && u.netRoll !== undefined && this.ids.has(u)) ori.push([this.ids.get(u), Math.round(u.netRoll * 100), Math.round(u.netTilt * 100)]);
    const msg = { t: w.time, u: out, p: this.pointsRec(), o: ori, h: hid };
    if (sh?.tickets) {
      msg.T = sh.tickets.slice();
      msg.TS = sh.ticketStart;
    }
    if (w.time >= this.rosterAt) {
      this.rosterAt = w.time + ROSTER.every;
      const roster = (this.rosterState = { pl: this.playerRows() });
      if (sh) roster.fv = sh.freeRideIds();
      if (w.planetary) {
        roster.withdrawing = this.game.landRetreat?.active?.player ?? -1;
        this.productionState = productionMenu(w, w.planetaryDefender);
      }
      if (sh) roster.fr = sh.netRules();
      const cl = sh?.netClassRows();
      if (cl) roster.cl = cl;
      const dm = sh?.netDummyRows();
      if (dm) roster.dm = dm;
    }
    this.latest = { ...msg, ...this.rosterState };
    this.battle.publish(this.events.splice(0));
  }

  hookClient() {
    const w = this.world;
    w.puppet = (u, dt) => this.puppet(u, dt);
    const cap = w.onCapture;
    w.onCapture = (pt, was) => {
      if (cap) cap(pt, was);
      this.game.shooter?.captured(pt, was);
    };
    const hit = w.onImpact;
    w.onImpact = s => {
      if (hit) hit(s);
      const sh = this.game.shooter;
      if (sh && s.from === sh.body) sh.impact(s);
      else sh?.flashAt(s);
    };
    const shot = w.onShot;
    w.onShot = s => {
      if (shot) shot(s);
      const sh = this.game.shooter,
        b = sh?.body,
        f = s.from,
        car = !!(f && ((sh?.rideQ && f.squad === sh.rideQ) || (sh?.gunQ && f.squad === sh.gunQ)));
      if (!b || (f !== b && !car) || !this.session) return;
      const wi = s.w === f.weapon ? 0 : s.w === sh.nadeW ? -2 : f.guns ? f.guns.indexOf(s.w) + 1 : -1;
      if (wi === -1) return;
      const t = s.target,
        tid = t && !t.spot && t.x !== undefined && this.ids.has(t) ? this.ids.get(t) : 0;
      const hu = sh.aimHit && !sh.aimHit.dead && this.ids.has(sh.aimHit) ? sh.aimHit : null;
      this.session.send(0, { k: 'sh-f', w: wi, u: car ? this.ids.get(f) || 0 : 0, h: hu ? this.ids.get(hu) : 0, hx: hu ? Math.round(hu.x * 10) / 10 : 0, hy: hu ? Math.round(hu.y * 10) / 10 : 0, hz: hu ? Math.round(hu.z * 10) / 10 : 0, t: tid, x: Math.round((s.aimX ?? s.ax) * 10) / 10, y: Math.round((s.aimY ?? s.ay) * 10) / 10, z: Math.round((s.aimZ ?? 0) * 10) / 10 });
    };
    if (this.game.shooter) this.game.shooter.netClient = true;
    w.hurt = () => {};
    w.interp = false;
  }

  clientMessage(m) {
    if (!m || typeof m.k !== 'string') return;
    if (takeScreens(this.game, this.game.shooter, m)) return;
    if (m.k === 'sh-map-result' && this.mapRequest?.request === m.r) this.mapRequest?.finish(m.result);
    else if (m.k === 'sh-all') this.loadingRoster = this.roster(m);
    else if (m.k === 'sh-you' && this.wantYou && this.wantYou.r === m.r) {
      this.wantYou.seat = String(m.seat || '');
      this.wantYou.id = +m.id || 0;
      if ('v' in this.wantYou) this.wantYou.v = +m.v || 0;
      // (said at once: the host has made the change)
      const yes = this.wantYou.id ? this.wantYou.yes : null;
      this.wantYou.yes = null;
      yes?.();
    }
    else if (m.k === 'sh-cr') this.game.shooter?.netCredit(m);
    else if (m.k === 'sh-rp') this.game.shooter?.waves?.netPos(m);
    else if (m.k === 'sh-orbup' && this.wantUp && this.wantUp.r === m.r) {
      const W = this.wantUp;
      this.wantUp = null;
      W.res(+m.id || 0);
    }
    else if (m.k === 'sh-drop') {
      // (a wave still in the space battle: the host is still bringing this player down, so keep waiting for it)
      if (this.wantYou && m.st !== 'out') this.wantYou.until = Math.max(this.wantYou.until || 0, performance.now() + 60000);
      this.game.shooter?.waves?.netDrop(m);
    }
    else if (m.k === 'sh-q' && this.wantYou && this.wantYou.r === m.r) {
      const sh = this.game.shooter;
      this.wantYou.until = performance.now() + 120000;
      if (sh && Number.isFinite(+m.in)) sh.waves.clientWait = performance.now() + Math.max(0, +m.in) * 1000;
      if (sh && m.key) {
        sh.waves.clientWait = 0;
        sh.waves.rideFor(+m.key, String(m.rid || ''));
      }
    }
    else if (m.k === 'sh-in' && this.wantIn && this.wantIn.r === m.r) {
      const W = this.wantIn;
      this.wantIn = null;
      const unit = m.ok ? this.byId.get(+m.id || 0) : null;
      W.res(m.ok && unit ? { seat: String(m.seat), unit } : null);
    }
    else if (m.k === 'sh-why') this.game.shooter?.flash(String(m.t || '').slice(0, 80));
  }

  async roster(m) {
    const w = this.world,
      claimed = new Set();
    if (Array.isArray(m.cr) && !this.cratersIn) {
      this.cratersIn = true;
      for (const c of m.cr.slice(0, 4000)) this.game.shooter?.applyCrater(c);
    }
    this.hostT = m.t;
    this.recvAt = performance.now();
    this.clock = m.t - SNAP.delay;
    // the space battle overhead: the host's, and where its wreck pieces lie
    if (m.sky && typeof m.sky === 'object') this.skyInfo = m.sky;
    if (Array.isArray(m.wk)) for (const e of m.wk.slice(0, 2000)) if (Array.isArray(e)) this.wreckPose(String(e[0]), e.slice(1).map(Number));
    const pending = [];
    for (const r of m.r) {
      const lead = r.m[0],
        tname = String(r.t).toUpperCase();
      let matched = 0;
      for (const e of r.m) {
        const x = e[2] / Q,
          y = e[3] / Q;
        let best = null,
          bd = MATCH;
        for (const u of w.units) {
          if (u.dead || u.gone || claimed.has(u) || u.side !== r.s) continue;
          const nm = e[1] || null;
          if (nm ? u.type.name !== nm : u.squad?.type?.name?.toUpperCase() !== tname && u.type.name.toUpperCase() !== tname && !u.structure) continue;
          const d = Math.hypot(u.x - x, u.y - y);
          if (d < bd) {
            bd = d;
            best = u;
          }
        }
        if (best) {
          claimed.add(best);
          this.bind(e[0], best);
          matched++;
        }
      }
      if (!matched && lead) pending.push(this.spawnRec(r));
    }
    for (const u of w.units) if (!claimed.has(u) && !u.dead && !u.gone && (u.speed > 0 || u.weapon || u.guns)) this.remove(u);
    await Promise.all(pending);
    this.applyPoints(m.p);
    this.ready = true;
  }

  bind(id, u) {
    this.byId.set(id, u);
    this.ids.set(u, id);
    u.path = [];
    u.target = null;
    if (u.squad) {
      u.squad.noAI = true;
      u.squad.foe = null;
    }
  }

  remove(u) {
    u.dead = true;
    u.gone = true;
    u.died = -1e9;
    u.path = [];
    if (u.holder) this.world.scene.remove(u.holder);
    if (u.squad) u.squad.members = u.squad.members.filter(m => m !== u);
  }

  async spawnRec(r) {
    const w = this.world,
      e = r.m[0];
    for (const x of r.m) this.waiting.set(x[0], true);
    // (a type the host's battle made as it went, made here too: an Orbital Battlefront's craft from space)
    this.game.netType?.(r.t);
    const q = await w.spawn(r.t, e[2] / Q, e[3] / Q, e[4] / 100, r.s);
    for (const x of r.m) this.waiting.delete(x[0]);
    if (!q) return;
    const got = membersOf(q).filter(u => !u.dead);
    r.m.forEach((x, i) => {
      const u = got[i];
      if (!u) return;
      this.bind(x[0], u);
      u.x = x[2] / Q;
      u.y = x[3] / Q;
      u.heading = x[4] / 100;
    });
    for (let i = r.m.length; i < got.length; i++) this.remove(got[i]);
  }

  snapshot(m) {
    // a newest snapshot that comes with too little play in hand: the host ran slow or the network was late; play
    // further behind from now on
    const pace = Math.max(1, this.game.speed || 1);
    if (m.t > this.hostT && this.clock !== null) {
      const spare = (m.t - this.clock) / pace;
      if (spare < SNAP.spare) this.snapDelay = Math.min(SNAP.most, this.snapDelay + (SNAP.spare - spare));
    }
    const before = this.hostT;
    if (m.t > this.hostT) {
      const now = performance.now(),
        R = this.rateMark;
      if (!R) this.rateMark = { t: m.t, at: now };
      else if (now - R.at >= SNAP.window * 1000) {
        const rate = (m.t - R.t) / ((now - R.at) / 1000);
        const pace = this.game.speed || 1;
        this.hostRate += (Math.min(SNAP.fastest * pace, Math.max(SNAP.slowest * pace, rate)) - this.hostRate) * SNAP.blend;
        this.rateMark = { t: m.t, at: now };
      }
      this.hostT = m.t;
      this.recvAt = now;
    }
    if (this.clock === null) this.clock = m.t - SNAP.delay;
    const sh = this.game.shooter;
    if (sh && Array.isArray(m.T)) {
      sh.takeTickets(m.T, +m.TS);
    }
    if (m.fr) sh?.rules.takeNet(m.fr);
    if (m.production) this.production = m.production;
    if (Number.isInteger(m.withdrawing)) this.withdrawing = m.withdrawing;
    if (m.cl && typeof m.cl === 'object') this.netClasses = m.cl;
    if (Array.isArray(m.dm)) sh?.learnNet(m.dm);
    if (m.fv && typeof m.fv === 'object') {
      // A teammate's free vehicles are ours to take too (co-op: each person has their own side on one team).
      const out = [];
      for (const [side, ids] of Object.entries(m.fv)) if (Array.isArray(ids) && this.world.ally(+side, this.game.me)) for (const v of ids) out.push(+v || 0);
      this.freeRides = out;
    }
    if (Array.isArray(m.pl)) {
      this.players = m.pl;
      for (const p of m.pl) {
        const u = p.id ? this.byId.get(p.id) : null;
        if (u && sh && u !== sh.body) sh.names.set(u, cleanName(p.n, ''));
      }
    }
    for (const ev of m.e || []) this.event(ev, m.t);
    if (Array.isArray(m.h)) this.hidden(m.h);
    for (const [id, r, p] of Array.isArray(m.o) ? m.o : []) {
      const T = this.track.get(id);
      if (T) T.o = [r / 100, p / 100, m.t];
    }
    for (const e of m.u) {
      const id = e[0];
      let T = this.track.get(id);
      if (!T) this.track.set(id, (T = { s: [], kind: '', late: false, ox: 0, oy: 0 }));
      const s = { t: m.t, x: e[1] / Q, y: e[2] / Q, z: e[3] / Q, h: e[4] / 100, hp: e[5], kind: e.length > 6 ? e[6] : T.last ? T.last.kind : '' };
      const prev = T.last;
      if (prev && m.t <= prev.t) continue;
      // (left out of the snapshots between: it stood until the last of them)
      if (prev && prev.t < before - 1e-6) T.s.push({ ...prev, t: before });
      T.s.push(s);
      T.last = s;
      if (T.s.length > SNAP.keep) T.s.splice(0, T.s.length - SNAP.keep);
    }
    this.applyPoints(m.p);
  }

  hidden(list) {
    const now = new Set(list),
      sh = this.game.shooter;
    for (const id of this.hid || []) {
      if (now.has(id)) continue;
      const u = this.byId.get(id);
      if (!u || u === sh?.body) continue;
      u.netHidden = false;
      if (!u.dead && u.holder) u.holder.visible = true;
    }
    for (const id of now) {
      const u = this.byId.get(id);
      if (!u || u === sh?.body) continue;
      u.netHidden = true;
      if (u.holder) u.holder.visible = false;
    }
    this.hid = now;
  }

  applyPoints(list) {
    if (!list) return;
    const P = this.world.points;
    list.forEach((r, i) => {
      const p = P[i];
      if (!p) return;
      if (p.side !== r[0]) {
        const was = p.side;
        p.side = r[0];
        this.world.onCapture?.(p, was);
      }
      p.taker = r[1];
      p.progress = r[2] / 100;
    });
  }

  // The host tells clients about each strafing run (they fly the same run; the host deals the damage).
  air(ev) {
    if (this.role === 'host' && this.peers.size) this.events.push(['air', ...ev]);
  }

  // The host tells clients the space battle every screen runs over the battlefield.
  skyStart(info) {
    this.skyInfo = info;
    if (this.role === 'host' && this.peers.size) this.events.push(['sky', info]);
  }

  // A wreck at rest (key: 'v' + unit id for a vehicle, the piece's key for a space battle wreck), on the host: sent
  // so every screen has it lying the same way. On a client: placed now or as soon as it is there.
  wreckRest(key, P) {
    if (this.role === 'host' && this.peers.size) this.events.push(['wp', key, ...P]);
  }

  wreckPose(key, P) {
    const sh = this.game.shooter;
    if (key[0] === 'v') {
      const u = this.byId.get(+key.slice(1));
      if (u && sh?.wreckBodies) sh.wreckBodies.pose(u, P);
      else (this.vehPoses ||= new Map()).set(+key.slice(1), P);
      return;
    }
    const sky = sh?.sky?.space;
    if (sky?.ready) sky.poseFor(key, P);
    else (this.skyPoses ||= []).push([key, P]);
  }

  // The host's throw of a killed vehicle ([vx, vy, vz, wx, wy, wz]), so its wreck flies the same way everywhere.
  wreckThrow(u, body) {
    if (this.role !== 'host' || !this.peers.size || !this.ids.has(u) || !body) return;
    const r = v => Math.round(v * 100) / 100;
    this.events.push(['wv', this.ids.get(u), r(body.v.x), r(body.v.y), r(body.v.z), r(body.w.x), r(body.w.y), r(body.w.z)]);
  }

  thrown(id, V) {
    const u = this.byId.get(id),
      body = u && this.game.shooter?.wreckBodies?.bodyOf(u);
    if (body && V.length >= 6 && V.every(Number.isFinite)) {
      body.v.set(V[0], V[1], V[2]);
      body.w.set(V[3], V[4], V[5]);
      body.anim = false;
    } else if (u && !u.dead) (this.vehThrows ||= new Map()).set(id, V);
  }

  // The host tells clients about each crater it digs.
  crater(x, y, R, D) {
    if (this.role === 'host' && this.peers.size) this.events.push(['cr', Math.round(x), Math.round(y), +R.toFixed(1), +D.toFixed(2)]);
  }

  event(ev, at) {
    const w = this.world;
    if (ev[0] === 'cr') this.game.shooter?.applyCrater(ev.slice(1));
    else if (ev[0] === 'air') this.game.shooter?.sky?.startRun(ev.slice(1));
    else if (ev[0] === 'sky' && ev[1] && typeof ev[1] === 'object') this.skyInfo = ev[1];
    else if (ev[0] === 'skyh') this.game.shooter?.sky?.space?.hostHash(+ev[1], +ev[2]);
    else if (ev[0] === 'wp') this.wreckPose(String(ev[1]), ev.slice(2).map(Number));
    else if (ev[0] === 'wv') this.thrown(+ev[1], ev.slice(2).map(Number));
    else if (ev[0] === 'shut') this.game.shooter?.waves?.visual(ev);
    else if (ev[0] === 'seat') this.game.shooter?.waves?.netSeats(+ev[1], ev[2]);
    else if (ev[0] === 'stand') this.game.shooter?.waves?.netStand(+ev[1], String(ev[2]));
    else if (ev[0] === 'die') {
      const u = this.byId.get(ev[1]);
      if (!u || u.dead) return;
      u.lastDamage = ev[2] || u.lastDamage;
      if (ev.length > 5 && u !== this.game.shooter?.body) {
        u.x = ev[3] / Q;
        u.y = ev[4] / Q;
        u.heading = ev[5] / 100;
        u.z = heightAt(w.terrain, u.x, u.y) + (u.lift || 0);
        if (u.holder) {
          u.holder.position.set(u.x, u.y, u.z);
          u.holder.rotation.z = u.heading + Math.PI / 2;
        }
      }
      u.health = 0;
      u.dead = true;
      u.path = [];
      u.target = null;
      u.died = w.time;
      w.die(u, '');
      if (u.squad) u.squad.members = u.squad.members.filter(m => m !== u);
      this.track.delete(ev[1]);
    } else if (ev[0] === 'kf') {
      const v = this.byId.get(ev[2]),
        k = ev[1] ? this.byId.get(ev[1]) : null;
      if (v) this.game.shooter?.logKill(k || null, v);
    } else if (ev[0] === 'end') {
      const g = this.game;
      if (g.over) return;
      w.winner = ev[1] < 0 ? undefined : ev[1];
      w.loser = ev[2] < 0 ? undefined : ev[2];
      // (an Orbital Battlefront's player wins as their side's part went, see fronts.js)
      g.end(g.fronts?.won ?? w.winner === g.myTeam);
    } else if (ev[0] === 'fronts') {
      this.game.fronts?.apply(ev[1]);
    } else if (ev[0] === 'note') {
      this.game.fronts?.show(ev.slice(1));
    } else if (ev[0] === 'gone') {
      const u = this.byId.get(ev[1]);
      if (u && !u.gone) this.remove(u);
      this.byId.delete(ev[1]);
      this.track.delete(ev[1]);
    } else if (ev[0] === 'sh') {
      const u = this.byId.get(ev[1]),
        sh = this.game.shooter;
      if (!u || u.dead || u === sh?.body || (sh?.rideQ && u.squad === sh.rideQ)) return;
      const W = ev[2] === 0 ? u.weapon : ev[2] === -2 ? sh?.nadeWeapon() : u.guns?.[ev[2] - 1];
      if (!W) return;
      const tu = ev[3] ? this.byId.get(ev[3]) : null,
        tgt = tu && !tu.dead ? tu : { spot: true, x: ev[4] / Q, y: ev[5] / Q, z: ev[6] / Q, aimZ: 0, hitRadius: 1 };
      if (!tu && !ev[4] && !ev[5]) return;
      (this.later ||= []).push({ at, u, W, t: tgt });
    }
  }

  // The battle was held, let go on or set to another speed: the host's clock is measured anew.
  paceChanged() {
    this.hostRate = this.game.speed || 1;
    this.rateMark = null;
    this.recvAt = performance.now();
  }

  // dt: the time that passed in the battle, at its own speed
  clientStep(dt) {
    const w = this.world;
    if (this.clock === null) return;
    this.snapDelay = Math.max(SNAP.delay, this.snapDelay - SNAP.ease * dt);
    const est = this.hostT + ((performance.now() - this.recvAt) / 1000) * this.hostRate - this.snapDelay * Math.max(1, this.game.speed || 1);
    this.clock += (dt / (this.game.speed || 1)) * this.hostRate;
    if (Math.abs(est - this.clock) > SNAP.drift) this.clock = est;
    else this.clock += (est - this.clock) * Math.min(1, dt * 2);
    if (this.later && this.later.length) {
      let k = 0;
      for (const f of this.later) {
        if (f.at > this.clock + SNAP.every) {
          this.later[k++] = f;
          continue;
        }
        if (!f.u.dead && !f.u.gone && (!f.t.dead || f.t.spot)) w.fire(f.u, f.t, f.W);
      }
      this.later.length = k;
    }
    w.update(dt);
    const sh = this.game.shooter,
      b = sh?.body;
    if (sh && !sh.padsDone && this.ready && w.points.length) {
      sh.padsDone = true;
      sh.padLayer();
      sh.rockLayer();
    }
    if (sh && this.ready) {
      sh.clientTick(dt);
      if (w.time >= this.statAt) {
        this.statAt = w.time + ROSTER.every;
        this.session.send(0, { k: 'sh-st', st: [sh.kills, sh.assists, sh.deaths, sh.matchScore, sh.caps] });
      }
    }
    if (!sh || !b || sh.state !== 'alive' || w.time < (this.sendAt || 0)) return;
    this.sendAt = w.time + SEND.every;
    const lead = sh.rideQ ? sh.rideQ.members.find(m => !m.dead) : null;
    if (lead) {
      const A = lead.pilot === sh.A ? sh.A : null;
      this.session.send(0, { k: 'sh-me', revision: this.battle.revision, t: +(performance.now() / 1000).toFixed(3), id: this.ids.get(lead) || 0, x: Math.round(lead.x * 10) / 10, y: Math.round(lead.y * 10) / 10, z: Math.round(lead.z * 10) / 10, h: Math.round(lead.heading * 100) / 100, a: lead.animKind === '~' ? '' : lead.animKind || '', ...(A ? { r: Math.round((A.roll || 0) * 100) / 100, p: Math.round((A.tilt || 0) * 100) / 100 } : {}) });
      return;
    }
    if (b.inside) return;
    const a = b.animKind === '~' ? '~' + (b.onceKind || '') + '|' + (b.once || '') : b.animKind || '';
    this.session.send(0, { k: 'sh-me', revision: this.battle.revision, t: +(performance.now() / 1000).toFixed(3), x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, z: Math.round(b.z * 10) / 10, h: Math.round(b.heading * 100) / 100, a });
  }

  correctPosition(id, [x, y]) {
    const unit = this.byId.get(id);
    const shooter = this.game.shooter;
    if (!unit || unit.dead || !shooter || (unit !== shooter.body && unit.squad !== shooter.rideQ)) return;
    unit.x += x;
    unit.y += y;
  }

  puppet(u, dt) {
    const w = this.world,
      id = this.ids.get(u),
      T = id ? this.track.get(id) : null,
      sh = this.game.shooter;
    if (sh && u === sh.body && u.inside) {
      if (T && T.last && u.maxHealth > 0) u.health = (u.maxHealth * T.last.hp) / 100;
      u.x = u.inside.x;
      u.y = u.inside.y;
      u.z = u.inside.z + (u.inside.aimZ || 0) * 0.5;
      return;
    }
    if (sh && u === sh.body && u.pilot) {
      if (T && T.last && u.maxHealth > 0) u.health = (u.maxHealth * T.last.hp) / 100;
      sh.pilotStep(u, dt);
      return;
    }
    if (sh && sh.rideQ && u.squad === sh.rideQ) {
      if (T && T.last && u.maxHealth > 0) u.health = (u.maxHealth * T.last.hp) / 100;
      if (u.pilot) sh.pilotStep(u, dt);
      else if (u.direct) {
        w.directStep(u, dt);
        sh.vehicleFeel(u, dt);
      }
      return;
    }
    const gunning = sh && sh.gunQ && u.squad === sh.gunQ;
    if (T && T.s.length) {
      const S = T.s,
        c = this.clock;
      let a = S[0],
        b = S[0];
      for (let i = 0; i < S.length; i++) {
        if (S[i].t <= c) a = S[i];
        if (S[i].t >= c) {
          b = S[i];
          break;
        }
        b = S[i];
      }
      let k = b.t > a.t ? Math.max(0, Math.min(1, (c - a.t) / (b.t - a.t))) : 1;
      // the snapshots are late (this unit was in the newest one): go on along the last two rather than stand and jump
      const late = S.length > 1 && c > b.t && b.t >= this.hostT && b.hp > 0 ? Math.min(c - b.t, SNAP.ahead) : 0,
        P = late ? S[S.length - 2] : null;
      if (late && b.t > P.t && Math.hypot(b.x - P.x, b.y - P.y) > 1e-3) {
        a = P;
        k = 1 + late / (b.t - P.t);
      }
      let dh = b.h - a.h;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      let nx = a.x + (b.x - a.x) * k,
        ny = a.y + (b.y - a.y) * k;
      // back from carrying it on: start from where it was shown and ease onto the snapshots
      if (T.late && !late) {
        T.ox = u.x - nx;
        T.oy = u.y - ny;
        if (Math.hypot(T.ox, T.oy) > SNAP.snap) T.ox = T.oy = 0;
      }
      T.late = late > 0;
      if (T.ox || T.oy) {
        const f = Math.exp(-dt / SNAP.settle);
        T.ox = Math.abs(T.ox * f) < 0.005 ? 0 : T.ox * f;
        T.oy = Math.abs(T.oy * f) < 0.005 ? 0 : T.oy * f;
        nx += T.ox;
        ny += T.oy;
      }
      u.v = dt > 0 ? Math.hypot(nx - u.x, ny - u.y) / dt : 0;
      u.x = nx;
      u.y = ny;
      u.z = a.z + (b.z - a.z) * Math.min(k, 1);
      u.heading = a.h + dh * Math.min(k, 1);
      if (u.maxHealth > 0 && !this.game.remoteBattle) u.health = (u.maxHealth * (k < 0.5 ? a.hp : b.hp)) / 100;
      T.kind = w.followAnim(u, k < 0.5 ? a.kind : b.kind, T.kind);
    } else if (!u.structure) u.z = heightAt(w.terrain, u.x, u.y) + (u.lift || 0) + (u.hoverZ || 0);
    if (u.holder) {
      u.holder.position.set(u.x, u.y, u.z);
      if (u.flies && T && T.o && this.hostT - T.o[2] < 1) u.holder.rotation.set(T.o[1], T.o[0], u.heading + Math.PI / 2, 'ZYX');
      else if (!u.fixedHeading) u.holder.rotation.z = u.heading + Math.PI / 2;
    }
    if (gunning && u.guns && !u.dead) {
      if (u.turret && !u.weapon) w.aimHead(u, dt);
      w.fireGuns(u, dt);
    }
    w.show(u, dt);
  }
}
