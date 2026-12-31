// What follows a battle with a scoreboard of a mode's own (scorescreen.js): three maps the mode can be fought on, the
// votes for them and the start of the next battle with everyone who is still there. In multiplayer the host picks the
// maps, counts the votes and starts; the other pages vote and follow.
import { loadMapPreview, mapHeader, mapTitle, skirmishMaps } from '../ted.js';
import { decideGround } from './battlegrounds.js';
import { asksForGround, offeredGrounds } from './groundfiles.js';
import { isDynamic } from './dynamicmap.js';
import { loadMapSizes, mapFits } from './mapsizes.js';
import { stageStart, startTogether, toMainMenu } from './transit.js';

const CARDS = 3;
const TELL_EVERY = 2; // seconds between messages to the other pages when nothing changed

const shuffled = list => {
  const out = [...list];
  for (let at = out.length - 1; at > 0; at--) {
    const other = Math.floor(Math.random() * (at + 1));
    [out[at], out[other]] = [out[other], out[at]];
  }
  return out;
};

// Maps with room for the mode and for the players, other than the one just played while there are any. Sizes are read
// one by one, as a mod may have hundreds of maps.
async function pickMaps(played, mode, players) {
  const { space } = await skirmishMaps(),
    same = name => name.toUpperCase() === String(played).toUpperCase(),
    fits = async name => {
      await loadMapSizes([name]);
      return mapFits(name, mode);
    },
    picked = [];
  for (const name of shuffled(space.filter(name => !same(name) && !(mapHeader(name)?.players < players)))) {
    if (picked.length === CARDS) break;
    if (await fits(name)) picked.push(name);
  }
  if (picked.length < CARDS) picked.push(played);
  return picked;
}

// Cards for a battle over the ground get a land map of the mode each, another than the one just played while there is one.
export function withGrounds(cards, grounds, isOverGround, played) {
  if (!grounds.length) return cards;
  const others = grounds.filter(map => map.toUpperCase() !== String(played).toUpperCase()),
    order = shuffled(others.length ? others : grounds);
  let count = 0;
  return cards.map(card => (isOverGround(card) ? { ...card, map: order[count++ % order.length] } : card));
}

// The value of the setting each card has a different one of, another than now first (Vary in <Score_Screen>).
export function variedValues(setting, now, count) {
  if (!setting || setting.toggle) return [];
  const from = Math.max(1, Math.ceil(setting.minimum)),
    all = Array.from({ length: Math.min(32, Math.max(0, Math.floor(setting.maximum) - from + 1)) }, (_, index) => from + index),
    order = [...shuffled(all.filter(value => value !== now)), ...all.filter(value => value === now)];
  return order.length ? Array.from({ length: count }, (_, index) => order[index % order.length]) : [];
}

// The setup of the next battle. swap: the players of two sides change places, and the sides keep their factions
export function nextSetup(setup, card, { swap = false, vary = null, modeId = '', present = null } = {}) {
  const { net, shooterNet, orbitalNet, restore, seed, benchmark, ground, ...rest } = setup,
    next = JSON.parse(JSON.stringify({ ...rest, benchmark: 0, mapFile: card.map }));
  if (next.dynamicMap && next.dynamicMap.file !== next.mapFile) delete next.dynamicMap;
  for (const player of next.players || []) {
    if (present && player.peers) player.peers = player.peers.filter(peer => present.has(peer));
    if (swap && (player.team === 0 || player.team === 1)) player.team = 1 - player.team;
  }
  const entry = vary && card.setting !== undefined && (next.modes || []).find(mode => mode.id === modeId);
  if (entry) entry.settings = { ...entry.settings, [vary]: card.setting };
  return next;
}

export class NextBattle {
  // changed() is called when there is something new to show
  constructor(shooter, mode, changed) {
    this.shooter = shooter;
    this.mode = mode;
    this.changed = changed;
    this.cards = [];
    this.pictures = new Map();
    // the votes of all pages by their number, on the host, and the counts everyone sees
    this.votes = new Map();
    this.counts = [];
    this.mine = -1;
    this.swap = this.isShared;
    this.left = mode.scoreScreen.countdown;
    this.timer = 0;
    this.started = false;
    this.hostGone = false;
  }

  get game() {
    return this.shooter.game;
  }

  get net() {
    return this.shooter.net?.party || null;
  }

  get isShared() {
    return !!this.net;
  }

  get isHost() {
    return this.net?.role !== 'client';
  }

  // A battle of a campaign goes back to it.
  get canChoose() {
    const { setup } = this.game;
    return !setup.campaign && !setup.net && window.parent === window;
  }

  async open() {
    if (!this.canChoose) return;
    if (this.net && !this.isHost) this.offClosed = this.net.session.on('closed', () => this.lostHost());
    if (this.net?.session.closing) this.lostHost();
    if (!this.isHost) return;
    this.timer = setInterval(() => this.second(), 1000);
    const { setup } = this.game,
      maps = await pickMaps(setup.mapFile, this.mode, setup.teamFactions?.length || 2).catch(() => [setup.mapFile]),
      grounds = (await offeredGrounds(this.mode)).map(ground => ground.map),
      { vary, settings: offered } = this.mode.scoreScreen,
      settings = setup.modes?.find(entry => entry.id === this.mode.id)?.settings,
      values = variedValues(offered.find(setting => setting.name === vary), settings?.[vary], maps.length);
    if (this.started || this.disposed) return;
    const cards = maps.map((map, index) => ({ map, ...(values.length ? { setting: values[index] } : {}) }));
    this.take(withGrounds(cards, grounds, card => asksForGround(this.mode, card.setting === undefined ? settings : { ...settings, [vary]: card.setting }), setup.mapFile));
    this.tell();
  }

  take(cards) {
    this.cards = cards;
    this.counts = cards.map((_, index) => this.counts[index] || 0);
    for (const { map } of cards) {
      if (this.pictures.has(map)) continue;
      this.pictures.set(map, null);
      loadMapPreview(map).then(picture => {
        this.pictures.set(map, picture);
        this.changed();
      }).catch(() => {});
    }
    this.changed();
  }

  titleOf(map) {
    return isDynamic(map) || mapHeader(map) ? mapTitle(map) : map;
  }

  second() {
    if (this.started) return;
    this.left = Math.max(0, this.left - 1);
    if (this.left <= 0) return this.launch();
    if (this.left % TELL_EVERY === 0) this.tell();
    this.changed();
  }

  tell() {
    if (!this.net || !this.isHost) return;
    this.net.session.broadcast({ k: 'ss-next', c: this.cards, n: this.counts, s: this.swap, l: this.left });
  }

  // ---- what a player does ----

  vote(index) {
    if (!this.cards[index] || this.started) return;
    this.mine = index;
    if (this.isHost) this.countVote(0, index);
    else this.net.session.send(0, { k: 'ss-vote', i: index });
    this.changed();
  }

  countVote(peer, index) {
    if (!this.isHost || !this.cards[index] || this.votes.get(peer) === index) return;
    this.votes.set(peer, index);
    this.recount();
  }

  recount() {
    this.counts = this.cards.map((_, card) => [...this.votes.values()].filter(vote => vote === card).length);
    this.tell();
    this.changed();
  }

  forget(peer) {
    if (this.votes.delete(peer)) this.recount();
  }

  swapSides() {
    if (!this.net || !this.isHost) return;
    this.swap = !this.swap;
    this.tell();
    this.changed();
  }

  // The card with the most votes, and the first of those with as many.
  get winner() {
    return this.cards[this.counts.indexOf(Math.max(0, ...this.counts))] || { map: this.game.setup.mapFile };
  }

  launch() {
    if (this.canChoose && this.isHost) this.start(this.winner);
  }

  playAgain() {
    if (this.canChoose && !this.net) this.start({ map: this.game.setup.mapFile });
  }

  start(card) {
    if (this.started) return;
    this.started = true;
    clearInterval(this.timer);
    const { net, mode } = this,
      options = { swap: !!net && this.swap, vary: mode.scoreScreen.vary, modeId: mode.id, present: net ? net.peers : null };
    if (!mode.ground) return this.go(card, options);
    decideGround(nextSetup(this.game.setup, card, options)).then(decided => this.go(card, options, decided));
  }

  // decided: what a battle over a ground adds to the setup, the same for every page
  go(card, options, decided = null) {
    const { net } = this,
      next = setup => ({ ...nextSetup(setup, card, options), ...decided });
    if (!net) return stageStart(next(this.game.setup));
    const { cfg, session } = net;
    session.broadcast({ k: 'ss-go', setup: next(net.setupFor()) });
    this.seatsOf(cfg.hot, options.swap, card);
    startTogether(session, { ...next(this.game.setup), spaceShooter: true }, { ...cfg, session, names: [...net.names] });
  }

  // The slots a game that can be joined keeps on offer, after its players changed sides.
  seatsOf(hot, swap, card) {
    const seats = hot?.manager?.seats || hot?.seats;
    if (!seats) return;
    if (hot.manager?.meta) hot.manager.meta.map = card.map;
    if (!swap) return;
    const { players, teamFactions } = this.game.setup,
      teams = new Map();
    for (const seat of seats) teams.set(players[seat.player]?.team, seat.team);
    for (const seat of seats) {
      const side = players[seat.player]?.team;
      if (side !== 0 && side !== 1) continue;
      seat.team = teams.get(1 - side) ?? seat.team;
      seat.faction = teamFactions?.[1 - side] ?? seat.faction;
    }
  }

  leave() {
    const session = this.net?.session;
    this.started = true;
    session?.close?.();
    toMainMenu();
  }

  // ---- on the other pages ----

  receive(message) {
    if (message.k === 'ss-go') this.follow(message.setup);
    else if (message.k === 'ss-next') {
      const cards = (Array.isArray(message.c) ? message.c : []).filter(card => typeof card?.map === 'string').slice(0, CARDS);
      this.counts = (Array.isArray(message.n) ? message.n : []).slice(0, CARDS).map(votes => Math.max(0, votes | 0));
      this.swap = message.s === true;
      if (Number.isFinite(message.l)) this.left = Math.max(0, message.l);
      if (JSON.stringify(cards) !== JSON.stringify(this.cards)) this.take(cards);
      else this.changed();
    } else return false;
    return true;
  }

  follow(setup) {
    if (this.started || !setup || typeof setup !== 'object') return;
    this.started = true;
    const { cfg, session } = this.net;
    startTogether(session, { ...setup, direct: true }, { ...cfg, session, role: 'client' });
  }

  lostHost() {
    this.hostGone = true;
    this.changed();
  }

  dispose() {
    this.disposed = true;
    clearInterval(this.timer);
    this.offClosed?.();
  }
}
