// The craft a mode's script offers on the deploy screen of a battle in space (Deploy.Set_Craft): the player picks one,
// pays for it with the points they earned and flies it in from hyperspace. Without an offer the deploy screen is as
// always. In a multiplayer battle the host keeps the stock of every side and the account of every player, and the other
// pages only show them and ask (craftsales.js).
import { db } from '../gamedata.js';
import { turretOf } from './autoturrets.js';
import { besidePilot } from './groundarrival.js';
import { unitTypeOf } from './hangar.js';
import { ownText } from '../ownlabels.js';

const ARRIVING_KEEP = 0.5;
const MOST_MISSILES = 99;
const MOST_BARS = 6;
const MOST_NOTES = 6;
const LONGEST_WORD = 40;
const listOf = value => (value && typeof value === 'object' ? Object.values(value) : value === undefined || value === null ? [] : [value]);
const notesOf = notes => listOf(notes).slice(0, MOST_NOTES).map(note => String(note).slice(0, LONGEST_WORD));
// { Speed = 0.6 }: how full each bar of the briefing is
const barsOf = bars =>
  Object.fromEntries(Object.entries(bars && typeof bars === 'object' ? bars : {}).filter(([, share]) => Number.isFinite(share)).slice(0, MOST_BARS).map(([name, share]) => [name.slice(0, LONGEST_WORD), Math.min(1, Math.max(0, share))]));
const seconds = value => Math.max(0, +value || 0);
const alive = squad => !!squad && !squad.dead && (!squad.isSquad || squad.fighters.some(fighter => !fighter.dead));
const leadOf = squad => (squad.isSquad ? squad.fighters[0] : squad);

function offerOf(row) {
  const type = row.Type?.__type || db.type(String(row.Type ?? ''));
  if (!type) return null;
  return {
    isOffer: true, id: 'offer:' + type.name, type, sizeClass: 'OFFER', x: 0, y: 0, healthFrac: 1, hardpoints: [],
    name: String(row.Name || db.t(type.str('Text_ID')) || type.name).slice(0, 60),
    kind: String(row.Role || '').slice(0, 40),
    text: String(row.Text || '').slice(0, 200),
    section: String(row.Section || 'Fighter').toUpperCase(),
    price: Math.max(0, Math.round(+row.Price) || 0),
    most: +row.Most > 0 ? Math.round(+row.Most) : Infinity,
    wait: seconds(row.Wait),
    // how many it carries; 0 for as many as any craft with such weapons
    missiles: Math.min(MOST_MISSILES, Math.max(0, Math.round(+row.Missiles) || 0)),
    group: String(row.Group || type.name),
    // what the deploy screen says about it besides its facts, and the bars the mode wants in place of those
    notes: notesOf(row.Notes),
    bars: barsOf(row.Bars),
    turret: turretOf(row.Turret)
  };
}

const isOf = (type, offered) => type === offered || type === unitTypeOf(offered);

// How many missiles the pilot of this type of craft gets by what was offered; 0 when no offer says.
export const missilesOffered = (offers, type) => offers?.find(({ type: offered }) => isOf(type, offered))?.missiles || 0;

// Whether this type of craft is offered in the section for heroes, whatever its own data says it is.
export const isOfferedHero = (offers, type) => !!offers?.some(({ type: offered, section }) => section === 'HERO' && isOf(type, offered));

// An offer as the row it was made from, for the page of another player.
export const rowOf = offer => ({
  Type: offer.type.name, Name: offer.name, Role: offer.kind, Text: offer.text, Section: offer.section, Price: offer.price,
  Most: offer.most < Infinity ? offer.most : 0, Wait: offer.wait, Group: offer.group, Missiles: offer.missiles,
  Notes: offer.notes, Bars: offer.bars
});

// Why a craft cannot be had now ('' when it can), as the deploy screen says it. left: seconds
export const refusalOf = ({ why, left }, offer) => ({ Coming: ownText('On the way'), Points: ownText('{price} points', { price: offer.price }), Taken: ownText('Already in the battle'), Waiting: ownText('Ready in {left} s', { left: Math.ceil(left) }), Unknown: ownText('Not offered') })[why] || '';

// What one side can buy, and the bought craft it may have only so many of, whoever bought them.
class SideStock {
  constructor(offers) {
    this.offers = offers;
    this.limited = [];
    this.readyAt = new Map();
  }

  // A limited craft that was lost leaves its place empty for so many seconds.
  settle(now) {
    this.limited = this.limited.filter(({ offer, squad }) => {
      if (alive(squad)) return true;
      this.readyAt.set(offer.group, now + offer.wait);
      return false;
    });
  }

  full(offer) {
    return this.limited.filter(entry => entry.offer.group === offer.group).length >= offer.most;
  }

  check(offer, now) {
    this.settle(now);
    if (this.full(offer)) return { why: 'Taken' };
    const ready = this.readyAt.get(offer.group) || 0;
    return ready > now ? { why: 'Waiting', left: ready - now } : {};
  }
}

// One player who buys: what they spent, the craft on its way to them, and the one that cannot be hit yet.
// who: player, points (all they earned), hold (makes a craft theirs before it arrives), canSit and sit (gives them the
// craft once it is there).
export class CraftBuyer {
  constructor(shooter, who) {
    this.shooter = shooter;
    this.who = who;
    this.spent = 0;
    this.arriving = null;
    this.safe = null;
  }

  get points() {
    return Math.max(0, this.who.points() - this.spent);
  }

  get stock() {
    return this.shooter.offers.byTeam.get(this.who.player()?.team);
  }

  get isComing() {
    return !!this.arriving;
  }

  // Why this player cannot have this one now: Coming, Points, Taken or Waiting; nothing when they can.
  check(offer) {
    if (this.isComing) return { why: 'Coming' };
    if (offer.price > this.points) return { why: 'Points' };
    return this.stock?.check(offer, this.shooter.world.time) ?? { why: 'Unknown' };
  }

  refusal(offer) {
    return refusalOf(this.check(offer), offer);
  }

  buy(offer) {
    if (this.refusal(offer)) return false;
    const { world, director } = this.shooter,
      player = this.who.player(),
      at = director.arrivalOf(player.team),
      squad = at && world.spawn(offer.type, player, at.x, at.y, at.h, { hyperspace: true });
    if (!squad) return false;
    if (at.z !== undefined) director.liftTo(squad, at.z);
    if (world.ground) besidePilot(squad);
    this.spent += offer.price;
    if (offer.most < Infinity) this.stock.limited.push({ offer, squad });
    // (the player's before it arrives, so nobody splits it up or sends it off)
    squad.noAI = true;
    this.who.hold(squad);
    this.arriving = squad;
    return true;
  }

  // Puts the player in the seat when the craft is out of hyperspace, and ends its protection.
  step() {
    const { arriving, safe, shooter } = this,
      now = shooter.world.time;
    if (safe && (now >= safe.until || !alive(safe.squad))) {
      for (const fighter of safe.squad.fighters || [safe.squad]) fighter.invulnerable = false;
      this.safe = null;
    }
    if (!arriving) return;
    if (!alive(arriving)) this.arriving = null;
    else if (!leadOf(arriving).hyper && this.who.canSit()) {
      this.arriving = null;
      this.protect(arriving, now + shooter.control.Arrival_Protection);
      this.who.sit(arriving);
    }
  }

  protect(squad, until) {
    if (until <= this.shooter.world.time + ARRIVING_KEEP) return;
    for (const fighter of squad.fighters || [squad]) fighter.invulnerable = true;
    this.safe = { squad, until };
  }

  // Firing ends the protection early.
  fired() {
    if (this.safe) this.safe.until = 0;
  }

  // The craft on its way comes in without a pilot.
  letGo() {
    if (this.arriving) this.arriving.pilot = null;
    this.arriving = null;
  }
}

export class CraftOffers {
  constructor(shooter) {
    this.shooter = shooter;
    // the stock of each team
    this.byTeam = new Map();
    // grows with every change of what is offered, for the host's page that sends it on
    this.version = 0;
    // who this page buys for; on the page of a player who joined, the desk that asks the host instead
    this.buyer = new CraftBuyer(shooter, {
      player: () => shooter.game.human,
      points: () => shooter.score.points,
      hold: squad => { squad.pilot = shooter; },
      canSit: () => shooter.state === 'deploy',
      sit: squad => shooter.take(squad)
    });
  }

  set(team, rows) {
    const offers = rows.map(offerOf).filter(Boolean),
      stock = this.byTeam.get(team);
    if (stock) stock.offers = offers;
    else this.byTeam.set(team, new SideStock(offers));
    this.version++;
  }

  of(team) {
    return this.byTeam.get(team)?.offers || null;
  }

  get haveTurrets() {
    for (const { offers } of this.byTeam.values()) if (offers.some(offer => offer.turret)) return true;
    return false;
  }

  // The turret of a craft in the battle, or null.
  turretOf(craft) {
    return this.of(craft.player.team)?.find(({ type, turret }) => turret && (craft.squad?.type === type || isOf(craft.type, type)))?.turret || null;
  }

  get mine() {
    const { director, game } = this.shooter,
      offers = this.of(game.human?.team),
      place = offers && (this.buyer.place || director.arrivals.get(game.human.team));
    // the map shows where the craft comes in
    if (place) for (const offer of offers) Object.assign(offer, { x: place.x, y: place.y });
    return offers;
  }

  // The points the player still has.
  get points() {
    return this.buyer.points;
  }

  check(offer) {
    return this.buyer.check(offer);
  }

  refusal(offer) {
    return this.buyer.refusal(offer);
  }

  buy(offer) {
    return this.buyer.buy(offer);
  }

  step() {
    this.buyer.step();
  }

  fired() {
    this.buyer.fired();
  }
}
