// The lobby worker: origins fail closed, one address can't fill the hall, the game list or a game,
// a host can lock its game and drop a peer's socket. Durable Objects are stood in for by small fakes.
import assert from 'node:assert/strict';

class FakeSocket {
  constructor() {
    this.sent = [];
    this.closed = null;
    this.att = null;
  }
  accept() {}
  send(s) {
    this.sent.push(JSON.parse(s));
  }
  close(code, why) {
    this.closed = { code, why };
  }
  serializeAttachment(a) {
    this.att = structuredClone(a);
  }
  deserializeAttachment() {
    return this.att && structuredClone(this.att);
  }
}
globalThis.WebSocketPair = class {
  constructor() {
    this[0] = { client: true };
    this[1] = new FakeSocket();
  }
};
globalThis.WebSocketRequestResponsePair = class {};
const RealResponse = Response;
globalThis.Response = class extends RealResponse {
  constructor(body, init = {}) {
    super(body, init.status === 101 ? {} : init);
    if (init.status === 101) this.socket = init.webSocket;
  }
};

const { default: worker, Registry, Hall, Lobby } = await import('../lobby/src/index.js');

class Storage {
  constructor() {
    this.m = new Map();
  }
  async get(k) {
    return structuredClone(this.m.get(k));
  }
  async put(k, v) {
    this.m.set(k, structuredClone(v));
  }
  async delete(k) {
    this.m.delete(k);
  }
  async deleteAll() {
    this.m.clear();
  }
  async list({ prefix }) {
    return new Map([...this.m].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v)]));
  }
  async setAlarm() {}
}
const ctxFor = () => {
  const sockets = [];
  return {
    storage: new Storage(),
    sockets,
    setWebSocketAutoResponse() {},
    blockConcurrencyWhile: task => task(),
    acceptWebSocket(ws) {
      sockets.push(ws);
    },
    getWebSockets() {
      return sockets.filter(ws => !ws.closed);
    }
  };
};
const req = (url, ip = '1.2.3.4', headers = {}) => new Request(url, { headers: { 'CF-Connecting-IP': ip, ...headers } });
async function authenticate(room, request, credentials = { owner: 'a'.repeat(48) }) {
  const response = await room.fetch(request);
  const socket = room.ctx.sockets.at(-1);
  if (!socket?.att?.opening) return response;
  await room.webSocketMessage(socket, JSON.stringify({ t: 'credentials', ...credentials }));
  if (socket.closed) room.ctx.sockets.pop();
  return response;
}
const socketOf = async p => {
  const r = await p;
  return r.socket || null;
};

// A player coming back while the lobby still holds its old socket (the connection died without a close): the old
// socket gives way and the game goes on. Before, the host was turned away with 4004 and the whole game was lost.
{
  const reg = new Registry(ctxFor());
  const env = { REGISTRY: { idFromName: () => 0, get: () => ({ fetch: (u, init) => reg.fetch(new Request(u, init)) }) } };
  const room = new Lobby(ctxFor(), env);
  await authenticate(room, req('https://lobby/session/abcdefg?role=host&lobby=abcdefg&name=H', '1.1.1.1'));
  await room.fetch(req('https://lobby/session/abcdefg?role=join&name=J', '2.2.2.2'));
  const [hws, jws] = room.ctx.sockets;
  const hostTok = hws.sent.find(m => m.t === 'welcome').token,
    joinWelcome = jws.sent.find(m => m.t === 'welcome');

  // a wrong token is still refused
  await authenticate(room, req('https://lobby/session/abcdefg?resume=0&name=H'), { token: 'nope' });
  assert.equal(room.ctx.sockets.length, 2, 'a resume with the wrong token is refused');
  assert.equal(hws.closed, null, 'and the real host keeps its socket');

  // the host comes back with its token while its old socket still looks alive
  await authenticate(room, req('https://lobby/session/abcdefg?resume=0&name=H'), { token: hostTok });
  const back = room.ctx.sockets.at(-1);
  assert.equal(back.closed, null, 'the returning host is let back in');
  assert.ok(back.sent.some(m => m.t === 'welcome' && m.id === 0 && m.resumed), 'as the host, resumed');
  assert.equal(hws.closed?.code, 4005, 'its old socket gives way');
  assert.equal(room.sockets().filter(s => s.a.id === 0).length, 1, 'one host socket in the room');
  await room.webSocketClose(hws, 4005);
  assert.equal(((await room.ctx.storage.get('away')) || {})[0], undefined, 'the old socket closing does not mark the host away');

  // messages reach the host on its new socket
  await room.webSocketMessage(jws, JSON.stringify({ t: 'to', to: 0, d: { m: 'hi' } }));
  assert.ok(back.sent.some(m => m.t === 'from' && m.d?.m === 'hi'), 'the joiner reaches the returned host');

  // a joiner comes back the same way
  await authenticate(room, req('https://lobby/session/abcdefg?resume=' + joinWelcome.id), { token: joinWelcome.token });
  assert.equal(jws.closed?.code, 4005, "the joiner's old socket gives way");
  assert.equal(room.ctx.sockets.at(-1).closed, null, 'the joiner is let back in');
}

// origins: no ALLOWED_ORIGINS means no other site, not every site
{
  const lobbies = { fetch: async () => new RealResponse('[]') };
  const env = { REGISTRY: { idFromName: () => 0, get: () => lobbies } };
  const from = origin => worker.fetch(new Request('https://lobby/lobbies', { headers: { Origin: origin } }), env);
  assert.equal((await from('https://evil.example')).status, 403, 'an unconfigured worker refuses other sites');
  assert.equal((await from('http://localhost:8080')).status, 200, 'local development still works');
  assert.equal(
    (await worker.fetch(new Request('https://lobby/lobbies'), env)).status,
    200,
    'a request with no Origin is not a browser page'
  );
  const open = { ...env, ALLOWED_ORIGINS: '*' };
  assert.equal(
    (await worker.fetch(new Request('https://lobby/lobbies', { headers: { Origin: 'https://evil.example' } }), open)).status,
    200
  );
  const listed = { ...env, ALLOWED_ORIGINS: 'https://playeaw.com' };
  assert.equal(
    (await worker.fetch(new Request('https://lobby/lobbies', { headers: { Origin: 'https://playeaw.com' } }), listed)).status,
    200
  );
}

// the hall: a few sockets per address
{
  const hall = new Hall(ctxFor());
  const opened = [];
  for (let i = 0; i < 8; i++) opened.push(await hall.fetch(req('https://lobby/hall?name=a' + i)));
  const accepted = hall.ctx.getWebSockets().length;
  assert.equal(accepted, 6, 'one address gets six hall sockets');
  await hall.fetch(req('https://lobby/hall?name=b', '5.6.7.8'));
  assert.equal(hall.ctx.getWebSockets().length, 7, 'another address still gets in');
  // chat and renames are rate limited per socket
  const ws = hall.ctx.getWebSockets()[0],
    other = hall.ctx.getWebSockets()[1];
  other.sent.length = 0;
  for (let i = 0; i < 100; i++) await hall.webSocketMessage(ws, JSON.stringify({ t: 'name', name: 'n' + i }));
  assert.ok(other.sent.length <= 20, 'a socket renaming itself in a loop is cut off: ' + other.sent.length);
}

// the game list: a few listings per address, and the host is told when its listing was refused
{
  const reg = new Registry(ctxFor());
  const put = (id, ip) =>
    reg
      .fetch(new Request('https://registry/put', { method: 'POST', body: JSON.stringify({ id, meta: { name: id }, ip }) }))
      .then(r => r.json());
  for (let i = 0; i < 4; i++) assert.equal((await put('g' + i, '9.9.9.9')).ok, true);
  const refused = await put('g4', '9.9.9.9');
  assert.equal(refused.ok, false, 'a fifth listing from one address is refused');
  assert.match(refused.why, /address/);
  assert.equal((await put('g0', '9.9.9.9')).ok, true, 'an existing listing can still be refreshed');
  assert.equal((await put('h0', '8.8.8.8')).ok, true);
  const list = await (await reg.fetch(new Request('https://registry/list'))).json();
  assert.equal(list.length, 5);
  assert.ok(
    list.every(e => !('ip' in e)),
    'addresses are not listed'
  );

  const env = { REGISTRY: { idFromName: () => 0, get: () => ({ fetch: (u, init) => reg.fetch(new Request(u, init)) }) } };
  const room = new Lobby(ctxFor(), env);
  const host = await socketOf(authenticate(room, req('https://lobby/session/abcdefg?role=host&lobby=abcdefg&name=H', '9.9.9.9')));
  assert.ok(host, 'host socket accepted');
  const hws = room.ctx.sockets[0];
  await room.webSocketMessage(hws, JSON.stringify({ t: 'meta', meta: { name: 'mine' } }));
  assert.deepEqual(
    hws.sent.find(m => m.t === 'listing'),
    { t: 'listing', ok: false, why: 'Too many games are listed from this address.' },
    'the host hears its listing was refused'
  );
}

// a game: seats per address, lock, kick
{
  const reg = new Registry(ctxFor());
  const env = { REGISTRY: { idFromName: () => 0, get: () => ({ fetch: (u, init) => reg.fetch(new Request(u, init)) }) } };
  const room = new Lobby(ctxFor(), env);
  await authenticate(room, req('https://lobby/session/abcdefg?role=host&lobby=abcdefg&name=H', '1.1.1.1'));
  const hws = room.ctx.sockets[0];
  for (let i = 0; i < 20; i++) await room.fetch(req('https://lobby/session/abcdefg?role=join&name=J', '2.2.2.2'));
  assert.equal(room.ctx.getWebSockets().length, 1 + 16, 'one address takes at most 16 seats in a game');
  const friend = await room.fetch(req('https://lobby/session/abcdefg?role=join&name=F', '3.3.3.3'));
  assert.equal(room.ctx.getWebSockets().length, 18);
  assert.ok(friend);
  const fws = room.ctx.sockets.at(-1),
    fid = fws.deserializeAttachment().id;

  // relayed messages are rate limited per socket
  hws.sent.length = 0;
  for (let i = 0; i < 2500; i++) await room.webSocketMessage(fws, JSON.stringify({ t: 'to', to: 0, d: { m: 'x' } }));
  assert.ok(hws.sent.length >= 2000 && hws.sent.length < 2100, 'a joiner flooding the relay is cut off: ' + hws.sent.length);

  // a joiner can't lock or kick
  await room.webSocketMessage(fws, JSON.stringify({ t: 'lock', on: true }));
  assert.equal(await room.ctx.storage.get('locked'), undefined);
  await room.webSocketMessage(hws, JSON.stringify({ t: 'lock', on: true }));
  const late = room.ctx.sockets.length;
  await room.fetch(req('https://lobby/session/abcdefg?role=join&name=L', '4.4.4.4'));
  assert.deepEqual(room.ctx.sockets.length, late, 'a locked game takes no new players');
  await room.webSocketMessage(hws, JSON.stringify({ t: 'lock', on: false }));
  await room.fetch(req('https://lobby/session/abcdefg?role=join&name=L', '4.4.4.4'));
  assert.equal(room.ctx.sockets.length, late + 1, 'and takes them again once unlocked');

  await room.webSocketMessage(hws, JSON.stringify({ t: 'kick', id: fid }));
  assert.deepEqual(fws.closed, { code: 4003, why: 'removed by the host' }, 'the host can drop a peer');
  assert.equal(await room.ctx.storage.get('tok:' + fid), undefined, 'and it cannot resume');
}
{
  const reg = new Registry(ctxFor());
  const env = { REGISTRY: { idFromName: () => 0, get: () => ({ fetch: (u, init) => reg.fetch(new Request(u, init)) }) } };
  const room = new Lobby(ctxFor(), env);
  await authenticate(room, req('https://lobby/session/abcdefg?role=host&lobby=abcdefg&name=H', '1.1.1.1'));
  let refused = null;
  for (let i = 0; i < 30; i++) {
    const before = room.ctx.sockets.length;
    const r = await room.fetch(req('https://lobby/session/abcdefg?role=join&name=G', '6.6.6.6'));
    if (room.ctx.sockets.length === before) {
      refused = { at: i, closed: r.socket && r.socket.closed };
      break;
    }
    room.ctx.sockets.at(-1).close(1000, 'bye');
  }
  assert.equal(refused?.at, 20, 'one address can try to join a game 20 times in a row, then has to wait');
  const other = room.ctx.sockets.length;
  await room.fetch(req('https://lobby/session/abcdefg?role=join&name=O', '7.7.7.7'));
  assert.equal(room.ctx.sockets.length, other + 1, 'another address still gets in');
}

// a closed game's code: nobody but its first host can open it again, so an old invite link can't lead into another game
{
  const reg = new Registry(ctxFor());
  const env = { REGISTRY: { idFromName: () => 0, get: () => ({ fetch: (u, init) => reg.fetch(new Request(u, init)) }) } };
  const opens = async (room, code, owner) => {
    const before = room.ctx.sockets.length;
    await authenticate(room, req(`https://lobby/session/${code}?role=host&lobby=${code}&name=H`), { owner });
    return room.ctx.sockets.length > before;
  };
  const mine = 'a'.repeat(48),
    theirs = 'b'.repeat(48);
  const room = new Lobby(ctxFor(), env);
  assert.ok(await opens(room, 'abcdefg', mine), 'the first host opens the game');
  await room.left(0);
  assert.equal(await room.ctx.storage.get('lobby'), undefined, 'the game is gone when its host leaves');
  assert.ok(!(await opens(room, 'abcdefg', theirs)), 'another host is refused the closed code');
  assert.ok(!(await opens(room, 'abcdefg', null)), 'a host with no key is refused the closed code');
  assert.ok(await opens(room, 'abcdefg', mine), 'the first host can open it again');

  const old = new Lobby(ctxFor(), env);
  assert.ok(!(await opens(old, 'hijklmn', null)), 'an owner key is mandatory');
}
// A host is told which players come from the same place, and not from where: to keep a banned one out.
{
  const reg = new Registry(ctxFor());
  const env = { REGISTRY: { idFromName: () => 0, get: () => ({ fetch: (u, init) => reg.fetch(new Request(u, init)) }) } };
  const marksOf = async (room, code, addresses) => {
    await authenticate(room, req(`https://lobby/session/${code}?role=host&lobby=${code}&name=H`, '1.1.1.1'));
    const host = room.ctx.sockets.at(-1);
    for (const address of addresses) await room.fetch(req(`https://lobby/session/${code}?role=join&name=G`, address));
    return host.sent.filter(message => message.t === 'join').map(message => message.mark);
  };
  const room = new Lobby(ctxFor(), env),
    [first, other, again, v6, v6Neighbour, v6Other] = await marksOf(room, 'abcdefg', [
      '5.5.5.5',
      '6.6.6.6',
      '5.5.5.5',
      '2001:db8::1',
      '2001:db8:0:0:5::1',
      '2001:db8:0:1::1'
    ]);
  assert.match(first, /^[0-9a-f]{32}$/);
  assert.equal(again, first, 'the same place has the same mark');
  assert.notEqual(other, first);
  assert.equal(v6Neighbour, v6, 'one IPv6 network is one place');
  assert.notEqual(v6Other, v6);
  await room.left(0);
  assert.deepEqual(await marksOf(room, 'abcdefg', ['5.5.5.5']), [first], 'a server that opens its room again knows its players');
  const [elsewhere] = await marksOf(new Lobby(ctxFor(), env), 'hijklmn', ['5.5.5.5']);
  assert.notEqual(elsewhere, first, 'another game cannot follow a player by the mark');
}

// The edge checks happen before the room, hall or list is opened. Reconnects have their own allowance.
{
  const keys = [];
  const environment = { REQUEST_LIMIT: { limit: async ({ key }) => { keys.push(key); return { success: false }; } } };
  for (const path of ['lobbies', 'hall', 'session/abcdef?role=host', 'session/abcdef', 'session/abcdef?resume=0']) {
    const response = await worker.fetch(req('https://lobby/' + path, '1.2.3.4', { Upgrade: 'websocket' }), environment);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('Retry-After'), '60');
  }
  assert.deepEqual(keys, ['list', 'hall', 'host', 'join', 'resume'].map(category => category + ':1.2.3.4'));
}

{
  const context = ctxFor();
  const environment = { ROOM_LIMITS: 'enforce' };
  let room = new Lobby(context, environment);
  const connect = async (query, credentials) => {
    await authenticate(room, req('https://lobby/session/abcdef?lobby=abcdef&' + query), credentials);
    return context.sockets.at(-1);
  };
  const resume = socket => {
    const welcome = socket.sent[0];
    return connect('resume=' + welcome.id, { token: welcome.token });
  };
  const send = (socket, message) => room.webSocketMessage(socket, JSON.stringify(message));
  const relay = (socket, data) => send(socket, { t: 'to', to: 0, d: data });
  const host = await connect('role=host', { owner: 'f'.repeat(48), gated: true });
  const first = await connect('role=join');
  const second = await connect('role=join');
  const player = await resume(first);
  const id = player.sent[0].id;
  const before = host.sent.length;
  await send(second, { t: 'admit', id });
  await relay(player, { m: '{"k":"chat"}' });
  await relay(player, { m: '{"k":"hello"}', rtc: {} });
  await relay(player, { m: JSON.stringify({ k: 'hello', text: 'a'.repeat(17000) }) });
  await send(host, { t: 'to', to: '*', d: { m: 'state' } });
  assert.equal(player.sent.length, 1, 'a pending player hears no broadcast');
  assert.equal(host.sent.length, before);
  await relay(player, { m: '{"k":"hello"}' });
  assert.equal(host.sent.length, before + 1);
  const returningHost = await resume(host);
  await send(returningHost, { t: 'admit', id });
  await relay(player, { m: 'ready' });
  assert.equal(returningHost.sent.at(-1).d.m, 'ready');
  room = new Lobby(context, environment);
  const returningPlayer = await resume(player);
  await relay(returningPlayer, { m: 'again' });
  await relay(player, { m: 'old socket' });
  assert.equal(returningHost.sent.at(-1).d.m, 'again');
  await send(returningHost, { t: 'to', to: '*', d: { m: 'broadcast' } });
  assert.equal(returningPlayer.sent.at(-1).d.m, 'broadcast');
  assert.equal(second.sent.length, 1);

  assert.equal(returningHost.sent[0].relayGroups, true);
  const third = await connect('role=join');
  const fourth = await connect('role=join');
  const thirdId = third.sent[0].id;
  await send(returningHost, { t: 'admit', id: thirdId });
  await send(returningHost, { t: 'admit', id: fourth.sent[0].id });
  const targets = [id, thirdId, id, second.sent[0].id, 999];
  const group = { t: 'to', to: targets, d: { m: 'shared turn' } };
  const deliveries = socket => socket.sent.filter(message => message.d?.m === 'shared turn').length;
  await send(returningPlayer, group);
  assert.equal(deliveries(third), 0, 'only a host can forward to a group');
  room.relay.play.messages = room.relay.play.maximumMessages;
  await send(returningHost, group);
  assert.equal(deliveries(returningPlayer), 1, 'a repeated ID receives one copy');
  assert.equal(deliveries(third), 1);
  assert.equal(deliveries(second), 0, 'pending player');
  assert.equal(deliveries(fourth), 0, 'admitted player outside the group');
  assert.equal(deliveries(player), 0, 'replaced socket');
  assert.equal(room.relay.play.messages, room.relay.play.maximumMessages - 2, 'charge each delivered copy');
  for (const to of [[id, 0], [id, null], [id, '2'], Array(109).fill(id)]) await send(returningHost, { ...group, to });
  assert.equal(deliveries(returningPlayer), 1);
}
// Owner and reconnect secrets are exchanged only inside the socket. A token is replaced atomically.
{
  const context = ctxFor();
  const room = new Lobby(context, {});
  const address = 'https://lobby/session/abcdef?lobby=abcdef';
  const open = async query => {
    await room.fetch(req(address + query));
    return context.sockets.at(-1);
  };
  const submit = (socket, fields) => room.webSocketMessage(socket, JSON.stringify({ t: 'credentials', ...fields }));
  const pending = await open('&role=host');
  assert.equal(room.sockets().length, 0);
  await room.webSocketMessage(pending, JSON.stringify({ t: 'lock', on: true }));
  assert.equal(pending.closed.code, 4004);
  assert.equal(await context.storage.get('locked'), undefined);

  const host = await open('&role=host');
  const owner = 'a'.repeat(48);
  await submit(host, { owner, gated: true });
  const first = host.sent[0].token;
  assert.notEqual(await context.storage.get('owner'), owner);
  assert.ok(!JSON.stringify(await context.storage.get('tok:0')).includes(first));

  const resume = async token => {
    const socket = await open('&resume=0');
    await submit(socket, { token });
    return socket;
  };
  const restored = await resume(first);
  const current = restored.sent[0].token;
  assert.notEqual(current, first);
  assert.equal((await resume(first)).closed.code, 4004);
  assert.equal(restored.closed, null);

  restored.serializeAttachment({ ...restored.att, at: Date.now() - 12 * 60 * 60 * 1000 });
  await room.webSocketMessage(restored, '{"t":"renew"}');
  const renewed = restored.sent.at(-1);
  assert.equal(renewed.t, 'renewed');
  assert.notEqual(renewed.token, current);
  assert.equal((await resume(current)).closed.code, 4004);
  const record = await context.storage.get('tok:0');
  await context.storage.put('tok:0', { ...record, expires: Date.now() - 1 });
  assert.equal((await resume(renewed.token)).closed.code, 4004);

  const guest = await open('&role=join');
  const welcome = guest.sent[0];
  await room.webSocketClose(guest, 1006);
  await context.storage.put('away', { [welcome.id]: Date.now() - 1 });
  const late = await open('&resume=' + welcome.id);
  await submit(late, { token: welcome.token });
  assert.equal(late.closed.code, 4004, 'grace expires even before the cleanup alarm runs');

  for (const field of ['token', 'owner', 'password']) {
    const response = await worker.fetch(req(address + '&' + field + '=unused', '1.2.3.4', { Upgrade: 'websocket' }), {});
    assert.equal(response.status, 400);
  }
}
console.log('lobby limits ok');
