import { LOBBY } from './deploy.js';
import { inApp } from './platform.js';

const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const DIRECT_TIMEOUT = 8000;
const PING_EVERY = 25000;
const PART = 20000,
  MAX_PARTS = 4000,
  MAX_OPEN_PARTS = 4,
  FAST_MAX = 15000;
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
  if (url === LOBBY || (!inApp() && LOCAL.test(location.hostname)) || LOCAL.test(u.hostname)) return (linkLobby = url);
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
  if (!inApp() && LOCAL.test(location.hostname)) return 'http://localhost:8787';
  return LOBBY;
}

// The desktop app runs a small server of its own (src-tauri/src/lan.rs): it hosts LAN games, and it passes
// the internet lobby's traffic on, so the macOS app (page origin swr://localhost) reaches the lobby exactly as
// the Windows app (http://swr.localhost) does.
export async function lanInfo() {
  const r = await fetch('/api/lan/info', { cache: 'no-store' });
  if (!r.ok) throw new Error('LAN service: ' + r.status);
  return r.json();
}
let bridgePort = 0;
let bridgeAsk = null;
export function bridgeReady() {
  if (!inApp()) return Promise.resolve(0);
  if (bridgePort) return Promise.resolve(bridgePort);
  // the server binds its port while the page loads: give it a few seconds
  return (bridgeAsk ||= (async () => {
    for (let i = 0; i < 20 && !bridgePort; i++) {
      try {
        const info = await lanInfo();
        if (info.ok && info.port) bridgePort = info.port;
      } catch {}
      if (!bridgePort) await new Promise(r => setTimeout(r, 250));
    }
    bridgeAsk = null;
    return bridgePort;
  })());
}
// where a lobby is really reached: the official lobby goes through the app's bridge when there is one
export function transport(base = lobbyUrl()) {
  return inApp() && bridgePort && base === LOBBY ? `http://127.0.0.1:${bridgePort}/cloud` : base;
}

export async function listGames() {
  await bridgeReady();
  const r = await fetch(transport() + '/lobbies', { cache: 'no-store' });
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
    this.mode = 'connecting';
    this.queue = [];
    // on a LAN the two machines see each other: no STUN, and the relay (the host's app) is close if it's needed
    try {
      this.pc = new RTCPeerConnection({ iceServers: session.local ? [] : STUN });
    } catch (error) {
      console.warn('[net] WebRTC unavailable; using lobby relay', error);
      // The session installs this link after construction, before the relay handshake runs.
      queueMicrotask(() => this.useRelay());
      return;
    }
    this.pc.onicecandidate = e => {
      if (e.candidate) this.signal({ ice: e.candidate.toJSON() });
    };
    this.pc.onconnectionstatechange = () => {
      const st = this.pc.connectionState;
      if (st === 'failed' && this.mode === 'connecting') this.useRelay();
      else if ((st === 'failed' || st === 'closed') && this.mode === 'direct') this.fallbackFromDirect();
    };
    if (initiator) {
      this.attach(this.pc.createDataChannel('game', { ordered: true }));
      this.attachFast(this.pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
      this.pc
        .createOffer()
        .then(o => this.pc.setLocalDescription(o))
        .then(() => this.signal({ sdp: this.pc.localDescription.toJSON() }))
        .catch(() => this.useRelay());
    } else {
      this.pc.ondatachannel = e => (e.channel.label === 'fast' ? this.attachFast(e.channel) : this.attach(e.channel));
    }
    this.timer = setTimeout(
      () => {
        if (this.mode === 'connecting') this.useRelay();
      },
      session.local ? DIRECT_TIMEOUT / 2 : DIRECT_TIMEOUT
    );
  }

  signal(d) {
    this.session.out({ t: 'to', to: this.peer, d: { rtc: d } });
  }

  async onSignal(d) {
    if (!this.pc) return;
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
      if (this.mode !== 'relay') this.ready('direct');
    };
    dc.onmessage = e => {
      const m = parse(e.data);
      if (m !== undefined) this.session.receive(this.peer, m);
    };
    dc.onclose = () => {
      if (this.mode === 'direct') this.fallbackFromDirect();
    };
  }

  attachFast(dc) {
    this.fast = dc;
    dc.onmessage = e => {
      const m = parse(e.data);
      if (m !== undefined) this.session.receive(this.peer, m);
    };
  }

  sendFast(msg) {
    const s = this.fast && this.mode === 'direct' && this.fast.readyState === 'open' ? JSON.stringify(msg) : null;
    if (s && s.length <= FAST_MAX) this.fast.send(s);
    else this.send(msg);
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
    this.session.trace?.('link', { peer: this.peer, mode: 'relay' });
    try {
      this.pc?.close();
    } catch {}
    this.session.emit('link', this.peer, 'relay');
  }

  fallbackFromDirect() {
    if (this.session.ws?.readyState !== 1) return this.session.lost(this.peer);
    this.session.out({ t: 'to', to: this.peer, d: { relay: true } });
    this.forceRelay();
  }

  ready(mode) {
    if (this.mode !== 'connecting') return;
    clearTimeout(this.timer);
    this.mode = mode;
    this.session.trace?.('link', { peer: this.peer, mode });
    if (mode === 'relay')
      try {
        this.pc?.close();
      } catch {}
    for (const m of this.queue) this.send(m);
    this.queue = [];
    this.session.emit('link', this.peer, mode);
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
    if (this.mode === 'direct' && this.dc?.readyState === 'open') this.dc.send(s);
    else this.session.out({ t: 'to', to: this.peer, d: { m: s } });
  }

  close() {
    clearTimeout(this.timer);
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
    this.admitted = new Set();
    this.waits = new Map();
    this.tries = new Map();
    this.traceEntries = [];
  }

  trace(event, detail = {}) {
    if (!inApp()) return;
    this.traceEntries.push({ at: Date.now(), event, ...detail });
    if (this.traceEntries.length > 512) this.traceEntries.shift();
  }

  diagnostics() {
    return {
      local: !!this.local,
      host: !!this.host,
      id: this.id,
      links: [...this.links].map(([peer, link]) => ({
        peer,
        mode: link.mode,
        connection: link.pc?.connectionState || null,
        channel: link.dc?.readyState || null
      })),
      websocket: this.ws?.readyState ?? null,
      events: this.traceEntries.slice()
    };
  }

  // server: a LAN game's lobby, the host's app (http://<address>:<port>); without it, the internet lobby
  async connect(gameId, { host, name, gated = false, server = null, timeoutMs = 20000 }) {
    this.server = server ? String(server).replace(/\/$/, '') : null;
    this.local = !!this.server;
    this.trace('connect', { local: this.local, host: !!host });
    if (!this.local) await bridgeReady();
    this.host = !!host;
    this.gated = this.host && !!gated;
    this.gameId = gameId;
    this.name = name || 'Player';
    this.outbox = [];
    this.onHide = () => this.close();
    addEventListener('pagehide', this.onHide);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail(new Error('connection timed out; check the host address and firewall')), timeoutMs);
      const fail = error => {
        clearTimeout(timer);
        this.close();
        reject(error);
      };
      try {
        this.open(id => {
          clearTimeout(timer);
          resolve(id);
        }, fail);
      } catch (error) {
        fail(error);
      }
    });
  }

  open(resolve = null, reject = null) {
    const base = (this.server || transport()).replace(/^http/, 'ws') + '/lobby/' + this.gameId + '?name=' + encodeURIComponent(this.name);
    const url =
      base + (this.token ? '&resume=' + this.id + '&token=' + encodeURIComponent(this.token) : '&role=' + (this.host ? 'host' : 'join'));
    const ws = (this.ws = new WebSocket(url));
    ws.onmessage = e => {
      const msg = JSON.parse(e.data);
      if (msg.t === 'welcome') {
        this.trace('welcome', { id: msg.id, resumed: this.id !== null });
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
      this.trace('websocket-close', { code: e.code });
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
      this.roomless = true;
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

  receive(from, msg) {
    if (this.gated && !this.admitted.has(from) && (!msg || msg._part !== undefined || msg.k !== 'hello')) return;
    if (msg && msg._part !== undefined) {
      // a peer's split message: bound its size and how many are open at once, so a bad peer can't eat memory
      const n = msg.n,
        key = from + ':' + msg._part;
      const i = msg.i;
      if (!Number.isInteger(n) || n < 2 || n > MAX_PARTS || !Number.isInteger(i) || i < 0 || i >= n) return;
      if (typeof msg.s !== 'string' || msg.s.length > PART) return;
      let got = this.pieces.get(key);
      if (!got) {
        const open = [...this.pieces.keys()].filter(k => k.startsWith(from + ':'));
        if (open.length >= MAX_OPEN_PARTS) this.pieces.delete(open[0]);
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
  // lan: the hall of the local network (the app's own server) rather than the internet one
  constructor(name, { lan = false } = {}) {
    super();
    this.name = name;
    this.lan = lan;
    this.closed = false;
    bridgeReady().then(() => this.connect());
  }
  connect() {
    if (this.closed) return;
    const base = this.lan ? `http://127.0.0.1:${bridgePort}` : transport();
    const ws = (this.ws = new WebSocket(base.replace(/^http/, 'ws') + '/hall?name=' + encodeURIComponent(this.name)));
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
