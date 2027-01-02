import { UNIT, SHOT, POINT, ABILITY, SpaceRecorder } from './spacerecord.js';
import { SpaceMirror } from './spacemirror.js';
import { plain, stepRecord } from './spacebattlehooks.js';
import { TacticalStream } from './tacticalstream.js';

// Worker records can contain method calls. Only allow presentation calls over the wire.
const effects = new Set([
  'world.onEvent', 'unit.playAnim', 'unit.restPose', 'speech.replace', 'speech.enqueue',
  'movies.play', 'movies.stop', 'ui.refresh', 'audio.play', 'audio.playAt', 'audio.playFor', 'audio.playFrom',
  'audio.setPlaylist', 'audio.stopMusic',
  ...'abilityFx attachFx deathClone endDetail endScriptEffect explosion flash floatText hit made scriptEffect shield shieldHit sound unitFlash'.split(' ').map(name => 'fx.' + name),
  ...('message unitNamed setEnvironmentIndex startCinematicRetreat retreatCameraStart retreatCameraFrame retreatCameraEnd retreatLine ' +
    'superweaponCamera showScreenText playScriptMovie stopScriptMovie toggleStorySummary storyCameraAxis cinematicCall ' +
    'tacticalReplacement superweaponHUDReset superweaponMusic superweaponTargetGone campaignWinner campaignFinished ' +
    'storyState storyGoalOpened storyGoalsChanged superweaponState retreatActive shipArrived').split(' ').map(name => 'game.' + name)
]);
export const allowed = event => Array.isArray(event) && Array.isArray(event[2]) && effects.has(event[0] + '.' + event[1]);

function mergeRows(cache, rows, width) {
  for (let offset = 0; offset < rows.length; offset += width) {
    const key = rows[offset] + ':' + rows[offset + 1];
    cache.set(key, Array.from(rows.subarray(offset, offset + width)));
  }
}

function trim(cache, live) {
  for (const [key, row] of cache) if (!live.has(row[0])) cache.delete(key);
}

// Keep a complete picture even when the worker only emitted changes since its last step.
export class SpaceState {
  constructor(ids) {
    this.ids = ids;
    this.spawns = new Map();
    this.props = new Map();
    this.points = new Map();
    this.abilities = new Map();
    this.projectiles = new Map();
    this.tick = 0;
  }

  update(record) {
    this.tick++;
    this.latest = record;
    if (record.roster) this.roster = record.roster;
    if (record.wrecks) this.wrecks = record.wrecks;
    for (const spawn of record.spawns) this.spawns.set(spawn.wid, spawn);
    for (const entry of record.props || []) this.props.set(entry[0], entry);
    for (const shot of record.fresh) this.projectiles.set(shot.id, shot);
    mergeRows(this.points, record.points, POINT);
    mergeRows(this.abilities, record.abilities, ABILITY);
  }

  available() {
    return !!this.latest;
  }

  capture() {
    const { units, shots, beams, sides, marks, players, queues, pads, teams, state, time } = this.latest;
    const live = new Set();
    for (let offset = 0; offset < units.length; offset += UNIT) live.add(units[offset]);
    trim(this.props, live);
    trim(this.points, live);
    trim(this.abilities, live);
    for (const id of this.spawns.keys()) if (!live.has(id)) this.spawns.delete(id);
    const flying = new Set();
    for (let offset = 0; offset < shots.length; offset += SHOT) flying.add(shots[offset]);
    for (const id of this.projectiles.keys()) if (!flying.has(id)) this.projectiles.delete(id);
    return {
      ids: this.ids, time, units: Array.from(units, value => Number.isFinite(value) ? value : null),
      shots: Array.from(shots), beams: beams || [], ...(sides ? { sides } : {}), ...(marks ? { marks } : {}), ...(this.wrecks ? { wrecks: this.wrecks } : {}), players, queues, pads, teams, state,
      props: [...this.props.values()], roster: this.roster || null,
      fresh: [...this.projectiles.values()], spawns: [...this.spawns.values()],
      points: [...this.points.values()].flat(), abilities: [...this.abilities.values()].flat()
    };
  }
}

// How far apart the host's updates are meant to come, in the battle's time, and how many may wait to be drawn.
const UPDATE_SPACING = 1 / 15,
  MOST_WAITING = 30;

// The updates wait in the mirror's queue and are drawn on its steady clock, a moment behind the host: drawn as they
// come, every bit of unevenness of the connection would show as ships that halt and jump.
function receiveSpace(game, mirror) {
  mirror.tick = UPDATE_SPACING;
  const page = new Map();
  for (const entity of [...game.world.units, ...game.world.squads]) {
    page.set(entity.id, entity);
    for (const fighter of entity.fighters || []) page.set(fighter.id, fighter);
  }
  return (state, events) => {
    if (page.size) {
      for (const [id, local] of state.ids) if (page.has(local)) mirror.match(id, page.get(local));
      page.clear();
    }
    const units = state.units.map(value => value === null ? NaN : value);
    const fresh = state.fresh.filter(shot => !mirror.shots.has(shot.id));
    mirror.queue.push({ ...state, units, fresh, events: events.filter(allowed) });
    mirror.arrivedAt = performance.now();
    if (mirror.queue.length > MOST_WAITING) mirror.catchUp();
  };
}

// A paired planetary battle advances both fronts on the same host clock.
// The space frame owns the render objects and the corresponding type registry.
export function orbitalView(game) {
  const { world, lock } = game;
  if (!lock.host) {
    const mirror = game.mirror = SpaceMirror.headless(game);
    return { apply: receiveSpace(game, mirror), order: command => mirror.ours(command) };
  }
  const ids = new Set();
  for (const entity of [...world.units, ...world.squads]) {
    ids.add(entity.id);
    for (const fighter of entity.fighters || []) ids.add(fighter.id);
  }
  const state = new SpaceState([...ids].map(id => [id, id]));
  const recorder = new SpaceRecorder(world);
  const events = [], spawns = [];
  const spawn = world.spawn.bind(world);
  world.spawn = (...args) => {
    const entity = spawn(...args);
    if (entity) spawns.push({
      wid: entity.id, type: entity.type.name, player: entity.player.id, x: entity.x, y: entity.y,
      heading: entity.heading || 0, fighters: entity.isSquad ? entity.fighters.map(fighter => fighter.id) : null
    });
    return entity;
  };
  const onEvent = world.onEvent;
  world.onEvent = (kind, data) => {
    if (kind !== 'gameover') events.push(['world', 'onEvent', [kind, plain(data)]]);
    onEvent?.(kind, data);
  };
  return {
    capture() {
      const { message } = stepRecord(world, recorder, spawns, events);
      state.update(message);
      lock.tacticalStream.record(message.events.map(event => ['orbit', event]));
      return structuredClone(state.capture());
    }
  };
}

export function networkSpace(game) {
  const { lock, mirror } = game;
  const view = new SpaceState(mirror.initialIds);
  view.order = command => mirror.ours(command);
  if (!lock.host) view.apply = receiveSpace(game, mirror);
  const stream = new TacticalStream(lock, view);
  if (lock.host) {
    stream.step = record => {
      view.update(record);
      // The full outcome contains the strategic save. Only the host applies it.
      // Guests need the report screen and a return path to the campaign.
      stream.record(record.events.filter(allowed).map(event =>
        event[0] === 'game' && event[1] === 'campaignFinished' ? ['game', 'campaignFinished', [{}]] : event
      ));
      stream.publish();
    };
  }
  return stream;
}
