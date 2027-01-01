// People whom a mode's script puts into a craft (the Lua call Control.Seat), whatever they do at that moment: right after
// they were shot down, in the deploy screen or in another craft. They sit down in the next step, or once the craft is out
// of hyperspace. The page of this battle does it itself; that of a player who joined is told, and the craft is theirs until
// their page flies it.
import { leadOf } from './remotepilot.js';

export class Seating {
  constructor(shooter) {
    this.shooter = shooter;
    // the craft by the number of the person
    this.waiting = new Map();
  }

  // The player of a person who is in the battle: 0 for the one whose page runs it.
  playerOf(person) {
    const { game, net } = this.shooter;
    if (person === 0 && !net?.isPageless) return game.human;
    return net?.peers?.has(person) ? net.seatOf(person) : null;
  }

  // Everyone in the battle, whether they fly or not: { person, name, player, craft }
  people() {
    const { game, net, me } = this.shooter,
      joined = [...(net?.peers || [])]
        .filter(person => net.seatOf(person))
        .map(person => ({ person, name: net.peerName(person), player: net.playerOf(person), craft: net.remote.get(person)?.me }));
    return net?.isPageless ? joined : [{ person: 0, name: net?.cfg?.name || game.human.name, player: game.human, craft: me }, ...joined];
  }

  canHave(person, craft) {
    const lead = leadOf(craft);
    return !!lead?.isMobile && !lead.dead && !lead.pilot && this.playerOf(person)?.team === lead.player.team;
  }

  // Whether the person gets the craft.
  ask(person, craft) {
    if (!this.canHave(person, craft) || [...this.waiting].some(([other, wanted]) => other !== person && wanted === craft)) return false;
    this.waiting.set(person, craft);
    return true;
  }

  step() {
    for (const [person, craft] of this.waiting) {
      const isOpen = this.canHave(person, craft);
      if (isOpen && (leadOf(craft).hyper || !this.seat(person, craft))) continue;
      this.waiting.delete(person);
    }
  }

  // Whether they sit in it now.
  seat(person, craft) {
    const { net, world } = this.shooter,
      isHere = person === 0 && !net?.isPageless;
    if (isHere && !this.shooter.canSit) return false;
    // (each craft of a squadron flies on its own in these battles)
    if (craft.isSquad && craft.fighters.length > 1) world.splitSquad(craft);
    const flight = leadOf(craft).squad || craft;
    if (isHere) this.shooter.sitIn(flight);
    else {
      net.take(person, flight);
      net.session.send(person, { k: 'ss-seat', id: flight.id });
    }
    return true;
  }
}
