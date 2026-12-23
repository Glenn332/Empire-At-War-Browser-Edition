// Planetary conquest resolves both fronts independently. The surface decides
// ownership and the space result decides which fleet can remain in orbit.
const key = x => String(x ?? '').toUpperCase();

// the end screen's title for each outcome: [the attacker's, the defender's]
const TITLES = {
  destroyed: ['Planet destroyed', 'Planet destroyed'],
  planetTaken: ['Victory: planet taken', 'Defeat: planet lost'],
  planetHeld: ['Space victory · Invasion repelled', 'Planet held · Orbit lost'],
  blockaded: ['Planet captured · Enemy blockade', 'Planet lost · Orbit held'],
  orbitOnly: ['Victory: orbit taken', 'Orbit lost, planet held'],
  invasionFailed: ['Defeat: space battle lost', 'Victory: orbit held']
};

// how far from its home a defender without a base shield keeps its forces while no invader is ashore
const HOME_HOLD = 300;

export class OrbitGC {
  constructor(link) {
    this.link = link;
    this.game = link.game;
    const cb = this.game.setup.campaign;
    this.cb = cb;
    // the land battle's player index of the attacker (0 or 1), and whether its troops are down here at all
    this.attacker = cb.attacker.side;
    this.stake = (cb.attacker.units || []).length > 0;
    this.space = null;
    this.surface = null;
    this.net = this.game.shooterNet || null;
    this.game.world.planetary = this;
    this.game.orbitalHold = winner => this.surfaceDecided(winner);
    this.game.orbitalOutcome = land => this.combine(land);
    this.game.orbitalShelter = u => this.shelter(u);
    // (the player's victory as their side's part went, once the battle is over)
    this.game.orbitalWon = () => this.won;
    if (this.net?.role === 'client') this.game.orbitalTold = what => this.heard(what);
  }

  // What the host's page told its player, heard on another player's page.
  heard(what) {
    if (this.ended) return;
    if (what === 'orbitTaken' || what === 'orbitHeld') this.space = what === 'orbitTaken' ? 'attacker' : 'defender';
    if (what === 'surfaceTaken' || what === 'surfaceHeld') {
      this.surface = what === 'surfaceTaken' ? 'attacker' : 'defender';
      this.link.goSpace();
    }
    this.tell(what);
    if (what === 'orbitTaken' || what === 'orbitHeld') this.backDown();
    if (TITLES[what]) this.over(what);
  }

  // (a player up in the space battle once it is decided comes back down to the battle still being fought)
  backDown() {
    if (this.link.inSpace) this.link.goSurface();
  }

  // A captured planet counts as an invasion victory even under blockade.
  over(how) {
    this.ended = true;
    this.won = how === 'destroyed' ? this.mine === this.space :
      this.mine === 'attacker' ? how !== 'invasionFailed' : !['planetTaken', 'blockaded'].includes(how);
    const g = this.game;
    if (g.orbitalRTS) g.orbitalRTS.title = TITLES[how][this.mine === 'attacker' ? 0 : 1];
    if (g.shooter) g.shooter.endTitle = TITLES[how][this.mine === 'attacker' ? 0 : 1];
    if (this.link.inSpace) this.link.goSurface();
  }

  // The defender's AI keeps under its base shields, out of reach of the space battle overhead, while no invader is
  // ashore: the nearest of its raised shields for a unit of its side (a base without one: its home), else null (the
  // invasion is on).
  shelter(u) {
    const w = this.game.world;
    if (!w || u.side < 0 || w.ally(u.side, this.attacker) || this.ashore()) return null;
    let best = null,
      bd = Infinity;
    for (const s of w.shields || []) {
      if (!w.ally(s.side, u.side)) continue;
      const d = Math.hypot(s.x - u.x, s.y - u.y);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    if (best) return best;
    const home = this.link.shooter?.home(u.side);
    return home ? { x: home.x, y: home.y, r: HOME_HOLD, side: u.side } : null;
  }

  // whether any of the invader's land forces are on the battlefield (looked at once a second; its craft sent down
  // from the space battle are not)
  ashore() {
    const w = this.game.world;
    if (this.ashoreAt !== undefined && w.time - this.ashoreAt < 1) return this.ashoreWas;
    this.ashoreAt = w.time;
    return (this.ashoreWas = w.units.some(m => !m.dead && !m.structure && !m.fromSpace && m.side >= 0 && w.ally(m.side, this.attacker)));
  }

  side(playerIndex) {
    return playerIndex === this.attacker ? 'attacker' : 'defender';
  }

  get mine() {
    return this.side(this.game.me);
  }

  label(title, winner) {
    return winner ? title + (this.mine === winner ? ' · Victory' : ' · Defeat') : title;
  }

  cutOff(side) {
    return side === this.attacker && this.space === 'defender';
  }

  canEvacuate(side) {
    return !this.surface && (this.space ? this.side(side) === this.space : this.spaceOpen(side));
  }

  spaceOpen(playerIndex) {
    if (this.space) return false;
    const space = this.link.ready ? this.link.world : null,
      faction = key(this.game.factions[playerIndex]);
    if (space)
      return space.units.some(unit => !unit.dead && !unit.retreated && !unit.dropFor &&
        (unit.isStation || unit.isMobile || unit.isFighter) &&
        key(unit.player?.factionName || unit.player?.team?.faction?.name) === faction);
    const sc = this.link.spaceSetup?.campaign,
      own = playerIndex === this.attacker ? sc?.attacker : sc?.defender;
    return !!own && ((own.units || []).length > 0 || !!own.station);
  }

  // whether a side starts up in the space battle by default: an attacker with no troops in the landing
  spaceFirst(playerIndex) {
    return playerIndex === this.attacker && !this.stake;
  }

  // The surface decided (`winner`: a land battle player index): true while the battle goes on regardless.
  surfaceDecided(winner) {
    if (this.ended) return true;
    // (no space battle could start: the surface battle is the whole battle, as an invasion)
    if (this.link.failed) return false;
    if (!this.surface) {
      this.surface = this.stake ? this.side(winner) : 'defender';
      this.stranded = this.space === 'defender';
      // Withdraw transports that can no longer land before freezing this front.
      if (!this.space) {
        this.drops?.resolveOrbit(this);
        this.link.companies?.recallPending(this.attacker);
        this.game.shooter?.waves?.cancelWaiting(this.attacker);
      }
      this.game.shooter?.conquestTally();
      if (!this.space && !this.link.inSpace && this.link.ready) {
        if (this.game.orbitalRTS) this.link.show(true);
        else this.link.goSpace();
      }
      if (this.stake && !this.closes()) this.tell(this.surface === 'attacker' ? 'surfaceTaken' : 'surfaceHeld');
    }
    this.close();
    return true;
  }

  get drops() {
    return this.link.drops || this.game.shooter?.sky?.space?.drops;
  }

  // The space battle decided: its outcome so far (`winner`: 'attacker' or 'defender').
  spaceDecided(outcome) {
    if (this.space || this.ended) return;
    this.space = outcome.winner === 'attacker' ? 'attacker' : 'defender';
    if (outcome.planetDestroyed) {
      this.surface = 'defender';
      this.destroyed = true;
    }
    // Finish dives already past the orbital battle. Recall other inbound
    // companies if their fleet lost, and let the winning side land normally.
    this.drops?.resolveOrbit(this);
    if (!this.surface && this.space === 'defender') {
      this.game.world.ready[this.attacker].length = 0;
      this.link.companies?.recallPending(this.attacker);
      this.game.shooter?.waves?.cancelWaiting(this.attacker);
      this.game.shooter?.conquestTally();
    }
    if (!this.stake) this.surface ||= 'defender';
    if (!this.closes()) {
      this.tell(this.space === 'attacker' ? 'orbitTaken' : 'orbitHeld');
      this.backDown();
    }
    this.close();
  }

  // whether the battle is over as things stand
  closes() {
    return !!this.space && !!this.surface;
  }

  close() {
    if (this.ended || !this.closes() || this.game.tacticalStory?.disableDepth) return false;
    const captured = this.surface === 'attacker';
    const game = this.game;
    game.landWinner = captured ? this.attacker : 1 - this.attacker;
    game.world.winner = game.teams[game.landWinner];
    const how = this.destroyed ? 'destroyed' : this.space === 'attacker'
      ? captured ? 'planetTaken' : this.stake ? 'planetHeld' : 'orbitOnly'
      : captured ? 'blockaded' : 'invasionFailed';
    this.tell(how);
    this.over(how);
    game.end(this.won);
    return true;
  }

  tell(what) {
    const mine = this.mine,
      text = {
        orbitTaken: mine === 'attacker' ? 'Orbit is ours. Take the surface.' : 'The enemy holds orbit. Hold the surface.',
        orbitHeld: mine === 'attacker' ? 'Orbit lost. No further reinforcements or air support.' : 'Orbit is held.',
        surfaceTaken: mine === 'attacker' ? 'The planet is ours. Win in space to secure orbit.' : 'The surface is lost. Hold orbit.',
        surfaceHeld: mine === 'attacker' ? 'The invasion is beaten back. Win in space to hold orbit.' : 'The surface is held.',
        destroyed: 'The planet has been destroyed.',
        planetTaken: mine === 'attacker' ? 'The planet is ours.' : 'The planet has fallen.',
        planetHeld: mine === 'attacker' ? 'Orbit is ours, but the planet holds.' : 'The planet holds.',
        orbitOnly: mine === 'attacker' ? 'Orbit is ours.' : 'Orbit is lost, but the planet holds.',
        blockaded: mine === 'attacker' ? 'Planet captured under blockade.' : 'Planet lost. We still hold orbit.',
        invasionFailed: mine === 'attacker' ? 'The invasion has failed.' : 'The invasion has failed.'
      }[what];
    const good = { blockaded: 'attacker', orbitTaken: 'attacker', surfaceTaken: 'attacker', planetTaken: 'attacker', orbitOnly: 'attacker', planetHeld: 'attacker' }[what];
    if (text) this.game.message?.(text, (good ? good === mine : mine === 'defender') ? 'good' : 'bad');
    // (passed on to the other players, see heard)
    if (text && this.net?.role === 'host') this.net.events.push(['orb', what]);
  }

  // The battle's result for the galaxy, from the surface's (`land`): both parts, the space one as it is now, the
  // credits spent in either battle together on the surface part.
  combine(land) {
    const spaceGame = this.link.space,
      space = spaceGame?.orbitalSpaceOutcome?.() || null;
    if (!space) return { mode: 'orbital', planet: land.planet, sides: land.sides, winner: land.winner, land };
    if (space.planetDestroyed) {
      const reserves = new Set(land.reserves);
      land.alive = land.alive.filter(id => reserves.has(id));
      land.trained = [];
      land.tacticalStructures = [];
    }
    const { credits, globalValues, powers, galaxyRewards, galaxy, upgradesBuilt, storyDelayed, ...part } = space;
    if (credits) land.credits = this.credits(land.credits || {}, credits);
    return { mode: 'orbital', planet: land.planet, sides: land.sides, winner: land.winner, land, space: part };
  }

  // Each treasury after both battles: what it had going in, plus what each battle left it over that.
  credits(a, b) {
    const start = this.cb.treasury || {},
      out = { ...a };
    for (const [id, t] of Object.entries(b)) {
      const base = start[key(id)]?.credits ?? start[id]?.credits;
      if (!out[id]) {
        out[id] = t;
        continue;
      }
      const s = out[id];
      out[id] = {
        ...s,
        credits: Math.max(0, s.credits + (base === undefined ? 0 : t.credits - base)),
        ...(s.delta !== undefined || t.delta !== undefined ? { delta: (s.delta || 0) + (t.delta || 0) } : {})
      };
    }
    return out;
  }

  dispose() {
    if (this.game.world?.planetary === this) this.game.world.planetary = null;
    if (this.game.orbitalHold) this.game.orbitalHold = null;
    if (this.game.orbitalOutcome) this.game.orbitalOutcome = null;
    if (this.game.orbitalShelter) this.game.orbitalShelter = null;
    if (this.game.orbitalWon) this.game.orbitalWon = null;
    if (this.game.orbitalTold) this.game.orbitalTold = null;
  }
}
