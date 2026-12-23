// The craft a mode's script offers on the deploy screen of a battle in space (Deploy.Set_Craft): the player picks one,
// pays for it with the points they earned and flies it in from hyperspace. Without an offer the deploy screen is as
// always. The offers are only for the page the battle runs on; other players of a multiplayer battle take over craft
// that are flying.
import { db } from '../gamedata.js';

const ARRIVING_KEEP = 0.5;
const seconds = value => Math.max(0, +value || 0);
const alive = squad => !!squad && !squad.dead && (!squad.isSquad || squad.fighters.some(fighter => !fighter.dead));

export class CraftOffers {
  constructor(shooter) {
    this.shooter = shooter;
    // offers by team
    this.byTeam = new Map();
    this.spent = 0;
    // the squadron on its way, and the bought craft that a team may have only so many of
    this.arriving = null;
    this.limited = [];
    this.readyAt = new Map();
    this.safe = null;
  }

  set(team, rows) {
    const offers = [];
    for (const row of rows) {
      const type = row.Type?.__type || db.type(String(row.Type ?? ''));
      if (!type) continue;
      offers.push({
        isOffer: true, id: 'offer:' + type.name, type, sizeClass: 'OFFER', x: 0, y: 0, healthFrac: 1, hardpoints: [],
        name: String(row.Name || db.t(type.str('Text_ID')) || type.name).slice(0, 60),
        kind: String(row.Role || '').slice(0, 40),
        text: String(row.Text || '').slice(0, 200),
        section: String(row.Section || 'Fighter').toUpperCase(),
        price: Math.max(0, Math.round(+row.Price) || 0),
        most: +row.Most > 0 ? Math.round(+row.Most) : Infinity,
        wait: seconds(row.Wait),
        group: String(row.Group || type.name)
      });
    }
    this.byTeam.set(team, offers);
  }

  get mine() {
    const { director, game } = this.shooter,
      offers = this.byTeam.get(game.human?.team) || null,
      place = offers && director.arrivals.get(game.human.team);
    // the map shows where the craft comes in
    if (place) for (const offer of offers) Object.assign(offer, { x: place.x, y: place.y });
    return offers;
  }

  // The points the player still has.
  get points() {
    return Math.max(0, this.shooter.score.points - this.spent);
  }

  // Why the player cannot have this one now; an empty text when they can.
  refusal(offer) {
    if (this.arriving) return 'On the way';
    if (offer.price > this.points) return `${offer.price} points`;
    const now = this.shooter.world.time;
    this.settleLimited(now);
    if (this.limited.filter(entry => entry.offer.group === offer.group).length >= offer.most) return 'Already in the battle';
    const ready = this.readyAt.get(offer.group) || 0;
    return ready > now ? `Ready in ${Math.ceil(ready - now)} s` : '';
  }

  // A limited craft that was lost leaves its place empty for so many seconds.
  settleLimited(now) {
    this.limited = this.limited.filter(({ offer, squad }) => {
      if (alive(squad)) return true;
      this.readyAt.set(offer.group, now + offer.wait);
      return false;
    });
  }

  buy(offer) {
    if (this.refusal(offer)) return false;
    const { world, game, director } = this.shooter,
      at = director.arrivalOf(game.human.team);
    const squad = at && world.spawn(offer.type, game.human, at.x, at.y, at.h, { hyperspace: true });
    if (!squad) return false;
    this.spent += offer.price;
    if (offer.most < Infinity) this.limited.push({ offer, squad });
    // (the player's before it arrives, so nobody splits it up or sends it off)
    squad.pilot = this.shooter;
    squad.noAI = true;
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
    const lead = arriving.isSquad ? arriving.fighters[0] : arriving;
    if (!alive(arriving)) this.arriving = null;
    else if (!lead.hyper && shooter.state === 'deploy') {
      this.arriving = null;
      this.protect(arriving, now + shooter.control.Arrival_Protection);
      shooter.take(arriving);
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
}
