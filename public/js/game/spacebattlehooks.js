import { sideRows } from './shieldsides.js';
import { World, Player, Team, Unit, Squad, directState } from './sim.js';
import { UNIT, SHOT, POINT, ABILITY, beamMessage } from './spacerecord.js';

const kept = new WeakSet();

export function plain(v, depth = 0, seen = new Set()) {
  if (v === null || v === undefined || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint' || kept.has(v)) return undefined;
  if (v instanceof World) return { $w: 1 };
  if (v instanceof Unit || v instanceof Squad) return { $u: v.id };
  if (v instanceof Player) return { $pl: v.id };
  if (v instanceof Team) return { $tm: v.id };
  if (v.isVector3 === true) return { $v: [v.x, v.y, v.z] };
  if (v.isColor === true) return { $c: v.getHex() };
  if (typeof v.str === 'function' && typeof v.name === 'string') return { $t: v.name };
  if (v.def && v.vx !== undefined && v.id) return { $p: v.id };
  if (ArrayBuffer.isView(v)) return Array.from(v);
  if (depth > 3 || seen.has(v)) return undefined;
  seen.add(v);
  if (Array.isArray(v)) return v.map(x => plain(x, depth + 1, seen));
  const o = {};
  for (const k in v) {
    const x = plain(v[k], depth + 1, seen);
    if (x !== undefined) o[k] = x;
  }
  return o;
}

// What starts for some may end for all, and a line for a player names that player.
const forAll = name => name === 'playFor' || name.startsWith('end') || name.startsWith('stop');

// audience: who a call is for when that is not everyone (World.audience), as a fourth part of the event
export function keeper(to, events, audience = () => null) {
  const call =
    name =>
    (...args) => {
      const event = [to, name, args.map(a => plain(a))],
        sides = audience();
      if (sides !== null && !forAll(name)) event.push(sides);
      events.push(event);
    };
  const p = new Proxy({}, { get: (t, k) => (typeof k === 'string' ? call(k) : undefined) });
  kept.add(p);
  return p;
}

export function guard(said, what, f) {
  try {
    return f();
  } catch (err) {
    const key = what + ': ' + String((err && err.message) || err);
    if (!said.has(key)) {
      said.add(key);
      console.error('space worker: ' + what + ' failed, the battle goes on', err);
    }
  }
}

const clonable = v => {
  try {
    structuredClone(v);
    return true;
  } catch {
    return false;
  }
};

export function send(post, message, transfer, said) {
  try {
    return post(message, transfer);
  } catch (err) {
    if (!err || err.name !== 'DataCloneError') throw err;
  }
  message.events = message.events.filter(e => {
    if (clonable(e)) return true;
    const key = 'event ' + e[0] + '.' + e[1];
    if (!said.has(key)) {
      said.add(key);
      console.error('space worker: dropped an event the page cannot receive:', e[0] + '.' + e[1]);
    }
    return false;
  });
  return post(message, transfer);
}

// What the page is told about a new unit. A fighter that left its squadron to take orders alone names the squadron.
export const spawnRow = entity => ({
  wid: entity.id,
  type: entity.type.name,
  player: entity.player.id,
  x: entity.x,
  y: entity.y,
  heading: entity.heading || 0,
  fighters: entity.isSquad ? entity.fighters.map(fighter => fighter.id) : null,
  ...(entity.partOf ? { partOf: entity.partOf.id, member: entity.fighters[0].member } : {})
});

// rowOf: what the page is told about a new unit, if not the usual
export function hookBattle(w, events, spawns, rowOf = () => null) {
  w.onEvent = (kind, data) => {
    events.push(['world', 'onEvent', [kind, plain(data)]]);
  };
  const spawn = w.spawn.bind(w);
  w.spawn = (...a) => {
    const en = spawn(...a);
    if (en) spawns.push(rowOf(en) || spawnRow(en));
    return en;
  };
  w.onParted = flight => spawns.push(spawnRow(flight));
  const play = Unit.prototype.playAnim;
  Unit.prototype.playAnim = function (kind, opts) {
    if (this.world === w) events.push(['unit', 'playAnim', [{ $u: this.id }, kind, plain(opts)]]);
    return play.call(this, kind, opts);
  };
  const rest = Unit.prototype.restPose;
  Unit.prototype.restPose = function () {
    if (this.world === w) events.push(['unit', 'restPose', [{ $u: this.id }]]);
    return rest.call(this);
  };
  return () => {
    Unit.prototype.playAnim = play;
    Unit.prototype.restPose = rest;
  };
}

export function stepRecord(w, rec, spawns, events) {
  rec.write();
  const wrecks = w.wrecksChanged ? w.wrecks : undefined;
  w.wrecksChanged = false;
  const units = rec.units.slice(0, rec.nUnits * UNIT),
    shots = rec.shots.slice(0, rec.nShots * SHOT),
    points = rec.points.slice(0, rec.nPoints * POINT),
    abilities = rec.abilities.slice(0, rec.nAbilities * ABILITY);
  return {
    message: {
      k: 'step',
      time: w.time,
      units,
      shots,
      points,
      abilities,
      sides: w.battleRules?.shieldSides ? sideRows(w.units, w.battleRules.shieldSideOutline) : undefined,
      marks: w.pilotAbilities ? w.pilotAbilities.rows() : undefined,
      wrecks,
      beams: w.beams.length ? w.beams.map(beamMessage) : undefined,
      players: rec.players,
      queues: rec.queues,
      pads: rec.pads,
      props: rec.props,
      teams: rec.teams,
      roster: rec.roster,
      state: rec.world_,
      fresh: rec.fresh.slice(),
      spawns: spawns.splice(0),
      events: events.splice(0)
    },
    transfer: [units.buffer, shots.buffer, points.buffer, abilities.buffer]
  };
}

export function applyDirect(w, id, m) {
  const find = id => {
    if (!id) return null;
    for (const u of w.units) if (u.id === id) return u;
    for (const q of w.squads) {
      if (q.id === id) return q;
      for (const f of q.fighters) if (f.id === id) return f;
    }
    return null;
  };
  const e = find(id);
  if (!e) return;
  if (!m) {
    e.direct = null;
    return;
  }
  if (e.dead || e.player !== w.viewer) return;
  if (!e.direct) {
    e.setOrder({ kind: 'idle' });
    e.direct = directState();
  }
  const D = e.direct,
    [turn, throttle, firing, tid, spot, x, y, z] = m;
  D.turn = turn;
  D.throttle = throttle;
  D.firing = !!firing;
  D.spot.x = x;
  D.spot.y = y;
  D.spot.z = z;
  if (tid) {
    if (D.tid !== tid || !D.target || D.target.dead) D.target = find(tid);
  } else D.target = spot ? D.spot : null;
  D.tid = tid;
}
