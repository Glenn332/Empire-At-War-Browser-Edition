import { protectRoom } from './roompassword.js';
import { RelayQueue } from './relayqueue.js';
import { LOBBY } from './deploy.js';

const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const DIRECT_TIMEOUT = 8000;
// A Starfighter link on the relay tries for a direct one again after each of these (ms), then stays on the relay.
const RETRY_DIRECT = [20000, 40000, 80000, 120000, 120000];
const PING_EVERY = 25000;
// (how long a joined page waits to hear its host after the lobby closed the room, before taking the host as gone)
const ROOMLESS_QUIET = 8000;
const RENEW_AFTER = 12 * 60 * 60 * 1000;
const PART = 20000,
  MAX_PARTS = 4000,
  // (only the host sends big messages, such as a saved battle: anyone else's is a few pieces at most)
  PEER_PARTS = 8,
  MAX_OPEN_PARTS = 4,
  FAST_MAX = 15000,
  FAST_BACKLOG = 256 * 1024;
// what a host takes from one joiner: a joiner sends orders and now and then a desync report, never a whole game
const PEER_MAX_PARTS = 1000,
  PEER_OPEN_PARTS = 2;
// what all of one sender's unfinished split messages may hold together (one largest message), and how long one may
// sit without a new piece before it is dropped
const PARTS_HELD = MAX_PARTS * PART,
  PEER_PARTS_HELD = PEER_MAX_PARTS * PART,
  PART_IDLE = 300000;
// a gated host hears only 'hello' from a peer it has not admitted, and drops it if it isn't admitted in time
const ADMIT_WAIT = 120000,
  PASSWORD_TRIES = 5;

const LOCAL = /^(localhost|127\.0\.0\.1)$/;
let linkLobby;
// a ?lobby= link picks the lobby server: on a local page that's development, anywhere else the player is
// asked once, since that server sees their name and can feed them any game
export function lobbyFromLink() {
  if (linkLobby !== undefined) return linkLobby;
  linkLobby = null;
  const q = new URLSearchParams(location.search).get('lobby');
  let u = null;
  try {
    u = q && new URL(q);
  } catch {}
  if (!u || !/^https?:$/.test(u.protocol)) return null;
  const url = u.href.replace(/\/$/, '');
  if (url === LOBBY || LOCAL.test(location.hostname) || LOCAL.test(u.hostname)) return (linkLobby = url);
  let ok = false;
  try {
    ok = confirm(
      `This link uses another lobby server:\n\n${u.host}\n\nIt will see your player name and can control which game you join. Use it?`
    );
  } catch {}
  return (linkLobby = ok ? url : null);
}

export function lobbyUrl() {
  const q = lobbyFromLink();
  if (q) return q;
  try {
    const s = localStorage.getItem('swr.lobby');
    if (s) return s.replace(/\/$/, '');
  } catch {}
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return 'http://localhost:8787';
  return LOBBY;
}

export async function listGames() {
  const r = await fetch(lobbyUrl() + '/lobbies', { cache: 'no-store' });
  if (!r.ok) throw new Error('lobby service: ' + r.status);
  return r.json();
}

// A player name from another player's page: at most 24 characters, without control, zero-width or text-direction
// characters (they can make one name look like another's, or flip the text around it)
const NAME_JUNK =
  /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb]/g;
export const NAME_MAX = 24;
export function cleanName(name, fallback = 'Player') {
  return (
    String(name ?? '')
      .replace(NAME_JUNK, '')
      .trim()
      .slice(0, NAME_MAX)
      .trim() || fallback
  );
}

// The names in a game setup another page sent (the players' and the spectators'), cleaned the same way
export function cleanSetupNames(setup) {
  if (!setup || typeof setup !== 'object') return setup;
  if (Array.isArray(setup.players))
    for (const p of setup.players)
      if (p && typeof p === 'object' && p.name !== undefined) p.name = cleanName(p.name, p.human ? 'Player' : '');
  if (Array.isArray(setup.spectatorNames)) setup.spectatorNames = setup.spectatorNames.map(n => cleanName(n));
  return setup;
}

// How often each sender may do something (a chat line, say): a burst, then a steady rate. Returns whether this one is
// let through.
export function rateGate(burst, perSecond) {
  const left = new Map();
  return key => {
    const now = performance.now();
    let b = left.get(key);
    if (!b) left.set(key, (b = { n: burst, at: now }));
    b.n = Math.min(burst, b.n + ((now - b.at) / 1000) * perSecond);
    b.at = now;
    if (left.size > 512) for (const [k, v] of left) if (v.n >= burst - 1 && k !== key) left.delete(k);
    if (b.n < 1) return false;
    b.n--;
    return true;
  };
}
// chat from other players: a few lines at once, then one every two seconds
export const CHAT_BURST = 5,
  CHAT_RATE = 0.5;

export const newGameId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(9)), b => 'abcdefghijkmnpqrstuvwxyz23456789'[b & 31]).join('');

// The key that makes a game code this browser's: the lobby lets only the browser that first hosted a code host it again
// (so an old invite link can't be taken over). Kept per code, newest 200.
const OWNER_KEYS = 'swr.mpOwners';
export function ownerKey(gameId, service = LOBBY) {
  // A custom server never gets the owner key of a game on another service.
  const keyName = service === LOBBY ? gameId : JSON.stringify([service, gameId]);
  let keys = {};
  try {
    keys = JSON.parse(localStorage.getItem(OWNER_KEYS) || '{}') || {};
  } catch {}
  let key = keys[keyName];
  if (typeof key !== 'string') {
    key = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('');
    delete keys[keyName];
    keys[keyName] = key;
    const codes = Object.keys(keys);
    for (const old of codes.slice(0, Math.max(0, codes.length - 200))) delete keys[old];
    try {
      localStorage.setItem(OWNER_KEYS, JSON.stringify(keys));
    } catch {}
  }
  return key;
}

export function ticker(ms, fn) {
  let wk = null;
  try {
    const src = 'let t; onmessage = e => { clearInterval(t); if (e.data > 0) t = setInterval(() => postMessage(0), e.data); };';
    wk = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    wk.onmessage = () => fn();
    wk.postMessage(ms);
    return {
      stop() {
        wk.postMessage(0);
        wk.terminate();
      }
    };
  } catch {
    const t = setInterval(fn, ms);
    return {
      stop() {
        clearInterval(t);
      }
    };
  }
}

const parse = text => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

class Emitter {
  constructor() {
    this.handlers = {};
  }
  on(ev, fn) {
    (this.handlers[ev] ||= []).push(fn);
    return () => this.off(ev, fn);
  }
  off(ev, fn) {
    this.handlers[ev] = (this.handlers[ev] || []).filter(f => f !== fn);
  }
  emit(ev, ...a) {
    for (const fn of this.handlers[ev] || []) {
      try {
        fn(...a);
      } catch (e) {
        console.error(e);
      }
    }
  }
}

// One peer's link. Messages go through the lobby relay until a direct WebRTC link opens. Only the host offers a
// direct link, and only to a peer it has let in (an ungated host lets everyone in at once): a peer that is still
// knocking, or that gives the wrong password, never learns the host's address. A joiner only answers the host's
// offer. If the direct link doesn't open in time, the two stay on the relay; in a Starfighter battle (watchHost) the host
// offers again later, and a direct link that fails goes back to the relay.
class Link {
  constructor(session, peer, offer) {
    this.session = session;
    this.peer = peer;
    this.mode = 'relay';
    this.pc = null;
    this.dc = null;
    this.fast = null;
    this.signals = Promise.resolve();
    // which offer of a direct link this is (0, the first), and how many times the relay has been given another try at one
    this.gen = -1;
    this.tries = 0;
    if (offer) this.offer();
  }

  signal(d) {
    this.session.out({ t: 'to', to: this.peer, d: { rtc: this.gen > 0 ? { ...d, g: this.gen } : d } });
  }

  newPc() {
    this.dropPc();
    const pc = (this.pc = new RTCPeerConnection({ iceServers: STUN }));
    pc.onicecandidate = e => {
      if (e.candidate && this.pc === pc) this.signal({ ice: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      const st = pc.connectionState;
      if (st !== 'failed' && st !== 'closed') return;
      if (this.mode !== 'direct') this.giveUpTry();
      else if (st === 'failed') this.fallBack();
      else this.session.lost(this.peer);
    };
    this.timer = setTimeout(() => {
      if (this.pc === pc && this.mode !== 'direct') this.giveUpTry();
    }, DIRECT_TIMEOUT);
    return pc;
  }

  dropPc() {
    clearTimeout(this.timer);
    const pc = this.pc;
    this.pc = this.dc = this.fast = null;
    try {
      pc?.close();
    } catch {}
  }

  // A try at a direct link that came to nothing: the relay goes on.
  giveUpTry() {
    this.dropPc();
    this.retryLater();
  }

  // On the relay in a Starfighter battle: the host offers a direct link again after the next delay.
  retryLater() {
    const S = this.session;
    if (!S.host || !S.watchHost || S.closing || this.mode !== 'relay' || this.tries >= RETRY_DIRECT.length) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.offer(), RETRY_DIRECT[this.tries++]);
  }

  // the host: offer this peer a direct link
  offer() {
    if (!this.session.host || this.mode !== 'relay' || this.pc || typeof RTCPeerConnection === 'undefined') return;
    this.gen++;
    const pc = this.newPc();
    this.attach(pc.createDataChannel('game', { ordered: true }), pc);
    this.attachFast(pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
    pc.createOffer()
      .then(o => pc.setLocalDescription(o))
      .then(() => this.pc === pc && this.signal({ sdp: pc.localDescription.toJSON() }))
      .catch(() => this.pc === pc && this.giveUpTry());
  }

  // signals are taken one at a time, in order: a candidate must not be added before the description it belongs to
  onSignal(d) {
    this.signals = this.signals.then(() => this.takeSignal(d)).catch(e => console.warn('[net] signal', e));
  }

  async takeSignal(d) {
    if (this.mode === 'closed' || !d || typeof d !== 'object') return;
    const sdp = d.sdp && typeof d.sdp === 'object' ? d.sdp : null;
    if (sdp?.type === 'offer') {
      if (this.session.host || this.mode === 'direct' || typeof RTCPeerConnection === 'undefined') return;
      this.gen = d.g || 0;
      const pc = this.newPc();
      pc.ondatachannel = e => (e.channel.label === 'fast' ? this.attachFast(e.channel) : this.attach(e.channel, pc));
      await pc.setRemoteDescription(sdp);
      await pc.setLocalDescription(await pc.createAnswer());
      if (this.pc === pc) this.signal({ sdp: pc.localDescription.toJSON() });
    } else if ((d.g || 0) !== this.gen) {
      // (of an earlier try)
    } else if (sdp?.type === 'answer') {
      if (this.session.host && this.pc && this.pc.signalingState === 'have-local-offer') await this.pc.setRemoteDescription(sdp);
    } else if (d.ice && this.pc) await this.pc.addIceCandidate(d.ice);
  }

  attach(dc, pc) {
    this.dc = dc;
    dc.onopen = () => {
      if (this.pc !== pc || this.mode !== 'relay') return;
      clearTimeout(this.timer);
      this.mode = 'direct';
      this.tries = 0;
      this.session.emit('link', this.peer, 'direct');
    };
    dc.onmessage = e => {
      const m = parse(e.data);
      if (m !== undefined) this.session.receive(this.peer, m, e.data.length);
    };
    dc.onclose = () => {
      if (this.dc !== dc || this.mode !== 'direct') return;
      const st = this.pc.connectionState;
      // (in a Starfighter battle any channel that closes under a link falls back: the peer's page may still be there)
      if (st === 'failed' || st === 'disconnected' || this.session.watchHost) this.fallBack();
      else this.session.lost(this.peer);
    };
  }

  attachFast(dc) {
    this.fast = dc;
    dc.binaryType = 'arraybuffer';
    dc.onmessage = e => {
      if (e.data instanceof ArrayBuffer) return this.session.receiveBytes(this.peer, e.data);
      const m = parse(e.data);
      if (m !== undefined) this.session.receive(this.peer, m, e.data.length);
    };
  }

  sendFast(msg) {
    const s = this.fast && this.mode === 'direct' && this.fast.readyState === 'open' ? JSON.stringify(msg) : null;
    if (s && s.length <= FAST_MAX) {
      if (!this.session.watchHost) return this.fast.send(s);
      // (in a starfighter battle an unordered message a backed-up channel would deliver late is worth nothing: the next
      // one replaces it)
      if (this.fast.bufferedAmount > FAST_BACKLOG) return;
      try {
        this.fast.send(s);
      } catch {}
    } else this.send(msg);
  }

  // Sends `bytes` on the fast channel, or, where that cannot take them, the message `text()` makes instead.
  sendBytes(bytes, text) {
    if (!this.fast || this.mode !== 'direct' || this.fast.readyState !== 'open' || bytes.byteLength > FAST_MAX) return this.send(text());
    // (as for sendFast: late is worth nothing)
    if (this.fast.bufferedAmount > FAST_BACKLOG) return;
    try {
      this.fast.send(bytes);
    } catch {}
  }

  // A direct link that failed after it was working: in a Starfighter battle (watchHost), carry on over the relay, if the
  // peer is still in the lobby and this page still has it and its room. The peer is told, as when a link is set up over
  // the relay. Anywhere else the peer is lost.
  fallBack() {
    if (this.mode !== 'direct') return;
    const S = this.session;
    // (a joined page whose lobby socket is down still falls back: what it sends waits for the socket to come back)
    if (!S.watchHost || S.roomless || S.closing || S.leftLobby.has(this.peer) || (S.host && S.ws?.readyState !== 1)) return S.lost(this.peer);
    this.forceRelay();
    S.out({ t: 'to', to: this.peer, d: { relay: true } });
  }

  // the other side can't keep a direct link: both go on over the relay
  forceRelay() {
    const was = this.mode;
    this.dropPc();
    if (was !== 'direct') return;
    this.mode = 'relay';
    this.session.emit('link', this.peer, 'relay');
    this.retryLater();
  }

  send(msg) {
    if (this.mode === 'closed') return;
    this.sendEncoded(JSON.stringify(msg));
  }

  sendEncoded(text) {
    if (text.length <= PART) return this.sendText(text);
    const id = ++this.session.parts;
    const count = Math.ceil(text.length / PART);
    for (let i = 0; i < count; i++) this.sendText(JSON.stringify({ _part: id, i, n: count, s: text.slice(i * PART, (i + 1) * PART) }));
  }

  sendText(text) {
    if (this.mode === 'closed') return;
    if (this.mode === 'direct' && this.dc?.readyState === 'open' && !this.session.transfers.has(this.peer))
      try {
        this.dc.send(text);
      } catch (e) {
        console.warn('[net] send', e);
      }
    else this.session.transfers.send(this.peer, text);
  }

  close() {
    clearTimeout(this.retryTimer);
    this.dropPc();
    this.mode = 'closed';
  }
  direct() {
    return this.mode === 'direct' && this.dc?.readyState === 'open' && this.pc?.connectionState === 'connected';
  }
}

export class NetSession extends Emitter {
  #access = null;
  #token = null;

  async protect(gameId, password) {
    if (password) this.#access = await protectRoom(gameId, password);
  }

  get locked() {
    return !!this.#access;
  }

  passwordAccepted(peer, message) {
    if (!this.#access || this.admitted.has(peer)) return true;
    if ((this.tries.get(peer) || 0) >= PASSWORD_TRIES) return false;
    if (this.#access.waiting(peer) && message.proof === undefined) {
      this.#access.forget(peer);
      this.askPassword(peer, true);
      return false;
    }
    const result = this.#access.check(peer, message);
    if (result.accepted) return true;
    if (result.challenge) this.send(peer, { k: 'challenge', response: result.challenge });
    else this.askPassword(peer, message.login !== undefined || message.proof !== undefined);
    return false;
  }

  constructor() {
    super();
    this.links = new Map();
    this.transfers = new RelayQueue(this);
    this.relayGroups = false;
    this.id = null;
    this.host = false;
    this.parts = 0;
    this.pieces = new Map();
    this.leftLobby = new Set();
    this.admitted = new Set();
    this.waits = new Map();
    this.tries = new Map();
  }

  connect(gameId, { host, name, gated = false }) {
    this.host = !!host;
    this.gated = this.host && !!gated;
    if (typeof gameId !== 'string' || !/^[A-Za-z0-9_-]{6,32}$/.test(gameId)) throw new Error('Invalid game code.');
    this.gameId = gameId;
    this.service = lobbyUrl();
    const endpoint = new URL(this.service);
    if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && LOCAL.test(endpoint.hostname)))
      throw new Error('Multiplayer requires a secure lobby connection.');
    if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error('Invalid lobby address.');
    this.name = name || 'Player';
    this.outbox = [];
    this.onHide = () => this.close();
    addEventListener('pagehide', this.onHide);
    return new Promise((resolve, reject) => this.open(resolve, reject));
  }

  open(resolve = null, reject = null) {
    const base = this.service.replace(/^http/, 'ws') + '/session/' + this.gameId + '?name=' + encodeURIComponent(this.name);
    const role = this.#token ? '&resume=' + this.id : this.host ? '&role=host' : '&role=join';
    const socket = (this.ws = new WebSocket(base + role));
    this.connected = false;
    socket.onopen = () => {
      if (this.ws !== socket || this.closing) return;
      if (this.#token) socket.send(JSON.stringify({ t: 'credentials', token: this.#token }));
      else if (this.host) socket.send(JSON.stringify({ t: 'credentials', owner: ownerKey(this.gameId, this.service), gated: this.gated }));
    };
    socket.onmessage = event => {
      if (this.ws !== socket || this.closing) return;
      const msg = parse(event.data);
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'welcome' && !this.connected) {
        const first = this.id === null;
        this.connected = true;
        this.id = msg.id;
        this.relayGroups = this.host && msg.relayGroups === true;
        this.#token = msg.token;
        this.retries = 0;
        this.ping?.stop();
        this.renewAt = Date.now() + RENEW_AFTER;
        this.ping = ticker(PING_EVERY, () => {
          if (socket.readyState !== 1) return;
          socket.send(Date.now() >= this.renewAt ? '{"t":"renew"}' : '{"t":"ping"}');
        });
        for (const message of this.outbox.splice(0)) socket.send(JSON.stringify(message));
        this.transfers.flush();
        if (first) {
          if (!this.host) this.links.set(0, new Link(this, 0, false));
          this.emit('open', this.id);
          resolve?.(this.id);
        } else this.emit('back');
      } else if (this.connected && msg.t === 'renewed') {
        this.#token = msg.token;
        this.renewAt = Date.now() + RENEW_AFTER;
      } else if (this.connected) this.control(msg);
    };
    socket.onclose = e => {
      if (this.ws !== socket) return;
      this.connected = false;
      this.ping?.stop();
      this.ping = null;
      if (this.id === null) {
        reject?.(new Error(e.reason || 'could not connect (' + e.code + ')'));
        return;
      }
      if (this.closing) return;
      if (e.code === 4012) {
        this.close();
        this.emit('closed', 'Multiplayer relay capacity exceeded');
        return;
      }
      if (e.code === 4004 || e.code === 4000 || e.code === 4003 || e.code === 4005) {
        this.roomGone();
        return;
      }
      this.emit('away');
      const wait = Math.min(15000, 1000 * 2 ** Math.min(4, (this.retries = (this.retries || 0) + 1)));
      setTimeout(() => {
        if (!this.closing) this.open();
      }, wait);
    };
    socket.onerror = () => {};
  }

  out(m) {
    if (this.connected && this.ws?.readyState === 1) this.ws.send(JSON.stringify(m));
    else if (this.outbox) this.outbox.push(m);
  }

  roomGone() {
    if (this.closing) return;
    if (!this.host && this.links.get(0)?.direct()) {
      // The lobby closes a room when its host leaves, or when it has lost the host's connection to the lobby alone.
      // Play goes on over the direct link. A Starfighter battle (watchHost: its host is heard many times a second)
      // takes ROOMLESS_QUIET without a word from the host as the host having gone, or quietFor (sfnet.js) while a
      // battle loads, as the host says nothing then.
      this.roomless = true;
      if (!this.watchHost) return;
      clearInterval(this.roomlessTimer);
      this.roomlessTimer = setInterval(() => {
        if (this.closing) return clearInterval(this.roomlessTimer);
        if (performance.now() - (this.heardHost || 0) < (this.quietFor || ROOMLESS_QUIET)) return;
        clearInterval(this.roomlessTimer);
        this.closing = true;
        this.emit('closed', 'host left');
      }, 1000);
      return;
    }
    this.closing = true;
    this.transfers.clear();
    this.emit('closed', 'host left');
  }

  control(msg) {
    if (msg.t === 'join' && this.host) {
      this.links.set(msg.id, new Link(this, msg.id, !this.gated));
      if (this.gated)
        this.waits.set(
          msg.id,
          setTimeout(() => !this.admitted.has(msg.id) && this.kick(msg.id), ADMIT_WAIT)
        );
      this.emit('join', msg.id, msg.name);
    } else if (msg.t === 'leave' && this.host) {
      if (msg.bye || !this.links.get(msg.id)?.direct()) this.lost(msg.id);
      else this.leftLobby.add(msg.id);
    } else if (msg.t === 'closed') this.roomGone();
    else if (msg.t === 'listing') this.emit('listing', !!msg.ok, String(msg.why || ''));
    else if (msg.t === 'from') {
      const link = this.links.get(msg.from),
        d = msg.d || {};
      if (!link) return;
      // a gated host talks about a direct link only with peers it let in: its address stays hidden from the rest
      if (d.rtc) {
        if (!this.gated || this.admitted.has(msg.from)) link.onSignal(d.rtc);
      } else if (d.relay) link.forceRelay();
      else if (typeof d.m === 'string') {
        const m = parse(d.m);
        if (m !== undefined) this.receive(msg.from, m, d.m.length);
      }
    }
  }

  // Bytes from a peer (sendBytes): the 'bytes' event, for whoever knows what is in them.
  receiveBytes(from, buf) {
    if (from === 0) this.heardHost = performance.now();
    if ((this.gated && !this.admitted.has(from)) || buf.byteLength > FAST_MAX) return;
    this.emit('bytes', from, buf);
  }

  receive(from, msg, wireLength) {
    if (from === 0) this.heardHost = performance.now();
    if (this.gated && !this.admitted.has(from) && (!msg || msg._part !== undefined || msg.k !== 'hello')) return;
    if (msg && msg._part !== undefined) {
      // a peer's split message: bound its size and how many are open at once, so a bad peer can't eat memory
      const n = msg.n,
        key = from + ':' + msg._part;
      const i = msg.i;
      // (in a starfighter battle, watchHost, only the host sends big messages)
      const most = !this.host ? MAX_PARTS : this.watchHost ? PEER_PARTS : PEER_MAX_PARTS;
      if (!Number.isInteger(n) || n < 2 || n > most || !Number.isInteger(i) || i < 0 || i >= n) return;
      if (typeof msg.s !== 'string' || msg.s.length > PART) return;
      const now = Date.now(),
        mine = k => k.startsWith(from + ':');
      for (const [k, v] of this.pieces) if (mine(k) && now - v.at > PART_IDLE) this.pieces.delete(k);
      let got = this.pieces.get(key);
      if (!got) {
        const open = [...this.pieces.keys()].filter(mine);
        if (open.length >= (this.host ? PEER_OPEN_PARTS : MAX_OPEN_PARTS)) this.pieces.delete(open[0]);
        this.pieces.set(key, (got = { n, have: 0, size: 0, at: now, s: new Array(n) }));
      }
      // each piece once, by its index: a repeated or out-of-range piece can't grow the buffer
      if (got.n !== n || got.s[i] !== undefined) return;
      // all of this sender's unfinished messages together stay within one largest message: the oldest go first
      const budget = this.host ? PEER_PARTS_HELD : PARTS_HELD;
      let held = msg.s.length;
      for (const [k, v] of this.pieces) if (mine(k)) held += v.size;
      for (const k of [...this.pieces.keys()].filter(k => mine(k) && k !== key)) {
        if (held <= budget) break;
        held -= this.pieces.get(k).size;
        this.pieces.delete(k);
      }
      if (held > budget) {
        this.pieces.delete(key);
        return;
      }
      got.s[i] = msg.s;
      got.size += msg.s.length;
      got.at = now;
      if (++got.have < n) return;
      this.pieces.delete(key);
      wireLength = got.size;
      msg = parse(got.s.join(''));
      if (msg === undefined) return;
    }
    this.emit('message', from, msg, wireLength);
  }

  lost(peer) {
    const link = this.links.get(peer);
    if (!link) return;
    link.close();
    this.links.delete(peer);
    this.leftLobby.delete(peer);
    this.transfers.remove(peer);
    for (const key of this.pieces.keys()) if (key.startsWith(peer + ':')) this.pieces.delete(key);
    this.admitted.delete(peer);
    this.tries.delete(peer);
    this.#access?.forget(peer);
    clearTimeout(this.waits.get(peer));
    this.waits.delete(peer);
    if (this.host) this.emit('leave', peer);
    else if (!this.closing) {
      this.closing = true;
      this.emit('closed', 'host left');
    }
  }

  send(peer, msg) {
    this.links.get(peer)?.send(msg);
  }
  sendFast(peer, msg) {
    this.links.get(peer)?.sendFast(msg);
  }
  sendBytes(peer, bytes, text) {
    this.links.get(peer)?.sendBytes(bytes, text);
  }
  broadcast(message, except = null) {
    // Only group live relay links. A queued transfer must finish before the next order for that peer.
    const group = this.relayGroups && this.connected && this.ws?.readyState === 1;
    let text, recipients;
    for (const [peer, link] of this.links) {
      if (peer === except || (this.gated && !this.admitted.has(peer)) || link.mode === 'closed') continue;
      if (!group) {
        link.send(message);
        continue;
      }
      text ??= JSON.stringify(message);
      if (text.length <= PART && link.mode === 'relay' && !this.transfers.has(peer)) {
        (recipients ||= []).push(peer);
      } else link.sendEncoded(text);
    }
    if (recipients) this.out({ t: 'to', to: recipients.length === 1 ? recipients[0] : recipients, d: { m: text } });
  }

  // the host let this peer in (right game, right password, a seat): from now on it hears and is heard
  admit(peer) {
    if (!this.links.has(peer)) return;
    if (this.gated) this.out({ t: 'admit', id: peer });
    this.#access?.forget(peer);
    this.admitted.add(peer);
    clearTimeout(this.waits.get(peer));
    this.waits.delete(peer);
    this.links.get(peer).offer();
  }

  askPassword(peer, wrong) {
    const attempts = (this.tries.get(peer) || 0) + (wrong ? 1 : 0);
    this.tries.set(peer, attempts);
    if (attempts < PASSWORD_TRIES) return this.send(peer, { k: 'password', wrong });
    this.send(peer, { k: 'refuse', why: 'The password was wrong too many times.' });
    setTimeout(() => this.kick(peer), 300);
  }

  // refuse new players once the game has started (players already in can still reconnect)
  lock(on) {
    if (this.host) this.out({ t: 'lock', on: !!on });
  }

  setListing(meta) {
    if (this.connected && this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'meta', meta }));
  }

  kick(peer) {
    this.send(peer, { k: 'kicked' });
    setTimeout(() => {
      this.lost(peer);
      this.out({ t: 'kick', id: peer });
    }, 200);
  }

  linkMode(peer) {
    return this.links.get(peer)?.mode;
  }

  close() {
    clearInterval(this.roomlessTimer);
    this.#access = null;
    this.#token = null;
    if (this.closing && !this.links.size) return;
    this.closing = true;
    this.ping?.stop();
    this.ping = null;
    if (this.onHide) removeEventListener('pagehide', this.onHide);
    for (const l of this.links.values()) l.close();
    this.links.clear();
    this.transfers.clear();
    this.pieces.clear();
    for (const t of this.waits.values()) clearTimeout(t);
    this.waits.clear();
    try {
      if (this.ws?.readyState === 1) this.ws.send('{"t":"bye"}');
      this.ws?.close(1000, 'bye');
    } catch {}
  }
}

export class Hall extends Emitter {
  constructor(name) {
    super();
    this.name = name;
    this.closed = false;
    this.connect();
  }
  connect() {
    if (this.closed) return;
    const ws = (this.ws = new WebSocket(lobbyUrl().replace(/^http/, 'ws') + '/hall?name=' + encodeURIComponent(this.name)));
    ws.onmessage = e => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.t === 'players') this.emit('players', m.names || []);
      else if (m.t === 'chat') this.emit('chat', m.name, m.text);
    };
    ws.onopen = () => {
      this.ping?.stop();
      this.ping = ticker(PING_EVERY, () => ws.readyState === 1 && ws.send('{"t":"ping"}'));
    };
    ws.onclose = () => {
      this.ping?.stop();
      this.ping = null;
      if (!this.closed) {
        this.emit('closed');
        setTimeout(() => this.connect(), 5000);
      }
    };
    ws.onerror = () => {};
  }
  say(text) {
    this.ws?.readyState === 1 && this.ws.send(JSON.stringify({ t: 'say', text }));
  }
  rename(name) {
    this.name = name;
    this.ws?.readyState === 1 && this.ws.send(JSON.stringify({ t: 'name', name }));
  }
  close() {
    this.closed = true;
    this.ping?.stop();
    try {
      this.ws?.close(1000, 'bye');
    } catch {}
  }
}
