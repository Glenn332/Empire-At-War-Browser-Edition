// The admins of a server: players who gave its admin password in the console of their page (public/js/admincommand.js).
// The password itself is never sent, not even to the lobby: the page proves it knows it, as for a locked room.
import { addressOf } from './directlinks.mjs';

const { protectRoom } = await import('../public/js/roompassword.js'),
  { cleanName, rateGate } = await import('../public/js/net.js');

const LOGIN_BURST = 5,
  LOGINS_PER_SECOND = 1 / 30,
  LONGEST_LINE = 300,
  LEAVE_DELAY = 300,
  BANNED = 'You are banned from this server.';

const HELP = [
  'players                  who is connected, with their numbers',
  'pause, resume            holds the game and lets it go on',
  'speed <number>           how fast the game runs, such as speed 2',
  'kick <number or name>    sends a player away; they may come back',
  'ban <number or name>     sends a player away for good',
  'bans                     who is banned, with their numbers',
  'unban <number>           lets a banned player in again',
  'say <text>               tells everyone something',
  'end                      ends the battle: everyone goes back to the room, with the next map',
  'save                     saves the conquest',
  'shutdown                 saves the conquest and stops the server',
  'logout                   gives up being an admin'
].join('\n');

export async function openAdminDesk({ net, room, clock, bans, config, code, log }) {
  const access = config.adminPassword ? await protectRoom(`${code}/admin`, config.adminPassword) : null;
  return new AdminDesk({ net, room, clock, bans, config, access, log });
}

export class AdminDesk {
  constructor({ net, room, clock, bans, config, access, log }) {
    Object.assign(this, { net, room, clock, bans, access, log });
    this.addresses = [config.adminAddress].flat().filter(Boolean);
    this.admins = new Set();
    this.names = new Map();
    this.loginGate = rateGate(LOGIN_BURST, LOGINS_PER_SECOND);
    net.barred = peer => (bans.has(this.identity(peer)) ? BANNED : null);
    net.on('message', (peer, message) => this.message(peer, message));
    net.on('leave', peer => this.left(peer));
    // (only a direct link shows an address, and that opens after the player was let in)
    net.on('link', peer => bans.has(this.identity(peer)) && this.sendAway(peer, BANNED));
  }

  identity(peer) {
    const link = this.net.links.get(peer);
    return { name: this.nameOf(peer), mark: link?.mark, address: addressOf(link) };
  }

  nameOf(peer) {
    return this.names.get(peer) ?? `Player ${peer}`;
  }

  left(peer) {
    this.names.delete(peer);
    this.access?.forget(peer);
    if (this.admins.delete(peer) && !this.admins.size) this.clock.release();
  }

  message(peer, message) {
    if (message?.k === 'hello' && !this.names.has(peer)) this.names.set(peer, cleanName(message.name));
    if (message?.k !== 'admin' || !this.net.admitted.has(peer)) return;
    this.answer(peer, message)
      .catch(error => ({ text: error.message }))
      .then(answer => this.net.send(peer, { k: 'admin', r: message.r, ...answer }));
  }

  async answer(peer, message) {
    if (typeof message.line !== 'string') return this.login(peer, message);
    if (!this.admins.has(peer)) return { text: 'Log in first: admin login <password>' };
    const [name, ...words] = message.line.slice(0, LONGEST_LINE).trim().split(/\s+/),
      command = name.toLowerCase();
    if (!Object.hasOwn(COMMANDS, command)) return { text: `There is no command "${name}".\n${HELP}` };
    if (command !== 'players' && command !== 'bans' && command !== 'help') this.log(`Admin ${this.nameOf(peer)}: ${message.line}`);
    const text = await COMMANDS[command](this, words.join(' '), peer);
    return { text, admin: this.admins.has(peer) };
  }

  login(peer, message) {
    const refusal = this.loginRefusal(peer, message);
    if (refusal) return { text: refusal };
    const { accepted, challenge } = this.access.check(peer, message);
    if (challenge) return { challenge };
    if (!accepted) {
      this.log(`${this.nameOf(peer)} gave a wrong admin password`);
      return { text: 'The admin password is not right.' };
    }
    this.admins.add(peer);
    this.log(`${this.nameOf(peer)} is an admin now`);
    return { admin: true, text: `You are an admin of this server.\n${HELP}` };
  }

  loginRefusal(peer, message) {
    if (!this.access) return 'This server has no admin password.';
    const { mark, address } = this.identity(peer);
    if (this.addresses.length && !address) return 'Admins need a direct connection to this server, and yours goes through the lobby.';
    if (this.addresses.length && !this.addresses.includes(address)) return 'Admins of this server have another address than yours.';
    // (a new connection from the same place gets no new tries)
    if (message.proof === undefined && !this.loginGate(mark ?? address ?? 'unknown')) return 'Too many tries. Wait a minute.';
    return null;
  }

  // The player a command names, by number or name.
  find(wanted) {
    const peers = [...this.net.admitted],
      named = peers.filter(peer => this.nameOf(peer).toLowerCase() === wanted.toLowerCase());
    if (peers.includes(+wanted)) return +wanted;
    if (named.length === 1) return named[0];
    throw new Error(named.length ? `Several players are called ${wanted}: use their number.` : `There is no player "${wanted}".`);
  }

  findOther(wanted, admin) {
    const peer = this.find(wanted);
    if (peer === admin) throw new Error('That is you.');
    return peer;
  }

  sendAway(peer, why) {
    this.net.send(peer, { k: 'refuse', why });
    setTimeout(() => this.net.kick(peer, why), LEAVE_DELAY);
  }

  ban(peer, admin) {
    const player = this.identity(peer),
      own = this.identity(admin);
    if ((player.mark && player.mark === own.mark) || (player.address && player.address === own.address))
      throw new Error(`${player.name} has the same address as you: a ban would keep you out too.`);
    const known = this.bans.add(player);
    this.sendAway(peer, BANNED);
    for (const other of this.net.admitted) if (other !== peer && this.bans.has(this.identity(other))) this.sendAway(other, BANNED);
    this.room.notice(`${player.name} was banned.`);
    return known
      ? `${player.name} is banned.`
      : `${player.name} was sent away, but can come back: they are connected through a lobby that does not tell players apart.`;
  }
}

const COMMANDS = {
  help: () => HELP,

  players: desk =>
    [...desk.net.admitted]
      .map(peer => {
        const { name, address } = desk.identity(peer);
        return `${String(peer).padStart(3)}  ${name}${desk.admins.has(peer) ? ' (admin)' : ''}  ${address ?? 'through the lobby'}`;
      })
      .join('\n'),

  pause(desk) {
    if (!desk.clock.pause(true)) return 'The game is paused already.';
    desk.room.notice('An admin paused the game.');
    return 'Paused.';
  },

  resume(desk) {
    if (!desk.clock.pause(false)) return 'The game is not paused.';
    desk.room.notice('The game goes on.');
    return 'Going on.';
  },

  speed(desk, wanted) {
    const speed = +desk.clock.speed(wanted ? +wanted : NaN).toFixed(2);
    desk.room.notice(`An admin set the speed to ${speed}.`);
    return `Speed ${speed}.`;
  },

  kick(desk, wanted, admin) {
    const peer = desk.findOther(wanted, admin),
      name = desk.nameOf(peer);
    desk.sendAway(peer, 'An admin sent you away from this server.');
    desk.room.notice(`${name} was sent away.`);
    return `${name} was sent away.`;
  },

  ban: (desk, wanted, admin) => desk.ban(desk.findOther(wanted, admin), admin),

  bans: ({ bans }) =>
    bans.entries.map(({ name, since }, index) => `${String(index + 1).padStart(3)}  ${name}  since ${since}`).join('\n') ||
    'Nobody is banned.',

  unban(desk, number) {
    const removed = desk.bans.remove(+number);
    return removed ? `${removed.name} may come in again.` : 'Give the number of a ban, as the command bans lists them.';
  },

  say(desk, text) {
    if (!text) return 'say takes a text.';
    desk.room.notice(text);
    return 'Said.';
  },

  end(desk) {
    desk.room.endBattle();
    return 'Everyone goes back to the room.';
  },

  async save({ room }) {
    return (await room.saveCampaign()) ? 'Saved.' : 'Only a conquest can be saved, and only while no battle is fought.';
  },

  shutdown({ room }) {
    room.notice('An admin is shutting the server down.');
    // (after the answer is on its way)
    setTimeout(() => room.shutDown('An admin shut the server down'), LEAVE_DELAY);
    return 'The server saves what there is to save and stops.';
  },

  logout(desk, _, admin) {
    desk.admins.delete(admin);
    if (!desk.admins.size) desk.clock.release();
    return 'You are no admin any more.';
  }
};
