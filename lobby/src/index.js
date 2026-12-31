import { RelayBudget, countLobbyEvent } from './relay.js';
import { cleanContent } from './content.js';
const MAX_FRAME = 64 * 1024;
const MAX_PEERS = 108;
const MAX_LOBBIES = 500;
const LISTING_TTL = 90 * 1000;
const NAME_LEN = 32;
const AWAY_GRACE = 45 * 1000;
const STALE = 150 * 1000;

const lastHeard = (ctx, ws, a) => Math.max(ctx.getWebSocketAutoResponseTimestamp?.(ws)?.getTime() || 0, a.at || 0);
const fresh = (ctx, ws, a, now) => now - lastHeard(ctx, ws, a) <= STALE;
const drop = ws => {
  try {
    ws.close(4001, 'timed out');
  } catch {}
};

// one address can't take the whole service: listed games, hall seats and seats in one game
const LOBBIES_PER_IP = 4;
const HALL_PER_IP = 6;
const ROOM_PER_IP = 16;
const JOIN_BURST = 20,
  JOIN_RATE = 0.1;
const META_GAP = 3000;
// how long a data centre reuses the game list before asking the registry again
const LIST_CACHE_SECONDS = 5;
const HALL_BURST = 20,
  HALL_RATE = 2;

const ipOf = req => req.headers.get('CF-Connecting-IP') || '';
const SESSION_LIFETIME = 24 * 60 * 60 * 1000;
const CREDENTIAL_WAIT = 10000;
async function secretHash(secret) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
}

// (whoever has an IPv6 network can take any address in it)
function networkOf(address) {
  if (!address.includes(':')) return address;
  const [start, end] = address.split('::').map(part => part.split(':').filter(Boolean)),
    zeros = end ? Array(Math.max(0, 8 - start.length - end.length)).fill('0') : [];
  return [...start, ...zeros, ...(end ?? [])].slice(0, 4).join(':');
}

const buckets = new WeakMap();
function spend(socket, burst, rate) {
  const now = Date.now();
  let bucket = buckets.get(socket);
  if (!bucket) buckets.set(socket, (bucket = { left: burst, at: now }));
  bucket.left = Math.min(burst, bucket.left + ((now - bucket.at) / 1000) * rate);
  bucket.at = now;
  if (bucket.left < 1) return false;
  bucket.left--;
  return true;
}

async function limited(request, environment, category) {
  const address = ipOf(request);
  if (!address || !environment.REQUEST_LIMIT) return false;
  const result = await environment.REQUEST_LIMIT.limit({ key: category + ':' + address });
  return !result.success;
}

const cooldown = headers => json({ error: 'too many requests' }, 429, { ...headers, 'Retry-After': '60' });

const allows = (entry, origin) => {
  if (entry === '*' || entry === origin) return true;
  const m = /^(https?:\/\/)\*\.([^/*]+)$/.exec(entry);
  return !!m && origin.startsWith(m[1]) && origin.endsWith('.' + m[2]) && origin.length > m[1].length + m[2].length + 1;
};

const cors = (req, env) => {
  const origin = req.headers.get('Origin') || '';
  // no list configured lets no other site in: '*' has to be set on purpose
  const allowed = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const ok = !origin || allowed.some(a => allows(a, origin)) || /^https?:\/\/(localhost|127\.0\.0\.1|swr\.localhost)(:\d+)?$/.test(origin);
  return { ok, headers: ok && origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {} };
};

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const c = cors(req, env);
    if (req.method === 'OPTIONS')
      return new Response(null, {
        status: 204,
        headers: { ...c.headers, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' }
      });
    if (!c.ok) return json({ error: 'origin not allowed' }, 403);

    if (url.pathname === '/lobbies' && req.method === 'GET') {
      if (await limited(req, env, 'list')) return cooldown(c.headers);
      // every player's browser polls the list: keep it a few seconds in this data centre's cache, so those polls
      // share one registry call instead of each costing a Durable Object request
      const key = new Request('https://lobby-cache.internal/lobbies');
      const cache = globalThis.caches?.default;
      let body =
        cache &&
        (await cache
          .match(key)
          .then(r => r?.text())
          .catch(() => null));
      if (!body) {
        const reg = env.REGISTRY.get(env.REGISTRY.idFromName('main'));
        body = await (await reg.fetch('https://registry/list')).text();
        if (cache)
          ctx.waitUntil(
            cache
              .put(
                key,
                new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${LIST_CACHE_SECONDS}` } })
              )
              .catch(() => {})
          );
      }
      return new Response(body, {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...c.headers }
      });
    }
    if (url.pathname === '/hall') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'websocket expected' }, 426, c.headers);
      if (await limited(req, env, 'hall')) return cooldown(c.headers);
      return env.HALL.get(env.HALL.idFromName('main')).fetch(req);
    }
    const m = url.pathname.match(/^\/session\/([A-Za-z0-9_-]{6,32})$/);
    if (m) {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'websocket expected' }, 426, c.headers);
      if (['owner', 'token', 'password'].some(field => url.searchParams.has(field))) return json({ error: 'invalid session URL' }, 400, c.headers);
      const category = url.searchParams.has('resume') ? 'resume' : url.searchParams.get('role') === 'host' ? 'host' : 'join';
      if (await limited(req, env, category)) return cooldown(c.headers);
      const room = env.LOBBY.get(env.LOBBY.idFromName(m[1]));
      const fwd = new URL(req.url);
      fwd.searchParams.set('lobby', m[1]);
      return room.fetch(new Request(fwd, req));
    }
    if (url.pathname === '/') return json({ service: 'sw-revival lobby', ok: true }, 200, c.headers);
    return json({ error: 'not found' }, 404, c.headers);
  }
};

export class Registry {
  constructor(ctx) {
    this.ctx = ctx;
  }

  async fetch(req) {
    const url = new URL(req.url),
      now = Date.now();
    const all = await this.ctx.storage.list({ prefix: 'l:' });
    if (url.pathname === '/list') {
      const out = [];
      for (const [key, e] of all) {
        if (now - e.at > LISTING_TTL) {
          await this.ctx.storage.delete(key);
          continue;
        }
        out.push({ id: key.slice(2), ...e.meta, age: Math.round((now - e.created) / 1000) });
      }
      return json(out);
    }
    const body = await req.json();
    if (url.pathname === '/put') {
      const key = 'l:' + body.id,
        old = all.get(key),
        ip = String(body.ip || '');
      if (!old && all.size >= MAX_LOBBIES) return json({ ok: false, why: 'The game list is full.' });
      if (!old && ip && [...all].filter(([k, e]) => k !== key && e.ip === ip && now - e.at <= LISTING_TTL).length >= LOBBIES_PER_IP)
        return json({ ok: false, why: 'Too many games are listed from this address.' });
      await this.ctx.storage.put(key, { meta: body.meta, at: now, created: old ? old.created : now, ip });
      return json({ ok: true });
    }
    if (url.pathname === '/del') {
      await this.ctx.storage.delete('l:' + body.id);
      return json({ ok: true });
    }
    return json({ error: 'not found' }, 404);
  }
}

const HALL_MAX = 400;
const CHAT_LEN = 200,
  CHAT_GAP = 700;

export class Hall {
  constructor(ctx) {
    this.ctx = ctx;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));
  }
  send(ws, msg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {}
  }
  live(except = null) {
    const now = Date.now();
    return this.ctx.getWebSockets().filter(ws => {
      if (ws === except) return false;
      if (fresh(this.ctx, ws, ws.deserializeAttachment() || {}, now)) return true;
      drop(ws);
      return false;
    });
  }
  all(msg, except = null) {
    const s = JSON.stringify(msg);
    for (const ws of this.live())
      if (ws !== except)
        try {
          ws.send(s);
        } catch {}
  }
  players(except = null) {
    const names = this.live(except)
      .map(ws => (ws.deserializeAttachment() || {}).name)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    this.all({ t: 'players', names }, except);
  }

  async fetch(req) {
    const name = cleanName(new URL(req.url).searchParams.get('name')),
      ip = ipOf(req);
    const [client, server] = Object.values(new WebSocketPair());
    const present = this.live();
    const full =
      present.length >= HALL_MAX
        ? 'the lobby is full'
        : ip && present.filter(ws => (ws.deserializeAttachment() || {}).ip === ip).length >= HALL_PER_IP
          ? 'too many connections from this address'
          : null;
    if (full) {
      server.accept();
      server.close(4010, full);
      return new Response(null, { status: 101, webSocket: client });
    }
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ name, last: 0, ip, at: Date.now() });
    if (!this.forgot) {
      this.forgot = true;
      await this.ctx.storage.delete('history');
    }
    this.players();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 1024) return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    if (!spend(ws, HALL_BURST, HALL_RATE)) return countLobbyEvent('hallLimit');
    const me = ws.deserializeAttachment() || {};
    me.at = Date.now();
    if (msg.t === 'name') {
      me.name = cleanName(msg.name);
      ws.serializeAttachment(me);
      this.players();
      return;
    }
    if (msg.t === 'say') {
      const text = String(msg.text || '')
          .replace(JUNK, ' ')
          .trim()
          .slice(0, CHAT_LEN),
        now = Date.now();
      if (!text || now - (me.last || 0) < CHAT_GAP) return;
      me.last = now;
      ws.serializeAttachment(me);
      const line = { name: me.name, text };
      this.all({ t: 'chat', ...line });
    }
  }
  async webSocketClose(ws, code) {
    finishClose(ws, code);
    this.players(ws);
  }
  async webSocketError(ws) {
    this.players(ws);
  }
}

function finishClose(ws, code) {
  try {
    ws.close(code === 1000 || (code >= 3000 && code <= 4999) ? code : 1000, 'closed');
  } catch {}
}

// control, zero-width and text-direction characters: they can make one name look like another's or flip the text
// around it
const JUNK = /[\u0000-\u001f\u007f-\u009f­͏؜ᅟᅠ឴឵᠎​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ￰-￻]/g;
const cleanName = n =>
  String(n || 'Player')
    .replace(JUNK, '')
    .trim()
    .slice(0, NAME_LEN)
    .trim() || 'Player';

function cleanMeta(meta) {
  if (!meta || typeof meta !== 'object') return null;
  const s = (v, n) =>
    String(v ?? '')
      .replace(JUNK, '')
      .slice(0, n);
  const i = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(Number(v) || 0)));
  return {
    name: s(meta.name, 48),
    host: s(meta.host, NAME_LEN),
    map: s(meta.map, 64),
    mode: s(meta.mode, 16),
    rules: s(meta.rules, 64),
    players: i(meta.players, 0, 100),
    slots: i(meta.slots, 0, 100),
    version: s(meta.version, 64),
    mod: s(meta.mod, 64),
    content: cleanContent(meta.content),
    locked: !!meta.locked,
    dedicated: !!meta.dedicated,
    started: !!meta.started,
    hotjoin: !!meta.hotjoin
  };
}

export class Lobby {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.joins = new Map();
    this.handshakes = new WeakMap();
    this.relay = new RelayBudget(env.ROOM_LIMITS === 'enforce');
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));
  }

  sockets() {
    const now = Date.now();
    return this.ctx
      .getWebSockets()
      .map(ws => ({ ws, a: ws.deserializeAttachment() || {} }))
      .filter(s => !s.a.opening && !s.a.counted && fresh(this.ctx, s.ws, s.a, now));
  }
  async prune() {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() || {};
      if (a.counted || fresh(this.ctx, ws, a, now)) continue;
      await this.gone(ws);
      drop(ws);
    }
  }
  find(id) {
    return this.sockets().find(s => s.a.id === id);
  }
  recipients(sender, destination) {
    // Individual messages also carry admission replies. Group delivery only reaches admitted guests.
    if (destination !== '*' && !Array.isArray(destination)) return [this.find(destination)].filter(Boolean);
    let selected = null;
    if (destination !== '*') {
      if (!destination.length || destination.length > MAX_PEERS || !destination.every(id => Number.isSafeInteger(id) && id > 0)) return [];
      selected = new Set(destination);
    }
    return this.sockets().filter(player => player.ws !== sender && !player.a.pending && (!selected || selected.has(player.a.id)));
  }
  send(ws, msg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {}
  }
  joinAllowed(address) {
    const now = Date.now();
    let bucket = this.joins.get(address);
    if (!bucket) {
      if (this.joins.size >= 4096) this.joins.delete(this.joins.keys().next().value);
      this.joins.set(address, (bucket = { left: JOIN_BURST, at: now }));
    }
    bucket.left = Math.min(JOIN_BURST, bucket.left + ((now - bucket.at) / 1000) * JOIN_RATE);
    bucket.at = now;
    if (bucket.left < 1) return false;
    bucket.left--;
    return true;
  }
  registry() {
    return this.env.REGISTRY.get(this.env.REGISTRY.idFromName('main'));
  }

  async fetch(request) {
    const query = new URL(request.url).searchParams;
    const opening = {
      lobby: query.get('lobby'),
      name: cleanName(query.get('name')),
      ip: ipOf(request),
      resume: query.get('resume'),
      host: query.get('role') === 'host',
      at: Date.now()
    };
    const [client, socket] = Object.values(new WebSocketPair());
    const response = new Response(null, { status: 101, webSocket: client });
    await this.prune();
    if (opening.host || opening.resume !== null) {
      // Unauthenticated sockets are invisible to the room and have a separate, short-lived allowance.
      const waiting = this.ctx.getWebSockets().map(peer => peer.deserializeAttachment()).filter(player => player?.opening);
      if (waiting.length >= MAX_PEERS || waiting.filter(player => player.ip === opening.ip).length >= ROOM_PER_IP) {
        socket.accept();
        socket.close(4010, 'too many pending connections');
        return response;
      }
      this.ctx.acceptWebSocket(socket);
      socket.serializeAttachment({ ...opening, opening: true });
      this.handshakes.set(socket, setTimeout(() => this.rejectOpening(socket), CREDENTIAL_WAIT));
    } else {
      await this.ctx.blockConcurrencyWhile(() => this.startSession(socket, opening, null));
    }
    return response;
  }

  rejectOpening(socket) {
    clearTimeout(this.handshakes.get(socket));
    this.handshakes.delete(socket);
    socket.serializeAttachment({ counted: true });
    socket.close(4004, 'session credentials required');
  }

  async issueToken(id, gated, pending) {
    const token = crypto.randomUUID();
    await this.ctx.storage.put('tok:' + id, {
      digest: await secretHash(token),
      expires: Date.now() + SESSION_LIFETIME,
      gated,
      pending
    });
    return token;
  }

  async startSession(socket, opening, credentials) {
    const { lobby, name, ip, resume } = opening;
    const refuse = (code, reason) => {
      if (!credentials) socket.accept();
      else socket.serializeAttachment({ counted: true });
      socket.close(code, reason);
    };
    const present = this.sockets();
    const host = present.find(player => player.a.role === 'host');
    let id;
    let gated = false;
    let pending = false;
    if (resume !== null) {
      id = Number(resume);
      if (!Number.isSafeInteger(id) || id < 0 || typeof credentials.token !== 'string' || !/^[0-9a-f-]{36}$/.test(credentials.token)) return refuse(4004, 'no such game');
      const digest = await secretHash(credentials.token);
      const known = await this.ctx.storage.get('tok:' + id);
      const away = (await this.ctx.storage.get('away')) || {};
      if (!known || known.digest !== digest || known.expires <= Date.now() || (away[id] && away[id] <= Date.now()))
        return refuse(4004, 'no such game');
      gated = known.gated;
      pending = known.pending;
      // The old socket can still look alive when its connection died without a close.
      for (const previous of present.filter(player => player.a.id === id)) {
        previous.ws.serializeAttachment({ ...previous.a, counted: true });
        try {
          previous.ws.close(4005, 'replaced');
        } catch {}
      }
      delete away[id];
      await this.ctx.storage.put('away', away);
    } else {
      const open = !!(await this.ctx.storage.get('lobby'));
      if (opening.host && open) return refuse(4009, 'game already has a host');
      if (!opening.host && (!open || !host)) return refuse(4004, 'no such game');
      if (!opening.host && (await this.ctx.storage.get('locked'))) return refuse(4011, 'the game has already started');
      if (present.length >= MAX_PEERS) return refuse(4010, 'game is full');
      if (ip && present.filter(player => player.a.ip === ip).length >= ROOM_PER_IP) return refuse(4010, 'too many connections from this address');
      if (opening.host) {
        if (typeof credentials.owner !== 'string' || !/^[0-9a-f]{48}$/.test(credentials.owner))
          return refuse(4009, 'game owner key required');
        const owner = await secretHash(credentials.owner);
        const claimed = await this.ctx.storage.get('owner');
        if (claimed && claimed !== owner) return refuse(4009, 'this game code belongs to another host');
        id = 0;
        gated = credentials.gated === true;
        await this.ctx.storage.put('owner', owner);
        await this.ctx.storage.put('lobby', lobby);
        await this.ctx.storage.put('ip', ip);
      } else {
        if (ip && !this.joinAllowed(ip)) return refuse(4010, 'too many tries from this address: wait a minute');
        pending = !!host.a.gated;
        id = (await this.ctx.storage.get('next')) || 1;
        await this.ctx.storage.put('next', id + 1);
      }
    }
    const token = await this.issueToken(id, gated, pending);
    const role = id === 0 ? 'host' : 'join';
    countLobbyEvent(resume !== null ? 'resumes' : role === 'host' ? 'rooms' : 'joins');
    if (!credentials) this.ctx.acceptWebSocket(socket);
    socket.serializeAttachment({ id, role, name, ip, gated, pending, at: Date.now() });
    this.send(socket, { t: 'welcome', id, token, resumed: resume !== null, relayGroups: role === 'host' });
    if (host && resume === null) this.send(host.ws, { t: 'join', id, name, mark: await this.markOf(ip) });
  }

  // Tells a host that a player comes from an address it has seen before (to keep a banned one out), without telling it
  // the address. Each game code has marks of its own.
  async markOf(ip) {
    if (!ip) return undefined;
    let salt = await this.ctx.storage.get('salt');
    if (!salt) await this.ctx.storage.put('salt', (salt = crypto.randomUUID()));
    return (await secretHash(salt + networkOf(ip))).slice(0, 32);
  }

  async webSocketMessage(ws, raw) {
    const me = ws.deserializeAttachment() || {};
    if (me.opening) {
      if (typeof raw !== 'string' || raw.length > 512 || Date.now() - me.at >= CREDENTIAL_WAIT) return this.rejectOpening(ws);
      let credentials;
      try {
        credentials = JSON.parse(raw);
      } catch {
        return this.rejectOpening(ws);
      }
      if (credentials?.t !== 'credentials') return this.rejectOpening(ws);
      clearTimeout(this.handshakes.get(ws));
      this.handshakes.delete(ws);
      // Serialize verification and replacement so two simultaneous resumes cannot use the same token.
      return this.ctx.blockConcurrencyWhile(() => this.startSession(ws, me, credentials));
    }
    if (typeof raw !== 'string' || raw.length > MAX_FRAME) return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || me.counted) return;
    if (msg.t === 'renew' && Date.now() - me.at >= SESSION_LIFETIME / 4) {
      return this.ctx.blockConcurrencyWhile(async () => {
        const token = await this.issueToken(me.id, me.gated, me.pending);
        ws.serializeAttachment({ ...me, at: Date.now() });
        this.send(ws, { t: 'renewed', token });
      });
    }
    if (msg.t === 'ping') return this.send(ws, { t: 'pong' });
    if (msg.t === 'bye') {
      me.bye = true;
      ws.serializeAttachment(me);
      try {
        ws.close(1000, 'bye');
      } catch {}
      await this.gone(ws);
      return;
    }
    if (msg.t === 'to') {
      if (me.role !== 'host' && msg.to !== 0) return;
      if (!this.relay.accept(ws, me, msg.d, raw)) return;
      const recipients = this.recipients(ws, msg.to);
      if (!recipients.length) return;
      const frame = JSON.stringify({ t: 'from', from: me.id, d: msg.d });
      if (!this.relay.forward(me, msg.d, frame, recipients.length)) {
        ws.close(4012, 'room relay capacity exceeded');
        return;
      }
      for (const recipient of recipients) {
        try {
          recipient.ws.send(frame);
        } catch {
          countLobbyEvent('sendError');
        }
      }
      return;
    }
    if (me.role !== 'host') return;
    if (msg.t === 'admit' && me.gated && Number.isSafeInteger(msg.id) && msg.id > 0) {
      if (!spend(ws, 128, 16)) return;
      const key = 'tok:' + msg.id;
      const record = await this.ctx.storage.get(key);
      if (!record?.pending) return;
      await this.ctx.storage.put(key, { ...record, pending: false });
      countLobbyEvent('admissions');
      const target = this.find(msg.id);
      if (target) target.ws.serializeAttachment({ ...target.a, pending: false });
      return;
    }
    if (msg.t === 'meta') {
      // at most one listing write every few seconds; the latest one is kept and sent when the gap is over
      this.meta = cleanMeta(msg.meta);
      const wait = (this.metaAt || 0) + META_GAP - Date.now();
      if (wait > 0) {
        this.metaTimer ||= setTimeout(() => {
          this.metaTimer = null;
          this.list(ws).catch(() => {});
        }, wait);
        return;
      }
      await this.list(ws);
      return;
    }
    if (msg.t === 'lock') {
      await this.ctx.storage.put('locked', !!msg.on);
      return;
    }
    if (msg.t === 'kick' && Number.isInteger(msg.id) && msg.id !== 0) {
      // the host sent this peer away: close its socket and don't let it resume
      const target = this.find(msg.id);
      await this.ctx.storage.delete('tok:' + msg.id);
      if (!target) return;
      target.a.counted = true;
      try {
        target.ws.serializeAttachment(target.a);
        target.ws.close(4003, 'removed by the host');
      } catch {}
    }
  }

  async list(ws) {
    this.metaAt = Date.now();
    const meta = this.meta,
      lobby = await this.ctx.storage.get('lobby');
    if (!lobby) return;
    const ip = (await this.ctx.storage.get('ip')) || '';
    const r = await this.registry().fetch('https://registry' + (meta ? '/put' : '/del'), {
      method: 'POST',
      body: JSON.stringify({ id: lobby, meta, ip })
    });
    // The game may have ended while the listing was written: take it down again.
    if (meta && !(await this.ctx.storage.get('lobby')))
      await this.registry().fetch('https://registry/del', { method: 'POST', body: JSON.stringify({ id: lobby }) });
    const res = await r.json().catch(() => ({}));
    const refused = meta && res.ok === false;
    if (refused !== !!this.refused) this.send(ws, { t: 'listing', ok: !refused, why: res.why || '' });
    this.refused = refused;
  }

  async webSocketClose(ws, code) {
    finishClose(ws, code);
    await this.gone(ws);
  }
  async webSocketError(ws) {
    await this.gone(ws);
  }

  async gone(ws) {
    clearTimeout(this.handshakes.get(ws));
    this.handshakes.delete(ws);
    const me = ws.deserializeAttachment() || {};
    if (me.counted) return;
    me.counted = true;
    try {
      ws.serializeAttachment(me);
    } catch {}
    if (me.id === undefined || !(await this.ctx.storage.get('lobby'))) return;
    if (me.bye) return this.left(me.id, true);
    const away = (await this.ctx.storage.get('away')) || {};
    away[me.id] = Date.now() + AWAY_GRACE;
    await this.ctx.storage.put('away', away);
    await this.ctx.storage.setAlarm(Math.min(...Object.values(away)));
  }

  async alarm() {
    const away = (await this.ctx.storage.get('away')) || {},
      now = Date.now();
    for (const [id, until] of Object.entries(away)) {
      if (until > now) continue;
      delete away[id];
      await this.ctx.storage.put('away', away);
      if (!this.sockets().some(s => s.a.id === Number(id))) await this.left(Number(id));
    }
    const left = Object.values((await this.ctx.storage.get('away')) || {});
    if (left.length) await this.ctx.storage.setAlarm(Math.min(...left));
  }

  async left(id, bye = false) {
    if (id === 0) {
      for (const s of this.sockets()) {
        this.send(s.ws, { t: 'closed' });
        try {
          s.ws.close(4000, 'host left');
        } catch {}
      }
      const lobby = await this.ctx.storage.get('lobby');
      if (lobby) await this.registry().fetch('https://registry/del', { method: 'POST', body: JSON.stringify({ id: lobby }) });
      const owner = await this.ctx.storage.get('owner');
      const salt = await this.ctx.storage.get('salt');
      await this.ctx.storage.deleteAll();
      if (owner) await this.ctx.storage.put('owner', owner);
      if (salt) await this.ctx.storage.put('salt', salt);
    } else {
      await this.ctx.storage.delete('tok:' + id);
      const host = this.sockets().find(s => s.a.role === 'host');
      if (host) this.send(host.ws, { t: 'leave', id, bye });
    }
  }
}
