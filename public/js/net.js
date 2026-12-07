import { LOBBY } from './deploy.js';

const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const DIRECT_TIMEOUT = 8000;
// A Starfighter link on the relay tries for a direct one again after each of these (ms), then stays on the relay.
const RETRY_DIRECT = [20000, 40000, 80000, 120000, 120000];
const PING_EVERY = 25000;
// (how long a joined page waits to hear its host after the lobby closed the room, before taking the host as gone)
const ROOMLESS_QUIET = 8000;
const PART = 20000,
  MAX_PARTS = 4000,
  // (only the host sends big messages, such as a saved battle: anyone else's is a few pieces at most)
  PEER_PARTS = 8,
  MAX_OPEN_PARTS = 4,
  FAST_MAX = 15000,
  FAST_BACKLOG = 256 * 1024;
// a gated host hears only 'hello' from a peer it has not admitted, and drops it if it isn't admitted in time
const ADMIT_WAIT = 120000,
  PASSWORD_TRIES = 5;

const LOCAL = /^(localhost|127\.0\.0\.1)$/;
let linkLobby;
// a ?lobby= link picks the lobby server: on a local page that's development, anywhere else the player is
// asked once, since that server sees their name and password and can feed them any game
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
      `This link uses another lobby server:\n\n${u.host}\n\nIt will see your player name and any game password you type. Use it?`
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

export const newGameId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(9)), b => 'abcdefghijkmnpqrstuvwxyz23456789'[b & 31]).join('');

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

class Link {
  constructor(session, peer, initiator) {
    this.session = session;
    this.peer = peer;
    this.initiator = initiator;
    this.mode = 'connecting';
    this.queue = [];
    // which try at a direct connection this is (0, the first), and how many tries the relay has had
    this.gen = 0;
    this.tries = 0;
    if (typeof RTCPeerConnection === 'undefined') {
      this.pc = null;
      queueMicrotask(() => this.useRelay());
      return;
    }
    this.openPc();
    this.timer = setTimeout(() => {
      if (this.mode === 'connecting') this.useRelay();
    }, DIRECT_TIMEOUT);
  }

  // A peer connection for this try: the joined page (the initiator) opens the channels and makes the offer.
  openPc() {
    const pc = (this.pc = new RTCPeerConnection({ iceServers: STUN }));
    pc.onicecandidate = e => {
      if (e.candidate && pc === this.pc) this.signal({ ice: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return;
      const st = pc.connectionState;
      if (st === 'failed' && this.mode === 'connecting') this.useRelay();
      else if (st === 'failed' && this.mode === 'direct') this.fallBack();
      else if (st === 'failed' && this.mode === 'relay') this.retryFailed();
      else if (st === 'closed' && this.mode === 'direct') this.session.lost(this.peer);
    };
    if (this.initiator) {
      this.attach(pc.createDataChannel('game', { ordered: true }));
      this.attachFast(pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
      pc.createOffer()
        .then(o => pc.setLocalDescription(o))
        .then(() => pc === this.pc && this.signal({ sdp: pc.localDescription.toJSON() }))
        .catch(() => (this.mode === 'relay' ? this.retryFailed() : this.useRelay()));
    } else {
      pc.ondatachannel = e => pc === this.pc && (e.channel.label === 'fast' ? this.attachFast(e.channel) : this.attach(e.channel));
    }
  }

  // On the relay in a Starfighter battle: the joined page tries for a direct link again after the next delay.
  retryLater() {
    if (typeof RTCPeerConnection === 'undefined' || !this.initiator || !this.session.watchHost || this.mode !== 'relay' || this.tries >= RETRY_DIRECT.length) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.retry(), RETRY_DIRECT[this.tries++]);
  }

  retry() {
    if (this.mode !== 'relay' || this.session.closing) return;
    this.gen++;
    this.openPc();
    clearTimeout(this.retryGiveUp);
    this.retryGiveUp = setTimeout(() => this.retryFailed(), DIRECT_TIMEOUT);
  }

  retryFailed() {
    clearTimeout(this.retryGiveUp);
    if (this.mode !== 'relay') return;
    try {
      this.pc?.close();
    } catch {}
    this.retryLater();
  }

  // A try's channel opened while on the relay: the link is direct from now on (the battle's numbered news mends anything
  // the two ways delivered out of turn).
  upgrade() {
    if (this.mode !== 'relay') return;
    clearTimeout(this.retryGiveUp);
    this.mode = 'direct';
    this.tries = 0;
    this.session.emit('link', this.peer, 'direct');
  }

  signal(d) {
    this.session.out({ t: 'to', to: this.peer, d: { rtc: { ...d, g: this.gen } } });
  }

  async onSignal(d) {
    if (typeof RTCPeerConnection === 'undefined') return;
    // (an offer of a later try, while on the relay, gets a fresh connection; a signal of an earlier try is dropped)
    const g = d.g || 0;
    if (g > this.gen && !this.initiator && this.mode === 'relay' && d.sdp?.type === 'offer') {
      this.gen = g;
      try {
        this.pc?.close();
      } catch {}
      this.openPc();
    }
    if (g !== this.gen || !this.pc) return;
    try {
      if (d.sdp) {
        await this.pc.setRemoteDescription(d.sdp);
        if (d.sdp.type === 'offer') {
          await this.pc.setLocalDescription(await this.pc.createAnswer());
          this.signal({ sdp: this.pc.localDescription.toJSON() });
        }
      } else if (d.ice) await this.pc.addIceCandidate(d.ice);
    } catch (e) {
      console.warn('[net] signal', e);
    }
  }

  attach(dc) {
    this.dc = dc;
    dc.onopen = () => {
      if (dc !== this.dc) return;
      if (this.mode === 'relay') this.upgrade();
      else this.ready('direct');
    };
    dc.onmessage = e => {
      const m = parse(e.data);
      if (m !== undefined) this.session.receive(this.peer, m);
    };
    dc.onclose = () => {
      if (dc !== this.dc || this.mode !== 'direct') return;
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
      if (m !== undefined) this.session.receive(this.peer, m);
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

  useRelay() {
    if (this.mode !== 'connecting') return;
    this.session.out({ t: 'to', to: this.peer, d: { relay: true } });
    this.ready('relay');
  }

  forceRelay() {
    if (this.mode === 'connecting') return this.ready('relay');
    if (this.mode !== 'direct') return;
    this.mode = 'relay';
    try {
      this.pc?.close();
    } catch {}
    this.session.emit('link', this.peer, 'relay');
    this.retryLater();
  }

  ready(mode) {
    if (this.mode !== 'connecting') return;
    clearTimeout(this.timer);
    this.mode = mode;
    if (mode === 'relay')
      try {
        this.pc?.close();
      } catch {}
    for (const m of this.queue) this.send(m);
    this.queue = [];
    this.session.emit('link', this.peer, mode);
    if (mode === 'relay') this.retryLater();
  }

  send(msg) {
    if (this.mode === 'connecting') {
      this.queue.push(msg);
      return;
    }
    const s = JSON.stringify(msg);
    if (s.length <= PART) {
      this.sendText(s);
      return;
    }
    const id = ++this.session.parts,
      n = Math.ceil(s.length / PART);
    for (let i = 0; i < n; i++) this.sendText(JSON.stringify({ _part: id, i, n, s: s.slice(i * PART, (i + 1) * PART) }));
  }

  sendText(s) {
    if (this.mode === 'direct' && this.dc?.readyState === 'open')
      try {
        this.dc.send(s);
      } catch (e) {
        console.warn('[net] send', e);
      }
    else this.session.out({ t: 'to', to: this.peer, d: { m: s } });
  }

  close() {
    clearTimeout(this.timer);
    clearTimeout(this.retryTimer);
    clearTimeout(this.retryGiveUp);
    try {
      this.dc?.close();
      this.pc?.close();
    } catch {}
    this.mode = 'closed';
  }
  direct() {
    return this.mode === 'direct' && this.dc?.readyState === 'open' && this.pc.connectionState === 'connected';
  }
}

export class NetSession extends Emitter {
  constructor() {
    super();
    this.links = new Map();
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
    this.gameId = gameId;
    this.name = name || 'Player';
    this.outbox = [];
    this.onHide = () => this.close();
    addEventListener('pagehide', this.onHide);
    return new Promise((resolve, reject) => this.open(resolve, reject));
  }

  open(resolve = null, reject = null) {
    const base = lobbyUrl().replace(/^http/, 'ws') + '/lobby/' + this.gameId + '?name=' + encodeURIComponent(this.name);
    const url =
      base + (this.token ? '&resume=' + this.id + '&token=' + encodeURIComponent(this.token) : '&role=' + (this.host ? 'host' : 'join'));
    const ws = (this.ws = new WebSocket(url));
    ws.onmessage = e => {
      const msg = JSON.parse(e.data);
      if (msg.t === 'welcome') {
        const first = this.id === null;
        this.id = msg.id;
        this.token = msg.token;
        this.retries = 0;
        this.ping?.stop();
        this.ping = ticker(PING_EVERY, () => ws.readyState === 1 && ws.send('{"t":"ping"}'));
        for (const m of this.outbox.splice(0)) ws.send(JSON.stringify(m));
        if (first) {
          if (!this.host) this.links.set(0, new Link(this, 0, true));
          this.emit('open', this.id);
          resolve?.(this.id);
        } else this.emit('back');
      } else this.control(msg);
    };
    ws.onclose = e => {
      if (this.ws !== ws) return;
      this.ping?.stop();
      this.ping = null;
      if (this.id === null) {
        reject?.(new Error(e.reason || 'could not connect (' + e.code + ')'));
        return;
      }
      if (this.closing) return;
      if (e.code === 4004 || e.code === 4000 || e.code === 4003) {
        this.roomGone();
        return;
      }
      this.emit('away');
      const wait = Math.min(15000, 1000 * 2 ** Math.min(4, (this.retries = (this.retries || 0) + 1)));
      setTimeout(() => {
        if (!this.closing) this.open();
      }, wait);
    };
    ws.onerror = () => {};
  }

  out(m) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m));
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
    this.emit('closed', 'host left');
  }

  control(msg) {
    if (msg.t === 'join' && this.host) {
      this.links.set(msg.id, new Link(this, msg.id, false));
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
      if (d.rtc) link.onSignal(d.rtc);
      else if (d.relay) link.forceRelay();
      else if (typeof d.m === 'string') {
        const m = parse(d.m);
        if (m !== undefined) this.receive(msg.from, m);
      }
    }
  }

  // Bytes from a peer (sendBytes): the 'bytes' event, for whoever knows what is in them.
  receiveBytes(from, buf) {
    if (from === 0) this.heardHost = performance.now();
    if ((this.gated && !this.admitted.has(from)) || buf.byteLength > FAST_MAX) return;
    this.emit('bytes', from, buf);
  }

  receive(from, msg) {
    if (from === 0) this.heardHost = performance.now();
    if (this.gated && !this.admitted.has(from) && (!msg || msg._part !== undefined || msg.k !== 'hello')) return;
    if (msg && msg._part !== undefined) {
      // a peer's split message: bound its size and how many are open at once, so a bad peer can't eat memory
      const n = msg.n,
        key = from + ':' + msg._part;
      const i = msg.i;
      // (in a starfighter battle, watchHost, only the host sends big messages)
      if (!Number.isInteger(n) || n < 2 || n > (from === 0 || !this.watchHost ? MAX_PARTS : PEER_PARTS) || !Number.isInteger(i) || i < 0 || i >= n) return;
      if (typeof msg.s !== 'string' || msg.s.length > PART) return;
      let got = this.pieces.get(key);
      if (!got) {
        const open = [...this.pieces.keys()].filter(k => k.startsWith(from + ':'));
        if (open.length >= MAX_OPEN_PARTS) this.pieces.delete(open.shift());
        // (all of a peer's open split messages together: no more pieces than the largest one message may have)
        let held = open.reduce((t, k) => t + this.pieces.get(k).n, 0);
        while (this.watchHost && open.length && held + n > MAX_PARTS) {
          held -= this.pieces.get(open[0]).n;
          this.pieces.delete(open.shift());
        }
        this.pieces.set(key, (got = { n, have: 0, s: new Array(n) }));
      }
      // each piece once, by its index: a repeated or out-of-range piece can't grow the buffer
      if (got.n !== n || got.s[i] !== undefined) return;
      got.s[i] = msg.s;
      if (++got.have < n) return;
      this.pieces.delete(key);
      msg = parse(got.s.join(''));
      if (msg === undefined) return;
    }
    this.emit('message', from, msg);
  }

  lost(peer) {
    const link = this.links.get(peer);
    if (!link) return;
    link.close();
    this.links.delete(peer);
    this.leftLobby.delete(peer);
    for (const k of [...this.pieces.keys()]) if (k.startsWith(peer + ':')) this.pieces.delete(k);
    this.admitted.delete(peer);
    this.tries.delete(peer);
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
  broadcast(msg, except = null) {
    for (const [p, l] of this.links) if (p !== except && (!this.gated || this.admitted.has(p))) l.send(msg);
  }

  // the host let this peer in (right game, right password, a seat): from now on it hears and is heard
  admit(peer) {
    if (!this.links.has(peer)) return;
    this.admitted.add(peer);
    clearTimeout(this.waits.get(peer));
    this.waits.delete(peer);
  }

  askPassword(peer, wrong) {
    const n = (this.tries.get(peer) || 0) + (wrong ? 1 : 0);
    this.tries.set(peer, n);
    if (n < PASSWORD_TRIES) return this.send(peer, { k: 'password', wrong });
    this.send(peer, { k: 'refuse', why: 'The password was wrong too many times.' });
    setTimeout(() => this.kick(peer), 300);
  }

  // refuse new players once the game has started (players already in can still reconnect)
  lock(on) {
    if (this.host) this.out({ t: 'lock', on: !!on });
  }

  setListing(meta) {
    this.ws?.readyState === 1 && this.ws.send(JSON.stringify({ t: 'meta', meta }));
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
    if (this.closing && !this.links.size) return;
    this.closing = true;
    this.ping?.stop();
    this.ping = null;
    if (this.onHide) removeEventListener('pagehide', this.onHide);
    for (const l of this.links.values()) l.close();
    this.links.clear();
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
