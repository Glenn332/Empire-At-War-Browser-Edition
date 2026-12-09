import { World, Player, Team, Unit, Squad, directState } from './sim.js';
import { UNIT, SHOT, POINT, ABILITY, beamMessage } from './spacerecord.js';
import { sbfLog } from './sflog.js';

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

export function keeper(to, events) {
  const call =
    name =>
    (...args) => {
      events.push([to, name, args.map(a => plain(a))]);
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

export function hookBattle(w, events, spawns) {
  w.onEvent = (kind, data) => {
    events.push(['world', 'onEvent', [kind, plain(data)]]);
  };
  const spawn = w.spawn.bind(w);
  w.spawn = (...a) => {
    const en = spawn(...a);
    if (en)
      spawns.push({
        wid: en.id,
        type: en.type.name,
        player: en.player.id,
        x: en.x,
        y: en.y,
        heading: en.heading || 0,
        fighters: en.isSquad ? en.fighters.map(f => f.id) : null
      });
    return en;
  };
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

export function encodeDirectState(e, D, idOf = x => x?.id) {
  const id = idOf(e);
  if (id === undefined || id === null) return null;
  if (!D) return { id, m: null };
  const t = D.target,
    tid = t && t !== D.spot ? idOf(t) || 0 : 0,
    hpIdx = t && D.targetHp && Array.isArray(t.hardpoints) ? t.hardpoints.indexOf(D.targetHp) : -1;
  const q = v => Math.round((v || 0) * 100) / 100;
  const m = [
    q(D.turn),
    q(D.throttle),
    D.firing ? 1 : 0,
    tid,
    t && !tid ? 1 : 0,
    Math.round(D.spot.x || 0),
    Math.round(D.spot.y || 0),
    Math.round(D.spot.z || 0),
    q(D.pitch),
    q(D.roll),
    D.boost ? 1 : 0,
    D.sFoils === false ? 0 : 1,
    D.battlefront ? 1 : 0,
    hpIdx,
    D.wingmanMode || 0,
    D.wingmanSpacing ?? 1,
    D.level ? 1 : 0,
    D.wingmanFormation ?? 1,
    D.fireTorp ? 1 : 0,
    D.torpDumbfire ? 1 : 0,
    D.heroAbility ? 1 : 0,
    q(D.altCharge ?? 1)
  ];
  return { id, m };
}

export function applyDirect(w, id, m, actor = null) {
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
  // (a command from a player touches only that player's craft; with none, steering is the viewer's, as upstream)
  if (actor && e.player !== actor) return;
  if (!m) {
    if (e.direct?.battlefront) sbfLog('Worker', `released direct control on entity ${e.id}`);
    e.direct = null;
    if (w.setPossessed && e.player) w.setPossessed(e.player, 0);
    else if (w.possessedEntityId === e.id || (e.isSquad && e.fighters.some(f => f.id === w.possessedEntityId))) {
      w.possessedEntityId = 0;
    }
    return;
  }
  if (e.dead || (!actor && e.player !== w.viewer)) return;
  if (!e.direct) {
    e.setOrder({ kind: 'idle' });
    e.direct = directState();
    if (m[12]) {
      sbfLog('Worker', `attached Battlefront 6DoF control to entity ${e.id}`);
      const lead = e.isSquad ? e.fighters.find(f => !f.dead) : e;
      // Flying it makes the craft this player's on every peer at once (the page asks through bfSteer, never directly).
      if (lead && actor) {
        lead.sfPiloted = true;
        w.setPossessed?.(actor, lead.id);
      }
      if (lead) {
        lead.roll = 0;
        lead.pitch = 0;
        if (lead.fstate) {
          lead.fstate.quat = null;
          lead.fstate.manualRoll = 0;
          lead.fstate.battlefrontRoll = 0;
          lead.fstate.rotVelYaw = 0;
          lead.fstate.rotVelPitch = 0;
          lead.fstate.rotVelRoll = 0;
        }
      }
    }
  }
  const D = e.direct,
    [turn, throttle, firing, tid, spot, x, y, z, pitch = 0, roll = 0, boost = 0, sFoils = 1, battlefront = 0, hpIdx = -1, wingmanMode = 0, wingmanSpacing = 1, level = 0, wingmanFormation = 1, fireTorp = 0, torpDumbfire = 0, heroAbility = 0, altCharge = 1] = m;
  D.turn = turn;
  D.throttle = throttle;
  D.pitch = pitch;
  D.roll = roll;
  D.boost = !!boost;
  D.sFoils = !!sFoils;
  D.battlefront = !!battlefront;
  D.wingmanMode = wingmanMode | 0;
  D.wingmanSpacing = wingmanSpacing | 0;
  D.wingmanFormation = wingmanFormation | 0;
  D.level = !!level;
  D.firing = !!firing;
  D.fireTorp = !!fireTorp;
  D.torpDumbfire = !!torpDumbfire;
  D.heroAbility = !!heroAbility;
  D.altCharge = altCharge;
  D.spot.x = x;
  D.spot.y = y;
  D.spot.z = z;
  if (tid) {
    if (D.tid !== tid || !D.target || D.target.dead) D.target = find(tid);
    D.targetHp = D.target && hpIdx >= 0 && D.target.hardpoints ? D.target.hardpoints[hpIdx] || null : null;
  } else {
    D.target = spot ? D.spot : null;
    D.targetHp = null;
  }
  D.tid = tid;
}
