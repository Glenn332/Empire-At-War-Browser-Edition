// The admin desk of a dedicated server (server/admins.mjs) and the page's side of it (public/js/serverconsole.js): who
// gets to be an admin, and who is kept out.
import assert from 'node:assert/strict';
import { readConfig } from '../server/config.mjs';

globalThis.window = globalThis;
globalThis.addEventListener ||= () => {};
globalThis.location = new URL('https://game.test/play.html');
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { openAdminDesk } = await import('../server/admins.mjs'),
  { BanList } = await import('../server/bans.mjs'),
  { ServerConsole, askAsAdmin, openServerConsole } = await import('../public/js/serverconsole.js');

const PASSWORD = 'correct-horse',
  folder = process.cwd(),
  settings = (...words) => readConfig(['--gameFolder', folder, ...words]);

assert.throws(() => settings('--adminPassword', 'short'), /at least 8/);
assert.throws(() => settings('--adminPassword', 'with some spaces'), /without spaces/);
assert.throws(() => settings('--adminAddress', '1.2.3.4'), /set adminPassword too/);
assert.throws(() => settings('--adminPassword', PASSWORD, '--adminAddress', 'my.house'), /not an IP address/);
assert.throws(() => settings('--adminPassword', PASSWORD, '--adminAddress', '1.2.3.4', '--directLinks', 'false'), /needs directLinks/);
assert.throws(() => settings('--autosaveKeep', '0'), /autosaveKeep/);
assert.equal(settings().shutDownWhenEmpty, false);
assert.throws(() => readConfig(['--config', 'LICENSE']), /LICENSE cannot be read/);
assert.throws(() => settings('--mods', 'tools'), /it has no Data folder/);

const stored = new Map(),
  storage = { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) },
  link = (mark, address) => ({ mark, mode: address ? 'direct' : 'relay', pc: { selectedCandidatePair: () => ({ remote: { address } }) } });

// A server and the pages on it, with nothing but this between them.
class Server {
  constructor() {
    Object.assign(this, {
      links: new Map(),
      admitted: new Set(),
      handlers: {},
      pages: new Map(),
      sent: [],
      notices: [],
      kicked: [],
      done: []
    });
  }
  on(event, handler) {
    (this.handlers[event] ||= []).push(handler);
  }
  tell(event, ...values) {
    for (const handler of this.handlers[event] || []) handler(...values);
  }
  send(peer, message) {
    this.sent.push(message);
    this.pages.get(peer)?.(0, message);
  }
  kick(peer) {
    this.kicked.push(peer);
    this.links.delete(peer);
    this.admitted.delete(peer);
    this.tell('leave', peer);
  }
  join(peer, name, itsLink) {
    this.links.set(peer, itsLink);
    this.tell('message', peer, { k: 'hello', name });
    if (this.barred(peer)) return null;
    this.admitted.add(peer);
    const session = {
      on: (event, handler) => this.pages.set(peer, handler),
      send: (to, message) => {
        said.push(JSON.stringify(message));
        this.tell('message', peer, message);
      }
    };
    return session;
  }
}
const said = [],
  room = { notice: text => server.notices.push(text), endBattle: () => server.done.push('end') },
  clock = {
    pause: on => server.done.push(on ? 'pause' : 'resume'),
    speed: wanted => wanted,
    release: () => server.done.push('release')
  };
let server;
async function open(...words) {
  server = new Server();
  await openAdminDesk({ net: server, room, clock, bans: new BanList(storage), config: settings(...words), code: 'a-server', log() {} });
}

await open('--adminPassword', PASSWORD);
const owner = new ServerConsole(server.join(1, 'Owner', link('mark-1'))),
  guest = new ServerConsole(server.join(2, 'Guest', link('mark-2')));
assert.match(await guest.command('kick 1'), /Log in first/);
assert.equal(await guest.login('wrong-password'), 'The admin password is not right.');
assert.equal(guest.isAdmin, false);
assert.match(await owner.login(PASSWORD), /You are an admin/);
assert.equal(owner.isAdmin, true);
assert.ok(!said.join().includes(PASSWORD), 'the password never leaves the page');
assert.match(await guest.command('pause'), /Log in first/, 'one login makes nobody else an admin');

assert.equal(await owner.command('pause'), 'Paused.');
assert.match(await owner.command('players'), /1 {2}Owner \(admin\).*\n.*2 {2}Guest/);
assert.match(await owner.command('dance'), /no command "dance"/);
assert.match(await owner.command('constructor'), /no command/);
assert.equal(await owner.command('kick 1'), 'That is you.');
assert.match(await owner.command('kick nobody'), /no player "nobody"/);
assert.equal(await owner.command('kick guest'), 'Guest was sent away.');
await new Promise(resolve => setTimeout(resolve, 400));
assert.deepEqual(server.kicked, [2]);
assert.ok(server.join(3, 'Guest', link('mark-2')), 'a kicked player may come back');
assert.equal(await owner.command('ban 3'), 'Guest is banned.');
assert.equal(server.join(4, 'Other name', link('mark-2')), null, 'a banned one may not, whatever the name');
assert.ok(server.join(5, 'Neighbour', link('mark-1')));
assert.match(await owner.command('ban 5'), /same address as you/);

// the pause key of the game, pressed by an admin
openServerConsole({ on() {}, send() {} });
assert.equal(askAsAdmin('pause'), false, 'a player who is no admin pauses nothing');
window.serverConsole = owner;
server.done.length = 0;
assert.equal(askAsAdmin('pause'), true);
await new Promise(resolve => setTimeout(resolve, 10));
assert.deepEqual(server.done, ['pause']);
server.kick(1);
assert.deepEqual(server.done, ['pause', 'release'], 'the game is let go of when the last admin leaves');

// a server started again knows who is banned, and by a direct link too
await open('--adminPassword', PASSWORD, '--adminAddress', '9.9.9.9');
assert.equal(server.join(1, 'Guest', link('mark-2')), null);
const relayed = new ServerConsole(server.join(2, 'Owner', link('mark-1'))),
  elsewhere = new ServerConsole(server.join(3, 'Owner', link('mark-3', '8.8.8.8'))),
  home = new ServerConsole(server.join(4, 'Owner', link('mark-4', '::ffff:9.9.9.9')));
assert.match(await relayed.login(PASSWORD), /goes through the lobby/);
assert.match(await elsewhere.login(PASSWORD), /another address/);
assert.match(await home.login(PASSWORD), /You are an admin/);
assert.equal(await home.command('ban 3'), 'Owner is banned.');
assert.match(await home.command('bans'), /1 {2}Guest.*\n.*2 {2}Owner/);
assert.equal(await home.command('unban 1'), 'Guest may come in again.');
assert.ok(server.join(6, 'Guest', link('mark-2')));
server.join(7, 'Owner', link(undefined, '8.8.8.8'));
server.kicked.length = 0;
server.tell('link', 7, 'direct');
await new Promise(resolve => setTimeout(resolve, 400));
assert.ok(server.kicked.includes(7), 'an older lobby gives no marks: a direct link shows the address');

// guessing
const guesser = new ServerConsole(server.join(8, 'Guesser', link('mark-8', '9.9.9.9')));
for (let tries = 0; tries < 5; tries++) assert.match(await guesser.login('wrong-password'), /not right/);
assert.match(await guesser.login(PASSWORD), /Too many tries/);
server.kick(8);
assert.match(await new ServerConsole(server.join(9, 'Guesser', link('mark-8', '9.9.9.9'))).login(PASSWORD), /Too many tries/);

await open();
assert.match(await new ServerConsole(server.join(1, 'Owner', link('mark-1'))).login(PASSWORD), /no admin password/);
console.log('server admins: ok');
process.exit(0);
