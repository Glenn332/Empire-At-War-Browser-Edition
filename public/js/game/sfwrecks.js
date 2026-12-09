// Fleet Battle wrecks: a ship of the fleets lost in the battle, capital ship or smaller, leaves its wreck where it went.
// The wreck drifts on, slowing, and falls away below the battle, burning all over, until it is gone far below (or breaks
// up above a ship or the planet in its way, as the ships of a corvette push do: sfpush.js fallEnd); shots and craft hit
// it as they would the ship, nothing can target or hurt it, and the lane ships climb over or dive under one in their
// way. A battle keeps at most WRECKS_MOST: when one more comes, the oldest breaks up. Command ships and dreadnoughts leave none (they break up
// completely). Methods of StarfighterMode (mixed in by sfmode.js); `this` is the mode. The host decides: a joined page
// is sent the wreck as a neutral ship with its marks.
import { simRandom } from './simrandom.js';

export const WRECKS_MOST = 6;
const NEVER = new Set(['command', 'dreadnought']);
const DRIFT = 0.25, // the share of its speed a wreck keeps
  SLOWS = 90, // and it loses most of that over about this long (s)
  FALL = 2, // how fast it gathers speed falling (units a second, each second),
  FALL_MOST = 60, // up to this
  SPIN = 0.012, // how fast it rolls over (radians a second), at most
  LOOK = 7, // how many seconds ahead a lane ship looks for a wreck in its way
  GONE_BLASTS = 6; // the blasts a wreck breaks up in

export const wreckMethods = {
  // Whether ship u, lost now, leaves a wreck.
  leavesWreck(u) {
    if (this.kind !== 'bf2_fleet_battle' || this.world.winner || u.isFighter || u.isSquad || u.sfWreck || u.sfNoWreck || !(u.hitA > 0)) return false;
    if (!u.sfSlot && !u.sfFocus && !u.sfRoamer) return false;
    return !NEVER.has(u.sfSlot?.cls);
  },

  // The wreck of ship u, just lost.
  bf2Wreck(u) {
    const w = this.world,
      o = w.spawn(u.type, w.neutral, u.x, u.y, u.heading || 0);
    if (!o || o.isSquad) return null;
    const v = (u.speed || 0) * DRIFT;
    o.z = u.z || 0;
    // (it heels over and dips its nose as it goes dead: no ship under way looks like that)
    o.pitch = (u.pitch || 0) - 0.06 - 0.06 * simRandom();
    o.roll = (u.roll || 0) + (simRandom() < 0.5 ? -1 : 1) * (0.25 + 0.15 * simRandom());
    o.noGarrison = true;
    o.sfInvincible = true;
    o.sfNoHp = true;
    o.sfSince = this.time;
    o.sfWear = [1, 1, 1];
    o.sfScar = u.sfScar; // (still burning where it was struck)
    // (a ship lost in a push goes the way it was being shoved: sfpush.js)
    const pushed = u.sfFlight?.push;
    o.sfWreck = { at: this.time, vx: pushed ? pushed.vx * DRIFT : Math.cos(o.heading) * v, vy: pushed ? pushed.vy * DRIFT : Math.sin(o.heading) * v, vz: 0, spin: (simRandom() < 0.5 ? -1 : 1) * SPIN * (0.4 + 0.6 * simRandom()) };
    o.syncObj?.();
    const list = (this.wrecks ||= []);
    list.push(o);
    if (list.length > WRECKS_MOST) this.bf2WreckGoes(list.shift());
    return o;
  },

  // The oldest wreck goes: it breaks up, and is gone in the last blast.
  bf2WreckGoes(o) {
    if (!o || o.dead) return;
    for (let i = 0; i < GONE_BLASTS; i++) this.bf2HullBlast(o, 160 + 160 * simRandom(), i === GONE_BLASTS - 1);
    o.sfNoRemains = true;
    o.sfInvincible = false;
    this.world.kill(o, null);
  },

  // The wrecks drift on, slow, fall and roll over; every half second, any that has fallen far enough is gone, or breaks
  // up above what is in its way (fallEnd).
  updateWrecks(dt) {
    const list = this.wrecks;
    if (!list?.length) return;
    const look = this.time >= (this.wreckFallNext || 0);
    if (look) this.wreckFallNext = this.time + 0.5;
    const below = look ? this.fallBelow(list) : null;
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i],
        W = o.sfWreck;
      if (o.dead) {
        list.splice(i, 1);
        continue;
      }
      const slow = Math.exp(-dt / SLOWS),
        w = this.world;
      W.vx *= slow;
      W.vy *= slow;
      o.x = Math.max(w.min.x, Math.min(w.max.x, o.x + W.vx * dt));
      o.y = Math.max(w.min.y, Math.min(w.max.y, o.y + W.vy * dt));
      W.vz = Math.max(-FALL_MOST, (W.vz || 0) - FALL * dt);
      o.z = (o.z || 0) + W.vz * dt;
      o.roll = (o.roll || 0) + W.spin * dt;
      o.speed = Math.hypot(W.vx, W.vy);
      const end = below && this.fallEnd(o, below, W.vx, W.vy, W.vz, this.hullHeight(o).h);
      if (end === 'hit') this.bf2WreckGoes(o);
      else if (end === 'gone') {
        o.sfNoRemains = true;
        o.sfInvincible = false;
        w.kill(o, null);
      }
      if (end) list.splice(i, 1);
    }
  },

  // The height lane ship u (at its hull's middle height uz, its hull `me`) flies at, `wantZ` or over or under a wreck in its
  // way, whichever is nearer.
  overWrecks(u, wantZ, me, uz) {
    const list = this.wrecks,
      F = u.sfFlight;
    if (!list?.length) return wantZ;
    const ch = Math.cos(u.heading),
      sh = Math.sin(u.heading),
      look = Math.max(600, (u.speed || 0) * LOOK),
      myA = u.hitA || 100,
      myB = u.hitB || 50;
    let nearest = Infinity,
      z = wantZ;
    for (const o of list) {
      if (o.dead) continue;
      const rx = o.x - u.x,
        ry = o.y - u.y,
        reach = Math.max(o.hitA || 100, o.hitB || 50),
        along = rx * ch + ry * sh;
      if (along < -reach - myA || along > look + reach + myA || along >= nearest) continue;
      if (Math.abs(-rx * sh + ry * ch) > myB + reach + 120) continue;
      const oh = this.hullHeight(o),
        oz = (o.z || 0) + oh.z0,
        gap = me.h + oh.h + 160;
      if (Math.abs(oz - uz) >= gap) continue;
      nearest = along;
      // (the way it went over or under one last time, while that one is still in its way)
      const up = F.wreckUp && F.wreckOf === o ? F.wreckUp : uz >= oz ? 1 : -1;
      F.wreckUp = up;
      F.wreckOf = o;
      z = oz - me.z0 + up * (gap + 90);
    }
    if (nearest === Infinity) F.wreckOf = F.wreckUp = undefined;
    return z;
  }
};
