import { snapshotGalaxy, applyGalaxy, stampIds } from './galaxy.js';
import { followRevealCheat } from './reveal.js';
import { db } from '../gamedata.js';
import { stepVisibility } from './galacticfog.js';
import { legFrames } from './fleets.js';
import { CampaignPublisher, CampaignSubscriber, changes } from './campaignstream.js';
import { announceAutosave } from './galacticautosave.js';
import { applyStoryView, storyView, presentCampaignEvent } from './campaignview.js';
import { snapshot, withMultiplayer } from './savegame.js';
import { keepAdvisorState, saveAdvisorState } from './advisorhints.js';

const copy = value => JSON.parse(JSON.stringify(value));

// Most seats have the same baseline. Compare the large shared map only once
// per baseline; the smaller faction views and private events differ by seat.
function sharedChanges() {
  const cached = new Map();
  return (before, after) => {
    if (!cached.has(before.common)) cached.set(before.common, changes(before.common, after.common));
    const common = cached.get(before.common);
    const personal = changes(before.personal, after.personal);
    if (!common && !personal && before.through === after.through) return null;
    const patch = {};
    if (common) patch.common = common;
    if (personal) patch.personal = personal;
    if (before.through !== after.through) patch.through = [after.through];
    return patch;
  };
}

function voteState(request) {
  if (!request?.voters) return null;
  const { id, p, mode, attacker, defender, voters, humans, locked, steps, timeout, fallback, answers } = request;
  return { id, p, mode, attacker, defender, voters, humans, locked, steps, timeout, fallback, answers: [...answers] };
}

function showVote(game, vote) {
  const pending = game.pendingBattle;
  if (!pending) return;
  if (pending.request?.id !== vote?.id) {
    pending.closeVote();
    pending.request = null;
  }
  if (!vote) return;
  const opening = !pending.request;
  const request = pending.request ||= {};
  Object.assign(request, vote, { answers: new Map(vote.answers) });
  if (opening && vote.voters.includes(game.localPid)) pending.openVote(request).catch(console.error);
  else if (pending.vote) pending.paintVote();
}

function battleState(battle) {
  if (!battle) return null;
  const { id, p, mode, attacker, defender, humans, tag, linked } = battle;
  const { net, shooterNet, orbitalNet, ...setup } = battle.setup;
  // Tactical scripts read the strategic map, flags, and victory conditions.
  // Only the campaign authority resumes strategic scripts and planning.
  const tacticalMap = snapshot => {
    if (!snapshot) return snapshot;
    const { storyLua, ai, story, scriptUI, screenText, log, ...map } = snapshot;
    return map;
  };
  const campaign = { ...setup.campaign, galaxy: tacticalMap(setup.campaign.galaxy) };
  if (campaign.orbital?.space) {
    const space = campaign.orbital.space;
    campaign.orbital = { ...campaign.orbital, space: { ...space, campaign: { ...space.campaign, galaxy: tacticalMap(space.campaign.galaxy) } } };
  }
  return copy({ id, p, mode, attacker, defender, humans, tag, linked, setup: { ...setup, campaign } });
}

// A queued unit has no id of its own. Its time left only runs down, and the queue only grows at its end, so the first
// queued unit of the same type with at least as much time left is the same one.
function keepQueued(previous, next) {
  const waiting = previous.slice();
  return next.map(item => {
    const at = waiting.findIndex(queued => queued.type === item.type && queued.left >= item.left);
    return at < 0 ? item : Object.assign(waiting.splice(at, 1)[0], item);
  });
}

const SNAP_FRAMES = 30;
// Updates arrive a few times a second, so the fleets in hyperspace fly on between them (CampaignReplica.glide). A small
// difference with the host is taken back gradually instead of in a jump.
function keepFlying(previousLeg, fleet) {
  const leg = fleet.leg;
  if (!leg) return;
  leg.hostFrames = leg.t ?? 0;
  if (previousLeg?.a === leg.a && previousLeg.b === leg.b && Math.abs(previousLeg.t - leg.hostFrames) < SNAP_FRAMES) placeOnLeg(fleet, previousLeg.t);
}

function placeOnLeg(fleet, frames) {
  const leg = fleet.leg;
  leg.t = frames;
  fleet.pos = leg.from.map((start, axis) => start + leg.dir[axis] * leg.speed * frames);
}

// Keep references held by selections, drag operations and loaded models. A full
// refresh must never turn a stale selection into an order for a different unit.
function reconcileGalaxy(game, snapshot, previousSnapshot) {
  const galaxy = game.galaxy;
  const records = new Map();
  const fleets = new Map();
  const remember = record => {
    if (record.nid) records.set(record.nid, record);
  };
  for (const fleet of galaxy.fleets) {
    if (fleet.nid) fleets.set(fleet.nid, fleet);
    fleet.units.forEach(remember);
  }
  for (const planet of galaxy.planets) {
    planet.garrison.forEach(remember);
    planet.groundStructures.forEach(remember);
    planet.orbitalStructures.forEach(remember);
  }
  const { log, displayFilters } = galaxy;
  const queues = galaxy.planets.map(planet => ({ ...planet.production }));
  const destroyed = galaxy.planets.map(planet => planet.destroyed);
  const restoreAdvisorState = keepAdvisorState(galaxy.players, snapshot.players, previousSnapshot?.players);
  applyGalaxy(galaxy, structuredClone(snapshot));
  restoreAdvisorState();
  galaxy.log = log;
  galaxy.displayFilters = displayFilters;
  const reuse = (previous, next) => {
    if (!previous) return next;
    for (const field of Object.keys(previous)) if (!Object.hasOwn(next, field) && field !== 'guiIndex') delete previous[field];
    return Object.assign(previous, next);
  };
  const restore = record => {
    const previous = records.get(record.nid);
    records.delete(record.nid);
    return reuse(previous, record);
  };
  galaxy.fleets = galaxy.fleets.map(fleet => {
    fleet.units = fleet.units.map(restore);
    const previous = fleets.get(fleet.nid);
    keepFlying(previous?.leg, fleet);
    return reuse(previous, fleet);
  });
  for (const planet of galaxy.planets) {
    planet.garrison = planet.garrison.map(restore);
    planet.groundStructures = planet.groundStructures.map(restore);
    planet.orbitalStructures = planet.orbitalStructures.map(restore);
    for (const kind of ['space', 'ground'])
      planet.production[kind] = keepQueued(queues[planet.index]?.[kind] || [], planet.production[kind]);
  }
  for (const record of records.values()) record.dead = true;
  followRevealCheat(game);
  stepVisibility(galaxy, game.me);
  game.syncFleetViews();
  for (const planet of galaxy.planets) if (planet.destroyed && !destroyed[planet.index]) game.planetDestroyed?.(planet);
  game.warnApproaching?.();
  game.popCapWarning?.();
}

export class CampaignAuthority {
  constructor(game, lock) {
    this.game = game;
    this.lock = lock;
    this.publisher = new CampaignPublisher((peer, message) => lock.tx(peer, message));
    for (const peer of lock.peers) this.publisher.connect(peer);
    this.next = 0;
  }

  receive(peer, message) {
    if (message.k === 'campaignSaveRequest') return this.save(peer, message);
    this.publisher.receive(peer, message, performance.now());
  }

  async save(peer, message) {
    const connection = this.publisher.connections.get(peer);
    if (!connection || !Number.isSafeInteger(message.id)) return;
    const reply = response => this.lock.tx(peer, { k: 'campaignSave', id: message.id, ...response });
    const now = performance.now();
    if (this.game.noSave || this.lock.resyncing || now - (connection.savedAt ?? -Infinity) < 30000)
      return reply({ error: 'The campaign cannot be saved right now. Try again shortly.' });
    connection.savedAt = now;
    try {
      this.game.ai?.goals?.finishSelections();
      const save = snapshot(this.game, String(message.name || '').slice(0, 64));
      const transfer = new CampaignPublisher((recipient, part) => reply({ part }));
      transfer.connect(peer);
      await transfer.publish(peer, save, now);
    } catch (error) {
      reply({ error: String(error.message || error) });
    }
  }

  commandResult(pid, command, result) {
    this.next = 0;
    if (result?.why) this.game.campaignEvents.add('sound', ['GUI_Bad_Sound'], { pid });
    if (result?.ok && result.type && ['build', 'cancel'].includes(command.c)) {
      const sound = command.c === 'build' ? 'SFXEvent_Build_Started' : 'SFXEvent_Build_Cancelled';
      this.game.campaignEvents.add('sound', [result.type.str(sound)], { pid });
    }
  }

  publish(now) {
    const { game, lock, publisher } = this;
    if (!lock.started || lock.resyncing || lock.closed) return;
    const current = game.mpBattles?.current;
    const transition = current?.id !== this.battle?.id || this.paused !== game.paused;
    if (!transition && now < this.next) return;
    this.next = now + (current || game.paused ? 500 : 200);
    const peers = lock.peers.filter(peer => !lock.gone.has(peer));
    const ready = peers.filter(peer => publisher.ready(peer, now));
    if (!peers.length) game.campaignEvents.pending.length = 0;
    if (!ready.length) return;
    if (current?.id !== this.battle?.id) this.battle = battleState(current);
    this.paused = game.paused;
    // Setup scripts may create units before the first tick. Publishing must
    // never advance the range reserved for the next simulation tick.
    stampIds(game.galaxy);
    const galaxy = copy(snapshotGalaxy(game.galaxy, { projection: true }));
    const common = {
      galaxy, tick: lock.tick, speed: game.speed, paused: game.paused, battle: this.battle,
      vote: copy(voteState(game.pendingBattle?.request)), scriptPauses: game.scriptPauses || 0,
      controlsLocked: !!game.controlsLocked, planetSelectionLocked: !!game.planetSelectionLocked,
      scrollLocked: !!game.scrollLocked, fleetCombine: game.fleetCombine !== false, shipRules: game.shipRules || null,
      players: game.setup.players.map(player => ({ faction: player.faction, left: !!player.left }))
    };
    const difference = sharedChanges();
    for (const peer of ready) {
      const pid = lock.playerOf.get(peer);
      const player = game.setup.players[pid];
      if (!player) continue;
      const events = game.campaignEvents.forPlayer(player, pid);
      const through = game.campaignEvents.sequence;
      const personal = copy({ story: storyView(game, pid), events });
      publisher.publish(peer, { common, through, personal }, now, difference).catch(console.error);
    }
    const delivered = Math.min(...peers.map(peer => publisher.connections.get(peer).delivered || 0));
    game.campaignEvents.pending = game.campaignEvents.pending.filter(event => event.id > delivered);
  }
}

export class CampaignReplica {
  constructor(game, lock) {
    this.game = game;
    this.lock = lock;
    this.lastEvent = 0;
    this.ready = new Promise(resolve => { this.loaded = resolve; });
    this.subscriber = new CampaignSubscriber(message => lock.tx(0, message), (state, previous) => this.apply(state, previous));
  }

  receive(peer, message) {
    if (peer !== 0 || this.lock.closed) return;
    if (message.k === 'campaignState') this.subscriber.receive(message);
    else if (message.k === 'campaignEnd') this.game.endCampaign(message.result);
    else if (message.k === 'campaignLoad') this.game.loadNextCampaign(message.setup);
    else if (message.k === 'campaignSave' && this.saving && message.id === this.saving.id) {
      if (message.error) this.saving.reject(new Error(message.error));
      else if (message.part) this.saving.reader.receive(message.part);
    }
  }

  // Flies the fleets in hyperspace on by this many game frames, until the next update places them.
  glide(frames) {
    for (const fleet of this.game.galaxy.fleets) {
      const leg = fleet.leg;
      if (!leg) continue;
      const end = legFrames(leg);
      leg.hostFrames = Math.min(end, (leg.hostFrames ?? leg.t ?? 0) + frames);
      const own = Math.min(end, (leg.t ?? 0) + frames);
      placeOnLeg(fleet, own + (leg.hostFrames - own) * Math.min(1, frames / 10));
    }
  }

  requestSave(name) {
    if (this.saving) return this.saving.promise;
    const id = this.saveId = (this.saveId || 0) + 1;
    const pending = this.saving = { id };
    pending.promise = new Promise((resolve, reject) => {
      pending.reject = reject;
      pending.timer = setTimeout(() => reject(new Error('Timed out waiting for the host save.')), 180000);
      pending.reader = new CampaignSubscriber(() => {}, save => {
        save.galaxy.view = this.game.viewSnap(this.game.view.x, this.game.view.y);
        save.summary.factions = [this.game.me];
        saveAdvisorState(this.game.galaxy.players, save.galaxy.players, this.game.me);
        resolve(withMultiplayer(this.game, save));
      });
      this.lock.tx(0, { k: 'campaignSaveRequest', id, name });
    }).finally(() => {
      clearTimeout(pending.timer);
      this.saving = null;
    });
    return pending.promise;
  }

  apply({ common: state, personal }, previous) {
    const { game, lock } = this;
    if (lock.closed || game.over) return;
    if (state.tick < lock.tick) throw new Error('Campaign clock went backwards');
    lock.tick = state.tick;
    game.speed = state.speed;
    if (game.paused !== state.paused) lock.applyPause(state.paused);
    for (const field of ['scriptPauses', 'controlsLocked', 'planetSelectionLocked', 'scrollLocked', 'fleetCombine', 'shipRules']) game[field] = state[field];
    state.players.forEach((player, index) => Object.assign(game.setup.players[index], player));
    game.localFaction = game.me = db.faction(game.setup.players[game.localPid]?.faction)?.name || game.me;
    if (state.galaxy !== previous?.common.galaxy) reconcileGalaxy(game, state.galaxy, previous?.common.galaxy);
    if (personal.story !== previous?.personal.story) applyStoryView(game, personal.story, name => db.type(name));
    for (const event of personal.events) {
      if (event.id <= this.lastEvent) continue;
      this.lastEvent = event.id;
      if (event.kind === 'autosave') announceAutosave(game, true);
      else presentCampaignEvent(game, event.kind, structuredClone(event.args));
    }
    showVote(game, state.vote);
    game.mpBattles.receiveBattle(state.battle);
    if (game.baseLayout?.open && !game.baseLayout.dragging) game.baseLayout.refresh();
    game.hudTimer = 0;
    this.loaded();
  }
}
