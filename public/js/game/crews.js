// Who came into a battle together. A battle fought from the cockpit splits its squadrons, so that each craft flies on
// its own; a crew still knows them all, also those that were lost.
export class Crews {
  constructor() {
    this.crewOf = new WeakMap();
  }

  // Everybody who came with a craft, itself included, in the order of the squadron.
  of(craft) {
    const known = this.crewOf.get(craft);
    if (known) return known;
    const { squad } = craft,
      crew = squad?.fighters.includes(craft) ? squad.fighters.filter(each => !this.crewOf.has(each)) : [craft];
    for (const each of crew) this.crewOf.set(each, crew);
    return crew;
  }

  // The other of the pair a craft flies in, while it lives.
  partnerOf(craft) {
    const crew = this.of(craft),
      partner = crew[crew.indexOf(craft) ^ 1];
    return partner && !partner.dead ? partner : null;
  }
}
