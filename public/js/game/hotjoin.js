// Hot join: the host keeps the game listed while the battle runs. A player who joins sees the battle's slots in the
// staging screen, takes an open one and loads straight into the running battle on that slot's side. A player who
// leaves frees the slot again. How a taken slot enters the battle depends on the mode (the binding): Battlefront
// battles add the player to the running battle, lockstep battles put everyone back on the host's battle with the
// slot's player now played by the one who took it.

import { helloRefusal } from './mathcheck.js';
import { dataFingerprint } from './datafingerprint.js';
import { cleanName } from '../net.js';
import { ownLine, ownText } from '../ownlabels.js';

const LISTING_EVERY = 30000,
  WATCH_EVERY = 1000,
  REFUSE_DELAY = 300;

// The seats of a battle: every slot the host left open or gave a player, tied to a player of the battle on that team.
// A human slot plays its own player; an open slot plays alongside the first player of its team (a computer player when
// the team had nobody else). Each seat keeps its staging slot look so a joining player sees the slots as set up.
export function seatsFor(slots, players, usedTeams) {
  const seats = [];
  for (const slot of slots) {
    if (slot.kind !== 'human' && slot.kind !== 'open') continue;
    const team = usedTeams.indexOf(slot.team);
    if (team < 0) continue;
    const own = slot.kind === 'human' ? players.findIndex(p => p.human && p.peer === slot.peer) : -1;
    const player = own >= 0 ? own : players.findIndex(p => p.team === team);
    if (player < 0) continue;
    seats.push({
      player,
      peer: slot.kind === 'human' ? slot.peer : null,
      name: slot.kind === 'human' ? slot.name : '',
      was: '',
      team: slot.team,
      color: slot.color,
      faction: slot.faction
    });
  }
  return seats;
}

// Battlefront (ShooterNet or SpaceNet on the host): the player joins as one more player of the slot's side.
export function battlefrontBinding(net) {
  return {
    take(seat, peer, name) {
      const player = net.game.setup.players[seat.player];
      if (!player) return false;
      player.peers = [...(player.peers || []), peer];
      net.names?.set(peer, name);
      net.session.send(peer, { k: 'hot', setup: net.setupFor() });
      return true;
    }
  };
}

export class HotJoin {
  // hot: what the staging screen handed over; the manager lives on it so it outlives a relaunched battle
  static for(game, session, hot, binding) {
    const manager = (hot.manager ||= new HotJoin(game, session, hot));
    manager.attach(game, binding);
    return manager;
  }

  constructor(game, session, hot) {
    this.game = game;
    this.session = session;
    this.seats = hot.seats || [];
    this.version = hot.version;
    this.data = hot.data;
    this.meta = hot.meta || null;
    this.stagingState = { ...(hot.st || {}), hot: true };
    this.browsing = new Set();
    this.names = new Map();
    this.open = true;
    this.offs = [this.session.on('message', (from, m) => this.message(from, m)), this.session.on('leave', peer => this.left(peer))];
    this.session.lock(false);
    this.list();
    this.listTimer = setInterval(() => this.list(), LISTING_EVERY);
    this.watch = setInterval(() => this.check(), WATCH_EVERY);
  }

  attach(game, binding) {
    this.game = game;
    this.binding = binding;
    this.session.relaunching = false;
    if (!this.open) this.reopen();
  }

  // The next battle of the same players: the slots are on offer again.
  reopen() {
    this.open = true;
    this.session.lock(false);
    this.list();
    this.listTimer = setInterval(() => this.list(), LISTING_EVERY);
  }

  taken() {
    return this.seats.filter(s => s.peer !== null).length;
  }

  list() {
    if (!this.open || !this.meta) return;
    this.session.setListing({ ...this.meta, players: this.taken(), slots: this.seats.length, started: true, hotjoin: true });
  }

  players() {
    return this.game.setup.players || [];
  }

  refuse(peer, why) {
    this.browsing.delete(peer);
    this.session.send(peer, { k: 'refuse', why });
    setTimeout(() => this.session.kick(peer), REFUSE_DELAY);
  }

  message(from, m) {
    if (!m || this.seats.some(s => s.peer === from)) return;
    if (m.k === 'hello') this.hello(from, m);
    else if (m.k === 'take' && this.browsing.has(from)) {
      const seat = this.seats[m.slot];
      if (!this.open) return this.refuse(from, 'The battle is over.');
      if (!seat || seat.peer !== null) return this.showSlots(from);
      this.take(seat, from);
    }
  }

  hello(from, m) {
    if (this.browsing.has(from)) return this.showSlots(from);
    if (!this.open) return this.refuse(from, 'The battle is over.');
    const refusal = helloRefusal(m, this.data, this.version) || this.session.barred?.(from);
    if (refusal) return this.refuse(from, refusal);
    if (!this.session.passwordAccepted(from, m)) return;
    if (!this.seats.some(s => s.peer === null)) return this.refuse(from, 'The game is full.');
    this.browsing.add(from);
    this.names.set(from, cleanName(m.name));
    this.session.admit(from);
    this.showSlots(from);
    this.session.send(from, { k: 'chat', name: '', text: 'The game is running: take an open slot to join it.' });
  }

  slotRows() {
    return this.seats.map(s => ({
      kind: s.peer === null ? 'open' : 'human',
      peer: s.peer,
      name: s.name,
      was: s.peer === null ? s.was : '',
      team: s.team,
      color: s.color,
      faction: s.faction,
      auto: false,
      ready: true
    }));
  }

  showSlots(peer) {
    this.session.send(peer, { k: 'state', st: this.stagingState, slots: this.slotRows() });
  }

  showAll() {
    for (const peer of this.browsing) this.showSlots(peer);
  }

  take(seat, peer) {
    const name = this.names.get(peer) || 'Player';
    if (!this.binding.take(seat, peer, name)) return this.showSlots(peer);
    this.browsing.delete(peer);
    seat.peer = peer;
    seat.name = name;
    this.announce(`${name} joined the battle`);
    this.list();
    this.showAll();
  }

  left(peer) {
    this.browsing.delete(peer);
    this.names.delete(peer);
    const seat = this.seats.find(s => s.peer === peer);
    if (!seat) return;
    if (this.binding.left) this.binding.left(seat, peer);
    else {
      const player = this.players()[seat.player];
      if (player?.peers) player.peers = player.peers.filter(p => p !== peer);
    }
    this.announce(`${seat.name || 'A player'} left the battle`);
    Object.assign(seat, { peer: null, was: seat.name, name: '' });
    this.list();
    this.showAll();
  }

  announce(text) {
    const g = this.game;
    if (g.shooter || g.spaceShooter) (g.shooter || g.spaceShooter).announce?.(text);
    else g.message?.(text);
  }

  check() {
    const g = this.game;
    if (this.session.relaunching) return;
    // a galaxy window is also put away when a campaign moves on; the host leaving a galaxy leaves the page
    if (g.modeSuspended && !g.galactic) return this.dispose();
    if (g.over && this.open) this.close();
  }

  // the battle is over: take the listing down and turn new players away
  close() {
    this.open = false;
    clearInterval(this.listTimer);
    if (this.meta) this.session.setListing(null);
    this.session.lock(true);
    for (const peer of [...this.browsing]) this.refuse(peer, 'The battle is over.');
  }

  // the battle is done with, and its players go on together (back to the game setup)
  retire() {
    if (this.open) this.close();
    clearInterval(this.watch);
    for (const off of this.offs) off();
  }

  // the host left the battle: everyone else's game ends with it
  dispose() {
    this.retire();
    this.session.close();
  }
}

// What a player reads when the game ends under them: why they were sent away, or that the host is gone.
export const closedText = (session, why) =>
  ownLine(session.raw?.sentAway || session.sentAway) ||
  (why === 'host left' ? ownText('The host has left the game.') : ownText('The connection to the game was lost.'));

// A player in a hot-join game leaves the game (and frees their seat) when they leave the battle; a battle put back on
// the host's (session.relaunching) hands the watch to the battle that replaces it.
// A drop-in room opened by link (?mphost=) has no staging screen: a player gets in by saying hello with the same game
// data, and until then is heard for nothing else and never offered the host's address. seat(peer) gives a player who
// got in their place in the battle (drop-in rooms play on the host's side).
export function connectDropIn(S, room, name, seat) {
  S.on('message', (from, m) => {
    if (m?.k !== 'hello' || S.admitted.has(from)) return;
    const refusal = helloRefusal(m, dataFingerprint());
    if (!refusal) {
      S.admit(from);
      seat(from);
    } else {
      S.send(from, { k: 'refuse', why: refusal });
      setTimeout(() => S.kick(from), 300);
    }
  });
  return S.connect(room, { host: true, name, gated: true });
}

export function leaveWithBattle(game, session) {
  session.relaunching = false;
  const watch = setInterval(() => {
    if (!game.modeSuspended) return;
    clearInterval(watch);
    if (!session.relaunching) session.close();
  }, WATCH_EVERY);
}
