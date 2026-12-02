// Hot join for Battlefront battles (land and space): the host keeps the game listed while the battle runs. A player who
// joins sees the battle's slots in the staging screen, takes an open one and loads straight into the running battle as
// one more player on that slot's side. A player who leaves frees the slot again.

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

export class HotJoin {
  // net: the battle's ShooterNet or SpaceNet (host side); hot: what the staging screen handed over
  constructor(game, net, hot) {
    this.game = game;
    this.net = net;
    this.session = net.session;
    this.seats = hot.seats || [];
    this.version = hot.version;
    this.data = hot.data;
    this.password = hot.password || '';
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
    if (m.version !== this.version || m.data !== this.data) return this.refuse(from, "Your game version or game data differs from the host's.");
    if (this.password && m.password !== this.password) return this.session.askPassword(from, m.password !== undefined);
    if (!this.seats.some(s => s.peer === null)) return this.refuse(from, 'The game is full.');
    this.browsing.add(from);
    this.names.set(from, String(m.name || 'Player').slice(0, 24));
    this.session.admit(from);
    this.showSlots(from);
    this.session.send(from, { k: 'chat', name: '', text: 'The battle is running: take an open slot to join it.' });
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
    const player = this.players()[seat.player];
    if (!player) return;
    const name = this.names.get(peer) || 'Player';
    this.browsing.delete(peer);
    seat.peer = peer;
    seat.name = name;
    player.peers = [...(player.peers || []), peer];
    this.net.names?.set(peer, name);
    this.session.send(peer, { k: 'hot', setup: this.net.setupFor() });
    this.announce(`${name} joined the battle`);
    this.list();
    this.showAll();
  }

  left(peer) {
    this.browsing.delete(peer);
    this.names.delete(peer);
    const seat = this.seats.find(s => s.peer === peer);
    if (!seat) return;
    const player = this.players()[seat.player];
    if (player?.peers) player.peers = player.peers.filter(p => p !== peer);
    this.announce(`${seat.name || 'A player'} left the battle`);
    Object.assign(seat, { peer: null, was: seat.name, name: '' });
    this.list();
    this.showAll();
  }

  announce(text) {
    const g = this.game;
    (g.shooter || g.spaceShooter)?.announce?.(text);
  }

  check() {
    const g = this.game;
    if (g.modeSuspended) return this.dispose();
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

  // the host left the battle: everyone else's game ends with it
  dispose() {
    if (this.open) this.close();
    clearInterval(this.watch);
    for (const off of this.offs) off();
    this.session.close();
  }
}

// A player in a hot-join game leaves the game (and frees their seat) when they leave the battle.
export function leaveWithBattle(game, session) {
  const watch = setInterval(() => {
    if (!game.modeSuspended) return;
    clearInterval(watch);
    session.close();
  }, WATCH_EVERY);
}
