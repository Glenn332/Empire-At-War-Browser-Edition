import { monitorConnection } from './connectionquality.js';
import { db } from '../gamedata.js';
import { validMatchSetup } from './matchdata.js';
import { acceptsOrder } from './netorders.js';
import { execute } from './commands.js';
import { simRandomState, simRandomDraws } from './simrandom.js';
import { unitHash, unitDetail, compareReports, galaxyDetail, compareGalaxyReports } from './desyncreport.js';
import { HotJoin, leaveWithBattle, closedText } from './hotjoin.js';
import { rateGate, CHAT_BURST, CHAT_RATE } from '../net.js';
import { askAsAdmin } from '../serverconsole.js';
import { ownLine, ownText } from '../ownlabels.js';

export const TURN = 3;
export const CHAT_MAX = 160;

export function chatText(from, text, team) {
  const where = team && from.spectator ? ownText('(Spectators)') : db.t(team ? 'TEXT_CHAT_MESSAGE_TEAM' : 'TEXT_CHAT_MESSAGE_ALL') || (team ? ownText('(Team)') : ownText('(All)'));
  return `${from.name}${where}: ${text}`;
}
const SPECTATOR_COLOR = '#c3ab02';
const DELAY = 2;
const MAX_AHEAD = 8;
const HASH_EVERY = 10;
const MAX_RESYNCS = 5;
// A player's hash that disagrees with the host's waits for the other players' hashes of that turn (or this long):
// when another player agrees with the host, only the one that disagreed has drifted, and the others carry on
const SECOND_OPINION_MS = 3000;
// how many times one player's disagreement may put everyone back on the host's battle; after that only they are told
const PEER_DESYNCS = 2;
const MAX_TURN_CMDS = 64;
// all of one player's orders in a turn, apart from battle results: every machine runs each of them
const MAX_TURN_CHARS = 65536;
const MAX_CMD_CHARS = 32768,
  // a battle report lists every surviving unit and structure, so it may be much larger than an order
  MAX_RESULT_CHARS = 1 << 21;
const REPORT_WAIT = 15000;
// A battle waiting for a player who has not finished loading: after this long the host may go on without them (the
// computer takes their side, as when a player leaves). Straight away when their battle could not start at all.
export const LOAD_SKIP_MS = 60000;
// how often a loading machine tells the others how far it got
const BEACON_MS = 2000;
// a waiting machine says it has heard nothing from a player after this long
const LOAD_QUIET_MS = 10000;
// A turn from the host is taken only in the shape the host sends: a turn number not run yet and not far ahead, and a
// list of [player, order] pairs of sane length. Anything else is dropped (the game then waits for a real turn), so a
// bad host can stall a game but not break a player's loop or fill their memory with turns.
const TURNS_AHEAD = 1024,
  MAX_TURN_LIST = 8192;
export function turnShape(m, now, lock = null) {
  if (!Number.isInteger(m.n) || m.n < now || m.n > now + TURNS_AHEAD) return false;
  const cmds = m.cmds;
  if (!Array.isArray(cmds) || cmds.length > MAX_TURN_LIST) return false;
  for (const entry of cmds) {
    if (!Array.isArray(entry) || entry.length !== 2 || !Number.isInteger(entry[0])) return false;
    const command = entry[1];
    if (!command || typeof command !== 'object' || Array.isArray(command) || typeof command.c !== 'string') return false;
    if (lock && !acceptsOrder(lock, entry[0], command)) return false;
  }
  return true;
}
const TAGGED = new Set(['cmd', 'loaded', 'go', 'turn', 'ack', 'desync', 'resume', 'leftout', 'spectatorDone']);
// While a multiplayer battle loads, each machine tells the others which loading step it is on (a joiner the host, the
// host everyone), until its battle begins. The host can then tell a player still loading from one that is gone or
// whose battle failed to start, and the players can see what the host is doing.
export function loadBeacon(net, stage = loadStage) {
  if (!net?.session) return () => {};
  const say = () => {
    const now = stage() || {},
      m = { k: 'loading', stage: String(now.stage || '').slice(0, 64) };
    if (now.failed) m.failed = true;
    try {
      if (net.me === 0) net.session.broadcast(m);
      else net.session.send(0, m);
    } catch {}
  };
  say();
  const timer = setInterval(say, BEACON_MS);
  return () => clearInterval(timer);
}
// What another machine is doing: it names its loading stage in English.
const stageWords = stage => {
  const text = ownLine(stage);
  return text === stage ? stage.toLowerCase() : text;
};
// The loading screen's words for a lockstep's waitInfo().
export function waitText(info) {
  if (!info) return '';
  if (info.leftOut)
    return ownText('The host went on without you.') + (info.campaign ? ownText(' You are back in the galaxy once the battle is over.') : '');
  if (info.lost) return ownText('The connection to the host was lost.');
  if (!info.pending.length) return '';
  const one = e =>
    e.failed
      ? ownText('{name} (the battle could not start on their machine)', { name: e.name })
      : e.quiet * 1000 >= LOAD_QUIET_MS
        ? ownText('{name} (no word for {quiet} s)', { name: e.name, quiet: e.quiet })
        : `${e.name}${e.stage ? ` (${stageWords(e.stage)})` : ''}`;
  let text = ownText('Waiting for {one}', { one: info.pending.map(one).join(', ') });
  const left = Math.ceil(LOAD_SKIP_MS / 1000) - info.waited;
  if (info.host && !info.canSkip && info.waited >= 10 && left > 0) text += '. ' + ownText('You can go on without them in {left} s.', { left });
  return text;
}
function loadStage() {
  const g = globalThis;
  return { stage: g.loadLog?.at?.(-1)?.[1] || '', failed: !!g.loadFailed };
}

// an order as a peer receives it: plain data made in this window
export function wireCopy(cmd) {
  if (!cmd || typeof cmd !== 'object') return cmd;
  try {
    return JSON.parse(JSON.stringify(cmd));
  } catch {
    return cmd;
  }
}

const F64 = new Float64Array(1),
  U32 = new Uint32Array(F64.buffer);

export function stateHash(world, keep = null) {
  let h = 0x811c9dc5 | 0;
  const mixInt = v => {
    h = Math.imul(h ^ (v | 0), 0x01000193);
  };
  const mix = v => {
    F64[0] = v || 0;
    mixInt(U32[0]);
    mixInt(U32[1]);
  };
  mix(world.time);
  for (const x of simRandomState()) mixInt(x);
  for (const p of world.players) {
    mix(p.credits);
    mixInt(p.id);
  }
  mixInt(world.units.length);
  mixInt(world.projectiles.length);
  for (const u of world.units) {
    const g = unitHash([u.x, u.y, u.heading, u.health, u.shield]);
    mixInt(u.id);
    mixInt(g);
    if (keep) {
      keep.ids.push(u.id);
      keep.hs.push(g);
    }
  }
  return h >>> 0;
}

export class Lockstep {
  constructor(game, net) {
    this.game = game;
    this.net = net;
    this.epoch = net.epoch || 0;
    this.session = net.session;
    this.me = net.me;
    this.host = net.me === 0;
    this.turns = new Map();
    this.tick = 0;
    this.started = false;
    this.ackOf = new Map();
    this.loaded = new Set();
    this.hashes = new Map();
    this.unitLog = [];
    this.orderLog = [];
    this.log = [];
    this.collected = [];
    this.issued = DELAY - 1;
    this.playerOf = new Map(
      game.setup.players
        .flatMap((cfg, i) => (cfg.peers || [cfg.peer]).map(peer => [peer, cfg.human ? i : -1]))
        .filter(([peer, i]) => peer !== undefined && i >= 0)
    );
    this.peers = [...new Set([...this.playerOf.keys(), ...(net.spectators || [])])].filter(p => p !== 0);
    this.gone = new Set(net.gone || []);
    this.hostPlayer = this.playerOf.get(0) ?? -1;
    this.playing = new Set(this.playerOf.values());
    this.galactic = game.galactic === true || game.setup.mode === 'galactic';
    this.cheatsEnabled = game.setup.cheats === true;
    this.turnUsage = new Map();
    this.modShares = new Map();
    this.watchers = (net.spectators || []).filter(p => !this.playerOf.has(p));
    this.watcherNames = new Map(this.watchers.map((p, i) => [p, game.setup.spectatorNames?.[i] || 'Spectator']));
    this.myChat = this.chatId(this.me);
    this.resumed = -1;
    this.pausedAt = -1;
    this.pausePending = false;
    this.onMessage = this.session.on('message', (from, message, wireLength) => this.receive(from, message, wireLength));
    this.offLeave = this.session.on('leave', peer => this.dropped(peer));
    this.offClosed = this.session.on('closed', why => {
      if (!this.game.over)
        this.game.message(closedText(this.session, why), 'bad');
      this.lost = true;
    });
    for (let n = 0; n < DELAY; n++) this.turns.set(n, []);
    // hot join: players who took a slot wait here until the next turn puts everyone back on the host's battle
    this.joins = [];
    // a galaxy talks on a channel of the lobby connection; hot join works on the connection itself. A galaxy player
    // leaves with the page (the galaxy window also closes when a campaign moves on to the next)
    const lobby = this.session.raw || this.session;
    if (this.host && net.hot) this.hot = HotJoin.for(game, lobby, net.hot, this.hotBinding());
    else if (!this.host && game.setup.hotjoin && !game.galactic) leaveWithBattle(game, lobby);
    this.stalls = new StallLog(this);
    if (typeof window !== 'undefined') window.stallLog = this.stalls;
    this.pinger = setInterval(() => {
      if (this.lost) return;
      const t = performance.now();
      if (this.host) {
        for (const p of this.peers) if (!this.gone.has(p)) this.session.send(p, { k: 'ping', t });
      } else this.session.send(0, { k: 'ping', t });
    }, 2000);
    // what each machine last said while loading: { at, stage, failed }
    this.heardAt = new Map();
    if (!game.galactic) this.connectionNow();
  }

  // A battle starts on a connection that may already have changed: a player the host lost while this battle was still
  // loading left before this lockstep was listening, and a joiner may already have lost the host.
  connectionNow() {
    const lobby = this.session.raw || this.session;
    if (!(lobby?.links instanceof Map)) return;
    if (this.host) {
      for (const p of this.peers) if (!lobby.links.has(p)) this.dropped(p);
    } else if (!lobby.links.has(0) || (lobby.closing && !lobby.roomless)) this.lost = true;
  }

  // What the host's mod scripts show goes to the other players over this connection. A battle on land and in space has a
  // part for each front.
  shareMods(share, front = 'main') {
    share.connect({
      host: this.host,
      seat: peer => this.seatOf(peer),
      // on the galaxy map the people who play one faction together are told apart
      person: peer => (this.galactic ? this.playerOf.get(peer) : undefined),
      send: (peer, message) => {
        if (!this.closed && !this.gone.has(peer)) this.tx(peer, { ...message, front });
      }
    });
    this.modShares.set(front, share);
    for (const peer of this.loaded) if (peer !== 0) share.join(peer);
  }

  // The player a person plays, as scripts name them, or undefined for someone who only watches.
  seatOf(peer) {
    const pid = this.playerOf.get(peer);
    return this.galactic && pid !== undefined ? String(this.game.setup.players[pid].faction).toUpperCase() : pid;
  }

  tx(peer, m) {
    this.session.send(peer, { ...m, e: this.epoch });
  }
  bc(m) {
    this.session.broadcast({ ...m, e: this.epoch });
  }

  get authoritative() {
    return !!(this.campaignStream || this.tacticalStream);
  }

  close() {
    this.closed = true;
    this.connection?.close();
    this.tacticalStream?.close();
    this.game.stopBeacon?.();
    clearTimeout(this.reportTimer);
    this.onMessage?.();
    this.offLeave?.();
    this.offClosed?.();
    clearInterval(this.pinger);
    clearInterval(this.loadedTimer);
    clearInterval(this.waitTimer);
  }

  frame(owed, limit, extra, stepMs = 0) {
    this.owedNow = owed;
    this.stalls.frame(owed, limit, extra, stepMs);
  }

  netStats(stepSec) {
    const now = performance.now(),
      r = (this.rate ||= { t: now, tick: this.tick, tps: 0 });
    if (now - r.t >= 500) {
      r.tps = ((this.tick - r.tick) * 1000) / (now - r.t);
      r.t = now;
      r.tick = this.tick;
    }
    const g = this.game,
      speed = g.speed || 1,
      pings = [...this.stalls.pings.values()].map(l => l[l.length - 1]).filter(v => v >= 0);
    const ping = pings.length ? Math.max(...pings) : null,
      list = this.stalls.list;
    return {
      tps: r.tps,
      target: g.paused || g.over ? 0 : speed / stepSec,
      turns: r.tps / TURN,
      ping,
      behind: Math.max(0, Math.round(this.owedNow || 0)),
      stalls: list.length,
      stallMs: list.reduce((a, e) => a + e.ms, 0),
      now: this.stalls.ep ? this.stalls.ep.cause : null,
      delay: (DELAY * TURN * stepSec * 1000) / speed + (this.host || ping === null ? 0 : ping / 2),
      desync: !!this.desynced,
      host: this.host
    };
  }

  clock() {
    const g = this.game;
    return g.world ? g.world.time : g.galaxy?.time || 0;
  }

  player(pid) {
    return this.game.netPlayer ? this.game.netPlayer(pid) : this.game.world.players[pid];
  }

  ready() {
    this.spaceUnavailable ||= !!this.game.orbitalRTS?.failed;
    return new Promise(done => {
      if (this.started) {
        done();
        return;
      }
      this.go = done;
      this.waitSince = performance.now();
      clearInterval(this.waitTimer);
      this.waitTimer = setInterval(() => this.showWait(), 1000);
      if (this.host) {
        this.loaded.add(0);
        this.checkLoaded();
        if (!this.started) this.showWait();
        return;
      }
      const say = () => {
        if (!this.started && !this.leftOut) this.tx(0, { k: 'loaded', spaceUnavailable: this.spaceUnavailable });
        else clearInterval(this.loadedTimer);
      };
      say();
      this.loadedTimer = setInterval(say, 1000);
    });
  }

  checkLoaded() {
    if (this.started || !this.go || !this.peers.every(p => this.loaded.has(p) || this.gone.has(p))) return;
    this.bc({ k: 'go', spaceUnavailable: this.spaceUnavailable });
    this.begin();
  }
  begin() {
    if (this.started) return;
    this.started = true;
    if (!this.host && this.authoritative && typeof document !== 'undefined') this.connection = monitorConnection(this);
    clearInterval(this.loadedTimer);
    clearInterval(this.waitTimer);
    this.game.loadWait?.(null);
    this.game.stopBeacon?.();
    this.go?.();
    if (this.host && this.net.speed && this.net.speed !== 1 && this.net.sessionSpeed === undefined) this.setSpeed(this.net.speed);
  }

  // Who this machine is still waiting for before the battle can begin, and what each last said.
  waitInfo() {
    const now = performance.now(),
      waited = now - (this.waitSince ?? now),
      name = p =>
        p === 0 && !this.host
          ? this.player(this.hostPlayer)?.name || ownText('the host')
          : this.watcherNames.get(p) || this.player(this.playerOf.get(p))?.name || ownText('a player');
    const ids = this.host ? this.peers.filter(p => !this.loaded.has(p) && !this.gone.has(p)) : this.leftOut || this.lost ? [] : [0];
    const pending = ids.map(p => {
      const h = this.heardAt.get(p);
      return { peer: p, name: name(p), stage: h?.stage || '', quiet: Math.round((h ? now - h.at : waited) / 1000), failed: !!h?.failed };
    });
    return {
      host: this.host,
      waited: Math.round(waited / 1000),
      pending,
      lost: !this.host && !!this.lost,
      leftOut: !!this.leftOut,
      campaign: !!this.game.setup?.campaign,
      canSkip: this.host && !this.game.galactic && pending.length > 0 && (waited >= LOAD_SKIP_MS || pending.some(e => e.failed))
    };
  }

  // the loading screen's line about who the battle waits for
  showWait() {
    if (this.started || this.closed) return;
    const info = this.waitInfo();
    this.game.loadWait?.(info, info.canSkip ? () => this.skipWaiting() : null);
  }

  // The host goes on without the players that have not loaded: each is let go as if they had left (the computer takes
  // their side, or their partner plays it on), and told so.
  skipWaiting() {
    if (!this.host || this.started) return;
    for (const { peer, name } of this.waitInfo().pending) {
      this.tx(peer, { k: 'leftout' });
      console.warn('[lockstep] going on without', name, 'who had not finished loading');
      this.dropped(peer);
    }
  }

  // The host runs its own order from a JSON copy, exactly as its peers get it over the wire. That also keeps the order
  // log from holding objects made in a battle window that has closed: any one of them keeps that whole window alive.
  command(command) {
    if (this.tacticalStream?.view.order) command = this.tacticalStream.view.order(command);
    if (!this.host) return this.tx(0, { k: 'cmd', cmd: command });
    const copy = wireCopy(command);
    if (acceptsOrder(this, this.hostPlayer, copy)) this.collected.push([this.hostPlayer, copy]);
  }

  collectOrder(player, command, wireLength) {
    let usage = this.turnUsage.get(player);
    if (usage?.count >= MAX_TURN_CMDS || !command || typeof command !== 'object') return;
    const report = command.c === 'result';
    if (report && (usage?.report || this.game.mpBattles?.current?.id !== command.id)) return;
    // The decoded frame length already bounds its order. Only measure the exact order near a limit
    // or when a local transport did not provide a frame length.
    const limit = report ? MAX_RESULT_CHARS : MAX_CMD_CHARS;
    // A normal frame adds only a small envelope. Avoid walking huge selections before the size check.
    if (wireLength > limit * 2) return;
    if (!acceptsOrder(this, player, command, true)) return;
    let size = wireLength;
    if (!Number.isSafeInteger(size) || size <= 0 || size > limit || (!report && (usage?.exact || (usage?.characters || 0) + size > MAX_TURN_CHARS))) {
      try {
        size = JSON.stringify(command).length;
        if (!report && usage && !usage.exact && usage.characters + size > MAX_TURN_CHARS) {
          usage.exact = true;
          usage.characters = 0;
          for (const [sender, order] of this.collected)
            if (sender === player && order.c !== 'result') usage.characters += JSON.stringify(order).length;
        }
      } catch {
        return;
      }
      if (size > limit) return;
    }
    if (!usage) this.turnUsage.set(player, (usage = { count: 0, characters: 0, report: false, exact: false }));
    if (report) usage.report = true;
    else {
      if (usage.characters + size > MAX_TURN_CHARS) return;
      usage.characters += size;
    }
    usage.count++;
    this.collected.push([player, command]);
  }

  receive(from, m, wireLength) {
    if (!m || typeof m !== 'object' || typeof m.k !== 'string') return;
    if (this.host ? !this.peers.includes(from) : from !== 0) return;
    if (!this.started) {
      const h = this.heardAt.get(from) || { stage: '', failed: false };
      h.at = performance.now();
      if (m.k === 'loading') {
        h.stage = typeof m.stage === 'string' ? m.stage.slice(0, 64) : '';
        h.failed = m.failed === true;
      }
      this.heardAt.set(from, h);
      if (m.k === 'loading') return;
    } else if (m.k === 'loading') return;
    if (this.connection) this.connection.heard(performance.now());
    if (m.k === 'ping') {
      if (this.host && m.probe === true && Number.isFinite(m.t)) {
        const reply = { k: 'pong', probe: true, t: m.t };
        if (this.session.sendFast) this.session.sendFast(from, reply);
        else this.session.send(from, reply);
      } else this.session.send(from, { k: 'pong', t: m.t });
      return;
    }
    if (m.k === 'pong') {
      if (m.probe === true) this.connection?.echo(m.t, performance.now());
      else if (Number.isFinite(m.t)) this.stalls.ping(from, performance.now() - m.t);
      return;
    }
    if (m.k === 'stallq') {
      this.session.send(from, { k: 'stalls', text: this.stalls.report() });
      return;
    }
    if (m.k === 'stalls') {
      const who = this.host ? this.player(this.playerOf.get(from))?.name || 'A player' : this.player(this.hostPlayer)?.name || ownText('The host');
      this.stalls.show(`${who}: ${String(m.text || '').slice(0, 600)}`);
      return;
    }
    if (m.k === 'resync') {
      this.resyncFrom(from, m);
      return;
    }
    if (m.k === 'desyncrep') {
      if (this.host && (m.e | 0) === this.epoch) this.gotReport(from, m.data);
      return;
    }
    if (m.k === 'desynctext') {
      if (from === 0 && typeof m.text === 'string') this.showReport(m.text);
      return;
    }
    if (TAGGED.has(m.k) && (m.e | 0) !== this.epoch) return;
    if (m.k.startsWith('mod')) {
      if (m.e === this.epoch && !this.gone.has(from)) this.modShares.get(m.front)?.receive(from, m);
      return;
    }
    if (this.tacticalStream && m.k.startsWith('battle')) {
      if (m.e === this.epoch && !this.gone.has(from)) this.tacticalStream.receive(from, m);
      return;
    }
    if (this.campaignStream && m.k.startsWith('campaign')) {
      if (m.e === this.epoch && !this.gone.has(from)) this.campaignStream.receive(from, m);
      return;
    }
    if (this.host) {
      const pid = this.playerOf.get(from);
      if (m.k === 'spectatorDone') {
        if (this.started && !this.galactic && this.game.setup.campaign && this.watchers.includes(from)) this.dropped(from);
        return;
      }
      if (m.k === 'cmd') {
        if (pid !== undefined && !this.gone.has(from)) this.collectOrder(pid, m.cmd, wireLength);
      } else if (m.k === 'loaded') {
        // a player the battle went on without stays out of it: it would start from a turn long gone
        if (this.gone.has(from)) {
          this.tx(from, { k: 'leftout' });
          return;
        }
        this.loaded.add(from);
        for (const share of this.modShares.values()) share.join(from);
        if (this.started) this.tx(from, { k: 'go', spaceUnavailable: this.spaceUnavailable });
        else {
          if (this.game.orbitalRTS && m.spaceUnavailable) this.spaceUnavailable = true;
          this.checkLoaded();
        }
      } else if (m.k === 'chat' && this.chatId(from) !== undefined && (this.chatGate ||= rateGate(CHAT_BURST, CHAT_RATE))(from))
        this.chat(this.chatId(from), m.text, !!m.team);
      else if (m.k === 'ack' && !this.authoritative) {
        // only a turn the host has issued, never backwards; only players' hashes can call a desync
        if (!Number.isInteger(m.n) || m.n > this.issued || m.n < (this.ackOf.get(from) ?? -1)) return;
        this.ackOf.set(from, m.n);
        if (m.h !== undefined && pid !== undefined) this.heardHash(from, m.n, m.h, m.battle);
      }
    } else {
      if (m.k === 'turn' && !this.authoritative) {
        if (this.turns.size < TURNS_AHEAD && !this.turns.has(m.n) && turnShape(m, Math.floor(this.tick / TURN), this))
          this.turns.set(m.n, m.cmds);
      }
      else if (m.k === 'go') {
        this.spaceUnavailable = !!m.spaceUnavailable;
        if (!this.leftOut) this.begin();
      } else if (m.k === 'leftout') {
        if (from !== 0 || this.started || this.leftOut) return;
        this.leftOut = true;
        clearInterval(this.loadedTimer);
        this.game.stopBeacon?.();
        this.showWait();
      }
      else if (m.k === 'desync') this.desync(m.n, !!m.alone);
      else if (m.k === 'resume' && !this.authoritative) this.lift(m.n);
      else if (m.k === 'chat') this.game.chatLine?.(this.speaker(m.from), m.text, m.team, m.from === this.myChat);
    }
  }

  // Compare the battle at the check itself. The host can finish a battle between
  // computing the hash and receiving the acknowledgments for that turn.
  recordBattleWait(peer, turn, battle) {
    if (!this.galactic || !Number.isSafeInteger(battle) || battle <= 0) return;
    const check = this.unitLog.find(entry => entry.n === turn);
    if (battle > (check?.completedBattles || 0)) return;
    const votes = this.heard.get(turn);
    (votes.staleBattles ||= new Map()).set(peer, battle);
  }

  repeatedBattleWait(turn, peer) {
    const battle = this.heard.get(turn)?.staleBattles?.get(peer);
    return !!battle && this.heard.get(turn - HASH_EVERY)?.staleBattles?.get(peer) === battle;
  }

  // Wait for other players to weigh in before deciding whether to reload the campaign.
  heardHash(peer, n, h, battle) {
    const ours = this.hashes.get(n);
    if (ours === undefined || this.desynced || (!this.galactic && this.doubted?.has(peer))) return;
    const turn = (this.heard ||= new Map()).get(n) || { agree: new Set(), differ: new Set(), timer: 0 };
    this.heard.set(n, turn);
    if (turn.done || turn.agree.has(peer) || turn.differ.has(peer)) return;
    if (this.heard.size > 16)
      for (const [check, votes] of this.heard)
        if (check < n - 16 * HASH_EVERY && (!votes.timer || votes.done)) this.heard.delete(check);
    (h === ours ? turn.agree : turn.differ).add(peer);
    if (h !== ours && Number.isInteger(h)) this.recordBattleWait(peer, n, battle);
    if (!turn.differ.size) return;
    const players = this.peers.filter(p => this.playerOf.has(p) && !this.gone.has(p));
    if (players.every(p => turn.agree.has(p) || turn.differ.has(p))) this.judge(n);
    else turn.timer ||= setTimeout(() => this.judge(n), SECOND_OPINION_MS);
  }

  judge(n) {
    const turn = this.heard?.get(n);
    if (!turn || turn.done || this.closed) return;
    turn.done = true;
    clearTimeout(turn.timer);
    if (this.desynced || !turn.differ.size) return;
    // Different campaign players can fall behind at different battles. Keep comparing
    // isolated players so two independent mismatches at the same check can trigger recovery.
    const counts = (this.game.setup.peerDesyncs ||= {});
    const eligible = new Set([...turn.differ].filter(peer => !this.gone.has(peer) && (counts[peer] || 0) < PEER_DESYNCS));
    // A client still waiting in a completed battle cannot catch up by running more
    // turns. Allow one such recovery per campaign, within the usual reload limits.
    const stranded =
      this.galactic &&
      eligible.size === 1 &&
      turn.agree.size > 0 &&
      !this.game.setup.recoveredBattleWait &&
      this.repeatedBattleWait(n, [...eligible][0]) &&
      this.canResync();
    if (stranded) this.game.setup.recoveredBattleWait = true;
    const confirmed = this.galactic && (eligible.size >= 2 || stranded);
    const alone = [...turn.differ].filter(peer => (!confirmed && turn.agree.size > 0) || !eligible.has(peer));
    for (const peer of alone) {
      if (this.gone.has(peer) || (this.doubted ||= new Set()).has(peer)) continue;
      this.doubted.add(peer);
      this.tx(peer, { k: 'desync', n, alone: 1 });
      console.warn('[lockstep] player', peer, 'disagrees with the others at turn', n);
    }
    if (alone.length === turn.differ.size) return;
    for (const peer of eligible) counts[peer] = (counts[peer] || 0) + 1;
    this.desynced = true;
    this.bc({ k: 'desync', n });
    this.desync(n);
  }

  dropped(peer) {
    if (!this.host || this.gone.has(peer)) return;
    this.gone.add(peer);
    const pid = this.playerOf.get(peer);
    if (pid !== undefined && [...this.playerOf].every(([p, i]) => i !== pid || this.gone.has(p))) this.collected.push([pid, { c: 'left' }]);
    else if (pid !== undefined) this.game.peerLeft?.(peer, pid);
    this.checkLoaded();
  }

  togglePause() {
    if (!this.host) {
      if (askAsAdmin(this.game.paused ? 'resume' : 'pause')) return;
      this.game.message(ownText('Only the host can pause the game.'), 'bad');
      return;
    }
    if (this.game.paused) {
      this.bc({ k: 'resume', n: this.pausedAt });
      this.lift(this.pausedAt);
    } else if (!this.pausePending) {
      // Repeated presses before the scheduled turn must not pause the game again just after resume.
      this.pausePending = true;
      this.command({ c: 'pause' });
    }
  }
  setSpeed(s) {
    if (!this.host && !this.game.anyoneSetsSpeed) {
      if (askAsAdmin(`speed ${s}`)) return;
      this.game.message(ownText('Only the host can change the game speed.'), 'bad');
      return;
    }
    this.command({ c: 'speed', s });
  }
  lift(n) {
    this.resumed = Math.max(this.resumed, n);
    if (this.game.userPaused && this.pausedAt <= this.resumed) this.applyPause(false);
  }

  applyPause(paused) {
    this.pausePending = false;
    this.game.paused = this.game.userPaused = paused;
    this.game.networkPauseChanged?.(paused);
    if (paused && !this.host) {
      const name = this.net.hostName || this.watcherNames.get(0) || this.game.setup.players[this.hostPlayer]?.name;
      this.game.message(name ? ownText('The host ({name}) has paused the game.', { name }) : ownText('The host has paused the game.'));
    }
  }

  say(text, team) {
    text = String(text || '')
      .slice(0, CHAT_MAX)
      .trim();
    if (!text) return;
    if (text.toLowerCase() === '/stalls') {
      this.stalls.show(`You: ${this.stalls.report()}`);
      console.info('[stalls]', this.stalls.report(true));
      if (this.host) this.session.broadcast({ k: 'stallq' });
      else this.session.send(0, { k: 'stallq' });
      return;
    }
    if (this.host) this.chat(this.myChat, text, team);
    else this.session.send(0, { k: 'chat', text, team });
  }
  chatId(peer) {
    if (this.playerOf.has(peer)) return this.playerOf.get(peer);
    return this.watchers.includes(peer) ? 's' + peer : undefined;
  }
  speaker(id) {
    if (typeof id !== 'string') return this.player(id);
    const peer = +id.slice(1);
    if (!this.watcherNames.has(peer)) return null;
    return { name: this.watcherNames.get(peer), spectator: true, team: undefined, color: SPECTATOR_COLOR };
  }
  chat(pid, text, team) {
    text = String(text || '')
      .slice(0, CHAT_MAX)
      .trim();
    const from = this.speaker(pid);
    if (!text || !from) return;
    const to = [...this.playerOf, ...this.watchers.map(p => [p, 's' + p])];
    for (const [peer, id] of to) {
      if (this.gone.has(peer)) continue;
      const watching = typeof id === 'string';
      if (team && (from.spectator ? !watching : watching || this.player(id)?.team !== from.team)) continue;
      if (peer === 0) this.game.chatLine?.(from, text, team, pid === this.myChat);
      else this.session.send(peer, { k: 'chat', from: pid, text, team });
    }
  }

  waitingFor() {
    if (this.authoritative) return [];
    if (!this.host) return [this.player(this.hostPlayer)?.name || ownText('the host')];
    const n = Math.floor(this.tick / TURN);
    return this.peers
      .filter(p => !this.gone.has(p) && (this.ackOf.get(p) ?? -1) < n - MAX_AHEAD)
      .map(p => this.player(this.playerOf.get(p))?.name || ownText('a player'));
  }

  // alone: only this player's battle drifted from the others'; nobody reloads for it
  desync(n, alone = false) {
    this.isolated = alone;
    this.desynced = true;
    this.desyncAt ??= n;
    console.warn('[lockstep] desync at turn', n);
    const report = this.canReport();
    if (report) import('./savegame.js').then(m => (this.saveMod = m));
    if (this.host && report) {
      this.reportFor = { n, peers: new Set(this.peers.filter(p => !this.gone.has(p))), got: new Map(), mine: null };
      this.collected.push([this.hostPlayer, { c: 'desyncdump', n }]);
      this.reportTimer = setTimeout(() => this.finishReport(), REPORT_WAIT);
    }
    const { galactic } = this.game;
    if (this.canResync()) {
      this.game.message(galactic ? ownText("The galaxy has drifted apart between the players (turn {n}). Everyone will reload the host's galaxy…", { n }) : ownText("The battle has drifted apart between the players (turn {n}). Everyone will reload the host's battle…", { n }), 'bad');
      if (this.host && !report) this.wantResync = true;
      return;
    }
    this.game.message(
      alone
        ? galactic ? ownText("Your galaxy has drifted apart from the other players' (turn {n}). It goes on, but no longer in agreement.", { n }) : ownText("Your battle has drifted apart from the other players' (turn {n}). It goes on, but no longer in agreement.", { n })
        : galactic ? ownText('The galaxy has drifted apart between the players (turn {n}). It goes on, but no longer in agreement.', { n }) : ownText('The battle has drifted apart between the players (turn {n}). It goes on, but no longer in agreement.', { n }),
      'bad'
    );
  }

  canReport() {
    const g = this.game;
    return !!((g.world || g.galactic) && !g.over);
  }

  dump(bad, at) {
    const g = this.game,
      M = this.saveMod;
    const rec = { bad, at, orders: this.orderLog.slice() };
    let diagP = null,
      saveP = null;
    try {
      saveP = M ? M.snapshotNow(g).catch(e => ({ failed: String(e.message || e) })) : null;
      if (g.galactic) {
        rec.galaxy = galaxyDetail(g);
        rec.aiOrder = {
          goals: [...(g.ai?.shared?.defs?.keys() || [])],
          plans: [...(g.ai?.plans?.defs?.values() || [])].map(plan => plan.path)
        };
        rec.rng = { draws: simRandomDraws(), state: simRandomState() };
        const k = this.unitLog.find(k => k.n === bad);
        rec.record = k ? { ids: k.ids, hs: k.hs, assignments: k.assignments } : null;
      } else if (g.mirror?.worker) diagP = g.mirror.diag(bad * TURN);
      else {
        rec.units = unitDetail(g.world);
        rec.rng = { draws: simRandomDraws(), state: simRandomState() };
        const k = this.unitLog.find(k => k.n === bad);
        rec.record = k ? { ids: k.ids, hs: k.hs } : null;
        rec.routes = g.world.paths?.routeLog ? g.world.paths.routeLog.slice() : null;
      }
    } catch (e) {
      console.error('[lockstep] desync report', e);
    }
    Promise.all([diagP, saveP])
      .then(async ([d, save]) => {
        if (d) Object.assign(rec, { units: d.units, rng: d.rng, record: d.record, routes: d.routes });
        if (save && !save.failed) rec.save = save;
        if (this.host) this.gotReport(0, null, rec);
        else if (M) this.session.send(0, { k: 'desyncrep', e: this.epoch, data: await M.packSave(rec) });
      })
      .catch(e => console.error('[lockstep] desync report', e));
  }

  async gotReport(from, packed, rec = null) {
    const R = this.reportFor;
    // only the peers this report asked, once each, before anything is unpacked
    if (!R || R.done || (from !== 0 && (!R.peers.has(from) || R.requested?.has(from)))) return;
    // Reserve this report before the first await so duplicate deliveries cannot unpack in parallel.
    if (from !== 0) (R.requested ||= new Set()).add(from);
    try {
      if (!rec) rec = await (this.saveMod || (await import('./savegame.js'))).unpackSave(packed);
    } catch (e) {
      console.error('[lockstep] desync report from a player could not be read', e);
      return;
    }
    if (this.reportFor !== R || R.done || !rec || rec.bad !== R.n || !Array.isArray(rec.orders)) return;
    if (from === 0) R.mine = rec;
    else if (R.peers.has(from)) R.got.set(from, rec);
    if (R.mine && [...R.peers].every(p => R.got.has(p) || this.gone.has(p))) this.finishReport();
  }

  finishReport() {
    const R = this.reportFor;
    if (!R || R.done) return;
    R.done = true;
    clearTimeout(this.reportTimer);
    const parts = [];
    for (const p of R.peers) {
      const name = this.player(this.playerOf.get(p))?.name || 'player ' + p,
        theirs = R.got.get(p);
      if (!R.mine || !theirs) {
        parts.push(`[desync report] turn ${R.n}: no report from ${R.mine ? name : 'the host'}`);
        continue;
      }
      try {
        parts.push((R.mine.galaxy ? compareGalaxyReports : compareReports)(R.mine, theirs, name));
      } catch (e) {
        parts.push(`[desync report] turn ${R.n}: the reports could not be compared (${e.message || e})`);
      }
    }
    const text = parts.join('\n\n');
    this.reportText = text;
    this.showReport(text, R);
    if (this.canResync()) this.wantResync = true;
    else this.bc({ k: 'desynctext', text });
  }

  showReport(text, raw = null) {
    console.warn(text);
    if (typeof window !== 'undefined') (window.desyncReports ||= []).push({ text, raw });
  }

  canResync() {
    // A campaign can queue recovery during combat. Only take the snapshot back on the map.
    const available = this.galactic ? this.net.relaunch && !this.game.over : this.canRelaunch();
    return !!available && !this.isolated && !this.noResync && (this.game.setup?.resyncs || 0) < MAX_RESYNCS;
  }

  // the game can be put back on a host snapshot: a skirmish battle that is still going, or a multiplayer galaxy
  // between battles
  canRelaunch() {
    const g = this.game,
      s = g.setup || {};
    if (!this.net.relaunch || g.over) return false;
    if (this.galactic)
      return !g.noSave && !g.busy && !g.mpBattles?.current && !g.held && !g.story?.choices?.size && !g.ai?.goals?.selecting;
    return !!(g.world && !s.campaign && !s.linkedTactical);
  }

  nextSetup(joins = null) {
    const { net, restore, keepReport, ...rest } = this.game.setup;
    const s = JSON.parse(JSON.stringify(rest));
    if (!joins) s.resyncs = (s.resyncs || 0) + 1;
    s.restoreSlot = -1;
    // a player the computer took over stays the computer's in the relaunched battle
    s.players.forEach((p, i) => {
      const live = this.player(i);
      if (p.human && (live?.human === false || live?.left)) {
        p.human = false;
        p.difficulty ||= 'medium';
        delete p.peers;
        delete p.left;
      }
    });
    for (const join of joins || []) this.seatJoin(s.players[join.player], join);
    return s;
  }

  // Hot join (host): a slot taken while the battle runs. The slot's player becomes the joining player's, or, when
  // someone still plays it, the joining player plays it with them.
  hotBinding() {
    return {
      take: (seat, peer, name) => {
        // a galaxy in a battle takes the player in once the battle is over
        const g = this.game;
        if (!this.game.setup.players[seat.player] || g.over || !(this.canRelaunch() || g.galactic)) return false;
        if (!this.canRelaunch()) (this.session.raw || this.session).send(peer, { k: 'chat', name: '', text: 'A battle is being fought: you join when it is over.' });
        this.joins.push({ player: seat.player, peer, name });
        return true;
      },
      // the leaving player's forces go to the computer through the 'left' order every machine runs
      left: () => {}
    };
  }

  seatJoin(p, { peer, name }) {
    if (!p) return;
    const live = [...(p.peers || [p.peer])].filter(x => x !== undefined && x !== null && (x === 0 || (this.peers.includes(x) && !this.gone.has(x))));
    if (p.human && live.length) Object.assign(p, { peer: live[0], peers: [...live, peer] });
    else {
      Object.assign(p, { human: true, peer, name });
      delete p.peers;
      delete p.left;
    }
  }

  async sendState(joins = null) {
    try {
      const { snapshotNow, packSave } = await import('./savegame.js');
      const snap = await snapshotNow(this.game);
      const save = await packSave(snap);
      if (this.closed) return;
      const setup = this.nextSetup(joins),
        to = this.epoch + 1;
      const joined = joins ? joins.map(j => j.name).join(', ') : '';
      this.session.broadcast({ k: 'resync', to, setup, save, ...(joins ? { join: joined } : { report: this.reportText }) });
      const gen = this.game.galactic ? globalThis.parent?.mpGalaxy?.gen : undefined;
      for (const j of joins || []) (this.session.raw || this.session).send(j.peer, { k: 'hot', setup, save, epoch: to, gen });
      this.relaunch(setup, snap, to);
    } catch (e) {
      console.error('[lockstep] resync', e);
      this.giveUp();
    }
  }

  resyncFrom(from, m) {
    if (this.host || from !== 0 || this.closed || this.resyncing || m.to !== this.epoch + 1 || !this.net.relaunch || !m.save) return;
    if (!validMatchSetup(m.setup, this.cheatsEnabled, this.game.setup, this.me)) return this.giveUp();
    this.resyncing = true;
    if (typeof m.report === 'string' && m.report) this.showReport(m.report);
    if (typeof m.join === 'string' && m.join) this.game.message(this.game.galactic ? ownText("{join} joined the game. Loading the host's galaxy…", { join: m.join.slice(0, 80) }) : ownText("{join} joined the game. Loading the host's battle…", { join: m.join.slice(0, 80) }));
    else this.game.message(this.galactic ? ownText("Loading the host's galaxy…") : ownText("Loading the host's battle…"), 'bad');
    import('./savegame.js')
      .then(({ unpackMatchSave }) => unpackMatchSave(m.save, m.setup))
      .then(
        snap => {
          if (!this.closed) this.relaunch(m.setup, snap, m.to);
        },
        e => {
          console.error('[lockstep] resync', e);
          if (!this.closed) this.giveUp();
        }
      );
  }

  giveUp() {
    this.resyncing = false;
    this.wantResync = false;
    this.noResync = true;
    this.game.message(this.galactic ? ownText('The galaxy could not be put back in agreement. It goes on, but no longer in agreement.') : ownText('The battle could not be put back in agreement. It goes on, but no longer in agreement.'), 'bad');
  }

  relaunch(setup, snap, epoch) {
    const g = this.game,
      rig = g.renderer?.rig,
      view = rig ? { x: rig.x, y: rig.y, dist: rig.dist, yaw: rig.yaw, pitch: rig.pitch } : null;
    const net = { ...this.net, epoch, gone: this.host ? [...this.gone] : [], speed: this.host ? g.speed || 1 : 1 };
    // the battle report so far (who built and lost what, the graphs over time) lives outside the saved battle:
    // it goes on into the relaunched battle instead of starting again at nothing
    let keepReport = null;
    try {
      keepReport = g.keepReport?.() || null;
    } catch (e) {
      console.warn('[lockstep] battle report', e);
    }
    this.close();
    (this.session.raw || this.session).relaunching = true;
    const restore = snap.mode === 'galactic' ? snap.galaxy : snap;
    this.net.relaunch({ ...setup, restore, keepView: view, keepReport, net });
  }

  behind() {
    return this.host ? 0 : Math.max(0, Math.max(...this.turns.keys(), 0) - Math.floor(this.tick / TURN) - DELAY);
  }

  step() {
    if (!this.started || (this.authoritative && !this.host)) return false;
    const n = Math.floor(this.tick / TURN);
    if (this.tick % TURN === 0 && !this.turnBegun) {
      if (this.resyncing) {
        this.blocked = 'putting the battle back in agreement';
        return false;
      }
      if (this.wantResync && this.host && (!this.galactic || this.canRelaunch())) {
        this.wantResync = false;
        this.resyncing = true;
        this.blocked = 'putting the battle back in agreement';
        this.sendState();
        return false;
      }
      if (this.joins.length && this.host && this.canRelaunch()) {
        this.resyncing = true;
        this.blocked = 'bringing in a player';
        this.sendState(this.joins.splice(0));
        return false;
      }
      if (this.host) {
        const late = this.authoritative ? [] : this.peers.filter(p => !this.gone.has(p) && (this.ackOf.get(p) ?? -1) < n - MAX_AHEAD);
        if (late.length) {
          this.blocked = 'waiting for ' + late.map(p => this.player(this.playerOf.get(p))?.name || ownText('a player')).join(', ');
          return false;
        }
        while (this.issued < n + DELAY) {
          const t = ++this.issued,
            cmds = this.collected.splice(0);
          this.turnUsage.clear();
          this.turns.set(t, cmds);
          if (!this.authoritative) this.bc({ k: 'turn', n: t, cmds });
        }
      }
      const cmds = this.turns.get(n);
      if (!cmds) {
        this.blocked = 'no turn yet from the host';
        return false;
      }
      this.turns.delete(n);
      this.turnBegun = true;
      if (!this.tacticalStream && n % HASH_EVERY === 0) {
        const keep = { n, ids: [], hs: [] };
        if (this.galactic) {
          const battles = this.game.mpBattles;
          keep.battle = battles?.current?.id || 0;
          keep.completedBattles = keep.battle ? keep.battle - 1 : battles?.count || 0;
        }
        const h = this.game.hashState ? this.game.hashState(keep) : stateHash(this.game.world, keep);
        if (!this.game.mirror) {
          this.unitLog.push(keep);
          if (this.unitLog.length > 6) this.unitLog.shift();
        }
        this.hashes.set(n, h);
        if (this.log.length < 10000) this.log.push(h);
      }
      if (this.hashes.size > 64) this.hashes.delete(this.hashes.keys().next().value);
      this.blocked = null;
      for (const [pid, cmd] of cmds) {
        this.orderLog.push([n, pid, cmd]);
        if (this.orderLog.length > 400) this.orderLog.splice(0, 100);
        if (cmd.c === 'desyncdump') {
          if (pid === this.hostPlayer && Number.isInteger(cmd.n)) this.dump(cmd.n, n);
          continue;
        }
        const player = this.player(pid);
        if (!player && pid !== this.hostPlayer) continue;
        if (cmd.c === 'pause') {
          if (pid === this.hostPlayer && n > this.resumed) {
            this.pausedAt = n;
            this.applyPause(true);
          }
          continue;
        }
        if (cmd.c === 'speed') {
          if ((pid === this.hostPlayer || this.game.anyoneSetsSpeed) && (this.game.speeds || [0.5, 1, 2, 4]).includes(+cmd.s)) {
            this.game.speed = +cmd.s;
            this.game.speedChanged?.(player, pid);
          }
          continue;
        }
        if (!player) continue;
        if (cmd.c === 'left') {
          if (player.left) continue;
          const ai = this.game.takeOver(player, pid);
          this.game.message(ai ? ownText('{name} has left the game. The computer takes over their forces.', { name: player.name }) : ownText('{name} has left the game.', { name: player.name }), 'bad');
        }
        let r;
        try {
          if (!this.game.execute && cmd.c === 'tutorialInput') {
            const story = this.game.tacticalStory;
            if (story?.hearsOrdersOf(player)) story.command(this.game.world, cmd);
            continue;
          }
          r = this.game.execute ? this.game.execute(pid, cmd) : execute(this.game.world, player, cmd);
        } catch (e) {
          console.error('[lockstep] command', cmd, e);
          continue;
        }
        if (this.tacticalStream) this.tacticalStream.feedback(pid, cmd, r);
        else if (pid === this.playerOf.get(this.me)) this.game.commandResult(cmd, r);
        else this.campaignStream?.commandResult(pid, cmd, r);
      }
    }
    return true;
  }

  stepped() {
    const ended = this.advance();
    if (ended >= 0) this.ackTurn(ended);
  }

  // Moves on to the next tick; returns the turn that just ended, or -1. A battle stepping on another thread
  // advances as it sends each step and acknowledges the turn once that thread has answered with its hash.
  advance() {
    this.tick++;
    if (this.tick % TURN !== 0) return -1;
    this.turnBegun = false;
    return this.tick / TURN - 1;
  }

  ackTurn(n) {
    if (this.host) return;
    const acknowledgment = { k: 'ack', n };
    if (n % HASH_EVERY === 0) {
      acknowledgment.h = this.hashes.get(n);
      const battle = this.galactic && this.unitLog.find(entry => entry.n === n)?.battle;
      if (battle) acknowledgment.battle = battle;
    }
    this.tx(0, acknowledgment);
  }
}

class StallLog {
  constructor(lock) {
    this.lock = lock;
    this.list = [];
    this.ep = null;
    this.last = 0;
    this.lastStep = 0;
    this.pings = new Map();
  }

  frame(owed, limit, extra, stepMs) {
    const L = this.lock,
      g = L.game,
      now = performance.now(),
      gap = this.last ? now - this.last : 0;
    this.last = now;
    if (!L.started || g.paused || g.over) {
      this.end(now);
      if (g.over && !this.told) {
        this.told = true;
        clearInterval(L.pinger);
        console.info('[stalls] battle over:', this.report(true));
      }
      return;
    }
    if (gap >= 250 && !document.hidden && this.lastStep < gap / 2) this.add('browser pause', gap);
    this.lastStep = stepMs;
    const cause = owed > limit ? extra || L.blocked || 'slow steps' : stepMs > 40 ? 'slow steps' : null;
    if (cause !== (this.ep && this.ep.cause)) {
      this.end(now);
      if (cause) this.ep = { cause, start: now, at: L.clock() };
    }
  }
  end(now) {
    if (this.ep) {
      this.add(this.ep.cause, now - this.ep.start, this.ep.at);
      this.ep = null;
    }
  }
  add(cause, ms, at = this.lock.clock()) {
    if (ms < 100) return;
    this.list.push({ cause, ms, at });
    if (this.list.length > 2000) this.list.shift();
  }

  ping(peer, ms) {
    const l = this.pings.get(peer) || [];
    l.push(ms);
    if (l.length > 300) l.shift();
    this.pings.set(peer, l);
  }

  report(full = false) {
    const L = this.lock,
      clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`,
      sec = ms => (ms / 1000).toFixed(1) + ' s';
    const by = new Map();
    for (const e of this.list) {
      const b = by.get(e.cause) || { n: 0, ms: 0, max: 0 };
      b.n++;
      b.ms += e.ms;
      b.max = Math.max(b.max, e.ms);
      by.set(e.cause, b);
    }
    const total = this.list.reduce((a, e) => a + e.ms, 0);
    let out =
      `at ${clock(L.clock())}: ` +
      (this.list.length
        ? `${this.list.length} stall${this.list.length === 1 ? '' : 's'}, ${sec(total)} in all - ` +
          [...by]
            .sort((a, b) => b[1].ms - a[1].ms)
            .map(([c, b]) => `${c} ${b.n}x ${sec(b.ms)} (longest ${sec(b.max)})`)
            .join('; ')
        : 'no stalls');
    const links = [...this.pings].map(([peer, l]) => {
      const s = l.slice().sort((a, b) => a - b),
        name = peer === 0 ? 'host' : L.player(L.playerOf.get(peer))?.name || 'player';
      return `${name} ${(L.session.linkMode && L.session.linkMode(peer)) || '?'} ping ${Math.round(s[s.length >> 1])} ms (worst ${Math.round(s[s.length - 1])})`;
    });
    if (links.length) out += '. Links: ' + links.join(', ');
    if (full && this.list.length)
      out +=
        '\nLongest: ' +
        this.list
          .slice()
          .sort((a, b) => b.ms - a.ms)
          .slice(0, 10)
          .map(e => `${clock(e.at)} ${e.cause} ${sec(e.ms)}`)
          .join(' | ');
    return out;
  }

  show(text) {
    this.lock.game.message(text, '', '', 30000);
  }
}
