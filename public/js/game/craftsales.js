// Buying craft (craftoffers.js) for the players who joined a battle in space. The host counts what each of them earns
// and spends, brings the craft in and hands it over; their pages show the offers, the points and what is in the battle,
// and ask for a craft. A page never says how many points it has. A battle without offers sends nothing.
import { CraftBuyer, refusalOf, rowOf } from './craftoffers.js';

const LOOK_EVERY = 6; // battle steps between looks at what changed
const TELL_EVERY = 30; // and between messages when nothing did, for the place craft arrive at

const pilotPeer = unit => (unit?.pilot?.isRemote ? unit.pilot.peer : undefined);

// On the host.
export class CraftSales {
  constructor(net) {
    this.net = net;
    this.accounts = new Map();
    this.hits = new WeakMap();
    this.version = 0;
    this.steps = 0;
  }

  get shooter() {
    return this.net.game.spaceShooter;
  }

  // Whether the battle sells craft at all.
  get open() {
    return !!this.shooter?.offers.byTeam.size;
  }

  // Whether a player has to buy the craft they fly.
  sellsTo(peer) {
    return !!this.shooter?.offers.of(this.net.playerOf(peer).team);
  }

  account(peer) {
    let account = this.accounts.get(peer);
    if (!account) {
      const { net } = this;
      account = { earned: 0, kills: 0, assists: 0, asked: 0, told: '' };
      account.buyer = new CraftBuyer(this.shooter, {
        player: () => net.playerOf(peer),
        points: () => account.earned,
        hold: squad => net.take(peer, squad),
        canSit: () => true,
        sit: squad => net.session.send(peer, { k: 'ss-ride', id: squad.id })
      });
      this.accounts.set(peer, account);
    }
    return account;
  }

  join(peer) {
    if (!this.open || !this.net.seatOf(peer)) return;
    this.tellOffers(peer);
    this.tellAccount(peer, true);
  }

  leave(peer) {
    this.accounts.delete(peer);
  }

  tellOffers(peer) {
    const offers = this.shooter.offers.of(this.net.playerOf(peer).team);
    if (offers) this.net.session.send(peer, { k: 'ss-offers', r: offers.map(rowOf) });
  }

  // What a player has and what their side cannot buy now: [group, the time it is ready, or -1 while it is in the battle].
  tellAccount(peer, always) {
    const { earned, kills, assists, asked, buyer, told } = this.account(peer),
      { stock } = buyer;
    if (!stock) return;
    stock.settle(this.net.world.time);
    const closed = new Map([...stock.readyAt].filter(([, ready]) => ready > this.net.world.time));
    for (const { offer } of stock.limited) if (stock.full(offer)) closed.set(offer.group, -1);
    const message = {
        k: 'ss-shop',
        e: earned,
        s: buyer.spent,
        n: asked,
        w: buyer.arriving ? 1 : 0,
        r: buyer.arriving?.id,
        c: [...closed],
        d: [kills, assists]
      },
      now = JSON.stringify(message);
    if (!always && now === told) return;
    this.accounts.get(peer).told = now;
    const place = this.shooter.director.arrivals.get(this.net.playerOf(peer).team);
    if (place) message.at = [Math.round(place.x), Math.round(place.y)];
    this.net.session.send(peer, message);
  }

  step(peers) {
    if (!this.open) return;
    for (const { buyer } of this.accounts.values()) buyer.step();
    if (++this.steps % LOOK_EVERY) return;
    const { version } = this.shooter.offers,
      seated = [...peers].filter(peer => this.net.seatOf(peer));
    if (version !== this.version) {
      this.version = version;
      for (const peer of seated) this.tellOffers(peer);
    }
    for (const peer of seated) this.tellAccount(peer, this.steps % TELL_EVERY === 0);
  }

  // A player asks for a craft by its type; number tells their page which question was answered.
  ask(peer, { id, n }) {
    const offer = this.shooter?.offers.of(this.net.playerOf(peer).team)?.find(row => row.type.name === id);
    if (!offer) return;
    const account = this.account(peer);
    account.asked = Number.isInteger(n) ? n : 0;
    if (!(performance.now() < this.net.mapReadyAt.get(peer))) account.buyer.buy(offer);
    this.tellAccount(peer, true);
  }

  // During a scene the craft of the players cannot be hurt.
  shelter(seconds) {
    if (!this.open) return;
    for (const [peer, { me, ent }] of this.net.remote) if (me && !me.dead) this.account(peer).buyer.protect(ent, this.net.world.time + seconds + 1);
  }

  letGo(peer) {
    this.accounts.get(peer)?.buyer.letGo();
  }

  fired(peer) {
    this.accounts.get(peer)?.buyer.fired();
  }

  // what: 'kills' or 'assists', where the points are for one
  award(peer, points, what) {
    if (!this.open) return;
    const account = this.account(peer);
    account.earned += points;
    if (what) account[what]++;
  }

  hit(peer, victim) {
    if (!this.open) return;
    if (!this.hits.has(victim)) this.hits.set(victim, new Map());
    this.hits.get(victim).set(peer, this.net.world.time);
  }

  // Points for a loss, by the rules of the host's own score: all for whoever hit it last, those of an assist for a recent hit.
  lost(victim) {
    if (!this.open || victim.player.id < 0) return;
    const { shooter, net } = this,
      killer = pilotPeer(shooter.lastBy.get(victim)),
      helpers = this.hits.get(victim) || new Map(),
      points = shooter.controlRules.pointsFor(victim);
    for (const peer of new Set([killer, ...helpers.keys()])) {
      if (peer === undefined || !net.peers.has(peer) || net.playerOf(peer).team === victim.player.team) continue;
      if (peer === killer) this.award(peer, points, 'kills');
      else if (net.world.time - helpers.get(peer) < shooter.control.Assist_Time)
        this.award(peer, shooter.controlRules.assistPoints(points), 'assists');
    }
  }
}

// On the page of a player who joined: stands in for the page's own buyer.
export class CraftDesk {
  constructor(net, shooter) {
    this.net = net;
    this.shooter = shooter;
    this.spent = 0;
    this.closed = new Map();
    this.place = null;
    // the last question asked, the last one the host answered, and whether it says a craft is on its way
    this.asked = 0;
    this.answered = 0;
    this.coming = false;
    // the number of the craft on its way
    this.next = null;
    // the craft that waits for its pilot
    this.ride = null;
    // until when the craft takes no damage, for the pilot's HUD; the host decides about the damage itself
    this.safe = null;
  }

  get points() {
    return Math.max(0, this.shooter.score.points - this.spent);
  }

  get isComing() {
    return this.coming || this.ride !== null || this.asked !== this.answered;
  }

  check(offer) {
    if (this.isComing) return { why: 'Coming' };
    if (offer.price > this.points) return { why: 'Points' };
    const ready = this.closed.get(offer.group) ?? 0;
    if (ready < 0) return { why: 'Taken' };
    const left = ready - this.shooter.world.time;
    return left > 0 ? { why: 'Waiting', left } : {};
  }

  refusal(offer) {
    return refusalOf(this.check(offer), offer);
  }

  buy(offer) {
    if (this.refusal(offer)) return false;
    this.net.session.send(0, { k: 'ss-buy', id: offer.type.name, n: ++this.asked });
    return true;
  }

  receive(message) {
    if (message.k === 'ss-offers' && Array.isArray(message.r)) this.shooter.offers.set(this.shooter.game.human.team, message.r.filter(row => row && typeof row === 'object'));
    else if (message.k === 'ss-shop') this.takeAccount(message);
    else if (message.k === 'ss-ride') this.ride = message.id;
    else return false;
    return true;
  }

  takeAccount({ e, s, n, w, c, at, r, d }) {
    const { score } = this.shooter;
    score.points = Math.max(0, +e || 0);
    // (the page counts its own losses itself)
    [score.kills, score.assists] = [0, 1].map(i => Math.max(0, Math.floor(+d?.[i]) || 0));
    this.spent = Math.max(0, +s || 0);
    this.answered = n;
    this.coming = !!w;
    this.next = Number.isInteger(r) ? r : null;
    this.closed = new Map(Array.isArray(c) ? c.filter(Array.isArray).map(([group, ready]) => [String(group), +ready || 0]) : []);
    if (Array.isArray(at) && at.every(Number.isFinite)) this.place = { x: at[0], y: at[1] };
  }

  // The craft that is on its way, once this page shows it.
  get arriving() {
    return this.coming || this.ride !== null ? this.net.mirror.byW.get(this.ride ?? this.next) || null : null;
  }

  // (the host protects the craft itself)
  protect(squad, until) {
    this.safe = { until };
  }

  // Sits down in the craft once this page shows it out of hyperspace.
  step() {
    if (this.ride === null || this.shooter.state !== 'deploy') return;
    const squad = this.net.mirror.byW.get(this.ride),
      lead = squad?.isSquad ? squad.fighters[0] : squad;
    if (!lead || lead.hyper) return;
    this.ride = null;
    if (squad.dead || lead.dead) return;
    this.safe = { until: this.shooter.world.time + this.shooter.control.Arrival_Protection };
    this.shooter.take(squad);
  }

  // (the host gives the craft on its way to nobody)
  letGo() {
    this.ride = null;
  }

  // The craft was lost before this page could show it.
  lost() {
    this.ride = null;
  }

  fired() {
    this.safe = null;
  }
}
