// The room a dedicated server keeps open: it seats the players who join, starts the game once they are ready, and puts
// them back in the room when it is over. It speaks the same messages as the staging screen of a hosting player
// (public/js/game/multiplayer.js), and no seat in it is the server's own.
import { SettingsError } from './settingserror.mjs';
import { findNamed } from './catalog.mjs';
import { roomState } from './games.mjs';
import { openMatch } from './match.mjs';

const { CHAT_BURST, CHAT_RATE, cleanName, rateGate } = await import('../public/js/net.js'),
  { autoColors } = await import('../public/js/gamedata.js'),
  { PALETTE, slotFaction } = await import('../public/js/game/slotrows.js'),
  { SPECTATOR_TEAM } = await import('../public/js/game/lobby.js'),
  { helloRefusal } = await import('../public/js/game/mathcheck.js'),
  { AI_KINDS, battleMatch, battleSides, campaignMatch, chooseSeat, savedMatch, savedSides, savedSlots } = await import(
    '../public/js/game/matchsetup.js'
  ),
  { channel } = await import('../public/js/game/galacticmpbattle.js'),
  { seatsFor } = await import('../public/js/game/hotjoin.js'),
  { decideGround } = await import('../public/js/game/battlegrounds.js'),
  { tellPiloting } = await import('../public/js/game/squadronpiloting.js'),
  { chooseBattleModes, localCraftScale } = await import('../public/js/game/campaignsettings.js'),
  { hostBattlefront } = await import('../public/js/game/battlefrontsettings.js'),
  { listingContent } = await import('../public/js/game/lobbycontent.js'),
  { packSave } = await import('../public/js/game/savegame.js');

const LISTING_EVERY = 30000,
  WATCH_EVERY = 1000,
  SAVE_TRIES = 10,
  REFUSE_DELAY = 300,
  MAX_TEAMS = 10,
  SERVER = 0;

export class Room {
  // content: the mods as the game list shows them; save: a campaign to go on with; finished: called when the room is
  // over and the players have to come in anew. hadPlayers: someone was in an earlier run of this server.
  constructor({ net, config, catalog, version, content, save = null, hadPlayers = false, playerCame = () => {}, finished, log }) {
    Object.assign(this, { net, config, catalog, version, content, save, hadPlayers, playerCame, finished, log });
    this.round = 0;
    this.match = null;
    this.hot = null;
    this.chatGate = rateGate(CHAT_BURST, CHAT_RATE);
    net.on('message', (peer, message) => !this.match && this.message(peer, message));
    net.on('leave', peer => {
      if (!this.match) return this.left(peer);
      log(`Player ${peer} left the running game`);
      this.keepEmptyCampaign();
    });
    net.on('listing', (ok, why) => ok || log(`The lobby does not list this game: ${why}`));
    this.timers = [setInterval(() => !this.match && this.list(), LISTING_EVERY), setInterval(() => this.watch(), WATCH_EVERY)];
  }

  async open() {
    this.state = await roomState(this.catalog, this.config, this.round);
    this.state.mods = await this.catalog.runningMods(this.campaign);
    this.slots = this.save ? savedSlots(this.save.multiplayer) : this.freshSlots();
    if (this.save) this.state.save = { name: this.save.name, sides: savedSides(this.save) };
    this.net.lock(false);
    this.publish();
    this.log(`Room open: ${this.config.game} on ${this.state.mapFile}${this.save ? `, going on with "${this.save.name}"` : ''}`);
  }

  close() {
    for (const timer of this.timers) clearInterval(timer);
    this.match?.close();
    this.net.close();
  }

  get campaign() {
    return this.state.type === 'campaign' ? findNamed(this.catalog.campaigns, this.state.mapFile, entry => entry.name) : null;
  }

  get sides() {
    return this.state.save?.sides ?? this.campaign?.factions ?? null;
  }

  get teams() {
    return this.state.type === 'space' ? MAX_TEAMS : 2;
  }

  humans() {
    return this.slots.filter(slot => slot.kind === 'human');
  }

  // Seats as the settings list them, or one open seat for each player the map takes.
  freshSlots() {
    const count = this.campaign ? this.campaign.factions.length : this.catalog.playersOn(this.state.mapFile),
      wanted = this.config.slots ?? Array(Math.max(2, count)).fill('open');
    return wanted.map((entry, index) => {
      const { kind = 'open', team = index % 2, faction } = typeof entry === 'string' ? { kind: entry } : entry;
      if (kind !== 'open' && !AI_KINDS.includes(kind)) throw new SettingsError(`Unknown slot "${kind}". Use open, ${AI_KINDS.join(', ')}`);
      const side = this.sides && ((faction && findNamed(this.sides, faction)) || slotFaction(this.sides, index));
      return {
        kind,
        peer: null,
        name: '',
        team,
        color: PALETTE[index % PALETTE.length],
        auto: true,
        ready: false,
        faction: side ?? undefined
      };
    });
  }

  message(peer, message) {
    if (!message || typeof message !== 'object' || !this.slots) return;
    const slot = this.slots.find(other => other.kind === 'human' && other.peer === peer);
    if (message.k === 'hello') return slot ? this.publish() : this.hello(peer, message);
    if (!slot) return;
    if (message.k === 'take') this.take(slot, this.slots[message.slot]);
    else if (message.k === 'mine') this.choose(slot, message);
    else if (message.k === 'ready') this.ready(slot, !!message.on);
    else if (message.k === 'chat' && this.chatGate(peer)) this.say(String(message.text || '').slice(0, 200), slot.name);
  }

  hello(peer, message) {
    const refusal = helloRefusal(message, this.catalog.data, this.version) || this.net.barred?.(peer);
    if (refusal) return this.refuse(peer, refusal);
    if (!this.net.passwordAccepted(peer, message)) return;
    const name = cleanName(message.name),
      open = this.slots.filter(slot => slot.kind === 'open'),
      slot = open.find(other => other.was === name) ?? open[0];
    if (!slot) return this.refuse(peer, 'The game is full.');
    Object.assign(slot, { kind: 'human', peer, name, ready: false, auto: !slot.saved });
    this.net.admit(peer);
    this.changed();
    this.say(`${name} joined the game.`);
    if (this.config.welcome) this.net.send(peer, { k: 'chat', name: this.config.name, text: this.config.welcome });
  }

  refuse(peer, why) {
    this.net.send(peer, { k: 'refuse', why });
    setTimeout(() => this.net.kick(peer), REFUSE_DELAY);
  }

  left(peer) {
    const slot = this.slots?.find(other => other.kind === 'human' && other.peer === peer);
    if (!slot) return;
    const { name } = slot;
    Object.assign(slot, { kind: 'open', peer: null, name: '', ready: false });
    this.say(`${name} left the game.`);
    this.publish();
  }

  // Only the seats of a saved game are the players' to swap: they are who they played.
  take(slot, wanted) {
    if (!this.save || wanted?.kind !== 'open') return;
    Object.assign(wanted, { kind: 'human', peer: slot.peer, name: slot.name });
    Object.assign(slot, { kind: 'open', peer: null, name: '' });
    this.changed();
  }

  choose(slot, message) {
    if (slot.saved && !this.campaign) return;
    const sides = this.campaign?.menu ? [] : this.sides;
    chooseSeat(slot, slot.saved ? { faction: message.faction } : message, {
      st: this.state,
      factions: this.catalog.factions,
      teams: this.teams,
      sides
    });
    this.changed();
  }

  ready(slot, on) {
    slot.ready = on;
    this.publish();
    this.startWhenReady().catch(error => {
      this.starting = false;
      this.log('The game could not start', error);
      this.say(`The game could not start: ${error.message}`);
      this.changed();
    });
  }

  // Someone changed the room: everyone accepts it anew.
  changed() {
    for (const slot of this.slots) slot.ready = false;
    this.publish();
  }

  say(text, name = '') {
    if (!text) return;
    this.net.broadcast({ k: 'chat', name, text });
    this.log(name ? `${name}: ${text}` : text);
  }

  // A line from the server itself, wherever the players are.
  notice(text) {
    if (!this.match) return this.say(text);
    this.net.broadcast({ k: 'admin', notice: text });
    this.log(text);
  }

  publish() {
    for (const slot of this.slots) if (slot.team === SPECTATOR_TEAM && this.campaign) slot.team = 0;
    autoColors(
      this.slots.filter(slot => slot.kind !== 'open' && slot.team !== SPECTATOR_TEAM),
      this.state.teamFactions,
      PALETTE
    );
    this.net.broadcast({ k: 'state', st: this.state, slots: this.slots });
    this.list();
  }

  listing() {
    const { type, name, mapFile } = this.state,
      isLand = this.catalog.maps.land.includes(mapFile);
    return {
      name,
      host: 'Dedicated server',
      dedicated: true,
      map: mapFile,
      mode: this.campaign ? 'galactic' : type === 'land' || type === 'space' ? (isLand ? 'land' : 'space') : type,
      locked: this.net.locked,
      players: this.humans().length,
      slots: this.slots.filter(slot => slot.kind === 'human' || slot.kind === 'open').length,
      version: this.version,
      mod: this.catalog.data,
      content: listingContent(this.content)
    };
  }

  list() {
    if (this.slots && this.config.listed) this.net.setListing(this.listing());
  }

  async startWhenReady() {
    const humans = this.humans();
    if (this.starting || humans.length < this.config.minimumPlayers || !humans.every(slot => slot.ready)) return;
    if (!this.save && !this.campaign && this.sidesOf(this.slots).used.length < 2) return this.say('At least two teams need a player.');
    this.starting = true;
    const { setup, seats, save, restore } = this.save
      ? await this.savedStart()
      : this.campaign
        ? this.campaignStart()
        : await this.battleStart();
    // the server has no seat of its own: it watches
    setup.spectators = [SERVER, ...(setup.spectators || [])];
    setup.spectatorNames = ['Server', ...(setup.spectatorNames || [])];
    // (someone may have left while the game was put together)
    if (this.humans().length !== humans.length || !this.humans().every(slot => slot.ready)) {
      this.starting = false;
      return;
    }
    this.net.setListing(null);
    this.net.broadcast({ k: 'start', setup, ...(save ? { save } : {}) });
    if (!setup.hotjoin) this.net.lock(true);
    this.begin({ ...setup, ...(restore ? { restore } : {}) }, seats);
    this.starting = false;
  }

  // The computer plays a team nobody took, whether or not players can still join it later.
  sidesOf(slots) {
    return battleSides(slots, true);
  }

  campaignStart() {
    const { setup, seats, clash } = campaignMatch({
      st: this.state,
      slots: this.slots,
      entry: this.campaign,
      hotjoin: this.state.hotjoin,
      craftScale: localCraftScale(),
      battlefront: hostBattlefront()
    });
    if (clash) throw new Error(`${clash.faction} already has a player.`);
    return { setup, seats };
  }

  async battleStart() {
    const { state, slots } = this,
      sides = this.sidesOf(slots),
      setup = battleMatch({
        st: state,
        land: this.catalog.maps.land.includes(state.mapFile),
        sides,
        hotjoin: state.hotjoin,
        craftScale: localCraftScale(),
        battlefront: hostBattlefront(),
        spaceWorker: true
      });
    await tellPiloting(setup);
    if (setup.spaceShooter) Object.assign(setup, await decideGround(setup));
    const seated = slots.map(slot => ({ ...slot, faction: state.teamFactions[slot.team] }));
    return { setup, seats: seatsFor(seated, setup.players, sides.used) };
  }

  // A conquest goes on with the battles it was saved with, unless the settings of the server name others.
  setConquestBattles(setup, galaxy) {
    const modes = this.config.conquestBattles ? this.state.battleModes : galaxy.battleModes;
    if (modes) galaxy.battleModes = chooseBattleModes(setup, modes, localCraftScale());
  }

  async savedStart() {
    const snap = this.save,
      setup = savedMatch({ st: this.state, slots: this.slots, snap, battlefront: hostBattlefront(), spaceWorker: true });
    if (snap.mode === 'galactic') this.setConquestBattles(setup, snap.galaxy);
    await tellPiloting(setup);
    // (seats a hot join could offer are those of a new game)
    delete setup.hotjoin;
    return { setup, seats: [], save: await packSave(snap), restore: snap.mode === 'galactic' ? snap.galaxy : snap };
  }

  begin(setup, seats) {
    const { net, version } = this,
      { data } = this.catalog,
      state = JSON.parse(JSON.stringify({ ...this.state, save: null })),
      hot = setup.hotjoin ? { hot: { seats, version, data, st: state, meta: this.config.listed ? this.listing() : null } } : {};
    this.log(
      `Starting with ${this.humans()
        .map(slot => slot.name)
        .join(', ')}`
    );
    this.emptySince = null;
    this.endedAt = null;
    this.hot = hot.hot;
    if (setup.shooter || setup.spaceShooter) {
      const seat = { role: 'host', me: 0, name: 'Server', spectator: true };
      setup.shooterNet = { ...seat, session: net, ...hot };
      if (setup.orbital) setup.orbitalNet = { ...seat, session: channel(net, 'planetary-space') };
    } else {
      setup.net = { session: net, me: 0, spectators: setup.spectators, ...hot };
    }
    this.match = openMatch(setup);
    this.playing = setup.mode;
  }

  get isEmpty() {
    return !this.net.admitted.size;
  }

  // Whether the server may start again. A conquest that is about to shut it down does that instead.
  get isFree() {
    const isShuttingDown = this.config.shutDownWhenEmpty && this.hadPlayers && !!this.campaign;
    return this.isEmpty && !this.stopping && !isShuttingDown;
  }

  // An empty battle goes on where players may still join it. A conquest does not go on without its players.
  get endsWhenEmpty() {
    return this.playing === 'galactic' || !this.hot;
  }

  // Once a second: whether the game is over, or nobody is left in it.
  watch() {
    const now = Date.now();
    if (!this.hadPlayers && !this.isEmpty) {
      this.hadPlayers = true;
      this.playerCame();
    }
    this.emptySince = this.isEmpty ? (this.emptySince ?? now) : null;
    const deserted = this.emptySince !== null && now - this.emptySince >= this.config.emptyMinutes * 60000,
      isConquest = !!this.state && !!this.campaign;
    if (deserted && isConquest && this.hadPlayers && this.config.shutDownWhenEmpty) {
      this.shutDown('Everyone has left the conquest: the server shuts down').catch(error => this.finished({ error }));
      return;
    }
    if (!this.match) return;
    this.keepEmptyCampaign();
    const game = this.match.game();
    // (a game put back on its save for a joining player ends for a moment)
    this.endedAt = game?.over ? (this.endedAt ?? now) : null;
    const ended = this.endedAt && now - this.endedAt >= this.config.resultsSeconds * 1000;
    if (ended) this.backToRoom('The game is over');
    else if (deserted && this.endsWhenEmpty) this.backToRoom('Everyone has left');
  }

  // Saves a conquest as its last player leaves it. Until someone is back the computer plays their sides, which is not
  // what they want to come back to: no autosave takes its place.
  keepEmptyCampaign() {
    const autosave = this.playing === 'galactic' && this.match?.game()?.autosave;
    if (!autosave) return;
    autosave.held = this.isEmpty;
    if (!this.isEmpty) this.keptEmpty = null;
    else if (this.keptEmpty !== autosave && !this.keeping) {
      this.keeping = autosave.saveNow().then(isSaved => {
        this.keeping = null;
        if (!isSaved) return;
        this.keptEmpty = autosave;
        this.log('Everyone has left: the conquest is saved');
      });
    }
  }

  // Returns whether there is a save now. The galaxy can refuse for a moment, while the computer makes its choices.
  async saveCampaign() {
    for (let left = SAVE_TRIES; left; left--) {
      const game = this.playing === 'galactic' && this.match?.game();
      if (!game?.autosave || game.over || game.mpBattles?.current) return false;
      if (await game.autosave.saveNow()) return true;
      await new Promise(resolve => setTimeout(resolve, WATCH_EVERY));
    }
    return false;
  }

  async shutDown(why) {
    if (this.stopping) return;
    this.stopping = true;
    this.log(why);
    await this.keeping;
    const isRunning = this.playing === 'galactic' && this.match && !this.match.game()?.over;
    if (isRunning && !this.keptEmpty && !(await this.saveCampaign()))
      this.log('The conquest could not be saved now: its last autosave stays');
    this.finished({ shutDown: true, over: this.playing === 'galactic' && !!this.match?.game()?.over });
  }

  endBattle() {
    if (!this.match) throw new Error('No game is running right now.');
    if (this.playing === 'galactic') throw new Error('A conquest is ended with shutdown, which saves it.');
    this.backToRoom('An admin ended the game');
  }

  backToRoom(why) {
    this.log(why);
    const campaign = this.playing === 'galactic';
    this.hot?.manager?.retire();
    // (a campaign runs in a frame of the players' pages, which leave it on their own)
    if (campaign) return this.finished({ over: !!this.endedAt });
    this.net.relaunching = true;
    this.net.broadcast({ k: 'rehost' });
    this.match.close();
    this.match = null;
    this.hot = null;
    this.save = null;
    this.round++;
    this.open().catch(error => this.finished({ error }));
  }
}
