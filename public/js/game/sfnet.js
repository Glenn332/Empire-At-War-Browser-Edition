// Host-authoritative networking for the starfighter modes (Flash Action, Fleet Battle, Deep Strike), so a pilot can
// join a battle that is already being fought. The host runs the one real battle; every other player's page holds a
// copy of it that the host keeps in step:
// - ships and squadrons the host makes are made on the copy, with the host's ids, and leave it when they leave the
//   host's battle;
// - where every ship is comes 15 times a second (snapshots, drawn behind by a delay that suits the link, adaptDelay);
// - shots are flown on the copy for the look of them only: the host's battle decides every hit, and tells the pilots
//   whose shots hit and who were hit (sf-n). It tests a pilot's guns against where they saw each fighter (sfhits.js).
//   Homing torpedoes and missiles are not flown on the copy at all: the host says where they are and how they end;
// - the mode's own state (tickets, phases, timers, scores, events) comes 4 times a second, so the HUD, the scoreboard
//   and the ending are worked out on the copy just as on the host;
// - the pilot's own fighter is flown on their page, so steering answers at once: its pose and its controls go to the
//   host, which puts the host's copy of the fighter where the pilot has it and fires its guns from there.
// It goes over the same lobby relay and direct links as the lockstep game (net.js); a battle that takes late
// joiners stays open on the relay (multiplayer.js does not lock it).
import { sfPilotsPerSide, sfSquadsPerSide, SF_NET_FORMAT } from './sfmodes.js';
import { toMainMenu } from './transit.js';
import { GIVE_UP, LINK, READY_EVERY } from './sfnetwire.js';
import { CHAT_MAX } from './netgame.js';
import { hostMethods } from './sfnethost.js';
import { clientMethods } from './sfnetclient.js';

// (what other modules and the tests read from here)
export { SNAP, encodeRef, decodeRef, modeFlat, unitFlags } from './sfnetwire.js';

export class SfNet {
  constructor(game, cfg) {
    this.game = game;
    this.world = game.world;
    this.cfg = cfg;
    this.role = cfg.role;
    this.session = cfg.session;
    this.link = { ...LINK, ...cfg.link };
    // host
    this.peers = new Map(); // peer -> { player, ready, focus, n, defs, name }
    this.gone = new Set(); // peers that left (the next battle's set-up drops them)
    this.known = new Map(); // id -> entity the pages have
    this.events = [];
    this.shots = [];
    this.snapAt = 0;
    this.modeAt = 0;
    this.modeShare = -1; // (the share of the sides and pilots last gone over: hostStep)
    this.snapBuf = null; // (what snapshotFor writes the ships into, and its view)
    this.snapView = null;
    this.flagShare = -1; // (the share of the ships whose marks were last looked over: hostStep)
    this.modeSent = new Map();
    this.flagSent = new Map();
    this.hpSent = new Map();
    this.turretSent = new Map();
    // (the ships whose turrets the page turns: sfnetclient.js turrets)
    this.turning = new Set();
    this.plSent = '';
    this.defIds = new Map();
    this.sentBytes = 0;
    this.homing = new Map(); // id -> homing shot the pages have
    this.homingEnds = new Map(); // id -> where one ended, and the ship it hit
    // client
    this.homers = new Map(); // host's id -> our copy of a homing shot
    this.byId = new Map();
    this.track = new Map();
    this.defs = new Map();
    this.shotInfo = new Map(); // a shot's type -> what each of its shots takes from it (sfnetclient.js shot)
    this.clock = null;
    this.hostT = 0;
    this.recvAt = 0;
    // how far behind the host the copy is drawn (seconds; adaptDelay), and the last snapshots' arrivals against the
    // host's clock
    this.delay = this.link.delay;
    this.arrivals = [];
    this.ready = false;
    this.applying = 0;
    this.inAt = 0;
    this.lastButtons = '';
    this.quietShown = false; // (the host-silent banner is up: hostQuiet)
    this.mateShift = null; // (how far the host's copy of the pilot's craft is behind it: pose)
    // the pilot's squadron the host last told this page of, and one the page took without being told (claimSquad)
    this.toldOf = null;
    this.claimed = null;
  }

  now() {
    return this.cfg.now ? this.cfg.now() : performance.now();
  }

  // Which battle this is: its set-up's seed, new for every battle. sf-ready and sf-all carry it, so one sent for an
  // earlier battle on the same room is not read as this one's.
  get battleId() {
    return (this.game.setup?.seed ?? 0) >>> 0;
  }

  start() {
    const S = this.session;
    if (this.role === 'host') {
      // (a pilot whose direct link fails carries on over the relay: net.js fallBack)
      S.watchHost = true;
      this.hookHost();
      // (pilots already on the relay are offered a direct link again from time to time: net.js retryLater)
      for (const link of S.links?.values?.() || []) link.retryLater?.();
      this.offs = [
        S.on('message', (from, m) => this.hostMessage(from, m)),
        S.on('join', (p, name) => this.peerOf(p, name)),
        S.on('leave', p => this.release(p))
      ];
      for (const p of this.cfg.peers || []) this.peerOf(p);
      // (pilots who left while this page was loading)
      const links = S.links;
      // (a link already on the relay is offered a direct one again)
      if (links instanceof Map) for (const l of links.values()) if (!l.pc) l.retryLater?.();
      if (links instanceof Map)
        for (const p of this.world.players.filter(x => x.id >= 0 && x.human && x.peer !== undefined && x.peer !== this.hostPeer)) if (!links.has(p.peer)) this.release(p.peer);
      this.holdCountdown();
      // the game list shows the battle as under way, with how many pilots it has and can take
      if (this.cfg.listing) {
        this.list();
        this.listTimer = setInterval(() => this.list(), 30000);
      }
    } else {
      this.hookClient();
      this.offs = [S.on('message', (from, m) => from === 0 && this.clientMessage(m)), S.on('bytes', (from, buf) => from === 0 && this.clientBytes(buf)), S.on('closed', () => this.hostGone('The host has left the game.'))];
      S.watchHost = true;
      S.quietFor = GIVE_UP; // (until this page has the battle: sfnetclient.js roster)
      // (the host may have gone while this page was loading)
      if (S.closing) return this.hostGone('The host has left the game.');
      // (?nofarbolts: the host sends this page no far ships' bolts, sffarbolts.js)
      const nb = typeof location !== 'undefined' && new URLSearchParams(location.search).has('nofarbolts');
      const hello = () => !this.ready && S.send(0, { k: 'sf-ready', ep: this.battleId, ...(nb && { nb: 1 }) });
      hello();
      const from = this.now();
      this.readyTimer = setInterval(() => {
        if (this.ready || this.game.over) return clearInterval(this.readyTimer);
        if (this.now() - from < GIVE_UP) return hello();
        clearInterval(this.readyTimer);
        this.hostGone('The battle did not start.');
      }, READY_EVERY);
    }
  }

  // A joined page without its host: says why, then goes back to the main menu. Once the battle is over the end
  // scoreboard says so instead and stays up for Leave Match.
  hostGone(why) {
    clearInterval(this.readyTimer);
    if (this.game.over || this.goneTimer) return;
    this.game.message?.(why, 'bad');
    this.goneTimer = setTimeout(() => {
      if (!this.game.over && globalThis.game === this.game) toMainMenu();
    }, 3000);
  }

  // A chat line from this page's player (main.js openChat): the host hands it out (chat), a joined page sends it to the
  // host.
  say(text, team) {
    text = String(text || '').trim().slice(0, CHAT_MAX);
    if (!text) return;
    if (this.role === 'host') this.chat(this.game.human, { text, team });
    else this.session.send(0, { k: 'sf-chat', text, team: !!team });
  }

  stop() {
    // (the host may be loading the next battle: net.js roomGone)
    if (this.role !== 'host') this.session.quietFor = GIVE_UP;
    clearInterval(this.readyTimer);
    clearTimeout(this.goneTimer);
    clearInterval(this.listTimer);
    for (const off of this.offs || []) off?.();
    this.offs = null;
  }
}
// the host's side (sfnethost.js) and the joined page's (sfnetclient.js)
// (copied as they are written: one is a getter, which Object.assign would read instead)
for (const part of [hostMethods, clientMethods]) Object.defineProperties(SfNet.prototype, Object.getOwnPropertyDescriptors(part));

// Who is in the battle now, as a set-up's players: the rows it started from, with the pilots who have joined since, and
// an AI pilot for each who has left.
export function pilotRows(game) {
  const W = game.world.players.filter(p => p.id >= 0),
    seen = new Set();
  const rows = (game.setup.players || []).map((row, i) => {
    const { id, ...r } = row,
      p = W.find(x => x.id === (id ?? i));
    if (!p) return r;
    seen.add(p);
    if (p.human && !p.left) return { ...r, human: true, peer: p.peer ?? r.peer, name: p.name };
    if (!r.human) return r;
    return { human: false, team: r.team, difficulty: r.difficulty || 'medium', color: r.color };
  });
  for (const p of W)
    if (p.human && !p.left && !seen.has(p) && p.peer !== undefined) rows.push({ human: true, peer: p.peer, name: p.name, team: p.team.id, color: '#' + p.color.getHexString() });
  return rows;
}

// Those rows for a battle with `cap` seats a side: a pilot too many on one side flies for the other, the host is always
// seated, and one there is no seat for is left out, as is an AI seat past the cap. A side always has at least one
// pilot, if only an AI one.
export function seatPilots(rows, cap, humanCap = cap) {
  const on = [0, 0],
    seat = new Map();
  for (const p of rows.filter(r => r.human).sort((a, b) => (b.peer === 0) - (a.peer === 0))) {
    const t = on[p.team] < humanCap ? p.team : on[1 - p.team] < humanCap ? 1 - p.team : -1;
    if (t < 0) continue;
    on[t]++;
    seat.set(p, t);
  }
  // (an AI seat is kept only while its side has room: a battle with fewer seats a side has fewer AI pilots too)
  const out = rows.filter(r => (r.human ? seat.has(r) : !(r.team === 0 || r.team === 1) || on[r.team]++ < cap)).map(r => (r.human ? { ...r, team: seat.get(r) } : r));
  for (const t of [0, 1]) if (!out.some(r => r.team === t)) out.push({ human: false, team: t, difficulty: 'medium' });
  return out;
}

// The link a host-run battle's scoreboard votes on the next battle over (sfscoreboard.js). The host starts the
// next one on the same room, and every pilot with a seat in it loads it at the same time, as from the lobby. A page
// with no seat joins it once it is being fought.
export function sfNetLink(game) {
  const cfg = game.setup?.sfNet;
  if (!cfg?.session || !cfg.relaunch) return null;
  const host = cfg.role === 'host',
    base = { session: cfg.session, name: cfg.name, version: cfg.version, data: cfg.data, password: cfg.password, listing: cfg.listing, relaunch: cfg.relaunch };
  return {
    sf: true,
    session: cfg.session,
    // pilots who left this battle (the next battle's set-up leaves them out)
    get gone() {
      return [...(game.sfNet?.gone || [])];
    },
    me: host ? 0 : cfg.session.id,
    epoch: 0,
    // the next battle's set-up, with everyone who is here now in a seat
    seat(setup, swap) {
      const rows = pilotRows(game).map(r => (swap && (r.team === 0 || r.team === 1) ? { ...r, team: 1 - r.team } : r));
      return { ...setup, players: seatPilots(rows, sfSquadsPerSide(setup.starfighterMode, setup.sfOptions), sfPilotsPerSide(setup.starfighterMode, setup.sfOptions)) };
    },
    next(setup) {
      game.sfNet?.stop();
      cfg.relaunch({ ...setup, sfNet: { ...base, role: 'host', me: 0 } });
    },
    follow(swap, setup) {
      game.sfNet?.stop();
      if (setup?.players?.some(p => p.human && p.peer === base.session.id)) {
        cfg.relaunch({ ...setup, sfNet: { ...base, role: 'client', me: base.session.id } });
        return;
      }
      const team = game.human?.team?.id ?? 0;
      rejoinBattle(base, swap ? 1 - team : team, why => {
        globalThis.alert?.(why);
        toMainMenu();
      });
    }
  };
}

// Joins the host's (next) battle on a room this page is already in: asks until the host's battle answers, takes a seat
// on `team` if it has room, and starts the battle the host sends.
export function rejoinBattle(cfg, team, fail = null) {
  const S = cfg.session;
  let done = false;
  const hello = () => !done && S.send(0, { k: 'hello', name: cfg.name, version: cfg.version, data: cfg.data, fmt: SF_NET_FORMAT, ...(cfg.password ? { password: cfg.password } : {}) });
  const stop = why => {
    if (done) return;
    done = true;
    off();
    offClosed?.();
    clearInterval(timer);
    clearTimeout(giveUp);
    if (why !== null) fail?.(why);
  };
  const off = S.on('message', (from, m) => {
    if (from !== 0 || done || !m) return;
    if (m.k === 'sf-sides') {
      // the side this pilot flew for, or the other one when it is full
      const sides = Array.isArray(m.sides) ? m.sides : [];
      const pick = sides[team] && !sides[team].full ? team : sides.findIndex(s => s && !s.full);
      S.send(0, { k: 'sf-side', team: pick >= 0 ? pick : team });
    } else if (m.k === 'start' && m.late && m.setup) {
      stop(null);
      cfg.relaunch({ ...m.setup, sfNet: { ...cfg, role: 'client', me: S.id } });
    } else if (m.k === 'refuse') stop(m.why || 'The host would not take you into the next battle.');
    else if (m.k === 'password') stop('The next battle asks for a password this page does not have.');
    else if (m.k === 'kicked') stop('The host removed you from the game.');
  });
  const offClosed = S.on('closed', () => stop('The host has left the game.'));
  const timer = setInterval(hello, 2000);
  const giveUp = setTimeout(() => stop('The next battle did not start.'), GIVE_UP);
  hello();
}
