// A battle on two fronts at once: the land and the space battle of one planet, each with a winner of its own.
// What a won front means is decided by the Lua script of a game mode with <Fronts> (frontscript.js): who may still land
// or withdraw, who won the whole battle and what each player reads. This file does what follows from it: it closes the
// decided front, moves the players to the one still open, tells the other machines and settles the galaxy's result.
//
// A front is 'surface' or 'space' and its result { side }, the land battle's player index of the winner. The scripts run
// on one machine; the others get the same state from it (state, apply).
const key = text => String(text ?? '').toUpperCase();
const FRONTS = ['surface', 'space'];

// how far from its home a defender without a base shield keeps its forces while no invader is ashore
const HOME_HOLD = 300;
const TEXT_LIMIT = 200;

export class Fronts {
  constructor(link) {
    this.link = link;
    this.game = link.game;
    const campaign = this.game.setup?.campaign;
    // a galactic conquest battle has an invader and an owner; a skirmish only has teams
    this.conquest = campaign?.orbital ? campaign : null;
    this.attacker = this.conquest ? this.conquest.attacker.side : null;
    this.defender = this.conquest ? (this.conquest.defender?.side ?? 1 - this.attacker) : null;
    this.landingForce = !!this.conquest?.attacker.units?.length;
    this.surface = null;
    this.space = null;
    this.destroyed = false;
    this.stranded = false;
    this.closed = new Set();
    this.retreat = new Map();
    this.results = new Map();
    this.ending = null;
    this.ended = false;
    this.deciding = false;
    this.notes = [];
    this.game.fronts = this;
    if (this.conquest) this.game.world.planetary = this;
  }

  // whether this machine decides, or is told by the one that does
  get host() {
    return !this.game.remoteBattle && this.game.shooterNet?.role !== 'client';
  }

  // A single-player skirmish keeps a decided front moving; everywhere else it stands still.
  get freezes() {
    return !!(this.conquest || this.game.lock || this.game.shooter);
  }

  // whether transports still fly from one battle to the other
  get flightsOver() {
    return this.freezes && !!(this.space || this.surface);
  }

  get drops() {
    return this.link.drops || this.game.shooter?.sky?.space?.drops;
  }

  get title() {
    return this.ended ? this.results.get(this.game.me)?.title : undefined;
  }

  // Whether this machine's player won the whole battle, once it is over.
  get won() {
    if (!this.ended) return undefined;
    return this.results.get(this.game.me)?.won ?? this.game.teams[this.ending.side] === this.game.myTeam;
  }

  // A front's heading on the maps, with its result for this player.
  label(title, result) {
    if (!result) return title;
    const { teams, me } = this.game;
    return title + (teams[result.side] === teams[me] ? ' · Victory' : ' · Defeat');
  }

  // ---- what the battles ask ----------------------------------------------------------------------------------------

  // The side can bring nothing more down from orbit.
  cutOff(side) {
    return this.closed.has(side);
  }

  canEvacuate(side) {
    return !this.surface && (this.retreat.get(side) ?? this.spaceOpen(side));
  }

  // whether a side still has a part in the space battle
  spaceOpen(side) {
    if (this.space) return false;
    const space = this.link.ready ? this.link.world : null,
      faction = key(this.game.factions[side]);
    if (space)
      return space.units.some(unit => !unit.dead && !unit.retreated && !unit.dropFor &&
        (unit.isStation || unit.isMobile || unit.isFighter) &&
        key(unit.player?.factionName || unit.player?.team?.faction?.name) === faction);
    const campaign = this.link.spaceSetup?.campaign,
      own = side === this.attacker ? campaign?.attacker : campaign?.defender;
    return !!own && ((own.units || []).length > 0 || !!own.station);
  }

  canEnterSpace(side) {
    return !this.space && (!this.conquest || this.spaceOpen(side));
  }

  // an attacker with no troops in the landing starts up in the space battle
  startsInSpace(side) {
    return !!this.conquest && side === this.attacker && !this.landingForce;
  }

  // The defender's computer commander keeps under its base shields, out of reach of the space battle overhead, while no
  // invader is ashore: the nearest of its raised shields for a unit of its side (a base without one: its home), else
  // null (the invasion is on).
  shelter(unit) {
    const { world } = this.game;
    if (!this.conquest || !world || unit.side < 0 || world.ally(unit.side, this.attacker) || this.ashore()) return null;
    let nearest = null,
      reach = Infinity;
    for (const shield of world.shields || []) {
      if (!world.ally(shield.side, unit.side)) continue;
      const distance = Math.hypot(shield.x - unit.x, shield.y - unit.y);
      if (distance < reach) {
        reach = distance;
        nearest = shield;
      }
    }
    if (nearest) return nearest;
    const home = this.link.shooter?.home(unit.side);
    return home ? { x: home.x, y: home.y, r: HOME_HOLD, side: unit.side } : null;
  }

  // whether any of the invader's land forces are on the battlefield (looked at once a second; its craft sent down from
  // the space battle are not)
  ashore() {
    const { world } = this.game;
    if (this.ashoreAt !== undefined && world.time - this.ashoreAt < 1) return this.ashoreWas;
    this.ashoreAt = world.time;
    return (this.ashoreWas = world.units.some(unit =>
      !unit.dead && !unit.structure && !unit.fromSpace && unit.side >= 0 && world.ally(unit.side, this.attacker)));
  }

  // ---- a front is decided --------------------------------------------------------------------------------------------

  // The land battle has a winner: true while the whole battle goes on regardless.
  surfaceDecided(side) {
    if (this.ended) return true;
    // no space battle could start: the land battle is the whole battle
    if (this.link.failed) return false;
    this.decide('surface', side);
    this.close();
    return true;
  }

  surfaceWon(team) {
    this.surfaceDecided(team === undefined ? this.standingOpponent() : this.game.teams.indexOf(team));
  }

  // `winner` is a team of the space battle, whose players stand in the same order as the land battle's.
  spaceWon(winner) {
    this.decide('space', winner ? this.link.space.world.players.findIndex(player => player.team === winner) : this.standingOpponent());
  }

  // A conquest's space battle ends with an outcome for the galaxy.
  spaceDecided(outcome) {
    this.decide('space', outcome.winner === 'attacker' ? this.attacker : this.defender, !!outcome.planetDestroyed);
  }

  // The player's team is out of a front that others still fight over: it counts as lost to one of them.
  standingOpponent() {
    const { teams, myTeam, world } = this.game;
    return teams.findIndex(team => team !== myTeam && !world.beaten?.has(team));
  }

  decide(front, side, destroyed = false) {
    if (!this.host || this.ended || this[front] || this.game.over || this.link.failed) return;
    if (front === 'surface') this.stranded = this.cutOff(this.attacker);
    this[front] = { side };
    this.destroyed ||= destroyed;
    this.deciding = true;
    try {
      this.game.scripts?.host?.modes?.frontDecided(front, side);
    } finally {
      this.deciding = false;
    }
    this.settle();
  }

  settle() {
    if (this.freezes) this.drops?.resolveOrbit(this);
    if (this.conquest) {
      if (this.surface && !this.space) this.withdraw(this.attacker);
      for (const side of this.closed) if (!this.surface) this.stopLandings(side);
      this.game.shooter?.conquestTally();
    }
    if (this.space) this.stopSpace();
    // A mode that says nothing leaves the battle to the winner of the surface.
    if (this.surface && this.space) this.ending ||= { side: this.surface.side };
    this.follow();
    this.share();
    this.deliver(this.notes.splice(0));
    this.close();
  }

  // Calls back what is on its way down, before the front it flies to closes.
  withdraw(side) {
    this.link.companies?.recallPending(side);
    this.game.shooter?.waves?.cancelWaiting(side);
  }

  stopLandings(side) {
    this.game.world.ready[side].length = 0;
    this.withdraw(side);
  }

  // A conquest's space battle keeps its own outcome; a skirmish's only has to stop.
  stopSpace() {
    if (!this.conquest && this.freezes && this.link.ready) this.link.space.orbitalWin = this.space;
  }

  // Shows the player the front that is still being fought over.
  follow() {
    const { link } = this;
    if (this.ended ? link.inSpace : this.space && !this.surface && link.inSpace) link.goSurface();
    else if (this.surface && !this.space && !link.inSpace && link.ready) link.goSpace();
  }

  // ---- what the scripts decide ---------------------------------------------------------------------------------------

  setWinner(front, side) {
    if (front === 'space' && this.conquest) throw new Error('A conquest is won in space only by the space battle itself');
    this[front] = { side };
    if (!this.deciding) this.settle();
  }

  setLandings(side, open) {
    if (open) this.closed.delete(side);
    else this.closed.add(side);
    if (this.deciding) return;
    if (!open) {
      this.drops?.recall(side);
      this.stopLandings(side);
      this.game.shooter?.conquestTally();
    }
    this.share();
  }

  setRetreat(side, allowed) {
    this.retreat.set(side, allowed);
    if (!this.deciding) this.share();
  }

  setResult(side, won, title) {
    this.results.set(side, { won, title: title.slice(0, TEXT_LIMIT) });
  }

  end(side) {
    if (this.ended) return;
    this.ending = { side };
    if (!this.deciding) this.close();
  }

  // A line for one player, or for all of them. Lines about a front wait until the player looks at the right one.
  tell(side, text, good) {
    const note = [side, text.slice(0, TEXT_LIMIT), good];
    if (this.deciding) this.notes.push(note);
    else this.deliver([note]);
  }

  // ---- the end ---------------------------------------------------------------------------------------------------------

  // Ends the battle once the script has named its winner. A story may hold the victory back, and the galaxy needs the
  // outcome of both fronts.
  close() {
    if (!this.host || this.ended || !this.ending || this.game.tacticalStory?.disableDepth) return;
    if (this.conquest && !(this.surface && this.space)) return;
    this.finish();
  }

  // The space battle was lost to a loading problem after the surface was decided.
  abandon() {
    if (!this.host || this.ended || !this.surface) return;
    this.ending = { side: this.surface.side };
    this.finish();
  }

  finish() {
    const { game } = this,
      { side } = this.ending;
    this.conclude();
    this.share();
    if (this.conquest) game.landWinner = side;
    game.world.winner = game.teams[side];
    game.end(this.won);
  }

  conclude() {
    this.ended = true;
    if (this.game.shooter) this.game.shooter.endTitle = this.title;
    this.follow();
  }

  // ---- the other machines ------------------------------------------------------------------------------------------------

  state() {
    return {
      surface: this.surface?.side ?? null,
      space: this.space?.side ?? null,
      closed: [...this.closed],
      retreat: [...this.retreat],
      ending: this.ended ? this.ending.side : null,
      results: this.ended ? [...this.results].map(([side, { won, title }]) => [side, won, title]) : []
    };
  }

  share() {
    const net = this.game.shooterNet;
    if (net?.role !== 'host') return;
    net.events.push(['fronts', this.state()]);
    // A frozen surface clock cannot reach the next scheduled snapshot.
    net.snapAt = 0;
  }

  apply(state) {
    if (this.host || this.ended || !state || typeof state !== 'object') return;
    for (const front of FRONTS) if (Number.isInteger(state[front])) this[front] = { side: state[front] };
    if (Array.isArray(state.closed)) this.closed = new Set(state.closed);
    if (Array.isArray(state.retreat)) this.retreat = new Map(state.retreat.map(([side, allowed]) => [side, !!allowed]));
    if (this.space) this.stopSpace();
    if (!Number.isInteger(state.ending)) return this.follow();
    if (Array.isArray(state.results))
      for (const [side, won, title] of state.results) this.setResult(side, !!won, String(title ?? ''));
    this.ending = { side: state.ending };
    this.conclude();
  }

  deliver(notes) {
    if (!notes.length) return;
    for (const note of notes) this.show(note);
    const { shooterNet, lock } = this.game,
      events = notes.map(note => ['note', ...note]);
    if (shooterNet?.role === 'host') shooterNet.events.push(...events);
    else lock?.tacticalStream?.record(events);
  }

  show([side, text, good]) {
    if (side !== null && side !== this.game.me) return;
    const active = (this.link.inSpace && this.link.space) || this.game;
    active.message?.(String(text), good === undefined || good === null ? '' : good ? 'good' : 'bad');
  }

  // ---- back to the galaxy --------------------------------------------------------------------------------------------------

  // The battle's result for the galaxy, from the surface's (`land`): both parts, the space one as it is now, the credits
  // spent in either battle together on the surface part.
  combine(land) {
    if (!this.conquest) return land;
    const space = this.link.space?.orbitalSpaceOutcome?.() || null,
      built = this.link.space?.world?.builtUpgrades,
      both = { mode: 'orbital', planet: land.planet, sides: land.sides, winner: land.winner, land };
    // (with the land part, so that they are kept when the surface decided the battle first)
    if (built?.length) land.upgradesBuilt = [...(land.upgradesBuilt || []), ...built];
    if (!space) return both;
    if (space.planetDestroyed) {
      const reserves = new Set(land.reserves);
      land.alive = land.alive.filter(id => reserves.has(id));
      land.trained = [];
      land.tacticalStructures = [];
    }
    const { credits, globalValues, powers, galaxyRewards, galaxy, upgradesBuilt, storyDelayed, ...part } = space;
    if (credits) land.credits = this.credits(land.credits || {}, credits);
    return { ...both, space: part };
  }

  // Each treasury after both battles: what it had going in, plus what each battle left it over that.
  credits(first, second) {
    const start = this.conquest.treasury || {},
      total = { ...first };
    for (const [id, treasury] of Object.entries(second)) {
      const before = start[key(id)]?.credits ?? start[id]?.credits,
        own = total[id];
      total[id] = !own ? treasury : {
        ...own,
        credits: Math.max(0, own.credits + (before === undefined ? 0 : treasury.credits - before)),
        ...(own.delta !== undefined || treasury.delta !== undefined ? { delta: (own.delta || 0) + (treasury.delta || 0) } : {})
      };
    }
    return total;
  }

  dispose() {
    if (this.game.world?.planetary === this) this.game.world.planetary = null;
    if (this.game.fronts === this) this.game.fronts = null;
  }
}
