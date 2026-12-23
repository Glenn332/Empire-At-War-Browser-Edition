// The simulation's Starfighter methods (World, sim.js): flown craft, tracking shots, ion rules, sight lines and hull hits.
import { simRandom } from './simrandom.js';
import { meshHitNormal, solidOf } from './collmesh.js';
import { turnToward, sweepBox } from './projflight.js';
import { TRACK } from './sfordnance.js';
import { slipOf, throughSlip } from './sfslip.js';
import { hyperVoice } from './sfvoice.js';

export const worldMethods = ({ PROBE_CELL, NO_OBSTACLES, UNIT_CELL, UNIT_PAD, clamp, inJump, SIGHT_SLACK, HYPER, _p4, _ms0, _ms1, _msN, _msP, _ph, SF_ION_IMMUNE }) => {
  // Where on a ship hit as one hull (sfNoHp) a gun at (x, y) fires at. A ship's gun (`gun`, a hardpoint) picks a place
  // anywhere along it, across it and up and down it, and keeps it a few seconds (`time` is the battle's), so a ship's guns
  // spread their fire over the whole of their target; any other gun fires at the nearest part of it, give or take. Never
  // its middle alone: on the largest, that is out of reach.
  function hullAim(t, x, y, gun = null, time = 0) {
    const c = Math.cos(t.heading),
      s = Math.sin(t.heading),
      reach = t.hitA * 0.8;
    if (!gun) {
      const along = clamp((x - t.x) * c + (y - t.y) * s + (simRandom() - 0.5) * t.hitA * 0.4, -reach, reach);
      return { x: t.x + c * along, y: t.y + s * along, z: t.z + (t.hitZ || 0) };
    }
    let k = gun.sfHullAim;
    if (!k || k.t !== t || time >= k.until)
      k = gun.sfHullAim = {
        t,
        along: (simRandom() * 2 - 1) * reach,
        side: (simRandom() - 0.5) * (t.hitB || 0),
        up: (simRandom() - 0.5) * (t.hitC || 0),
        until: time + 3 + simRandom() * 4
      };
    return { x: t.x + c * k.along - s * k.side, y: t.y + s * k.along + c * k.side, z: t.z + (t.hitZ || 0) + k.up };
  }

  return {
  startHyperOut(u) {
    if (u.dead || u.hyper || u.isSquad) return;
    u.hyper = { f: HYPER.frames, tx: u.x, ty: u.y, h: u.heading, shown: true, out: true };
    // (over a planet it flies away: sflandraid.js)
    if (this.sfLand) {
      Object.assign(u.hyper, { fly: u.speed || 120, climb: u.pitch || 0, dark: 0 });
      return;
    }
    // (the sound comes with the leap, seconds from now: hyperSound. A slipspace passage opens now, and is heard now)
    if (slipOf(u)) this.hyperSound(u);
  },

  // The sound of a ship's jump, called as an arriving one shows and as a departing one leaps (updateHyper, so a joined
  // page plays it too). A squadron's is its leader's. The longer the ship, the deeper it is and the further it is heard.
  hyperSound(u) {
    const out = u.hyper.out,
      F = u.player?.faction;
    u.hyper.heard = true;
    if (u.isFighter && u.squad && u.squad.fighters.find(f => !f.dead) !== u) return;
    // (the pilot's own arrival is played as they leave the tunnel: sfflightfeel.js)
    if (!out && u.id === this.possessedEntityId) return;
    if (!this.audible(u.x, u.y, u.player)) return;
    const name = out ? F?.str('SFXEvent_Leave_To_Hyperspace') || 'Unit_Ship_Hyperspace_Exit' : F?.str('SFXEvent_Arrive_From_Hyperspace') || 'Unit_Ship_Hyperspace_Enter';
    this.audio.playAt(u.player, name, u.x, u.y, null, { z: u.z, ...(slipOf(u) ? null : hyperVoice(u)) });
  },

  // The ships, stations and rocks (obstacleGrid) filed in the cell that holds (x, y).
  obstaclesNear(x, y) {
    return this.obstacleGrid?.get(Math.floor(x / PROBE_CELL) * 65536 + Math.floor(y / PROBE_CELL)) || NO_OBSTACLES;
  },

  isPossessed(u) {
    if (!u) return false;
    return !!this.possessedIds?.has(u.id) || (this.possessedEntityId > 0 && u.id === this.possessedEntityId);
  },

  setPossessed(player, entityId) {
    const pid = player?.id ?? 0;
    if (entityId) this.possessedByPlayer.set(pid, entityId);
    else this.possessedByPlayer.delete(pid);
    this.possessedIds.clear();
    for (const eid of this.possessedByPlayer.values()) if (eid) this.possessedIds.add(eid);
    if (!this.viewer || !player || player === this.viewer) {
      this.possessedEntityId = entityId || 0;
    }
  },

  clearPossessedEntity(entityId) {
    if (!entityId) return;
    for (const [pid, eid] of this.possessedByPlayer) {
      if (eid === entityId) this.possessedByPlayer.delete(pid);
    }
    this.possessedIds.delete(entityId);
    if (this.possessedEntityId === entityId) this.possessedEntityId = 0;
  },

  // A pilot whose craft was destroyed takes the wingman `next` (World.kill).
  handOverTo(pilot, next) {
    // (a wingman outside the battlefield comes back in first, turned toward its middle, so the pilot does not take over a
    // craft already counting down to its loss)
    if (this.starfighterMode && !next.hyper) {
      const m = 300,
        x = clamp(next.x, this.min.x + m, this.max.x - m),
        y = clamp(next.y, this.min.y + m, this.max.y - m);
      if (x !== next.x || y !== next.y) {
        next.x = x;
        next.y = y;
        next.heading = Math.atan2((this.min.y + this.max.y) / 2 - y, (this.min.x + this.max.x) / 2 - x);
        next.syncObj();
      }
    }
    next.sfPiloted = true;
    this.setPossessed(pilot, next.id);
    if (next.fstate) {
      next.fstate.quat = null;
      next.fstate.rotVelYaw = 0;
      next.fstate.rotVelPitch = 0;
      next.fstate.rotVelRoll = 0;
      next.fstate.boostBlend = 0;
      next.fstate.turnBank = 0;
      next.fstate.torpCd = 0;
      next.fstate.prevSFoils = undefined;
    }
  },

  // The wingmen pilots take over once PILOT_HANDOVER_S has passed: the squadron's first craft still flying, unless the
  // pilot has taken another craft since.
  pilotHandoverDue() {
    const list = this.pilotHandovers;
    for (let i = list.length - 1; i >= 0; i--) {
      const h = list[i];
      if (this.time < h.at) continue;
      list.splice(i, 1);
      const next = h.sq.fighters?.find(f => !f.dead);
      // (not to a pilot who left meanwhile: their seat is an AI pilot's now)
      if (next && h.pilot.human && !this.possessedByPlayer.get(h.pilot.id) && !this.isPossessed(next)) this.handOverTo(h.pilot, next);
    }
  },

  // Whether `u` is a starfighter in a Starfighter mode. (A joined pilot's page works out hits with its mode set aside,
  // sfnet.js withoutMode, and they follow the same rules there.)
  sfFighter(u) {
    return !!(u.isFighter && (this.starfighterMode || this.sfModeAside));
  },

  // A starfighter cannot be ioned again while an ion effect lasts or for SF_ION_IMMUNE seconds after it. (One shot can
  // both drain its power and stun it: both count, as they come in the same step.)
  ionImmune(u) {
    return this.time < (u.sfIonSafe || 0) && u.sfIonAt !== this.time;
  },

  noteIon(u, until) {
    u.sfIonAt = this.time;
    u.sfIonSafe = Math.max(u.sfIonSafe || 0, until + SF_ION_IMMUNE);
  },

  // Whether `u` is inside field `f`.
  inField(f, u) {
    const dx = u.x - f.x,
      dy = u.y - f.y,
      d2 = dx * dx + dy * dy,
      r2 = f.r * f.r;
    if (d2 > r2) return false;
    if (!this.starfighterMode || !(f.h > 0)) return true;
    const dz = ((u.z || 0) - f.z) / f.h;
    return d2 / r2 + dz * dz <= 1;
  },

  // A starfighter's missile (sfordnance.js TRACK): it steers at the one craft or ship it is tracking while that stays in
  // its small cone, and with none looks for one ahead of it now and then.
  trackStep(p, dt) {
    const T = p.track;
    let t = T.t;
    if (t && (t.dead || inJump(t) || this.jammed(t))) t = T.t = null;
    if (!t) {
      if (this.time < T.next) return;
      T.next = this.time + TRACK.every;
      if (!(t = T.t = this.trackFind(p))) return;
    }
    const dx = t.x - p.x,
      dy = t.y - p.y,
      dz = (t.z || 0) - p.z,
      d = Math.hypot(dx, dy, dz) || 1;
    if (dx * p.vx + dy * p.vy + dz * p.vz < TRACK.cone * d * p.speed) {
      T.t = null;
      T.next = this.time + TRACK.every;
      return;
    }
    const il = 1 / p.speed;
    turnToward(_p4, p.vx * il, p.vy * il, p.vz * il, dx / d, dy / d, dz / d, TRACK.turn * dt);
    p.vx = _p4.x * p.speed;
    p.vy = _p4.y * p.speed;
    p.vz = _p4.z * p.speed;
  },

  // The enemy craft or ship in missile p's cone, within TRACK.scan, nearest its line: only the unit grid's cells ahead.
  trackFind(p) {
    const units = this.units,
      ug = this.unitGrid,
      il = 1 / p.speed,
      ux = p.vx * il,
      uy = p.vy * il,
      uz = p.vz * il,
      half = TRACK.scan / 2;
    let best = null,
      bc = TRACK.cone;
    const take = o => {
      if (o.dead || inJump(o) || !o.targetableUnit || o.player.id < 0 || o.player.team === p.team || o.isPad) return;
      // (an AI pilot's missile takes a pilot only if it was fired at the pilot: so it is one of the few an AI may fire
      // at a pilot at a time, World.launch)
      if (o !== p.target && this.isPossessed(o) && !(p.from && this.isPossessed(p.from))) return;
      const dx = o.x - p.x,
        dy = o.y - p.y,
        dz = (o.z || 0) - p.z,
        d = Math.hypot(dx, dy, dz);
      if (!(d > 1) || d > TRACK.scan) return;
      const c = (dx * ux + dy * uy + dz * uz) / d;
      if (c > bc && !this.jammed(o)) {
        bc = c;
        best = o;
      }
    };
    if (!ug || this.unitGridN > units.length) {
      for (const o of units) take(o);
      return best;
    }
    const mx = p.x + ux * half,
      my = p.y + uy * half,
      pad = half + UNIT_PAD,
      x0 = Math.max(this.unitGridCells.minX, Math.floor((mx - pad) / UNIT_CELL)),
      x1 = Math.min(this.unitGridCells.maxX, Math.floor((mx + pad) / UNIT_CELL)),
      y0 = Math.max(this.unitGridCells.minY, Math.floor((my - pad) / UNIT_CELL)),
      y1 = Math.min(this.unitGridCells.maxY, Math.floor((my + pad) / UNIT_CELL));
    for (let ix = x0; ix <= x1; ix++)
      for (let iy = y0; iy <= y1; iy++) {
        const l = ug.get(ix * 65536 + iy);
        if (l) for (const o of l) take(o);
      }
    for (let i = this.unitGridN; i < units.length; i++) take(units[i]);
    return best;
  },

  // A Starfighter hero's self-heal: a heal that applies only to its own type (Wedge_Antilles_Rogue_Xwing_Self_Heal). It
  // heals the craft itself, at most half its hull over its life.
  sfSelfHeal(u, h) {
    return !!this.starfighterMode && h.types.length === 1 && !h.cats.length && h.types[0] === u.type.name.toUpperCase();
  },

  updateSelfHeal(u, dt, h) {
    if ((h.timer -= dt) > 0) return;
    h.timer = h.interval;
    const room = Math.min(u.maxHealth * 0.5 - (u.sfSelfHealed || 0), u.maxHealth - u.health);
    if (room <= 0) return;
    const add = Math.min(room, Math.max(0, u.maxHealth * h.percent + h.amount));
    u.health += add;
    u.sfSelfHealed = (u.sfSelfHealed || 0) + add;
    if (add > 0) this.showHealFeedback(u, h.ownerLook);
  },

  // Where ships are not mended (sfmode.js MODE_RULES shipRepair): a heal of ship `u`'s that reaches others and is not for
  // craft, or that mends itself. Repair of craft stays.
  sfNoRepair(h, u) {
    if (!this.starfighterMode || this.starfighterMode.rules.shipRepair) return false;
    return h.range > 0 ? !h.cats.some(c => c === 'FIGHTER' || c === 'BOMBER') : !u.isFighter;
  },

  // Where a shot from (x, y, z) at a ship hit as one hull (sfNoHp) is aimed: somewhere along it (hullAim), where the shot
  // would meet it. That is along its box, and a wedge or a ship with gaps does not fill its box, so a place the shot
  // would pass, or one outside the arc of the hardpoint firing it, is no good: then it is the ship's middle or one of
  // its hardpoints (what makes it a target, bearsFrom).
  // `gun` is the ship's hardpoint firing, which keeps its place on the hull a while (hullAim).
  hullAimAt(shooter, hp, target, x, y, z, gun = null) {
    const arc = hp ? this.arcOf(shooter, hp) : null,
      mesh = !!(target.coll || target.hpColl),
      past = target.hitReach || Math.hypot(target.hitA, target.hitB || 0);
    const bears = p => !arc || this.inArc(arc, p.x, p.y, p.z);
    const meets = p => {
      if (!mesh) return true;
      const dx = p.x - x,
        dy = p.y - y,
        dz = p.z - z,
        k = 1 + past / (Math.hypot(dx, dy, dz) || 1);
      return this.meshStep(target, x, y, z, x + dx * k, y + dy * k, z + dz * k) >= 0;
    };
    const first = hullAim(target, x, y, gun, this.time);
    let backup = null;
    const good = p => {
      if (!bears(p)) return false;
      backup ||= p;
      return meets(p);
    };
    if (good(first)) return first;
    // (a place the gun kept that it cannot hit now is given up for another)
    if (gun) gun.sfHullAim = null;
    const again = hullAim(target, x, y, gun, this.time);
    if (good(again)) return again;
    const mid = { x: target.x, y: target.y, z: target.z || 0 };
    if (good(mid)) return mid;
    const hps = target.hardpoints || [],
      from = hps.length ? Math.floor(simRandom() * hps.length) : 0;
    for (let i = 0; i < hps.length; i++) {
      const h = hps[(from + i) % hps.length];
      if (!h.alive) continue;
      h.worldPos(_ph);
      const p = { x: _ph.x, y: _ph.y, z: _ph.z };
      if (good(p)) return p;
    }
    return backup || first;
  },

  // Whether another non-fighter ship's hull lies across the line from a fleet ship's gun at (x, y, z) to its target.
  // (the ships far to one side of the line, by where they were at the step's first look (sightPlaces), are passed over
  // without looking at them)
  sfSightBlocked(u, T, x, y, z) {
    if (!T || u.isFighter) return false;
    // (a hill between them; from just off the gun to just short of the target)
    const land = this.sfLand;
    if (land) {
      const tz = (T.z || 0) + (T.isFighter ? 0 : (T.hitZ || 0)),
        at = k => [x + (T.x - x) * k, y + (T.y - y) * k, z + (tz - z) * k];
      if (land.hit(...at(0.04), ...at(0.95)) >= 0) return true;
    }
    const ships = this.starfighterMode.flightObstacles?.();
    if (!ships || !ships.length) return false;
    const S = this._sight && this._sight.list === ships && this._sight.at === this.time ? this._sight : this.sightPlaces(ships),
      P = S.p;
    const tx = T.x,
      ty = T.y,
      tz = T.z || 0;
    const minX = Math.min(x, tx),
      maxX = Math.max(x, tx),
      minY = Math.min(y, ty),
      maxY = Math.max(y, ty);
    for (let i = 0, j = 0; i < ships.length; i++, j += 3) {
      const far = P[j + 2];
      if (P[j] + far < minX || P[j] - far > maxX || P[j + 1] + far < minY || P[j + 1] - far > maxY) continue;
      const o = ships[i];
      if (o === u || o === T || o.dead || !o.hitA) continue;
      const reach = o.hitReach || Math.hypot(o.hitA, o.hitB);
      if (o.x + reach < minX || o.x - reach > maxX || o.y + reach < minY || o.y - reach > maxY) continue;
      const h = o.heading || 0,
        c = Math.cos(h),
        s = Math.sin(h);
      const bx = o.x + c * (o.hitF || 0) - s * (o.hitL || 0),
        by = o.y + s * (o.hitF || 0) + c * (o.hitL || 0);
      // The far end stops short of the target, so a hit box that reaches round it does not count.
      const t = sweepBox(x, y, z, x + (tx - x) * 0.96, y + (ty - y) * 0.96, z + (tz - z) * 0.96, bx, by, o.z + (o.hitZ || 0), h, o.hitA, o.hitB, o.hitC || o.hitB);
      if (t >= 0) return true;
    }
    return false;
  },

  // Where each of the step's flight obstacles is, and the most its hull reaches (as makeHitGrid has it) and SIGHT_SLACK
  // beyond: x, y and that reach, three numbers a ship.
  sightPlaces(ships) {
    const S = (this._sight ||= { list: null, at: NaN, p: new Float64Array(0) });
    S.list = ships;
    S.at = this.time;
    if (S.p.length < ships.length * 3) S.p = new Float64Array(ships.length * 6);
    const P = S.p;
    for (let i = 0, j = 0; i < ships.length; i++, j += 3) {
      const o = ships[i];
      P[j] = o.x;
      P[j + 1] = o.y;
      P[j + 2] = Math.max(o.hitReach || 0, Math.hypot(o.hitA, o.hitB) + Math.abs(o.hitF || 0) + Math.abs(o.hitL || 0)) + SIGHT_SLACK;
    }
    return S;
  },

  // News for the pilot who is flying `u`: their shot hit something, or they were hit or fired a torpedo. It is an event
  // for this page's own pilot. A host-run battle also sends it to the pilot's page (sfnet.js).
  pilotNote(u, kind, data) {
    if (u.id === this.possessedEntityId) this.onEvent?.(kind, data);
  },

  // The square the step's shots are in, with room for how far each can fly in it.
  shotsReach() {
    const b = (this._shotsReach ||= { x0: 0, y0: 0, x1: 0, y1: 0 });
    b.x0 = b.y0 = Infinity;
    b.x1 = b.y1 = -Infinity;
    for (const p of this.projectiles) {
      const room = 200 + 0.1 * Math.max(p.speed || 0, Math.hypot(p.vx || 0, p.vy || 0));
      b.x0 = Math.min(b.x0, p.x - room);
      b.y0 = Math.min(b.y0, p.y - room);
      b.x1 = Math.max(b.x1, p.x + room);
      b.y1 = Math.max(b.y1, p.y + room);
    }
    return b;
  },

  // The places in `friends` of each team's ships (by hitTeams), ordered by x, and how far the farthest-reaching of them
  // reaches: a shot looks only at its own side's ships within that reach of it in x (shotStrike).
  sortFriendHitters(friends, teamCount) {
    const H = this.hitNumbers,
      byTeam = (this._friendByTeam ||= []),
      reach = (this._friendReach ||= []);
    this._friendsNear ||= [];
    for (let t = 0; t < teamCount; t++) {
      if (byTeam[t]) byTeam[t].length = 0;
      else byTeam[t] = [];
      reach[t] = 0;
    }
    for (let k = 0; k < friends.length; k++) {
      const index = friends[k],
        t = H.ownList[index];
      byTeam[t].push(k);
      if (H.reach[index] > reach[t]) reach[t] = H.reach[index];
    }
    const X = H.x,
      byX = (a, b) => X[friends[a]] - X[friends[b]] || a - b;
    for (let t = 0; t < teamCount; t++) if (byTeam[t].length > 1) byTeam[t].sort(byX);
  },

  // Exact 3D triangle mesh raycast against visible render geometry (`shapeOf`) + collision mesh + attached hardpoint meshes,
  // returning normalized hit fraction t in [0, 1] (or -1) and writing the outward world-space surface normal to `outNormal`.
  meshStepNormal(o, x0, y0, z0, x1, y1, z1, outNormal, whole = false) {
    if (o.hyper && !whole && slipOf(o)) return throughSlip(o, x0, y0, z0, x1, y1, z1, (...step) => this.meshStepNormal(o, ...step, outNormal, true));
    const mesh = (o._shape !== undefined ? o._shape : (o._shape = o.rawModel ? solidOf(o.rawModel) : null)) || o.coll;
    const parts = o.hpShapeColl || o.hpColl;
    if (!mesh && !parts) return -1;
    if (o.sfInv) return this.sceneryStepNormal(o, mesh, x0, y0, z0, x1, y1, z1, outNormal);
    const k = 1 / (o.scale || 1),
      a = -((o.heading || 0) + Math.PI / 2),
      c = Math.cos(a),
      s = Math.sin(a);
    const P = o.pitch || 0,
      R = o.roll || 0,
      cp = Math.cos(P),
      sp = Math.sin(P),
      cr = Math.cos(-R),
      sr = Math.sin(-R);
    const to = (x, y, z, out) => {
      x -= o.x;
      y -= o.y;
      z -= o.z || 0;
      let X = x * c - y * s,
        Y = x * s + y * c,
        Z = z;
      if (P) {
        const y2 = Y * cp - Z * sp,
          z2 = Y * sp + Z * cp;
        Y = y2;
        Z = z2;
      }
      if (R) {
        const x2 = X * cr + Z * sr,
          z2 = -X * sr + Z * cr;
        X = x2;
        Z = z2;
      }
      out.x = X * k;
      out.y = Y * k;
      out.z = Z * k;
      return out;
    };
    const A = to(x0, y0, z0, _ms0),
      B = to(x1, y1, z1, _ms1);
    const localN = _msN;
    localN.x = localN.y = 0;
    localN.z = 1;
    let best = mesh ? meshHitNormal(mesh, A.x, A.y, A.z, B.x - A.x, B.y - A.y, B.z - A.z, localN) : -1;
    let bestNx = localN.x,
      bestNy = localN.y,
      bestNz = localN.z;
    if (parts) {
      const partN = _msP;
      partN.x = partN.y = 0;
      partN.z = 1;
      for (const part of parts) {
        if (!part.hp.alive && part.hp.destroyable) continue;
        const e = part.inv,
          ax = e[0] * A.x + e[4] * A.y + e[8] * A.z + e[12],
          ay = e[1] * A.x + e[5] * A.y + e[9] * A.z + e[13],
          az = e[2] * A.x + e[6] * A.y + e[10] * A.z + e[14],
          bx = e[0] * B.x + e[4] * B.y + e[8] * B.z + e[12],
          by = e[1] * B.x + e[5] * B.y + e[9] * B.z + e[13],
          bz = e[2] * B.x + e[6] * B.y + e[10] * B.z + e[14];
        const t = meshHitNormal(part.coll, ax, ay, az, bx - ax, by - ay, bz - az, partN);
        if (t >= 0 && (best < 0 || t < best)) {
          best = t;
          // Transform part-local normal back into parent obstacle local space via transpose of inv rotation.
          const lx = e[0] * partN.x + e[1] * partN.y + e[2] * partN.z,
            ly = e[4] * partN.x + e[5] * partN.y + e[6] * partN.z,
            lz = e[8] * partN.x + e[9] * partN.y + e[10] * partN.z;
          const ll = Math.hypot(lx, ly, lz) || 1;
          bestNx = lx / ll;
          bestNy = ly / ll;
          bestNz = lz / ll;
        }
      }
    }
    if (best < 0) return -1;
    if (outNormal) {
      // Transform normal from obstacle local space back to world space (inverse of roll -> pitch -> heading).
      let nx = bestNx,
        ny = bestNy,
        nz = bestNz;
      if (R) {
        const cr2 = Math.cos(R),
          sr2 = Math.sin(R);
        const x2 = nx * cr2 + nz * sr2,
          z2 = -nx * sr2 + nz * cr2;
        nx = x2;
        nz = z2;
      }
      if (P) {
        const cp2 = Math.cos(-P),
          sp2 = Math.sin(-P);
        const y2 = ny * cp2 - nz * sp2,
          z2 = ny * sp2 + nz * cp2;
        ny = y2;
        nz = z2;
      }
      const ic = Math.cos(-a),
        is = Math.sin(-a);
      outNormal.x = nx * ic - ny * is;
      outNormal.y = nx * is + ny * ic;
      outNormal.z = nz;
    }
    return best;
  },

  // meshStepNormal for a decoration (main.js placeScenery): its placed transform's inverse takes a step into its model's
  // space, and the transpose of that rotation brings a normal back out.
  sceneryStepNormal(o, mesh, x0, y0, z0, x1, y1, z1, outNormal) {
    if (!mesh) return -1;
    const e = o.sfInv,
      ax = e[0] * x0 + e[4] * y0 + e[8] * z0 + e[12],
      ay = e[1] * x0 + e[5] * y0 + e[9] * z0 + e[13],
      az = e[2] * x0 + e[6] * y0 + e[10] * z0 + e[14],
      bx = e[0] * x1 + e[4] * y1 + e[8] * z1 + e[12],
      by = e[1] * x1 + e[5] * y1 + e[9] * z1 + e[13],
      bz = e[2] * x1 + e[6] * y1 + e[10] * z1 + e[14];
    const n = _msN;
    n.x = n.y = 0;
    n.z = 1;
    const t = meshHitNormal(mesh, ax, ay, az, bx - ax, by - ay, bz - az, n);
    if (t >= 0 && outNormal) {
      const wx = e[0] * n.x + e[1] * n.y + e[2] * n.z,
        wy = e[4] * n.x + e[5] * n.y + e[6] * n.z,
        wz = e[8] * n.x + e[9] * n.y + e[10] * n.z,
        l = Math.hypot(wx, wy, wz) || 1;
      outNormal.x = wx / l;
      outNormal.y = wy / l;
      outNormal.z = wz / l;
    }
    return t;
  }
  };
};
