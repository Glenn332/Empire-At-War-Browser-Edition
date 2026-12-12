// Orbital Battlefront in a galactic conquest: the battle at a planet is its space battle and its land battle at
// once, and the two are decided together.
//  - space: the space game decides it as any campaign space battle (a side beaten, its station destroyed, a retreat);
//    decided, it goes on for whoever is still up there (see main.js campaignVictoryStep)
//  - surface: the land battle decides it as any invasion (see landgame.js); an attacker that brought no troops has
//    nothing at stake down there, the defender holds it
//  - orbit gates the surface: the planet falls only to an attacker that wins on the surface and holds space at the
//    end; losing space ends the battle at once, the invasion failed
// The battle ends when space is decided and the surface is too (or has nothing at stake). Its result is both
// battles' (see galactic.js applyOrbitalResult): the space part's losses, station and retreat, then the surface's.
// In multiplayer the host decides it all; every other player's page hears what the host's did (the land battle's
// events, see shooternet.js) and tells its player as their side has it.

const key = x => String(x ?? '').toUpperCase();

// the end screen's title for each outcome: [the attacker's, the defender's]
const TITLES = {
  planetTaken: ['Victory: planet taken', 'Defeat: planet lost'],
  planetHeld: ['Orbit taken, invasion beaten back', 'Planet held, orbit lost'],
  orbitOnly: ['Victory: orbit taken', 'Orbit lost, planet held'],
  invasionFailed: ['Defeat: space battle lost', 'Victory: orbit held']
};

// how long after the space battle is decided a player still up there is taken back down to the surface battle (ms)
const BACK_DOWN = 4000;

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
    this.tell(what);
    if (what === 'orbitTaken' || what === 'orbitHeld') this.backDown();
    if (TITLES[what]) this.over(what);
  }

  // (a player up in the space battle once it is decided comes back down to the battle still being fought)
  backDown() {
    if (this.link.inSpace && !this.game.orbitalRTS) setTimeout(() => !this.ended && this.link.goSurface(), BACK_DOWN);
  }

  // The battle over as `how` went: the player's victory as their side's part went (an attacker wins by taking orbit,
  // a defender by keeping the planet), the end screen named as their side has it.
  over(how) {
    this.ended = true;
    this.won = this.mine === 'attacker' ? how !== 'invasionFailed' : how !== 'planetTaken';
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

  // Whether a land side (player index) has anything in the space battle to start from: its station, a ship, a
  // squadron. Before the space battle is up, by what it brings (the defender its station or a fleet in orbit, the
  // attacker its fleet); then by what is still alive up there.
  spaceOpen(playerIndex) {
    const space = this.link.ready ? this.link.world : null,
      faction = key(this.game.factions[playerIndex]);
    if (space)
      return space.units.some(u => !u.dead && (u.isStation || u.isMobile || u.isFighter) && key(u.player?.factionName || u.player?.team?.faction?.name) === faction);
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
      if (this.stake && !this.closes()) this.tell(this.surface === 'attacker' ? 'surfaceTaken' : 'surfaceHeld');
    }
    return !this.close();
  }

  // The space battle decided: its outcome so far (`winner`: 'attacker' or 'defender').
  spaceDecided(outcome) {
    if (this.space || this.ended) return;
    this.space = outcome.winner === 'attacker' ? 'attacker' : 'defender';
    // (an attacker without troops is done once space is: the surface has nothing at stake)
    if (!this.stake) this.surface ||= 'defender';
    if (!this.closes()) {
      this.tell(this.space === 'attacker' ? 'orbitTaken' : 'orbitHeld');
      this.backDown();
    }
    this.close();
  }

  // whether the battle is over as things stand
  closes() {
    if (this.space === 'defender') return true;
    return this.space === 'attacker' && !!this.surface;
  }

  // Ends the battle when it is over: the surface's winner as orbit allows.
  close() {
    if (this.ended || !this.closes()) return false;
    const planet = this.space === 'attacker' && this.surface === 'attacker',
      g = this.game,
      w = g.world,
      landWinner = planet ? this.attacker : 1 - this.attacker;
    g.landWinner = landWinner;
    w.winner = g.teams[landWinner];
    const how = planet ? 'planetTaken' : this.space === 'defender' ? 'invasionFailed' : this.stake ? 'planetHeld' : 'orbitOnly';
    this.tell(how);
    this.over(how);
    g.end(this.won);
    return true;
  }

  tell(what) {
    const mine = this.mine,
      text = {
        orbitTaken: mine === 'attacker' ? 'Orbit is ours. Take the surface.' : 'The enemy holds orbit. Hold the surface.',
        orbitHeld: mine === 'attacker' ? 'We have lost the space battle.' : 'Orbit is held.',
        surfaceTaken: mine === 'attacker' ? 'The surface is ours. Hold orbit to take the planet.' : 'The surface is lost. Hold orbit.',
        surfaceHeld: mine === 'attacker' ? 'The invasion is beaten back. Win in space to hold orbit.' : 'The surface is held.',
        planetTaken: mine === 'attacker' ? 'The planet is ours.' : 'The planet has fallen.',
        planetHeld: mine === 'attacker' ? 'Orbit is ours, but the planet holds.' : 'The planet holds.',
        orbitOnly: mine === 'attacker' ? 'Orbit is ours.' : 'Orbit is lost, but the planet holds.',
        invasionFailed: mine === 'attacker' ? 'Without orbit the invasion has failed.' : 'The invasion has failed.'
      }[what];
    const good = { orbitTaken: 'attacker', surfaceTaken: 'attacker', planetTaken: 'attacker', orbitOnly: 'attacker', planetHeld: 'attacker' }[what];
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
    if (this.game.orbitalHold) this.game.orbitalHold = null;
    if (this.game.orbitalOutcome) this.game.orbitalOutcome = null;
    if (this.game.orbitalShelter) this.game.orbitalShelter = null;
    if (this.game.orbitalWon) this.game.orbitalWon = null;
    if (this.game.orbitalTold) this.game.orbitalTold = null;
  }
}
